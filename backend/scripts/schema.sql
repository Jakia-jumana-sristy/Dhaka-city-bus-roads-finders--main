-- Schema & Idempotent Migration for Dhaka Bus Route Finder (PostgreSQL / Supabase).
-- Matches what importData.js, routeFinder.js, catalog.js, reportsStore.js,
-- adminAuth.js, and auditLog.js expect.
-- Run locally:  psql -d <your_db> -f scripts/schema.sql
-- Or paste into Supabase SQL Editor (or use scripts/SUPABASE_SETUP.sql which also seeds data).
-- Then load data:  npm run seed   (or: node importData.js)

-- ============================================================================
-- 1. Core Transit Tables (preserved for routeFinder.js & importData.js)
-- ============================================================================

CREATE TABLE IF NOT EXISTS buses (
  bus_id      VARCHAR(20) PRIMARY KEY,           -- e.g. 'B001'
  bus_name    VARCHAR(100) NOT NULL,
  source_name VARCHAR(150)
);

CREATE TABLE IF NOT EXISTS stops (
  id      SERIAL PRIMARY KEY,
  name_en VARCHAR(100) NOT NULL UNIQUE,          -- UNIQUE needed by importData.js (ON CONFLICT)
  name_bn VARCHAR(100)
);

CREATE TABLE IF NOT EXISTS routes (
  id         VARCHAR(20) PRIMARY KEY,            -- e.g. 'R001' (text id from the JSON dataset)
  bus_id     VARCHAR(20) NOT NULL REFERENCES buses(bus_id) ON DELETE CASCADE,
  route_name VARCHAR(150) NOT NULL
);

CREATE TABLE IF NOT EXISTS route_stops (
  id         SERIAL PRIMARY KEY,
  route_id   VARCHAR(20) NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  stop_id    INT NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
  stop_order INT NOT NULL,
  UNIQUE (route_id, stop_order)
);

CREATE INDEX IF NOT EXISTS idx_route_stops_route ON route_stops(route_id, stop_order);
CREATE INDEX IF NOT EXISTS idx_route_stops_stop  ON route_stops(stop_id);
CREATE INDEX IF NOT EXISTS idx_routes_bus        ON routes(bus_id);

-- ============================================================================
-- 2. Customer Reports Table
-- ============================================================================
-- Admin credentials are NOT stored in this database; set ADMIN_USER and
-- ADMIN_PASSWORD_HASH (or ADMIN_PASSWORD) in server environment variables.

CREATE TABLE IF NOT EXISTS reports (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(80) NOT NULL DEFAULT 'Anonymous' CHECK (char_length(name) BETWEEN 2 AND 80),
  category    VARCHAR(40) NOT NULL CHECK (
                category IN ('wrong_route', 'missing_stop', 'missing_bus', 'service_issue', 'other')
              ),
  bus_id      VARCHAR(20),
  route_id    VARCHAR(20),
  stop_name   VARCHAR(100),
  description TEXT NOT NULL CHECK (char_length(description) BETWEEN 10 AND 1000),
  contact     VARCHAR(120),
  status      VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (
                status IN ('pending', 'under_review', 'resolved', 'dismissed')
              ),
  admin_note  TEXT CHECK (admin_note IS NULL OR char_length(admin_note) <= 500),
  reviewed_by VARCHAR(80),
  reviewed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe additive migrations if an earlier schema already created reports
ALTER TABLE reports ADD COLUMN IF NOT EXISTS bus_id      VARCHAR(20);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS route_id    VARCHAR(20);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS stop_name   VARCHAR(100);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reviewed_by VARCHAR(80);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_reports_created        ON reports(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports(status, created_at DESC);

-- ============================================================================
-- 3. Admin Sessions Table (supports server-side logout & idle expiration)
-- ============================================================================

CREATE TABLE IF NOT EXISTS admin_sessions (
  id           VARCHAR(128) PRIMARY KEY,
  username     VARCHAR(80) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked      BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at);

-- ============================================================================
-- 4. Admin Audit Log (append-only trail of admin actions)
-- ============================================================================

CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL PRIMARY KEY,
  actor       VARCHAR(80) NOT NULL,
  action      VARCHAR(60) NOT NULL,
  entity_type VARCHAR(40) NOT NULL,
  entity_id   VARCHAR(80),
  before_data JSONB,
  after_data  JSONB,
  details     TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_entity  ON audit_log(entity_type, entity_id);
