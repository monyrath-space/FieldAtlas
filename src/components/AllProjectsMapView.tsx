import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import {
  AppearancePrefs,
  BasemapLayer,
  CategoryDefinition,
  CategoryIconKey,
  CustomFieldValues,
  DEFAULT_CATEGORIES,
  LocationRecord,
  MapLayer,
  PIN_COLOR_PALETTE,
  ProjectRecord,
  VectorFeature,
  VerificationStatus,
} from '../types/atlas';
import {
  isProjectCacheFresh,
  loadProjectCacheAsync,
  loadProjectDataLazy,
} from '../lib/projectsApi';
import { EMPTY_EXTENSIONS, WorkspaceExtensionsState } from '../lib/workspaceExtensions';
import { resolveUserProjectRole } from '../utils/projectAccess';
import { MapCanvas } from './MapCanvas';

interface AllProjectsMapViewProps {
  userUid: string;
  userEmail: string;
  isSuperAdmin: boolean;
  projects: ProjectRecord[];
  appearance: AppearancePrefs;
  onBasemapChange: (basemap: BasemapLayer) => void;
  onClusterEnabledChange?: (clusterEnabled: boolean) => void;
  onOpenProject: (project: ProjectRecord, focusLocId?: string) => void;
  onBackToDashboard: () => void;
  onStatusToast: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

export function AllProjectsMapView({
  userUid,
  userEmail,
  isSuperAdmin,
  projects,
  appearance,
  onBasemapChange,
  onClusterEnabledChange,
  onOpenProject,
  onBackToDashboard,
  onStatusToast,
}: AllProjectsMapViewProps) {
  const activeProjects = useMemo(() => projects.filter((p) => !p.deletedAt), [projects]);

  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    activeProjects.slice(0, 8).map((p) => p.id),
  );
  const [ownershipFilter, setOwnershipFilter] = useState<'all' | 'owned' | 'shared'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | VerificationStatus>('all');
  const [search, setSearch] = useState('');
  const [colorMode, setColorMode] = useState<'original' | 'by_project'>('original');
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [loadedMap, setLoadedMap] = useState<
    Record<string, { locations: LocationRecord[]; extensions: WorkspaceExtensionsState }>
  >({});
  const [loadingIds, setLoadingIds] = useState<string[]>([]);
  const [selectedLocId, setSelectedLocId] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0);

  const mountedRef = useRef(true);
  const inFlightRef = useRef<Set<string>>(new Set());
  const loadedIdsRef = useRef<Set<string>>(new Set());
  const hasFittedInitialRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const projectById = useMemo(() => {
    const map = new Map<string, ProjectRecord>();
    activeProjects.forEach((p) => map.set(p.id, p));
    return map;
  }, [activeProjects]);
  const projectByIdRef = useRef(projectById);
  projectByIdRef.current = projectById;

  const projectColorById = useMemo(() => {
    const map = new Map<string, string>();
    activeProjects.forEach((p, idx) => {
      map.set(p.id, PIN_COLOR_PALETTE[idx % PIN_COLOR_PALETTE.length].hex);
    });
    return map;
  }, [activeProjects]);

  const filteredProjectList = useMemo(() => {
    return activeProjects.filter((p) => {
      if (ownershipFilter === 'owned' && p.ownerId !== userUid) return false;
      if (ownershipFilter === 'shared' && p.ownerId === userUid) return false;
      return true;
    });
  }, [activeProjects, ownershipFilter, userUid]);

  // Keep selectedIds valid when projects update
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.length === 0 && activeProjects.length > 0) {
        return activeProjects.slice(0, 8).map((p) => p.id);
      }
      const valid = prev.filter((id) => activeProjects.some((p) => p.id === id));
      return valid;
    });
  }, [activeProjects]);

  const loadSingleProject = async (id: string, forceRefresh = false) => {
    if (inFlightRef.current.has(id)) return;
    const proj = projectByIdRef.current.get(id);

    inFlightRef.current.add(id);
    if (mountedRef.current) {
      setLoadingIds(Array.from(inFlightRef.current));
    }

    try {
      let cachedData: { locations: LocationRecord[]; extensions: WorkspaceExtensionsState } | null =
        null;
      if (!forceRefresh) {
        const cached = await loadProjectCacheAsync(id);
        if (!mountedRef.current) return;
        if (cached) {
          cachedData = { locations: cached.locations, extensions: cached.extensions };
          setLoadedMap((prev) => ({ ...prev, [id]: cachedData! }));
          if (!hasFittedInitialRef.current && cached.locations.length > 0) {
            hasFittedInitialRef.current = true;
            setFitKey((k) => k + 1);
          }
          if (isProjectCacheFresh(cached, proj?.version, proj?.pinCount)) {
            loadedIdsRef.current.add(id);
            return;
          }
        }
      }

      // Fast short-circuit for known empty projects when uncached
      if (!forceRefresh && !cachedData && proj && proj.pinCount === 0) {
        setLoadedMap((prev) => ({
          ...prev,
          [id]: { locations: [], extensions: { ...EMPTY_EXTENSIONS } },
        }));
        loadedIdsRef.current.add(id);
        return;
      }

      const fresh = await loadProjectDataLazy(id, proj?.version);
      if (!mountedRef.current) return;
      loadedIdsRef.current.add(id);
      setLoadedMap((prev) => ({
        ...prev,
        [id]: { locations: fresh.locations, extensions: fresh.extensions },
      }));
      if (!hasFittedInitialRef.current && fresh.locations.length > 0) {
        hasFittedInitialRef.current = true;
        setFitKey((k) => k + 1);
      }
    } catch {
      if (mountedRef.current) {
        loadedIdsRef.current.add(id);
      }
    } finally {
      inFlightRef.current.delete(id);
      if (mountedRef.current) {
        setLoadingIds(Array.from(inFlightRef.current));
      }
    }
  };

  // Lazy load project locations ONLY for checked projects not yet loaded
  useEffect(() => {
    const missing = selectedIds.filter(
      (id) => !loadedIdsRef.current.has(id) && !inFlightRef.current.has(id),
    );
    if (missing.length === 0) return;

    missing.forEach((id) => {
      void loadSingleProject(id, false);
    });
  }, [selectedIds]);

  const {
    combinedLocations,
    combinedVectors,
    combinedCategories,
    combinedLayers,
    combinedFeatureLayerMap,
    combinedFeatureCustomFields,
    combinedFeatureIcons,
  } = useMemo(() => {
    const q = search.trim().toLowerCase();
    const outLocs: LocationRecord[] = [];
    const outVectors: VectorFeature[] = [];
    const catById = new Map<string, CategoryDefinition>();
    const outLayers: MapLayer[] = [];
    const outFeatureLayerMap: Record<string, string> = {};
    const outCustomFields: Record<string, CustomFieldValues> = {};
    const outIcons: Record<string, CategoryIconKey> = {};

    for (const pid of selectedIds) {
      const proj = projectById.get(pid);
      if (!proj) continue;
      if (ownershipFilter === 'owned' && proj.ownerId !== userUid) continue;
      if (ownershipFilter === 'shared' && proj.ownerId === userUid) continue;

      const projectColor = projectColorById.get(pid) || '#0F766E';
      const entry = loadedMap[pid];
      if (!entry) continue;

      if (colorMode === 'original') {
        (proj.categories || []).forEach((c) => {
          if (!catById.has(c.id)) catById.set(c.id, c);
        });
        entry.extensions.layers.forEach((l) => outLayers.push(l));
        Object.assign(outFeatureLayerMap, entry.extensions.featureLayerMap);
        Object.assign(outCustomFields, entry.extensions.featureCustomFields);
        Object.assign(outIcons, entry.extensions.featureIcons || {});
        entry.extensions.vectorFeatures.forEach((v) => {
          if (!q || v.name.toLowerCase().includes(q) || proj.name.toLowerCase().includes(q)) {
            outVectors.push(v);
          }
        });
      }

      const locs = entry.locations;
      if (locs.length === 0) continue;
      const projMatchesSearch = Boolean(q) && proj.name.toLowerCase().includes(q);
      for (const loc of locs) {
        if (loc.deletedAt) continue;
        if (statusFilter !== 'all' && loc.status !== statusFilter) continue;
        if (
          q &&
          !projMatchesSearch &&
          !loc.name.toLowerCase().includes(q) &&
          !(loc.notes && loc.notes.toLowerCase().includes(q))
        ) {
          continue;
        }
        outLocs.push(
          colorMode === 'by_project'
            ? { ...loc, mapId: pid, color: projectColor }
            : loc.mapId === pid
              ? loc
              : { ...loc, mapId: pid },
        );
      }
    }

    DEFAULT_CATEGORIES.forEach((c) => {
      if (!catById.has(c.id)) catById.set(c.id, c);
    });

    return {
      combinedLocations: outLocs,
      combinedVectors: outVectors,
      combinedCategories: Array.from(catById.values()),
      combinedLayers: outLayers,
      combinedFeatureLayerMap: outFeatureLayerMap,
      combinedFeatureCustomFields: outCustomFields,
      combinedFeatureIcons: outIcons,
    };
  }, [
    selectedIds,
    projectById,
    ownershipFilter,
    userUid,
    projectColorById,
    loadedMap,
    statusFilter,
    search,
    colorMode,
  ]);

  const selectedLocation = useMemo(
    () => combinedLocations.find((l) => l.id === selectedLocId) || null,
    [combinedLocations, selectedLocId],
  );
  const selectedLocProject = useMemo(
    () => (selectedLocation ? activeProjects.find((p) => p.id === selectedLocation.mapId) || null : null),
    [selectedLocation, activeProjects],
  );

  const toggleProject = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-slate-200 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      <MapCanvas
        locations={combinedLocations}
        vectorFeatures={combinedVectors}
        categories={combinedCategories}
        layers={combinedLayers}
        featureLayerMap={combinedFeatureLayerMap}
        featureCustomFields={combinedFeatureCustomFields}
        featureIcons={combinedFeatureIcons}
        selectedLocationId={selectedLocId}
        selectedVectorId={null}
        appearance={appearance}
        onBasemapChange={onBasemapChange}
        onClusterEnabledChange={onClusterEnabledChange}
        toolMode="select"
        draftCoords={[]}
        draftColor="#0F766E"
        onMapClickCoordinates={() => {}}
        onSelectLocation={(id) => setSelectedLocId(id)}
        onSelectVector={() => {}}
        onClearSelection={() => setSelectedLocId(null)}
        onMoveLocation={() => {}}
        onMoveVectorVertex={() => {}}
        onContextMenu={() => {}}
        fitRequestKey={fitKey}
        focusTarget={null}
        onStatusToast={onStatusToast}
      />

      {/* Top Bar */}
      <header className="fixed top-3 left-3 right-3 z-[450] flex items-center justify-between gap-2 pointer-events-none">
        <div className="flex items-center gap-2 pointer-events-auto">
          <button
            type="button"
            onClick={onBackToDashboard}
            className="fa-glass h-9 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            All Projects
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen((v) => !v)}
            className="fa-glass h-9 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Projects &amp; Filters ({selectedIds.length})
          </button>
        </div>

        <div className="fa-glass h-9 px-3 rounded-xl inline-flex items-center gap-2 text-xs font-mono tabular-nums pointer-events-auto">
          {loadingIds.length > 0 && <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-600" />}
          <span>
            {loadingIds.length > 0 && combinedLocations.length === 0
              ? `Loading ${loadingIds.length} ${loadingIds.length === 1 ? 'project' : 'projects'}…`
              : `${combinedLocations.length.toLocaleString()} pins shown`}
          </span>
          <button
            type="button"
            onClick={() => {
              selectedIds.forEach((id) => {
                loadedIdsRef.current.delete(id);
                void loadSingleProject(id, true);
              });
            }}
            disabled={loadingIds.length > 0 || selectedIds.length === 0}
            title="Refresh project pins from cloud"
            aria-label="Refresh project pins"
            className="p-1 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-40 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${loadingIds.length > 0 ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Filter & Legend Drawer */}
      {drawerOpen && (
        <aside className="fa-glass-window fixed top-14 left-3 bottom-4 w-80 max-w-[calc(100vw-24px)] z-[440] rounded-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-900/10 dark:border-white/10 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                Authorized projects map
              </span>
              <button
                type="button"
                onClick={() => {
                  if (selectedIds.length === filteredProjectList.length) {
                    setSelectedIds([]);
                  } else {
                    setSelectedIds(filteredProjectList.map((p) => p.id));
                  }
                }}
                className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
              >
                {selectedIds.length === filteredProjectList.length ? 'Clear all' : 'Select all'}
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter pins or project names…"
                className="w-full h-8 pl-8 pr-2.5 rounded-lg border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70 text-xs focus:outline-none focus:border-teal-600"
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5 text-[11px]">
              <select
                value={ownershipFilter}
                onChange={(e) =>
                  setOwnershipFilter(e.target.value as 'all' | 'owned' | 'shared')
                }
                aria-label="Ownership filter"
                className="h-7 px-2 rounded-lg border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70"
              >
                <option value="all">All access</option>
                <option value="owned">Owned by me</option>
                <option value="shared">Shared with me</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'all' | VerificationStatus)
                }
                aria-label="Verification status filter"
                className="h-7 px-2 rounded-lg border border-slate-300/80 dark:border-slate-700 bg-white/80 dark:bg-slate-900/70"
              >
                <option value="all">All statuses</option>
                <option value="Verified">Verified</option>
                <option value="Unverified">Unverified</option>
                <option value="Needs follow-up">Needs follow-up</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Pin colors</span>
              <div
                role="group"
                aria-label="Pin color mode"
                className="inline-flex p-0.5 rounded-lg bg-slate-200/70 dark:bg-slate-800/80"
              >
                <button
                  type="button"
                  aria-pressed={colorMode === 'original'}
                  onClick={() => setColorMode('original')}
                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                    colorMode === 'original'
                      ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 font-semibold shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Original
                </button>
                <button
                  type="button"
                  aria-pressed={colorMode === 'by_project'}
                  onClick={() => setColorMode('by_project')}
                  className={`px-2 py-0.5 rounded-md transition-colors cursor-pointer ${
                    colorMode === 'by_project'
                      ? 'bg-white dark:bg-slate-900 text-teal-700 dark:text-teal-300 font-semibold shadow-2xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  By project
                </button>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1 text-xs">
            {filteredProjectList.map((proj) => {
              const checked = selectedIds.includes(proj.id);
              const projectColor = projectColorById.get(proj.id) || '#0F766E';
              const checkColor = colorMode === 'by_project' ? projectColor : '#0F766E';
              const role = resolveUserProjectRole(proj, userUid, userEmail, isSuperAdmin) || 'viewer';
              return (
                <div
                  key={proj.id}
                  className={`flex items-center gap-2 p-2 rounded-xl transition-colors ${
                    checked
                      ? 'bg-teal-500/10 dark:bg-teal-500/15'
                      : 'hover:bg-slate-900/5 dark:hover:bg-white/5'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleProject(proj.id)}
                    aria-pressed={checked}
                    className="w-4 h-4 rounded border border-slate-400/70 flex items-center justify-center shrink-0 cursor-pointer"
                    style={{
                      backgroundColor: checked ? checkColor : 'transparent',
                      borderColor: checked ? checkColor : undefined,
                    }}
                  >
                    {checked && <Check className="w-3 h-3 text-white" />}
                  </button>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium truncate">{proj.name}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {proj.pinCount} pins · {role}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenProject(proj)}
                    title={`Open ${proj.name}`}
                    className="px-2 py-1 rounded-lg text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:bg-teal-500/10 cursor-pointer shrink-0"
                  >
                    Open
                  </button>
                </div>
              );
            })}
          </div>
        </aside>
      )}

      {/* Selected Pin Quick Card */}
      {selectedLocation && selectedLocProject && (
        <div className="fa-glass-window fixed bottom-14 right-3 z-[460] w-80 max-w-[calc(100vw-24px)] rounded-2xl p-4 space-y-2.5 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <MapPin className="w-3 h-3" style={{ color: selectedLocation.color }} />
                <span className="truncate font-medium">{selectedLocProject.name}</span>
              </div>
              <h3 className="text-sm font-semibold truncate mt-0.5">{selectedLocation.name}</h3>
            </div>
            <button
              type="button"
              onClick={() => setSelectedLocId(null)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
            >
              ×
            </button>
          </div>
          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
            {selectedLocation.lat.toFixed(5)}, {selectedLocation.lng.toFixed(5)} · {selectedLocation.status}
          </div>
          {selectedLocation.notes && (
            <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
              {selectedLocation.notes}
            </p>
          )}
          <button
            type="button"
            onClick={() => onOpenProject(selectedLocProject, selectedLocation.id)}
            className="w-full h-8 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Open project workspace
          </button>
        </div>
      )}
    </div>
  );
}
