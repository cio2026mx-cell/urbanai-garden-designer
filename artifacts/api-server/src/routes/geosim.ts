import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import {
  geosimTerrains,
  geosimPlantCatalog,
  geosimDesigns,
  geosimSimulations,
} from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { z } from "zod";

const router: IRouter = Router();

// ─── Plant catalog seed (in-memory default, seeded to DB once) ─────────────
const DEFAULT_PLANTS = [
  { name: "Pasto Bermuda", nameScientific: "Cynodon dactylon", category: "grass", initialSizeM: "0.05", maxSizeM: "0.12", growthRatePerYear: "0.02", pricePerUnit: "80", maintenanceCostPerYear: "1200", waterNeedLPerDay: "4", survivalProbability: "0.97", iconEmoji: "🌿", color: "#4ade80" },
  { name: "Árbol de Huanacaxtle", nameScientific: "Enterolobium cyclocarpum", category: "tree", initialSizeM: "1.5", maxSizeM: "25", growthRatePerYear: "2.0", pricePerUnit: "3500", maintenanceCostPerYear: "400", waterNeedLPerDay: "15", survivalProbability: "0.88", iconEmoji: "🌳", color: "#16a34a" },
  { name: "Palmera Washingtonia", nameScientific: "Washingtonia robusta", category: "tree", initialSizeM: "2.0", maxSizeM: "30", growthRatePerYear: "1.5", pricePerUnit: "2800", maintenanceCostPerYear: "300", waterNeedLPerDay: "10", survivalProbability: "0.92", iconEmoji: "🌴", color: "#15803d" },
  { name: "Bugambilia", nameScientific: "Bougainvillea glabra", category: "shrub", initialSizeM: "0.5", maxSizeM: "6", growthRatePerYear: "0.8", pricePerUnit: "250", maintenanceCostPerYear: "180", waterNeedLPerDay: "2", survivalProbability: "0.94", iconEmoji: "🌺", color: "#e11d48" },
  { name: "Jacaranda", nameScientific: "Jacaranda mimosifolia", category: "tree", initialSizeM: "1.0", maxSizeM: "15", growthRatePerYear: "1.2", pricePerUnit: "2200", maintenanceCostPerYear: "350", waterNeedLPerDay: "12", survivalProbability: "0.85", iconEmoji: "🌸", color: "#7c3aed" },
  { name: "Nopal", nameScientific: "Opuntia ficus-indica", category: "shrub", initialSizeM: "0.3", maxSizeM: "4", growthRatePerYear: "0.3", pricePerUnit: "150", maintenanceCostPerYear: "50", waterNeedLPerDay: "0.5", survivalProbability: "0.98", iconEmoji: "🌵", color: "#84cc16" },
  { name: "Helecho Boston", nameScientific: "Nephrolepis exaltata", category: "flower", initialSizeM: "0.2", maxSizeM: "0.8", growthRatePerYear: "0.15", pricePerUnit: "120", maintenanceCostPerYear: "300", waterNeedLPerDay: "1.5", survivalProbability: "0.82", iconEmoji: "🌿", color: "#22c55e" },
  { name: "Laurel de la India", nameScientific: "Ficus microcarpa", category: "tree", initialSizeM: "1.2", maxSizeM: "20", growthRatePerYear: "1.0", pricePerUnit: "1800", maintenanceCostPerYear: "280", waterNeedLPerDay: "8", survivalProbability: "0.91", iconEmoji: "🌲", color: "#166534" },
  { name: "Flor de Jamaica", nameScientific: "Hibiscus sabdariffa", category: "flower", initialSizeM: "0.4", maxSizeM: "2", growthRatePerYear: "0.5", pricePerUnit: "90", maintenanceCostPerYear: "150", waterNeedLPerDay: "2", survivalProbability: "0.89", iconEmoji: "🌻", color: "#dc2626" },
  { name: "Bambú", nameScientific: "Phyllostachys aurea", category: "shrub", initialSizeM: "1.0", maxSizeM: "8", growthRatePerYear: "1.5", pricePerUnit: "400", maintenanceCostPerYear: "200", waterNeedLPerDay: "5", survivalProbability: "0.90", iconEmoji: "🎍", color: "#65a30d" },
];

// ─── Simulation engine ──────────────────────────────────────────────────────
interface PlantInstance { plantId: number; lat: number; lng: number; quantity: number }
interface PlantData {
  id: number; name: string; category: string;
  initialSizeM: number; maxSizeM: number; growthRatePerYear: number;
  pricePerUnit: number; maintenanceCostPerYear: number;
  survivalProbability: number; waterNeedLPerDay: number; iconEmoji: string; color: string;
}

function simulateGrowth(plants: PlantInstance[], catalog: PlantData[], years: number, climateMultiplier: number) {
  const yearlySnapshots = [];
  for (let y = 0; y <= years; y++) {
    const snapshot = plants.map((inst) => {
      const plant = catalog.find((p) => p.id === inst.plantId);
      if (!plant) return null;
      const survived = Math.pow(plant.survivalProbability, y);
      const currentSize = Math.min(
        plant.maxSizeM,
        plant.initialSizeM + plant.growthRatePerYear * climateMultiplier * y
      );
      const coverage = Math.PI * (currentSize / 2) ** 2 * inst.quantity * survived;
      return {
        plantId: inst.plantId,
        name: plant.name,
        emoji: plant.iconEmoji,
        color: plant.color,
        year: y,
        quantity: inst.quantity,
        survivingCount: Math.round(inst.quantity * survived),
        currentSizeM: parseFloat(currentSize.toFixed(2)),
        coverageM2: parseFloat(coverage.toFixed(2)),
      };
    }).filter(Boolean);
    yearlySnapshots.push({ year: y, plants: snapshot });
  }
  return yearlySnapshots;
}

function calculateCosts(plants: PlantInstance[], catalog: PlantData[], years: number, climateMultiplier: number) {
  const initialCost = plants.reduce((sum, inst) => {
    const plant = catalog.find((p) => p.id === inst.plantId);
    return sum + (plant ? plant.pricePerUnit * inst.quantity : 0);
  }, 0);

  const yearlyMaintenance = plants.reduce((sum, inst) => {
    const plant = catalog.find((p) => p.id === inst.plantId);
    return sum + (plant ? plant.maintenanceCostPerYear * inst.quantity * climateMultiplier : 0);
  }, 0);

  const projections = [1, 2, 3, 4, 5].map((y) => ({
    year: y,
    maintenance: parseFloat((yearlyMaintenance * y).toFixed(2)),
    total: parseFloat((initialCost + yearlyMaintenance * y).toFixed(2)),
    cumulative: parseFloat((initialCost + yearlyMaintenance * y).toFixed(2)),
  }));

  const waterDailyL = plants.reduce((sum, inst) => {
    const plant = catalog.find((p) => p.id === inst.plantId);
    return sum + (plant ? plant.waterNeedLPerDay * inst.quantity : 0);
  }, 0);

  return {
    initialCost: parseFloat(initialCost.toFixed(2)),
    yearlyMaintenance: parseFloat(yearlyMaintenance.toFixed(2)),
    waterDailyL: parseFloat(waterDailyL.toFixed(2)),
    projections,
  };
}

function getClimateMultiplier(lat: number): number {
  const absLat = Math.abs(lat);
  if (absLat < 15) return 1.3;
  if (absLat < 25) return 1.1;
  if (absLat < 35) return 0.9;
  return 0.7;
}

// ─── Ensure catalog seeded ──────────────────────────────────────────────────
let catalogSeeded = false;
async function ensureCatalogSeeded() {
  if (catalogSeeded) return;
  const existing = await db.select({ id: geosimPlantCatalog.id }).from(geosimPlantCatalog).limit(1);
  if (existing.length === 0) {
    await db.insert(geosimPlantCatalog).values(
      DEFAULT_PLANTS.map(p => ({ ...p, isActive: true }))
    );
  }
  catalogSeeded = true;
}

// ─── Terrains ───────────────────────────────────────────────────────────────
router.get("/terrains", async (_req, res) => {
  try {
    const rows = await db.select().from(geosimTerrains).orderBy(geosimTerrains.createdAt);
    res.json(rows.map(r => ({ ...r, areaM2: r.areaM2 ? Number(r.areaM2) : null, centerLat: r.centerLat ? Number(r.centerLat) : null, centerLng: r.centerLng ? Number(r.centerLng) : null })));
  } catch (err) { res.status(500).json({ error: "Error al obtener terrenos" }); }
});

const CreateTerrainBody = z.object({
  name: z.string().min(1),
  coordinates: z.array(z.array(z.number())).min(3),
  areaM2: z.number().optional(),
  centerLat: z.number().optional(),
  centerLng: z.number().optional(),
  notes: z.string().optional(),
});

router.post("/terrains", async (req, res) => {
  try {
    const parsed = CreateTerrainBody.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Datos inválidos", details: parsed.error.issues }); return; }
    const { name, coordinates, areaM2, centerLat, centerLng, notes } = parsed.data;
    const [terrain] = await db.insert(geosimTerrains).values({
      name, coordinates, notes: notes ?? null,
      areaM2: areaM2 ? String(areaM2) : null,
      centerLat: centerLat ? String(centerLat) : null,
      centerLng: centerLng ? String(centerLng) : null,
    }).returning();
    res.status(201).json({ ...terrain, areaM2: terrain.areaM2 ? Number(terrain.areaM2) : null });
  } catch (err) { res.status(500).json({ error: "Error al crear terreno" }); }
});

router.delete("/terrains/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) { res.status(400).json({ error: "ID inválido" }); return; }
    await db.delete(geosimTerrains).where(eq(geosimTerrains.id, id));
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: "Error al eliminar terreno" }); }
});

// ─── Plant catalog ───────────────────────────────────────────────────────────
router.get("/plants/catalog", async (_req, res) => {
  try {
    await ensureCatalogSeeded();
    const plants = await db.select().from(geosimPlantCatalog).where(eq(geosimPlantCatalog.isActive, true));
    res.json(plants.map(p => ({
      ...p,
      initialSizeM: Number(p.initialSizeM), maxSizeM: Number(p.maxSizeM),
      growthRatePerYear: Number(p.growthRatePerYear), pricePerUnit: Number(p.pricePerUnit),
      maintenanceCostPerYear: Number(p.maintenanceCostPerYear), waterNeedLPerDay: Number(p.waterNeedLPerDay),
      survivalProbability: Number(p.survivalProbability),
    })));
  } catch (err) { res.status(500).json({ error: "Error al obtener catálogo" }); }
});

// ─── Designs ────────────────────────────────────────────────────────────────
router.get("/designs", async (_req, res) => {
  try {
    const rows = await db.select().from(geosimDesigns).orderBy(geosimDesigns.createdAt);
    res.json(rows);
  } catch (err) { res.status(500).json({ error: "Error al obtener diseños" }); }
});

const CreateDesignBody = z.object({
  terrainId: z.number().optional(),
  name: z.string().min(1),
  plants: z.array(z.object({ plantId: z.number(), lat: z.number(), lng: z.number(), quantity: z.number().int().positive() })),
});

router.post("/designs", async (req, res) => {
  try {
    const parsed = CreateDesignBody.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Datos inválidos" }); return; }
    const { terrainId, name, plants } = parsed.data;
    const [design] = await db.insert(geosimDesigns).values({ terrainId: terrainId ?? null, name, plants }).returning();
    res.status(201).json(design);
  } catch (err) { res.status(500).json({ error: "Error al crear diseño" }); }
});

router.get("/designs/:id", async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const [design] = await db.select().from(geosimDesigns).where(eq(geosimDesigns.id, id));
    if (!design) { res.status(404).json({ error: "Diseño no encontrado" }); return; }
    res.json(design);
  } catch (err) { res.status(500).json({ error: "Error al obtener diseño" }); }
});

// ─── Simulate ────────────────────────────────────────────────────────────────
const SimulateBody = z.object({
  plants: z.array(z.object({ plantId: z.number(), lat: z.number(), lng: z.number(), quantity: z.number() })),
  years: z.number().int().min(1).max(10).default(5),
  centerLat: z.number().optional(),
  saveDesignId: z.number().optional(),
});

router.post("/simulate", async (req, res) => {
  try {
    await ensureCatalogSeeded();
    const parsed = SimulateBody.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: "Datos inválidos" }); return; }
    const { plants, years, centerLat } = parsed.data;

    const catalogRows = await db.select().from(geosimPlantCatalog).where(eq(geosimPlantCatalog.isActive, true));
    const catalog: PlantData[] = catalogRows.map(p => ({
      id: p.id, name: p.name, category: p.category, iconEmoji: p.iconEmoji, color: p.color,
      initialSizeM: Number(p.initialSizeM), maxSizeM: Number(p.maxSizeM),
      growthRatePerYear: Number(p.growthRatePerYear), pricePerUnit: Number(p.pricePerUnit),
      maintenanceCostPerYear: Number(p.maintenanceCostPerYear), waterNeedLPerDay: Number(p.waterNeedLPerDay),
      survivalProbability: Number(p.survivalProbability),
    }));

    const lat = centerLat ?? 20.5;
    const climateMultiplier = getClimateMultiplier(lat);
    const climateZone = Math.abs(lat) < 23 ? "Tropical" : Math.abs(lat) < 35 ? "Subtropical" : "Templado";

    const results = simulateGrowth(plants, catalog, years, climateMultiplier);
    const costs = calculateCosts(plants, catalog, years, climateMultiplier);

    res.json({ years, climateZone, climateMultiplier, results, costs });
  } catch (err) { res.status(500).json({ error: "Error al simular" }); }
});

// ─── Costs ──────────────────────────────────────────────────────────────────
router.get("/costs/summary", async (_req, res) => {
  try {
    const simulations = await db.select().from(geosimSimulations).orderBy(geosimSimulations.createdAt);
    res.json(simulations);
  } catch (err) { res.status(500).json({ error: "Error al obtener costos" }); }
});

export default router;
