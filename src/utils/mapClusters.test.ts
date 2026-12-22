import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeClusters,
  FAST_CANVAS_MARKER_THRESHOLD,
  getClusterRadius,
  getPinPixelSize,
  shouldUseFastCanvasMarkers,
} from './mapClusters.ts';

test('getPinPixelSize shrinks smoothly when zooming out and enlarges selected pins', () => {
  assert.ok(getPinPixelSize(16) > getPinPixelSize(14));
  assert.ok(getPinPixelSize(14) > getPinPixelSize(12));
  assert.ok(getPinPixelSize(12) > getPinPixelSize(10));
  assert.ok(getPinPixelSize(10) > getPinPixelSize(9));
  assert.ok(getPinPixelSize(10, true) >= 24);
  assert.ok(getPinPixelSize(15, true) > getPinPixelSize(15, false));
});

test('getClusterRadius stays tight mid-zoom and clears badge rims at very low zoom', () => {
  assert.ok(getClusterRadius(14) >= getClusterRadius(12));
  assert.equal(getClusterRadius(10), 24);
  assert.equal(getClusterRadius(17), 12);
});

test('computeClusters merges singletons near a formed cluster centroid to avoid badge clipping', () => {
  const items = [
    { id: 'a', lat: 0, lng: 0 },
    { id: 'b', lat: 0, lng: 18 },
    { id: 'c', lat: 0, lng: 30 }, // outside seed 'a' (30 > 20) but within cluster centroid (21 <= 20*sqrt(1.15))
  ];
  const clusters = computeClusters(items, (lat, lng) => ({ x: lng, y: lat }), 20);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].isCluster, true);
  assert.equal(clusters[0].items.length, 3);
});

test('computeClusters separates distant items and merges overlapping ones', () => {
  const items = [
    { id: 'a', lat: 0, lng: 0 },
    { id: 'b', lat: 0, lng: 10 },
    { id: 'c', lat: 0, lng: 200 },
  ];
  const clusters = computeClusters(items, (lat, lng) => ({ x: lng, y: lat }), 20);
  assert.equal(clusters.length, 2);

  const merged = clusters.find((c) => c.isCluster);
  assert.ok(merged);
  assert.equal(merged.items.length, 2);
  assert.equal(merged.lng, 5);

  const single = clusters.find((c) => !c.isCluster);
  assert.ok(single);
  assert.equal(single.id, 'c');
});

test('computeClusters always keeps pinnedId unclustered', () => {
  const items = [
    { id: 'a', lat: 0, lng: 0 },
    { id: 'b', lat: 0, lng: 4 },
    { id: 'c', lat: 0, lng: 6 },
  ];
  const clusters = computeClusters(items, (lat, lng) => ({ x: lng, y: lat }), 20, 'a');
  const pinned = clusters.find((c) => c.id === 'a');
  assert.ok(pinned);
  assert.equal(pinned.isCluster, false);
  assert.equal(pinned.items.length, 1);

  const rest = clusters.find((c) => c.isCluster);
  assert.ok(rest);
  assert.equal(rest.items.length, 2);
});

test('computeClusters spreads every point individually when radiusPx is 0 (Group vs Spread toggle)', () => {
  const items = [
    { id: 'p1', lat: 13.5, lng: 105.9 },
    { id: 'p2', lat: 13.5, lng: 105.9 },
    { id: 'p3', lat: 13.501, lng: 105.901 },
  ];
  const spread = computeClusters(items, (lat, lng) => ({ x: lng * 1000, y: lat * 1000 }), 0);
  assert.equal(spread.length, 3);
  assert.ok(spread.every((c) => !c.isCluster && c.items.length === 1));

  const grouped = computeClusters(items, (lat, lng) => ({ x: lng * 1000, y: lat * 1000 }), 25);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].isCluster, true);
  assert.equal(grouped[0].items.length, 3);
});

test('shouldUseFastCanvasMarkers switches to canvas only above dense threshold', () => {
  assert.equal(shouldUseFastCanvasMarkers(FAST_CANVAS_MARKER_THRESHOLD), false);
  assert.equal(shouldUseFastCanvasMarkers(FAST_CANVAS_MARKER_THRESHOLD + 1), true);
});

test('computeClusters handles 5,000 points rapidly in both Group and Spread modes', () => {
  const items = Array.from({ length: 5000 }, (_, i) => ({
    id: `pt-${i}`,
    lat: 11 + (i % 100) * 0.04,
    lng: 103 + Math.floor(i / 100) * 0.04,
  }));

  const t0 = Date.now();
  const grouped = computeClusters(
    items,
    (lat, lng) => ({ x: lng * 120, y: lat * 120 }),
    24,
  );
  const groupMs = Date.now() - t0;

  const t1 = Date.now();
  const spread = computeClusters(
    items,
    (lat, lng) => ({ x: lng * 120, y: lat * 120 }),
    0,
  );
  const spreadMs = Date.now() - t1;

  assert.equal(spread.length, 5000);
  const groupedCount = grouped.reduce((n, c) => n + c.items.length, 0);
  assert.equal(groupedCount, 5000);
  assert.ok(groupMs < 250, `Expected 5000-point group clustering under 250ms, got ${groupMs}ms`);
  assert.ok(spreadMs < 100, `Expected 5000-point spread under 100ms, got ${spreadMs}ms`);
});
