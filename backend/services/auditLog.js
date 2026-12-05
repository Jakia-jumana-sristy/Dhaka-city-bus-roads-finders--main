const fs = require("fs");
const path = require("path");
const { dataSource } = require("./routeFinder");

let writeQueue = Promise.resolve();

function auditLogFile() {
  return process.env.AUDIT_LOG_FILE || path.join(__dirname, "..", "data", "audit_log.json");
}

function withLock(work) {
  const run = writeQueue.then(work, work);
  writeQueue = run.then(() => undefined, () => undefined);
  return run;
}

function readJsonLogs() {
  const file = auditLogFile();
  if (!fs.existsSync(file)) return [];
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  return Array.isArray(parsed) ? parsed : [];
}

function writeJsonLogs(entries) {
  const file = auditLogFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(entries, null, 2));
  fs.renameSync(temp, file);
}

function toApi(row) {
  return {
    id: Number(row.id),
    actor: row.actor,
    action: row.action,
    entityType: row.entityType || row.entity_type,
    entityId: row.entityId != null ? row.entityId : (row.entity_id || null),
    beforeData: row.beforeData !== undefined ? row.beforeData : (row.before_data || null),
    afterData: row.afterData !== undefined ? row.afterData : (row.after_data || null),
    details: row.details || null,
    createdAt: row.createdAt || row.created_at,
  };
}

async function recordAudit({ actor, action, entityType, entityId = null, beforeData = null, afterData = null, details = null }) {
  const safeActor = String(actor || "admin").slice(0, 80);
  const safeAction = String(action || "unknown").slice(0, 60);
  const safeEntityType = String(entityType || "system").slice(0, 40);
  const safeEntityId = entityId != null ? String(entityId).slice(0, 80) : null;
  const safeDetails = details != null ? String(details).slice(0, 500) : null;

  if (dataSource() === "json") {
    return withLock(async () => {
      const entries = readJsonLogs();
      const entry = {
        id: entries.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1,
        actor: safeActor,
        action: safeAction,
        entityType: safeEntityType,
        entityId: safeEntityId,
        beforeData,
        afterData,
        details: safeDetails,
        createdAt: new Date().toISOString(),
      };
      entries.unshift(entry);
      if (entries.length > 500) entries.length = 500;
      writeJsonLogs(entries);
      return entry;
    });
  }

  const pool = require("../config/db");
  const result = await pool.query(
    `INSERT INTO audit_log (actor, action, entity_type, entity_id, before_data, after_data, details)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7)
     RETURNING id, actor, action, entity_type, entity_id, before_data, after_data, details, created_at`,
    [
      safeActor,
      safeAction,
      safeEntityType,
      safeEntityId,
      beforeData != null ? JSON.stringify(beforeData) : null,
      afterData != null ? JSON.stringify(afterData) : null,
      safeDetails,
    ]
  );
  return toApi(result.rows[0]);
}

async function listAuditLogs(limit = 50) {
  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);

  if (dataSource() === "json") {
    return readJsonLogs().slice(0, safeLimit).map(toApi);
  }

  const pool = require("../config/db");
  const result = await pool.query(
    `SELECT id, actor, action, entity_type, entity_id, before_data, after_data, details, created_at
     FROM audit_log
     ORDER BY created_at DESC, id DESC
     LIMIT $1`,
    [safeLimit]
  );
  return result.rows.map(toApi);
}

module.exports = {
  recordAudit,
  listAuditLogs,
};
