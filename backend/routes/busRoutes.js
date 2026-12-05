const express = require("express");
const router = express.Router();
const { getGraph, searchRoute } = require("../services/routeFinder");

// Mounted by server.js at /api. Uses the same searchRoute() as POST /api/routes/search.
router.get("/search", async (req, res) => {
  try {
    const { start, end } = req.query;
    const graph = await getGraph();
    const { status, body } = searchRoute(graph, start, end);
    res.status(status).json(body);
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

router.get("/stops", async (req, res) => {
  try {
    const graph = await getGraph();
    res.json({ success: true, stops: Object.keys(graph).sort() });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

module.exports = router;
