# Deployment Guide — Dhaka Bus Route Finder

This guide walks you through connecting **Supabase PostgreSQL**, pushing safely to **GitHub**, deploying the backend to **Render**, and deploying the frontend to **Vercel**.

---

## 1. Supabase PostgreSQL Setup & SQL Migration

Your Supabase project `dhaka-bus-finder` (Northeast Asia — Tokyo) is already created. Now create the tables and load the verified dataset:

1. Open your project in the **Supabase Dashboard** → click **SQL Editor** in the left sidebar → click **New query**.
2. Open the file **`backend/scripts/SUPABASE_SETUP.sql`** from this repository.
3. Copy the **entire contents** of `backend/scripts/SUPABASE_SETUP.sql` and paste it into the Supabase SQL Editor.
4. Click the **Run** button (or press `Ctrl+Enter`).
   - This creates `buses`, `stops`, `routes`, `route_stops`, `reports`, `admin_sessions`, and `audit_log` (with safe `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` migrations if any table already existed), disables RLS for these backend-only tables, and idempotently seeds all **6 buses**, **10 routes**, **89 unique stops**, and **187 route-stop links**.
5. **Verify tables and counts:** Run these verification queries in a new SQL Editor tab:
   ```sql
   SELECT table_name
   FROM information_schema.tables
   WHERE table_schema = 'public'
   ORDER BY table_name;

   SELECT COUNT(*) AS buses FROM buses;         -- expect 6
   SELECT COUNT(*) AS routes FROM routes;       -- expect 10
   SELECT COUNT(*) AS stops FROM stops;         -- expect 89
   SELECT COUNT(*) AS links FROM route_stops;   -- expect 187
   ```
6. *(Alternative CLI seed if you only ran `backend/scripts/schema.sql`)*:
   Set `DATABASE_URL` in `backend/.env` and run from `backend/`:
   ```powershell
   npm.cmd run seed
   ```
7. **Get your `DATABASE_URL` for Render:**
   - In Supabase Dashboard, click **Connect** (top bar) → choose **Transaction pooler** (recommended for Render / IPv4 compatibility, port `6543`).
   - Copy the URI, replace `[YOUR-PASSWORD]` with your database password, and append `?sslmode=require` if not already present:
     ```
     postgresql://postgres.<your-project-ref>:<your-db-password>@aws-0-ap-northeast-1.pooler.supabase.com:6543/postgres?sslmode=require
     ```
   - Never commit this connection string to GitHub or place any Supabase key in `Frontend/`.

---

## 2. Generate Admin Password Hash & Session Secret

Never store a plaintext admin password in `.env` or Render. On your machine in PowerShell:

```powershell
cd backend
npm.cmd run hash-password
```

Enter your chosen strong admin password (at least 8 characters). The script prints:
- `ADMIN_PASSWORD_HASH=scrypt$<salt>$<hash>`
- `SESSION_SECRET=<64-hex-characters>`

Save both values for Render (and optionally `backend/.env` for local testing).

---

## 3. Push the Project to GitHub

1. Verify `.gitignore` excludes secrets and dependencies (`.env`, `backend/.env`, `node_modules/`, `backend/node_modules/`, `backend/data/reports.json`, `backend/data/audit_log.json`).
2. From the project root in PowerShell:
   ```powershell
   git init
   git status
   ```
   Confirm `backend/.env` and `node_modules` are **NOT** listed in `git status`.
3. Commit and push to your GitHub repository:
   ```powershell
   git add .
   git commit -m "Upgrade Dhaka Bus Route Finder with Supabase, reports, admin CRUD, and deployment config"
   git branch -M main
   git remote add origin https://github.com/<YOUR-GITHUB-USERNAME>/<YOUR-REPO-NAME>.git
   git push -u origin main
   ```

---

## 4. Deploy Backend to Render

1. Log in to [Render](https://render.com) → **New +** → **Web Service** → connect your GitHub repository.
   *(Or use Blueprints with the included `render.yaml`.)*
2. Configure the service settings:
   - **Root Directory:** `backend`
   - **Runtime:** `Node`
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
   - **Health Check Path:** `/api/health`
3. Add these **Environment Variables** in Render (replace placeholders with your real values):

   | Variable | Value |
   |---|---|
   | `NODE_ENV` | `production` |
   | `DATA_SOURCE` | `postgres` |
   | `DATABASE_URL` | Your Supabase Transaction Pooler URL (`...?sslmode=require`) |
   | `ALLOWED_ORIGINS` | `https://<YOUR-VERCEL-PROJECT>.vercel.app` (update after Step 5) |
   | `ADMIN_USER` | `admin` (or your preferred admin username) |
   | `ADMIN_PASSWORD_HASH` | `scrypt$...` generated in Step 2 |
   | `SESSION_SECRET` | Random 64-char hex string generated in Step 2 |

4. Click **Create Web Service**. Once deployed, copy your Render URL, e.g. `https://<YOUR-RENDER-SERVICE>.onrender.com`.

---

## 5. Deploy Frontend to Vercel

1. Edit **`Frontend/config.js`** and set `window.BUS_API_BASE` to your live Render backend `/api` URL:
   ```js
   window.BUS_API_BASE = "https://<YOUR-RENDER-SERVICE>.onrender.com/api";
   ```
   Commit and push that change to GitHub:
   ```powershell
   git add Frontend/config.js
   git commit -m "Point Frontend/config.js to Render backend API"
   git push
   ```
2. Log in to [Vercel](https://vercel.com) → **Add New…** → **Project** → import your GitHub repository.
3. Project settings:
   - **Framework Preset:** `Other` (no build step)
   - **Root Directory:** `.` (repository root — uses `vercel.json` to redirect `/` to `/Frontend/home.html`)
   - **Build Command:** *(leave empty)*
   - **Output Directory:** *(leave empty)*
4. Deploy. Vercel will assign a URL such as `https://<YOUR-VERCEL-PROJECT>.vercel.app`.
5. Go back to **Render → Environment Variables**, set `ALLOWED_ORIGINS` to `https://<YOUR-VERCEL-PROJECT>.vercel.app` (comma-separated if you also have a custom domain, with **no trailing slash**), and let Render redeploy.

---

## 6. Live Website Verification (PowerShell & Browser)

Replace `<YOUR-RENDER-URL>` and `<YOUR-VERCEL-URL>` with your deployed URLs:

```powershell
# 1. Backend health & Supabase mode
Invoke-RestMethod "https://<YOUR-RENDER-URL>/api/health"
# Expected: success = True, dataSource = "postgres"

# 2. Route search from Supabase
Invoke-RestMethod "https://<YOUR-RENDER-URL>/api/search?start=Gabtoli&end=Dia%20Bari" | ConvertTo-Json -Depth 6

# 3. Protected admin route must reject unauthenticated requests (401)
try {
  Invoke-RestMethod "https://<YOUR-RENDER-URL>/api/admin/reports"
} catch {
  $_.Exception.Response.StatusCode.value__   # Expected: 401
}
```

In your browser at `https://<YOUR-VERCEL-URL>/`:
1. Open **Find Bus**, search `Gabtoli` → `Dia Bari`, verify 1 transfer (`Asim` → `Raida`).
2. Open **Bus Routes**, **Nearby Stops**, and **View Map** — confirm all 6 buses / 10 routes load.
3. Open **Report**, submit a test report, confirm it returns an ID and `pending` status.
4. Open **Admin** (`Frontend/admin.html`), sign in with your admin username/password:
   - Confirm your test report appears with `Pending` status.
   - Change its status to `Under Review` or `Resolved` with a note, save, and refresh to confirm persistence in Supabase.
   - Test adding/editing/deleting a temporary stop or bus and verify it updates the **Audit Log** tab.
   - Click **Log Out** and verify refreshing returns to the Sign In screen.

---

## 7. Common Errors & Solutions

| Error | Cause & Fix |
|---|---|
| CORS error in browser console on Vercel | Ensure `ALLOWED_ORIGINS` on Render matches your exact Vercel origin (e.g. `https://my-app.vercel.app`) with **no trailing slash**. |
| Admin login succeeds but refreshing logs out | `HttpOnly` cookies between Vercel and Render require `NODE_ENV=production` on Render (`SameSite=None; Secure`) and `credentials: "include"` (already in `Frontend/api.js`). Also ensure `ALLOWED_ORIGINS` is set explicitly (not `*`). |
| `ENETUNREACH` or IPv6 error connecting Render to Supabase | Use Supabase's **Transaction Pooler** connection string (port `6543`, `...pooler.supabase.com`) instead of the direct IPv6 `db.<ref>.supabase.co:5432` host. |
| `503 Admin login is not configured` | Set `ADMIN_PASSWORD_HASH` (or `ADMIN_PASSWORD`) and `SESSION_SECRET` in Render Environment Variables. |
| `409 Cannot delete stop ... used by N route(s)` | Intentional data-integrity guard: remove the stop from those routes under **Buses & Routes** first before deleting the stop. |
| `429 Too many reports` | Public rate limit is 5 report submissions per hour per IP. Wait or test from a different client. |
