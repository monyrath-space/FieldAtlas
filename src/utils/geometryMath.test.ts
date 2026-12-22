import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampWindowBounds,
  computeCircleAreaSqMeters,
  computePolygonAreaSqMeters,
  computePolygonPerimeterMeters,
  computePolylineLengthMeters,
  createUndoStack,
  formatArea,
  formatDistance,
  haversineDistanceMeters,
  parseDmsPair,
  pushUndoState,
  stepRedo,
  stepUndo,
  toDms,
} from './geometryMath';

test('haversineDistanceMeters computes accurate distance between known points', () => {
  // ~111.19 km per degree of latitude
  const d = haversineDistanceMeters(0, 0, 1, 0);
  assert.ok(d > 111000 && d < 111500, `Expected ~111.2km, got ${d}`);
});

test('computePolylineLengthMeters sums segment lengths', () => {
  const line: [number, number][] = [
    [0, 0],
    [0, 0.01],
    [0, 0.02],
  ];
  const len = computePolylineLengthMeters(line);
  assert.ok(len > 2200 && len < 2240, `Expected ~2.22km, got ${len}`);
});

test('computePolygonAreaSqMeters & perimeter work for a 0.01° square near equator', () => {
  const sq: [number, number][] = [
    [0, 0],
    [0, 0.01],
    [0.01, 0.01],
    [0.01, 0],
  ];
  const area = computePolygonAreaSqMeters(sq);
  const perimeter = computePolygonPerimeterMeters(sq);
  assert.ok(area > 1_200_000 && area < 1_260_000, `Expected ~1.23 km², got ${area}`);
  assert.ok(perimeter > 4400 && perimeter < 4500, `Expected ~4.45 km, got ${perimeter}`);
});

test('circle area and formatters handle metric and imperial', () => {
  assert.equal(Math.round(computeCircleAreaSqMeters(10)), 314);
  assert.equal(formatDistance(450, 'metric'), '450 m');
  assert.equal(formatDistance(2500, 'metric'), '2.50 km');
  assert.equal(formatArea(25000, 'metric'), '2.50 ha');
  assert.ok(formatDistance(1609.344, 'imperial').includes('mi'));
});

test('DMS round-trip parsing and formatting works accurately', () => {
  const latStr = toDms(13.5259, true);
  const lngStr = toDms(105.9683, false);
  const parsed = parseDmsPair(`${latStr}, ${lngStr}`);
  assert.ok(parsed);
  assert.ok(Math.abs(parsed.lat - 13.5259) < 0.001);
  assert.ok(Math.abs(parsed.lng - 105.9683) < 0.001);
});

test('clampWindowBounds keeps floating windows inside viewport', () => {
  const clamped = clampWindowBounds({ x: 2000, y: -20, width: 600, height: 500 }, 1440, 900);
  assert.ok(clamped.x + clamped.width <= 1440);
  assert.ok(clamped.y >= 60);
});

test('undo/redo stack transitions accurately', () => {
  let stack = createUndoStack<number>(10);
  stack = pushUndoState(stack, 1);
  stack = pushUndoState(stack, 2);
  const u1 = stepUndo(stack, 3);
  assert.equal(u1.next, 2);
  const r1 = stepRedo(u1.stack, 2);
  assert.equal(r1.next, 3);
});
