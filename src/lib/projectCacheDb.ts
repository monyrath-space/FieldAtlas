import { LocationRecord } from '../types/atlas';
import { WorkspaceExtensionsState } from './workspaceExtensions';

const DB_NAME = 'fieldatlas-project-cache-v1';
const STORE_NAME = 'projects';

export interface StoredProjectCacheEntry {
  projectId: string;
  locations: LocationRecord[];
  extensions: WorkspaceExtensionsState;
  cachedAt: string;
  projectVersion?: number;
}

function openProjectCacheDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'projectId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbSaveProjectCache(entry: StoredProjectCacheEntry): Promise<void> {
  try {
    const db = await openProjectCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful fallback if IndexedDB is unavailable (private browsing / tests)
  }
}

export async function idbLoadProjectCache(
  projectId: string,
): Promise<StoredProjectCacheEntry | null> {
  try {
    const db = await openProjectCacheDb();
    const res = await new Promise<StoredProjectCacheEntry | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(projectId);
      req.onsuccess = () => resolve((req.result as StoredProjectCacheEntry) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function idbDeleteProjectCache(projectId: string): Promise<void> {
  try {
    const db = await openProjectCacheDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(projectId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
