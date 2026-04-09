import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { inventoryItems } from "@workspace/db/schema";
import {
  CreateInventoryItemBody,
  ListInventoryItemsQueryParams,
  UpdateInventoryItemBody,
  UpdateInventoryItemParams,
  DeleteInventoryItemParams,
} from "@workspace/api-zod";
import { eq, and, isNull, or } from "drizzle-orm";
import { extractUser, requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

// Extraer usuario del JWT + requerir autenticación en TODAS las rutas de inventario
router.use(extractUser, requireAuth);

// ─── In-memory cache ──────────────────────────────────────────────────────────
// Cache per userId (null = global). Key format: "user:{id}" | "global"
const CACHE_TTL_MS = 3 * 60 * 1000;

interface CacheEntry {
  data: ReturnType<typeof formatItem>[];
  timestamp: number;
}
const _cache = new Map<string, CacheEntry>();
const _pending = new Map<string, Promise<CacheEntry>>();

function cacheKey(userId: number | null): string {
  return userId === null ? "global" : `user:${userId}`;
}
function isFresh(key: string): boolean {
  const e = _cache.get(key);
  return !!e && Date.now() - e.timestamp < CACHE_TTL_MS;
}
function invalidate(userId: number | null) {
  _cache.delete(cacheKey(userId));
  _pending.delete(cacheKey(userId));
}

async function fetchForUser(userId: number | null): Promise<CacheEntry> {
  // Admin (null passed) → everything. User → their items + global (userId IS NULL)
  const rows = userId === null
    ? await db.select().from(inventoryItems).orderBy(inventoryItems.createdAt)
    : await db.select().from(inventoryItems)
        .where(or(isNull(inventoryItems.userId), eq(inventoryItems.userId, userId)))
        .orderBy(inventoryItems.createdAt);

  const entry: CacheEntry = { data: rows.map(formatItem), timestamp: Date.now() };
  _cache.set(cacheKey(userId), entry);
  _pending.delete(cacheKey(userId));
  return entry;
}

function getOrFetch(userId: number | null): Promise<CacheEntry> {
  const key = cacheKey(userId);
  if (isFresh(key)) return Promise.resolve(_cache.get(key)!);
  if (!_pending.has(key)) {
    const p = fetchForUser(userId).catch(err => { _pending.delete(key); throw err; });
    _pending.set(key, p);
  }
  return _pending.get(key)!;
}

// ─────────────────────────────────────────────────────────────────────────────
function formatItem(item: typeof inventoryItems.$inferSelect) {
  return {
    ...item,
    quantity: Number(item.quantity),
    price:    item.price   !== null ? Number(item.price)   : null,
    spacing:  item.spacing !== null ? Number(item.spacing) : null,
    createdAt: item.createdAt.toISOString(),
  };
}

// ── GET /inventory ─────────────────────────────────────────────────────────
router.get("/", async (req, res) => {
  const query = ListInventoryItemsQueryParams.safeParse(req.query);
  if (!query.success) {
    res.status(400).json({ error: "Invalid query params" });
    return;
  }

  // Admin sees all; user sees own + global
  const effectiveUserId = req.user?.role === "admin" ? null : (req.user?.id ?? null);

  try {
    const { category, status } = query.data;
    const entry = await getOrFetch(effectiveUserId);
    let data = entry.data;

    if (category) data = data.filter(i => i.category === category);
    if (status)   data = data.filter(i => i.status   === status);

    res.json(data);
  } catch (err) {
    req.log.error({ err }, "Error fetching inventory");
    res.status(200).json([]);
  }
});

// ── GET /inventory/summary ─────────────────────────────────────────────────
router.get("/summary", async (req, res) => {
  const effectiveUserId = req.user?.role === "admin" ? null : (req.user?.id ?? null);
  try {
    const { data: items } = await getOrFetch(effectiveUserId);
    const byCategory: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    for (const i of items) {
      byCategory[i.category ?? ""] = (byCategory[i.category ?? ""] ?? 0) + 1;
      byStatus[i.status ?? ""]     = (byStatus[i.status ?? ""]     ?? 0) + 1;
    }
    const lowStockItems = items.filter(i => i.status === "low" || i.status === "out_of_stock");
    res.json({ total: items.length, byCategory, byStatus, lowStockItems });
  } catch (err) {
    req.log.error({ err }, "Error in summary");
    res.status(200).json({ total: 0, byCategory: {}, byStatus: {}, lowStockItems: [] });
  }
});

// ── POST /inventory ────────────────────────────────────────────────────────
router.post("/", requireAuth, async (req, res) => {
  const parsed = CreateInventoryItemBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }
  try {
    const { name, category, quantity, unit, status, notes, price, imageData, itemType, size, spacing } = parsed.data;
    const [item] = await db.insert(inventoryItems).values({
      userId:    req.user!.id,
      name, category,
      quantity:  String(quantity),
      unit, status,
      notes:     notes   ?? null,
      price:     price != null ? String(price) : "0",
      imageData: imageData ?? null,
      itemType:  itemType  ?? null,
      size:      size      ?? null,
      spacing:   spacing != null ? String(spacing) : null,
    }).returning();
    invalidate(req.user!.id);
    invalidate(null); // also invalidate admin cache
    res.status(201).json(formatItem(item));
  } catch (err) {
    req.log.error({ err }, "Error creating inventory item");
    res.status(500).json({ error: "Error al crear el artículo" });
  }
});

// ── PUT /inventory/:id ─────────────────────────────────────────────────────
router.put("/:id", requireAuth, async (req, res) => {
  const params = UpdateInventoryItemParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid params" }); return; }
  const body = UpdateInventoryItemBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Invalid request body" }); return; }

  try {
    const updates: Record<string, string | null> = {};
    const d = body.data;
    if (d.name      !== undefined) updates.name      = d.name;
    if (d.category  !== undefined) updates.category  = d.category;
    if (d.quantity  !== undefined) updates.quantity  = String(d.quantity);
    if (d.unit      !== undefined) updates.unit      = d.unit;
    if (d.status    !== undefined) updates.status    = d.status;
    if (d.notes     !== undefined) updates.notes     = d.notes ?? null;
    if (d.price     !== undefined) updates.price     = d.price != null ? String(d.price) : null;
    if (d.imageData !== undefined) updates.imageData = d.imageData ?? null;
    if (d.itemType  !== undefined) updates.itemType  = d.itemType ?? null;
    if (d.size      !== undefined) updates.size      = d.size ?? null;
    if (d.spacing   !== undefined) updates.spacing   = d.spacing != null ? String(d.spacing) : null;

    // Admin can edit any item; user can only edit their own
    const condition = req.user!.role === "admin"
      ? eq(inventoryItems.id, params.data.id)
      : and(eq(inventoryItems.id, params.data.id), eq(inventoryItems.userId, req.user!.id));

    const [item] = await db.update(inventoryItems).set(updates).where(condition).returning();
    if (!item) { res.status(404).json({ error: "Item not found" }); return; }

    invalidate(req.user!.id);
    invalidate(null);
    res.json(formatItem(item));
  } catch (err) {
    req.log.error({ err }, "Error updating inventory item");
    res.status(500).json({ error: "Error al actualizar el artículo" });
  }
});

// ── GET /inventory/export ──────────────────────────────────────────────────
router.get("/export", async (req, res) => {
  const effectiveUserId = req.user?.role === "admin" ? null : (req.user?.id ?? null);
  try {
    const { data } = await getOrFetch(effectiveUserId);
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Content-Disposition", 'attachment; filename="inventario-urbanai.json"');
    res.send(JSON.stringify(data, null, 2));
  } catch (err) {
    req.log.error({ err }, "Error exporting inventory");
    res.status(500).json({ error: "Error al exportar" });
  }
});

// ── POST /inventory/import ─────────────────────────────────────────────────
router.post("/import", requireAuth, async (req, res) => {
  const items = req.body;
  if (!Array.isArray(items)) { res.status(400).json({ error: "Body must be an array" }); return; }
  try {
    const { data: existing } = await getOrFetch(req.user!.id);
    const existingNames = new Set(existing.map(i => i.name.toLowerCase().trim()));
    const toInsert = items.filter((i: any) => i.name && !existingNames.has(String(i.name).toLowerCase().trim()));
    if (toInsert.length === 0) {
      res.json({ inserted: 0, skipped: items.length, message: "Todos ya existen" });
      return;
    }
    const inserted = await db.insert(inventoryItems).values(
      toInsert.map((i: any) => ({
        userId:    req.user!.id,
        name:      String(i.name),
        category:  i.category ?? "plant",
        quantity:  String(i.quantity ?? 0),
        unit:      i.unit ?? "unidad",
        status:    i.status ?? "available",
        notes:     i.notes ?? null,
        price:     i.price != null ? String(i.price) : "0",
        imageData: i.imageData ?? null,
        itemType:  i.itemType ?? null,
        size:      i.size ?? null,
        spacing:   i.spacing != null ? String(i.spacing) : null,
      }))
    ).returning();
    invalidate(req.user!.id);
    invalidate(null);
    res.status(201).json({
      inserted: inserted.length,
      skipped: items.length - toInsert.length,
      message: `${inserted.length} importados, ${items.length - toInsert.length} omitidos`,
    });
  } catch (err) {
    req.log.error({ err }, "Error importing inventory");
    res.status(500).json({ error: "Error al importar" });
  }
});

// ── DELETE /inventory/:id ──────────────────────────────────────────────────
router.delete("/:id", requireAuth, async (req, res) => {
  const params = DeleteInventoryItemParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid params" }); return; }
  try {
    const condition = req.user!.role === "admin"
      ? eq(inventoryItems.id, params.data.id)
      : and(eq(inventoryItems.id, params.data.id), eq(inventoryItems.userId, req.user!.id));
    await db.delete(inventoryItems).where(condition);
    invalidate(req.user!.id);
    invalidate(null);
    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "Error deleting inventory item");
    res.status(500).json({ error: "Error al eliminar" });
  }
});

export default router;
