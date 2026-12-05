import { describe, expect, it } from 'vitest';
import { computeAudioSchedule } from './audioPreview';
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
