import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Compass,
  Copy,
  ExternalLink,
  Eye,
  Loader2,
  X,
} from 'lucide-react';
import {
  AppearancePrefs,
  BasemapLayer,
  DEFAULT_APPEARANCE_PREFS,
  LocationRecord,
} from '../types/atlas';
import { formatCoord } from '../utils/geoParsers';
import { loadSharedMapBundle, SharedMapBundle } from '../lib/sharing';
import { MapCanvas } from './MapCanvas';
import { UniversalSearchBar } from './UniversalSearchBar';

interface SharedMapViewerProps {
  shareId: string;
  appearance: AppearancePrefs;
  onBasemapChange: (basemap: BasemapLayer) => void;
  onBackToWorkspace: () => void;
  onStatusToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function SharedMapViewer({
  shareId,
  appearance,
  onBasemapChange,
  onBackToWorkspace,
  onStatusToast,
}: SharedMapViewerProps) {
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [bundle, setBundle] = useState<SharedMapBundle | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [clusterOverride, setClusterOverride] = useState<boolean | null>(null);
  const [fitKey, setFitKey] = useState(0);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    key: number;
  } | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    loadSharedMapBundle(shareId)
      .then((data) => {
        if (cancelled) return;
        setBundle(data);
        setFitKey((k) => k + 1);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'You do not have access to view this shared map.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [shareId]);

  const selectedLoc: LocationRecord | null = useMemo(
    () => bundle?.locations.find((l) => l.id === selectedId) || null,
    [bundle, selectedId],
  );

  const selectedCustomFields = useMemo(() => {
    if (!selectedLoc || !bundle) return [];
    const cf = bundle.customFieldsById[selectedLoc.id] || {};
    return Object.entries(cf).filter(([, v]) => v !== null && v !== undefined && String(v) !== '');
  }, [selectedLoc, bundle]);

  const readOnlyAppearance: AppearancePrefs = useMemo(
    () => ({
      ...DEFAULT_APPEARANCE_PREFS,
      ...appearance,
      clusterEnabled: clusterOverride ?? appearance.clusterEnabled,
    }),
    [appearance, clusterOverride],
  );

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 bg-slate-100 dark:bg-slate-950 text-slate-700 dark:text-slate-200 text-sm">
        <Loader2 className="w-6 h-6 animate-spin text-teal-700 dark:text-teal-400" />
        <span>Loading shared map…</span>
      </div>
    );
  }

  if (errorMsg || !bundle) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-slate-100 dark:bg-slate-950">
        <div className="fa-glass-window w-full max-w-md rounded-3xl p-7 text-center space-y-4">
          <span className="inline-flex items-center justify-center w-10 h-10 rounded-2xl bg-rose-500/12 text-rose-600 dark:text-rose-400 mx-auto">
            <Eye className="w-5 h-5" />
          </span>
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            Unable to open shared map
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {errorMsg || 'This shared link may be private or no longer available.'}
          </p>
          <button
            type="button"
            onClick={onBackToWorkspace}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Go to my maps
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-200 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <MapCanvas
        locations={bundle.locations}
        vectorFeatures={[]}
        categories={bundle.share.categories}
        layers={[]}
        featureLayerMap={{}}
        featureCustomFields={bundle.customFieldsById}
        selectedLocationId={selectedId}
        selectedVectorId={null}
        appearance={readOnlyAppearance}
        onBasemapChange={onBasemapChange}
        onClusterEnabledChange={(enabled) => setClusterOverride(enabled)}
        toolMode="select"
        draftCoords={[]}
        draftColor="#0F766E"
        onMapClickCoordinates={() => {}}
        onSelectLocation={(id) => setSelectedId(id)}
        onSelectVector={() => {}}
        onClearSelection={() => setSelectedId(null)}
        onMoveLocation={() => {}}
        onMoveVectorVertex={() => {}}
        onContextMenu={() => {}}
        fitRequestKey={fitKey}
        focusTarget={focusTarget}
        onStatusToast={onStatusToast}
      />

      {/* Minimal top bar for read-only viewer */}
      <header className="fixed top-3 left-3 right-3 z-[450] flex items-center gap-2 pointer-events-none">
        <div className="fa-glass pointer-events-auto h-9 px-3 rounded-xl flex items-center gap-2 text-xs font-semibold shrink-0 max-w-[44vw]">
          <Compass className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
          <span className="truncate">{bundle.share.mapName}</span>
          <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-900/8 dark:bg-white/12 text-[10px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
            <Eye className="w-3 h-3" />
            View only
          </span>
        </div>

        <div className="pointer-events-auto flex-1 min-w-0 flex">
          <UniversalSearchBar
            inputRef={searchRef}
            locations={bundle.locations}
            layers={[]}
            vectorFeatures={[]}
            featureCustomFields={bundle.customFieldsById}
            onSelectLocation={(loc) => {
              setSelectedId(loc.id);
              setFocusTarget({ lat: loc.lat, lng: loc.lng, zoom: 16, key: Date.now() });
            }}
            onSelectVector={() => {}}
            onFocusLayer={() => {}}
            onFlyToCoords={(lat, lng) =>
              setFocusTarget({ lat, lng, zoom: 16, key: Date.now() })
            }
            onCreatePinAt={() => {}}
          />
        </div>

        <button
          type="button"
          onClick={onBackToWorkspace}
          className="fa-glass pointer-events-auto h-9 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium hover:text-teal-700 dark:hover:text-teal-400 shrink-0 cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">My maps</span>
        </button>
      </header>

      {/* Owner attribution chip */}
      <div className="fixed bottom-3 left-3 z-[440] fa-glass rounded-xl px-3 py-1.5 text-[11px] text-slate-600 dark:text-slate-300 pointer-events-none">
        Shared by <span className="font-semibold text-slate-900 dark:text-slate-100">{bundle.share.ownerName}</span>
        {' · '}
        {bundle.locations.length} {bundle.locations.length === 1 ? 'location' : 'locations'}
      </div>

      {/* Read-only details card */}
      {selectedLoc && (
        <div
          role="dialog"
          aria-label={`Details for ${selectedLoc.name}`}
          className="fa-glass-window fixed bottom-14 right-3 sm:right-4 z-[480] w-[min(340px,calc(100vw-24px))] rounded-2xl p-4 space-y-3 text-xs max-h-[55vh] overflow-y-auto atlas-scroll"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                {selectedLoc.name}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {selectedLoc.status}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              aria-label="Close details"
              className="p-1 rounded-lg text-slate-500 hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-900/5 dark:bg-white/8 font-mono text-[11px]">
            <span>{formatCoord(selectedLoc.lat)}, {formatCoord(selectedLoc.lng)}</span>
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(
                  `${formatCoord(selectedLoc.lat)}, ${formatCoord(selectedLoc.lng)}`,
                );
                onStatusToast('Coordinates copied.', 'success');
              }}
              className="inline-flex items-center gap-1 font-sans text-[11px] font-medium text-teal-700 dark:text-teal-400 cursor-pointer"
            >
              <Copy className="w-3 h-3" />
              Copy
            </button>
          </div>

          {selectedLoc.notes && (
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
              {selectedLoc.notes}
            </p>
          )}

          {selectedCustomFields.length > 0 && (
            <dl className="grid grid-cols-1 gap-1.5 pt-2 border-t border-slate-900/10 dark:border-white/10">
              {selectedCustomFields.map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3">
                  <dt className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{k.replace(/_/g, ' ')}</dt>
                  <dd className="text-[11px] font-medium text-slate-900 dark:text-slate-100 text-right break-all">
                    {String(v)}
                  </dd>
                </div>
              ))}
            </dl>
          )}

          <div className="pt-2 border-t border-slate-900/10 dark:border-white/10">
            <a
              href={`https://www.google.com/maps/search/?api=1&query=${formatCoord(selectedLoc.lat)},${formatCoord(selectedLoc.lng)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              <ExternalLink className="w-3 h-3" />
              Open in Google Maps
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
