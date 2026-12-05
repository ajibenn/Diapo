import { describe, expect, it, vi } from 'vitest';
import { AudioPreviewController, computeAudioSchedule } from './audioPreview';
import type { AudioClip } from '../types/project';

describe('audioPreview schedule', () => {
  const clips: AudioClip[] = [
    {
      id: 'c1',
      mediaId: 'm1',
      name: 'intro.mp3',
      sourceDurationMs: 10000,
      trimStartMs: 1000,
      trimEndMs: 5000,
      volume: 1,
      fadeInMs: 1500,
      fadeOutMs: 1500,
    },
    {
      id: 'c2',
      mediaId: 'm2',
      name: 'suite.mp3',
      sourceDurationMs: 12000,
      trimStartMs: 2000,
      trimEndMs: 7000,
      volume: 0.8,
      fadeInMs: 1500,
      fadeOutMs: 1500,
    },
  ];

  it('schedules sequential clips cleanly from startAtMs = 0', () => {
    const schedule = computeAudioSchedule(clips, 0);
    expect(schedule).toHaveLength(2);
    expect(schedule[0]).toMatchObject({
      clipId: 'c1',
      mediaId: 'm1',
      delayMs: 0,
      offsetMs: 1000,
      playDurationMs: 4000,
      clipLocalStartMs: 0,
    });
    expect(schedule[1]).toMatchObject({
      clipId: 'c2',
      mediaId: 'm2',
      delayMs: 4000,
      offsetMs: 2000,
      playDurationMs: 5000,
      clipLocalStartMs: 0,
    });
  });

  it('skips past clips and trims offset when scrubbing mid-way into clip 2', () => {
    const schedule = computeAudioSchedule(clips, 5500);
    expect(schedule).toHaveLength(1);
    expect(schedule[0]).toMatchObject({
      clipId: 'c2',
      mediaId: 'm2',
      delayMs: 0,
      offsetMs: 3500,
      playDurationMs: 3500,
      clipLocalStartMs: 1500,
    });
  });
});

describe('AudioPreviewController async cancellation & cache pruning', () => {
  it('cancels pending start if stop() is called while decodeAudioData is awaiting', async () => {
    let resolveDecode!: (buf: AudioBuffer) => void;
    const decodePromise = new Promise<AudioBuffer>((res) => {
      resolveDecode = res;
    });
    const sourceStartSpy = vi.fn();
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => {}),
      decodeAudioData: vi.fn(() => decodePromise),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        connect: vi.fn(),
        start: sourceStartSpy,
        stop: vi.fn(),
        disconnect: vi.fn(),
      })),
      createGain: vi.fn(() => ({
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      })),
      close: vi.fn(async () => {}),
    };

    const origAudioCtx = window.AudioContext;
    (window as unknown as { AudioContext: unknown }).AudioContext = vi.fn(() => fakeCtx);

    try {
      const ctrl = new AudioPreviewController();
      const clip: AudioClip = {
        id: 'c1',
        mediaId: 'm1',
        name: 'a.mp3',
        sourceDurationMs: 5000,
        trimStartMs: 0,
        trimEndMs: 5000,
        volume: 1,
        fadeInMs: 0,
        fadeOutMs: 0,
      };
      const blob = { arrayBuffer: async () => new ArrayBuffer(8) } as unknown as Blob;
      const startPromise = ctrl.start([clip], new Map([['m1', blob]]), 0);
      ctrl.stop();
      resolveDecode({ duration: 5 } as unknown as AudioBuffer);
      await startPromise;

      expect(sourceStartSpy).not.toHaveBeenCalled();
    } finally {
      window.AudioContext = origAudioCtx;
    }
  });

  it('prunes removed mediaIds from decoded AudioBuffer cache', async () => {
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      resume: vi.fn(async () => {}),
      decodeAudioData: vi.fn(async () => ({ duration: 5 }) as unknown as AudioBuffer),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      })),
      createGain: vi.fn(() => ({
        gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
        connect: vi.fn(),
      })),
      close: vi.fn(async () => {}),
    };
    const origAudioCtx = window.AudioContext;
    (window as unknown as { AudioContext: unknown }).AudioContext = vi.fn(() => fakeCtx);

    try {
      const ctrl = new AudioPreviewController();
      const clip: AudioClip = {
        id: 'c1',
        mediaId: 'm1',
        name: 'a.mp3',
        sourceDurationMs: 5000,
        trimStartMs: 0,
        trimEndMs: 5000,
        volume: 1,
        fadeInMs: 0,
        fadeOutMs: 0,
      };
      const blob = { arrayBuffer: async () => new ArrayBuffer(8) } as unknown as Blob;
      await ctrl.start([clip], new Map([['m1', blob]]), 0);
      ctrl.stop();

      ctrl.pruneCache(new Set(['m2']));
      await ctrl.start([clip], new Map([['m1', blob]]), 0);
      expect(fakeCtx.decodeAudioData).toHaveBeenCalledTimes(2);
    } finally {
      window.AudioContext = origAudioCtx;
    }
  });
});
