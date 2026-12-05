const fs = require("fs");
const path = require("path");
const { dataSource } = require("./routeFinder");

const CATEGORIES = [
  "wrong_route",
  "missing_stop",
  "missing_bus",
  "service_issue",
  "other",
];

const CATEGORY_ALIASES = {
  wrong_route: "wrong_route",
  wrong_stop_order: "wrong_route",
  missing_stop: "missing_stop",
  missing_bus: "missing_bus",
  missing_service: "missing_bus",
  service_issue: "service_issue",
  changed_service: "service_issue",
  other: "other",
};

const STATUSES = ["pending", "under_review", "resolved", "dismissed"];

const REPORT_LIMIT = 5;
const REPORT_WINDOW_MS = 60 * 60 * 1000;
const submissions = new Map();

let writeQueue = Promise.resolve();

function reportsFile() {
  return process.env.REPORTS_FILE || path.join(__dirname, "..", "data", "reports.json");
}

function cleanText(value) {
  return String(value == null ? "" : value).replace(/[\u0000-\u001F\u007F]/g, "").trim();
}

function normalizeCategory(raw) {
  const key = cleanText(raw).toLowerCase().replace(/[\s-]+/g, "_");
  return CATEGORY_ALIASES[key] || "";
}

function normalizeStatus(raw) {
  return cleanText(raw).toLowerCase().replace(/[\s-]+/g, "_");
}

function validateReportInput(body) {
  const source = body || {};
  const rawName = cleanText(source.name);
  const name = rawName === "" ? "Anonymous" : rawName;
  const rawCategory = source.category != null ? source.category : (source.reportType || source.report_type);
  const category = normalizeCategory(rawCategory);
  const description = cleanText(source.description);
  const contact = cleanText(source.contact);
  const busId = cleanText(source.busId != null ? source.busId : source.bus_id);
  const routeId = cleanText(source.routeId != null ? source.routeId : source.route_id);
  const stopName = cleanText(source.stopName != null ? source.stopName : source.stop_name);

  if (rawName !== "" && (name.length < 2 || name.length > 80)) {
    return { error: "Name must be between 2 and 80 characters, or left blank." };
  }
  if (!CATEGORIES.includes(category)) {
    return { error: "Choose a valid report category." };
  }
  if (description.length < 10 || description.length > 1000) {
    return { error: "Description must be between 10 and 1000 characters." };
  }
  if (contact && (contact.length < 5 || contact.length > 120)) {
    return { error: "Contact must be between 5 and 120 characters, or left blank." };
  }
  if (busId.length > 20) {
    return { error: "Bus reference is too long." };
  }
  if (routeId.length > 20) {
    return { error: "Route reference is too long." };
  }
  if (stopName.length > 100) {
    return { error: "Stop name reference must be 100 characters or fewer." };
  }

  return {
    value: {
      name,
      category,
      busId: busId || null,
      routeId: routeId || null,
      stopName: stopName || null,
      description,
      contact: contact || null,
    },
  };
}

function validateStatusUpdate(body) {
  const source = body || {};
  const status = normalizeStatus(source.status);
  const hasNote = Object.prototype.hasOwnProperty.call(source, "adminNote")
    || Object.prototype.hasOwnProperty.call(source, "admin_note");
  const adminNote = cleanText(
    hasNote ? (source.adminNote != null ? source.adminNote : source.admin_note) : ""
  );

  if (!STATUSES.includes(status)) {
    return { error: "Status must be pending, under_review, resolved, or dismissed." };
  }
  if (hasNote && adminNote.length > 500) {
    return { error: "Admin note must be 500 characters or fewer." };
  }

  return {
    value: {
      status,
      adminNote: hasNote ? (adminNote || null) : undefined,
    },
  };
}

function allowSubmission(ip) {
  const key = ip || "unknown";
  const now = Date.now();
  const recent = (submissions.get(key) || []).filter((time) => now - time < REPORT_WINDOW_MS);
  if (recent.length >= REPORT_LIMIT) {
    submissions.set(key, recent);
    return false;
  }
  recent.push(now);
  submissions.set(key, recent);
  return true;
}

function resetSubmissionLimits() {
  submissions.clear();
}

function withLock(work) {
  const run = writeQueue.then(work, work);
  writeQueue = run.then(() => undefined, () => undefined);
  return run;
}

function readJsonReports() {
  const file = reportsFile();
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!Array.isArray(parsed)) throw new Error("Reports file is invalid.");
  return parsed;
}

function writeJsonReports(reports) {
  const file = reportsFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(reports, null, 2));
  fs.renameSync(temporary, file);
}

function toApi(row) {
  return {
    id: Number(row.id),
    name: row.name,
    category: row.category,
    busId: row.busId != null ? row.busId : (row.bus_id || null),
    routeId: row.routeId != null ? row.routeId : (row.route_id || null),
    stopName: row.stopName != null ? row.stopName : (row.stop_name || null),
    description: row.description,
    contact: row.contact || null,
    status: row.status,
    adminNote: row.adminNote != null ? row.adminNote : (row.admin_note || null),
    reviewedBy: row.reviewedBy != null ? row.reviewedBy : (row.reviewed_by || null),
    reviewedAt: row.reviewedAt != null ? row.reviewedAt : (row.reviewed_at || null),
    createdAt: row.createdAt || row.created_at,
    updatedAt: row.updatedAt || row.updated_at,
  };
}

function toPublic(report) {
  return {
    id: report.id,
    category: report.category,
    busId: report.busId || null,
    routeId: report.routeId || null,
    stopName: report.stopName || null,
    status: report.status,
    createdAt: report.createdAt,
  };
}

async function createReport(input) {
  if (dataSource() === "json") {
    return withLock(async () => {
      const reports = readJsonReports();
      const now = new Date().toISOString();
      const report = {
        id: reports.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1,
        ...input,
        status: "pending",
        adminNote: null,
        reviewedBy: null,
        reviewedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      reports.push(report);
      writeJsonReports(reports);
      return report;
    });
  }

  const pool = require("../config/db");
  const result = await pool.query(
    `INSERT INTO reports (name, category, bus_id, route_id, stop_name, description, contact)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, name, category, bus_id, route_id, stop_name, description, contact, status, admin_note, reviewed_by, reviewed_at, created_at, updated_at`,
    [input.name, input.category, input.busId, input.routeId, input.stopName, input.description, input.contact]
  );
  return toApi(result.rows[0]);
}

async function listReports(filters = {}) {
  const statusFilter = filters.status ? normalizeStatus(filters.status) : "";

  if (dataSource() === "json") {
    return readJsonReports()
      .map(toApi)
      .filter((r) => !statusFilter || r.status === statusFilter)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || b.id - a.id);
  }

  const pool = require("../config/db");
  const params = [];
  let where = "";
  if (statusFilter && STATUSES.includes(statusFilter)) {
    params.push(statusFilter);
    where = "WHERE status = $1";
  }
  const result = await pool.query(
    `SELECT id, name, category, bus_id, route_id, stop_name, description, contact, status, admin_note, reviewed_by, reviewed_at, created_at, updated_at
     FROM reports
     ${where}
     ORDER BY created_at DESC, id DESC`,
    params
  );
  return result.rows.map(toApi);
}

async function getReportById(id) {
  if (dataSource() === "json") {
    const found = readJsonReports().find((item) => Number(item.id) === id);
    return found ? toApi(found) : null;
  }

  const pool = require("../config/db");
  const result = await pool.query(
    `SELECT id, name, category, bus_id, route_id, stop_name, description, contact, status, admin_note, reviewed_by, reviewed_at, created_at, updated_at
     FROM reports
     WHERE id = $1`,
    [id]
  );
  return result.rows[0] ? toApi(result.rows[0]) : null;
}

async function updateReport(id, update, reviewer = "admin") {
  if (dataSource() === "json") {
    return withLock(async () => {
      const reports = readJsonReports();
      const index = reports.findIndex((item) => Number(item.id) === id);
      if (index === -1) return null;
      const current = toApi(reports[index]);
      const now = new Date().toISOString();
      const next = {
        ...current,
        status: update.status,
        adminNote: update.adminNote === undefined ? current.adminNote : update.adminNote,
        reviewedBy: reviewer,
        reviewedAt: now,
        updatedAt: now,
      };
      reports[index] = next;
      writeJsonReports(reports);
      return next;
    });
  }

  const pool = require("../config/db");
  const result = await pool.query(
    `UPDATE reports
     SET status = $1,
         admin_note = CASE WHEN $2::boolean THEN $3 ELSE admin_note END,
         reviewed_by = $4,
         reviewed_at = NOW(),
         updated_at = NOW()
     WHERE id = $5
     RETURNING id, name, category, bus_id, route_id, stop_name, description, contact, status, admin_note, reviewed_by, reviewed_at, created_at, updated_at`,
    [update.status, update.adminNote !== undefined, update.adminNote || null, reviewer, id]
  );
  return result.rows[0] ? toApi(result.rows[0]) : null;
}

module.exports = {
  CATEGORIES,
  STATUSES,
  validateReportInput,
  validateStatusUpdate,
  allowSubmission,
  resetSubmissionLimits,
  toPublic,
  createReport,
  listReports,
  getReportById,
  updateReport,
};
