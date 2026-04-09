/**
 * LearningService — Frontend adaptive learning tracker.
 *
 * Tracks user behavior (plant acceptance, material choices, styles)
 * and sends events to /api/learning/events for server-side profile building.
 *
 * All calls are fire-and-forget (non-blocking) and fail silently
 * so they never interrupt the design flow.
 */

export interface LearningEventInput {
  eventType: "design_generated" | "plant_accepted" | "material_applied";
  inventoryItemId?: number | null;
  itemName?: string | null;
  itemType?: string | null;
  materialId?: string | null;
  style?: string | null;
  areaM2?: number | null;
  quantity?: number | null;
}

export interface UserProfile {
  totalDesigns: number;
  topPlants: Array<{ itemId: number; name: string; type: string; usageCount: number }>;
  topStyles: Array<{ style: string; count: number }>;
  topMaterials: Array<{ materialId: string; count: number }>;
  avgDensityPerM2: number | null;
  summary: string;
}

/**
 * Send a batch of learning events to the API.
 * Fire-and-forget — never throws.
 */
export async function trackEvents(events: LearningEventInput[]): Promise<void> {
  if (!events.length) return;
  try {
    await fetch("/api/learning/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events }),
    });
  } catch {
    // Non-fatal: tracking should never disrupt UX
  }
}

/**
 * Track a single design session: style + area.
 */
export function trackDesignGenerated(style: string, areaM2: number): void {
  trackEvents([{ eventType: "design_generated", style, areaM2 }]);
}

/**
 * Track all BOM plants that the user accepted (added to quote).
 */
export function trackBOMAccepted(
  bom: Array<{ itemId: number; nombre: string; tipo: string; cantidad: number }>,
  areaM2: number
): void {
  const events: LearningEventInput[] = bom.map((item) => ({
    eventType: "plant_accepted",
    inventoryItemId: item.itemId,
    itemName: item.nombre,
    itemType: item.tipo,
    quantity: item.cantidad,
    areaM2,
  }));
  trackEvents(events);
}

/**
 * Track when the user applies a material texture (WaveSpeed) to a zone.
 */
export function trackMaterialApplied(materialId: string): void {
  trackEvents([{ eventType: "material_applied", materialId }]);
}

/**
 * Fetch the computed user preference profile.
 * Returns null if the API is unavailable or there's no data yet.
 */
export async function fetchUserProfile(): Promise<UserProfile | null> {
  try {
    const res = await fetch("/api/learning/profile");
    if (!res.ok) return null;
    return await res.json() as UserProfile;
  } catch {
    return null;
  }
}
