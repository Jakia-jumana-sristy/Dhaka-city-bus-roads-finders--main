# Dhaka Bus Route Finder — Pre-Implementation Audit Report

**Scope:** Inspection and audit of the uploaded project ZIP only. No code was rewritten or generated.
**Verification method:** all findings below were confirmed by reading the actual files in the ZIP and, where noted, by executing the project's own test suite (Node v22.23.5, `cd backend && npm test` → **9/9 tests pass**).
**Dataset facts (measured, not assumed):** 6 buses, 10 routes, 89 unique stop names, no coordinates (`coordinate_policy` is null / `needs_verification`), no stop-direction data.

---

## A. Actual project structure and architecture

```
<root>
├── index.html                     # meta-refresh → Frontend/home.html (11 lines)
├── package-lock.json              # empty (name only, no packages) — no root package.json
├── README.md                      # setup guide (contains claims that are FALSE, see B)
├── .gitignore                     # .env, node_modules/
├── .devcontainer/devcontainer.json# forwards port 8000 (Codespaces)
├── Documents/                     # SRS.md, Test_Cases.md, Test_Plan.md, User_Manual.md
├── Frontend/                      # static multi-page site, vanilla JS, NO framework, NO build step
│   ├── home/about/findbus/busroutes/nearby-stops/view-maps .html
│   ├── stylej.css, findbus.css, busroutes.css, nearby-stops.css, view-maps.css
│   ├── api.js                     # single API client (window.busApi)
│   ├── findbus.js                 # search + journey card rendering
│   ├── stop-suggestions.js        # autocomplete dropdown
│   ├── busroutes.js, nearby-stops.js, view-maps.js, scriptj.js
└── backend/
    ├── server.js                  # RAW Node http server (NOT Express) — 4 GET endpoints
    ├── config/db.js               # pg Pool from DB_* env vars
    ├── services/routeFinder.js    # graph builder + Dijkstra route finder (core IP)
    ├── routes/busRoutes.js        # Express router — DEAD CODE, never required anywhere
    ├── data/dhaka_bus_routes.json # dataset v0.2.0 (source of truth for JSON mode)
    ├── importData.js              # JSON → PostgreSQL loader (idempotent)
    ├── scripts/schema.sql         # 4 tables: buses, stops, routes, route_stops
    ├── scripts/seed.js            # just `require("../importData")`
    ├── tests/search.test.js       # node:test suite (9 tests, includes frontend-in-VM tests)
    ├── package.json               # express/cors/body-parser/dotenv/pg + nodemon
    └── .env / .env.example        # DATA_SOURCE=json | postgres
```

**Architecture as it exists today:** static HTML frontend → `window.busApi` → `GET` endpoints on a raw `http.createServer` backend → either `data/dhaka_bus_routes.json` or PostgreSQL (switchable by `DATA_SOURCE`). The graph is rebuilt from rows and cached for 60 s.

**Architecture it does NOT have:** no database writes anywhere in the codebase, no POST endpoint of any kind, no authentication, no sessions, no reports, no admin area, no deployment configuration (no `vercel.json`, `render.yaml`, `Procfile`, root `package.json`, or `engines` field).

**Note on Express:** `express`, `cors`, and `body-parser` are installed and `backend/routes/busRoutes.js` is written, but nothing ever `require`s `busRoutes.js` and `server.js` never uses Express. The router file is dead code today.

---

## B. What already works and what does not

### Confirmed working (verified by running `npm test` — 9/9 pass)

1. **Route search with direct + multi-transfer journeys.** `GET /api/search?start=&end=` returns up to 10 ranked journeys; all-pairs optimality is asserted against an independent BFS reference in the test suite.
2. **Validation contract:** `400` missing/same stops, `404` unknown stop, `200` with `journeys[]`; case/whitespace variants produce byte-identical responses.
3. **Frontend renders exactly what the API returns** — the test suite executes the real `api.js` + `findbus.js` in a VM against the live server and asserts card counts, stops, transfers, board/alight stops match the API.
4. **`GET /api/health`, `/api/buses`, `/api/stops`** all respond correctly.
5. **JSON vs PostgreSQL graph equivalence** (test passes — but it stubs the pg pool with JSON-derived rows, so a *real* database was never exercised; see E).
6. **Frontend pages:** findbus search + swap/clear + autocomplete dropdown, bus-routes directory with client-side filter, nearby-stops service listing, view-maps stop-order page. All escape dynamic HTML via `escapeHTML()`.
7. **Dataset is clean:** 89 unique stops, no case/whitespace collisions, no repeated stop within a route — the normalization concerns raised in the JSON `notes` are already resolved in this dataset.

### Confirmed NOT present / broken

1. **Reports:** zero code. No form in any HTML file, no `POST` route, no table. (grep across `Frontend/` and `backend/` for report/admin/login returns nothing except unrelated text.)
2. **Admin login / dashboard:** zero code. No auth, no session, no credential handling, no admin HTML page.
3. **Database is read-only.** `importData.js` is the only writer; no runtime code ever INSERTs/UPDATEs business data.
4. **`/api/buses` always reads the JSON file** (`server.js` lines 17–25, 83–93) regardless of `DATA_SOURCE`. In `postgres` mode, DB edits would never appear on bus-routes / nearby-stops / view-maps / autocomplete pages — an architectural split that matters the moment admins can edit data.
5. **`backend/routes/busRoutes.js` is dead code** (never imported).
6. **`express`/`cors`/`body-parser` unused** at runtime.
7. **No deployment config** for GitHub + Vercel + Render (see H).
8. **Google Maps is not integrated.** No Maps JavaScript API, no API key, no map element. "View Map"/"View Route" buttons are plain `https://www.google.com/maps/dir/?api=1&...` outbound links; `view-maps.html` is a schematic ordered-stop list. README's "interactive map of Dhaka" is false.
9. **README claims React** — false. Pure HTML/CSS/JS, no build tooling.
10. **"Use My Location" cannot search** — it sets the literal string "My Current Location", which `findbus.js` explicitly rejects with "The route dataset has no stop coordinates…". Dead-end feature (dataset has no coordinates).
11. **UI text contradicts the algorithm:** the no-results message says "No journey was found with a maximum of two bus changes", but `findJourneys()` enforces **no transfer cap** at all (see C).
12. **Documents/ describe a different system.** `SRS.md`, `Test_Plan.md`, `Test_Cases.md`, `User_Manual.md` claim React/Vite, JSON persistence, 156 services / 3,190 stop entries / 301 stops, stop aliases, Levenshtein fuzzy suggestions (FR-09), English/Bangla toggle (FR-14), report workflow (FR-20–22), full admin CRUD (FR-30–35), and rate limiting — **none of which exists in this code**. They also link to four files that do not exist in the ZIP: `API_Documentation.md`, `Database_Schema.md`, `Deployment_Guide.md`, `Installation_Guide.md`. Treat Documents/ as a *requirements wishlist*, not a description of the current build.
13. **Test_Plan/Test_Cases are marked "Not run"** and reference dataset sizes that do not match this dataset.

---

## C. Existing route-finding algorithm — preserve exactly this

All in `backend/services/routeFinder.js` (403 lines). This is the project's core asset; the test suite pins its behavior.

**1. Row → graph construction (`buildGraph`)**
- Rows are `{route_id, route_name, bus_id, bus_name, stop_name, stop_order}` from either `rowsFromJson()` or the SQL `ROUTE_QUERY` (4-way JOIN: `routes ⨝ buses ⨝ route_stops ⨝ stops`).
- Rows are grouped per `route_id` into an ordered stop list, then consecutive stop pairs become **undirected edges** (a reverse edge is added for every forward edge) with `cost: 1`. Dataset has no direction info → every route runs both ways (documented assumption).
- Duplicate adjacent stops are skipped (`if (from === to) continue`).

**2. Search state space (`bestJourney`)**
- Dijkstra with a hand-written binary `MinHeap` over state **`(stop, routeId currently boarded)`**.
- Edge cost = `1` per stop; **changing route costs `TRANSFER_COST = 1000`**, which always dominates any number of stops (max route length ≪ 1000), so the primary objective is *minimum bus changes*, secondary is *minimum stops travelled*.
- `bannedRoutes` set allows excluding routes (used to enumerate alternatives).
- Path reconstruction via a `previous` map → `path[]` + `legs[]` (each leg: `routeId, busId, bus, route, from, to, stops[]`), with consecutive same-route edges merged into one leg. Result: `{totalStops, totalTransfers = legs.length-1, path, legs, buses[]}`.

**3. Alternatives (`findJourneys`)**
- Breadth-first over *ban sets*: start with no bans; after each found journey, enqueue ban-sets containing each of that journey's route IDs. Dedup by sorted ban-key and by journey `signature` (`routeId:from>to` joined). Hard caps: `MAX_ALTERNATIVE_RUNS = 40`, `DEFAULT_LIMIT = 10`.
- Final sort: `totalTransfers` asc, then `totalStops` asc; sliced to `limit`.

**4. Input normalization**
- `normalizeStop`: trim, collapse whitespace, lowercase → `Map` (cached in a `WeakMap` keyed on the graph object) resolves user input to canonical stop names. Exact normalized match only — **no fuzzy/Levenshtein matching exists** (SRS FR-09 is aspirational).

**5. Caching**
- `getGraph()` caches the built graph for `GRAPH_TTL_MS = 60000`; on build error the cache is cleared and the error rethrown.

**6. Response contract (`searchRoute`)**
- Returns `{status, body}`; `body` always contains `success`, and on success `from, to, total, totalStops, totalTransfers, path, legs, buses, journeys[]` (top-level duplicates of `journeys[0]` kept for older clients). **Frontend `findbus.js` depends on this exact shape** — changing it breaks the passing tests.

**Preservation rule for Antigravity:** `backend/services/routeFinder.js` and `backend/tests/search.test.js` must remain behaviorally identical; `npm test` must stay green after every change. New features (reports, admin) must be added *around* this module, not inside it.

---

## D. Exact frontend–backend integration problems

| # | Problem | Evidence |
|---|---|---|
| D1 | **Hardcoded API host `hostname:8000`.** `Frontend/api.js` falls back to `protocol//host:8000/api`. On Vercel (HTTPS, port 443) this calls `https://<site>.vercel.app:8000/api` → fails. The Codespaces rewrite branch only handles `*.app.github.dev`. | `api.js` lines 7–16 |
| D2 | **`window.BUS_API_BASE` is never set by any HTML page.** The override mechanism exists but nothing wires it. Tests set it only inside their VM harness. | grep: only `api.js` + `tests/search.test.js` |
| D3 | **No environment/config injection point** for a production API URL (no `config.js`, no build step, no `vercel.json` rewrites). | repo has none |
| D4 | **Data pages bypass the database.** `getBuses()` → `/api/buses` → raw JSON file read at server boot. Bus Routes, Nearby Stops, View Maps, and the autocomplete dropdown all consume it. Only `/api/search` and `/api/stops` honor `DATA_SOURCE`. In postgres mode the site would be half-DB, half-file. | `server.js` L17–25, L83–93 |
| D5 | **Duplicate stop-list sources.** `stop-suggestions.js` rebuilds the stop list from `/api/buses`; `/api/stops` (which does respect `DATA_SOURCE`) is unused by the UI. | `stop-suggestions.js` L150–165 |
| D6 | **CORS is `Access-Control-Allow-Origin: *` with `Content-Type` only in allowed headers.** Fine for public GETs today, but it must be reworked (explicit origin + `Allow-Credentials`) before any cookie-based admin session works — browsers reject `*` with credentials. | `server.js` L28–37 |
| D7 | **No `POST`/`DELETE` handling and no body parsing at all** (`Content-Type: application/json` is *sent* but never read). Report submission cannot be added without new server plumbing. | `server.js` |
| D8 | **No 405 method handling** — a `POST /api/search` falls through to the generic 404 JSON. Minor, but tests/docs claim method semantics. | `server.js` L136–143 |
| D9 | **Copy/logic mismatch:** no-results text claims a two-transfer maximum; the algorithm has no transfer cap. | `findbus.js` L217 vs `routeFinder.js` `findJourneys` |
| D10 | **`busRoutes.js` router is never mounted**, so its `/search` and `/stops` routes do not exist on the running server (comments in `server.js` imply they do). | no `require("./routes/busRoutes")` anywhere |
| D11 | Root `index.html` meta-refresh to `Frontend/home.html` works for static hosting, but Vercel needs an explicit entry/rewrite config (no root `package.json` / `vercel.json` exists). | root files |

---

## E. Existing PostgreSQL / Supabase compatibility problems

| # | Problem | Evidence |
|---|---|---|
| E1 | **No `ssl` option and no `connectionString`/`DATABASE_URL` support.** Supabase (and Render private networking) require `ssl: { rejectUnauthorized: false }` / `?sslmode=require`. Current `new Pool({user, host, database, password, port})` will fail to connect to Supabase as-is. | `config/db.js` L5–11 |
| E2 | **Only discrete `DB_*` env vars.** Supabase hands out a single pooled URL (`postgresql://postgres.<ref>:…@…pooler.supabase.com:6543/postgres?sslmode=require`). No code path accepts it. | `db.js`, `.env.example` |
| E3 | **Connection failure is only logged, not surfaced.** `pool.connect()` at module load prints an error but the process keeps running; with `DATA_SOURCE=postgres` and a bad URL, every `/api/search` and `/api/stops` returns 500 with `{"error":"Internal Server Error"}` and no clue in the response. | `db.js` L13–21, `server.js` L122–132 |
| E4 | **Schema is applied manually** (`psql -f scripts/schema.sql`). No migration runner, no `npm run db:migrate`. Supabase users would paste it into the SQL editor — fine, but there is no documented step and no idempotency guarantee beyond `IF NOT EXISTS`. | `schema.sql` header comment |
| E5 | **Tests never touch a real database.** `search.test.js` monkey-patches `Module._load` so `config/db` returns JSON-derived rows. The "json == postgres" test therefore proves only that the two *row producers* match — the actual SQL, table names, and types have **never been executed** in this project's history as far as the ZIP shows. | `search.test.js` L42–46, L149–160 |
| E6 | **`importData.js` performance/robustness:** ~3190 individual `INSERT … ON CONFLICT` round-trips inside one transaction (fine at this size, but slow over a WAN pooler); the `catch` block runs `ROLLBACK` on a possibly dead client, which can throw a second unhandled error; `name_bn` is never populated; `pool.end()` runs even on failure (correct) but the process exit code is only set in the outer `.catch`. | `importData.js` L80–93 |
| E7 | **`stops.name_en UNIQUE` blocks any future alias/alias-merge model** (SRS FR-30) unless a separate alias table is added — schema change required (see F). | `schema.sql` L14 |
| E8 | **`buildGraph` does not sort stops by `stop_order` itself** — it relies on row order (SQL has `ORDER BY r.id, rs.stop_order`; the JSON producer relies on array order). Any future query reordering silently corrupts route order. Add `ORDER BY` inside the grouping for safety. | `routeFinder.js` L61–93 |
| E9 | `SERIAL` / `VARCHAR` / `ON DELETE CASCADE` are all Supabase-compatible — **no blocker there**; `schema.sql` otherwise matches `importData.js` and `ROUTE_QUERY` exactly (verified field-by-field). | — |

---

## F. Database schema changes needed

Existing four tables (`buses`, `stops`, `routes`, `route_stops`) are correct and must be kept — `importData.js`, `ROUTE_QUERY`, and the JSON importer all agree with them. Required additions for the target requirements:

1. **`reports`** (requirement 3)
   - `id` (bigserial PK), `report_type` (text/check: wrong_order | missing_stop | missing_service | changed_service | other), `description` (text, enforced 10–1000 chars), optional `stop_name` / `route_id` references (nullable, no cascade from public data), optional `contact` (text), `status` (check: `Pending` default, `Under Review`, `Resolved`), `created_at` (timestamptz default now), `updated_at`, `review_note` (text), `reviewed_by`, `reviewed_at`.
   - Indexes on `(status, created_at)` and `created_at`.
   - Rate-limit bookkeeping: store a salted hash of client IP (not raw IP) or keep an in-memory limiter per SRS FR-22.
2. **`admins`** (or a single `ADMIN_USER`/`ADMIN_PASSWORD_HASH` env var — SRS FR-32 says environment-configured credential; a table is only needed if multiple admins are required).
3. **`admin_sessions`** (if cookie sessions): `id` (random token PK), `admin_id`, `created_at`, `expires_at` (idle timeout). Alternative: stateless signed JWT in an HttpOnly cookie — fewer tables, but then no server-side revocation.
4. **`audit_log`** (SRS FR-33): `id`, `actor`, `action`, `entity_type`, `entity_id`, `before/after` jsonb, `at`. Append-only.
5. **`stop_aliases`** (SRS FR-30): `alias_name` unique, `canonical_stop_id` → `stops(id)`, `approved boolean default false`, `created_by`. Enables alias merging without breaking `stops.name_en UNIQUE`.
6. **Do not** add lat/lng columns yet — the dataset has no coordinates (`coordinate_policy: needs_verification`); adding empty columns invites invented data, which SRS FR-15 forbids.
7. Optional but recommended: `routes.verified_at` / `verified_by` (SRS FR-34), `routes.visibility` (`approved|draft|hidden`) if admin service CRUD (FR-30) is in scope.

---

## G. Missing report and admin functionality

Everything in requirements 3 and 4 is missing. Concretely, Antigravity must add:

**Reports**
- Public form (new page, e.g. `Frontend/report.html`, linked from nav + from the "no route found" state per SRS FR-08): type selector, optional stop/route picker fed by `/api/stops` + `/api/buses`, description textarea with 10–1000 char counter, optional contact field.
- `POST /api/reports` with server-side validation (length, type enum, JSON body ≤16 KB), rate limit 5/hour per client (429), response `{id, status:"Pending", created_at}`. Must never mutate public route data (FR-21).
- CORS/credentials behavior compatible with the admin cookie (see D6).

**Admin**
- Login page + `POST /api/admin/login` (credential from env, scrypt/bcrypt hash, never plaintext), `POST /api/admin/logout`, `GET /api/admin/me`.
- Dashboard page (`Frontend/admin.html`): list/filter reports by status, open a report, set status + note, view contact only when authenticated (privacy rule in SRS §5).
- All `/api/admin/*` routes return `401` without a valid session (SRS FR-32 / TC-ADMIN-01).
- Session cookie: `HttpOnly`, `SameSite=Lax/Strict`, `Secure` in production, idle expiry.
- Audit events written on every status change (FR-33).
- (If in scope per SRS FR-30/35: service CRUD, stop-alias approval, dataset re-import endpoint — these are *larger* than the four stated target requirements; flag them as optional scope to the user.)

**Also missing but claimed by SRS (out of the four stated requirements — confirm scope before implementing):** English/Bangla toggle (FR-14), Levenshtein fuzzy stop suggestions (FR-09), service directory with type/hours (FR-10/13), stop-alias approval UI (FR-30), dataset import reporting (FR-35), interactive map (FR-40).

---

## H. Security issues and deployment blockers

**Security**
1. **No authentication anywhere** — becomes critical the moment admin routes exist; must be built, not configured.
2. **`Access-Control-Allow-Origin: *`** on every response, including future admin responses if not reworked → must become an explicit origin allow-list with `Access-Control-Allow-Credentials: true` for cookies.
3. **No rate limiting, no body size limit, no security headers** (helmet/CSP/X-Content-Type-Options), no request timeouts. `start`/`end` query strings are unbounded (minor DoS on the graph lookup).
4. **No input length validation** server-side on any parameter.
5. **`backend/.env` is inside the ZIP.** It contains only `PORT` and `DATA_SOURCE=json` (no secrets today), but it proves `.env` can leak into archives — ensure gitignore holds and never ship credentials in zips.
6. **`node_modules/` (108 packages) is inside the ZIP** — must not be committed to GitHub.
7. Passwords must be hashed (Node's built-in `crypto.scrypt` avoids a new dependency), secrets only via environment variables on Render/Supabase, and the Supabase service-role key must never be sent to the browser.
8. XSS: frontend already escapes interpolated HTML (`escapeHTML` in `findbus.js`/`busroutes.js`) — keep that pattern for the new report/admin pages; `view-maps.js`/`nearby-stops.js` correctly use `textContent`.

**Deployment blockers (GitHub + Vercel + Render + Supabase)**
| Blocker | Why it blocks |
|---|---|
| `api.js` hardcodes `:8000` (D1/D2) | Frontend on Vercel can never reach Render API |
| No `vercel.json` / root `package.json` | Vercel has no static-site entry or rewrites for `index.html` → `Frontend/` |
| No `render.yaml` / no `engines` in `backend/package.json` | Render start command & Node version unmanaged (`npm start` exists and is correct, but nothing declares it) |
| `db.js` lacks `ssl`/`DATABASE_URL` (E1/E2) | Supabase connection fails |
| No schema migration path documented for Supabase (E4) | Tables never created |
| `/api/buses` file-based (D4) | Half the site ignores the production DB |
| CORS `*` vs cookie auth (D6) | Admin login breaks in production |
| No report/admin code at all (G) | Requirements 3 & 4 unmet |
| No CI/tests in pipeline | `npm test` is the only safety net and it is not wired to anything |

---

## I. Recommended minimum file changes and dependencies

**Modify (keep everything else):**
1. `Frontend/api.js` — API base resolution order: `window.BUS_API_BASE` → injected `config.js`/inline script from a per-environment config → same-origin `/api` (with Vercel rewrite) → legacy `:8000` fallback for local dev only.
2. `index.html` / add `Frontend/config.js` — inject the production API URL (Vercel env → build-free approach: a tiny `config.js` generated at deploy, or Vercel rewrites making `/api/*` same-origin).
3. `backend/server.js` — either (recommended) convert to the already-installed **Express** app so `routes/busRoutes.js` can be mounted and new routers added, or keep raw `http` and add a router dispatcher. Add: `POST /api/reports`, `/api/admin/*`, method-aware 405s, body parsing with size cap, explicit CORS origin list, security headers.
4. `backend/routes/busRoutes.js` — mount it or delete it (currently dead).
5. `backend/config/db.js` — accept `DATABASE_URL` (preferred) *and* legacy `DB_*`; set `ssl: { rejectUnauthorized: false }` when the URL/host requires it; fail fast with a clear message when `DATA_SOURCE=postgres` and the connection is unusable.
6. `backend/scripts/schema.sql` — append the tables from section F (keep existing DDL untouched).
7. `backend/importData.js` — unchanged behavior; optionally batch inserts.
8. `backend/.env.example` — add `DATABASE_URL`, `ADMIN_USER`, `ADMIN_PASSWORD_HASH`, `SESSION_SECRET`, `ALLOWED_ORIGINS`, `NODE_ENV`.
9. `backend/package.json` — add `"engines": {"node": ">=20"}`; add new deps; keep existing scripts.
10. `Frontend/findbus.html` (and nav partials in every page) — add Report link; fix the "two bus changes" copy (D9).
11. `README.md` — correct the React/Google Maps claims and document the new endpoints.

**New files:** `backend/routes/reports.js`, `backend/routes/admin.js`, `backend/middleware/auth.js`, `backend/services/rateLimit.js`, `Frontend/report.html` (+css/js), `Frontend/admin.html` (+css/js), `vercel.json`, `render.yaml` (or documented Render dashboard settings), and a Supabase migration note.

**Dependencies — add:** `express-rate-limit` (or a 30-line in-memory limiter), `helmet` (optional). **Use Node built-ins where possible:** `crypto.scrypt` for password hashing, `crypto.randomBytes` for session tokens — avoids `bcrypt`/`jsonwebtoken`. **Already present and reusable:** `express`, `cors`, `dotenv`, `pg`, `body-parser` (Express 5 has built-in parsing — `body-parser` can be dropped). **Do not add:** any frontend framework, any map SDK (no coordinates exist), ORM (raw `pg` is sufficient at this scale).

**Remove/ignore:** `node_modules/` and `.env` from version control; consider deleting `backend/routes/busRoutes.js` if not mounted.

---

## J. Exact local testing commands (Windows PowerShell)

```powershell
# ---- 0. Extract the ZIP (if not already) ----
Expand-Archive -Path ".\Dhaka-city-bus-roads-finders--main1 (1).zip" -DestinationPath ".\audit" -Force
Set-Location ".\audit\Dhaka-city-bus-roads-finders--main\Dhaka-city-bus-roads-finders--main"

# ---- 1. Backend: install + run the automated suite (no DB needed) ----
cd backend
npm install
npm test                     # node --test tests/search.test.js  → expect 9/9 pass

# ---- 2. Run the API in JSON mode (default .env already has DATA_SOURCE=json) ----
npm start                    # or: npm run dev  (nodemon)  → listens on 0.0.0.0:8000
```
```powershell
# ---- 3. Verify endpoints (new PowerShell window) ----
Invoke-RestMethod http://localhost:8000/api/health
Invoke-RestMethod "http://localhost:8000/api/search?start=Gabtoli&end=Dia%20Bari" | ConvertTo-Json -Depth 6
Invoke-RestMethod http://localhost:8000/api/stops
(Invoke-RestMethod http://localhost:8000/api/buses).total      # → 6
```
```powershell
# ---- 4. Serve the frontend (project root, second terminal) ----
cd ..
python -m http.server 3000        # or: npx serve .
# open http://localhost:3000/  → redirects to Frontend/home.html → "Find Bus"
```
```powershell
# ---- 5. Optional: real PostgreSQL path ----
# createdb dhaka_bus
psql -d dhaka_bus -f backend\scripts\schema.sql
# edit backend\.env: DATA_SOURCE=postgres, DB_* values
cd backend
npm run seed                     # runs importData.js, prints table counts
npm start
Invoke-RestMethod http://localhost:8000/api/health    # → dataSource: "postgres"
```
```powershell
# ---- 6. Optional: Supabase schema (run the contents of schema.sql in the Supabase SQL editor, then) ----
# set DATABASE_URL in backend\.env (after E1 is fixed) and DATA_SOURCE=postgres
```

Expected baseline: `npm test` → `# pass 9 / # fail 0`; health returns `"dataSource": "json"`; Gabtoli→Dia Bari returns 1 transfer with buses `["Asim","Raida"]`.

---

## K. Critical requirements Antigravity must implement in one execution

1. **Do not touch `backend/services/routeFinder.js` behavior or `backend/tests/search.test.js` expectations.** The algorithm in section C is correct, tested, and must remain byte-compatible in its response contract. `npm test` must pass after every change.
2. **Fix API base resolution for Vercel + Render** (D1–D3): production frontend must reach the Render API without a hardcoded `:8000`; provide `window.BUS_API_BASE`/`config.js` injection and/or same-origin rewrites.
3. **Add `POST /api/reports`** with server-side validation (type enum, 10–1000 char description, ≤16 KB body), 5/hour per-client rate limit (429), `Pending` + timestamp persistence, and **no automatic mutation of public route data**.
4. **Add the `reports` table (+ indexes) to `schema.sql`**, plus `audit_log`/`admin_sessions` as needed per section F; keep the existing four tables' DDL unchanged so `importData.js` and `ROUTE_QUERY` keep working.
5. **Add secure admin authentication:** env-configured credential, hashed (`crypto.scrypt`), session cookie `HttpOnly`/`SameSite`/`Secure`-in-prod with idle expiry; every `/api/admin/*` route returns 401 when unauthenticated; login/logout audit.
6. **Add admin report-management dashboard:** list/filter reports, change status (`Pending → Under Review → Resolved`) with a note, reviewer + timestamp recorded, contact details visible only to authenticated admins.
7. **Rework CORS:** explicit allowed origins (Vercel domain) + `Allow-Credentials` for the admin cookie; keep public GET endpoints usable from the deployed frontend.
8. **Make the database actually usable in production:** `DATABASE_URL` + TLS support in `config/db.js` (E1/E2), clear failure messages (E3), and a documented Supabase migration step (E4).
9. **Unify the data path:** `/api/buses` must respect `DATA_SOURCE` (D4) so all pages — search, autocomplete, bus routes, nearby stops, view maps — reflect the same source of truth once admins can edit data.
10. **Add deployment configuration:** `vercel.json` (static routing + `/api` rewrite or explicit API origin), `render.yaml`/start command + `engines` field, gitignore hygiene (no `node_modules/`, no `.env`).
11. **Add the two missing UI pages** (`report.html`, `admin.html`) with nav links on all pages, following the existing vanilla HTML/CSS/JS + `escapeHTML` pattern — no framework.
12. **Fix the contradictions:** mount or delete `busRoutes.js`; correct the "maximum of two bus changes" copy; correct README's React / interactive-map claims; treat `Documents/` as requirements, not as a description of the current code.
13. **Do not invent data.** No coordinates, fares, times, Bangla stop names, or new bus routes may be fabricated — the dataset has none, and SRS FR-15 forbids guessing.
14. **Verify before finishing:** `cd backend && npm test` green; PowerShell smoke checks in section J pass against both `DATA_SOURCE=json` and `DATA_SOURCE=postgres`; a report submitted from the UI appears as `Pending` in the admin dashboard; an unauthenticated call to any `/api/admin/*` returns 401.

---

*All findings above are grounded in the uploaded files. Items marked as unverified: behavior against a real PostgreSQL/Supabase instance (tests stub the pool), and anything in `Documents/` that has no corresponding code (treated as missing, not as existing).*
