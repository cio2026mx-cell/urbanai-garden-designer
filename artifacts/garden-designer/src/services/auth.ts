/**
 * auth.ts — Servicio de autenticación con cookies httpOnly.
 *
 * La sesión se mantiene en una cookie httpOnly (el browser la envía automáticamente
 * en cada request). El frontend NO maneja el token — solo guarda el perfil del
 * usuario en memoria para evitar hits innecesarios al servidor.
 */

import { clearAllOfflineData } from './offline-storage';

const USER_KEY = "urbanai_user_info";

/** Prefijos de claves localStorage que pertenecen a la sesión de trabajo activa */
const APP_LS_PREFIXES = ["garden_", "crm_"];

export interface AuthUser {
  id:       number;
  username: string;
  role:     "admin" | "user";
}

// ── Perfil en localStorage (NO el token) ─────────────────────────────────────
export function getCachedUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

function cacheUser(user: AuthUser) {
  localStorage.setItem(USER_KEY, JSON.stringify(user));
}

/**
 * Limpia TODA la sesión del usuario:
 * - Perfil de usuario en localStorage
 * - Todas las claves `garden_*` en localStorage (estado de la app)
 * - Caché IndexedDB (inventario, imágenes, proyectos locales, cola de sync)
 *
 * Se llama en logout y cuando el servidor rechaza la sesión (401).
 */
export function clearAuth() {
  // 1. Eliminar perfil de usuario
  localStorage.removeItem(USER_KEY);

  // 2. Eliminar todas las claves de estado de la app (garden_* y crm_*)
  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && APP_LS_PREFIXES.some(p => key.startsWith(p))) keysToRemove.push(key);
  }
  keysToRemove.forEach(k => localStorage.removeItem(k));

  // 3. Limpiar IndexedDB (async, sin bloquear el logout)
  clearAllOfflineData().catch(() => {});
}

// ── Headers de autenticación (vacío — cookie se envía automáticamente) ────────
// Mantenemos la función para compatibilidad, pero las cookies httpOnly
// se adjuntan automáticamente por el browser en cada fetch.
export function authHeaders(): Record<string, string> {
  return {};
}

// ── API calls ──────────────────────────────────────────────────────────────────
export async function login(username: string, password: string): Promise<AuthUser> {
  const res = await fetch("/api/auth/login", {
    method:      "POST",
    headers:     { "Content-Type": "application/json" },
    credentials: "include",
    body:        JSON.stringify({ username, password }),
  });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: "Error desconocido" }));
    throw new Error(body.error ?? "Error de autenticación");
  }

  const { user } = await res.json();
  cacheUser(user);
  return user;
}

export async function logout(): Promise<void> {
  await fetch("/api/auth/logout", {
    method:      "POST",
    credentials: "include",
  }).catch(() => {});
  clearAuth();
}

export async function fetchMe(): Promise<AuthUser | null> {
  try {
    const res = await fetch("/api/auth/me", { credentials: "include" });
    if (!res.ok) { clearAuth(); return null; }
    const user = await res.json() as AuthUser;
    cacheUser(user);
    return user;
  } catch {
    return null;
  }
}
