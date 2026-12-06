import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  DEFAULT_AUDIO_FADE_MS,
  DEFAULT_PHOTO_DURATION_MS,
} from '../engine/timeline';
import { decodeAudioMetadata, loadPhotoAsset } from '../engine/mediaLoader';
import {
  createEmptyHistoryMeta,
  pushHistory,
  redoHistory,
  undoHistory,
  type HistoryMeta,
} from '../engine/history';
import type {
  AspectRatio,
  AudioClip,
  FitMode,
  LoadedPhotoAsset,
  PhotoItem,
  ProjectHistory,
  ProjectRecord,
  ProjectState,
  TransitionType,
} from '../types/project';
import {
  clearDraftStorage,
  loadMediaBlob,
  saveMediaBlob,
} from '../storage/draftStore';
import {
  listProjects,
  pruneOrphanMedia,
  saveProjectRecord,
} from '../storage/projectDb';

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

export function useProjectStore(
  projectRecord: ProjectRecord | null,
  onProjectSaved?: (record: ProjectRecord) => void,
) {
  const [state, dispatch] = useReducer(projectReducer, undefined, createInitialProjectState);
  const [history, setHistory] = useState<ProjectHistory>({ past: [], future: [] });
  const [assets, setAssets] = useState<Map<string, LoadedPhotoAsset>>(() => new Map());
  const [audioBlobs, setAudioBlobs] = useState<Map<string, Blob>>(() => new Map());
  const [hydrated, setHydrated] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const historyRef = useRef(history);
  historyRef.current = history;
  const historyMetaRef = useRef<HistoryMeta>(createEmptyHistoryMeta());
  const assetsRef = useRef(assets);
  assetsRef.current = assets;
  const audioBlobsRef = useRef(audioBlobs);
  audioBlobsRef.current = audioBlobs;
  const activeRecordRef = useRef<ProjectRecord | null>(projectRecord);
  activeRecordRef.current = projectRecord;
  const onProjectSavedRef = useRef(onProjectSaved);
  onProjectSavedRef.current = onProjectSaved;

  const projectId = projectRecord?.id ?? null;

  const ensureMediaLoaded = useCallback(async (targetState: ProjectState) => {
    const newAssets: Array<[string, LoadedPhotoAsset]> = [];
    for (const photo of targetState.photos) {
      if (assetsRef.current.has(photo.mediaId)) continue;
      if (newAssets.some(([id]) => id === photo.mediaId)) continue;
      const blob = await loadMediaBlob(photo.mediaId);
      if (!blob) continue;
      try {
        const loaded = await loadPhotoAsset(photo.mediaId, blob);
        newAssets.push([photo.mediaId, loaded]);
      } catch {
        // Ignore unreadable blob
      }
    }

    const newAudio: Array<[string, Blob]> = [];
    for (const clip of targetState.audioClips) {
      if (audioBlobsRef.current.has(clip.mediaId)) continue;
      if (newAudio.some(([id]) => id === clip.mediaId)) continue;
      const blob = await loadMediaBlob(clip.mediaId);
      if (blob) {
        newAudio.push([clip.mediaId, blob]);
      }
    }

    if (newAssets.length > 0) {
      setAssets((prev) => {
        const next = new Map(prev);
        for (const [id, asset] of newAssets) {
          next.set(id, asset);
        }
        return next;
      });
    }
    if (newAudio.length > 0) {
      setAudioBlobs((prev) => {
        const next = new Map(prev);
        for (const [id, blob] of newAudio) {
          next.set(id, blob);
        }
        return next;
      });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setHydrated(false);
    historyMetaRef.current = createEmptyHistoryMeta();

    for (const asset of assetsRef.current.values()) {
      asset.bitmap.close();
    }
    setAssets(new Map());
    setAudioBlobs(new Map());

    const rec = activeRecordRef.current;
    if (!rec) {
      dispatch({ type: 'RESET' });
      setHistory({ past: [], future: [] });
      setHydrated(true);
      return;
    }

    const initialState = rec.state;
    const initialHistory = rec.history ?? { past: [], future: [] };
    dispatch({ type: 'HYDRATE', state: initialState });
    setHistory(initialHistory);

    (async () => {
      try {
        const nextAssets = new Map<string, LoadedPhotoAsset>();
        for (const photo of initialState.photos) {
          if (nextAssets.has(photo.mediaId)) continue;
          const blob = await loadMediaBlob(photo.mediaId);
          if (!blob) continue;
          try {
            const loaded = await loadPhotoAsset(photo.mediaId, blob);
            nextAssets.set(photo.mediaId, loaded);
          } catch {
            // Skip unreadable image blob
          }
        }

        const nextAudioBlobs = new Map<string, Blob>();
        for (const clip of initialState.audioClips) {
          if (nextAudioBlobs.has(clip.mediaId)) continue;
          const blob = await loadMediaBlob(clip.mediaId);
          if (blob) {
            nextAudioBlobs.set(clip.mediaId, blob);
          }
        }

        if (cancelled) {
          for (const asset of nextAssets.values()) asset.bitmap.close();
          return;
        }

        setAssets(nextAssets);
        setAudioBlobs(nextAudioBlobs);
      } catch {
        // Ignore IndexedDB transient failure
      } finally {
        if (!cancelled) {
          setHydrated(true);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const persistCurrentRecord = useCallback(
    (nextState: ProjectState, nextHistory: ProjectHistory, pruneIfDropped = false) => {
      const rec = activeRecordRef.current;
      if (!rec) return;
      const updated: ProjectRecord = {
        ...rec,
        updatedAt: Date.now(),
        state: nextState,
        history: nextHistory,
      };
      activeRecordRef.current = updated;
      onProjectSavedRef.current?.(updated);
      saveProjectRecord(updated)
        .then(() => {
          if (pruneIfDropped) {
            return listProjects().then(pruneOrphanMedia);
          }
          return undefined;
        })
        .catch(() => {});
    },
    [],
  );

  useEffect(() => {
    if (!hydrated || !activeRecordRef.current) return;
    const timer = window.setTimeout(() => {
      persistCurrentRecord(state, history);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state, history, hydrated, persistCurrentRecord]);

  useEffect(() => {
    const flushNow = () => {
      if (hydrated && activeRecordRef.current) {
        persistCurrentRecord(stateRef.current, historyRef.current);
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
  }, [hydrated, persistCurrentRecord]);

  const commitStateChange = useCallback(
    (action: ProjectAction, coalesceKey?: string) => {
      const prevState = stateRef.current;
      const nextState = projectReducer(prevState, action);
      if (nextState === prevState) return;

      const hadFuture = historyRef.current.future.length > 0;
      const wasAtCap = historyRef.current.past.length >= 100;
      const pushed = pushHistory(historyRef.current, prevState, nextState, {
        coalesceKey,
        meta: historyMetaRef.current,
      });
      historyMetaRef.current = pushed.meta;
      historyRef.current = pushed.history;
      stateRef.current = nextState;

      dispatch({ type: 'HYDRATE', state: nextState });
      setHistory(pushed.history);

      if (hadFuture || wasAtCap) {
        persistCurrentRecord(nextState, pushed.history, true);
      }
    },
    [persistCurrentRecord],
  );

  const undo = useCallback(() => {
    const res = undoHistory(historyRef.current, stateRef.current);
    if (!res) return;
    historyMetaRef.current = createEmptyHistoryMeta();
    historyRef.current = res.history;
    stateRef.current = res.state;
    dispatch({ type: 'HYDRATE', state: res.state });
    setHistory(res.history);
    void ensureMediaLoaded(res.state);
    persistCurrentRecord(res.state, res.history);
  }, [ensureMediaLoaded, persistCurrentRecord]);

  const redo = useCallback(() => {
    const res = redoHistory(historyRef.current, stateRef.current);
    if (!res) return;
    historyMetaRef.current = createEmptyHistoryMeta();
    historyRef.current = res.history;
    stateRef.current = res.state;
    dispatch({ type: 'HYDRATE', state: res.state });
    setHistory(res.history);
    void ensureMediaLoaded(res.state);
    persistCurrentRecord(res.state, res.history);
  }, [ensureMediaLoaded, persistCurrentRecord]);

  const addPhotos = useCallback(
    async (files: File[]) => {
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
      commitStateChange({ type: 'APPEND_PHOTOS', photos: newItems });
      persistCurrentRecord(stateRef.current, historyRef.current, true);
    },
    [commitStateChange, persistCurrentRecord],
  );

  const reorderPhotos = useCallback(
    (fromIndex: number, toIndex: number) => {
      commitStateChange({ type: 'REORDER_PHOTOS', fromIndex, toIndex });
    },
    [commitStateChange],
  );

  const setPhotoDuration = useCallback(
    (photoId: string, durationMs: number) => {
      commitStateChange(
        { type: 'SET_PHOTO_DURATION', photoId, durationMs },
        `photo-duration:${photoId}`,
      );
    },
    [commitStateChange],
  );

  const applyDurationToAll = useCallback(
    (durationMs: number) => {
      commitStateChange({ type: 'APPLY_DURATION_ALL', durationMs });
    },
    [commitStateChange],
  );

  const removePhoto = useCallback(
    (photoId: string) => {
      commitStateChange({ type: 'REMOVE_PHOTO', photoId });
    },
    [commitStateChange],
  );

  const setTransition = useCallback(
    (photoId: string, transition: TransitionType) => {
      commitStateChange({ type: 'SET_TRANSITION', photoId, transition });
    },
    [commitStateChange],
  );

  const applyTransitionToAll = useCallback(
    (transition: TransitionType) => {
      commitStateChange({ type: 'APPLY_TRANSITION_ALL', transition });
    },
    [commitStateChange],
  );

  const addAudioClips = useCallback(
    async (files: File[]) => {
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
      commitStateChange({ type: 'APPEND_AUDIO_CLIPS', clips: newClips });
      persistCurrentRecord(stateRef.current, historyRef.current, true);
    },
    [commitStateChange, persistCurrentRecord],
  );

  const updateAudioClip = useCallback(
    (
      clipId: string,
      patch: Partial<Pick<AudioClip, 'trimStartMs' | 'trimEndMs' | 'volume' | 'fadeInMs' | 'fadeOutMs'>>,
    ) => {
      const keys = Object.keys(patch).sort().join(',');
      const isSliderPatch = keys === 'trimStartMs' || keys === 'trimEndMs' || keys === 'volume';
      commitStateChange(
        { type: 'UPDATE_AUDIO_CLIP', clipId, patch },
        isSliderPatch ? `audio:${clipId}:${keys}` : undefined,
      );
    },
    [commitStateChange],
  );

  const reorderAudioClips = useCallback(
    (fromIndex: number, toIndex: number) => {
      commitStateChange({ type: 'REORDER_AUDIO_CLIPS', fromIndex, toIndex });
    },
    [commitStateChange],
  );

  const removeAudioClip = useCallback(
    (clipId: string) => {
      commitStateChange({ type: 'REMOVE_AUDIO_CLIP', clipId });
    },
    [commitStateChange],
  );

  const setAspectRatio = useCallback(
    (aspectRatio: AspectRatio) => {
      commitStateChange({ type: 'SET_ASPECT_RATIO', aspectRatio });
    },
    [commitStateChange],
  );

  const setFitMode = useCallback(
    (fitMode: FitMode) => {
      commitStateChange({ type: 'SET_FIT_MODE', fitMode });
    },
    [commitStateChange],
  );

  const setLoopPhotos = useCallback(
    (loopPhotos: boolean) => {
      commitStateChange({ type: 'SET_LOOP_PHOTOS', loopPhotos });
    },
    [commitStateChange],
  );

  const resetProject = useCallback(async () => {
    for (const asset of assetsRef.current.values()) {
      asset.bitmap.close();
    }
    setAssets(new Map());
    setAudioBlobs(new Map());
    historyMetaRef.current = createEmptyHistoryMeta();
    const clean = createInitialProjectState();
    const emptyHist = { past: [], future: [] };
    stateRef.current = clean;
    historyRef.current = emptyHist;
    dispatch({ type: 'RESET' });
    setHistory(emptyHist);
    if (activeRecordRef.current) {
      persistCurrentRecord(clean, emptyHist, true);
    } else {
      await clearDraftStorage();
    }
  }, [persistCurrentRecord]);

  return {
    state,
    assets,
    audioBlobs,
    hydrated,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo,
    redo,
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
