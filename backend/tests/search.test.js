// Run:  cd backend && npm test      (needs Node 20+, no database or npm install required)
//
// Task 1 - multiple-route transfer: when one route cannot reach the destination,
//          other buses/routes must be combined (and optimally).
// Task 2 - backend API vs frontend: the website must show exactly what /api/search returns.
//
// The PostgreSQL pool is replaced by rows built from data/dhaka_bus_routes.json
// (same shape as the SQL JOIN in routeFinder.js returns).
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const Module = require("module");

// Tests exercise the database code path (PostgreSQL pool is stubbed below), whatever .env says.
process.env.DATA_SOURCE = "postgres";

const root = path.join(__dirname, "..", "..");
const data = JSON.parse(
  fs.readFileSync(path.join(root, "backend", "data", "dhaka_bus_routes.json"), "utf8")
);

const rows = [];
const routes = {}; // routeId -> { bus, stops }
data.buses.forEach((bus) =>
  bus.routes.forEach((route) => {
    routes[route.route_id] = { bus: bus.bus_name, stops: route.stop_names };
    route.stop_names.forEach((stop, i) =>
      rows.push({
        route_id: route.route_id,
        route_name: route.route_name,
        bus_id: bus.bus_id,
        bus_name: bus.bus_name,
        stop_name: stop,
        stop_order: i + 1,
      })
    );
  })
);

const originalLoad = Module._load;
Module._load = function (request) {
  if (request.endsWith("config/db")) return { query: async () => ({ rows }) };
  return originalLoad.apply(this, arguments);
};

const { getGraph, findJourneys } = require("../services/routeFinder");
const server = require("../server");

// ---- independent reference: minimum number of bus changes via route-level BFS
function minTransfers(a, b) {
  const byStop = {};
  Object.entries(routes).forEach(([id, r]) =>
    r.stops.forEach((s) => (byStop[s] = byStop[s] || new Set()).add(id))
  );
  const dist = {};
  const queue = [];
  (byStop[a] || []).forEach((id) => { dist[id] = 0; queue.push(id); });
  while (queue.length) {
    const id = queue.shift();
    if (routes[id].stops.includes(b)) return dist[id];
    routes[id].stops.forEach((s) =>
      byStop[s].forEach((n) => {
        if (dist[n] === undefined) { dist[n] = dist[id] + 1; queue.push(n); }
      })
    );
  }
  return null;
}

function directDistances(a, b) {
  return Object.values(routes)
    .filter((r) => r.stops.includes(a) && r.stops.includes(b))
    .map((r) => Math.abs(r.stops.indexOf(a) - r.stops.indexOf(b)));
}

function legIsReal(leg) {
  const stops = routes[leg.routeId].stops;
  const i = stops.indexOf(leg.from);
  const j = stops.indexOf(leg.to);
  if (i < 0 || j < 0 || leg.stops.length !== Math.abs(i - j) + 1) return false;
  const expected = i <= j ? stops.slice(i, j + 1) : stops.slice(j, i + 1).reverse();
  return JSON.stringify(expected) === JSON.stringify(leg.stops);
}

let graph;
let stops;
test.before(async () => {
  graph = await getGraph();
  stops = Object.keys(graph).sort();
});

// ============================ TASK 1 ============================
test("Task 1: no direct route -> uses another bus (Gabtoli -> Dia Bari)", () => {
  const [best] = findJourneys(graph, "Gabtoli", "Dia Bari");
  assert.strictEqual(best.totalTransfers, 1);
  assert.deepStrictEqual(best.buses, ["Asim", "Raida"]);
  assert.strictEqual(best.legs[0].to, best.legs[1].from, "legs must connect at the change stop");
  assert.strictEqual(best.path[0], "Gabtoli");
  assert.strictEqual(best.path[best.path.length - 1], "Dia Bari");
});

test("Task 1: changing between routes of the same bus counts as a change", () => {
  const [a] = findJourneys(graph, "Police Plaza", "Notun Bazar"); // Dhaka Chaka R007 + R008
  assert.strictEqual(a.totalTransfers, 1);
  const [b] = findJourneys(graph, "Abdullahpur", "Ashulia"); // no direct route exists
  assert.ok(b.totalTransfers >= 1);
});

test("Task 1: all stop pairs - valid legs, correct change count, optimal", () => {
  let checked = 0;
  for (const a of stops) {
    for (const b of stops) {
      if (a === b) continue;
      const [j] = findJourneys(graph, a, b, { limit: 1 });
      assert.ok(j, `no journey ${a} -> ${b}`);
      assert.strictEqual(j.path[0], a);
      assert.strictEqual(j.path[j.path.length - 1], b);
      assert.strictEqual(j.totalTransfers, j.legs.length - 1);
      j.legs.forEach((leg, i) => {
        assert.ok(legIsReal(leg), `leg not on route ${a} -> ${b}: ${JSON.stringify(leg)}`);
        if (i > 0) {
          assert.strictEqual(leg.from, j.legs[i - 1].to);
          assert.notStrictEqual(leg.routeId, j.legs[i - 1].routeId);
        }
      });
      assert.strictEqual(j.totalTransfers, minTransfers(a, b), `not fewest changes ${a} -> ${b}`);
      const direct = directDistances(a, b);
      if (direct.length) {
        assert.strictEqual(j.totalStops, Math.min(...direct), `not shortest direct ${a} -> ${b}`);
      }
      checked++;
    }
  }
  assert.strictEqual(checked, stops.length * (stops.length - 1));
});

test("Task 1: alternatives are unique, capped at 10 and ranked", () => {
  const list = findJourneys(graph, "Mirpur 1", "Banasree");
  assert.ok(list.length >= 2 && list.length <= 10);
  assert.strictEqual(new Set(list.map((j) => JSON.stringify(j.legs.map((l) => [l.routeId, l.from, l.to])))).size, list.length);
  for (let i = 1; i < list.length; i++) {
    const p = list[i - 1], c = list[i];
    assert.ok(p.totalTransfers < c.totalTransfers || (p.totalTransfers === c.totalTransfers && p.totalStops <= c.totalStops));
  }
});

test("Data source: DATA_SOURCE=json gives the same graph as the database path", async () => {
  const { buildGraph, dataSource } = require("../services/routeFinder");
  const fromDb = await buildGraph();
  process.env.DATA_SOURCE = "json";
  try {
    assert.strictEqual(dataSource(), "json");
    const fromJson = await buildGraph();
    assert.deepStrictEqual(fromJson, fromDb);
  } finally {
    process.env.DATA_SOURCE = "postgres";
  }
});

// ============================ TASK 2 ============================
let baseUrl;
test("Task 2: start API", async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

const api = (start, end) =>
  fetch(`${baseUrl}/api/search?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`);

test("Task 2: API validation and input handling", async () => {
  assert.strictEqual((await fetch(`${baseUrl}/api/health`)).status, 200);
  assert.strictEqual((await fetch(`${baseUrl}/api/search?start=Gabtoli`)).status, 400);
  assert.strictEqual((await api("Nope", "Dia Bari")).status, 404);
  assert.strictEqual((await api("Gabtoli", "Nope")).status, 404);
  assert.strictEqual((await api("Gabtoli", "Gabtoli")).status, 400);

  const exact = await (await api("Gabtoli", "Dia Bari")).json();
  const messy = await (await api("  gabtoli ", "DIA   bari")).json();
  assert.deepStrictEqual(messy, exact, "case/space variants must give the same answer");

  const stopsRes = await (await fetch(`${baseUrl}/api/stops`)).json();
  assert.deepStrictEqual(stopsRes.stops, stops);
});

test("Task 2: HTTP API equals routeFinder for every stop pair", async () => {
  // sampled across all pairs (every 7th) to keep the run fast
  let n = 0, i = 0;
  for (const a of stops) for (const b of stops) {
    if (a === b || i++ % 7 !== 0) continue;
    const body = await (await api(a, b)).json();
    assert.deepStrictEqual(body.journeys, findJourneys(graph, a, b), `${a} -> ${b}`);
    n++;
  }
  assert.ok(n > 1000);
});

// ---- run the REAL frontend files (api.js + findbus.js) against the live API
function makeFrontend() {
  const elements = {};
  const makeEl = () => {
    const el = {
      value: "", textContent: "", style: {}, dataset: {}, children: [], handlers: {},
      classList: { toggle() {}, add() {}, remove() {} },
      addEventListener(type, fn) { this.handlers[type] = fn; },
      appendChild(c) { this.children.push(c); return c; },
      focus() {}, closest() { return null; },
    };
    let html = "";
    Object.defineProperty(el, "innerHTML", {
      get: () => html,
      set: (v) => { html = v; el.children = []; },
    });
    return el;
  };
  const document = {
    getElementById: (id) => (elements[id] = elements[id] || makeEl()),
    querySelectorAll: () => [],
    createElement: () => makeEl(),
  };
  const window = {
    BUS_API_BASE: baseUrl + "/api",
    location: { hostname: "127.0.0.1", protocol: "http:" },
  };
  const ctx = vm.createContext({ window, document, fetch, console, encodeURIComponent, Date, String, Array, Set });
  vm.runInContext(fs.readFileSync(path.join(root, "Frontend", "api.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(root, "Frontend", "findbus.js"), "utf8"), ctx);

  return async function search(from, to) {
    document.getElementById("fromLocation").value = from;
    document.getElementById("toLocation").value = to;
    await document.getElementById("busSearchForm").handlers.submit({ preventDefault() {} });
    const container = document.getElementById("resultsContainer");
    return {
      message: document.getElementById("searchMessage").textContent,
      cards: container.children.map((c) => {
        const html = c.innerHTML;
        return {
          totalStops: Number(/Total stops:<\/strong> (\d+)/.exec(html)[1]),
          transfers: Number(/Bus changes:<\/strong> (\d+)/.exec(html)[1]),
          buses: [...html.matchAll(/<h4>🚌 (.*?)<\/h4>/g)].map((m) => m[1]),
          boards: [...html.matchAll(/BOARD AT<\/small>\s*<strong>(.*?)<\/strong>/g)].map((m) => m[1]),
          exits: [...html.matchAll(/GET OFF AT<\/small>\s*<strong>(.*?)<\/strong>/g)].map((m) => m[1]),
        };
      }),
    };
  };
}

test("Task 2: website shows exactly what the backend returns", async () => {
  const search = makeFrontend();
  let n = 0, i = 0;
  for (const a of stops) for (const b of stops) {
    if (a === b || i++ % 40 !== 0) continue;
    const apiBody = await (await api(a, b)).json();
    const shown = await search(a, b);

    assert.strictEqual(shown.cards.length, apiBody.journeys.length, `${a} -> ${b}: number of options`);
    apiBody.journeys.forEach((j, k) => {
      const card = shown.cards[k];
      assert.strictEqual(card.totalStops, j.totalStops, `${a} -> ${b} #${k} stops`);
      assert.strictEqual(card.transfers, j.totalTransfers, `${a} -> ${b} #${k} changes`);
      assert.deepStrictEqual(card.buses, j.legs.map((l) => l.bus));
      assert.deepStrictEqual(card.boards, j.legs.map((l) => l.from));
      assert.deepStrictEqual(card.exits, j.legs.map((l) => l.to));
    });
    n++;
  }
  assert.ok(n > 150);

  // typed differently by the user -> same journeys
  const typed = await search("  gabtoli", "dia bari");
  const exact = await search("Gabtoli", "Dia Bari");
  assert.deepStrictEqual(typed.cards, exact.cards);
  assert.ok(exact.cards.length > 0);

  // unknown stop -> clear message, no cards
  const unknown = await search("Nowhere", "Dia Bari");
  assert.strictEqual(unknown.cards.length, 0);
  assert.match(unknown.message, /not found/i);
});

test.after(() => server.close());
