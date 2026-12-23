import * as XLSX from 'xlsx';
import { CategoryDefinition, CustomFieldDef, CustomFieldValues, LocationRecord, MapLayer } from '../types/atlas';
import { buildLayerPathMap } from './exporters';

/** Read an .xlsx or .xls file into CSV text for unified validation and preview */
export async function parseXlsxFileToCsv(file: File): Promise<{ csvText: string; sheetName: string }> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('This spreadsheet contains no sheets.');
  }
  const sheet = workbook.Sheets[sheetName];
  const csvText = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
  return { csvText, sheetName };
}

/** Load workbook metadata and raw buffer once so users can switch sheets instantaneously */
export async function loadXlsxWorkbook(file: File): Promise<{
  buffer: ArrayBuffer;
  sheetNames: string[];
  firstSheetRows: string[][];
  sheetName: string;
}> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetNames = workbook.SheetNames;
  const sheetName = sheetNames[0];
  if (!sheetName) {
    throw new Error('This spreadsheet contains no sheets.');
  }
  const firstSheetRows = extractRowsFromWorkbook(workbook, sheetName);
  return { buffer, sheetNames, firstSheetRows, sheetName };
}

export function extractSheetRows(buffer: ArrayBuffer, sheetName: string): string[][] {
  const workbook = XLSX.read(buffer, { type: 'array' });
  return extractRowsFromWorkbook(workbook, sheetName);
}

function extractRowsFromWorkbook(workbook: XLSX.WorkBook, sheetName: string): string[][] {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];
  const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    blankrows: false,
    raw: false,
    defval: '',
  });
  return raw
    .map((row) => (Array.isArray(row) ? row.map((cell) => String(cell ?? '').trim()) : []))
    .filter((row) => row.some((c) => c.length > 0));
}

const RESERVED_XLSX_HEADERS = new Set([
  'ID',
  'Name',
  'Latitude',
  'Longitude',
  'Layer',
  'Category',
  'Color',
  'Status',
  'Notes',
  'Updated',
]);

function collectXlsxCustomColumns(
  locations: LocationRecord[],
  customFieldsDef: CustomFieldDef[],
  featureCustomFields: Record<string, CustomFieldValues>,
): Array<{ key: string; label: string }> {
  const cols: Array<{ key: string; label: string }> = [];
  const usedKeys = new Set<string>();
  const usedLabels = new Set<string>(RESERVED_XLSX_HEADERS);

  const register = (key: string, label: string) => {
    if (usedKeys.has(key)) return;
    usedKeys.add(key);
    let uniqueLabel = label.trim() || key;
    if (usedLabels.has(uniqueLabel)) {
      uniqueLabel = `${uniqueLabel} (${key})`;
    }
    usedLabels.add(uniqueLabel);
    cols.push({ key, label: uniqueLabel });
  };

  for (const f of customFieldsDef) {
    register(f.key, f.label);
  }
  for (const loc of locations) {
    const cf = featureCustomFields[loc.id];
    if (!cf) continue;
    for (const key of Object.keys(cf)) {
      register(key, key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
    }
  }
  return cols;
}

/** Export active locations + full layer paths + dynamic custom fields directly to an Excel .xlsx file */
export function exportLocationsToXlsx(
  filename: string,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  layers: MapLayer[],
  featureLayerMap: Record<string, string>,
  customFieldsDef: CustomFieldDef[],
  featureCustomFields: Record<string, CustomFieldValues>,
): void {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const layerPathMap = buildLayerPathMap(layers);
  const customCols = collectXlsxCustomColumns(locations, customFieldsDef, featureCustomFields);

  const rows = locations.map((loc) => {
    const customVals = featureCustomFields[loc.id] || {};
    const base: Record<string, string | number> = {
      ID: loc.id,
      Name: loc.name,
      Latitude: loc.lat,
      Longitude: loc.lng,
      Layer: layerPathMap.get(featureLayerMap[loc.id] || '') || '',
      Category: catMap.get(loc.categoryId) || loc.categoryId,
      Color: loc.color,
      Status: loc.status,
      Notes: loc.notes,
      Updated: loc.updatedAt,
    };
    for (const col of customCols) {
      const val = customVals[col.key];
      base[col.label] = Array.isArray(val) ? val.join(', ') : val === null || val === undefined ? '' : String(val);
    }
    return base;
  });

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Locations');
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

/** Non-blocking chunked Excel (.xlsx) export with progress updates */
export async function exportLocationsToXlsxAsync(
  filename: string,
  locations: LocationRecord[],
  categories: CategoryDefinition[],
  layers: MapLayer[],
  featureLayerMap: Record<string, string>,
  customFieldsDef: CustomFieldDef[],
  featureCustomFields: Record<string, CustomFieldValues>,
  onProgress?: (done: number, total: number, detail: string) => void,
): Promise<void> {
  const catMap = new Map(categories.map((c) => [c.id, c.name]));
  const layerPathMap = buildLayerPathMap(layers);
  const customCols = collectXlsxCustomColumns(locations, customFieldsDef, featureCustomFields);
  const rows: Record<string, string | number>[] = [];
  const total = locations.length;
  const chunkSize = 200;

  onProgress?.(0, total, 'Preparing rows…');
  for (let i = 0; i < total; i += chunkSize) {
    const slice = locations.slice(i, i + chunkSize);
    for (const loc of slice) {
      const customVals = featureCustomFields[loc.id] || {};
      const base: Record<string, string | number> = {
        ID: loc.id,
        Name: loc.name,
        Latitude: loc.lat,
        Longitude: loc.lng,
        Layer: layerPathMap.get(featureLayerMap[loc.id] || '') || '',
        Category: catMap.get(loc.categoryId) || loc.categoryId,
        Color: loc.color,
        Status: loc.status,
        Notes: loc.notes,
        Updated: loc.updatedAt,
      };
      for (const col of customCols) {
        const val = customVals[col.key];
        base[col.label] = Array.isArray(val)
          ? val.join(', ')
          : val === null || val === undefined
            ? ''
            : String(val);
      }
      rows.push(base);
    }
    onProgress?.(Math.min(i + slice.length, total), total, 'Building spreadsheet…');
    await new Promise((r) => setTimeout(r, 0));
  }

  onProgress?.(total, total, 'Generating .xlsx file…');
  await new Promise((r) => setTimeout(r, 0));
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Locations');
  XLSX.writeFile(workbook, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}
