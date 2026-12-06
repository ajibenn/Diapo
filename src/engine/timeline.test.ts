import { describe, expect, it } from 'vitest';
import {
  computeAudioGain,
  getAudioClipEffectiveDuration,
  getAudioTrackDuration,
  getEffectiveTransitionDuration,
  getPhotoTrackDuration,
  getTotalDuration,
  resolveFrameAtTime,
} from './timeline';

describe('timeline engine', () => {
  it('computes averaged transition duration bounded under 50% of shortest and capped at 1600ms', () => {
    const p1 = { id: '1', mediaId: 'm1', name: 'a.jpg', durationMs: 1000, transitionAfter: 'crossfade' as const };
    const p3 = { id: '2', mediaId: 'm2', name: 'b.jpg', durationMs: 3000, transitionAfter: 'crossfade' as const };
    const p5 = { id: '3', mediaId: 'm3', name: 'c.jpg', durationMs: 5000, transitionAfter: 'crossfade' as const };

    expect(getEffectiveTransitionDuration(p3, { ...p3, id: '4' })).toBe(1140);
    expect(getEffectiveTransitionDuration(p5, { ...p5, id: '5' })).toBe(1600);
    expect(getEffectiveTransitionDuration(p1, { ...p1, id: '6' })).toBe(380);
    expect(getEffectiveTransitionDuration(p1, p5)).toBe(460);
    expect(getEffectiveTransitionDuration({ ...p3, transitionAfter: 'none' }, p3)).toBe(0);
  });

  it('computes total duration as max(photoTrack, audioTrack) and returns black after last photo', () => {
    const photos = [
      { id: '1', mediaId: 'm1', name: 'a.jpg', durationMs: 3000, transitionAfter: 'crossfade' as const },
      { id: '2', mediaId: 'm2', name: 'b.jpg', durationMs: 3000, transitionAfter: 'none' as const },
    ];
    expect(getPhotoTrackDuration(photos)).toBe(4860);
    const clips = [{
      id: 'a1', mediaId: 'au1', name: 'song.mp3',
      sourceDurationMs: 20000, trimStartMs: 2000, trimEndMs: 10000,
      volume: 1, fadeInMs: 1500, fadeOutMs: 1500,
    }];
    expect(getAudioClipEffectiveDuration(clips[0])).toBe(8000);
    expect(getAudioTrackDuration(clips)).toBe(8000);
    expect(getTotalDuration({ aspectRatio: '9:16', fitMode: 'blur-fit', loopPhotos: false, photos, audioClips: clips })).toBe(8000);
    expect(resolveFrameAtTime(photos, 4860)).toEqual({ kind: 'black' });
    expect(resolveFrameAtTime(photos, 7000)).toEqual({ kind: 'black' });
  });

  it('resolves single frames and transitions accurately without overlap glitches', () => {
    const photos = [
      { id: '1', mediaId: 'm1', name: 'a.jpg', durationMs: 3000, transitionAfter: 'slide-left' as const },
      { id: '2', mediaId: 'm2', name: 'b.jpg', durationMs: 3000, transitionAfter: 'none' as const },
    ];
    expect(resolveFrameAtTime(photos, 1000)).toEqual({ kind: 'single', photoIndex: 0 });
    const mid = resolveFrameAtTime(photos, 2430);
    expect(mid.kind).toBe('transition');
    if (mid.kind === 'transition') {
      expect(mid.fromIndex).toBe(0);
      expect(mid.toIndex).toBe(1);
      expect(mid.type).toBe('slide-left');
      expect(mid.progress).toBeCloseTo(0.5, 2);
    }
    expect(resolveFrameAtTime(photos, 4000)).toEqual({ kind: 'single', photoIndex: 1 });
  });

  it('computes audio gain with fade-in and fade-out toward 0%', () => {
    const clip = {
      id: 'a1', mediaId: 'au1', name: 's.mp3',
      sourceDurationMs: 10000, trimStartMs: 0, trimEndMs: 6000,
      volume: 0.8, fadeInMs: 1500, fadeOutMs: 1500,
    };
    expect(computeAudioGain(clip, 0)).toBeCloseTo(0, 4);
    expect(computeAudioGain(clip, 750)).toBeCloseTo(0.4, 2);
    expect(computeAudioGain(clip, 3000)).toBeCloseTo(0.8, 4);
    expect(computeAudioGain(clip, 5250)).toBeCloseTo(0.4, 2);
    expect(computeAudioGain(clip, 6000)).toBeCloseTo(0, 4);
  });

  it('loops photos modulo photoTrackDuration when loopPhotos is true and returns black if empty', () => {
    const photos = [
      { id: '1', mediaId: 'm1', name: 'a.jpg', durationMs: 3000, transitionAfter: 'crossfade' as const },
      { id: '2', mediaId: 'm2', name: 'b.jpg', durationMs: 3000, transitionAfter: 'none' as const },
    ];
    // photoTrackDuration = 5400ms; at 6400ms looped time = 1000ms -> photo 0
    expect(resolveFrameAtTime(photos, 6400, true)).toEqual({ kind: 'single', photoIndex: 0 });
    // at 9400ms looped time = 4000ms -> photo 1
    expect(resolveFrameAtTime(photos, 9400, true)).toEqual({ kind: 'single', photoIndex: 1 });
    // empty photos never divides/mods by 0
    expect(resolveFrameAtTime([], 2000, true)).toEqual({ kind: 'empty' });
  });
});
