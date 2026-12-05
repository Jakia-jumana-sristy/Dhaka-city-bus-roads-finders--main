// Phase 2 API checks. Uses the JSON dataset, not a live database.
// The admin password below is for this test only. It is not a project secret.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");

process.env.DATA_SOURCE = "json";
process.env.ADMIN_USERNAME = "admin";
process.env.ADMIN_PASSWORD = "phase2-test-password";
process.env.ADMIN_SESSION_SECRET = "phase2-test-secret";
process.env.REPORTS_FILE = path.join(os.tmpdir(), `dhaka-bus-reports-${process.pid}.json`);
process.env.AUDIT_LOG_FILE = path.join(os.tmpdir(), `dhaka-bus-audit-${process.pid}.json`);

const serverModule = require("../server");
const { buildDatasetFromRows, CATALOG_QUERY } = require("../services/catalog");

let httpServer;
let base;

async function call(method, route, { body, token } = {}) {
  const response = await fetch(base + route, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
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
  fs.rmSync(process.env.REPORTS_FILE, { force: true });
  fs.rmSync(process.env.AUDIT_LOG_FILE, { force: true });
  httpServer = http.createServer(serverModule.app);
  await new Promise((resolve) => httpServer.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${httpServer.address().port}`;
});

test.after(() => {
  httpServer.close();
  fs.rmSync(process.env.REPORTS_FILE, { force: true });
  fs.rmSync(process.env.AUDIT_LOG_FILE, { force: true });
});

test("database rows become the same nested bus shape the website already uses", () => {
  assert.match(CATALOG_QUERY, /FROM buses/i);
  const dataset = buildDatasetFromRows([
    {
      bus_id: "B001",
      bus_name: "Raida",
      source_name: "Raida Dhaka",
      route_id: "R001",
      route_name: "Postagola to Dia Bari",
      stop_name: "Postagola",
      stop_order: 1,
    },
    {
      bus_id: "B001",
      bus_name: "Raida",
      source_name: "Raida Dhaka",
      route_id: "R001",
      route_name: "Postagola to Dia Bari",
      stop_name: "Dia Bari",
      stop_order: 2,
    },
  ]);
  assert.strictEqual(dataset.buses.length, 1);
  assert.deepStrictEqual(dataset.buses[0].routes[0].stop_names, ["Postagola", "Dia Bari"]);
});

test("phase 2 endpoints: search, buses, reports, and locked admin", async () => {
  const health = await call("GET", "/api/health");
  assert.strictEqual(health.status, 200);
  assert.strictEqual(health.body.success, true);
  assert.strictEqual(health.body.dataSource, "json");

  const buses = await call("GET", "/api/buses");
  assert.strictEqual(buses.status, 200);
  assert.strictEqual(buses.body.total, 6);
  assert.ok(buses.body.buses.some((bus) => bus.bus_name === "Raida"));

  const busSearch = await call("GET", "/api/buses/search?q=Raida");
  assert.strictEqual(busSearch.status, 200);
  assert.ok(busSearch.body.total >= 1);
  assert.ok(busSearch.body.results.every((route) => /raida/i.test(JSON.stringify(route))));

  const shortSearch = await call("GET", "/api/buses/search?q=a");
  assert.strictEqual(shortSearch.status, 400);

  const noMatch = await call("GET", "/api/buses/search?q=zzzz-not-a-bus");
  assert.strictEqual(noMatch.status, 200);
  assert.strictEqual(noMatch.body.total, 0);

  const routes = await call("GET", "/api/routes");
  assert.strictEqual(routes.status, 200);
  assert.strictEqual(routes.body.total, 10);

  const journey = await call("POST", "/api/routes/search", {
    body: { start: "Gabtoli", end: "Dia Bari" },
  });
  assert.strictEqual(journey.status, 200);
  assert.strictEqual(journey.body.success, true);
  assert.strictEqual(journey.body.totalTransfers, 1);
  assert.ok(journey.body.journeys.length >= 1);

  const oldSearch = await call("GET", "/api/search?start=Gabtoli&end=Dia%20Bari");
  assert.deepStrictEqual(oldSearch.body.journeys, journey.body.journeys);

  const missing = await call("POST", "/api/routes/search", { body: { start: "Gabtoli" } });
  assert.strictEqual(missing.status, 400);

  const badReport = await call("POST", "/api/reports", {
    body: { name: "A", category: "other", description: "too short" },
  });
  assert.strictEqual(badReport.status, 400);

  const locked = await call("GET", "/api/admin/reports");
  assert.strictEqual(locked.status, 401);

  const lockedUpdate = await call("PATCH", "/api/admin/reports/1", {
    body: { status: "resolved" },
  });
  assert.strictEqual(lockedUpdate.status, 401);

  const wrongLogin = await call("POST", "/api/admin/login", {
    body: { username: "admin", password: "wrong-password" },
  });
  assert.strictEqual(wrongLogin.status, 401);

  const created = await call("POST", "/api/reports", {
    body: {
      name: "Test Rider",
      category: "missing_stop",
      description: "The stop list skips a stop I use every day.",
      contact: "rider@example.com",
    },
  });
  assert.strictEqual(created.status, 201);
  assert.strictEqual(created.body.report.status, "pending");
  assert.strictEqual(created.body.report.contact, undefined);

  const login = await call("POST", "/api/admin/login", {
    body: { username: "admin", password: process.env.ADMIN_PASSWORD },
  });
  assert.strictEqual(login.status, 200);
  assert.match(login.headers.get("set-cookie") || "", /HttpOnly/i);
  assert.ok(login.body.token);

  const adminList = await call("GET", "/api/admin/reports", { token: login.body.token });
  assert.strictEqual(adminList.status, 200);
  assert.strictEqual(adminList.body.total, 1);
  assert.strictEqual(adminList.body.reports[0].contact, "rider@example.com");

  const updated = await call("PATCH", `/api/admin/reports/${created.body.report.id}`, {
    token: login.body.token,
    body: { status: "resolved", adminNote: "Checked against the dataset." },
  });
  assert.strictEqual(updated.status, 200);
  assert.strictEqual(updated.body.report.status, "resolved");
  assert.strictEqual(updated.body.report.adminNote, "Checked against the dataset.");

  const badStatus = await call("PATCH", `/api/admin/reports/${created.body.report.id}`, {
    token: login.body.token,
    body: { status: "published" },
  });
  assert.strictEqual(badStatus.status, 400);

  const missingReport = await call("GET", "/api/reports");
  assert.strictEqual(missingReport.status, 404);
});
