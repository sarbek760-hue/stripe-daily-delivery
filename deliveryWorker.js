import crypto from 'node:crypto';
import { pool, withTransaction } from './db.js';

const BATCH_SIZE = Number(process.env.DELIVERY_BATCH_SIZE || 25);
const DELIVERY_TIMEOUT_MS = Number(process.env.DELIVERY_TIMEOUT_MS || 15_000);
const STALE_PROCESSING_MINUTES = Number(process.env.STALE_PROCESSING_MINUTES || 15);

export function utcTodayDateString(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function addUtcDaysDateString(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Number(days)));
  return dt.toISOString().slice(0, 10);
}

function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function signPayload(rawBody, timestampSec) {
  const secret = process.env.FULFILLMENT_SIGNING_SECRET;
  if (!secret) return null;
  return crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
}

export async function recoverStaleProcessingRuns() {
  const { rowCount } = await pool.query(
    `UPDATE delivery_runs
        SET status = 'failed',
            error_message = COALESCE(error_message, 'Stale processing run recovered after timeout'),
            completed_at = NOW()
      WHERE status = 'processing'
        AND started_at < NOW() - ($1::text || ' minutes')::interval`,
    [String(STALE_PROCESSING_MINUTES)]
  );
  return rowCount || 0;
}

export async function claimDueOrdersBatch(runDate, limit = BATCH_SIZE) {
  return withTransaction(async (client) => {
    const { rows: orders } = await client.query(
      `SELECT id, customer_ref, tier, cadence_days, currency, amount_minor, next_delivery_date
         FROM orders
        WHERE status = 'active_paid'
          AND is_refunded = FALSE
          AND is_disputed = FALSE
          AND next_delivery_date IS NOT NULL
          AND next_delivery_date <= $1::date
        ORDER BY next_delivery_date ASC, created_at ASC
        FOR UPDATE SKIP LOCKED
        LIMIT $2`,
      [runDate, limit]
    );

    const claimed = [];

    for (const order of orders) {
      const { rows: runRows } = await client.query(
        `INSERT INTO delivery_runs (order_id, run_date, status, attempt_count)
         VALUES ($1, $2::date, 'processing', 1)
         ON CONFLICT (order_id, run_date) DO UPDATE
           SET status = CASE
                 WHEN delivery_runs.status = 'failed' THEN 'processing'
                 ELSE delivery_runs.status
               END,
               attempt_count = CASE
                 WHEN delivery_runs.status = 'failed' THEN delivery_runs.attempt_count + 1
                 ELSE delivery_runs.attempt_count
               END,
               started_at = CASE
                 WHEN delivery_runs.status = 'failed' THEN NOW()
                 ELSE delivery_runs.started_at
               END,
               error_message = CASE
                 WHEN delivery_runs.status = 'failed' THEN NULL
                 ELSE delivery_runs.error_message
               END
         WHERE delivery_runs.status = 'failed'
         RETURNING id, attempt_count`,
        [order.id, runDate]
      );

      let runRecord = runRows[0];
      if (!runRecord) {
        const { rows: inserted } = await client.query(
          `INSERT INTO delivery_runs (order_id, run_date, status, attempt_count)
           VALUES ($1, $2::date, 'processing', 1)
           ON CONFLICT (order_id, run_date) DO NOTHING
           RETURNING id, attempt_count`,
          [order.id, runDate]
        );
        runRecord = inserted[0];
      }

      if (runRecord) {
        claimed.push({
          ...order,
          runId: runRecord.id,
          attemptCount: runRecord.attempt_count,
          runDate,
        });
      }
    }

    return claimed;
  });
}

async function dispatchFulfillment(item) {
  const url = process.env.FULFILLMENT_WEBHOOK_URL;
  const payloadObj = {
    orderId: item.id,
    customerRef: item.customer_ref,
    tier: item.tier,
    runDate: item.runDate,
    attemptCount: item.attemptCount,
    currency: item.currency,
    amountMinor: Number(item.amount_minor),
  };
  const rawBody = JSON.stringify(payloadObj);
  const payloadHash = sha256Hex(rawBody);

  if (!url) {
    return { ok: true, payloadHash, simulated: true };
  }

  const timestampSec = Math.floor(Date.now() / 1000);
  const signature = signPayload(rawBody, timestampSec);
  const idempotencyKey = `delivery:${item.id}:${item.runDate}:attempt:${item.attemptCount}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);

  try {
    const headers = {
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
      'X-Delivery-Timestamp': String(timestampSec),
    };
    if (signature) {
      headers['X-Delivery-Signature'] = `t=${timestampSec},v1=${signature}`;
    }

    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: rawBody,
      signal: controller.signal,
    });

    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        ok: false,
        payloadHash,
        error: `Fulfillment HTTP ${res.status}: ${text.slice(0, 300)}`,
      };
    }

    return { ok: true, payloadHash };
  } catch (err) {
    return {
      ok: false,
      payloadHash,
      error: err?.name === 'AbortError' ? 'Fulfillment request timed out' : err.message,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function markRunCompletedAndAdvanceOrder(item, payloadHash) {
  const nextDate = addUtcDaysDateString(item.runDate, item.cadence_days || 1);

  await withTransaction(async (client) => {
    await client.query(
      `UPDATE delivery_runs
          SET status = 'completed',
              payload_hash = $1,
              error_message = NULL,
              completed_at = NOW()
        WHERE id = $2`,
      [payloadHash, item.runId]
    );

    await client.query(
      `UPDATE orders
          SET next_delivery_date = CASE
                WHEN next_delivery_date IS NULL OR next_delivery_date <= $2::date THEN $3::date
                ELSE next_delivery_date
              END,
              updated_at = NOW()
        WHERE id = $1
          AND status = 'active_paid'
          AND is_refunded = FALSE
          AND is_disputed = FALSE`,
      [item.id, item.runDate, nextDate]
    );
  });
}

async function markRunFailed(item, payloadHash, errorMessage) {
  await pool.query(
    `UPDATE delivery_runs
        SET status = 'failed',
            payload_hash = COALESCE($1, payload_hash),
            error_message = $2,
            completed_at = NOW()
      WHERE id = $3`,
    [payloadHash || null, String(errorMessage || 'Unknown delivery error').slice(0, 1000), item.runId]
  );
}

export async function runDueDeliveries(options = {}) {
  const runDate = options.runDate || utcTodayDateString();
  const recovered = await recoverStaleProcessingRuns();

  let totalClaimed = 0;
  let totalCompleted = 0;
  let totalFailed = 0;

  while (true) {
    const batch = await claimDueOrdersBatch(runDate, BATCH_SIZE);
    if (!batch.length) break;

    totalClaimed += batch.length;

    for (const item of batch) {
      const result = await dispatchFulfillment(item);
      if (result.ok) {
        await markRunCompletedAndAdvanceOrder(item, result.payloadHash);
        totalCompleted += 1;
      } else {
        await markRunFailed(item, result.payloadHash, result.error);
        totalFailed += 1;
      }
    }
  }

  return {
    runDate,
    recoveredStaleRuns: recovered,
    claimed: totalClaimed,
    completed: totalCompleted,
    failed: totalFailed,
  };
}
