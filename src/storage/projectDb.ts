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

let migrationInFlight: Promise<void> | null = null;

function runAtomicMigration(db: IDBDatabase): Promise<void> {
  if (!db.objectStoreNames.contains(STORE_PROJECT)) {
    return Promise.resolve();
  }

  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_PROJECT, STORE_PROJECTS], 'readwrite');
    const legacyStore = tx.objectStore(STORE_PROJECT);
    const projectsStore = tx.objectStore(STORE_PROJECTS);

    let settled = false;
    const fail = (err: unknown) => {
      if (!settled) {
        settled = true;
        reject(err instanceof Error ? err : new Error('Legacy migration failed'));
      }
    };

    const legacyReq = legacyStore.get('current');
    legacyReq.onsuccess = () => {
      const legacyState = legacyReq.result as ProjectState | undefined;
      if (!legacyState) return;

      const hasContent =
        (legacyState.photos && legacyState.photos.length > 0) ||
        (legacyState.audioClips && legacyState.audioClips.length > 0);

      if (hasContent) {
        const existingReq = projectsStore.getAll();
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
          projectsStore.put(migrated);
        };
      }
      legacyStore.delete('current');
    };

    tx.oncomplete = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    tx.onerror = () => fail(tx.error);
    tx.onabort = () => fail(tx.error ?? new Error('Migration aborted'));
  });
}

async function migrateLegacyV1IfPresent(db: IDBDatabase): Promise<void> {
  if (migrationInFlight) {
    await migrationInFlight;
    return;
  }
  migrationInFlight = runAtomicMigration(db).finally(() => {
    migrationInFlight = null;
  });
  await migrationInFlight;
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
      tx.onabort = () => reject(tx.error ?? new Error('List projects aborted'));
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
      tx.onabort = () => reject(tx.error ?? new Error('Get project aborted'));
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
      tx.onabort = () => reject(tx.error ?? new Error('Save project aborted'));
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
      tx.onabort = () => reject(tx.error ?? new Error('Read media keys aborted'));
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
      tx.onabort = () => reject(tx.error ?? new Error('Prune media aborted'));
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
      tx.onabort = () => reject(tx.error ?? new Error('Delete project aborted'));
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
      tx.onabort = () => reject(tx.error ?? new Error('Clear storage aborted'));
    });
  } finally {
    db.close();
  }
}
