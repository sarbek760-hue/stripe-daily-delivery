CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  customer_ref TEXT NOT NULL,
  tier TEXT NOT NULL DEFAULT 'standard',
  cadence_days INTEGER NOT NULL DEFAULT 1 CHECK (cadence_days > 0),
  currency TEXT NOT NULL,
  amount_minor BIGINT NOT NULL CHECK (amount_minor > 0),
  platform_fee_minor BIGINT NOT NULL DEFAULT 0 CHECK (platform_fee_minor >= 0),
  destination_account_id TEXT,
  stripe_session_id TEXT UNIQUE,
  stripe_payment_intent_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending_payment'
    CHECK (status IN ('pending_payment', 'active_paid', 'payment_failed', 'cancelled')),
  amount_refunded_minor BIGINT NOT NULL DEFAULT 0 CHECK (amount_refunded_minor >= 0),
  is_refunded BOOLEAN NOT NULL DEFAULT FALSE,
  is_disputed BOOLEAN NOT NULL DEFAULT FALSE,
  next_delivery_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stripe_processed_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS delivery_runs (
  id BIGSERIAL PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id),
  run_date DATE NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('processing', 'completed', 'failed', 'skipped')),
  attempt_count INTEGER NOT NULL DEFAULT 1,
  payload_hash TEXT,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  CONSTRAINT uq_delivery_runs_order_run_date UNIQUE (order_id, run_date)
);

CREATE INDEX IF NOT EXISTS idx_orders_due_delivery
  ON orders (next_delivery_date, created_at)
  WHERE status = 'active_paid'
    AND is_refunded = FALSE
    AND is_disputed = FALSE;

CREATE INDEX IF NOT EXISTS idx_delivery_runs_stale_processing
  ON delivery_runs (started_at)
  WHERE status = 'processing';
