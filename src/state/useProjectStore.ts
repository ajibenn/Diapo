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
    photos: [],
    audioClips: [],
  };
}

export type ProjectAction =
  | { type: 'HYDRATE'; state: ProjectState }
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
      return action.state;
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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = await loadProjectState();
        if (cancelled) return;
        if (saved) {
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

          if (cancelled) {
            for (const asset of nextAssets.values()) asset.bitmap.close();
            return;
          }

          setAssets(nextAssets);
          setAudioBlobs(nextAudioBlobs);
          dispatch({
            type: 'HYDRATE',
            state: {
              ...saved,
              photos: validPhotos,
              audioClips: validAudio,
            },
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
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      saveProjectState(state).catch(() => {});
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state, hydrated]);

  const addPhotos = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const newItems: PhotoItem[] = [];
    const loadedEntries: Array<[string, LoadedPhotoAsset]> = [];

    for (const file of files) {
      const mediaId = generateId();
      await saveMediaBlob(mediaId, file);
      const asset = await loadPhotoAsset(mediaId, file);
      loadedEntries.push([mediaId, asset]);
      newItems.push({
        id: generateId(),
        mediaId,
        name: file.name || 'photo.jpg',
        durationMs: DEFAULT_PHOTO_DURATION_MS,
        transitionAfter: 'crossfade',
      });
    }

    setAssets((prev) => {
      const next = new Map(prev);
      for (const [id, asset] of loadedEntries) {
        next.set(id, asset);
      }
      return next;
    });
    dispatch({ type: 'APPEND_PHOTOS', photos: newItems });
  }, []);

  const reorderPhotos = useCallback((fromIndex: number, toIndex: number) => {
    dispatch({ type: 'REORDER_PHOTOS', fromIndex, toIndex });
  }, []);

  const setPhotoDuration = useCallback((photoId: string, durationMs: number) => {
    dispatch({ type: 'SET_PHOTO_DURATION', photoId, durationMs });
  }, []);

  const applyDurationToAll = useCallback((durationMs: number) => {
    dispatch({ type: 'APPLY_DURATION_ALL', durationMs });
  }, []);

  const removePhoto = useCallback((photoId: string) => {
    const target = stateRef.current.photos.find((p) => p.id === photoId);
    dispatch({ type: 'REMOVE_PHOTO', photoId });
    if (target) {
      const stillUsed = stateRef.current.photos.some(
        (p) => p.id !== photoId && p.mediaId === target.mediaId,
      );
      if (!stillUsed) {
        setAssets((prev) => {
          const existing = prev.get(target.mediaId);
          existing?.bitmap.close();
          const next = new Map(prev);
          next.delete(target.mediaId);
          return next;
        });
        deleteMediaBlob(target.mediaId).catch(() => {});
      }
    }
  }, []);

  const setTransition = useCallback((photoId: string, transition: TransitionType) => {
    dispatch({ type: 'SET_TRANSITION', photoId, transition });
  }, []);

  const applyTransitionToAll = useCallback((transition: TransitionType) => {
    dispatch({ type: 'APPLY_TRANSITION_ALL', transition });
  }, []);

  const addAudioClips = useCallback(async (files: File[]) => {
    if (files.length === 0) return;
    const newClips: AudioClip[] = [];
    const blobEntries: Array<[string, Blob]> = [];

    for (const file of files) {
      const mediaId = generateId();
      await saveMediaBlob(mediaId, file);
      const { durationMs } = await decodeAudioMetadata(file);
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
    }

    setAudioBlobs((prev) => {
      const next = new Map(prev);
      for (const [id, blob] of blobEntries) {
        next.set(id, blob);
      }
      return next;
    });
    dispatch({ type: 'APPEND_AUDIO_CLIPS', clips: newClips });
  }, []);

  const updateAudioClip = useCallback(
    (
      clipId: string,
      patch: Partial<Pick<AudioClip, 'trimStartMs' | 'trimEndMs' | 'volume' | 'fadeInMs' | 'fadeOutMs'>>,
    ) => {
      dispatch({ type: 'UPDATE_AUDIO_CLIP', clipId, patch });
    },
    [],
  );

  const reorderAudioClips = useCallback((fromIndex: number, toIndex: number) => {
    dispatch({ type: 'REORDER_AUDIO_CLIPS', fromIndex, toIndex });
  }, []);

  const removeAudioClip = useCallback((clipId: string) => {
    const target = stateRef.current.audioClips.find((c) => c.id === clipId);
    dispatch({ type: 'REMOVE_AUDIO_CLIP', clipId });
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
  }, []);

  const setAspectRatio = useCallback((aspectRatio: AspectRatio) => {
    dispatch({ type: 'SET_ASPECT_RATIO', aspectRatio });
  }, []);

  const setFitMode = useCallback((fitMode: FitMode) => {
    dispatch({ type: 'SET_FIT_MODE', fitMode });
  }, []);

  const resetProject = useCallback(async () => {
    setAssets((prev) => {
      for (const asset of prev.values()) {
        asset.bitmap.close();
      }
      return new Map();
    });
    setAudioBlobs(new Map());
    dispatch({ type: 'RESET' });
    await clearDraftStorage();
  }, []);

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
    resetProject,
  };
}
