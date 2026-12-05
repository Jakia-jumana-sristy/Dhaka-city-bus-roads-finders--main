const crypto = require("crypto");
const { dataSource } = require("./routeFinder");

const TOKEN_TTL_MS = 8 * 60 * 60 * 1000;
const IDLE_TIMEOUT_MS = 2 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_LIMIT = 8;
const failedLogins = new Map();
const memorySessions = new Map();

let legacyPasswordCache = null;

function adminUsername() {
  return (process.env.ADMIN_USER || process.env.ADMIN_USERNAME || "admin").trim();
}

function adminPasswordHash() {
  return (process.env.ADMIN_PASSWORD_HASH || "").trim();
}

function legacyAdminPassword() {
  return process.env.ADMIN_PASSWORD || "";
}

function adminConfigured() {
  return adminPasswordHash().length > 0 || legacyAdminPassword().length > 0;
}

function parseScryptHash(stored) {
  const parts = String(stored || "").split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return null;
  const [, salt, hashHex] = parts;
  if (!salt || !hashHex || !/^[0-9a-f]+$/i.test(hashHex)) return null;
  return { salt, hash: Buffer.from(hashHex, "hex") };
}

function verifyPasswordAgainstHash(password, storedHash) {
  const parsed = parseScryptHash(storedHash);
  if (!parsed) return false;
  const derived = crypto.scryptSync(String(password || ""), parsed.salt, parsed.hash.length);
  if (derived.length !== parsed.hash.length) return false;
  return crypto.timingSafeEqual(derived, parsed.hash);
}

function expectedLegacyPassword() {
  const password = legacyAdminPassword();
  const username = adminUsername();
  if (!password) return null;
  if (legacyPasswordCache && legacyPasswordCache.password === password && legacyPasswordCache.username === username) {
    return legacyPasswordCache;
  }
  const salt = crypto.randomBytes(16);
  legacyPasswordCache = {
    password,
    username,
    salt,
    hash: crypto.scryptSync(password, salt, 32),
  };
  return legacyPasswordCache;
}

function sessionKey() {
  const secret = process.env.SESSION_SECRET || process.env.ADMIN_SESSION_SECRET;
  if (secret) return secret;
  const material = adminPasswordHash() || legacyAdminPassword() || "dev-only-fallback";
  return crypto.createHash("sha256").update(`dhaka-bus-admin-v2:${material}`).digest();
}

function sameText(left, right) {
  const a = crypto.createHash("sha256").update(String(left)).digest();
  const b = crypto.createHash("sha256").update(String(right)).digest();
  return crypto.timingSafeEqual(a, b);
}

function signToken(username, sessionId) {
  const jti = sessionId || crypto.randomBytes(16).toString("hex");
  const body = Buffer.from(JSON.stringify({
    jti,
    u: username,
    exp: Date.now() + TOKEN_TTL_MS,
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", sessionKey()).update(body).digest("base64url");
  return { token: `${body}.${signature}`, jti };
}

async function createSession(username) {
  const jti = crypto.randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);
  const { token } = signToken(username, jti);

  if (dataSource() === "json") {
    memorySessions.set(jti, {
      username,
      lastSeenAt: Date.now(),
      expiresAt: expiresAt.getTime(),
      revoked: false,
    });
    return { token, jti, expiresAt };
  }

  const pool = require("../config/db");
  await pool.query(
    `INSERT INTO admin_sessions (id, username, expires_at)
     VALUES ($1, $2, $3)`,
    [jti, username, expiresAt.toISOString()]
  );
  return { token, jti, expiresAt };
}

function verifyTokenSignature(token) {
  if (!adminConfigured() || typeof token !== "string" || !token.includes(".")) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = crypto.createHmac("sha256", sessionKey()).update(body).digest("base64url");
  const given = Buffer.from(signature);
  const actual = Buffer.from(expected);
  if (given.length !== actual.length || !crypto.timingSafeEqual(given, actual)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload || payload.exp < Date.now() || !sameText(payload.u, adminUsername())) return null;
    return payload;
  } catch (error) {
    return null;
  }
}

async function verifySession(token) {
  const payload = verifyTokenSignature(token);
  if (!payload) return null;

  // Support legacy tokens without jti only if no session tracking id is present
  if (!payload.jti) return payload;

  const now = Date.now();
  if (dataSource() === "json") {
    const session = memorySessions.get(payload.jti);
    if (!session) return null;
    if (session.revoked || session.expiresAt < now || (now - session.lastSeenAt) > IDLE_TIMEOUT_MS) {
      memorySessions.delete(payload.jti);
      return null;
    }
    session.lastSeenAt = now;
    return payload;
  }

  const pool = require("../config/db");
  const result = await pool.query(
    `SELECT id, username, last_seen_at, expires_at, revoked
     FROM admin_sessions
     WHERE id = $1`,
    [payload.jti]
  );
  const row = result.rows[0];
  if (!row || row.revoked) return null;

  const expiresAt = new Date(row.expires_at).getTime();
  const lastSeenAt = new Date(row.last_seen_at).getTime();
  if (expiresAt < now || (now - lastSeenAt) > IDLE_TIMEOUT_MS) {
    await pool.query("UPDATE admin_sessions SET revoked = TRUE WHERE id = $1", [payload.jti]).catch(() => {});
    return null;
  }

  await pool.query("UPDATE admin_sessions SET last_seen_at = NOW() WHERE id = $1", [payload.jti]).catch(() => {});
  return payload;
}

async function revokeSession(token) {
  const payload = verifyTokenSignature(token);
  if (!payload || !payload.jti) return;

  if (dataSource() === "json") {
    memorySessions.delete(payload.jti);
    return;
  }

  const pool = require("../config/db");
  await pool.query("UPDATE admin_sessions SET revoked = TRUE WHERE id = $1", [payload.jti]).catch(() => {});
}

function readCookie(req, name) {
  const header = req.headers.cookie || "";
  const parts = header.split(";");
  for (const part of parts) {
    const text = part.trim();
    const index = text.indexOf("=");
    if (index === -1) continue;
    try {
      const key = decodeURIComponent(text.slice(0, index));
      if (key === name) return decodeURIComponent(text.slice(index + 1));
    } catch (error) {
      // ignore malformed cookie encoding
    }
  }
  return "";
}

function tokenFromRequest(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return readCookie(req, "admin_session");
}

function sessionCookie(token) {
  const parts = [
    `admin_session=${encodeURIComponent(token)}`,
    "HttpOnly",
    "Path=/",
    `Max-Age=${TOKEN_TTL_MS / 1000}`,
  ];
  if (process.env.NODE_ENV === "production") {
    parts.push("Secure", "SameSite=None");
  } else {
    parts.push("SameSite=Lax");
  }
  return parts.join("; ");
}

function clearSessionCookie() {
  const parts = [
    "admin_session=",
    "HttpOnly",
    "Path=/",
    "Max-Age=0",
  ];
  if (process.env.NODE_ENV === "production") {
    parts.push("Secure", "SameSite=None");
  } else {
    parts.push("SameSite=Lax");
  }
  return parts.join("; ");
}

function allowLoginAttempt(ip) {
  const key = ip || "unknown";
  const now = Date.now();
  const recent = (failedLogins.get(key) || []).filter((time) => now - time < LOGIN_WINDOW_MS);
  failedLogins.set(key, recent);
  return recent.length < LOGIN_LIMIT;
}

function recordFailedLogin(ip) {
  const key = ip || "unknown";
  const recent = failedLogins.get(key) || [];
  recent.push(Date.now());
  failedLogins.set(key, recent);
}

function clearFailedLogins(ip) {
  failedLogins.delete(ip || "unknown");
}

function checkLogin(username, password) {
  if (!adminConfigured()) return "unconfigured";

  const usernameOk = sameText(String(username || "").trim(), adminUsername());
  const hash = adminPasswordHash();
  let passwordOk = false;

  if (hash) {
    passwordOk = verifyPasswordAgainstHash(password, hash);
  } else {
    const expected = expectedLegacyPassword();
    if (!expected) return "unconfigured";
    const attempt = crypto.scryptSync(String(password || ""), expected.salt, 32);
    passwordOk = crypto.timingSafeEqual(attempt, expected.hash);
  }

  return passwordOk && usernameOk ? "ok" : "invalid";
}

async function requireAdmin(req, res, next) {
  if (!adminConfigured()) {
    return res.status(503).json({
      success: false,
      error: "Admin login is not configured on the server.",
    });
  }
  try {
    const token = tokenFromRequest(req);
    const payload = await verifySession(token);
    if (!payload) {
      return res.status(401).json({ success: false, error: "Admin login is required." });
    }
    req.admin = { username: payload.u, sessionToken: token };
    return next();
  } catch (error) {
    console.error("Session check error:", error.message);
    return res.status(401).json({ success: false, error: "Admin login is required." });
  }
}

module.exports = {
  adminConfigured,
  signToken: (username) => signToken(username).token,
  createSession,
  verifyToken: verifyTokenSignature,
  verifySession,
  revokeSession,
  tokenFromRequest,
  sessionCookie,
  clearSessionCookie,
  allowLoginAttempt,
  recordFailedLogin,
  clearFailedLogins,
  checkLogin,
  requireAdmin,
};
