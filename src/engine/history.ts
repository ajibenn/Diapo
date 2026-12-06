import type { ProjectHistory, ProjectState } from '../types/project';

export const MAX_HISTORY_STEPS = 100;
export const SLIDER_COALESCE_MS = 400;

export interface HistoryMeta {
  lastCoalesceKey: string | null;
  lastPushTimeMs: number;
}

export function createEmptyHistoryMeta(): HistoryMeta {
  return { lastCoalesceKey: null, lastPushTimeMs: 0 };
}

export function pushHistory(
  history: ProjectHistory,
  prevState: ProjectState,
  nextState: ProjectState,
  options?: {
    coalesceKey?: string;
    nowMs?: number;
    meta?: HistoryMeta;
  },
): { history: ProjectHistory; meta: HistoryMeta } {
  if (prevState === nextState) {
    return {
      history,
      meta: options?.meta ?? createEmptyHistoryMeta(),
    };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const coalesceKey = options?.coalesceKey ?? null;
  const prevMeta = options?.meta ?? createEmptyHistoryMeta();

  const shouldCoalesce =
    coalesceKey !== null &&
    prevMeta.lastCoalesceKey === coalesceKey &&
    nowMs - prevMeta.lastPushTimeMs <= SLIDER_COALESCE_MS &&
    history.past.length > 0;

  if (shouldCoalesce) {
    return {
      history: {
        past: history.past,
        future: [],
      },
      meta: {
        lastCoalesceKey: coalesceKey,
        lastPushTimeMs: nowMs,
      },
    };
  }

  const nextPast = [...history.past, prevState].slice(-MAX_HISTORY_STEPS);
  return {
    history: {
      past: nextPast,
      future: [],
    },
    meta: {
      lastCoalesceKey: coalesceKey,
      lastPushTimeMs: nowMs,
    },
  };
}

export function undoHistory(
  history: ProjectHistory,
  currentState: ProjectState,
): { state: ProjectState; history: ProjectHistory } | null {
  if (history.past.length === 0) {
    return null;
  }
  const previous = history.past[history.past.length - 1];
  return {
    state: previous,
    history: {
      past: history.past.slice(0, -1),
      future: [currentState, ...history.future].slice(0, MAX_HISTORY_STEPS),
    },
  };
}

export function redoHistory(
  history: ProjectHistory,
  currentState: ProjectState,
): { state: ProjectState; history: ProjectHistory } | null {
  if (history.future.length === 0) {
    return null;
  }
  const next = history.future[0];
  return {
    state: next,
    history: {
      past: [...history.past, currentState].slice(-MAX_HISTORY_STEPS),
      future: history.future.slice(1),
    },
  };
}
