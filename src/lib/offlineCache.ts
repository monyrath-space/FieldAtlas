import {
  DEFAULT_CATEGORIES,
  LocationRecord,
  MapRecord,
  WorkspaceSettings,
} from '../types/atlas';

const OFFLINE_PREF_KEY = 'fieldatlas_offline_mode_pref_v1';

export type OfflineQueueOp =
  | { id: string; type: 'create_map'; map: MapRecord; createdAt: string }
  | { id: string; type: 'update_map'; map: MapRecord; createdAt: string }
  | {
      id: string;
      type: 'trash_or_restore_map';
      map: MapRecord;
      affectedLocations: LocationRecord[];
      createdAt: string;
    }
  | {
      id: string;
      type: 'delete_map_permanent';
      mapId: string;
      locations: LocationRecord[];
      createdAt: string;
    }
  | { id: string; type: 'upsert_location'; location: LocationRecord; isCreate: boolean; createdAt: string }
  | { id: string; type: 'batch_create_locations'; locations: LocationRecord[]; createdAt: string }
  | { id: string; type: 'delete_location_permanent'; location: LocationRecord; createdAt: string }
  | { id: string; type: 'clear_all_locations'; createdAt: string }
  | {
      id: string;
      type: 'reset_workspace';
      freshMap: MapRecord;
      freshSettings: WorkspaceSettings;
      createdAt: string;
    }
  | { id: string; type: 'save_settings'; settings: WorkspaceSettings; createdAt: string };

export interface CachedWorkspaceSnapshot {
  maps: MapRecord[];
  locations: LocationRecord[];
  settings: WorkspaceSettings;
  cachedAt: string;
}

export function loadOfflineModePref(): boolean {
  try {
    return localStorage.getItem(OFFLINE_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveOfflineModePref(offline: boolean): void {
  try {
    localStorage.setItem(OFFLINE_PREF_KEY, offline ? '1' : '0');
  } catch {
    // ignore quota errors
  }
}

function cacheKey(uid: string): string {
  return `fieldatlas_cloud_cache_${uid}`;
}

function queueKey(uid: string): string {
  return `fieldatlas_sync_queue_${uid}`;
}

export function loadCloudCacheSnapshot(uid: string): CachedWorkspaceSnapshot | null {
  try {
    const raw = localStorage.getItem(cacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedWorkspaceSnapshot>;
    if (!Array.isArray(parsed.maps) || !Array.isArray(parsed.locations)) return null;
    const settings: WorkspaceSettings =
      parsed.settings && Array.isArray(parsed.settings.categories) && parsed.settings.categories.length > 0
        ? parsed.settings
        : {
            categories: DEFAULT_CATEGORIES,
            lastBackupAt: null,
            driveFolderNote: '',
            updatedAt: new Date().toISOString(),
          };
    return {
      maps: parsed.maps,
      locations: parsed.locations,
      settings,
      cachedAt: parsed.cachedAt || new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveCloudCacheSnapshot(
  uid: string,
  maps: MapRecord[],
  locations: LocationRecord[],
  settings: WorkspaceSettings,
): void {
  try {
    const snapshot: CachedWorkspaceSnapshot = {
      maps,
      locations,
      settings,
      cachedAt: new Date().toISOString(),
    };
    localStorage.setItem(cacheKey(uid), JSON.stringify(snapshot));
  } catch {
    // Storage quota exceeded — skip cache update silently
  }
}

export function getOfflineQueue(uid: string): OfflineQueueOp[] {
  try {
    const raw = localStorage.getItem(queueKey(uid));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfflineQueueOp[]) : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(uid: string, ops: OfflineQueueOp[]): void {
  try {
    if (ops.length === 0) {
      localStorage.removeItem(queueKey(uid));
    } else {
      localStorage.setItem(queueKey(uid), JSON.stringify(ops));
    }
  } catch {
    // ignore quota errors
  }
}

export type OfflineQueueOpInput = OfflineQueueOp extends infer T
  ? T extends OfflineQueueOp
    ? Omit<T, 'id' | 'createdAt'>
    : never
  : never;

/** Only operations with an unambiguous project target may be replayed. */
export function canReplayOfflineOp(op: OfflineQueueOp): boolean {
  switch (op.type) {
    case 'upsert_location':
    case 'delete_location_permanent':
      return Boolean(op.location.mapId);
    case 'batch_create_locations': {
      const projectId = op.locations[0]?.mapId;
      return Boolean(projectId) && op.locations.every((location) => location.mapId === projectId);
    }
    // Old clear-all operations have no project ID; the remaining legacy
    // workspace operations do not have a safe project-specific replay path.
    default:
      return false;
  }
}

/** Keep operations enqueued while an earlier batch was syncing. */
export function mergePendingOfflineOps(
  processedBatch: OfflineQueueOp[],
  failed: OfflineQueueOp[],
  currentQueue: OfflineQueueOp[],
): OfflineQueueOp[] {
  const processedIds = new Set(processedBatch.map((op) => op.id));
  return [...failed, ...currentQueue.filter((op) => !processedIds.has(op.id))];
}

export function enqueueOfflineOp(
  uid: string,
  op: OfflineQueueOpInput,
): OfflineQueueOp[] {
  const current = getOfflineQueue(uid);
  const fullOp = {
    ...op,
    id: `q-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: new Date().toISOString(),
  } as OfflineQueueOp;

  let next: OfflineQueueOp[] = [...current];

  if (fullOp.type === 'save_settings') {
    next = next.filter((item) => item.type !== 'save_settings');
    next.push(fullOp);
  } else if (fullOp.type === 'upsert_location') {
    const locId = fullOp.location.id;
    let preservedCreate = fullOp.isCreate;
    next = next.filter((item) => {
      if (item.type === 'upsert_location' && item.location.id === locId) {
        if (item.isCreate) preservedCreate = true;
        return false;
      }
      return true;
    });
    next.push({ ...fullOp, isCreate: preservedCreate });
  } else if (fullOp.type === 'delete_location_permanent') {
    const locId = fullOp.location.id;
    let wasOnlyLocalCreate = false;
    next = next.filter((item) => {
      if (item.type === 'upsert_location' && item.location.id === locId) {
        if (item.isCreate) wasOnlyLocalCreate = true;
        return false;
      }
      if (item.type === 'delete_location_permanent' && item.location.id === locId) {
        return false;
      }
      return true;
    });
    // Also strip from any queued batch_create_locations if created while offline
    next = next
      .map((item) => {
        if (item.type === 'batch_create_locations') {
          const filtered = item.locations.filter((l) => l.id !== locId);
          if (filtered.length !== item.locations.length) wasOnlyLocalCreate = true;
          return filtered.length > 0 ? { ...item, locations: filtered } : null;
        }
        return item;
      })
      .filter((item): item is OfflineQueueOp => item !== null);
    if (!wasOnlyLocalCreate) {
      next.push(fullOp);
    }
  } else if (fullOp.type === 'update_map') {
    const mapId = fullOp.map.id;
    const createIdx = next.findIndex((item) => item.type === 'create_map' && item.map.id === mapId);
    if (createIdx >= 0) {
      next[createIdx] = { ...next[createIdx], map: fullOp.map } as OfflineQueueOp;
    } else {
      next = next.filter((item) => !(item.type === 'update_map' && item.map.id === mapId));
      next.push(fullOp);
    }
  } else if (fullOp.type === 'create_map') {
    const mapId = fullOp.map.id;
    next = next.filter((item) => !(item.type === 'create_map' && item.map.id === mapId));
    next.push(fullOp);
  } else if (fullOp.type === 'clear_all_locations') {
    next = next.filter(
      (item) =>
        item.type !== 'upsert_location' &&
        item.type !== 'batch_create_locations' &&
        item.type !== 'delete_location_permanent' &&
        item.type !== 'clear_all_locations',
    );
    next.push(fullOp);
  } else if (fullOp.type === 'reset_workspace') {
    next = [fullOp];
  } else {
    next.push(fullOp);
  }

  saveOfflineQueue(uid, next);
  return next;
}
