import {
  CategoryDefinition,
  CustomFieldDef,
  CustomFieldType,
  CustomFieldValues,
  LocationRecord,
} from '../types/atlas';
import {
  extractFromGoogleMapsUrl,
  isValidLatLng,
  normalizeHexColor,
  normalizeStatus,
  ParsedImportPoint,
  resolveCategoryFromHint,
  SkippedImportItem,
} from './geoParsers';

export interface ColumnMapping {
  headerRowIndex: number; // -1 means no header row (use column letters/indices)
  coordMode: 'separate' | 'combined';
  latCol: number;
  lngCol: number;
  combinedCol: number;
  nameCol: number;
  layerCol: number;
  categoryCol: number;
  colorCol: number;
  statusCol: number;
  notesCol: number;
  villageCol: number;
  communeCol: number;
  districtCol: number;
  provinceCol: number;
  placeCol: number;
  dateCol: number;
  staffCol: number;
}

export interface SmartImportPreviewResult {
  points: ParsedImportPoint[];
  skipped: SkippedImportItem[];
  customFieldDefs: CustomFieldDef[];
  layerNames: string[];
  duplicateCount: number;
  invalidCount: number;
  missingCount: number;
  headers: string[];
  messages: string[];
}

/** Normalize header label for multilingual keyword matching */
function normHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-./\\()[\]{}:;]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Generate a safe, collision-free field key preserving Unicode awareness */
export function buildSafeFieldKey(label: string, colIndex: number, usedKeys: Set<string>): string {
  const asciiSlug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  let base = asciiSlug || `col_${colIndex + 1}`;
  if (
    ['id', 'name', 'lat', 'lng', 'latitude', 'longitude', 'color', 'status', 'notes'].includes(base)
  ) {
    base = `custom_${base}`;
  }
  let candidate = base;
  let n = 2;
  while (usedKeys.has(candidate)) {
    candidate = `${base}_${n}`;
    n += 1;
  }
  usedKeys.add(candidate);
  return candidate;
}

/** Detect delimiter by inspecting up to 12 non-empty lines (ignores leading title rows) */
export function detectDelimiter(text: string): ',' | '\t' | ';' {
  const sampleLines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 12);

  if (sampleLines.length === 0) return ',';

  const countDelim = (line: string, delim: string): number => {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && ch === delim) {
        count += 1;
      }
    }
    return count;
  };

  const candidates: Array<',' | '\t' | ';'> = [',', '\t', ';'];
  let bestDelim: ',' | '\t' | ';' = ',';
  let bestScore = -1;

  for (const delim of candidates) {
    const counts = sampleLines.map((l) => countDelim(l, delim)).filter((c) => c > 0);
    if (counts.length === 0) continue;
    // Reward both total hits and consistency across lines
    const maxCount = Math.max(...counts);
    const freq = new Map<number, number>();
    counts.forEach((c) => freq.set(c, (freq.get(c) || 0) + 1));
    const mostCommonFreq = Math.max(...freq.values());
    const score = mostCommonFreq * 10 + Math.min(maxCount, 30) + counts.length * 2;
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }

  return bestDelim;
}

/** Fast RFC 4180 tabular parser with smart multi-line delimiter detection */
export function parseTabularText(text: string): string[][] {
  const cleaned = text.replace(/^\uFEFF/, '');
  if (!cleaned.trim()) return [];
  const delimiter = detectDelimiter(cleaned);

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && next === '\n') i += 1;
      row.push(cell.trim());
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((c) => c.length > 0)) {
      rows.push(row);
    }
  }

  return rows;
}

const LAT_KEYWORDS = [
  'lat',
  'latitude',
  'y',
  'north',
  'northing',
  'gps_lat',
  'coord_lat',
  'wgs84_lat',
  'lat_deg',
  'latitud',
  'breitengrad',
  'រយៈទទឹង',
  'vĩ_độ',
  'vi_do',
  'ละติจูด',
  '纬度',
  '緯度',
];

const LNG_KEYWORDS = [
  'lng',
  'lon',
  'long',
  'longitude',
  'x',
  'east',
  'easting',
  'gps_lng',
  'gps_lon',
  'coord_lng',
  'coord_lon',
  'wgs84_lng',
  'lng_deg',
  'lon_deg',
  'long_deg',
  'longitud',
  'längengrad',
  'រយៈបណ្តោយ',
  'រយៈបណ្ដោយ',
  'kinh_độ',
  'kinh_do',
  'ลองจิจูด',
  '经度',
  '經度',
];

const COMBINED_COORD_KEYWORDS = [
  'coord',
  'coords',
  'coordinate',
  'coordinates',
  'gps',
  'gps_coord',
  'gps_coords',
  'gps_coordinates',
  'gps_location',
  'latlng',
  'lat_lng',
  'lat_lon',
  'lat_long',
  'latlon',
  'geo',
  'geopoint',
  'geo_point',
  'location_gps',
  'location_coord',
  'position',
  'point',
  'map_link',
  'google_maps',
  'gmaps',
  'coordenadas',
  'coordonnées',
  'coordonnees',
  'កូអរដោណេ',
  'កូអរដោនេ',
  'ទីតាំង_gps',
  'tọa_độ',
  'toa_do',
  'พิกัด',
  '坐标',
  '座標',
];

const NAME_KEYWORDS = [
  'name',
  'location_name',
  'site',
  'site_name',
  'title',
  'label',
  'place_name',
  'facility',
  'facility_name',
  'school',
  'school_name',
  'church',
  'church_name',
  'well',
  'well_name',
  'household',
  'owner',
  'head_of_household',
  'point_name',
  'item',
  'nom',
  'nombre',
  'nome',
  'ឈ្មោះ',
  'tên',
  'ten',
  'ชื่อ',
  '名称',
  '名稱',
];

const LAYER_KEYWORDS = [
  'layer',
  'layer_name',
  'map_layer',
  'layers',
  'folder',
  'folder_name',
  'group_layer',
  'ស្រទាប់',
  'couche',
  'capa',
  'ebene',
  'lớp',
  'lop',
  'เลเยอร์',
  '图层',
  '圖層',
];

const CATEGORY_KEYWORDS = [
  'category',
  'type',
  'group',
  'kind',
  'class',
  'sector',
  'cat',
  'tag',
  'ប្រភេទ',
  'catégorie',
  'categorie',
  'categoría',
  'categoria',
  'loại',
  'loai',
  'ประเภท',
  '类别',
  '類型',
];

const COLOR_KEYWORDS = ['color', 'colour', 'pin_color', 'marker_color', 'hex', 'couleur', 'ពណ៌'];
const STATUS_KEYWORDS = ['status', 'verification_status', 'verification', 'state', 'condition', 'statut', 'estado', 'ស្ថានភាព', 'trạng_thái'];
const NOTES_KEYWORDS = ['notes', 'note', 'description', 'desc', 'comment', 'comments', 'remark', 'remarks', 'detail', 'details', 'info', 'កំណត់ចំណាំ', 'បរិយាយ', 'ghi_chú', 'หมายเหตุ', '备注'];
const VILLAGE_KEYWORDS = ['village', 'vil', 'phum', 'ភូមិ'];
const COMMUNE_KEYWORDS = ['commune', 'sangkat', 'khum', 'ឃុំ', 'សង្កាត់'];
const DISTRICT_KEYWORDS = ['district', 'khan', 'srok', 'ស្រុក', 'ខណ្ឌ'];
const PROVINCE_KEYWORDS = ['province', 'city', 'region', 'state_prov', 'ខេត្ត', 'រាជធានី'];
const PLACE_KEYWORDS = ['place', 'address', 'place_description', 'street', 'addr', 'location', 'អាសយដ្ឋាន', 'ទីតាំង'];
const DATE_KEYWORDS = ['survey_date', 'surveydate', 'date', 'created', 'timestamp', 'recorded_at', 'កាលបរិច្ឆេទ', 'ថ្ងៃខែឆ្នាំ'];
const STAFF_KEYWORDS = ['staff', 'responsible_staff', 'responsiblestaff', 'surveyor', 'enumerator', 'collector', 'reporter', 'author', 'អ្នកប្រមូល', 'បុគ្គលិក'];

function matchesAnyKeyword(rawHeader: string, keywords: string[], exactOnly = false): boolean {
  const n = normHeader(rawHeader);
  if (!n) return false;
  if (keywords.includes(n)) return true;
  if (exactOnly) return false;

  const tokens = n.split('_').filter(Boolean);
  for (const kw of keywords) {
    if (kw.length <= 2) {
      if (tokens.includes(kw)) return true;
      continue;
    }
    if (n === kw || tokens.includes(kw) || n.includes(kw)) {
      return true;
    }
  }
  return false;
}

function isLikelyNumber(val: string): boolean {
  const cleaned = val.trim().replace(/,/g, '');
  if (!cleaned) return false;
  return /^[-+]?\d+(?:\.\d+)?$/.test(cleaned);
}

/** Parse a single DMS coordinate like `13°31'33.2"N` or decimal string `13.5259° N` */
export function parseSingleCoord(raw: string, axis?: 'lat' | 'lng'): number | null {
  const s = raw.trim();
  if (!s) return null;

  // Handle decimal degrees with optional hemisphere letter e.g. "13.5259 N"
  const simpleDec = s.match(/^([+-]?\d+(?:[.,]\d+)?)\s*°?\s*([NSEWnsew])?$/);
  if (simpleDec) {
    let val = Number.parseFloat(simpleDec[1].replace(',', '.'));
    if (!Number.isFinite(val)) return null;
    const hemi = (simpleDec[2] || '').toUpperCase();
    if (hemi === 'S' || hemi === 'W') val = -Math.abs(val);
    if (axis === 'lat' && (val < -90 || val > 90)) return null;
    if (axis === 'lng' && (val < -180 || val > 180)) return null;
    return val;
  }

  // Handle DMS: 13°31'33.2"N or 13 31 33.2 N
  const dms = s.match(
    /^([+-]?\d{1,3})\s*[°d:\s]\s*(\d{1,2})\s*['m′:\s]\s*(\d{1,2}(?:\.\d+)?)\s*["s″]?\s*([NSEWnsew])?$/i,
  );
  if (dms) {
    const deg = Math.abs(Number.parseFloat(dms[1]));
    const min = Number.parseFloat(dms[2]);
    const sec = Number.parseFloat(dms[3]);
    if (min >= 60 || sec >= 60) return null;
    let val = deg + min / 60 + sec / 3600;
    const hemi = (dms[4] || '').toUpperCase();
    if (hemi === 'S' || hemi === 'W' || dms[1].startsWith('-')) {
      val = -val;
    }
    if (axis === 'lat' && (val < -90 || val > 90)) return null;
    if (axis === 'lng' && (val < -180 || val > 180)) return null;
    return val;
  }

  // Handle DDM: 13°31.553'N
  const ddm = s.match(/^([+-]?\d{1,3})\s*[°d\s]\s*(\d{1,2}(?:\.\d+)?)\s*['m′]?\s*([NSEWnsew])?$/i);
  if (ddm) {
    const deg = Math.abs(Number.parseFloat(ddm[1]));
    const min = Number.parseFloat(ddm[2]);
    if (min >= 60) return null;
    let val = deg + min / 60;
    const hemi = (ddm[3] || '').toUpperCase();
    if (hemi === 'S' || hemi === 'W' || ddm[1].startsWith('-')) {
      val = -val;
    }
    if (axis === 'lat' && (val < -90 || val > 90)) return null;
    if (axis === 'lng' && (val < -180 || val > 180)) return null;
    return val;
  }

  return null;
}

/** Parse a combined coordinate string (DD pair, DMS pair, WKT POINT, or Google Maps URL) */
export function parseCombinedCoordValue(
  raw: string,
): { lat: number; lng: number; warning?: string } | null {
  const s = raw.trim();
  if (!s) return null;

  // Google Maps URL
  if (/^https?:\/\//i.test(s)) {
    const parsed = extractFromGoogleMapsUrl(s);
    if (parsed) {
      return { lat: parsed.lat, lng: parsed.lng, warning: parsed.flag };
    }
    return null;
  }

  // WKT POINT(lng lat)
  const wkt = s.match(/^POINT\s*\(\s*([-+]?\d+(?:\.\d+)?)\s+([-+]?\d+(?:\.\d+)?)\s*\)/i);
  if (wkt) {
    const lng = Number.parseFloat(wkt[1]);
    const lat = Number.parseFloat(wkt[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng };
    }
    return null;
  }

  // DMS pair like 13°31'33"N 105°58'06"E or comma separated
  const dmsPair = s.match(
    /([+-]?\d{1,3}\s*[°d]\s*\d{1,2}\s*['m′]\s*\d{1,2}(?:\.\d+)?\s*["s″]?\s*[NSEWnsew]?)\s*[,;\s/]+\s*([+-]?\d{1,3}\s*[°d]\s*\d{1,2}\s*['m′]\s*\d{1,2}(?:\.\d+)?\s*["s″]?\s*[NSEWnsew]?)/,
  );
  if (dmsPair) {
    const a = parseSingleCoord(dmsPair[1]);
    const b = parseSingleCoord(dmsPair[2]);
    if (a !== null && b !== null) {
      const aIsEw = /[EWew]/.test(dmsPair[1]);
      const bIsNs = /[NSns]/.test(dmsPair[2]);
      if (aIsEw && bIsNs && isValidLatLng(b, a)) {
        return { lat: b, lng: a };
      }
      if (isValidLatLng(a, b)) {
        return { lat: a, lng: b };
      }
    }
  }

  // Standard decimal pair: "13.5259, 105.9683", "13.5259;105.9683", "13.5259 105.9683", "13.5259 / 105.9683"
  const ddPair = s.match(
    /([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([NSnsEWew])?\s*[,;\t/| ]+\s*([+-]?\d{1,3}(?:\.\d+)?)\s*°?\s*([NSnsEWew])?/,
  );
  if (ddPair) {
    let a = Number.parseFloat(ddPair[1]);
    let b = Number.parseFloat(ddPair[3]);
    const h1 = (ddPair[2] || '').toUpperCase();
    const h2 = (ddPair[4] || '').toUpperCase();
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (h1 === 'S' || h1 === 'W') a = -Math.abs(a);
    if (h2 === 'S' || h2 === 'W') b = -Math.abs(b);

    // Avoid mistaking bare integers like "2024 05" for coordinates unless decimals or hemispheres present
    const hasDecimal = ddPair[1].includes('.') || ddPair[3].includes('.');
    const hasHemi = Boolean(h1 || h2);
    if (!hasDecimal && !hasHemi) return null;

    if (h1 === 'E' || h1 === 'W' || h2 === 'N' || h2 === 'S') {
      if (isValidLatLng(b, a)) return { lat: b, lng: a };
    }

    if (isValidLatLng(a, b)) {
      return { lat: a, lng: b };
    }
    if (isValidLatLng(b, a)) {
      return {
        lat: b,
        lng: a,
        warning: 'Detected reversed (lng, lat) order — auto-swapped to (lat, lng).',
      };
    }
  }

  return null;
}

/** Auto-detect the most likely header row among the first 15 rows */
export function detectHeaderRowIndex(rows: string[][]): number {
  if (rows.length === 0) return -1;
  if (rows.length === 1) return 0;

  const limit = Math.min(rows.length, 15);
  const allKeywords = [
    ...LAT_KEYWORDS,
    ...LNG_KEYWORDS,
    ...COMBINED_COORD_KEYWORDS,
    ...NAME_KEYWORDS,
    ...CATEGORY_KEYWORDS,
    ...NOTES_KEYWORDS,
    ...VILLAGE_KEYWORDS,
    ...COMMUNE_KEYWORDS,
    ...DISTRICT_KEYWORDS,
    ...PROVINCE_KEYWORDS,
    ...STATUS_KEYWORDS,
    ...DATE_KEYWORDS,
  ];

  // Determine modal width of rows to favor table-width rows over 1-cell title banners
  const widths = rows.slice(0, Math.min(rows.length, 30)).map((r) => r.filter((c) => c.trim().length > 0).length);
  const maxWidth = Math.max(...widths, 1);

  let bestIdx = 0;
  let bestScore = -Infinity;

  for (let i = 0; i < limit; i += 1) {
    const row = rows[i];
    const nonEmpty = row.map((c) => c.trim()).filter(Boolean);
    if (nonEmpty.length === 0) continue;

    const uniqueCount = new Set(nonEmpty.map((c) => c.toLowerCase())).size;
    const numericCount = nonEmpty.filter((c) => isLikelyNumber(c) || parseCombinedCoordValue(c) !== null).length;
    const textCount = nonEmpty.length - numericCount;
    const keywordHits = nonEmpty.filter((c) => matchesAnyKeyword(c, allKeywords)).length;
    const widthRatio = nonEmpty.length / maxWidth;

    let score = 0;
    // Strong boost for rows that look like column headers matching known keywords
    score += keywordHits * 18;
    // Reward rows whose non-empty cell count matches the main table width
    if (nonEmpty.length >= 2) {
      score += widthRatio * 20;
    } else {
      score -= 25; // Single-cell title/note rows are rarely headers
    }
    // Reward mostly-text unique cells
    score += (textCount / nonEmpty.length) * 14;
    score += (uniqueCount / nonEmpty.length) * 8;
    // Strongly penalize rows filled with numbers or raw coordinates
    if (numericCount > 0 && keywordHits === 0) {
      score -= numericCount * 6;
    }
    // Slight preference for earlier row on ties
    score -= i * 0.4;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  return bestIdx;
}

/** Auto-detect column mapping using multilingual header matching + value-based statistical fallback */
export function detectColumnMapping(
  rows: string[][],
  forcedHeaderRowIndex?: number,
): ColumnMapping {
  const headerRowIndex =
    forcedHeaderRowIndex !== undefined ? forcedHeaderRowIndex : detectHeaderRowIndex(rows);

  const maxCols = rows.slice(0, 50).reduce((acc, r) => Math.max(acc, r.length), 0);
  const headers =
    headerRowIndex >= 0 && headerRowIndex < rows.length
      ? Array.from({ length: maxCols }, (_, i) => rows[headerRowIndex][i] ?? '')
      : Array.from({ length: maxCols }, (_, i) => `Column ${i + 1}`);

  const dataStart = headerRowIndex >= 0 ? headerRowIndex + 1 : 0;
  const sampleRows = rows.slice(dataStart, dataStart + 60);

  const findHeader = (keywords: string[], exclude: Set<number>, exactOnly = false): number => {
    const exactIdx = headers.findIndex(
      (h, idx) => !exclude.has(idx) && matchesAnyKeyword(h, keywords, true),
    );
    if (exactIdx !== -1 || exactOnly) return exactIdx;
    return headers.findIndex(
      (h, idx) => !exclude.has(idx) && matchesAnyKeyword(h, keywords, false),
    );
  };

  const used = new Set<number>();

  let combinedCol = findHeader(COMBINED_COORD_KEYWORDS, used);
  let latCol = findHeader(LAT_KEYWORDS, used);
  let lngCol = findHeader(LNG_KEYWORDS, used);

  // Verify that matched combined column really holds combined coords (not just text like "Village center")
  if (combinedCol !== -1 && sampleRows.length > 0) {
    const hits = sampleRows.filter((r) => parseCombinedCoordValue(r[combinedCol] || '') !== null).length;
    if (hits === 0 && latCol !== -1 && lngCol !== -1) {
      combinedCol = -1;
    }
  }

  // Value-based fallback for combined coordinates when header wasn't matched
  if (combinedCol === -1 && (latCol === -1 || lngCol === -1) && sampleRows.length > 0) {
    let bestCombo = -1;
    let bestHits = 0;
    for (let c = 0; c < maxCols; c += 1) {
      const nonEmpty = sampleRows.map((r) => (r[c] || '').trim()).filter(Boolean);
      if (nonEmpty.length === 0) continue;
      const hits = nonEmpty.filter((v) => parseCombinedCoordValue(v) !== null).length;
      if (hits > bestHits && hits / nonEmpty.length >= 0.4) {
        bestHits = hits;
        bestCombo = c;
      }
    }
    if (bestCombo !== -1) {
      combinedCol = bestCombo;
    }
  }

  // Value-based fallback for separate numeric lat / lng columns when headers are unknown or non-Latin
  if (combinedCol === -1 && (latCol === -1 || lngCol === -1) && sampleRows.length > 0) {
    const colStats = Array.from({ length: maxCols }, (_, c) => {
      const nums = sampleRows
        .map((r) => parseSingleCoord(r[c] || ''))
        .filter((v): v is number => v !== null);
      const nonEmptyCount = sampleRows.filter((r) => (r[c] || '').trim().length > 0).length;
      const decimalCount = sampleRows.filter((r) => /[-+]?\d+\.\d{2,}/.test((r[c] || '').trim())).length;
      const allValidLat = nums.length > 0 && nums.every((n) => n >= -90 && n <= 90);
      const allValidLng = nums.length > 0 && nums.every((n) => n >= -180 && n <= 180);
      const maxAbs = nums.length > 0 ? Math.max(...nums.map((n) => Math.abs(n))) : 0;
      const hasHighLng = nums.some((n) => Math.abs(n) > 90 && Math.abs(n) <= 180);
      return {
        c,
        nums,
        nonEmptyCount,
        decimalCount,
        ratio: nonEmptyCount > 0 ? nums.length / nonEmptyCount : 0,
        allValidLat,
        allValidLng,
        maxAbs,
        hasHighLng,
      };
    }).filter((s) => s.ratio >= 0.6 && s.decimalCount >= Math.min(2, s.nonEmptyCount));

    if (lngCol === -1) {
      const highLng = colStats.find((s) => s.hasHighLng && s.c !== latCol);
      if (highLng) lngCol = highLng.c;
    }
    if (latCol === -1) {
      const latCandidate = colStats.find((s) => s.allValidLat && s.c !== lngCol);
      if (latCandidate) latCol = latCandidate.c;
    }
    if (lngCol === -1 && latCol !== -1) {
      const lngCandidate = colStats.find((s) => s.allValidLng && s.c !== latCol);
      if (lngCandidate) lngCol = lngCandidate.c;
    }
  }

  let coordMode: 'separate' | 'combined' = 'separate';
  if (latCol !== -1 && lngCol !== -1) {
    coordMode = 'separate';
    used.add(latCol);
    used.add(lngCol);
  } else if (combinedCol !== -1) {
    coordMode = 'combined';
    used.add(combinedCol);
  }

  const nameCol = findHeader(NAME_KEYWORDS, used, false);
  if (nameCol !== -1) used.add(nameCol);

  // Use exact matching for optional built-in metadata columns so custom fields
  // (e.g. "installation_date", "usage_status", "water_notes") stay preserved verbatim.
  const layerCol = findHeader(LAYER_KEYWORDS, used, true);
  if (layerCol !== -1) used.add(layerCol);

  const categoryCol = findHeader(CATEGORY_KEYWORDS, used, true);
  if (categoryCol !== -1) used.add(categoryCol);

  const colorCol = findHeader(COLOR_KEYWORDS, used, true);
  if (colorCol !== -1) used.add(colorCol);

  const statusCol = findHeader(STATUS_KEYWORDS, used, true);
  if (statusCol !== -1) used.add(statusCol);

  const notesCol = findHeader(NOTES_KEYWORDS, used, true);
  if (notesCol !== -1) used.add(notesCol);

  const villageCol = findHeader(VILLAGE_KEYWORDS, used, true);
  if (villageCol !== -1) used.add(villageCol);

  const communeCol = findHeader(COMMUNE_KEYWORDS, used, true);
  if (communeCol !== -1) used.add(communeCol);

  const districtCol = findHeader(DISTRICT_KEYWORDS, used, true);
  if (districtCol !== -1) used.add(districtCol);

  const provinceCol = findHeader(PROVINCE_KEYWORDS, used, true);
  if (provinceCol !== -1) used.add(provinceCol);

  const placeCol = findHeader(PLACE_KEYWORDS, used, true);
  if (placeCol !== -1) used.add(placeCol);

  const dateCol = findHeader(DATE_KEYWORDS, used, true);
  if (dateCol !== -1) used.add(dateCol);

  const staffCol = findHeader(STAFF_KEYWORDS, used, true);
  if (staffCol !== -1) used.add(staffCol);

  return {
    headerRowIndex,
    coordMode,
    latCol,
    lngCol,
    combinedCol,
    nameCol,
    layerCol,
    categoryCol,
    colorCol,
    statusCol,
    notesCol,
    villageCol,
    communeCol,
    districtCol,
    provinceCol,
    placeCol,
    dateCol,
    staffCol,
  };
}

function inferFieldTypeFromSamples(samples: string[]): CustomFieldType {
  const nonEmpty = samples.map((s) => s.trim()).filter(Boolean);
  if (nonEmpty.length === 0) return 'short_text';

  const check = nonEmpty.slice(0, 40);
  if (check.every((s) => /^https?:\/\//i.test(s))) return 'url';
  if (check.every((s) => /^(yes|no|true|false|y|n)$/i.test(s))) return 'yes_no';
  if (check.every((s) => /^\d{4}-\d{2}-\d{2}(?:[T\s].*)?$/.test(s))) return 'date';
  if (check.every((s) => isLikelyNumber(s))) return 'number';
  if (check.some((s) => s.length > 90 || s.includes('\n'))) return 'long_text';
  return 'short_text';
}

function coordBucketKey(lat: number, lng: number): string {
  // ~1.1m grid cell at equator — exact duplicate check without blocking nearby houses/pumps
  return `${Math.round(lat * 1e5)},${Math.round(lng * 1e5)}`;
}

/** Build validated preview rows, preserving ALL unmapped columns as dynamic custom fields */
export function buildMappedImportPreview(
  rows: string[][],
  mapping: ColumnMapping,
  options: {
    existingLocations: LocationRecord[];
    categories: CategoryDefinition[];
    defaultCategoryId: string;
    coordinateSource?: 'csv' | 'latlng_import';
  },
): SmartImportPreviewResult {
  const {
    existingLocations,
    categories,
    defaultCategoryId,
    coordinateSource = 'csv',
  } = options;

  const maxCols = rows.slice(0, 50).reduce((acc, r) => Math.max(acc, r.length), 0);
  const headers =
    mapping.headerRowIndex >= 0 && mapping.headerRowIndex < rows.length
      ? Array.from({ length: maxCols }, (_, i) => (rows[mapping.headerRowIndex][i] || '').trim() || `Column ${i + 1}`)
      : Array.from({ length: maxCols }, (_, i) => `Column ${i + 1}`);

  const dataStart = mapping.headerRowIndex >= 0 ? mapping.headerRowIndex + 1 : 0;
  const dataRows = rows.slice(dataStart);

  // Determine which columns are explicitly mapped to built-in fields
  const mappedIndices = new Set<number>();
  if (mapping.coordMode === 'separate') {
    if (mapping.latCol >= 0) mappedIndices.add(mapping.latCol);
    if (mapping.lngCol >= 0) mappedIndices.add(mapping.lngCol);
  } else if (mapping.combinedCol >= 0) {
    mappedIndices.add(mapping.combinedCol);
  }
  [
    mapping.nameCol,
    mapping.layerCol,
    mapping.categoryCol,
    mapping.colorCol,
    mapping.statusCol,
    mapping.notesCol,
    mapping.villageCol,
    mapping.communeCol,
    mapping.districtCol,
    mapping.provinceCol,
    mapping.placeCol,
    mapping.dateCol,
    mapping.staffCol,
  ].forEach((idx) => {
    if (idx >= 0) mappedIndices.add(idx);
  });

  // Collect ALL unmapped columns that contain at least one non-empty value as custom fields
  const usedKeys = new Set<string>();
  const customColumns: Array<{ colIndex: number; def: CustomFieldDef }> = [];
  const sampleSlice = dataRows.slice(0, 80);

  for (let c = 0; c < maxCols; c += 1) {
    if (mappedIndices.has(c)) continue;
    const hasAnyValue = sampleSlice.some((r) => (r[c] || '').trim().length > 0) ||
      dataRows.some((r) => (r[c] || '').trim().length > 0);
    if (!hasAnyValue) continue;

    const label = headers[c] || `Column ${c + 1}`;
    const key = buildSafeFieldKey(label, c, usedKeys);
    const inferredType = inferFieldTypeFromSamples(sampleSlice.map((r) => r[c] || ''));
    customColumns.push({
      colIndex: c,
      def: {
        id: `cf-imp-${key}`,
        key,
        label,
        type: inferredType,
        required: false,
        hidden: false,
        order: customColumns.length,
      },
    });
  }

  // O(n) exact-coordinate duplicate lookup (never auto-blocks close points!)
  const existingBuckets = new Map<string, string>();
  for (const loc of existingLocations) {
    if (loc.deletedAt) continue;
    const k = coordBucketKey(loc.lat, loc.lng);
    if (!existingBuckets.has(k)) {
      existingBuckets.set(k, loc.name);
    }
  }
  const seenImportBuckets = new Map<string, string>();

  const points: ParsedImportPoint[] = [];
  const skipped: SkippedImportItem[] = [];
  const messages: string[] = [];
  let duplicateCount = 0;
  let invalidCount = 0;
  let missingCount = 0;

  if (mapping.coordMode === 'separate' && (mapping.latCol < 0 || mapping.lngCol < 0)) {
    messages.push('Select both a Latitude column and a Longitude column (or switch to Combined coordinates mode).');
    return {
      points: [],
      skipped: [],
      customFieldDefs: customColumns.map((cc) => cc.def),
      layerNames: [],
      duplicateCount: 0,
      invalidCount: 0,
      missingCount: dataRows.length,
      headers,
      messages,
    };
  }

  if (mapping.coordMode === 'combined' && mapping.combinedCol < 0) {
    messages.push('Select a combined Coordinates / GPS column to preview map points.');
    return {
      points: [],
      skipped: [],
      customFieldDefs: customColumns.map((cc) => cc.def),
      layerNames: [],
      duplicateCount: 0,
      invalidCount: 0,
      missingCount: dataRows.length,
      headers,
      messages,
    };
  }

  const layerNames: string[] = [];
  const seenLayers = new Set<string>();

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = dataRows[i];
    const displayRowNum = dataStart + i + 1;
    const name =
      (mapping.nameCol >= 0 ? (row[mapping.nameCol] || '').trim() : '') ||
      `Imported Row ${displayRowNum}`;

    let lat: number | null = null;
    let lng: number | null = null;
    const flags: string[] = [];

    if (mapping.coordMode === 'separate') {
      const rawLat = (row[mapping.latCol] || '').trim();
      const rawLng = (row[mapping.lngCol] || '').trim();
      if (!rawLat || !rawLng) {
        missingCount += 1;
        skipped.push({
          reason: `Row ${displayRowNum}: Missing coordinate (${rawLat || 'blank'}, ${rawLng || 'blank'})`,
          rawSnippet: name,
        });
        continue;
      }
      lat = parseSingleCoord(rawLat, 'lat');
      lng = parseSingleCoord(rawLng, 'lng');
      if (lat === null || lng === null || !isValidLatLng(lat, lng)) {
        invalidCount += 1;
        skipped.push({
          reason: `Row ${displayRowNum}: Invalid WGS84 coordinates (${rawLat}, ${rawLng})`,
          rawSnippet: name,
        });
        continue;
      }
    } else {
      const rawCombo = (row[mapping.combinedCol] || '').trim();
      if (!rawCombo) {
        missingCount += 1;
        skipped.push({
          reason: `Row ${displayRowNum}: Missing combined coordinate value`,
          rawSnippet: name,
        });
        continue;
      }
      const parsedCombo = parseCombinedCoordValue(rawCombo);
      if (!parsedCombo || !isValidLatLng(parsedCombo.lat, parsedCombo.lng)) {
        invalidCount += 1;
        skipped.push({
          reason: `Row ${displayRowNum}: Could not parse coordinates from "${rawCombo.slice(0, 48)}"`,
          rawSnippet: name,
        });
        continue;
      }
      lat = parsedCombo.lat;
      lng = parsedCombo.lng;
      if (parsedCombo.warning) flags.push(parsedCombo.warning);
    }

    // Build custom fields dictionary preserving every unmapped column value
    let customFields: CustomFieldValues | undefined;
    if (customColumns.length > 0) {
      const out: CustomFieldValues = {};
      for (const cc of customColumns) {
        const rawVal = (row[cc.colIndex] || '').trim();
        if (!rawVal) continue;
        if (cc.def.type === 'number') {
          const n = Number(rawVal.replace(/,/g, ''));
          out[cc.def.key] = Number.isFinite(n) ? n : rawVal;
        } else if (cc.def.type === 'yes_no') {
          out[cc.def.key] = /^(yes|true|y)$/i.test(rawVal) ? 'Yes' : /^(no|false|n)$/i.test(rawVal) ? 'No' : rawVal;
        } else {
          out[cc.def.key] = rawVal;
        }
      }
      if (Object.keys(out).length > 0) {
        customFields = out;
      }
    }

    // Informative exact-coordinate duplicate flag (kept selected: true by default!)
    const bKey = coordBucketKey(lat, lng);
    const existingName = existingBuckets.get(bKey);
    const earlierName = seenImportBuckets.get(bKey);
    let isDuplicate = false;
    let duplicateOfName: string | undefined;

    if (existingName) {
      isDuplicate = true;
      duplicateOfName = existingName;
      duplicateCount += 1;
      flags.push(`Exact coordinate match with existing "${existingName}" — still included`);
    } else if (earlierName) {
      isDuplicate = true;
      duplicateOfName = earlierName;
      duplicateCount += 1;
      flags.push(`Same coordinates as earlier row "${earlierName}" — still included`);
    } else {
      seenImportBuckets.set(bKey, name);
    }

    const rawLayerName =
      mapping.layerCol >= 0 ? (row[mapping.layerCol] || '').trim() : '';
    const layerName = rawLayerName || undefined;
    if (layerName) {
      const lk = layerName.toLowerCase();
      if (!seenLayers.has(lk)) {
        seenLayers.add(lk);
        layerNames.push(layerName);
      }
    }

    const cat = resolveCategoryFromHint(
      mapping.categoryCol >= 0 ? row[mapping.categoryCol] : layerName,
      categories,
      defaultCategoryId,
    );

    points.push({
      tempId: `tbl-${i}-${Math.random().toString(36).slice(2, 7)}`,
      name: name.slice(0, 160),
      lat,
      lng,
      coordinateSource,
      categoryId: cat.id,
      color: normalizeHexColor(mapping.colorCol >= 0 ? row[mapping.colorCol] : undefined, cat.color),
      layerName,
      status: normalizeStatus(mapping.statusCol >= 0 ? row[mapping.statusCol] : undefined),
      village: mapping.villageCol >= 0 ? (row[mapping.villageCol] || '').trim() : '',
      commune: mapping.communeCol >= 0 ? (row[mapping.communeCol] || '').trim() : '',
      district: mapping.districtCol >= 0 ? (row[mapping.districtCol] || '').trim() : '',
      province: mapping.provinceCol >= 0 ? (row[mapping.provinceCol] || '').trim() : '',
      placeDescription: mapping.placeCol >= 0 ? (row[mapping.placeCol] || '').trim() : '',
      notes: mapping.notesCol >= 0 ? (row[mapping.notesCol] || '').trim() : '',
      surveyDate: mapping.dateCol >= 0 ? (row[mapping.dateCol] || '').trim() : '',
      responsibleStaff: mapping.staffCol >= 0 ? (row[mapping.staffCol] || '').trim() : '',
      customFields,
      flags,
      isDuplicate,
      duplicateOfName,
      selected: true,
    });
  }

  if (layerNames.length > 0) {
    messages.push(
      `Detected ${layerNames.length} ${layerNames.length === 1 ? 'layer' : 'layers'}: ${layerNames.slice(0, 6).join(', ')}${layerNames.length > 6 ? ` +${layerNames.length - 6} more` : ''}.`,
    );
  }

  return {
    points,
    skipped,
    customFieldDefs: customColumns.map((cc) => cc.def),
    layerNames,
    duplicateCount,
    invalidCount,
    missingCount,
    headers,
    messages,
  };
}
