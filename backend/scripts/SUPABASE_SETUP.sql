-- ============================================================================
-- Supabase setup for Dhaka Bus Route Finder
-- ----------------------------------------------------------------------------
-- How to use:
--   1. Create a free project at https://supabase.com
--   2. Open  SQL Editor  ->  New query
--   3. Paste this whole file and press  Run
--   4. Then set DATABASE_URL and DATA_SOURCE=postgres on Render
--      (see DEPLOYMENT_GUIDE.md)
--
-- This file creates every table the backend needs and loads the bus dataset
-- from backend/data/dhaka_bus_routes.json, so no separate seed step is needed.
-- Safe to re-run: all inserts use ON CONFLICT DO NOTHING / DO UPDATE.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Tables (same as backend/scripts/schema.sql plus reports)
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS buses (
  bus_id      VARCHAR(20) PRIMARY KEY,
  bus_name    VARCHAR(100) NOT NULL,
  source_name VARCHAR(150)
);

CREATE TABLE IF NOT EXISTS stops (
  id      SERIAL PRIMARY KEY,
  name_en VARCHAR(100) NOT NULL UNIQUE,
  name_bn VARCHAR(100)
);

CREATE TABLE IF NOT EXISTS routes (
  id         VARCHAR(20) PRIMARY KEY,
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

-- Safe additive migrations if reports already existed from an earlier run
ALTER TABLE reports ADD COLUMN IF NOT EXISTS bus_id      VARCHAR(20);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS route_id    VARCHAR(20);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS stop_name   VARCHAR(100);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reviewed_by VARCHAR(80);
ALTER TABLE reports ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_reports_created        ON reports(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports(status, created_at DESC);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id           VARCHAR(128) PRIMARY KEY,
  username     VARCHAR(80) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at   TIMESTAMPTZ NOT NULL,
  revoked      BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE INDEX IF NOT EXISTS idx_admin_sessions_expires ON admin_sessions(expires_at);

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

-- The backend connects as the postgres user (DATABASE_URL), not the browser,
-- so Row Level Security stays off for these backend-only tables. Never expose
-- the postgres password or service-role key in frontend code.
ALTER TABLE buses          DISABLE ROW LEVEL SECURITY;
ALTER TABLE stops          DISABLE ROW LEVEL SECURITY;
ALTER TABLE routes         DISABLE ROW LEVEL SECURITY;
ALTER TABLE route_stops    DISABLE ROW LEVEL SECURITY;
ALTER TABLE reports        DISABLE ROW LEVEL SECURITY;
ALTER TABLE admin_sessions DISABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log      DISABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------------------
-- Seed: buses and routes from backend/data/dhaka_bus_routes.json
-- ---------------------------------------------------------------------------

BEGIN;

-- Buses
INSERT INTO buses (bus_id, bus_name, source_name) VALUES ('B001', 'Raida', 'Raida Dhaka') ON CONFLICT (bus_id) DO UPDATE SET bus_name = EXCLUDED.bus_name, source_name = EXCLUDED.source_name;
INSERT INTO buses (bus_id, bus_name, source_name) VALUES ('B002', 'Asim', 'Achim Paribahan') ON CONFLICT (bus_id) DO UPDATE SET bus_name = EXCLUDED.bus_name, source_name = EXCLUDED.source_name;
INSERT INTO buses (bus_id, bus_name, source_name) VALUES ('B003', 'Alif', 'Alif') ON CONFLICT (bus_id) DO UPDATE SET bus_name = EXCLUDED.bus_name, source_name = EXCLUDED.source_name;
INSERT INTO buses (bus_id, bus_name, source_name) VALUES ('B004', 'Dhaka Chaka', 'Dhakar Chaka') ON CONFLICT (bus_id) DO UPDATE SET bus_name = EXCLUDED.bus_name, source_name = EXCLUDED.source_name;
INSERT INTO buses (bus_id, bus_name, source_name) VALUES ('B005', 'Anabil', 'Anabil Super') ON CONFLICT (bus_id) DO UPDATE SET bus_name = EXCLUDED.bus_name, source_name = EXCLUDED.source_name;
INSERT INTO buses (bus_id, bus_name, source_name) VALUES ('B006', 'Akik', 'Akik') ON CONFLICT (bus_id) DO UPDATE SET bus_name = EXCLUDED.bus_name, source_name = EXCLUDED.source_name;

-- Stops (collect unique names first)
INSERT INTO stops (name_en) VALUES ('Postagola') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Dholairpar') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Jatrabari') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Janapath Moor') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Sayedabad') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mugdapara') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Bashabo') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Khilgaon') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Malibagh Railgate') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Rampura Bazar') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Rampura Bridge') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Merul') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Badda') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Uttar Badda') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Bashtola') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Notun Bazar') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Nadda') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Bashundhara') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Jamuna Future Park') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Kuril Chourasta') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Kuril Bishwa Road') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Khilkhet') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Airport') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Jashimuddin (Uttara)') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Rajlakshmi') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Azampur') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('House Building') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Dia Bari') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Gabtoli') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Technical') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Ansar Camp') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mirpur 1') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Sony Cinema Hall') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mirpur 2') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mirpur 10') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mirpur 11') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Purobi') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Kalshi') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('ECB Square') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('MES') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Shewra') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Shahjadpur') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Madhya Badda') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Banasree') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Demra Staff Quarter') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mirpur 14') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mazar Road') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Konabari') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Rupnagar') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Beribadh') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Birulia') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Ashulia') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Zirabo') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Fantasy Kingdom') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Nandan Park') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Shia Mosque') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Japan Garden City') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Adabor') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Shyamoli') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Shishu Mela') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Agargaon') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Zia Uddyan') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Bijoy Sarani') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Jahangir Gate') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mohakhali') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Wireless') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Gulshan 1') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Badda Link Road') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Kazipara') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Shewrapara') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Ring Road') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Old Airport') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Chairman Bari') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Sainik Club') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Kakali') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Banani') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Staff Road') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Abdullahpur') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Police Plaza') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Gulshan 2') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Sign Board') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Shonir Akhra') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Hazipara') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Tongi') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Station Road') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Mill Gate') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Board Bazar') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Gazipur Bypass') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;
INSERT INTO stops (name_en) VALUES ('Gazipur Chourasta') ON CONFLICT (name_en) DO UPDATE SET name_en = EXCLUDED.name_en;

-- Routes
INSERT INTO routes (id, bus_id, route_name) VALUES ('R001', 'B001', 'Postagola to Dia Bari') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R002', 'B002', 'Gabtoli to Demra Staff Quarter') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R003', 'B003', 'Mirpur 14 to Nandan Park') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R004', 'B003', 'Shia Mosque to Banasree') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R005', 'B003', 'Mirpur 1 to Banasree') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R006', 'B003', 'Japan Garden City to Abdullahpur') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R007', 'B004', 'Police Plaza to Gulshan 2') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R008', 'B004', 'Banani to Notun Bazar') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R009', 'B005', 'Sign Board to Gazipur Chourasta') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;
INSERT INTO routes (id, bus_id, route_name) VALUES ('R010', 'B006', 'Ansar Camp to Uttar Badda') ON CONFLICT (id) DO UPDATE SET bus_id = EXCLUDED.bus_id, route_name = EXCLUDED.route_name;

-- Route stops (ordered)
DELETE FROM route_stops WHERE route_id = 'R001';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 1 FROM stops WHERE name_en = 'Postagola' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 2 FROM stops WHERE name_en = 'Dholairpar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 3 FROM stops WHERE name_en = 'Jatrabari' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 4 FROM stops WHERE name_en = 'Janapath Moor' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 5 FROM stops WHERE name_en = 'Sayedabad' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 6 FROM stops WHERE name_en = 'Mugdapara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 7 FROM stops WHERE name_en = 'Bashabo' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 8 FROM stops WHERE name_en = 'Khilgaon' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 9 FROM stops WHERE name_en = 'Malibagh Railgate' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 10 FROM stops WHERE name_en = 'Rampura Bazar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 11 FROM stops WHERE name_en = 'Rampura Bridge' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 12 FROM stops WHERE name_en = 'Merul' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 13 FROM stops WHERE name_en = 'Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 14 FROM stops WHERE name_en = 'Uttar Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 15 FROM stops WHERE name_en = 'Bashtola' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 16 FROM stops WHERE name_en = 'Notun Bazar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 17 FROM stops WHERE name_en = 'Nadda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 18 FROM stops WHERE name_en = 'Bashundhara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 19 FROM stops WHERE name_en = 'Jamuna Future Park' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 20 FROM stops WHERE name_en = 'Kuril Chourasta' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 21 FROM stops WHERE name_en = 'Kuril Bishwa Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 22 FROM stops WHERE name_en = 'Khilkhet' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 23 FROM stops WHERE name_en = 'Airport' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 24 FROM stops WHERE name_en = 'Jashimuddin (Uttara)' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 25 FROM stops WHERE name_en = 'Rajlakshmi' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 26 FROM stops WHERE name_en = 'Azampur' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 27 FROM stops WHERE name_en = 'House Building' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R001', id, 28 FROM stops WHERE name_en = 'Dia Bari' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R002';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 1 FROM stops WHERE name_en = 'Gabtoli' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 2 FROM stops WHERE name_en = 'Technical' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 3 FROM stops WHERE name_en = 'Ansar Camp' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 4 FROM stops WHERE name_en = 'Mirpur 1' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 5 FROM stops WHERE name_en = 'Sony Cinema Hall' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 6 FROM stops WHERE name_en = 'Mirpur 2' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 7 FROM stops WHERE name_en = 'Mirpur 10' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 8 FROM stops WHERE name_en = 'Mirpur 11' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 9 FROM stops WHERE name_en = 'Purobi' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 10 FROM stops WHERE name_en = 'Kalshi' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 11 FROM stops WHERE name_en = 'ECB Square' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 12 FROM stops WHERE name_en = 'MES' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 13 FROM stops WHERE name_en = 'Shewra' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 14 FROM stops WHERE name_en = 'Kuril Bishwa Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 15 FROM stops WHERE name_en = 'Jamuna Future Park' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 16 FROM stops WHERE name_en = 'Bashundhara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 17 FROM stops WHERE name_en = 'Nadda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 18 FROM stops WHERE name_en = 'Notun Bazar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 19 FROM stops WHERE name_en = 'Bashtola' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 20 FROM stops WHERE name_en = 'Shahjadpur' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 21 FROM stops WHERE name_en = 'Uttar Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 22 FROM stops WHERE name_en = 'Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 23 FROM stops WHERE name_en = 'Madhya Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 24 FROM stops WHERE name_en = 'Merul' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 25 FROM stops WHERE name_en = 'Rampura Bridge' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 26 FROM stops WHERE name_en = 'Banasree' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R002', id, 27 FROM stops WHERE name_en = 'Demra Staff Quarter' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R003';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 1 FROM stops WHERE name_en = 'Mirpur 14' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 2 FROM stops WHERE name_en = 'Mirpur 10' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 3 FROM stops WHERE name_en = 'Mirpur 2' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 4 FROM stops WHERE name_en = 'Sony Cinema Hall' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 5 FROM stops WHERE name_en = 'Mirpur 1' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 6 FROM stops WHERE name_en = 'Mazar Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 7 FROM stops WHERE name_en = 'Konabari' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 8 FROM stops WHERE name_en = 'Rupnagar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 9 FROM stops WHERE name_en = 'Beribadh' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 10 FROM stops WHERE name_en = 'Birulia' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 11 FROM stops WHERE name_en = 'Ashulia' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 12 FROM stops WHERE name_en = 'Zirabo' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 13 FROM stops WHERE name_en = 'Fantasy Kingdom' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R003', id, 14 FROM stops WHERE name_en = 'Nandan Park' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R004';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 1 FROM stops WHERE name_en = 'Shia Mosque' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 2 FROM stops WHERE name_en = 'Japan Garden City' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 3 FROM stops WHERE name_en = 'Adabor' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 4 FROM stops WHERE name_en = 'Shyamoli' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 5 FROM stops WHERE name_en = 'Shishu Mela' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 6 FROM stops WHERE name_en = 'Agargaon' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 7 FROM stops WHERE name_en = 'Zia Uddyan' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 8 FROM stops WHERE name_en = 'Bijoy Sarani' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 9 FROM stops WHERE name_en = 'Jahangir Gate' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 10 FROM stops WHERE name_en = 'Mohakhali' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 11 FROM stops WHERE name_en = 'Wireless' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 12 FROM stops WHERE name_en = 'Gulshan 1' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 13 FROM stops WHERE name_en = 'Badda Link Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 14 FROM stops WHERE name_en = 'Madhya Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 15 FROM stops WHERE name_en = 'Merul' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 16 FROM stops WHERE name_en = 'Rampura Bridge' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R004', id, 17 FROM stops WHERE name_en = 'Banasree' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R005';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 1 FROM stops WHERE name_en = 'Mirpur 1' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 2 FROM stops WHERE name_en = 'Mirpur 2' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 3 FROM stops WHERE name_en = 'Mirpur 10' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 4 FROM stops WHERE name_en = 'Kazipara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 5 FROM stops WHERE name_en = 'Shewrapara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 6 FROM stops WHERE name_en = 'Agargaon' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 7 FROM stops WHERE name_en = 'Bijoy Sarani' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 8 FROM stops WHERE name_en = 'Jahangir Gate' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 9 FROM stops WHERE name_en = 'Mohakhali' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 10 FROM stops WHERE name_en = 'Wireless' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 11 FROM stops WHERE name_en = 'Gulshan 1' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 12 FROM stops WHERE name_en = 'Badda Link Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 13 FROM stops WHERE name_en = 'Madhya Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 14 FROM stops WHERE name_en = 'Merul' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 15 FROM stops WHERE name_en = 'Rampura Bridge' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R005', id, 16 FROM stops WHERE name_en = 'Banasree' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R006';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 1 FROM stops WHERE name_en = 'Japan Garden City' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 2 FROM stops WHERE name_en = 'Ring Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 3 FROM stops WHERE name_en = 'Adabor' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 4 FROM stops WHERE name_en = 'Shyamoli' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 5 FROM stops WHERE name_en = 'Shishu Mela' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 6 FROM stops WHERE name_en = 'Agargaon' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 7 FROM stops WHERE name_en = 'Zia Uddyan' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 8 FROM stops WHERE name_en = 'Bijoy Sarani' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 9 FROM stops WHERE name_en = 'Old Airport' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 10 FROM stops WHERE name_en = 'Jahangir Gate' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 11 FROM stops WHERE name_en = 'Mohakhali' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 12 FROM stops WHERE name_en = 'Chairman Bari' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 13 FROM stops WHERE name_en = 'Sainik Club' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 14 FROM stops WHERE name_en = 'Kakali' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 15 FROM stops WHERE name_en = 'Banani' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 16 FROM stops WHERE name_en = 'Staff Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 17 FROM stops WHERE name_en = 'MES' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 18 FROM stops WHERE name_en = 'Shewra' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 19 FROM stops WHERE name_en = 'Kuril Bishwa Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 20 FROM stops WHERE name_en = 'Khilkhet' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 21 FROM stops WHERE name_en = 'Airport' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 22 FROM stops WHERE name_en = 'Jashimuddin (Uttara)' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 23 FROM stops WHERE name_en = 'Rajlakshmi' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 24 FROM stops WHERE name_en = 'Azampur' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 25 FROM stops WHERE name_en = 'House Building' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R006', id, 26 FROM stops WHERE name_en = 'Abdullahpur' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R007';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R007', id, 1 FROM stops WHERE name_en = 'Police Plaza' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R007', id, 2 FROM stops WHERE name_en = 'Gulshan 1' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R007', id, 3 FROM stops WHERE name_en = 'Gulshan 2' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R008';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R008', id, 1 FROM stops WHERE name_en = 'Banani' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R008', id, 2 FROM stops WHERE name_en = 'Gulshan 2' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R008', id, 3 FROM stops WHERE name_en = 'Notun Bazar' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R009';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 1 FROM stops WHERE name_en = 'Sign Board' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 2 FROM stops WHERE name_en = 'Shonir Akhra' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 3 FROM stops WHERE name_en = 'Jatrabari' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 4 FROM stops WHERE name_en = 'Sayedabad' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 5 FROM stops WHERE name_en = 'Mugdapara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 6 FROM stops WHERE name_en = 'Bashabo' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 7 FROM stops WHERE name_en = 'Khilgaon' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 8 FROM stops WHERE name_en = 'Malibagh Railgate' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 9 FROM stops WHERE name_en = 'Hazipara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 10 FROM stops WHERE name_en = 'Rampura Bazar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 11 FROM stops WHERE name_en = 'Rampura Bridge' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 12 FROM stops WHERE name_en = 'Merul' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 13 FROM stops WHERE name_en = 'Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 14 FROM stops WHERE name_en = 'Uttar Badda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 15 FROM stops WHERE name_en = 'Shahjadpur' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 16 FROM stops WHERE name_en = 'Bashtola' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 17 FROM stops WHERE name_en = 'Notun Bazar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 18 FROM stops WHERE name_en = 'Nadda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 19 FROM stops WHERE name_en = 'Bashundhara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 20 FROM stops WHERE name_en = 'Jamuna Future Park' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 21 FROM stops WHERE name_en = 'Kuril Bishwa Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 22 FROM stops WHERE name_en = 'Khilkhet' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 23 FROM stops WHERE name_en = 'Airport' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 24 FROM stops WHERE name_en = 'Jashimuddin (Uttara)' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 25 FROM stops WHERE name_en = 'Rajlakshmi' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 26 FROM stops WHERE name_en = 'Azampur' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 27 FROM stops WHERE name_en = 'House Building' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 28 FROM stops WHERE name_en = 'Abdullahpur' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 29 FROM stops WHERE name_en = 'Tongi' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 30 FROM stops WHERE name_en = 'Station Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 31 FROM stops WHERE name_en = 'Mill Gate' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 32 FROM stops WHERE name_en = 'Board Bazar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 33 FROM stops WHERE name_en = 'Gazipur Bypass' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R009', id, 34 FROM stops WHERE name_en = 'Gazipur Chourasta' ON CONFLICT DO NOTHING;
DELETE FROM route_stops WHERE route_id = 'R010';
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 1 FROM stops WHERE name_en = 'Ansar Camp' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 2 FROM stops WHERE name_en = 'Mirpur 1' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 3 FROM stops WHERE name_en = 'Sony Cinema Hall' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 4 FROM stops WHERE name_en = 'Mirpur 2' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 5 FROM stops WHERE name_en = 'Mirpur 10' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 6 FROM stops WHERE name_en = 'Mirpur 11' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 7 FROM stops WHERE name_en = 'Purobi' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 8 FROM stops WHERE name_en = 'Kalshi' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 9 FROM stops WHERE name_en = 'ECB Square' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 10 FROM stops WHERE name_en = 'MES' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 11 FROM stops WHERE name_en = 'Shewra' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 12 FROM stops WHERE name_en = 'Kuril Bishwa Road' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 13 FROM stops WHERE name_en = 'Jamuna Future Park' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 14 FROM stops WHERE name_en = 'Bashundhara' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 15 FROM stops WHERE name_en = 'Nadda' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 16 FROM stops WHERE name_en = 'Notun Bazar' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 17 FROM stops WHERE name_en = 'Bashtola' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 18 FROM stops WHERE name_en = 'Shahjadpur' ON CONFLICT DO NOTHING;
INSERT INTO route_stops (route_id, stop_id, stop_order) SELECT 'R010', id, 19 FROM stops WHERE name_en = 'Uttar Badda' ON CONFLICT DO NOTHING;

COMMIT;

-- ---------------------------------------------------------------------------
-- Verification queries (optional — run them after the script)
-- ---------------------------------------------------------------------------
-- SELECT COUNT(*) AS buses   FROM buses;        -- expect 6
-- SELECT COUNT(*) AS routes  FROM routes;       -- expect 10
-- SELECT COUNT(*) AS stops   FROM stops;        -- expect 89
-- SELECT COUNT(*) AS links   FROM route_stops;  -- expect 187
-- ---------------------------------------------------------------------------
