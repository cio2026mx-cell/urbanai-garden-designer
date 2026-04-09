import { Router, type IRouter } from "express";
import { db } from "@workspace/db";
import { projects } from "@workspace/db/schema";
import { eq, and } from "drizzle-orm";
import {
  CreateProjectBody,
  UpdateProjectBody,
  GetProjectParams,
  UpdateProjectParams,
} from "@workspace/api-zod";
import { extractUser, requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

// Extract user on all routes (non-blocking)
router.use(extractUser);

function formatProject(p: typeof projects.$inferSelect) {
  return {
    ...p,
    totalEstimate: Number(p.totalEstimate),
    createdAt:     p.createdAt.toISOString(),
    updatedAt:     p.updatedAt.toISOString(),
  };
}

// ── GET /projects ───────────────────────────────────────────────────────────
router.get("/", requireAuth, async (req, res) => {
  try {
    // Admin sees all; user sees only own
    const rows = req.user!.role === "admin"
      ? await db.select({
          id:           projects.id,
          userId:       projects.userId,
          clientName:   projects.clientName,
          clientPhone:  projects.clientPhone,
          clientAddress: projects.clientAddress,
          totalEstimate: projects.totalEstimate,
          createdAt:    projects.createdAt,
          updatedAt:    projects.updatedAt,
        }).from(projects).orderBy(projects.createdAt)
      : await db.select({
          id:           projects.id,
          userId:       projects.userId,
          clientName:   projects.clientName,
          clientPhone:  projects.clientPhone,
          clientAddress: projects.clientAddress,
          totalEstimate: projects.totalEstimate,
          createdAt:    projects.createdAt,
          updatedAt:    projects.updatedAt,
        }).from(projects)
          .where(eq(projects.userId, req.user!.id))
          .orderBy(projects.createdAt);

    res.json(
      rows.map((p) => ({
        ...p,
        gardenImageData: null,
        designData:      null,
        totalEstimate:   Number(p.totalEstimate),
        createdAt:       p.createdAt.toISOString(),
        updatedAt:       p.updatedAt.toISOString(),
      }))
    );
  } catch (err) {
    req.log.error({ err }, "Error fetching projects");
    res.status(500).json({ error: "Error al obtener proyectos" });
  }
});

// ── POST /projects ─────────────────────────────────────────────────────────
router.post("/", requireAuth, async (req, res) => {
  const parsed = CreateProjectBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid request body" });
    return;
  }
  try {
    const { clientName, clientPhone, clientAddress, gardenImageData, designData, totalEstimate } = parsed.data;
    const [project] = await db.insert(projects).values({
      userId:          req.user!.id,
      clientName,
      clientPhone:     clientPhone     ?? null,
      clientAddress:   clientAddress   ?? null,
      gardenImageData: gardenImageData ?? null,
      designData:      designData      ?? null,
      totalEstimate:   String(totalEstimate ?? 0),
    }).returning();
    res.status(201).json(formatProject(project));
  } catch (err) {
    req.log.error({ err }, "Error creating project");
    res.status(500).json({ error: "Error al crear proyecto" });
  }
});

// ── GET /projects/:id ──────────────────────────────────────────────────────
router.get("/:id", requireAuth, async (req, res) => {
  const parsed = GetProjectParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid id" }); return; }

  try {
    const condition = req.user!.role === "admin"
      ? eq(projects.id, parsed.data.id)
      : and(eq(projects.id, parsed.data.id), eq(projects.userId, req.user!.id));

    const [project] = await db.select().from(projects).where(condition);
    if (!project) { res.status(404).json({ error: "Proyecto no encontrado" }); return; }
    res.json(formatProject(project));
  } catch (err) {
    req.log.error({ err }, "Error fetching project");
    res.status(500).json({ error: "Error al obtener proyecto" });
  }
});

// ── PUT /projects/:id ──────────────────────────────────────────────────────
router.put("/:id", requireAuth, async (req, res) => {
  const params = UpdateProjectParams.safeParse(req.params);
  if (!params.success) { res.status(400).json({ error: "Invalid id" }); return; }
  const body = UpdateProjectBody.safeParse(req.body);
  if (!body.success) { res.status(400).json({ error: "Invalid request body" }); return; }

  try {
    const updates: Record<string, string | null | Date> = { updatedAt: new Date() };
    const d = body.data;
    if (d.clientName      !== undefined) updates.clientName      = d.clientName;
    if (d.clientPhone     !== undefined) updates.clientPhone     = d.clientPhone     ?? null;
    if (d.clientAddress   !== undefined) updates.clientAddress   = d.clientAddress   ?? null;
    if (d.gardenImageData !== undefined) updates.gardenImageData = d.gardenImageData ?? null;
    if (d.designData      !== undefined) updates.designData      = d.designData      ?? null;
    if (d.totalEstimate   !== undefined) updates.totalEstimate   = String(d.totalEstimate);

    const condition = req.user!.role === "admin"
      ? eq(projects.id, params.data.id)
      : and(eq(projects.id, params.data.id), eq(projects.userId, req.user!.id));

    const [project] = await db.update(projects).set(updates).where(condition).returning();
    if (!project) { res.status(404).json({ error: "Proyecto no encontrado" }); return; }
    res.json(formatProject(project));
  } catch (err) {
    req.log.error({ err }, "Error updating project");
    res.status(500).json({ error: "Error al actualizar proyecto" });
  }
});

// ── DELETE /projects/:id ───────────────────────────────────────────────────
router.delete("/:id", requireAuth, async (req, res) => {
  const parsed = GetProjectParams.safeParse(req.params);
  if (!parsed.success) { res.status(400).json({ error: "Invalid id" }); return; }
  try {
    const condition = req.user!.role === "admin"
      ? eq(projects.id, parsed.data.id)
      : and(eq(projects.id, parsed.data.id), eq(projects.userId, req.user!.id));
    await db.delete(projects).where(condition);
    res.status(204).send();
  } catch (err) {
    req.log.error({ err }, "Error deleting project");
    res.status(500).json({ error: "Error al eliminar proyecto" });
  }
});

export default router;
