import crypto from 'node:crypto';
import express from 'express';
import cron from 'node-cron';
import Stripe from 'stripe';
import { checkDbHealth, pool, withTransaction } from './db.js';
import { addUtcDaysDateString, runDueDeliveries, utcTodayDateString } from './deliveryWorker.js';
import { renderDashboardHtml } from './dashboard.js';

const PORT = Number(process.env.PORT || 3000);
const APP_URL = process.env.APP_URL || `http://localhost:${PORT}`;
const DELIVERY_CRON = process.env.DELIVERY_CRON || '0 9 * * *';

const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY, { apiVersion: '2024-12-18.acacia' })
  : null;

const app = express();

// 1. Register raw body parser BEFORE express.json() for Stripe webhook signature verification
app.post('/webhooks/stripe', express.raw({ type: 'application/json' }), async (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) {
    return res.status(500).json({ error: 'Stripe or STRIPE_WEBHOOK_SECRET is not configured' });
  }

  const sig = req.headers['stripe-signature'];
  if (!sig) {
    return res.status(400).json({ error: 'Missing stripe-signature header' });
  }

  let event;
  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    return res.status(400).json({ error: `Webhook signature verification failed: ${err.message}` });
  }

  try {
    const result = await handleStripeEvent(event);
    return res.status(200).json({ received: true, ...result });
  } catch (err) {
    console.error('Webhook handling error:', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

app.use(express.json({ limit: '1mb' }));

async function recordEventIfNew(client, event) {
  const { rowCount } = await client.query(
    `INSERT INTO stripe_processed_events (event_id, event_type)
     VALUES ($1, $2)
     ON CONFLICT (event_id) DO NOTHING`,
    [event.id, event.type]
  );
  return (rowCount || 0) > 0;
}

async function handleStripeEvent(event) {
  return withTransaction(async (client) => {
    const isNew = await recordEventIfNew(client, event);
    if (!isNew) {
      return { duplicate: true, eventId: event.id };
    }

    const obj = event.data?.object || {};
    const meta = obj.metadata || {};
    const orderIdFromMeta = meta.orderId || meta.order_id || null;

    switch (event.type) {
      case 'payment_intent.succeeded': {
        const paymentIntentId = obj.id;
        const { rows } = await client.query(
          `SELECT id, cadence_days, next_delivery_date
             FROM orders
            WHERE id = $1 OR stripe_payment_intent_id = $2
            LIMIT 1`,
          [orderIdFromMeta, paymentIntentId]
        );
        const order = rows[0];
        if (order) {
          const today = utcTodayDateString();
          const initialNextDate = order.next_delivery_date || today;
          await client.query(
            `UPDATE orders
                SET status = 'active_paid',
                    stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, $2),
                    next_delivery_date = $3::date,
                    updated_at = NOW()
              WHERE id = $1`,
            [order.id, paymentIntentId, initialNextDate]
          );
        }
        break;
      }

      case 'payment_intent.payment_failed': {
        const paymentIntentId = obj.id;
        await client.query(
          `UPDATE orders
              SET status = CASE WHEN status = 'active_paid' THEN status ELSE 'payment_failed' END,
                  stripe_payment_intent_id = COALESCE(stripe_payment_intent_id, $2),
                  updated_at = NOW()
            WHERE id = $1 OR stripe_payment_intent_id = $2`,
          [orderIdFromMeta, paymentIntentId]
        );
        break;
      }

      case 'charge.refunded': {
        const paymentIntentId = typeof obj.payment_intent === 'string' ? obj.payment_intent : null;
        const amountRefunded = Number(obj.amount_refunded || 0);
        const amountTotal = Number(obj.amount || 0);
        const isFullRefund = amountTotal > 0 ? amountRefunded >= amountTotal : Boolean(obj.refunded);

        await client.query(
          `UPDATE orders
              SET amount_refunded_minor = GREATEST(amount_refunded_minor, $3::bigint),
                  is_refunded = $4::boolean,
                  status = CASE WHEN $4::boolean THEN 'cancelled' ELSE status END,
                  updated_at = NOW()
            WHERE id = $1 OR ($2::text IS NOT NULL AND stripe_payment_intent_id = $2::text)`,
          [orderIdFromMeta, paymentIntentId, amountRefunded, isFullRefund]
        );
        break;
      }

      case 'charge.dispute.created': {
        const paymentIntentId = typeof obj.payment_intent === 'string' ? obj.payment_intent : null;
        await client.query(
          `UPDATE orders
              SET is_disputed = TRUE,
                  updated_at = NOW()
            WHERE id = $1 OR ($2::text IS NOT NULL AND stripe_payment_intent_id = $2::text)`,
          [orderIdFromMeta, paymentIntentId]
        );
        break;
      }

      case 'charge.dispute.closed': {
        const paymentIntentId = typeof obj.payment_intent === 'string' ? obj.payment_intent : null;
        const won = obj.status === 'won';
        await client.query(
          `UPDATE orders
              SET is_disputed = $3::boolean,
                  updated_at = NOW()
            WHERE id = $1 OR ($2::text IS NOT NULL AND stripe_payment_intent_id = $2::text)`,
          [orderIdFromMeta, paymentIntentId, !won]
        );
        break;
      }

      default:
        break;
    }

    return { duplicate: false, eventId: event.id, eventType: event.type };
  });
}

app.get('/health', async (_req, res) => {
  try {
    const dbTime = await checkDbHealth();
    res.json({ ok: true, dbTime, cron: DELIVERY_CRON });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.get('/', (_req, res) => {
  res.redirect('/dashboard');
});

app.get('/dashboard', (_req, res) => {
  res.type('html').send(renderDashboardHtml());
});

app.get('/api/dashboard-state', async (_req, res) => {
  try {
    const today = utcTodayDateString();
    const [statsRes, ordersRes, runsRes] = await Promise.all([
      pool.query(
        `SELECT
           (SELECT COUNT(*)::int FROM orders) AS "totalOrders",
           (SELECT COUNT(*)::int FROM orders WHERE status = 'active_paid' AND NOT is_refunded AND NOT is_disputed) AS "activePaidOrders",
           (SELECT COUNT(*)::int FROM orders WHERE status = 'active_paid' AND NOT is_refunded AND NOT is_disputed AND next_delivery_date <= $1::date) AS "dueTodayOrders",
           (SELECT COUNT(*)::int FROM orders WHERE is_refunded OR is_disputed) AS "blockedOrders",
           (SELECT COUNT(*)::int FROM delivery_runs WHERE status = 'completed') AS "completedRuns"`,
        [today]
      ),
      pool.query(
        `SELECT id, customer_ref, tier, cadence_days, currency, amount_minor, platform_fee_minor,
                destination_account_id, status, is_refunded, is_disputed, next_delivery_date, created_at
           FROM orders
          ORDER BY created_at DESC
          LIMIT 100`
      ),
      pool.query(
        `SELECT id, order_id, run_date, status, attempt_count, error_message, completed_at
           FROM delivery_runs
          ORDER BY id DESC
          LIMIT 100`
      ),
    ]);

    res.json({
      stats: statsRes.rows[0] || {},
      orders: ordersRes.rows,
      runs: runsRes.rows,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/orders', async (req, res) => {
  try {
    const {
      orderId,
      customerRef,
      tier = 'standard',
      cadenceDays = 1,
      currency,
      amountMinor,
      platformFeeMinor = 0,
      destinationAccountId = null,
    } = req.body || {};

    if (!customerRef || typeof customerRef !== 'string') {
      return res.status(400).json({ error: 'customerRef is required' });
    }
    const cleanCurrency = String(currency || '').trim().toLowerCase();
    if (!/^[a-z]{3}$/.test(cleanCurrency)) {
      return res.status(400).json({ error: 'currency must be a 3-letter ISO code' });
    }
    const amount = Number(amountMinor);
    const fee = Number(platformFeeMinor || 0);
    const cadence = Number(cadenceDays || 1);

    if (!Number.isInteger(amount) || amount <= 0) {
      return res.status(400).json({ error: 'amountMinor must be a positive integer' });
    }
    if (!Number.isInteger(fee) || fee < 0) {
      return res.status(400).json({ error: 'platformFeeMinor must be a non-negative integer' });
    }
    if (!Number.isInteger(cadence) || cadence <= 0) {
      return res.status(400).json({ error: 'cadenceDays must be a positive integer' });
    }

    const id = orderId && String(orderId).trim()
      ? String(orderId).trim()
      : `ord_${crypto.randomBytes(6).toString('hex')}`;

    const { rows } = await pool.query(
      `INSERT INTO orders (
         id, customer_ref, tier, cadence_days, currency, amount_minor,
         platform_fee_minor, destination_account_id, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pending_payment')
       RETURNING *`,
      [id, customerRef.trim(), String(tier || 'standard').trim(), cadence, cleanCurrency, amount, fee, destinationAccountId || null]
    );

    res.status(201).json({ order: rows[0] });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(409).json({ error: 'Order ID already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/checkout-sessions', async (req, res) => {
  if (!stripe) {
    return res.status(500).json({ error: 'STRIPE_SECRET_KEY is not configured' });
  }

  try {
    const { orderId } = req.body || {};
    if (!orderId) {
      return res.status(400).json({ error: 'orderId is required' });
    }

    const { rows } = await pool.query(`SELECT * FROM orders WHERE id = $1`, [String(orderId)]);
    const order = rows[0];
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const paymentIntentData = {
      metadata: {
        orderId: order.id,
        customerRef: order.customer_ref,
        tier: order.tier,
      },
    };

    if (order.destination_account_id) {
      paymentIntentData.transfer_data = { destination: order.destination_account_id };
      if (Number(order.platform_fee_minor) > 0) {
        paymentIntentData.application_fee_amount = Number(order.platform_fee_minor);
      }
    }

    const session = await stripe.checkout.sessions.create(
      {
        mode: 'payment',
        success_url: `${APP_URL}/dashboard?checkout=success&orderId=${encodeURIComponent(order.id)}`,
        cancel_url: `${APP_URL}/dashboard?checkout=cancel&orderId=${encodeURIComponent(order.id)}`,
        client_reference_id: order.customer_ref,
        metadata: {
          orderId: order.id,
          customerRef: order.customer_ref,
          tier: order.tier,
        },
        payment_intent_data: paymentIntentData,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: order.currency,
              unit_amount: Number(order.amount_minor),
              product_data: {
                name: `${order.tier} delivery (${order.id})`,
              },
            },
          },
        ],
      },
      {
        idempotencyKey: `checkout_session:${order.id}`,
      }
    );

    const paymentIntentId = typeof session.payment_intent === 'string'
      ? session.payment_intent
      : session.payment_intent?.id || null;

    await pool.query(
      `UPDATE orders
          SET stripe_session_id = $2,
              stripe_payment_intent_id = COALESCE($3, stripe_payment_intent_id),
              updated_at = NOW()
        WHERE id = $1`,
      [order.id, session.id, paymentIntentId]
    );

    res.json({ sessionId: session.id, url: session.url });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/deliveries/run', async (req, res) => {
  try {
    const runDate = req.body?.runDate ? String(req.body.runDate).trim() : utcTodayDateString();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(runDate)) {
      return res.status(400).json({ error: 'runDate must be YYYY-MM-DD' });
    }
    const summary = await runDueDeliveries({ runDate });
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

cron.schedule(
  DELIVERY_CRON,
  async () => {
    const runDate = utcTodayDateString();
    try {
      const summary = await runDueDeliveries({ runDate });
      console.log('Scheduled delivery run complete:', JSON.stringify(summary));
    } catch (err) {
      console.error('Scheduled delivery run failed:', err);
    }
  },
  { timezone: 'UTC' }
);

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT} (cron: "${DELIVERY_CRON}" UTC)`);
});
