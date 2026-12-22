import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CATEGORIES, LocationRecord } from '../types/atlas';
import {
  buildMappedImportPreview,
  detectColumnMapping,
  detectDelimiter,
  detectHeaderRowIndex,
  parseCombinedCoordValue,
  parseSingleCoord,
  parseTabularText,
} from './smartImport';

const baseExisting: LocationRecord[] = [
  {
    id: 'ex-1',
    mapId: 'map-1',
    ownerId: 'u1',
    name: 'Existing Pump A',
    categoryId: DEFAULT_CATEGORIES[0].id,
    color: '#0F766E',
    lat: 13.5259,
    lng: 105.9683,
    coordinateSource: 'gps',
    accuracyMeters: 5,
    verifiedAt: null,
    village: '',
    commune: '',
    district: '',
    province: '',
    placeDescription: '',
    status: 'Unverified',
    notes: '',
    surveyDate: '',
    responsibleStaff: '',
    photos: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    createdBy: 'u1',
    updatedBy: 'u1',
    deletedAt: null,
    deletedWithMapId: null,
    version: 1,
  },
];

test('detectDelimiter ignores leading title row and detects semicolon/tab/comma', () => {
  const semi = 'My Survey Title Report 2026\nGenerated on Monday\nName;Lat;Long;Depth\nPump 1;13.5;105.9;24';
  assert.equal(detectDelimiter(semi), ';');

  const tab = 'Sheet Title\nSite\tLat\tLng\nAlpha\t13.5\t105.9';
  assert.equal(detectDelimiter(tab), '\t');

  const comma = 'Header Notes\nName,Latitude,Longitude\nBeta,13.5,105.9';
  assert.equal(detectDelimiter(comma), ',');
});

test('detectHeaderRowIndex skips leading title and metadata rows', () => {
  const csv = [
    'Annual Field Inventory Report',
    'Region: North',
    'Site Name,Latitude,Longitude,Pump Depth,Website,Operational',
    'Well 1,13.52590,105.96830,32,https://example.org/1,Yes',
    'Well 2,13.52605,105.96845,28,https://example.org/2,No',
  ].join('\n');
  const rows = parseTabularText(csv);
  assert.equal(detectHeaderRowIndex(rows), 2);
});

test('detectColumnMapping supports multilingual headers and preserves extra columns', () => {
  const csv = [
    'ឈ្មោះ,រយៈទទឹង,រយៈបណ្តោយ,ជម្រៅទឹក,តំណភ្ជាប់,ស្ថានភាពប្រើប្រាស់',
    'អណ្តូងទី១,13.52590,105.96830,25,https://example.org/w1,Yes',
    'អណ្តូងទី២,13.52600,105.96840,18,https://example.org/w2,No',
  ].join('\n');
  const rows = parseTabularText(csv);
  const mapping = detectColumnMapping(rows);
  assert.equal(mapping.coordMode, 'separate');
  assert.equal(mapping.nameCol, 0);
  assert.equal(mapping.latCol, 1);
  assert.equal(mapping.lngCol, 2);

  const preview = buildMappedImportPreview(rows, mapping, {
    existingLocations: baseExisting,
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
  });

  assert.equal(preview.points.length, 2);
  assert.equal(preview.customFieldDefs.length, 3);
  // Ensure keys are collision-free even for non-Latin headers
  const uniqueKeys = new Set(preview.customFieldDefs.map((f) => f.key));
  assert.equal(uniqueKeys.size, 3);
  assert.equal(preview.customFieldDefs[0].label, 'ជម្រៅទឹក');
  assert.equal(preview.customFieldDefs[0].type, 'number');
  assert.equal(preview.customFieldDefs[1].type, 'url');
  assert.equal(preview.customFieldDefs[2].type, 'yes_no');
  assert.equal(preview.points[0].customFields?.[preview.customFieldDefs[0].key], 25);
});

test('detectColumnMapping recognizes combined GPS column and unknown headers via statistical fallback', () => {
  const csv = [
    'ColA,ColB,ColC',
    'House 1,"13.52590, 105.96830",Blue',
    'House 2,"13.52610; 105.96850",Red',
  ].join('\n');
  const rows = parseTabularText(csv);
  const mapping = detectColumnMapping(rows);
  assert.equal(mapping.coordMode, 'combined');
  assert.equal(mapping.combinedCol, 1);

  const preview = buildMappedImportPreview(rows, mapping, {
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
  });
  assert.equal(preview.points.length, 2);
  assert.ok(Math.abs(preview.points[0].lat - 13.5259) < 1e-6);
  assert.ok(Math.abs(preview.points[1].lng - 105.9685) < 1e-6);
});

test('parseCombinedCoordValue supports DD, DMS, WKT POINT, and Google Maps URL', () => {
  assert.deepEqual(parseCombinedCoordValue('13.5259, 105.9683'), { lat: 13.5259, lng: 105.9683 });
  assert.deepEqual(parseCombinedCoordValue('POINT(105.9683 13.5259)'), { lat: 13.5259, lng: 105.9683 });

  const dms = parseCombinedCoordValue(`13°31'33.24"N 105°58'05.88"E`);
  assert.ok(dms);
  assert.ok(Math.abs(dms.lat - 13.5259) < 1e-3);
  assert.ok(Math.abs(dms.lng - 105.9683) < 1e-3);

  const url = parseCombinedCoordValue('https://www.google.com/maps?q=13.5259,105.9683');
  assert.ok(url);
  assert.ok(Math.abs(url.lat - 13.5259) < 1e-4);

  const sSingle = parseSingleCoord(`13°31'33.24"S`, 'lat');
  assert.ok(sSingle !== null && sSingle < -13.5);
});

test('exact duplicate is flagged non-blockingly while nearby points (~10m) are NOT flagged', () => {
  const csv = [
    'Name,Lat,Lng',
    'Exact Copy,13.52590,105.96830',
    'Nearby House,13.52599,105.96830', // ~10m north
    'Missing Coords,,105.96830',
    'Invalid Coords,123.45,105.96830',
  ].join('\n');
  const rows = parseTabularText(csv);
  const mapping = detectColumnMapping(rows);
  const preview = buildMappedImportPreview(rows, mapping, {
    existingLocations: baseExisting,
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
  });

  assert.equal(preview.points.length, 2);
  assert.equal(preview.duplicateCount, 1);
  assert.equal(preview.missingCount, 1);
  assert.equal(preview.invalidCount, 1);
  // Exact match is flagged BUT still selected by default
  assert.equal(preview.points[0].isDuplicate, true);
  assert.equal(preview.points[0].selected, true);
  // Nearby house (~10m) is NOT flagged as duplicate
  assert.equal(preview.points[1].isDuplicate, false);
  assert.equal(preview.points[1].selected, true);
});

test('manual header row and column override work as expected', () => {
  const rows = [
    ['Export Note', 'Ignore Me', ''],
    ['Title', 'North', 'East'],
    ['Point A', '13.52', '105.96'],
  ];
  const mapping = detectColumnMapping(rows, 1);
  mapping.nameCol = 0;
  mapping.latCol = 1;
  mapping.lngCol = 2;
  const preview = buildMappedImportPreview(rows, mapping, {
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
  });
  assert.equal(preview.points.length, 1);
  assert.equal(preview.points[0].name, 'Point A');
});

test('parses 2,500 rows quickly without error', () => {
  const lines = ['Name,Lat,Lng,Score,Group'];
  for (let i = 0; i < 2500; i += 1) {
    lines.push(`Row ${i},${(13 + i * 0.0001).toFixed(5)},${(105 + i * 0.0001).toFixed(5)},${i % 100},G${i % 5}`);
  }
  const t0 = performance.now();
  const rows = parseTabularText(lines.join('\n'));
  const mapping = detectColumnMapping(rows);
  const preview = buildMappedImportPreview(rows, mapping, {
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: DEFAULT_CATEGORIES[0].id,
  });
  const elapsed = performance.now() - t0;
  assert.equal(preview.points.length, 2500);
  assert.ok(elapsed < 1500, `Expected <1500ms, got ${elapsed.toFixed(1)}ms`);
});
