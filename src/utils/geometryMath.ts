import { MeasurementUnit } from '../types/atlas';

const EARTH_RADIUS_M = 6371008.8;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** Great-circle Haversine distance in meters between two WGS84 coordinates */
export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/** Total length of a polyline in meters */
export function computePolylineLengthMeters(coords: [number, number][]): number {
  if (coords.length < 2) return 0;
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    total += haversineDistanceMeters(
      coords[i - 1][0],
      coords[i - 1][1],
      coords[i][0],
      coords[i][1],
    );
  }
  return total;
}

/** Perimeter of a closed polygon in meters */
export function computePolygonPerimeterMeters(coords: [number, number][]): number {
  if (coords.length < 2) return 0;
  let total = computePolylineLengthMeters(coords);
  if (coords.length >= 3) {
    const first = coords[0];
    const last = coords[coords.length - 1];
    total += haversineDistanceMeters(last[0], last[1], first[0], first[1]);
  }
  return total;
}

/** Geodesic polygon area in square meters using the spherical excess formula */
export function computePolygonAreaSqMeters(coords: [number, number][]): number {
  if (coords.length < 3) return 0;
  let total = 0;
  const n = coords.length;
  for (let i = 0; i < n; i += 1) {
    const [lat1, lng1] = coords[i];
    const [lat2, lng2] = coords[(i + 1) % n];
    total +=
      toRad(lng2 - lng1) *
      (2 + Math.sin(toRad(lat1)) + Math.sin(toRad(lat2)));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

/** Circle area in square meters */
export function computeCircleAreaSqMeters(radiusMeters: number): number {
  const r = Math.max(0, radiusMeters);
  return Math.PI * r * r;
}

/** Format distance cleanly in metric or imperial units */
export function formatDistance(meters: number, unit: MeasurementUnit = 'metric'): string {
  if (!Number.isFinite(meters) || meters < 0) return '0 m';
  if (unit === 'imperial') {
    const feet = meters * 3.28084;
    if (feet < 1000) return `${feet.toFixed(0)} ft`;
    const miles = meters / 1609.344;
    return `${miles.toFixed(miles >= 100 ? 1 : 2)} mi`;
  }
  if (meters < 1000) return `${meters.toFixed(meters >= 100 ? 0 : 1)} m`;
  const km = meters / 1000;
  return `${km.toFixed(km >= 100 ? 1 : 2)} km`;
}

/** Format area cleanly in metric or imperial units */
export function formatArea(sqMeters: number, unit: MeasurementUnit = 'metric'): string {
  if (!Number.isFinite(sqMeters) || sqMeters < 0) return '0 m²';
  if (unit === 'imperial') {
    const sqFt = sqMeters * 10.7639;
    if (sqFt < 43560) return `${sqFt.toFixed(0)} ft²`;
    const acres = sqMeters / 4046.8564;
    if (acres < 640) return `${acres.toFixed(2)} ac`;
    const sqMiles = sqMeters / 2_589_988.11;
    return `${sqMiles.toFixed(2)} mi²`;
  }
  if (sqMeters < 10_000) return `${sqMeters.toFixed(sqMeters >= 100 ? 0 : 1)} m²`;
  if (sqMeters < 1_000_000) return `${(sqMeters / 10_000).toFixed(2)} ha`;
  return `${(sqMeters / 1_000_000).toFixed(2)} km²`;
}

/** Convert decimal degrees to DMS (e.g. 13°31'33.2"N) */
export function toDms(deg: number, isLat: boolean): string {
  const dir = isLat ? (deg >= 0 ? 'N' : 'S') : deg >= 0 ? 'E' : 'W';
  const abs = Math.abs(deg);
  const d = Math.floor(abs);
  const minFloat = (abs - d) * 60;
  const m = Math.floor(minFloat);
  const s = (minFloat - m) * 60;
  return `${d}°${m}'${s.toFixed(1)}"${dir}`;
}

/** Parse DMS string like `13°31'33.2"N, 105°58'05.9"E` into WGS84 decimal degrees */
export function parseDmsPair(input: string): { lat: number; lng: number } | null {
  const regex =
    /(\d{1,3})\s*[°d]\s*(\d{1,2})\s*['m′]\s*(\d{1,2}(?:\.\d+)?)\s*["s″]?\s*([NSEW])/gi;
  const matches = Array.from(input.matchAll(regex));
  if (matches.length !== 2) return null;

  const convert = (m: RegExpMatchArray) => {
    const deg = Number(m[1]);
    const min = Number(m[2]);
    const sec = Number(m[3]);
    const hemi = m[4].toUpperCase();
    let val = deg + min / 60 + sec / 3600;
    if (hemi === 'S' || hemi === 'W') val = -val;
    return { val, isLat: hemi === 'N' || hemi === 'S' };
  };

  const a = convert(matches[0]);
  const b = convert(matches[1]);
  const lat = a.isLat ? a.val : b.val;
  const lng = a.isLat ? b.val : a.val;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
}

/** Clamp a floating window rectangle safely inside the visible viewport */
export function clampWindowBounds(
  rect: { x: number; y: number; width: number; height: number },
  viewportWidth: number,
  viewportHeight: number,
  minWidth = 260,
  minHeight = 200,
): { x: number; y: number; width: number; height: number } {
  const maxW = Math.max(minWidth, viewportWidth - 24);
  const maxH = Math.max(minHeight, viewportHeight - 88);
  const width = Math.max(minWidth, Math.min(rect.width, maxW));
  const height = Math.max(minHeight, Math.min(rect.height, maxH));
  const x = Math.max(12, Math.min(rect.x, Math.max(12, viewportWidth - width - 12)));
  const y = Math.max(60, Math.min(rect.y, Math.max(60, viewportHeight - 56)));
  return { x, y, width, height };
}

/** Simple bounded undo/redo history stack */
export interface UndoStack<T> {
  past: T[];
  future: T[];
  maxSize: number;
}

export function createUndoStack<T>(maxSize = 30): UndoStack<T> {
  return { past: [], future: [], maxSize };
}

export function pushUndoState<T>(stack: UndoStack<T>, snapshot: T): UndoStack<T> {
  const past = [...stack.past, snapshot].slice(-stack.maxSize);
  return { ...stack, past, future: [] };
}

export function stepUndo<T>(
  stack: UndoStack<T>,
  current: T,
): { next: T | null; stack: UndoStack<T> } {
  if (stack.past.length === 0) return { next: null, stack };
  const previous = stack.past[stack.past.length - 1];
  return {
    next: previous,
    stack: {
      ...stack,
      past: stack.past.slice(0, -1),
      future: [current, ...stack.future].slice(0, stack.maxSize),
    },
  };
}

export function stepRedo<T>(
  stack: UndoStack<T>,
  current: T,
): { next: T | null; stack: UndoStack<T> } {
  if (stack.future.length === 0) return { next: null, stack };
  const nextItem = stack.future[0];
  return {
    next: nextItem,
    stack: {
      ...stack,
      past: [...stack.past, current].slice(-stack.maxSize),
      future: stack.future.slice(1),
    },
  };
}
