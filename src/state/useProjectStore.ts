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
  | { type: 'APPLY_TRANSITIONS_MAP'; map: Record<string, TransitionType> }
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
    case 'APPLY_TRANSITIONS_MAP': {
      const changed = state.photos.some(
        (p) => action.map[p.id] && action.map[p.id] !== p.transitionAfter,
      );
      if (!changed) return state;
      return {
        ...state,
        photos: state.photos.map((p) =>
          action.map[p.id] ? { ...p, transitionAfter: action.map[p.id] } : p,
        ),
      };
    }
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
  const dirtyRef = useRef(false);
  const loadedRecordRef = useRef<ProjectRecord | null>(null);
  const activeProjectIdRef = useRef<string | null>(projectRecord?.id ?? null);
  activeProjectIdRef.current = projectRecord?.id ?? null;
  const onProjectSavedRef = useRef(onProjectSaved);
  onProjectSavedRef.current = onProjectSaved;

  const projectId = projectRecord?.id ?? null;

  const persistRecord = useCallback(
    (
      baseRecord: ProjectRecord,
      nextState: ProjectState,
      nextHistory: ProjectHistory,
      pruneIfDropped = false,
    ) => {
      dirtyRef.current = false;
      const updated: ProjectRecord = {
        ...baseRecord,
        updatedAt: Date.now(),
        state: nextState,
        history: nextHistory,
      };
      if (loadedRecordRef.current?.id === baseRecord.id) {
        loadedRecordRef.current = updated;
      }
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

  const flushPendingSave = useCallback(() => {
    const rec = loadedRecordRef.current;
    if (!rec || !dirtyRef.current) return;
    persistRecord(rec, stateRef.current, historyRef.current);
  }, [persistRecord]);

  const ensureMediaLoaded = useCallback(
    async (targetState: ProjectState, expectedProjectId: string | null) => {
      const newAssets: Array<[string, LoadedPhotoAsset]> = [];
      for (const photo of targetState.photos) {
        if (assetsRef.current.has(photo.mediaId)) continue;
        if (newAssets.some(([id]) => id === photo.mediaId)) continue;
        const blob = await loadMediaBlob(photo.mediaId);
        if (!blob) continue;
        try {
          const loaded = await loadPhotoAsset(photo.mediaId, blob);
          if (activeProjectIdRef.current !== expectedProjectId) {
            loaded.bitmap.close();
            for (const [, a] of newAssets) a.bitmap.close();
            return;
          }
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

      if (activeProjectIdRef.current !== expectedProjectId) {
        for (const [, a] of newAssets) a.bitmap.close();
        return;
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
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    setHydrated(false);
    dirtyRef.current = false;
    historyMetaRef.current = createEmptyHistoryMeta();

    for (const asset of assetsRef.current.values()) {
      asset.bitmap.close();
    }
    setAssets(new Map());
    setAudioBlobs(new Map());

    loadedRecordRef.current = projectRecord;
    if (!projectRecord) {
      dispatch({ type: 'RESET' });
      setHistory({ past: [], future: [] });
      setHydrated(true);
      return;
    }

    const initialState = projectRecord.state;
    const initialHistory = projectRecord.history ?? { past: [], future: [] };
    stateRef.current = initialState;
    historyRef.current = initialHistory;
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
            if (cancelled) {
              loaded.bitmap.close();
              for (const asset of nextAssets.values()) asset.bitmap.close();
              return;
            }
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
      flushPendingSave();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    if (!hydrated || !loadedRecordRef.current || !dirtyRef.current) return;
    const timer = window.setTimeout(() => {
      flushPendingSave();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [state, history, hydrated, flushPendingSave]);

  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) flushPendingSave();
    };
    window.addEventListener('pagehide', flushPendingSave);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushPendingSave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushPendingSave]);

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
      dirtyRef.current = true;

      dispatch({ type: 'HYDRATE', state: nextState });
      setHistory(pushed.history);

      if ((hadFuture || wasAtCap) && loadedRecordRef.current) {
        persistRecord(loadedRecordRef.current, nextState, pushed.history, true);
      }
    },
    [persistRecord],
  );

  const undo = useCallback(() => {
    const res = undoHistory(historyRef.current, stateRef.current);
    if (!res) return;
    historyMetaRef.current = createEmptyHistoryMeta();
    historyRef.current = res.history;
    stateRef.current = res.state;
    dirtyRef.current = true;
    dispatch({ type: 'HYDRATE', state: res.state });
    setHistory(res.history);
    void ensureMediaLoaded(res.state, activeProjectIdRef.current);
    if (loadedRecordRef.current) {
      persistRecord(loadedRecordRef.current, res.state, res.history);
    }
  }, [ensureMediaLoaded, persistRecord]);

  const redo = useCallback(() => {
    const res = redoHistory(historyRef.current, stateRef.current);
    if (!res) return;
    historyMetaRef.current = createEmptyHistoryMeta();
    historyRef.current = res.history;
    stateRef.current = res.state;
    dirtyRef.current = true;
    dispatch({ type: 'HYDRATE', state: res.state });
    setHistory(res.history);
    void ensureMediaLoaded(res.state, activeProjectIdRef.current);
    if (loadedRecordRef.current) {
      persistRecord(loadedRecordRef.current, res.state, res.history);
    }
  }, [ensureMediaLoaded, persistRecord]);

  const addPhotos = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const startProjectId = activeProjectIdRef.current;
      const decoded: Array<{ mediaId: string; file: File; asset: LoadedPhotoAsset }> = [];

      for (const file of files) {
        const mediaId = generateId();
        try {
          const asset = await loadPhotoAsset(mediaId, file);
          if (activeProjectIdRef.current !== startProjectId) {
            asset.bitmap.close();
            for (const item of decoded) item.asset.bitmap.close();
            return;
          }
          decoded.push({ mediaId, file, asset });
        } catch {
          // Skip unreadable/corrupted image
        }
      }

      if (decoded.length === 0) return;

      for (const item of decoded) {
        await saveMediaBlob(item.mediaId, item.file);
      }

      if (activeProjectIdRef.current !== startProjectId) {
        for (const item of decoded) item.asset.bitmap.close();
        listProjects().then(pruneOrphanMedia).catch(() => {});
        return;
      }

      const newItems: PhotoItem[] = decoded.map((item) => ({
        id: generateId(),
        mediaId: item.mediaId,
        name: item.file.name || 'photo.jpg',
        durationMs: DEFAULT_PHOTO_DURATION_MS,
        transitionAfter: 'crossfade',
      }));

      setAssets((prev) => {
        const next = new Map(prev);
        for (const item of decoded) {
          next.set(item.mediaId, item.asset);
        }
        return next;
      });
      commitStateChange({ type: 'APPEND_PHOTOS', photos: newItems });
      if (loadedRecordRef.current) {
        persistRecord(loadedRecordRef.current, stateRef.current, historyRef.current, true);
      }
    },
    [commitStateChange, persistRecord],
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

  const applyTransitionsMap = useCallback(
    (map: Record<string, TransitionType>) => {
      commitStateChange({ type: 'APPLY_TRANSITIONS_MAP', map });
    },
    [commitStateChange],
  );

  const addAudioClips = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const startProjectId = activeProjectIdRef.current;
      const decoded: Array<{ mediaId: string; file: File; durationMs: number }> = [];

      for (const file of files) {
        const mediaId = generateId();
        try {
          const { durationMs } = await decodeAudioMetadata(file);
          if (activeProjectIdRef.current !== startProjectId) {
            return;
          }
          decoded.push({ mediaId, file, durationMs });
        } catch {
          // Skip unsupported/corrupted audio file
        }
      }

      if (decoded.length === 0) return;

      for (const item of decoded) {
        await saveMediaBlob(item.mediaId, item.file);
      }

      if (activeProjectIdRef.current !== startProjectId) {
        listProjects().then(pruneOrphanMedia).catch(() => {});
        return;
      }

      const newClips: AudioClip[] = decoded.map((item) => {
        const safeFade = Math.min(DEFAULT_AUDIO_FADE_MS, Math.floor(item.durationMs / 3));
        return {
          id: generateId(),
          mediaId: item.mediaId,
          name: item.file.name || 'musique.mp3',
          sourceDurationMs: item.durationMs,
          trimStartMs: 0,
          trimEndMs: item.durationMs,
          volume: 1,
          fadeInMs: safeFade,
          fadeOutMs: safeFade,
        };
      });

      setAudioBlobs((prev) => {
        const next = new Map(prev);
        for (const item of decoded) {
          next.set(item.mediaId, item.file);
        }
        return next;
      });
      commitStateChange({ type: 'APPEND_AUDIO_CLIPS', clips: newClips });
      if (loadedRecordRef.current) {
        persistRecord(loadedRecordRef.current, stateRef.current, historyRef.current, true);
      }
    },
    [commitStateChange, persistRecord],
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
    if (loadedRecordRef.current) {
      persistRecord(loadedRecordRef.current, clean, emptyHist, true);
    } else {
      await clearDraftStorage();
    }
  }, [persistRecord]);

  return {
    state,
    assets,
    audioBlobs,
    hydrated,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    undo,
    redo,
    flushPendingSave,
    addPhotos,
    reorderPhotos,
    setPhotoDuration,
    applyDurationToAll,
    removePhoto,
    setTransition,
    applyTransitionToAll,
    applyTransitionsMap,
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
