import {
  BackupFileV1,
  CategoryDefinition,
  LocationRecord,
  MapRecord,
  PhotoBlobRecord,
} from '../types/atlas';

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

export function exportMapToKml(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
): string {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const uniqueColors = Array.from(new Set(active.map((l) => l.color)));
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const styles = uniqueColors
    .map((hex) => {
      const styleId = `pin-${hex.replace('#', '').toLowerCase()}`;
      return `    <Style id="${styleId}">
      <IconStyle>
        <color>${hexToKmlColor(hex)}</color>
        <scale>1.1</scale>
      </IconStyle>
    </Style>`;
    })
    .join('\n');

  const placemarks = active
    .map((loc) => {
      const styleId = `pin-${loc.color.replace('#', '').toLowerCase()}`;
      const catName = categoryMap.get(loc.categoryId) || loc.categoryId;
      const descParts = [
        loc.notes,
        loc.village ? `Village: ${loc.village}` : '',
        loc.commune ? `Commune: ${loc.commune}` : '',
        loc.district ? `District: ${loc.district}` : '',
        loc.province ? `Province: ${loc.province}` : '',
        `Status: ${loc.status}`,
      ].filter(Boolean);

      return `    <Placemark>
      <name>${escapeXml(loc.name)}</name>
      <description>${escapeXml(descParts.join('\n'))}</description>
      <styleUrl>#${styleId}</styleUrl>
      <ExtendedData>
        <Data name="category"><value>${escapeXml(catName)}</value></Data>
        <Data name="color"><value>${escapeXml(loc.color)}</value></Data>
        <Data name="status"><value>${escapeXml(loc.status)}</value></Data>
        <Data name="coordinate_source"><value>${escapeXml(loc.coordinateSource)}</value></Data>
        <Data name="village"><value>${escapeXml(loc.village)}</value></Data>
        <Data name="commune"><value>${escapeXml(loc.commune)}</value></Data>
        <Data name="district"><value>${escapeXml(loc.district)}</value></Data>
        <Data name="province"><value>${escapeXml(loc.province)}</value></Data>
        <Data name="survey_date"><value>${escapeXml(loc.surveyDate)}</value></Data>
        <Data name="responsible_staff"><value>${escapeXml(loc.responsibleStaff)}</value></Data>
        <Data name="notes"><value>${escapeXml(loc.notes)}</value></Data>
      </ExtendedData>
      <Point>
        <coordinates>${loc.lng},${loc.lat},0</coordinates>
      </Point>
    </Placemark>`;
    })
    .join('\n');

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
): string {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const headers = [
    'id',
    'name',
    'latitude',
    'longitude',
    'coordinate_source',
    'accuracy_meters',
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
  ];

  const rows = active.map((loc) =>
    [
      loc.id,
      loc.name,
      loc.lat.toFixed(6),
      loc.lng.toFixed(6),
      loc.coordinateSource,
      loc.accuracyMeters ?? '',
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
    ]
      .map(csvCell)
      .join(','),
  );

  return `\uFEFF${[headers.join(','), ...rows].join('\r\n')}`;
}

export function exportMapToGeoJson(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
): string {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const collection = {
    type: 'FeatureCollection',
    name: map.name,
    features: active.map((loc) => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Number(loc.lng.toFixed(6)), Number(loc.lat.toFixed(6))],
      },
      properties: {
        id: loc.id,
        name: loc.name,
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
    })),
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
): Promise<string> {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const headers = [
    'id',
    'name',
    'latitude',
    'longitude',
    'coordinate_source',
    'accuracy_meters',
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
  ];
  const rows: string[] = [];
  const total = active.length;
  const chunkSize = 200;
  onProgress?.(0, total);
  for (let i = 0; i < total; i += chunkSize) {
    const slice = active.slice(i, i + chunkSize);
    for (const loc of slice) {
      rows.push(
        [
          loc.id,
          loc.name,
          loc.lat.toFixed(6),
          loc.lng.toFixed(6),
          loc.coordinateSource,
          loc.accuracyMeters ?? '',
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
): Promise<string> {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));
  const features: unknown[] = [];
  const total = active.length;
  const chunkSize = 200;
  onProgress?.(0, total);
  for (let i = 0; i < total; i += chunkSize) {
    const slice = active.slice(i, i + chunkSize);
    for (const loc of slice) {
      features.push({
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [loc.lng, loc.lat],
        },
        properties: {
          id: loc.id,
          name: loc.name,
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
  return JSON.stringify({ type: 'FeatureCollection', name: map.name, features }, null, 2);
}

/** Non-blocking chunked KML export with progress updates */
export async function exportMapToKmlAsync(
  map: MapRecord,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  onProgress?: (done: number, total: number) => void,
): Promise<string> {
  const active = locations.filter((l) => l.mapId === map.id && !l.deletedAt);
  const uniqueColors = Array.from(new Set(active.map((l) => l.color)));
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const styles = uniqueColors
    .map((hex) => {
      const styleId = `pin-${hex.replace('#', '').toLowerCase()}`;
      return `    <Style id="${styleId}">
      <IconStyle>
        <color>${hexToKmlColor(hex)}</color>
        <scale>1.1</scale>
      </IconStyle>
    </Style>`;
    })
    .join('\n');

  const placemarks: string[] = [];
  const total = active.length;
  const chunkSize = 200;
  onProgress?.(0, total);
  for (let i = 0; i < total; i += chunkSize) {
    const slice = active.slice(i, i + chunkSize);
    for (const loc of slice) {
      const styleId = `pin-${loc.color.replace('#', '').toLowerCase()}`;
      const catName = categoryMap.get(loc.categoryId) || loc.categoryId;
      const descParts = [
        loc.notes,
        loc.village ? `Village: ${loc.village}` : '',
        loc.commune ? `Commune: ${loc.commune}` : '',
        loc.district ? `District: ${loc.district}` : '',
        loc.province ? `Province: ${loc.province}` : '',
        `Status: ${loc.status}`,
      ].filter(Boolean);
      placemarks.push(`    <Placemark>
      <name>${escapeXml(loc.name)}</name>
      <description>${escapeXml(descParts.join('\n'))}</description>
      <styleUrl>#${styleId}</styleUrl>
      <ExtendedData>
        <Data name="category"><value>${escapeXml(catName)}</value></Data>
        <Data name="color"><value>${escapeXml(loc.color)}</value></Data>
        <Data name="status"><value>${escapeXml(loc.status)}</value></Data>
        <Data name="coordinate_source"><value>${escapeXml(loc.coordinateSource)}</value></Data>
        <Data name="village"><value>${escapeXml(loc.village)}</value></Data>
        <Data name="commune"><value>${escapeXml(loc.commune)}</value></Data>
        <Data name="district"><value>${escapeXml(loc.district)}</value></Data>
        <Data name="province"><value>${escapeXml(loc.province)}</value></Data>
        <Data name="survey_date"><value>${escapeXml(loc.surveyDate)}</value></Data>
        <Data name="responsible_staff"><value>${escapeXml(loc.responsibleStaff)}</value></Data>
        <Data name="notes"><value>${escapeXml(loc.notes)}</value></Data>
      </ExtendedData>
      <Point>
        <coordinates>${loc.lng},${loc.lat},0</coordinates>
      </Point>
    </Placemark>`);
    }
    onProgress?.(Math.min(i + slice.length, total), total);
    await yieldTick();
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2">
  <Document>
    <name>${escapeXml(map.name)}</name>
    <description>${escapeXml(map.description || map.projectTeam)}</description>
${styles}
${placemarks.join('\n')}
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
  return {
    valid: true,
    backup,
    summary: {
      maps: backup.maps.length,
      locations: backup.locations.length,
      photos: backup.photos.length,
      exportedAt: typeof backup.exportedAt === 'string' ? backup.exportedAt : 'Unknown date',
      scope: backup.scope === 'current_map' ? 'Single map' : 'All active maps',
    },
  };
}

/**
 * Generates non-destructive copy plan: assigns fresh IDs to maps, locations, and photos
 * while preserving original creation/survey dates and photo linkages.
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

  return {
    maps: restoredMaps,
    locations: restoredLocations,
    photos: restoredPhotos,
  };
}
