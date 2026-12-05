# Dhaka Bus Route Finder 🚌

A full-stack public transit route finder for Dhaka city built with **Vanilla HTML/CSS/JavaScript** on the frontend, **Node.js + Express** on the backend, and **PostgreSQL (Supabase)** for persistence.

---

## 1. Architecture Overview

```
Browser
  → Static Frontend (Vercel — Frontend/*.html, CSS, vanilla JS)
  → REST API (Render — Node.js / Express in backend/)
  → Database (Supabase PostgreSQL, or local JSON mode for dev/tests)
```

### Key Features Implemented

1. **Smart Bus Route Finder (`Frontend/findbus.html`)**
   - Dijkstra-based route search (`backend/services/routeFinder.js`) supporting direct and multi-transfer journeys.
   - Ranks journeys by **fewest bus changes first**, then **fewest stops travelled** (up to 10 options).
   - Case- and whitespace-insensitive stop matching with live autocomplete (`Frontend/stop-suggestions.js`).
   - Preserves the verified dataset (6 buses, 10 routes, 89 unique stops).

2. **Bus, Route & Stop Directory (`Frontend/busroutes.html`, `nearby-stops.html`, `view-maps.html`)**
   - Reads from the same active `DATA_SOURCE` (`postgres` or `json`) as route search so all pages stay consistent.
   - Backend-powered search (`GET /api/buses/search?q=...`) and flat route listing (`GET /api/routes`).
   - **Data honesty:** The dataset contains no verified GPS coordinates or direction flags, so routes are bidirectional and `View Map` renders an ordered schematic stop diagram (with optional outbound Google Maps directions links).

3. **Customer Report System (`Frontend/report.html`)**
   - No login required to report wrong stop order, missing stops, missing buses, changed service info, or other issues.
   - Optional bus, route, stop name, reporter name, and contact fields.
   - Server-side validation (10–1000 char description), 16 KB JSON body limit, and 5 submissions/hour per client rate limit (`429`).
   - Public submissions are stored with status `pending` and **never** automatically alter bus or route data.

4. **Secure Admin Dashboard (`Frontend/admin.html`)**
   - Protected by `crypto.scrypt` salted password hashing (`ADMIN_PASSWORD_HASH`) and `HttpOnly` signed session cookies (with `SameSite=None; Secure` in production and server-side session revocation in `admin_sessions`).
   - Every `/api/admin/*` route returns HTTP `401` when unauthenticated.
   - **Customer Reports:** Filter by status (`Pending`, `Under Review`, `Resolved`, `Dismissed`), view customer contact (admin-only), add review notes, and record reviewer + review timestamp.
   - **Bus, Route & Stop Management:** Add, edit, and safely delete buses, routes (with ordered stops), and stops. Deleting a stop currently used by any route is blocked (`409`) to prevent route corruption.
   - **Audit Log:** Append-only trail (`audit_log`) of admin logins, logouts, report reviews, and catalog changes.

> **Note on `Documents/`:** The files in `Documents/` (`SRS.md`, `Test_Plan.md`, `Test_Cases.md`, `User_Manual.md`) are earlier aspirational planning documents that mention unbuilt items (such as React/Vite, Bangla translations, Levenshtein fuzzy search, and GPS coordinates). Refer to this `README.md` and [DEPLOYMENT.md](DEPLOYMENT.md) for the actual implemented system.

---

## 2. Project Structure

```
.
├── index.html                      # Redirects to Frontend/home.html
├── vercel.json                     # Vercel static redirects & security headers
├── render.yaml                     # Render backend service blueprint
├── README.md                       # Project overview & local setup
├── DEPLOYMENT.md                   # Step-by-step Supabase, GitHub, Render & Vercel guide
├── .gitignore
├── Frontend/
│   ├── config.js                   # Production API base URL (window.BUS_API_BASE)
│   ├── api.js                      # Shared fetch client (window.busApi, credentials: include)
│   ├── home.html, about.html
│   ├── findbus.html / .css / .js
│   ├── stop-suggestions.js
│   ├── busroutes.html / .css / .js
│   ├── nearby-stops.html / .css / .js
│   ├── view-maps.html / .css / .js
│   ├── report.html / .css / .js
│   └── admin.html / .css / .js
└── backend/
    ├── server.js                   # Express app, CORS, security headers, 16KB cap
    ├── package.json                # Node >= 20 engine & scripts
    ├── .env.example                # Safe environment variable template
    ├── importData.js               # Idempotent JSON -> PostgreSQL importer
    ├── config/db.js                # pg Pool supporting DATABASE_URL (SSL) & DB_*
    ├── data/dhaka_bus_routes.json  # Verified 6 buses / 10 routes / 89 stops dataset
    ├── routes/
    │   ├── busRoutes.js            # GET /api/search, GET /api/stops
    │   ├── catalogRoutes.js        # GET /api/buses, /buses/search, /routes, POST /routes/search
    │   ├── reportRoutes.js         # POST /api/reports
    │   └── adminRoutes.js          # /api/admin/* (auth, reports, buses, routes, stops, audit)
    ├── services/
    │   ├── routeFinder.js          # Dijkstra route-finding engine (preserved)
    │   ├── catalog.js              # Unified catalog & admin CRUD
    │   ├── reportsStore.js         # Report validation, rate limit & storage
    │   ├── adminAuth.js            # scrypt verification, HMAC + DB session cookies
    │   └── auditLog.js             # Admin audit trail
    ├── scripts/
    │   ├── schema.sql              # Complete PostgreSQL DDL & safe migrations
    │   ├── SUPABASE_SETUP.sql      # One-shot Supabase schema + dataset seed SQL
    │   ├── seed.js                 # Runs importData.js
    │   └── hashPassword.js         # CLI tool to generate ADMIN_PASSWORD_HASH
    └── tests/
        ├── search.test.js          # 9 core route-finding & frontend VM tests
        └── phase2.test.js          # API, report, rate-limit, auth & admin CRUD tests
```

---

## 3. Local Development (Windows PowerShell)

### Prerequisites
- Node.js `>= 20` and `npm` (or `npm.cmd` in PowerShell if execution policy blocks `npm.ps1`)
- Python 3 (or `npx serve`) to serve static frontend files locally

### 1. Install Backend Dependencies
```powershell
cd backend
npm.cmd install
```

### 2. Configure Environment Variables
```powershell
Copy-Item .env.example .env
```
Generate an admin password hash and session secret:
```powershell
npm.cmd run hash-password
```
Paste the printed `ADMIN_PASSWORD_HASH=...` and `SESSION_SECRET=...` into `backend/.env`.
- For local testing without a database, keep `DATA_SOURCE=json`.
- To connect to Supabase PostgreSQL locally, set `DATA_SOURCE=postgres` and set `DATABASE_URL=...`.

### 3. Run Automated Tests
```powershell
cd backend
npm.cmd test
```

### 4. Start Backend and Frontend Locally
**Terminal 1 (Backend on port 8000):**
```powershell
cd backend
npm.cmd start
```

**Terminal 2 (Frontend on port 3000, from project root):**
```powershell
python -m http.server 3000
```
Open `http://localhost:3000/` in your browser.

### 5. Quick PowerShell Smoke Checks
```powershell
Invoke-RestMethod http://localhost:8000/api/health
Invoke-RestMethod "http://localhost:8000/api/search?start=Gabtoli&end=Dia%20Bari" | ConvertTo-Json -Depth 6
Invoke-RestMethod http://localhost:8000/api/stops
(Invoke-RestMethod http://localhost:8000/api/buses).total
```

---

## 4. API Summary

| Method & Path | Auth | Purpose |
|---|---|---|
| `GET /api/health` | Public | Server health and active `dataSource` |
| `GET /api/buses` | Public | Full bus & route catalog from active `DATA_SOURCE` |
| `GET /api/buses/search?q=...` | Public | Search buses, routes, and stops (min 2 chars) |
| `GET /api/routes` | Public | Flat list of all routes and ordered stops |
| `GET /api/stops` | Public | Sorted canonical stop names |
| `GET /api/search?start=&end=` | Public | Ranked journey search (and `POST /api/routes/search`) |
| `POST /api/reports` | Public | Submit customer report (16 KB cap, 5/hr rate limit) |
| `POST /api/admin/login` | Public | Sign in and set `HttpOnly` session cookie |
| `POST /api/admin/logout` | Cookie/Bearer | Revoke session and clear cookie |
| `GET /api/admin/me` | Admin (`401`) | Verify active admin session |
| `GET /api/admin/reports` | Admin (`401`) | List customer reports (optional `?status=`) |
| `PATCH /api/admin/reports/:id` | Admin (`401`) | Update report status, note, reviewer & timestamp |
| `GET/POST/PATCH/DELETE /api/admin/buses` | Admin (`401`) | Manage buses safely |
| `POST/PATCH/DELETE /api/admin/routes` | Admin (`401`) | Manage routes and ordered stop links |
| `GET/POST/PATCH/DELETE /api/admin/stops` | Admin (`401`) | Manage stops (blocks deleting stops used by routes) |
| `GET /api/admin/audit-logs` | Admin (`401`) | View admin audit trail |

---

## 5. Deployment

See **[DEPLOYMENT.md](DEPLOYMENT.md)** for the complete step-by-step guide covering Supabase SQL migrations, GitHub push, Render backend deployment, Vercel frontend deployment, and live verification.
