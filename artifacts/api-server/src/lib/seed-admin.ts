/**
 * seed-admin.ts — Crea el usuario admin inicial si no existe.
 *
 * Credenciales por defecto:
 *   usuario:    UrbanAi2026
 *   contraseña: Elmaslok0
 */
import bcrypt from "bcryptjs";
import { db } from "@workspace/db";
import { users } from "@workspace/db/schema";
import { eq } from "drizzle-orm";
import { logger } from "./logger";

export async function seedAdmin() {
  const adminUser = process.env.ADMIN_USER ?? "UrbanAi2026";
  const adminPass = process.env.ADMIN_PASS ?? "Elmaslok0";

  try {
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.username, adminUser));

    if (!existing) {
      const passwordHash = await bcrypt.hash(adminPass, 10);
      await db.insert(users).values({ username: adminUser, passwordHash, role: "admin" });
      logger.info(`[Auth] Usuario admin creado: ${adminUser}`);
    } else {
      logger.info(`[Auth] Usuario admin ya existe: ${adminUser}`);
    }
  } catch (err) {
    logger.error({ err }, "[Auth] Error en seedAdmin");
  }
}
