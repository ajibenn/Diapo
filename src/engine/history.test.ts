import { describe, expect, it } from 'vitest';
import { MAX_HISTORY_STEPS, pushHistory, redoHistory, undoHistory } from './history';
import type { ProjectHistory, ProjectState } from '../types/project';

function makeState(durationMs: number): ProjectState {
  return {
    aspectRatio: '9:16',
    fitMode: 'blur-fit',
    loopPhotos: false,
    photos: [{ id: 'p1', mediaId: 'm1', name: 'a.jpg', durationMs, transitionAfter: 'crossfade' }],
    audioClips: [],
  };
}

describe('history engine', () => {
  it('caps past history to 100 steps and clears future on new edit', () => {
    let history: ProjectHistory = { past: [], future: [makeState(9000)] };
    let meta = { lastCoalesceKey: null as string | null, lastPushTimeMs: 0 };

    for (let i = 0; i < 120; i++) {
      const res = pushHistory(history, makeState(1000 + i), makeState(1001 + i), {
        nowMs: i * 1000,
        meta,
      });
      history = res.history;
      meta = res.meta;
    }

    expect(history.past).toHaveLength(MAX_HISTORY_STEPS);
    expect(MAX_HISTORY_STEPS).toBe(100);
    expect(history.past[0].photos[0].durationMs).toBe(1020);
    expect(history.future).toHaveLength(0);
  });

  it('undoes and redoes states cleanly and returns null at boundaries', () => {
    const s0 = makeState(3000);
    const s1 = makeState(4000);
    const s2 = makeState(5000);

    let history: ProjectHistory = { past: [], future: [] };
    history = pushHistory(history, s0, s1).history;
    history = pushHistory(history, s1, s2).history;

    const u1 = undoHistory(history, s2);
    expect(u1?.state.photos[0].durationMs).toBe(4000);
    const u2 = undoHistory(u1!.history, u1!.state);
    expect(u2?.state.photos[0].durationMs).toBe(3000);
    expect(undoHistory(u2!.history, u2!.state)).toBeNull();

    const r1 = redoHistory(u2!.history, u2!.state);
    expect(r1?.state.photos[0].durationMs).toBe(4000);
    const r2 = redoHistory(r1!.history, r1!.state);
    expect(r2?.state.photos[0].durationMs).toBe(5000);
    expect(redoHistory(r2!.history, r2!.state)).toBeNull();
  });

  it('coalesces continuous slider movements within 400ms into one undo step', () => {
    const initial = makeState(3000);
    let current = initial;
    let history: ProjectHistory = { past: [], future: [] };
    let meta = { lastCoalesceKey: null as string | null, lastPushTimeMs: 0 };

    const steps = [3500, 4000, 4500, 5000, 5500];
    steps.forEach((dur, idx) => {
      const next = makeState(dur);
      const res = pushHistory(history, current, next, {
        coalesceKey: 'photo-duration:p1',
        nowMs: 1000 + idx * 80,
        meta,
      });
      history = res.history;
      meta = res.meta;
      current = next;
    });

    expect(history.past).toHaveLength(1);
    const undone = undoHistory(history, current);
    expect(undone?.state.photos[0].durationMs).toBe(3000);
  });
});
