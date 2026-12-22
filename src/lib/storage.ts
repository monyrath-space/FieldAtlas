import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CategoryDefinition,
  DEFAULT_CATEGORIES,
  FIELD_LIMITS,
  LocationPhotoMeta,
  LocationRecord,
  MapRecord,
  PhotoBlobRecord,
  WorkspaceSettings,
} from '../types/atlas';
import { db, handleFirestoreError, OperationType } from './firebase';
import { idbClearAllPhotos, idbDeletePhoto, idbGetAllPhotos, idbGetPhoto, idbSavePhoto } from './photoCache';
import { deleteAllOwnedSharedMaps } from './sharing';

const LOCAL_MAPS_KEY = 'fieldatlas_local_maps_v1';
const LOCAL_LOCS_KEY = 'fieldatlas_local_locations_v1';
const LOCAL_SETTINGS_KEY = 'fieldatlas_local_settings_v1';
const LOCAL_SEEDED_KEY = 'fieldatlas_local_seeded_v1';

export class ConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConflictError';
  }
}

export function generateSafeId(prefix = ''): string {
  const random =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 16)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  return prefix ? `${prefix}-${random}` : random;
}

function isoFromFirestore(val: unknown): string {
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
  return photos.slice(0, FIELD_LIMITS.MAX_PHOTOS_PER_LOCATION).map((p) => ({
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

function mapDocToFirestore(m: MapRecord, isCreate: boolean) {
  return {
    id: m.id,
    ownerId: m.ownerId,
    name: clampStr(m.name, FIELD_LIMITS.NAME_MAX) || 'Untitled map',
    description: clampStr(m.description, FIELD_LIMITS.DESCRIPTION_MAX),
    projectTeam: clampStr(m.projectTeam, FIELD_LIMITS.ADMIN_FIELD_MAX),
    defaultCategoryId: clampStr(m.defaultCategoryId, 80) || 'water_points',
    deletedAt: m.deletedAt ?? null,
    version: Math.max(1, Math.round(m.version || 1)),
    ...(isCreate ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  };
}

function locDocToFirestore(l: LocationRecord, isCreate: boolean) {
  return {
    id: l.id,
    mapId: l.mapId,
    ownerId: l.ownerId,
    name: clampStr(l.name, FIELD_LIMITS.NAME_MAX) || 'Untitled location',
    categoryId: clampStr(l.categoryId, 80) || 'water_points',
    color: /^#[0-9a-fA-F]{6}$/.test(l.color) ? l.color.toUpperCase() : '#2563EB',
    lat: Number(l.lat.toFixed(6)),
    lng: Number(l.lng.toFixed(6)),
    coordinateSource: l.coordinateSource,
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
    status: l.status,
    notes: clampStr(l.notes, FIELD_LIMITS.NOTES_MAX),
    surveyDate: clampStr(l.surveyDate, 32),
    responsibleStaff: clampStr(l.responsibleStaff, FIELD_LIMITS.STAFF_MAX),
    photos: sanitizePhotoMeta(l.photos),
    createdBy: clampStr(l.createdBy, FIELD_LIMITS.STAFF_MAX) || 'Field user',
    updatedBy: clampStr(l.updatedBy, FIELD_LIMITS.STAFF_MAX) || 'Field user',
    deletedAt: l.deletedAt ?? null,
    deletedWithMapId: l.deletedWithMapId ?? null,
    version: Math.max(1, Math.round(l.version || 1)),
    ...(isCreate ? { createdAt: serverTimestamp() } : {}),
    updatedAt: serverTimestamp(),
  };
}

// ---------- LOCAL PREVIEW STORAGE ----------
export function loadLocalWorkspace(): {
  maps: MapRecord[];
  locations: LocationRecord[];
  settings: WorkspaceSettings;
} {
  const createBlank = () => {
    const now = new Date().toISOString();
    const blankMap: MapRecord = {
      id: 'map-default',
      ownerId: 'local-preview',
      name: 'Untitled map',
      description: '',
      projectTeam: 'General',
      defaultCategoryId: DEFAULT_CATEGORIES[0].id,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      version: 1,
    };
    const settings: WorkspaceSettings = {
      categories: DEFAULT_CATEGORIES,
      lastBackupAt: null,
      driveFolderNote: '',
      updatedAt: now,
    };
    return { maps: [blankMap], locations: [] as LocationRecord[], settings };
  };

  try {
    const seeded = localStorage.getItem(LOCAL_SEEDED_KEY);
    if (!seeded) {
      const blank = createBlank();
      localStorage.setItem(LOCAL_MAPS_KEY, JSON.stringify(blank.maps));
      localStorage.setItem(LOCAL_LOCS_KEY, JSON.stringify(blank.locations));
      localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(blank.settings));
      localStorage.setItem(LOCAL_SEEDED_KEY, '1');
      return blank;
    }

    const maps = JSON.parse(localStorage.getItem(LOCAL_MAPS_KEY) || '[]') as MapRecord[];
    const locations = JSON.parse(localStorage.getItem(LOCAL_LOCS_KEY) || '[]') as LocationRecord[];
    const rawSettings = JSON.parse(localStorage.getItem(LOCAL_SETTINGS_KEY) || 'null') as WorkspaceSettings | null;
    const settings: WorkspaceSettings = rawSettings && Array.isArray(rawSettings.categories) && rawSettings.categories.length > 0
      ? rawSettings
      : {
          categories: DEFAULT_CATEGORIES,
          lastBackupAt: null,
          driveFolderNote: '',
          updatedAt: new Date().toISOString(),
        };
    return { maps, locations, settings };
  } catch {
    return createBlank();
  }
}

export function saveLocalWorkspace(
  maps: MapRecord[],
  locations: LocationRecord[],
  settings: WorkspaceSettings,
): void {
  localStorage.setItem(LOCAL_MAPS_KEY, JSON.stringify(maps));
  localStorage.setItem(LOCAL_LOCS_KEY, JSON.stringify(locations));
  localStorage.setItem(LOCAL_SETTINGS_KEY, JSON.stringify(settings));
}

// ---------- FIRESTORE CLOUD STORAGE ----------
export async function loadCloudWorkspace(uid: string): Promise<{
  maps: MapRecord[];
  locations: LocationRecord[];
  settings: WorkspaceSettings;
}> {
  const mapsPath = `users/${uid}/maps`;
  const locsPath = `users/${uid}/locations`;
  const settingsPath = `users/${uid}/settings/workspace`;

  let maps: MapRecord[] = [];
  let locations: LocationRecord[] = [];
  let settings: WorkspaceSettings = {
    categories: DEFAULT_CATEGORIES,
    lastBackupAt: null,
    driveFolderNote: '',
    updatedAt: new Date().toISOString(),
  };

  try {
    const mapsSnap = await getDocs(
      query(collection(db, mapsPath), where('ownerId', '==', uid), limit(100)),
    );
    maps = mapsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId || uid),
        name: String(data.name || 'Untitled map'),
        description: String(data.description || ''),
        projectTeam: String(data.projectTeam || 'Community Surveys'),
        defaultCategoryId: String(data.defaultCategoryId || 'water_points'),
        createdAt: isoFromFirestore(data.createdAt),
        updatedAt: isoFromFirestore(data.updatedAt),
        deletedAt: data.deletedAt ? String(data.deletedAt) : null,
        version: Number(data.version) || 1,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, mapsPath);
  }

  try {
    const locsSnap = await getDocs(
      query(collection(db, locsPath), where('ownerId', '==', uid), limit(5000)),
    );
    locations = locsSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        mapId: String(data.mapId || ''),
        ownerId: String(data.ownerId || uid),
        name: String(data.name || 'Untitled location'),
        categoryId: String(data.categoryId || 'water_points'),
        color: String(data.color || '#2563EB'),
        lat: Number(data.lat) || 0,
        lng: Number(data.lng) || 0,
        coordinateSource: data.coordinateSource || 'manual',
        accuracyMeters: typeof data.accuracyMeters === 'number' ? data.accuracyMeters : null,
        verifiedAt: data.verifiedAt ? String(data.verifiedAt) : null,
        village: String(data.village || ''),
        commune: String(data.commune || ''),
        district: String(data.district || ''),
        province: String(data.province || ''),
        placeDescription: String(data.placeDescription || ''),
        status: data.status || 'Unverified',
        notes: String(data.notes || ''),
        surveyDate: String(data.surveyDate || ''),
        responsibleStaff: String(data.responsibleStaff || ''),
        photos: Array.isArray(data.photos) ? (data.photos as LocationPhotoMeta[]) : [],
        createdAt: isoFromFirestore(data.createdAt),
        updatedAt: isoFromFirestore(data.updatedAt),
        createdBy: String(data.createdBy || ''),
        updatedBy: String(data.updatedBy || ''),
        deletedAt: data.deletedAt ? String(data.deletedAt) : null,
        deletedWithMapId: data.deletedWithMapId ? String(data.deletedWithMapId) : null,
        version: Number(data.version) || 1,
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, locsPath);
  }

  try {
    const settingsSnap = await getDoc(doc(db, settingsPath));
    if (settingsSnap.exists()) {
      const data = settingsSnap.data();
      settings = {
        categories:
          Array.isArray(data.categories) && data.categories.length > 0
            ? (data.categories as CategoryDefinition[])
            : DEFAULT_CATEGORIES,
        lastBackupAt: data.lastBackupAt ? String(data.lastBackupAt) : null,
        driveFolderNote: String(data.driveFolderNote || ''),
        updatedAt: isoFromFirestore(data.updatedAt),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, settingsPath);
  }

  return { maps, locations, settings };
}

export async function cloudCreateMap(uid: string, map: MapRecord): Promise<void> {
  const path = `users/${uid}/maps/${map.id}`;
  try {
    await setDoc(doc(db, path), mapDocToFirestore(map, true));
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateMap(uid: string, map: MapRecord): Promise<void> {
  const path = `users/${uid}/maps/${map.id}`;
  try {
    const ref = doc(db, path);
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const remoteVer = Number(snap.data().version) || 1;
        if (remoteVer > map.version) {
          throw new ConflictError('This map was updated on another device. Reload to see the latest version.');
        }
      }
      const next = { ...map, version: (map.version || 1) + 1 };
      tx.set(ref, {
        ...mapDocToFirestore(next, !snap.exists()),
        ...(snap.exists() ? { createdAt: snap.data().createdAt } : {}),
      });
    });
  } catch (err) {
    if (err instanceof ConflictError) throw err;
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudUpsertLocation(
  uid: string,
  loc: LocationRecord,
  isCreate: boolean,
): Promise<number> {
  const path = `users/${uid}/locations/${loc.id}`;
  try {
    if (isCreate) {
      await setDoc(doc(db, path), locDocToFirestore({ ...loc, version: 1 }, true));
      return 1;
    }
    const ref = doc(db, path);
    let nextVersion = (loc.version || 1) + 1;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (snap.exists()) {
        const remoteVer = Number(snap.data().version) || 1;
        if (remoteVer > (loc.version || 1)) {
          throw new ConflictError(
            `"${loc.name}" was edited elsewhere (version ${remoteVer}). Refresh before overwriting.`,
          );
        }
        nextVersion = remoteVer + 1;
        const remote = snap.data();
        tx.set(ref, {
          ...locDocToFirestore({ ...loc, version: nextVersion }, false),
          id: remote.id ?? loc.id,
          ownerId: remote.ownerId ?? loc.ownerId,
          mapId: remote.mapId ?? loc.mapId,
          createdBy: remote.createdBy ?? (clampStr(loc.createdBy, FIELD_LIMITS.STAFF_MAX) || 'Field user'),
          createdAt: remote.createdAt,
        });
      } else {
        nextVersion = 1;
        tx.set(ref, locDocToFirestore({ ...loc, version: 1 }, true));
      }
    });
    return nextVersion;
  } catch (err) {
    if (err instanceof ConflictError) throw err;
    handleFirestoreError(err, isCreate ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function cloudBatchCreateLocations(
  uid: string,
  locations: LocationRecord[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const chunkSize = 150;
  const total = locations.length;
  for (let i = 0; i < total; i += chunkSize) {
    const chunk = locations.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    chunk.forEach((loc) => {
      const ref = doc(db, `users/${uid}/locations/${loc.id}`);
      batch.set(ref, locDocToFirestore({ ...loc, version: 1 }, true));
    });
    try {
      await batch.commit();
      onProgress?.(Math.min(i + chunk.length, total), total);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `users/${uid}/locations`);
    }
  }
}

export async function cloudTrashOrRestoreMap(
  uid: string,
  map: MapRecord,
  affectedLocations: LocationRecord[],
): Promise<void> {
  const chunkSize = 390;
  try {
    const firstBatch = writeBatch(db);
    firstBatch.update(doc(db, `users/${uid}/maps/${map.id}`), {
      deletedAt: map.deletedAt,
      version: (map.version || 1) + 1,
      updatedAt: serverTimestamp(),
    });
    affectedLocations.slice(0, chunkSize).forEach((loc) => {
      firstBatch.update(doc(db, `users/${uid}/locations/${loc.id}`), {
        deletedAt: loc.deletedAt,
        deletedWithMapId: loc.deletedWithMapId,
        version: (loc.version || 1) + 1,
        updatedAt: serverTimestamp(),
      });
    });
    await firstBatch.commit();

    for (let i = chunkSize; i < affectedLocations.length; i += chunkSize) {
      const batch = writeBatch(db);
      affectedLocations.slice(i, i + chunkSize).forEach((loc) => {
        batch.update(doc(db, `users/${uid}/locations/${loc.id}`), {
          deletedAt: loc.deletedAt,
          deletedWithMapId: loc.deletedWithMapId,
          version: (loc.version || 1) + 1,
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/maps/${map.id}`);
  }
}

export async function cloudDeleteLocationPermanently(
  uid: string,
  loc: LocationRecord,
): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, `users/${uid}/locations/${loc.id}`));
  loc.photos.forEach((p) => {
    if (!p.bundledUrl) {
      batch.delete(doc(db, `users/${uid}/photos/${p.id}`));
    }
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/locations/${loc.id}`);
  }
}

export async function cloudDeleteMapPermanently(
  uid: string,
  mapId: string,
  mapLocations: LocationRecord[],
): Promise<void> {
  const deleteRefs: Array<ReturnType<typeof doc>> = [doc(db, `users/${uid}/maps/${mapId}`)];
  mapLocations.forEach((loc) => {
    deleteRefs.push(doc(db, `users/${uid}/locations/${loc.id}`));
    loc.photos.forEach((p) => {
      if (!p.bundledUrl) {
        deleteRefs.push(doc(db, `users/${uid}/photos/${p.id}`));
      }
    });
  });
  const chunkSize = 400;
  try {
    for (let i = 0; i < deleteRefs.length; i += chunkSize) {
      const batch = writeBatch(db);
      deleteRefs.slice(i, i + chunkSize).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/maps/${mapId}`);
  }
}

export async function cloudEmptyTrash(
  uid: string,
  trashedMaps: MapRecord[],
  trashedLocations: LocationRecord[],
  onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const seen = new Set<string>();
  const deleteRefs: Array<ReturnType<typeof doc>> = [];
  const pushRef = (path: string) => {
    if (seen.has(path)) return;
    seen.add(path);
    deleteRefs.push(doc(db, path));
  };
  trashedMaps.forEach((m) => pushRef(`users/${uid}/maps/${m.id}`));
  trashedLocations.forEach((loc) => {
    pushRef(`users/${uid}/locations/${loc.id}`);
    loc.photos.forEach((p) => {
      if (!p.bundledUrl) {
        pushRef(`users/${uid}/photos/${p.id}`);
      }
    });
  });
  const chunkSize = 200;
  const total = deleteRefs.length;
  if (total === 0) {
    onProgress?.(0, 0);
    return;
  }
  try {
    for (let i = 0; i < total; i += chunkSize) {
      const batch = writeBatch(db);
      const slice = deleteRefs.slice(i, i + chunkSize);
      slice.forEach((ref) => batch.delete(ref));
      await batch.commit();
      onProgress?.(Math.min(i + slice.length, total), total);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}/locations`);
  }
}

export async function cloudClearAllLocations(
  uid: string,
  onProgress?: (done: number, total: number, detail: string) => void,
): Promise<void> {
  await idbClearAllPhotos();
  const locsPath = `users/${uid}/locations`;
  const photosPath = `users/${uid}/photos`;
  try {
    onProgress?.(0, 1, 'Finding pin locations…');
    const [locsSnap, photosSnap] = await Promise.all([
      getDocs(query(collection(db, locsPath), where('ownerId', '==', uid))),
      getDocs(query(collection(db, photosPath), where('ownerId', '==', uid))),
    ]);
    const refs = [...locsSnap.docs.map((d) => d.ref), ...photosSnap.docs.map((d) => d.ref)];
    const total = refs.length;
    if (total === 0) {
      onProgress?.(1, 1, 'All pin locations cleared');
      return;
    }
    const chunkSize = 200;
    for (let i = 0; i < total; i += chunkSize) {
      const slice = refs.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      slice.forEach((ref) => batch.delete(ref));
      await batch.commit();
      onProgress?.(Math.min(i + slice.length, total), total, 'Removing pin locations…');
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, locsPath);
  }
}

export async function cloudResetWorkspaceFresh(
  uid: string,
  freshMap: MapRecord,
  freshSettings: WorkspaceSettings,
  onProgress?: (done: number, total: number, detail: string) => void,
): Promise<void> {
  await idbClearAllPhotos();
  const mapsPath = `users/${uid}/maps`;
  const locsPath = `users/${uid}/locations`;
  const photosPath = `users/${uid}/photos`;
  try {
    onProgress?.(0, 1, 'Scanning workspace data…');
    await deleteAllOwnedSharedMaps(uid);
    const [locsSnap, photosSnap, mapsSnap] = await Promise.all([
      getDocs(query(collection(db, locsPath), where('ownerId', '==', uid))),
      getDocs(query(collection(db, photosPath), where('ownerId', '==', uid))),
      getDocs(query(collection(db, mapsPath), where('ownerId', '==', uid))),
    ]);
    const refs = [
      ...locsSnap.docs.map((d) => d.ref),
      ...photosSnap.docs.map((d) => d.ref),
      ...mapsSnap.docs.map((d) => d.ref),
    ];
    const total = Math.max(1, refs.length + 1);
    const chunkSize = 200;
    let done = 0;
    for (let i = 0; i < refs.length; i += chunkSize) {
      const slice = refs.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      slice.forEach((ref) => batch.delete(ref));
      await batch.commit();
      done += slice.length;
      onProgress?.(done, total, 'Clearing old maps & pins…');
    }
    onProgress?.(done, total, 'Creating fresh empty workspace…');
    await Promise.all([
      cloudCreateMap(uid, freshMap),
      cloudSaveSettings(uid, freshSettings),
    ]);
    onProgress?.(total, total, 'Workspace reset complete');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, mapsPath);
  }
}

export function clearLocalWorkspaceStorage(): void {
  try {
    localStorage.removeItem(LOCAL_MAPS_KEY);
    localStorage.removeItem(LOCAL_LOCS_KEY);
    localStorage.removeItem(LOCAL_SETTINGS_KEY);
    localStorage.removeItem(LOCAL_SEEDED_KEY);
  } catch {
    // ignore
  }
}

export async function cloudSaveSettings(
  uid: string,
  settings: WorkspaceSettings,
): Promise<void> {
  const path = `users/${uid}/settings/workspace`;
  try {
    await setDoc(doc(db, path), {
      ownerId: uid,
      categories: settings.categories.slice(0, FIELD_LIMITS.MAX_CATEGORIES),
      lastBackupAt: settings.lastBackupAt ?? null,
      driveFolderNote: clampStr(settings.driveFolderNote, 240),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

// ---------- PHOTO BLOBS (CLOUD + INDEXEDDB CACHE) ----------
export async function savePhotoBlob(
  mode: 'local' | 'cloud',
  uid: string,
  photo: PhotoBlobRecord,
): Promise<void> {
  await idbSavePhoto(photo);
  if (mode === 'cloud') {
    const path = `users/${uid}/photos/${photo.id}`;
    try {
      await setDoc(doc(db, path), {
        id: photo.id,
        ownerId: uid,
        mapId: photo.mapId,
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
}

export async function getPhotoBlob(
  mode: 'local' | 'cloud',
  uid: string,
  photoId: string,
  bundledUrl?: string,
): Promise<string | null> {
  if (bundledUrl) return bundledUrl;
  const cached = await idbGetPhoto(photoId);
  if (cached?.dataUrl) return cached.dataUrl;
  if (mode === 'cloud') {
    const path = `users/${uid}/photos/${photoId}`;
    try {
      const snap = await getDoc(doc(db, path));
      if (snap.exists()) {
        const d = snap.data();
        const blob: PhotoBlobRecord = {
          id: snap.id,
          ownerId: uid,
          mapId: String(d.mapId || ''),
          locationId: String(d.locationId || ''),
          dataUrl: String(d.dataUrl || ''),
          contentType: String(d.contentType || 'image/jpeg'),
          sizeBytes: Number(d.sizeBytes) || 0,
          caption: String(d.caption || ''),
          createdAt: isoFromFirestore(d.createdAt),
        };
        await idbSavePhoto(blob);
        return blob.dataUrl;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  }
  return null;
}

export async function deletePhotoBlob(
  mode: 'local' | 'cloud',
  uid: string,
  photoId: string,
): Promise<void> {
  await idbDeletePhoto(photoId);
  if (mode === 'cloud') {
    const path = `users/${uid}/photos/${photoId}`;
    try {
      await deleteDoc(doc(db, path));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }
}

export async function loadAllPhotoBlobs(
  mode: 'local' | 'cloud',
  uid: string,
  locations: LocationRecord[],
): Promise<PhotoBlobRecord[]> {
  const results = new Map<string, PhotoBlobRecord>();
  const localAll = await idbGetAllPhotos();
  localAll.forEach((p) => {
    if (p.ownerId === uid || mode === 'local') {
      results.set(p.id, p);
    }
  });

  if (mode === 'cloud') {
    const path = `users/${uid}/photos`;
    try {
      const snap = await getDocs(
        query(collection(db, path), where('ownerId', '==', uid), limit(500)),
      );
      snap.docs.forEach((d) => {
        const data = d.data();
        results.set(d.id, {
          id: d.id,
          ownerId: uid,
          mapId: String(data.mapId || ''),
          locationId: String(data.locationId || ''),
          dataUrl: String(data.dataUrl || ''),
          contentType: String(data.contentType || 'image/jpeg'),
          sizeBytes: Number(data.sizeBytes) || 0,
          caption: String(data.caption || ''),
          createdAt: isoFromFirestore(data.createdAt),
        });
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  }

  // Filter out stale orphan blobs not referenced by current active locations
  const activePhotoIds = new Map<string, { locId: string; mapId: string; caption: string; createdAt: string }>();
  locations.forEach((loc) => {
    loc.photos.forEach((pm) => {
      activePhotoIds.set(pm.id, {
        locId: loc.id,
        mapId: loc.mapId,
        caption: pm.caption,
        createdAt: pm.capturedAt,
      });
    });
  });

  return Array.from(results.values()).filter((p) => activePhotoIds.has(p.id));
}
