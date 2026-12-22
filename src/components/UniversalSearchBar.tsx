import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Plus,
  Search,
  Shapes,
  X,
} from 'lucide-react';
import {
  CustomFieldValues,
  LocationRecord,
  MapLayer,
  VectorFeature,
} from '../types/atlas';
import {
  extractFromGoogleMapsUrl,
  extractLatLngFromString,
} from '../utils/geoParsers';
import { parseDmsPair } from '../utils/geometryMath';

interface UniversalSearchBarProps {
  inputRef?: React.RefObject<HTMLInputElement | null>;
  locations: LocationRecord[];
  layers: MapLayer[];
  vectorFeatures: VectorFeature[];
  featureCustomFields: Record<string, CustomFieldValues>;
  onSelectLocation: (loc: LocationRecord) => void;
  onSelectVector: (vec: VectorFeature) => void;
  onFocusLayer: (layer: MapLayer) => void;
  onFlyToCoords: (lat: number, lng: number, label?: string) => void;
  onCreatePinAt: (lat: number, lng: number, label?: string) => void;
}

type DetectedCoord = {
  kind: 'decimal' | 'dms' | 'google_maps_url';
  lat: number;
  lng: number;
  label?: string;
  warning?: string;
};

export function UniversalSearchBar({
  inputRef,
  locations,
  layers,
  vectorFeatures,
  featureCustomFields,
  onSelectLocation,
  onSelectVector,
  onFocusLayer,
  onFlyToCoords,
  onCreatePinAt,
}: UniversalSearchBarProps) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [shortUrlResult, setShortUrlResult] = useState<DetectedCoord | null>(null);
  const [shortUrlError, setShortUrlError] = useState<string | null>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const trimmed = query.trim();

  const isShortGoogleUrl = useMemo(
    () => /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(trimmed),
    [trimmed],
  );

  const detectedCoord = useMemo<DetectedCoord | null>(() => {
    if (!trimmed) return null;
    if (/^https?:\/\//i.test(trimmed) && !isShortGoogleUrl) {
      const fromUrl = extractFromGoogleMapsUrl(trimmed);
      if (fromUrl) {
        return {
          kind: 'google_maps_url',
          lat: fromUrl.lat,
          lng: fromUrl.lng,
          label: fromUrl.name,
          warning: fromUrl.flag,
        };
      }
    }
    const dms = parseDmsPair(trimmed);
    if (dms) {
      return { kind: 'dms', lat: dms.lat, lng: dms.lng };
    }
    const dd = extractLatLngFromString(trimmed);
    if (dd && !dd.warning?.includes('out of valid')) {
      return {
        kind: 'decimal',
        lat: dd.lat,
        lng: dd.lng,
        label: dd.label,
        warning: dd.warning,
      };
    }
    return null;
  }, [trimmed, isShortGoogleUrl]);

  useEffect(() => {
    setShortUrlResult(null);
    setShortUrlError(null);
  }, [trimmed]);

  const matchingLocations = useMemo(() => {
    if (!trimmed || trimmed.startsWith('http')) return [];
    const q = trimmed.toLowerCase();
    return locations
      .filter((loc) => {
        if (loc.name.toLowerCase().includes(q)) return true;
        if (loc.id.toLowerCase().includes(q)) return true;
        if (loc.notes.toLowerCase().includes(q)) return true;
        if (loc.placeDescription.toLowerCase().includes(q)) return true;
        if (`${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}`.includes(q)) return true;
        const cf = featureCustomFields[loc.id];
        if (cf) {
          for (const val of Object.values(cf)) {
            if (val !== null && val !== undefined && String(val).toLowerCase().includes(q)) {
              return true;
            }
          }
        }
        return false;
      })
      .slice(0, 6);
  }, [trimmed, locations, featureCustomFields]);

  const matchingVectors = useMemo(() => {
    if (!trimmed || trimmed.startsWith('http')) return [];
    const q = trimmed.toLowerCase();
    return vectorFeatures
      .filter(
        (v) =>
          v.name.toLowerCase().includes(q) ||
          v.id.toLowerCase().includes(q) ||
          v.notes.toLowerCase().includes(q),
      )
      .slice(0, 4);
  }, [trimmed, vectorFeatures]);

  const matchingLayers = useMemo(() => {
    if (!trimmed || trimmed.startsWith('http')) return [];
    const q = trimmed.toLowerCase();
    return layers.filter((l) => l.name.toLowerCase().includes(q)).slice(0, 4);
  }, [trimmed, layers]);

  const handleResolveShortUrl = async () => {
    if (!isShortGoogleUrl) return;
    setResolving(true);
    setShortUrlError(null);
    try {
      const resp = await fetch(`/api/expand-url?url=${encodeURIComponent(trimmed)}`);
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.error || 'Could not resolve shortened link.');
      }
      const data = (await resp.json()) as { expandedUrl?: string };
      if (!data.expandedUrl) throw new Error('Link did not return a target URL.');
      const parsed = extractFromGoogleMapsUrl(data.expandedUrl);
      if (!parsed) {
        throw new Error('Resolved URL does not contain exact coordinates.');
      }
      setShortUrlResult({
        kind: 'google_maps_url',
        lat: parsed.lat,
        lng: parsed.lng,
        label: parsed.name,
        warning: parsed.flag,
      });
    } catch (err) {
      setShortUrlError(err instanceof Error ? err.message : 'Unable to expand link.');
    } finally {
      setResolving(false);
    }
  };

  const activeCoord = shortUrlResult || detectedCoord;
  const hasMatches =
    Boolean(activeCoord) ||
    isShortGoogleUrl ||
    matchingLocations.length > 0 ||
    matchingVectors.length > 0 ||
    matchingLayers.length > 0;

  return (
    <div ref={wrapperRef} className="relative flex-1 min-w-0 max-w-md">
      <div className="fa-glass flex items-center gap-2 rounded-xl px-3 h-9 text-slate-900 dark:text-slate-100">
        <Search className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setOpen(false);
              (e.target as HTMLInputElement).blur();
            } else if (e.key === 'Enter' && activeCoord) {
              onFlyToCoords(activeCoord.lat, activeCoord.lng, activeCoord.label);
              setOpen(false);
            } else if (e.key === 'Enter' && isShortGoogleUrl) {
              void handleResolveShortUrl();
            } else if (e.key === 'Enter' && matchingLocations.length > 0) {
              onSelectLocation(matchingLocations[0]);
              setOpen(false);
            }
          }}
          placeholder="Search records, layers, coords, or Maps link…"
          aria-label="Universal map search"
          className="w-full bg-transparent text-[13px] placeholder:text-slate-500/80 dark:placeholder:text-slate-400/70 focus:outline-none min-w-0"
        />
        {trimmed ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setShortUrlResult(null);
              setShortUrlError(null);
            }}
            aria-label="Clear search"
            className="p-0.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <kbd className="hidden sm:inline-block text-[10px] font-mono text-slate-400 dark:text-slate-500 border border-slate-300/70 dark:border-slate-600/70 rounded px-1 leading-4 shrink-0">
            /
          </kbd>
        )}
      </div>

      {open && trimmed && (
        <div className="fa-glass-window absolute left-0 right-0 mt-2 rounded-xl overflow-hidden z-[600] text-slate-900 dark:text-slate-100 max-h-[380px] overflow-y-auto">
          {isShortGoogleUrl && !shortUrlResult && (
            <div className="p-3 border-b border-slate-900/10 dark:border-white/10">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium">Shortened Google Maps link detected</p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Expand via server to read exact coordinates
                  </p>
                </div>
                <button
                  type="button"
                  disabled={resolving}
                  onClick={() => void handleResolveShortUrl()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-2.5 py-1.5 text-xs font-medium shrink-0 disabled:opacity-60 cursor-pointer"
                >
                  {resolving ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5" />
                  )}
                  Resolve
                </button>
              </div>
              {shortUrlError && (
                <p className="mt-2 text-[11px] text-rose-600 dark:text-rose-400">{shortUrlError}</p>
              )}
            </div>
          )}

          {activeCoord && (
            <div className="p-3 border-b border-slate-900/10 dark:border-white/10">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-teal-700 dark:text-teal-400">
                    <Compass className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {activeCoord.kind === 'dms'
                        ? 'DMS coordinates'
                        : activeCoord.kind === 'google_maps_url'
                          ? 'Google Maps location'
                          : 'Coordinates'}
                    </span>
                  </div>
                  {activeCoord.label && (
                    <p className="text-[13px] font-medium truncate mt-0.5">{activeCoord.label}</p>
                  )}
                  <p className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300 mt-0.5">
                    {activeCoord.lat.toFixed(6)}, {activeCoord.lng.toFixed(6)}
                  </p>
                  {activeCoord.warning && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
                      {activeCoord.warning}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onFlyToCoords(activeCoord.lat, activeCoord.lng, activeCoord.label);
                      setOpen(false);
                    }}
                    className="rounded-lg border border-slate-300/80 dark:border-slate-600 px-2.5 py-1 text-xs font-medium hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
                  >
                    Zoom
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onCreatePinAt(activeCoord.lat, activeCoord.lng, activeCoord.label);
                      setOpen(false);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-2.5 py-1 text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add pin
                  </button>
                </div>
              </div>
            </div>
          )}

          {matchingLocations.length > 0 && (
            <div className="py-1.5 border-b border-slate-900/10 dark:border-white/10">
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Records
              </div>
              {matchingLocations.map((loc) => (
                <button
                  key={loc.id}
                  type="button"
                  onClick={() => {
                    onSelectLocation(loc);
                    setOpen(false);
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: loc.color }}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium truncate">{loc.name}</p>
                    <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
                      {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                    </p>
                  </div>
                  <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                </button>
              ))}
            </div>
          )}

          {matchingVectors.length > 0 && (
            <div className="py-1.5 border-b border-slate-900/10 dark:border-white/10">
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Shapes & routes
              </div>
              {matchingVectors.map((vec) => (
                <button
                  key={vec.id}
                  type="button"
                  onClick={() => {
                    onSelectVector(vec);
                    setOpen(false);
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Shapes className="w-3.5 h-3.5 shrink-0" style={{ color: vec.color }} />
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-medium truncate">{vec.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 capitalize">
                      {vec.type} · {vec.coordinates.length} pts
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {matchingLayers.length > 0 && (
            <div className="py-1.5">
              <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Layers
              </div>
              {matchingLayers.map((layer) => (
                <button
                  key={layer.id}
                  type="button"
                  onClick={() => {
                    onFocusLayer(layer);
                    setOpen(false);
                  }}
                  className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-slate-900/5 dark:hover:bg-white/10 transition-colors cursor-pointer"
                >
                  <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: layer.color }} />
                  <span className="text-[13px] font-medium truncate">{layer.name}</span>
                </button>
              ))}
            </div>
          )}

          {!hasMatches && (
            <div className="px-3.5 py-3 text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <p className="font-medium">No matching records, layers, or coordinates.</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                Paste decimal coordinates, DMS notation, or a Google Maps link to jump directly.
                Place-name geocoding requires an external geocoding service and is never fabricated.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
