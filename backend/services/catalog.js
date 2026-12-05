const fs = require("fs");
const path = require("path");
const { dataSource, clearGraphCache, normalizeStop } = require("./routeFinder");

const seedDataPath = path.join(__dirname, "..", "data", "dhaka_bus_routes.json");
const runtimeDataPath = path.join(__dirname, "..", "data", "runtime_catalog.json");

let writeQueue = Promise.resolve();

function withLock(work) {
  const run = writeQueue.then(work, work);
  writeQueue = run.then(() => undefined, () => undefined);
  return run;
}

function catalogFile() {
  if (process.env.CATALOG_FILE) return process.env.CATALOG_FILE;
  if (fs.existsSync(runtimeDataPath)) return runtimeDataPath;
  return seedDataPath;
}

function writableCatalogFile() {
  return process.env.CATALOG_FILE || runtimeDataPath;
}

function cleanText(value) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001F\u007F]/g, "").replace(/\s+/g, " ").trim();
}

// Same join the route finder uses, plus the bus company fields the website expects.
const CATALOG_QUERY = `
  SELECT
    b.bus_id,
    b.bus_name,
    b.source_name,
    r.id AS route_id,
    r.route_name,
    s.name_en AS stop_name,
    rs.stop_order
  FROM buses b
  LEFT JOIN routes r ON r.bus_id = b.bus_id
  LEFT JOIN route_stops rs ON rs.route_id = r.id
  LEFT JOIN stops s ON s.id = rs.stop_id
  ORDER BY b.bus_id, r.id, rs.stop_order
`;

function readJsonDataset() {
  const data = JSON.parse(fs.readFileSync(catalogFile(), "utf8"));
  if (!data || !Array.isArray(data.buses)) {
    throw new Error("Bus dataset is missing a buses list.");
  }
  return data;
}

function ensureWritableJsonDataset() {
  const target = writableCatalogFile();
  if (!fs.existsSync(target)) {
    const seed = JSON.parse(fs.readFileSync(seedDataPath, "utf8"));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, JSON.stringify(seed, null, 2));
  }
  const data = JSON.parse(fs.readFileSync(target, "utf8"));
  if (!Array.isArray(data.stops)) data.stops = [];
  return { target, data };
}

function writeJsonDataset(target, data) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(data, null, 2));
  fs.renameSync(temp, target);
}

function buildDatasetFromRows(rows) {
  const buses = [];
  const busMap = new Map();
  const routeMap = new Map();

  rows.forEach((row) => {
    if (!busMap.has(row.bus_id)) {
      const bus = {
        bus_id: row.bus_id,
        bus_name: row.bus_name,
        source_name: row.source_name || null,
        routes: [],
      };
      busMap.set(row.bus_id, bus);
      buses.push(bus);
    }

    if (!row.route_id) return;

    if (!routeMap.has(row.route_id)) {
      const route = {
        route_id: row.route_id,
        route_name: row.route_name,
        stop_names: [],
      };
      routeMap.set(row.route_id, route);
      busMap.get(row.bus_id).routes.push(route);
    }

    if (row.stop_name) {
      routeMap.get(row.route_id).stop_names.push(row.stop_name);
    }
  });

  return { buses };
}

async function getDataset() {
  if (dataSource() === "json") return readJsonDataset();

  const pool = require("../config/db");
  const result = await pool.query(CATALOG_QUERY);
  return buildDatasetFromRows(result.rows);
}

function flattenRoutes(dataset) {
  const routes = [];
  (dataset.buses || []).forEach((bus) => {
    (bus.routes || []).forEach((route) => {
      const stops = Array.isArray(route.stop_names) ? route.stop_names : [];
      if (stops.length === 0) return;
      routes.push({
        bus_id: bus.bus_id,
        bus_name: bus.bus_name,
        source_name: bus.source_name || null,
        route_id: route.route_id,
        route_name: route.route_name,
        stops,
      });
    });
  });
  return routes;
}

function searchRoutes(dataset, query) {
  const needle = String(query || "").trim().toLowerCase();
  return flattenRoutes(dataset).filter((route) => {
    const haystack = [route.bus_name, route.source_name, route.route_name, route.route_id]
      .concat(route.stops)
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}

// ============================================================================
// Admin Catalog Management (Buses, Stops, Routes)
// ============================================================================

function makeHttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function nextPrefixedId(existingIds, prefix) {
  let max = 0;
  for (const id of existingIds) {
    const match = new RegExp(`^${prefix}(\\d+)$`, "i").exec(String(id || ""));
    if (match) max = Math.max(max, Number(match[1]));
  }
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

function validateBusInput(body, { requireId = false } = {}) {
  const source = body || {};
  const busId = cleanText(source.bus_id != null ? source.bus_id : source.busId);
  const busName = cleanText(source.bus_name != null ? source.bus_name : source.busName);
  const sourceName = cleanText(source.source_name != null ? source.source_name : source.sourceName);

  if (requireId && !busId) {
    return { error: "Bus ID is required." };
  }
  if (busId && !/^[A-Za-z0-9_-]{2,20}$/.test(busId)) {
    return { error: "Bus ID must be 2 to 20 letters, numbers, hyphens, or underscores." };
  }
  if (busName.length < 2 || busName.length > 100) {
    return { error: "Bus name must be between 2 and 100 characters." };
  }
  if (sourceName.length > 150) {
    return { error: "Operator / source name must be 150 characters or fewer." };
  }

  return {
    value: {
      bus_id: busId || null,
      bus_name: busName,
      source_name: sourceName || null,
    },
  };
}

function validateStopInput(body) {
  const source = body || {};
  const raw = source.name_en != null ? source.name_en : (source.name != null ? source.name : source.stopName);
  const nameEn = cleanText(raw);

  if (nameEn.length < 2 || nameEn.length > 100) {
    return { error: "Stop name must be between 2 and 100 characters." };
  }
  return { value: { name_en: nameEn } };
}

function validateRouteInput(body) {
  const source = body || {};
  const routeId = cleanText(source.route_id != null ? source.route_id : source.routeId);
  const busId = cleanText(source.bus_id != null ? source.bus_id : source.busId);
  const routeName = cleanText(source.route_name != null ? source.route_name : source.routeName);
  const rawStops = Array.isArray(source.stop_names)
    ? source.stop_names
    : (Array.isArray(source.stops) ? source.stops : []);

  if (routeId && !/^[A-Za-z0-9_-]{2,20}$/.test(routeId)) {
    return { error: "Route ID must be 2 to 20 letters, numbers, hyphens, or underscores." };
  }
  if (!busId || !/^[A-Za-z0-9_-]{2,20}$/.test(busId)) {
    return { error: "Select a valid bus for this route." };
  }
  if (routeName.length < 3 || routeName.length > 150) {
    return { error: "Route name must be between 3 and 150 characters." };
  }

  const stopNames = rawStops.map(cleanText).filter(Boolean);
  if (stopNames.length < 2) {
    return { error: "A route must contain at least 2 stops." };
  }
  for (let i = 0; i < stopNames.length; i++) {
    if (stopNames[i].length < 2 || stopNames[i].length > 100) {
      return { error: `Stop #${i + 1} must be between 2 and 100 characters.` };
    }
    if (i > 0 && normalizeStop(stopNames[i]) === normalizeStop(stopNames[i - 1])) {
      return { error: `Stop "${stopNames[i]}" cannot appear twice in a row.` };
    }
  }

  return {
    value: {
      route_id: routeId || null,
      bus_id: busId,
      route_name: routeName,
      stop_names: stopNames,
    },
  };
}

async function createBus(input) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      const busId = input.bus_id || nextPrefixedId(data.buses.map((b) => b.bus_id), "B");
      if (data.buses.some((b) => b.bus_id.toLowerCase() === busId.toLowerCase())) {
        throw makeHttpError(409, `Bus ID "${busId}" already exists.`);
      }
      if (data.buses.some((b) => normalizeStop(b.bus_name) === normalizeStop(input.bus_name))) {
        throw makeHttpError(409, `A bus named "${input.bus_name}" already exists.`);
      }
      const created = {
        bus_id: busId,
        bus_name: input.bus_name,
        source_name: input.source_name,
        routes: [],
      };
      data.buses.push(created);
      writeJsonDataset(target, data);
      clearGraphCache();
      return created;
    });
  }

  const pool = require("../config/db");
  const existing = await pool.query("SELECT bus_id, bus_name FROM buses");
  const busId = input.bus_id || nextPrefixedId(existing.rows.map((r) => r.bus_id), "B");
  if (existing.rows.some((r) => r.bus_id.toLowerCase() === busId.toLowerCase())) {
    throw makeHttpError(409, `Bus ID "${busId}" already exists.`);
  }
  if (existing.rows.some((r) => normalizeStop(r.bus_name) === normalizeStop(input.bus_name))) {
    throw makeHttpError(409, `A bus named "${input.bus_name}" already exists.`);
  }
  const result = await pool.query(
    `INSERT INTO buses (bus_id, bus_name, source_name)
     VALUES ($1, $2, $3)
     RETURNING bus_id, bus_name, source_name`,
    [busId, input.bus_name, input.source_name]
  );
  clearGraphCache();
  return { ...result.rows[0], routes: [] };
}

async function updateBus(busId, input) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      const bus = data.buses.find((b) => b.bus_id === busId);
      if (!bus) throw makeHttpError(404, "Bus not found.");
      if (data.buses.some((b) => b.bus_id !== busId && normalizeStop(b.bus_name) === normalizeStop(input.bus_name))) {
        throw makeHttpError(409, `Another bus named "${input.bus_name}" already exists.`);
      }
      const before = { bus_id: bus.bus_id, bus_name: bus.bus_name, source_name: bus.source_name || null };
      bus.bus_name = input.bus_name;
      bus.source_name = input.source_name;
      writeJsonDataset(target, data);
      clearGraphCache();
      return { before, after: { bus_id: bus.bus_id, bus_name: bus.bus_name, source_name: bus.source_name } };
    });
  }

  const pool = require("../config/db");
  const all = await pool.query("SELECT bus_id, bus_name, source_name FROM buses");
  const current = all.rows.find((r) => r.bus_id === busId);
  if (!current) throw makeHttpError(404, "Bus not found.");
  if (all.rows.some((r) => r.bus_id !== busId && normalizeStop(r.bus_name) === normalizeStop(input.bus_name))) {
    throw makeHttpError(409, `Another bus named "${input.bus_name}" already exists.`);
  }
  const result = await pool.query(
    `UPDATE buses SET bus_name = $1, source_name = $2 WHERE bus_id = $3
     RETURNING bus_id, bus_name, source_name`,
    [input.bus_name, input.source_name, busId]
  );
  clearGraphCache();
  return { before: current, after: result.rows[0] };
}

async function deleteBus(busId, { cascade = false } = {}) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      const index = data.buses.findIndex((b) => b.bus_id === busId);
      if (index === -1) throw makeHttpError(404, "Bus not found.");
      const bus = data.buses[index];
      const routeCount = (bus.routes || []).length;
      if (routeCount > 0 && !cascade) {
        throw makeHttpError(
          409,
          `Bus "${bus.bus_name}" still has ${routeCount} route(s). Delete its routes first or confirm cascade delete.`
        );
      }
      data.buses.splice(index, 1);
      writeJsonDataset(target, data);
      clearGraphCache();
      return { deleted: { bus_id: bus.bus_id, bus_name: bus.bus_name, routes_removed: routeCount } };
    });
  }

  const pool = require("../config/db");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query("SELECT bus_id, bus_name, source_name FROM buses WHERE bus_id = $1", [busId]);
    if (!existing.rows[0]) throw makeHttpError(404, "Bus not found.");
    const routesRes = await client.query("SELECT id FROM routes WHERE bus_id = $1", [busId]);
    if (routesRes.rows.length > 0 && !cascade) {
      throw makeHttpError(
        409,
        `Bus "${existing.rows[0].bus_name}" still has ${routesRes.rows.length} route(s). Delete its routes first or confirm cascade delete.`
      );
    }
    await client.query("DELETE FROM buses WHERE bus_id = $1", [busId]);
    await client.query("COMMIT");
    clearGraphCache();
    return {
      deleted: {
        bus_id: existing.rows[0].bus_id,
        bus_name: existing.rows[0].bus_name,
        routes_removed: routesRes.rows.length,
      },
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function listAdminStops() {
  if (dataSource() === "json") {
    const dataset = readJsonDataset();
    const stopMap = new Map();
    const usedIds = new Set();
    const extraStops = Array.isArray(dataset.stops) ? dataset.stops : [];

    extraStops.forEach((entry) => {
      if (entry && entry.id != null) usedIds.add(Number(entry.id));
    });

    let nextAutoId = 1;
    function allocateId() {
      while (usedIds.has(nextAutoId)) nextAutoId++;
      usedIds.add(nextAutoId);
      return nextAutoId++;
    }

    (dataset.buses || []).forEach((bus) => {
      (bus.routes || []).forEach((route) => {
        (route.stop_names || []).forEach((stop) => {
          const key = normalizeStop(stop);
          if (!stopMap.has(key)) {
            stopMap.set(key, {
              id: allocateId(),
              name_en: stop,
              route_count: 0,
              routes: [],
            });
          }
          const item = stopMap.get(key);
          if (!item.routes.some((r) => r.route_id === route.route_id)) {
            item.routes.push({ route_id: route.route_id, route_name: route.route_name, bus_name: bus.bus_name });
            item.route_count = item.routes.length;
          }
        });
      });
    });

    extraStops.forEach((entry) => {
      const name = typeof entry === "string" ? entry : entry.name_en;
      if (!name) return;
      const key = normalizeStop(name);
      if (!stopMap.has(key)) {
        const assignedId = (entry && entry.id != null) ? Number(entry.id) : allocateId();
        usedIds.add(assignedId);
        stopMap.set(key, {
          id: assignedId,
          name_en: name,
          route_count: 0,
          routes: [],
        });
      }
    });

    return Array.from(stopMap.values()).sort((a, b) => a.name_en.localeCompare(b.name_en));
  }

  const pool = require("../config/db");
  const result = await pool.query(
    `SELECT
       s.id,
       s.name_en,
       s.name_bn,
       COUNT(DISTINCT rs.route_id)::int AS route_count,
       COALESCE(
         JSON_AGG(DISTINCT JSONB_BUILD_OBJECT('route_id', r.id, 'route_name', r.route_name, 'bus_name', b.bus_name))
         FILTER (WHERE r.id IS NOT NULL),
         '[]'::json
       ) AS routes
     FROM stops s
     LEFT JOIN route_stops rs ON rs.stop_id = s.id
     LEFT JOIN routes r ON r.id = rs.route_id
     LEFT JOIN buses b ON b.bus_id = r.bus_id
     GROUP BY s.id, s.name_en, s.name_bn
     ORDER BY s.name_en ASC`
  );
  return result.rows;
}

async function createStop(input) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      const existingStops = await listAdminStops();
      if (existingStops.some((s) => normalizeStop(s.name_en) === normalizeStop(input.name_en))) {
        throw makeHttpError(409, `Stop "${input.name_en}" already exists.`);
      }
      const nextId = existingStops.reduce((m, s) => Math.max(m, Number(s.id) || 0), 0) + 1;
      const created = { id: nextId, name_en: input.name_en, route_count: 0, routes: [] };
      data.stops.push({ id: nextId, name_en: input.name_en });
      writeJsonDataset(target, data);
      return created;
    });
  }

  const pool = require("../config/db");
  const existing = await pool.query("SELECT id, name_en FROM stops");
  if (existing.rows.some((r) => normalizeStop(r.name_en) === normalizeStop(input.name_en))) {
    throw makeHttpError(409, `Stop "${input.name_en}" already exists.`);
  }
  const result = await pool.query(
    `INSERT INTO stops (name_en) VALUES ($1) RETURNING id, name_en, name_bn`,
    [input.name_en]
  );
  return { ...result.rows[0], route_count: 0, routes: [] };
}

async function updateStop(stopId, input) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      const all = await listAdminStops();
      const current = all.find((s) => Number(s.id) === Number(stopId));
      if (!current) throw makeHttpError(404, "Stop not found.");
      if (all.some((s) => Number(s.id) !== Number(stopId) && normalizeStop(s.name_en) === normalizeStop(input.name_en))) {
        throw makeHttpError(409, `Another stop named "${input.name_en}" already exists.`);
      }
      const oldNorm = normalizeStop(current.name_en);
      (data.buses || []).forEach((bus) => {
        (bus.routes || []).forEach((route) => {
          route.stop_names = (route.stop_names || []).map((name) =>
            normalizeStop(name) === oldNorm ? input.name_en : name
          );
        });
      });
      data.stops = (data.stops || []).map((entry) => {
        const name = typeof entry === "string" ? entry : entry.name_en;
        if (normalizeStop(name) === oldNorm) return { id: current.id, name_en: input.name_en };
        return entry;
      });
      writeJsonDataset(target, data);
      clearGraphCache();
      return {
        before: { id: current.id, name_en: current.name_en },
        after: { id: current.id, name_en: input.name_en },
      };
    });
  }

  const pool = require("../config/db");
  const all = await pool.query("SELECT id, name_en FROM stops");
  const current = all.rows.find((r) => Number(r.id) === Number(stopId));
  if (!current) throw makeHttpError(404, "Stop not found.");
  if (all.rows.some((r) => Number(r.id) !== Number(stopId) && normalizeStop(r.name_en) === normalizeStop(input.name_en))) {
    throw makeHttpError(409, `Another stop named "${input.name_en}" already exists.`);
  }
  const result = await pool.query(
    `UPDATE stops SET name_en = $1 WHERE id = $2 RETURNING id, name_en, name_bn`,
    [input.name_en, stopId]
  );
  clearGraphCache();
  return { before: current, after: result.rows[0] };
}

async function deleteStop(stopId) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      const all = await listAdminStops();
      const current = all.find((s) => Number(s.id) === Number(stopId));
      if (!current) throw makeHttpError(404, "Stop not found.");
      if (current.route_count > 0) {
        const routeList = current.routes.map((r) => r.route_id).join(", ");
        throw makeHttpError(
          409,
          `Cannot delete stop "${current.name_en}" because it is used by ${current.route_count} route(s): ${routeList}. Remove it from those routes first.`
        );
      }
      data.stops = (data.stops || []).filter(
        (entry) => normalizeStop(typeof entry === "string" ? entry : entry.name_en) !== normalizeStop(current.name_en)
      );
      writeJsonDataset(target, data);
      return { deleted: { id: current.id, name_en: current.name_en } };
    });
  }

  const pool = require("../config/db");
  const existing = await pool.query("SELECT id, name_en FROM stops WHERE id = $1", [stopId]);
  if (!existing.rows[0]) throw makeHttpError(404, "Stop not found.");
  const usage = await pool.query(
    `SELECT DISTINCT route_id FROM route_stops WHERE stop_id = $1 ORDER BY route_id`,
    [stopId]
  );
  if (usage.rows.length > 0) {
    const routeList = usage.rows.map((r) => r.route_id).join(", ");
    throw makeHttpError(
      409,
      `Cannot delete stop "${existing.rows[0].name_en}" because it is used by ${usage.rows.length} route(s): ${routeList}. Remove it from those routes first.`
    );
  }
  await pool.query("DELETE FROM stops WHERE id = $1", [stopId]);
  clearGraphCache();
  return { deleted: existing.rows[0] };
}

async function resolveOrCreateStops(client, stopNames) {
  const existingRes = await client.query("SELECT id, name_en FROM stops");
  const byNorm = new Map(existingRes.rows.map((r) => [normalizeStop(r.name_en), r]));
  const ids = [];

  for (const rawName of stopNames) {
    const norm = normalizeStop(rawName);
    let stop = byNorm.get(norm);
    if (!stop) {
      const inserted = await client.query(
        `INSERT INTO stops (name_en) VALUES ($1) RETURNING id, name_en`,
        [rawName]
      );
      stop = inserted.rows[0];
      byNorm.set(norm, stop);
    }
    ids.push(stop.id);
  }
  return ids;
}

async function createRoute(input) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      const bus = data.buses.find((b) => b.bus_id === input.bus_id);
      if (!bus) throw makeHttpError(404, `Bus "${input.bus_id}" not found.`);
      const allRouteIds = data.buses.flatMap((b) => (b.routes || []).map((r) => r.route_id));
      const routeId = input.route_id || nextPrefixedId(allRouteIds, "R");
      if (allRouteIds.some((id) => id.toLowerCase() === routeId.toLowerCase())) {
        throw makeHttpError(409, `Route ID "${routeId}" already exists.`);
      }
      const route = { route_id: routeId, route_name: input.route_name, stop_names: input.stop_names };
      bus.routes.push(route);
      writeJsonDataset(target, data);
      clearGraphCache();
      return { ...route, bus_id: bus.bus_id };
    });
  }

  const pool = require("../config/db");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const busRes = await client.query("SELECT bus_id FROM buses WHERE bus_id = $1", [input.bus_id]);
    if (!busRes.rows[0]) throw makeHttpError(404, `Bus "${input.bus_id}" not found.`);

    const existingRoutes = await client.query("SELECT id FROM routes");
    const routeId = input.route_id || nextPrefixedId(existingRoutes.rows.map((r) => r.id), "R");
    if (existingRoutes.rows.some((r) => r.id.toLowerCase() === routeId.toLowerCase())) {
      throw makeHttpError(409, `Route ID "${routeId}" already exists.`);
    }

    await client.query(
      `INSERT INTO routes (id, bus_id, route_name) VALUES ($1, $2, $3)`,
      [routeId, input.bus_id, input.route_name]
    );
    const stopIds = await resolveOrCreateStops(client, input.stop_names);
    for (let i = 0; i < stopIds.length; i++) {
      await client.query(
        `INSERT INTO route_stops (route_id, stop_id, stop_order) VALUES ($1, $2, $3)`,
        [routeId, stopIds[i], i + 1]
      );
    }
    await client.query("COMMIT");
    clearGraphCache();
    return { route_id: routeId, bus_id: input.bus_id, route_name: input.route_name, stop_names: input.stop_names };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function updateRoute(routeId, input) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      let oldBus = null;
      let oldRoute = null;
      let routeIdx = -1;
      for (const bus of data.buses) {
        const idx = (bus.routes || []).findIndex((r) => r.route_id === routeId);
        if (idx !== -1) {
          oldBus = bus;
          oldRoute = bus.routes[idx];
          routeIdx = idx;
          break;
        }
      }
      if (!oldRoute) throw makeHttpError(404, "Route not found.");
      const targetBus = data.buses.find((b) => b.bus_id === input.bus_id);
      if (!targetBus) throw makeHttpError(404, `Bus "${input.bus_id}" not found.`);

      const before = { bus_id: oldBus.bus_id, route_id: oldRoute.route_id, route_name: oldRoute.route_name, stop_names: oldRoute.stop_names.slice() };
      const updated = { route_id: routeId, route_name: input.route_name, stop_names: input.stop_names };
      if (oldBus.bus_id === targetBus.bus_id) {
        oldBus.routes[routeIdx] = updated;
      } else {
        oldBus.routes.splice(routeIdx, 1);
        targetBus.routes.push(updated);
      }
      writeJsonDataset(target, data);
      clearGraphCache();
      return { before, after: { ...updated, bus_id: targetBus.bus_id } };
    });
  }

  const pool = require("../config/db");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existing = await client.query(
      `SELECT r.id, r.bus_id, r.route_name,
              COALESCE(ARRAY_AGG(s.name_en ORDER BY rs.stop_order) FILTER (WHERE s.id IS NOT NULL), '{}') AS stop_names
       FROM routes r
       LEFT JOIN route_stops rs ON rs.route_id = r.id
       LEFT JOIN stops s ON s.id = rs.stop_id
       WHERE r.id = $1
       GROUP BY r.id, r.bus_id, r.route_name`,
      [routeId]
    );
    if (!existing.rows[0]) throw makeHttpError(404, "Route not found.");

    const busRes = await client.query("SELECT bus_id FROM buses WHERE bus_id = $1", [input.bus_id]);
    if (!busRes.rows[0]) throw makeHttpError(404, `Bus "${input.bus_id}" not found.`);

    await client.query(
      `UPDATE routes SET bus_id = $1, route_name = $2 WHERE id = $3`,
      [input.bus_id, input.route_name, routeId]
    );
    await client.query("DELETE FROM route_stops WHERE route_id = $1", [routeId]);
    const stopIds = await resolveOrCreateStops(client, input.stop_names);
    for (let i = 0; i < stopIds.length; i++) {
      await client.query(
        `INSERT INTO route_stops (route_id, stop_id, stop_order) VALUES ($1, $2, $3)`,
        [routeId, stopIds[i], i + 1]
      );
    }
    await client.query("COMMIT");
    clearGraphCache();
    return {
      before: existing.rows[0],
      after: { route_id: routeId, bus_id: input.bus_id, route_name: input.route_name, stop_names: input.stop_names },
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function deleteRoute(routeId) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const { target, data } = ensureWritableJsonDataset();
      for (const bus of data.buses) {
        const idx = (bus.routes || []).findIndex((r) => r.route_id === routeId);
        if (idx !== -1) {
          const [removed] = bus.routes.splice(idx, 1);
          writeJsonDataset(target, data);
          clearGraphCache();
          return { deleted: { route_id: removed.route_id, bus_id: bus.bus_id, route_name: removed.route_name } };
        }
      }
      throw makeHttpError(404, "Route not found.");
    });
  }

  const pool = require("../config/db");
  const existing = await pool.query("SELECT id AS route_id, bus_id, route_name FROM routes WHERE id = $1", [routeId]);
  if (!existing.rows[0]) throw makeHttpError(404, "Route not found.");
  await pool.query("DELETE FROM routes WHERE id = $1", [routeId]);
  clearGraphCache();
  return { deleted: existing.rows[0] };
}

module.exports = {
  CATALOG_QUERY,
  buildDatasetFromRows,
  getDataset,
  flattenRoutes,
  searchRoutes,
  validateBusInput,
  validateStopInput,
  validateRouteInput,
  createBus,
  updateBus,
  deleteBus,
  listAdminStops,
  createStop,
  updateStop,
  deleteStop,
  createRoute,
  updateRoute,
  deleteRoute,
};
