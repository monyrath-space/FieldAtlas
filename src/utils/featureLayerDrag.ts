export const FEATURE_LAYER_DRAG_TYPE = 'application/x-fieldatlas-feature';

export interface FeatureLayerDragPayload {
  locationIds: string[];
  vectorIds: string[];
  label?: string;
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((item): item is string => typeof item === 'string' && item.length > 0))];
}

/** Keep drag payloads small and defensive because DataTransfer is external input. */
export function serializeFeatureLayerDragPayload(payload: FeatureLayerDragPayload): string {
  return JSON.stringify({
    locationIds: uniqueStrings(payload.locationIds),
    vectorIds: uniqueStrings(payload.vectorIds),
    label: typeof payload.label === 'string' ? payload.label.slice(0, 160) : undefined,
  });
}

export function parseFeatureLayerDragPayload(value: string): FeatureLayerDragPayload | null {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    const locationIds = uniqueStrings(record.locationIds);
    const vectorIds = uniqueStrings(record.vectorIds);
    if (locationIds.length + vectorIds.length === 0) return null;
    return {
      locationIds,
      vectorIds,
      label: typeof record.label === 'string' ? record.label.slice(0, 160) : undefined,
    };
  } catch {
    return null;
  }
}
