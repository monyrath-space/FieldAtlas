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
  SAFE_MAX_BYTES: 800_000,
  INLINE_METADATA_MAX_BYTES: 350_000,
  CHUNK_MAX_UTF8_BYTES: 400_000,
  MAX_CHUNKS: 50,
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
  chunkCount?: number;
}

export interface FirestoreExtensionChunk {
  id: string;
  projectId: string;
  index: number;
  data: string;
}

export interface BuiltExtensionsPayload {
  payload: FirestoreExtensionsPayload;
  byteSize: number;
  trimmedHistoryCount: number;
  exceedsLimit: boolean;
}

export interface BuiltChunkedExtensions {
  workspacePayload: FirestoreExtensionsPayload;
  chunks: FirestoreExtensionChunk[];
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

export function estimateUtf8Bytes(input: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(input).length;
  }
  let bytes = 0;
  for (let i = 0; i < input.length; i += 1) {
    const cp = input.codePointAt(i) ?? 0;
    if (cp <= 0x7f) bytes += 1;
    else if (cp <= 0x7ff) bytes += 2;
    else if (cp <= 0xffff) bytes += 3;
    else {
      bytes += 4;
      i += 1;
    }
  }
  return bytes;
}

/**
 * Splits a string into slices each strictly <= `maxUtf8Bytes` in UTF-8 encoding,
 * never splitting a UTF-16 surrogate pair or multi-byte character (e.g. Khmer, emoji).
 */
export function splitStringByUtf8Bytes(
  input: string,
  maxUtf8Bytes: number = FIRESTORE_EXTENSIONS_LIMITS.CHUNK_MAX_UTF8_BYTES,
): string[] {
  if (!input) return [];
  if (maxUtf8Bytes < 4) {
    throw new Error('maxUtf8Bytes must be at least 4');
  }
  const chunks: string[] = [];
  let start = 0;
  let bytes = 0;
  for (let i = 0; i < input.length; ) {
    const cp = input.codePointAt(i) ?? 0;
    const charUnits = cp > 0xffff ? 2 : 1;
    const charBytes = cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
    if (bytes + charBytes > maxUtf8Bytes && i > start) {
      chunks.push(input.slice(start, i));
      start = i;
      bytes = 0;
    }
    bytes += charBytes;
    i += charUnits;
  }
  if (start < input.length) {
    chunks.push(input.slice(start));
  }
  return chunks;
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
 * Builds either a single inline `extensions/workspace` document (small projects)
 * or a compact `extensions/workspace` document paired with UTF-8-safe overflow
 * `extensions/chunk_0..N-1` documents when data exceeds Firestore's 1 MiB ceiling.
 */
export function buildChunkedExtensionsPayload(
  projectId: string,
  ext: WorkspaceExtensionsState,
  options?: {
    safeMaxBytes?: number;
    chunkMaxUtf8Bytes?: number;
    maxChunks?: number;
  },
): BuiltChunkedExtensions {
  const safeMaxBytes = options?.safeMaxBytes ?? FIRESTORE_EXTENSIONS_LIMITS.SAFE_MAX_BYTES;
  const chunkMaxUtf8Bytes =
    options?.chunkMaxUtf8Bytes ?? FIRESTORE_EXTENSIONS_LIMITS.CHUNK_MAX_UTF8_BYTES;
  const maxChunks = options?.maxChunks ?? FIRESTORE_EXTENSIONS_LIMITS.MAX_CHUNKS;

  const built = buildProjectExtensionsPayload(projectId, ext, safeMaxBytes);
  if (!built.exceedsLimit) {
    return {
      workspacePayload: {
        ...built.payload,
        chunkCount: 0,
      },
      chunks: [],
      byteSize: built.byteSize,
      trimmedHistoryCount: built.trimmedHistoryCount,
      exceedsLimit: false,
    };
  }

  const p = built.payload;
  const stubWithInlineMeta: FirestoreExtensionsPayload = {
    projectId,
    layers: p.layers,
    featureLayerMap: {},
    featureCustomFields: {},
    featureIcons: {},
    formSchemas: p.formSchemas,
    formTemplates: p.formTemplates,
    vectorFeatures: [],
    history: p.history,
  };

  const inlineMetaBytes = estimateUtf8Bytes(JSON.stringify(stubWithInlineMeta));
  let workspacePayload: FirestoreExtensionsPayload;
  let overflow: Record<string, unknown>;

  if (inlineMetaBytes <= FIRESTORE_EXTENSIONS_LIMITS.INLINE_METADATA_MAX_BYTES) {
    workspacePayload = stubWithInlineMeta;
    overflow = {
      featureLayerMap: p.featureLayerMap,
      featureCustomFields: p.featureCustomFields,
      featureIcons: p.featureIcons,
      vectorFeatures: p.vectorFeatures,
    };
  } else {
    // Even layer/schema/template styles are large — move them to overflow too.
    workspacePayload = {
      projectId,
      layers: [],
      featureLayerMap: {},
      featureCustomFields: {},
      featureIcons: {},
      formSchemas: [],
      formTemplates: [],
      vectorFeatures: [],
      history: [],
    };
    overflow = {
      layers: p.layers,
      featureLayerMap: p.featureLayerMap,
      featureCustomFields: p.featureCustomFields,
      featureIcons: p.featureIcons,
      formSchemas: p.formSchemas,
      formTemplates: p.formTemplates,
      vectorFeatures: p.vectorFeatures,
    };
  }

  const overflowJson = JSON.stringify(overflow);
  const slices = splitStringByUtf8Bytes(overflowJson, chunkMaxUtf8Bytes);
  const chunks: FirestoreExtensionChunk[] = slices.map((data, index) => ({
    id: `chunk_${index}`,
    projectId,
    index,
    data,
  }));

  workspacePayload.chunkCount = chunks.length;

  return {
    workspacePayload,
    chunks,
    byteSize: built.byteSize,
    trimmedHistoryCount: built.trimmedHistoryCount,
    exceedsLimit: chunks.length > maxChunks,
  };
}

/**
 * Reassembles a `WorkspaceExtensionsState` from a `workspace` document and
 * its ordered overflow chunk strings (`chunk_0 .. chunk_{chunkCount-1}`).
 */
export function mergeExtensionsChunks(
  workspaceData: Record<string, unknown>,
  chunkStrings: string[],
): WorkspaceExtensionsState {
  let overflow: Record<string, unknown> = {};
  if (chunkStrings.length > 0) {
    const combined = chunkStrings.join('');
    const parsed = JSON.parse(combined);
    if (parsed && typeof parsed === 'object') {
      overflow = parsed as Record<string, unknown>;
    }
  }

  return {
    layers: Array.isArray(overflow.layers)
      ? (overflow.layers as WorkspaceExtensionsState['layers'])
      : Array.isArray(workspaceData.layers)
        ? (workspaceData.layers as WorkspaceExtensionsState['layers'])
        : [],
    featureLayerMap:
      overflow.featureLayerMap && typeof overflow.featureLayerMap === 'object'
        ? (overflow.featureLayerMap as WorkspaceExtensionsState['featureLayerMap'])
        : workspaceData.featureLayerMap && typeof workspaceData.featureLayerMap === 'object'
          ? (workspaceData.featureLayerMap as WorkspaceExtensionsState['featureLayerMap'])
          : {},
    featureCustomFields:
      overflow.featureCustomFields && typeof overflow.featureCustomFields === 'object'
        ? (overflow.featureCustomFields as WorkspaceExtensionsState['featureCustomFields'])
        : workspaceData.featureCustomFields &&
            typeof workspaceData.featureCustomFields === 'object'
          ? (workspaceData.featureCustomFields as WorkspaceExtensionsState['featureCustomFields'])
          : {},
    featureIcons:
      overflow.featureIcons && typeof overflow.featureIcons === 'object'
        ? (overflow.featureIcons as WorkspaceExtensionsState['featureIcons'])
        : workspaceData.featureIcons && typeof workspaceData.featureIcons === 'object'
          ? (workspaceData.featureIcons as WorkspaceExtensionsState['featureIcons'])
          : {},
    formSchemas: Array.isArray(overflow.formSchemas)
      ? (overflow.formSchemas as WorkspaceExtensionsState['formSchemas'])
      : Array.isArray(workspaceData.formSchemas)
        ? (workspaceData.formSchemas as WorkspaceExtensionsState['formSchemas'])
        : [],
    formTemplates: Array.isArray(overflow.formTemplates)
      ? (overflow.formTemplates as WorkspaceExtensionsState['formTemplates'])
      : Array.isArray(workspaceData.formTemplates)
        ? (workspaceData.formTemplates as WorkspaceExtensionsState['formTemplates'])
        : [],
    vectorFeatures: Array.isArray(overflow.vectorFeatures)
      ? (overflow.vectorFeatures as WorkspaceExtensionsState['vectorFeatures'])
      : Array.isArray(workspaceData.vectorFeatures)
        ? (workspaceData.vectorFeatures as WorkspaceExtensionsState['vectorFeatures'])
        : [],
    history: Array.isArray(workspaceData.history)
      ? (workspaceData.history as WorkspaceExtensionsState['history'])
      : [],
    attachments: [],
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
