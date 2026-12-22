export interface GeoPointItem {
  id: string;
  lat: number;
  lng: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export interface MapCluster<T extends GeoPointItem> {
  id: string;
  items: T[];
  lat: number;
  lng: number;
  isCluster: boolean;
}

/**
 * Returns the pixel size of a standalone category icon marker at the given zoom level.
 * Icons shrink as the user zooms out so more individual icons remain legible on screen.
 */
export function getPinPixelSize(zoom: number, isSelected = false): number {
  const z = Number.isFinite(zoom) ? zoom : 13;
  let base: number;
  if (z >= 16) base = 34;
  else if (z >= 15) base = 30;
  else if (z >= 14) base = 26;
  else if (z >= 13) base = 22;
  else if (z >= 12) base = 19;
  else if (z >= 11) base = 17;
  else if (z >= 10) base = 15;
  else base = 13;

  if (isSelected) {
    return Math.max(base + 6, 24);
  }
  return base;
}

/**
 * Tight pixel collision radius for clustering overlapping markers.
 * Keeps individual icons separated whenever they have room to breathe,
 * only collapsing markers into count badges once they actually collide.
 */
export function getClusterRadius(zoom: number): number {
  const z = Number.isFinite(zoom) ? zoom : 13;
  if (z >= 17) return 12; // Only exact / stacked duplicates cluster at street level
  if (z <= 9) return 26;
  if (z === 10) return 24;
  return Math.max(17, Math.round(getPinPixelSize(z) * 1.0));
}

export const FAST_CANVAS_MARKER_THRESHOLD = 350;

/**
 * Switches dense unclustered marker sets to Leaflet's HTML5 Canvas renderer so
 * thousands of spread pins pan and zoom smoothly without flooding the DOM.
 */
export function shouldUseFastCanvasMarkers(singleMarkerCount: number): boolean {
  return singleMarkerCount > FAST_CANVAS_MARKER_THRESHOLD;
}

function addToGrid(
  grid: Map<number, Map<number, number[]>>,
  gx: number,
  gy: number,
  idx: number,
): void {
  let col = grid.get(gx);
  if (!col) {
    col = new Map<number, number[]>();
    grid.set(gx, col);
  }
  let bucket = col.get(gy);
  if (!bucket) {
    bucket = [];
    col.set(gy, bucket);
  }
  bucket.push(idx);
}

/**
 * Groups items whose projected screen coordinates fall within `radiusPx` of a cluster seed
 * using an O(N) spatial hash grid so 5,000+ points cluster in a few milliseconds.
 * If `pinnedId` is provided, that item is always kept unclustered as a standalone marker
 * so a selected pin remains directly visible.
 */
export function computeClusters<T extends GeoPointItem>(
  items: T[],
  project: (lat: number, lng: number) => ScreenPoint,
  radiusPx: number,
  pinnedId?: string | null,
): MapCluster<T>[] {
  if (items.length === 0) return [];

  const result: MapCluster<T>[] = [];
  const effectiveRadius = Math.max(0, radiusPx);

  // Fast O(N) spread path: skip projection and spatial grid completely when radiusPx === 0
  if (effectiveRadius === 0) {
    for (const item of items) {
      result.push({
        id: item.id,
        items: [item],
        lat: item.lat,
        lng: item.lng,
        isCluster: false,
      });
    }
    return result;
  }

  const candidates: Array<{ item: T; pt: ScreenPoint }> = [];
  for (const item of items) {
    if (pinnedId && item.id === pinnedId) {
      result.push({
        id: item.id,
        items: [item],
        lat: item.lat,
        lng: item.lng,
        isCluster: false,
      });
    } else {
      candidates.push({ item, pt: project(item.lat, item.lng) });
    }
  }

  const cellSize = Math.max(effectiveRadius, 1);
  const grid = new Map<number, Map<number, number[]>>();
  for (let i = 0; i < candidates.length; i += 1) {
    const pt = candidates[i].pt;
    addToGrid(grid, Math.floor(pt.x / cellSize), Math.floor(pt.y / cellSize), i);
  }

  const radiusSq = effectiveRadius * effectiveRadius;
  const visited = new Uint8Array(candidates.length);
  const groups: Array<Array<{ item: T; pt: ScreenPoint }>> = [];

  for (let i = 0; i < candidates.length; i += 1) {
    if (visited[i]) continue;
    visited[i] = 1;

    const seed = candidates[i];
    const group: Array<{ item: T; pt: ScreenPoint }> = [seed];
    let sumX = seed.pt.x;
    let sumY = seed.pt.y;

    const searchPad = effectiveRadius * 1.5;
    const minGx = Math.floor((seed.pt.x - searchPad) / cellSize);
    const maxGx = Math.floor((seed.pt.x + searchPad) / cellSize);
    const minGy = Math.floor((seed.pt.y - searchPad) / cellSize);
    const maxGy = Math.floor((seed.pt.y + searchPad) / cellSize);

    for (let gx = minGx; gx <= maxGx; gx += 1) {
      const col = grid.get(gx);
      if (!col) continue;
      for (let gy = minGy; gy <= maxGy; gy += 1) {
        const bucket = col.get(gy);
        if (!bucket) continue;
        for (let b = 0; b < bucket.length; b += 1) {
          const j = bucket[b];
          if (visited[j]) continue;
          const cx = sumX / group.length;
          const cy = sumY / group.length;
          const pt = candidates[j].pt;
          const dx = pt.x - cx;
          const dy = pt.y - cy;
          if (dx * dx + dy * dy <= radiusSq) {
            visited[j] = 1;
            group.push(candidates[j]);
            sumX += pt.x;
            sumY += pt.y;
          }
        }
      }
    }

    groups.push(group);
  }

  // Merge any singleton that would be clipped by an already-formed cluster badge rim
  const clusterGroups: Array<{
    members: Array<{ item: T; pt: ScreenPoint }>;
    cx: number;
    cy: number;
  }> = [];
  const singleGroups: Array<Array<{ item: T; pt: ScreenPoint }>> = [];

  for (const g of groups) {
    if (g.length > 1) {
      let sx = 0;
      let sy = 0;
      for (const m of g) {
        sx += m.pt.x;
        sy += m.pt.y;
      }
      clusterGroups.push({ members: g, cx: sx / g.length, cy: sy / g.length });
    } else {
      singleGroups.push(g);
    }
  }

  if (clusterGroups.length > 0 && singleGroups.length > 0) {
    const mergeRadiusSq = radiusSq * 1.15;
    const mergeCell = Math.max(effectiveRadius * 1.1, 1);
    const clusterGrid = new Map<number, Map<number, number[]>>();
    for (let c = 0; c < clusterGroups.length; c += 1) {
      const cg = clusterGroups[c];
      addToGrid(clusterGrid, Math.floor(cg.cx / mergeCell), Math.floor(cg.cy / mergeCell), c);
    }

    const remainingSingles: Array<Array<{ item: T; pt: ScreenPoint }>> = [];
    for (const s of singleGroups) {
      const sp = s[0].pt;
      const sgx = Math.floor(sp.x / mergeCell);
      const sgy = Math.floor(sp.y / mergeCell);
      let merged = false;

      for (let gx = sgx - 1; gx <= sgx + 1 && !merged; gx += 1) {
        const col = clusterGrid.get(gx);
        if (!col) continue;
        for (let gy = sgy - 1; gy <= sgy + 1 && !merged; gy += 1) {
          const bucket = col.get(gy);
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b += 1) {
            const cg = clusterGroups[bucket[b]];
            const dx = sp.x - cg.cx;
            const dy = sp.y - cg.cy;
            if (dx * dx + dy * dy <= mergeRadiusSq) {
              cg.members.push(s[0]);
              merged = true;
              break;
            }
          }
        }
      }

      if (!merged) remainingSingles.push(s);
    }

    groups.length = 0;
    for (const cg of clusterGroups) groups.push(cg.members);
    for (const sg of remainingSingles) groups.push(sg);
  }

  for (const group of groups) {
    if (group.length === 1) {
      result.push({
        id: group[0].item.id,
        items: [group[0].item],
        lat: group[0].item.lat,
        lng: group[0].item.lng,
        isCluster: false,
      });
    } else {
      let sumLat = 0;
      let sumLng = 0;
      const ids: string[] = [];
      for (const g of group) {
        sumLat += g.item.lat;
        sumLng += g.item.lng;
        ids.push(g.item.id);
      }
      ids.sort();
      result.push({
        id: `cluster:${ids.join(',')}`,
        items: group.map((g) => g.item),
        lat: sumLat / group.length,
        lng: sumLng / group.length,
        isCluster: true,
      });
    }
  }

  return result;
}
