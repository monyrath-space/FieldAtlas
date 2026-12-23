import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Cloud,
  FileUp,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { CategoryDefinition, CustomFieldDef, LocationRecord } from '../types/atlas';
import {
  formatCoord,
  ImportParseResult,
  parseImportInput,
  ParsedImportPoint,
  ParsedImportVector,
} from '../utils/geoParsers';
import {
  buildMappedImportPreview,
  ColumnMapping,
  detectColumnMapping,
  parseTabularText,
} from '../utils/smartImport';
import { extractKmlFromKmz, extractKmlFromKmzBuffer } from '../utils/kmzUnpack';
import { extractSheetRows, loadXlsxWorkbook } from '../utils/xlsxUtils';
import { formatBytes } from '../utils/imageUtils';
import { connectGoogleDrive, getDriveAccessToken, subscribeDriveStatus } from '../lib/firebase';
import {
  downloadDriveFileArrayBuffer,
  downloadDriveFileText,
  DriveAuthError,
  DriveFileSummary,
  listDriveImportableFiles,
} from '../lib/googleDrive';

export interface ImportProgressInfo {
  label: string;
  current: number;
  total: number;
}

export interface ImportConfirmExtras {
  vectors?: ParsedImportVector[];
  organizeByLayers?: boolean;
  layerNames?: string[];
  layerVisibility?: Record<string, boolean>;
}

export interface CreateProjectFromImportPayload {
  projectName: string;
  projectDescription: string;
  points: ParsedImportPoint[];
  vectors: ParsedImportVector[];
  customFieldDefs?: CustomFieldDef[];
  layerNames?: string[];
  layerVisibility?: Record<string, boolean>;
  organizeByLayers: boolean;
}

interface ImportModalProps {
  mapName: string;
  categories: CategoryDefinition[];
  defaultCategoryId: string;
  existingLocations: LocationRecord[];
  onConfirmImport: (
    points: ParsedImportPoint[],
    customFieldDefs?: CustomFieldDef[],
    onProgress?: (info: ImportProgressInfo) => void,
    extras?: ImportConfirmExtras,
  ) => Promise<void>;
  onStartBackgroundImport?: (
    points: ParsedImportPoint[],
    customFieldDefs?: CustomFieldDef[],
    sourceLabel?: string,
    extras?: ImportConfirmExtras,
  ) => void;
  createProjectMode?: {
    onCreateProjectFromImport: (payload: CreateProjectFromImportPayload) => Promise<void>;
  };
  onClose: () => void;
}

const FORMAT_LABELS: Record<string, string> = {
  latlng: 'WGS84 Coordinates',
  google_maps_url: 'Google Maps URL',
  google_maps_short_url: 'Short Google Maps Link',
  google_my_maps_url: 'Google My Maps Link',
  kml: 'KML Placemarks',
  csv: 'Spreadsheet / Table',
  geojson: 'GeoJSON Features',
  unknown: 'Unrecognized',
};

const PREVIEW_PAGE_SIZE = 100;

interface TabularSession {
  rows: string[][];
  mapping: ColumnMapping;
  sheetNames?: string[];
  activeSheet?: string;
  workbookBuffer?: ArrayBuffer;
  fileName?: string;
  coordinateSource: 'csv' | 'latlng_import';
}

export function ImportModal({
  mapName,
  categories,
  defaultCategoryId,
  existingLocations,
  onConfirmImport,
  onStartBackgroundImport,
  createProjectMode,
  onClose,
}: ImportModalProps) {
  const [rawText, setRawText] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<ImportParseResult | null>(null);
  const [tabular, setTabular] = useState<TabularSession | null>(null);
  const [showMappingControls, setShowMappingControls] = useState(true);
  const [previewLimit, setPreviewLimit] = useState(PREVIEW_PAGE_SIZE);
  const [parseProgress, setParseProgress] = useState<ImportProgressInfo | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportProgressInfo | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [deselectedIds, setDeselectedIds] = useState<Set<string>>(() => new Set());
  const [organizeByLayers, setOrganizeByLayers] = useState(true);
  const [projectTitleOverride, setProjectTitleOverride] = useState('');
  const [showDrivePicker, setShowDrivePicker] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveFileSummary[]>([]);
  const [driveQuery, setDriveQuery] = useState('');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveNeedsAuth, setDriveNeedsAuth] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return subscribeDriveStatus((snap) => {
      if (!snap.connected) {
        setDriveNeedsAuth(true);
        if (snap.status === 'expired' || snap.reason === 'missing_scope') {
          setDriveError(snap.detail);
        }
      } else {
        setDriveNeedsAuth(false);
      }
    });
  }, []);

  const applyParsedResult = (parsed: ImportParseResult, fallbackName?: string) => {
    setDeselectedIds(new Set());
    setPreviewLimit(PREVIEW_PAGE_SIZE);
    setOrganizeByLayers(true);
    if (createProjectMode) {
      const cleanFallback = (fallbackName || '')
        .replace(/\s*\(Google Drive\)$/i, '')
        .replace(/\.(kml|kmz|csv|tsv|xlsx|xls|geojson|json|txt)$/i, '')
        .trim();
      setProjectTitleOverride(
        parsed.documentName || cleanFallback || 'Imported Google My Maps Project',
      );
    }
    setResult(parsed);
  };

  // Build tabular preview reactively when user tweaks header row or column mappings
  const applyTabularSession = (
    session: TabularSession,
    extraMessage?: string,
  ) => {
    const preview = buildMappedImportPreview(session.rows, session.mapping, {
      existingLocations,
      categories,
      defaultCategoryId,
      coordinateSource: session.coordinateSource,
    });
    const messages = extraMessage ? [extraMessage, ...preview.messages] : preview.messages;
    setTabular(session);
    setDeselectedIds(new Set());
    setPreviewLimit(PREVIEW_PAGE_SIZE);
    setOrganizeByLayers(true);
    setResult({
      detectedFormat: 'csv',
      points: preview.points,
      layerNames: preview.layerNames.length > 0 ? preview.layerNames : undefined,
      skipped: preview.skipped,
      skippedNonPointGeometries: 0,
      messages,
      detectedCustomColumns: preview.customFieldDefs,
    });
  };

  const updateMapping = (patch: Partial<ColumnMapping>) => {
    if (!tabular) return;
    const nextMapping: ColumnMapping = { ...tabular.mapping, ...patch };
    applyTabularSession({ ...tabular, mapping: nextMapping });
  };

  const handleHeaderRowChange = (newHeaderRowIdx: number) => {
    if (!tabular) return;
    const redetected = detectColumnMapping(tabular.rows, newHeaderRowIdx);
    applyTabularSession({ ...tabular, mapping: redetected });
  };

  const handleSheetChange = (sheetName: string) => {
    if (!tabular?.workbookBuffer) return;
    setParseProgress({ label: `Loading sheet "${sheetName}"…`, current: 1, total: 2 });
    const rows = extractSheetRows(tabular.workbookBuffer, sheetName);
    const mapping = detectColumnMapping(rows);
    applyTabularSession(
      {
        ...tabular,
        rows,
        mapping,
        activeSheet: sheetName,
      },
      `Switched to sheet "${sheetName}" (${rows.length} rows).`,
    );
    setParseProgress(null);
  };

  const tabularHeaders = useMemo(() => {
    if (!tabular) return [];
    const maxCols = tabular.rows.slice(0, 50).reduce((acc, r) => Math.max(acc, r.length), 0);
    if (tabular.mapping.headerRowIndex >= 0 && tabular.mapping.headerRowIndex < tabular.rows.length) {
      return Array.from({ length: maxCols }, (_, i) => {
        const val = (tabular.rows[tabular.mapping.headerRowIndex][i] || '').trim();
        return val || `Column ${i + 1}`;
      });
    }
    return Array.from({ length: maxCols }, (_, i) => `Column ${i + 1}`);
  }, [tabular]);

  const loadDriveFiles = async (searchText = driveQuery, promptAuthIfMissing = false) => {
    setDriveError(null);
    let token = getDriveAccessToken();
    if (!token) {
      if (!promptAuthIfMissing) {
        setDriveNeedsAuth(true);
        return;
      }
      try {
        token = await connectGoogleDrive();
      } catch (err) {
        setDriveNeedsAuth(true);
        setDriveError(
          err instanceof Error
            ? err.message
            : 'Could not connect Google Drive. Please allow pop-ups and try again.',
        );
        return;
      }
    }

    setDriveNeedsAuth(false);
    setDriveLoading(true);
    try {
      const files = await listDriveImportableFiles(token, searchText);
      setDriveFiles(files);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveNeedsAuth(true);
        setDriveError(err.message);
      } else {
        setDriveError(
          err instanceof Error ? err.message : 'Could not load files from Google Drive.',
        );
      }
    } finally {
      setDriveLoading(false);
    }
  };

  const handleOpenDrivePicker = async () => {
    const next = !showDrivePicker;
    setShowDrivePicker(next);
    if (next) {
      await loadDriveFiles(driveQuery, false);
    }
  };

  const handlePickDriveFile = async (file: DriveFileSummary) => {
    const token = getDriveAccessToken();
    if (!token) {
      setDriveNeedsAuth(true);
      return;
    }
    setDownloadingFileId(file.id);
    setErrorMsg(null);
    setDriveError(null);
    setUploadedFileName(`${file.name} (Google Drive)`);
    setParseProgress({ label: `Downloading ${file.name}…`, current: 1, total: 3 });
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.kmz') || file.mimeType === 'application/vnd.google-earth.kmz') {
        const buffer = await downloadDriveFileArrayBuffer(token, file.id);
        setParseProgress({ label: 'Unpacking KMZ archive…', current: 2, total: 3 });
        const { kmlText, entryName } = await extractKmlFromKmzBuffer(buffer);
        setTabular(null);
        const parsed = parseImportInput({
          rawText: kmlText,
          forcedFormat: 'kml',
          coordinateSourceOverride: 'kmz',
          existingLocations,
          categories,
          defaultCategoryId,
          includeKmlVectors: true,
        });
        parsed.messages.unshift(`Unpacked "${entryName}" from Google Drive file ${file.name}.`);
        setShowDrivePicker(false);
        applyParsedResult(parsed, file.name);
        return;
      }

      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buffer = await downloadDriveFileArrayBuffer(token, file.id);
        setParseProgress({ label: 'Reading Excel sheets…', current: 2, total: 3 });
        const fakeFile = new File([buffer], file.name, { type: file.mimeType });
        const wb = await loadXlsxWorkbook(fakeFile);
        const mapping = detectColumnMapping(wb.firstSheetRows);
        setShowDrivePicker(false);
        applyTabularSession(
          {
            rows: wb.firstSheetRows,
            mapping,
            sheetNames: wb.sheetNames,
            activeSheet: wb.sheetName,
            workbookBuffer: wb.buffer,
            fileName: file.name,
            coordinateSource: 'csv',
          },
          `Loaded sheet "${wb.sheetName}" from Google Drive (${wb.firstSheetRows.length} rows).`,
        );
        return;
      }

      const text = await downloadDriveFileText(token, file.id);
      setParseProgress({ label: 'Analyzing data structure…', current: 2, total: 3 });
      setShowDrivePicker(false);
      if (lower.endsWith('.csv') || lower.endsWith('.tsv')) {
        const rows = parseTabularText(text);
        const mapping = detectColumnMapping(rows);
        applyTabularSession(
          { rows, mapping, fileName: file.name, coordinateSource: 'csv' },
          `Loaded ${rows.length} rows from Google Drive.`,
        );
        return;
      }

      setTabular(null);
      const forcedFormat = lower.endsWith('.kml')
        ? 'kml'
        : lower.endsWith('.geojson') || lower.endsWith('.json')
          ? 'geojson'
          : undefined;
      const parsed = parseImportInput({
        rawText: text,
        forcedFormat,
        existingLocations,
        categories,
        defaultCategoryId,
        includeKmlVectors: true,
      });
      applyParsedResult(parsed, file.name);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveNeedsAuth(true);
        setDriveError(err.message);
      } else {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : `Could not import "${file.name}" from Google Drive.`,
        );
      }
    } finally {
      setDownloadingFileId(null);
      setParseProgress(null);
    }
  };

  const handleAnalyze = async (overrideText?: string) => {
    const input = overrideText ?? rawText;
    setErrorMsg(null);
    if (!input.trim()) {
      setErrorMsg('Paste coordinates, a Google Maps link, KML, CSV, or GeoJSON first.');
      return;
    }

    setBusy(true);
    setParseProgress({ label: 'Analyzing pasted data…', current: 1, total: 2 });
    await new Promise((r) => setTimeout(r, 0));
    try {
      const trimmed = input.trim();
      const looksXml = trimmed.startsWith('<');
      const looksJson = trimmed.startsWith('{') || trimmed.startsWith('[');
      const looksUrl = /^https?:\/\//i.test(trimmed);

      // Route multi-column delimited text into smart tabular mapper
      if (!looksXml && !looksJson && !looksUrl) {
        const rows = parseTabularText(trimmed);
        const maxCols = rows.slice(0, 10).reduce((acc, r) => Math.max(acc, r.length), 0);
        if (rows.length >= 2 && maxCols >= 3) {
          const mapping = detectColumnMapping(rows);
          if (mapping.latCol >= 0 || mapping.combinedCol >= 0) {
            applyTabularSession({ rows, mapping, coordinateSource: 'csv' });
            return;
          }
        }
      }

      const initial = parseImportInput({
        rawText: input,
        existingLocations,
        categories,
        defaultCategoryId,
        includeKmlVectors: true,
      });

      if (initial.needsServerExpansion) {
        const res = await fetch('/api/expand-url', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: initial.needsServerExpansion }),
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorMsg(data.error || 'Could not expand short Google Maps link.');
          setResult(null);
          return;
        }
        const expanded = parseImportInput({
          rawText: data.expandedUrl,
          existingLocations,
          categories,
          defaultCategoryId,
          includeKmlVectors: true,
        });
        if (data.warning) expanded.messages.push(data.warning);
        setTabular(null);
        applyParsedResult(expanded);
        return;
      }

      if (initial.needsMyMapsFetch) {
        const res = await fetch('/api/fetch-mymaps-kml', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: initial.needsMyMapsFetch }),
        });
        const data = await res.json();
        if (!res.ok) {
          setErrorMsg(
            data.error ||
              'This Google My Maps link could not be imported directly. Export it as KML from Google My Maps and upload the file instead.',
          );
          setResult(null);
          return;
        }
        const parsedKml = parseImportInput({
          rawText: data.kml,
          forcedFormat: 'kml',
          coordinateSourceOverride: 'google_my_maps',
          existingLocations,
          categories,
          defaultCategoryId,
          includeKmlVectors: true,
        });
        setTabular(null);
        applyParsedResult(parsedKml);
        return;
      }

      setTabular(null);
      applyParsedResult(initial);
    } catch {
      setErrorMsg('Could not parse this input. Check the format and try again.');
    } finally {
      setBusy(false);
      setParseProgress(null);
    }
  };

  const processSelectedFile = async (file: File) => {
    setErrorMsg(null);
    setBusy(true);
    setUploadedFileName(file.name);
    setParseProgress({ label: `Reading ${file.name}…`, current: 1, total: 3 });
    await new Promise((r) => setTimeout(r, 0));
    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.kmz')) {
        setParseProgress({ label: 'Unpacking KMZ archive…', current: 2, total: 3 });
        const { kmlText, entryName } = await extractKmlFromKmz(file);
        setTabular(null);
        const parsed = parseImportInput({
          rawText: kmlText,
          forcedFormat: 'kml',
          coordinateSourceOverride: 'kmz',
          existingLocations,
          categories,
          defaultCategoryId,
          includeKmlVectors: true,
        });
        parsed.messages.unshift(`Unpacked "${entryName}" from ${file.name}.`);
        applyParsedResult(parsed, file.name);
        return;
      }

      if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        setParseProgress({ label: 'Parsing Excel workbook…', current: 2, total: 3 });
        const wb = await loadXlsxWorkbook(file);
        setParseProgress({ label: 'Detecting headers and columns…', current: 3, total: 3 });
        await new Promise((r) => setTimeout(r, 0));
        const mapping = detectColumnMapping(wb.firstSheetRows);
        applyTabularSession(
          {
            rows: wb.firstSheetRows,
            mapping,
            sheetNames: wb.sheetNames,
            activeSheet: wb.sheetName,
            workbookBuffer: wb.buffer,
            fileName: file.name,
            coordinateSource: 'csv',
          },
          `Loaded sheet "${wb.sheetName}" from ${file.name} (${wb.firstSheetRows.length} rows).`,
        );
        return;
      }

      const text = await file.text();
      setParseProgress({ label: 'Detecting structure and coordinates…', current: 2, total: 3 });
      await new Promise((r) => setTimeout(r, 0));

      if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) {
        const trimmed = text.trim();
        if (!trimmed.startsWith('<') && !trimmed.startsWith('{')) {
          const rows = parseTabularText(text);
          const maxCols = rows.slice(0, 10).reduce((acc, r) => Math.max(acc, r.length), 0);
          if (rows.length >= 2 && maxCols >= 2) {
            const mapping = detectColumnMapping(rows);
            applyTabularSession({
              rows,
              mapping,
              fileName: file.name,
              coordinateSource: 'csv',
            });
            return;
          }
        }
      }

      setTabular(null);
      if (lower.endsWith('.json') || text.trim().startsWith('{')) {
        try {
          const maybeBackup = JSON.parse(text) as { schemaVersion?: string };
          if (maybeBackup?.schemaVersion === 'fieldatlas-backup-v1') {
            setErrorMsg(
              'This is a FieldAtlas JSON backup file. Use Export / Backup → Restore backup to restore all projects, layers, custom fields, and photos.',
            );
            return;
          }
        } catch {
          // fall through to normal parser error reporting
        }
      }
      const forcedFormat = lower.endsWith('.kml')
        ? 'kml'
        : lower.endsWith('.geojson') || lower.endsWith('.json')
          ? 'geojson'
          : undefined;
      const parsed = parseImportInput({
        rawText: text,
        forcedFormat,
        existingLocations,
        categories,
        defaultCategoryId,
        includeKmlVectors: true,
      });
      applyParsedResult(parsed, file.name);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not read the selected file.');
    } finally {
      setBusy(false);
      setParseProgress(null);
    }
  };

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await processSelectedFile(file);
  };

  const togglePoint = (tempId: string) => {
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(tempId)) next.delete(tempId);
      else next.add(tempId);
      return next;
    });
  };

  const duplicatePoints = useMemo(
    () => result?.points.filter((p) => p.isDuplicate) || [],
    [result],
  );
  const flaggedCount = useMemo(
    () => result?.points.filter((p) => p.flags.length > 0).length || 0,
    [result],
  );
  const selectedPoints = useMemo(
    () => result?.points.filter((p) => !deselectedIds.has(p.tempId)) || [],
    [result, deselectedIds],
  );
  const allDuplicatesDeselected =
    duplicatePoints.length > 0 && duplicatePoints.every((p) => deselectedIds.has(p.tempId));
  const allSelected =
    Boolean(result && result.points.length > 0 && deselectedIds.size === 0);

  const toggleDuplicatesSelection = () => {
    if (!result) return;
    setDeselectedIds((prev) => {
      const next = new Set(prev);
      if (allDuplicatesDeselected) {
        duplicatePoints.forEach((p) => next.delete(p.tempId));
      } else {
        duplicatePoints.forEach((p) => next.add(p.tempId));
      }
      return next;
    });
  };

  const vectorCount = result?.vectors?.length || 0;
  const totalImportItems = selectedPoints.length + vectorCount;

  const handleConfirm = async () => {
    if (totalImportItems === 0) return;
    const extras: ImportConfirmExtras = {
      vectors: result?.vectors,
      organizeByLayers: Boolean(result?.layerNames?.length && organizeByLayers),
      layerNames: result?.layerNames,
      layerVisibility: result?.layerVisibility,
    };

    if (createProjectMode) {
      setImporting(true);
      setImportProgress({
        label: 'Creating project and organizing layers…',
        current: 1,
        total: 2,
      });
      setErrorMsg(null);
      try {
        await createProjectMode.onCreateProjectFromImport({
          projectName:
            projectTitleOverride.trim() ||
            result?.documentName ||
            'Imported Google My Maps Project',
          projectDescription: result?.documentDescription || '',
          points: selectedPoints,
          vectors: result?.vectors || [],
          customFieldDefs: result?.detectedCustomColumns,
          layerNames: result?.layerNames,
          layerVisibility: result?.layerVisibility,
          organizeByLayers: Boolean(result?.layerNames?.length ? organizeByLayers : true),
        });
        onClose();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Could not create project.');
      } finally {
        setImporting(false);
        setImportProgress(null);
      }
      return;
    }

    if (onStartBackgroundImport) {
      onStartBackgroundImport(
        selectedPoints,
        result?.detectedCustomColumns,
        uploadedFileName || tabular?.fileName || mapName,
        extras,
      );
      onClose();
      return;
    }
    setImporting(true);
    setImportProgress({
      label: 'Preparing records…',
      current: 0,
      total: selectedPoints.length,
    });
    setErrorMsg(null);
    try {
      await onConfirmImport(
        selectedPoints,
        result?.detectedCustomColumns,
        (info) => setImportProgress(info),
        extras,
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const customColsCount = result?.detectedCustomColumns?.length || 0;
  const visiblePreviewPoints = result ? result.points.slice(0, previewLimit) : [];
  const hasMorePreview = Boolean(result && result.points.length > previewLimit);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-modal-title"
      className="fixed inset-0 z-[1000] bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div className="w-full max-w-4xl max-h-[92vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="import-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {createProjectMode ? 'Import Google My Maps into new project' : 'Import data'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {createProjectMode ? (
                'Layers, pin colors, icons, lines, polygons, and table fields are preserved automatically.'
              ) : (
                <>
                  Target map: <span className="font-medium text-slate-700 dark:text-slate-200">{mapName}</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close import modal"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live progress bar (parsing or importing) */}
        {(parseProgress || importProgress) && (
          <div className="px-5 py-2.5 bg-teal-50 dark:bg-teal-950/50 border-b border-teal-200 dark:border-teal-800 shrink-0">
            {(() => {
              const info = importProgress || parseProgress!;
              const pct = info.total > 0 ? Math.min(100, Math.round((info.current / info.total) * 100)) : 50;
              return (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-teal-900 dark:text-teal-200">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {info.label}
                    </span>
                    <span className="font-mono tabular-nums text-[11px]">
                      {info.current} / {info.total} ({pct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-teal-200/70 dark:bg-teal-900 overflow-hidden">
                    <div
                      className="h-full bg-teal-600 dark:bg-teal-400 transition-all duration-150"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto atlas-scroll px-5 py-4 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Input step */}
          {!result && (
            <>
              <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/30 border border-teal-200/80 dark:border-teal-800/70 text-xs text-slate-700 dark:text-slate-200 leading-relaxed space-y-1">
                <p className="font-semibold text-teal-900 dark:text-teal-200">
                  Bringing a Google My Maps project? Keep all layers, colors, and shapes:
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  In Google My Maps, open the <strong>⋮ menu</strong> next to your map title &rarr; <strong>Export to KML/KMZ</strong> &rarr; choose <strong>Entire map</strong> and download, then upload the <strong>.kmz / .kml</strong> file below (or paste a public Google My Maps link).
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-slate-600 dark:text-slate-300 max-w-md leading-relaxed">
                  Import KMZ, KML, CSV, XLSX, or GeoJSON in any layout or language. Layers, coordinate columns, and extra attributes are preserved automatically.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <FileUp className="w-3.5 h-3.5" />
                    Upload file
                  </button>
                  <button
                    type="button"
                    onClick={handleOpenDrivePicker}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      showDrivePicker
                        ? 'bg-teal-700 text-white border-teal-700'
                        : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-600 hover:bg-slate-50 dark:hover:bg-slate-700'
                    }`}
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    Google Drive
                  </button>
                </div>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".kml,.kmz,.csv,.tsv,.txt,.geojson,.json,.xlsx,.xls"
                  onChange={handleFileUpload}
                  className="sr-only"
                  aria-label="Choose import file"
                />
              </div>

              {showDrivePicker && (
                <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Google Drive files (.csv, .xlsx, .kml, .kmz, .geojson)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowDrivePicker(false)}
                      aria-label="Close Google Drive picker"
                      className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {driveError && (
                    <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200">
                      {driveError}
                    </div>
                  )}

                  {driveNeedsAuth ? (
                    <div className="py-4 text-center space-y-2.5 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700">
                      <p className="text-xs text-slate-600 dark:text-slate-300 max-w-sm mx-auto leading-relaxed">
                        Connect your Google Drive account to browse and import map files saved on Drive.
                      </p>
                      <button
                        type="button"
                        onClick={() => loadDriveFiles(driveQuery, true)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
                      >
                        <Cloud className="w-3.5 h-3.5" />
                        Connect Google Drive
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-2">
                        <div className="relative flex-1">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="search"
                            value={driveQuery}
                            onChange={(e) => setDriveQuery(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                loadDriveFiles(driveQuery, false);
                              }
                            }}
                            placeholder="Filter Drive files by name…"
                            className="w-full pl-8 pr-3 py-1.5 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg focus:outline-none focus:border-teal-600"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => loadDriveFiles(driveQuery, false)}
                          disabled={driveLoading}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${driveLoading ? 'animate-spin' : ''}`} />
                          Search
                        </button>
                      </div>

                      {driveLoading ? (
                        <div className="space-y-2 p-3 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700">
                          {[1, 2, 3].map((n) => (
                            <div key={n} className="animate-pulse flex items-center justify-between gap-3">
                              <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-1/2" />
                              <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-16" />
                            </div>
                          ))}
                        </div>
                      ) : driveFiles.length === 0 ? (
                        <div className="py-5 text-center text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700">
                          No matching files found in Google Drive.
                        </div>
                      ) : (
                        <ul className="max-h-48 overflow-y-auto atlas-scroll divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700">
                          {driveFiles.map((f) => (
                            <li key={f.id}>
                              <button
                                type="button"
                                disabled={downloadingFileId !== null}
                                onClick={() => handlePickDriveFile(f)}
                                className="w-full text-left px-3 py-2.5 flex items-center justify-between gap-3 hover:bg-teal-50/60 dark:hover:bg-teal-950/40 transition-colors cursor-pointer disabled:opacity-60"
                              >
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                                    {f.name}
                                  </div>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
                                    {f.sizeBytes > 0 ? formatBytes(f.sizeBytes) : 'File'}
                                    {f.modifiedTime
                                      ? ` · ${new Date(f.modifiedTime).toLocaleDateString()}`
                                      : ''}
                                  </div>
                                </div>
                                {downloadingFileId === f.id ? (
                                  <Loader2 className="w-4 h-4 animate-spin text-teal-600 shrink-0" />
                                ) : (
                                  <span className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 shrink-0">
                                    Load
                                  </span>
                                )}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </div>
              )}

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) void processSelectedFile(file);
                }}
                className="space-y-1.5"
              >
                <textarea
                  rows={8}
                  value={rawText}
                  onChange={(e) => setRawText(e.target.value)}
                  placeholder={'Paste CSV/TSV rows with any headers, coordinates (lat, lng or DMS), Google Maps links, KML, or GeoJSON — or drag and drop a .csv, .xlsx, .kml, .kmz, or .geojson file here…'}
                  aria-label="Paste location data to import"
                  className={`w-full px-3.5 py-3 text-xs font-mono leading-relaxed text-slate-900 dark:text-slate-100 bg-slate-50 dark:bg-slate-800/60 border border-dashed rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors ${
                    dragOver
                      ? 'border-teal-500 bg-teal-50/50 dark:bg-teal-950/30'
                      : 'border-slate-300 dark:border-slate-600'
                  }`}
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  No template required. Nearby points are always kept by default; exact coordinate matches are only flagged for review.
                </p>
              </div>
            </>
          )}

          {/* Review, Mapping & Confirmation step */}
          {result && (
            <div className="space-y-3.5">
              {/* Summary bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {FORMAT_LABELS[result.detectedFormat] || 'Parsed data'}
                  </span>
                  {uploadedFileName && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[180px]">{uploadedFileName}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                    {result.points.length} {result.points.length === 1 ? 'pin' : 'pins'}
                  </span>
                  {vectorCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-indigo-700 dark:text-indigo-400 font-medium">
                        {vectorCount} {vectorCount === 1 ? 'line/polygon' : 'lines/polygons'}
                      </span>
                    </>
                  )}
                  {result.layerNames && result.layerNames.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400 font-medium">
                        {result.layerNames.length} {result.layerNames.length === 1 ? 'layer' : 'layers'}
                      </span>
                    </>
                  )}
                  {customColsCount > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400 font-medium">
                        {customColsCount} custom {customColsCount === 1 ? 'field' : 'fields'}
                      </span>
                    </>
                  )}
                  {duplicatePoints.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium">
                        {duplicatePoints.length} exact {duplicatePoints.length === 1 ? 'match' : 'matches'}
                      </span>
                    </>
                  )}
                  {flaggedCount > duplicatePoints.length && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-medium">
                        {flaggedCount - duplicatePoints.length} flagged
                      </span>
                    </>
                  )}
                  {result.skipped.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-red-700 dark:text-red-400 font-medium">
                        {result.skipped.length} skipped
                      </span>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {duplicatePoints.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleDuplicatesSelection}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-lg border border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer"
                    >
                      {allDuplicatesDeselected ? 'Include exact matches' : 'Skip exact matches'}
                    </button>
                  )}
                  {tabular && (
                    <button
                      type="button"
                      onClick={() => setShowMappingControls((v) => !v)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
                        showMappingControls
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <SlidersHorizontal className="w-3 h-3" />
                      Mapping
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setResult(null);
                      setTabular(null);
                      setErrorMsg(null);
                      setUploadedFileName(null);
                      setDeselectedIds(new Set());
                    }}
                    className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline underline-offset-2 cursor-pointer"
                  >
                    Change file
                  </button>
                </div>
              </div>

              {/* Interactive flexible column & header-row mapping for tabular imports */}
              {tabular && showMappingControls && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-3">
                  <div className="flex flex-wrap items-center gap-3">
                    {tabular.sheetNames && tabular.sheetNames.length > 1 && (
                      <label className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                        <span className="font-medium">Sheet</span>
                        <select
                          value={tabular.activeSheet}
                          onChange={(e) => handleSheetChange(e.target.value)}
                          className="px-2 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
                        >
                          {tabular.sheetNames.map((sn) => (
                            <option key={sn} value={sn}>{sn}</option>
                          ))}
                        </select>
                      </label>
                    )}

                    <label className="text-[11px] text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                      <span className="font-medium">Header row</span>
                      <select
                        value={tabular.mapping.headerRowIndex}
                        onChange={(e) => handleHeaderRowChange(Number(e.target.value))}
                        className="px-2 py-1 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 max-w-[200px]"
                      >
                        <option value={-1}>No header row</option>
                        {tabular.rows.slice(0, 15).map((r, idx) => (
                          <option key={idx} value={idx}>
                            Row {idx + 1}: {r.slice(0, 3).filter(Boolean).join(', ').slice(0, 28) || '(blank)'}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-600 overflow-hidden bg-white dark:bg-slate-900">
                      <button
                        type="button"
                        onClick={() => updateMapping({ coordMode: 'separate' })}
                        className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                          tabular.mapping.coordMode === 'separate'
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Separate Lat / Lng
                      </button>
                      <button
                        type="button"
                        onClick={() => updateMapping({ coordMode: 'combined' })}
                        className={`px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                          tabular.mapping.coordMode === 'combined'
                            ? 'bg-teal-700 text-white'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Combined GPS
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {tabular.mapping.coordMode === 'separate' ? (
                      <>
                        <ColumnSelect
                          label="Latitude *"
                          value={tabular.mapping.latCol}
                          headers={tabularHeaders}
                          onChange={(v) => updateMapping({ latCol: v })}
                        />
                        <ColumnSelect
                          label="Longitude *"
                          value={tabular.mapping.lngCol}
                          headers={tabularHeaders}
                          onChange={(v) => updateMapping({ lngCol: v })}
                        />
                      </>
                    ) : (
                      <div className="col-span-2">
                        <ColumnSelect
                          label="Combined Coordinates / GPS *"
                          value={tabular.mapping.combinedCol}
                          headers={tabularHeaders}
                          onChange={(v) => updateMapping({ combinedCol: v })}
                        />
                      </div>
                    )}

                    <ColumnSelect
                      label="Name"
                      value={tabular.mapping.nameCol}
                      headers={tabularHeaders}
                      onChange={(v) => updateMapping({ nameCol: v })}
                    />
                    <ColumnSelect
                      label="Notes"
                      value={tabular.mapping.notesCol}
                      headers={tabularHeaders}
                      onChange={(v) => updateMapping({ notesCol: v })}
                    />
                    <ColumnSelect
                      label="Layer"
                      value={tabular.mapping.layerCol}
                      headers={tabularHeaders}
                      onChange={(v) => updateMapping({ layerCol: v })}
                    />
                    <ColumnSelect
                      label="Category"
                      value={tabular.mapping.categoryCol}
                      headers={tabularHeaders}
                      onChange={(v) => updateMapping({ categoryCol: v })}
                    />
                    <ColumnSelect
                      label="Color"
                      value={tabular.mapping.colorCol}
                      headers={tabularHeaders}
                      onChange={(v) => updateMapping({ colorCol: v })}
                    />
                    <ColumnSelect
                      label="Status"
                      value={tabular.mapping.statusCol}
                      headers={tabularHeaders}
                      onChange={(v) => updateMapping({ statusCol: v })}
                    />
                  </div>

                  {customColsCount > 0 && (
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      <span className="font-semibold text-teal-700 dark:text-teal-400">
                        Preserved as custom fields ({customColsCount}):
                      </span>{' '}
                      {result.detectedCustomColumns!.slice(0, 12).map((f) => f.label).join(', ')}
                      {customColsCount > 12 ? ` +${customColsCount - 12} more` : ''}
                    </div>
                  )}
                </div>
              )}

              {createProjectMode && (
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2">
                  <label className="block space-y-1">
                    <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                      New project name
                    </span>
                    <input
                      type="text"
                      value={projectTitleOverride}
                      onChange={(e) => setProjectTitleOverride(e.target.value)}
                      placeholder="Enter project title…"
                      className="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 focus:outline-none focus:border-teal-600"
                    />
                  </label>
                </div>
              )}

              {result.layerNames && result.layerNames.length > 0 && (
                <div className="p-3.5 rounded-xl bg-teal-50/70 dark:bg-teal-950/35 border border-teal-200 dark:border-teal-800 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-teal-950 dark:text-teal-100 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={organizeByLayers}
                      onChange={(e) => setOrganizeByLayers(e.target.checked)}
                      className="rounded border-teal-400 text-teal-700 focus:ring-teal-600 cursor-pointer"
                    />
                    <span>
                      Organize into {result.layerNames.length}{' '}
                      {result.layerNames.length === 1 ? 'layer' : 'layers'} automatically
                    </span>
                  </label>
                  <div className="flex flex-wrap gap-1.5 pl-6">
                    {result.layerNames.slice(0, 12).map((ln) => (
                      <span
                        key={ln}
                        className="px-2 py-0.5 rounded-md bg-white/90 dark:bg-slate-900 border border-teal-200 dark:border-teal-800 text-[11px] font-medium text-slate-700 dark:text-slate-200"
                      >
                        {ln}
                      </span>
                    ))}
                    {result.layerNames.length > 12 && (
                      <span className="text-[11px] text-teal-800 dark:text-teal-300">
                        +{result.layerNames.length - 12} more
                      </span>
                    )}
                  </div>
                </div>
              )}

              {result.messages.length > 0 && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                  {result.messages.map((m, i) => (
                    <div key={i}>{m}</div>
                  ))}
                </div>
              )}

              {result.points.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-auto atlas-scroll">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800 border-b border-slate-200 dark:border-slate-700 sticky top-0 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="py-2 px-3 w-9">
                            <input
                              type="checkbox"
                              checked={allSelected}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setDeselectedIds(new Set());
                                } else {
                                  setDeselectedIds(new Set(result.points.map((p) => p.tempId)));
                                }
                              }}
                              aria-label="Toggle include all points"
                              className="rounded border-slate-300 dark:border-slate-600 text-teal-600 focus:ring-teal-600 cursor-pointer"
                            />
                          </th>
                          <th className="py-2 px-3 font-medium">Name &amp; fields</th>
                          <th className="py-2 px-3 font-medium">Coordinates</th>
                          <th className="py-2 px-3 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {visiblePreviewPoints.map((pt) => {
                          const cat = categories.find((c) => c.id === pt.categoryId);
                          const isSelected = !deselectedIds.has(pt.tempId);
                          const customCount = pt.customFields ? Object.keys(pt.customFields).length : 0;
                          return (
                            <tr
                              key={pt.tempId}
                              className={
                                isSelected
                                  ? 'bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50'
                                  : 'bg-slate-50/70 dark:bg-slate-900/40 text-slate-400'
                              }
                            >
                              <td className="py-2 px-3 align-top">
                                <input
                                  type="checkbox"
                                  checked={isSelected}
                                  onChange={() => togglePoint(pt.tempId)}
                                  aria-label={`Include ${pt.name}`}
                                  className="mt-0.5 rounded border-slate-300 dark:border-slate-600 text-teal-600 focus:ring-teal-600 cursor-pointer"
                                />
                              </td>
                              <td className="py-2 px-3 align-top">
                                <div className="font-medium text-slate-900 dark:text-slate-100">
                                  {pt.name}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                  {pt.layerName ? `Layer: ${pt.layerName}` : cat?.name || pt.categoryId}
                                  {customCount > 0 ? ` · ${customCount} custom` : ''}
                                </div>
                                {pt.flags.map((flag, fi) => (
                                  <div
                                    key={fi}
                                    className="mt-1 flex items-start gap-1 text-[11px] text-amber-800 dark:text-amber-300"
                                  >
                                    <AlertTriangle className="w-3 h-3 shrink-0 mt-0.5" />
                                    <span>{flag}</span>
                                  </div>
                                ))}
                              </td>
                              <td className="py-2 px-3 align-top font-mono tabular-nums text-[11px] whitespace-nowrap text-slate-700 dark:text-slate-300">
                                {formatCoord(pt.lat)}, {formatCoord(pt.lng)}
                              </td>
                              <td className="py-2 px-3 align-top text-[11px] whitespace-nowrap text-slate-600 dark:text-slate-400">
                                {pt.status}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {hasMorePreview && (
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                      <span>
                        Showing {visiblePreviewPoints.length} of {result.points.length} valid rows
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPreviewLimit((n) => n + 200)}
                          className="font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                        >
                          Show 200 more
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {result.skipped.length > 0 && (
                <div className="border border-slate-200 dark:border-slate-700 rounded-xl p-3 bg-slate-50 dark:bg-slate-800/50">
                  <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-1.5">
                    Skipped rows ({result.skipped.length})
                  </h3>
                  <ul className="space-y-1 max-h-28 overflow-y-auto atlas-scroll text-[11px] text-slate-600 dark:text-slate-300">
                    {result.skipped.slice(0, 80).map((sk, idx) => (
                      <li key={idx}>
                        <span className="font-medium text-slate-800 dark:text-slate-100">{sk.rawSnippet || 'Row'}</span>
                        <span aria-hidden="true"> — </span>
                        <span>{sk.reason}</span>
                      </li>
                    ))}
                    {result.skipped.length > 80 && (
                      <li className="italic text-slate-500">
                        …and {result.skipped.length - 80} more skipped rows.
                      </li>
                    )}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            Cancel
          </button>

          {!result ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => handleAnalyze()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Parse &amp; preview
            </button>
          ) : (
            <button
              type="button"
              disabled={importing || totalImportItems === 0}
              onClick={handleConfirm}
              title="Runs in the background with live progress so you can keep using the map"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
            >
              {importing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              {createProjectMode
                ? `Create organized project (${selectedPoints.length} pins${vectorCount > 0 ? `, ${vectorCount} shapes` : ''})`
                : `Import ${selectedPoints.length} ${selectedPoints.length === 1 ? 'location' : 'locations'}${vectorCount > 0 ? ` + ${vectorCount} shapes` : ''}`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ColumnSelect({
  label,
  value,
  headers,
  onChange,
}: {
  label: string;
  value: number;
  headers: string[];
  onChange: (colIndex: number) => void;
}) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full px-2 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100"
      >
        <option value={-1}>— Not mapped —</option>
        {headers.map((h, idx) => (
          <option key={idx} value={idx}>
            {h}
          </option>
        ))}
      </select>
    </label>
  );
}
