import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearAllProjectsAndMedia,
  collectReferencedMediaIds,
  deleteProjectAndOrphanMedia,
  getNextDefaultProjectName,
  getProject,
  listProjects,
  saveProjectRecord,
} from './projectDb';
import { loadMediaBlob, saveMediaBlob } from './draftStore';
import type { ProjectRecord } from '../types/project';

async function createLegacyV1Db(state: unknown, mediaEntries: Array<[string, Blob]>): Promise<void> {
  const prepared: Array<[string, { buffer: ArrayBuffer; type: string }]> = [];
  for (const [id, blob] of mediaEntries) {
    const buffer = await new Promise<ArrayBuffer>((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result as ArrayBuffer);
      r.readAsArrayBuffer(blob);
    });
    prepared.push([id, { buffer, type: blob.type || 'image/jpeg' }]);
  }

  return new Promise((resolve, reject) => {
    const req = indexedDB.open('diapo-draft-db', 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('project')) db.createObjectStore('project');
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media');
    };
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(['project', 'media'], 'readwrite');
      tx.objectStore('project').put(state, 'current');
      for (const [id, record] of prepared) {
        tx.objectStore('media').put(record, id);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    };
    req.onerror = () => reject(req.error);
  });
}

describe('projectDb multi-project & migration', () => {
  beforeEach(async () => {
    await clearAllProjectsAndMedia();
  });

  it('generates smallest free Projet N default name', () => {
    expect(getNextDefaultProjectName([])).toBe('Projet 1');
    expect(getNextDefaultProjectName(['Projet 1'])).toBe('Projet 2');
    expect(getNextDefaultProjectName(['Projet 1', 'Projet 3'])).toBe('Projet 2');
    expect(getNextDefaultProjectName(['Vacances', 'Projet 1', 'Projet 2'])).toBe('Projet 3');
  });

  it('migrates legacy V1 draft into Projet 1 while preserving media blobs', async () => {
    // Delete v2 db first so we can seed an authentic v1 DB
    await new Promise<void>((resolve, reject) => {
      const del = indexedDB.deleteDatabase('diapo-draft-db');
      del.onsuccess = () => resolve();
      del.onerror = () => reject(del.error);
    });

    await createLegacyV1Db(
      {
        aspectRatio: '16:9',
        fitMode: 'cover',
        loopPhotos: true,
        photos: [{ id: 'p1', mediaId: 'm1', name: 'old.jpg', durationMs: 3000, transitionAfter: 'none' }],
        audioClips: [],
      },
      [['m1', new Blob([new Uint8Array([1, 2, 3])], { type: 'image/jpeg' })]],
    );

    // Listing concurrently (as in React StrictMode) must migrate only once
    const [firstBatch, secondBatch] = await Promise.all([listProjects(), listProjects()]);
    expect(firstBatch).toHaveLength(1);
    expect(secondBatch).toHaveLength(1);
    expect(firstBatch[0].name).toBe('Projet 1');
    expect(firstBatch[0].state.aspectRatio).toBe('16:9');
    expect(firstBatch[0].state.photos).toHaveLength(1);
    expect((await loadMediaBlob('m1'))?.size).toBe(3);

    // Listing again does not duplicate migration
    expect(await listProjects()).toHaveLength(1);
  });

  it('retains media referenced in undo history and protects media shared across projects on delete', async () => {
    await saveMediaBlob('m-past', new Blob(['past']));
    await saveMediaBlob('m-shared', new Blob(['shared']));
    await saveMediaBlob('m-only-p1', new Blob(['only1']));

    const p1: ProjectRecord = {
      id: 'proj-1',
      name: 'Projet 1',
      createdAt: 100,
      updatedAt: 200,
      state: {
        aspectRatio: '9:16',
        fitMode: 'blur-fit',
        loopPhotos: false,
        photos: [
          { id: 'ph1', mediaId: 'm-shared', name: 's.jpg', durationMs: 3000, transitionAfter: 'none' },
          { id: 'ph2', mediaId: 'm-only-p1', name: 'o.jpg', durationMs: 3000, transitionAfter: 'none' },
        ],
        audioClips: [],
      },
      history: {
        past: [
          {
            aspectRatio: '9:16',
            fitMode: 'blur-fit',
            loopPhotos: false,
            photos: [{ id: 'ph0', mediaId: 'm-past', name: 'p.jpg', durationMs: 3000, transitionAfter: 'none' }],
            audioClips: [],
          },
        ],
        future: [],
      },
    };

    const p2: ProjectRecord = {
      id: 'proj-2',
      name: 'Projet 2',
      createdAt: 150,
      updatedAt: 250,
      state: {
        aspectRatio: '9:16',
        fitMode: 'blur-fit',
        loopPhotos: false,
        photos: [{ id: 'ph3', mediaId: 'm-shared', name: 's.jpg', durationMs: 3000, transitionAfter: 'none' }],
        audioClips: [],
      },
      history: { past: [], future: [] },
    };

    await saveProjectRecord(p1);
    await saveProjectRecord(p2);

    const refs = collectReferencedMediaIds([p1]);
    expect(refs.has('m-past')).toBe(true);
    expect(refs.has('m-shared')).toBe(true);
    expect(refs.has('m-only-p1')).toBe(true);

    await deleteProjectAndOrphanMedia('proj-1');
    expect(await getProject('proj-1')).toBeNull();
    expect(await loadMediaBlob('m-only-p1')).toBeNull();
    expect(await loadMediaBlob('m-past')).toBeNull();
    expect(await loadMediaBlob('m-shared')).not.toBeNull();
  });
});
