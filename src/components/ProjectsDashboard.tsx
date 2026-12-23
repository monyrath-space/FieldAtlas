import { useMemo, useState } from 'react';
import {
  Archive,
  Cloud,
  Compass,
  Copy,
  Database,
  FileUp,
  FolderKanban,
  FolderPlus,
  Globe,
  HardDrive,
  LayoutGrid,
  List,
  MapPin,
  MoreVertical,
  RotateCcw,
  Search,
  Settings2,
  Share2,
  Shield,
  ShieldCheck,
  Trash2,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { ProjectRecord, ProjectRole } from '../types/atlas';
import {
  DashboardProjectFilter,
  DashboardProjectSort,
  filterAndSortProjects,
  formatStorageBytes,
  resolveUserProjectRole,
} from '../utils/projectAccess';
import { findDuplicateProjectNames } from '../utils/extensionsSync';
import type { DriveStatusSnapshot } from '../utils/driveStatus';

interface ProjectsDashboardProps {
  userUid: string;
  userEmail: string;
  userName: string;
  isSuperAdmin: boolean;
  canUserEditPlatform: boolean;
  projects: ProjectRecord[];
  loading: boolean;
  driveStatus?: DriveStatusSnapshot;
  driveBannerDismissed?: boolean;
  onDismissDriveBanner?: () => void;
  onConnectDrive?: () => Promise<void>;
  onOpenProject: (project: ProjectRecord) => void;
  onOpenAllProjectsMap: () => void;
  onCreateProject: () => void;
  onImportMyMaps: () => void;
  onRenameProject: (project: ProjectRecord) => void;
  onDuplicateProject: (project: ProjectRecord) => Promise<void>;
  onShareProject: (project: ProjectRecord) => void;
  onSnapshotProject: (project: ProjectRecord) => Promise<void>;
  onTrashProject: (project: ProjectRecord) => void;
  onRestoreProject: (project: ProjectRecord) => Promise<void>;
  onDeleteProjectForever: (project: ProjectRecord) => void;
  onOpenAdminDashboard: () => void;
  onOpenPrivacyPolicy: () => void;
  onOpenAccountModal: () => void;
  onOpenBackupModal: () => void;
}

const ROLE_LABELS: Record<ProjectRole, string> = {
  owner: 'Owner',
  editor: 'Editor',
  viewer: 'Viewer',
};

const VISIBILITY_LABELS = {
  private: 'Private',
  restricted: 'Invited only',
  anyone_signed_in: 'Anyone with link',
} as const;

const PROJECT_CARD_THEMES = [
  {
    strip: 'bg-gradient-to-r from-teal-500 via-cyan-500 to-sky-500',
    iconBg: 'bg-gradient-to-br from-teal-500 to-cyan-600 text-white shadow-teal-500/25',
    hoverBorder: 'hover:border-teal-400/70 dark:hover:border-teal-500/60',
    titleHover: 'group-hover:text-teal-700 dark:group-hover:text-teal-300',
    btn: 'bg-gradient-to-r from-teal-600 to-cyan-600 hover:from-teal-500 hover:to-cyan-500 shadow-teal-600/20',
  },
  {
    strip: 'bg-gradient-to-r from-sky-500 via-blue-500 to-indigo-500',
    iconBg: 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-indigo-500/25',
    hoverBorder: 'hover:border-sky-400/70 dark:hover:border-sky-500/60',
    titleHover: 'group-hover:text-sky-700 dark:group-hover:text-sky-300',
    btn: 'bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 shadow-indigo-600/20',
  },
  {
    strip: 'bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500',
    iconBg: 'bg-gradient-to-br from-amber-500 to-orange-600 text-white shadow-orange-500/25',
    hoverBorder: 'hover:border-amber-400/70 dark:hover:border-amber-500/60',
    titleHover: 'group-hover:text-amber-700 dark:group-hover:text-amber-300',
    btn: 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 shadow-orange-600/20',
  },
  {
    strip: 'bg-gradient-to-r from-rose-500 via-pink-500 to-fuchsia-500',
    iconBg: 'bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-rose-500/25',
    hoverBorder: 'hover:border-rose-400/70 dark:hover:border-rose-500/60',
    titleHover: 'group-hover:text-rose-700 dark:group-hover:text-rose-300',
    btn: 'bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 shadow-rose-600/20',
  },
  {
    strip: 'bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500',
    iconBg: 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-emerald-500/25',
    hoverBorder: 'hover:border-emerald-400/70 dark:hover:border-emerald-500/60',
    titleHover: 'group-hover:text-emerald-700 dark:group-hover:text-emerald-300',
    btn: 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-600/20',
  },
  {
    strip: 'bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500',
    iconBg: 'bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-violet-500/25',
    hoverBorder: 'hover:border-violet-400/70 dark:hover:border-violet-500/60',
    titleHover: 'group-hover:text-violet-700 dark:group-hover:text-violet-300',
    btn: 'bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 shadow-violet-600/20',
  },
] as const;

function getProjectTheme(projectId: string, fallbackIndex: number) {
  let hash = fallbackIndex;
  for (let i = 0; i < projectId.length; i += 1) {
    hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  }
  return PROJECT_CARD_THEMES[hash % PROJECT_CARD_THEMES.length];
}

export function ProjectsDashboard({
  userUid,
  userEmail,
  userName,
  isSuperAdmin,
  canUserEditPlatform,
  projects,
  loading,
  driveStatus,
  driveBannerDismissed = false,
  onDismissDriveBanner,
  onConnectDrive,
  onOpenProject,
  onOpenAllProjectsMap,
  onCreateProject,
  onImportMyMaps,
  onRenameProject,
  onDuplicateProject,
  onShareProject,
  onSnapshotProject,
  onTrashProject,
  onRestoreProject,
  onDeleteProjectForever,
  onOpenAdminDashboard,
  onOpenPrivacyPolicy,
  onOpenAccountModal,
  onOpenBackupModal,
}: ProjectsDashboardProps) {
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<DashboardProjectFilter>('all');
  const [teamFilter, setTeamFilter] = useState('all');
  const [sortBy, setSortBy] = useState<DashboardProjectSort>('updated');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [connectingDrive, setConnectingDrive] = useState(false);

  const activeProjects = useMemo(() => projects.filter((p) => !p.deletedAt), [projects]);
  const trashedCount = useMemo(
    () => projects.filter((p) => Boolean(p.deletedAt) && (p.ownerId === userUid || isSuperAdmin)).length,
    [projects, userUid, isSuperAdmin],
  );
  const ownedCount = useMemo(
    () => activeProjects.filter((p) => p.ownerId === userUid).length,
    [activeProjects, userUid],
  );
  const sharedCount = useMemo(
    () => activeProjects.filter((p) => p.ownerId !== userUid).length,
    [activeProjects, userUid],
  );
  const totalPins = useMemo(
    () => activeProjects.reduce((acc, p) => acc + (p.pinCount || 0), 0),
    [activeProjects],
  );
  const totalStorage = useMemo(
    () => activeProjects.reduce((acc, p) => acc + (p.storageBytes || 0), 0),
    [activeProjects],
  );

  const teams = useMemo(() => {
    const set = new Set<string>();
    activeProjects.forEach((p) => {
      if (p.projectTeam) set.add(p.projectTeam);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeProjects]);

  const filteredProjects = useMemo(
    () =>
      filterAndSortProjects(projects, {
        userUid,
        userEmail,
        scope: filterTab,
        search,
        team: teamFilter,
        sort: sortBy,
      }),
    [projects, userUid, userEmail, search, filterTab, teamFilter, sortBy],
  );

  const duplicateNames = useMemo(
    () => findDuplicateProjectNames(activeProjects),
    [activeProjects],
  );

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    } catch {
      return iso;
    }
  };

  const formatDateTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div
      className="min-h-screen fa-dashboard-bg text-slate-900 dark:text-slate-100 flex flex-col"
      onClick={() => {
        if (openMenuId) setOpenMenuId(null);
      }}
    >
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md border-b border-teal-500/15 dark:border-cyan-400/15 shadow-sm shadow-sky-900/5">
        <div aria-hidden="true" className="h-[3px] w-full fa-spectrum-bar" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-teal-500 via-cyan-500 to-indigo-600 text-white flex items-center justify-center shrink-0 shadow-md shadow-cyan-500/25">
              <Compass className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate bg-gradient-to-r from-teal-700 via-cyan-700 to-indigo-700 dark:from-teal-300 dark:via-sky-300 dark:to-indigo-300 bg-clip-text text-transparent">
                FieldAtlas
              </h1>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {userName} · Private workspace
              </p>
            </div>
          </div>

          <div className="hidden md:flex flex-1 max-w-md mx-4 relative">
            <Search className="w-4 h-4 text-cyan-600 dark:text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects, folders, or owners…"
              aria-label="Search projects"
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-sky-200/80 dark:border-slate-700 bg-white/90 dark:bg-slate-800/90 text-xs focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition-shadow"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAllProjectsMap}
              className="h-9 px-3 rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/90 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 text-sky-800 dark:text-sky-200 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span className="hidden sm:inline">All Projects Map</span>
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={onOpenAdminDashboard}
                className="h-9 px-3 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-500 hover:to-violet-500 text-white shadow-sm shadow-indigo-500/25 inline-flex items-center gap-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Admin Console</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenPrivacyPolicy}
              title="Privacy Policy & Admin Disclosure"
              aria-label="Privacy Policy"
              className="h-9 w-9 sm:w-auto sm:px-2.5 rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-white/80 dark:bg-slate-900/80 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 inline-flex items-center justify-center gap-1.5 text-xs font-medium text-emerald-800 dark:text-emerald-300 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="hidden lg:inline">Privacy</span>
            </button>

            <button
              type="button"
              onClick={onOpenAccountModal}
              title={userEmail}
              aria-label="Account and sync"
              className="h-9 px-2.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900/90 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <UserIcon className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span className="hidden xl:inline max-w-[120px] truncate">{userName}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Heading + Primary CTA */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl sm:text-[1.75rem] font-bold tracking-tight text-slate-900 dark:text-white">
              My Projects
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              Select a project to load its map, layers, and records on demand.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenBackupModal}
              className="h-9 px-3.5 rounded-xl border border-violet-200 dark:border-violet-800/70 bg-violet-50/90 dark:bg-violet-950/45 hover:bg-violet-100 dark:hover:bg-violet-900/55 text-violet-800 dark:text-violet-200 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <HardDrive className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400" />
              Backup / JSON
            </button>
            {canUserEditPlatform && (
              <button
                type="button"
                onClick={onImportMyMaps}
                className="h-9 px-3.5 rounded-xl border border-cyan-200 dark:border-cyan-800/70 bg-cyan-50/90 dark:bg-cyan-950/45 hover:bg-cyan-100 dark:hover:bg-cyan-900/55 text-cyan-800 dark:text-cyan-200 inline-flex items-center gap-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileUp className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />
                Import My Maps
              </button>
            )}
            {canUserEditPlatform && (
              <button
                type="button"
                onClick={onCreateProject}
                className="h-9 px-4 rounded-xl bg-gradient-to-r from-teal-600 via-cyan-600 to-sky-600 hover:from-teal-500 hover:via-cyan-500 hover:to-sky-500 text-white shadow-md shadow-cyan-600/25 inline-flex items-center gap-1.5 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" />
                New project
              </button>
            )}
          </div>
        </div>

        {/* Google Drive Reconnect Notice (only shown when Drive isn't actively connected or is expiring) */}
        {driveStatus &&
          driveStatus.status !== 'connected' &&
          !driveBannerDismissed &&
          onConnectDrive && (
            <div
              role="status"
              className={`rounded-2xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${
                driveStatus.status === 'expired'
                  ? 'border-rose-200 dark:border-rose-900 bg-rose-50/90 dark:bg-rose-950/50 text-rose-900 dark:text-rose-100'
                  : 'border-amber-200 dark:border-amber-900 bg-amber-50/90 dark:bg-amber-950/50 text-amber-950 dark:text-amber-100'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Cloud className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-semibold">Google Drive · {driveStatus.label}:</span>{' '}
                  <span>{driveStatus.detail}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={connectingDrive}
                  onClick={async () => {
                    setConnectingDrive(true);
                    try {
                      await onConnectDrive();
                    } finally {
                      setConnectingDrive(false);
                    }
                  }}
                  className={`h-8 px-3 rounded-lg text-white font-semibold cursor-pointer disabled:opacity-60 whitespace-nowrap ${
                    driveStatus.status === 'expired'
                      ? 'bg-rose-700 hover:bg-rose-800'
                      : 'bg-teal-700 hover:bg-teal-800'
                  }`}
                >
                  {connectingDrive
                    ? 'Connecting…'
                    : driveStatus.status === 'expiring_soon'
                      ? 'Refresh Drive'
                      : driveStatus.status === 'expired'
                        ? 'Reconnect Drive'
                        : 'Connect Drive'}
                </button>
                {onDismissDriveBanner && (
                  <button
                    type="button"
                    onClick={onDismissDriveBanner}
                    aria-label="Dismiss Google Drive notice"
                    className="p-1.5 rounded-lg hover:bg-slate-900/10 dark:hover:bg-white/10 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

        {/* Summary Metrics */}
        <section
          aria-label="Workspace overview"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          <div className="fa-card-lift rounded-2xl border border-teal-200/80 dark:border-teal-800/60 bg-gradient-to-br from-white via-white to-teal-50/90 dark:from-slate-900 dark:via-slate-900 dark:to-teal-950/45 p-4 sm:p-5 shadow-sm shadow-teal-900/5 flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-teal-800/80 dark:text-teal-300/90">
                Owned projects
              </p>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums mt-1.5 text-teal-700 dark:text-teal-300">
                {ownedCount}
              </p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-teal-500/25">
              <FolderKanban className="w-5 h-5" />
            </span>
          </div>

          <div className="fa-card-lift rounded-2xl border border-sky-200/80 dark:border-sky-800/60 bg-gradient-to-br from-white via-white to-sky-50/90 dark:from-slate-900 dark:via-slate-900 dark:to-sky-950/45 p-4 sm:p-5 shadow-sm shadow-sky-900/5 flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-sky-800/80 dark:text-sky-300/90">
                Shared with me
              </p>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums mt-1.5 text-sky-700 dark:text-sky-300">
                {sharedCount}
              </p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-sky-500 to-indigo-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-sky-500/25">
              <Users className="w-5 h-5" />
            </span>
          </div>

          <div className="fa-card-lift rounded-2xl border border-amber-200/80 dark:border-amber-800/60 bg-gradient-to-br from-white via-white to-amber-50/90 dark:from-slate-900 dark:via-slate-900 dark:to-amber-950/40 p-4 sm:p-5 shadow-sm shadow-amber-900/5 flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-amber-800/80 dark:text-amber-300/90">
                Total pins across projects
              </p>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums mt-1.5 text-amber-700 dark:text-amber-300">
                {totalPins}
              </p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-orange-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-amber-500/25">
              <MapPin className="w-5 h-5" />
            </span>
          </div>

          <div className="fa-card-lift rounded-2xl border border-rose-200/80 dark:border-rose-800/60 bg-gradient-to-br from-white via-white to-rose-50/90 dark:from-slate-900 dark:via-slate-900 dark:to-rose-950/40 p-4 sm:p-5 shadow-sm shadow-rose-900/5 flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold text-rose-800/80 dark:text-rose-300/90">
                Workspace storage
              </p>
              <p className="text-2xl sm:text-3xl font-bold font-mono tabular-nums mt-1.5 text-rose-700 dark:text-rose-300">
                {formatStorageBytes(totalStorage)}
              </p>
            </div>
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-rose-500 to-pink-500 text-white flex items-center justify-center shrink-0 shadow-md shadow-rose-500/25">
              <Database className="w-5 h-5" />
            </span>
          </div>
        </section>

        {/* Mobile search */}
        <div className="md:hidden relative">
          <Search className="w-4 h-4 text-cyan-600 dark:text-cyan-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects, folders, or owners…"
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-sky-200 dark:border-slate-700 bg-white/90 dark:bg-slate-900 text-xs focus:outline-none focus:border-cyan-500"
          />
        </div>

        {/* Filter & Sort Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Project filters"
            className="inline-flex items-center p-1 bg-white/85 dark:bg-slate-900/85 border border-slate-200/80 dark:border-slate-800 shadow-xs rounded-xl overflow-x-auto max-w-full"
          >
            {(
              [
                { id: 'all', label: `All (${activeProjects.length})` },
                { id: 'owned', label: `Owned (${ownedCount})` },
                { id: 'shared', label: `Shared (${sharedCount})` },
                { id: 'trash', label: `Trash (${trashedCount})` },
              ] as { id: DashboardProjectFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filterTab === tab.id}
                onClick={() => setFilterTab(tab.id)}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                  filterTab === tab.id
                    ? 'bg-gradient-to-r from-teal-600 to-cyan-600 text-white shadow-sm shadow-cyan-600/20'
                    : 'text-slate-600 dark:text-slate-300 hover:text-teal-700 dark:hover:text-teal-300'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {teams.length > 0 && (
              <select
                value={teamFilter}
                onChange={(e) => setTeamFilter(e.target.value)}
                aria-label="Filter by folder or group"
                className="h-9 px-2.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900 text-xs font-medium"
              >
                <option value="all">All groups</option>
                {teams.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            )}

            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as DashboardProjectSort)}
              aria-label="Sort projects"
              className="h-9 px-2.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900 text-xs font-medium"
            >
              <option value="updated">Recently updated</option>
              <option value="name">Name (A–Z)</option>
              <option value="pins">Most pins</option>
            </select>

            <div className="inline-flex p-0.5 rounded-xl border border-slate-200/90 dark:border-slate-700 bg-white/90 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                  viewMode === 'grid'
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                className={`p-1.5 rounded-lg cursor-pointer transition-colors ${
                  viewMode === 'list'
                    ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Project List / Grid */}
        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-44 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900 p-5 animate-pulse space-y-3"
              >
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
                <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-1/2" />
                <div className="h-8 bg-slate-100 dark:bg-slate-800 rounded w-full mt-6" />
              </div>
            ))}
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-cyan-300 dark:border-cyan-800 bg-white/85 dark:bg-slate-900/85 p-10 text-center space-y-3">
            <span className="w-12 h-12 mx-auto rounded-2xl bg-gradient-to-br from-teal-500 via-cyan-500 to-indigo-500 text-white flex items-center justify-center shadow-md shadow-cyan-500/20">
              <Compass className="w-6 h-6" />
            </span>
            <p className="text-sm font-bold">
              {filterTab === 'trash'
                ? 'Trash is empty'
                : search
                  ? 'No projects match your search'
                  : 'No mapping projects yet'}
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              {filterTab === 'trash'
                ? 'Deleted projects appear here before permanent removal.'
                : 'Create a private mapping project to organize pins, custom field schemas, layers, and collaborator permissions.'}
            </p>
            {filterTab !== 'trash' && canUserEditPlatform && (
              <button
                type="button"
                onClick={onCreateProject}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-teal-600 via-cyan-600 to-sky-600 hover:from-teal-500 hover:via-cyan-500 hover:to-sky-500 text-white text-xs font-semibold shadow-md shadow-cyan-600/25 cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                Create your first project
              </button>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-5">
            {filteredProjects.map((project, index) => {
              const role = resolveUserProjectRole(project, userUid, userEmail, isSuperAdmin) || 'viewer';
              const isOwnerOrAdmin = project.ownerId === userUid || isSuperAdmin;
              const isTrashed = Boolean(project.deletedAt);
              const isBusy = busyId === project.id;
              const theme = getProjectTheme(project.id, index);

              return (
                <article
                  key={project.id}
                  className={`fa-card-lift rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm shadow-slate-900/5 hover:shadow-lg flex flex-col justify-between overflow-hidden ${theme.hoverBorder}`}
                >
                  <div aria-hidden="true" className={`h-1.5 w-full ${theme.strip}`} />
                  <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2.5">
                      <button
                        type="button"
                        disabled={isTrashed}
                        onClick={() => onOpenProject(project)}
                        className="text-left min-w-0 flex-1 flex items-center gap-3 cursor-pointer disabled:cursor-default group"
                      >
                        <span
                          className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 shadow-md ${theme.iconBg}`}
                        >
                          <MapPin className="w-4 h-4" />
                        </span>
                        <h3 className={`text-sm font-bold text-slate-900 dark:text-white truncate transition-colors ${theme.titleHover}`}>
                          {project.name}
                        </h3>
                      </button>

                      <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => setOpenMenuId((cur) => (cur === project.id ? null : project.id))}
                          aria-label={`Project actions for ${project.name}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        {openMenuId === project.id && (
                          <div className="absolute right-0 mt-1 w-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-xl py-1 z-30 text-xs">
                            {!isTrashed ? (
                              <>
                                {isOwnerOrAdmin && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      onShareProject(project);
                                    }}
                                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Share2 className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                                    Share &amp; permissions
                                  </button>
                                )}
                                {(role === 'owner' || isSuperAdmin) && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOpenMenuId(null);
                                      onRenameProject(project);
                                    }}
                                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Settings2 className="w-3.5 h-3.5" />
                                    Rename &amp; settings
                                  </button>
                                )}
                                {canUserEditPlatform && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      setOpenMenuId(null);
                                      setBusyId(project.id);
                                      try {
                                        await onDuplicateProject(project);
                                      } finally {
                                        setBusyId(null);
                                      }
                                    }}
                                    className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                  >
                                    <Copy className="w-3.5 h-3.5" />
                                    Duplicate project
                                  </button>
                                )}
                                {isOwnerOrAdmin && (
                                  <>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        setOpenMenuId(null);
                                        setBusyId(project.id);
                                        try {
                                          await onSnapshotProject(project);
                                        } finally {
                                          setBusyId(null);
                                        }
                                      }}
                                      className="w-full px-3 py-2 text-left flex items-center gap-2 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                    >
                                      <Archive className="w-3.5 h-3.5" />
                                      Save recovery snapshot
                                    </button>
                                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setOpenMenuId(null);
                                        onTrashProject(project);
                                      }}
                                      className="w-full px-3 py-2 text-left flex items-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                      Move to Trash
                                    </button>
                                  </>
                                )}
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setOpenMenuId(null);
                                    setBusyId(project.id);
                                    try {
                                      await onRestoreProject(project);
                                    } finally {
                                      setBusyId(null);
                                    }
                                  }}
                                  className="w-full px-3 py-2 text-left flex items-center gap-2 text-teal-700 dark:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                  Restore project
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    onDeleteProjectForever(project);
                                  }}
                                  className="w-full px-3 py-2 text-left flex items-center gap-2 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  Delete forever
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span
                        className={`font-semibold ${
                          role === 'owner'
                            ? 'text-teal-700 dark:text-teal-400'
                            : role === 'editor'
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {ROLE_LABELS[role]}
                      </span>
                      <span>·</span>
                      <span>{VISIBILITY_LABELS[project.visibility]}</span>
                      <span>·</span>
                      <span>{project.projectTeam || 'General'}</span>
                    </div>

                    {project.description ? (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                        {project.description}
                      </p>
                    ) : (
                      <p className="text-xs text-slate-400 dark:text-slate-500 italic">
                        Owner: {project.ownerId === userUid ? 'You' : project.ownerName || project.ownerEmail}
                      </p>
                    )}
                  </div>

                  <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 text-xs">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <div>
                        {project.layerCount > 0
                          ? `${project.layerCount} ${project.layerCount === 1 ? 'layer' : 'layers'} · `
                          : ''}
                        {project.pinCount} {project.pinCount === 1 ? 'pin' : 'pins'} · {formatStorageBytes(project.storageBytes)}
                      </div>
                      {duplicateNames.has((project.name || '').trim().toLowerCase()) && (
                        <div className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5">
                          Updated {formatDateTime(project.updatedAt)} · #{project.id.slice(-6)}
                        </div>
                      )}
                    </div>

                    {isTrashed ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void onRestoreProject(project)}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-medium cursor-pointer whitespace-nowrap"
                      >
                        Restore
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onOpenProject(project)}
                        className={`px-3.5 py-1.5 rounded-xl text-white text-xs font-semibold shadow-sm transition-all cursor-pointer whitespace-nowrap ${theme.btn}`}
                      >
                        Open map
                      </button>
                    )}
                  </div>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 shadow-sm overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-teal-50/70 via-sky-50/60 to-indigo-50/60 dark:from-slate-800/80 dark:via-slate-800/60 dark:to-slate-800/80 text-[11px] text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-3 px-4 font-semibold">Project</th>
                  <th className="py-3 px-3 font-semibold">Role</th>
                  <th className="py-3 px-3 font-semibold">Access</th>
                  <th className="py-3 px-3 font-semibold">Group</th>
                  <th className="py-3 px-3 font-semibold text-right">Pins</th>
                  <th className="py-3 px-3 font-semibold text-right">Storage</th>
                  <th className="py-3 px-3 font-semibold">Updated</th>
                  <th className="py-3 px-4 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredProjects.map((project, index) => {
                  const role = resolveUserProjectRole(project, userUid, userEmail, isSuperAdmin) || 'viewer';
                  const isOwnerOrAdmin = project.ownerId === userUid || isSuperAdmin;
                  const isTrashed = Boolean(project.deletedAt);
                  const theme = getProjectTheme(project.id, index);
                  return (
                    <tr key={project.id} className="hover:bg-sky-50/45 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2.5">
                          <span className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 shadow-xs ${theme.iconBg}`}>
                            <MapPin className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <button
                              type="button"
                              disabled={isTrashed}
                              onClick={() => onOpenProject(project)}
                              className={`font-bold text-slate-900 dark:text-white cursor-pointer disabled:cursor-default text-left ${theme.titleHover}`}
                            >
                              {project.name}
                            </button>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                              {project.ownerId === userUid ? 'Owned by you' : project.ownerEmail}
                              {duplicateNames.has((project.name || '').trim().toLowerCase()) && (
                                <span className="text-amber-700 dark:text-amber-400">
                                  {' '}· #{project.id.slice(-6)} ({project.layerCount} layers)
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td
                        className={`py-3 px-3 font-semibold ${
                          role === 'owner'
                            ? 'text-teal-700 dark:text-teal-300'
                            : role === 'editor'
                              ? 'text-sky-700 dark:text-sky-300'
                              : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {ROLE_LABELS[role]}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                        {VISIBILITY_LABELS[project.visibility]}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400">
                        {project.projectTeam || 'General'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums">{project.pinCount}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatStorageBytes(project.storageBytes)}
                      </td>
                      <td className="py-3 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatDate(project.updatedAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        {!isTrashed ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenProject(project)}
                              className={`px-3 py-1 rounded-lg text-white font-semibold shadow-xs cursor-pointer ${theme.btn}`}
                            >
                              Open
                            </button>
                            {isOwnerOrAdmin && (
                              <button
                                type="button"
                                onClick={() => onShareProject(project)}
                                className="px-2.5 py-1 rounded-lg border border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-sky-950/50 text-sky-800 dark:text-sky-200 font-medium cursor-pointer"
                              >
                                Share
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void onRestoreProject(project)}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Restore
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
