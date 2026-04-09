import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { learningEvents } from "@workspace/db/schema";
import { sql, desc } from "drizzle-orm";

const router: IRouter = Router();

// ── POST /api/learning/events ─────────────────────────────────────────────────
// Body: { events: LearningEventInput[] }
router.post("/events", async (req, res) => {
  try {
    const { events } = req.body as {
      events?: Array<{
        eventType: string;
        inventoryItemId?: number | null;
        itemName?: string | null;
        itemType?: string | null;
        materialId?: string | null;
        style?: string | null;
        areaM2?: number | null;
        quantity?: number | null;
      }>;
    };

    if (!events || !Array.isArray(events) || events.length === 0) {
      res.status(400).json({ error: "events array is required" });
      return;
    }

    const rows = events.map((e) => ({
      eventType: e.eventType,
      inventoryItemId: e.inventoryItemId ?? null,
      itemName: e.itemName ?? null,
      itemType: e.itemType ?? null,
      materialId: e.materialId ?? null,
      style: e.style ?? null,
      areaM2: e.areaM2 != null ? String(e.areaM2) : null,
      quantity: e.quantity ?? null,
    }));

    await db.insert(learningEvents).values(rows);
    res.json({ ok: true, count: rows.length });
  } catch (err) {
    req.log.error(err, "learning/events insert error");
    res.status(500).json({ error: "Error al guardar eventos de aprendizaje" });
  }
});

// ── GET /api/learning/profile ─────────────────────────────────────────────────
// Returns a computed user preference profile derived from all past events.
router.get("/profile", async (req, res) => {
  try {
    // ① Top plants — ranked by acceptance frequency
    const topPlants = await db.execute(sql`
      SELECT
        inventory_item_id   AS "itemId",
        item_name           AS "name",
        item_type           AS "type",
        COUNT(*)::int       AS "usageCount"
      FROM learning_events
      WHERE event_type = 'plant_accepted'
        AND inventory_item_id IS NOT NULL
      GROUP BY inventory_item_id, item_name, item_type
      ORDER BY COUNT(*) DESC
      LIMIT 15
    `);

    // ② Style preferences
    const styleStats = await db.execute(sql`
      SELECT
        style,
        COUNT(*)::int AS "count"
      FROM learning_events
      WHERE event_type = 'design_generated'
        AND style IS NOT NULL
      GROUP BY style
      ORDER BY COUNT(*) DESC
    `);

    // ③ Material preferences
    const materialStats = await db.execute(sql`
      SELECT
        material_id  AS "materialId",
        COUNT(*)::int AS "count"
      FROM learning_events
      WHERE event_type = 'material_applied'
        AND material_id IS NOT NULL
      GROUP BY material_id
      ORDER BY COUNT(*) DESC
      LIMIT 8
    `);

    // ④ Average density (plants per m²) from design sessions
    const densityResult = await db.execute(sql`
      SELECT
        AVG(CAST(quantity AS numeric) / NULLIF(CAST(area_m2 AS numeric), 0)) AS "avgPerM2"
      FROM learning_events
      WHERE event_type = 'plant_accepted'
        AND quantity IS NOT NULL
        AND area_m2 IS NOT NULL
        AND CAST(area_m2 AS numeric) > 0
    `);

    // ⑤ Total designs
    const totalDesigns = await db.execute(sql`
      SELECT COUNT(*)::int AS "total"
      FROM learning_events
      WHERE event_type = 'design_generated'
    `);

    const plants = (topPlants.rows ?? []) as Array<{ itemId: number; name: string; type: string; usageCount: number }>;
    const styles = (styleStats.rows ?? []) as Array<{ style: string; count: number }>;
    const materials = (materialStats.rows ?? []) as Array<{ materialId: string; count: number }>;
    const avgDensityRaw = (densityResult.rows ?? [])[0] as { avgPerM2: string | null } | undefined;
    const totalDesignsRaw = (totalDesigns.rows ?? [])[0] as { total: number } | undefined;

    const avgDensity = avgDensityRaw?.avgPerM2 ? parseFloat(avgDensityRaw.avgPerM2) : null;
    const total = totalDesignsRaw?.total ?? 0;

    // Build human-readable summary for GPT-4o injection
    let summary = "";
    if (total > 0) {
      const topStyle = styles[0]?.style ?? null;
      const topPlantNames = plants.slice(0, 3).map((p) => p.name).join(", ");
      const topMatNames = materials.slice(0, 2).map((m) => m.materialId).join(", ");
      summary = [
        topStyle ? `Estilo preferido: ${topStyle}` : "",
        topPlantNames ? `Plantas favoritas: ${topPlantNames}` : "",
        topMatNames ? `Materiales frecuentes: ${topMatNames}` : "",
        avgDensity ? `Densidad típica: ${avgDensity.toFixed(1)} plantas/m²` : "",
      ]
        .filter(Boolean)
        .join(". ");
    }

    res.json({
      totalDesigns: total,
      topPlants: plants,
      topStyles: styles,
      topMaterials: materials,
      avgDensityPerM2: avgDensity,
      summary,
    });
  } catch (err) {
    req.log.error(err, "learning/profile query error");
    res.status(500).json({ error: "Error al calcular perfil de aprendizaje" });
  }
});

export default router;
