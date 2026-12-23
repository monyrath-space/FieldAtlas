import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  computeDriveStatus,
  DRIVE_EXPIRING_SOON_MS,
  DRIVE_TOKEN_TTL_MS,
  DriveDisconnectReason,
  DriveStatusSnapshot,
} from '../utils/driveStatus';

const app = initializeApp(firebaseConfig);

// Pass explicit database ID provisioned for this workspace
const configuredDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-61c564c0-c947-45b9-88d0-00da64ed6765';
export const db = getFirestore(app, configuredDatabaseId);
export const auth = getAuth(app);

export const DRIVE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
];

export const googleProvider = new GoogleAuthProvider();
DRIVE_SCOPES.forEach((scope) => googleProvider.addScope(scope));
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Keep Google Drive OAuth access token in memory ONLY (never localStorage/sessionStorage).
let cachedDriveAccessToken: string | null = null;
let cachedDriveExpiresAt: number | null = null;
let cachedDriveReason: DriveDisconnectReason = 'initial';
let driveWarningTimer: number | null = null;
let driveExpiryTimer: number | null = null;
let driveHealthCheckInFlight: Promise<DriveStatusSnapshot> | null = null;
const tokenListeners = new Set<(token: string | null) => void>();
const statusListeners = new Set<(snapshot: DriveStatusSnapshot) => void>();

function clearDriveTimers() {
  if (typeof window === 'undefined') return;
  if (driveWarningTimer !== null) {
    window.clearTimeout(driveWarningTimer);
    driveWarningTimer = null;
  }
  if (driveExpiryTimer !== null) {
    window.clearTimeout(driveExpiryTimer);
    driveExpiryTimer = null;
  }
}

export function getDriveTokenStatus(): DriveStatusSnapshot {
  return computeDriveStatus({
    hasToken: Boolean(cachedDriveAccessToken),
    expiresAt: cachedDriveExpiresAt,
    reason: cachedDriveReason,
  });
}

function notifyTokenListeners(token: string | null) {
  tokenListeners.forEach((fn) => fn(token));
  const snapshot = getDriveTokenStatus();
  statusListeners.forEach((fn) => fn(snapshot));
}

function scheduleDriveTimers(expiresAt: number) {
  clearDriveTimers();
  if (typeof window === 'undefined') return;
  const now = Date.now();
  const msUntilExpiry = expiresAt - now;
  if (msUntilExpiry <= 0) {
    clearDriveAccessToken('expired');
    return;
  }
  const msUntilWarning = msUntilExpiry - DRIVE_EXPIRING_SOON_MS;
  if (msUntilWarning > 0) {
    driveWarningTimer = window.setTimeout(() => {
      driveWarningTimer = null;
      const snap = getDriveTokenStatus();
      statusListeners.forEach((fn) => fn(snap));
    }, msUntilWarning);
  }
  driveExpiryTimer = window.setTimeout(() => {
    driveExpiryTimer = null;
    clearDriveAccessToken('expired');
  }, msUntilExpiry);
}

onAuthStateChanged(auth, (user) => {
  if (!user) {
    clearDriveTimers();
    cachedDriveAccessToken = null;
    cachedDriveExpiresAt = null;
    cachedDriveReason = 'signed_out';
    notifyTokenListeners(null);
  }
});

export function getDriveAccessToken(): string | null {
  if (cachedDriveAccessToken && cachedDriveExpiresAt && Date.now() >= cachedDriveExpiresAt) {
    clearDriveAccessToken('expired');
    return null;
  }
  return cachedDriveAccessToken;
}

export function setDriveAccessToken(token: string | null, ttlMs = DRIVE_TOKEN_TTL_MS): void {
  if (!token) {
    clearDriveAccessToken('initial');
    return;
  }
  cachedDriveAccessToken = token;
  cachedDriveExpiresAt = Date.now() + Math.max(60_000, ttlMs);
  cachedDriveReason = 'none';
  scheduleDriveTimers(cachedDriveExpiresAt);
  notifyTokenListeners(token);
}

export function clearDriveAccessToken(reason: DriveDisconnectReason = 'expired'): void {
  clearDriveTimers();
  cachedDriveAccessToken = null;
  cachedDriveExpiresAt = null;
  cachedDriveReason = reason;
  notifyTokenListeners(null);
}

export function subscribeDriveToken(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function subscribeDriveStatus(
  listener: (snapshot: DriveStatusSnapshot) => void,
): () => void {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
}

export async function verifyDriveTokenHealth(): Promise<DriveStatusSnapshot> {
  const token = getDriveAccessToken();
  if (!token) return getDriveTokenStatus();
  if (driveHealthCheckInFlight) return driveHealthCheckInFlight;

  driveHealthCheckInFlight = (async () => {
    try {
      const res = await fetch(
        'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (res.status === 401) {
        clearDriveAccessToken('expired');
      } else if (res.status === 403) {
        clearDriveAccessToken('missing_scope');
      }
    } catch {
      // Offline / transient network error — keep current token status until online again.
    } finally {
      driveHealthCheckInFlight = null;
    }
    return getDriveTokenStatus();
  })();

  return driveHealthCheckInFlight;
}

export async function signInWithGoogleAndDrive(): Promise<{
  user: User;
  accessToken: string | null;
  driveConnected: boolean;
}> {
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken || null;
  if (token) {
    setDriveAccessToken(token);
    const snap = await verifyDriveTokenHealth();
    return { user: result.user, accessToken: getDriveAccessToken(), driveConnected: snap.connected };
  }
  clearDriveAccessToken('missing_scope');
  return { user: result.user, accessToken: null, driveConnected: false };
}

export async function connectGoogleDrive(): Promise<string> {
  const currentUser = auth.currentUser;
  const result = currentUser
    ? await reauthenticateWithPopup(currentUser, googleProvider)
    : await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (!credential?.accessToken) {
    clearDriveAccessToken('missing_scope');
    throw new Error('Google Drive permission was not granted. Please allow Drive access and try again.');
  }
  setDriveAccessToken(credential.accessToken);
  const snap = await verifyDriveTokenHealth();
  if (!snap.connected) {
    throw new Error(snap.detail);
  }
  return credential.accessToken;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}
