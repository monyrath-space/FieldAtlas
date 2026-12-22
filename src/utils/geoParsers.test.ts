import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CATEGORIES,
  LocationRecord,
  MapRecord,
  PhotoBlobRecord,
} from '../types/atlas';
import {
  detectImportFormat,
  extractFromGoogleMapsUrl,
  parseImportInput,
} from './geoParsers';
import {
  buildBackupPayload,
  buildTimestampedBackupFilename,
  exportMapToCsv,
  exportMapToGeoJson,
  exportMapToKml,
  prepareNonDestructiveRestore,
  validateBackupJson,
} from './exporters';

const existingLocs: LocationRecord[] = [
  {
    id: 'loc-1',
    mapId: 'map-1',
    ownerId: 'u1',
    name: 'Existing Afridev Well #1',
    categoryId: 'water_points',
    color: '#2563EB',
    lat: 13.5259,
    lng: 105.9683,
    coordinateSource: 'gps',
    accuracyMeters: 4,
    verifiedAt: '2026-02-10',
    village: 'Sre Kor',
    commune: 'Sre Kor',
    district: 'Sesan',
    province: 'Stung Treng',
    placeDescription: 'Near pagoda crossroads',
    status: 'Verified',
    notes: 'Good dry-season flow.',
    surveyDate: '2026-02-10',
    responsibleStaff: 'Sokha',
    photos: [],
    createdAt: '2026-02-10T08:00:00.000Z',
    updatedAt: '2026-02-10T08:00:00.000Z',
    createdBy: 'Sokha',
    updatedBy: 'Sokha',
    deletedAt: null,
    deletedWithMapId: null,
    version: 1,
  },
];

test('parses raw WGS84 latitude/longitude, flags exact matches non-blockingly, keeps nearby points unflagged', () => {
  const input = [
    '13.525900, 105.968300',
    'New Hand Pump - 13.525960, 105.968340',
    'New Proposed Borehole - 13.541200, 105.982100',
    '99.1234, 105.9821',
    'not a coordinate line',
  ].join('\n');

  const res = parseImportInput({
    rawText: input,
    existingLocations: existingLocs,
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: 'water_points',
  });

  assert.equal(res.detectedFormat, 'latlng');
  assert.equal(res.points.length, 3);
  assert.equal(res.skipped.length, 2);
  // Exact coordinate match is flagged informatively, still selected by default
  assert.equal(res.points[0].isDuplicate, true);
  assert.equal(res.points[0].selected, true);
  // Nearby hand pump (~8m) and distinct borehole stay unflagged and selected
  assert.equal(res.points[1].isDuplicate, false);
  assert.equal(res.points[1].selected, true);
  assert.equal(res.points[1].flags.length, 0);
  assert.equal(res.points[2].isDuplicate, false);
  assert.equal(res.points[2].selected, true);
  assert.equal(res.points[2].status, 'Unverified');
  assert.equal(res.points[2].name, 'New Proposed Borehole');
});

test('extracts Google Maps URLs and flags @lat,lng viewport-center links', () => {
  const exact = extractFromGoogleMapsUrl('https://www.google.com/maps?q=13.5259,105.9683');
  assert.ok(exact);
  assert.equal(exact.isMapCenterOnly, false);
  assert.equal(exact.lat, 13.5259);
  assert.equal(exact.lng, 105.9683);

  const centerOnly = extractFromGoogleMapsUrl(
    'https://www.google.com/maps/@13.550100,105.990200,15z',
  );
  assert.ok(centerOnly);
  assert.equal(centerOnly.isMapCenterOnly, true);
  assert.ok(centerOnly.flag);

  const placePin = extractFromGoogleMapsUrl(
    'https://www.google.com/maps/place/Stung+Treng+School/@13.53,105.95,14z/data=!3m1!4b1!3d13.5284!4d105.9712',
  );
  assert.ok(placePin);
  assert.equal(placePin.isMapCenterOnly, false);
  assert.equal(placePin.lat, 13.5284);
  assert.equal(placePin.lng, 105.9712);
  assert.equal(placePin.name, 'Stung Treng School');

  assert.equal(
    detectImportFormat('https://maps.app.goo.gl/abc123XYZ'),
    'google_maps_short_url',
  );
  assert.equal(
    detectImportFormat('https://www.google.com/maps/d/viewer?mid=1abcDEFghiJKL'),
    'google_my_maps_url',
  );
});

test('parses KML point placemarks and reports skipped lines/polygons', () => {
  const kml = `<?xml version="1.0" encoding="UTF-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2">
    <Document>
      <Placemark>
        <name>Village Well</name>
        <ExtendedData>
          <Data name="category"><value>Water points</value></Data>
          <Data name="status"><value>Verified</value></Data>
        </ExtendedData>
        <Point><coordinates>105.9800,13.5300,0</coordinates></Point>
      </Placemark>
      <Placemark>
        <name>Access Road</name>
        <LineString><coordinates>105.98,13.53 105.99,13.54</coordinates></LineString>
      </Placemark>
    </Document>
  </kml>`;

  const customCats = [
    ...DEFAULT_CATEGORIES,
    { id: 'water_points', name: 'Water points', color: '#2563EB', icon: 'droplet' as const },
  ];

  const res = parseImportInput({
    rawText: kml,
    existingLocations: [],
    categories: customCats,
    defaultCategoryId: 'general',
  });

  assert.equal(res.detectedFormat, 'kml');
  assert.equal(res.points.length, 1);
  assert.equal(res.points[0].lat, 13.53);
  assert.equal(res.points[0].lng, 105.98);
  assert.equal(res.points[0].categoryId, 'water_points');
  assert.equal(res.points[0].status, 'Verified');
  assert.equal(res.skippedNonPointGeometries, 1);
});

test('preserves Google My Maps Document metadata, Folders, StyleMap colors/icons, and shapes when includeKmlVectors is true', () => {
  const myMapsKml = `<?xml version="1.0" encoding="UTF-8"?>
  <kml xmlns="http://www.opengis.net/kml/2.2">
    <Document>
      <name>Stung Treng Survey 2026</name>
      <description>Field survey imported from Google My Maps</description>
      <Style id="icon-1502-E65100-normal">
        <IconStyle>
          <color>ff0051e6</color>
          <Icon><href>https://www.gstatic.com/mapspro/images/stock/503-wht-blank_maps.png</href></Icon>
        </IconStyle>
      </Style>
      <StyleMap id="icon-1502-E65100">
        <Pair><key>normal</key><styleUrl>#icon-1502-E65100-normal</styleUrl></Pair>
      </StyleMap>
      <Style id="line-0288D1-4000-normal">
        <LineStyle><color>ffd18802</color><width>4</width></LineStyle>
      </Style>
      <StyleMap id="line-0288D1-4000">
        <Pair><key>normal</key><styleUrl>#line-0288D1-4000-normal</styleUrl></Pair>
      </StyleMap>
      <Style id="poly-16A34A-2000-normal">
        <LineStyle><color>ff4aa316</color><width>2</width></LineStyle>
        <PolyStyle><color>664aa316</color><fill>1</fill></PolyStyle>
      </Style>
      <Folder>
        <name>Key Schools</name>
        <visibility>1</visibility>
        <Placemark>
          <name>Sesan Primary School</name>
          <styleUrl>#icon-1502-E65100</styleUrl>
          <ExtendedData>
            <Data name="Students"><value>240</value></Data>
          </ExtendedData>
          <Point><coordinates>105.9810,13.5310,0</coordinates></Point>
        </Placemark>
      </Folder>
      <Folder>
        <name>Zones &amp; Routes</name>
        <visibility>0</visibility>
        <Placemark>
          <name>Main Route</name>
          <styleUrl>#line-0288D1-4000</styleUrl>
          <LineString><coordinates>105.98,13.53,0 105.99,13.54,0</coordinates></LineString>
        </Placemark>
        <Placemark>
          <name>Target Zone</name>
          <styleUrl>#poly-16A34A-2000-normal</styleUrl>
          <Polygon>
            <outerBoundaryIs><LinearRing><coordinates>
              105.98,13.53,0 105.99,13.53,0 105.99,13.54,0 105.98,13.53,0
            </coordinates></LinearRing></outerBoundaryIs>
          </Polygon>
        </Placemark>
      </Folder>
    </Document>
  </kml>`;

  const res = parseImportInput({
    rawText: myMapsKml,
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: 'general',
    includeKmlVectors: true,
  });

  assert.equal(res.documentName, 'Stung Treng Survey 2026');
  assert.equal(res.documentDescription, 'Field survey imported from Google My Maps');
  assert.deepEqual(res.layerNames, ['Key Schools', 'Zones & Routes']);
  assert.equal(res.layerVisibility?.['Key Schools'], true);
  assert.equal(res.layerVisibility?.['Zones & Routes'], false);

  assert.equal(res.points.length, 1);
  assert.equal(res.points[0].layerName, 'Key Schools');
  assert.equal(res.points[0].color, '#E65100');
  assert.equal(res.points[0].iconKey, 'star');
  assert.equal(res.points[0].customFields?.students, '240');

  assert.equal(res.vectors?.length, 2);
  assert.equal(res.vectors?.[0].type, 'line');
  assert.equal(res.vectors?.[0].layerName, 'Zones & Routes');
  assert.equal(res.vectors?.[0].color, '#0288D1');
  assert.equal(res.vectors?.[0].strokeWidth, 4);
  assert.equal(res.vectors?.[1].type, 'polygon');
  assert.equal(res.vectors?.[1].layerName, 'Zones & Routes');
  assert.equal(res.vectors?.[1].coordinates.length, 3);
  assert.equal(res.vectors?.[1].color, '#16A34A');
  assert.equal(res.vectors?.[1].fillOpacity, 0.4);
});

test('parses CSV preserving Khmer Unicode and optional attributes', () => {
  const csv = [
    'name,latitude,longitude,village,category,status,notes',
    '"ភូមិស្រែគរ Well",13.5612,106.0124,"ស្រែគរ",water_points,Needs follow-up,"Check pump handle"',
    '"Missing Coords",,,villageB,schools,Unverified,"Skip this row"',
  ].join('\n');

  const res = parseImportInput({
    rawText: csv,
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: 'general',
  });

  assert.equal(res.detectedFormat, 'csv');
  assert.equal(res.points.length, 1);
  assert.equal(res.points[0].name, 'ភូមិស្រែគរ Well');
  assert.equal(res.points[0].village, 'ស្រែគរ');
  assert.equal(res.points[0].status, 'Needs follow-up');
  assert.equal(res.skipped.length, 1);
});

test('parses GeoJSON points and skips polygons', () => {
  const gj = JSON.stringify({
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: { name: 'Custom Site', category: 'Landmark' },
        geometry: { type: 'Point', coordinates: [105.95, 13.52] },
      },
      {
        type: 'Feature',
        properties: { name: 'Boundary' },
        geometry: { type: 'Polygon', coordinates: [] },
      },
    ],
  });

  const res = parseImportInput({
    rawText: gj,
    existingLocations: [],
    categories: DEFAULT_CATEGORIES,
    defaultCategoryId: 'general',
  });

  assert.equal(res.detectedFormat, 'geojson');
  assert.equal(res.points.length, 1);
  assert.equal(res.points[0].categoryId, 'landmark');
  assert.equal(res.skippedNonPointGeometries, 1);
});

test('exports KML, CSV, and GeoJSON accurately and validates non-destructive JSON backup restore', () => {
  const map: MapRecord = {
    id: 'map-1',
    ownerId: 'u1',
    name: 'WAP Stung Treng 2026',
    description: 'Water Access Project survey',
    projectTeam: 'Water Access Project (WAP)',
    defaultCategoryId: 'water_points',
    createdAt: '2026-01-15T08:00:00.000Z',
    updatedAt: '2026-02-10T08:00:00.000Z',
    deletedAt: null,
    version: 1,
  };
  const locWithPhoto: LocationRecord = {
    ...existingLocs[0],
    photos: [
      {
        id: 'photo-1',
        caption: 'Concrete apron view',
        capturedAt: '2026-02-10T08:00:00.000Z',
        contentType: 'image/jpeg',
        sizeBytes: 1200,
      },
    ],
  };
  const photoBlob: PhotoBlobRecord = {
    id: 'photo-1',
    ownerId: 'u1',
    mapId: 'map-1',
    locationId: 'loc-1',
    dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    contentType: 'image/jpeg',
    sizeBytes: 1200,
    caption: 'Concrete apron view',
    createdAt: '2026-02-10T08:00:00.000Z',
  };

  const kml = exportMapToKml(map, [locWithPhoto], DEFAULT_CATEGORIES);
  assert.ok(kml.includes('<coordinates>105.9683,13.5259,0</coordinates>'));

  const csv = exportMapToCsv(map, [locWithPhoto], DEFAULT_CATEGORIES);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('Existing Afridev Well #1'));

  const gj = JSON.parse(exportMapToGeoJson(map, [locWithPhoto], DEFAULT_CATEGORIES));
  assert.equal(gj.features.length, 1);
  assert.deepEqual(gj.features[0].geometry.coordinates, [105.9683, 13.5259]);

  const filename = buildTimestampedBackupFilename('fieldatlas-backup', new Date(2026, 11, 21, 9, 5, 3));
  assert.equal(filename, 'fieldatlas-backup-2026-12-21-090503.json');

  const backup = buildBackupPayload({
    scope: 'current_map',
    sourceWorkspace: 'local',
    categories: DEFAULT_CATEGORIES,
    maps: [map],
    locations: [locWithPhoto],
    photoBlobs: [photoBlob],
  });
  const json = JSON.stringify(backup);

  const validCheck = validateBackupJson(json);
  assert.equal(validCheck.valid, true);
  assert.equal(validCheck.summary?.photos, 1);

  const badCheck = validateBackupJson('{not valid json');
  assert.equal(badCheck.valid, false);

  const wrongSchema = validateBackupJson(JSON.stringify({ schemaVersion: 'other-v9', maps: [] }));
  assert.equal(wrongSchema.valid, false);

  let seq = 0;
  const restored = prepareNonDestructiveRestore(
    validCheck.backup!,
    'u2',
    'Tester',
    () => `id${++seq}`,
  );
  assert.equal(restored.maps.length, 1);
  assert.notEqual(restored.maps[0].id, map.id);
  assert.ok(restored.maps[0].name.includes('(Restored)'));
  assert.notEqual(restored.locations[0].id, locWithPhoto.id);
  assert.equal(restored.locations[0].mapId, restored.maps[0].id);
  assert.equal(restored.photos[0].locationId, restored.locations[0].id);
  assert.equal(restored.locations[0].photos[0].id, restored.photos[0].id);
});
