import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  CategoryDefinition,
  CustomFieldValues,
  FIELD_LIMITS,
  LocationRecord,
  MapRecord,
} from '../types/atlas';
import { db, handleFirestoreError, OperationType } from './firebase';

export type SharedMapVisibility = 'restricted' | 'anyone_signed_in';

export interface SharedMapSummary {
  id: string;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  sourceMapId: string;
  mapName: string;
  description: string;
  visibility: SharedMapVisibility;
  viewerEmails: string[];
  categories: CategoryDefinition[];
  pinCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface SharedMapBundle {
  share: SharedMapSummary;
  locations: LocationRecord[];
  customFieldsById: Record<string, CustomFieldValues>;
}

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

function clampStr(v: string | undefined | null, max: number): string {
  return (v ?? '').trim().slice(0, max);
}

function sanitizeCustomFields(raw?: CustomFieldValues): Record<string, string | number | boolean> | undefined {
  if (!raw) return undefined;
  const out: Record<string, string | number | boolean> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 40) break;
    if (v === null || v === undefined || v === '') continue;
    const safeKey = k.trim().slice(0, 60);
    if (!safeKey) continue;
    if (typeof v === 'boolean' || (typeof v === 'number' && Number.isFinite(v))) {
      out[safeKey] = v;
    } else if (Array.isArray(v)) {
      out[safeKey] = v.join(', ').slice(0, 400);
    } else {
      out[safeKey] = String(v).slice(0, 400);
    }
    count += 1;
  }
  return count > 0 ? out : undefined;
}

function normalizeShareDoc(id: string, data: Record<string, unknown>): SharedMapSummary {
  return {
    id,
    ownerId: String(data.ownerId || ''),
    ownerName: String(data.ownerName || 'Owner'),
    ownerEmail: String(data.ownerEmail || ''),
    sourceMapId: String(data.sourceMapId || ''),
    mapName: String(data.mapName || 'Shared map'),
    description: String(data.description || ''),
    visibility: data.visibility === 'anyone_signed_in' ? 'anyone_signed_in' : 'restricted',
    viewerEmails: Array.isArray(data.viewerEmails)
      ? data.viewerEmails.map((e) => String(e).toLowerCase())
      : [],
    categories: Array.isArray(data.categories) ? (data.categories as CategoryDefinition[]) : [],
    pinCount: Number(data.pinCount) || 0,
    createdAt: isoFromFs(data.createdAt),
    updatedAt: isoFromFs(data.updatedAt),
  };
}

export function buildShareUrl(shareId: string): string {
  if (typeof window === 'undefined') return `?share=${shareId}`;
  const url = new URL(window.location.href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('share', shareId);
  return url.toString();
}

export function makeShareId(mapId: string): string {
  const safeMap = mapId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'map';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `sh-${safeMap}-${rand}`.slice(0, 120);
}

/** Find existing share configuration for one of the signed-in owner's maps */
export async function getOwnedShareForMap(
  ownerId: string,
  sourceMapId: string,
): Promise<SharedMapSummary | null> {
  const path = 'sharedMaps';
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', ownerId),
      limit(50),
    );
    const snap = await getDocs(q);
    const match = snap.docs.find((d) => String(d.data().sourceMapId || '') === sourceMapId);
    if (!match) return null;
    return normalizeShareDoc(match.id, match.data());
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

/** List all maps explicitly shared with the signed-in user's verified email */
export async function listMapsSharedWithMe(userEmail: string): Promise<SharedMapSummary[]> {
  const normalized = userEmail.trim().toLowerCase();
  if (!normalized) return [];
  const path = 'sharedMaps';
  try {
    const q = query(
      collection(db, path),
      where('viewerEmails', 'array-contains', normalized),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => normalizeShareDoc(d.id, d.data()));
  } catch {
    return [];
  }
}

/** Publish or refresh a read-only shared snapshot of a map and its active pins */
export async function publishOrUpdateSharedMap(params: {
  existingShareId: string | null;
  ownerId: string;
  ownerName: string;
  ownerEmail: string;
  map: MapRecord;
  locations: LocationRecord[];
  categories: CategoryDefinition[];
  featureCustomFields: Record<string, CustomFieldValues>;
  visibility: SharedMapVisibility;
  viewerEmails: string[];
}): Promise<SharedMapSummary> {
  const {
    existingShareId,
    ownerId,
    ownerName,
    ownerEmail,
    map,
    locations,
    categories,
    featureCustomFields,
    visibility,
    viewerEmails,
  } = params;

  const shareId = existingShareId || makeShareId(map.id);
  const sharePath = `sharedMaps/${shareId}`;
  const cleanEmails = Array.from(
    new Set(
      viewerEmails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@') && e.length <= 160),
    ),
  ).slice(0, 50);

  const activePins = locations.filter((l) => !l.deletedAt);
  const safeCategories = categories.slice(0, FIELD_LIMITS.MAX_CATEGORIES).map((c) => ({
    id: clampStr(c.id, 80) || 'default',
    name: clampStr(c.name, 80) || 'Point',
    color: /^#[0-9a-fA-F]{6}$/.test(c.color) ? c.color.toUpperCase() : '#0F766E',
    icon: c.icon || 'map-pin',
    ...(c.description ? { description: clampStr(c.description, 200) } : {}),
  }));

  try {
    const shareRef = doc(db, sharePath);
    const isCreate = !existingShareId;
    const existingCreatedAt = !isCreate ? (await getDoc(shareRef)).data()?.createdAt : null;

    await setDoc(shareRef, {
      id: shareId,
      ownerId,
      ownerName: clampStr(ownerName, 120) || 'Owner',
      ownerEmail: clampStr(ownerEmail, 160),
      sourceMapId: map.id,
      mapName: clampStr(map.name, FIELD_LIMITS.NAME_MAX) || 'Shared map',
      description: clampStr(map.description, FIELD_LIMITS.DESCRIPTION_MAX),
      visibility,
      viewerEmails: cleanEmails,
      categories: safeCategories,
      pinCount: activePins.length,
      createdAt: existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Remove pins that are no longer in the active map snapshot
    const pinsCol = collection(db, `${sharePath}/pins`);
    const activeIds = new Set(activePins.map((p) => p.id));
    if (!isCreate) {
      const oldPinsSnap = await getDocs(query(pinsCol, limit(2000)));
      const staleIds = oldPinsSnap.docs.filter((d) => !activeIds.has(d.id)).map((d) => d.id);
      for (let i = 0; i < staleIds.length; i += 380) {
        const delBatch = writeBatch(db);
        staleIds.slice(i, i + 380).forEach((pid) => {
          delBatch.delete(doc(db, `${sharePath}/pins/${pid}`));
        });
        await delBatch.commit();
      }
    }

    // Write current active pins in batches <= 380
    for (let i = 0; i < activePins.length; i += 380) {
      const batch = writeBatch(db);
      activePins.slice(i, i + 380).forEach((loc) => {
        const cf = sanitizeCustomFields(featureCustomFields[loc.id]);
        batch.set(doc(db, `${sharePath}/pins/${loc.id}`), {
          id: loc.id,
          name: clampStr(loc.name, FIELD_LIMITS.NAME_MAX) || 'Untitled location',
          categoryId: clampStr(loc.categoryId, 80) || 'point',
          color: /^#[0-9a-fA-F]{6}$/.test(loc.color) ? loc.color.toUpperCase() : '#0F766E',
          lat: Number(loc.lat.toFixed(6)),
          lng: Number(loc.lng.toFixed(6)),
          status: loc.status,
          notes: clampStr(loc.notes, FIELD_LIMITS.NOTES_MAX),
          village: clampStr(loc.village, FIELD_LIMITS.ADMIN_FIELD_MAX),
          commune: clampStr(loc.commune, FIELD_LIMITS.ADMIN_FIELD_MAX),
          district: clampStr(loc.district, FIELD_LIMITS.ADMIN_FIELD_MAX),
          province: clampStr(loc.province, FIELD_LIMITS.ADMIN_FIELD_MAX),
          placeDescription: clampStr(loc.placeDescription, FIELD_LIMITS.PLACE_MAX),
          surveyDate: clampStr(loc.surveyDate, 32),
          ...(cf ? { customFields: cf } : {}),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
    }

    const nowIso = new Date().toISOString();
    return {
      id: shareId,
      ownerId,
      ownerName: clampStr(ownerName, 120) || 'Owner',
      ownerEmail: clampStr(ownerEmail, 160),
      sourceMapId: map.id,
      mapName: clampStr(map.name, FIELD_LIMITS.NAME_MAX) || 'Shared map',
      description: clampStr(map.description, FIELD_LIMITS.DESCRIPTION_MAX),
      visibility,
      viewerEmails: cleanEmails,
      categories: safeCategories,
      pinCount: activePins.length,
      createdAt: existingCreatedAt ? isoFromFs(existingCreatedAt) : nowIso,
      updatedAt: nowIso,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, sharePath);
  }
}

/** Stop sharing and delete the shared snapshot + its pins */
export async function deleteSharedMap(shareId: string): Promise<void> {
  const sharePath = `sharedMaps/${shareId}`;
  try {
    const pinsSnap = await getDocs(query(collection(db, `${sharePath}/pins`), limit(2000)));
    const ids = pinsSnap.docs.map((d) => d.id);
    for (let i = 0; i < ids.length; i += 380) {
      const batch = writeBatch(db);
      ids.slice(i, i + 380).forEach((pid) => batch.delete(doc(db, `${sharePath}/pins/${pid}`)));
      await batch.commit();
    }
    await deleteDoc(doc(db, sharePath));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, sharePath);
  }
}

/** Load a read-only shared map and all its pins for an authorized signed-in viewer */
export async function loadSharedMapBundle(shareId: string): Promise<SharedMapBundle> {
  const sharePath = `sharedMaps/${shareId}`;
  try {
    const shareSnap = await getDoc(doc(db, sharePath));
    if (!shareSnap.exists()) {
      throw new Error('This shared map link was removed or does not exist.');
    }
    const share = normalizeShareDoc(shareSnap.id, shareSnap.data());
    const pinsSnap = await getDocs(query(collection(db, `${sharePath}/pins`), limit(2000)));

    const customFieldsById: Record<string, CustomFieldValues> = {};
    const locations: LocationRecord[] = pinsSnap.docs.map((d) => {
      const data = d.data();
      if (data.customFields && typeof data.customFields === 'object') {
        customFieldsById[d.id] = data.customFields as CustomFieldValues;
      }
      const updatedIso = isoFromFs(data.updatedAt);
      return {
        id: d.id,
        mapId: share.id,
        ownerId: share.ownerId,
        name: String(data.name || 'Untitled location'),
        categoryId: String(data.categoryId || 'point'),
        color: String(data.color || '#0F766E'),
        lat: Number(data.lat) || 0,
        lng: Number(data.lng) || 0,
        coordinateSource: 'manual',
        accuracyMeters: null,
        verifiedAt: null,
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
        responsibleStaff: share.ownerName,
        photos: [],
        createdAt: updatedIso,
        updatedAt: updatedIso,
        createdBy: share.ownerName,
        updatedBy: share.ownerName,
        deletedAt: null,
        deletedWithMapId: null,
        version: 1,
      };
    });

    return { share, locations, customFieldsById };
  } catch (err) {
    if (err instanceof Error && err.message.includes('removed or does not exist')) {
      throw err;
    }
    const code = (err as { code?: string })?.code;
    if (code === 'permission-denied') {
      throw new Error('This shared map is unavailable or your account does not have permission to view it.');
    }
    handleFirestoreError(err, OperationType.GET, sharePath);
  }
}

/** Delete every shared map link and pin snapshot owned by this user */
export async function deleteAllOwnedSharedMaps(ownerId: string): Promise<void> {
  try {
    const snap = await getDocs(
      query(collection(db, 'sharedMaps'), where('ownerId', '==', ownerId), limit(100)),
    );
    for (const shareDoc of snap.docs) {
      const sharePath = `sharedMaps/${shareDoc.id}`;
      const pinsSnap = await getDocs(query(collection(db, `${sharePath}/pins`), limit(5000)));
      for (let i = 0; i < pinsSnap.docs.length; i += 350) {
        const batch = writeBatch(db);
        pinsSnap.docs.slice(i, i + 350).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      await deleteDoc(doc(db, sharePath));
    }
  } catch {
    // Best-effort cleanup; ignore if none exist or offline
  }
}
