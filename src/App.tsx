import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  ArrowLeft,
  ChevronDown,
  ClipboardList,
  Compass,
  Copy,
  Eye,
  FolderPlus,
  Globe,
  HardDrive,
  History,
  Layers,
  Loader2,
  MapPinPlus,
  Palette,
  Redo2,
  Ruler,
  Settings2,
  Share2,
  Shield,
  SlidersHorizontal,
  Table2,
  Trash2,
  Undo2,
  Upload,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import {
  ActiveAppView,
  AppearancePrefs,
  BackupFileV1,
  BasemapLayer,
  CategoryDefinition,
  CategoryIconKey,
  CustomFieldDef,
  CustomFieldValues,
  DEFAULT_CATEGORIES,
  DEFAULT_LAYER_STYLE,
  FeatureAttachmentRecord,
  FeatureHistoryEntry,
  FloatingWindowId,
  FormTemplate,
  InteractionToolMode,
  LayerStyleConfig,
  LocationRecord,
  MapLayer,
  MapRecord,
  MeasurementUnit,
  ProjectMemberDisplay,
  ProjectRecord,
  ProjectVisibility,
  ShareAccessRole,
  UserProfileRecord,
  VectorFeature,
  WindowGeometry,
  WorkspaceSettings,
} from './types/atlas';
import { formatCoord, ParsedImportPoint, ParsedImportVector } from './utils/geoParsers';
import type {
  CreateProjectFromImportPayload,
  ImportConfirmExtras,
} from './components/ImportModal';
import {
  exportMapToCsvAsync,
  exportMapToGeoJsonAsync,
  prepareNonDestructiveRestore,
  slugifyFilename,
} from './utils/exporters';
import { exportLocationsToXlsxAsync } from './utils/xlsxUtils';
import { triggerFileDownload } from './utils/imageUtils';
import {
  createUndoStack,
  haversineDistanceMeters,
  pushUndoState,
  stepRedo,
  stepUndo,
} from './utils/geometryMath';
import {
  canUserEditProjectData,
  canUserManageProjectSharing,
  estimateLocationsStorageBytes,
  isSuperAdminEmail,
  resolveUserProjectRole,
  updateProjectStatsInList,
} from './utils/projectAccess';
import { BatchCommitPartialError } from './utils/cloudBatch';
import {
  auth,
  connectGoogleDrive,
  getDriveTokenStatus,
  signInWithGoogleAndDrive,
  subscribeDriveStatus,
  verifyDriveTokenHealth,
} from './lib/firebase';
import {
  DRIVE_HEALTH_CHECK_INTERVAL_MS,
  DriveStatusSnapshot,
  shouldCheckDriveHealth,
} from './utils/driveStatus';
import {
  canReplayOfflineOp,
  enqueueOfflineOp,
  getOfflineQueue,
  loadOfflineModePref,
  mergePendingOfflineOps,
  OfflineQueueOp,
  OfflineQueueOpInput,
  saveOfflineModePref,
  saveOfflineQueue,
} from './lib/offlineCache';
import { generateSafeId } from './lib/storage';
import {
  cleanupOrphanedEmptyProject,
  createProjectBackupSnapshot,
  createProjectRecord,
  deleteProjectPermanently,
  duplicateProjectRecord,
  fetchSingleProject,
  loadAuthorizedProjects,
  loadProjectCache,
  loadProjectCacheAsync,
  loadProjectDataLazy,
  logActivityEvent,
  projectBatchCreateLocations,
  projectClearAllLocations,
  projectDeleteLocationPermanently,
  projectLoadAllPhotoBlobs,
  projectSaveExtensions,
  projectUpsertLocation,
  saveProjectCache,
  syncLegacyMapsToProjectsIfNeeded,
  syncUserProfileMetrics,
  trashOrRestoreProject,
  updateProjectMetadata,
  updateProjectSharing,
  updateProjectStatsOnly,
  upsertUserProfileOnLogin,
} from './lib/projectsApi';
import {
  createDefaultWindows,
  EMPTY_EXTENSIONS,
  loadAppearancePrefs,
  loadWindowLayout,
  loadWorkspaceExtensions,
  saveAppearancePrefs,
  saveWindowLayout,
  saveWorkspaceExtensions,
  WorkspaceExtensionsState,
} from './lib/workspaceExtensions';
import { useOnlineStatus } from './hooks/usePWAInstall';
import {
  addLayerWithOrder,
  deleteLayerTree,
  moveLayerToParent,
  reorderLayerWithinSiblings,
  resolveOrCreateLayerHierarchy,
} from './utils/layerOps';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ConfirmDialog } from './components/ConfirmDialog';
import {
  BackgroundTask,
  BackgroundTaskController,
  BackgroundTaskKind,
  BackgroundTaskTray,
} from './components/BackgroundTaskTray';
import { SignInScreen } from './components/SignInScreen';
import { SharedMapViewer } from './components/SharedMapViewer';
import { PrivacyPolicyModal } from './components/PrivacyPolicyModal';
import { ProjectsDashboard } from './components/ProjectsDashboard';
import { ProjectShareModal } from './components/ProjectShareModal';
import { MapCanvas } from './components/MapCanvas';
import { FloatingWindow } from './components/FloatingWindow';
import { UniversalSearchBar } from './components/UniversalSearchBar';
import { ContextualPopup } from './components/ContextualPopup';
import { ContextMenuState, RightClickMenu } from './components/RightClickMenu';
import { LayerManagerPanel } from './components/LayerManagerPanel';
import { FormBuilderPanel } from './components/FormBuilderPanel';
import { StyleCustomizerPanel } from './components/StyleCustomizerPanel';
import { DataTablePanel } from './components/DataTablePanel';
import { MeasureDrawPanel } from './components/MeasureDrawPanel';
import { AppearancePanel } from './components/AppearancePanel';
import { DynamicFeatureForm } from './components/DynamicFeatureForm';
import { HistoryPanel } from './components/HistoryPanel';

const AllProjectsMapView = lazy(() =>
  import('./components/AllProjectsMapView').then((m) => ({ default: m.AllProjectsMapView })),
);
const SuperAdminDashboard = lazy(() =>
  import('./components/SuperAdminDashboard').then((m) => ({ default: m.SuperAdminDashboard })),
);
const ImportModal = lazy(() =>
  import('./components/ImportModal').then((m) => ({ default: m.ImportModal })),
);
const BackupRestoreModal = lazy(() =>
  import('./components/BackupRestoreModal').then((m) => ({ default: m.BackupRestoreModal })),
);
const TrashModal = lazy(() =>
  import('./components/TrashModal').then((m) => ({ default: m.TrashModal })),
);
const AccountModal = lazy(() =>
  import('./components/WorkspaceModals').then((m) => ({ default: m.AccountModal })),
);
const CategoriesModal = lazy(() =>
  import('./components/WorkspaceModals').then((m) => ({ default: m.CategoriesModal })),
);
const MapFormModal = lazy(() =>
  import('./components/WorkspaceModals').then((m) => ({ default: m.MapFormModal })),
);

interface ToastState {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

const WINDOW_LABELS: Record<FloatingWindowId, string> = {
  layers: 'Layers',
  table: 'Data table',
  forms: 'Form builder',
  style: 'Style',
  measure: 'Draw & measure',
  appearance: 'Appearance',
  details: 'Details',
  history: 'History',
};

function projectToMapRecord(p: ProjectRecord): MapRecord {
  return {
    id: p.id,
    ownerId: p.ownerId,
    name: p.name,
    description: p.description,
    projectTeam: p.projectTeam,
    defaultCategoryId: p.defaultCategoryId,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
    deletedAt: p.deletedAt,
    version: p.version,
  };
}

function projectsCacheKey(uid: string): string {
  return `fieldatlas_projects_list_v1_${uid}`;
}

const PROJECT_LIST_CACHE_TTL_MS = 10 * 60 * 1000;
const PROJECT_LIST_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;

interface CachedProjectList {
  projects: ProjectRecord[];
  cachedAt: number;
}

function readCachedProjectList(uid: string): CachedProjectList | null {
  try {
    const raw = localStorage.getItem(projectsCacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProjectRecord[] | Partial<CachedProjectList>;

    // Keep lists saved by earlier app versions usable, but fetch a fresh copy once.
    if (Array.isArray(parsed)) return { projects: parsed, cachedAt: 0 };
    if (!parsed || !Array.isArray(parsed.projects)) return null;

    return {
      projects: parsed.projects,
      cachedAt: typeof parsed.cachedAt === 'number' ? parsed.cachedAt : 0,
    };
  } catch {
    return null;
  }
}

function saveCachedProjectList(uid: string, projects: ProjectRecord[]): void {
  try {
    localStorage.setItem(
      projectsCacheKey(uid),
      JSON.stringify({ projects, cachedAt: Date.now() } satisfies CachedProjectList),
    );
  } catch {
    // A dashboard cache is an enhancement, never a blocker.
  }
}

function isQuotaReadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /quota(?: limit)? exceeded|resource[- ]exhausted/i.test(message);
}

function FieldAtlasWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [userProfile, setUserProfile] = useState<UserProfileRecord | null>(null);
  const [suspendedNotice, setSuspendedNotice] = useState(false);

  const [activeShareId, setActiveShareId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('share') || null;
    }
    return null;
  });
  const [initialDeepProjectId, setInitialDeepProjectId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return new URLSearchParams(window.location.search).get('project') || null;
    }
    return null;
  });

  // Top-level navigation view: default lands on central My Projects Dashboard
  const [activeView, setActiveView] = useState<ActiveAppView>('dashboard');
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);

  // Lazy-loaded single active project state
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [loadingProjectData, setLoadingProjectData] = useState(false);
  const [loadedProjectDataId, setLoadedProjectDataId] = useState<string | null>(null);
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [extensions, setExtensions] = useState<WorkspaceExtensionsState>(EMPTY_EXTENSIONS);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(null);

  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showPrivacyPolicy, setShowPrivacyPolicy] = useState(false);
  const [shareTargetProject, setShareTargetProject] = useState<ProjectRecord | null>(null);

  const isOnline = useOnlineStatus();
  const [offlineModePref, setOfflineModePref] = useState<boolean>(() => loadOfflineModePref());
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [extSaveError, setExtSaveError] = useState<string | null>(null);
  const [extSaveRetrySeq, setExtSaveRetrySeq] = useState(0);
  const lastSyncedExtensionsRef = useRef<WorkspaceExtensionsState | null>(null);
  const hydratedExtensionsRef = useRef<WorkspaceExtensionsState | null>(null);
  const extensionsRef = useRef<WorkspaceExtensionsState>(EMPTY_EXTENSIONS);
  const lastExtErrorToastRef = useRef<string | null>(null);
  const [bgTasks, setBgTasks] = useState<BackgroundTask[]>([]);
  const flushingRef = useRef(false);
  const prevOnlineRef = useRef(isOnline);
  const [driveStatus, setDriveStatus] = useState<DriveStatusSnapshot>(() => getDriveTokenStatus());
  const [driveBannerDismissed, setDriveBannerDismissed] = useState(false);
  const [reconnectingDrive, setReconnectingDrive] = useState(false);
  const driveConnected = driveStatus.connected;
  const lastDriveHealthCheckRef = useRef(0);
  const prevDriveStateRef = useRef<DriveStatusSnapshot['status']>(driveStatus.status);
  const effectivelyOffline = !isOnline || offlineModePref;
  extensionsRef.current = extensions;

  const [activeLayerId, setActiveLayerId] = useState<string | null>(null);
  const [mapMenuOpen, setMapMenuOpen] = useState(false);

  const [appearance, setAppearance] = useState<AppearancePrefs>(() => loadAppearancePrefs());
  const [windows, setWindows] = useState<Record<FloatingWindowId, WindowGeometry>>(() =>
    loadWindowLayout(),
  );
  const topZRef = useRef(440);

  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(null);
  const [selectedVectorId, setSelectedVectorId] = useState<string | null>(null);
  const [popupAnchor, setPopupAnchor] = useState<{ x: number; y: number } | null>(null);
  const [popupDismissed, setPopupDismissed] = useState(false);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [toolMode, setToolMode] = useState<InteractionToolMode>('select');
  const [measurementUnit, setMeasurementUnit] = useState<MeasurementUnit>('metric');
  const [draftCoords, setDraftCoords] = useState<[number, number][]>([]);
  const [draftColor, setDraftColor] = useState('#0F766E');
  const [draftName, setDraftName] = useState('');
  const [fitRequestKey, setFitRequestKey] = useState(0);
  const [focusTarget, setFocusTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    key: number;
  } | null>(null);

  const [undoStack, setUndoStack] = useState(() =>
    createUndoStack<{ locations: LocationRecord[]; vectorFeatures: VectorFeature[] }>(25),
  );

  // Modals
  const [showImport, setShowImport] = useState(false);
  const [showDashboardMyMapsImport, setShowDashboardMyMapsImport] = useState(false);
  const [showBackup, setShowBackup] = useState(false);
  const [showTrash, setShowTrash] = useState(false);
  const [showAccount, setShowAccount] = useState(false);
  const [showCategories, setShowCategories] = useState(false);
  const [mapModalTarget, setMapModalTarget] = useState<{
    open: boolean;
    project: ProjectRecord | null;
  }>({ open: false, project: null });
  const [formBuilderLayerId, setFormBuilderLayerId] = useState<string | null>(null);
  const [styleTargetLayerId, setStyleTargetLayerId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: 'danger' | 'warning';
    onConfirm: () => void | Promise<void>;
  } | null>(null);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mapMenuRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const projectListRetryAfterRef = useRef(0);
  const quotaNoticeUntilRef = useRef(0);

  const isSuperAdmin = useMemo(() => {
    if (!user) return false;
    return (
      userProfile?.role === 'super_admin' ||
      isSuperAdminEmail(user.email, user.emailVerified)
    );
  }, [user, userProfile]);

  const canUserEditPlatform = userProfile?.canEdit !== false;
  const userEmail = (user?.email || '').trim().toLowerCase();
  const editorLabel = user?.displayName || user?.email || 'User';

  const currentProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || null,
    [projects, activeProjectId],
  );
  const currentMap = useMemo(
    () => (currentProject ? projectToMapRecord(currentProject) : null),
    [currentProject],
  );

  const activeProjectRole = useMemo(() => {
    if (!currentProject || !user) return null;
    return resolveUserProjectRole(currentProject, user.uid, user.email, isSuperAdmin);
  }, [currentProject, user, isSuperAdmin]);

  const canEditActiveProject = useMemo(() => {
    if (!currentProject || !user) return false;
    return canUserEditProjectData(activeProjectRole, canUserEditPlatform, isSuperAdmin);
  }, [currentProject, user, activeProjectRole, canUserEditPlatform, isSuperAdmin]);

  const canShareActiveProject = useMemo(() => {
    if (!currentProject || !user) return false;
    return canUserManageProjectSharing(activeProjectRole, isSuperAdmin);
  }, [currentProject, user, activeProjectRole, isSuperAdmin]);

  const dismissBgTask = useCallback((id: string) => {
    setBgTasks((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const startBackgroundTask = useCallback(
    (
      kind: BackgroundTaskKind,
      label: string,
      total = 0,
      detail?: string,
    ): BackgroundTaskController => {
      const id = `task-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      setBgTasks((prev) => [
        ...prev,
        { id, kind, label, detail, current: 0, total, percent: 0, status: 'running' },
      ]);
      const update: BackgroundTaskController['update'] = (patch) => {
        setBgTasks((prev) =>
          prev.map((t) => {
            if (t.id !== id) return t;
            const nextCurrent = patch.current ?? t.current;
            const nextTotal = patch.total ?? t.total;
            const nextPercent =
              patch.percent !== undefined
                ? patch.percent
                : nextTotal > 0
                  ? Math.round((nextCurrent / nextTotal) * 100)
                  : t.percent;
            return {
              ...t,
              label: patch.label ?? t.label,
              detail: patch.detail ?? t.detail,
              current: nextCurrent,
              total: nextTotal,
              percent: Math.max(0, Math.min(100, nextPercent)),
            };
          }),
        );
      };
      const complete: BackgroundTaskController['complete'] = (doneDetail) => {
        setBgTasks((prev) =>
          prev.map((t) =>
            t.id === id
              ? {
                  ...t,
                  status: 'done',
                  percent: 100,
                  current: t.total > 0 ? t.total : t.current,
                  detail: doneDetail ?? 'Completed',
                }
              : t,
          ),
        );
        window.setTimeout(() => {
          setBgTasks((prev) => prev.filter((t) => t.id !== id));
        }, 4200);
      };
      const fail: BackgroundTaskController['fail'] = (errorMessage) => {
        setBgTasks((prev) =>
          prev.map((t) =>
            t.id === id ? { ...t, status: 'error', error: errorMessage } : t,
          ),
        );
      };
      return { id, update, complete, fail };
    },
    [],
  );

  const showToast = useCallback((message: string, tone: ToastState['tone'] = 'info') => {
    setToast({ id: Date.now(), message, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3400);
  }, []);

  // Theme & glassmorphism CSS vars
  useEffect(() => {
    const apply = () => {
      const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      const isDark =
        appearance.theme === 'dark' || (appearance.theme === 'auto' && prefersDark);
      document.documentElement.classList.toggle('dark', isDark);
      document.documentElement.style.setProperty('--glass-opacity', String(appearance.glassOpacity));
      document.documentElement.style.setProperty('--glass-blur', `${appearance.glassBlur}px`);
      document.documentElement.classList.toggle('ui-scale-compact', appearance.uiScale === 'compact');
      document.documentElement.classList.toggle(
        'ui-scale-comfortable',
        appearance.uiScale === 'comfortable',
      );
    };
    apply();
    const saveTimer = window.setTimeout(() => saveAppearancePrefs(appearance), 200);
    if (appearance.theme === 'auto' && window.matchMedia) {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener?.('change', apply);
      return () => {
        window.clearTimeout(saveTimer);
        mq.removeEventListener?.('change', apply);
      };
    }
    return () => window.clearTimeout(saveTimer);
  }, [appearance]);

  useEffect(() => {
    const saveTimer = window.setTimeout(() => saveWindowLayout(windows), 250);
    return () => window.clearTimeout(saveTimer);
  }, [windows]);

  // Track live Google Drive connection status and notify on expiration / disconnect
  useEffect(() => {
    return subscribeDriveStatus((next) => {
      const prev = prevDriveStateRef.current;
      prevDriveStateRef.current = next.status;
      setDriveStatus(next);

      if (next.connected) {
        setDriveBannerDismissed(false);
        if (next.status === 'expiring_soon' && prev === 'connected') {
          showToast(next.detail, 'info');
        }
      } else if (next.status === 'expired' && prev !== 'expired') {
        setDriveBannerDismissed(false);
        showToast(next.detail, 'error');
      } else if (next.reason === 'missing_scope' && prev !== 'disconnected') {
        setDriveBannerDismissed(false);
        showToast(next.detail, 'error');
      }
    });
  }, [showToast]);

  // Periodically verify Google Drive token health while signed in and online
  useEffect(() => {
    if (!user || !isOnline || offlineModePref) return;
    const checkNow = () => {
      if (
        !shouldCheckDriveHealth({
          hasToken: driveStatus.connected,
          isOnline,
          lastCheckedAt: lastDriveHealthCheckRef.current,
        })
      ) {
        return;
      }
      lastDriveHealthCheckRef.current = Date.now();
      void verifyDriveTokenHealth();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkNow();
      }
    };
    const interval = window.setInterval(checkNow, DRIVE_HEALTH_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, isOnline, offlineModePref, driveStatus.connected]);

  const handleReconnectDrive = useCallback(async () => {
    setReconnectingDrive(true);
    try {
      await connectGoogleDrive();
      lastDriveHealthCheckRef.current = Date.now();
      setDriveStatus(getDriveTokenStatus());
      setDriveBannerDismissed(false);
      showToast('Google Drive connected.', 'success');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not connect Google Drive. Please allow pop-ups and try again.';
      showToast(msg, 'error');
      throw err;
    } finally {
      setReconnectingDrive(false);
    }
  }, [showToast]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (mapMenuRef.current && !mapMenuRef.current.contains(e.target as Node)) {
        setMapMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  // Warn before closing the tab if changes failed to save to cloud or are still queued
  useEffect(() => {
    if (!extSaveError && pendingSyncCount === 0) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [extSaveError, pendingSyncCount]);

  // Persist project cache & Firestore extensions strictly when that project's data is loaded
  useEffect(() => {
    if (
      activeView !== 'project' ||
      !currentProject ||
      loadedProjectDataId !== currentProject.id
    ) {
      return;
    }

    const timer = window.setTimeout(() => {
      saveProjectCache(currentProject.id, locations, extensions, currentProject.version);
      // Persist inline attachments locally per project
      saveWorkspaceExtensions(`att_${currentProject.id}`, {
        ...EMPTY_EXTENSIONS,
        attachments: extensions.attachments,
      });

      // Never overwrite Firestore while still loading or right after hydrating from cache/cloud.
      if (loadingProjectData || !canEditActiveProject || !isOnline || offlineModePref) {
        return;
      }

      const activeLocs = locations.filter((l) => !l.deletedAt);
      const storageBytes = estimateLocationsStorageBytes(activeLocs);
      const layerCount = extensions.layers.filter((l) => l.mapId === currentProject.id).length;

      if (extensions !== lastSyncedExtensionsRef.current) {
        const snapshotExt = extensions;
        const targetProjectId = currentProject.id;
        void projectSaveExtensions(targetProjectId, snapshotExt)
          .then(() => {
            if (activeProjectIdRef.current !== targetProjectId) return;
            if (extensionsRef.current === snapshotExt) {
              lastSyncedExtensionsRef.current = snapshotExt;
            }
            setExtSaveError(null);
            lastExtErrorToastRef.current = null;
          })
          .catch((err) => {
            if (activeProjectIdRef.current !== targetProjectId) return;
            const msg =
              err instanceof Error && err.message
                ? err.message
                : 'Could not save layers and field changes to cloud.';
            setExtSaveError(msg);
            if (lastExtErrorToastRef.current !== msg) {
              lastExtErrorToastRef.current = msg;
              showToast(`Cloud save failed: ${msg}`, 'error');
            }
          });
      }

      // Returning the same array when nothing changed is essential: replacing
      // currentProject on every pass retriggers this effect and writes forever.
      setProjects((prev) => {
        const next = updateProjectStatsInList(
          prev,
          currentProject.id,
          activeLocs.length,
          layerCount,
          storageBytes,
        );
        if (next !== prev && user) {
          saveCachedProjectList(user.uid, next);
        }
        return next;
      });
      void updateProjectStatsOnly(currentProject, activeLocs.length, layerCount, storageBytes);
    }, 600);

    return () => window.clearTimeout(timer);
  }, [
    activeView,
    currentProject,
    loadedProjectDataId,
    loadingProjectData,
    locations,
    extensions,
    canEditActiveProject,
    isOnline,
    offlineModePref,
    extSaveRetrySeq,
    user,
    showToast,
  ]);

  const activeProjectIdRef = useRef<string | null>(null);
  activeProjectIdRef.current = activeProjectId;

  // Lazy load single project data on demand
  const openProject = useCallback(
    async (project: ProjectRecord, focusLocId?: string) => {
      setProjects((prev) =>
        prev.some((p) => p.id === project.id) ? prev : [project, ...prev],
      );
      setActiveProjectId(project.id);
      setActiveView('project');
      setActiveLayerId(null);
      setSelectedLocationId(focusLocId || null);
      setSelectedVectorId(null);
      setPopupAnchor(null);
      setToolMode('select');
      setDraftCoords([]);
      setUndoStack(createUndoStack());
      setMapMenuOpen(false);
      setExtSaveError(null);
      lastExtErrorToastRef.current = null;
      setLoadedProjectDataId(null);
      setLoadingProjectData(true);

      // Keep the browser URL synced with the active project so refreshes & new tabs open the exact same project.
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        if (url.searchParams.get('project') !== project.id) {
          url.searchParams.set('project', project.id);
          window.history.replaceState({}, '', url.toString());
        }
      }

      const attLocal = loadWorkspaceExtensions(`att_${project.id}`).attachments || [];
      let cached = loadProjectCache(project.id);
      if (!cached) {
        cached = await loadProjectCacheAsync(project.id);
        if (activeProjectIdRef.current !== project.id) return;
      }

      let hydratedFromCache: WorkspaceExtensionsState | null = null;
      if (cached) {
        hydratedFromCache = { ...cached.extensions, attachments: attLocal };
        hydratedExtensionsRef.current = hydratedFromCache;
        lastSyncedExtensionsRef.current = hydratedFromCache;
        setLocations(cached.locations);
        setExtensions(hydratedFromCache);
        setLoadedProjectDataId(project.id);
        setFitRequestKey((k) => k + 1);
        if (focusLocId) {
          const target = cached.locations.find((l) => l.id === focusLocId);
          if (target) {
            setFocusTarget({ lat: target.lat, lng: target.lng, zoom: 16, key: Date.now() });
          }
        }
      } else {
        const emptyExt = { ...EMPTY_EXTENSIONS, attachments: attLocal };
        hydratedExtensionsRef.current = emptyExt;
        lastSyncedExtensionsRef.current = emptyExt;
        setLocations([]);
        setExtensions(emptyExt);
      }

      if (!isOnline || offlineModePref) {
        setLoadedProjectDataId(project.id);
        setLoadingProjectData(false);
        return;
      }

      // Always revalidate from Firestore when online so changes saved in another tab
      // (renaming layers, moving pins between layers, styles) appear reliably.
      try {
        const fresh = await loadProjectDataLazy(project.id, project.version);
        if (activeProjectIdRef.current !== project.id) return;
        const userEditedDuringLoad =
          hydratedFromCache !== null && extensionsRef.current !== hydratedFromCache;
        if (!userEditedDuringLoad) {
          if (fresh.extensionsReadFailed) {
            showToast(
              'Could not load latest layers from cloud. Showing cached copy.',
              'error',
            );
          } else {
            const freshExt: WorkspaceExtensionsState = {
              ...fresh.extensions,
              attachments: attLocal,
            };
            hydratedExtensionsRef.current = freshExt;
            lastSyncedExtensionsRef.current = freshExt;
            setExtensions(freshExt);
          }
          setLocations(fresh.locations);
        }
        setLoadedProjectDataId(project.id);
        if (!cached) {
          setFitRequestKey((k) => k + 1);
        }

        if (focusLocId) {
          const target = fresh.locations.find((l) => l.id === focusLocId);
          if (target) {
            setFocusTarget({ lat: target.lat, lng: target.lng, zoom: 16, key: Date.now() });
          }
        }
      } catch (err) {
        if (!cached) {
          showToast(
            err instanceof Error ? err.message : 'Unable to load project data.',
            'error',
          );
        }
      } finally {
        if (activeProjectIdRef.current === project.id) {
          setLoadingProjectData(false);
        }
      }
    },
    [isOnline, offlineModePref, showToast],
  );

  const returnToDashboard = useCallback(() => {
    setActiveView('dashboard');
    setActiveProjectId(null);
    setSelectedLocationId(null);
    setSelectedVectorId(null);
    setToolMode('select');
    setDraftCoords([]);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (url.searchParams.has('project')) {
        url.searchParams.delete('project');
        window.history.replaceState({}, '', url.toString());
      }
    }
  }, []);

  const refreshAuthorizedProjects = useCallback(
    async (fbUser: User, options: { force?: boolean } = {}) => {
      const cached = readCachedProjectList(fbUser.uid);
      const cachedProjects = cached?.projects || [];
      const cacheIsFresh =
        Boolean(cached) && Date.now() - (cached?.cachedAt || 0) < PROJECT_LIST_CACHE_TTL_MS;

      if (cached) setProjects(cachedProjects);

      // Normal dashboard visits use saved metadata. Mutation paths below pass force so the
      // list remains current after a successful create, import, share, or delete.
      if (!options.force && cacheIsFresh) {
        setLoadingProjects(false);
        return cachedProjects;
      }

      // A quota rejection will not improve by immediately retrying it. Keep the workspace
      // usable and give Firestore time to reset its allowance before another automatic request.
      if (Date.now() < projectListRetryAfterRef.current) {
        setLoadingProjects(false);
        return cachedProjects;
      }

      setLoadingProjects(true);
      try {
        const list = await loadAuthorizedProjects(fbUser.uid, fbUser.email);
        setProjects(list);
        saveCachedProjectList(fbUser.uid, list);
        const owned = list.filter((p) => p.ownerId === fbUser.uid);
        void syncUserProfileMetrics(fbUser.uid, owned);
        return list;
      } catch (error) {
        if (isQuotaReadError(error)) {
          projectListRetryAfterRef.current = Date.now() + PROJECT_LIST_QUOTA_COOLDOWN_MS;
          if (Date.now() >= quotaNoticeUntilRef.current) {
            quotaNoticeUntilRef.current = projectListRetryAfterRef.current;
            showToast(
              cached
                ? 'Cloud reads have reached their daily limit. Showing your saved projects until it resets.'
                : 'Cloud reads have reached their daily limit. Please retry after the quota resets or enable billing.',
              'error',
            );
          }
          return cachedProjects;
        }

        if (cached) {
          showToast('Could not refresh projects. Showing your saved project list.', 'error');
          return cachedProjects;
        }

        showToast('Could not load projects. Please check your connection and try again.', 'error');
        return [];
      } finally {
        setLoadingProjects(false);
      }
    },
    [showToast],
  );

  // Auth listener -> enforce user status + migrate legacy maps + land on My Projects Dashboard
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setUserProfile(null);
        setProjects([]);
        setActiveProjectId(null);
        setLoadedProjectDataId(null);
        setLocations([]);
        setExtensions(EMPTY_EXTENSIONS);
        setActiveView('dashboard');
        setAuthReady(true);
        return;
      }

      setUser(fbUser);
      setPendingSyncCount(getOfflineQueue(fbUser.uid).length);
      setAuthReady(true);
      setLoadingProjects(true);

      (async () => {
        const profile = await upsertUserProfileOnLogin(fbUser);
        if (profile.status === 'suspended') {
          setSuspendedNotice(true);
          await signOut(auth);
          return;
        }
        setSuspendedNotice(false);
        setUserProfile(profile);

        // Migrate any pre-existing /users/{uid}/maps once, preserving 100% of existing data
        await syncLegacyMapsToProjectsIfNeeded(
          fbUser.uid,
          fbUser.displayName || fbUser.email || 'Owner',
          fbUser.email || '',
        );

        const list = await refreshAuthorizedProjects(fbUser);

        // Deep link ?project={id} opens that project directly if authorized
        if (initialDeepProjectId) {
          const targetId = initialDeepProjectId;
          setInitialDeepProjectId(null);
          try {
            const match =
              list.find((p) => p.id === targetId) || (await fetchSingleProject(targetId));
            if (match && !match.deletedAt) {
              await openProject(match);
              return;
            }
            if (match?.deletedAt) {
              showToast('This project is currently in Trash.', 'info');
            } else {
              showToast('Project not found.', 'error');
            }
          } catch (err) {
            showToast(
              err instanceof Error
                ? err.message
                : 'You do not have permission to open this project.',
              'error',
            );
          }
        }
      })().catch((err) => {
        showToast(err instanceof Error ? err.message : 'Unable to load workspace.', 'error');
        setLoadingProjects(false);
      });
    });

    return () => unsub();
  }, [initialDeepProjectId, openProject, refreshAuthorizedProjects, showToast]);

  // Derived active project arrays
  const activeAuthorizedProjects = useMemo(
    () => projects.filter((p) => !p.deletedAt),
    [projects],
  );
  const projectCategories = currentProject?.categories?.length
    ? currentProject.categories
    : DEFAULT_CATEGORIES;

  const activeLocations = useMemo(
    () =>
      currentProject
        ? locations.filter((l) => l.mapId === currentProject.id && !l.deletedAt)
        : [],
    [locations, currentProject],
  );
  const mapLayers = useMemo(
    () =>
      currentProject
        ? extensions.layers.filter((l) => l.mapId === currentProject.id)
        : [],
    [extensions.layers, currentProject],
  );
  const mapVectors = useMemo(
    () =>
      currentProject
        ? extensions.vectorFeatures.filter((v) => v.mapId === currentProject.id)
        : [],
    [extensions.vectorFeatures, currentProject],
  );
  const trashedLocationsCount = useMemo(
    () => locations.filter((l) => Boolean(l.deletedAt) && !l.deletedWithMapId).length,
    [locations],
  );

  const selectedLocation = useMemo(
    () => activeLocations.find((l) => l.id === selectedLocationId) || null,
    [activeLocations, selectedLocationId],
  );
  const selectedVector = useMemo(
    () => mapVectors.find((v) => v.id === selectedVectorId) || null,
    [mapVectors, selectedVectorId],
  );

  const getSchemaFieldsFor = useCallback(
    (layerId: string | null): CustomFieldDef[] => {
      if (!currentProject) return [];
      const exact = extensions.formSchemas.find(
        (s) => s.mapId === currentProject.id && s.layerId === layerId,
      );
      if (exact) return exact.fields;
      const fallback = extensions.formSchemas.find(
        (s) => s.mapId === currentProject.id && s.layerId === null,
      );
      return fallback?.fields || [];
    },
    [extensions.formSchemas, currentProject],
  );

  const pushHistory = useCallback(
    (
      featureId: string,
      action: FeatureHistoryEntry['action'],
      summary: string,
    ) => {
      if (!currentProject) return;
      const entry: FeatureHistoryEntry = {
        id: generateSafeId('hst'),
        featureId,
        mapId: currentProject.id,
        action,
        summary,
        actor: editorLabel,
        timestamp: new Date().toISOString(),
      };
      setExtensions((prev) => ({
        ...prev,
        history: [entry, ...prev.history].slice(0, 500),
      }));
    },
    [currentProject, editorLabel],
  );

  const snapshotUndo = useCallback(() => {
    setUndoStack((s) =>
      pushUndoState(s, { locations, vectorFeatures: extensions.vectorFeatures }),
    );
  }, [locations, extensions.vectorFeatures]);

  const handleUndo = useCallback(() => {
    if (!canEditActiveProject) return;
    const res = stepUndo(undoStack, {
      locations,
      vectorFeatures: extensions.vectorFeatures,
    });
    if (!res.next) return;
    setUndoStack(res.stack);
    setLocations(res.next.locations);
    setExtensions((prev) => ({ ...prev, vectorFeatures: res.next!.vectorFeatures }));
    showToast('Undid last change.', 'info');
  }, [canEditActiveProject, undoStack, locations, extensions.vectorFeatures, showToast]);

  const handleRedo = useCallback(() => {
    if (!canEditActiveProject) return;
    const res = stepRedo(undoStack, {
      locations,
      vectorFeatures: extensions.vectorFeatures,
    });
    if (!res.next) return;
    setUndoStack(res.stack);
    setLocations(res.next.locations);
    setExtensions((prev) => ({ ...prev, vectorFeatures: res.next!.vectorFeatures }));
    showToast('Redid change.', 'info');
  }, [canEditActiveProject, undoStack, locations, extensions.vectorFeatures, showToast]);

  // Floating window helpers
  const focusWindow = useCallback((id: FloatingWindowId) => {
    topZRef.current += 1;
    const z = topZRef.current;
    setWindows((prev) => ({ ...prev, [id]: { ...prev[id], zIndex: z } }));
  }, []);

  const openWindow = useCallback((id: FloatingWindowId) => {
    topZRef.current += 1;
    const z = topZRef.current;
    setWindows((prev) => ({
      ...prev,
      [id]: { ...prev[id], open: true, minimized: false, zIndex: z },
    }));
  }, []);

  const toggleWindow = useCallback((id: FloatingWindowId) => {
    topZRef.current += 1;
    const z = topZRef.current;
    setWindows((prev) => {
      const curr = prev[id];
      const shouldOpen = !curr.open || curr.minimized;
      return {
        ...prev,
        [id]: { ...curr, open: shouldOpen, minimized: false, zIndex: z },
      };
    });
  }, []);

  const updateWindow = useCallback((id: FloatingWindowId, patch: Partial<WindowGeometry>) => {
    setWindows((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }, []);

  const closeWindow = useCallback((id: FloatingWindowId) => {
    setWindows((prev) => ({
      ...prev,
      [id]: { ...prev[id], open: false, minimized: false, maximized: false },
    }));
  }, []);

  // Offline queue flushing mapped to /projects/{projectId}
  const flushOfflineQueue = useCallback(async () => {
    if (!user || !isOnline || offlineModePref) return;
    if (flushingRef.current) return;
    const queue = getOfflineQueue(user.uid);
    if (queue.length === 0) return;

    flushingRef.current = true;
    const total = queue.length;
    const syncTask = startBackgroundTask('sync', 'Syncing offline changes', total, 'Connecting…');

    const remaining: OfflineQueueOp[] = [];
    let completed = 0;
    try {
      for (const op of queue) {
        try {
          if (!canReplayOfflineOp(op)) {
            throw new Error('This queued operation needs review before syncing.');
          }
          if (op.type === 'upsert_location') {
            await projectUpsertLocation(op.location.mapId, op.location, op.isCreate);
          } else if (op.type === 'batch_create_locations') {
            const firstPid = op.locations[0]?.mapId;
            if (firstPid) await projectBatchCreateLocations(firstPid, op.locations);
          } else if (op.type === 'delete_location_permanent') {
            await projectDeleteLocationPermanently(op.location.mapId, op.location);
          } else {
            // Legacy clear-all entries do not identify the project. Never apply
            // one to whichever project happens to be open after reconnecting.
            // Retain unsupported entries for review instead of dropping them.
            throw new Error('This queued operation needs review before syncing.');
          }
        } catch {
          remaining.push(op);
        }
        completed += 1;
        syncTask.update({
          current: completed,
          total,
          percent: Math.round((completed / total) * 100),
          detail: `Processed ${completed} of ${total}`,
        });
      }
      const pending = mergePendingOfflineOps(queue, remaining, getOfflineQueue(user.uid));
      saveOfflineQueue(user.uid, pending);
      setPendingSyncCount(pending.length);
      if (pending.length === 0) {
        syncTask.complete(`Synced ${total} ${total === 1 ? 'change' : 'changes'}`);
        showToast(`Synced ${total} offline ${total === 1 ? 'change' : 'changes'}.`, 'success');
      } else {
        syncTask.fail(`${pending.length} still pending`);
      }
    } finally {
      flushingRef.current = false;
    }
  }, [user, isOnline, offlineModePref, activeProjectId, startBackgroundTask, showToast]);

  useEffect(() => {
    const wasOnline = prevOnlineRef.current;
    prevOnlineRef.current = isOnline;
    if (!wasOnline && isOnline && !offlineModePref && user) {
      if (getOfflineQueue(user.uid).length > 0) {
        void flushOfflineQueue();
      }
    }
  }, [isOnline, offlineModePref, user, flushOfflineQueue]);

  const queueOrRunCloud = useCallback(
    async (
      op: OfflineQueueOpInput,
      fn: () => Promise<unknown>,
    ): Promise<'synced' | 'queued'> => {
      if (!user) return 'queued';
      if (effectivelyOffline) {
        const nextQueue = enqueueOfflineOp(user.uid, op);
        setPendingSyncCount(nextQueue.length);
        return 'queued';
      }
      try {
        await fn();
        return 'synced';
      } catch (err) {
        let queueOp: OfflineQueueOpInput = op;
        if (
          err instanceof BatchCommitPartialError &&
          op.type === 'batch_create_locations' &&
          Array.isArray(err.remainingItems) &&
          err.remainingItems.length > 0
        ) {
          queueOp = {
            ...op,
            locations: err.remainingItems as LocationRecord[],
          };
        }
        console.warn('[FieldAtlas] Cloud write queued for retry:', err);
        const nextQueue = enqueueOfflineOp(user.uid, queueOp);
        setPendingSyncCount(nextQueue.length);
        return 'queued';
      }
    },
    [user, effectivelyOffline],
  );

  // Keyboard shortcuts when inside a project map workspace
  useEffect(() => {
    if (activeView !== 'project') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;

      if (e.key === 'Escape') {
        setContextMenu(null);
        if (toolMode !== 'select') {
          setToolMode('select');
          setDraftCoords([]);
        } else if (selectedLocationId || selectedVectorId) {
          setSelectedLocationId(null);
          setSelectedVectorId(null);
        }
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !typing) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if (typing) return;

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key.toLowerCase() === 'f') {
        setFitRequestKey((k) => k + 1);
      } else if (e.key.toLowerCase() === 'm') {
        toggleWindow('measure');
      } else if (e.key.toLowerCase() === 'p' && canEditActiveProject) {
        setDraftCoords([]);
        setToolMode((prev) => (prev === 'drop_pin' ? 'select' : 'drop_pin'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeView,
    canEditActiveProject,
    toolMode,
    selectedLocationId,
    selectedVectorId,
    handleUndo,
    handleRedo,
    toggleWindow,
  ]);

  // Create marker pin in active project
  const handleCreatePinAt = useCallback(
    async (lat: number, lng: number, label?: string) => {
      if (!currentProject || !canEditActiveProject || !user) {
        showToast('You have read-only Viewer access to this project.', 'info');
        return;
      }
      const cat =
        projectCategories.find((c) => c.id === currentProject.defaultCategoryId) ||
        projectCategories[0] ||
        DEFAULT_CATEGORIES[0];
      const activeLayer = mapLayers.find((l) => l.id === activeLayerId);
      const now = new Date().toISOString();
      const loc: LocationRecord = {
        id: generateSafeId('loc'),
        mapId: currentProject.id,
        ownerId: currentProject.ownerId,
        name: label?.trim() || `Pin ${activeLocations.length + 1}`,
        categoryId: cat.id,
        color: activeLayer?.color || cat.color,
        lat: Number(lat.toFixed(6)),
        lng: Number(lng.toFixed(6)),
        coordinateSource: 'manual',
        accuracyMeters: null,
        verifiedAt: null,
        village: '',
        commune: '',
        district: '',
        province: '',
        placeDescription: '',
        status: 'Unverified',
        notes: '',
        surveyDate: now.slice(0, 10),
        responsibleStaff: editorLabel,
        photos: [],
        createdAt: now,
        updatedAt: now,
        createdBy: editorLabel,
        updatedBy: editorLabel,
        deletedAt: null,
        deletedWithMapId: null,
        version: 1,
      };
      snapshotUndo();
      setLocations((prev) => [...prev, loc]);
      if (activeLayerId) {
        setExtensions((prev) => ({
          ...prev,
          featureLayerMap: { ...prev.featureLayerMap, [loc.id]: activeLayerId },
        }));
      }
      setSelectedLocationId(loc.id);
      setSelectedVectorId(null);
      setPopupAnchor(null);
      pushHistory(loc.id, 'created', `Added marker "${loc.name}"`);
      setToolMode('select');
      openWindow('details');
      await queueOrRunCloud(
        { type: 'upsert_location', location: loc, isCreate: true },
        () => projectUpsertLocation(currentProject.id, loc, true),
      );
      showToast(
        activeLayer
          ? `Added "${loc.name}" to "${activeLayer.name}".`
          : `Added "${loc.name}".`,
        'success',
      );
    },
    [
      currentProject,
      canEditActiveProject,
      user,
      projectCategories,
      mapLayers,
      activeLayerId,
      activeLocations.length,
      editorLabel,
      snapshotUndo,
      pushHistory,
      openWindow,
      queueOrRunCloud,
      showToast,
    ],
  );

  // Update location fields
  const handleUpdateLocation = useCallback(
    async (
      id: string,
      patch: Partial<LocationRecord>,
      nextLayerId?: string | null,
      customFields?: CustomFieldValues,
      iconOverride?: CategoryIconKey | null,
    ) => {
      if (!currentProject || !canEditActiveProject) {
        showToast('View-only access: changes cannot be saved.', 'info');
        return;
      }
      const existing = locations.find((l) => l.id === id);
      if (!existing) return;
      const updated: LocationRecord = {
        ...existing,
        ...patch,
        updatedAt: new Date().toISOString(),
        updatedBy: editorLabel,
        version: (existing.version || 1) + 1,
      };
      snapshotUndo();
      setLocations((prev) => prev.map((l) => (l.id === id ? updated : l)));
      if (nextLayerId !== undefined || customFields !== undefined || iconOverride !== undefined) {
        setExtensions((prev) => {
          const flm = { ...prev.featureLayerMap };
          if (nextLayerId !== undefined) {
            if (nextLayerId) flm[id] = nextLayerId;
            else delete flm[id];
          }
          const fcf = { ...prev.featureCustomFields };
          if (customFields !== undefined) fcf[id] = customFields;
          const ficons = { ...(prev.featureIcons || {}) };
          if (iconOverride !== undefined) {
            if (iconOverride) ficons[id] = iconOverride;
            else delete ficons[id];
          }
          return { ...prev, featureLayerMap: flm, featureCustomFields: fcf, featureIcons: ficons };
        });
      }
      pushHistory(id, 'updated', `Updated "${updated.name}"`);
      await queueOrRunCloud(
        { type: 'upsert_location', location: updated, isCreate: false },
        () => projectUpsertLocation(currentProject.id, updated, false),
      );
    },
    [
      currentProject,
      canEditActiveProject,
      locations,
      editorLabel,
      snapshotUndo,
      pushHistory,
      queueOrRunCloud,
      showToast,
    ],
  );

  const handleDeleteLocation = useCallback(
    async (id: string) => {
      if (!currentProject || !canEditActiveProject) return;
      const existing = locations.find((l) => l.id === id);
      if (!existing) return;
      const trashed: LocationRecord = {
        ...existing,
        deletedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        updatedBy: editorLabel,
        version: (existing.version || 1) + 1,
      };
      snapshotUndo();
      setLocations((prev) => prev.map((l) => (l.id === id ? trashed : l)));
      setSelectedLocationId(null);
      pushHistory(id, 'deleted', `Moved "${existing.name}" to Trash`);
      await queueOrRunCloud(
        { type: 'upsert_location', location: trashed, isCreate: false },
        () => projectUpsertLocation(currentProject.id, trashed, false),
      );
      showToast(`Moved "${existing.name}" to Trash.`, 'info');
    },
    [
      currentProject,
      canEditActiveProject,
      locations,
      editorLabel,
      snapshotUndo,
      pushHistory,
      queueOrRunCloud,
      showToast,
    ],
  );

  const requestDeleteLocation = useCallback(
    (id: string) => {
      if (!canEditActiveProject) return;
      const existing = locations.find((l) => l.id === id);
      if (!existing) return;
      setConfirmDialog({
        title: `Move "${existing.name}" to Trash?`,
        message: 'This pin will be removed from the map. You can restore it anytime from Trash.',
        confirmLabel: 'Move to Trash',
        tone: 'warning',
        onConfirm: () => {
          void handleDeleteLocation(id);
        },
      });
    },
    [canEditActiveProject, locations, handleDeleteLocation],
  );

  const requestDeleteVector = useCallback(
    (id: string) => {
      if (!canEditActiveProject) return;
      const existing = extensions.vectorFeatures.find((v) => v.id === id);
      if (!existing) return;
      setConfirmDialog({
        title: `Delete "${existing.name}"?`,
        message: 'This drawn shape will be permanently removed from the map and cannot be undone.',
        confirmLabel: 'Delete shape',
        tone: 'danger',
        onConfirm: () => {
          snapshotUndo();
          setExtensions((prev) => ({
            ...prev,
            vectorFeatures: prev.vectorFeatures.filter((v) => v.id !== id),
          }));
          if (selectedVectorId === id) setSelectedVectorId(null);
          showToast(`Deleted "${existing.name}".`, 'info');
        },
      });
    },
    [canEditActiveProject, extensions.vectorFeatures, snapshotUndo, selectedVectorId, showToast],
  );

  const executeClearProjectLocations = useCallback(async () => {
    if (!currentProject || !canEditActiveProject) return;
    if (effectivelyOffline) {
      showToast('Reconnect before clearing all pins so the correct project can be confirmed.', 'error');
      return;
    }
    const count = locations.length;
    setLocations([]);
    setSelectedLocationId(null);
    setUndoStack(createUndoStack());
    setExtensions((prev) => ({
      ...prev,
      featureLayerMap: {},
      featureCustomFields: {},
      featureIcons: {},
      attachments: [],
      history: [],
    }));
    setFitRequestKey((k) => k + 1);

    const task = startBackgroundTask(
      'trash',
      `Clearing pins in "${currentProject.name}"`,
      Math.max(1, count),
      'Removing project pins…',
    );
    try {
      await projectClearAllLocations(currentProject.id, (done, tot, detail) => {
        task.update({
          current: done,
          total: tot,
          percent: tot > 0 ? Math.round((done / tot) * 100) : 100,
          detail,
        });
      });
      task.complete('Project pins cleared');
      showToast('All pin locations in this project cleared.', 'success');
    } catch {
      task.fail('Could not clear cloud pins.');
    }
  }, [
    currentProject,
    canEditActiveProject,
    locations.length,
    effectivelyOffline,
    user,
    startBackgroundTask,
    showToast,
  ]);

  const requestClearAllLocations = useCallback(() => {
    if (!currentProject || !canEditActiveProject) return;
    if (locations.length === 0) {
      showToast('There are no pin locations in this project.', 'info');
      return;
    }
    setConfirmDialog({
      title: `Clear all ${locations.length} pins in "${currentProject.name}"?`,
      message:
        'This permanently deletes every pin location and attached photo inside this project. Your layers and project settings will remain.',
      confirmLabel: 'Clear project pins',
      tone: 'danger',
      onConfirm: () => executeClearProjectLocations(),
    });
  }, [currentProject, canEditActiveProject, locations.length, executeClearProjectLocations, showToast]);

  const handleDuplicateLocation = useCallback(
    async (loc: LocationRecord) => {
      if (!currentProject || !canEditActiveProject) return;
      const now = new Date().toISOString();
      const copy: LocationRecord = {
        ...loc,
        id: generateSafeId('loc'),
        mapId: currentProject.id,
        ownerId: currentProject.ownerId,
        name: `${loc.name} (copy)`,
        lat: Number((loc.lat + 0.00025).toFixed(6)),
        lng: Number((loc.lng + 0.00025).toFixed(6)),
        createdAt: now,
        updatedAt: now,
        version: 1,
      };
      snapshotUndo();
      setLocations((prev) => [...prev, copy]);
      const lid = extensions.featureLayerMap[loc.id];
      const cf = extensions.featureCustomFields[loc.id];
      setExtensions((prev) => ({
        ...prev,
        featureLayerMap: lid ? { ...prev.featureLayerMap, [copy.id]: lid } : prev.featureLayerMap,
        featureCustomFields: cf
          ? { ...prev.featureCustomFields, [copy.id]: { ...cf } }
          : prev.featureCustomFields,
      }));
      setSelectedLocationId(copy.id);
      pushHistory(copy.id, 'duplicated', `Duplicated "${loc.name}"`);
      await queueOrRunCloud(
        { type: 'upsert_location', location: copy, isCreate: true },
        () => projectUpsertLocation(currentProject.id, copy, true),
      );
      showToast(`Duplicated "${loc.name}".`, 'success');
    },
    [currentProject, canEditActiveProject, extensions, snapshotUndo, pushHistory, queueOrRunCloud, showToast],
  );

  const handleMapClick = useCallback(
    (lat: number, lng: number) => {
      if (!canEditActiveProject) return;
      if (toolMode === 'drop_pin') {
        void handleCreatePinAt(lat, lng);
      } else if (
        toolMode === 'draw_line' ||
        toolMode === 'draw_polygon' ||
        toolMode === 'draw_circle' ||
        toolMode === 'measure_distance' ||
        toolMode === 'measure_area'
      ) {
        setDraftCoords((prev) =>
          toolMode === 'draw_circle' && prev.length >= 2
            ? [prev[0], [lat, lng]]
            : [...prev, [lat, lng]],
        );
      }
    },
    [canEditActiveProject, toolMode, handleCreatePinAt],
  );

  const handleCommitDraftShape = useCallback(async () => {
    if (!currentProject || !canEditActiveProject) return;
    const now = new Date().toISOString();
    let type: VectorFeature['type'] = 'line';
    let radiusMeters: number | undefined;
    if (toolMode === 'draw_polygon') type = 'polygon';
    else if (toolMode === 'draw_circle') {
      type = 'circle';
      if (draftCoords.length >= 2) {
        radiusMeters = haversineDistanceMeters(
          draftCoords[0][0],
          draftCoords[0][1],
          draftCoords[1][0],
          draftCoords[1][1],
        );
      }
    }
    const vec: VectorFeature = {
      id: generateSafeId('vec'),
      mapId: currentProject.id,
      layerId: activeLayerId,
      type,
      name: draftName.trim() || `${type.charAt(0).toUpperCase() + type.slice(1)} ${mapVectors.length + 1}`,
      notes: '',
      coordinates: type === 'circle' ? [draftCoords[0]] : draftCoords,
      radiusMeters,
      color: draftColor,
      fillColor: draftColor,
      strokeWidth: 3,
      strokeDash: 'solid',
      fillOpacity: 0.2,
      opacity: 0.92,
      customFields: {},
      createdAt: now,
      updatedAt: now,
      createdBy: editorLabel,
      updatedBy: editorLabel,
    };
    snapshotUndo();
    setExtensions((prev) => ({
      ...prev,
      vectorFeatures: [...prev.vectorFeatures, vec],
    }));
    setDraftCoords([]);
    setDraftName('');
    setToolMode('select');
    setSelectedVectorId(vec.id);
    setSelectedLocationId(null);
    pushHistory(vec.id, 'created', `Created ${type} "${vec.name}"`);
    showToast(`Saved "${vec.name}".`, 'success');
  }, [
    currentProject,
    canEditActiveProject,
    toolMode,
    draftCoords,
    activeLayerId,
    draftName,
    mapVectors.length,
    draftColor,
    editorLabel,
    snapshotUndo,
    pushHistory,
    showToast,
  ]);

  const handleAddAttachments = useCallback(
    async (featureId: string, files: FileList) => {
      if (!currentProject || !canEditActiveProject) return;
      const newRecords: FeatureAttachmentRecord[] = [];
      for (const file of Array.from(files)) {
        if (file.size > 4 * 1024 * 1024) {
          showToast(`"${file.name}" exceeds 4 MB inline limit.`, 'error');
          continue;
        }
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.readAsDataURL(file);
        });
        if (!dataUrl) continue;
        newRecords.push({
          id: generateSafeId('att'),
          featureId,
          mapId: currentProject.id,
          name: file.name,
          contentType: file.type || 'application/octet-stream',
          sizeBytes: file.size,
          caption: '',
          kind: file.type.startsWith('image/') ? 'image' : 'document',
          dataUrl,
          createdAt: new Date().toISOString(),
        });
      }
      if (newRecords.length > 0) {
        setExtensions((prev) => ({
          ...prev,
          attachments: [...prev.attachments, ...newRecords],
        }));
        showToast(`Attached ${newRecords.length} file${newRecords.length === 1 ? '' : 's'}.`, 'success');
      }
    },
    [currentProject, canEditActiveProject, showToast],
  );

  // Import into current project + activity log (preserving Google My Maps layers, icons, and shapes)
  const handleConfirmImport = useCallback(
    async (
      points: ParsedImportPoint[],
      customFieldDefs?: CustomFieldDef[],
      onProgress?: (info: { label: string; current: number; total: number }) => void,
      extras?: ImportConfirmExtras,
    ) => {
      if (!currentProject || !canEditActiveProject || !user) return;
      const now = new Date().toISOString();
      const vectorsIn = extras?.vectors || [];
      const organizeByLayers = Boolean(extras?.organizeByLayers);
      const layerVisibility = extras?.layerVisibility || {};
      const total = points.length + vectorsIn.length;
      const chunkSize = 250;

      // Resolve or create MapLayers (including nested groups and empty layers)
      const layerNamesToCreate: string[] = [];
      const sampleStyleByKey = new Map<string, { color?: string; icon?: CategoryIconKey }>();
      let createdLayers: MapLayer[] = [];
      let layerIdByName = new Map<string, string>();
      if (organizeByLayers) {
        if (Array.isArray(extras?.layerNames)) {
          extras.layerNames.forEach((nm) => {
            if (nm && nm.trim()) layerNamesToCreate.push(nm.trim());
          });
        }
        points.forEach((p) => {
          const clean = (p.layerName || '').trim();
          if (!clean) return;
          layerNamesToCreate.push(clean);
          const key = clean.toLowerCase();
          if (!sampleStyleByKey.has(key)) {
            sampleStyleByKey.set(key, { color: p.color, icon: p.iconKey });
          }
        });
        vectorsIn.forEach((v) => {
          const clean = (v.layerName || '').trim();
          if (!clean) return;
          layerNamesToCreate.push(clean);
          const key = clean.toLowerCase();
          if (!sampleStyleByKey.has(key)) {
            sampleStyleByKey.set(key, { color: v.color });
          }
        });

        const resolved = resolveOrCreateLayerHierarchy({
          mapId: currentProject.id,
          existingLayers: extensions.layers,
          layerNames: layerNamesToCreate,
          layerVisibility,
          sampleStyleByKey,
          idFactory: () => generateSafeId('lay'),
          nowIso: now,
        });
        createdLayers = resolved.createdLayers;
        layerIdByName = resolved.layerIdByPath;
      }

      const created: LocationRecord[] = [];
      const customFieldsBatch: Record<string, CustomFieldValues> = {};
      const layerMapBatch: Record<string, string> = {};
      const featureIconsBatch: Record<string, CategoryIconKey> = {};
      const fieldKeysByLayer = new Map<string, Set<string>>();

      const recordFieldKeys = (layerKey: string, cf?: CustomFieldValues) => {
        if (!cf) return;
        const keys = Object.keys(cf);
        if (keys.length === 0) return;
        const set = fieldKeysByLayer.get(layerKey) || new Set<string>();
        keys.forEach((k) => set.add(k));
        fieldKeysByLayer.set(layerKey, set);
      };

      for (let i = 0; i < points.length; i += chunkSize) {
        const slice = points.slice(i, i + chunkSize);
        for (const p of slice) {
          const id = generateSafeId('loc');
          const resolvedLayerId =
            organizeByLayers && p.layerName
              ? layerIdByName.get(p.layerName.trim().toLowerCase()) || activeLayerId
              : activeLayerId;

          created.push({
            id,
            mapId: currentProject.id,
            ownerId: currentProject.ownerId,
            name: p.name,
            categoryId: p.categoryId || currentProject.defaultCategoryId,
            color: p.color,
            lat: p.lat,
            lng: p.lng,
            coordinateSource: p.coordinateSource,
            accuracyMeters: null,
            verifiedAt: null,
            village: p.village,
            commune: p.commune,
            district: p.district,
            province: p.province,
            placeDescription: p.placeDescription,
            status: p.status,
            notes: p.notes,
            surveyDate: p.surveyDate || now.slice(0, 10),
            responsibleStaff: p.responsibleStaff || editorLabel,
            photos: [],
            createdAt: now,
            updatedAt: now,
            createdBy: editorLabel,
            updatedBy: editorLabel,
            deletedAt: null,
            deletedWithMapId: null,
            version: 1,
          });
          if (p.customFields && Object.keys(p.customFields).length > 0) {
            customFieldsBatch[id] = p.customFields;
            recordFieldKeys(resolvedLayerId || '__map__', p.customFields);
          }
          if (resolvedLayerId) {
            layerMapBatch[id] = resolvedLayerId;
          }
          if (p.iconKey) {
            featureIconsBatch[id] = p.iconKey;
          }
        }
        onProgress?.({
          label: 'Creating map markers…',
          current: Math.min(i + chunkSize, points.length),
          total: Math.max(1, total),
        });
        if (points.length > chunkSize) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      const createdVectors: VectorFeature[] = vectorsIn.map((v) => {
        const resolvedLayerId =
          organizeByLayers && v.layerName
            ? layerIdByName.get(v.layerName.trim().toLowerCase()) || activeLayerId
            : activeLayerId;
        if (v.customFields && Object.keys(v.customFields).length > 0) {
          recordFieldKeys(resolvedLayerId || '__map__', v.customFields);
        }
        return {
          id: generateSafeId('vec'),
          mapId: currentProject.id,
          layerId: resolvedLayerId,
          type: v.type,
          name: v.name,
          notes: v.notes,
          coordinates: v.coordinates,
          color: v.color,
          fillColor: v.fillColor || v.color,
          strokeWidth: v.strokeWidth || 3,
          strokeDash: 'solid',
          fillOpacity: v.fillOpacity ?? 0.25,
          opacity: v.opacity ?? 1,
          customFields: v.customFields || {},
          createdAt: now,
          updatedAt: now,
          createdBy: editorLabel,
          updatedBy: editorLabel,
        };
      });

      snapshotUndo();
      if (created.length > 0) {
        setLocations((prev) => [...prev, ...created]);
      }

      if (
        createdLayers.length > 0 ||
        createdVectors.length > 0 ||
        Object.keys(layerMapBatch).length > 0 ||
        Object.keys(featureIconsBatch).length > 0 ||
        Object.keys(customFieldsBatch).length > 0 ||
        (customFieldDefs && customFieldDefs.length > 0)
      ) {
        setExtensions((prev) => {
          const nextLayers =
            createdLayers.length > 0 ? [...prev.layers, ...createdLayers] : prev.layers;
          const nextFlm =
            Object.keys(layerMapBatch).length > 0
              ? { ...prev.featureLayerMap, ...layerMapBatch }
              : prev.featureLayerMap;
          const nextIcons =
            Object.keys(featureIconsBatch).length > 0
              ? { ...(prev.featureIcons || {}), ...featureIconsBatch }
              : prev.featureIcons;
          const nextCustomValues =
            Object.keys(customFieldsBatch).length > 0
              ? { ...prev.featureCustomFields, ...customFieldsBatch }
              : prev.featureCustomFields;
          const nextVectors =
            createdVectors.length > 0
              ? [...prev.vectorFeatures, ...createdVectors]
              : prev.vectorFeatures;

          let nextSchemas = [...prev.formSchemas];
          if (customFieldDefs && customFieldDefs.length > 0) {
            const targetLayers =
              fieldKeysByLayer.size > 0
                ? Array.from(fieldKeysByLayer.entries())
                : [[activeLayerId || '__map__', new Set(customFieldDefs.map((f) => f.key))] as const];

            for (const [layerKey, usedKeys] of targetLayers) {
              const targetLayerId = layerKey === '__map__' ? null : layerKey;
              const layerDefs = customFieldDefs.filter((f) => usedKeys.has(f.key));
              if (layerDefs.length === 0) continue;
              const schemaIdx = nextSchemas.findIndex(
                (s) => s.mapId === currentProject.id && s.layerId === targetLayerId,
              );
              if (schemaIdx >= 0) {
                const existing = nextSchemas[schemaIdx];
                const existingKeys = new Set(existing.fields.map((f) => f.key));
                const additions = layerDefs.filter((f) => !existingKeys.has(f.key));
                if (additions.length > 0) {
                  const mergedFields = [
                    ...existing.fields,
                    ...additions.map((f, idx) => ({ ...f, order: existing.fields.length + idx })),
                  ];
                  nextSchemas[schemaIdx] = { ...existing, fields: mergedFields, updatedAt: now };
                }
              } else {
                nextSchemas.push({
                  id: generateSafeId('sch'),
                  mapId: currentProject.id,
                  layerId: targetLayerId,
                  fields: layerDefs.map((f, idx) => ({ ...f, order: idx })),
                  updatedAt: now,
                });
              }
            }
          }

          return {
            ...prev,
            layers: nextLayers,
            featureLayerMap: nextFlm,
            featureIcons: nextIcons,
            featureCustomFields: nextCustomValues,
            vectorFeatures: nextVectors,
            formSchemas: nextSchemas,
          };
        });
      }

      const firstLeafCreated = createdLayers.find((l) => !l.isGroup);
      if (firstLeafCreated) {
        setActiveLayerId(firstLeafCreated.id);
      }

      setFitRequestKey((k) => k + 1);
      let syncOutcome: 'synced' | 'queued' = 'synced';
      if (created.length > 0) {
        onProgress?.({
          label: effectivelyOffline
            ? 'Saved locally for offline use…'
            : `Saving to cloud (0/${created.length})…`,
          current: 0,
          total: created.length,
        });
        syncOutcome = await queueOrRunCloud(
          { type: 'batch_create_locations', locations: created },
          () =>
            projectBatchCreateLocations(currentProject.id, created, (done, tot) => {
              onProgress?.({
                label: `Saving to cloud (${done}/${tot})…`,
                current: done,
                total: tot,
              });
            }),
        );
      }

      void logActivityEvent({
        actorUid: user.uid,
        actorEmail: userEmail,
        actorName: editorLabel,
        action: 'data_imported',
        targetType: 'project',
        targetId: currentProject.id,
        targetName: currentProject.name,
        ownerUid: currentProject.ownerId,
        details: `Imported ${created.length} pins, ${createdVectors.length} shapes${createdLayers.length > 0 ? `, and ${createdLayers.length} layers` : ''} into "${currentProject.name}"${syncOutcome === 'queued' ? ' (queued for cloud sync)' : ''}`,
      });

      const summaryParts = [
        created.length > 0 ? `${created.length} ${created.length === 1 ? 'location' : 'locations'}` : '',
        createdVectors.length > 0
          ? `${createdVectors.length} ${createdVectors.length === 1 ? 'shape' : 'shapes'}`
          : '',
        createdLayers.length > 0
          ? `${createdLayers.length} ${createdLayers.length === 1 ? 'layer' : 'layers'}`
          : '',
      ].filter(Boolean);
      if (syncOutcome === 'queued') {
        showToast(
          `Imported ${summaryParts.join(', ')} locally. Cloud sync is queued and will retry automatically.`,
          'info',
        );
      } else {
        showToast(`Imported ${summaryParts.join(', ')}.`, 'success');
      }
    },
    [
      currentProject,
      canEditActiveProject,
      user,
      userEmail,
      editorLabel,
      activeLayerId,
      extensions.layers,
      snapshotUndo,
      effectivelyOffline,
      queueOrRunCloud,
      showToast,
    ],
  );

  const handleStartBackgroundImport = useCallback(
    (
      points: ParsedImportPoint[],
      customFieldDefs?: CustomFieldDef[],
      sourceLabel?: string,
      extras?: ImportConfirmExtras,
    ) => {
      const total = points.length + (extras?.vectors?.length || 0);
      const shortName =
        sourceLabel && sourceLabel.length > 26
          ? `${sourceLabel.slice(0, 24)}…`
          : sourceLabel || 'file';
      const task = startBackgroundTask(
        'import',
        `Importing ${shortName}`,
        total,
        `Preparing ${total} ${total === 1 ? 'item' : 'items'}…`,
      );
      void handleConfirmImport(
        points,
        customFieldDefs,
        (info) => {
          const isCloud =
            info.label.startsWith('Saving to cloud') ||
            info.label.startsWith('Saved locally');
          const pct =
            info.total > 0
              ? isCloud
                ? 50 + Math.round((info.current / info.total) * 50)
                : Math.round((info.current / info.total) * 50)
              : 50;
          task.update({
            current: info.current,
            total: info.total,
            percent: pct,
            detail: info.label,
          });
        },
        extras,
      )
        .then(() => {
          task.complete(`Imported ${total} ${total === 1 ? 'item' : 'items'}`);
        })
        .catch((err) => {
          const msg = err instanceof Error ? err.message : 'Import failed.';
          task.fail(msg);
          showToast(msg, 'error');
        });
    },
    [handleConfirmImport, startBackgroundTask, showToast],
  );

  const logExportActivity = useCallback(
    (kind: string, filename: string) => {
      if (!user || !currentProject) return;
      void logActivityEvent({
        actorUid: user.uid,
        actorEmail: userEmail,
        actorName: editorLabel,
        action: 'data_exported',
        targetType: 'project',
        targetId: currentProject.id,
        targetName: currentProject.name,
        ownerUid: currentProject.ownerId,
        details: `Exported ${kind.toUpperCase()} (${filename}) from "${currentProject.name}"`,
      });
    },
    [user, currentProject, userEmail, editorLabel],
  );

  // Exports
  const handleExportCsv = async () => {
    if (!currentMap) return;
    const total = activeLocations.length;
    const task = startBackgroundTask('export', 'Exporting CSV', total, `Preparing ${total} rows…`);
    try {
      const csv = await exportMapToCsvAsync(
        currentMap,
        activeLocations,
        projectCategories,
        (done, tot) => {
          task.update({
            current: done,
            total: tot,
            percent: tot > 0 ? Math.round((done / tot) * 95) : 95,
            detail: 'Formatting CSV…',
          });
        },
        {
          layers: mapLayers,
          featureLayerMap: extensions.featureLayerMap,
          vectorFeatures: extensions.vectorFeatures,
          featureIcons: extensions.featureIcons,
          featureCustomFields: extensions.featureCustomFields,
        },
      );
      const filename = `${slugifyFilename(currentMap.name)}.csv`;
      triggerFileDownload(filename, csv, 'text/csv;charset=utf-8');
      logExportActivity('csv', filename);
      task.complete(`Saved ${filename}`);
    } catch (err) {
      task.fail(err instanceof Error ? err.message : 'CSV export failed.');
    }
  };

  const handleExportGeoJson = async () => {
    if (!currentMap) return;
    const total = activeLocations.length;
    const task = startBackgroundTask('export', 'Exporting GeoJSON', total, `Preparing ${total} features…`);
    try {
      const json = await exportMapToGeoJsonAsync(
        currentMap,
        activeLocations,
        projectCategories,
        (done, tot) => {
          task.update({
            current: done,
            total: tot,
            percent: tot > 0 ? Math.round((done / tot) * 95) : 95,
            detail: 'Building GeoJSON…',
          });
        },
        {
          layers: mapLayers,
          featureLayerMap: extensions.featureLayerMap,
          vectorFeatures: extensions.vectorFeatures,
          featureIcons: extensions.featureIcons,
          featureCustomFields: extensions.featureCustomFields,
        },
      );
      const filename = `${slugifyFilename(currentMap.name)}.geojson`;
      triggerFileDownload(filename, json, 'application/geo+json');
      logExportActivity('geojson', filename);
      task.complete(`Saved ${filename}`);
    } catch (err) {
      task.fail(err instanceof Error ? err.message : 'GeoJSON export failed.');
    }
  };

  const handleExportXlsx = async () => {
    if (!currentMap) return;
    const total = activeLocations.length;
    const task = startBackgroundTask('export', 'Exporting Excel (.xlsx)', total, `Preparing ${total} rows…`);
    try {
      const filename = `${slugifyFilename(currentMap.name)}.xlsx`;
      // Collect union of custom field definitions across ALL layers of this project
      const allProjectSchemas = extensions.formSchemas.filter(
        (s) => s.mapId === currentMap.id,
      );
      const mergedFields: CustomFieldDef[] = [];
      const seenFieldKeys = new Set<string>();
      for (const s of allProjectSchemas) {
        for (const f of s.fields) {
          if (!seenFieldKeys.has(f.key)) {
            seenFieldKeys.add(f.key);
            mergedFields.push(f);
          }
        }
      }
      await exportLocationsToXlsxAsync(
        filename,
        activeLocations,
        projectCategories,
        mapLayers,
        extensions.featureLayerMap,
        mergedFields,
        extensions.featureCustomFields,
        (done, tot, detail) => {
          task.update({
            current: done,
            total: tot,
            percent: tot > 0 ? Math.round((done / tot) * 95) : 95,
            detail,
          });
        },
      );
      logExportActivity('xlsx', filename);
      task.complete(`Saved ${filename}`);
    } catch (err) {
      task.fail(err instanceof Error ? err.message : 'Excel export failed.');
    }
  };

  // Restore JSON backup as new private /projects/{id} project(s)
  const handleRestoreBackup = async (backup: BackupFileV1) => {
    if (!user) return;
    const restored = prepareNonDestructiveRestore(backup, user.uid, editorLabel, () =>
      generateSafeId('r'),
    );
    const createdProjects: ProjectRecord[] = [];
    let totalRestoredLayers = 0;
    for (const rMap of restored.maps) {
      const mapLocs = restored.locations.filter((l) => l.mapId === rMap.id);
      const mapLocIdSet = new Set(mapLocs.map((l) => l.id));
      const newProj = await createProjectRecord({
        ownerId: user.uid,
        ownerName: editorLabel,
        ownerEmail: userEmail,
        name: rMap.name,
        description: rMap.description,
        projectTeam: rMap.projectTeam,
        defaultCategoryId: rMap.defaultCategoryId,
        categories: backup.categories,
      });
      const remappedLocs = mapLocs.map((l) => ({
        ...l,
        mapId: newProj.id,
        ownerId: user.uid,
      }));
      if (remappedLocs.length > 0) {
        await projectBatchCreateLocations(newProj.id, remappedLocs);
      }
      let restoredLayerCount = 0;
      if (restored.extensions) {
        const layers = restored.extensions.layers
          .filter((ly) => ly.mapId === rMap.id)
          .map((ly) => ({ ...ly, mapId: newProj.id }));
        const layerIdSet = new Set(layers.map((ly) => ly.id));
        const vecs = restored.extensions.vectorFeatures
          .filter((v) => v.mapId === rMap.id)
          .map((v) => ({
            ...v,
            mapId: newProj.id,
            layerId: v.layerId && layerIdSet.has(v.layerId) ? v.layerId : null,
          }));
        const schemas = restored.extensions.formSchemas
          .filter((s) => s.mapId === rMap.id)
          .map((s) => ({
            ...s,
            mapId: newProj.id,
            layerId: s.layerId && layerIdSet.has(s.layerId) ? s.layerId : null,
          }));
        const featureLayerMap: Record<string, string> = {};
        for (const [lid, lyId] of Object.entries(restored.extensions.featureLayerMap)) {
          if (mapLocIdSet.has(lid) && layerIdSet.has(lyId)) {
            featureLayerMap[lid] = lyId;
          }
        }
        const featureCustomFields: Record<string, CustomFieldValues> = {};
        for (const [lid, vals] of Object.entries(restored.extensions.featureCustomFields)) {
          if (mapLocIdSet.has(lid)) {
            featureCustomFields[lid] = vals;
          }
        }
        const featureIcons: Record<string, CategoryIconKey> = {};
        for (const [lid, icon] of Object.entries(restored.extensions.featureIcons)) {
          if (mapLocIdSet.has(lid)) {
            featureIcons[lid] = icon;
          }
        }
        restoredLayerCount = layers.filter((ly) => !ly.isGroup).length;
        totalRestoredLayers += restoredLayerCount;
        await projectSaveExtensions(newProj.id, {
          ...EMPTY_EXTENSIONS,
          layers,
          vectorFeatures: vecs,
          formSchemas: schemas,
          formTemplates: restored.extensions.formTemplates || [],
          featureLayerMap,
          featureCustomFields,
          featureIcons,
        });
      }
      const finalProj: ProjectRecord = {
        ...newProj,
        pinCount: remappedLocs.length,
        layerCount: restoredLayerCount,
        storageBytes: estimateLocationsStorageBytes(remappedLocs),
      };
      await updateProjectStatsOnly(finalProj, finalProj.pinCount, finalProj.layerCount, finalProj.storageBytes);
      createdProjects.push(finalProj);
    }

    await refreshAuthorizedProjects(user, { force: true });
    if (createdProjects[0]) {
      await openProject(createdProjects[0]);
    }
    showToast(
      `Restored ${createdProjects.length} ${createdProjects.length === 1 ? 'project' : 'projects'}, ${totalRestoredLayers} ${totalRestoredLayers === 1 ? 'layer' : 'layers'}, and ${restored.locations.length} pins.`,
      'success',
    );
  };

  // Create a brand-new organized project from a Google My Maps KML/KMZ or link
  const handleCreateProjectFromImport = async (payload: CreateProjectFromImportPayload) => {
    if (!user) return;
    const now = new Date().toISOString();
    const newProj = await createProjectRecord({
      ownerId: user.uid,
      ownerName: editorLabel,
      ownerEmail: userEmail,
      name: payload.projectName.trim() || 'Imported Google My Maps Project',
      description: payload.projectDescription || '',
      projectTeam: 'General',
      defaultCategoryId: DEFAULT_CATEGORIES[0].id,
      categories: DEFAULT_CATEGORIES,
    });

    let layers: MapLayer[] = [];
    let layerIdByName = new Map<string, string>();
    const layerVisibility = payload.layerVisibility || {};

    if (payload.organizeByLayers) {
      const layerNamesToCreate: string[] = [];
      const sampleStyleByKey = new Map<string, { color?: string; icon?: CategoryIconKey }>();
      if (Array.isArray(payload.layerNames)) {
        payload.layerNames.forEach((nm) => {
          if (nm && nm.trim()) layerNamesToCreate.push(nm.trim());
        });
      }
      payload.points.forEach((p) => {
        const clean = (p.layerName || '').trim();
        if (!clean) return;
        layerNamesToCreate.push(clean);
        const key = clean.toLowerCase();
        if (!sampleStyleByKey.has(key)) {
          sampleStyleByKey.set(key, { color: p.color, icon: p.iconKey });
        }
      });
      payload.vectors.forEach((v) => {
        const clean = (v.layerName || '').trim();
        if (!clean) return;
        layerNamesToCreate.push(clean);
        const key = clean.toLowerCase();
        if (!sampleStyleByKey.has(key)) {
          sampleStyleByKey.set(key, { color: v.color });
        }
      });

      const resolved = resolveOrCreateLayerHierarchy({
        mapId: newProj.id,
        existingLayers: [],
        layerNames: layerNamesToCreate,
        layerVisibility,
        sampleStyleByKey,
        idFactory: () => generateSafeId('lay'),
        nowIso: now,
      });
      layers = resolved.createdLayers;
      layerIdByName = resolved.layerIdByPath;
    }

    if (layers.length === 0) {
      const lid = generateSafeId('lay');
      layerIdByName.set('__default__', lid);
      layers.push({
        id: lid,
        mapId: newProj.id,
        name: 'Default map layer',
        parentId: null,
        isGroup: false,
        visible: true,
        locked: false,
        order: 0,
        color: '#0F766E',
        icon: 'map-pin',
        style: { ...DEFAULT_LAYER_STYLE },
        createdAt: now,
        updatedAt: now,
      });
    }

    const fallbackLayerId = layers.find((l) => !l.isGroup)?.id || layers[0].id;
    const featureLayerMap: Record<string, string> = {};
    const featureCustomFields: Record<string, CustomFieldValues> = {};
    const featureIcons: Record<string, CategoryIconKey> = {};
    const fieldKeysByLayer = new Map<string, Set<string>>();

    const trackFieldKeys = (lid: string, cf?: CustomFieldValues) => {
      if (!cf) return;
      const keys = Object.keys(cf);
      if (keys.length === 0) return;
      const set = fieldKeysByLayer.get(lid) || new Set<string>();
      keys.forEach((k) => set.add(k));
      fieldKeysByLayer.set(lid, set);
    };

    const createdLocs: LocationRecord[] = payload.points.map((p) => {
      const id = generateSafeId('loc');
      const lid =
        (p.layerName ? layerIdByName.get(p.layerName.trim().toLowerCase()) : undefined) ||
        fallbackLayerId;
      featureLayerMap[id] = lid;
      if (p.iconKey) featureIcons[id] = p.iconKey;
      if (p.customFields && Object.keys(p.customFields).length > 0) {
        featureCustomFields[id] = p.customFields;
        trackFieldKeys(lid, p.customFields);
      }
      return {
        id,
        mapId: newProj.id,
        ownerId: user.uid,
        name: p.name,
        categoryId: p.categoryId || newProj.defaultCategoryId,
        color: p.color,
        lat: p.lat,
        lng: p.lng,
        coordinateSource: p.coordinateSource,
        accuracyMeters: null,
        verifiedAt: null,
        village: p.village,
        commune: p.commune,
        district: p.district,
        province: p.province,
        placeDescription: p.placeDescription,
        status: p.status,
        notes: p.notes,
        surveyDate: p.surveyDate || now.slice(0, 10),
        responsibleStaff: p.responsibleStaff || editorLabel,
        photos: [],
        createdAt: now,
        updatedAt: now,
        createdBy: editorLabel,
        updatedBy: editorLabel,
        deletedAt: null,
        deletedWithMapId: null,
        version: 1,
      };
    });

    const vectorFeatures: VectorFeature[] = payload.vectors.map((v) => {
      const lid =
        (v.layerName ? layerIdByName.get(v.layerName.trim().toLowerCase()) : undefined) ||
        fallbackLayerId;
      if (v.customFields && Object.keys(v.customFields).length > 0) {
        trackFieldKeys(lid, v.customFields);
      }
      return {
        id: generateSafeId('vec'),
        mapId: newProj.id,
        layerId: lid,
        type: v.type,
        name: v.name,
        notes: v.notes,
        coordinates: v.coordinates,
        color: v.color,
        fillColor: v.fillColor || v.color,
        strokeWidth: v.strokeWidth || 3,
        strokeDash: 'solid',
        fillOpacity: v.fillOpacity ?? 0.25,
        opacity: v.opacity ?? 1,
        customFields: v.customFields || {},
        createdAt: now,
        updatedAt: now,
        createdBy: editorLabel,
        updatedBy: editorLabel,
      };
    });

    const formSchemas =
      payload.customFieldDefs && payload.customFieldDefs.length > 0
        ? Array.from(fieldKeysByLayer.entries())
            .map(([lid, usedKeys]) => {
              const fields = payload.customFieldDefs!
                .filter((f) => usedKeys.has(f.key))
                .map((f, idx) => ({ ...f, order: idx }));
              if (fields.length === 0) return null;
              return {
                id: generateSafeId('sch'),
                mapId: newProj.id,
                layerId: lid,
                fields,
                updatedAt: now,
              };
            })
            .filter((s): s is NonNullable<typeof s> => s !== null)
        : [];

    try {
      if (createdLocs.length > 0) {
        await projectBatchCreateLocations(newProj.id, createdLocs);
      }

      await projectSaveExtensions(newProj.id, {
        ...EMPTY_EXTENSIONS,
        layers,
        featureLayerMap,
        featureIcons,
        featureCustomFields,
        vectorFeatures,
        formSchemas,
      });
    } catch (err) {
      await cleanupOrphanedEmptyProject(newProj.id);
      throw err;
    }

    const storageBytes = estimateLocationsStorageBytes(createdLocs);
    const leafLayerCount = layers.filter((l) => !l.isGroup).length;
    await updateProjectStatsOnly(newProj, createdLocs.length, leafLayerCount, storageBytes);

    void logActivityEvent({
      actorUid: user.uid,
      actorEmail: userEmail,
      actorName: editorLabel,
      action: 'data_imported',
      targetType: 'project',
      targetId: newProj.id,
      targetName: newProj.name,
      ownerUid: user.uid,
      details: `Created organized Google My Maps project "${newProj.name}" with ${layers.length} layers, ${createdLocs.length} pins, and ${vectorFeatures.length} shapes`,
    });

    await refreshAuthorizedProjects(user, { force: true });
    const hydratedProj: ProjectRecord = {
      ...newProj,
      pinCount: createdLocs.length,
      layerCount: layers.length,
      storageBytes,
    };
    await openProject(hydratedProj);
    showToast(
      `Created "${newProj.name}" with ${layers.length} ${layers.length === 1 ? 'layer' : 'layers'} and ${createdLocs.length} pins.`,
      'success',
    );
  };

  const layerFeatureCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const loc of activeLocations) {
      const lid = extensions.featureLayerMap[loc.id];
      if (lid) counts[lid] = (counts[lid] || 0) + 1;
    }
    for (const vec of mapVectors) {
      if (vec.layerId) counts[vec.layerId] = (counts[vec.layerId] || 0) + 1;
    }
    return counts;
  }, [activeLocations, mapVectors, extensions.featureLayerMap]);

  const unassignedCount = useMemo(
    () =>
      activeLocations.filter((l) => !extensions.featureLayerMap[l.id]).length +
      mapVectors.filter((v) => !v.layerId).length,
    [activeLocations, mapVectors, extensions.featureLayerMap],
  );

  // Loading auth
  if (!authReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-100 dark:bg-slate-950 text-slate-600 dark:text-slate-300">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    );
  }

  // Signed-out entry gate (sharing base URL lands here cleanly without exposing personal data)
  if (!user) {
    return (
      <>
        <SignInScreen
          signingIn={signingIn}
          error={authError}
          sharedInvite={Boolean(activeShareId || initialDeepProjectId)}
          suspendedNotice={suspendedNotice}
          onOpenPrivacyPolicy={() => setShowPrivacyPolicy(true)}
          onGoogleSignIn={async () => {
            setSigningIn(true);
            setAuthError(null);
            setSuspendedNotice(false);
            try {
              const res = await signInWithGoogleAndDrive();
              lastDriveHealthCheckRef.current = Date.now();
              setDriveStatus(getDriveTokenStatus());
              setDriveBannerDismissed(false);
              if (res.driveConnected) {
                showToast('Signed in and connected to Google Drive.', 'success');
              } else {
                showToast(
                  'Signed in, but Google Drive was not connected. Click Connect Drive to enable Drive sync and backups.',
                  'info',
                );
              }
            } catch (err) {
              setAuthError(err instanceof Error ? err.message : 'Sign-in cancelled or failed.');
            } finally {
              setSigningIn(false);
            }
          }}
        />
        <PrivacyPolicyModal
          open={showPrivacyPolicy}
          onClose={() => setShowPrivacyPolicy(false)}
        />
      </>
    );
  }

  // Legacy public static map share viewer (?share=...)
  if (activeShareId) {
    return (
      <SharedMapViewer
        shareId={activeShareId}
        appearance={appearance}
        onBasemapChange={(basemap) => setAppearance((prev) => ({ ...prev, basemap }))}
        onBackToWorkspace={() => {
          setActiveShareId(null);
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('share');
            window.history.replaceState({}, '', url.toString());
          }
        }}
        onStatusToast={showToast}
      />
    );
  }

  const selectedLayerId = selectedLocation
    ? extensions.featureLayerMap[selectedLocation.id] || null
    : selectedVector?.layerId || null;
  const selectedLayerLocked = Boolean(
    !canEditActiveProject ||
      (selectedLayerId && mapLayers.find((l) => l.id === selectedLayerId)?.locked),
  );
  const selectedAttachments = selectedLocation
    ? extensions.attachments.filter((a) => a.featureId === selectedLocation.id)
    : selectedVector
      ? extensions.attachments.filter((a) => a.featureId === selectedVector.id)
      : [];

  const minimizedWindows = (Object.values(windows) as WindowGeometry[]).filter(
    (w) => w.open && w.minimized,
  );

  const railButtons: { id: FloatingWindowId; label: string; icon: typeof Layers }[] = [
    { id: 'layers', label: 'Layers', icon: Layers },
    ...(canEditActiveProject ? [{ id: 'measure' as const, label: 'Draw & measure', icon: Ruler }] : []),
    { id: 'table', label: 'Data table', icon: Table2 },
    ...(canEditActiveProject ? [{ id: 'forms' as const, label: 'Form builder', icon: ClipboardList }] : []),
    ...(canEditActiveProject ? [{ id: 'style' as const, label: 'Style', icon: Palette }] : []),
    { id: 'appearance', label: 'Appearance', icon: SlidersHorizontal },
    { id: 'history', label: 'History', icon: History },
  ];

  // Top-level view rendering
  const renderPrimaryView = () => {
    if (activeView === 'admin' && isSuperAdmin) {
      return (
        <Suspense
          fallback={
            <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
              <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
            </div>
          }
        >
          <SuperAdminDashboard
            adminUser={{ uid: user.uid, email: userEmail, name: editorLabel }}
            onBackToDashboard={() => setActiveView('dashboard')}
            onOpenProject={(proj) => void openProject(proj)}
            onProjectsMutated={async () => {
              await refreshAuthorizedProjects(user, { force: true });
            }}
            onStatusToast={showToast}
          />
        </Suspense>
      );
    }

    if (activeView === 'all_projects_map') {
      return (
        <Suspense
          fallback={
            <div className="min-h-screen flex items-center justify-center bg-slate-200 dark:bg-slate-950">
              <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
            </div>
          }
        >
          <AllProjectsMapView
            userUid={user.uid}
            userEmail={userEmail}
            isSuperAdmin={isSuperAdmin}
            projects={projects}
            appearance={appearance}
            onBasemapChange={(basemap) => setAppearance((prev) => ({ ...prev, basemap }))}
            onClusterEnabledChange={(clusterEnabled) =>
              setAppearance((prev) => ({ ...prev, clusterEnabled }))
            }
            onOpenProject={(proj, locId) => void openProject(proj, locId)}
            onBackToDashboard={() => setActiveView('dashboard')}
            onStatusToast={showToast}
          />
        </Suspense>
      );
    }

    if (activeView === 'dashboard' || !currentProject) {
      return (
        <ProjectsDashboard
          userUid={user.uid}
          userEmail={userEmail}
          userName={editorLabel}
          isSuperAdmin={isSuperAdmin}
          canUserEditPlatform={canUserEditPlatform}
          projects={projects}
          loading={loadingProjects}
          driveStatus={driveStatus}
          driveBannerDismissed={driveBannerDismissed}
          onDismissDriveBanner={() => setDriveBannerDismissed(true)}
          onConnectDrive={async () => {
            try {
              await handleReconnectDrive();
            } catch {
              // Error toast already shown
            }
          }}
          onOpenProject={(proj) => void openProject(proj)}
          onOpenAllProjectsMap={() => setActiveView('all_projects_map')}
          onCreateProject={() => setMapModalTarget({ open: true, project: null })}
          onImportMyMaps={() => setShowDashboardMyMapsImport(true)}
          onRenameProject={(proj) => setMapModalTarget({ open: true, project: proj })}
          onDuplicateProject={async (proj) => {
            try {
              const dup = await duplicateProjectRecord(proj, {
                uid: user.uid,
                email: userEmail,
                name: editorLabel,
              });
              setProjects((prev) => {
                const next = [dup, ...prev];
                saveCachedProjectList(user.uid, next);
                return next;
              });
              showToast(`Duplicated "${proj.name}" into your workspace.`, 'success');
            } catch (err) {
              showToast(
                err instanceof Error ? err.message : `Could not duplicate "${proj.name}".`,
                'error',
              );
            }
          }}
          onShareProject={(proj) => setShareTargetProject(proj)}
          onSnapshotProject={async (proj) => {
            try {
              const snap = await createProjectBackupSnapshot({
                project: proj,
                reason: 'manual',
                actor: { uid: user.uid, email: userEmail },
              });
              if (!snap) {
                showToast('Could not save recovery snapshot. Refresh your project list and try again.', 'error');
                return;
              }
              showToast(`Saved recovery snapshot for "${proj.name}".`, 'success');
            } catch (err) {
              showToast(
                err instanceof Error ? err.message : `Could not save snapshot for "${proj.name}".`,
                'error',
              );
            }
          }}
          onTrashProject={(proj) => {
            setConfirmDialog({
              title: `Move "${proj.name}" to Trash?`,
              message:
                'A recovery backup snapshot will be saved automatically. You can restore this project anytime from Trash.',
              confirmLabel: 'Move to Trash',
              tone: 'warning',
              onConfirm: async () => {
                try {
                  const updated = await trashOrRestoreProject(
                    proj,
                    new Date().toISOString(),
                    { uid: user.uid, email: userEmail, name: editorLabel },
                  );
                  setProjects((prev) => {
                    const next = prev.map((p) => (p.id === proj.id ? updated : p));
                    saveCachedProjectList(user.uid, next);
                    return next;
                  });
                  showToast(`Moved "${proj.name}" to Trash.`, 'info');
                } catch (err) {
                  if (err instanceof Error && err.name === 'ProjectNotFoundError') {
                    setProjects((prev) => {
                      const next = prev.filter((p) => p.id !== proj.id);
                      saveCachedProjectList(user.uid, next);
                      return next;
                    });
                    showToast(`"${proj.name}" was already removed from the cloud.`, 'info');
                    return;
                  }
                  showToast(
                    err instanceof Error ? err.message : `Could not move "${proj.name}" to Trash.`,
                    'error',
                  );
                }
              },
            });
          }}
          onRestoreProject={async (proj) => {
            try {
              const updated = await trashOrRestoreProject(proj, null, {
                uid: user.uid,
                email: userEmail,
                name: editorLabel,
              });
              setProjects((prev) => {
                const next = prev.map((p) => (p.id === proj.id ? updated : p));
                saveCachedProjectList(user.uid, next);
                return next;
              });
              showToast(`Restored "${proj.name}".`, 'success');
            } catch (err) {
              if (err instanceof Error && err.name === 'ProjectNotFoundError') {
                setProjects((prev) => {
                  const next = prev.filter((p) => p.id !== proj.id);
                  saveCachedProjectList(user.uid, next);
                  return next;
                });
                showToast(`"${proj.name}" no longer exists in the cloud.`, 'info');
                return;
              }
              showToast(
                err instanceof Error ? err.message : `Could not restore "${proj.name}".`,
                'error',
              );
            }
          }}
          onDeleteProjectForever={(proj) => {
            setConfirmDialog({
              title: `Permanently delete "${proj.name}"?`,
              message:
                'All markers and photos inside this project will be deleted permanently (a recovery snapshot is preserved for administrators). This cannot be undone.',
              confirmLabel: 'Delete forever',
              tone: 'danger',
              onConfirm: async () => {
                try {
                  await deleteProjectPermanently(proj, {
                    uid: user.uid,
                    email: userEmail,
                    name: editorLabel,
                  });
                  setProjects((prev) => {
                    const next = prev.filter((p) => p.id !== proj.id);
                    saveCachedProjectList(user.uid, next);
                    return next;
                  });
                  showToast(`Deleted "${proj.name}".`, 'info');
                } catch (err) {
                  showToast(
                    err instanceof Error ? err.message : `Could not delete "${proj.name}".`,
                    'error',
                  );
                }
              },
            });
          }}
          onOpenAdminDashboard={() => setActiveView('admin')}
          onOpenPrivacyPolicy={() => setShowPrivacyPolicy(true)}
          onOpenAccountModal={() => setShowAccount(true)}
          onOpenBackupModal={() => setShowBackup(true)}
        />
      );
    }

    // Active Project Map Workspace
    return (
      <div className="relative w-screen h-screen overflow-hidden bg-slate-200 dark:bg-slate-950 text-slate-900 dark:text-slate-100 select-none sm:select-auto">
        <MapCanvas
          locations={activeLocations}
          vectorFeatures={mapVectors}
          categories={projectCategories}
          layers={mapLayers}
          featureLayerMap={extensions.featureLayerMap}
          featureCustomFields={extensions.featureCustomFields}
          featureIcons={extensions.featureIcons}
          selectedLocationId={selectedLocationId}
          selectedVectorId={selectedVectorId}
          appearance={appearance}
          onBasemapChange={(basemap: BasemapLayer) =>
            setAppearance((prev) => ({ ...prev, basemap }))
          }
          onIconScaleChange={(iconScale) =>
            setAppearance((prev) => ({ ...prev, iconScale }))
          }
          onClusterEnabledChange={(clusterEnabled) =>
            setAppearance((prev) => ({ ...prev, clusterEnabled }))
          }
          toolMode={canEditActiveProject ? toolMode : 'select'}
          draftCoords={draftCoords}
          draftColor={draftColor}
          onMapClickCoordinates={handleMapClick}
          onSelectLocation={(id, anchor) => {
            setSelectedLocationId(id);
            setSelectedVectorId(null);
            setPopupAnchor(anchor);
            setPopupDismissed(false);
          }}
          onSelectVector={(id, anchor) => {
            setSelectedVectorId(id);
            setSelectedLocationId(null);
            setPopupAnchor(anchor);
            setPopupDismissed(false);
          }}
          onClearSelection={() => {
            setSelectedLocationId(null);
            setSelectedVectorId(null);
            setPopupDismissed(false);
          }}
          onMoveLocation={(id, lat, lng) => {
            if (canEditActiveProject) void handleUpdateLocation(id, { lat, lng });
          }}
          onMoveVectorVertex={(vecId, idx, lat, lng) => {
            if (!canEditActiveProject) return;
            snapshotUndo();
            setExtensions((prev) => ({
              ...prev,
              vectorFeatures: prev.vectorFeatures.map((v) =>
                v.id === vecId
                  ? {
                      ...v,
                      coordinates: v.coordinates.map((c, i) => (i === idx ? [lat, lng] : c)),
                      updatedAt: new Date().toISOString(),
                    }
                  : v,
              ),
            }));
          }}
          onContextMenu={(menu) => setContextMenu(menu)}
          fitRequestKey={fitRequestKey}
          focusTarget={focusTarget}
          onStatusToast={showToast}
        />

        {/* Top Floating Command Bar with Back to Dashboard & Project Switcher */}
        <header className="fixed top-3 left-3 right-3 z-[450] flex items-center gap-2 pointer-events-none">
          <button
            type="button"
            onClick={returnToDashboard}
            title="Return to My Projects Dashboard"
            className="fa-glass pointer-events-auto h-9 px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Projects</span>
          </button>

          <div ref={mapMenuRef} className="relative pointer-events-auto shrink-0">
            <button
              type="button"
              onClick={() => setMapMenuOpen((v) => !v)}
              className="fa-glass h-9 px-2.5 sm:px-3 rounded-xl flex items-center gap-2 text-[13px] font-semibold text-slate-900 dark:text-slate-100 hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer whitespace-nowrap"
            >
              <Compass className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
              <span className="hidden sm:inline max-w-[175px] truncate">
                {currentProject.name}
              </span>
              <ChevronDown className="w-3.5 h-3.5 opacity-60 shrink-0" />
            </button>

            {mapMenuOpen && (
              <div className="fa-glass-window absolute left-0 mt-2 w-72 rounded-2xl overflow-hidden z-[620] py-1.5 text-xs">
                <div className="px-3 py-1.5 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between">
                  <span className="font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider text-[10px]">
                    Switch project
                  </span>
                  {canUserEditPlatform && (
                    <button
                      type="button"
                      onClick={() => {
                        setMapMenuOpen(false);
                        setMapModalTarget({ open: true, project: null });
                      }}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                    >
                      <FolderPlus className="w-3 h-3" />
                      New project
                    </button>
                  )}
                </div>

                <div className="max-h-56 overflow-y-auto">
                  {activeAuthorizedProjects.map((p) => {
                    const r = resolveUserProjectRole(p, user.uid, userEmail, isSuperAdmin) || 'viewer';
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          if (p.id !== currentProject.id) void openProject(p);
                          else setMapMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer ${
                          p.id === currentProject.id ? 'bg-teal-500/12 font-semibold' : ''
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate">{p.name}</div>
                          <div className="text-[10px] text-slate-400 capitalize">{r}</div>
                        </div>
                        <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                          {p.pinCount}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="pt-1 mt-1 border-t border-slate-900/10 dark:border-white/10 px-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMapMenuOpen(false);
                      setActiveView('all_projects_map');
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-900/5 dark:hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Globe className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                    All Projects Map View
                  </button>

                  {isSuperAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setMapMenuOpen(false);
                        setActiveView('admin');
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-900/5 dark:hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer font-medium"
                    >
                      <Shield className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                      Super Admin Console
                    </button>
                  )}

                  {canShareActiveProject && (
                    <button
                      type="button"
                      onClick={() => {
                        setMapMenuOpen(false);
                        setShareTargetProject(currentProject);
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-900/5 dark:hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Share2 className="w-3.5 h-3.5 text-slate-500" />
                      Share &amp; permissions
                    </button>
                  )}

                  {(activeProjectRole === 'owner' || isSuperAdmin) && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMapMenuOpen(false);
                          setMapModalTarget({ open: true, project: currentProject });
                        }}
                        className="flex-1 px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-900/5 dark:hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Settings2 className="w-3.5 h-3.5 text-slate-500" />
                        Project settings
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMapMenuOpen(false);
                          setShowCategories(true);
                        }}
                        className="px-2.5 py-1.5 rounded-lg hover:bg-slate-900/5 dark:hover:bg-white/10 cursor-pointer"
                      >
                        Presets
                      </button>
                    </div>
                  )}

                  {canUserEditPlatform && (
                    <button
                      type="button"
                      onClick={async () => {
                        setMapMenuOpen(false);
                        const dup = await duplicateProjectRecord(currentProject, {
                          uid: user.uid,
                          email: userEmail,
                          name: editorLabel,
                        });
                        setProjects((prev) => [dup, ...prev]);
                        await openProject(dup);
                        showToast(`Duplicated "${currentProject.name}".`, 'success');
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left hover:bg-slate-900/5 dark:hover:bg-white/10 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5 text-slate-500" />
                      Duplicate project
                    </button>
                  )}
                </div>

                {canEditActiveProject && locations.length > 0 && (
                  <div className="pt-1 mt-1 border-t border-slate-900/10 dark:border-white/10 px-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setMapMenuOpen(false);
                        requestClearAllLocations();
                      }}
                      className="w-full px-2.5 py-1.5 rounded-lg text-left text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Clear project pins
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="pointer-events-auto flex-1 min-w-0 flex">
            <UniversalSearchBar
              inputRef={searchInputRef}
              locations={activeLocations}
              layers={mapLayers}
              vectorFeatures={mapVectors}
              featureCustomFields={extensions.featureCustomFields}
              onSelectLocation={(loc) => {
                setSelectedLocationId(loc.id);
                setSelectedVectorId(null);
                setPopupDismissed(false);
                setFocusTarget({ lat: loc.lat, lng: loc.lng, zoom: 16, key: Date.now() });
              }}
              onSelectVector={(vec) => {
                setSelectedVectorId(vec.id);
                setSelectedLocationId(null);
                setPopupDismissed(false);
                if (vec.coordinates[0]) {
                  setFocusTarget({
                    lat: vec.coordinates[0][0],
                    lng: vec.coordinates[0][1],
                    zoom: 15,
                    key: Date.now(),
                  });
                }
              }}
              onFocusLayer={(layer) => {
                setActiveLayerId(layer.id);
                openWindow('layers');
              }}
              onFlyToCoords={(lat, lng) => {
                setFocusTarget({ lat, lng, zoom: 16, key: Date.now() });
              }}
              onCreatePinAt={(lat, lng, label) => {
                if (canEditActiveProject) void handleCreatePinAt(lat, lng, label);
              }}
            />
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
            {canEditActiveProject &&
              (undoStack.past.length > 0 || undoStack.future.length > 0) && (
                <div className="fa-glass hidden md:flex items-center rounded-xl overflow-hidden h-9">
                  <button
                    type="button"
                    disabled={undoStack.past.length === 0}
                    onClick={handleUndo}
                    title="Undo (Ctrl+Z)"
                    aria-label="Undo"
                    className="w-8 h-9 flex items-center justify-center hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    <Undo2 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={undoStack.future.length === 0}
                    onClick={handleRedo}
                    title="Redo (Ctrl+Shift+Z)"
                    aria-label="Redo"
                    className="w-8 h-9 flex items-center justify-center hover:bg-slate-900/5 dark:hover:bg-white/10 disabled:opacity-35 cursor-pointer"
                  >
                    <Redo2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

            {!canEditActiveProject && (
              <div className="fa-glass h-9 px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                <Eye className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                <span>View only</span>
              </div>
            )}

            {canEditActiveProject && (
              <button
                type="button"
                onClick={() => {
                  setDraftCoords([]);
                  setToolMode((prev) => (prev === 'drop_pin' ? 'select' : 'drop_pin'));
                }}
                aria-pressed={toolMode === 'drop_pin'}
                title="Add marker on map (P)"
                className={`h-9 px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap transition-all ${
                  toolMode === 'drop_pin'
                    ? 'bg-gradient-to-r from-teal-600 via-cyan-600 to-sky-600 text-white shadow-md shadow-cyan-600/30 border border-cyan-500/50'
                    : 'fa-glass text-teal-800 dark:text-teal-200 hover:bg-teal-50/90 dark:hover:bg-teal-950/60'
                }`}
              >
                <MapPinPlus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Add marker</span>
              </button>
            )}

            {canShareActiveProject && (
              <button
                type="button"
                onClick={() => setShareTargetProject(currentProject)}
                title="Share & permissions"
                className="fa-glass h-9 px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold text-sky-800 dark:text-sky-200 hover:bg-sky-50/90 dark:hover:bg-sky-950/60 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Share2 className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
                <span className="hidden sm:inline">Share</span>
              </button>
            )}

            {canEditActiveProject && (
              <button
                type="button"
                onClick={() => setShowImport(true)}
                title="Import KML, KMZ, GeoJSON, CSV, XLSX"
                className="fa-glass h-9 px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-800 dark:text-indigo-200 hover:bg-indigo-50/90 dark:hover:bg-indigo-950/60 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                <span className="hidden sm:inline">Import</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowBackup(true)}
              title="Export & backup"
              className="fa-glass h-9 px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-semibold text-violet-800 dark:text-violet-200 hover:bg-violet-50/90 dark:hover:bg-violet-950/60 cursor-pointer whitespace-nowrap transition-colors"
            >
              <HardDrive className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
              <span className="hidden md:inline">Export</span>
            </button>

            <button
              type="button"
              onClick={() => setShowAccount(true)}
              title={effectivelyOffline ? 'Offline mode' : 'Account & sync'}
              aria-label="Account & sync"
              className={`fa-glass h-9 w-9 rounded-xl flex items-center justify-center cursor-pointer ${
                effectivelyOffline ? 'text-amber-600 dark:text-amber-400' : ''
              }`}
            >
              {effectivelyOffline ? (
                <WifiOff className="w-4 h-4" />
              ) : loadingProjectData ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <UserIcon className="w-4 h-4" />
              )}
            </button>
          </div>
        </header>

        {/* Cloud Save Warning Banner (only shown when saving layers/fields actually failed) */}
        {extSaveError && (
          <div
            role="alert"
            className="fixed top-14 left-1/2 -translate-x-1/2 z-[460] max-w-[calc(100vw-24px)] rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/95 dark:bg-rose-950/95 backdrop-blur-md shadow-lg px-3.5 py-2 flex flex-wrap items-center gap-2.5 text-xs text-rose-900 dark:text-rose-100"
          >
            <span className="font-semibold">Changes not saved to cloud:</span>
            <span className="truncate max-w-[320px]">{extSaveError}</span>
            <button
              type="button"
              onClick={() => {
                lastExtErrorToastRef.current = null;
                setExtSaveRetrySeq((n) => n + 1);
              }}
              className="px-2.5 py-1 rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold cursor-pointer"
            >
              Retry
            </button>
            <button
              type="button"
              onClick={() => setShowBackup(true)}
              className="px-2.5 py-1 rounded-lg border border-rose-300 dark:border-rose-700 hover:bg-rose-100 dark:hover:bg-rose-900 font-medium cursor-pointer"
            >
              Export backup
            </button>
          </div>
        )}

        {/* Subtle Google Drive Reconnect Banner (only shown when Drive isn't connected/expiring and cloud save error isn't active) */}
        {!extSaveError &&
          isOnline &&
          !offlineModePref &&
          !driveBannerDismissed &&
          driveStatus.status !== 'connected' && (
            <div
              role="status"
              className={`fixed top-14 left-1/2 -translate-x-1/2 z-[455] max-w-[calc(100vw-24px)] rounded-xl border backdrop-blur-md shadow-md px-3.5 py-2 flex flex-wrap items-center gap-2 text-xs ${
                driveStatus.status === 'expired'
                  ? 'border-rose-300 dark:border-rose-800 bg-rose-50/95 dark:bg-rose-950/95 text-rose-900 dark:text-rose-100'
                  : 'border-amber-300 dark:border-amber-800 bg-amber-50/95 dark:bg-amber-950/95 text-amber-950 dark:text-amber-100'
              }`}
            >
              <span className="font-semibold">Google Drive · {driveStatus.label}</span>
              <button
                type="button"
                disabled={reconnectingDrive}
                onClick={() => {
                  void handleReconnectDrive().catch(() => {});
                }}
                className={`px-2.5 py-1 rounded-lg text-white font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                  driveStatus.status === 'expired'
                    ? 'bg-rose-700 hover:bg-rose-800'
                    : 'bg-teal-700 hover:bg-teal-800'
                }`}
              >
                {reconnectingDrive
                  ? 'Connecting…'
                  : driveStatus.status === 'expiring_soon'
                    ? 'Refresh'
                    : driveStatus.status === 'expired'
                      ? 'Reconnect'
                      : 'Connect Drive'}
              </button>
              <button
                type="button"
                onClick={() => setDriveBannerDismissed(true)}
                aria-label="Dismiss Google Drive notice"
                className="p-1 rounded-lg hover:bg-slate-900/10 dark:hover:bg-white/10 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

        {/* Left Floating Tool Rail */}
        <nav
          aria-label="Workspace tools"
          className="fa-glass fixed left-3 top-14 md:top-1/2 md:-translate-y-1/2 z-[410] rounded-2xl p-1 flex flex-row md:flex-col gap-1 max-w-[calc(100vw-24px)] overflow-x-auto"
        >
          {railButtons.map(({ id, label, icon: Icon }) => {
            const isOpen = windows[id].open && !windows[id].minimized;
            const isMin = windows[id].open && windows[id].minimized;
            return (
              <button
                key={id}
                type="button"
                onClick={() => toggleWindow(id)}
                title={label}
                aria-label={label}
                aria-pressed={isOpen}
                className={`w-9 h-9 rounded-xl flex items-center justify-center transition-all cursor-pointer relative ${
                  isOpen
                    ? 'bg-gradient-to-br from-teal-500 via-cyan-600 to-sky-600 text-white shadow-md shadow-cyan-600/25'
                    : isMin
                      ? 'bg-gradient-to-br from-teal-500/20 to-sky-500/20 text-teal-700 dark:text-cyan-300 ring-1 ring-teal-500/25'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-gradient-to-br hover:from-teal-500/12 hover:to-sky-500/12 hover:text-teal-700 dark:hover:text-cyan-300'
                }`}
              >
                <Icon className="w-4 h-4" />
              </button>
            );
          })}

          {canEditActiveProject && (
            <>
              <div className="w-px h-auto md:w-auto md:h-px bg-slate-900/10 dark:bg-white/10 my-1.5 md:my-0.5 md:mx-1.5 shrink-0" />
              <button
                type="button"
                onClick={() => setShowTrash(true)}
                title={`Trash (${trashedLocationsCount})`}
                aria-label="Open Trash"
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer relative"
              >
                <Trash2 className="w-4 h-4" />
                {trashedLocationsCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-rose-500" />
                )}
              </button>
            </>
          )}
        </nav>

        {/* Active Drawing / Edit Banner */}
        {canEditActiveProject && toolMode !== 'select' && (
          <div className="fa-glass-window fixed top-14 left-1/2 -translate-x-1/2 z-[440] rounded-xl px-3.5 py-1.5 flex items-center gap-2.5 text-xs">
            <span className="font-semibold text-teal-700 dark:text-teal-400">
              {toolMode === 'drop_pin'
                ? 'Add marker'
                : `${toolMode.replace('_', ' ')} mode`}
            </span>
            <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">
              {toolMode === 'edit_mode'
                ? 'Drag pins or vertices'
                : toolMode === 'drop_pin'
                  ? 'Click anywhere on the map to drop a marker'
                  : 'Click points on map'}
            </span>
            <button
              type="button"
              onClick={() => {
                setToolMode('select');
                setDraftCoords([]);
              }}
              className="p-0.5 rounded hover:bg-slate-900/10 dark:hover:bg-white/10 cursor-pointer"
              aria-label="Exit active tool"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Contextual Pop-up (hidden when expanded details window is visible or dismissed) */}
        {!popupDismissed && !(windows.details.open && !windows.details.minimized) && (
          <ContextualPopup
            location={selectedLocation}
            vectorFeature={selectedVector}
            anchorPoint={popupAnchor}
            category={projectCategories.find((c) => c.id === selectedLocation?.categoryId)}
            layers={mapLayers}
            currentLayerId={selectedLayerId}
            schemaFields={getSchemaFieldsFor(selectedLayerId)}
            customValues={
              selectedLocation
                ? extensions.featureCustomFields[selectedLocation.id] || {}
                : selectedVector?.customFields || {}
            }
            attachmentCount={selectedAttachments.length}
            isLocked={selectedLayerLocked}
            onClose={() => {
              setSelectedLocationId(null);
              setSelectedVectorId(null);
              setPopupDismissed(false);
            }}
            onExpandWindow={() => {
              setPopupDismissed(true);
              openWindow('details');
            }}
            onEdit={() => {
              setPopupDismissed(true);
              openWindow('details');
            }}
            onRename={(nextName) => {
              if (!canEditActiveProject) return;
              if (selectedLocation) void handleUpdateLocation(selectedLocation.id, { name: nextName });
              else if (selectedVector) {
                setExtensions((prev) => ({
                  ...prev,
                  vectorFeatures: prev.vectorFeatures.map((v) =>
                    v.id === selectedVector.id ? { ...v, name: nextName } : v,
                  ),
                }));
              }
            }}
            onStyle={() => {
              setPopupDismissed(true);
              setStyleTargetLayerId(selectedLayerId);
              openWindow('style');
            }}
            onAttach={() => {
              setPopupDismissed(true);
              openWindow('details');
            }}
            onDuplicate={() => {
              if (selectedLocation) void handleDuplicateLocation(selectedLocation);
            }}
            onMoveLayer={(lid) => {
              if (!canEditActiveProject) return;
              const targetName = lid
                ? mapLayers.find((l) => l.id === lid)?.name || 'layer'
                : 'Default map layer';
              snapshotUndo();
              if (selectedLocation) {
                setExtensions((prev) => {
                  const flm = { ...prev.featureLayerMap };
                  if (lid) flm[selectedLocation.id] = lid;
                  else delete flm[selectedLocation.id];
                  return { ...prev, featureLayerMap: flm };
                });
                pushHistory(selectedLocation.id, 'layer_changed', `Moved to "${targetName}"`);
                showToast(`Moved to "${targetName}".`, 'success');
              } else if (selectedVector) {
                setExtensions((prev) => ({
                  ...prev,
                  vectorFeatures: prev.vectorFeatures.map((v) =>
                    v.id === selectedVector.id ? { ...v, layerId: lid } : v,
                  ),
                }));
                pushHistory(selectedVector.id, 'layer_changed', `Moved to "${targetName}"`);
                showToast(`Moved to "${targetName}".`, 'success');
              }
            }}
            onViewHistory={() => {
              setPopupDismissed(true);
              openWindow('history');
            }}
            onZoomTo={() => {
              if (selectedLocation) {
                setFocusTarget({
                  lat: selectedLocation.lat,
                  lng: selectedLocation.lng,
                  zoom: 17,
                  key: Date.now(),
                });
              } else if (selectedVector?.coordinates[0]) {
                setFocusTarget({
                  lat: selectedVector.coordinates[0][0],
                  lng: selectedVector.coordinates[0][1],
                  zoom: 16,
                  key: Date.now(),
                });
              }
            }}
            onDelete={() => {
              if (selectedLocation) requestDeleteLocation(selectedLocation.id);
              else if (selectedVector) requestDeleteVector(selectedVector.id);
            }}
          />
        )}

        {/* Right-click menu */}
        <RightClickMenu
          menu={contextMenu}
          readOnly={!canEditActiveProject}
          onClose={() => setContextMenu(null)}
          onAddPinHere={(lat, lng) => void handleCreatePinAt(lat, lng)}
          onStartDrawLine={() => {
            if (!canEditActiveProject) return;
            setToolMode('draw_line');
            openWindow('measure');
          }}
          onStartMeasure={() => {
            setToolMode('measure_distance');
            openWindow('measure');
          }}
          onCopyCoords={(lat, lng) => {
            navigator.clipboard?.writeText(`${formatCoord(lat)}, ${formatCoord(lng)}`).catch(() => {});
            showToast('Coordinates copied.', 'success');
          }}
          onEditFeature={() => {
            if (contextMenu?.locationId) {
              setSelectedLocationId(contextMenu.locationId);
              setSelectedVectorId(null);
              openWindow('details');
            } else if (contextMenu?.vectorId) {
              setSelectedVectorId(contextMenu.vectorId);
              setSelectedLocationId(null);
              openWindow('details');
            }
          }}
          onDuplicateFeature={() => {
            const loc = locations.find((l) => l.id === contextMenu?.locationId);
            if (loc) void handleDuplicateLocation(loc);
          }}
          onDeleteFeature={() => {
            if (contextMenu?.locationId) requestDeleteLocation(contextMenu.locationId);
            else if (contextMenu?.vectorId) requestDeleteVector(contextMenu.vectorId);
          }}
        />

        {/* Floating Windows */}
        <FloatingWindow
          geometry={windows.layers}
          title="Layers"
          subtitle={currentProject.name}
          icon={<Layers className="w-4 h-4" />}
          onChange={updateWindow}
          onFocus={focusWindow}
          onClose={closeWindow}
        >
          <LayerManagerPanel
            mapId={currentProject.id}
            layers={mapLayers}
            activeLayerId={activeLayerId}
            totalLocationCount={activeLocations.length + mapVectors.length}
            unassignedCount={unassignedCount}
            layerFeatureCounts={layerFeatureCounts}
            onSelectActiveLayer={setActiveLayerId}
            onCreateLayer={(name, isGroup, parentId, color) => {
              if (!canEditActiveProject) {
                showToast('View-only mode: cannot create layers.', 'info');
                return;
              }
              const now = new Date().toISOString();
              const created: MapLayer = {
                id: generateSafeId(isGroup ? 'grp' : 'lyr'),
                mapId: currentProject.id,
                name,
                parentId,
                isGroup,
                visible: true,
                locked: false,
                order: 0,
                color,
                icon: isGroup ? 'layers' : 'map-pin',
                createdAt: now,
                updatedAt: now,
              };
              setExtensions((prev) => ({
                ...prev,
                layers: addLayerWithOrder(prev.layers, created),
              }));
              if (!isGroup) setActiveLayerId(created.id);
              showToast(`Added ${isGroup ? 'folder' : 'layer'} "${name}".`, 'success');
            }}
            onUpdateLayer={(layerId, patch) => {
              if (!canEditActiveProject && !('visible' in patch && Object.keys(patch).length === 1)) {
                return;
              }
              setExtensions((prev) => ({
                ...prev,
                layers: prev.layers.map((l) =>
                  l.id === layerId ? { ...l, ...patch, updatedAt: new Date().toISOString() } : l,
                ),
              }));
            }}
            onReorderLayer={(layerId, dir) => {
              if (!canEditActiveProject) return;
              setExtensions((prev) => ({
                ...prev,
                layers: reorderLayerWithinSiblings(prev.layers, layerId, dir),
              }));
            }}
            onMoveLayerToParent={(layerId, nextParentId, beforeLayerId) => {
              if (!canEditActiveProject) return;
              setExtensions((prev) => ({
                ...prev,
                layers: moveLayerToParent(prev.layers, layerId, nextParentId, beforeLayerId),
              }));
            }}
            onDuplicateLayer={(layerId) => {
              if (!canEditActiveProject) return;
              const src = mapLayers.find((l) => l.id === layerId);
              if (!src) return;
              const now = new Date().toISOString();
              const copy: MapLayer = {
                ...src,
                id: generateSafeId('lyr'),
                name: `${src.name} (copy)`,
                order: 0,
                createdAt: now,
                updatedAt: now,
              };
              setExtensions((prev) => ({
                ...prev,
                layers: addLayerWithOrder(prev.layers, copy),
              }));
              setActiveLayerId(copy.id);
              showToast(`Duplicated "${src.name}".`, 'success');
            }}
            onDeleteLayer={(layerId) => {
              if (!canEditActiveProject) return;
              const { removedIds } = deleteLayerTree(extensions.layers, layerId);
              setExtensions((prev) => {
                const { nextLayers, removedIds: prevRemoved } = deleteLayerTree(prev.layers, layerId);
                const flm = { ...prev.featureLayerMap };
                Object.keys(flm).forEach((fid) => {
                  if (prevRemoved.has(flm[fid])) delete flm[fid];
                });
                return {
                  ...prev,
                  layers: nextLayers,
                  featureLayerMap: flm,
                  vectorFeatures: prev.vectorFeatures.map((v) =>
                    v.layerId && prevRemoved.has(v.layerId) ? { ...v, layerId: null } : v,
                  ),
                };
              });
              if (activeLayerId && removedIds.has(activeLayerId)) setActiveLayerId(null);
              showToast('Layer removed.', 'info');
            }}
            onOpenStyleForLayer={(layerId) => {
              setStyleTargetLayerId(layerId);
              openWindow('style');
            }}
            onMoveFeaturesToLayer={(payload, targetLayerId) => {
              if (!canEditActiveProject) {
                showToast('View-only mode: items cannot be moved.', 'info');
                return;
              }
              const targetLayer = mapLayers.find(
                (layer) => layer.id === targetLayerId && !layer.isGroup && !layer.locked,
              );
              if (!targetLayer) {
                showToast('Choose an unlocked layer as the destination.', 'error');
                return;
              }
              const locationIds = payload.locationIds.filter(
                (id) => extensions.featureLayerMap[id] !== targetLayerId,
              );
              const vectorIds = payload.vectorIds.filter(
                (id) => mapVectors.some((vector) => vector.id === id && vector.layerId !== targetLayerId),
              );
              const movedCount = locationIds.length + vectorIds.length;
              if (movedCount === 0) {
                showToast(`Already in "${targetLayer.name}".`, 'info');
                return;
              }
              snapshotUndo();
              setExtensions((prev) => {
                const featureLayerMap = { ...prev.featureLayerMap };
                locationIds.forEach((id) => {
                  featureLayerMap[id] = targetLayerId;
                });
                const vectorIdSet = new Set(vectorIds);
                return {
                  ...prev,
                  featureLayerMap,
                  vectorFeatures: prev.vectorFeatures.map((vector) =>
                    vectorIdSet.has(vector.id)
                      ? { ...vector, layerId: targetLayerId, updatedAt: new Date().toISOString() }
                      : vector,
                  ),
                };
              });
              locationIds.forEach((id) => pushHistory(id, 'layer_changed', `Moved to "${targetLayer.name}"`));
              vectorIds.forEach((id) => pushHistory(id, 'layer_changed', `Moved to "${targetLayer.name}"`));
              showToast(
                `Moved ${movedCount} ${movedCount === 1 ? 'item' : 'items'} to "${targetLayer.name}".`,
                'success',
              );
            }}
            onImportToLayer={(lid) => {
              if (!canEditActiveProject) return;
              setActiveLayerId(lid);
              setShowImport(true);
            }}
            onExportLayer={() => handleExportGeoJson()}
          />
        </FloatingWindow>

        <FloatingWindow
          geometry={windows.table}
          title="Data table"
          subtitle={`${activeLocations.length} records · ${mapVectors.length} shapes`}
          icon={<Table2 className="w-4 h-4" />}
          minWidth={360}
          minHeight={220}
          onChange={updateWindow}
          onFocus={focusWindow}
          onClose={closeWindow}
        >
          <DataTablePanel
            locations={activeLocations}
            vectorFeatures={mapVectors}
            layers={mapLayers}
            featureLayerMap={extensions.featureLayerMap}
            featureCustomFields={extensions.featureCustomFields}
            schemaFields={getSchemaFieldsFor(activeLayerId)}
            selectedLocationId={selectedLocationId}
            selectedVectorId={selectedVectorId}
            onSelectLocation={(loc) => {
              setSelectedLocationId(loc.id);
              setSelectedVectorId(null);
              setFocusTarget({ lat: loc.lat, lng: loc.lng, zoom: 16, key: Date.now() });
            }}
            onSelectVector={(vec) => {
              setSelectedVectorId(vec.id);
              setSelectedLocationId(null);
              if (vec.coordinates[0]) {
                setFocusTarget({
                  lat: vec.coordinates[0][0],
                  lng: vec.coordinates[0][1],
                  zoom: 15,
                  key: Date.now(),
                });
              }
            }}
            onInlineUpdateLocation={(id, patch) => {
              if (canEditActiveProject) void handleUpdateLocation(id, patch);
            }}
            onInlineUpdateCustomField={(fid, key, val) => {
              if (!canEditActiveProject) return;
              setExtensions((prev) => ({
                ...prev,
                featureCustomFields: {
                  ...prev.featureCustomFields,
                  [fid]: { ...(prev.featureCustomFields[fid] || {}), [key]: val },
                },
              }));
            }}
            onBulkMoveLayer={(ids, lid) => {
              if (!canEditActiveProject) return;
              const targetName = lid
                ? mapLayers.find((l) => l.id === lid)?.name || 'layer'
                : 'Default map layer';
              setExtensions((prev) => {
                const flm = { ...prev.featureLayerMap };
                ids.forEach((id) => {
                  if (lid) flm[id] = lid;
                  else delete flm[id];
                });
                return { ...prev, featureLayerMap: flm };
              });
              showToast(`Moved ${ids.length} item${ids.length === 1 ? '' : 's'} to "${targetName}".`, 'success');
            }}
            onBulkColor={(ids, color) => {
              if (!canEditActiveProject) return;
              snapshotUndo();
              setLocations((prev) =>
                prev.map((l) => (ids.includes(l.id) ? { ...l, color } : l)),
              );
            }}
            onBulkDelete={(ids) => {
              if (!canEditActiveProject) return;
              ids.forEach((id) => void handleDeleteLocation(id));
            }}
            onExportCsv={handleExportCsv}
            onExportGeoJson={handleExportGeoJson}
            onExportXlsx={handleExportXlsx}
          />
        </FloatingWindow>

        {canEditActiveProject && (
          <FloatingWindow
            geometry={windows.forms}
            title="Form builder"
            subtitle="Custom per-layer fields"
            icon={<ClipboardList className="w-4 h-4" />}
            onChange={updateWindow}
            onFocus={focusWindow}
            onClose={closeWindow}
          >
            <FormBuilderPanel
              layers={mapLayers}
              selectedLayerId={formBuilderLayerId}
              onSelectLayerId={setFormBuilderLayerId}
              fields={
                extensions.formSchemas.find(
                  (s) => s.mapId === currentProject.id && s.layerId === formBuilderLayerId,
                )?.fields || []
              }
              templates={extensions.formTemplates}
              onSaveFields={(layerId, nextFields) => {
                setExtensions((prev) => {
                  const idx = prev.formSchemas.findIndex(
                    (s) => s.mapId === currentProject.id && s.layerId === layerId,
                  );
                  const updated = {
                    id: idx >= 0 ? prev.formSchemas[idx].id : generateSafeId('sch'),
                    mapId: currentProject.id,
                    layerId,
                    fields: nextFields,
                    updatedAt: new Date().toISOString(),
                  };
                  const list = [...prev.formSchemas];
                  if (idx >= 0) list[idx] = updated;
                  else list.push(updated);
                  return { ...prev, formSchemas: list };
                });
              }}
              onSaveTemplate={(name, fields) => {
                const tpl: FormTemplate = {
                  id: generateSafeId('tpl'),
                  name,
                  fields,
                  createdAt: new Date().toISOString(),
                };
                setExtensions((prev) => ({
                  ...prev,
                  formTemplates: [...prev.formTemplates, tpl],
                }));
                showToast(`Saved template "${name}".`, 'success');
              }}
              onApplyTemplate={(tpl) => {
                setExtensions((prev) => {
                  const idx = prev.formSchemas.findIndex(
                    (s) => s.mapId === currentProject.id && s.layerId === formBuilderLayerId,
                  );
                  const updated = {
                    id: idx >= 0 ? prev.formSchemas[idx].id : generateSafeId('sch'),
                    mapId: currentProject.id,
                    layerId: formBuilderLayerId,
                    fields: tpl.fields.map((f, i) => ({ ...f, id: generateSafeId('fld'), order: i })),
                    updatedAt: new Date().toISOString(),
                  };
                  const list = [...prev.formSchemas];
                  if (idx >= 0) list[idx] = updated;
                  else list.push(updated);
                  return { ...prev, formSchemas: list };
                });
              }}
              onDeleteTemplate={(tid) => {
                setExtensions((prev) => ({
                  ...prev,
                  formTemplates: prev.formTemplates.filter((t) => t.id !== tid),
                }));
              }}
            />
          </FloatingWindow>
        )}

        {canEditActiveProject && (
          <FloatingWindow
            geometry={windows.style}
            title="Style & icons"
            icon={<Palette className="w-4 h-4" />}
            onChange={updateWindow}
            onFocus={focusWindow}
            onClose={closeWindow}
          >
            <StyleCustomizerPanel
              layers={mapLayers}
              layerFeatureCounts={layerFeatureCounts}
              targetLayerId={styleTargetLayerId || activeLayerId}
              onSelectTargetLayer={setStyleTargetLayerId}
              availableFields={getSchemaFieldsFor(styleTargetLayerId || activeLayerId)}
              selectedFeatureColor={selectedLocation?.color || selectedVector?.color}
              selectedFeatureIcon={
                selectedLocation ? extensions.featureIcons?.[selectedLocation.id] || null : null
              }
              selectedFeatureLayerId={selectedLayerId}
              selectedFeatureName={selectedLocation?.name || selectedVector?.name}
              onUpdateLayerStyle={(layerId, style: LayerStyleConfig) => {
                setExtensions((prev) => ({
                  ...prev,
                  layers: prev.layers.map((l) =>
                    l.id === layerId
                      ? { ...l, color: style.color, icon: style.icon, style, updatedAt: new Date().toISOString() }
                      : l,
                  ),
                }));
              }}
              onUpdateSelectedFeatureColor={(color) => {
                if (selectedLocation) void handleUpdateLocation(selectedLocation.id, { color });
                else if (selectedVector) {
                  setExtensions((prev) => ({
                    ...prev,
                    vectorFeatures: prev.vectorFeatures.map((v) =>
                      v.id === selectedVector.id ? { ...v, color, fillColor: color } : v,
                    ),
                  }));
                }
              }}
              onUpdateSelectedFeatureIcon={
                selectedLocation
                  ? (icon) => {
                      setExtensions((prev) => {
                        const nextIcons = { ...(prev.featureIcons || {}) };
                        if (icon) nextIcons[selectedLocation.id] = icon;
                        else delete nextIcons[selectedLocation.id];
                        return { ...prev, featureIcons: nextIcons };
                      });
                    }
                  : undefined
              }
              onMoveSelectedFeatureToLayer={(lid) => {
                const targetName = lid
                  ? mapLayers.find((l) => l.id === lid)?.name || 'layer'
                  : 'Default map layer';
                snapshotUndo();
                if (selectedLocation) {
                  setExtensions((prev) => {
                    const flm = { ...prev.featureLayerMap };
                    if (lid) flm[selectedLocation.id] = lid;
                    else delete flm[selectedLocation.id];
                    return { ...prev, featureLayerMap: flm };
                  });
                  pushHistory(selectedLocation.id, 'layer_changed', `Moved to "${targetName}"`);
                  showToast(`Moved "${selectedLocation.name}" to "${targetName}".`, 'success');
                } else if (selectedVector) {
                  setExtensions((prev) => ({
                    ...prev,
                    vectorFeatures: prev.vectorFeatures.map((v) =>
                      v.id === selectedVector.id ? { ...v, layerId: lid } : v,
                    ),
                  }));
                  pushHistory(selectedVector.id, 'layer_changed', `Moved to "${targetName}"`);
                  showToast(`Moved "${selectedVector.name}" to "${targetName}".`, 'success');
                }
              }}
            />
          </FloatingWindow>
        )}

        {canEditActiveProject && (
          <FloatingWindow
            geometry={windows.measure}
            title="Draw & measure"
            icon={<Ruler className="w-4 h-4" />}
            onChange={updateWindow}
            onFocus={focusWindow}
            onClose={closeWindow}
          >
            <MeasureDrawPanel
              toolMode={toolMode}
              onChangeToolMode={(mode) => {
                setToolMode(mode);
                setDraftCoords([]);
              }}
              unit={measurementUnit}
              onChangeUnit={setMeasurementUnit}
              draftCoords={draftCoords}
              draftColor={draftColor}
              onChangeDraftColor={setDraftColor}
              draftName={draftName}
              onChangeDraftName={setDraftName}
              onUndoPoint={() => setDraftCoords((prev) => prev.slice(0, -1))}
              onClearDraft={() => setDraftCoords([])}
              onCommitDraft={() => void handleCommitDraftShape()}
            />
          </FloatingWindow>
        )}

        <FloatingWindow
          geometry={windows.appearance}
          title="Appearance"
          subtitle="Theme & glass controls"
          icon={<SlidersHorizontal className="w-4 h-4" />}
          onChange={updateWindow}
          onFocus={focusWindow}
          onClose={closeWindow}
        >
          <AppearancePanel
            prefs={appearance}
            onChange={setAppearance}
            onResetLayout={() => {
              setWindows(createDefaultWindows(window.innerWidth, window.innerHeight));
              showToast('Workspace layout reset.', 'info');
            }}
          />
        </FloatingWindow>

        <FloatingWindow
          geometry={windows.details}
          title={selectedLocation?.name || selectedVector?.name || 'Feature details'}
          icon={<ClipboardList className="w-4 h-4" />}
          onChange={updateWindow}
          onFocus={focusWindow}
          onClose={closeWindow}
        >
          <DynamicFeatureForm
            location={selectedLocation}
            vectorFeature={selectedVector}
            layers={mapLayers}
            currentLayerId={selectedLayerId}
            currentIcon={
              selectedLocation ? extensions.featureIcons?.[selectedLocation.id] || null : null
            }
            schemaFields={getSchemaFieldsFor(selectedLayerId)}
            customValues={
              selectedLocation
                ? extensions.featureCustomFields[selectedLocation.id] || {}
                : selectedVector?.customFields || {}
            }
            attachments={selectedAttachments}
            locked={selectedLayerLocked}
            onSaveLocation={(id, patch, lid, cf, iconOverride) => {
              void handleUpdateLocation(id, patch, lid, cf, iconOverride);
              showToast(`Saved "${patch.name || selectedLocation?.name || 'location'}".`, 'success');
            }}
            onSaveVector={(id, patch, cf) => {
              if (!canEditActiveProject) return;
              setExtensions((prev) => ({
                ...prev,
                vectorFeatures: prev.vectorFeatures.map((v) =>
                  v.id === id
                    ? { ...v, ...patch, customFields: cf, updatedAt: new Date().toISOString() }
                    : v,
                ),
              }));
              showToast(`Saved "${patch.name || selectedVector?.name || 'shape'}".`, 'success');
            }}
            onAddAttachments={(files) => {
              const fid = selectedLocation?.id || selectedVector?.id;
              if (fid) void handleAddAttachments(fid, files);
            }}
            onUpdateAttachmentCaption={(attId, caption) => {
              if (!canEditActiveProject) return;
              setExtensions((prev) => ({
                ...prev,
                attachments: prev.attachments.map((a) =>
                  a.id === attId ? { ...a, caption } : a,
                ),
              }));
            }}
            onDeleteAttachment={(attId) => {
              if (!canEditActiveProject) return;
              setExtensions((prev) => ({
                ...prev,
                attachments: prev.attachments.filter((a) => a.id !== attId),
              }));
            }}
          />
        </FloatingWindow>

        <FloatingWindow
          geometry={windows.history}
          title="Change history"
          subtitle={selectedLocation?.name || currentProject.name}
          icon={<History className="w-4 h-4" />}
          onChange={updateWindow}
          onFocus={focusWindow}
          onClose={closeWindow}
        >
          <HistoryPanel
            entries={extensions.history.filter((h) =>
              selectedLocation
                ? h.featureId === selectedLocation.id
                : h.mapId === currentProject.id,
            )}
            filterLabel={selectedLocation?.name}
          />
        </FloatingWindow>

        {minimizedWindows.length > 0 && (
          <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-[460] flex items-center gap-1.5 flex-wrap justify-center max-w-[90vw]">
            {minimizedWindows.map((w) => (
              <button
                key={w.id}
                type="button"
                onClick={() => openWindow(w.id)}
                className="fa-glass h-8 px-3 rounded-xl text-xs font-medium hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer whitespace-nowrap"
              >
                {WINDOW_LABELS[w.id]}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {renderPrimaryView()}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fa-glass-window fixed bottom-14 left-1/2 -translate-x-1/2 z-[1250] px-4 py-2 rounded-xl text-xs font-medium ${
            toast.tone === 'error'
              ? 'text-rose-600 dark:text-rose-400'
              : toast.tone === 'success'
                ? 'text-emerald-700 dark:text-emerald-400'
                : ''
          }`}
        >
          {toast.message}
        </div>
      )}

      <BackgroundTaskTray tasks={bgTasks} onDismiss={dismissBgTask} />

      <PrivacyPolicyModal
        open={showPrivacyPolicy}
        onClose={() => setShowPrivacyPolicy(false)}
      />

      {shareTargetProject && (
        <ProjectShareModal
          project={shareTargetProject}
          actor={{ uid: user.uid, email: userEmail, name: editorLabel }}
          onSaveSharing={async (params) => {
            const updated = await updateProjectSharing({
              ...params,
              actor: { uid: user.uid, email: userEmail, name: editorLabel },
            });
            setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            return updated;
          }}
          onClose={() => setShareTargetProject(null)}
          onStatusToast={showToast}
        />
      )}

      {/* Lazy Modals */}
      <Suspense fallback={null}>
        {showImport && currentMap && canEditActiveProject && (
          <ImportModal
            mapName={currentMap.name}
            categories={projectCategories}
            defaultCategoryId={currentMap.defaultCategoryId}
            existingLocations={activeLocations}
            onConfirmImport={handleConfirmImport}
            onStartBackgroundImport={handleStartBackgroundImport}
            onClose={() => setShowImport(false)}
          />
        )}

        {showDashboardMyMapsImport && canUserEditPlatform && (
          <ImportModal
            mapName="New Project"
            categories={DEFAULT_CATEGORIES}
            defaultCategoryId={DEFAULT_CATEGORIES[0].id}
            existingLocations={[]}
            onConfirmImport={async () => {}}
            createProjectMode={{
              onCreateProjectFromImport: handleCreateProjectFromImport,
            }}
            onClose={() => setShowDashboardMyMapsImport(false)}
          />
        )}

        {showBackup && (
          <BackupRestoreModal
            mode="cloud"
            ownerId={currentProject?.ownerId || user.uid}
            currentMap={currentMap}
            maps={currentMap ? [currentMap] : []}
            locations={locations}
            categories={projectCategories}
            lastBackupAt={lastBackupAt}
            extensions={{
              layers: extensions.layers,
              featureLayerMap: extensions.featureLayerMap,
              featureCustomFields: extensions.featureCustomFields,
              featureIcons: extensions.featureIcons,
              formSchemas: extensions.formSchemas,
              formTemplates: extensions.formTemplates,
              vectorFeatures: extensions.vectorFeatures,
              history: extensions.history,
            }}
            customLoadAllPhotoBlobs={
              currentProject
                ? (locs) => projectLoadAllPhotoBlobs(currentProject.id, locs)
                : undefined
            }
            onExportActivity={logExportActivity}
            onBackupCompleted={(ts) => setLastBackupAt(ts)}
            onRestoreBackup={handleRestoreBackup}
            onClose={() => setShowBackup(false)}
            onStatusToast={showToast}
            onStartTask={startBackgroundTask}
          />
        )}

        {showTrash && currentProject && canEditActiveProject && (
          <TrashModal
            maps={[]}
            locations={locations}
            onRestoreMap={async () => {}}
            onRestoreLocation={async (loc) => {
              const restored = { ...loc, deletedAt: null, updatedAt: new Date().toISOString() };
              setLocations((prev) => prev.map((l) => (l.id === loc.id ? restored : l)));
              await queueOrRunCloud(
                { type: 'upsert_location', location: restored, isCreate: false },
                () => projectUpsertLocation(currentProject.id, restored, false),
              );
            }}
            onDeleteMapPermanently={async () => {}}
            onDeleteLocationPermanently={async (loc) => {
              setLocations((prev) => prev.filter((l) => l.id !== loc.id));
              await queueOrRunCloud(
                { type: 'delete_location_permanent', location: loc },
                () => projectDeleteLocationPermanently(currentProject.id, loc),
              );
            }}
            onEmptyTrash={async () => {
              const trashedLocs = locations.filter((l) => Boolean(l.deletedAt));
              const trashedIds = new Set(trashedLocs.map((l) => l.id));
              setLocations((prev) => prev.filter((l) => !trashedIds.has(l.id)));
              for (const loc of trashedLocs) {
                await queueOrRunCloud(
                  { type: 'delete_location_permanent', location: loc },
                  () => projectDeleteLocationPermanently(currentProject.id, loc),
                );
              }
              showToast('Project trash emptied permanently.', 'success');
            }}
            onClose={() => setShowTrash(false)}
          />
        )}

        {showAccount && (
          <AccountModal
            mode="cloud"
            userEmail={user.email || null}
            userName={user.displayName || null}
            isOnline={isOnline}
            offlineModePref={offlineModePref}
            pendingSyncCount={pendingSyncCount}
            driveConnected={driveConnected}
            driveStatus={driveStatus}
            onToggleOfflineMode={(off) => {
              setOfflineModePref(off);
              saveOfflineModePref(off);
              if (!off) void flushOfflineQueue();
            }}
            onSyncNow={flushOfflineQueue}
            onConnectDrive={handleReconnectDrive}
            onSignInGoogle={async () => {
              const res = await signInWithGoogleAndDrive();
              lastDriveHealthCheckRef.current = Date.now();
              setDriveStatus(getDriveTokenStatus());
              setDriveBannerDismissed(false);
              if (res.driveConnected) {
                showToast('Signed in and connected to Google Drive.', 'success');
              } else {
                showToast(
                  'Signed in, but Google Drive was not connected. Click Connect Drive to enable Drive access.',
                  'info',
                );
              }
            }}
            onSignOut={async () => {
              await signOut(auth);
            }}
            totalLocationsCount={
              activeView === 'project'
                ? activeLocations.length
                : projects.filter((p) => !p.deletedAt).reduce((a, p) => a + (p.pinCount || 0), 0)
            }
            totalMapsCount={projects.filter((p) => !p.deletedAt).length}
            onClearAllLocations={
              activeView === 'project' && canEditActiveProject ? requestClearAllLocations : undefined
            }
            onOpenPrivacyPolicy={() => setShowPrivacyPolicy(true)}
            isSuperAdmin={isSuperAdmin}
            onOpenAdminDashboard={() => setActiveView('admin')}
            onClose={() => setShowAccount(false)}
          />
        )}

        {showCategories && currentProject && (
          <CategoriesModal
            categories={projectCategories}
            onSave={async (next: CategoryDefinition[]) => {
              const updated = await updateProjectMetadata(
                currentProject,
                { categories: next },
                { uid: user.uid, email: userEmail, name: editorLabel },
              );
              setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
            }}
            onClose={() => setShowCategories(false)}
          />
        )}

        {mapModalTarget.open && (
          <MapFormModal
            existingMap={mapModalTarget.project ? projectToMapRecord(mapModalTarget.project) : null}
            categories={projectCategories}
            onSubmit={async (data) => {
              if (mapModalTarget.project) {
                const updated = await updateProjectMetadata(
                  mapModalTarget.project,
                  data,
                  { uid: user.uid, email: userEmail, name: editorLabel },
                );
                setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
                showToast(`Updated "${updated.name}".`, 'success');
              } else {
                const created = await createProjectRecord({
                  ownerId: user.uid,
                  ownerName: editorLabel,
                  ownerEmail: userEmail,
                  name: data.name,
                  description: data.description,
                  projectTeam: data.projectTeam,
                  defaultCategoryId: data.defaultCategoryId,
                  categories: DEFAULT_CATEGORIES,
                });
                setProjects((prev) => {
                  const next = [created, ...prev];
                  saveCachedProjectList(user.uid, next);
                  return next;
                });
                await openProject(created);
                showToast(`Created private project "${created.name}".`, 'success');
              }
            }}
            onDeleteToTrash={
              mapModalTarget.project
                ? async (m) => {
                    const target = projects.find((p) => p.id === m.id);
                    if (!target) return;
                    try {
                      const trashed = await trashOrRestoreProject(
                        target,
                        new Date().toISOString(),
                        { uid: user.uid, email: userEmail, name: editorLabel },
                      );
                      setProjects((prev) => {
                        const next = prev.map((p) => (p.id === trashed.id ? trashed : p));
                        saveCachedProjectList(user.uid, next);
                        return next;
                      });
                      if (activeProjectId === trashed.id) {
                        returnToDashboard();
                      }
                      showToast(`Moved "${trashed.name}" to Trash.`, 'info');
                    } catch (err) {
                      if (err instanceof Error && err.name === 'ProjectNotFoundError') {
                        setProjects((prev) => {
                          const next = prev.filter((p) => p.id !== target.id);
                          saveCachedProjectList(user.uid, next);
                          return next;
                        });
                        if (activeProjectId === target.id) {
                          returnToDashboard();
                        }
                        showToast(`"${target.name}" was already removed from the cloud.`, 'info');
                        return;
                      }
                      showToast(
                        err instanceof Error ? err.message : `Could not move "${target.name}" to Trash.`,
                        'error',
                      );
                    }
                  }
                : undefined
            }
            onClose={() => setMapModalTarget({ open: false, project: null })}
          />
        )}
      </Suspense>

      <ConfirmDialog
        open={confirmDialog !== null}
        title={confirmDialog?.title || ''}
        message={confirmDialog?.message || ''}
        confirmLabel={confirmDialog?.confirmLabel}
        tone={confirmDialog?.tone}
        onCancel={() => setConfirmDialog(null)}
        onConfirm={async () => {
          const action = confirmDialog?.onConfirm;
          setConfirmDialog(null);
          if (!action) return;
          try {
            await action();
          } catch (err) {
            showToast(
              err instanceof Error ? err.message : 'Action could not be completed.',
              'error',
            );
          }
        }}
      />
    </>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FieldAtlasWorkspace />
    </ErrorBoundary>
  );
}
