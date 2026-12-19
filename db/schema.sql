-- MiniERP Ledger PostgreSQL 17 Schema
-- Core invariants: optimistic locking (version), non-negative stock CHECK, append-only ledger, idempotency & audit logs.

CREATE TABLE IF NOT EXISTS warehouses (
  id          VARCHAR(32) PRIMARY KEY,
  name        VARCHAR(120) NOT NULL,
  region      VARCHAR(64) NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS skus (
  sku         VARCHAR(64) PRIMARY KEY,
  name        VARCHAR(160) NOT NULL,
  unit        VARCHAR(16) NOT NULL DEFAULT 'PCS',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_balances (
  warehouse_id VARCHAR(32) NOT NULL REFERENCES warehouses(id),
  sku          VARCHAR(64) NOT NULL REFERENCES skus(sku),
  qty          INTEGER NOT NULL DEFAULT 0 CHECK (qty >= 0),
  avg_cost     NUMERIC(12, 2) NOT NULL DEFAULT 0.00 CHECK (avg_cost >= 0),
  version      INT NOT NULL DEFAULT 0,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (warehouse_id, sku)
);

CREATE TABLE IF NOT EXISTS stock_documents (
  id                  VARCHAR(64) PRIMARY KEY,
  doc_type            VARCHAR(24) NOT NULL CHECK (doc_type IN ('INBOUND', 'OUTBOUND', 'TRANSFER')),
  status              VARCHAR(24) NOT NULL CHECK (status IN ('DRAFT', 'SUBMITTED', 'POSTED', 'REVERSED')),
  warehouse_id        VARCHAR(32) NOT NULL REFERENCES warehouses(id),
  target_warehouse_id VARCHAR(32) REFERENCES warehouses(id),
  sku                 VARCHAR(64) NOT NULL REFERENCES skus(sku),
  qty                 INTEGER NOT NULL CHECK (qty > 0),
  unit_cost           NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  idempotency_key     VARCHAR(128) UNIQUE,
  created_by          VARCHAR(64) NOT NULL,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stock_ledger_entries (
  entry_id       VARCHAR(64) PRIMARY KEY,
  doc_id         VARCHAR(64) NOT NULL REFERENCES stock_documents(id),
  doc_type       VARCHAR(24) NOT NULL,
  warehouse_id   VARCHAR(32) NOT NULL REFERENCES warehouses(id),
  sku            VARCHAR(64) NOT NULL REFERENCES skus(sku),
  delta_qty      INTEGER NOT NULL,
  unit_cost      NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  balance_after  INTEGER NOT NULL CHECK (balance_after >= 0),
  avg_cost_after NUMERIC(12, 2) NOT NULL DEFAULT 0.00,
  actor_id       VARCHAR(64) NOT NULL,
  reason         TEXT NOT NULL DEFAULT '',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ledger_wh_sku_created ON stock_ledger_entries (warehouse_id, sku, created_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         BIGSERIAL PRIMARY KEY,
  actor_id   VARCHAR(64) NOT NULL,
  actor_role VARCHAR(32) NOT NULL,
  action     VARCHAR(64) NOT NULL,
  target_id  VARCHAR(64) NOT NULL,
  detail     JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
