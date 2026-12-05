const express = require("express");
const { dataSource } = require("../services/routeFinder");
const {
  allowLoginAttempt,
  recordFailedLogin,
  clearFailedLogins,
  checkLogin,
  createSession,
  revokeSession,
  tokenFromRequest,
  sessionCookie,
  clearSessionCookie,
  requireAdmin,
} = require("../services/adminAuth");
const {
  listReports,
  getReportById,
  updateReport,
  validateStatusUpdate,
} = require("../services/reportsStore");
const {
  getDataset,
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
} = require("../services/catalog");
const { recordAudit, listAuditLogs } = require("../services/auditLog");

const router = express.Router();

function handleCatalogError(res, error, fallbackMessage) {
  if (error && error.status) {
    return res.status(error.status).json({ success: false, error: error.message });
  }
  console.error("Admin catalog error:", (error && error.code) || "", error ? error.message : "");
  return res.status(500).json({ success: false, error: fallbackMessage });
}

router.post("/login", async (req, res) => {
  if (!allowLoginAttempt(req.ip)) {
    return res.status(429).json({
      success: false,
      error: "Too many login attempts. Please try again later.",
    });
  }

  const username = String((req.body && req.body.username) || "").trim();
  const password = req.body && req.body.password;
  const result = checkLogin(username, password);

  if (result === "unconfigured") {
    return res.status(503).json({
      success: false,
      error: "Admin login is not configured on the server.",
    });
  }

  if (result !== "ok") {
    recordFailedLogin(req.ip);
    return res.status(401).json({ success: false, error: "Invalid username or password." });
  }

  try {
    clearFailedLogins(req.ip);
    const { token } = await createSession(username);
    res.setHeader("Set-Cookie", sessionCookie(token));
    await recordAudit({
      actor: username,
      action: "admin_login",
      entityType: "session",
      details: "Admin signed in",
    }).catch(() => {});

    return res.json({
      success: true,
      message: "Admin login successful.",
      username,
      token,
      expiresInHours: 8,
    });
  } catch (error) {
    console.error("Admin login error:", error.code || "", error.message);
    return res.status(500).json({ success: false, error: "Could not start admin session." });
  }
});

router.post("/logout", async (req, res) => {
  const token = tokenFromRequest(req);
  if (token) {
    await revokeSession(token).catch(() => {});
  }
  res.setHeader("Set-Cookie", clearSessionCookie());
  if (req.admin && req.admin.username) {
    await recordAudit({
      actor: req.admin.username,
      action: "admin_logout",
      entityType: "session",
      details: "Admin signed out",
    }).catch(() => {});
  }
  return res.json({ success: true, message: "Logged out." });
});

router.get("/me", requireAdmin, (req, res) => {
  return res.json({
    success: true,
    authenticated: true,
    username: req.admin.username,
    dataSource: dataSource(),
  });
});

// ---- Reports management ----

router.get("/reports", requireAdmin, async (req, res) => {
  try {
    const status = req.query.status ? String(req.query.status) : "";
    const reports = await listReports({ status });
    return res.json({ success: true, total: reports.length, reports });
  } catch (error) {
    console.error("Admin report list error:", error.code || "", error.message);
    return res.status(500).json({ success: false, error: "Could not load reports." });
  }
});

router.patch("/reports/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, error: "Report id must be a positive number." });
  }

  const validation = validateStatusUpdate(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  try {
    const before = await getReportById(id);
    if (!before) {
      return res.status(404).json({ success: false, error: "Report not found." });
    }
    const report = await updateReport(id, validation.value, req.admin.username);
    await recordAudit({
      actor: req.admin.username,
      action: "report_updated",
      entityType: "report",
      entityId: String(id),
      beforeData: { status: before.status, adminNote: before.adminNote },
      afterData: { status: report.status, adminNote: report.adminNote },
      details: `Updated report #${id} to ${report.status}`,
    }).catch(() => {});

    return res.json({ success: true, report });
  } catch (error) {
    console.error("Admin report update error:", error.code || "", error.message);
    return res.status(500).json({ success: false, error: "Could not update the report." });
  }
});

// ---- Bus management ----

router.get("/buses", requireAdmin, async (req, res) => {
  try {
    const dataset = await getDataset();
    return res.json({ success: true, total: dataset.buses.length, buses: dataset.buses });
  } catch (error) {
    return handleCatalogError(res, error, "Could not load buses.");
  }
});

router.post("/buses", requireAdmin, async (req, res) => {
  const validation = validateBusInput(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  try {
    const bus = await createBus(validation.value);
    await recordAudit({
      actor: req.admin.username,
      action: "bus_created",
      entityType: "bus",
      entityId: bus.bus_id,
      afterData: { bus_id: bus.bus_id, bus_name: bus.bus_name, source_name: bus.source_name },
      details: `Added bus ${bus.bus_name} (${bus.bus_id})`,
    }).catch(() => {});
    return res.status(201).json({ success: true, bus });
  } catch (error) {
    return handleCatalogError(res, error, "Could not create bus.");
  }
});

async function handleUpdateBus(req, res) {
  const busId = String(req.params.busId || "").trim();
  const validation = validateBusInput(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  try {
    const { before, after } = await updateBus(busId, validation.value);
    await recordAudit({
      actor: req.admin.username,
      action: "bus_updated",
      entityType: "bus",
      entityId: busId,
      beforeData: before,
      afterData: after,
      details: `Updated bus ${after.bus_name} (${busId})`,
    }).catch(() => {});
    return res.json({ success: true, bus: after });
  } catch (error) {
    return handleCatalogError(res, error, "Could not update bus.");
  }
}

router.patch("/buses/:busId", requireAdmin, handleUpdateBus);
router.put("/buses/:busId", requireAdmin, handleUpdateBus);

router.delete("/buses/:busId", requireAdmin, async (req, res) => {
  const busId = String(req.params.busId || "").trim();
  const cascade = String(req.query.cascade || "").toLowerCase() === "true";

  try {
    const result = await deleteBus(busId, { cascade });
    await recordAudit({
      actor: req.admin.username,
      action: "bus_deleted",
      entityType: "bus",
      entityId: busId,
      beforeData: result.deleted,
      details: `Deleted bus ${result.deleted.bus_name} (${busId})`,
    }).catch(() => {});
    return res.json({ success: true, ...result });
  } catch (error) {
    return handleCatalogError(res, error, "Could not delete bus.");
  }
});

// ---- Route management (preserves route-stop ordering) ----

router.post("/routes", requireAdmin, async (req, res) => {
  const validation = validateRouteInput(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  try {
    const route = await createRoute(validation.value);
    await recordAudit({
      actor: req.admin.username,
      action: "route_created",
      entityType: "route",
      entityId: route.route_id,
      afterData: route,
      details: `Added route ${route.route_name} (${route.route_id})`,
    }).catch(() => {});
    return res.status(201).json({ success: true, route });
  } catch (error) {
    return handleCatalogError(res, error, "Could not create route.");
  }
});

async function handleUpdateRoute(req, res) {
  const routeId = String(req.params.routeId || "").trim();
  const validation = validateRouteInput(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  try {
    const { before, after } = await updateRoute(routeId, validation.value);
    await recordAudit({
      actor: req.admin.username,
      action: "route_updated",
      entityType: "route",
      entityId: routeId,
      beforeData: before,
      afterData: after,
      details: `Updated route ${after.route_name} (${routeId})`,
    }).catch(() => {});
    return res.json({ success: true, route: after });
  } catch (error) {
    return handleCatalogError(res, error, "Could not update route.");
  }
}

router.patch("/routes/:routeId", requireAdmin, handleUpdateRoute);
router.put("/routes/:routeId", requireAdmin, handleUpdateRoute);

router.delete("/routes/:routeId", requireAdmin, async (req, res) => {
  const routeId = String(req.params.routeId || "").trim();

  try {
    const result = await deleteRoute(routeId);
    await recordAudit({
      actor: req.admin.username,
      action: "route_deleted",
      entityType: "route",
      entityId: routeId,
      beforeData: result.deleted,
      details: `Deleted route ${result.deleted.route_name} (${routeId})`,
    }).catch(() => {});
    return res.json({ success: true, ...result });
  } catch (error) {
    return handleCatalogError(res, error, "Could not delete route.");
  }
});

// ---- Stop management ----

router.get("/stops", requireAdmin, async (req, res) => {
  try {
    const stops = await listAdminStops();
    return res.json({ success: true, total: stops.length, stops });
  } catch (error) {
    return handleCatalogError(res, error, "Could not load stops.");
  }
});

router.post("/stops", requireAdmin, async (req, res) => {
  const validation = validateStopInput(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  try {
    const stop = await createStop(validation.value);
    await recordAudit({
      actor: req.admin.username,
      action: "stop_created",
      entityType: "stop",
      entityId: String(stop.id),
      afterData: { id: stop.id, name_en: stop.name_en },
      details: `Added stop ${stop.name_en}`,
    }).catch(() => {});
    return res.status(201).json({ success: true, stop });
  } catch (error) {
    return handleCatalogError(res, error, "Could not create stop.");
  }
});

async function handleUpdateStop(req, res) {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, error: "Stop id must be a positive number." });
  }

  const validation = validateStopInput(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  try {
    const { before, after } = await updateStop(id, validation.value);
    await recordAudit({
      actor: req.admin.username,
      action: "stop_updated",
      entityType: "stop",
      entityId: String(id),
      beforeData: before,
      afterData: after,
      details: `Renamed stop "${before.name_en}" to "${after.name_en}"`,
    }).catch(() => {});
    return res.json({ success: true, stop: after });
  } catch (error) {
    return handleCatalogError(res, error, "Could not update stop.");
  }
}

router.patch("/stops/:id", requireAdmin, handleUpdateStop);
router.put("/stops/:id", requireAdmin, handleUpdateStop);

router.delete("/stops/:id", requireAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).json({ success: false, error: "Stop id must be a positive number." });
  }

  try {
    const result = await deleteStop(id);
    await recordAudit({
      actor: req.admin.username,
      action: "stop_deleted",
      entityType: "stop",
      entityId: String(id),
      beforeData: result.deleted,
      details: `Deleted unused stop "${result.deleted.name_en}"`,
    }).catch(() => {});
    return res.json({ success: true, ...result });
  } catch (error) {
    return handleCatalogError(res, error, "Could not delete stop.");
  }
});

// ---- Audit log ----

router.get("/audit-logs", requireAdmin, async (req, res) => {
  try {
    const logs = await listAuditLogs(req.query.limit || 50);
    return res.json({ success: true, total: logs.length, logs });
  } catch (error) {
    console.error("Audit log list error:", error.code || "", error.message);
    return res.status(500).json({ success: false, error: "Could not load audit log." });
  }
});

module.exports = router;
