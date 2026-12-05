const express = require("express");
const { getGraph, searchRoute } = require("../services/routeFinder");
const { getDataset, flattenRoutes, searchRoutes } = require("../services/catalog");

const router = express.Router();

function databaseError(res, error) {
  console.error("Catalog error:", error.code || "", error.message);
  return res.status(500).json({ success: false, error: "Bus data is unavailable." });
}

router.get("/buses", async (req, res) => {
  try {
    const dataset = await getDataset();
    return res.json({
      success: true,
      total: dataset.buses.length,
      buses: dataset.buses,
    });
  } catch (error) {
    return databaseError(res, error);
  }
});

router.get("/buses/search", async (req, res) => {
  const query = String(req.query.q || req.query.query || "").trim();
  if (query.length < 2) {
    return res.status(400).json({
      success: false,
      error: "Enter at least 2 characters to search buses.",
      results: [],
    });
  }

  try {
    const results = searchRoutes(await getDataset(), query);
    return res.json({
      success: true,
      query,
      total: results.length,
      results,
      message: results.length ? undefined : "No buses matched that search.",
    });
  } catch (error) {
    return databaseError(res, error);
  }
});

router.get("/routes", async (req, res) => {
  try {
    const routes = flattenRoutes(await getDataset());
    return res.json({ success: true, total: routes.length, routes });
  } catch (error) {
    return databaseError(res, error);
  }
});

// Same searchRoute() as GET /api/search. The page can keep using GET.
router.post("/routes/search", async (req, res) => {
  try {
    const start = req.body && req.body.start;
    const end = req.body && req.body.end;
    const graph = await getGraph();
    const { status, body } = searchRoute(graph, start, end);
    return res.status(status).json(body);
  } catch (error) {
    console.error("Route search error:", error.message);
    return res.status(500).json({ error: "Internal Server Error" });
  }
});

module.exports = router;
