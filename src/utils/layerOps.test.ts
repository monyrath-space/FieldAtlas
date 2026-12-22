import test from 'node:test';
import assert from 'node:assert/strict';
import { MapLayer } from '../types/atlas';
import {
  addLayerWithOrder,
  deleteLayerTree,
  getLayerVisualRanks,
  getSortedSiblings,
  moveLayerToParent,
  reorderLayerWithinSiblings,
} from './layerOps';

function makeLayer(
  id: string,
  order: number,
  opts: Partial<MapLayer> = {},
): MapLayer {
  return {
    id,
    mapId: opts.mapId || 'map-1',
    name: opts.name || id,
    parentId: opts.parentId ?? null,
    isGroup: Boolean(opts.isGroup),
    collapsed: Boolean(opts.collapsed),
    visible: opts.visible ?? true,
    locked: Boolean(opts.locked),
    order,
    color: opts.color || '#0F766E',
    icon: opts.icon || 'map-pin',
    createdAt: opts.createdAt || `2026-01-0${Math.min(order + 1, 9)}T00:00:00.000Z`,
    updatedAt: opts.updatedAt || '2026-01-01T00:00:00.000Z',
  };
}

test('reorders strictly within siblings sharing the same parentId', () => {
  const layers = [
    makeLayer('fA', 0, { isGroup: true }),
    makeLayer('a1', 1, { parentId: 'fA' }),
    makeLayer('a2', 2, { parentId: 'fA' }),
    makeLayer('fB', 3, { isGroup: true }),
    makeLayer('b1', 4, { parentId: 'fB' }),
    makeLayer('b2', 5, { parentId: 'fB' }),
  ];

  // Move b2 up inside fB -> should swap with b1, not affect fA
  const afterB2Up = reorderLayerWithinSiblings(layers, 'b2', 'up');
  assert.deepEqual(
    getSortedSiblings(afterB2Up, 'map-1', 'fB').map((l) => l.id),
    ['b2', 'b1'],
  );
  assert.deepEqual(
    getSortedSiblings(afterB2Up, 'map-1', null).map((l) => l.id),
    ['fA', 'fB'],
  );

  // Move fB up among top-level siblings -> swaps directly with fA
  const afterFBUp = reorderLayerWithinSiblings(afterB2Up, 'fB', 'up');
  assert.deepEqual(
    getSortedSiblings(afterFBUp, 'map-1', null).map((l) => l.id),
    ['fB', 'fA'],
  );
});

test('appends new layer with unique max+1 order and auto-expands collapsed parent', () => {
  const layers = [
    makeLayer('fA', 0, { isGroup: true, collapsed: true }),
    makeLayer('a1', 5, { parentId: 'fA' }),
  ];
  const next = addLayerWithOrder(
    layers,
    makeLayer('a2', 0, { parentId: 'fA' }),
  );
  assert.equal(next.find((l) => l.id === 'fA')?.collapsed, false);
  assert.equal(next.find((l) => l.id === 'a2')?.order, 6);
});

test('normalizes dangling or cross-map parentIds when adding a layer', () => {
  const layers = [
    makeLayer('other-folder', 0, { mapId: 'map-2', isGroup: true }),
  ];
  const next = addLayerWithOrder(
    layers,
    makeLayer('l1', 0, { mapId: 'map-1', parentId: 'other-folder' }),
  );
  assert.equal(next.find((l) => l.id === 'l1')?.parentId, null);
});

test('moves layers between folders and top level and prevents cycles', () => {
  const layers = [
    makeLayer('f1', 0, { isGroup: true, collapsed: true }),
    makeLayer('f2', 1, { isGroup: true }),
    makeLayer('l1', 0, { parentId: 'f2' }),
    makeLayer('l2', 1, { parentId: 'f2' }),
  ];

  // Move l2 into collapsed f1
  const moved = moveLayerToParent(layers, 'l2', 'f1');
  assert.equal(moved.find((l) => l.id === 'l2')?.parentId, 'f1');
  assert.equal(moved.find((l) => l.id === 'f1')?.collapsed, false);

  // Move l1 before f1 at top level
  const unnested = moveLayerToParent(moved, 'l1', null, 'f1');
  assert.deepEqual(
    getSortedSiblings(unnested, 'map-1', null).map((l) => l.id),
    ['l1', 'f1', 'f2'],
  );

  // Prevent nesting f1 into itself
  const selfCycle = moveLayerToParent(unnested, 'f1', 'f1');
  assert.equal(selfCycle.find((l) => l.id === 'f1')?.parentId, null);
});

test('deletes folder descendants and computes visual stacking rank', () => {
  const layers = [
    makeLayer('f1', 0, { isGroup: true }),
    makeLayer('c1', 0, { parentId: 'f1' }),
    makeLayer('c2', 1, { parentId: 'f1' }),
    makeLayer('top', 1),
  ];
  const ranks = getLayerVisualRanks(layers);
  assert.ok(ranks.get('c1')! < ranks.get('c2')!);
  assert.ok(ranks.get('c2')! < ranks.get('top')!);

  const { nextLayers, removedIds } = deleteLayerTree(layers, 'f1');
  assert.equal(removedIds.has('f1'), true);
  assert.equal(removedIds.has('c1'), true);
  assert.equal(removedIds.has('c2'), true);
  assert.deepEqual(
    nextLayers.map((l) => l.id),
    ['top'],
  );
});
