import { ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  ExternalLink,
  FolderOpen,
  HardDriveDownload,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  BackupFileV1,
  CategoryDefinition,
  LocationRecord,
  MapRecord,
  PhotoBlobRecord,
} from '../types/atlas';
import {
  BackupValidationResult,
  buildBackupPayload,
  buildTimestampedBackupFilename,
  exportMapToCsv,
  exportMapToCsvAsync,
  exportMapToGeoJson,
  exportMapToGeoJsonAsync,
  exportMapToKml,
  exportMapToKmlAsync,
  slugifyFilename,
  validateBackupJson,
} from '../utils/exporters';
import type { BackgroundTaskController, BackgroundTaskKind } from './BackgroundTaskTray';
import { formatBytes, triggerFileDownload, urlToCompressedDataUrl } from '../utils/imageUtils';
import { loadAllPhotoBlobs } from '../lib/storage';
import { connectGoogleDrive, getDriveAccessToken, subscribeDriveStatus } from '../lib/firebase';
import {
  deleteDriveFile,
  downloadDriveFileText,
  DriveAuthError,
  DriveFileSummary,
  ensureFieldAtlasFolder,
  FIELD_ATLAS_FOLDER_NAME,
  listFieldAtlasDriveBackups,
  uploadFileToDrive,
} from '../lib/googleDrive';

interface BackupRestoreModalProps {
  mode: 'local' | 'cloud';
  ownerId: string;
  currentMap: MapRecord | null;
  maps: MapRecord[];
  locations: LocationRecord[];
  categories: CategoryDefinition[];
  lastBackupAt: string | null;
  extensions?: BackupFileV1['extensions'];
  customLoadAllPhotoBlobs?: (locs: LocationRecord[]) => Promise<PhotoBlobRecord[]>;
  onExportActivity?: (kind: string, filename: string) => void;
  onBackupCompleted: (timestampIso: string) => void;
  onRestoreBackup: (backup: BackupFileV1) => Promise<void>;
  onClose: () => void;
  onStatusToast: (msg: string, tone?: 'info' | 'error' | 'success') => void;
  onStartTask?: (
    kind: BackgroundTaskKind,
    label: string,
    total?: number,
    detail?: string,
  ) => BackgroundTaskController;
}

export function BackupRestoreModal({
  mode,
  ownerId,
  currentMap,
  maps,
  locations,
  categories,
  lastBackupAt,
  extensions,
  customLoadAllPhotoBlobs,
  onExportActivity,
  onBackupCompleted,
  onRestoreBackup,
  onClose,
  onStatusToast,
  onStartTask,
}: BackupRestoreModalProps) {
  const [tab, setTab] = useState<'export' | 'restore'>('export');
  const [scope, setScope] = useState<'current_map' | 'all_active_maps'>('all_active_maps');
  const [busy, setBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [restoreCheck, setRestoreCheck] = useState<BackupValidationResult | null>(null);
  const [restoreFileName, setRestoreFileName] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [lastDriveLink, setLastDriveLink] = useState<string | null>(null);
  const [driveBackups, setDriveBackups] = useState<DriveFileSummary[]>([]);
  const [driveListLoading, setDriveListLoading] = useState(false);
  const [driveNeedsAuth, setDriveNeedsAuth] = useState(false);
  const [driveListError, setDriveListError] = useState<string | null>(null);
  const [confirmDeleteBackup, setConfirmDeleteBackup] = useState<DriveFileSummary | null>(null);
  const [deletingDriveId, setDeletingDriveId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return subscribeDriveStatus((snap) => {
      if (!snap.connected) {
        setDriveNeedsAuth(true);
        if (snap.status === 'expired' || snap.reason === 'missing_scope') {
          setDriveListError(snap.detail);
        }
      } else {
        setDriveNeedsAuth(false);
      }
    });
  }, []);

  const ensureDriveToken = async (): Promise<string | null> => {
    let token = getDriveAccessToken();
    if (!token) {
      try {
        token = await connectGoogleDrive();
      } catch (err) {
        setBackupError(
          err instanceof Error
            ? err.message
            : 'Google Drive connection was cancelled or blocked. Please allow pop-ups and try again.',
        );
        return null;
      }
    }
    return token;
  };

  const loadDriveBackupsList = async (promptAuth = false) => {
    setDriveListError(null);
    let token = getDriveAccessToken();
    if (!token) {
      if (!promptAuth) {
        setDriveNeedsAuth(true);
        return;
      }
      try {
        token = await connectGoogleDrive();
      } catch (err) {
        setDriveNeedsAuth(true);
        setDriveListError(
          err instanceof Error ? err.message : 'Could not connect Google Drive.',
        );
        return;
      }
    }

    setDriveNeedsAuth(false);
    setDriveListLoading(true);
    try {
      const files = await listFieldAtlasDriveBackups(token);
      setDriveBackups(files);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveNeedsAuth(true);
        setDriveListError(err.message);
      } else {
        setDriveListError(
          err instanceof Error ? err.message : 'Could not load Drive backups.',
        );
      }
    } finally {
      setDriveListLoading(false);
    }
  };

  const activeMaps = useMemo(() => maps.filter((m) => !m.deletedAt), [maps]);
  const trashedCount = useMemo(
    () =>
      maps.filter((m) => Boolean(m.deletedAt)).length +
      locations.filter((l) => Boolean(l.deletedAt)).length,
    [maps, locations],
  );

  const scopedMaps = useMemo(() => {
    if (scope === 'current_map' && currentMap) return [currentMap];
    return activeMaps;
  }, [scope, currentMap, activeMaps]);

  const scopedMapIds = useMemo(() => new Set(scopedMaps.map((m) => m.id)), [scopedMaps]);
  const scopedLocations = useMemo(
    () => locations.filter((l) => !l.deletedAt && scopedMapIds.has(l.mapId)),
    [locations, scopedMapIds],
  );
  const scopedPhotoCount = useMemo(
    () => scopedLocations.reduce((acc, loc) => acc + loc.photos.length, 0),
    [scopedLocations],
  );
  const exportLayerOptions = useMemo(
    () => ({
      layers: extensions?.layers,
      featureLayerMap: extensions?.featureLayerMap,
      vectorFeatures: extensions?.vectorFeatures,
      featureIcons: extensions?.featureIcons,
      featureCustomFields: extensions?.featureCustomFields,
    }),
    [extensions],
  );

  const hasFilePickerApi =
    typeof window !== 'undefined' && 'showSaveFilePicker' in window;

  const assembleBackupJson = async (): Promise<{ json: string; filename: string; photoCount: number }> => {
    const blobs: PhotoBlobRecord[] = customLoadAllPhotoBlobs
      ? await customLoadAllPhotoBlobs(scopedLocations)
      : await loadAllPhotoBlobs(mode, ownerId, scopedLocations);
    const haveIds = new Set(blobs.map((b) => b.id));

    // Include bundled sample images as real data URLs so demo backup/restore keeps photos intact
    for (const loc of scopedLocations) {
      for (const pm of loc.photos) {
        if (!haveIds.has(pm.id) && pm.bundledUrl) {
          const dataUrl = await urlToCompressedDataUrl(pm.bundledUrl);
          if (dataUrl) {
            blobs.push({
              id: pm.id,
              ownerId,
              mapId: loc.mapId,
              locationId: loc.id,
              dataUrl,
              contentType: 'image/jpeg',
              sizeBytes: dataUrl.length,
              caption: pm.caption,
              createdAt: pm.capturedAt,
            });
            haveIds.add(pm.id);
          }
        }
      }
    }

    const payload = buildBackupPayload({
      scope,
      sourceWorkspace: mode === 'cloud' ? 'FieldAtlas Cloud' : 'FieldAtlas Local Workspace',
      categories,
      maps: scopedMaps,
      locations: scopedLocations,
      photoBlobs: blobs,
    });
    if (extensions) {
      payload.extensions = extensions;
    }
    const json = JSON.stringify(payload, null, 2);
    const prefix =
      scope === 'current_map' && currentMap
        ? `fieldatlas-${slugifyFilename(currentMap.name)}`
        : 'fieldatlas-backup';
    return {
      json,
      filename: buildTimestampedBackupFilename(prefix),
      photoCount: payload.counts.photos,
    };
  };

  const handleDownloadBackup = async () => {
    setBusy(true);
    setBackupError(null);
    setBackupMessage(null);
    const task = onStartTask?.('backup', 'Creating backup', scopedLocations.length, 'Packaging data…');
    try {
      task?.update({ percent: 25, detail: 'Collecting maps, locations & photos…' });
      const { json, filename, photoCount } = await assembleBackupJson();
      task?.update({ percent: 90, detail: 'Downloading file…', current: scopedLocations.length });
      triggerFileDownload(filename, json, 'application/json;charset=utf-8');
      const nowIso = new Date().toISOString();
      onBackupCompleted(nowIso);
      onExportActivity?.('json_backup', filename);
      task?.complete(`Saved ${filename}`);
      setBackupMessage(
        `Downloaded "${filename}" (${formatBytes(json.length)}, ${scopedMaps.length} maps, ${scopedLocations.length} locations, ${photoCount} embedded photos). Upload this file to Google Drive for an off-device copy.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to build backup file.';
      task?.fail(msg);
      setBackupError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveToSyncedFolder = async () => {
    setBusy(true);
    setBackupError(null);
    setBackupMessage(null);
    try {
      const { json, filename, photoCount } = await assembleBackupJson();
      const picker = (window as unknown as {
        showSaveFilePicker: (opts: unknown) => Promise<{
          createWritable: () => Promise<{
            write: (data: Blob) => Promise<void>;
            close: () => Promise<void>;
          }>;
        }>;
      }).showSaveFilePicker;

      const handle = await picker({
        suggestedName: filename,
        types: [
          {
            description: 'FieldAtlas JSON Backup',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();

      const nowIso = new Date().toISOString();
      onBackupCompleted(nowIso);
      setBackupMessage(
        `Saved "${filename}" locally (${formatBytes(blob.size)}, ${photoCount} embedded photos). If placed inside your Google Drive for desktop folder, verify sync status in Google Drive.`,
      );
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        return;
      }
      setBackupError(
        err instanceof Error
          ? err.message
          : 'Could not open folder save dialog. Use Download JSON backup instead.',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleSaveBackupToGoogleDrive = async () => {
    setBusy(true);
    setBackupError(null);
    setBackupMessage(null);
    setLastDriveLink(null);
    try {
      const token = await ensureDriveToken();
      if (!token) return;
      const { json, filename, photoCount } = await assembleBackupJson();
      const folder = await ensureFieldAtlasFolder(token);
      const uploaded = await uploadFileToDrive({
        token,
        folderId: folder.id,
        filename,
        content: json,
        mimeType: 'application/json',
      });
      const nowIso = new Date().toISOString();
      onBackupCompleted(nowIso);
      setLastDriveLink(uploaded.webViewLink || folder.webViewLink || null);
      setBackupMessage(
        `Saved "${uploaded.name}" directly to Google Drive folder "${FIELD_ATLAS_FOLDER_NAME}" (${formatBytes(uploaded.sizeBytes)}, ${scopedMaps.length} maps, ${scopedLocations.length} locations, ${photoCount} embedded photos).`,
      );
      onStatusToast(`Saved backup "${uploaded.name}" to Google Drive.`, 'success');
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveNeedsAuth(true);
      }
      setBackupError(err instanceof Error ? err.message : 'Google Drive upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleGisExportToDrive = async (kind: 'kml' | 'csv' | 'geojson') => {
    if (!currentMap) {
      onStatusToast('Select a map first to export.', 'info');
      return;
    }
    setBusy(true);
    setBackupError(null);
    setBackupMessage(null);
    setLastDriveLink(null);
    try {
      const token = await ensureDriveToken();
      if (!token) return;
      const slug = slugifyFilename(currentMap.name);
      const stamp = buildTimestampedBackupFilename(slug).replace(/\.json$/, '');
      const folder = await ensureFieldAtlasFolder(token);
      let filename = '';
      let content = '';
      let mimeType = '';
      if (kind === 'kml') {
        filename = `${stamp}.kml`;
        content = exportMapToKml(currentMap, locations, categories, exportLayerOptions);
        mimeType = 'application/vnd.google-earth.kml+xml';
      } else if (kind === 'csv') {
        filename = `${stamp}.csv`;
        content = exportMapToCsv(currentMap, locations, categories, exportLayerOptions);
        mimeType = 'text/csv';
      } else {
        filename = `${stamp}.geojson`;
        content = exportMapToGeoJson(currentMap, locations, categories, exportLayerOptions);
        mimeType = 'application/geo+json';
      }
      const uploaded = await uploadFileToDrive({
        token,
        folderId: folder.id,
        filename,
        content,
        mimeType,
      });
      setLastDriveLink(uploaded.webViewLink || folder.webViewLink || null);
      setBackupMessage(`Saved "${uploaded.name}" to Google Drive folder "${FIELD_ATLAS_FOLDER_NAME}".`);
      onStatusToast(`Saved ${uploaded.name} to Google Drive.`, 'success');
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Could not save export to Google Drive.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectDriveBackupForRestore = async (file: DriveFileSummary) => {
    setDriveListError(null);
    const token = getDriveAccessToken();
    if (!token) {
      setDriveNeedsAuth(true);
      return;
    }
    setRestoreFileName(`${file.name} (Google Drive)`);
    try {
      const text = await downloadDriveFileText(token, file.id);
      const validation = validateBackupJson(text);
      setRestoreCheck(validation);
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setDriveNeedsAuth(true);
        setDriveListError(err.message);
      } else {
        setRestoreCheck({
          valid: false,
          error: err instanceof Error ? err.message : 'Could not download backup from Drive.',
        });
      }
    }
  };

  const handleConfirmDeleteDriveBackup = async () => {
    if (!confirmDeleteBackup) return;
    const target = confirmDeleteBackup;
    const token = getDriveAccessToken();
    if (!token) {
      setConfirmDeleteBackup(null);
      setDriveNeedsAuth(true);
      return;
    }
    setDeletingDriveId(target.id);
    try {
      await deleteDriveFile(token, target.id);
      setDriveBackups((prev) => prev.filter((f) => f.id !== target.id));
      onStatusToast(`Deleted "${target.name}" from Google Drive.`, 'info');
    } catch (err) {
      setDriveListError(err instanceof Error ? err.message : 'Could not delete Drive backup.');
    } finally {
      setDeletingDriveId(null);
      setConfirmDeleteBackup(null);
    }
  };

  const handleGisExport = async (kind: 'kml' | 'csv' | 'geojson') => {
    if (!currentMap) {
      onStatusToast('Select a map first to export.', 'info');
      return;
    }
    const slug = slugifyFilename(currentMap.name);
    const label =
      kind === 'kml' ? 'Exporting KML' : kind === 'csv' ? 'Exporting CSV' : 'Exporting GeoJSON';
    const mapLocsCount = locations.filter((l) => l.mapId === currentMap.id && !l.deletedAt).length;
    const task = onStartTask?.('export', label, mapLocsCount, `Preparing ${mapLocsCount} items…`);
    try {
      const onProg = (done: number, total: number) => {
        const pct = total > 0 ? Math.round((done / total) * 95) : 95;
        task?.update({ current: done, total, percent: pct, detail: 'Formatting records…' });
      };
      if (kind === 'kml') {
        const content = await exportMapToKmlAsync(
          currentMap,
          locations,
          categories,
          onProg,
          exportLayerOptions,
        );
        triggerFileDownload(`${slug}.kml`, content, 'application/vnd.google-earth.kml+xml;charset=utf-8');
        onExportActivity?.('kml', `${slug}.kml`);
        task?.complete(`Saved ${slug}.kml`);
        onStatusToast(`Exported ${slug}.kml`, 'success');
      } else if (kind === 'csv') {
        const content = await exportMapToCsvAsync(
          currentMap,
          locations,
          categories,
          onProg,
          exportLayerOptions,
        );
        triggerFileDownload(`${slug}.csv`, content, 'text/csv;charset=utf-8');
        onExportActivity?.('csv', `${slug}.csv`);
        task?.complete(`Saved ${slug}.csv`);
        onStatusToast(`Exported ${slug}.csv (UTF-8 for Excel/Khmer)`, 'success');
      } else {
        const content = await exportMapToGeoJsonAsync(
          currentMap,
          locations,
          categories,
          onProg,
          exportLayerOptions,
        );
        triggerFileDownload(`${slug}.geojson`, content, 'application/geo+json;charset=utf-8');
        onExportActivity?.('geojson', `${slug}.geojson`);
        task?.complete(`Saved ${slug}.geojson`);
        onStatusToast(`Exported ${slug}.geojson`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed.';
      task?.fail(msg);
      onStatusToast(msg, 'error');
    }
  };

  const handleRestoreFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreFileName(file.name);
    const text = await file.text();
    const validation = validateBackupJson(text);
    setRestoreCheck(validation);
  };

  const handleExecuteRestore = async () => {
    if (!restoreCheck?.valid || !restoreCheck.backup) return;
    setRestoring(true);
    try {
      await onRestoreBackup(restoreCheck.backup);
      setRestoreCheck(null);
      setRestoreFileName(null);
      onClose();
    } catch (err) {
      setRestoreCheck({
        valid: false,
        error: err instanceof Error ? err.message : 'Restore failed.',
      });
    } finally {
      setRestoring(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
      className="fixed inset-0 z-[1000] bg-slate-950/55 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[90vh] bg-white rounded-xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 id="backup-modal-title" className="text-base font-semibold text-slate-900">
              Export, backup &amp; restore
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {lastBackupAt
                ? `Last backup downloaded ${new Date(lastBackupAt).toLocaleString()}`
                : 'No backup created yet in this workspace'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close backup and restore dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab bar */}
        <div className="px-6 pt-3 border-b border-slate-200 flex items-center gap-6 shrink-0">
          <button
            type="button"
            onClick={() => setTab('export')}
            className={`pb-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'export'
                ? 'border-atlas-600 text-atlas-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Export &amp; Backup
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('restore');
              loadDriveBackupsList(false);
            }}
            className={`pb-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'restore'
                ? 'border-atlas-600 text-atlas-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            Restore backup
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto atlas-scroll px-6 py-5 space-y-5">
          {tab === 'export' ? (
            <>
              {/* Scope & live summary */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-xs font-medium text-slate-700">Backup scope</span>
                  <div
                    role="group"
                    aria-label="Backup scope"
                    className="inline-flex p-0.5 bg-slate-100 rounded-lg"
                  >
                    <button
                      type="button"
                      onClick={() => setScope('current_map')}
                      disabled={!currentMap}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                        scope === 'current_map'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Current map
                    </button>
                    <button
                      type="button"
                      onClick={() => setScope('all_active_maps')}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                        scope === 'all_active_maps'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All active maps
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-3 divide-x divide-slate-200 border border-slate-200 rounded-lg bg-slate-50/70">
                  <div className="p-3.5 text-center">
                    <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                      {scopedMaps.length}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Active maps</div>
                  </div>
                  <div className="p-3.5 text-center">
                    <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                      {scopedLocations.length}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Locations</div>
                  </div>
                  <div className="p-3.5 text-center">
                    <div className="text-xl font-semibold font-mono tabular-nums text-slate-900">
                      {scopedPhotoCount}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Attached photos</div>
                  </div>
                </div>

                {trashedCount > 0 && (
                  <p className="text-[11px] text-amber-800">
                    Note: {trashedCount} {trashedCount === 1 ? 'item is' : 'items are'} currently in Trash and excluded from active backups. Restore them first if you want them included.
                  </p>
                )}
              </div>

              {backupError && (
                <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                  {backupError}
                </div>
              )}

              {backupMessage && (
                <div role="status" className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <div>{backupMessage}</div>
                    {lastDriveLink && (
                      <a
                        href={lastDriveLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-semibold text-atlas-700 hover:text-atlas-900 underline underline-offset-2"
                      >
                        Open in Google Drive
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              )}

              {/* Full JSON backup actions */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Complete dated JSON backup
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                    Creates a unique timestamped file with map names, WGS84 coordinates, colors, notes, verification status, dates, and embedded photos. Existing backup files are never overwritten.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={busy || scopedMaps.length === 0}
                    onClick={handleSaveBackupToGoogleDrive}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-atlas-600 hover:bg-atlas-700 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Cloud className="w-3.5 h-3.5" />
                    )}
                    Save to Google Drive
                  </button>

                  <button
                    type="button"
                    disabled={busy || scopedMaps.length === 0}
                    onClick={handleDownloadBackup}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                  >
                    <HardDriveDownload className="w-3.5 h-3.5" />
                    Download JSON
                  </button>

                  {hasFilePickerApi && (
                    <button
                      type="button"
                      disabled={busy || scopedMaps.length === 0}
                      onClick={handleSaveToSyncedFolder}
                      className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-slate-800 bg-white hover:bg-slate-50 border border-slate-300 disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Save to folder
                    </button>
                  )}
                </div>

                <p className="text-[11px] text-slate-500 leading-relaxed">
                  Backups saved to Google Drive are placed inside your &quot;{FIELD_ATLAS_FOLDER_NAME}&quot; folder as new timestamped files so older backups are never overwritten.
                </p>
              </div>

              {/* Standard GIS file exports */}
              <div className="pt-4 border-t border-slate-200 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Export current map for GIS tools
                  </h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {currentMap
                      ? `Exports active pins from "${currentMap.name}".`
                      : 'Select an active map to export.'}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!currentMap}
                    onClick={() => handleGisExport('kml')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export KML
                  </button>
                  <button
                    type="button"
                    disabled={!currentMap}
                    onClick={() => handleGisExport('csv')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export CSV (UTF-8)
                  </button>
                  <button
                    type="button"
                    disabled={!currentMap}
                    onClick={() => handleGisExport('geojson')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-slate-100 hover:bg-slate-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export GeoJSON
                  </button>
                  <button
                    type="button"
                    disabled={!currentMap || busy}
                    onClick={() => handleGisExportToDrive('kml')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-atlas-700 bg-atlas-50 hover:bg-atlas-100 border border-atlas-200 disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                    Save KML to Drive
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <p className="text-xs text-slate-600 leading-relaxed">
                Restoring validates the JSON schema before importing and always creates <strong className="font-semibold text-slate-900">new copies</strong> so existing maps, pins, and photos are never overwritten.
              </p>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-8 px-4 border border-dashed border-slate-300 hover:border-atlas-600 bg-slate-50 hover:bg-atlas-50/40 rounded-xl text-center transition-colors cursor-pointer"
              >
                <Upload className="w-6 h-6 text-slate-400 mx-auto mb-2" />
                <span className="block text-sm font-medium text-slate-800">
                  {restoreFileName || 'Choose a FieldAtlas JSON backup file'}
                </span>
                <span className="block text-xs text-slate-500 mt-1">
                  Accepts .json files generated by FieldAtlas
                </span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleRestoreFileSelected}
                className="sr-only"
                aria-label="Upload JSON backup file"
              />

              {/* Restore from Google Drive */}
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-slate-900 inline-flex items-center gap-1.5">
                    <Cloud className="w-3.5 h-3.5 text-atlas-600" />
                    Saved backups on Google Drive
                  </span>
                  {!driveNeedsAuth && (
                    <button
                      type="button"
                      onClick={() => loadDriveBackupsList(false)}
                      disabled={driveListLoading}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${driveListLoading ? 'animate-spin' : ''}`} />
                      Refresh
                    </button>
                  )}
                </div>

                {driveListError && (
                  <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                    {driveListError}
                  </div>
                )}

                {driveNeedsAuth ? (
                  <div className="py-3 text-center space-y-2 bg-white rounded-lg border border-slate-200">
                    <p className="text-xs text-slate-600">
                      Connect Google Drive to view and restore your saved cloud backups.
                    </p>
                    <button
                      type="button"
                      onClick={() => loadDriveBackupsList(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-atlas-600 hover:bg-atlas-700 rounded-lg cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                      Connect Google Drive
                    </button>
                  </div>
                ) : driveListLoading ? (
                  <div className="p-3 bg-white rounded-lg border border-slate-200 space-y-2">
                    {[1, 2].map((n) => (
                      <div key={n} className="h-3 bg-slate-200 rounded animate-pulse w-2/3" />
                    ))}
                  </div>
                ) : driveBackups.length === 0 ? (
                  <div className="py-4 text-center text-xs text-slate-500 bg-white rounded-lg border border-slate-200">
                    No FieldAtlas JSON backups found in Google Drive yet.
                  </div>
                ) : (
                  <ul className="max-h-40 overflow-y-auto atlas-scroll divide-y divide-slate-100 bg-white rounded-lg border border-slate-200">
                    {driveBackups.map((file) => (
                      <li
                        key={file.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-slate-50"
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectDriveBackupForRestore(file)}
                          className="flex-1 min-w-0 text-left cursor-pointer"
                        >
                          <div className="text-xs font-medium text-slate-900 truncate">
                            {file.name}
                          </div>
                          <div className="text-[11px] text-slate-500 tabular-nums">
                            {formatBytes(file.sizeBytes)}
                            {file.modifiedTime
                              ? ` · ${new Date(file.modifiedTime).toLocaleString()}`
                              : ''}
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectDriveBackupForRestore(file)}
                          className="text-[11px] font-semibold text-atlas-700 hover:text-atlas-900 px-2 py-1 cursor-pointer shrink-0"
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${file.name} from Google Drive`}
                          onClick={() => setConfirmDeleteBackup(file)}
                          className="p-1.5 rounded text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {restoreCheck && !restoreCheck.valid && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 flex items-start gap-2"
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">Backup file rejected</div>
                    <div className="mt-0.5">{restoreCheck.error}</div>
                  </div>
                </div>
              )}

              {restoreCheck?.valid && restoreCheck.summary && (
                <div className="p-4 rounded-lg bg-emerald-50/70 border border-emerald-200 space-y-3">
                  <div className="flex items-center gap-2 text-emerald-900 font-semibold text-xs">
                    <CheckCircle2 className="w-4 h-4" />
                    Valid backup ready to restore as new copies
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-xs text-slate-800">
                    <div>
                      <span className="block text-[11px] text-slate-500">Maps</span>
                      <span className="font-semibold font-mono tabular-nums">
                        {restoreCheck.summary.maps}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">Layers</span>
                      <span className="font-semibold font-mono tabular-nums">
                        {restoreCheck.summary.layers}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">Locations</span>
                      <span className="font-semibold font-mono tabular-nums">
                        {restoreCheck.summary.locations}
                      </span>
                    </div>
                    <div>
                      <span className="block text-[11px] text-slate-500">Photos</span>
                      <span className="font-semibold font-mono tabular-nums">
                        {restoreCheck.summary.photos}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-slate-600">
                    Scope: {restoreCheck.summary.scope} · Exported{' '}
                    {restoreCheck.summary.exportedAt !== 'Unknown date'
                      ? new Date(restoreCheck.summary.exportedAt).toLocaleString()
                      : 'unknown date'}
                  </div>

                  <button
                    type="button"
                    disabled={restoring}
                    onClick={handleExecuteRestore}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-atlas-600 hover:bg-atlas-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
                  >
                    {restoring && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Restore as new maps
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>

      {/* Explicit confirmation dialog before deleting a Google Drive backup */}
      {confirmDeleteBackup && (
        <div
          role="alertdialog"
          aria-modal="true"
          className="fixed inset-0 z-[1100] bg-slate-950/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm bg-white rounded-xl border border-slate-200 shadow-2xl p-5 space-y-4">
            <div className="space-y-1.5">
              <h3 className="text-sm font-semibold text-slate-900">
                Delete backup from Google Drive?
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                This will permanently delete <strong className="text-slate-900">{confirmDeleteBackup.name}</strong> from your Google Drive. This cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteBackup(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingDriveId === confirmDeleteBackup.id}
                onClick={handleConfirmDeleteDriveBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-60 rounded-lg cursor-pointer"
              >
                {deletingDriveId === confirmDeleteBackup.id && (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                )}
                Delete backup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
