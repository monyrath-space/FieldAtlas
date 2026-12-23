import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CATEGORIES,
  DEFAULT_LAYER_STYLE,
  LocationRecord,
  MapLayer,
  MapRecord,
  VectorFeature,
} from '../types/atlas';
import {
  buildBackupPayload,
  buildLayerPathMap,
  exportMapToCsv,
  exportMapToGeoJson,
  exportMapToKml,
  exportMapToKmlAsync,
  prepareNonDestructiveRestore,
  validateBackupJson,
} from './exporters';
import { parseImportInput } from './geoParsers';
import { buildMappedImportPreview, detectColumnMapping, parseTabularText } from './smartImport';
import { resolveOrCreateLayerHierarchy } from './layerOps';

const NOW = '2026-03-01T08:00:00.000Z';

const testMap: MapRecord = {
  id: 'map-src',
  ownerId: 'u1',
  name: 'HP Mapping Updated in 2026',
  description: '7-layer round-trip test project',
  projectTeam: 'General',
  defaultCategoryId: DEFAULT_CATEGORIES[0].id,
  createdAt: NOW,
  updatedAt: NOW,
  deletedAt: null,
  version: 1,
};

const groupFolder: MapLayer = {
  id: 'grp-aochp',
  mapId: 'map-src',
  name: 'Archive',
  parentId: null,
  isGroup: true,
  collapsed: false,
  visible: true,
  locked: false,
  order: 0,
  color: '#475569',
  icon: 'map-pin',
  style: { ...DEFAULT_LAYER_STYLE },
  createdAt: NOW,
  updatedAt: NOW,
};

const leafLayerSpecs = [
  { id: 'l1', name: 'AOCHP13-19', parentId: null, visible: true, color: '#7C3AED', icon: 'droplet' as const },
  { id: 'l2', name: 'AOCHP 20', parentId: null, visible: false, color: '#0F766E', icon: 'star' as const },
  { id: 'l3', name: 'AOCHP21-22', parentId: null, visible: true, color: '#2563EB', icon: 'flag' as const },
  { id: 'l4', name: 'AOCHP23', parentId: 'grp-aochp', visible: true, color: '#DC2626', icon: 'home' as const },
  { id: 'l5', name: 'AOCHP24', parentId: 'grp-aochp', visible: true, color: '#EA580C', icon: 'circle' as const },
  { id: 'l6', name: 'AOCHP24-25', parentId: null, visible: true, color: '#16A34A', icon: 'check-circle' as const },
  { id: 'l7', name: 'Empty Planned Layer', parentId: null, visible: true, color: '#D97706', icon: 'bookmark' as const },
];

const layers: MapLayer[] = [
  groupFolder,
  ...leafLayerSpecs.map((spec, idx) => ({
    id: spec.id,
    mapId: 'map-src',
    name: spec.name,
    parentId: spec.parentId,
    isGroup: false,
    visible: spec.visible,
    locked: false,
    order: idx + 1,
    color: spec.color,
    icon: spec.icon,
    style: { ...DEFAULT_LAYER_STYLE, color: spec.color, icon: spec.icon },
    createdAt: NOW,
    updatedAt: NOW,
  })),
];

const makeLoc = (id: string, name: string, lat: number, lng: number, color: string): LocationRecord => ({
  id,
  mapId: 'map-src',
  ownerId: 'u1',
  name,
  categoryId: DEFAULT_CATEGORIES[0].id,
  color,
  lat,
  lng,
  coordinateSource: 'gps',
  accuracyMeters: 5,
  verifiedAt: null,
  village: 'Sam Ang',
  commune: 'Sam Ang',
  district: 'Thala Barivat',
  province: 'Stung Treng',
  placeDescription: '',
  status: 'Verified',
  notes: 'Field record',
  surveyDate: '2026-03-01',
  responsibleStaff: 'Surveyor',
  photos: [],
  createdAt: NOW,
  updatedAt: NOW,
  createdBy: 'u1',
  updatedBy: 'u1',
  deletedAt: null,
  deletedWithMapId: null,
  version: 1,
});

const locations: LocationRecord[] = [
  makeLoc('p1', 'Pump 1', 13.70, 105.64, '#7C3AED'),
  makeLoc('p2', 'Pump 2', 13.71, 105.65, '#0F766E'),
  makeLoc('p3', 'Pump 3', 13.72, 105.66, '#2563EB'),
  makeLoc('p4', 'Pump 4', 13.73, 105.67, '#DC2626'),
  makeLoc('p5', 'Pump 5', 13.74, 105.68, '#EA580C'),
  makeLoc('p6', 'Pump 6', 13.75, 105.69, '#16A34A'),
];

const featureLayerMap: Record<string, string> = {
  p1: 'l1',
  p2: 'l2',
  p3: 'l3',
  p4: 'l4',
  p5: 'l5',
  p6: 'l6',
};

const featureIcons = {
  p1: 'droplet' as const,
  p2: 'star' as const,
};

const featureCustomFields = {
  p1: { depth_m: 32, village_code: 'KH-01' },
  p4: { donor: 'WAP' },
};

const vectorFeatures: VectorFeature[] = [
  {
    id: 'v1',
    mapId: 'map-src',
    layerId: 'l3',
    type: 'line',
    name: 'Supply Pipe',
    notes: 'Main line',
    coordinates: [
      [13.72, 105.66],
      [13.725, 105.665],
    ],
    color: '#2563EB',
    fillColor: '#2563EB',
    strokeWidth: 3,
    strokeDash: 'solid',
    fillOpacity: 0,
    opacity: 1,
    customFields: { diameter_mm: 50 },
    createdAt: NOW,
    updatedAt: NOW,
    createdBy: 'u1',
    updatedBy: 'u1',
  },
];

const expectedLeafPaths = [
  'Archive / AOCHP23',
  'Archive / AOCHP24',
  'AOCHP13-19',
  'AOCHP 20',
  'AOCHP21-22',
  'AOCHP24-25',
  'Empty Planned Layer',
].sort();

test('KML export and import round-trips all 7 layers including nested folder, hidden layer, empty layer, icons, and vectors', async () => {
  const kmlSync = exportMapToKml(testMap, locations, DEFAULT_CATEGORIES, {
    layers,
    featureLayerMap,
    vectorFeatures,
    featureIcons,
    featureCustomFields,
  });
  const kmlAsync = await exportMapToKmlAsync(testMap, locations, DEFAULT_CATEGORIES, undefined, {
    layers,
    featureLayerMap,
    vectorFeatures,
    featureIcons,
    featureCustomFields,
  });
  assert.equal(kmlSync, kmlAsync);

  const parsed = parseImportInput({
    rawText: kmlSync,
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
    includeKmlVectors: true,
  });

  assert.equal(parsed.detectedFormat, 'kml');
  assert.equal(parsed.documentName, testMap.name);
  assert.deepEqual([...(parsed.layerNames || [])].sort(), expectedLeafPaths);
  assert.equal(parsed.layerVisibility?.['AOCHP 20'], false);
  assert.equal(parsed.layerVisibility?.['AOCHP13-19'], true);
  assert.equal(parsed.points.length, 6);
  assert.equal(parsed.vectors?.length, 1);
  assert.equal(parsed.vectors?.[0].layerName, 'AOCHP21-22');

  const p1 = parsed.points.find((p) => p.name === 'Pump 1')!;
  assert.equal(p1.layerName, 'AOCHP13-19');
  assert.equal(p1.iconKey, 'droplet');
  assert.equal(p1.customFields?.depth_m, '32');

  const p4 = parsed.points.find((p) => p.name === 'Pump 4')!;
  assert.equal(p4.layerName, 'Archive / AOCHP23');

  let seq = 0;
  const hierarchy = resolveOrCreateLayerHierarchy({
    mapId: 'map-new',
    existingLayers: [],
    layerNames: parsed.layerNames || [],
    layerVisibility: parsed.layerVisibility,
    idFactory: () => `new-${++seq}`,
    nowIso: NOW,
  });
  const rebuiltLeaves = hierarchy.createdLayers.filter((l) => !l.isGroup);
  const rebuiltGroups = hierarchy.createdLayers.filter((l) => l.isGroup);
  assert.equal(rebuiltLeaves.length, 7);
  assert.equal(rebuiltGroups.length, 1);
  assert.equal(rebuiltGroups[0].name, 'Archive');
  const paths = buildLayerPathMap(hierarchy.createdLayers);
  assert.deepEqual(rebuiltLeaves.map((l) => paths.get(l.id)).sort(), expectedLeafPaths);
});

test('GeoJSON export and import round-trips all 7 layers including empty layer, visibility, vectors, and custom fields', () => {
  const gj = exportMapToGeoJson(testMap, locations, DEFAULT_CATEGORIES, {
    layers,
    featureLayerMap,
    vectorFeatures,
    featureIcons,
    featureCustomFields,
  });
  const parsed = parseImportInput({
    rawText: gj,
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
    includeKmlVectors: true,
  });

  assert.equal(parsed.detectedFormat, 'geojson');
  assert.equal(parsed.documentName, testMap.name);
  assert.deepEqual([...(parsed.layerNames || [])].sort(), expectedLeafPaths);
  assert.equal(parsed.layerVisibility?.['AOCHP 20'], false);
  assert.equal(parsed.points.length, 6);
  assert.equal(parsed.vectors?.length, 1);
  assert.equal(parsed.vectors?.[0].layerName, 'AOCHP21-22');

  const p4 = parsed.points.find((p) => p.name === 'Pump 4')!;
  assert.equal(p4.layerName, 'Archive / AOCHP23');
  assert.equal(p4.customFields?.donor, 'WAP');
});

test('CSV export and import recognizes all populated layers in both geoParsers and smartImport', () => {
  const csv = exportMapToCsv(testMap, locations, DEFAULT_CATEGORIES, {
    layers,
    featureLayerMap,
    featureCustomFields,
  });

  const expectedPopulated = expectedLeafPaths.filter((p) => p !== 'Empty Planned Layer');

  const parsedGeo = parseImportInput({
    rawText: csv,
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
  });
  assert.equal(parsedGeo.detectedFormat, 'csv');
  assert.equal(parsedGeo.points.length, 6);
  assert.deepEqual([...(parsedGeo.layerNames || [])].sort(), expectedPopulated);

  const rows = parseTabularText(csv);
  const mapping = detectColumnMapping(rows);
  assert.ok(mapping.layerCol >= 0, 'layerCol should be detected automatically');
  assert.notEqual(mapping.layerCol, mapping.categoryCol, 'layerCol must be distinct from categoryCol');

  const preview = buildMappedImportPreview(rows, mapping, {
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
  });
  assert.equal(preview.points.length, 6);
  assert.deepEqual([...preview.layerNames].sort(), expectedPopulated);
  const p4 = preview.points.find((p) => p.name === 'Pump 4')!;
  assert.equal(p4.layerName, 'Archive / AOCHP23');
});

test('JSON backup export and prepareNonDestructiveRestore remaps all 7 layers, group folder, vectors, schemas, icons, and feature links', () => {
  const backup = buildBackupPayload({
    scope: 'current_map',
    sourceWorkspace: 'FieldAtlas Cloud',
    categories: DEFAULT_CATEGORIES,
    maps: [testMap],
    locations,
    photoBlobs: [],
  });
  backup.extensions = {
    layers,
    featureLayerMap,
    featureCustomFields,
    featureIcons,
    vectorFeatures,
    formSchemas: [
      {
        id: 'sch-1',
        mapId: 'map-src',
        layerId: 'l1',
        fields: [
          {
            id: 'f1',
            key: 'depth_m',
            label: 'Depth (m)',
            type: 'number',
            required: false,
            hidden: false,
            order: 0,
          },
        ],
        updatedAt: NOW,
      },
    ],
    formTemplates: [],
  };

  const validated = validateBackupJson(JSON.stringify(backup));
  assert.equal(validated.valid, true);
  assert.equal(validated.summary?.layers, 7);

  let seq = 0;
  const restored = prepareNonDestructiveRestore(
    validated.backup!,
    'u2',
    'Restorer',
    () => `r${++seq}`,
  );

  assert.ok(restored.extensions);
  const ext = restored.extensions!;
  const newMapId = restored.maps[0].id;
  assert.notEqual(newMapId, testMap.id);

  assert.equal(ext.layers.length, 8);
  assert.ok(ext.layers.every((ly) => ly.mapId === newMapId));
  const leafRestored = ext.layers.filter((ly) => !ly.isGroup);
  assert.equal(leafRestored.length, 7);

  const restoredPaths = buildLayerPathMap(ext.layers);
  assert.deepEqual(
    leafRestored.map((ly) => restoredPaths.get(ly.id)).sort(),
    expectedLeafPaths,
  );

  // Every restored location maps cleanly to a NEW layer ID inside the restored map
  assert.equal(Object.keys(ext.featureLayerMap).length, 6);
  const newLayerIdSet = new Set(leafRestored.map((ly) => ly.id));
  for (const loc of restored.locations) {
    assert.ok(newLayerIdSet.has(ext.featureLayerMap[loc.id]));
  }

  // Custom fields, icons, vectors, and formSchemas are all remapped to new IDs
  const p1Restored = restored.locations.find((l) => l.name === 'Pump 1')!;
  assert.equal(ext.featureCustomFields[p1Restored.id]?.depth_m, 32);
  assert.equal(ext.featureIcons[p1Restored.id], 'droplet');
  assert.equal(ext.vectorFeatures.length, 1);
  assert.equal(ext.vectorFeatures[0].mapId, newMapId);
  assert.equal(ext.vectorFeatures[0].layerId, ext.featureLayerMap[restored.locations.find((l) => l.name === 'Pump 3')!.id]);
  assert.equal(ext.formSchemas.length, 1);
  assert.equal(ext.formSchemas[0].mapId, newMapId);
  assert.equal(ext.formSchemas[0].layerId, ext.featureLayerMap[p1Restored.id]);
});
