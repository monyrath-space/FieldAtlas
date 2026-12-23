import {
  CategoryDefinition,
  CategoryIconKey,
  CoordinateSource,
  CustomFieldDef,
  CustomFieldValues,
  LocationRecord,
  VerificationStatus,
} from '../types/atlas';

export type ImportFormat =
  | 'latlng'
  | 'google_maps_url'
  | 'google_maps_short_url'
  | 'google_my_maps_url'
  | 'kml'
  | 'csv'
  | 'geojson'
  | 'unknown';

export interface ParsedImportPoint {
  tempId: string;
  name: string;
  lat: number;
  lng: number;
  coordinateSource: CoordinateSource;
  categoryId: string;
  color: string;
  iconKey?: CategoryIconKey;
  layerName?: string;
  status: VerificationStatus;
  village: string;
  commune: string;
  district: string;
  province: string;
  placeDescription: string;
  notes: string;
  surveyDate: string;
  responsibleStaff: string;
  /** Extra unrecognized columns / KML ExtendedData / GeoJSON properties preserved verbatim */
  customFields?: CustomFieldValues;
  /** Non-fatal warnings that require user review (e.g., map-center URL or duplicate match) */
  flags: string[];
  isDuplicate: boolean;
  duplicateOfName?: string;
  selected: boolean;
}

export interface ParsedImportVector {
  tempId: string;
  type: 'line' | 'polygon';
  name: string;
  notes: string;
  coordinates: [number, number][]; // [lat, lng][]
  color: string;
  fillColor?: string;
  strokeWidth: number;
  fillOpacity: number;
  opacity: number;
  layerName?: string;
  customFields?: CustomFieldValues;
}

export interface SkippedImportItem {
  reason: string;
  rawSnippet: string;
}

export interface ImportParseResult {
  detectedFormat: ImportFormat;
  points: ParsedImportPoint[];
  vectors?: ParsedImportVector[];
  documentName?: string;
  documentDescription?: string;
  layerNames?: string[];
  layerVisibility?: Record<string, boolean>;
  skipped: SkippedImportItem[];
  skippedNonPointGeometries: number;
  messages: string[];
  detectedCustomColumns?: CustomFieldDef[];
  needsServerExpansion?: string;
  needsMyMapsFetch?: string;
}

export function isValidLatLng(lat: number, lng: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  );
}

/** Haversine distance in meters between two WGS84 coordinates */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatCoord(value: number, decimals = 6): string {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(decimals);
}

export function normalizeHexColor(input: string | undefined | null, fallback = '#2563EB'): string {
  if (!input) return fallback;
  const cleaned = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) {
    return cleaned.toUpperCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [, r, g, b] = cleaned;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  // KML aabbggrr color format (8 hex chars)
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    const b = cleaned.slice(2, 4);
    const g = cleaned.slice(4, 6);
    const r = cleaned.slice(6, 8);
    return `#${r}${g}${b}`.toUpperCase();
  }
  const colorNameMap: Record<string, string> = {
    red: '#DC2626',
    blue: '#2563EB',
    green: '#16A34A',
    yellow: '#D97706',
    amber: '#D97706',
    purple: '#7C3AED',
    orange: '#EA580C',
    gray: '#475569',
    grey: '#475569',
    slate: '#475569',
    teal: '#0F766E',
  };
  return colorNameMap[cleaned.toLowerCase()] || fallback;
}

export function normalizeStatus(input: string | undefined | null): VerificationStatus {
  if (!input) return 'Unverified';
  const s = input.trim().toLowerCase();
  if (s === 'verified' || s === 'complete' || s === 'completed' || s === 'done') {
    return 'Verified';
  }
  if (
    s === 'needs follow-up' ||
    s === 'needs_followup' ||
    s === 'follow-up' ||
    s === 'follow up' ||
    s === 'followup' ||
    s === 'maintenance' ||
    s === 'pending'
  ) {
    return 'Needs follow-up';
  }
  return 'Unverified';
}

export function resolveCategoryFromHint(
  hint: string | undefined | null,
  categories: CategoryDefinition[],
  fallbackCategoryId: string,
): CategoryDefinition {
  const fallback =
    categories.find((c) => c.id === fallbackCategoryId) || categories[0];
  if (!hint) return fallback;
  const norm = hint.trim().toLowerCase();
  if (!norm) return fallback;

  const exact = categories.find(
    (c) => c.id.toLowerCase() === norm || c.name.toLowerCase() === norm,
  );
  if (exact) return exact;

  const partial = categories.find(
    (c) => c.name.toLowerCase().includes(norm) || norm.includes(c.id.toLowerCase()),
  );
  if (partial) return partial;

  if (norm.includes('well') || norm.includes('water') || norm.includes('wap') || norm.includes('pump')) {
    return categories.find((c) => c.id === 'water_points') || fallback;
  }
  if (norm.includes('school') || norm.includes('edu') || norm.includes('acts')) {
    return categories.find((c) => c.id === 'schools') || fallback;
  }
  if (norm.includes('church') || norm.includes('ministry')) {
    return categories.find((c) => c.id === 'churches') || fallback;
  }
  if (norm.includes('house') || norm.includes('family') || norm.includes('home')) {
    return categories.find((c) => c.id === 'households') || fallback;
  }
  if (norm.includes('follow') || norm.includes('repair')) {
    return categories.find((c) => c.id === 'needs_followup') || fallback;
  }
  if (norm.includes('verif') || norm.includes('complet')) {
    return categories.find((c) => c.id === 'verified_complete') || fallback;
  }
  return fallback;
}

export function detectImportFormat(rawInput: string): ImportFormat {
  const trimmed = rawInput.trim();
  if (!trimmed) return 'unknown';

  if (
    trimmed.includes('<kml') ||
    trimmed.includes('<Placemark') ||
    (trimmed.startsWith('<?xml') && trimmed.toLowerCase().includes('placemark'))
  ) {
    return 'kml';
  }

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const obj = JSON.parse(trimmed);
      if (
        obj?.type === 'FeatureCollection' ||
        obj?.type === 'Feature' ||
        obj?.type === 'Point'
      ) {
        return 'geojson';
      }
    } catch {
      // fall through to other detectors
    }
  }

  if (/^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(trimmed)) {
    return 'google_maps_short_url';
  }

  if (/^https?:\/\/(?:www\.)?google\.[^/\s]+\/maps\/d\//i.test(trimmed)) {
    return 'google_my_maps_url';
  }

  if (/^https?:\/\/(?:www\.|maps\.)?google\.[^/\s]+\/maps/i.test(trimmed)) {
    return 'google_maps_url';
  }

  // Check if multi-line or single-line CSV with header row
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length >= 2) {
    const firstLower = lines[0].toLowerCase();
    const hasLatHeader = /(^|[,\t;"])\s*(lat|latitude|y|coord_lat)\s*([,\t;"]|$)/.test(firstLower);
    const hasLngHeader = /(^|[,\t;"])\s*(lng|lon|long|longitude|x|coord_lng)\s*([,\t;"]|$)/.test(firstLower);
    if (hasLatHeader && hasLngHeader) {
      return 'csv';
    }
  }

  // Otherwise check raw coordinate lines
  if (/[-+]?\d{1,2}\.\d+\s*[,;\s]\s*[-+]?\d{1,3}\.\d+/.test(trimmed)) {
    return 'latlng';
  }

  // Check if any line contains a Google Maps URL
  if (lines.some((l) => /https?:\/\/(?:www\.|maps\.)?google\.[^/\s]+\/maps/i.test(l))) {
    return 'google_maps_url';
  }

  return 'unknown';
}

export function extractLatLngFromString(line: string): {
  lat: number;
  lng: number;
  label?: string;
  warning?: string;
} | null {
  const cleaned = line.trim();
  if (!cleaned) return null;

  // Pattern: "13.525900, 105.968300" or "Name - 13.5259, 105.9683" or "13.5259, 105.9683, Name"
  const pairRegex = /([-+]?\d{1,3}(?:\.\d+)?)\s*[,;\t]\s*([-+]?\d{1,3}(?:\.\d+)?)/;
  const spacePairRegex = /([-+]?\d{1,3}\.\d+)\s+([-+]?\d{1,3}\.\d+)/;

  const match = cleaned.match(pairRegex) || cleaned.match(spacePairRegex);
  if (!match) return null;

  const num1 = Number.parseFloat(match[1]);
  const num2 = Number.parseFloat(match[2]);
  if (!Number.isFinite(num1) || !Number.isFinite(num2)) return null;

  if (!isValidLatLng(num1, num2)) {
    // Check if likely swapped (lng, lat)
    if (isValidLatLng(num2, num1)) {
      return {
        lat: num1,
        lng: num2,
        warning: 'Coordinates appear reversed (latitude must be between -90 and 90). Review before importing.',
      };
    }
    return {
      lat: num1,
      lng: num2,
      warning: 'Coordinates out of valid WGS84 range (latitude -90..90, longitude -180..180).',
    };
  }

  let warning: string | undefined;
  // Soft heuristic hint for Cambodia/SE Asia users accidentally pasting (lng, lat) where both < 90
  if (num1 > 90 && Math.abs(num2) <= 90) {
    warning = 'Possible swapped latitude/longitude order.';
  }

  const before = cleaned.slice(0, match.index ?? 0).replace(/[-–—:,;\s]+$/, '').trim();
  const after = cleaned
    .slice((match.index ?? 0) + match[0].length)
    .replace(/^[-–—:,;\s]+/, '')
    .trim();
  const label = after || before || undefined;

  return { lat: num1, lng: num2, label, warning };
}

export function extractFromGoogleMapsUrl(rawUrl: string): {
  lat: number;
  lng: number;
  name?: string;
  isMapCenterOnly: boolean;
  flag?: string;
} | null {
  let url: URL;
  try {
    url = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  // Extract place name from /place/<NAME>/
  let placeName: string | undefined;
  const placeMatch = url.pathname.match(/\/place\/([^/@]+)/);
  if (placeMatch?.[1]) {
    try {
      placeName = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
    } catch {
      placeName = placeMatch[1].replace(/\+/g, ' ').trim();
    }
  }

  // Priority 1: Exact pinned coordinates !3d<lat>!4d<lng>
  const exactPin = rawUrl.match(/!3d([-+]?\d+\.\d+)!4d([-+]?\d+\.\d+)/);
  if (exactPin) {
    const lat = Number.parseFloat(exactPin[1]);
    const lng = Number.parseFloat(exactPin[2]);
    if (isValidLatLng(lat, lng)) {
      return { lat, lng, name: placeName, isMapCenterOnly: false };
    }
  }

  // Priority 2: Query parameter ?q=lat,lng or ?query=lat,lng or ?ll=lat,lng
  for (const param of ['q', 'query', 'll', 'destination', 'center']) {
    const val = url.searchParams.get(param);
    if (val) {
      const m = val.match(/^\s*([-+]?\d{1,2}\.\d+)\s*,\s*([-+]?\d{1,3}\.\d+)/);
      if (m) {
        const lat = Number.parseFloat(m[1]);
        const lng = Number.parseFloat(m[2]);
        if (isValidLatLng(lat, lng)) {
          const isCenter = param === 'center';
          return {
            lat,
            lng,
            name: placeName,
            isMapCenterOnly: isCenter,
            flag: isCenter
              ? 'Extracted from map center parameter — verify exact pin position.'
              : undefined,
          };
        }
      }
    }
  }

  // Priority 3: Path @lat,lng (map viewport center — MUST flag for review!)
  const atMatch = url.pathname.match(/@([-+]?\d{1,2}\.\d+),([-+]?\d{1,3}\.\d+)/);
  if (atMatch) {
    const lat = Number.parseFloat(atMatch[1]);
    const lng = Number.parseFloat(atMatch[2]);
    if (isValidLatLng(lat, lng)) {
      return {
        lat,
        lng,
        name: placeName,
        isMapCenterOnly: true,
        flag: 'Map viewport center (@lat,lng) URL — verify pin position before relying on it.',
      };
    }
  }

  return null;
}

/** RFC 4180 CSV parser supporting quoted fields, embedded commas, and newlines */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const sampleLines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 10);
  const tally = (delim: string) =>
    sampleLines.reduce((sum, l) => sum + (l.split(delim).length - 1), 0);
  const tabs = tally('\t');
  const semis = tally(';');
  const commas = tally(',');
  const delimiter = tabs > commas && tabs >= semis ? '\t' : semis > commas ? ';' : ',';

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const next = text[i + 1];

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

function decodeXmlEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function stripHtmlTags(str: string): string {
  return str.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').trim();
}

interface KmlResolvedStyle {
  iconColor?: string;
  iconHref?: string;
  iconKey?: CategoryIconKey;
  lineColor?: string;
  lineWidth?: number;
  lineOpacity?: number;
  polyColor?: string;
  polyFillOpacity?: number;
  polyFill?: boolean;
}

function parseKmlColorWithAlpha(
  input: string | undefined | null,
  fallbackHex: string,
): { hex: string; opacity: number } {
  if (!input) return { hex: fallbackHex, opacity: 1 };
  const cleaned = input.trim();
  if (/^[0-9a-fA-F]{8}$/.test(cleaned)) {
    const a = Number.parseInt(cleaned.slice(0, 2), 16) / 255;
    const b = cleaned.slice(2, 4);
    const g = cleaned.slice(4, 6);
    const r = cleaned.slice(6, 8);
    return {
      hex: `#${r}${g}${b}`.toUpperCase(),
      opacity: Number.isFinite(a) ? Math.max(0.05, Math.min(1, Number(a.toFixed(2)))) : 1,
    };
  }
  return { hex: normalizeHexColor(cleaned, fallbackHex), opacity: 1 };
}

function inferIconFromKmlHint(styleId: string, iconHref?: string): CategoryIconKey | undefined {
  const combined = `${styleId} ${iconHref || ''}`.toLowerCase();
  if (!combined.trim()) return undefined;
  if (combined.includes('star') || /-1502-|-1845-/.test(combined)) return 'star';
  if (combined.includes('home') || combined.includes('house') || /-1729-|-1603-/.test(combined)) return 'home';
  if (combined.includes('school') || combined.includes('grad') || combined.includes('edu') || /-1860-|-1792-/.test(combined)) return 'graduation-cap';
  if (combined.includes('church') || combined.includes('worship') || /-1670-|-1758-/.test(combined)) return 'church';
  if (combined.includes('water') || combined.includes('drop') || combined.includes('well') || /-1898-|-1895-/.test(combined)) return 'droplet';
  if (combined.includes('flag') || /-1594-/.test(combined)) return 'flag';
  if (combined.includes('warn') || combined.includes('caution') || combined.includes('alert') || /-1507-/.test(combined)) return 'alert-triangle';
  if (combined.includes('building') || combined.includes('office') || /-1535-|-1723-/.test(combined)) return 'building-2';
  if (combined.includes('circle') || combined.includes('dot') || /-1739-/.test(combined)) return 'circle';
  if (combined.includes('square') || /-1740-/.test(combined)) return 'square';
  if (combined.includes('bookmark') || /-1528-/.test(combined)) return 'bookmark';
  if (combined.includes('check') || /-1546-/.test(combined)) return 'check-circle';
  if (combined.includes('compass')) return 'compass';
  if (combined.includes('blank_maps') || /-1899-/.test(combined)) return 'map-pin';
  return undefined;
}

function extractColorFromStyleId(styleId: string): string | null {
  const m = styleId.match(/(?:icon|line|poly)-\d+-([0-9a-fA-F]{6})|(?:line|poly)-([0-9a-fA-F]{6})(?:-|$)/i);
  const hex = m?.[1] || m?.[2];
  return hex ? `#${hex.toUpperCase()}` : null;
}

function extractKmlStyles(kmlText: string, fallbackColor: string): Map<string, KmlResolvedStyle> {
  const rawStyles = new Map<string, KmlResolvedStyle>();
  const styleRegex = /<Style\s+[^>]*id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/Style>/gi;
  let styleMatch: RegExpExecArray | null;
  while ((styleMatch = styleRegex.exec(kmlText)) !== null) {
    const id = styleMatch[1];
    const body = styleMatch[2];
    const iconBlock = body.match(/<IconStyle\b[^>]*>([\s\S]*?)<\/IconStyle>/i)?.[1] || '';
    const lineBlock = body.match(/<LineStyle\b[^>]*>([\s\S]*?)<\/LineStyle>/i)?.[1] || '';
    const polyBlock = body.match(/<PolyStyle\b[^>]*>([\s\S]*?)<\/PolyStyle>/i)?.[1] || '';

    const iconColorRaw = iconBlock.match(/<color>\s*([0-9a-fA-F]{6,8})\s*<\/color>/i)?.[1];
    const iconHref = iconBlock.match(/<href[^>]*>([\s\S]*?)<\/href>/i)?.[1]?.trim();
    const lineColorRaw = lineBlock.match(/<color>\s*([0-9a-fA-F]{6,8})\s*<\/color>/i)?.[1];
    const lineWidthRaw = lineBlock.match(/<width>\s*([0-9.]+)\s*<\/width>/i)?.[1];
    const polyColorRaw = polyBlock.match(/<color>\s*([0-9a-fA-F]{6,8})\s*<\/color>/i)?.[1];
    const polyFillRaw = polyBlock.match(/<fill>\s*([01])\s*<\/fill>/i)?.[1];

    const fallbackHex = extractColorFromStyleId(id) || fallbackColor;
    const iconParsed = iconColorRaw ? parseKmlColorWithAlpha(iconColorRaw, fallbackHex) : null;
    const lineParsed = lineColorRaw ? parseKmlColorWithAlpha(lineColorRaw, fallbackHex) : null;
    const polyParsed = polyColorRaw ? parseKmlColorWithAlpha(polyColorRaw, fallbackHex) : null;

    const entry: KmlResolvedStyle = {
      iconColor: iconParsed?.hex || extractColorFromStyleId(id) || undefined,
      iconHref,
      iconKey: inferIconFromKmlHint(id, iconHref),
      lineColor: lineParsed?.hex || extractColorFromStyleId(id) || undefined,
      lineOpacity: lineParsed?.opacity,
      lineWidth: lineWidthRaw ? Math.max(1, Math.min(10, Number.parseFloat(lineWidthRaw))) : undefined,
      polyColor: polyParsed?.hex,
      polyFillOpacity: polyParsed?.opacity,
      polyFill: polyFillRaw === '0' ? false : true,
    };
    rawStyles.set(id, entry);
    rawStyles.set(`#${id}`, entry);
  }

  // Resolve Google My Maps <StyleMap id="..."> -> normal <Pair><styleUrl>
  const styleMapRegex = /<StyleMap\s+[^>]*id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/StyleMap>/gi;
  let smMatch: RegExpExecArray | null;
  while ((smMatch = styleMapRegex.exec(kmlText)) !== null) {
    const id = smMatch[1];
    const body = smMatch[2];
    const pairs = Array.from(body.matchAll(/<Pair\b[^>]*>([\s\S]*?)<\/Pair>/gi));
    const normalPair =
      pairs.find((p) => /<key>\s*normal\s*<\/key>/i.test(p[1])) || pairs[0];
    const targetUrl = normalPair?.[1].match(/<styleUrl[^>]*>([\s\S]*?)<\/styleUrl>/i)?.[1];
    const cleanTarget = targetUrl ? decodeXmlEntities(targetUrl) : '';
    const resolved =
      rawStyles.get(cleanTarget) || rawStyles.get(cleanTarget.replace(/^#/, ''));
    if (resolved) {
      rawStyles.set(id, resolved);
      rawStyles.set(`#${id}`, resolved);
    } else {
      const idHex = extractColorFromStyleId(id);
      if (idHex) {
        const fallbackEntry: KmlResolvedStyle = {
          iconColor: idHex,
          lineColor: idHex,
          iconKey: inferIconFromKmlHint(id),
        };
        rawStyles.set(id, fallbackEntry);
        rawStyles.set(`#${id}`, fallbackEntry);
      }
    }
  }

  return rawStyles;
}

function parseKmlCoordinateTupleList(raw: string): [number, number][] {
  const coords: [number, number][] = [];
  const tokens = decodeXmlEntities(raw).split(/\s+/).filter(Boolean);
  for (const tok of tokens) {
    const parts = tok.split(',').map((p) => Number.parseFloat(p.trim()));
    const lng = parts[0];
    const lat = parts[1];
    if (isValidLatLng(lat, lng)) {
      coords.push([lat, lng]);
    }
  }
  return coords;
}

interface ScannedKmlPlacemark {
  body: string;
  folderName?: string;
}

function scanKmlStructure(kmlText: string): {
  documentName?: string;
  documentDescription?: string;
  layerNames: string[];
  layerVisibility: Record<string, boolean>;
  placemarks: ScannedKmlPlacemark[];
} {
  // Mask CDATA sections with space-padded placeholders ONLY when locating structural tags
  // while reading substrings cleanly from original kmlText.
  const tagRegex = /<!\[CDATA\[[\s\S]*?\]\]>|<(\/?)(Folder|Placemark)\b[^>]*>/gi;
  const folderStack: Array<{
    name: string;
    visible: boolean;
    resolvedMeta: boolean;
    hasChildFolder: boolean;
    hasDirectPlacemark: boolean;
    fullPath: string;
  }> = [];
  const layerNames: string[] = [];
  const seenLayers = new Set<string>();
  const layerVisibility: Record<string, boolean> = {};
  const placemarks: ScannedKmlPlacemark[] = [];
  let placemarkStart = -1;
  let placemarkBodyStart = -1;
  let match: RegExpExecArray | null;

  // Document-level name & description (before first Folder or Placemark)
  const docOpen = kmlText.match(/<Document\b[^>]*>/i);
  const firstChildIdx = kmlText.search(/<(Folder|Placemark)\b/i);
  let documentName: string | undefined;
  let documentDescription: string | undefined;
  if (docOpen && docOpen.index !== undefined) {
    const docHeaderEnd = firstChildIdx > docOpen.index ? firstChildIdx : kmlText.length;
    const docHeader = kmlText.slice(docOpen.index, docHeaderEnd);
    const dn = docHeader.match(/<name[^>]*>([\s\S]*?)<\/name>/i)?.[1];
    const dd = docHeader.match(/<description[^>]*>([\s\S]*?)<\/description>/i)?.[1];
    if (dn) documentName = stripHtmlTags(decodeXmlEntities(dn)).slice(0, 120) || undefined;
    if (dd) documentDescription = stripHtmlTags(decodeXmlEntities(dd)).slice(0, 500) || undefined;
  }

  let lastFolderOpenEnd = -1;
  const resolveTopFolderMeta = (upToIdx: number) => {
    const top = folderStack[folderStack.length - 1];
    if (!top || top.resolvedMeta || lastFolderOpenEnd < 0) return;
    const headerSlice = kmlText.slice(lastFolderOpenEnd, Math.max(lastFolderOpenEnd, upToIdx));
    const nm = headerSlice.match(/<name[^>]*>([\s\S]*?)<\/name>/i)?.[1];
    const vis = headerSlice.match(/<visibility[^>]*>\s*([01])\s*<\/visibility>/i)?.[1];
    top.name = nm ? stripHtmlTags(decodeXmlEntities(nm)).slice(0, 120) : top.name;
    top.visible = vis === '0' ? false : true;
    top.resolvedMeta = true;
    top.fullPath = folderStack.map((f) => f.name).filter(Boolean).join(' / ');
    if (top.fullPath) {
      layerVisibility[top.fullPath] = folderStack.every((f) => f.visible);
    }
  };

  while ((match = tagRegex.exec(kmlText)) !== null) {
    if (match[0].startsWith('<![CDATA[')) continue;
    const isClose = match[1] === '/';
    const tagName = match[2].toLowerCase();

    if (tagName === 'folder') {
      if (!isClose && placemarkStart === -1) {
        resolveTopFolderMeta(match.index);
        if (folderStack.length > 0) {
          folderStack[folderStack.length - 1].hasChildFolder = true;
        }
        folderStack.push({
          name: `Layer ${folderStack.length + 1}`,
          visible: true,
          resolvedMeta: false,
          hasChildFolder: false,
          hasDirectPlacemark: false,
          fullPath: '',
        });
        lastFolderOpenEnd = match.index + match[0].length;
      } else if (isClose && placemarkStart === -1 && folderStack.length > 0) {
        resolveTopFolderMeta(match.index);
        const closed = folderStack.pop()!;
        // Include leaf folders (even empty ones) and any parent folder that directly holds placemarks;
        // pure wrapper group folders won't create duplicate empty layers.
        if (closed.fullPath && (!closed.hasChildFolder || closed.hasDirectPlacemark)) {
          if (!seenLayers.has(closed.fullPath)) {
            seenLayers.add(closed.fullPath);
            layerNames.push(closed.fullPath);
          }
        }
        lastFolderOpenEnd = -1;
      }
    } else if (tagName === 'placemark') {
      if (!isClose && placemarkStart === -1) {
        resolveTopFolderMeta(match.index);
        if (folderStack.length > 0) {
          folderStack[folderStack.length - 1].hasDirectPlacemark = true;
        }
        placemarkStart = match.index;
        placemarkBodyStart = match.index + match[0].length;
      } else if (isClose && placemarkStart !== -1) {
        const body = kmlText.slice(placemarkBodyStart, match.index);
        const fullPath = folderStack.map((f) => f.name).filter(Boolean).join(' / ') || undefined;
        placemarks.push({ body, folderName: fullPath });
        placemarkStart = -1;
        placemarkBodyStart = -1;
      }
    }
  }

  return { documentName, documentDescription, layerNames, layerVisibility, placemarks };
}

function parseKmlPure(
  kmlText: string,
  source: CoordinateSource,
  categories: CategoryDefinition[],
  defaultCategoryId: string,
  includeVectors = false,
): {
  points: Omit<ParsedImportPoint, 'isDuplicate' | 'duplicateOfName' | 'selected'>[];
  vectors: ParsedImportVector[];
  documentName?: string;
  documentDescription?: string;
  layerNames: string[];
  layerVisibility: Record<string, boolean>;
  skipped: SkippedImportItem[];
  skippedNonPointGeometries: number;
} {
  const defaultCat =
    categories.find((c) => c.id === defaultCategoryId) || categories[0];

  const stylesById = extractKmlStyles(kmlText, defaultCat.color);
  const structure = scanKmlStructure(kmlText);

  const points: Omit<ParsedImportPoint, 'isDuplicate' | 'duplicateOfName' | 'selected'>[] = [];
  const vectors: ParsedImportVector[] = [];
  const skipped: SkippedImportItem[] = [];
  let skippedNonPointGeometries = 0;

  structure.placemarks.forEach((entry, idx) => {
    const index = idx + 1;
    const pm = entry.body;
    const nameMatch = pm.match(/<name[^>]*>([\s\S]*?)<\/name>/i);
    const descMatch = pm.match(/<description[^>]*>([\s\S]*?)<\/description>/i);
    const styleUrlMatch = pm.match(/<styleUrl[^>]*>([\s\S]*?)<\/styleUrl>/i);

    const name = nameMatch ? stripHtmlTags(decodeXmlEntities(nameMatch[1])) : `Imported Point ${index}`;
    const description = descMatch ? stripHtmlTags(decodeXmlEntities(descMatch[1])) : '';
    const styleUrl = styleUrlMatch ? decodeXmlEntities(styleUrlMatch[1]) : '';
    const resolvedStyle =
      stylesById.get(styleUrl) || stylesById.get(styleUrl.replace(/^#/, ''));
    const styleIdFallbackHex = extractColorFromStyleId(styleUrl);

    // Inline <Style> inside Placemark (if present)
    const inlineIconColorRaw = pm.match(/<IconStyle\b[^>]*>[\s\S]*?<color>\s*([0-9a-fA-F]{6,8})\s*<\/color>/i)?.[1];
    const inlineIconHref = pm.match(/<IconStyle\b[^>]*>[\s\S]*?<href[^>]*>([\s\S]*?)<\/href>/i)?.[1]?.trim();
    const inlineLineColorRaw = pm.match(/<LineStyle\b[^>]*>[\s\S]*?<color>\s*([0-9a-fA-F]{6,8})\s*<\/color>/i)?.[1];
    const inlineLineWidthRaw = pm.match(/<LineStyle\b[^>]*>[\s\S]*?<width>\s*([0-9.]+)\s*<\/width>/i)?.[1];
    const inlinePolyColorRaw = pm.match(/<PolyStyle\b[^>]*>[\s\S]*?<color>\s*([0-9a-fA-F]{6,8})\s*<\/color>/i)?.[1];

    // Check ExtendedData key/value pairs (keep original labels for customFields)
    const extData: Record<string, string> = {};
    const extRaw: Record<string, string> = {};
    const dataRegex = /<Data\s+[^>]*name=["']([^"']+)["'][^>]*>[\s\S]*?<value[^>]*>([\s\S]*?)<\/value>[\s\S]*?<\/Data>/gi;
    let dMatch: RegExpExecArray | null;
    while ((dMatch = dataRegex.exec(pm)) !== null) {
      const origKey = dMatch[1].trim();
      const val = stripHtmlTags(decodeXmlEntities(dMatch[2]));
      extData[origKey.toLowerCase()] = val;
      extRaw[origKey] = val;
    }
    const simpleDataRegex = /<SimpleData\s+[^>]*name=["']([^"']+)["'][^>]*>([\s\S]*?)<\/SimpleData>/gi;
    while ((dMatch = simpleDataRegex.exec(pm)) !== null) {
      const origKey = dMatch[1].trim();
      const val = stripHtmlTags(decodeXmlEntities(dMatch[2]));
      extData[origKey.toLowerCase()] = val;
      extRaw[origKey] = val;
    }

    const layerName =
      entry.folderName ||
      (extData.layer ? extData.layer.trim() : '') ||
      (extData.layer_name ? extData.layer_name.trim() : '') ||
      undefined;
    if (layerName && !structure.layerNames.includes(layerName)) {
      structure.layerNames.push(layerName);
      if (!(layerName in structure.layerVisibility)) {
        structure.layerVisibility[layerName] = true;
      }
    }

    const catHint = extData.category || extData.type || extData.layer || layerName;
    const cat = resolveCategoryFromHint(catHint, categories, defaultCategoryId);

    const reservedKmlKeys = new Set([
      'category', 'type', 'layer', 'layer_name', 'icon', 'color', 'status', 'verification_status',
      'coordinate_source', 'accuracy_meters', 'photo_count', 'created_at', 'updated_at', 'id',
      'village', 'commune', 'district', 'province', 'place', 'address',
      'notes', 'survey_date', 'date', 'staff', 'responsible_staff',
    ]);
    const customFields: CustomFieldValues = {};
    for (const [k, v] of Object.entries(extRaw)) {
      if (!reservedKmlKeys.has(k.toLowerCase()) && v.length > 0) {
        customFields[k.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || k] = v;
      }
    }

    // Extract Points, LineStrings, and Polygons (including inside MultiGeometry)
    const pointBlocks = Array.from(pm.matchAll(/<Point\b[^>]*>([\s\S]*?)<\/Point>/gi));
    const lineBlocks = Array.from(pm.matchAll(/<LineString\b[^>]*>([\s\S]*?)<\/LineString>/gi));
    const polyBlocks = Array.from(pm.matchAll(/<Polygon\b[^>]*>([\s\S]*?)<\/Polygon>/gi));

    let importedAnything = false;

    if (pointBlocks.length > 0) {
      const resolvedIconHex = inlineIconColorRaw
        ? parseKmlColorWithAlpha(inlineIconColorRaw, cat.color).hex
        : resolvedStyle?.iconColor || styleIdFallbackHex || cat.color;
      const resolvedColor = normalizeHexColor(extData.color || resolvedIconHex, cat.color);
      const validIconKeys = new Set<CategoryIconKey>([
        'map-pin', 'droplet', 'graduation-cap', 'church', 'home', 'alert-triangle',
        'check-circle', 'flag', 'star', 'circle', 'square', 'building-2', 'compass', 'bookmark',
      ]);
      const dataIconKey = extData.icon && validIconKeys.has(extData.icon as CategoryIconKey)
        ? (extData.icon as CategoryIconKey)
        : undefined;
      const resolvedIconKey =
        dataIconKey || inferIconFromKmlHint(styleUrl, inlineIconHref) || resolvedStyle?.iconKey;

      pointBlocks.forEach((ptMatch, ptIdx) => {
        const coordMatch = ptMatch[1].match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i);
        if (!coordMatch) {
          skipped.push({ reason: 'Missing <coordinates> element', rawSnippet: name });
          return;
        }
        const rawCoord = decodeXmlEntities(coordMatch[1]).split(/\s+/)[0] || '';
        const parts = rawCoord.split(',').map((p) => Number.parseFloat(p.trim()));
        const lng = parts[0];
        const lat = parts[1];

        if (!isValidLatLng(lat, lng)) {
          skipped.push({
            reason: 'Invalid WGS84 coordinates in KML (expected lng,lat)',
            rawSnippet: `${name}: ${rawCoord}`,
          });
          return;
        }

        importedAnything = true;
        points.push({
          tempId: `kml-${index}-${ptIdx}-${Math.random().toString(36).slice(2, 7)}`,
          name: (pointBlocks.length > 1 ? `${name} (${ptIdx + 1})` : name).slice(0, 160),
          lat,
          lng,
          coordinateSource: source,
          categoryId: cat.id,
          color: resolvedColor,
          iconKey: resolvedIconKey,
          layerName,
          status: normalizeStatus(extData.status || extData.verification_status),
          village: extData.village || '',
          commune: extData.commune || '',
          district: extData.district || '',
          province: extData.province || '',
          placeDescription: extData.place || extData.address || '',
          notes: extData.notes || description,
          surveyDate: extData.survey_date || extData.date || '',
          responsibleStaff: extData.staff || extData.responsible_staff || '',
          customFields: Object.keys(customFields).length > 0 ? customFields : undefined,
          flags: [],
        });
      });
    }

    if (includeVectors && (lineBlocks.length > 0 || polyBlocks.length > 0)) {
      const lineParsed = inlineLineColorRaw
        ? parseKmlColorWithAlpha(inlineLineColorRaw, defaultCat.color)
        : null;
      const polyParsed = inlinePolyColorRaw
        ? parseKmlColorWithAlpha(inlinePolyColorRaw, defaultCat.color)
        : null;

      const lineColor = normalizeHexColor(
        extData.color || lineParsed?.hex || resolvedStyle?.lineColor || styleIdFallbackHex,
        '#0F766E',
      );
      const strokeWidth = inlineLineWidthRaw
        ? Math.max(1, Math.min(10, Number.parseFloat(inlineLineWidthRaw)))
        : resolvedStyle?.lineWidth || 3;
      const opacity = lineParsed?.opacity ?? resolvedStyle?.lineOpacity ?? 1;

      lineBlocks.forEach((lnMatch, lnIdx) => {
        const coordRaw = lnMatch[1].match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i)?.[1];
        if (!coordRaw) return;
        const coords = parseKmlCoordinateTupleList(coordRaw);
        if (coords.length < 2) {
          skipped.push({ reason: 'KML LineString needs at least 2 valid coordinates', rawSnippet: name });
          return;
        }
        importedAnything = true;
        vectors.push({
          tempId: `kml-ln-${index}-${lnIdx}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'line',
          name: (lineBlocks.length > 1 ? `${name} (${lnIdx + 1})` : name).slice(0, 160),
          notes: extData.notes || description,
          coordinates: coords,
          color: lineColor,
          strokeWidth,
          fillOpacity: 0,
          opacity,
          layerName,
          customFields: Object.keys(customFields).length > 0 ? customFields : undefined,
        });
      });

      polyBlocks.forEach((plMatch, plIdx) => {
        const outerRaw =
          plMatch[1].match(/<outerBoundaryIs\b[^>]*>[\s\S]*?<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i)?.[1] ||
          plMatch[1].match(/<coordinates[^>]*>([\s\S]*?)<\/coordinates>/i)?.[1];
        if (!outerRaw) return;
        const coords = parseKmlCoordinateTupleList(outerRaw);
        if (coords.length < 3) {
          skipped.push({ reason: 'KML Polygon needs at least 3 valid coordinates', rawSnippet: name });
          return;
        }
        // Strip closing duplicate vertex if KML repeats first point at end
        if (
          coords.length > 3 &&
          coords[0][0] === coords[coords.length - 1][0] &&
          coords[0][1] === coords[coords.length - 1][1]
        ) {
          coords.pop();
        }
        const fillColor = normalizeHexColor(
          polyParsed?.hex || resolvedStyle?.polyColor || lineColor,
          lineColor,
        );
        const fillOpacity =
          resolvedStyle?.polyFill === false
            ? 0
            : polyParsed?.opacity ?? resolvedStyle?.polyFillOpacity ?? 0.25;
        importedAnything = true;
        vectors.push({
          tempId: `kml-pl-${index}-${plIdx}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'polygon',
          name: (polyBlocks.length > 1 ? `${name} (${plIdx + 1})` : name).slice(0, 160),
          notes: extData.notes || description,
          coordinates: coords,
          color: lineColor,
          fillColor,
          strokeWidth,
          fillOpacity,
          opacity,
          layerName,
          customFields: Object.keys(customFields).length > 0 ? customFields : undefined,
        });
      });
    } else if (!includeVectors && pointBlocks.length === 0 && (lineBlocks.length > 0 || polyBlocks.length > 0)) {
      skippedNonPointGeometries += 1;
      skipped.push({
        reason: 'Line or polygon geometry skipped (only point placemarks are imported)',
        rawSnippet: name,
      });
      return;
    }

    if (!importedAnything && pointBlocks.length === 0 && lineBlocks.length === 0 && polyBlocks.length === 0) {
      skipped.push({
        reason: 'Placemark has no Point, LineString, or Polygon coordinates',
        rawSnippet: name,
      });
    }
  });

  return {
    points,
    vectors,
    documentName: structure.documentName,
    documentDescription: structure.documentDescription,
    layerNames: structure.layerNames,
    layerVisibility: structure.layerVisibility,
    skipped,
    skippedNonPointGeometries,
  };
}

function applyDuplicateFlags(
  points: Omit<ParsedImportPoint, 'isDuplicate' | 'duplicateOfName' | 'selected'>[],
  existingLocations: LocationRecord[],
): ParsedImportPoint[] {
  // O(n) exact-coordinate duplicate check (~1m cell). Never auto-blocks or unchecks close points
  // (e.g. nearby houses or old/new hand pumps stay selected: true by default).
  const bucketKey = (lat: number, lng: number) => `${Math.round(lat * 1e5)},${Math.round(lng * 1e5)}`;
  const existingBuckets = new Map<string, string>();
  for (const loc of existingLocations) {
    if (loc.deletedAt) continue;
    const key = bucketKey(loc.lat, loc.lng);
    if (!existingBuckets.has(key)) existingBuckets.set(key, loc.name);
  }
  const seenBuckets = new Map<string, string>();

  return points.map((pt) => {
    const key = bucketKey(pt.lat, pt.lng);
    const existingHit = existingBuckets.get(key);
    const earlierHit = seenBuckets.get(key);
    if (existingHit) {
      return {
        ...pt,
        isDuplicate: true,
        duplicateOfName: existingHit,
        flags: [...pt.flags, `Exact coordinate match with "${existingHit}" — still included`],
        selected: true,
      };
    }
    if (earlierHit) {
      return {
        ...pt,
        isDuplicate: true,
        duplicateOfName: earlierHit,
        flags: [...pt.flags, `Same coordinates as earlier item "${earlierHit}" — still included`],
        selected: true,
      };
    }
    seenBuckets.set(key, pt.name);
    return {
      ...pt,
      isDuplicate: false,
      duplicateOfName: undefined,
      selected: true,
    };
  });
}

export function parseImportInput(options: {
  rawText: string;
  forcedFormat?: ImportFormat;
  coordinateSourceOverride?: CoordinateSource;
  existingLocations: LocationRecord[];
  categories: CategoryDefinition[];
  defaultCategoryId: string;
  includeKmlVectors?: boolean;
}): ImportParseResult {
  const {
    rawText,
    forcedFormat,
    coordinateSourceOverride,
    existingLocations,
    categories,
    defaultCategoryId,
    includeKmlVectors = false,
  } = options;

  const trimmed = rawText.trim();
  const defaultCat =
    categories.find((c) => c.id === defaultCategoryId) || categories[0];

  if (!trimmed) {
    return {
      detectedFormat: 'unknown',
      points: [],
      skipped: [],
      skippedNonPointGeometries: 0,
      messages: ['Paste coordinates, a Google Maps link, KML, CSV, or GeoJSON to preview points.'],
    };
  }

  const format =
    forcedFormat && forcedFormat !== 'unknown'
      ? forcedFormat
      : detectImportFormat(trimmed);

  if (format === 'google_maps_short_url') {
    const firstUrl = trimmed.match(/https?:\/\/\S+/)?.[0] || trimmed;
    return {
      detectedFormat: format,
      points: [],
      skipped: [],
      skippedNonPointGeometries: 0,
      needsServerExpansion: firstUrl,
      messages: ['Short Google Maps link detected. Expanding redirect to extract coordinates…'],
    };
  }

  if (format === 'google_my_maps_url') {
    const firstUrl = trimmed.match(/https?:\/\/\S+/)?.[0] || trimmed;
    return {
      detectedFormat: format,
      points: [],
      skipped: [],
      skippedNonPointGeometries: 0,
      needsMyMapsFetch: firstUrl,
      messages: ['Google My Maps link detected. Attempting public KML import…'],
    };
  }

  let rawPoints: Omit<ParsedImportPoint, 'isDuplicate' | 'duplicateOfName' | 'selected'>[] = [];
  let vectors: ParsedImportVector[] = [];
  let documentName: string | undefined;
  let documentDescription: string | undefined;
  let layerNames: string[] | undefined;
  let layerVisibility: Record<string, boolean> | undefined;
  const skipped: SkippedImportItem[] = [];
  const messages: string[] = [];
  let skippedNonPointGeometries = 0;

  if (format === 'kml') {
    const source: CoordinateSource = coordinateSourceOverride || 'kml';
    const result = parseKmlPure(
      trimmed,
      source,
      categories,
      defaultCategoryId,
      includeKmlVectors,
    );
    rawPoints = result.points;
    vectors = result.vectors;
    documentName = result.documentName;
    documentDescription = result.documentDescription;
    layerNames = result.layerNames.length > 0 ? result.layerNames : undefined;
    layerVisibility =
      Object.keys(result.layerVisibility).length > 0 ? result.layerVisibility : undefined;
    skipped.push(...result.skipped);
    skippedNonPointGeometries = result.skippedNonPointGeometries;
    if (skippedNonPointGeometries > 0) {
      messages.push(
        `Skipped ${skippedNonPointGeometries} non-point KML ${skippedNonPointGeometries === 1 ? 'geometry' : 'geometries'} (lines/polygons).`,
      );
    }
    if (layerNames && layerNames.length > 0) {
      messages.push(
        `Detected ${layerNames.length} Google My Maps / KML ${layerNames.length === 1 ? 'layer' : 'layers'}: ${layerNames.slice(0, 6).join(', ')}${layerNames.length > 6 ? ` +${layerNames.length - 6} more` : ''}.`,
      );
    }
  } else if (format === 'geojson') {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed.name === 'string' && parsed.name.trim()) {
        documentName = parsed.name.trim().slice(0, 120);
      }
      if (typeof parsed.description === 'string' && parsed.description.trim()) {
        documentDescription = parsed.description.trim().slice(0, 500);
      }

      const detectedLayerNames: string[] = [];
      const seenLayerKeys = new Set<string>();
      const detectedLayerVis: Record<string, boolean> = {};
      const registerLayer = (rawName: unknown, visible?: boolean) => {
        if (typeof rawName !== 'string') return;
        const clean = rawName.trim();
        if (!clean) return;
        const key = clean.toLowerCase();
        if (!seenLayerKeys.has(key)) {
          seenLayerKeys.add(key);
          detectedLayerNames.push(clean);
        }
        if (typeof visible === 'boolean') {
          detectedLayerVis[clean] = visible;
        }
      };

      if (parsed.layerVisibility && typeof parsed.layerVisibility === 'object') {
        for (const [k, v] of Object.entries(parsed.layerVisibility as Record<string, unknown>)) {
          if (typeof v === 'boolean') {
            registerLayer(k, v);
          }
        }
      }
      if (Array.isArray(parsed.layers)) {
        for (const ly of parsed.layers) {
          if (typeof ly === 'string') {
            registerLayer(ly);
          } else if (ly && typeof ly === 'object' && typeof (ly as { name?: unknown }).name === 'string') {
            const obj = ly as { name: string; visible?: boolean };
            registerLayer(obj.name, typeof obj.visible === 'boolean' ? obj.visible : undefined);
          }
        }
      }

      const features =
        parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)
          ? parsed.features
          : parsed.type === 'Feature'
            ? [parsed]
            : parsed.type === 'Point'
              ? [{ type: 'Feature', geometry: parsed, properties: {} }]
              : [];

      const reservedGeoKeys = new Set([
        'id', 'name', 'title', 'category', 'type', 'layer', 'layername', 'layer_name',
        'layerid', 'layervisible', 'folder', 'icon', 'color', 'fillcolor', 'strokewidth',
        'fillopacity', 'opacity', 'status', 'coordinatesource', 'coordinate_source',
        'accuracymeters', 'accuracy_meters', 'photocount', 'photo_count',
        'createdat', 'created_at', 'updatedat', 'updated_at',
        'village', 'commune', 'district', 'province',
        'placedescription', 'place', 'address', 'notes', 'description',
        'surveydate', 'survey_date', 'responsiblestaff', 'staff',
      ]);

      const extractCustomFields = (props: Record<string, unknown>): CustomFieldValues | undefined => {
        const cf: CustomFieldValues = {};
        for (const [pk, pv] of Object.entries(props)) {
          if (reservedGeoKeys.has(pk.toLowerCase())) continue;
          if (pv === null || pv === undefined || pv === '') continue;
          const safeKey = pk.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || pk;
          cf[safeKey] = typeof pv === 'number' || typeof pv === 'boolean' ? pv : String(pv);
        }
        return Object.keys(cf).length > 0 ? cf : undefined;
      };

      const validIconKeys = new Set<CategoryIconKey>([
        'map-pin', 'droplet', 'graduation-cap', 'church', 'home', 'alert-triangle',
        'check-circle', 'flag', 'star', 'circle', 'square', 'building-2', 'compass', 'bookmark',
      ]);

      features.forEach((f: Record<string, unknown>, idx: number) => {
        const geom = f.geometry as { type?: string; coordinates?: unknown } | null;
        const props = (f.properties as Record<string, unknown>) || {};
        const name = String(props.name || props.title || `GeoJSON Feature ${idx + 1}`).trim();
        const rawLayer = props.layer || props.layerName || props.layer_name || props.folder;
        const layerName = typeof rawLayer === 'string' && rawLayer.trim() ? rawLayer.trim() : undefined;
        if (layerName) registerLayer(layerName);

        if (!geom || !Array.isArray(geom.coordinates)) {
          skippedNonPointGeometries += 1;
          skipped.push({
            reason: `Skipped GeoJSON ${geom?.type || 'missing'} geometry`,
            rawSnippet: name,
          });
          return;
        }

        if (geom.type === 'Point') {
          const lng = Number(geom.coordinates[0]);
          const lat = Number(geom.coordinates[1]);
          if (!isValidLatLng(lat, lng)) {
            skipped.push({
              reason: 'Invalid WGS84 coordinates in GeoJSON Point',
              rawSnippet: `${name}: [${geom.coordinates.slice(0, 2).join(', ')}]`,
            });
            return;
          }
          const cat = resolveCategoryFromHint(
            String(props.category || props.type || layerName || ''),
            categories,
            defaultCategoryId,
          );
          const iconKey =
            typeof props.icon === 'string' && validIconKeys.has(props.icon as CategoryIconKey)
              ? (props.icon as CategoryIconKey)
              : undefined;
          rawPoints.push({
            tempId: `gj-${idx}-${Math.random().toString(36).slice(2, 7)}`,
            name: name.slice(0, 160),
            lat,
            lng,
            coordinateSource: 'geojson',
            categoryId: cat.id,
            color: normalizeHexColor(String(props.color || ''), cat.color),
            iconKey,
            layerName,
            status: normalizeStatus(String(props.status || '')),
            village: String(props.village || ''),
            commune: String(props.commune || ''),
            district: String(props.district || ''),
            province: String(props.province || ''),
            placeDescription: String(props.placeDescription || props.place || props.address || ''),
            notes: String(props.notes || props.description || ''),
            surveyDate: String(props.surveyDate || props.survey_date || ''),
            responsibleStaff: String(props.responsibleStaff || props.staff || ''),
            customFields: extractCustomFields(props),
            flags: [],
          });
          return;
        }

        if (includeKmlVectors && geom.type === 'LineString') {
          const coords: [number, number][] = [];
          for (const pair of geom.coordinates as unknown[]) {
            if (!Array.isArray(pair)) continue;
            const lng = Number(pair[0]);
            const lat = Number(pair[1]);
            if (isValidLatLng(lat, lng)) coords.push([lat, lng]);
          }
          if (coords.length >= 2) {
            vectors.push({
              tempId: `gj-ln-${idx}-${Math.random().toString(36).slice(2, 7)}`,
              type: 'line',
              name: name.slice(0, 160),
              notes: String(props.notes || props.description || ''),
              coordinates: coords,
              color: normalizeHexColor(String(props.color || ''), '#0F766E'),
              strokeWidth: Number(props.strokeWidth) > 0 ? Number(props.strokeWidth) : 3,
              fillOpacity: 0,
              opacity: typeof props.opacity === 'number' ? props.opacity : 1,
              layerName,
              customFields: extractCustomFields(props),
            });
            return;
          }
        }

        if (includeKmlVectors && geom.type === 'Polygon') {
          const outer = Array.isArray(geom.coordinates[0]) ? (geom.coordinates[0] as unknown[]) : [];
          const coords: [number, number][] = [];
          for (const pair of outer) {
            if (!Array.isArray(pair)) continue;
            const lng = Number(pair[0]);
            const lat = Number(pair[1]);
            if (isValidLatLng(lat, lng)) coords.push([lat, lng]);
          }
          if (
            coords.length > 3 &&
            coords[0][0] === coords[coords.length - 1][0] &&
            coords[0][1] === coords[coords.length - 1][1]
          ) {
            coords.pop();
          }
          if (coords.length >= 3) {
            const color = normalizeHexColor(String(props.color || ''), '#0F766E');
            vectors.push({
              tempId: `gj-pl-${idx}-${Math.random().toString(36).slice(2, 7)}`,
              type: 'polygon',
              name: name.slice(0, 160),
              notes: String(props.notes || props.description || ''),
              coordinates: coords,
              color,
              fillColor: normalizeHexColor(String(props.fillColor || color), color),
              strokeWidth: Number(props.strokeWidth) > 0 ? Number(props.strokeWidth) : 2,
              fillOpacity: typeof props.fillOpacity === 'number' ? props.fillOpacity : 0.25,
              opacity: typeof props.opacity === 'number' ? props.opacity : 1,
              layerName,
              customFields: extractCustomFields(props),
            });
            return;
          }
        }

        skippedNonPointGeometries += 1;
        skipped.push({
          reason: `Skipped GeoJSON ${geom?.type || 'missing'} geometry (only Point features supported)`,
          rawSnippet: name,
        });
      });

      if (detectedLayerNames.length > 0) {
        layerNames = detectedLayerNames;
        messages.push(
          `Detected ${detectedLayerNames.length} GeoJSON ${detectedLayerNames.length === 1 ? 'layer' : 'layers'}: ${detectedLayerNames.slice(0, 6).join(', ')}${detectedLayerNames.length > 6 ? ` +${detectedLayerNames.length - 6} more` : ''}.`,
        );
      }
      if (Object.keys(detectedLayerVis).length > 0) {
        layerVisibility = detectedLayerVis;
      }
      if (skippedNonPointGeometries > 0) {
        messages.push(`Skipped ${skippedNonPointGeometries} non-point GeoJSON features.`);
      }
    } catch {
      skipped.push({ reason: 'Invalid JSON syntax in GeoJSON input', rawSnippet: trimmed.slice(0, 80) });
    }
  } else if (format === 'csv') {
    const rows = parseCsvRows(trimmed);
    if (rows.length < 2) {
      skipped.push({ reason: 'CSV must include a header row and at least one data row', rawSnippet: trimmed.slice(0, 80) });
    } else {
      const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_|_$/g, ''));
      const findCol = (aliases: string[]) => headers.findIndex((h) => aliases.includes(h));

      const latIdx = findCol(['lat', 'latitude', 'y', 'coord_lat', 'wgs84_lat']);
      const lngIdx = findCol(['lng', 'lon', 'long', 'longitude', 'x', 'coord_lng', 'wgs84_lng']);

      if (latIdx === -1 || lngIdx === -1) {
        skipped.push({
          reason: 'Could not detect latitude and longitude columns (use headers like lat, lng or latitude, longitude)',
          rawSnippet: rows[0].join(', '),
        });
      } else {
        const nameIdx = findCol(['name', 'location_name', 'title', 'label', 'site', 'site_name']);
        const layerIdx = findCol(['layer', 'layer_name', 'map_layer', 'layers', 'folder', 'folder_name']);
        const catIdx = findCol(['category', 'type', 'group']);
        const colorIdx = findCol(['color', 'pin_color', 'colour']);
        const statusIdx = findCol(['status', 'verification_status', 'verification', 'state']);
        const villageIdx = findCol(['village']);
        const communeIdx = findCol(['commune']);
        const districtIdx = findCol(['district']);
        const provinceIdx = findCol(['province']);
        const placeIdx = findCol(['place', 'address', 'place_description', 'location']);
        const notesIdx = findCol(['notes', 'note', 'description', 'comment', 'comments']);
        const dateIdx = findCol(['survey_date', 'surveydate', 'date']);
        const staffIdx = findCol(['staff', 'responsible_staff', 'responsiblestaff', 'surveyor', 'owner']);

        const csvLayers: string[] = [];
        const seenCsvLayers = new Set<string>();

        for (let r = 1; r < rows.length; r += 1) {
          const row = rows[r];
          const rawLat = row[latIdx] ?? '';
          const rawLng = row[lngIdx] ?? '';
          const lat = Number.parseFloat(rawLat);
          const lng = Number.parseFloat(rawLng);
          const name = (nameIdx >= 0 ? row[nameIdx] : '') || `CSV Row ${r}`;

          if (!rawLat || !rawLng || !isValidLatLng(lat, lng)) {
            skipped.push({
              reason: `Row ${r + 1}: Invalid or missing coordinates (${rawLat || 'blank'}, ${rawLng || 'blank'})`,
              rawSnippet: name,
            });
            continue;
          }

          const rawLayer = layerIdx >= 0 ? (row[layerIdx] || '').trim() : '';
          const layerName = rawLayer || undefined;
          if (layerName) {
            const lk = layerName.toLowerCase();
            if (!seenCsvLayers.has(lk)) {
              seenCsvLayers.add(lk);
              csvLayers.push(layerName);
            }
          }

          const cat = resolveCategoryFromHint(
            catIdx >= 0 ? row[catIdx] : layerName,
            categories,
            defaultCategoryId,
          );
          rawPoints.push({
            tempId: `csv-${r}-${Math.random().toString(36).slice(2, 7)}`,
            name: name.slice(0, 160),
            lat,
            lng,
            coordinateSource: 'csv',
            categoryId: cat.id,
            color: normalizeHexColor(colorIdx >= 0 ? row[colorIdx] : undefined, cat.color),
            layerName,
            status: normalizeStatus(statusIdx >= 0 ? row[statusIdx] : undefined),
            village: villageIdx >= 0 ? row[villageIdx] || '' : '',
            commune: communeIdx >= 0 ? row[communeIdx] || '' : '',
            district: districtIdx >= 0 ? row[districtIdx] || '' : '',
            province: provinceIdx >= 0 ? row[provinceIdx] || '' : '',
            placeDescription: placeIdx >= 0 ? row[placeIdx] || '' : '',
            notes: notesIdx >= 0 ? row[notesIdx] || '' : '',
            surveyDate: dateIdx >= 0 ? row[dateIdx] || '' : '',
            responsibleStaff: staffIdx >= 0 ? row[staffIdx] || '' : '',
            flags: [],
          });
        }

        if (csvLayers.length > 0) {
          layerNames = csvLayers;
          messages.push(
            `Detected ${csvLayers.length} CSV ${csvLayers.length === 1 ? 'layer' : 'layers'}: ${csvLayers.slice(0, 6).join(', ')}${csvLayers.length > 6 ? ` +${csvLayers.length - 6} more` : ''}.`,
          );
        }
      }
    }
  } else {
    // Line-by-line parser supporting mixed raw coordinates and Google Maps URLs
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    lines.forEach((line, idx) => {
      if (/^https?:\/\//i.test(line)) {
        const parsedUrl = extractFromGoogleMapsUrl(line);
        if (!parsedUrl) {
          skipped.push({
            reason: 'Could not extract coordinates from URL (paste exact pin link or lat, lng)',
            rawSnippet: line.slice(0, 90),
          });
          return;
        }
        rawPoints.push({
          tempId: `url-${idx}-${Math.random().toString(36).slice(2, 7)}`,
          name: parsedUrl.name || `Imported Pin ${idx + 1}`,
          lat: parsedUrl.lat,
          lng: parsedUrl.lng,
          coordinateSource: 'google_maps_url',
          categoryId: defaultCat.id,
          color: defaultCat.color,
          status: 'Unverified',
          village: '',
          commune: '',
          district: '',
          province: '',
          placeDescription: '',
          notes: '',
          surveyDate: '',
          responsibleStaff: '',
          flags: parsedUrl.flag ? [parsedUrl.flag] : [],
        });
        return;
      }

      const parsedCoord = extractLatLngFromString(line);
      if (!parsedCoord) {
        skipped.push({
          reason: 'Line did not match WGS84 decimal latitude, longitude format',
          rawSnippet: line.slice(0, 80),
        });
        return;
      }
      if (!isValidLatLng(parsedCoord.lat, parsedCoord.lng)) {
        skipped.push({
          reason: parsedCoord.warning || 'Coordinates out of valid WGS84 range (-90..90, -180..180)',
          rawSnippet: line.slice(0, 80),
        });
        return;
      }

      rawPoints.push({
        tempId: `ll-${idx}-${Math.random().toString(36).slice(2, 7)}`,
        name: parsedCoord.label || `Coordinate Pin ${idx + 1}`,
        lat: parsedCoord.lat,
        lng: parsedCoord.lng,
        coordinateSource: 'latlng_import',
        categoryId: defaultCat.id,
        color: defaultCat.color,
        status: 'Unverified',
        village: '',
        commune: '',
        district: '',
        province: '',
        placeDescription: '',
        notes: '',
        surveyDate: '',
        responsibleStaff: '',
        flags: parsedCoord.warning ? [parsedCoord.warning] : [],
      });
    });
  }

  const finalPoints = applyDuplicateFlags(rawPoints, existingLocations);

  // Collect custom column definitions from any customFields preserved in KML/GeoJSON
  const customKeyMap = new Map<string, CustomFieldDef>();
  const registerCustomFields = (fields?: CustomFieldValues) => {
    if (!fields) return;
    for (const [key, val] of Object.entries(fields)) {
      if (!customKeyMap.has(key)) {
        const label = key
          .replace(/_/g, ' ')
          .replace(/\b\w/g, (ch) => ch.toUpperCase());
        customKeyMap.set(key, {
          id: `cf-imp-${key}`,
          key,
          label,
          type: typeof val === 'number' ? 'number' : typeof val === 'boolean' ? 'checkbox' : 'short_text',
          required: false,
          hidden: false,
          order: customKeyMap.size,
        });
      }
    }
  };
  for (const pt of finalPoints) registerCustomFields(pt.customFields);
  for (const vec of vectors) registerCustomFields(vec.customFields);

  if (finalPoints.length === 0 && vectors.length === 0 && skipped.length === 0) {
    messages.push('No coordinates recognized. Check the input format and try again.');
  }

  return {
    detectedFormat: format,
    points: finalPoints,
    vectors: vectors.length > 0 ? vectors : undefined,
    documentName,
    documentDescription,
    layerNames,
    layerVisibility,
    skipped,
    skippedNonPointGeometries,
    messages,
    detectedCustomColumns: customKeyMap.size > 0 ? Array.from(customKeyMap.values()) : undefined,
  };
}
