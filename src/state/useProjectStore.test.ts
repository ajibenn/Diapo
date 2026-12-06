import 'fake-indexeddb/auto';
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAllProjectsAndMedia, getProject, saveProjectRecord } from '../storage/projectDb';
import { saveMediaBlob } from '../storage/draftStore';
import * as mediaLoader from '../engine/mediaLoader';
import { useProjectStore } from './useProjectStore';
import type { LoadedPhotoAsset, ProjectRecord } from '../types/project';

function makeFakeAsset(mediaId: string): LoadedPhotoAsset {
  return {
    mediaId,
    bitmap: { width: 100, height: 100, close: vi.fn() } as unknown as ImageBitmap,
    blurredBg: { width: 20, height: 20 } as unknown as HTMLCanvasElement,
    width: 100,
    height: 100,
  };
}

describe('useProjectStore integration', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearAllProjectsAndMedia();
  });

  it('does not rewrite IndexedDB or bump updatedAt when opening a project without edits', async () => {
    const initial: ProjectRecord = {
      id: 'proj-1',
      name: 'Projet 1',
      createdAt: 1000,
      updatedAt: 2000,
      state: {
        aspectRatio: '9:16',
        fitMode: 'blur-fit',
        loopPhotos: false,
        photos: [],
        audioClips: [],
      },
      history: { past: [], future: [] },
    };
    await saveProjectRecord(initial);
    const onSaved = vi.fn();

    const { result } = renderHook(() => useProjectStore(initial, onSaved));
    await waitFor(() => expect(result.current.hydrated).toBe(true));

    await new Promise((r) => setTimeout(r, 220));
    expect(onSaved).not.toHaveBeenCalled();
    const persisted = await getProject('proj-1');
    expect(persisted?.updatedAt).toBe(2000);
  });

  it('flushes debounced edits on exit and reloads deleted photo bitmap on undo after reopen', async () => {
    vi.spyOn(mediaLoader, 'loadPhotoAsset').mockImplementation(async (id) => makeFakeAsset(id));
    await saveMediaBlob('m1', new Blob(['img1'], { type: 'image/jpeg' }));

    const initial: ProjectRecord = {
      id: 'proj-1',
      name: 'Projet 1',
      createdAt: 1000,
      updatedAt: 2000,
      state: {
        aspectRatio: '9:16',
        fitMode: 'blur-fit',
        loopPhotos: false,
        photos: [{ id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'none' }],
        audioClips: [],
      },
      history: { past: [], future: [] },
    };
    await saveProjectRecord(initial);

    const { result, unmount } = renderHook(() => useProjectStore(initial));
    await waitFor(() => expect(result.current.hydrated).toBe(true));
    expect(result.current.assets.has('m1')).toBe(true);

    // Delete photo and immediately flush + unmount (< 150ms debounce)
    act(() => {
      result.current.removePhoto('p1');
      result.current.flushPendingSave();
    });
    unmount();

    // Wait a tick for async IndexedDB write
    await new Promise((r) => setTimeout(r, 50));
    const afterExit = await getProject('proj-1');
    expect(afterExit?.state.photos).toHaveLength(0);
    expect(afterExit?.history.past).toHaveLength(1);

    // Reopen project and undo deletion -> photo & bitmap must return
    const { result: reopened } = renderHook(() => useProjectStore(afterExit));
    await waitFor(() => expect(reopened.current.hydrated).toBe(true));
    expect(reopened.current.state.photos).toHaveLength(0);

    act(() => {
      reopened.current.undo();
    });

    expect(reopened.current.state.photos).toHaveLength(1);
    await waitFor(() => expect(reopened.current.assets.has('m1')).toBe(true));
  });

  it('ignores async photo import completion if project was closed mid-decode', async () => {
    let resolveDecode!: (asset: LoadedPhotoAsset) => void;
    const fakeAsset = makeFakeAsset('late');
    vi.spyOn(mediaLoader, 'loadPhotoAsset').mockImplementation(
      () =>
        new Promise((res) => {
          resolveDecode = res;
        }),
    );

    const initial: ProjectRecord = {
      id: 'proj-1',
      name: 'Projet 1',
      createdAt: 1000,
      updatedAt: 2000,
      state: {
        aspectRatio: '9:16',
        fitMode: 'blur-fit',
        loopPhotos: false,
        photos: [],
        audioClips: [],
      },
      history: { past: [], future: [] },
    };
    await saveProjectRecord(initial);

    const { result, rerender } = renderHook(
      ({ rec }: { rec: ProjectRecord | null }) => useProjectStore(rec),
      { initialProps: { rec: initial as ProjectRecord | null } },
    );
    await waitFor(() => expect(result.current.hydrated).toBe(true));

    const file = new File([new Uint8Array([1, 2, 3])], 'a.jpg', { type: 'image/jpeg' });
    let importPromise!: Promise<void>;
    act(() => {
      importPromise = result.current.addPhotos([file]);
    });

    // Close project while decode is pending
    rerender({ rec: null });
    resolveDecode(fakeAsset);
    await act(async () => {
      await importPromise;
    });

    expect(fakeAsset.bitmap.close).toHaveBeenCalled();
    expect(result.current.state.photos).toHaveLength(0);
    const saved = await getProject('proj-1');
    expect(saved?.state.photos).toHaveLength(0);
  });

  it('applies auto transitions map in a single undoable step', async () => {
    const initial: ProjectRecord = {
      id: 'proj-1',
      name: 'Projet 1',
      createdAt: 1000,
      updatedAt: 2000,
      state: {
        aspectRatio: '9:16',
        fitMode: 'blur-fit',
        loopPhotos: false,
        photos: [
          { id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'crossfade' },
          { id: 'p2', mediaId: 'm2', name: '2.jpg', durationMs: 3000, transitionAfter: 'crossfade' },
          { id: 'p3', mediaId: 'm3', name: '3.jpg', durationMs: 3000, transitionAfter: 'none' },
        ],
        audioClips: [],
      },
      history: { past: [], future: [] },
    };
    await saveProjectRecord(initial);

    const { result } = renderHook(() => useProjectStore(initial));
    await waitFor(() => expect(result.current.hydrated).toBe(true));

    act(() => {
      result.current.applyTransitionsMap({ p1: 'curtain', p2: 'iris-heart' });
    });

    expect(result.current.state.photos[0].transitionAfter).toBe('curtain');
    expect(result.current.state.photos[1].transitionAfter).toBe('iris-heart');
    expect(result.current.canUndo).toBe(true);

    act(() => {
      result.current.undo();
    });

    expect(result.current.state.photos[0].transitionAfter).toBe('crossfade');
    expect(result.current.state.photos[1].transitionAfter).toBe('crossfade');
  });

  it('does not push a duplicate undo step when applyTransitionsMap changes nothing', async () => {
    const initial: ProjectRecord = {
      id: 'proj-1',
      name: 'Projet 1',
      createdAt: 1000,
      updatedAt: 2000,
      state: {
        aspectRatio: '9:16',
        fitMode: 'blur-fit',
        loopPhotos: false,
        photos: [
          { id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'curtain' },
          { id: 'p2', mediaId: 'm2', name: '2.jpg', durationMs: 3000, transitionAfter: 'none' },
        ],
        audioClips: [],
      },
      history: { past: [], future: [] },
    };
    await saveProjectRecord(initial);

    const { result } = renderHook(() => useProjectStore(initial));
    await waitFor(() => expect(result.current.hydrated).toBe(true));

    act(() => {
      result.current.applyTransitionsMap({ p1: 'curtain' });
    });

    expect(result.current.canUndo).toBe(false);
  });
});
