const express = require("express");
const { dataSource } = require("../services/routeFinder");
const { getDataset } = require("../services/catalog");
const {
  validateReportInput,
  allowSubmission,
  createReport,
  toPublic,
} = require("../services/reportsStore");

const router = express.Router();

router.post("/", async (req, res) => {
  const validation = validateReportInput(req.body);
  if (validation.error) {
    return res.status(400).json({ success: false, error: validation.error });
  }

  try {
    // Verify optional bus/route references against known records before consuming rate-limit quota
    if (validation.value.busId || validation.value.routeId) {
      const dataset = await getDataset();
      if (validation.value.busId && !dataset.buses.some((b) => b.bus_id === validation.value.busId)) {
        return res.status(400).json({ success: false, error: "Selected bus was not found." });
      }
      if (validation.value.routeId) {
        const hasRoute = dataset.buses.some((b) =>
          (b.routes || []).some((r) => r.route_id === validation.value.routeId)
        );
        if (!hasRoute) {
          return res.status(400).json({ success: false, error: "Selected route was not found." });
        }
      }
    }

    if (!allowSubmission(req.ip)) {
      return res.status(429).json({
        success: false,
        error: "Too many reports from this connection (limit 5 per hour). Please try again later.",
      });
    }

    const report = await createReport(validation.value);
    return res.status(201).json({
      success: true,
      message: "Report submitted.",
      report: toPublic(report),
    });
  } catch (error) {
    console.error("Report save error:", error.code || "", error.message);
    const hint = dataSource() === "postgres" && error.code
      ? "Database could not save the report."
      : "Could not save the report.";
    return res.status(500).json({ success: false, error: hint });
  }
});

module.exports = router;
