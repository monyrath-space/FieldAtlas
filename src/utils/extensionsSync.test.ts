import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChunkedExtensionsPayload,
  buildProjectExtensionsPayload,
  estimateUtf8Bytes,
  findDuplicateProjectNames,
  FIRESTORE_EXTENSIONS_LIMITS,
  mergeExtensionsChunks,
  resolveLoadedExtensions,
  sanitizeForFirestore,
  splitStringByUtf8Bytes,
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

test('splitStringByUtf8Bytes respects UTF-8 byte limits without cutting Khmer or emoji code points', () => {
  const sample = 'ចំណុចអណ្តូងទឹក💧'.repeat(200);
  const chunks = splitStringByUtf8Bytes(sample, 100);
  assert.ok(chunks.length > 5);
  for (const chunk of chunks) {
    assert.ok(estimateUtf8Bytes(chunk) <= 100);
    // Ensure no lone UTF-16 surrogates remain
    assert.equal(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(chunk), false);
  }
  assert.equal(chunks.join(''), sample);
});

test('buildChunkedExtensionsPayload keeps small projects inline and chunks >2 MB Khmer projects losslessly', () => {
  const now = '2026-12-25T00:00:00.000Z';
  const small: WorkspaceExtensionsState = {
    ...makeEmptyExt(),
    featureLayerMap: { loc1: 'lay-1' },
  };
  const smallBuilt = buildChunkedExtensionsPayload('prj-small', small);
  assert.equal(smallBuilt.chunks.length, 0);
  assert.equal(smallBuilt.workspacePayload.chunkCount, 0);
  assert.equal(smallBuilt.exceedsLimit, false);

  // Build a realistic ~2.2 MB project with 4,500 features & Khmer field values
  const featureLayerMap: WorkspaceExtensionsState['featureLayerMap'] = {};
  const featureCustomFields: WorkspaceExtensionsState['featureCustomFields'] = {};
  for (let i = 0; i < 4500; i += 1) {
    const id = `loc_${i}`;
    featureLayerMap[id] = `lay_${i % 7}`;
    featureCustomFields[id] = {
      village: `ភូមិទី ${i} ស្រុកអូរគ្រៀងសែនជ័យ`,
      notes: `ព័ត៌មានលម្អិតស្នប់ទឹក ${i} — ស្ថានភាពល្អប្រសើរ ${'អ'.repeat(65)} 💧`,
      code: `HP-${String(i).padStart(5, '0')}`,
    };
  }

  const large: WorkspaceExtensionsState = {
    ...makeEmptyExt(),
    layers: Array.from({ length: 7 }, (_, i) => ({
      id: `lay_${i}`,
      mapId: 'prj-large',
      name: `Layer ${i + 1}`,
      parentId: null,
      isGroup: false,
      visible: true,
      locked: false,
      order: i,
      color: '#0F766E',
      icon: 'droplet',
      style: { ...DEFAULT_LAYER_STYLE, color: '#0F766E', icon: 'droplet' },
      createdAt: now,
      updatedAt: now,
    })),
    featureLayerMap,
    featureCustomFields,
    formSchemas: [],
    formTemplates: [],
    vectorFeatures: [],
    history: [],
    attachments: [],
  };

  const built = buildChunkedExtensionsPayload('prj-large', large);
  assert.equal(built.exceedsLimit, false);
  assert.ok(built.byteSize > 2_000_000, `Expected >2 MB payload, got ${built.byteSize}`);
  assert.ok(built.chunks.length >= 5, `Expected >=5 chunks, got ${built.chunks.length}`);
  assert.equal(built.workspacePayload.chunkCount, built.chunks.length);
  assert.equal(built.workspacePayload.layers.length, 7);
  assert.deepEqual(built.workspacePayload.featureCustomFields, {});
  assert.ok(estimateUtf8Bytes(JSON.stringify(built.workspacePayload)) < 350_000);
  for (let i = 0; i < built.chunks.length; i += 1) {
    assert.equal(built.chunks[i].id, `chunk_${i}`);
    assert.equal(built.chunks[i].index, i);
    assert.ok(estimateUtf8Bytes(built.chunks[i].data) <= FIRESTORE_EXTENSIONS_LIMITS.CHUNK_MAX_UTF8_BYTES);
  }

  const restored = mergeExtensionsChunks(
    built.workspacePayload as unknown as Record<string, unknown>,
    built.chunks.map((c) => c.data),
  );
  assert.equal(restored.layers.length, 7);
  assert.equal(Object.keys(restored.featureLayerMap).length, 4500);
  assert.equal(Object.keys(restored.featureCustomFields).length, 4500);
  assert.deepEqual(restored.featureCustomFields.loc_4499, featureCustomFields.loc_4499);
});

test('buildChunkedExtensionsPayload overflows oversized layer metadata cleanly into chunks', () => {
  const now = '2026-12-25T00:00:00.000Z';
  const hugeIcon = `data:image/png;base64,${'A'.repeat(220_000)}`;
  const ext: WorkspaceExtensionsState = {
    ...makeEmptyExt(),
    layers: [0, 1, 2, 3].map((i) => ({
      id: `lay_${i}`,
      mapId: 'prj-icons',
      name: `Icon Layer ${i}`,
      parentId: null,
      isGroup: false,
      visible: true,
      locked: false,
      order: i,
      color: '#0F766E',
      icon: 'map-pin',
      style: {
        ...DEFAULT_LAYER_STYLE,
        color: '#0F766E',
        icon: 'map-pin',
        customIconDataUrl: hugeIcon,
      },
      createdAt: now,
      updatedAt: now,
    })),
  };

  const built = buildChunkedExtensionsPayload('prj-icons', ext);
  assert.equal(built.exceedsLimit, false);
  assert.equal(built.workspacePayload.layers.length, 0);
  assert.ok(built.chunks.length >= 2);
  const restored = mergeExtensionsChunks(
    built.workspacePayload as unknown as Record<string, unknown>,
    built.chunks.map((c) => c.data),
  );
  assert.equal(restored.layers.length, 4);
  assert.equal(restored.layers[3].style?.customIconDataUrl, hugeIcon);
});
