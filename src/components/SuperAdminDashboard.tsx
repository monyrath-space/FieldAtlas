import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArchiveRestore,
  ArrowLeft,
  FolderKanban,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react';
import {
  ActivityLogRecord,
  AdminAuditLogRecord,
  ProjectBackupSnapshot,
  ProjectRecord,
  SUPER_ADMIN_EMAIL,
  UserProfileRecord,
} from '../types/atlas';
import {
  adminLoadActivityLogs,
  adminLoadAdminAuditLogs,
  adminLoadAllBackups,
  adminLoadAllProjects,
  adminLoadAllUsers,
  adminUpdateUserProfile,
  createProjectBackupSnapshot,
  restoreProjectFromBackupSnapshot,
  trashOrRestoreProject,
} from '../lib/projectsApi';
import { computePlatformStats, formatStorageBytes, normalizeEmail } from '../utils/projectAccess';
import { ConfirmDialog } from './ConfirmDialog';

interface SuperAdminDashboardProps {
  adminUser: { uid: string; email: string; name: string };
  onBackToDashboard: () => void;
  onOpenProject: (project: ProjectRecord) => void;
  onProjectsMutated: () => Promise<void>;
  onStatusToast: (msg: string, tone?: 'info' | 'error' | 'success') => void;
}

type AdminTab = 'overview' | 'users' | 'projects' | 'logs';

export function SuperAdminDashboard({
  adminUser,
  onBackToDashboard,
  onOpenProject,
  onProjectsMutated,
  onStatusToast,
}: SuperAdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogRecord[]>([]);
  const [backups, setBackups] = useState<ProjectBackupSnapshot[]>([]);

  const [userSearch, setUserSearch] = useState('');
  const [projectSearch, setProjectSearch] = useState('');
  const [projectFilter, setProjectFilter] = useState<'all' | 'active' | 'trashed' | 'backups'>('all');
  const [logMode, setLogMode] = useState<'activity' | 'audit'>('activity');
  const [logActionFilter, setLogActionFilter] = useState('all');
  const [logSearch, setLogSearch] = useState('');

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: 'danger' | 'warning';
    onConfirm: () => Promise<void>;
  } | null>(null);

  const loadAllAdminData = useCallback(async (isInitial = false) => {
    if (isInitial) setLoading(true);
    else setRefreshing(true);
    try {
      const [u, p, act, aud, bkp] = await Promise.all([
        adminLoadAllUsers(),
        adminLoadAllProjects(),
        adminLoadActivityLogs(),
        adminLoadAdminAuditLogs(),
        adminLoadAllBackups(),
      ]);
      setUsers(u);
      setProjects(p);
      setActivityLogs(act);
      setAuditLogs(aud);
      setBackups(bkp);
    } catch (err) {
      onStatusToast(err instanceof Error ? err.message : 'Unable to load admin data.', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [onStatusToast]);

  useEffect(() => {
    void loadAllAdminData(true);
  }, [loadAllAdminData]);

  const stats = useMemo(
    () => computePlatformStats(users, projects, activityLogs),
    [users, projects, activityLogs],
  );

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q),
    );
  }, [users, userSearch]);

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (projectFilter === 'active' && p.deletedAt) return false;
      if (projectFilter === 'trashed' && !p.deletedAt) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.ownerEmail.toLowerCase().includes(q) ||
        p.ownerName.toLowerCase().includes(q) ||
        p.projectTeam.toLowerCase().includes(q)
      );
    });
  }, [projects, projectFilter, projectSearch]);

  const filteredBackups = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    if (!q) return backups;
    return backups.filter(
      (b) =>
        b.projectName.toLowerCase().includes(q) ||
        b.ownerEmail.toLowerCase().includes(q) ||
        b.reason.toLowerCase().includes(q),
    );
  }, [backups, projectSearch]);

  const filteredActivity = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return activityLogs.filter((l) => {
      if (logActionFilter === 'logins' && l.action !== 'login') return false;
      if (
        logActionFilter === 'projects' &&
        !l.action.startsWith('project_') &&
        l.action !== 'backup_created' &&
        l.action !== 'backup_restored'
      ) {
        return false;
      }
      if (
        logActionFilter === 'sharing' &&
        l.action !== 'project_shared' &&
        l.action !== 'access_revoked'
      ) {
        return false;
      }
      if (
        logActionFilter === 'transfers' &&
        l.action !== 'data_imported' &&
        l.action !== 'data_exported'
      ) {
        return false;
      }
      if (logActionFilter === 'admin' && !l.isAdminAction) return false;
      if (!q) return true;
      return (
        l.actorEmail.toLowerCase().includes(q) ||
        l.targetName.toLowerCase().includes(q) ||
        l.details.toLowerCase().includes(q) ||
        l.action.toLowerCase().includes(q)
      );
    });
  }, [activityLogs, logActionFilter, logSearch]);

  const filteredAudit = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    if (!q) return auditLogs;
    return auditLogs.filter(
      (a) =>
        a.adminEmail.toLowerCase().includes(q) ||
        a.targetName.toLowerCase().includes(q) ||
        a.details.toLowerCase().includes(q) ||
        a.action.toLowerCase().includes(q),
    );
  }, [auditLogs, logSearch]);

  const fmtDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackToDashboard}
              className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Projects
            </button>
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold tracking-tight flex items-center gap-1.5 truncate">
                <Shield className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                Super Administrator Console
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {adminUser.email} · Platform oversight &amp; audit trail
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void loadAllAdminData(false)}
            className="h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </header>

      {/* Sub-Navigation Tabs */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center gap-6 overflow-x-auto">
          {(
            [
              { id: 'overview', label: 'Overview', icon: Shield },
              { id: 'users', label: `Users (${users.length})`, icon: Users },
              { id: 'projects', label: `Projects & Recovery (${projects.length})`, icon: FolderKanban },
              { id: 'logs', label: `Activity & Audit Logs`, icon: Activity },
            ] as { id: AdminTab; label: string; icon: typeof Shield }[]
          ).map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-3.5 border-b-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  tab === item.id
                    ? 'border-teal-700 text-teal-700 dark:text-teal-400'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading platform oversight data…
          </div>
        ) : tab === 'overview' ? (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 rounded-2xl bg-white dark:bg-slate-900 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
              <div className="p-5">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Registered users
                </p>
                <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
                  {stats.totalUsers}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {stats.activeUsers} active · {stats.suspendedUsers} suspended
                </p>
              </div>
              <div className="p-5">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Platform projects
                </p>
                <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
                  {stats.activeProjects}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {stats.sharedProjects} shared · {stats.trashedProjects} in Trash
                </p>
              </div>
              <div className="p-5">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Total pins &amp; storage
                </p>
                <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
                  {stats.totalPins}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {formatStorageBytes(stats.totalStorageBytes)} across projects
                </p>
              </div>
              <div className="p-5">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Activity (last 24h)
                </p>
                <p className="text-2xl font-semibold font-mono tabular-nums mt-1">
                  {stats.recentLogins24h} logins
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
                  {stats.recentEvents24h} events · {backups.length} recovery backups
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h2 className="text-xs font-semibold">Recent user logins</h2>
                  <button
                    type="button"
                    onClick={() => setTab('users')}
                    className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    Manage users
                  </button>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {users.slice(0, 6).map((u) => (
                    <div key={u.uid} className="px-5 py-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{u.displayName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {u.email} · {u.projectCount} projects
                        </div>
                      </div>
                      <div className="text-right text-[11px] font-mono tabular-nums shrink-0 text-slate-500 dark:text-slate-400">
                        <div>{u.loginCount} logins</div>
                        <div>{fmtDate(u.lastLoginAt)}</div>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                  <h2 className="text-xs font-semibold">Recent platform activity</h2>
                  <button
                    type="button"
                    onClick={() => setTab('logs')}
                    className="text-[11px] font-medium text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    View all logs
                  </button>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {activityLogs.slice(0, 6).map((l) => (
                    <div key={l.id} className="px-5 py-3 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{l.details}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {l.actorEmail} · {l.action.replace(/_/g, ' ')}
                        </div>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                        {fmtDate(l.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </>
        ) : tab === 'users' ? (
          <section className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search users by name, email, or role…"
                  className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Showing {filteredUsers.length} of {users.length} users
              </span>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-3 px-4 font-semibold">User</th>
                    <th className="py-3 px-3 font-semibold">Role</th>
                    <th className="py-3 px-3 font-semibold">Status</th>
                    <th className="py-3 px-3 font-semibold">Edit access</th>
                    <th className="py-3 px-3 font-semibold text-right">Projects</th>
                    <th className="py-3 px-3 font-semibold text-right">Logins</th>
                    <th className="py-3 px-3 font-semibold text-right">Storage</th>
                    <th className="py-3 px-3 font-semibold">Last login</th>
                    <th className="py-3 px-4 font-semibold text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredUsers.map((u) => {
                    const isPrimaryOwner = normalizeEmail(u.email) === normalizeEmail(SUPER_ADMIN_EMAIL);
                    const isBusy = busyKey === u.uid;
                    return (
                      <tr key={u.uid} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4">
                          <div className="font-semibold">{u.displayName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{u.email}</div>
                        </td>
                        <td className="py-3 px-3 font-medium">
                          {u.role === 'super_admin' ? 'Super Admin' : 'User'}
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`font-semibold ${
                              u.status === 'suspended'
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {u.status === 'suspended' ? 'Suspended' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          {u.canEdit ? 'Allowed' : 'Locked'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{u.projectCount}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{u.loginCount}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {formatStorageBytes(u.storageBytes)}
                        </td>
                        <td className="py-3 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {fmtDate(u.lastLoginAt)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                          {!isPrimaryOwner && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmState({
                                    title:
                                      u.status === 'active'
                                        ? `Suspend account "${u.email}"?`
                                        : `Reactivate account "${u.email}"?`,
                                    message:
                                      u.status === 'active'
                                        ? 'Suspended users are signed out and blocked from creating or modifying projects until reactivated.'
                                        : 'Restores workspace sign-in access for this user.',
                                    confirmLabel: u.status === 'active' ? 'Suspend' : 'Activate',
                                    tone: u.status === 'active' ? 'danger' : 'warning',
                                    onConfirm: async () => {
                                      setBusyKey(u.uid);
                                      try {
                                        const next = await adminUpdateUserProfile(
                                          u,
                                          { status: u.status === 'active' ? 'suspended' : 'active' },
                                          adminUser,
                                        );
                                        setUsers((prev) =>
                                          prev.map((x) => (x.uid === u.uid ? next : x)),
                                        );
                                        onStatusToast(`Updated ${u.email} status.`, 'success');
                                      } finally {
                                        setBusyKey(null);
                                      }
                                    },
                                  })
                                }
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {u.status === 'active' ? 'Suspend' : 'Activate'}
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  setBusyKey(u.uid);
                                  try {
                                    const next = await adminUpdateUserProfile(
                                      u,
                                      { canEdit: !u.canEdit },
                                      adminUser,
                                    );
                                    setUsers((prev) =>
                                      prev.map((x) => (x.uid === u.uid ? next : x)),
                                    );
                                    onStatusToast(
                                      `${u.email} editing ${next.canEdit ? 'enabled' : 'locked'}.`,
                                      'success',
                                    );
                                  } finally {
                                    setBusyKey(null);
                                  }
                                }}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {u.canEdit ? 'Lock edits' : 'Allow edits'}
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmState({
                                    title:
                                      u.role === 'super_admin'
                                        ? `Revoke Super Admin role from ${u.email}?`
                                        : `Grant Super Admin role to ${u.email}?`,
                                    message:
                                      'Super Administrators can manage all registered users, inspect projects, and restore backups.',
                                    confirmLabel:
                                      u.role === 'super_admin' ? 'Revoke Admin' : 'Grant Admin',
                                    tone: 'warning',
                                    onConfirm: async () => {
                                      setBusyKey(u.uid);
                                      try {
                                        const next = await adminUpdateUserProfile(
                                          u,
                                          {
                                            role:
                                              u.role === 'super_admin' ? 'user' : 'super_admin',
                                          },
                                          adminUser,
                                        );
                                        setUsers((prev) =>
                                          prev.map((x) => (x.uid === u.uid ? next : x)),
                                        );
                                        onStatusToast(`Updated role for ${u.email}.`, 'success');
                                      } finally {
                                        setBusyKey(null);
                                      }
                                    },
                                  })
                                }
                                className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              >
                                {u.role === 'super_admin' ? 'Revoke Admin' : 'Make Admin'}
                              </button>
                            </>
                          )}
                          {isPrimaryOwner && (
                            <span className="text-[11px] text-slate-400">Platform Owner</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : tab === 'projects' ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
                {(
                  [
                    { id: 'all', label: `All (${projects.length})` },
                    { id: 'active', label: `Active (${stats.activeProjects})` },
                    { id: 'trashed', label: `Trashed (${stats.trashedProjects})` },
                    { id: 'backups', label: `Recovery Snapshots (${backups.length})` },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setProjectFilter(f.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                      projectFilter === f.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
                  placeholder="Search projects or owner emails…"
                  className="w-full h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                />
              </div>
            </div>

            {projectFilter === 'backups' ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Project snapshot</th>
                      <th className="py-3 px-3 font-semibold">Owner</th>
                      <th className="py-3 px-3 font-semibold">Trigger</th>
                      <th className="py-3 px-3 font-semibold text-right">Pins</th>
                      <th className="py-3 px-3 font-semibold">Saved at</th>
                      <th className="py-3 px-4 font-semibold text-right">Recovery</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredBackups.map((b) => (
                      <tr key={b.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4 font-semibold">{b.projectName}</td>
                        <td className="py-3 px-3 text-slate-500 dark:text-slate-400">{b.ownerEmail}</td>
                        <td className="py-3 px-3">{b.reason.replace(/_/g, ' ')}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{b.pinCount}</td>
                        <td className="py-3 px-3 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {fmtDate(b.createdAt)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            disabled={busyKey === b.id}
                            onClick={() =>
                              setConfirmState({
                                title: `Restore "${b.projectName}" from snapshot?`,
                                message: `This restores the project and its ${b.pinCount} pins back to the owner's active workspace and logs an Admin Audit event.`,
                                confirmLabel: 'Restore backup',
                                tone: 'warning',
                                onConfirm: async () => {
                                  setBusyKey(b.id);
                                  try {
                                    await restoreProjectFromBackupSnapshot(b, adminUser, true);
                                    await onProjectsMutated();
                                    await loadAllAdminData(false);
                                    onStatusToast(`Restored "${b.projectName}".`, 'success');
                                  } finally {
                                    setBusyKey(null);
                                  }
                                },
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                            Restore
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Project</th>
                      <th className="py-3 px-3 font-semibold">Owner</th>
                      <th className="py-3 px-3 font-semibold">Visibility</th>
                      <th className="py-3 px-3 font-semibold text-right">Pins</th>
                      <th className="py-3 px-3 font-semibold text-right">Storage</th>
                      <th className="py-3 px-3 font-semibold">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredProjects.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4">
                          <div className="font-semibold">{p.name}</div>
                          <div className="text-[11px] text-slate-400">
                            {p.projectTeam || 'General'} · {p.memberEmails.length} shared members
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          <div>{p.ownerName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{p.ownerEmail}</div>
                        </td>
                        <td className="py-3 px-3">{p.visibility.replace(/_/g, ' ')}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{p.pinCount}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {formatStorageBytes(p.storageBytes)}
                        </td>
                        <td className="py-3 px-3">
                          <span className={p.deletedAt ? 'text-rose-600 font-semibold' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
                            {p.deletedAt ? 'Trashed' : 'Active'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenProject(p)}
                            className="px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white font-semibold cursor-pointer"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            disabled={busyKey === p.id}
                            onClick={async () => {
                              setBusyKey(p.id);
                              try {
                                await createProjectBackupSnapshot({
                                  project: p,
                                  reason: 'manual',
                                  actor: { uid: adminUser.uid, email: adminUser.email },
                                });
                                await loadAllAdminData(false);
                                onStatusToast(`Saved snapshot for "${p.name}".`, 'success');
                              } finally {
                                setBusyKey(null);
                              }
                            }}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            Snapshot
                          </button>
                          {p.deletedAt ? (
                            <button
                              type="button"
                              disabled={busyKey === p.id}
                              onClick={async () => {
                                setBusyKey(p.id);
                                try {
                                  await trashOrRestoreProject(p, null, adminUser, true);
                                  await onProjectsMutated();
                                  await loadAllAdminData(false);
                                  onStatusToast(`Restored "${p.name}".`, 'success');
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-teal-600 text-teal-700 dark:text-teal-400 hover:bg-teal-50 dark:hover:bg-teal-950/30 cursor-pointer"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Restore
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busyKey === p.id}
                              onClick={() =>
                                setConfirmState({
                                  title: `Move "${p.name}" to Trash?`,
                                  message:
                                    'A recovery backup snapshot will be saved automatically and the action recorded in the Admin Audit Log.',
                                  confirmLabel: 'Move to Trash',
                                  tone: 'warning',
                                  onConfirm: async () => {
                                    setBusyKey(p.id);
                                    try {
                                      await trashOrRestoreProject(
                                        p,
                                        new Date().toISOString(),
                                        adminUser,
                                        true,
                                      );
                                      await onProjectsMutated();
                                      await loadAllAdminData(false);
                                      onStatusToast(`Moved "${p.name}" to Trash.`, 'info');
                                    } finally {
                                      setBusyKey(null);
                                    }
                                  },
                                })
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Trash
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : (
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex p-1 bg-slate-200/70 dark:bg-slate-800 rounded-xl">
                <button
                  type="button"
                  onClick={() => setLogMode('activity')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                    logMode === 'activity'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Activity Feed ({activityLogs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLogMode('audit')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap ${
                    logMode === 'audit'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Immutable Admin Audit Log ({auditLogs.length})
                </button>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {logMode === 'activity' && (
                  <select
                    value={logActionFilter}
                    onChange={(e) => setLogActionFilter(e.target.value)}
                    aria-label="Filter activity category"
                    className="h-9 px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  >
                    <option value="all">All events</option>
                    <option value="logins">Logins</option>
                    <option value="projects">Projects &amp; backups</option>
                    <option value="sharing">Sharing &amp; permissions</option>
                    <option value="transfers">Uploads &amp; downloads</option>
                    <option value="admin">Admin actions</option>
                  </select>
                )}

                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={logSearch}
                    onChange={(e) => setLogSearch(e.target.value)}
                    placeholder="Search actor, project, or details…"
                    className="h-9 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs"
                  />
                </div>
              </div>
            </div>

            {logMode === 'audit' ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-2">
                  <ShieldAlert className="w-3.5 h-3.5 text-teal-700 dark:text-teal-400" />
                  Admin Audit Log entries are append-only and cannot be edited or deleted.
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Timestamp</th>
                      <th className="py-3 px-3 font-semibold">Administrator</th>
                      <th className="py-3 px-3 font-semibold">Action</th>
                      <th className="py-3 px-3 font-semibold">Target</th>
                      <th className="py-3 px-4 font-semibold">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAudit.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-slate-500">
                          {fmtDate(a.createdAt)}
                        </td>
                        <td className="py-3 px-3">{a.adminEmail}</td>
                        <td className="py-3 px-3 font-semibold">{a.action.replace(/_/g, ' ')}</td>
                        <td className="py-3 px-3">{a.targetName}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{a.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-3 px-4 font-semibold">Timestamp</th>
                      <th className="py-3 px-3 font-semibold">Actor</th>
                      <th className="py-3 px-3 font-semibold">Event</th>
                      <th className="py-3 px-3 font-semibold">Target</th>
                      <th className="py-3 px-4 font-semibold">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredActivity.map((l) => (
                      <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap text-slate-500">
                          {fmtDate(l.createdAt)}
                        </td>
                        <td className="py-3 px-3">{l.actorEmail}</td>
                        <td className="py-3 px-3 font-medium">{l.action.replace(/_/g, ' ')}</td>
                        <td className="py-3 px-3">{l.targetName}</td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">{l.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>

      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel}
        tone={confirmState?.tone}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          const fn = confirmState?.onConfirm;
          setConfirmState(null);
          if (fn) await fn();
        }}
      />
    </div>
  );
}
