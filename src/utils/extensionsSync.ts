import { ProjectRecord } from '../types/atlas';
import type { WorkspaceExtensionsState } from '../lib/workspaceExtensions';

export const FIRESTORE_EXTENSIONS_LIMITS = {
  MAX_LAYERS: 200,
  MAX_FEATURE_LAYER_MAP: 5000,
  MAX_FEATURE_CUSTOM_FIELDS: 5000,
  MAX_FEATURE_ICONS: 5000,
  MAX_FORM_SCHEMAS: 100,
  MAX_FORM_TEMPLATES: 50,
  MAX_VECTOR_FEATURES: 500,
  MAX_HISTORY: 200,
  SAFE_MAX_BYTES: 900_000,
} as const;

export interface FirestoreExtensionsPayload {
  projectId: string;
  layers: WorkspaceExtensionsState['layers'];
  featureLayerMap: WorkspaceExtensionsState['featureLayerMap'];
  featureCustomFields: WorkspaceExtensionsState['featureCustomFields'];
  featureIcons: WorkspaceExtensionsState['featureIcons'];
  formSchemas: WorkspaceExtensionsState['formSchemas'];
  formTemplates: WorkspaceExtensionsState['formTemplates'];
  vectorFeatures: WorkspaceExtensionsState['vectorFeatures'];
  history: WorkspaceExtensionsState['history'];
}

export interface BuiltExtensionsPayload {
  payload: FirestoreExtensionsPayload;
  byteSize: number;
  trimmedHistoryCount: number;
  exceedsLimit: boolean;
}

/**
 * Recursively strips `undefined` values (and replaces non-finite numbers) so
 * Firestore `setDoc` never rejects an entire extensions document because of a
 * single optional `undefined` field inside a nested layer, style, or vector.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) =>
      item === undefined ? null : sanitizeForFirestore(item),
    ) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    out[k] = sanitizeForFirestore(v);
  }
  return out as T;
}

function clampRecordEntries<T>(record: Record<string, T> | undefined, maxEntries: number): Record<string, T> {
  if (!record || typeof record !== 'object') return {};
  const entries = Object.entries(record);
  if (entries.length <= maxEntries) {
    const out: Record<string, T> = {};
    for (const [k, v] of entries) {
      if (v === undefined) continue;
      out[k] = sanitizeForFirestore(v);
    }
    return out;
  }
  const out: Record<string, T> = {};
  let count = 0;
  for (const [k, v] of entries) {
    if (v === undefined) continue;
    out[k] = sanitizeForFirestore(v);
    count += 1;
    if (count >= maxEntries) break;
  }
  return out;
}

function estimateUtf8Bytes(input: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input).length;
  }
  return input.length;
}

/**
 * Builds a Firestore-rules-compliant `extensions/workspace` payload for the
 * given project, stripping `undefined` fields and trimming history if needed
 * to stay comfortably below Firestore's 1 MiB document ceiling.
 */
export function buildProjectExtensionsPayload(
  projectId: string,
  ext: WorkspaceExtensionsState,
  safeMaxBytes: number = FIRESTORE_EXTENSIONS_LIMITS.SAFE_MAX_BYTES,
): BuiltExtensionsPayload {
  const fullHistory = sanitizeForFirestore(
    (ext.history || [])
      .filter((h) => h && h.mapId === projectId)
      .slice(0, FIRESTORE_EXTENSIONS_LIMITS.MAX_HISTORY),
  );

  const payload: FirestoreExtensionsPayload = {
    projectId,
    layers: sanitizeForFirestore(
      (ext.layers || [])
        .filter((l) => l && l.mapId === projectId)
        .slice(0, FIRESTORE_EXTENSIONS_LIMITS.MAX_LAYERS),
    ),
    featureLayerMap: clampRecordEntries(
      ext.featureLayerMap,
      FIRESTORE_EXTENSIONS_LIMITS.MAX_FEATURE_LAYER_MAP,
    ),
    featureCustomFields: clampRecordEntries(
      ext.featureCustomFields,
      FIRESTORE_EXTENSIONS_LIMITS.MAX_FEATURE_CUSTOM_FIELDS,
    ),
    featureIcons: clampRecordEntries(
      ext.featureIcons,
      FIRESTORE_EXTENSIONS_LIMITS.MAX_FEATURE_ICONS,
    ),
    formSchemas: sanitizeForFirestore(
      (ext.formSchemas || [])
        .filter((s) => s && s.mapId === projectId)
        .slice(0, FIRESTORE_EXTENSIONS_LIMITS.MAX_FORM_SCHEMAS),
    ),
    formTemplates: sanitizeForFirestore(
      (ext.formTemplates || []).slice(0, FIRESTORE_EXTENSIONS_LIMITS.MAX_FORM_TEMPLATES),
    ),
    vectorFeatures: sanitizeForFirestore(
      (ext.vectorFeatures || [])
        .filter((v) => v && v.mapId === projectId)
        .slice(0, FIRESTORE_EXTENSIONS_LIMITS.MAX_VECTOR_FEATURES),
    ),
    history: fullHistory,
  };

  let byteSize = estimateUtf8Bytes(JSON.stringify(payload));
  let trimmedHistoryCount = 0;

  if (byteSize > safeMaxBytes && payload.history.length > 50) {
    trimmedHistoryCount = payload.history.length - 50;
    payload.history = payload.history.slice(0, 50);
    byteSize = estimateUtf8Bytes(JSON.stringify(payload));
  }

  if (byteSize > safeMaxBytes && payload.history.length > 0) {
    trimmedHistoryCount += payload.history.length;
    payload.history = [];
    byteSize = estimateUtf8Bytes(JSON.stringify(payload));
  }

  return {
    payload,
    byteSize,
    trimmedHistoryCount,
    exceedsLimit: byteSize > safeMaxBytes,
  };
}

/**
 * Decides which extensions state to keep when loading a project from Firestore.
 * If reading `extensions/workspace` failed, never wipe out a cached copy that
 * already contains layers or feature mappings.
 */
export function resolveLoadedExtensions(params: {
  remoteExtensions: WorkspaceExtensionsState | null;
  remoteReadFailed: boolean;
  cachedExtensions: WorkspaceExtensionsState | null;
  emptyExtensions: WorkspaceExtensionsState;
}): {
  extensions: WorkspaceExtensionsState;
  shouldWriteCache: boolean;
  usedCachedFallback: boolean;
} {
  if (params.remoteReadFailed) {
    if (params.cachedExtensions) {
      return {
        extensions: params.cachedExtensions,
        shouldWriteCache: false,
        usedCachedFallback: true,
      };
    }
    return {
      extensions: { ...params.emptyExtensions },
      shouldWriteCache: false,
      usedCachedFallback: false,
    };
  }
  return {
    extensions: params.remoteExtensions ?? { ...params.emptyExtensions },
    shouldWriteCache: true,
    usedCachedFallback: false,
  };
}

/**
 * Returns the normalized names of active projects that share an exact name with
 * at least one other active project so the dashboard can show extra identifying
 * details (updated timestamp and short ID).
 */
export function findDuplicateProjectNames(projects: Pick<ProjectRecord, 'name' | 'deletedAt'>[]): Set<string> {
  const counts = new Map<string, number>();
  for (const p of projects) {
    if (p.deletedAt) continue;
    const key = (p.name || '').trim().toLowerCase();
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const dupes = new Set<string>();
  for (const [key, count] of counts.entries()) {
    if (count > 1) dupes.add(key);
  }
  return dupes;
}
