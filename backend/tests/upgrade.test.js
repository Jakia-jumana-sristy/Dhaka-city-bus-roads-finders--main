const test = require("node:test");
const assert = require("node:assert");
const crypto = require("crypto");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const vm = require("vm");

const TEST_PASSWORD = "StrongAdminPassword!2026";
const SALT = crypto.randomBytes(16).toString("hex");
const HASH = crypto.scryptSync(TEST_PASSWORD, SALT, 64).toString("hex");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "dhaka-bus-upgrade-"));
const tempCatalog = path.join(tmpDir, "catalog.json");
const tempReports = path.join(tmpDir, "reports.json");
const tempAudit = path.join(tmpDir, "audit.json");

fs.copyFileSync(
  path.join(__dirname, "..", "data", "dhaka_bus_routes.json"),
  tempCatalog
);

process.env.DATA_SOURCE = "json";
process.env.ADMIN_USER = "chiefadmin";
process.env.ADMIN_PASSWORD_HASH = `scrypt$${SALT}$${HASH}`;
delete process.env.ADMIN_PASSWORD;
process.env.SESSION_SECRET = "upgrade-test-session-secret-0123456789";
process.env.ALLOWED_ORIGINS = "https://dhaka-bus.vercel.app";
process.env.CATALOG_FILE = tempCatalog;
process.env.REPORTS_FILE = tempReports;
process.env.AUDIT_LOG_FILE = tempAudit;

const serverModule = require("../server");
const { resetSubmissionLimits } = require("../services/reportsStore");

let httpServer;
let base;

async function call(method, route, { body, cookie, headers } = {}) {
  const reqHeaders = { ...(headers || {}) };
  if (body !== undefined) reqHeaders["Content-Type"] = "application/json";
  if (cookie) reqHeaders.Cookie = cookie;

  const response = await fetch(base + route, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });

  const text = await response.text();
  let parsed = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch (error) {
    parsed = text;
  }
  return { status: response.status, body: parsed, headers: response.headers };
}

test.before(async () => {
  resetSubmissionLimits();
  httpServer = http.createServer(serverModule.app);
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${httpServer.address().port}`;
});

test.after(() => {
  httpServer.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("security: unauthenticated /api/admin/* endpoints return 401 and 405 works", async () => {
  const endpoints = [
    ["GET", "/api/admin/me"],
    ["GET", "/api/admin/reports"],
    ["GET", "/api/admin/buses"],
    ["POST", "/api/admin/buses"],
    ["PATCH", "/api/admin/buses/B001"],
    ["DELETE", "/api/admin/buses/B001"],
    ["POST", "/api/admin/routes"],
    ["GET", "/api/admin/stops"],
    ["POST", "/api/admin/stops"],
    ["DELETE", "/api/admin/stops/1"],
    ["GET", "/api/admin/audit-logs"],
  ];

  for (const [method, endpoint] of endpoints) {
    const res = await call(method, endpoint);
    assert.strictEqual(res.status, 401, `${method} ${endpoint} must return 401 when logged out`);
  }

  const methodNotAllowed = await call("DELETE", "/api/search");
  assert.strictEqual(methodNotAllowed.status, 405);
  assert.match(methodNotAllowed.headers.get("allow") || "", /GET/);
});

test("reports: validation, 16 KB body limit, optional bus/route/stop, and 5/hr rate limit", async () => {
  resetSubmissionLimits();

  // Oversized body (> 16 KB) -> 413
  const bigBody = JSON.stringify({
    category: "other",
    description: "x".repeat(17000),
  });
  const tooLarge = await call("POST", "/api/reports", { body: bigBody });
  assert.strictEqual(tooLarge.status, 413);

  // Invalid bus reference -> 400
  const badBus = await call("POST", "/api/reports", {
    body: {
      category: "wrong_route",
      busId: "B999",
      description: "This bus ID does not exist in dataset.",
    },
  });
  assert.strictEqual(badBus.status, 400);

  // Submit 5 valid reports (anonymous + optional bus/route/stop)
  for (let i = 1; i <= 5; i++) {
    const res = await call("POST", "/api/reports", {
      body: {
        category: i === 1 ? "wrong_stop_order" : "missing_stop",
        busId: "B001",
        routeId: "R001",
        stopName: "Kuril Bishwa Road",
        description: `Valid report submission #${i} describing a stop order issue.`,
        contact: i === 1 ? "passenger@example.com" : undefined,
      },
    });
    assert.strictEqual(res.status, 201, `Report #${i} should succeed`);
    assert.strictEqual(res.body.report.status, "pending");
    assert.strictEqual(res.body.report.busId, "B001");
  }

  // 6th submission within 1 hour -> 429 rate limited
  const limited = await call("POST", "/api/reports", {
    body: {
      category: "other",
      description: "Sixth report within the same hour should be rate limited.",
    },
  });
  assert.strictEqual(limited.status, 429);
});

test("admin auth (scrypt hash + HttpOnly cookie), report review, safe bus/route/stop CRUD & audit log", async () => {
  // Login with scrypt hash
  const login = await call("POST", "/api/admin/login", {
    body: { username: "chiefadmin", password: TEST_PASSWORD },
  });
  assert.strictEqual(login.status, 200);
  const setCookie = login.headers.get("set-cookie") || "";
  assert.match(setCookie, /HttpOnly/i);
  const cookie = setCookie.split(";")[0];
  assert.ok(cookie.startsWith("admin_session="));

  // Verify session via cookie only (no Bearer header)
  const me = await call("GET", "/api/admin/me", { cookie });
  assert.strictEqual(me.status, 200);
  assert.strictEqual(me.body.username, "chiefadmin");

  // List & filter reports
  const pendingList = await call("GET", "/api/admin/reports?status=pending", { cookie });
  assert.strictEqual(pendingList.status, 200);
  assert.ok(pendingList.body.total >= 1);
  const firstReportId = pendingList.body.reports[0].id;

  // Update report to Under Review -> records reviewedBy & reviewedAt
  const reviewed = await call("PATCH", `/api/admin/reports/${firstReportId}`, {
    cookie,
    body: { status: "Under Review", adminNote: "Checking with route records." },
  });
  assert.strictEqual(reviewed.status, 200);
  assert.strictEqual(reviewed.body.report.status, "under_review");
  assert.strictEqual(reviewed.body.report.reviewedBy, "chiefadmin");
  assert.ok(reviewed.body.report.reviewedAt);

  // Create Bus
  const busCreate = await call("POST", "/api/admin/buses", {
    cookie,
    body: { bus_id: "B099", bus_name: "Test Express", source_name: "Test Transit" },
  });
  assert.strictEqual(busCreate.status, 201);
  assert.strictEqual(busCreate.body.bus.bus_id, "B099");

  // Update Bus
  const busUpdate = await call("PATCH", "/api/admin/buses/B099", {
    cookie,
    body: { bus_name: "Test Express Updated", source_name: "Test Transit Ltd" },
  });
  assert.strictEqual(busUpdate.status, 200);
  assert.strictEqual(busUpdate.body.bus.bus_name, "Test Express Updated");

  // Create Route with consecutive duplicate stops -> 400
  const badRoute = await call("POST", "/api/admin/routes", {
    cookie,
    body: { bus_id: "B099", route_name: "Bad Route", stop_names: ["Stop A", "stop a"] },
  });
  assert.strictEqual(badRoute.status, 400);

  // Create valid Route
  const routeCreate = await call("POST", "/api/admin/routes", {
    cookie,
    body: {
      route_id: "R099",
      bus_id: "B099",
      route_name: "Test Stop Alpha to Test Stop Beta",
      stop_names: ["Test Stop Alpha", "Test Stop Beta"],
    },
  });
  assert.strictEqual(routeCreate.status, 201);

  // Refuses deleting a bus that still has routes unless ?cascade=true
  const blockedBusDel = await call("DELETE", "/api/admin/buses/B099", { cookie });
  assert.strictEqual(blockedBusDel.status, 409);

  // Stops: create unused stop, refuse deleting used stop (409), delete unused stop (200)
  const stopCreate = await call("POST", "/api/admin/stops", {
    cookie,
    body: { name_en: "Unused Test Stop" },
  });
  assert.strictEqual(stopCreate.status, 201);
  const unusedStopId = stopCreate.body.stop.id;

  const stopsRes = await call("GET", "/api/admin/stops", { cookie });
  const usedStop = stopsRes.body.stops.find((s) => s.name_en === "Mirpur 10");
  assert.ok(usedStop && usedStop.route_count > 0);

  const blockedStopDel = await call("DELETE", `/api/admin/stops/${usedStop.id}`, { cookie });
  assert.strictEqual(blockedStopDel.status, 409);

  const okStopDel = await call("DELETE", `/api/admin/stops/${unusedStopId}`, { cookie });
  assert.strictEqual(okStopDel.status, 200);

  // Delete route then bus
  const delRoute = await call("DELETE", "/api/admin/routes/R099", { cookie });
  assert.strictEqual(delRoute.status, 200);
  const delBus = await call("DELETE", "/api/admin/buses/B099", { cookie });
  assert.strictEqual(delBus.status, 200);

  // Audit log recorded all actions
  const auditRes = await call("GET", "/api/admin/audit-logs", { cookie });
  assert.strictEqual(auditRes.status, 200);
  assert.ok(auditRes.body.logs.some((l) => l.action === "bus_created" && l.entityId === "B099"));
  assert.ok(auditRes.body.logs.some((l) => l.action === "report_updated"));

  // Logout revokes session server-side
  const logout = await call("POST", "/api/admin/logout", { cookie });
  assert.strictEqual(logout.status, 200);
  const afterLogout = await call("GET", "/api/admin/me", { cookie });
  assert.strictEqual(afterLogout.status, 401);
});

test("CORS allows configured ALLOWED_ORIGINS and rejects unapproved origin in production", async () => {
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const allowed = await call("GET", "/api/health", {
      headers: { Origin: "https://dhaka-bus.vercel.app" },
    });
    assert.strictEqual(allowed.headers.get("access-control-allow-origin"), "https://dhaka-bus.vercel.app");
    assert.strictEqual(allowed.headers.get("access-control-allow-credentials"), "true");

    const blocked = await call("GET", "/api/health", {
      headers: { Origin: "https://evil.example.com" },
    });
    assert.strictEqual(blocked.headers.get("access-control-allow-origin"), null);
  } finally {
    process.env.NODE_ENV = prevEnv;
  }
});

test("Frontend/api.js resolves API base URL cleanly for Vercel, Codespaces, and localhost", () => {
  const apiSource = fs.readFileSync(path.join(__dirname, "..", "..", "Frontend", "api.js"), "utf8");

  function resolveWith(windowObj) {
    const ctx = vm.createContext({ window: windowObj, fetch, encodeURIComponent });
    vm.runInContext(apiSource, ctx);
    return ctx.window.busApi.getApiBase();
  }

  assert.strictEqual(
    resolveWith({ BUS_API_BASE: "https://api.example.com/api/", location: { hostname: "app.vercel.app", protocol: "https:" } }),
    "https://api.example.com/api"
  );
  assert.strictEqual(
    resolveWith({ location: { hostname: "localhost", protocol: "http:" } }),
    "http://localhost:8000/api"
  );
  assert.strictEqual(
    resolveWith({ location: { hostname: "demo-3000.app.github.dev", protocol: "https:" } }),
    "https://demo-8000.app.github.dev/api"
  );
  assert.strictEqual(
    resolveWith({ location: { hostname: "dhaka-bus.vercel.app", protocol: "https:" } }),
    "/api"
  );
});

test("config/db.js configures SSL for Supabase DATABASE_URL and skips SSL for localhost", () => {
  const dbPath = require.resolve("../config/db");
  const prevUrl = process.env.DATABASE_URL;
  try {
    process.env.DATABASE_URL = "postgresql://postgres.ref:pw@aws-0-ap-northeast-1.pooler.supabase.com:6543/postgres?sslmode=require";
    delete require.cache[dbPath];
    const supaPool = require("../config/db");
    assert.deepStrictEqual(supaPool.options.ssl, { rejectUnauthorized: false });
    supaPool.end().catch(() => {});

    process.env.DATABASE_URL = "postgresql://postgres:pw@127.0.0.1:5432/dhaka_bus";
    delete require.cache[dbPath];
    const localPool = require("../config/db");
    assert.strictEqual(localPool.options.ssl, false);
    localPool.end().catch(() => {});
  } finally {
    if (prevUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevUrl;
    delete require.cache[dbPath];
  }
});

test("postgres mode paths execute parameterized SQL queries cleanly (mocked pg pool)", async () => {
  const Module = require("module");
  const queries = [];
  const mockClient = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (/FROM buses WHERE bus_id/i.test(sql)) return { rows: [{ bus_id: "B001", bus_name: "Raida", source_name: "Raida Dhaka" }] };
      if (/FROM routes WHERE bus_id/i.test(sql)) return { rows: [{ id: "R001" }] };
      return { rows: [] };
    },
    release() {},
  };
  const mockPool = {
    async query(sql, params) {
      queries.push({ sql, params });
      if (/INSERT INTO reports/i.test(sql)) {
        return {
          rows: [{
            id: 77, name: "Anonymous", category: "missing_stop", bus_id: "B001", route_id: null,
            stop_name: null, description: "Mocked SQL insert", contact: null, status: "pending",
            admin_note: null, reviewed_by: null, reviewed_at: null,
            created_at: "2026-12-05T00:00:00Z", updated_at: "2026-12-05T00:00:00Z",
          }],
        };
      }
      if (/SELECT id, name_en FROM stops WHERE id/i.test(sql)) return { rows: [{ id: 1, name_en: "Mirpur 10" }] };
      if (/FROM route_stops WHERE stop_id/i.test(sql)) return { rows: [{ route_id: "R002" }] };
      return { rows: [] };
    },
    async connect() { return mockClient; },
  };

  const dbPath = require.resolve("../config/db");
  const prevCache = require.cache[dbPath];
  require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: mockPool };
  const prevSource = process.env.DATA_SOURCE;
  process.env.DATA_SOURCE = "postgres";

  try {
    const reports = require("../services/reportsStore");
    const catalog = require("../services/catalog");

    const saved = await reports.createReport({
      name: "Anonymous",
      category: "missing_stop",
      busId: "B001",
      routeId: null,
      stopName: null,
      description: "Mocked SQL insert",
      contact: null,
    });
    assert.strictEqual(saved.id, 77);
    assert.ok(queries.some((q) => /INSERT INTO reports/.test(q.sql)));

    await assert.rejects(() => catalog.deleteStop(1), (err) => err.status === 409);
    await assert.rejects(() => catalog.deleteBus("B001", { cascade: false }), (err) => err.status === 409);
  } finally {
    process.env.DATA_SOURCE = prevSource;
    if (prevCache) require.cache[dbPath] = prevCache;
    else delete require.cache[dbPath];
  }
});

test("original dhaka_bus_routes.json dataset remains intact (6 buses, 10 routes, 89 stops)", () => {
  const dataset = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "data", "dhaka_bus_routes.json"), "utf8")
  );
  const routes = dataset.buses.flatMap((b) => b.routes || []);
  const stops = new Set(routes.flatMap((r) => r.stop_names || []));
  assert.strictEqual(dataset.buses.length, 6);
  assert.strictEqual(routes.length, 10);
  assert.strictEqual(stops.size, 89);
});

