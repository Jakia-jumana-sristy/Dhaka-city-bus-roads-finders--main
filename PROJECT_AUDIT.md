# Project audit — Dhaka Bus Route Finder

**Date:** 5 December 2026  
**Scope:** Phase 1 inspection only. No application code was changed.  
**Folder inspected:** `Dhaka-city-bus-roads-finders--main` (the extracted project next to the ZIP).

This file records what is actually in the project, what was tested, and what is still missing. A feature is marked broken only when the code was read or a test was run.

---

## 1. What this project already is

This is a small website that helps someone find a Dhaka bus journey between two stop names.

It is **not** a React app, even though the README mentions React. The pages are plain HTML, CSS, and JavaScript. There is no frontend `package.json` and no frontend build step.

The backend is a Node.js program. It uses Node’s built-in web server. Express is installed, but the running server does not use it.

Bus data lives in one JSON file:

`backend/data/dhaka_bus_routes.json`

There is also a PostgreSQL schema and an import script, but the current local settings do **not** use a database.

There is **no Git repository** in this folder (no `.git` directory). Nothing has been pushed anywhere from this copy.

---

## 2. Existing project structure

```
Dhaka-city-bus-roads-finders--main/
├── index.html                  Redirects to Frontend/home.html
├── package-lock.json           Empty lockfile. There is no root package.json.
├── README.md                   Setup guide. Partly out of date (says React).
├── .gitignore                  Ignores .env and node_modules
├── .devcontainer/
│   └── devcontainer.json       Forwards port 8000 (Codespaces)
├── Documents/
│   ├── SRS.md                  Requirements write-up (does not match this code)
│   ├── Test_Cases.md           Planned tests for features that are not in this code
│   ├── Test_Plan.md            Says those tests were not executed
│   └── User_Manual.md          Describes reports and admin that are not in this code
├── Frontend/                   Static website (no npm project)
│   ├── home.html, stylej.css, scriptj.js
│   ├── about.html
│   ├── findbus.html, findbus.css, findbus.js
│   ├── busroutes.html, busroutes.css, busroutes.js
│   ├── nearby-stops.html, nearby-stops.css, nearby-stops.js
│   ├── view-maps.html, view-maps.css, view-maps.js
│   ├── api.js                  Talks to the backend
│   └── stop-suggestions.js     Stop-name dropdown on Find Bus
└── backend/
    ├── server.js               The real API (Node http, not Express)
    ├── package.json            Scripts: start, dev, seed, test
    ├── package-lock.json
    ├── importData.js           Loads JSON into PostgreSQL
    ├── .env                    Local settings only (see section 6)
    ├── .env.example
    ├── .gitignore
    ├── config/db.js            PostgreSQL pool (used only for import / postgres mode)
    ├── data/dhaka_bus_routes.json
    ├── routes/busRoutes.js     Express router. Not connected to server.js
    ├── services/routeFinder.js Route search logic
    ├── scripts/schema.sql      PostgreSQL tables
    └── scripts/seed.js         Runs importData.js
```

`backend/node_modules/` is present (dependencies are already installed). It should stay out of GitHub. The original ZIP also contains `node_modules`, which makes the ZIP large.

Every source file above was opened or counted. CSS files were inventoried (they exist and are linked from the pages). Individual CSS rules were not visually checked in a browser in this phase.

---

## 3. Existing features (what the code actually does)

### Pages

| Page | What it does |
|---|---|
| Home | Introduction and links to Find Bus, Bus Routes, Nearby Stops, View Map, About |
| Find Bus | User types two stop names. The page calls the backend and shows journeys, including transfers |
| Bus Routes | Loads all buses from the API, then filters them in the browser by name, route, or stop |
| Nearby Stops | Loads all buses, then shows which routes include a chosen stop name. It does **not** use GPS |
| View Map | Shows the stop list for a chosen route in order. It is a diagram, not a real map |
| About | Short project description |

Navigation, a mobile menu button, empty states, and simple error text are already on these pages.

### Backend API that really exists

| Method and path | What it does | Checked |
|---|---|---|
| `GET /` | Short JSON message listing the endpoints | Read in `server.js` |
| `GET /api/health` | `{ success: true, dataSource: "json" }` | Called on a running server |
| `GET /api/buses` | Returns the 6 buses from the JSON file | Called on a running server |
| `GET /api/stops` | Sorted stop names used by the route graph | Covered by `npm test` |
| `GET /api/search?start=&end=` | Journey search. 400 if input is missing or both stops are the same. 404 if a stop name is unknown | Called live, and covered by `npm test` |

Search ranking (in `routeFinder.js`):

1. Fewer bus changes first.
2. Then fewer stops.
3. At most 10 different journey options.
4. A change between two routes of the same company still counts as a change.
5. Every route is treated as running in both directions. The dataset has no direction field.

Example that works today: Gabtoli → Dia Bari is one change (Asim, then Raida at Kuril Bishwa Road).

### Dataset already in the project

File: `backend/data/dhaka_bus_routes.json` (version 0.2.0).

| Item | Count |
|---|---|
| Bus companies | 6 (Raida, Asim, Alif, Dhaka Chaka, Anabil, Akik) |
| Routes | 10 (`R001`–`R010`) |
| Stop listings | 187 |
| Unique stop names | 89 |

There are **no latitude or longitude values**. `coordinate_policy.latitude` and `longitude` are `null`. The file says coordinates must be verified before using map directions.

These records were not invented during this audit. They are the file that shipped with the project.

### Database pieces that exist, but are not in use right now

`backend/scripts/schema.sql` creates:

- `buses`
- `stops` (English name is unique; optional Bangla name column is unused)
- `routes`
- `route_stops`

`backend/importData.js` can load the JSON file into those tables. `npm run seed` runs that importer.

`backend/.env` currently says `DATA_SOURCE=json`, so the running API reads the JSON file and does not open PostgreSQL.

---

## 4. What was tested in this phase

Commands were run on this Windows machine (Node v26.13.0, npm 11.20.0).

| Check | Result |
|---|---|
| `cd backend` then `npm test` | **Passed.** 9 tests, 0 failed, about 8 seconds. Tests cover route logic, API validation, and a simulated Find Bus page |
| Started `node server.js` with the existing `.env` (`DATA_SOURCE=json`) | Server printed: backend on port 8000, 6 buses, source `json` |
| `GET http://127.0.0.1:8000/api/health` | `success: true`, `dataSource: "json"` |
| `GET /api/buses` | `success: true`, `total: 6` |
| `GET /api/search?start=Gabtoli&end=Dia%20Bari` | `success: true`, 1 transfer, path starts at Gabtoli and ends at Dia Bari |
| `GET /api/search?start=Nope&end=Gabtoli` | HTTP **404** |
| `GET /api/reports` | HTTP **404** (endpoint does not exist) |
| PostgreSQL connection | **Not tested.** `.env` has no database password and no `DATABASE_URL` |
| Supabase | **Not tested.** There is no Supabase configuration |
| Browser click-through of the website | **Not done in this phase** |
| Frontend production build | **Not applicable.** There is no frontend build script |

The server was stopped after the smoke test.

The automated tests force the PostgreSQL code path and replace the database with rows built from the same JSON file. They prove the search code matches that file. They do **not** prove a real PostgreSQL or Supabase server is connected.

---

## 5. What is working

- Local JSON mode starts and answers health, bus list, and route search.
- Direct routes and one-change routes are calculated in `routeFinder.js`.
- Find Bus is wired to `GET /api/search` through `Frontend/api.js` (confirmed by the frontend simulation inside `npm test`, not by a browser).
- Bus Routes, Nearby Stops, View Map, and the Find Bus suggestions all call `GET /api/buses`.
- Unknown stop names are rejected by the API.
- The Find Bus page escapes text before putting it into the page, which avoids a simple HTML injection in the result cards.
- `.gitignore` already ignores `.env` and `node_modules`.
- The local `.env` does **not** contain a database password or a Supabase key. It only sets `PORT=8000` and `DATA_SOURCE=json`.

---

## 6. What is broken, missing, or misleading

### 6.1 Documentation describes a different product

`Documents/SRS.md`, `User_Manual.md`, and `Test_Cases.md` say these things are already implemented:

- customer reports
- admin login and an admin report dashboard
- Bangla / English language switch
- stop aliases
- React and Vite
- endpoints such as `GET /api/journeys`, `GET /api/services`, and `POST /api/reports`

None of those files or endpoints exist in this folder. `Documents/Test_Plan.md` itself says that plan was not run against the current build.

The README is closer to the real code, but it still says the frontend is React.js.

### 6.2 Required features that are not in the code

| Required feature | Current state |
|---|---|
| Bus route search (input → API → data → result) | **Present** for stop-name search, using the JSON file. Not yet using Supabase |
| Customer report form saved in a database | **Missing.** No report page, no `POST /api/reports`, no `reports` table |
| Admin page to view reports and change status | **Missing.** No login, no `GET` or `PATCH /api/admin/reports` |
| Bus information from the database | **Partial.** The list comes from the API, but the API reads the JSON file. The search box on Bus Routes filters in the browser. There is no `GET /api/buses/search` |
| Supabase PostgreSQL | **Missing** |
| Deployment files for Vercel, Render, and GitHub | **Missing.** No `vercel.json`, no Render config, no git repo |

### 6.3 Backend structure problems (confirmed by reading the code)

1. **Express is unused.** `package.json` depends on `express`, `cors`, and `body-parser`. `server.js` never loads them. `backend/routes/busRoutes.js` is an Express router and is never `require`d by `server.js`. The live API is only the `http.createServer` block in `server.js`.

2. **`GET /api/buses` always reads the JSON file**, even if `DATA_SOURCE=postgres`. Search can use PostgreSQL, but the bus list cannot. With today’s `.env` both use JSON, so they match. They would drift if the database were edited later.

3. **`config/db.js` connects as soon as it is loaded** and only prints an error if PostgreSQL is down. It does not read `DATABASE_URL`. It expects `DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, and `DB_PORT`. Those keys are in `.env.example` only. They are not in the current `.env`.

4. **No request-body handling.** The server never reads POST bodies. Reports cannot be added without new code.

5. **CORS is `Access-Control-Allow-Origin: *`.** That is acceptable for a public read-only demo. It is too open once an admin login exists. There is no setting for a deployed frontend address.

6. **The frontend API address is hard-coded** in `Frontend/api.js` to `http://<same-host>:8000/api` (or a Codespaces port rewrite). A Vercel site and a Render API will be on different hosts. The page would call the wrong server unless `window.BUS_API_BASE` is set. There is no frontend `.env` today.

### 6.4 Database gaps

The SQL file is a reasonable start for buses, stops, routes, and route stops. It does **not** include:

- `reports`
- `admin_users`
- Row Level Security (Supabase needs this)
- a `DATABASE_URL` connection style (Supabase’s usual connection string)

`stops.name_bn` exists in SQL and is never filled by `importData.js`.

PostgreSQL import was **not** run. No local Postgres password was available, and claiming that `schema.sql` runs cleanly on Supabase would be a guess.

### 6.5 Security notes (from the code, not from a penetration test)

- No admin endpoints exist, so they are not accidentally public. They also cannot be used yet.
- No passwords are stored in frontend files.
- No Supabase service-role key is present.
- `backend/.env` is git-ignored and has no secret in it. It should still never be uploaded.
- The ZIP includes `node_modules` and `backend/.env`. Do not commit either.
- Report rate limits, admin sessions, and password hashing are described in the SRS and are **not** in this code.

### 6.6 Product gaps that are real, but not crashes

- **“Use My Location”** on Find Bus stores GPS coordinates, then the search refuses them. The code says the dataset has no coordinates to match. The button looks like it works and then shows an error.
- **View Map** does not draw Google Maps. Find Bus can open a Google Maps directions link. That link uses Google’s own transit guess. It is not guaranteed to follow this dataset. The JSON file says coordinates are not verified.
- The “no route” message on Find Bus says results are limited to two bus changes. `routeFinder.js` does not cap transfers at two. On this small dataset every stop pair still has some path (the tests check that), so this message is rarely shown. The wording is still wrong.
- The home page is a clear introduction. There is no Report button.
- Bus Routes search is useful, but it is not a separate backend search.

### 6.7 Things that are unnecessary or duplicated

| Item | Why it is extra |
|---|---|
| `backend/routes/busRoutes.js` | Duplicates `/search` and `/stops`, and nothing loads it |
| Root `package-lock.json` | Lockfile with an empty package list and no root `package.json` |
| `Documents/*.md` feature claims | Describe a larger app that is not in this folder. Keep them as old notes, or rewrite them after the real features exist |
| `backend/node_modules` inside the ZIP | Should be installed with `npm install`, not stored in GitHub |

No source file was judged safe to delete in this phase.

---

## 7. How this compares with the three required full-stack features

A full-stack feature here means:

**user input → page → backend API → database → API response → page.**

| Feature | Today | Gap |
|---|---|---|
| 1. Route search | Works against the JSON file. Transfer search works | Move the same search onto Supabase, keep the existing ranking code, and make the API address work after deployment |
| 2. Customer reports + admin | Not started | New form, `POST /api/reports`, `reports` table, admin login, admin list, and status update. Admin routes must reject logged-out users |
| 3. Bus information search | List is loaded from the API, then filtered in the browser | Add a real backend search that reads the database, and keep the page honest when nothing matches |

The existing route-finding code in `services/routeFinder.js` should be kept. It is tested and it works. Replacing it with a new algorithm is not necessary.

---

## 8. Proposed development plan (waiting for approval)

No application code will be changed until you approve this plan.

### Stage A — Keep the working search, reshape the API

- Keep `routeFinder.js`, the JSON dataset, and the current pages.
- Make `server.js` an Express app (the package is already installed) and mount clear routes:
  - `GET /api/health`
  - `GET /api/routes` (route list; can sit beside the current `/api/buses`)
  - `POST /api/routes/search` (and keep `GET /api/search` so the current page does not break during the move)
  - `GET /api/buses`
  - `GET /api/buses/search`
  - `POST /api/reports`
  - `GET /api/admin/reports`
  - `PATCH /api/admin/reports/:id`
- Teach `GET /api/buses` to use the same data source as search, so JSON mode and database mode cannot disagree.

### Stage B — Supabase schema

- Add `SUPABASE_SETUP.sql` based on the current `schema.sql`, plus `reports` and a small admin check.
- Do **not** invent extra bus rows. Load the existing 6 buses / 10 routes.
- Put secrets only in `backend/.env` (git-ignored) and `backend/.env.example` (placeholders only).
- The website will keep working in JSON mode if Supabase is not configured yet, and will use Supabase when `DATABASE_URL` is set.

### Stage C — Reports and admin

- Add a Report button and form (name, category, description, optional contact).
- Validate on the page and again on the server.
- Save rows in `reports`.
- Add an admin page that requires a login. Ordinary visitors will not see other people’s reports.
- Admin auth will use an environment variable (a secret you set), not a password written in the source code.

### Stage D — Frontend polish

- Keep the current green / Dhaka Bus Route look.
- Add loading, success, and error messages where a request can fail.
- Point `api.js` at a configurable API address so Vercel can call Render.
- Leave “Use My Location” as a stop-name search unless real coordinates are added later. The dataset does not have them, and this project will not invent them.

### Stage E — Test, then write the deployment guide

- Re-run `npm test`.
- Call every new endpoint, including bad input and a logged-out admin request (that one must fail).
- Write `TESTING_REPORT.md` with pass, fail, and “could not test” items.
- Add `README.md`, `DEPLOYMENT_GUIDE.md`, and deployment settings for GitHub, Vercel, Render, and Supabase.
- Do **not** push to GitHub unless you explicitly ask.

### What this plan will not do

- It will not delete the current bus data.
- It will not claim the live website is deployed before you connect your own accounts.
- It will not put the Supabase service-role key in frontend code.

---

## 9. Files that were not “skipped”

| File | Why it matters |
|---|---|
| All HTML, JS, CSS under `Frontend/` | These are the whole website |
| `backend/server.js`, `routeFinder.js`, `busRoutes.js`, `db.js`, `importData.js`, `schema.sql`, `seed.js` | These are the whole backend |
| `dhaka_bus_routes.json` | This is the only bus dataset |
| `backend/package.json` and both `.env` files | Scripts and configuration |
| `README.md` and all four files in `Documents/` | They disagree with the code; that disagreement is itself a finding |
| `.gitignore`, `.devcontainer/devcontainer.json`, root `package-lock.json` | Deployment and clutter |
| `backend/node_modules/` | Installed libraries. Not reviewed file by file. Not part of the application |

---

## 10. Short conclusion

The route finder already works on your computer in JSON mode: health check, bus list, and Gabtoli → Dia Bari search all succeeded, and the 9 automated tests passed.

Reports, admin, Supabase, and deployment setup are not in this project yet. Several documents describe them as finished. Those documents are ahead of the code.

The safest next step is to keep the tested route finder, add the missing report and bus-search APIs, and connect PostgreSQL through Supabase without throwing away the current pages.
