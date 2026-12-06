import { describe, expect, it, vi } from 'vitest';
import { getOutputDimensions, renderFrame } from './renderer';
import { computeScaledSize } from './mediaLoader';
import type { LoadedPhotoAsset, ProjectState, TransitionType } from '../types/project';

function createMockCtx() {
  let saveDepth = 0;
  let maxDepth = 0;
  const ctx = {
    canvas: { width: 1080, height: 1920 },
    fillStyle: '#000000',
    globalAlpha: 1,
    filter: 'none',
    save: vi.fn(() => {
      saveDepth++;
      maxDepth = Math.max(maxDepth, saveDepth);
    }),
    restore: vi.fn(() => {
      saveDepth--;
    }),
    fillRect: vi.fn(),
    drawImage: vi.fn(),
    translate: vi.fn(),
    scale: vi.fn(),
    beginPath: vi.fn(),
    rect: vi.fn(),
    arc: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    closePath: vi.fn(),
    clip: vi.fn(),
    rotate: vi.fn(),
    getSaveBalance: () => saveDepth,
    getMaxDepth: () => maxDepth,
  };
  return ctx;
}

function createFakeAsset(mediaId: string): LoadedPhotoAsset {
  const fakeBitmap = { width: 1600, height: 1200, close: vi.fn() } as unknown as ImageBitmap;
  const fakeBg = { width: 160, height: 120 } as unknown as HTMLCanvasElement;
  return {
    mediaId,
    bitmap: fakeBitmap,
    blurredBg: fakeBg,
    width: 1600,
    height: 1200,
  };
}

describe('renderer & mediaLoader', () => {
  it('returns exact 1080p dimensions for each aspect ratio', () => {
    expect(getOutputDimensions('9:16')).toEqual({ width: 1080, height: 1920 });
    expect(getOutputDimensions('16:9')).toEqual({ width: 1920, height: 1080 });
    expect(getOutputDimensions('1:1')).toEqual({ width: 1080, height: 1080 });
  });

  it('scales oversized photos to max 1920px while keeping smaller photos untouched', () => {
    expect(computeScaledSize(4000, 3000, 1920)).toEqual({ width: 1920, height: 1440 });
    expect(computeScaledSize(3000, 4000, 1920)).toEqual({ width: 1440, height: 1920 });
    expect(computeScaledSize(1200, 800, 1920)).toEqual({ width: 1200, height: 800 });
  });

  it('draws pure black on empty timeline and after photo track ends', () => {
    const ctx = createMockCtx();
    const emptyState: ProjectState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      loopPhotos: false,
      photos: [],
      audioClips: [],
    };
    renderFrame(ctx as unknown as CanvasRenderingContext2D, emptyState, 0, new Map());
    expect(ctx.fillStyle).toBe('#000000');
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1080, 1920);

    const ctx2 = createMockCtx();
    const state: ProjectState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      loopPhotos: false,
      photos: [
        { id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'none' },
      ],
      audioClips: [],
    };
    const assets = new Map([['m1', createFakeAsset('m1')]]);
    renderFrame(ctx2 as unknown as CanvasRenderingContext2D, state, 3500, assets);
    expect(ctx2.fillStyle).toBe('#000000');
    expect(ctx2.fillRect).toHaveBeenCalledWith(0, 0, 1080, 1920);
    expect(ctx2.drawImage).not.toHaveBeenCalled();
  });

  it('renders all 17 transition types cleanly across start/mid/end with balanced ctx save/restore', () => {
    const transitions: TransitionType[] = [
      'none',
      'crossfade',
      'fade-black',
      'slide-left',
      'slide-right',
      'zoom-soft',
      'blur-fade',
      'wipe',
      'spin',
      'flip',
      'curtain',
      'blur-peak',
      'iris-circle',
      'iris-heart',
      'iris-star',
      'iris-diamond',
      'iris-hexagon',
    ];
    const assets = new Map([
      ['m1', createFakeAsset('m1')],
      ['m2', createFakeAsset('m2')],
    ]);

    for (const transition of transitions) {
      for (const timeMs of [2400, 2700, 2999]) {
        const ctx = createMockCtx();
        const state: ProjectState = {
          aspectRatio: '9:16',
          fitMode: 'blur-fit',
          loopPhotos: false,
          photos: [
            { id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: transition },
            { id: 'p2', mediaId: 'm2', name: '2.jpg', durationMs: 3000, transitionAfter: 'none' },
          ],
          audioClips: [],
        };
        renderFrame(ctx as unknown as CanvasRenderingContext2D, state, timeMs, assets);
        expect(ctx.getSaveBalance()).toBe(0);
        expect(ctx.drawImage).toHaveBeenCalled();
      }
    }
  });

  it('loops back to first photo after photo track ends when loopPhotos is true', () => {
    const ctx = createMockCtx();
    const state = {
      aspectRatio: '9:16' as const,
      fitMode: 'blur-fit' as const,
      loopPhotos: true,
      photos: [
        { id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'none' as const },
      ],
      audioClips: [],
    };
    const assets = new Map([['m1', createFakeAsset('m1')]]);
    renderFrame(ctx as unknown as CanvasRenderingContext2D, state, 4000, assets);
    expect(ctx.drawImage).toHaveBeenCalled();
  });
});
