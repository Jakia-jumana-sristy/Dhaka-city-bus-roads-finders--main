const fs = require("fs");
const path = require("path");

// Where the routes come from:
//   DATA_SOURCE=postgres (default) -> PostgreSQL (see scripts/schema.sql, npm run seed)
//   DATA_SOURCE=json               -> data/dhaka_bus_routes.json directly (no database needed)
// Both produce identical rows, so search results are identical.

// ---------------------------------------------------------------------------
// Ranking rules (single source of truth for every client):
//   1. fewer bus changes first
//   2. then fewer stops travelled
// A "bus change" = boarding a different ROUTE (so two different routes of the
// same bus company, e.g. Alif R003 -> R005, ARE a change).
// Every listed route is assumed to run in both directions (dataset has no
// direction information).
// ---------------------------------------------------------------------------
const TRANSFER_COST = 1000; // always dominates the stop count (max route length << 1000)
const DEFAULT_LIMIT = 10;
const MAX_ALTERNATIVE_RUNS = 40;

function normalizeStop(value) {
  return String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
}

function rowsFromJson() {
  const file = path.join(__dirname, "..", "data", "dhaka_bus_routes.json");
  const data = JSON.parse(fs.readFileSync(file, "utf8"));
  const rows = [];

  data.buses.forEach((bus) =>
    bus.routes.forEach((route) =>
      route.stop_names.forEach((stop, i) =>
        rows.push({
          route_id: route.route_id,
          route_name: route.route_name,
          bus_id: bus.bus_id,
          bus_name: bus.bus_name,
          stop_name: stop,
          stop_order: i + 1,
        })
      )
    )
  );

  return rows;
}

function dataSource() {
  return (process.env.DATA_SOURCE || "postgres").toLowerCase() === "json" ? "json" : "postgres";
}

async function loadRows() {
  if (dataSource() === "json") return rowsFromJson();

  const pool = require("../config/db"); // loaded only when PostgreSQL is used
  const result = await pool.query(ROUTE_QUERY);
  return result.rows;
}

const ROUTE_QUERY = `
    SELECT
      r.id AS route_id,
      r.route_name,
      b.bus_id,
      b.bus_name,
      s.name_en AS stop_name,
      rs.stop_order
    FROM routes r
    JOIN buses b ON r.bus_id = b.bus_id
    JOIN route_stops rs ON r.id = rs.route_id
    JOIN stops s ON rs.stop_id = s.id
    ORDER BY r.id, rs.stop_order
`;

// Build graph from the route rows: { stopName: [edge, ...] }
async function buildGraph() {
  const graph = {};
  const rows = await loadRows();
  const routesMap = {};

  rows.forEach((row) => {
    if (!routesMap[row.route_id]) {
      routesMap[row.route_id] = {
        routeId: row.route_id,
        route: row.route_name,
        busId: row.bus_id,
        bus: row.bus_name,
        stops: [],
      };
    }
    routesMap[row.route_id].stops.push(row.stop_name);
  });

  Object.values(routesMap).forEach((route) => {
    const stops = route.stops;

    for (let i = 0; i < stops.length - 1; i++) {
      const from = stops[i];
      const to = stops[i + 1];
      if (from === to) continue;

      if (!graph[from]) graph[from] = [];
      if (!graph[to]) graph[to] = [];

      const edge = {
        to,
        routeId: route.routeId,
        route: route.route,
        busId: route.busId,
        bus: route.bus,
        cost: 1,
      };

      graph[from].push(edge);
      graph[to].push({ ...edge, to: from });
    }
  });

  return graph;
}

// Cached graph so every search does not hit the database.
let graphCache = null;
let graphCacheTime = 0;
const GRAPH_TTL_MS = 60 * 1000;

async function getGraph() {
  const now = Date.now();
  if (!graphCache || now - graphCacheTime > GRAPH_TTL_MS) {
    graphCache = buildGraph().catch((error) => {
      graphCache = null;
      throw error;
    });
    graphCacheTime = now;
  }
  return graphCache;
}

function clearGraphCache() {
  graphCache = null;
  graphCacheTime = 0;
}

// normalized stop name -> canonical stop name (case/space-insensitive lookup)
const indexCache = new WeakMap();

function getStopIndex(graph) {
  let index = indexCache.get(graph);
  if (!index) {
    index = new Map();
    Object.keys(graph).forEach((name) => {
      const key = normalizeStop(name);
      if (!index.has(key)) index.set(key, name);
    });
    indexCache.set(graph, index);
  }
  return index;
}

function resolveStop(graph, name) {
  return getStopIndex(graph).get(normalizeStop(name)) || null;
}

// Minimal binary heap
class MinHeap {
  constructor() { this.items = []; }
  get size() { return this.items.length; }
  push(item) {
    const a = this.items;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].distance <= a[i].distance) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l].distance < a[m].distance) m = l;
        if (r < a.length && a[r].distance < a[m].distance) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

// Best journey from start to end (canonical names), skipping banned routes.
// State = (stop, route currently on board); changing route costs TRANSFER_COST.
function bestJourney(graph, start, end, bannedRoutes) {
  const startKey = start + "\u0000";
  const distances = new Map([[startKey, 0]]);
  const previous = new Map();
  const done = new Set();

  const heap = new MinHeap();
  heap.push({ key: startKey, stop: start, routeId: null, distance: 0 });

  let finalKey = null;

  while (heap.size > 0) {
    const current = heap.pop();
    if (done.has(current.key)) continue;
    done.add(current.key);

    if (current.stop === end) {
      finalKey = current.key;
      break;
    }

    for (const edge of graph[current.stop] || []) {
      if (bannedRoutes && bannedRoutes.has(edge.routeId)) continue;

      const changes = current.routeId !== null && current.routeId !== edge.routeId;
      const newDistance = current.distance + edge.cost + (changes ? TRANSFER_COST : 0);
      const nextKey = edge.to + "\u0000" + edge.routeId;

      if (!distances.has(nextKey) || newDistance < distances.get(nextKey)) {
        distances.set(nextKey, newDistance);
        previous.set(nextKey, { previousKey: current.key, edge });
        heap.push({ key: nextKey, stop: edge.to, routeId: edge.routeId, distance: newDistance });
      }
    }
  }

  if (finalKey === null) return null;

  const edges = [];
  let key = finalKey;
  while (key !== startKey) {
    const record = previous.get(key);
    edges.unshift(record.edge);
    key = record.previousKey;
  }

  const path = [start];
  const legs = [];

  edges.forEach((edge) => {
    const from = path[path.length - 1];
    path.push(edge.to);

    const last = legs[legs.length - 1];
    if (last && last.routeId === edge.routeId) {
      last.to = edge.to;
      last.stops.push(edge.to);
    } else {
      legs.push({
        routeId: edge.routeId,
        busId: edge.busId,
        bus: edge.bus,
        route: edge.route,
        from,
        to: edge.to,
        stops: [from, edge.to],
      });
    }
  });

  return {
    totalStops: path.length - 1,
    totalTransfers: legs.length - 1,
    path,
    legs,
    buses: [...new Set(legs.map((leg) => leg.bus))],
  };
}

function signature(journey) {
  return journey.legs.map((l) => `${l.routeId}:${l.from}>${l.to}`).join("|");
}

// Up to `limit` journeys, best first. Alternatives are found by banning the
// routes used by better journeys and searching again.
function findJourneys(graph, start, end, options = {}) {
  const limit = options.limit || DEFAULT_LIMIT;

  const from = resolveStop(graph, start);
  const to = resolveStop(graph, end);
  if (!from || !to || from === to) return [];

  const journeys = [];
  const seenSignatures = new Set();
  const seenBans = new Set();
  const pending = [[]];
  let runs = 0;

  while (pending.length && journeys.length < limit && runs < MAX_ALTERNATIVE_RUNS) {
    const ban = pending.shift();
    const banKey = ban.slice().sort().join(",");
    if (seenBans.has(banKey)) continue;
    seenBans.add(banKey);

    runs++;
    const journey = bestJourney(graph, from, to, new Set(ban));
    if (!journey) continue;

    const sig = signature(journey);
    if (!seenSignatures.has(sig)) {
      seenSignatures.add(sig);
      journeys.push(journey);
    }

    if (limit === 1) break;
    journey.legs.forEach((leg) => {
      if (!ban.includes(leg.routeId)) pending.push([...ban, leg.routeId]);
    });
  }

  journeys.sort(
    (a, b) => a.totalTransfers - b.totalTransfers || a.totalStops - b.totalStops
  );

  return journeys.slice(0, limit);
}

// Backwards-compatible single best result.
function findShortestPath(graph, start, end) {
  const from = resolveStop(graph, start);
  const to = resolveStop(graph, end);

  if (!from) return { message: "Start stop not found", path: [], legs: [] };
  if (!to) return { message: "End stop not found", path: [], legs: [] };

  if (from === to) {
    return { totalStops: 0, totalTransfers: 0, path: [from], legs: [], buses: [] };
  }

  const [best] = findJourneys(graph, from, to, { limit: 1 });
  return best || { message: "No route found", path: [], legs: [] };
}

// Shared by server.js and routes/busRoutes.js so every entry point answers
// identically.  Returns { status, body }.
function searchRoute(graph, start, end) {
  if (!start || !end) {
    return {
      status: 400,
      body: { success: false, error: "Please provide both start and end stops.", journeys: [] },
    };
  }

  const from = resolveStop(graph, start);
  const to = resolveStop(graph, end);

  if (!from) {
    return { status: 404, body: { success: false, error: "Start stop not found", journeys: [] } };
  }
  if (!to) {
    return { status: 404, body: { success: false, error: "End stop not found", journeys: [] } };
  }
  if (from === to) {
    return {
      status: 400,
      body: { success: false, error: "Start and end stops must be different.", journeys: [] },
    };
  }

  const journeys = findJourneys(graph, from, to);

  if (journeys.length === 0) {
    return {
      status: 200,
      body: { success: true, from, to, total: 0, message: "No route found", journeys: [] },
    };
  }

  const best = journeys[0];
  return {
    status: 200,
    body: {
      success: true,
      from,
      to,
      total: journeys.length,
      // best journey fields kept at top level for older clients
      totalStops: best.totalStops,
      totalTransfers: best.totalTransfers,
      path: best.path,
      legs: best.legs,
      buses: best.buses,
      journeys,
    },
  };
}

module.exports = {
  dataSource,
  buildGraph,
  getGraph,
  clearGraphCache,
  normalizeStop,
  findJourneys,
  findShortestPath,
  searchRoute,
};
