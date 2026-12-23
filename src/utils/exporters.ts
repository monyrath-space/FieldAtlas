import {
  BackupFileV1,
  CategoryDefinition,
  CategoryIconKey,
  CustomFieldValues,
  LayerFormSchema,
  LocationRecord,
  MapLayer,
  MapRecord,
  PhotoBlobRecord,
  VectorFeature,
} from '../types/atlas';

export interface ExportLayerOptions {
  layers?: MapLayer[];
  featureLayerMap?: Record<string, string>;
  vectorFeatures?: VectorFeature[];
  featureIcons?: Record<string, CategoryIconKey>;
  featureCustomFields?: Record<string, CustomFieldValues>;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Converts #RRGGBB to KML ffBBGGRR format */
export function hexToKmlColor(hex: string): string {
  const clean = hex.replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return 'ffEB6325';
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `ff${b}${g}${r}`.toLowerCase();
}

function hexOpacityToKmlColor(hex: string, opacity = 1): string {
  const clean = hex.replace('#', '');
  const a = Math.max(0, Math.min(255, Math.round(Math.max(0, Math.min(1, opacity)) * 255)))
    .toString(16)
    .padStart(2, '0');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `${a}6e760f`;
  const r = clean.slice(0, 2);
  const g = clean.slice(2, 4);
  const b = clean.slice(4, 6);
  return `${a}${b}${g}${r}`.toLowerCase();
}

/** Resolves full folder path labels (e.g. "Group / Child") for every layer with cycle protection. */
export function buildLayerPathMap(layers: MapLayer[]): Map<string, string> {
  const byId = new Map(layers.map((l) => [l.id, l]));
  const paths = new Map<string, string>();

  const resolvePath = (layer: MapLayer): string => {
    const cached = paths.get(layer.id);
    if (cached !== undefined) return cached;
    const parts: string[] = [];
    const seen = new Set<string>();
    let cur: MapLayer | undefined = layer;
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      const name = cur.name.trim();
      if (name) parts.unshift(name);
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
      if (cur && cur.mapId !== layer.mapId) break;
    }
    const full = parts.join(' / ');
    paths.set(layer.id, full);
    return full;
  };

  for (const layer of layers) {
    resolvePath(layer);
  }
  return paths;
}

function getMapLayersSorted(layers: MapLayer[] | undefined, mapId: string): MapLayer[] {
  if (!layers || layers.length === 0) return [];
  return layers
    .filter((l) => l.mapId === mapId)
    .slice()
    .sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      if (a.createdAt !== b.createdAt) return a.createdAt.localeCompare(b.createdAt);
      return a.id.localeCompare(b.id);
    });
}

function collectCustomFieldKeys(
  active: LocationRecord[],
  featureCustomFields?: Record<string, CustomFieldValues>,
): string[] {
  if (!featureCustomFields) return [];
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const loc of active) {
    const cf = featureCustomFields[loc.id];
    if (!cf) continue;
    for (const k of Object.keys(cf)) {
      if (!seen.has(k)) {
        seen.add(k);
        keys.push(k);
      }
    }
  }
  return keys;
}

function formatCustomValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) return val.join(', ');
  return String(val);
}

function buildKmlPointPlacemark(
  loc: LocationRecord,
  catName: string,
  layerPath: string,
  iconKey?: CategoryIconKey,
  customFields?: CustomFieldValues,
): string {
  const styleId = `pin-${loc.color.replace('#', '').toLowerCase()}`;
  const descParts = [
    loc.notes,
    loc.village ? `Village: ${loc.village}` : '',
    loc.commune ? `Commune: ${loc.commune}` : '',
    loc.district ? `District: ${loc.district}` : '',
    loc.province ? `Province: ${loc.province}` : '',
    `Status: ${loc.status}`,
  ].filter(Boolean);

  const customData = customFields
    ? Object.entries(customFields)
        .filter(([, v]) => v !== null && v !== undefined && formatCustomValue(v) !== '')
        .map(
          ([k, v]) =>
            `        <Data name="${escapeXml(k)}"><value>${escapeXml(formatCustomValue(v))}</value></Data>`,
        )
        .join('\n')
    : '';

  return `    <Placemark>
      <name>${escapeXml(loc.name)}</name>
      <description>${escapeXml(descParts.join('\n'))}</description>
      <styleUrl>#${styleId}</styleUrl>
      <ExtendedData>
${layerPath ? `        <Data name="layer"><value>${escapeXml(layerPath)}</value></Data>\n` : ''}${iconKey ? `        <Data name="icon"><value>${escapeXml(iconKey)}</value></Data>\n` : ''}        <Data name="category"><value>${escapeXml(catName)}</value></Data>
        <Data name="color"><value>${escapeXml(loc.color)}</value></Data>
        <Data name="status"><value>${escapeXml(loc.status)}</value></Data>
        <Data name="coordinate_source"><value>${escapeXml(loc.coordinateSource)}</value></Data>
        <Data name="village"><value>${escapeXml(loc.village)}</value></Data>
        <Data name="commune"><value>${escapeXml(loc.commune)}</value></Data>
        <Data name="district"><value>${escapeXml(loc.district)}</value></Data>
        <Data name="province"><value>${escapeXml(loc.province)}</value></Data>
        <Data name="survey_date"><value>${escapeXml(loc.surveyDate)}</value></Data>
        <Data name="responsible_staff"><value>${escapeXml(loc.responsibleStaff)}</value></Data>
        <Data name="notes"><value>${escapeXml(loc.notes)}</value></Data>${customData ? `\n${customData}` : ''}
      </ExtendedData>
      <Point>
        <coordinates>${loc.lng},${loc.lat},0</coordinates>
      </Point>
    </Placemark>`;
}

function buildKmlVectorPlacemark(vec: VectorFeature, layerPath: string): string {
  const safeColor = (vec.color || '#0F766E').replace('#', '').toLowerCase();
  const styleId =
    vec.type === 'polygon'
      ? `poly-${safeColor}-${vec.id.replace(/[^a-z0-9]/gi, '').slice(-6)}`
      : `line-${safeColor}-${vec.id.replace(/[^a-z0-9]/gi, '').slice(-6)}`;
  const coords = vec.coordinates || [];
  if (coords.length < 2) return '';

  const customData = vec.customFields
    ? Object.entries(vec.customFields)
        .filter(([, v]) => v !== null && v !== undefined && formatCustomValue(v) !== '')
        .map(
          ([k, v]) =>
            `        <Data name="${escapeXml(k)}"><value>${escapeXml(formatCustomValue(v))}</value></Data>`,
        )
        .join('\n')
    : '';

  if (vec.type === 'polygon' && coords.length >= 3) {
    const ring = [...coords];
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push(first);
    }
    const coordStr = ring.map(([lat, lng]) => `${lng},${lat},0`).join(' ');
    return `    <Placemark>
      <name>${escapeXml(vec.name)}</name>
      <description>${escapeXml(vec.notes || '')}</description>
      <styleUrl>#${styleId}</styleUrl>
      <ExtendedData>
${layerPath ? `        <Data name="layer"><value>${escapeXml(layerPath)}</value></Data>\n` : ''}        <Data name="color"><value>${escapeXml(vec.color)}</value></Data>
        <Data name="notes"><value>${escapeXml(vec.notes || '')}</value></Data>${customData ? `\n${customData}` : ''}
      </ExtendedData>
      <Polygon>
        <outerBoundaryIs>
          <LinearRing>
            <coordinates>${coordStr}</coordinates>
          </LinearRing>
        </outerBoundaryIs>
      </Polygon>
    </Placemark>`;
  }

  const coordStr = coords.map(([lat, lng]) => `${lng},${lat},0`).join(' ');
  return `    <Placemark>
      <name>${escapeXml(vec.name)}</name>
      <description>${escapeXml(vec.notes || '')}</description>
      <styleUrl>#${styleId}</styleUrl>
      <ExtendedData>
${layerPath ? `        <Data name="layer"><value>${escapeXml(layerPath)}</value></Data>\n` : ''}        <Data name="color"><value>${escapeXml(vec.color)}</value></Data>
        <Data name="notes"><value>${escapeXml(vec.notes || '')}</value></Data>${customData ? `\n${customData}` : ''}
      </ExtendedData>
      <LineString>
        <coordinates>${coordStr}</coordinates>
      </LineString>
    </Placemark>`;
}

function buildKmlVectorStyles(vectors: VectorFeature[]): string[] {
  const styles: string[] = [];
  for (const vec of vectors) {
    const safeColor = (vec.color || '#0F766E').replace('#', '').toLowerCase();
    const suffix = vec.id.replace(/[^a-z0-9]/gi, '').slice(-6);
    if (vec.type === 'polygon') {
      styles.push(`    <Style id="poly-${safeColor}-${suffix}">
      <LineStyle>
        <color>${hexOpacityToKmlColor(vec.color || '#0F766E', vec.opacity ?? 1)}</color>
        <width>${Math.max(1, vec.strokeWidth || 2)}</width>
      </LineStyle>
      <PolyStyle>
        <color>${hexOpacityToKmlColor(vec.fillColor || vec.color || '#0F766E', vec.fillOpacity ?? 0.25)}</color>
        <fill>${(vec.fillOpacity ?? 0.25) > 0 ? 1 : 0}</fill>
      </PolyStyle>
    </Style>`);
    } else {
      styles.push(`    <Style id="line-${safeColor}-${suffix}">
      <LineStyle>
        <color>${hexOpacityToKmlColor(vec.color || '#0F766E', vec.opacity ?? 1)}</color>
        <width>${Math.max(1, vec.strokeWidth || 3)}</width>
      </LineStyle>
    </Style>`);
    }
  }
  return styles;
}

function renderKmlFoldersRecursive(options: {
  parentId: string | null;
  layers: MapLayer[];
  layerById: Map<string, MapLayer>;
  layerPathMap: Map<string, string>;
  pointsByLayer: Map<string, string[]>;
  vectorsByLayer: Map<string, string[]>;
  indent: string;
}): string[] {
  const { parentId, layers, layerById, layerPathMap, pointsByLayer, vectorsByLayer, indent } = options;
  const children = layers.filter((l) => {
    const validParent =
      l.parentId && l.parentId !== l.id && layerById.get(l.parentId)?.isGroup ? l.parentId : null;
    return validParent === parentId;
  });

  const blocks: string[] = [];
  for (const layer of children) {
    const nested = renderKmlFoldersRecursive({
      ...options,
      parentId: layer.id,
      indent: `${indent}  `,
    });
    const ptBlocks = pointsByLayer.get(layer.id) || [];
    const vecBlocks = vectorsByLayer.get(layer.id) || [];
    const vis = layer.visible === false ? 0 : 1;
    const inner = [...ptBlocks, ...vecBlocks, ...nested].join('\n');
    const safeName = escapeXml(layer.name || layerPathMap.get(layer.id) || 'Layer');
    blocks.push(
      `${indent}<Folder>\n${indent}  <name>${safeName}</name>\n${indent}  <visibility>${vis}</visibility>${inner ? `\n${inner}` : ''}\n${indent}</Folder>`,
    );
  }
  return blocks;
}

export function exportMapToKml(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  layerOptions?: ExportLayerOptions,
): string {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const mapVectors = (layerOptions?.vectorFeatures || []).filter((v) => v.mapId === map.id);
  const mapLayers = getMapLayersSorted(layerOptions?.layers, map.id);
  const layerById = new Map(mapLayers.map((l) => [l.id, l]));
  const layerPathMap = buildLayerPathMap(mapLayers);
  const flm = layerOptions?.featureLayerMap || {};
  const uniqueColors = Array.from(new Set(active.map((l) => l.color)));
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const styles = [
    ...uniqueColors.map((hex) => {
      const styleId = `pin-${hex.replace('#', '').toLowerCase()}`;
      return `    <Style id="${styleId}">
      <IconStyle>
        <color>${hexToKmlColor(hex)}</color>
        <scale>1.1</scale>
      </IconStyle>
    </Style>`;
    }),
    ...buildKmlVectorStyles(mapVectors),
  ].join('\n');

  if (mapLayers.length === 0) {
    const placemarks = [
      ...active.map((loc) =>
        buildKmlPointPlacemark(
          loc,
          categoryMap.get(loc.categoryId) || loc.categoryId,
          '',
          layerOptions?.featureIcons?.[loc.id],
          layerOptions?.featureCustomFields?.[loc.id],
        ),
      ),
      ...mapVectors.map((vec) => buildKmlVectorPlacemark(vec, '')).filter(Boolean),
    ].join('\n');

    return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(map.name)}</name>
    <description>${escapeXml(map.description || map.projectTeam)}</description>
${styles}
${placemarks}
  </Document>
</kml>`;
  }

  const pointsByLayer = new Map<string, string[]>();
  const unassignedPoints: string[] = [];
  for (const loc of active) {
    const lid = flm[loc.id];
    const hasLayer = Boolean(lid && layerById.has(lid));
    const layerPath = hasLayer ? layerPathMap.get(lid!) || '' : '';
    const pm = buildKmlPointPlacemark(
      loc,
      categoryMap.get(loc.categoryId) || loc.categoryId,
      layerPath,
      layerOptions?.featureIcons?.[loc.id],
      layerOptions?.featureCustomFields?.[loc.id],
    );
    if (hasLayer) {
      const list = pointsByLayer.get(lid!) || [];
      list.push(pm);
      pointsByLayer.set(lid!, list);
    } else {
      unassignedPoints.push(pm);
    }
  }

  const vectorsByLayer = new Map<string, string[]>();
  const unassignedVectors: string[] = [];
  for (const vec of mapVectors) {
    const lid = vec.layerId;
    const hasLayer = Boolean(lid && layerById.has(lid));
    const layerPath = hasLayer ? layerPathMap.get(lid!) || '' : '';
    const pm = buildKmlVectorPlacemark(vec, layerPath);
    if (!pm) continue;
    if (hasLayer) {
      const list = vectorsByLayer.get(lid!) || [];
      list.push(pm);
      vectorsByLayer.set(lid!, list);
    } else {
      unassignedVectors.push(pm);
    }
  }

  const folders = renderKmlFoldersRecursive({
    parentId: null,
    layers: mapLayers,
    layerById,
    layerPathMap,
    pointsByLayer,
    vectorsByLayer,
    indent: '    ',
  });
  if (unassignedPoints.length > 0 || unassignedVectors.length > 0) {
    const body = [...unassignedPoints, ...unassignedVectors].join('\n');
    folders.push(
      `    <Folder>\n      <name>Default map layer</name>\n      <visibility>1</visibility>\n${body}\n    </Folder>`,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(map.name)}</name>
    <description>${escapeXml(map.description || map.projectTeam)}</description>
${styles}
${folders.join('\n')}
  </Document>
</kml>`;
}

function csvCell(val: string | number | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** RFC 4180 CSV with UTF-8 BOM so Khmer Unicode renders properly in Excel */
export function exportMapToCsv(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  layerOptions?: ExportLayerOptions,
): string {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const mapLayers = getMapLayersSorted(layerOptions?.layers, map.id);
  const layerPathMap = buildLayerPathMap(mapLayers);
  const flm = layerOptions?.featureLayerMap || {};
  const customKeys = collectCustomFieldKeys(active, layerOptions?.featureCustomFields);

  const headers = [
    'id',
    'name',
    'latitude',
    'longitude',
    'coordinate_source',
    'accuracy_meters',
    'layer',
    'category',
    'color',
    'status',
    'village',
    'commune',
    'district',
    'province',
    'place_description',
    'survey_date',
    'responsible_staff',
    'notes',
    'photo_count',
    'created_at',
    'updated_at',
    ...customKeys,
  ];

  const rows = active.map((loc) => {
    const lid = flm[loc.id];
    const layerName = lid ? layerPathMap.get(lid) || '' : '';
    const cf = layerOptions?.featureCustomFields?.[loc.id];
    return [
      loc.id,
      loc.name,
      loc.lat.toFixed(6),
      loc.lng.toFixed(6),
      loc.coordinateSource,
      loc.accuracyMeters ?? '',
      layerName,
      categoryMap.get(loc.categoryId) || loc.categoryId,
      loc.color,
      loc.status,
      loc.village,
      loc.commune,
      loc.district,
      loc.province,
      loc.placeDescription,
      loc.surveyDate,
      loc.responsibleStaff,
      loc.notes,
      loc.photos.length,
      loc.createdAt,
      loc.updatedAt,
      ...customKeys.map((k) => formatCustomValue(cf?.[k])),
    ]
      .map(csvCell)
      .join(',');
  });

  return `\uFEFF${[headers.join(','), ...rows].join('\r\n')}`;
}

export function exportMapToGeoJson(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  layerOptions?: ExportLayerOptions,
): string {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const mapVectors = (layerOptions?.vectorFeatures || []).filter((v) => v.mapId === map.id);
  const mapLayers = getMapLayersSorted(layerOptions?.layers, map.id);
  const layerPathMap = buildLayerPathMap(mapLayers);
  const flm = layerOptions?.featureLayerMap || {};
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const pointFeatures = active.map((loc) => {
    const lid = flm[loc.id];
    const layerPath = lid ? layerPathMap.get(lid) || '' : '';
    const cf = layerOptions?.featureCustomFields?.[loc.id];
    const iconKey = layerOptions?.featureIcons?.[loc.id];
    return {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Number(loc.lng.toFixed(6)), Number(loc.lat.toFixed(6))],
      },
      properties: {
        ...(cf || {}),
        id: loc.id,
        name: loc.name,
        ...(layerPath ? { layer: layerPath } : {}),
        ...(iconKey ? { icon: iconKey } : {}),
        category: categoryMap.get(loc.categoryId) || loc.categoryId,
        color: loc.color,
        status: loc.status,
        coordinateSource: loc.coordinateSource,
        accuracyMeters: loc.accuracyMeters,
        village: loc.village,
        commune: loc.commune,
        district: loc.district,
        province: loc.province,
        placeDescription: loc.placeDescription,
        surveyDate: loc.surveyDate,
        responsibleStaff: loc.responsibleStaff,
        notes: loc.notes,
        photoCount: loc.photos.length,
        createdAt: loc.createdAt,
        updatedAt: loc.updatedAt,
      },
    };
  });

  const vectorFeaturesOut = mapVectors
    .filter((v) => Array.isArray(v.coordinates) && v.coordinates.length >= 2)
    .map((vec) => {
      const layerPath = vec.layerId ? layerPathMap.get(vec.layerId) || '' : '';
      if (vec.type === 'polygon' && vec.coordinates.length >= 3) {
        const ring = vec.coordinates.map(([lat, lng]) => [
          Number(lng.toFixed(6)),
          Number(lat.toFixed(6)),
        ]);
        const first = ring[0];
        const last = ring[ring.length - 1];
        if (first[0] !== last[0] || first[1] !== last[1]) {
          ring.push([first[0], first[1]]);
        }
        return {
          type: 'Feature',
          geometry: { type: 'Polygon', coordinates: [ring] },
          properties: {
            ...(vec.customFields || {}),
            id: vec.id,
            name: vec.name,
            ...(layerPath ? { layer: layerPath } : {}),
            color: vec.color,
            fillColor: vec.fillColor,
            strokeWidth: vec.strokeWidth,
            fillOpacity: vec.fillOpacity,
            opacity: vec.opacity,
            notes: vec.notes,
          },
        };
      }
      return {
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: vec.coordinates.map(([lat, lng]) => [
            Number(lng.toFixed(6)),
            Number(lat.toFixed(6)),
          ]),
        },
        properties: {
          ...(vec.customFields || {}),
          id: vec.id,
          name: vec.name,
          ...(layerPath ? { layer: layerPath } : {}),
          color: vec.color,
          strokeWidth: vec.strokeWidth,
          opacity: vec.opacity,
          notes: vec.notes,
        },
      };
    });

  const layerMeta = mapLayers
    .filter((l) => !l.isGroup)
    .map((l) => ({
      id: l.id,
      name: layerPathMap.get(l.id) || l.name,
      visible: l.visible !== false,
      color: l.color,
      icon: l.icon,
      order: l.order,
    }));
  const layerVisibility: Record<string, boolean> = {};
  for (const lm of layerMeta) {
    layerVisibility[lm.name] = lm.visible;
  }

  const collection: Record<string, unknown> = {
    type: 'FeatureCollection',
    name: map.name,
    ...(map.description ? { description: map.description } : {}),
    ...(layerMeta.length > 0 ? { layers: layerMeta, layerVisibility } : {}),
    features: [...pointFeatures, ...vectorFeaturesOut],
  };

  return JSON.stringify(collection, null, 2);
}

const yieldTick = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Non-blocking chunked CSV export with progress updates */
export async function exportMapToCsvAsync(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  onProgress?: (done: number, total: number) => void,
  layerOptions?: ExportLayerOptions,
): Promise<string> {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const mapLayers = getMapLayersSorted(layerOptions?.layers, map.id);
  const layerPathMap = buildLayerPathMap(mapLayers);
  const flm = layerOptions?.featureLayerMap || {};
  const customKeys = collectCustomFieldKeys(active, layerOptions?.featureCustomFields);

  const headers = [
    'id',
    'name',
    'latitude',
    'longitude',
    'coordinate_source',
    'accuracy_meters',
    'layer',
    'category',
    'color',
    'status',
    'village',
    'commune',
    'district',
    'province',
    'place_description',
    'survey_date',
    'responsible_staff',
    'notes',
    'photo_count',
    'created_at',
    'updated_at',
    ...customKeys,
  ];
  const rows: string[] = [];
  const total = active.length;
  const chunkSize = 200;
  onProgress?.(0, total);
  for (let i = 0; i < total; i += chunkSize) {
    const slice = active.slice(i, i + chunkSize);
    for (const loc of slice) {
      const lid = flm[loc.id];
      const layerName = lid ? layerPathMap.get(lid) || '' : '';
      const cf = layerOptions?.featureCustomFields?.[loc.id];
      rows.push(
        [
          loc.id,
          loc.name,
          loc.lat.toFixed(6),
          loc.lng.toFixed(6),
          loc.coordinateSource,
          loc.accuracyMeters ?? '',
          layerName,
          categoryMap.get(loc.categoryId) || loc.categoryId,
          loc.color,
          loc.status,
          loc.village,
          loc.commune,
          loc.district,
          loc.province,
          loc.placeDescription,
          loc.surveyDate,
          loc.responsibleStaff,
          loc.notes,
          loc.photos.length,
          loc.createdAt,
          loc.updatedAt,
          ...customKeys.map((k) => formatCustomValue(cf?.[k])),
        ]
          .map(csvCell)
          .join(','),
      );
    }
    onProgress?.(Math.min(i + slice.length, total), total);
    await yieldTick();
  }
  return `\uFEFF${[headers.join(','), ...rows].join('\r\n')}`;
}

/** Non-blocking chunked GeoJSON export with progress updates */
export async function exportMapToGeoJsonAsync(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  onProgress?: (done: number, total: number) => void,
  layerOptions?: ExportLayerOptions,
): Promise<string> {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const mapVectors = (layerOptions?.vectorFeatures || []).filter((v) => v.mapId === map.id);
  const mapLayers = getMapLayersSorted(layerOptions?.layers, map.id);
  const layerPathMap = buildLayerPathMap(mapLayers);
  const flm = layerOptions?.featureLayerMap || {};
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const features: unknown[] = [];
  const total = active.length;
  const chunkSize = 200;
  onProgress?.(0, total);
  for (let i = 0; i < total; i += chunkSize) {
    const slice = active.slice(i, i + chunkSize);
    for (const loc of slice) {
      const lid = flm[loc.id];
      const layerPath = lid ? layerPathMap.get(lid) || '' : '';
      const cf = layerOptions?.featureCustomFields?.[loc.id];
      const iconKey = layerOptions?.featureIcons?.[loc.id];
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [loc.lng, loc.lat],
        },
        properties: {
          ...(cf || {}),
          id: loc.id,
          name: loc.name,
          ...(layerPath ? { layer: layerPath } : {}),
          ...(iconKey ? { icon: iconKey } : {}),
          category: categoryMap.get(loc.categoryId) || loc.categoryId,
          color: loc.color,
          status: loc.status,
          coordinate_source: loc.coordinateSource,
          accuracy_meters: loc.accuracyMeters,
          village: loc.village,
          commune: loc.commune,
          district: loc.district,
          province: loc.province,
          place_description: loc.placeDescription,
          survey_date: loc.surveyDate,
          responsible_staff: loc.responsibleStaff,
          notes: loc.notes,
          photo_count: loc.photos.length,
          created_at: loc.createdAt,
          updated_at: loc.updatedAt,
        },
      });
    }
    onProgress?.(Math.min(i + slice.length, total), total);
    await yieldTick();
  }

  for (const vec of mapVectors) {
    if (!Array.isArray(vec.coordinates) || vec.coordinates.length < 2) continue;
    const layerPath = vec.layerId ? layerPathMap.get(vec.layerId) || '' : '';
    if (vec.type === 'polygon' && vec.coordinates.length >= 3) {
      const ring = vec.coordinates.map(([lat, lng]) => [lng, lat]);
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] !== last[0] || first[1] !== last[1]) ring.push([first[0], first[1]]);
      features.push({
        type: 'Feature',
        geometry: { type: 'Polygon', coordinates: [ring] },
        properties: {
          ...(vec.customFields || {}),
          id: vec.id,
          name: vec.name,
          ...(layerPath ? { layer: layerPath } : {}),
          color: vec.color,
          fillColor: vec.fillColor,
          strokeWidth: vec.strokeWidth,
          fillOpacity: vec.fillOpacity,
          opacity: vec.opacity,
          notes: vec.notes,
        },
      });
    } else {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'LineString',
          coordinates: vec.coordinates.map(([lat, lng]) => [lng, lat]),
        },
        properties: {
          ...(vec.customFields || {}),
          id: vec.id,
          name: vec.name,
          ...(layerPath ? { layer: layerPath } : {}),
          color: vec.color,
          strokeWidth: vec.strokeWidth,
          opacity: vec.opacity,
          notes: vec.notes,
        },
      });
    }
  }

  const layerMeta = mapLayers
    .filter((l) => !l.isGroup)
    .map((l) => ({
      id: l.id,
      name: layerPathMap.get(l.id) || l.name,
      visible: l.visible !== false,
      color: l.color,
      icon: l.icon,
      order: l.order,
    }));
  const layerVisibility: Record<string, boolean> = {};
  for (const lm of layerMeta) {
    layerVisibility[lm.name] = lm.visible;
  }

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      name: map.name,
      ...(map.description ? { description: map.description } : {}),
      ...(layerMeta.length > 0 ? { layers: layerMeta, layerVisibility } : {}),
      features,
    },
    null,
    2,
  );
}

/** Non-blocking chunked KML export with progress updates */
export async function exportMapToKmlAsync(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  onProgress?: (done: number, total: number) => void,
  layerOptions?: ExportLayerOptions,
): Promise<string> {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const mapVectors = (layerOptions?.vectorFeatures || []).filter((v) => v.mapId === map.id);
  const mapLayers = getMapLayersSorted(layerOptions?.layers, map.id);
  const layerById = new Map(mapLayers.map((l) => [l.id, l]));
  const layerPathMap = buildLayerPathMap(mapLayers);
  const flm = layerOptions?.featureLayerMap || {};
  const uniqueColors = Array.from(new Set(active.map((l) => l.color)));
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const styles = [
    ...uniqueColors.map((hex) => {
      const styleId = `pin-${hex.replace('#', '').toLowerCase()}`;
      return `    <Style id="${styleId}">
      <IconStyle>
        <color>${hexToKmlColor(hex)}</color>
        <scale>1.1</scale>
      </IconStyle>
    </Style>`;
    }),
    ...buildKmlVectorStyles(mapVectors),
  ].join('\n');

  const pointsByLayer = new Map<string, string[]>();
  const unassignedPoints: string[] = [];
  const total = active.length;
  const chunkSize = 200;
  onProgress?.(0, total);
  for (let i = 0; i < total; i += chunkSize) {
    const slice = active.slice(i, i + chunkSize);
    for (const loc of slice) {
      const lid = flm[loc.id];
      const hasLayer = mapLayers.length > 0 && Boolean(lid && layerById.has(lid));
      const layerPath = hasLayer ? layerPathMap.get(lid!) || '' : '';
      const pm = buildKmlPointPlacemark(
        loc,
        categoryMap.get(loc.categoryId) || loc.categoryId,
        layerPath,
        layerOptions?.featureIcons?.[loc.id],
        layerOptions?.featureCustomFields?.[loc.id],
      );
      if (hasLayer) {
        const list = pointsByLayer.get(lid!) || [];
        list.push(pm);
        pointsByLayer.set(lid!, list);
      } else {
        unassignedPoints.push(pm);
      }
    }
    onProgress?.(Math.min(i + slice.length, total), total);
    await yieldTick();
  }

  const vectorsByLayer = new Map<string, string[]>();
  const unassignedVectors: string[] = [];
  for (const vec of mapVectors) {
    const lid = vec.layerId;
    const hasLayer = mapLayers.length > 0 && Boolean(lid && layerById.has(lid));
    const layerPath = hasLayer ? layerPathMap.get(lid!) || '' : '';
    const pm = buildKmlVectorPlacemark(vec, layerPath);
    if (!pm) continue;
    if (hasLayer) {
      const list = vectorsByLayer.get(lid!) || [];
      list.push(pm);
      vectorsByLayer.set(lid!, list);
    } else {
      unassignedVectors.push(pm);
    }
  }

  if (mapLayers.length === 0) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(map.name)}</name>
    <description>${escapeXml(map.description || map.projectTeam)}</description>
${styles}
${[...unassignedPoints, ...unassignedVectors].join('\n')}
  </Document>
</kml>`;
  }

  const folders = renderKmlFoldersRecursive({
    parentId: null,
    layers: mapLayers,
    layerById,
    layerPathMap,
    pointsByLayer,
    vectorsByLayer,
    indent: '    ',
  });
  if (unassignedPoints.length > 0 || unassignedVectors.length > 0) {
    const body = [...unassignedPoints, ...unassignedVectors].join('\n');
    folders.push(
      `    <Folder>\n      <name>Default map layer</name>\n      <visibility>1</visibility>\n${body}\n    </Folder>`,
    );
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(map.name)}</name>
    <description>${escapeXml(map.description || map.projectTeam)}</description>
${styles}
${folders.join('\n')}
  </Document>
</kml>`;
}

export function buildTimestampedBackupFilename(prefix = 'fieldatlas-backup', now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${prefix}-${stamp}.json`;
}

export function slugifyFilename(name: string): string {
  const slug = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return slug || 'fieldatlas-map';
}

export function buildBackupPayload(options: {
  scope: 'current_map' | 'all_active_maps';
  sourceWorkspace: string;
  categories: CategoryDefinition[];
  maps: MapRecord[];
  locations: LocationRecord[];
  photoBlobs: PhotoBlobRecord[];
}): BackupFileV1 {
  const { scope, sourceWorkspace, categories, maps, locations, photoBlobs } = options;
  const activeMaps = maps.filter((m) => !m.deletedAt);
  const mapIds = new Set(activeMaps.map((m) => m.id));
  const activeLocations = locations.filter((l) => !l.deletedAt && mapIds.has(l.mapId));
  const locationIdSet = new Set(activeLocations.map((l) => l.id));

  const includedPhotos = photoBlobs
    .filter((p) => locationIdSet.has(p.locationId))
    .map((p) => ({
      id: p.id,
      originalLocationId: p.locationId,
      originalMapId: p.mapId,
      dataUrl: p.dataUrl,
      contentType: p.contentType,
      sizeBytes: p.sizeBytes,
      caption: p.caption,
      createdAt: p.createdAt,
    }));

  return {
    schemaVersion: 'fieldatlas-backup-v1',
    exportedAt: new Date().toISOString(),
    scope,
    sourceWorkspace,
    counts: {
      maps: activeMaps.length,
      locations: activeLocations.length,
      photos: includedPhotos.length,
    },
    categories,
    maps: activeMaps,
    locations: activeLocations,
    photos: includedPhotos,
  };
}

export interface BackupValidationResult {
  valid: boolean;
  error?: string;
  backup?: BackupFileV1;
  summary?: {
    maps: number;
    locations: number;
    photos: number;
    layers: number;
    exportedAt: string;
    scope: string;
  };
}

export function validateBackupJson(rawJson: string): BackupValidationResult {
  if (!rawJson.trim()) {
    return { valid: false, error: 'Backup file is empty.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { valid: false, error: 'Malformed JSON file. Could not parse backup contents.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'Invalid backup structure: expected a JSON object.' };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 'fieldatlas-backup-v1') {
    return {
      valid: false,
      error: `Unsupported or missing schemaVersion (found "${String(obj.schemaVersion ?? 'none')}"). Expected "fieldatlas-backup-v1".`,
    };
  }

  if (!Array.isArray(obj.maps) || !Array.isArray(obj.locations) || !Array.isArray(obj.photos)) {
    return {
      valid: false,
      error: 'Invalid backup structure: maps, locations, and photos arrays are required.',
    };
  }

  for (let i = 0; i < obj.maps.length; i += 1) {
    const m = obj.maps[i] as Record<string, unknown>;
    if (!m || typeof m.id !== 'string' || typeof m.name !== 'string') {
      return { valid: false, error: `Invalid map entry at index ${i}.` };
    }
  }

  for (let i = 0; i < obj.locations.length; i += 1) {
    const l = obj.locations[i] as Record<string, unknown>;
    if (
      !l ||
      typeof l.id !== 'string' ||
      typeof l.mapId !== 'string' ||
      typeof l.name !== 'string' ||
      typeof l.lat !== 'number' ||
      typeof l.lng !== 'number' ||
      !Number.isFinite(l.lat) ||
      !Number.isFinite(l.lng) ||
      l.lat < -90 ||
      l.lat > 90 ||
      l.lng < -180 ||
      l.lng > 180
    ) {
      return { valid: false, error: `Invalid location record or coordinates at index ${i}.` };
    }
  }

  for (let i = 0; i < obj.photos.length; i += 1) {
    const p = obj.photos[i] as Record<string, unknown>;
    if (
      !p ||
      typeof p.id !== 'string' ||
      typeof p.originalLocationId !== 'string' ||
      typeof p.dataUrl !== 'string' ||
      !p.dataUrl.startsWith('data:image/')
    ) {
      return { valid: false, error: `Invalid photo attachment entry at index ${i}.` };
    }
  }

  const backup = obj as unknown as BackupFileV1;
  const layerCount = Array.isArray(backup.extensions?.layers)
    ? backup.extensions!.layers.filter((l) => l && !l.isGroup).length
    : 0;
  return {
    valid: true,
    backup,
    summary: {
      maps: backup.maps.length,
      locations: backup.locations.length,
      photos: backup.photos.length,
      layers: layerCount,
      exportedAt: typeof backup.exportedAt === 'string' ? backup.exportedAt : 'Unknown date',
      scope: backup.scope === 'current_map' ? 'Single map' : 'All active maps',
    },
  };
}

/**
 * Generates non-destructive copy plan: assigns fresh IDs to maps, locations, photos,
 * AND remaps all extensions (layers, nested folders, featureLayerMap, featureCustomFields,
 * featureIcons, vectorFeatures, and formSchemas) so every layer and link stays intact.
 */
export function prepareNonDestructiveRestore(
  backup: BackupFileV1,
  ownerId: string,
  editorLabel: string,
  idFactory: () => string,
): {
  maps: MapRecord[];
  locations: LocationRecord[];
  photos: PhotoBlobRecord[];
  extensions?: {
    layers: MapLayer[];
    featureLayerMap: Record<string, string>;
    featureCustomFields: Record<string, CustomFieldValues>;
    featureIcons: Record<string, CategoryIconKey>;
    formSchemas: LayerFormSchema[];
    formTemplates: NonNullable<BackupFileV1['extensions']>['formTemplates'];
    vectorFeatures: VectorFeature[];
  };
} {
  const nowIso = new Date().toISOString();
  const mapIdMap = new Map<string, string>();
  const locationIdMap = new Map<string, string>();
  const photoIdMap = new Map<string, string>();

  const restoredMaps: MapRecord[] = backup.maps.map((m) => {
    const newId = `map-${idFactory()}`;
    mapIdMap.set(m.id, newId);
    return {
      ...m,
      id: newId,
      ownerId,
      name: `${m.name} (Restored)`,
      deletedAt: null,
      createdAt: m.createdAt || nowIso,
      updatedAt: nowIso,
      version: 1,
    };
  });

  backup.photos.forEach((p) => {
    photoIdMap.set(p.id, `photo-${idFactory()}`);
  });

  const restoredLocations: LocationRecord[] = backup.locations
    .filter((l) => mapIdMap.has(l.mapId))
    .map((l) => {
      const newLocId = `loc-${idFactory()}`;
      locationIdMap.set(l.id, newLocId);
      const newMapId = mapIdMap.get(l.mapId)!;

      const remappedPhotos = Array.isArray(l.photos)
        ? l.photos.slice(0, 3).map((pm) => ({
            ...pm,
            id: photoIdMap.get(pm.id) || pm.id,
          }))
        : [];

      return {
        ...l,
        id: newLocId,
        mapId: newMapId,
        ownerId,
        photos: remappedPhotos,
        createdAt: l.createdAt || nowIso,
        updatedAt: nowIso,
        createdBy: l.createdBy || editorLabel,
        updatedBy: editorLabel,
        deletedAt: null,
        deletedWithMapId: null,
        version: 1,
      };
    });

  const restoredPhotos: PhotoBlobRecord[] = backup.photos
    .filter((p) => locationIdMap.has(p.originalLocationId) && mapIdMap.has(p.originalMapId))
    .map((p) => ({
      id: photoIdMap.get(p.id)!,
      ownerId,
      mapId: mapIdMap.get(p.originalMapId)!,
      locationId: locationIdMap.get(p.originalLocationId)!,
      dataUrl: p.dataUrl,
      contentType: p.contentType || 'image/jpeg',
      sizeBytes: p.sizeBytes || p.dataUrl.length,
      caption: p.caption || '',
      createdAt: p.createdAt || nowIso,
    }));

  if (!backup.extensions) {
    return {
      maps: restoredMaps,
      locations: restoredLocations,
      photos: restoredPhotos,
    };
  }

  const singleRestoredMapId = restoredMaps.length === 1 ? restoredMaps[0].id : undefined;
  const resolveTargetMapId = (oldMapId: string | undefined): string | undefined => {
    if (oldMapId && mapIdMap.has(oldMapId)) return mapIdMap.get(oldMapId)!;
    return singleRestoredMapId;
  };

  const layerIdMap = new Map<string, string>();
  const sourceLayers = Array.isArray(backup.extensions.layers) ? backup.extensions.layers : [];
  const eligibleLayers = sourceLayers.filter((ly) => Boolean(ly && resolveTargetMapId(ly.mapId)));
  for (const ly of eligibleLayers) {
    layerIdMap.set(ly.id, `lay-${idFactory()}`);
  }
  const remappedLayers: MapLayer[] = eligibleLayers.map((ly) => ({
    ...ly,
    id: layerIdMap.get(ly.id)!,
    mapId: resolveTargetMapId(ly.mapId)!,
    parentId: ly.parentId ? layerIdMap.get(ly.parentId) ?? null : null,
    updatedAt: ly.updatedAt || nowIso,
  }));

  const featureLayerMap: Record<string, string> = {};
  for (const [oldLocId, oldLayerId] of Object.entries(backup.extensions.featureLayerMap || {})) {
    const newLocId = locationIdMap.get(oldLocId);
    const newLayerId = layerIdMap.get(oldLayerId);
    if (newLocId && newLayerId) {
      featureLayerMap[newLocId] = newLayerId;
    }
  }

  const featureCustomFields: Record<string, CustomFieldValues> = {};
  for (const [oldLocId, vals] of Object.entries(backup.extensions.featureCustomFields || {})) {
    const newLocId = locationIdMap.get(oldLocId);
    if (newLocId && vals && typeof vals === 'object') {
      featureCustomFields[newLocId] = vals;
    }
  }

  const featureIcons: Record<string, CategoryIconKey> = {};
  for (const [oldLocId, icon] of Object.entries(backup.extensions.featureIcons || {})) {
    const newLocId = locationIdMap.get(oldLocId);
    if (newLocId && icon) {
      featureIcons[newLocId] = icon;
    }
  }

  const remappedVectors: VectorFeature[] = (
    Array.isArray(backup.extensions.vectorFeatures) ? backup.extensions.vectorFeatures : []
  )
    .filter((v) => Boolean(v && resolveTargetMapId(v.mapId)))
    .map((v) => ({
      ...v,
      id: `vec-${idFactory()}`,
      mapId: resolveTargetMapId(v.mapId)!,
      layerId: v.layerId ? layerIdMap.get(v.layerId) ?? null : null,
      updatedAt: v.updatedAt || nowIso,
    }));

  const remappedSchemas: LayerFormSchema[] = (
    Array.isArray(backup.extensions.formSchemas) ? backup.extensions.formSchemas : []
  )
    .filter((s) => Boolean(s && resolveTargetMapId(s.mapId)))
    .map((s) => ({
      ...s,
      id: `sch-${idFactory()}`,
      mapId: resolveTargetMapId(s.mapId)!,
      layerId: s.layerId ? layerIdMap.get(s.layerId) ?? null : null,
      updatedAt: s.updatedAt || nowIso,
    }));

  return {
    maps: restoredMaps,
    locations: restoredLocations,
    photos: restoredPhotos,
    extensions: {
      layers: remappedLayers,
      featureLayerMap,
      featureCustomFields,
      featureIcons,
      formSchemas: remappedSchemas,
      formTemplates: Array.isArray(backup.extensions.formTemplates)
        ? backup.extensions.formTemplates
        : [],
      vectorFeatures: remappedVectors,
    },
  };
}
