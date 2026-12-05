const { Pool } = require("pg");
require("dotenv").config({ path: require("path").join(__dirname, "..", ".env") });

// Supabase (and other hosted Postgres) provides one DATABASE_URL connection string.
// Local Postgres can still use the discrete DB_* environment variables.
function shouldUseSsl(connectionString) {
  if (/sslmode=disable/i.test(connectionString)) return false;
  if (/localhost|127\.0\.0\.1/i.test(connectionString)) return false;
  return true;
}

function poolConfig() {
  if (process.env.DATABASE_URL) {
    const connectionString = process.env.DATABASE_URL.trim();
    return {
      connectionString,
      ssl: shouldUseSsl(connectionString) ? { rejectUnauthorized: false } : false,
      max: Number(process.env.DB_POOL_MAX) || 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    };
  }

  return {
    user: process.env.DB_USER,
    host: process.env.DB_HOST,
    database: process.env.DB_NAME,
    password: process.env.DB_PASSWORD,
    port: Number(process.env.DB_PORT) || 5432,
    max: Number(process.env.DB_POOL_MAX) || 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  };
}

function formatConnectionError(error) {
  if (!error) return "Unknown database error.";
  const code = error.code || "";
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") {
    return "Database host could not be resolved. Check DATABASE_URL or DB_HOST.";
  }
  if (code === "ECONNREFUSED") {
    return "Database connection was refused. Verify the PostgreSQL host/port and firewall.";
  }
  if (code === "28P01" || /password authentication failed/i.test(error.message || "")) {
    return "Database authentication failed. Check the database username/password in DATABASE_URL.";
  }
  if (/self-signed certificate|ssl/i.test(error.message || "")) {
    return "Database TLS/SSL handshake failed. Check SSL settings in DATABASE_URL.";
  }
  return `Database connection error${code ? ` (${code})` : ""}: ${error.message}`;
}

const pool = new Pool(poolConfig());

// The pool connects on the first query, not when this file is loaded,
// so JSON mode never tries to open a database it does not use.
pool.on("error", (error) => {
  console.error("Unexpected database error:", formatConnectionError(error));
});

pool.formatConnectionError = formatConnectionError;
pool.checkConnection = async function checkConnection() {
  try {
    await pool.query("SELECT 1");
    return { ok: true };
  } catch (error) {
    return { ok: false, error: formatConnectionError(error) };
  }
};

module.exports = pool;
