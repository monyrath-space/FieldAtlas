import { useMemo, useState } from 'react';
import {
  Archive,
  Compass,
  Copy,
  FileUp,
  FolderPlus,
  Globe,
  HardDrive,
  LayoutGrid,
  List,
  MoreVertical,
  RotateCcw,
  Search,
  Settings2,
  Share2,
  Shield,
  ShieldCheck,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { ProjectRecord, ProjectRole } from '../types/atlas';
import {
  DashboardProjectFilter,
  DashboardProjectSort,
  filterAndSortProjects,
  formatStorageBytes,
  resolveUserProjectRole,
} from '../utils/projectAccess';

interface ProjectsDashboardProps {
  userUid: string;
  userEmail: string;
  userName: string;
  isSuperAdmin: boolean;
  canUserEditPlatform: boolean;
  projects: ProjectRecord[];
  loading: boolean;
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

export function ProjectsDashboard({
  userUid,
  userEmail,
  userName,
  isSuperAdmin,
  canUserEditPlatform,
  projects,
  loading,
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

  return (
    <div
      className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col"
      onClick={() => {
        if (openMenuId) setOpenMenuId(null);
      }}
    >
      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Compass className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight truncate">FieldAtlas</h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {userName} · Private workspace
              </p>
            </div>
          </div>

          <div className="hidden md:flex flex-1 max-w-md mx-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search projects, folders, or owners…"
              aria-label="Search projects"
              className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenAllProjectsMap}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
              <span className="hidden sm:inline">All Projects Map</span>
            </button>

            {isSuperAdmin && (
              <button
                type="button"
                onClick={onOpenAdminDashboard}
                className="h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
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
              className="h-9 w-9 sm:w-auto sm:px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Privacy</span>
            </button>

            <button
              type="button"
              onClick={onOpenAccountModal}
              title={userEmail}
              aria-label="Account and sync"
              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <UserIcon className="w-3.5 h-3.5" />
              <span className="hidden xl:inline max-w-[120px] truncate">{userName}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
        {/* Heading + Primary CTA */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h2 className="text-xl sm:text-2xl font-semibold tracking-tight">My Projects</h2>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 mt-1">
              Select a project to load its map, layers, and records on demand.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onOpenBackupModal}
              className="h-9 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <HardDrive className="w-3.5 h-3.5" />
              Backup / JSON
            </button>
            {canUserEditPlatform && (
              <button
                type="button"
                onClick={onImportMyMaps}
                className="h-9 px-3.5 rounded-xl border border-teal-600/30 dark:border-teal-500/40 bg-teal-50/80 dark:bg-teal-950/40 hover:bg-teal-100 dark:hover:bg-teal-900/50 text-teal-800 dark:text-teal-200 inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <FileUp className="w-3.5 h-3.5" />
                Import My Maps
              </button>
            )}
            {canUserEditPlatform && (
              <button
                type="button"
                onClick={onCreateProject}
                className="h-9 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" />
                New project
              </button>
            )}
          </div>
        </div>

        {/* Summary Metrics */}
        <section
          aria-label="Workspace overview"
          className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800"
        >
          <div className="p-4 sm:p-5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Owned projects
            </p>
            <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{ownedCount}</p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Shared with me
            </p>
            <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{sharedCount}</p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Total pins across projects
            </p>
            <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{totalPins}</p>
          </div>
          <div className="p-4 sm:p-5">
            <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Workspace storage
            </p>
            <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
              {formatStorageBytes(totalStorage)}
            </p>
          </div>
        </section>

        {/* Mobile search */}
        <div className="md:hidden relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search projects, folders, or owners…"
            className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs focus:outline-none focus:border-teal-600"
          />
        </div>

        {/* Filter & Sort Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Project filters"
            className="inline-flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl overflow-x-auto max-w-full"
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
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  filterTab === tab.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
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
                className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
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
              className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
            >
              <option value="updated">Recently updated</option>
              <option value="name">Name (A–Z)</option>
              <option value="pins">Most pins</option>
            </select>

            <div className="inline-flex p-0.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-500'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                className={`p-1.5 rounded-lg cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'text-slate-500'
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
                className="h-44 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 animate-pulse space-y-3"
              >
                <div className="h-4 bg-slate-200 dark:bg-slate-800 rounded w-2/3" />
                <div className="h-3 bg-slate-100 dark:bg-slate-800 rounded w-1/2" />
                <div className="h-8 bg-slate-100 dark:bg-slate-800 rounded w-full mt-6" />
              </div>
            ))}
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
            <p className="text-sm font-semibold">
              {filterTab === 'trash'
                ? 'Trash is empty'
                : search
                  ? 'No projects match your search'
                  : 'No mapping projects yet'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              {filterTab === 'trash'
                ? 'Deleted projects appear here before permanent removal.'
                : 'Create a private mapping project to organize pins, custom field schemas, layers, and collaborator permissions.'}
            </p>
            {filterTab !== 'trash' && canUserEditPlatform && (
              <button
                type="button"
                onClick={onCreateProject}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                Create your first project
              </button>
            )}
          </div>
        ) : viewMode === 'grid' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {filteredProjects.map((project) => {
              const role = resolveUserProjectRole(project, userUid, userEmail, isSuperAdmin) || 'viewer';
              const isOwnerOrAdmin = project.ownerId === userUid || isSuperAdmin;
              const isTrashed = Boolean(project.deletedAt);
              const isBusy = busyId === project.id;

              return (
                <article
                  key={project.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4 hover:border-teal-600/50 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        disabled={isTrashed}
                        onClick={() => onOpenProject(project)}
                        className="text-left min-w-0 flex-1 cursor-pointer disabled:cursor-default group"
                      >
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-white group-hover:text-teal-700 dark:group-hover:text-teal-400 truncate">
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
                      {project.pinCount} {project.pinCount === 1 ? 'pin' : 'pins'} · {formatStorageBytes(project.storageBytes)}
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
                        className="px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Open map
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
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
                {filteredProjects.map((project) => {
                  const role = resolveUserProjectRole(project, userUid, userEmail, isSuperAdmin) || 'viewer';
                  const isOwnerOrAdmin = project.ownerId === userUid || isSuperAdmin;
                  const isTrashed = Boolean(project.deletedAt);
                  return (
                    <tr key={project.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          disabled={isTrashed}
                          onClick={() => onOpenProject(project)}
                          className="font-semibold text-slate-900 dark:text-white hover:text-teal-700 dark:hover:text-teal-400 cursor-pointer disabled:cursor-default text-left"
                        >
                          {project.name}
                        </button>
                        <div className="text-[11px] text-slate-400 truncate max-w-[240px]">
                          {project.ownerId === userUid ? 'Owned by you' : project.ownerEmail}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-medium">{ROLE_LABELS[role]}</td>
                      <td className="py-3 px-3 text-slate-500 dark:text-slate-400">
                        {VISIBILITY_LABELS[project.visibility]}
                      </td>
                      <td className="py-3 px-3 text-slate-500 dark:text-slate-400">
                        {project.projectTeam || 'General'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">{project.pinCount}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatStorageBytes(project.storageBytes)}
                      </td>
                      <td className="py-3 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDate(project.updatedAt)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                        {!isTrashed ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onOpenProject(project)}
                              className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                            >
                              Open
                            </button>
                            {isOwnerOrAdmin && (
                              <button
                                type="button"
                                onClick={() => onShareProject(project)}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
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
