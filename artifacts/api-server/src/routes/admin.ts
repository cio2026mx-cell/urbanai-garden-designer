import { Router } from "express";
import bcrypt from "bcryptjs";
import { db } from "@workspace/db";
import { users } from "@workspace/db/schema";
import { eq, and } from "drizzle-orm";
import { requireAuth, requireAdmin } from "../middlewares/auth";

const router = Router();

router.use(requireAuth, requireAdmin);

// ── GET /api/admin/users ── lista solo activos ─────────────────────────────────
router.get("/users", async (req, res) => {
  try {
    const all = await db
      .select({
        id:        users.id,
        username:  users.username,
        role:      users.role,
        createdAt: users.createdAt,
      })
      .from(users)
      .where(eq(users.isDeleted, false))
      .orderBy(users.createdAt);

    res.json(
      all.map((u) => ({ ...u, createdAt: u.createdAt?.toISOString() ?? null }))
    );
  } catch (err) {
    req.log.error({ err }, "Error listando usuarios");
    res.status(500).json({ error: "Error interno" });
  }
});

// ── POST /api/admin/users ── crear usuario regular ────────────────────────────
router.post("/users", async (req, res) => {
  const { username, password } = req.body ?? {};

  if (!username || !password) {
    res.status(400).json({ error: "Usuario y contraseña requeridos" });
    return;
  }

  try {
    const [existing] = await db
      .select({ id: users.id, isDeleted: users.isDeleted })
      .from(users)
      .where(eq(users.username, String(username)));

    if (existing && !existing.isDeleted) {
      res.status(409).json({ error: "El usuario ya existe" });
      return;
    }

    const passwordHash = await bcrypt.hash(String(password), 10);

    if (existing?.isDeleted) {
      // Reactivar usuario eliminado con nueva contraseña
      const [updated] = await db
        .update(users)
        .set({ passwordHash, isDeleted: false })
        .where(eq(users.id, existing.id))
        .returning({ id: users.id, username: users.username, role: users.role });
      res.status(201).json(updated);
    } else {
      const [created] = await db
        .insert(users)
        .values({ username: String(username), passwordHash, role: "user" })
        .returning({ id: users.id, username: users.username, role: users.role });
      res.status(201).json(created);
    }
  } catch (err) {
    req.log.error({ err }, "Error creando usuario");
    res.status(500).json({ error: "Error al crear usuario" });
  }
});

// ── DELETE /api/admin/users/:id ── soft delete ────────────────────────────────
router.delete("/users/:id", async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (isNaN(id)) {
    res.status(400).json({ error: "ID inválido" });
    return;
  }

  // No puede borrarse a sí mismo
  if (req.user?.id === id) {
    res.status(400).json({ error: "No puedes eliminar tu propia cuenta" });
    return;
  }

  try {
    // Verificar que el usuario existe y no es admin
    const [target] = await db
      .select({ id: users.id, role: users.role, isDeleted: users.isDeleted })
      .from(users)
      .where(eq(users.id, id));

    if (!target) {
      res.status(404).json({ error: "Usuario no encontrado" });
      return;
    }

    if (target.role === "admin") {
      res.status(403).json({ error: "No se puede eliminar al administrador principal" });
      return;
    }

    if (target.isDeleted) {
      res.status(409).json({ error: "El usuario ya fue eliminado" });
      return;
    }

    // Soft delete — marcar como eliminado (datos preservados para recuperación)
    await db
      .update(users)
      .set({ isDeleted: true })
      .where(eq(users.id, id));

    res.json({ success: true, message: "Usuario eliminado correctamente" });
  } catch (err) {
    req.log.error({ err }, "Error eliminando usuario");
    res.status(500).json({ error: "Error al eliminar usuario" });
  }
});

export default router;
