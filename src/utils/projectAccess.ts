import {
  ActivityLogRecord,
  LocationRecord,
  ProjectMemberDisplay,
  ProjectRecord,
  ProjectRole,
  ShareAccessRole,
  SUPER_ADMIN_EMAIL,
  UserProfileRecord,
} from '../types/atlas';

/** Preserve the existing state object when calculated project statistics are unchanged. */
export function updateProjectStatsInList(
  projects: ProjectRecord[],
  projectId: string,
  pinCount: number,
  layerCount: number,
  storageBytes: number,
): ProjectRecord[] {
  const index = projects.findIndex((project) => project.id === projectId);
  if (index < 0) return projects;
  const project = projects[index];
  if (
    project.pinCount === pinCount &&
    project.layerCount === layerCount &&
    project.storageBytes === storageBytes
  ) return projects;
  const updated = projects.slice();
  updated[index] = { ...project, pinCount, layerCount, storageBytes };
  return updated;
}

export function normalizeEmail(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase();
}

export function isSuperAdminEmail(
  email: string | null | undefined,
  emailVerified = true,
): boolean {
  if (!emailVerified) return false;
  return normalizeEmail(email) === SUPER_ADMIN_EMAIL;
}

export function resolveUserProjectRole(
  project: ProjectRecord,
  userUid: string | null | undefined,
  userEmail: string | null | undefined,
  isSuperAdmin = false,
): ProjectRole | null {
  if (!userUid) return null;
  if (project.ownerId === userUid) return 'owner';
  if (isSuperAdmin) return 'owner';

  const normalized = normalizeEmail(userEmail);
  if (project.deletedAt) return null;

  if (normalized) {
    if (project.editorEmails.some((e) => normalizeEmail(e) === normalized)) {
      return 'editor';
    }
    if (project.viewerEmails.some((e) => normalizeEmail(e) === normalized)) {
      return 'viewer';
    }
  }

  if (project.visibility === 'anyone_signed_in') {
    return project.linkRole === 'editor' ? 'editor' : 'viewer';
  }

  return null;
}

export function canUserReadProject(
  project: ProjectRecord,
  userUid: string | null | undefined,
  userEmail: string | null | undefined,
  isSuperAdmin = false,
): boolean {
  return resolveUserProjectRole(project, userUid, userEmail, isSuperAdmin) !== null;
}

export function canUserEditProjectData(
  role: ProjectRole | null,
  accountCanEdit = true,
  isSuperAdmin = false,
): boolean {
  if (isSuperAdmin) return true;
  if (!accountCanEdit) return false;
  return role === 'owner' || role === 'editor';
}

export function canUserManageProjectSharing(
  role: ProjectRole | null,
  isSuperAdmin = false,
): boolean {
  return role === 'owner' || isSuperAdmin;
}

export function normalizeCollaborators(
  members: ProjectMemberDisplay[],
  ownerEmail?: string | null,
): {
  memberEmails: string[];
  editorEmails: string[];
  viewerEmails: string[];
} {
  const ownerNorm = normalizeEmail(ownerEmail);
  const roleByEmail = new Map<string, ShareAccessRole>();

  for (const item of members) {
    const clean = normalizeEmail(item.email);
    if (!clean || !clean.includes('@') || clean.length > 160) continue;
    if (ownerNorm && clean === ownerNorm) continue;
    const prev = roleByEmail.get(clean);
    if (!prev || item.role === 'editor') {
      roleByEmail.set(clean, item.role === 'editor' ? 'editor' : 'viewer');
    }
    if (roleByEmail.size >= 50) break;
  }

  const editorEmails: string[] = [];
  const viewerEmails: string[] = [];
  const memberEmails: string[] = [];

  for (const [email, role] of roleByEmail.entries()) {
    memberEmails.push(email);
    if (role === 'editor') editorEmails.push(email);
    else viewerEmails.push(email);
  }

  return { memberEmails, editorEmails, viewerEmails };
}

export function extractCollaboratorList(project: ProjectRecord): ProjectMemberDisplay[] {
  const out: ProjectMemberDisplay[] = [];
  const seen = new Set<string>();
  for (const email of project.editorEmails) {
    const clean = normalizeEmail(email);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push({ email: clean, role: 'editor' });
    }
  }
  for (const email of project.viewerEmails) {
    const clean = normalizeEmail(email);
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push({ email: clean, role: 'viewer' });
    }
  }
  return out;
}

export type DashboardProjectFilter = 'all' | 'owned' | 'shared' | 'trash';
export type DashboardProjectSort = 'updated' | 'name' | 'pins';

export function filterAndSortProjects(
  projects: ProjectRecord[],
  options: {
    userUid: string;
    userEmail?: string | null;
    scope: DashboardProjectFilter;
    search: string;
    team: string;
    sort: DashboardProjectSort;
  },
): ProjectRecord[] {
  const q = options.search.trim().toLowerCase();
  const teamFilter = options.team.trim().toLowerCase();

  const filtered = projects.filter((p) => {
    const isDeleted = Boolean(p.deletedAt);
    const isOwned = p.ownerId === options.userUid;

    if (options.scope === 'trash') {
      if (!isDeleted || !isOwned) return false;
    } else {
      if (isDeleted) return false;
      if (options.scope === 'owned' && !isOwned) return false;
      if (options.scope === 'shared' && isOwned) return false;
    }

    if (teamFilter && teamFilter !== 'all') {
      if ((p.projectTeam || 'General').trim().toLowerCase() !== teamFilter) return false;
    }

    if (q) {
      const hay = `${p.name} ${p.description} ${p.projectTeam} ${p.ownerName} ${p.ownerEmail}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    if (options.sort === 'name') {
      return a.name.localeCompare(b.name);
    }
    if (options.sort === 'pins') {
      return b.pinCount - a.pinCount || b.updatedAt.localeCompare(a.updatedAt);
    }
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function formatStorageBytes(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${(safe / 1024).toFixed(1)} KB`;
  if (safe < 1024 * 1024 * 1024) return `${(safe / (1024 * 1024)).toFixed(2)} MB`;
  return `${(safe / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function estimateLocationsStorageBytes(locations: LocationRecord[]): number {
  let total = 0;
  for (const loc of locations) {
    if (loc.deletedAt) continue;
    // Approximate metadata JSON size + attached photo blob sizes
    total += 480 + (loc.notes?.length || 0);
    for (const p of loc.photos || []) {
      total += Math.max(0, Number(p.sizeBytes) || 0);
    }
  }
  return total;
}

export function buildProjectShareUrl(projectId: string, currentHref?: string): string {
  const base =
    currentHref || (typeof window !== 'undefined' ? window.location.href : 'http://localhost:3000/');
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('project', projectId);
  return url.toString();
}

export interface PlatformStatsSummary {
  totalUsers: number;
  activeUsers: number;
  suspendedUsers: number;
  totalProjects: number;
  activeProjects: number;
  trashedProjects: number;
  sharedProjects: number;
  totalPins: number;
  totalStorageBytes: number;
  recentLogins24h: number;
  recentEvents24h: number;
}

export function computePlatformStats(
  users: UserProfileRecord[],
  projects: ProjectRecord[],
  logs: ActivityLogRecord[],
  nowMs = Date.now(),
): PlatformStatsSummary {
  const cutoff = nowMs - 24 * 60 * 60 * 1000;

  let activeUsers = 0;
  let suspendedUsers = 0;
  let recentLogins24h = 0;
  for (const u of users) {
    if (u.status === 'suspended') suspendedUsers += 1;
    else activeUsers += 1;
    const t = Date.parse(u.lastLoginAt);
    if (Number.isFinite(t) && t >= cutoff) recentLogins24h += 1;
  }

  let activeProjects = 0;
  let trashedProjects = 0;
  let sharedProjects = 0;
  let totalPins = 0;
  let totalStorageBytes = 0;
  for (const p of projects) {
    if (p.deletedAt) trashedProjects += 1;
    else activeProjects += 1;
    if (p.visibility !== 'private' || p.memberEmails.length > 0) sharedProjects += 1;
    totalPins += Math.max(0, Number(p.pinCount) || 0);
    totalStorageBytes += Math.max(0, Number(p.storageBytes) || 0);
  }

  let recentEvents24h = 0;
  for (const l of logs) {
    const t = Date.parse(l.createdAt);
    if (Number.isFinite(t) && t >= cutoff) recentEvents24h += 1;
  }

  return {
    totalUsers: users.length,
    activeUsers,
    suspendedUsers,
    totalProjects: projects.length,
    activeProjects,
    trashedProjects,
    sharedProjects,
    totalPins,
    totalStorageBytes,
    recentLogins24h,
    recentEvents24h,
  };
}
