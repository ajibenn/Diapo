import { describe, expect, it } from 'vitest';
import {
  analyzeImageData,
  pickTransitionForMetrics,
  suggestTransitions,
  type PhotoVisualMetrics,
} from './autoTransitions';
import type { LoadedPhotoAsset, PhotoItem } from '../types/project';

function makeMetrics(overrides: Partial<PhotoVisualMetrics>): PhotoVisualMetrics {
  return {
    aspect: 'portrait',
    brightness: 0.5,
    avgColor: [128, 128, 128],
    centerDetailRatio: 1.0,
    centerWarmRatio: 0.05,
    ...overrides,
  };
}

describe('autoTransitions analyzer & selector', () => {
  it('computes brightness, average color, and higher center detail/warmth on centered warm portraits', () => {
    const w = 32;
    const h = 32;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const inCenter = x >= 10 && x <= 21 && y >= 5 && y <= 20;
        if (inCenter) {
          // Warm skin-like tone with checkerboard edge detail
          const stripe = (x + y) % 2 === 0 ? 225 : 170;
          data[idx] = stripe;
          data[idx + 1] = Math.round(stripe * 0.72);
          data[idx + 2] = Math.round(stripe * 0.56);
        } else {
          // Uniform cool background
          data[idx] = 40;
          data[idx + 1] = 60;
          data[idx + 2] = 90;
        }
        data[idx + 3] = 255;
      }
    }

    const metrics = analyzeImageData(data, w, h, 1080, 1920);
    expect(metrics.aspect).toBe('portrait');
    expect(metrics.centerDetailRatio).toBeGreaterThan(1.3);
    expect(metrics.centerWarmRatio).toBeGreaterThan(0.2);
  });

  it('picks fade-black or blur-peak on large brightness jumps and iris-heart/circle on warm centered portraits', () => {
    const dark = makeMetrics({ brightness: 0.15, avgColor: [30, 30, 40] });
    const bright = makeMetrics({ brightness: 0.85, avgColor: [230, 230, 220] });
    expect(['fade-black', 'blur-peak']).toContain(pickTransitionForMetrics(dark, bright, []));

    const portrait = makeMetrics({ centerDetailRatio: 1.6, centerWarmRatio: 0.4 });
    const nextPortrait = makeMetrics({ centerDetailRatio: 1.5, centerWarmRatio: 0.35 });
    expect(['iris-heart', 'iris-circle', 'zoom-soft']).toContain(
      pickTransitionForMetrics(portrait, nextPortrait, []),
    );
  });

  it('picks gentle transitions for similar scenes and dynamic transitions for orientation/scene changes without repeating', () => {
    const a = makeMetrics({ aspect: 'portrait', brightness: 0.5, avgColor: [120, 130, 140] });
    const b = makeMetrics({ aspect: 'portrait', brightness: 0.52, avgColor: [125, 132, 138] });
    const gentle = pickTransitionForMetrics(a, b, []);
    expect(['crossfade', 'zoom-soft', 'blur-fade', 'blur-peak']).toContain(gentle);

    const c = makeMetrics({ aspect: 'landscape', brightness: 0.55, avgColor: [220, 80, 40] });
    const dynamic = pickTransitionForMetrics(b, c, [gentle]);
    expect(dynamic).not.toBe(gentle);
    expect(['curtain', 'slide-left', 'slide-right', 'flip', 'spin', 'wipe', 'iris-diamond', 'iris-hexagon', 'iris-star']).toContain(dynamic);
  });

  it('never repeats two consecutive transitions and handles missing assets safely in suggestTransitions', () => {
    const photos: PhotoItem[] = Array.from({ length: 8 }, (_, i) => ({
      id: `p${i}`,
      mediaId: `m${i}`,
      name: `${i}.jpg`,
      durationMs: 3000,
      transitionAfter: 'crossfade',
    }));
    const assets = new Map<string, LoadedPhotoAsset>();
    const map = suggestTransitions(photos, assets);

    const assigned = photos.slice(0, -1).map((p) => map[p.id]);
    expect(assigned).toHaveLength(7);
    for (let i = 1; i < assigned.length; i++) {
      expect(assigned[i]).not.toBe(assigned[i - 1]);
    }
  });

  it('spaces strong effects across multi-photo warm/scene sequences via suggestTransitions', () => {
    const strong = new Set(['iris-heart', 'iris-star', 'iris-diamond', 'iris-hexagon', 'spin', 'flip', 'curtain']);
    const photos: PhotoItem[] = Array.from({ length: 6 }, (_, i) => ({
      id: `p${i}`,
      mediaId: `m${i}`,
      name: `${i}.jpg`,
      durationMs: 3000,
      transitionAfter: 'crossfade',
    }));
    const assets = new Map<string, LoadedPhotoAsset>();
    for (let i = 0; i < 6; i++) {
      assets.set(`m${i}`, {
        mediaId: `m${i}`,
        bitmap: { width: i % 2 === 0 ? 1080 : 1920, height: i % 2 === 0 ? 1920 : 1080 } as unknown as ImageBitmap,
        blurredBg: {} as HTMLCanvasElement,
        width: i % 2 === 0 ? 1080 : 1920,
        height: i % 2 === 0 ? 1920 : 1080,
      });
    }
    const map = suggestTransitions(photos, assets);
    const seq = photos.slice(0, -1).map((p) => map[p.id]);
    for (let i = 1; i < seq.length; i++) {
      expect(seq[i]).not.toBe(seq[i - 1]);
      if (strong.has(seq[i])) {
        expect(strong.has(seq[i - 1])).toBe(false);
        if (i >= 2) expect(strong.has(seq[i - 2])).toBe(false);
      }
    }
  });
});
