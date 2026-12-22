import { MapLayer } from '../types/atlas';

/** Resolve a valid parent group ID within the same map, preventing dangling refs and cycles */
export function resolveValidParentId(
  layer: MapLayer,
  layerById: Map<string, MapLayer>,
): string | null {
  if (!layer.parentId) return null;
  if (layer.parentId === layer.id) return null;
  const parent = layerById.get(layer.parentId);
  if (!parent || !parent.isGroup || parent.mapId !== layer.mapId) return null;

  // Cycle check
  const seen = new Set<string>([layer.id]);
  let cursor: MapLayer | undefined = parent;
  while (cursor) {
    if (seen.has(cursor.id)) return null;
    seen.add(cursor.id);
    cursor = cursor.parentId ? layerById.get(cursor.parentId) : undefined;
  }
  return parent.id;
}

/** Return map layers with any dangling parentIds normalized to null */
export function normalizeMapLayers(layers: MapLayer[]): MapLayer[] {
  const byId = new Map(layers.map((l) => [l.id, l]));
  return layers.map((l) => {
    const validParent = resolveValidParentId(l, byId);
    return validParent === l.parentId ? l : { ...l, parentId: validParent };
  });
}

function compareByOrder(a: MapLayer, b: MapLayer): number {
  if (a.order !== b.order) return a.order - b.order;
  if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
  return a.id.localeCompare(b.id);
}

/** Return sorted siblings within the same map and parentId */
export function getSortedSiblings(
  layers: MapLayer[],
  mapId: string,
  parentId: string | null,
): MapLayer[] {
  const byId = new Map(layers.map((l) => [l.id, l]));
  return layers
    .filter((l) => l.mapId === mapId && resolveValidParentId(l, byId) === parentId)
    .sort(compareByOrder);
}

/** Check if candidateDescendantId is inside ancestorId */
export function isDescendantLayer(
  layers: MapLayer[],
  ancestorId: string,
  candidateDescendantId: string,
): boolean {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const seen = new Set<string>();
  let cursor = byId.get(candidateDescendantId);
  while (cursor?.parentId) {
    if (seen.has(cursor.id)) return false;
    seen.add(cursor.id);
    if (cursor.parentId === ancestorId) return true;
    cursor = byId.get(cursor.parentId);
  }
  return false;
}

/** Append a new layer at the end of its sibling group and expand its parent folder if collapsed */
export function addLayerWithOrder(layers: MapLayer[], created: MapLayer): MapLayer[] {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const safeParent = created.parentId
    ? (() => {
        const parent = byId.get(created.parentId);
        return parent && parent.isGroup && parent.mapId === created.mapId ? parent.id : null;
      })()
    : null;
  const siblings = getSortedSiblings(layers, created.mapId, safeParent);
  const nextOrder =
    siblings.length > 0 ? Math.max(...siblings.map((s) => s.order)) + 1 : 0;
  const now = created.updatedAt || new Date().toISOString();

  const updatedExisting = safeParent
    ? layers.map((l) =>
        l.id === safeParent && l.collapsed ? { ...l, collapsed: false, updatedAt: now } : l,
      )
    : layers;

  return [
    ...updatedExisting,
    { ...created, parentId: safeParent, order: nextOrder },
  ];
}

/** Reorder a layer up or down strictly among siblings sharing the same parentId */
export function reorderLayerWithinSiblings(
  layers: MapLayer[],
  layerId: string,
  direction: 'up' | 'down',
): MapLayer[] {
  const normalized = normalizeMapLayers(layers);
  const target = normalized.find((l) => l.id === layerId);
  if (!target) return layers;

  const siblings = getSortedSiblings(normalized, target.mapId, target.parentId);
  const idx = siblings.findIndex((l) => l.id === layerId);
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return layers;

  const reordered = [...siblings];
  [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];

  const orderById = new Map(reordered.map((l, i) => [l.id, i]));
  const now = new Date().toISOString();
  return normalized.map((l) => {
    const nextOrder = orderById.get(l.id);
    if (nextOrder === undefined) return l;
    return l.order === nextOrder ? l : { ...l, order: nextOrder, updatedAt: now };
  });
}

/**
 * Move a layer or folder to a new parent folder (or null for top level),
 * optionally inserting it right before `beforeLayerId`.
 */
export function moveLayerToParent(
  layers: MapLayer[],
  layerId: string,
  nextParentId: string | null,
  beforeLayerId?: string | null,
): MapLayer[] {
  const normalized = normalizeMapLayers(layers);
  const target = normalized.find((l) => l.id === layerId);
  if (!target) return layers;

  let resolvedParent: string | null = null;
  if (nextParentId) {
    if (nextParentId === layerId) return layers;
    const parent = normalized.find((l) => l.id === nextParentId);
    if (!parent || !parent.isGroup || parent.mapId !== target.mapId) return layers;
    if (isDescendantLayer(normalized, layerId, nextParentId)) return layers;
    resolvedParent = parent.id;
  }

  // Destination siblings excluding the moved layer itself
  const destSiblings = getSortedSiblings(normalized, target.mapId, resolvedParent).filter(
    (l) => l.id !== layerId,
  );

  let insertIndex = destSiblings.length;
  if (beforeLayerId && beforeLayerId !== layerId) {
    const beforeIdx = destSiblings.findIndex((l) => l.id === beforeLayerId);
    if (beforeIdx >= 0) insertIndex = beforeIdx;
  }

  destSiblings.splice(insertIndex, 0, { ...target, parentId: resolvedParent });

  const orderById = new Map<string, number>();
  destSiblings.forEach((l, i) => orderById.set(l.id, i));

  // Renumber source siblings if parent changed
  if (target.parentId !== resolvedParent) {
    const srcSiblings = getSortedSiblings(normalized, target.mapId, target.parentId).filter(
      (l) => l.id !== layerId,
    );
    srcSiblings.forEach((l, i) => orderById.set(l.id, i));
  }

  const now = new Date().toISOString();
  return normalized.map((l) => {
    if (l.id === layerId) {
      return {
        ...l,
        parentId: resolvedParent,
        order: orderById.get(l.id) ?? l.order,
        updatedAt: now,
      };
    }
    if (resolvedParent && l.id === resolvedParent && l.collapsed) {
      const nextOrder = orderById.get(l.id);
      return {
        ...l,
        collapsed: false,
        ...(nextOrder !== undefined ? { order: nextOrder } : {}),
        updatedAt: now,
      };
    }
    const nextOrder = orderById.get(l.id);
    if (nextOrder !== undefined && nextOrder !== l.order) {
      return { ...l, order: nextOrder, updatedAt: now };
    }
    return l;
  });
}

/** Delete a layer (and all nested descendants if it is a folder) and return removed IDs */
export function deleteLayerTree(
  layers: MapLayer[],
  layerId: string,
): { nextLayers: MapLayer[]; removedIds: Set<string> } {
  const removedIds = new Set<string>([layerId]);
  let expanded = true;
  while (expanded) {
    expanded = false;
    for (const l of layers) {
      if (l.parentId && removedIds.has(l.parentId) && !removedIds.has(l.id)) {
        removedIds.add(l.id);
        expanded = true;
      }
    }
  }
  return {
    nextLayers: layers.filter((l) => !removedIds.has(l.id)),
    removedIds,
  };
}

/** Flatten visible hierarchy into top-to-bottom rank map (0 = topmost) */
export function getLayerVisualRanks(layers: MapLayer[]): Map<string, number> {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const childrenByParent = new Map<string | null, MapLayer[]>();
  for (const l of layers) {
    const pid = resolveValidParentId(l, byId);
    const list = childrenByParent.get(pid) || [];
    list.push(l);
    childrenByParent.set(pid, list);
  }
  for (const list of childrenByParent.values()) {
    list.sort(compareByOrder);
  }

  const ranks = new Map<string, number>();
  let idx = 0;
  const visit = (parentId: string | null) => {
    const kids = childrenByParent.get(parentId) || [];
    for (const k of kids) {
      ranks.set(k.id, idx++);
      if (k.isGroup) visit(k.id);
    }
  };
  visit(null);
  return ranks;
}
