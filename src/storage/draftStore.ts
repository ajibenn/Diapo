import type { ProjectState } from '../types/project';

export const DB_NAME = 'diapo-draft-db';
export const DB_VERSION = 2;
export const STORE_PROJECT = 'project';
export const STORE_PROJECTS = 'projects';
export const STORE_MEDIA = 'media';
const PROJECT_KEY = 'current';

export function openDraftDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer =
      typeof window !== 'undefined'
        ? window.setTimeout(() => {
            if (!settled) {
              settled = true;
              reject(new Error('IndexedDB open timed out'));
            }
          }, 3000)
        : null;

    const finish = (cb: () => void) => {
      if (timer !== null) window.clearTimeout(timer);
      if (!settled) {
        settled = true;
        cb();
      }
    };

    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECT)) {
        db.createObjectStore(STORE_PROJECT);
      }
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
      };
      finish(() => resolve(db));
    };
    req.onerror = () => finish(() => reject(req.error ?? new Error('IndexedDB open failed')));
    req.onblocked = () => finish(() => reject(new Error('IndexedDB upgrade blocked')));
  });
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  executor: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDraftDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = executor(store);
        let settled = false;
        tx.oncomplete = () => {
          db.close();
          if (!settled) {
            settled = true;
            resolve(req.result);
          }
        };
        tx.onerror = () => {
          db.close();
          if (!settled) {
            settled = true;
            reject(tx.error ?? new Error('IndexedDB transaction failed'));
          }
        };
        tx.onabort = () => {
          db.close();
          if (!settled) {
            settled = true;
            reject(tx.error ?? new Error('IndexedDB transaction aborted'));
          }
        };
      }),
  );
}

export async function saveProjectState(state: ProjectState): Promise<void> {
  await runTx(STORE_PROJECT, 'readwrite', (store) => store.put(state, PROJECT_KEY));
}

export async function loadProjectState(): Promise<ProjectState | null> {
  const result = await runTx<ProjectState | undefined>(STORE_PROJECT, 'readonly', (store) =>
    store.get(PROJECT_KEY),
  );
  return result ?? null;
}

interface StoredMediaRecord {
  buffer: ArrayBuffer;
  type: string;
}

function blobToArrayBuffer(blob: Blob): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read blob'));
    reader.readAsArrayBuffer(blob);
  });
}

export async function saveMediaBlob(mediaId: string, blob: Blob): Promise<void> {
  const buffer = await blobToArrayBuffer(blob);
  const record: StoredMediaRecord = { buffer, type: blob.type || 'application/octet-stream' };
  await runTx(STORE_MEDIA, 'readwrite', (store) => store.put(record, mediaId));
}

export async function loadMediaBlob(mediaId: string): Promise<Blob | null> {
  const result = await runTx<StoredMediaRecord | Blob | undefined>(
    STORE_MEDIA,
    'readonly',
    (store) => store.get(mediaId),
  );
  if (!result) return null;
  if (result instanceof Blob) return result;
  return new Blob([result.buffer], { type: result.type });
}

export async function deleteMediaBlob(mediaId: string): Promise<void> {
  await runTx(STORE_MEDIA, 'readwrite', (store) => store.delete(mediaId));
}

export async function clearDraftStorage(): Promise<void> {
  const db = await openDraftDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECT, STORE_MEDIA], 'readwrite');
    tx.objectStore(STORE_PROJECT).clear();
    tx.objectStore(STORE_MEDIA).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('IndexedDB clear failed'));
    };
  });
}
