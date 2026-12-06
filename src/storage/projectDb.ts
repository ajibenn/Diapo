import type { ProjectRecord, ProjectState } from '../types/project';
import {
  openDraftDb,
  STORE_MEDIA,
  STORE_PROJECT,
  STORE_PROJECTS,
} from './draftStore';

function normalizeState(raw: ProjectState): ProjectState {
  return {
    aspectRatio: raw.aspectRatio ?? '9:16',
    fitMode: raw.fitMode ?? 'blur-fit',
    loopPhotos: Boolean(raw.loopPhotos),
    photos: Array.isArray(raw.photos) ? raw.photos : [],
    audioClips: Array.isArray(raw.audioClips) ? raw.audioClips : [],
  };
}

function normalizeRecord(raw: ProjectRecord): ProjectRecord {
  return {
    ...raw,
    state: normalizeState(raw.state),
    history: {
      past: Array.isArray(raw.history?.past) ? raw.history.past.map(normalizeState) : [],
      future: Array.isArray(raw.history?.future) ? raw.history.future.map(normalizeState) : [],
    },
  };
}

export function getNextDefaultProjectName(existingNames: string[]): string {
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()));
  let idx = 1;
  while (taken.has(`projet ${idx}`)) {
    idx++;
  }
  return `Projet ${idx}`;
}

function collectFromState(state: ProjectState, out: Set<string>): void {
  for (const photo of state.photos) {
    out.add(photo.mediaId);
  }
  for (const clip of state.audioClips) {
    out.add(clip.mediaId);
  }
}

export function collectReferencedMediaIds(projects: ProjectRecord[]): Set<string> {
  const ids = new Set<string>();
  for (const proj of projects) {
    collectFromState(proj.state, ids);
    for (const s of proj.history.past) collectFromState(s, ids);
    for (const s of proj.history.future) collectFromState(s, ids);
  }
  return ids;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function migrateLegacyV1IfPresent(db: IDBDatabase): Promise<void> {
  if (!db.objectStoreNames.contains(STORE_PROJECT)) return;

  const legacyState = await new Promise<ProjectState | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE_PROJECT, 'readonly');
    const req = tx.objectStore(STORE_PROJECT).get('current');
    tx.oncomplete = () => resolve(req.result as ProjectState | undefined);
    tx.onerror = () => reject(tx.error);
  });

  if (!legacyState) return;

  const hasContent =
    (legacyState.photos && legacyState.photos.length > 0) ||
    (legacyState.audioClips && legacyState.audioClips.length > 0);

  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECT, STORE_PROJECTS], 'readwrite');
    if (hasContent) {
      const existingReq = tx.objectStore(STORE_PROJECTS).getAll();
      existingReq.onsuccess = () => {
        const existing = (existingReq.result as ProjectRecord[]) ?? [];
        const name = getNextDefaultProjectName(existing.map((p) => p.name));
        const now = Date.now();
        const migrated: ProjectRecord = {
          id: generateId(),
          name,
          createdAt: now,
          updatedAt: now,
          state: normalizeState(legacyState),
          history: { past: [], future: [] },
        };
        tx.objectStore(STORE_PROJECTS).put(migrated);
      };
    }
    tx.objectStore(STORE_PROJECT).delete('current');
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listProjects(): Promise<ProjectRecord[]> {
  const db = await openDraftDb();
  try {
    await migrateLegacyV1IfPresent(db);
    const records = await new Promise<ProjectRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      tx.oncomplete = () => resolve((req.result as ProjectRecord[]) ?? []);
      tx.onerror = () => reject(tx.error ?? new Error('Failed to list projects'));
    });
    return records.map(normalizeRecord).sort((a, b) => b.updatedAt - a.updatedAt);
  } finally {
    db.close();
  }
}

export async function getProject(id: string): Promise<ProjectRecord | null> {
  const db = await openDraftDb();
  try {
    await migrateLegacyV1IfPresent(db);
    const record = await new Promise<ProjectRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(id);
      tx.oncomplete = () => resolve(req.result as ProjectRecord | undefined);
      tx.onerror = () => reject(tx.error ?? new Error('Failed to get project'));
    });
    return record ? normalizeRecord(record) : null;
  } finally {
    db.close();
  }
}

export async function saveProjectRecord(record: ProjectRecord): Promise<void> {
  const db = await openDraftDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save project'));
    });
  } finally {
    db.close();
  }
}

export async function pruneOrphanMedia(allProjects: ProjectRecord[]): Promise<void> {
  const referenced = collectReferencedMediaIds(allProjects);
  const db = await openDraftDb();
  try {
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readonly');
      const req = tx.objectStore(STORE_MEDIA).getAllKeys();
      tx.oncomplete = () => resolve(req.result ?? []);
      tx.onerror = () => reject(tx.error ?? new Error('Failed to read media keys'));
    });
    const orphans = keys.filter((k) => typeof k === 'string' && !referenced.has(k));
    if (orphans.length === 0) return;

    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_MEDIA, 'readwrite');
      const store = tx.objectStore(STORE_MEDIA);
      for (const key of orphans) {
        store.delete(key);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to prune media'));
    });
  } finally {
    db.close();
  }
}

export async function deleteProjectAndOrphanMedia(id: string): Promise<void> {
  const db = await openDraftDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete project'));
    });
  } finally {
    db.close();
  }
  const remaining = await listProjects();
  await pruneOrphanMedia(remaining);
}

export async function clearAllProjectsAndMedia(): Promise<void> {
  const db = await openDraftDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_PROJECT, STORE_PROJECTS, STORE_MEDIA], 'readwrite');
      tx.objectStore(STORE_PROJECT).clear();
      tx.objectStore(STORE_PROJECTS).clear();
      tx.objectStore(STORE_MEDIA).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear storage'));
    });
  } finally {
    db.close();
  }
}
