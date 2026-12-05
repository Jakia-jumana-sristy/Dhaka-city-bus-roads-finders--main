// Load .env (PORT, DATA_SOURCE, DB_*, ADMIN_*, ALLOWED_ORIGINS) if dotenv is installed.
try { require("dotenv").config({ path: require("path").join(__dirname, ".env") }); } catch (error) { /* optional */ }

const http = require("http");
const express = require("express");
const cors = require("cors");

const { dataSource } = require("./services/routeFinder");
const { getDataset } = require("./services/catalog");
const busRoutes = require("./routes/busRoutes");
const catalogRoutes = require("./routes/catalogRoutes");
const reportRoutes = require("./routes/reportRoutes");
const adminRoutes = require("./routes/adminRoutes");

const PORT = process.env.PORT || 8000;
const app = express();

function getAllowedOrigins() {
  const raw = process.env.ALLOWED_ORIGINS || process.env.FRONTEND_URL || "";
  return String(raw)
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function isLocalDevOrigin(origin) {
  return /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(origin)
    || /^https:\/\/[a-z0-9-]+-\d+\.app\.github\.dev$/i.test(origin);
}

app.set("trust proxy", 1);
app.disable("x-powered-by");

// Security headers
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-XSS-Protection", "0");
  if (req.path.startsWith("/api/admin")) {
    res.setHeader("Cache-Control", "no-store");
  }
  next();
});

app.use(cors({
  origin(origin, callback) {
    if (!origin) return callback(null, true);
    const allowed = getAllowedOrigins();
    const normalized = origin.replace(/\/+$/, "");
    if (allowed.includes(normalized)) {
      return callback(null, true);
    }
    if (process.env.NODE_ENV !== "production" && isLocalDevOrigin(normalized)) {
      return callback(null, true);
    }
    if (process.env.NODE_ENV !== "production" && allowed.length === 0) {
      return callback(null, true);
    }
    return callback(null, false);
  },
  credentials: true,
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
}));

// Enforce 16 KB JSON request body cap
app.use(express.json({ limit: "16kb" }));

app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Dhaka Bus Finder backend is running",
    endpoints: [
      "/api/health",
      "/api/buses",
      "/api/buses/search",
      "/api/routes",
      "/api/routes/search",
      "/api/stops",
      "/api/search",
      "/api/reports",
      "/api/admin/login",
      "/api/admin/logout",
      "/api/admin/me",
      "/api/admin/reports",
      "/api/admin/buses",
      "/api/admin/routes",
      "/api/admin/stops",
      "/api/admin/audit-logs",
    ],
  });
});

app.get("/api/health", (req, res) => {
  res.json({
    success: true,
    message: "Backend is running!",
    dataSource: dataSource(),
  });
});

// Core search, catalog, reports, and admin APIs
app.use("/api", busRoutes);
app.use("/api", catalogRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/admin", adminRoutes);

// Method Not Allowed (405) for known endpoints hit with an unsupported HTTP verb
const knownMethodMap = new Map([
  ["/api/health", ["GET"]],
  ["/api/buses", ["GET"]],
  ["/api/buses/search", ["GET"]],
  ["/api/routes", ["GET"]],
  ["/api/routes/search", ["POST"]],
  ["/api/stops", ["GET"]],
  ["/api/search", ["GET"]],
  ["/api/admin/login", ["POST"]],
  ["/api/admin/logout", ["POST"]],
  ["/api/admin/me", ["GET"]],
]);

app.use((req, res) => {
  const allowedMethods = knownMethodMap.get(req.path);
  if (allowedMethods) {
    res.setHeader("Allow", allowedMethods.join(", "));
    return res.status(405).json({
      success: false,
      error: `Method ${req.method} is not allowed on ${req.path}.`,
    });
  }
  return res.status(404).json({
    success: false,
    message: "API route not found",
  });
});

app.use((error, req, res, next) => {
  if (error.type === "entity.parse.failed" || (error instanceof SyntaxError && error.status === 400)) {
    return res.status(400).json({ success: false, error: "Request body must be valid JSON." });
  }
  if (error.type === "entity.too.large") {
    return res.status(413).json({ success: false, error: "Request body exceeds the 16 KB limit." });
  }
  console.error("Unhandled error:", error.message);
  return res.status(500).json({ error: "Internal Server Error" });
});

const server = http.createServer(app);
server.app = app;

// Only listen when run directly (`node server.js`); tests import the server.
if (require.main === module) {
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Backend running on port ${PORT}`);
    console.log(`Route data source: ${dataSource()}`);
    getDataset()
      .then((dataset) => {
        console.log(`Total buses loaded: ${dataset.buses.length}`);
      })
      .catch((error) => {
        console.error("Could not load buses at startup:", error.message);
      });
  });
}

module.exports = server;
