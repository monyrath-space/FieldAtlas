import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildProjectExtensionsPayload,
  findDuplicateProjectNames,
  FIRESTORE_EXTENSIONS_LIMITS,
  resolveLoadedExtensions,
  sanitizeForFirestore,
} from './extensionsSync';
import { DEFAULT_LAYER_STYLE } from '../types/atlas';
import type { WorkspaceExtensionsState } from '../lib/workspaceExtensions';

function makeEmptyExt(): WorkspaceExtensionsState {
  return {
    layers: [],
    featureLayerMap: {},
    featureCustomFields: {},
    featureIcons: {},
    formSchemas: [],
    formTemplates: [],
    vectorFeatures: [],
    history: [],
    attachments: [],
  };
}

test('sanitizeForFirestore strips undefined keys, replaces undefined array entries, and fixes non-finite numbers', () => {
  const raw = {
    name: 'AOCHP13-19',
    optional: undefined,
    nested: {
      ok: true,
      bad: undefined,
      arr: [1, undefined, NaN, Infinity, { a: 2, b: undefined }],
    },
  };
  const clean = sanitizeForFirestore(raw) as Record<string, unknown>;
  assert.equal('optional' in clean, false);
  const nested = clean.nested as Record<string, unknown>;
  assert.equal('bad' in nested, false);
  assert.deepEqual(nested.arr, [1, null, 0, 0, { a: 2 }]);
});

test('buildProjectExtensionsPayload filters by projectId, removes undefined values, and trims history when oversized', () => {
  const now = '2026-12-23T00:00:00.000Z';
  const ext: WorkspaceExtensionsState = {
    ...makeEmptyExt(),
    layers: [
      {
        id: 'lay-1',
        mapId: 'prj-a',
        name: 'AOCHP13-19',
        parentId: null,
        isGroup: false,
        visible: true,
        locked: false,
        order: 0,
        color: '#0F766E',
        icon: 'map-pin',
        style: {
          ...DEFAULT_LAYER_STYLE,
          mode: 'uniform',
          color: '#0F766E',
          icon: 'map-pin',
          customIconDataUrl: undefined,
        },
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'lay-other',
        mapId: 'prj-b',
        name: 'Other Project Layer',
        parentId: null,
        isGroup: false,
        visible: true,
        locked: false,
        order: 0,
        color: '#000000',
        icon: 'map-pin',
        style: {
          ...DEFAULT_LAYER_STYLE,
          mode: 'uniform',
          color: '#000000',
          icon: 'map-pin',
        },
        createdAt: now,
        updatedAt: now,
      },
    ],
    featureLayerMap: {
      loc1: 'lay-1',
    },
    history: Array.from({ length: 80 }, (_, i) => ({
      id: `h-${i}`,
      mapId: 'prj-a',
      featureId: 'loc1',
      action: 'updated' as const,
      summary: `Entry ${i} ${'x'.repeat(20)}`,
      actor: 'Tester',
      timestamp: now,
    })),
  };

  const built = buildProjectExtensionsPayload('prj-a', ext, 2500);
  assert.equal(built.payload.projectId, 'prj-a');
  assert.equal(built.payload.layers.length, 1);
  assert.equal(built.payload.layers[0].id, 'lay-1');
  assert.ok(built.payload.layers[0].style);
  assert.equal('customIconDataUrl' in built.payload.layers[0].style, false);
  assert.ok(built.trimmedHistoryCount > 0);
  assert.equal(built.exceedsLimit, false);
  assert.deepEqual(
    Object.keys(built.payload).sort(),
    [
      'featureCustomFields',
      'featureIcons',
      'featureLayerMap',
      'formSchemas',
      'formTemplates',
      'history',
      'layers',
      'projectId',
      'vectorFeatures',
    ].sort(),
  );

  // When still too large even without history, flags exceedsLimit
  const tooLarge = buildProjectExtensionsPayload('prj-a', ext, 50);
  assert.equal(tooLarge.exceedsLimit, true);
  assert.equal(tooLarge.payload.history.length, 0);
  assert.ok(FIRESTORE_EXTENSIONS_LIMITS.SAFE_MAX_BYTES < 1_000_000);
});

test('resolveLoadedExtensions preserves cached extensions when remote extensions read fails', () => {
  const empty = makeEmptyExt();
  const cached: WorkspaceExtensionsState = {
    ...empty,
    featureLayerMap: { l1: 'lay-1' },
  };
  const failedWithCache = resolveLoadedExtensions({
    remoteExtensions: null,
    remoteReadFailed: true,
    cachedExtensions: cached,
    emptyExtensions: empty,
  });
  assert.strictEqual(failedWithCache.extensions, cached);
  assert.equal(failedWithCache.shouldWriteCache, false);
  assert.equal(failedWithCache.usedCachedFallback, true);

  const failedWithoutCache = resolveLoadedExtensions({
    remoteExtensions: null,
    remoteReadFailed: true,
    cachedExtensions: null,
    emptyExtensions: empty,
  });
  assert.deepEqual(failedWithoutCache.extensions, empty);
  assert.equal(failedWithoutCache.shouldWriteCache, false);

  const freshRemote: WorkspaceExtensionsState = {
    ...empty,
    featureLayerMap: { l1: 'lay-2' },
  };
  const succeeded = resolveLoadedExtensions({
    remoteExtensions: freshRemote,
    remoteReadFailed: false,
    cachedExtensions: cached,
    emptyExtensions: empty,
  });
  assert.strictEqual(succeeded.extensions, freshRemote);
  assert.equal(succeeded.shouldWriteCache, true);
  assert.equal(succeeded.usedCachedFallback, false);
});

test('findDuplicateProjectNames detects duplicate active project names case-insensitively', () => {
  const dupes = findDuplicateProjectNames([
    { name: 'HP Mapping Updated in 2026', deletedAt: null },
    { name: '  hp mapping updated in 2026 ', deletedAt: null },
    { name: 'Unique Map', deletedAt: null },
    { name: 'Deleted Map', deletedAt: null },
    { name: 'Deleted Map', deletedAt: '2026-12-01T00:00:00Z' },
  ]);
  assert.equal(dupes.has('hp mapping updated in 2026'), true);
  assert.equal(dupes.has('unique map'), false);
  assert.equal(dupes.has('deleted map'), false);
});
