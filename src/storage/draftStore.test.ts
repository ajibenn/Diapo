import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearDraftStorage,
  deleteMediaBlob,
  loadMediaBlob,
  loadProjectState,
  saveMediaBlob,
  saveProjectState,
} from './draftStore';
import { createInitialProjectState, projectReducer } from '../state/useProjectStore';
import type { ProjectState } from '../types/project';

describe('draftStore & project state', () => {
  beforeEach(async () => {
    await clearDraftStorage();
  });

  it('persists and restores project state and media blobs across reloads', async () => {
    const state: ProjectState = {
      aspectRatio: '16:9',
      fitMode: 'cover',
      photos: [
        { id: 'p1', mediaId: 'm1', name: 'a.jpg', durationMs: 4000, transitionAfter: 'zoom-soft' },
        { id: 'p2', mediaId: 'm2', name: 'b.jpg', durationMs: 2500, transitionAfter: 'none' },
      ],
      audioClips: [
        {
          id: 'a1',
          mediaId: 'au1',
          name: 'track.mp3',
          sourceDurationMs: 12000,
          trimStartMs: 1000,
          trimEndMs: 9000,
          volume: 0.75,
          fadeInMs: 1500,
          fadeOutMs: 1500,
        },
      ],
    };
    const imgBlob = new Blob([new Uint8Array([1, 2, 3, 4])], { type: 'image/jpeg' });
    const audioBlob = new Blob([new Uint8Array([9, 8, 7])], { type: 'audio/mpeg' });

    await saveMediaBlob('m1', imgBlob);
    await saveMediaBlob('au1', audioBlob);
    await saveProjectState(state);

    const restored = await loadProjectState();
    expect(restored).toEqual(state);

    const restoredImg = await loadMediaBlob('m1');
    const restoredAudio = await loadMediaBlob('au1');
    expect(restoredImg?.size).toBe(4);
    expect(restoredAudio?.size).toBe(3);
  });

  it('clears project state and all blobs when Nouveau / clearDraftStorage is invoked', async () => {
    await saveMediaBlob('m1', new Blob(['abc']));
    await saveProjectState({
      ...createInitialProjectState(),
      photos: [{ id: 'p1', mediaId: 'm1', name: 'a.jpg', durationMs: 3000, transitionAfter: 'crossfade' }],
    });

    await clearDraftStorage();
    expect(await loadProjectState()).toBeNull();
    expect(await loadMediaBlob('m1')).toBeNull();

    await saveMediaBlob('m2', new Blob(['xyz']));
    await deleteMediaBlob('m2');
    expect(await loadMediaBlob('m2')).toBeNull();
  });

  it('applies reorder, duration/transition batch updates, and photo removal cleanly', () => {
    let state = createInitialProjectState();
    state = projectReducer(state, {
      type: 'APPEND_PHOTOS',
      photos: [
        { id: 'p1', mediaId: 'm1', name: 'a.jpg', durationMs: 3000, transitionAfter: 'crossfade' },
        { id: 'p2', mediaId: 'm2', name: 'b.jpg', durationMs: 3000, transitionAfter: 'crossfade' },
        { id: 'p3', mediaId: 'm3', name: 'c.jpg', durationMs: 3000, transitionAfter: 'none' },
      ],
    });

    state = projectReducer(state, { type: 'REORDER_PHOTOS', fromIndex: 0, toIndex: 2 });
    expect(state.photos.map((p) => p.id)).toEqual(['p2', 'p3', 'p1']);

    state = projectReducer(state, { type: 'APPLY_DURATION_ALL', durationMs: 4500 });
    expect(state.photos.every((p) => p.durationMs === 4500)).toBe(true);

    state = projectReducer(state, { type: 'APPLY_TRANSITION_ALL', transition: 'wipe' });
    expect(state.photos.every((p) => p.transitionAfter === 'wipe')).toBe(true);

    state = projectReducer(state, { type: 'REMOVE_PHOTO', photoId: 'p3' });
    expect(state.photos.map((p) => p.id)).toEqual(['p2', 'p1']);
  });

  it('does not overwrite user edits when HYDRATE fires after mutation', () => {
    let state = createInitialProjectState();
    state = projectReducer(state, { type: 'SET_ASPECT_RATIO', aspectRatio: '16:9' });
    const saved = {
      ...createInitialProjectState(),
      aspectRatio: '9:16' as const,
      photos: [{ id: 'p1', mediaId: 'm1', name: 'old.jpg', durationMs: 3000, transitionAfter: 'none' as const }],
    };
    const next = projectReducer(state, { type: 'HYDRATE_IF_CLEAN', state: saved, hasUserMutated: true });
    expect(next.aspectRatio).toBe('16:9');
    expect(next.photos).toHaveLength(0);
  });

  it('toggles loopPhotos and safely defaults missing loopPhotos on older saved drafts', () => {
    let state = createInitialProjectState();
    expect(state.loopPhotos).toBe(false);
    state = projectReducer(state, { type: 'SET_LOOP_PHOTOS', loopPhotos: true });
    expect(state.loopPhotos).toBe(true);

    const legacySaved = {
      aspectRatio: '9:16' as const,
      fitMode: 'blur-fit' as const,
      photos: [],
      audioClips: [],
    } as unknown as ProjectState;
    const hydrated = projectReducer(createInitialProjectState(), {
      type: 'HYDRATE_IF_CLEAN',
      state: legacySaved,
      hasUserMutated: false,
    });
    expect(hydrated.loopPhotos).toBe(false);
  });
});
