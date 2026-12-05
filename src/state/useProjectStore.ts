import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  DEFAULT_AUDIO_FADE_MS,
  DEFAULT_PHOTO_DURATION_MS,
} from '../engine/timeline';
import { decodeAudioMetadata, loadPhotoAsset } from '../engine/mediaLoader';
import type {
  AspectRatio,
  AudioClip,
  FitMode,
  LoadedPhotoAsset,
  PhotoItem,
  ProjectState,
  TransitionType,
} from '../types/project';
import {
  clearDraftStorage,
  deleteMediaBlob,
  loadMediaBlob,
  loadProjectState,
  saveMediaBlob,
  saveProjectState,
} from '../storage/draftStore';

export function createInitialProjectState(): ProjectState {
  return {
    aspectRatio: '9:16',
    fitMode: 'blur-fit',
    loopPhotos: false,
    photos: [],
    audioClips: [],
  };
}

export type ProjectAction =
  | { type: 'HYDRATE'; state: ProjectState }
  | { type: 'HYDRATE_IF_CLEAN'; state: ProjectState; hasUserMutated: boolean }
  | { type: 'APPEND_PHOTOS'; photos: PhotoItem[] }
  | { type: 'REORDER_PHOTOS'; fromIndex: number; toIndex: number }
  | { type: 'SET_PHOTO_DURATION'; photoId: string; durationMs: number }
  | { type: 'APPLY_DURATION_ALL'; durationMs: number }
  | { type: 'REMOVE_PHOTO'; photoId: string }
  | { type: 'SET_TRANSITION'; photoId: string; transition: TransitionType }
  | { type: 'APPLY_TRANSITION_ALL'; transition: TransitionType }
  | { type: 'APPEND_AUDIO_CLIPS'; clips: AudioClip[] }
  | {
      type: 'UPDATE_AUDIO_CLIP';
      clipId: string;
      patch: Partial<Pick<AudioClip, 'trimStartMs' | 'trimEndMs' | 'volume' | 'fadeInMs' | 'fadeOutMs'>>;
    }
  | { type: 'REORDER_AUDIO_CLIPS'; fromIndex: number; toIndex: number }
  | { type: 'REMOVE_AUDIO_CLIP'; clipId: string }
  | { type: 'SET_ASPECT_RATIO'; aspectRatio: AspectRatio }
  | { type: 'SET_FIT_MODE'; fitMode: FitMode }
  | { type: 'SET_LOOP_PHOTOS'; loopPhotos: boolean }
  | { type: 'RESET' };

function moveItem<T>(list: T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= list.length ||
    toIndex >= list.length
  ) {
    return list;
  }
  const copy = [...list];
  const [item] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, item);
  return copy;
}

export function projectReducer(state: ProjectState, action: ProjectAction): ProjectState {
  switch (action.type) {
    case 'HYDRATE':
      return { ...action.state, loopPhotos: Boolean(action.state.loopPhotos) };
    case 'HYDRATE_IF_CLEAN':
      return action.hasUserMutated
        ? state
        : { ...action.state, loopPhotos: Boolean(action.state.loopPhotos) };
    case 'APPEND_PHOTOS':
      return { ...state, photos: [...state.photos, ...action.photos] };
    case 'REORDER_PHOTOS':
      return { ...state, photos: moveItem(state.photos, action.fromIndex, action.toIndex) };
    case 'SET_PHOTO_DURATION':
      return {
        ...state,
        photos: state.photos.map((p) =>
          p.id === action.photoId ? { ...p, durationMs: action.durationMs } : p,
        ),
      };
    case 'APPLY_DURATION_ALL':
      return {
        ...state,
        photos: state.photos.map((p) => ({ ...p, durationMs: action.durationMs })),
      };
    case 'REMOVE_PHOTO':
      return {
        ...state,
        photos: state.photos.filter((p) => p.id !== action.photoId),
      };
    case 'SET_TRANSITION':
      return {
        ...state,
        photos: state.photos.map((p) =>
          p.id === action.photoId ? { ...p, transitionAfter: action.transition } : p,
        ),
      };
    case 'APPLY_TRANSITION_ALL':
      return {
        ...state,
        photos: state.photos.map((p) => ({ ...p, transitionAfter: action.transition })),
      };
    case 'APPEND_AUDIO_CLIPS':
      return { ...state, audioClips: [...state.audioClips, ...action.clips] };
    case 'UPDATE_AUDIO_CLIP':
      return {
        ...state,
        audioClips: state.audioClips.map((c) =>
          c.id === action.clipId ? { ...c, ...action.patch } : c,
        ),
      };
    case 'REORDER_AUDIO_CLIPS':
      return {
        ...state,
        audioClips: moveItem(state.audioClips, action.fromIndex, action.toIndex),
      };
    case 'REMOVE_AUDIO_CLIP':
      return {
        ...state,
        audioClips: state.audioClips.filter((c) => c.id !== action.clipId),
      };
    case 'SET_ASPECT_RATIO':
      return { ...state, aspectRatio: action.aspectRatio };
    case 'SET_FIT_MODE':
      return { ...state, fitMode: action.fitMode };
    case 'SET_LOOP_PHOTOS':
      return { ...state, loopPhotos: action.loopPhotos };
    case 'RESET':
      return createInitialProjectState();
  }
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function useProjectStore() {
  const [state, dispatch] = useReducer(projectReducer, undefined, createInitialProjectState);
  const [assets, setAssets] = useState<Map<string, LoadedPhotoAsset>>(() => new Map());
  const [audioBlobs, setAudioBlobs] = useState<Map<string, Blob>>(() => new Map());
  const [hydrated, setHydrated] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const assetsRef = useRef(assets);
  assetsRef.current = assets;
  const hasMutatedRef = useRef(false);

  const dispatchMutating = useCallback((action: ProjectAction) => {
    hasMutatedRef.current = true;
    dispatch(action);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = await loadProjectState();
        if (cancelled) return;
        if (saved && !hasMutatedRef.current) {
          const nextAssets = new Map<string, LoadedPhotoAsset>();
          const validPhotos: PhotoItem[] = [];
          for (const photo of saved.photos) {
            const blob = await loadMediaBlob(photo.mediaId);
            if (!blob) continue;
            try {
              const loaded = await loadPhotoAsset(photo.mediaId, blob);
              nextAssets.set(photo.mediaId, loaded);
              validPhotos.push(photo);
            } catch {
              // Skip unreadable image blob
            }
          }

          const nextAudioBlobs = new Map<string, Blob>();
          const validAudio: AudioClip[] = [];
          for (const clip of saved.audioClips) {
            const blob = await loadMediaBlob(clip.mediaId);
            if (!blob) continue;
            nextAudioBlobs.set(clip.mediaId, blob);
            validAudio.push(clip);
          }

          if (cancelled || hasMutatedRef.current) {
            for (const asset of nextAssets.values()) asset.bitmap.close();
            return;
          }

          setAssets(nextAssets);
          setAudioBlobs(nextAudioBlobs);
          dispatch({
            type: 'HYDRATE_IF_CLEAN',
            state: {
              ...saved,
              photos: validPhotos,
              audioClips: validAudio,
            },
            hasUserMutated: hasMutatedRef.current,
          });
        }
      } catch {
        // IndexedDB unavailable or empty; start clean
      } finally {
        if (!cancelled) {
          setHydrated(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hydrated && !hasMutatedRef.current) return;
    const timer = window.setTimeout(() => {
      saveProjectState(state).catch(() => {});
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state, hydrated]);

  useEffect(() => {
    const flushNow = () => {
      if (hydrated || hasMutatedRef.current) {
        saveProjectState(stateRef.current).catch(() => {});
      }
    };
    const onVisibilityChange = () => {
      if (document.hidden) flushNow();
    };
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [hydrated]);

  const addPhotos = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const newItems: PhotoItem[] = [];
    const loadedEntries: Array<[string, LoadedPhotoAsset]> = [];

    for (const file of files) {
      const mediaId = generateId();
      try {
        const asset = await loadPhotoAsset(mediaId, file);
        await saveMediaBlob(mediaId, file);
        loadedEntries.push([mediaId, asset]);
        newItems.push({
          id: generateId(),
          mediaId,
          name: file.name || 'photo.jpg',
          durationMs: DEFAULT_PHOTO_DURATION_MS,
          transitionAfter: 'crossfade',
        });
      } catch {
        // Skip unreadable/corrupted image without leaving orphan blob
      }
    }

    if (newItems.length === 0) return;

    setAssets((prev) => {
      const next = new Map(prev);
      for (const [id, asset] of loadedEntries) {
        next.set(id, asset);
      }
      return next;
    });
    dispatchMutating({ type: 'APPEND_PHOTOS', photos: newItems });
    const nextState: ProjectState = {
      ...stateRef.current,
      photos: [...stateRef.current.photos, ...newItems],
    };
    saveProjectState(nextState).catch(() => {});
  }, [dispatchMutating]);

  const reorderPhotos = useCallback((fromIndex: number, toIndex: number) => {
    dispatchMutating({ type: 'REORDER_PHOTOS', fromIndex, toIndex });
  }, [dispatchMutating]);

  const setPhotoDuration = useCallback((photoId: string, durationMs: number) => {
    dispatchMutating({ type: 'SET_PHOTO_DURATION', photoId, durationMs });
  }, [dispatchMutating]);

  const applyDurationToAll = useCallback((durationMs: number) => {
    dispatchMutating({ type: 'APPLY_DURATION_ALL', durationMs });
  }, [dispatchMutating]);

  const removePhoto = useCallback((photoId: string) => {
    const target = stateRef.current.photos.find((p) => p.id === photoId);
    dispatchMutating({ type: 'REMOVE_PHOTO', photoId });
    if (target) {
      const stillUsed = stateRef.current.photos.some(
        (p) => p.id !== photoId && p.mediaId === target.mediaId,
      );
      if (!stillUsed) {
        const existing = assetsRef.current.get(target.mediaId);
        existing?.bitmap.close();
        setAssets((prev) => {
          const next = new Map(prev);
          next.delete(target.mediaId);
          return next;
        });
        deleteMediaBlob(target.mediaId).catch(() => {});
      }
    }
  }, [dispatchMutating]);

  const setTransition = useCallback((photoId: string, transition: TransitionType) => {
    dispatchMutating({ type: 'SET_TRANSITION', photoId, transition });
  }, [dispatchMutating]);

  const applyTransitionToAll = useCallback((transition: TransitionType) => {
    dispatchMutating({ type: 'APPLY_TRANSITION_ALL', transition });
  }, [dispatchMutating]);

  const addAudioClips = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const newClips: AudioClip[] = [];
    const blobEntries: Array<[string, Blob]> = [];

    for (const file of files) {
      const mediaId = generateId();
      try {
        const { durationMs } = await decodeAudioMetadata(file);
        await saveMediaBlob(mediaId, file);
        const safeFade = Math.min(DEFAULT_AUDIO_FADE_MS, Math.floor(durationMs / 3));
        blobEntries.push([mediaId, file]);
        newClips.push({
          id: generateId(),
          mediaId,
          name: file.name || 'musique.mp3',
          sourceDurationMs: durationMs,
          trimStartMs: 0,
          trimEndMs: durationMs,
          volume: 1,
          fadeInMs: safeFade,
          fadeOutMs: safeFade,
        });
      } catch {
        // Skip unsupported/corrupted audio file
      }
    }

    if (newClips.length === 0) return;

    setAudioBlobs((prev) => {
      const next = new Map(prev);
      for (const [id, blob] of blobEntries) {
        next.set(id, blob);
      }
      return next;
    });
    dispatchMutating({ type: 'APPEND_AUDIO_CLIPS', clips: newClips });
    const nextState: ProjectState = {
      ...stateRef.current,
      audioClips: [...stateRef.current.audioClips, ...newClips],
    };
    saveProjectState(nextState).catch(() => {});
  }, [dispatchMutating]);

  const updateAudioClip = useCallback(
    (
      clipId: string,
      patch: Partial<Pick<AudioClip, 'trimStartMs' | 'trimEndMs' | 'volume' | 'fadeInMs' | 'fadeOutMs'>>,
    ) => {
      dispatchMutating({ type: 'UPDATE_AUDIO_CLIP', clipId, patch });
    },
    [dispatchMutating],
  );

  const reorderAudioClips = useCallback((fromIndex: number, toIndex: number) => {
    dispatchMutating({ type: 'REORDER_AUDIO_CLIPS', fromIndex, toIndex });
  }, [dispatchMutating]);

  const removeAudioClip = useCallback((clipId: string) => {
    const target = stateRef.current.audioClips.find((c) => c.id === clipId);
    dispatchMutating({ type: 'REMOVE_AUDIO_CLIP', clipId });
    if (target) {
      const stillUsed = stateRef.current.audioClips.some(
        (c) => c.id !== clipId && c.mediaId === target.mediaId,
      );
      if (!stillUsed) {
        setAudioBlobs((prev) => {
          const next = new Map(prev);
          next.delete(target.mediaId);
          return next;
        });
        deleteMediaBlob(target.mediaId).catch(() => {});
      }
    }
  }, [dispatchMutating]);

  const setAspectRatio = useCallback((aspectRatio: AspectRatio) => {
    dispatchMutating({ type: 'SET_ASPECT_RATIO', aspectRatio });
  }, [dispatchMutating]);

  const setFitMode = useCallback((fitMode: FitMode) => {
    dispatchMutating({ type: 'SET_FIT_MODE', fitMode });
  }, [dispatchMutating]);

  const setLoopPhotos = useCallback((loopPhotos: boolean) => {
    dispatchMutating({ type: 'SET_LOOP_PHOTOS', loopPhotos });
  }, [dispatchMutating]);

  const resetProject = useCallback(async () => {
    for (const asset of assetsRef.current.values()) {
      asset.bitmap.close();
    }
    setAssets(new Map());
    setAudioBlobs(new Map());
    dispatchMutating({ type: 'RESET' });
    await clearDraftStorage();
  }, [dispatchMutating]);

  return {
    state,
    assets,
    audioBlobs,
    hydrated,
    addPhotos,
    reorderPhotos,
    setPhotoDuration,
    applyDurationToAll,
    removePhoto,
    setTransition,
    applyTransitionToAll,
    addAudioClips,
    updateAudioClip,
    reorderAudioClips,
    removeAudioClip,
    setAspectRatio,
    setFitMode,
    setLoopPhotos,
    resetProject,
  };
}
