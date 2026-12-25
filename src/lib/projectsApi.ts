import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  ActivityActionType,
  ActivityLogRecord,
  AdminAuditLogRecord,
  CategoryDefinition,
  DEFAULT_CATEGORIES,
  FIELD_LIMITS,
  LocationPhotoMeta,
  LocationRecord,
  PhotoBlobRecord,
  ProjectBackupSnapshot,
  ProjectMemberDisplay,
  ProjectRecord,
  ProjectVisibility,
  ShareAccessRole,
  UserAccountStatus,
  UserPlatformRole,
  UserProfileRecord,
} from '../types/atlas';
import {
  estimateLocationsStorageBytes,
  isSuperAdminEmail,
  normalizeCollaborators,
  normalizeEmail,
} from '../utils/projectAccess';
import {
  buildChunkedExtensionsPayload,
  FIRESTORE_EXTENSIONS_LIMITS,
  mergeExtensionsChunks,
  resolveLoadedExtensions,
} from '../utils/extensionsSync';
import {
  BatchCommitPartialError,
  commitBatchesWithTimeout,
  withTimeout,
} from '../utils/cloudBatch';
import { db, handleFirestoreError, OperationType } from './firebase';
import { idbDeletePhoto, idbGetAllPhotos, idbGetPhoto, idbSavePhoto } from './photoCache';
import {
  idbDeleteProjectCache,
  idbLoadProjectCache,
  idbSaveProjectCache,
} from './projectCacheDb';
import { generateSafeId } from './storage';
import {
  EMPTY_EXTENSIONS,
  loadWorkspaceExtensions,
  WorkspaceExtensionsState,
} from './workspaceExtensions';

function isoFromFs(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && 'seconds' in (val as Record<string, unknown>)) {
    const secs = Number((val as { seconds: number }).seconds);
    if (Number.isFinite(secs)) return new Date(secs * 1000).toISOString();
  }
  return new Date().toISOString();
}

function clampStr(value: string | undefined | null, max: number): string {
  return (value ?? '').trim().slice(0, max);
}

function sanitizePhotoMeta(photos: LocationPhotoMeta[]): LocationPhotoMeta[] {
  return (photos || []).slice(0, FIELD_LIMITS.MAX_PHOTOS_PER_LOCATION).map((p) => ({
    id: clampStr(p.id, FIELD_LIMITS.ID_MAX),
    caption: clampStr(p.caption, FIELD_LIMITS.CAPTION_MAX),
    capturedAt: p.capturedAt || new Date().toISOString(),
    contentType: clampStr(p.contentType || 'image/jpeg', 60),
    sizeBytes: Math.max(0, Math.min(Number(p.sizeBytes) || 0, 1_000_000)),
    ...(p.width ? { width: Math.min(Math.max(1, Math.round(p.width)), 8000) } : {}),
    ...(p.height ? { height: Math.min(Math.max(1, Math.round(p.height)), 8000) } : {}),
    ...(p.bundledUrl ? { bundledUrl: clampStr(p.bundledUrl, 300) } : {}),
  }));
}

function sanitizeCategories(categories: CategoryDefinition[]): CategoryDefinition[] {
  const base = categories && categories.length > 0 ? categories : DEFAULT_CATEGORIES;
  return base.slice(0, FIELD_LIMITS.MAX_CATEGORIES).map((c) => ({
    id: clampStr(c.id, 80) || 'general',
    name: clampStr(c.name, 80) || 'Point',
    color: /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color.toUpperCase() : '#0F766E',
    icon: c.icon || 'map-pin',
    ...(c.description ? { description: clampStr(c.description, 200) } : {}),
    ...(c.customIconDataUrl ? { customIconDataUrl: clampStr(c.customIconDataUrl, 4000) } : {}),
  }));
}

function normalizeProject(id: string, data: Record<string, unknown>): ProjectRecord {
  const editorEmails = Array.isArray(data.editorEmails)
    ? data.editorEmails.map((e) => normalizeEmail(String(e))).filter(Boolean)
    : [];
  const viewerEmails = Array.isArray(data.viewerEmails)
    ? data.viewerEmails.map((e) => normalizeEmail(String(e))).filter(Boolean)
    : [];
  const memberEmails = Array.isArray(data.memberEmails)
    ? data.memberEmails.map((e) => normalizeEmail(String(e))).filter(Boolean)
    : Array.from(new Set([...editorEmails, ...viewerEmails]));

  return {
    id,
    ownerId: String(data.ownerId || ''),
    ownerName: String(data.ownerName || 'Owner'),
    ownerEmail: normalizeEmail(String(data.ownerEmail || '')),
    name: String(data.name || 'Untitled project'),
    description: String(data.description || ''),
    projectTeam: String(data.projectTeam || 'General'),
    defaultCategoryId: String(data.defaultCategoryId || DEFAULT_CATEGORIES[0].id),
    visibility:
      data.visibility === 'anyone_signed_in'
        ? 'anyone_signed_in'
        : data.visibility === 'restricted'
          ? 'restricted'
          : 'private',
    linkRole: data.linkRole === 'editor' ? 'editor' : 'viewer',
    memberEmails,
    editorEmails,
    viewerEmails,
    categories:
      Array.isArray(data.categories) && data.categories.length > 0
        ? (data.categories as CategoryDefinition[])
        : DEFAULT_CATEGORIES,
    pinCount: Math.max(0, Number(data.pinCount) || 0),
    layerCount: Math.max(0, Number(data.layerCount) || 0),
    storageBytes: Math.max(0, Number(data.storageBytes) || 0),
    deletedAt: data.deletedAt ? String(data.deletedAt) : null,
    version: Math.max(1, Number(data.version) || 1),
    createdAt: isoFromFs(data.createdAt),
    updatedAt: isoFromFs(data.updatedAt),
  };
}

function normalizeUserProfile(uid: string, data: Record<string, unknown>): UserProfileRecord {
  const email = normalizeEmail(String(data.email || ''));
  return {
    uid,
    email,
    displayName: String(data.displayName || email || 'User'),
    photoURL: String(data.photoURL || ''),
    role:
      data.role === 'super_admin' || isSuperAdminEmail(email, true) ? 'super_admin' : 'user',
    status: data.status === 'suspended' ? 'suspended' : 'active',
    canEdit: data.canEdit !== false,
    storageBytes: Math.max(0, Number(data.storageBytes) || 0),
    projectCount: Math.max(0, Number(data.projectCount) || 0),
    loginCount: Math.max(0, Number(data.loginCount) || 0),
    lastLoginAt: String(data.lastLoginAt || isoFromFs(data.updatedAt)),
    privacyAcknowledgedAt: data.privacyAcknowledgedAt ? String(data.privacyAcknowledgedAt) : null,
    createdAt: isoFromFs(data.createdAt),
    updatedAt: isoFromFs(data.updatedAt),
  };
}

function normalizeLocation(id: string, projectId: string, data: Record<string, unknown>): LocationRecord {
  return {
    id,
    mapId: String(data.mapId || projectId),
    ownerId: String(data.ownerId || ''),
    name: String(data.name || 'Untitled location'),
    categoryId: String(data.categoryId || DEFAULT_CATEGORIES[0].id),
    color: String(data.color || '#0F766E'),
    lat: Number(data.lat) || 0,
    lng: Number(data.lng) || 0,
    coordinateSource: (data.coordinateSource as LocationRecord['coordinateSource']) || 'manual',
    accuracyMeters: typeof data.accuracyMeters === 'number' ? data.accuracyMeters : null,
    verifiedAt: data.verifiedAt ? String(data.verifiedAt) : null,
    village: String(data.village || ''),
    commune: String(data.commune || ''),
    district: String(data.district || ''),
    province: String(data.province || ''),
    placeDescription: String(data.placeDescription || ''),
    status:
      data.status === 'Verified' || data.status === 'Needs follow-up'
        ? data.status
        : 'Unverified',
    notes: String(data.notes || ''),
    surveyDate: String(data.surveyDate || ''),
    responsibleStaff: String(data.responsibleStaff || ''),
    photos: Array.isArray(data.photos) ? (data.photos as LocationPhotoMeta[]) : [],
    createdAt: isoFromFs(data.createdAt),
    updatedAt: isoFromFs(data.updatedAt),
    createdBy: String(data.createdBy || ''),
    updatedBy: String(data.updatedBy || ''),
    deletedAt: data.deletedAt ? String(data.deletedAt) : null,
    deletedWithMapId: data.deletedWithMapId ? String(data.deletedWithMapId) : null,
    version: Math.max(1, Number(data.version) || 1),
  };
}

function projectToFirestore(p: ProjectRecord, isCreate: boolean) {
  return {
    id: p.id,
    ownerId: p.ownerId,
    ownerName: clampStr(p.ownerName, 120) || 'Owner',
    ownerEmail: clampStr(normalizeEmail(p.ownerEmail), 160),
    name: clampStr(p.name, FIELD_LIMITS.NAME_MAX) || 'Untitled project',
    description: clampStr(p.description, FIELD_LIMITS.DESCRIPTION_MAX),
    projectTeam: clampStr(p.projectTeam, FIELD_LIMITS.ADMIN_FIELD_MAX) || 'General',
    defaultCategoryId: clampStr(p.defaultCategoryId, 80) || DEFAULT_CATEGORIES[0].id,
    visibility: p.visibility || 'private',
    linkRole: p.linkRole === 'editor' ? 'editor' : 'viewer',
    memberEmails: (p.memberEmails || []).slice(0, 50).map((e) => normalizeEmail(e)),
    editorEmails: (p.editorEmails || []).slice(0, 50).map((e) => normalizeEmail(e)),
    viewerEmails: (p.viewerEmails || []).slice(0, 50).map((e) => normalizeEmail(e)),
    categories: sanitizeCategories(p.categories),
    pinCount: Math.max(0, Math.round(p.pinCount || 0)),
    layerCount: Math.max(0, Math.round(p.layerCount || 0)),
    storageBytes: Math.max(0, Math.round(p.storageBytes || 0)),
    deletedAt: p.deletedAt ? clampStr(p.deletedAt, 40) : null,
    version: Math.max(1, Math.round(p.version || 1)),
    ...(isCreate ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  };
}

function locationToFirestore(l: LocationRecord, projectId: string, isCreate: boolean) {
  return {
    id: l.id,
    mapId: projectId,
    ownerId: l.ownerId,
    name: clampStr(l.name, FIELD_LIMITS.NAME_MAX) || 'Untitled location',
    categoryId: clampStr(l.categoryId, 80) || DEFAULT_CATEGORIES[0].id,
    color: /^#[0-9a-fA-F]{6}$/.test(l.color) ? l.color.toUpperCase() : '#0F766E',
    lat: Number(l.lat.toFixed(6)),
    lng: Number(l.lng.toFixed(6)),
    coordinateSource: l.coordinateSource || 'manual',
    accuracyMeters:
      l.accuracyMeters !== null && Number.isFinite(l.accuracyMeters)
        ? Math.max(0, Math.min(l.accuracyMeters, 100000))
        : null,
    verifiedAt: l.verifiedAt ? clampStr(l.verifiedAt, 40) : null,
    village: clampStr(l.village, FIELD_LIMITS.ADMIN_FIELD_MAX),
    commune: clampStr(l.commune, FIELD_LIMITS.ADMIN_FIELD_MAX),
    district: clampStr(l.district, FIELD_LIMITS.ADMIN_FIELD_MAX),
    province: clampStr(l.province, FIELD_LIMITS.ADMIN_FIELD_MAX),
    placeDescription: clampStr(l.placeDescription, FIELD_LIMITS.PLACE_MAX),
    status: l.status || 'Unverified',
    notes: clampStr(l.notes, FIELD_LIMITS.NOTES_MAX),
    surveyDate: clampStr(l.surveyDate, 32),
    responsibleStaff: clampStr(l.responsibleStaff, FIELD_LIMITS.STAFF_MAX),
    photos: sanitizePhotoMeta(l.photos || []),
    createdBy: clampStr(l.createdBy, FIELD_LIMITS.STAFF_MAX) || 'Field user',
    updatedBy: clampStr(l.updatedBy, FIELD_LIMITS.STAFF_MAX) || 'Field user',
    deletedAt: l.deletedAt ? clampStr(l.deletedAt, 40) : null,
    deletedWithMapId: l.deletedWithMapId ? clampStr(l.deletedWithMapId, 128) : null,
    version: Math.max(1, Math.round(l.version || 1)),
    ...(isCreate ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  };
}

// ---------- PROJECT LOCAL LAZY CACHE (MEMORY + INDEXEDDB + SMALL LOCALSTORAGE) ----------
function projectCacheKey(projectId: string): string {
  return `fieldatlas_proj_cache_v1_${projectId}`;
}

export interface ProjectLazyCache {
  locations: LocationRecord[];
  extensions: WorkspaceExtensionsState;
  cachedAt: string;
  projectVersion?: number;
}

const memoryProjectCache = new Map<string, ProjectLazyCache>();

export function isProjectCacheFresh(
  cached: ProjectLazyCache | null,
  expectedVersion?: number,
  expectedPinCount?: number,
  maxAgeMs = 120_000,
): boolean {
  if (!cached) return false;
  if (
    expectedVersion !== undefined &&
    cached.projectVersion !== undefined &&
    cached.projectVersion === expectedVersion
  ) {
    if (expectedPinCount === undefined) return true;
    const activeCount = cached.locations.reduce((n, l) => n + (l.deletedAt ? 0 : 1), 0);
    if (activeCount === expectedPinCount) return true;
  }
  const ts = Date.parse(cached.cachedAt);
  return Number.isFinite(ts) && Date.now() - ts <= maxAgeMs;
}

export function loadProjectCache(projectId: string): ProjectLazyCache | null {
  const mem = memoryProjectCache.get(projectId);
  if (mem) return mem;

  try {
    const raw = localStorage.getItem(projectCacheKey(projectId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ProjectLazyCache>;
    if (!Array.isArray(parsed.locations)) return null;
    const entry: ProjectLazyCache = {
      locations: parsed.locations,
      extensions: {
        ...EMPTY_EXTENSIONS,
        ...(parsed.extensions || {}),
      },
      cachedAt: parsed.cachedAt || new Date().toISOString(),
      projectVersion:
        typeof parsed.projectVersion === 'number' ? parsed.projectVersion : undefined,
    };
    memoryProjectCache.set(projectId, entry);
    return entry;
  } catch {
    return null;
  }
}

export async function loadProjectCacheAsync(projectId: string): Promise<ProjectLazyCache | null> {
  const syncHit = loadProjectCache(projectId);
  if (syncHit) return syncHit;

  const idbHit = await idbLoadProjectCache(projectId);
  if (!idbHit || !Array.isArray(idbHit.locations)) return null;
  const entry: ProjectLazyCache = {
    locations: idbHit.locations,
    extensions: {
      ...EMPTY_EXTENSIONS,
      ...(idbHit.extensions || {}),
    },
    cachedAt: idbHit.cachedAt || new Date().toISOString(),
    projectVersion:
      typeof idbHit.projectVersion === 'number' ? idbHit.projectVersion : undefined,
  };
  memoryProjectCache.set(projectId, entry);
  return entry;
}

export function saveProjectCache(
  projectId: string,
  locations: LocationRecord[],
  extensions: WorkspaceExtensionsState,
  projectVersion?: number,
): void {
  const existing = memoryProjectCache.get(projectId);
  const resolvedVersion = projectVersion ?? existing?.projectVersion;
  const cachedAt = new Date().toISOString();
  const compactExtensions: WorkspaceExtensionsState = {
    ...extensions,
    attachments: [], // keep attachments out of cache quota
    history: (extensions.history || []).slice(0, 200),
  };

  const entry: ProjectLazyCache = {
    locations,
    extensions: compactExtensions,
    cachedAt,
    projectVersion: resolvedVersion,
  };
  memoryProjectCache.set(projectId, entry);

  // Persist to IndexedDB asynchronously (handles tens of thousands of pins smoothly)
  void idbSaveProjectCache({
    projectId,
    locations,
    extensions: compactExtensions,
    cachedAt,
    projectVersion: resolvedVersion,
  });

  // Only mirror small projects in localStorage so large projects never hit the 5MB sync limit
  try {
    if (locations.length <= 400) {
      localStorage.setItem(projectCacheKey(projectId), JSON.stringify(entry));
    } else {
      localStorage.removeItem(projectCacheKey(projectId));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function clearProjectCache(projectId: string): void {
  memoryProjectCache.delete(projectId);
  void idbDeleteProjectCache(projectId);
  try {
    localStorage.removeItem(projectCacheKey(projectId));
  } catch {
    // ignore
  }
}

// ---------- ACTIVITY & ADMIN AUDIT LOGGING ----------
export async function logActivityEvent(params: {
  actorUid: string;
  actorEmail: string;
  actorName: string;
  action: ActivityActionType;
  targetType: ActivityLogRecord['targetType'];
  targetId: string;
  targetName: string;
  ownerUid: string;
  details: string;
  isAdminAction?: boolean;
}): Promise<void> {
  const id = generateSafeId('act');
  const path = `activityLogs/${id}`;
  try {
    await setDoc(doc(db, path), {
      id,
      actorUid: clampStr(params.actorUid, 128),
      actorEmail: clampStr(normalizeEmail(params.actorEmail), 160),
      actorName: clampStr(params.actorName, 120) || 'User',
      action: params.action,
      targetType: params.targetType,
      targetId: clampStr(params.targetId, 128),
      targetName: clampStr(params.targetName, 160),
      ownerUid: clampStr(params.ownerUid, 128),
      details: clampStr(params.details, 500),
      isAdminAction: Boolean(params.isAdminAction),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Logging must never crash primary user workflows when offline
  }
}

export async function logAdminAuditEvent(params: {
  adminUid: string;
  adminEmail: string;
  action: string;
  targetType: AdminAuditLogRecord['targetType'];
  targetId: string;
  targetName: string;
  details: string;
}): Promise<void> {
  const id = generateSafeId('aud');
  const path = `adminAuditLogs/${id}`;
  try {
    await setDoc(doc(db, path), {
      id,
      adminUid: clampStr(params.adminUid, 128),
      adminEmail: clampStr(normalizeEmail(params.adminEmail), 160),
      action: clampStr(params.action, 80),
      targetType: params.targetType,
      targetId: clampStr(params.targetId, 128),
      targetName: clampStr(params.targetName, 160),
      details: clampStr(params.details, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

// ---------- USER PROFILE & LOGIN HISTORY ----------
export async function upsertUserProfileOnLogin(fbUser: User): Promise<UserProfileRecord> {
  const uid = fbUser.uid;
  const email = normalizeEmail(fbUser.email);
  const displayName = clampStr(fbUser.displayName || email || 'User', 120);
  const photoURL = clampStr(fbUser.photoURL, 400);
  const nowIso = new Date().toISOString();
  const profileRef = doc(db, `userProfiles/${uid}`);
  const adminRef = doc(db, `admins/${uid}`);

  let isDelegatedAdmin = isSuperAdminEmail(email, fbUser.emailVerified);
  if (!isDelegatedAdmin) {
    try {
      const adminSnap = await getDoc(adminRef);
      isDelegatedAdmin = adminSnap.exists();
    } catch {
      isDelegatedAdmin = false;
    }
  }

  try {
    const snap = await getDoc(profileRef);
    if (!snap.exists()) {
      const role: UserPlatformRole = isDelegatedAdmin ? 'super_admin' : 'user';
      await setDoc(profileRef, {
        uid,
        email,
        displayName,
        photoURL,
        role,
        status: 'active',
        canEdit: true,
        storageBytes: 0,
        projectCount: 0,
        loginCount: 1,
        lastLoginAt: nowIso,
        privacyAcknowledgedAt: nowIso,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      void logActivityEvent({
        actorUid: uid,
        actorEmail: email,
        actorName: displayName,
        action: 'login',
        targetType: 'user',
        targetId: uid,
        targetName: displayName,
        ownerUid: uid,
        details: 'First sign-in and workspace setup',
      });
      return {
        uid,
        email,
        displayName,
        photoURL,
        role,
        status: 'active',
        canEdit: true,
        storageBytes: 0,
        projectCount: 0,
        loginCount: 1,
        lastLoginAt: nowIso,
        privacyAcknowledgedAt: nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    }

    const existing = normalizeUserProfile(uid, snap.data());
    const nextCount = existing.loginCount + 1;
    const nextRole: UserPlatformRole = isDelegatedAdmin ? 'super_admin' : existing.role;

    const updatePayload: Record<string, unknown> = {
      email,
      displayName,
      photoURL,
      loginCount: nextCount,
      lastLoginAt: nowIso,
      updatedAt: serverTimestamp(),
    };
    if (isDelegatedAdmin && existing.role !== 'super_admin') {
      updatePayload.role = 'super_admin';
    }
    await updateDoc(profileRef, updatePayload);

    void logActivityEvent({
      actorUid: uid,
      actorEmail: email,
      actorName: displayName,
      action: 'login',
      targetType: 'user',
      targetId: uid,
      targetName: displayName,
      ownerUid: uid,
      details: `Signed in (login #${nextCount})`,
    });

    return {
      ...existing,
      email,
      displayName,
      photoURL,
      role: nextRole,
      loginCount: nextCount,
      lastLoginAt: nowIso,
      updatedAt: nowIso,
    };
  } catch {
    return {
      uid,
      email,
      displayName,
      photoURL,
      role: isDelegatedAdmin ? 'super_admin' : 'user',
      status: 'active',
      canEdit: true,
      storageBytes: 0,
      projectCount: 0,
      loginCount: 1,
      lastLoginAt: nowIso,
      privacyAcknowledgedAt: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }
}

export async function syncUserProfileMetrics(
  uid: string,
  ownedProjects: ProjectRecord[],
): Promise<void> {
  const activeOwned = ownedProjects.filter((p) => !p.deletedAt);
  const totalBytes = ownedProjects.reduce((acc, p) => acc + Math.max(0, p.storageBytes || 0), 0);
  try {
    await updateDoc(doc(db, `userProfiles/${uid}`), {
      projectCount: activeOwned.length,
      storageBytes: Math.round(totalBytes),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical stats sync
  }
}

// ---------- LEGACY MIGRATION (NON-DESTRUCTIVE, PRESERVES EXISTING MAPS/PINS) ----------
export async function syncLegacyMapsToProjectsIfNeeded(
  uid: string,
  ownerName: string,
  ownerEmail: string,
): Promise<number> {
  const migrationFlagKey = `fieldatlas_legacy_migrated_v1_${uid}`;
  try {
    if (localStorage.getItem(migrationFlagKey) === '1') {
      // Double-check if user already has projects; skip extra reads once done
      return 0;
    }
  } catch {
    // continue
  }

  try {
    const [legacyMapsSnap, existingProjectsSnap] = await Promise.all([
      getDocs(query(collection(db, `users/${uid}/maps`), where('ownerId', '==', uid), limit(100))),
      getDocs(query(collection(db, 'projects'), where('ownerId', '==', uid), limit(100))),
    ]);

    if (legacyMapsSnap.empty) {
      try {
        localStorage.setItem(migrationFlagKey, '1');
      } catch {
        // ignore
      }
      return 0;
    }

    const existingIds = new Set(existingProjectsSnap.docs.map((d) => d.id));
    const missingMaps = legacyMapsSnap.docs.filter((d) => !existingIds.has(d.id));
    if (missingMaps.length === 0) {
      try {
        localStorage.setItem(migrationFlagKey, '1');
      } catch {
        // ignore
      }
      return 0;
    }

    // Load legacy locations, photos, settings, and local extensions
    const [legacyLocsSnap, legacySettingsSnap] = await Promise.all([
      getDocs(query(collection(db, `users/${uid}/locations`), where('ownerId', '==', uid), limit(5000))),
      getDoc(doc(db, `users/${uid}/settings/workspace`)),
    ]);

    const legacyCategories =
      legacySettingsSnap.exists() && Array.isArray(legacySettingsSnap.data().categories)
        ? (legacySettingsSnap.data().categories as CategoryDefinition[])
        : DEFAULT_CATEGORIES;
    const legacyExt = loadWorkspaceExtensions(uid);

    let migratedCount = 0;
    for (const mapDoc of missingMaps) {
      const mData = mapDoc.data();
      const mapId = mapDoc.id;
      const mapLocs = legacyLocsSnap.docs
        .filter((ld) => String(ld.data().mapId || '') === mapId)
        .map((ld) => normalizeLocation(ld.id, mapId, ld.data()));
      const activeLocs = mapLocs.filter((l) => !l.deletedAt);
      const mapLayers = legacyExt.layers.filter((l) => l.mapId === mapId);
      const mapVectors = legacyExt.vectorFeatures.filter((v) => v.mapId === mapId);
      const mapSchemas = legacyExt.formSchemas.filter((s) => s.mapId === mapId);
      const mapHistory = legacyExt.history.filter((h) => h.mapId === mapId).slice(0, 200);
      const locIdSet = new Set(mapLocs.map((l) => l.id));
      const vecIdSet = new Set(mapVectors.map((v) => v.id));

      const featureLayerMap: Record<string, string> = {};
      Object.entries(legacyExt.featureLayerMap).forEach(([fid, lid]) => {
        if (locIdSet.has(fid)) featureLayerMap[fid] = lid;
      });
      const featureCustomFields: WorkspaceExtensionsState['featureCustomFields'] = {};
      Object.entries(legacyExt.featureCustomFields).forEach(([fid, cf]) => {
        if (locIdSet.has(fid) || vecIdSet.has(fid)) featureCustomFields[fid] = cf;
      });
      const featureIcons: WorkspaceExtensionsState['featureIcons'] = {};
      Object.entries(legacyExt.featureIcons || {}).forEach(([fid, ic]) => {
        if (locIdSet.has(fid)) featureIcons[fid] = ic;
      });

      const storageBytes = estimateLocationsStorageBytes(activeLocs);
      const project: ProjectRecord = {
        id: mapId,
        ownerId: uid,
        ownerName: clampStr(ownerName, 120) || 'Owner',
        ownerEmail: normalizeEmail(ownerEmail),
        name: String(mData.name || 'Untitled map'),
        description: String(mData.description || ''),
        projectTeam: String(mData.projectTeam || 'General'),
        defaultCategoryId: String(mData.defaultCategoryId || legacyCategories[0]?.id || 'general'),
        visibility: 'private',
        linkRole: 'viewer',
        memberEmails: [],
        editorEmails: [],
        viewerEmails: [],
        categories: sanitizeCategories(legacyCategories),
        pinCount: activeLocs.length,
        layerCount: mapLayers.length,
        storageBytes,
        deletedAt: mData.deletedAt ? String(mData.deletedAt) : null,
        version: Number(mData.version) || 1,
        createdAt: isoFromFs(mData.createdAt),
        updatedAt: isoFromFs(mData.updatedAt),
      };

      await setDoc(doc(db, `projects/${mapId}`), projectToFirestore(project, true));

      for (let i = 0; i < mapLocs.length; i += 200) {
        const batch = writeBatch(db);
        mapLocs.slice(i, i + 200).forEach((loc) => {
          batch.set(
            doc(db, `projects/${mapId}/locations/${loc.id}`),
            locationToFirestore(loc, mapId, true),
          );
        });
        await batch.commit();
      }

      if (
        mapLayers.length > 0 ||
        mapVectors.length > 0 ||
        mapSchemas.length > 0 ||
        Object.keys(featureLayerMap).length > 0
      ) {
        await setDoc(doc(db, `projects/${mapId}/extensions/workspace`), {
          projectId: mapId,
          layers: mapLayers.slice(0, 200),
          featureLayerMap,
          featureCustomFields,
          featureIcons,
          formSchemas: mapSchemas.slice(0, 100),
          formTemplates: (legacyExt.formTemplates || []).slice(0, 50),
          vectorFeatures: mapVectors.slice(0, 500),
          history: mapHistory,
          updatedAt: serverTimestamp(),
        });
      }

      migratedCount += 1;
    }

    try {
      localStorage.setItem(migrationFlagKey, '1');
    } catch {
      // ignore
    }
    return migratedCount;
  } catch {
    return 0;
  }
}

// ---------- DASHBOARD PROJECT LISTING (FAST METADATA ONLY) ----------
const authorizedProjectLoads = new Map<string, Promise<ProjectRecord[]>>();

async function fetchAuthorizedProjects(
  uid: string,
  userEmail: string | null | undefined,
): Promise<ProjectRecord[]> {
  const byId = new Map<string, ProjectRecord>();
  const path = 'projects';
  try {
    const ownedSnap = await getDocs(
      query(collection(db, path), where('ownerId', '==', uid), limit(100)),
    );
    ownedSnap.docs.forEach((d) => byId.set(d.id, normalizeProject(d.id, d.data())));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }

  const normalized = normalizeEmail(userEmail);
  if (normalized) {
    try {
      const sharedSnap = await getDocs(
        query(collection(db, path), where('memberEmails', 'array-contains', normalized), limit(100)),
      );
      sharedSnap.docs.forEach((d) => {
        if (!byId.has(d.id)) {
          byId.set(d.id, normalizeProject(d.id, d.data()));
        }
      });
    } catch {
      // Ignore if email lookup fails; owned projects still work
    }
  }

  return Array.from(byId.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function loadAuthorizedProjects(
  uid: string,
  userEmail: string | null | undefined,
): Promise<ProjectRecord[]> {
  const requestKey = `${uid}:${normalizeEmail(userEmail)}`;
  const activeLoad = authorizedProjectLoads.get(requestKey);
  if (activeLoad) return activeLoad;

  const load = fetchAuthorizedProjects(uid, userEmail).finally(() => {
    authorizedProjectLoads.delete(requestKey);
  });
  authorizedProjectLoads.set(requestKey, load);
  return load;
}

export async function fetchSingleProject(projectId: string): Promise<ProjectRecord | null> {
  const path = `projects/${projectId}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (!snap.exists()) return null;
    return normalizeProject(snap.id, snap.data());
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'permission-denied') {
      throw new Error('You do not have permission to access this project.');
    }
    handleFirestoreError(err, OperationType.GET, path);
  }
}

// ---------- LAZY-LOADED PROJECT DATA ----------
export async function loadProjectDataLazy(
  projectId: string,
  projectVersion?: number,
): Promise<{
  locations: LocationRecord[];
  extensions: WorkspaceExtensionsState;
  extensionsReadFailed?: boolean;
}> {
  const locsPath = `projects/${projectId}/locations`;
  const extPath = `projects/${projectId}/extensions/workspace`;

  let locations: LocationRecord[] = [];
  let extensions: WorkspaceExtensionsState = { ...EMPTY_EXTENSIONS };
  let extensionsReadFailed = false;

  try {
    let extReadError: unknown = null;
    const [locsSnap, extSnap] = await Promise.all([
      getDocs(query(collection(db, locsPath), limit(10000))),
      getDoc(doc(db, extPath)).catch((err) => {
        extReadError = err;
        return null;
      }),
    ]);

    locations = locsSnap.docs.map((d) => normalizeLocation(d.id, projectId, d.data()));
    let remoteExtensions: WorkspaceExtensionsState | null = null;
    if (extReadError) {
      extensionsReadFailed = true;
      console.error(`[FieldAtlas] Failed to read extensions for ${projectId}:`, extReadError);
    } else if (extSnap && extSnap.exists()) {
      const ed = extSnap.data() as Record<string, unknown>;
      const chunkCount =
        typeof ed.chunkCount === 'number' && Number.isInteger(ed.chunkCount) && ed.chunkCount > 0
          ? Math.min(ed.chunkCount, FIRESTORE_EXTENSIONS_LIMITS.MAX_CHUNKS)
          : 0;
      if (chunkCount > 0) {
        const chunkSnaps = await Promise.all(
          Array.from({ length: chunkCount }, (_, idx) =>
            getDoc(doc(db, `projects/${projectId}/extensions/chunk_${idx}`)).catch((err) => {
              extReadError = err;
              return null;
            }),
          ),
        );
        const chunkStrings: string[] = [];
        let missingChunk = false;
        for (let idx = 0; idx < chunkCount; idx += 1) {
          const cs = chunkSnaps[idx];
          const dataStr = cs && cs.exists() ? cs.data().data : null;
          if (typeof dataStr !== 'string') {
            missingChunk = true;
            break;
          }
          chunkStrings.push(dataStr);
        }
        if (extReadError || missingChunk) {
          extensionsReadFailed = true;
          console.error(`[FieldAtlas] Failed to read extension chunks for ${projectId}`, extReadError);
        } else {
          try {
            remoteExtensions = mergeExtensionsChunks(ed, chunkStrings);
            lastKnownChunkCount.set(projectId, chunkCount);
            lastChunkStringsByProject.set(projectId, chunkStrings);
          } catch (parseErr) {
            extensionsReadFailed = true;
            console.error(`[FieldAtlas] Failed to parse extension chunks for ${projectId}:`, parseErr);
          }
        }
      } else {
        remoteExtensions = mergeExtensionsChunks(ed, []);
        lastKnownChunkCount.set(projectId, 0);
        lastChunkStringsByProject.set(projectId, []);
      }
    } else {
      remoteExtensions = { ...EMPTY_EXTENSIONS };
      lastKnownChunkCount.set(projectId, 0);
      lastChunkStringsByProject.set(projectId, []);
    }

    const cached = extensionsReadFailed ? await loadProjectCacheAsync(projectId) : null;
    const resolved = resolveLoadedExtensions({
      remoteExtensions,
      remoteReadFailed: extensionsReadFailed,
      cachedExtensions: cached?.extensions ?? null,
      emptyExtensions: EMPTY_EXTENSIONS,
    });
    extensions = resolved.extensions;

    if (resolved.shouldWriteCache) {
      saveProjectCache(projectId, locations, extensions, projectVersion);
    }
  } catch (err) {
    const cached = await loadProjectCacheAsync(projectId);
    if (cached) {
      return {
        locations: cached.locations,
        extensions: cached.extensions,
        extensionsReadFailed: true,
      };
    }
    handleFirestoreError(err, OperationType.LIST, locsPath);
  }

  return { locations, extensions, extensionsReadFailed };
}

export async function createProjectRecord(params: {
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  name: string;
  description: string;
  projectTeam: string;
  defaultCategoryId?: string;
  categories?: CategoryDefinition[];
}): Promise<ProjectRecord> {
  const now = new Date().toISOString();
  const id = generateSafeId('prj');
  const cats = sanitizeCategories(params.categories || DEFAULT_CATEGORIES);
  const project: ProjectRecord = {
    id,
    ownerId: params.ownerId,
    ownerName: clampStr(params.ownerName, 120) || 'Owner',
    ownerEmail: normalizeEmail(params.ownerEmail),
    name: clampStr(params.name, FIELD_LIMITS.NAME_MAX) || 'Untitled project',
    description: clampStr(params.description, FIELD_LIMITS.DESCRIPTION_MAX),
    projectTeam: clampStr(params.projectTeam, FIELD_LIMITS.ADMIN_FIELD_MAX) || 'General',
    defaultCategoryId: params.defaultCategoryId || cats[0].id,
    visibility: 'private',
    linkRole: 'viewer',
    memberEmails: [],
    editorEmails: [],
    viewerEmails: [],
    categories: cats,
    pinCount: 0,
    layerCount: 0,
    storageBytes: 0,
    deletedAt: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  const path = `projects/${id}`;
  try {
    await setDoc(doc(db, path), projectToFirestore(project, true));
    void logActivityEvent({
      actorUid: params.ownerId,
      actorEmail: params.ownerEmail,
      actorName: params.ownerName,
      action: 'project_created',
      targetType: 'project',
      targetId: id,
      targetName: project.name,
      ownerUid: params.ownerId,
      details: `Created private project "${project.name}"`,
    });
    return project;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateProjectMetadata(
  project: ProjectRecord,
  patch: Partial<
    Pick<
      ProjectRecord,
      | 'name'
      | 'description'
      | 'projectTeam'
      | 'defaultCategoryId'
      | 'categories'
      | 'pinCount'
      | 'layerCount'
      | 'storageBytes'
    >
  >,
  actor: { uid: string; email: string; name: string },
  logUpdate = true,
): Promise<ProjectRecord> {
  const updated: ProjectRecord = {
    ...project,
    ...patch,
    version: (project.version || 1) + 1,
    updatedAt: new Date().toISOString(),
  };
  const path = `projects/${project.id}`;
  try {
    const ref = doc(db, path);
    const snap = await getDoc(ref);
    await setDoc(ref, {
      ...projectToFirestore(updated, !snap.exists()),
      ...(snap.exists() ? { createdAt: snap.data().createdAt } : {}),
    });
    if (logUpdate) {
      void logActivityEvent({
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorName: actor.name,
        action: 'project_updated',
        targetType: 'project',
        targetId: project.id,
        targetName: updated.name,
        ownerUid: project.ownerId,
        details: `Updated project settings for "${updated.name}"`,
      });
    }
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateProjectStatsOnly(
  project: ProjectRecord,
  pinCount: number,
  layerCount: number,
  storageBytes: number,
): Promise<void> {
  if (
    project.pinCount === pinCount &&
    project.layerCount === layerCount &&
    project.storageBytes === storageBytes
  ) {
    return;
  }
  const path = `projects/${project.id}`;
  try {
    await updateDoc(doc(db, path), {
      pinCount: Math.max(0, Math.round(pinCount)),
      layerCount: Math.max(0, Math.round(layerCount)),
      storageBytes: Math.max(0, Math.round(storageBytes)),
      version: (project.version || 1) + 1,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Non-critical stat sync when offline
  }
}

export async function updateProjectSharing(params: {
  project: ProjectRecord;
  visibility: ProjectVisibility;
  linkRole: ShareAccessRole;
  members: ProjectMemberDisplay[];
  actor: { uid: string; email: string; name: string };
  actionSummary?: string;
}): Promise<ProjectRecord> {
  const { memberEmails, editorEmails, viewerEmails } = normalizeCollaborators(
    params.members,
    params.project.ownerEmail,
  );
  const updated: ProjectRecord = {
    ...params.project,
    visibility: params.visibility,
    linkRole: params.linkRole,
    memberEmails,
    editorEmails,
    viewerEmails,
    version: (params.project.version || 1) + 1,
    updatedAt: new Date().toISOString(),
  };

  const path = `projects/${params.project.id}`;
  try {
    await updateDoc(doc(db, path), {
      visibility: updated.visibility,
      linkRole: updated.linkRole,
      memberEmails: updated.memberEmails,
      editorEmails: updated.editorEmails,
      viewerEmails: updated.viewerEmails,
      version: updated.version,
      updatedAt: serverTimestamp(),
    });
    void logActivityEvent({
      actorUid: params.actor.uid,
      actorEmail: params.actor.email,
      actorName: params.actor.name,
      action:
        updated.visibility === 'private' && updated.memberEmails.length === 0
          ? 'access_revoked'
          : 'project_shared',
      targetType: 'project',
      targetId: updated.id,
      targetName: updated.name,
      ownerUid: updated.ownerId,
      details:
        params.actionSummary ||
        `Updated sharing (${updated.visibility}, ${updated.memberEmails.length} invited)`,
    });
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function duplicateProjectRecord(
  source: ProjectRecord,
  actor: { uid: string; email: string; name: string },
  newName?: string,
): Promise<ProjectRecord> {
  const data = await loadProjectDataLazy(source.id);
  const activeLocs = data.locations.filter((l) => !l.deletedAt);
  const newProjectId = generateSafeId('prj');
  const now = new Date().toISOString();

  const layerIdMap = new Map<string, string>();
  data.extensions.layers.forEach((l) => layerIdMap.set(l.id, generateSafeId(l.isGroup ? 'grp' : 'lyr')));

  const clonedLayers = data.extensions.layers.map((l) => ({
    ...l,
    id: layerIdMap.get(l.id) || l.id,
    mapId: newProjectId,
    parentId: l.parentId ? layerIdMap.get(l.parentId) || null : null,
    createdAt: now,
    updatedAt: now,
  }));

  const featureLayerMap: Record<string, string> = {};
  const featureCustomFields: WorkspaceExtensionsState['featureCustomFields'] = {};
  const featureIcons: WorkspaceExtensionsState['featureIcons'] = {};

  const clonedLocs: LocationRecord[] = activeLocs.map((loc) => {
    const newLocId = generateSafeId('loc');
    const oldLid = data.extensions.featureLayerMap[loc.id];
    if (oldLid && layerIdMap.has(oldLid)) {
      featureLayerMap[newLocId] = layerIdMap.get(oldLid)!;
    }
    if (data.extensions.featureCustomFields[loc.id]) {
      featureCustomFields[newLocId] = { ...data.extensions.featureCustomFields[loc.id] };
    }
    if (data.extensions.featureIcons?.[loc.id]) {
      featureIcons[newLocId] = data.extensions.featureIcons[loc.id];
    }
    return {
      ...loc,
      id: newLocId,
      mapId: newProjectId,
      ownerId: actor.uid,
      photos: [],
      createdBy: actor.name,
      updatedBy: actor.name,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };
  });

  const clonedVectors = data.extensions.vectorFeatures.map((v) => ({
    ...v,
    id: generateSafeId('vec'),
    mapId: newProjectId,
    layerId: v.layerId ? layerIdMap.get(v.layerId) || null : null,
    createdBy: actor.name,
    updatedBy: actor.name,
    createdAt: now,
    updatedAt: now,
  }));

  const clonedSchemas = data.extensions.formSchemas.map((s) => ({
    ...s,
    id: generateSafeId('sch'),
    mapId: newProjectId,
    layerId: s.layerId ? layerIdMap.get(s.layerId) || null : null,
    updatedAt: now,
  }));

  const duplicated: ProjectRecord = {
    ...source,
    id: newProjectId,
    ownerId: actor.uid,
    ownerName: clampStr(actor.name, 120) || 'Owner',
    ownerEmail: normalizeEmail(actor.email),
    name: clampStr(newName || `${source.name} (copy)`, FIELD_LIMITS.NAME_MAX),
    visibility: 'private',
    linkRole: 'viewer',
    memberEmails: [],
    editorEmails: [],
    viewerEmails: [],
    pinCount: clonedLocs.length,
    layerCount: clonedLayers.length,
    storageBytes: estimateLocationsStorageBytes(clonedLocs),
    deletedAt: null,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  await setDoc(doc(db, `projects/${newProjectId}`), projectToFirestore(duplicated, true));

  for (let i = 0; i < clonedLocs.length; i += 200) {
    const batch = writeBatch(db);
    clonedLocs.slice(i, i + 200).forEach((loc) => {
      batch.set(
        doc(db, `projects/${newProjectId}/locations/${loc.id}`),
        locationToFirestore(loc, newProjectId, true),
      );
    });
    await batch.commit();
  }

  await projectSaveExtensions(newProjectId, {
    layers: clonedLayers,
    featureLayerMap,
    featureCustomFields,
    featureIcons,
    formSchemas: clonedSchemas,
    formTemplates: data.extensions.formTemplates,
    vectorFeatures: clonedVectors,
    history: [],
    attachments: [],
  });

  void logActivityEvent({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.name,
    action: 'project_duplicated',
    targetType: 'project',
    targetId: newProjectId,
    targetName: duplicated.name,
    ownerUid: actor.uid,
    details: `Duplicated "${source.name}" (${clonedLocs.length} pins)`,
  });

  return duplicated;
}

// ---------- PROJECT TRASH, RECOVERY BACKUP SNAPSHOTS & DELETE ----------
export async function createProjectBackupSnapshot(params: {
  project: ProjectRecord;
  reason: ProjectBackupSnapshot['reason'];
  actor: { uid: string; email: string };
  prefetchedLocations?: LocationRecord[];
  prefetchedExtensions?: WorkspaceExtensionsState;
}): Promise<ProjectBackupSnapshot | null> {
  const { project, reason, actor } = params;
  let loaded: { locations: LocationRecord[]; extensions: WorkspaceExtensionsState };

  if (params.prefetchedLocations && params.prefetchedExtensions) {
    loaded = { locations: params.prefetchedLocations, extensions: params.prefetchedExtensions };
  } else {
    try {
      const parentSnap = await getDoc(doc(db, `projects/${project.id}`));
      if (!parentSnap.exists()) {
        return null;
      }
      loaded = await loadProjectDataLazy(project.id);
    } catch (err) {
      if (reason === 'before_delete') {
        console.warn(`[FieldAtlas] Skipping pre-delete backup snapshot for ${project.id}:`, err);
        return null;
      }
      throw err;
    }
  }

  const compactPayload = {
    project,
    locations: loaded.locations.map((l) => ({ ...l, photos: l.photos })),
    extensions: {
      layers: loaded.extensions.layers,
      featureLayerMap: loaded.extensions.featureLayerMap,
      featureCustomFields: loaded.extensions.featureCustomFields,
      featureIcons: loaded.extensions.featureIcons,
      formSchemas: loaded.extensions.formSchemas,
      formTemplates: loaded.extensions.formTemplates,
      vectorFeatures: loaded.extensions.vectorFeatures,
    },
  };

  let payloadJson = JSON.stringify(compactPayload);
  if (payloadJson.length > 680000) {
    // Trim custom field verbosity / keep essential recovery payload within Firestore doc bounds
    const trimmedLocs = loaded.locations.slice(0, 1500);
    payloadJson = JSON.stringify({
      ...compactPayload,
      locations: trimmedLocs,
      truncated: loaded.locations.length > trimmedLocs.length,
    }).slice(0, 680000);
  }

  const backupId = generateSafeId('bkp');
  const now = new Date().toISOString();
  const snapDoc: ProjectBackupSnapshot = {
    id: backupId,
    projectId: project.id,
    projectName: clampStr(project.name, FIELD_LIMITS.NAME_MAX),
    ownerId: project.ownerId,
    ownerEmail: normalizeEmail(project.ownerEmail),
    reason,
    pinCount: loaded.locations.filter((l) => !l.deletedAt).length,
    storageBytes: project.storageBytes,
    payloadJson,
    createdByUid: actor.uid,
    createdByEmail: normalizeEmail(actor.email),
    createdAt: now,
  };

  try {
    await setDoc(doc(db, `projectBackups/${backupId}`), {
      ...snapDoc,
      createdAt: serverTimestamp(),
    });
    void logActivityEvent({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorName: actor.email,
      action: 'backup_created',
      targetType: 'backup',
      targetId: backupId,
      targetName: project.name,
      ownerUid: project.ownerId,
      details: `Saved ${reason.replace('_', ' ')} snapshot (${snapDoc.pinCount} pins)`,
    });
    return snapDoc;
  } catch {
    return null;
  }
}

export async function trashOrRestoreProject(
  project: ProjectRecord,
  deletedAt: string | null,
  actor: { uid: string; email: string; name: string },
  isAdminAction = false,
): Promise<ProjectRecord> {
  const path = `projects/${project.id}`;
  let exists = true;
  try {
    const snap = await getDoc(doc(db, path));
    exists = snap.exists();
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }

  if (!exists) {
    clearProjectCache(project.id);
    const missingErr = new Error('PROJECT_NOT_FOUND');
    missingErr.name = 'ProjectNotFoundError';
    throw missingErr;
  }

  if (deletedAt) {
    // Auto-create recoverable backup snapshot before trashing (best-effort so trash is never blocked)
    try {
      await createProjectBackupSnapshot({
        project,
        reason: 'before_delete',
        actor: { uid: actor.uid, email: actor.email },
      });
    } catch (err) {
      console.warn(`[FieldAtlas] Pre-trash backup snapshot skipped for ${project.id}:`, err);
    }
  }

  const updated: ProjectRecord = {
    ...project,
    deletedAt,
    version: (project.version || 1) + 1,
    updatedAt: new Date().toISOString(),
  };

  try {
    await updateDoc(doc(db, path), {
      deletedAt,
      version: updated.version,
      updatedAt: serverTimestamp(),
    });

    void logActivityEvent({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorName: actor.name,
      action: deletedAt
        ? 'project_deleted'
        : isAdminAction
          ? 'admin_project_restored'
          : 'project_restored',
      targetType: 'project',
      targetId: project.id,
      targetName: project.name,
      ownerUid: project.ownerId,
      details: deletedAt
        ? `Moved "${project.name}" to Trash`
        : `Restored "${project.name}" from Trash`,
      isAdminAction,
    });

    if (isAdminAction) {
      await logAdminAuditEvent({
        adminUid: actor.uid,
        adminEmail: actor.email,
        action: deletedAt ? 'admin_project_trashed' : 'admin_project_restored',
        targetType: 'project',
        targetId: project.id,
        targetName: project.name,
        details: deletedAt
          ? `Admin moved project "${project.name}" to Trash`
          : `Admin restored project "${project.name}" from Trash`,
      });
    }
    return updated;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function deleteProjectPermanently(
  project: ProjectRecord,
  actor: { uid: string; email: string; name: string },
): Promise<void> {
  const projectPath = `projects/${project.id}`;
  try {
    const snap = await getDoc(doc(db, projectPath));
    if (!snap.exists()) {
      clearProjectCache(project.id);
      return;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, projectPath);
  }

  // Always take a best-effort recovery backup snapshot before permanent delete
  try {
    await createProjectBackupSnapshot({
      project,
      reason: 'before_delete',
      actor: { uid: actor.uid, email: actor.email },
    });
  } catch (err) {
    console.warn(`[FieldAtlas] Pre-delete backup snapshot skipped for ${project.id}:`, err);
  }

  try {
    const [locsSnap, photosSnap] = await Promise.all([
      getDocs(query(collection(db, `${projectPath}/locations`), limit(5000))),
      getDocs(query(collection(db, `${projectPath}/photos`), limit(2000))),
    ]);
    const refs = [
      ...locsSnap.docs.map((d) => d.ref),
      ...photosSnap.docs.map((d) => d.ref),
    ];
    for (let i = 0; i < refs.length; i += 300) {
      const batch = writeBatch(db);
      refs.slice(i, i + 300).forEach((r) => batch.delete(r));
      await batch.commit();
    }
    await deleteProjectExtensions(project.id);
    await deleteDoc(doc(db, projectPath));
    clearProjectCache(project.id);

    void logActivityEvent({
      actorUid: actor.uid,
      actorEmail: actor.email,
      actorName: actor.name,
      action: 'project_purged',
      targetType: 'project',
      targetId: project.id,
      targetName: project.name,
      ownerUid: project.ownerId,
      details: `Permanently deleted "${project.name}" (backup snapshot preserved)`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, projectPath);
  }
}

// ---------- PROJECT SUBCOLLECTION CRUD (LAZY TARGETED WRITES) ----------
export async function projectUpsertLocation(
  projectId: string,
  loc: LocationRecord,
  isCreate: boolean,
): Promise<number> {
  const path = `projects/${projectId}/locations/${loc.id}`;
  try {
    if (isCreate) {
      await setDoc(doc(db, path), locationToFirestore({ ...loc, version: 1 }, projectId, true));
      return 1;
    }
    const ref = doc(db, path);
    let nextVersion = (loc.version || 1) + 1;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const remote = snap.data();
        const remoteVer = Number(remote.version) || 1;
        nextVersion = Math.max(remoteVer + 1, (loc.version || 1) + 1);
        tx.set(ref, {
          ...locationToFirestore({ ...loc, version: nextVersion }, projectId, false),
          id: remote.id ?? loc.id,
          ownerId: remote.ownerId ?? loc.ownerId,
          mapId: remote.mapId ?? projectId,
          createdBy: remote.createdBy ?? (clampStr(loc.createdBy, FIELD_LIMITS.STAFF_MAX) || 'Field user'),
          createdAt: remote.createdAt,
        });
      } else {
        nextVersion = 1;
        tx.set(ref, locationToFirestore({ ...loc, version: 1 }, projectId, true));
      }
    });
    return nextVersion;
  } catch (err) {
    handleFirestoreError(err, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function projectBatchCreateLocations(
  projectId: string,
  locations: LocationRecord[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  try {
    await commitBatchesWithTimeout({
      items: locations,
      onProgress,
      commitChunk: async (chunk) => {
        const batch = writeBatch(db);
        chunk.forEach((loc) => {
          batch.set(
            doc(db, `projects/${projectId}/locations/${loc.id}`),
            locationToFirestore({ ...loc, version: 1 }, projectId, true),
          );
        });
        await batch.commit();
      },
    });
  } catch (err) {
    if (err instanceof BatchCommitPartialError) {
      if (!err.timedOut) {
        console.error(
          `[FieldAtlas] Batch create failed on projects/${projectId}/locations (${err.committedCount} committed, ${err.remainingItems.length} remaining):`,
          err.cause ?? err,
        );
      }
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `projects/${projectId}/locations`);
  }
}

export async function projectDeleteLocationPermanently(
  projectId: string,
  loc: LocationRecord,
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, `projects/${projectId}/locations/${loc.id}`));
  loc.photos.forEach((p) => {
    if (!p.bundledUrl) {
      batch.delete(doc(db, `projects/${projectId}/photos/${p.id}`));
    }
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `projects/${projectId}/locations/${loc.id}`);
  }
}

export async function projectClearAllLocations(
  projectId: string,
  onProgress?: (done: number, total: number, detail: string) => void,
): Promise<void> {
  const locsPath = `projects/${projectId}/locations`;
  const photosPath = `projects/${projectId}/photos`;
  try {
    onProgress?.(0, 1, 'Finding project pins…');
    const [locsSnap, photosSnap] = await Promise.all([
      getDocs(query(collection(db, locsPath), limit(5000))),
      getDocs(query(collection(db, photosPath), limit(2000))),
    ]);
    const refs = [...locsSnap.docs.map((d) => d.ref), ...photosSnap.docs.map((d) => d.ref)];
    const total = refs.length;
    if (total === 0) {
      onProgress?.(1, 1, 'Project pins cleared');
      return;
    }
    const chunkSize = 200;
    for (let i = 0; i < total; i += chunkSize) {
      const slice = refs.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      slice.forEach((r) => batch.delete(r));
      await batch.commit();
      onProgress?.(Math.min(i + slice.length, total), total, 'Removing project pins…');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, locsPath);
  }
}

const lastKnownChunkCount = new Map<string, number>();
const lastChunkStringsByProject = new Map<string, string[]>();

async function deleteProjectExtensions(projectId: string): Promise<void> {
  const wsRef = doc(db, `projects/${projectId}/extensions/workspace`);
  let chunkCount = lastKnownChunkCount.get(projectId) ?? 0;
  try {
    const snap = await getDoc(wsRef);
    if (snap.exists()) {
      const c = snap.data().chunkCount;
      if (typeof c === 'number' && Number.isInteger(c) && c > chunkCount) {
        chunkCount = Math.min(c, FIRESTORE_EXTENSIONS_LIMITS.MAX_CHUNKS);
      }
    }
  } catch {
    // Best-effort lookup
  }
  await Promise.all(
    Array.from({ length: chunkCount }, (_, idx) =>
      deleteDoc(doc(db, `projects/${projectId}/extensions/chunk_${idx}`)).catch(() => {}),
    ),
  );
  await deleteDoc(wsRef).catch(() => {});
  lastKnownChunkCount.delete(projectId);
  lastChunkStringsByProject.delete(projectId);
}

export async function cleanupOrphanedEmptyProject(projectId: string): Promise<void> {
  try {
    await deleteProjectExtensions(projectId);
    await deleteDoc(doc(db, `projects/${projectId}`));
    clearProjectCache(projectId);
  } catch {
    // Best-effort cleanup so a failed import does not leave an empty duplicate project behind
  }
}

export async function projectSaveExtensions(
  projectId: string,
  ext: WorkspaceExtensionsState,
): Promise<{ byteSize: number; trimmedHistoryCount: number }> {
  const path = `projects/${projectId}/extensions/workspace`;
  const built = buildChunkedExtensionsPayload(projectId, ext);
  if (built.exceedsLimit) {
    const mb = (built.byteSize / (1024 * 1024)).toFixed(2);
    const maxMb = (
      (FIRESTORE_EXTENSIONS_LIMITS.MAX_CHUNKS * FIRESTORE_EXTENSIONS_LIMITS.CHUNK_MAX_UTF8_BYTES) /
      (1024 * 1024)
    ).toFixed(0);
    throw new Error(
      `Layers and field data (${mb} MB) exceed the ${maxMb} MB cloud sync limit. Export a JSON backup first, then remove large custom icons or unused custom fields.`,
    );
  }

  const prevChunkCount = lastKnownChunkCount.get(projectId) ?? 0;
  const prevChunks = lastChunkStringsByProject.get(projectId) ?? [];

  try {
    // Write overflow chunks FIRST (only changed slices) so workspace.chunkCount never dangles.
    if (built.chunks.length > 0) {
      const changedChunks = built.chunks.filter((c) => prevChunks[c.index] !== c.data);
      for (let i = 0; i < changedChunks.length; i += 5) {
        await withTimeout(
          Promise.all(
            changedChunks.slice(i, i + 5).map((chunk) =>
              setDoc(doc(db, `projects/${projectId}/extensions/${chunk.id}`), {
                projectId: chunk.projectId,
                index: chunk.index,
                data: chunk.data,
                updatedAt: serverTimestamp(),
              }),
            ),
          ),
          25_000,
          'Cloud save timed out while saving layer data.',
        );
      }
    }

    await withTimeout(
      setDoc(doc(db, path), {
        ...built.workspacePayload,
        updatedAt: serverTimestamp(),
      }),
      25_000,
      'Cloud save timed out while saving layer metadata.',
    );

    // Clean up any stale trailing chunks from an earlier larger save (best effort).
    if (prevChunkCount > built.chunks.length) {
      const deletes: Promise<void>[] = [];
      for (let idx = built.chunks.length; idx < prevChunkCount; idx += 1) {
        deletes.push(
          deleteDoc(doc(db, `projects/${projectId}/extensions/chunk_${idx}`)).catch(() => {}),
        );
      }
      void Promise.all(deletes);
    }

    lastKnownChunkCount.set(projectId, built.chunks.length);
    lastChunkStringsByProject.set(
      projectId,
      built.chunks.map((c) => c.data),
    );

    return {
      byteSize: built.byteSize,
      trimmedHistoryCount: built.trimmedHistoryCount,
    };
  } catch (err) {
    console.error(`[FieldAtlas] Failed to save extensions for ${projectId} (${built.byteSize} bytes, ${built.chunks.length} chunks):`, err);
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---------- PROJECT PHOTO BLOBS ----------
export async function projectSavePhotoBlob(
  projectId: string,
  uid: string,
  photo: PhotoBlobRecord,
): Promise<void> {
  await idbSavePhoto(photo);
  const path = `projects/${projectId}/photos/${photo.id}`;
  try {
    await setDoc(doc(db, path), {
      id: photo.id,
      ownerId: uid,
      mapId: projectId,
      locationId: photo.locationId,
      dataUrl: photo.dataUrl,
      contentType: photo.contentType,
      sizeBytes: photo.sizeBytes,
      caption: clampStr(photo.caption, FIELD_LIMITS.CAPTION_MAX),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function projectGetPhotoBlob(
  projectId: string,
  photoId: string,
  bundledUrl?: string,
): Promise<string | null> {
  if (bundledUrl) return bundledUrl;
  const cached = await idbGetPhoto(photoId);
  if (cached?.dataUrl) return cached.dataUrl;
  const path = `projects/${projectId}/photos/${photoId}`;
  try {
    const snap = await getDoc(doc(db, path));
    if (snap.exists()) {
      const d = snap.data();
      const blob: PhotoBlobRecord = {
        id: snap.id,
        ownerId: String(d.ownerId || ''),
        mapId: projectId,
        locationId: String(d.locationId || ''),
        dataUrl: String(d.dataUrl || ''),
        contentType: String(d.contentType || 'image/jpeg'),
        sizeBytes: Number(d.sizeBytes) || 0,
        caption: String(d.caption || ''),
        createdAt: isoFromFs(d.createdAt),
      };
      await idbSavePhoto(blob);
      return blob.dataUrl;
    }
  } catch {
    // ignore
  }
  return null;
}

export async function projectDeletePhotoBlob(
  projectId: string,
  photoId: string,
): Promise<void> {
  await idbDeletePhoto(photoId);
  const path = `projects/${projectId}/photos/${photoId}`;
  try {
    await deleteDoc(doc(db, path));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function projectLoadAllPhotoBlobs(
  projectId: string,
  locations: LocationRecord[],
): Promise<PhotoBlobRecord[]> {
  const results = new Map<string, PhotoBlobRecord>();
  const localAll = await idbGetAllPhotos();
  localAll.forEach((p) => {
    if (p.mapId === projectId) results.set(p.id, p);
  });

  const path = `projects/${projectId}/photos`;
  try {
    const snap = await getDocs(query(collection(db, path), limit(500)));
    snap.docs.forEach((d) => {
      const data = d.data();
      results.set(d.id, {
        id: d.id,
        ownerId: String(data.ownerId || ''),
        mapId: projectId,
        locationId: String(data.locationId || ''),
        dataUrl: String(data.dataUrl || ''),
        contentType: String(data.contentType || 'image/jpeg'),
        sizeBytes: Number(data.sizeBytes) || 0,
        caption: String(data.caption || ''),
        createdAt: isoFromFs(data.createdAt),
      });
    });
  } catch {
    // ignore
  }

  const activePhotoIds = new Set<string>();
  locations.forEach((loc) => loc.photos.forEach((pm) => activePhotoIds.add(pm.id)));
  return Array.from(results.values()).filter((p) => activePhotoIds.has(p.id));
}

// ---------- SUPER ADMINISTRATOR PLATFORM APIS ----------
export async function adminLoadAllUsers(): Promise<UserProfileRecord[]> {
  const path = 'userProfiles';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(250)),
    );
    return snap.docs.map((d) => normalizeUserProfile(d.id, d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminLoadAllProjects(): Promise<ProjectRecord[]> {
  const path = 'projects';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('updatedAt', 'desc'), limit(250)),
    );
    return snap.docs.map((d) => normalizeProject(d.id, d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminLoadActivityLogs(): Promise<ActivityLogRecord[]> {
  const path = 'activityLogs';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(300)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actorUid: String(data.actorUid || ''),
        actorEmail: String(data.actorEmail || ''),
        actorName: String(data.actorName || ''),
        action: (data.action as ActivityActionType) || 'login',
        targetType: (data.targetType as ActivityLogRecord['targetType']) || 'system',
        targetId: String(data.targetId || ''),
        targetName: String(data.targetName || ''),
        ownerUid: String(data.ownerUid || ''),
        details: String(data.details || ''),
        isAdminAction: Boolean(data.isAdminAction),
        createdAt: isoFromFs(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminLoadAdminAuditLogs(): Promise<AdminAuditLogRecord[]> {
  const path = 'adminAuditLogs';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(300)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        adminUid: String(data.adminUid || ''),
        adminEmail: String(data.adminEmail || ''),
        action: String(data.action || ''),
        targetType: (data.targetType as AdminAuditLogRecord['targetType']) || 'system',
        targetId: String(data.targetId || ''),
        targetName: String(data.targetName || ''),
        details: String(data.details || ''),
        createdAt: isoFromFs(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminLoadAllBackups(): Promise<ProjectBackupSnapshot[]> {
  const path = 'projectBackups';
  try {
    const snap = await getDocs(
      query(collection(db, path), orderBy('createdAt', 'desc'), limit(150)),
    );
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        projectId: String(data.projectId || ''),
        projectName: String(data.projectName || 'Backup'),
        ownerId: String(data.ownerId || ''),
        ownerEmail: String(data.ownerEmail || ''),
        reason: (data.reason as ProjectBackupSnapshot['reason']) || 'manual',
        pinCount: Number(data.pinCount) || 0,
        storageBytes: Number(data.storageBytes) || 0,
        payloadJson: String(data.payloadJson || '{}'),
        createdByUid: String(data.createdByUid || ''),
        createdByEmail: String(data.createdByEmail || ''),
        createdAt: isoFromFs(data.createdAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminUpdateUserProfile(
  targetUser: UserProfileRecord,
  patch: {
    status?: UserAccountStatus;
    canEdit?: boolean;
    role?: UserPlatformRole;
  },
  adminActor: { uid: string; email: string; name: string },
): Promise<UserProfileRecord> {
  const path = `userProfiles/${targetUser.uid}`;
  const nextStatus = patch.status ?? targetUser.status;
  const nextCanEdit = patch.canEdit ?? targetUser.canEdit;
  const nextRole = patch.role ?? targetUser.role;

  try {
    await updateDoc(doc(db, path), {
      status: nextStatus,
      canEdit: nextCanEdit,
      role: nextRole,
      updatedAt: serverTimestamp(),
    });

    if (patch.role !== undefined && !isSuperAdminEmail(targetUser.email, true)) {
      const adminRef = doc(db, `admins/${targetUser.uid}`);
      if (nextRole === 'super_admin') {
        await setDoc(adminRef, {
          uid: targetUser.uid,
          email: normalizeEmail(targetUser.email),
          grantedByUid: adminActor.uid,
          createdAt: serverTimestamp(),
        });
      } else {
        await deleteDoc(adminRef).catch(() => {});
      }
    }

    const detailParts: string[] = [];
    if (patch.status !== undefined && patch.status !== targetUser.status) {
      detailParts.push(`status -> ${nextStatus}`);
    }
    if (patch.canEdit !== undefined && patch.canEdit !== targetUser.canEdit) {
      detailParts.push(`canEdit -> ${nextCanEdit}`);
    }
    if (patch.role !== undefined && patch.role !== targetUser.role) {
      detailParts.push(`role -> ${nextRole}`);
    }
    const details = `Updated user ${targetUser.email} (${detailParts.join(', ') || 'checked'})`;

    await Promise.all([
      logActivityEvent({
        actorUid: adminActor.uid,
        actorEmail: adminActor.email,
        actorName: adminActor.name,
        action: 'admin_user_updated',
        targetType: 'user',
        targetId: targetUser.uid,
        targetName: targetUser.email,
        ownerUid: targetUser.uid,
        details,
        isAdminAction: true,
      }),
      logAdminAuditEvent({
        adminUid: adminActor.uid,
        adminEmail: adminActor.email,
        action: 'user_permissions_updated',
        targetType: 'user',
        targetId: targetUser.uid,
        targetName: targetUser.email,
        details,
      }),
    ]);

    return {
      ...targetUser,
      status: nextStatus,
      canEdit: nextCanEdit,
      role: nextRole,
      updatedAt: new Date().toISOString(),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function restoreProjectFromBackupSnapshot(
  backup: ProjectBackupSnapshot,
  actor: { uid: string; email: string; name: string },
  isAdminAction = false,
): Promise<ProjectRecord> {
  const parsed = JSON.parse(backup.payloadJson) as {
    project: ProjectRecord;
    locations: LocationRecord[];
    extensions?: Partial<WorkspaceExtensionsState>;
  };

  if (!parsed?.project) {
    throw new Error('Backup snapshot payload is invalid or incomplete.');
  }

  const restoredId = parsed.project.id || backup.projectId || generateSafeId('prj');
  const now = new Date().toISOString();
  const restoredProject: ProjectRecord = {
    ...parsed.project,
    id: restoredId,
    deletedAt: null,
    version: (parsed.project.version || 1) + 1,
    updatedAt: now,
  };

  const locs = Array.isArray(parsed.locations)
    ? parsed.locations.map((l) => ({
        ...l,
        mapId: restoredId,
        deletedAt: null,
        deletedWithMapId: null,
      }))
    : [];

  await setDoc(doc(db, `projects/${restoredId}`), projectToFirestore(restoredProject, true));

  for (let i = 0; i < locs.length; i += 200) {
    const batch = writeBatch(db);
    locs.slice(i, i + 200).forEach((loc) => {
      batch.set(
        doc(db, `projects/${restoredId}/locations/${loc.id}`),
        locationToFirestore(loc, restoredId, true),
      );
    });
    await batch.commit();
  }

  if (parsed.extensions) {
    await projectSaveExtensions(restoredId, {
      ...EMPTY_EXTENSIONS,
      ...parsed.extensions,
    });
  }

  await logActivityEvent({
    actorUid: actor.uid,
    actorEmail: actor.email,
    actorName: actor.name,
    action: isAdminAction ? 'admin_backup_restored' : 'backup_restored',
    targetType: 'backup',
    targetId: backup.id,
    targetName: restoredProject.name,
    ownerUid: restoredProject.ownerId,
    details: `Restored "${restoredProject.name}" from backup snapshot (${locs.length} pins)`,
    isAdminAction,
  });

  if (isAdminAction) {
    await logAdminAuditEvent({
      adminUid: actor.uid,
      adminEmail: actor.email,
      action: 'admin_backup_restored',
      targetType: 'backup',
      targetId: backup.id,
      targetName: restoredProject.name,
      details: `Admin restored project "${restoredProject.name}" (${locs.length} pins) from snapshot ${backup.id}`,
    });
  }

  return restoredProject;
}
