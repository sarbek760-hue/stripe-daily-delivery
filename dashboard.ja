export function renderDashboardHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Daily Delivery Operations Dashboard</title>
  <style>
    :root {
      --bg: #0b1020;
      --panel: #131b31;
      --panel-2: #18223d;
      --text: #e6ecff;
      --muted: #93a4d4;
      --accent: #4f8cff;
      --accent-2: #22c55e;
      --warn: #f59e0b;
      --danger: #ef4444;
      --border: rgba(255, 255, 255, 0.1);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.45;
    }
    .wrap {
      max-width: 1180px;
      margin: 0 auto;
      padding: 24px 16px 64px;
    }
    h1 { margin: 0 0 6px; font-size: 24px; }
    .sub { color: var(--muted); margin: 0 0 20px; font-size: 14px; }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
      gap: 16px;
      margin-bottom: 18px;
    }
    .stats {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 12px;
      margin-bottom: 18px;
    }
    .card {
      background: var(--panel);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 16px;
    }
    .card h2 {
      margin: 0 0 12px;
      font-size: 16px;
    }
    .stat-label { font-size: 12px; color: var(--muted); }
    .stat-val { font-size: 24px; font-weight: 700; margin-top: 4px; }
    .row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: 10px;
      margin-bottom: 10px;
    }
    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
      font-size: 12px;
      color: var(--muted);
    }
    input, select {
      background: var(--panel-2);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 9px 10px;
      font-size: 14px;
    }
    button {
      background: var(--accent);
      color: white;
      border: none;
      border-radius: 8px;
      padding: 10px 14px;
      font-weight: 600;
      font-size: 14px;
      cursor: pointer;
    }
    button.secondary {
      background: var(--panel-2);
      border: 1px solid var(--border);
    }
    button.success {
      background: var(--accent-2);
      color: #06210f;
    }
    button:disabled { opacity: 0.55; cursor: not-allowed; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    .table-wrap { overflow-x: auto; }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    th, td {
      text-align: left;
      padding: 9px 8px;
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }
    th { color: var(--muted); font-weight: 600; }
    .pill {
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 700;
      background: rgba(255,255,255,0.08);
    }
    .pill.ok { background: rgba(34,197,94,0.18); color: #86efac; }
    .pill.warn { background: rgba(245,158,11,0.18); color: #fcd34d; }
    .pill.bad { background: rgba(239,68,68,0.2); color: #fca5a5; }
    pre.out {
      background: #070b16;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 12px;
      font-size: 12px;
      overflow: auto;
      max-height: 240px;
      margin: 12px 0 0;
    }
    .checkout-link {
      color: #93c5fd;
      word-break: break-all;
      font-size: 13px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <h1>Daily Delivery Operations Dashboard</h1>
    <p class="sub">Configure orders, generate Stripe Checkout sessions, inspect webhook &amp; delivery state, and trigger due runs.</p>

    <div class="stats" id="stats">
      <div class="card"><div class="stat-label">Total Orders</div><div class="stat-val" id="s-total">-</div></div>
      <div class="card"><div class="stat-label">Active Paid</div><div class="stat-val" id="s-active">-</div></div>
      <div class="card"><div class="stat-label">Due Today (UTC)</div><div class="stat-val" id="s-due">-</div></div>
      <div class="card"><div class="stat-label">Refunded / Disputed</div><div class="stat-val" id="s-blocked">-</div></div>
      <div class="card"><div class="stat-label">Completed Runs</div><div class="stat-val" id="s-completed">-</div></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <h2>1. Create Order &amp; Checkout Session</h2>
        <form id="create-order-form">
          <div class="row">
            <label>Order ID (optional)
              <input name="orderId" placeholder="ord_1001" />
            </label>
            <label>Customer Ref *
              <input name="customerRef" placeholder="cust_123" required />
            </label>
          </div>
          <div class="row">
            <label>Tier
              <input name="tier" value="standard" />
            </label>
            <label>Cadence (days)
              <input name="cadenceDays" type="number" min="1" value="1" />
            </label>
          </div>
          <div class="row">
            <label>Currency (ISO)
              <input name="currency" value="usd" maxlength="3" required />
            </label>
            <label>Amount (minor units, e.g. 1999 = $19.99)
              <input name="amountMinor" type="number" min="50" value="1999" required />
            </label>
          </div>
          <div class="row">
            <label>Platform Fee (minor)
              <input name="platformFeeMinor" type="number" min="0" value="0" />
            </label>
            <label>Destination Account (optional)
              <input name="destinationAccountId" placeholder="acct_..." />
            </label>
          </div>
          <div class="actions">
            <button type="submit">Create Checkout Session</button>
            <button type="button" class="secondary" id="create-order-only-btn">Save Order Only</button>
          </div>
        </form>
        <div id="checkout-result" style="margin-top:12px;"></div>
      </div>

      <div class="card">
        <h2>2. Delivery Scheduler &amp; Manual Trigger</h2>
        <p class="sub" style="margin-bottom:12px;">Runs due deliveries for a UTC date (defaults to today) using row-level locking and idempotency keys.</p>
        <div class="row">
          <label>Run Date (UTC, YYYY-MM-DD)
            <input id="run-date-input" placeholder="2026-12-10" />
          </label>
        </div>
        <div class="actions">
          <button type="button" class="success" id="run-now-btn">Run Due Deliveries Now</button>
          <button type="button" class="secondary" id="refresh-btn">Refresh Data</button>
        </div>
        <pre class="out" id="worker-output">No manual worker run triggered yet in this session.</pre>
      </div>
    </div>

    <div class="card" style="margin-bottom:18px;">
      <h2>Orders</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Customer</th>
              <th>Tier</th>
              <th>Cadence</th>
              <th>Amount</th>
              <th>Status</th>
              <th>Flags</th>
              <th>Next Delivery</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody id="orders-tbody"></tbody>
        </table>
      </div>
    </div>

    <div class="card">
      <h2>Recent Delivery Runs</h2>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Run ID</th>
              <th>Order ID</th>
              <th>Run Date</th>
              <th>Status</th>
              <th>Attempts</th>
              <th>Error</th>
              <th>Completed</th>
            </tr>
          </thead>
          <tbody id="runs-tbody"></tbody>
        </table>
      </div>
    </div>
  </div>

  <script>
    const $ = (sel) => document.querySelector(sel);

    function statusPill(val) {
      const cls =
        val === 'active_paid' || val === 'completed' ? 'ok' :
        val === 'pending_payment' || val === 'processing' ? 'warn' : 'bad';
      return '<span class="pill ' + cls + '">' + escapeHtml(String(val)) + '</span>';
    }

    function escapeHtml(str) {
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    async function api(path, opts = {}) {
      const res = await fetch(path, {
        headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
        ...opts,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || ('Request failed: ' + res.status));
      }
      return data;
    }

    async function loadState() {
      const data = await api('/api/dashboard-state');
      const s = data.stats || {};
      $('#s-total').textContent = s.totalOrders ?? 0;
      $('#s-active').textContent = s.activePaidOrders ?? 0;
      $('#s-due').textContent = s.dueTodayOrders ?? 0;
      $('#s-blocked').textContent = s.blockedOrders ?? 0;
      $('#s-completed').textContent = s.completedRuns ?? 0;

      const ordersBody = $('#orders-tbody');
      ordersBody.innerHTML = (data.orders || []).map((o) => {
        const flags = [
          o.is_refunded ? 'REFUNDED' : '',
          o.is_disputed ? 'DISPUTED' : '',
        ].filter(Boolean).join(', ') || 'none';
        const nextDel = o.next_delivery_date ? String(o.next_delivery_date).slice(0, 10) : '-';
        return '<tr>' +
          '<td><code>' + escapeHtml(o.id) + '</code></td>' +
          '<td>' + escapeHtml(o.customer_ref) + '</td>' +
          '<td>' + escapeHtml(o.tier) + '</td>' +
          '<td>' + escapeHtml(o.cadence_days) + 'd</td>' +
          '<td>' + escapeHtml(o.amount_minor) + ' ' + escapeHtml(String(o.currency || '').toUpperCase()) + '</td>' +
          '<td>' + statusPill(o.status) + '</td>' +
          '<td>' + escapeHtml(flags) + '</td>' +
          '<td>' + escapeHtml(nextDel) + '</td>' +
          '<td><button class="secondary" style="padding:5px 9px;font-size:12px;" onclick="startCheckout(\'' + escapeHtml(o.id) + '\')">Checkout Link</button></td>' +
        '</tr>';
      }).join('') || '<tr><td colspan="9">No orders yet.</td></tr>';

      const runsBody = $('#runs-tbody');
      runsBody.innerHTML = (data.runs || []).map((r) => {
        const runDate = r.run_date ? String(r.run_date).slice(0, 10) : '-';
        const doneAt = r.completed_at ? String(r.completed_at).replace('T', ' ').slice(0, 19) : '-';
        return '<tr>' +
          '<td>' + escapeHtml(r.id) + '</td>' +
          '<td><code>' + escapeHtml(r.order_id) + '</code></td>' +
          '<td>' + escapeHtml(runDate) + '</td>' +
          '<td>' + statusPill(r.status) + '</td>' +
          '<td>' + escapeHtml(r.attempt_count) + '</td>' +
          '<td>' + escapeHtml(r.error_message || '-') + '</td>' +
          '<td>' + escapeHtml(doneAt) + '</td>' +
        '</tr>';
      }).join('') || '<tr><td colspan="7">No delivery runs yet.</td></tr>';
    }

    window.startCheckout = async function(orderId) {
      try {
        const data = await api('/api/checkout-sessions', {
          method: 'POST',
          body: JSON.stringify({ orderId }),
        });
        $('#checkout-result').innerHTML =
          '<div>Checkout URL for <code>' + escapeHtml(orderId) + '</code>:</div>' +
          '<a class="checkout-link" href="' + escapeHtml(data.url) + '" target="_blank" rel="noopener">' + escapeHtml(data.url) + '</a>';
      } catch (err) {
        $('#checkout-result').innerHTML = '<span style="color:#fca5a5;">' + escapeHtml(err.message) + '</span>';
      }
    };

    function formPayload() {
      const fd = new FormData($('#create-order-form'));
      const rawOrderId = String(fd.get('orderId') || '').trim();
      const rawDest = String(fd.get('destinationAccountId') || '').trim();
      return {
        ...(rawOrderId ? { orderId: rawOrderId } : {}),
        customerRef: String(fd.get('customerRef') || '').trim(),
        tier: String(fd.get('tier') || 'standard').trim(),
        cadenceDays: Number(fd.get('cadenceDays') || 1),
        currency: String(fd.get('currency') || 'usd').trim().toLowerCase(),
        amountMinor: Number(fd.get('amountMinor') || 0),
        platformFeeMinor: Number(fd.get('platformFeeMinor') || 0),
        ...(rawDest ? { destinationAccountId: rawDest } : {}),
      };
    }

    $('#create-order-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const payload = formPayload();
        const orderRes = await api('/api/orders', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        const checkoutRes = await api('/api/checkout-sessions', {
          method: 'POST',
          body: JSON.stringify({ orderId: orderRes.order.id }),
        });
        $('#checkout-result').innerHTML =
          '<div>Created <code>' + escapeHtml(orderRes.order.id) + '</code>. Checkout URL:</div>' +
          '<a class="checkout-link" href="' + escapeHtml(checkoutRes.url) + '" target="_blank" rel="noopener">' + escapeHtml(checkoutRes.url) + '</a>';
        await loadState();
      } catch (err) {
        $('#checkout-result').innerHTML = '<span style="color:#fca5a5;">' + escapeHtml(err.message) + '</span>';
      }
    });

    $('#create-order-only-btn').addEventListener('click', async () => {
      try {
        const payload = formPayload();
        const orderRes = await api('/api/orders', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        $('#checkout-result').innerHTML =
          '<span style="color:#86efac;">Saved order <code>' + escapeHtml(orderRes.order.id) + '</code> (' + escapeHtml(orderRes.order.status) + ').</span>';
        await loadState();
      } catch (err) {
        $('#checkout-result').innerHTML = '<span style="color:#fca5a5;">' + escapeHtml(err.message) + '</span>';
      }
    });

    $('#run-now-btn').addEventListener('click', async () => {
      const btn = $('#run-now-btn');
      btn.disabled = true;
      try {
        const runDate = $('#run-date-input').value.trim();
        const res = await api('/api/deliveries/run', {
          method: 'POST',
          body: JSON.stringify(runDate ? { runDate } : {}),
        });
        $('#worker-output').textContent = JSON.stringify(res, null, 2);
        await loadState();
      } catch (err) {
        $('#worker-output').textContent = 'Error: ' + err.message;
      } finally {
        btn.disabled = false;
      }
    });

    $('#refresh-btn').addEventListener('click', () => loadState().catch((e) => {
      $('#worker-output').textContent = 'Error: ' + e.message;
    }));

    loadState().catch((e) => {
      $('#worker-output').textContent = 'Initial load error: ' + e.message;
    });
  </script>
</body>
</html>`;
}
