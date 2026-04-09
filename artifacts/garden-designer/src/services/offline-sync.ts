/**
 * offline-sync.ts — Sync pending local projects to the server when online.
 *
 * Call `runSync()` once the browser regains internet connection.
 * Each queued entry is sent via POST /api/projects or PUT /api/projects/:id.
 */

import {
  getPendingSyncs,
  removeSyncEntry,
  saveLocalProject,
  loadLocalProject,
  loadGardenImage,
  type SyncQueueEntry,
} from './offline-storage';

export interface SyncResult {
  synced: number;
  failed: number;
  errors: string[];
}

export async function runSync(): Promise<SyncResult> {
  if (!navigator.onLine) return { synced: 0, failed: 0, errors: ['Sin conexión'] };

  const queue = await getPendingSyncs();
  if (queue.length === 0) return { synced: 0, failed: 0, errors: [] };

  const result: SyncResult = { synced: 0, failed: 0, errors: [] };

  for (const entry of queue) {
    try {
      await syncEntry(entry);
      await removeSyncEntry(entry.queueId!);
      // Mark local project as synced
      if (entry.localProjectId) {
        const proj = await loadLocalProject(entry.localProjectId);
        if (proj) {
          await saveLocalProject({ ...proj, pendingSync: false });
        }
      }
      result.synced++;
    } catch (err) {
      result.failed++;
      result.errors.push(String(err));
    }
  }

  return result;
}

async function syncEntry(entry: SyncQueueEntry): Promise<void> {
  const payload = entry.payload as Record<string, unknown>;

  // Attach gardenImage if we have it locally
  if (entry.localProjectId) {
    const imageData = await loadGardenImage(entry.localProjectId);
    if (imageData) {
      payload.gardenImageData = imageData;
    }
  }

  const method = entry.serverProjectId ? 'PUT' : 'POST';
  const url = entry.serverProjectId
    ? `/api/projects/${entry.serverProjectId}`
    : '/api/projects';

  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`HTTP ${res.status}: ${text}`);
  }
}
