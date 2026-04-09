import { Router } from "express";
import { pool } from "@workspace/db";

const router = Router();

router.get("/patterns", async (req, res) => {
  try {
    const historyResult = await pool.query(
      "SELECT style, materials, plants, total_cost, area_m2 FROM project_history ORDER BY created_at DESC LIMIT 50"
    );
    const rows = historyResult.rows;
    if (rows.length === 0) {
      return res.json({
        favoriteStyle: null,
        styleConfidence: 0,
        topMaterials: [],
        topPlants: [],
        avgAreaM2: 0,
        adjustmentRate: 0
      });
    }
    const styleCounts: Record<string, number> = {};
    const materialCounts: Record<string, number> = {};
    const plantCounts: Record<string, number> = {};
    let totalArea = 0;
    for (const row of rows) {
      if (row.style) styleCounts[row.style] = (styleCounts[row.style] || 0) + 1;
      if (row.materials && typeof row.materials === "object") {
        for (const m of Object.values(row.materials as Record<string, string>)) {
          if (m) materialCounts[m] = (materialCounts[m] || 0) + 1;
        }
      }
      if (Array.isArray(row.plants)) {
        for (const p of row.plants as Array<{ name?: string }>) {
          if (p?.name) plantCounts[p.name] = (plantCounts[p.name] || 0) + 1;
        }
      }
      if (row.area_m2) totalArea += parseFloat(row.area_m2);
    }
    const favoriteStyle = Object.entries(styleCounts).sort((a, b) => b[1] - a[1])[0];
    const topMaterials = Object.entries(materialCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
    const topPlants = Object.entries(plantCounts).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
    res.json({
      favoriteStyle: favoriteStyle ? favoriteStyle[0] : null,
      styleConfidence: favoriteStyle ? Math.round((favoriteStyle[1] / rows.length) * 100) : 0,
      topMaterials,
      topPlants,
      avgAreaM2: rows.length > 0 ? Math.round(totalArea / rows.length * 10) / 10 : 0,
      adjustmentRate: 0
    });
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error computing patterns" });
  }
});

router.get("/", async (req, res) => {
  const limit = parseInt((req.query["limit"] as string) ?? "20", 10);
  try {
    const result = await pool.query(
      `SELECT id, project_id as "projectId", area_m2 as "areaM2", style, materials, plants,
       total_cost as "totalCost", adjustments, created_at as "createdAt"
       FROM project_history ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    res.json(result.rows);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error fetching history" });
  }
});

router.post("/", async (req, res) => {
  const { projectId, areaM2, style, materials, plants, totalCost, adjustments } = req.body;
  try {
    const result = await pool.query(
      `INSERT INTO project_history (project_id, area_m2, style, materials, plants, total_cost, adjustments)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, project_id as "projectId", area_m2 as "areaM2", style, materials, plants,
       total_cost as "totalCost", adjustments, created_at as "createdAt"`,
      [projectId, areaM2 ?? 0, style, JSON.stringify(materials ?? {}), JSON.stringify(plants ?? []), totalCost ?? 0, JSON.stringify(adjustments ?? {})]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    req.log.error(err);
    res.status(500).json({ error: "Error saving history" });
  }
});

export default router;
