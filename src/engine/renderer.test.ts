import { describe, expect, it, vi } from 'vitest';
import { getOutputDimensions, renderFrame, traceIrisPath } from './renderer';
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
        expect(ctx.filter).toBe('none');
        expect(ctx.drawImage).toHaveBeenCalled();
      }
    }
  });

  it('handles missing fromAsset or toAsset during transitions safely', () => {
    const onlyTo = new Map([['m2', createFakeAsset('m2')]]);
    const onlyFrom = new Map([['m1', createFakeAsset('m1')]]);
    const state: ProjectState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      loopPhotos: false,
      photos: [
        { id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'curtain' },
        { id: 'p2', mediaId: 'm2', name: '2.jpg', durationMs: 3000, transitionAfter: 'none' },
      ],
      audioClips: [],
    };
    const ctx1 = createMockCtx();
    renderFrame(ctx1 as unknown as CanvasRenderingContext2D, state, 2700, onlyTo);
    expect(ctx1.getSaveBalance()).toBe(0);
    expect(ctx1.drawImage).toHaveBeenCalled();

    const ctx2 = createMockCtx();
    renderFrame(ctx2 as unknown as CanvasRenderingContext2D, state, 2700, onlyFrom);
    expect(ctx2.getSaveBalance()).toBe(0);
    expect(ctx2.drawImage).toHaveBeenCalled();
  });

  it('encloses all 4 frame corners and edge midpoints at p = 1 for every iris shape', () => {
    // Trace iris path using a recording path context and test point-in-polygon via ray casting
    type Pt = { x: number; y: number };
    const recordPolygon = (
      shape: 'iris-circle' | 'iris-heart' | 'iris-star' | 'iris-diamond' | 'iris-hexagon',
      cx: number,
      cy: number,
      width: number,
      height: number,
    ): Pt[] => {
      const pts: Pt[] = [];
      let cur: Pt = { x: 0, y: 0 };
      const fakePathCtx = {
        beginPath: () => {
          pts.length = 0;
        },
        moveTo: (x: number, y: number) => {
          cur = { x, y };
          pts.push(cur);
        },
        lineTo: (x: number, y: number) => {
          cur = { x, y };
          pts.push(cur);
        },
        arc: (x: number, y: number, r: number) => {
          for (let i = 0; i <= 64; i++) {
            const a = (Math.PI * 2 * i) / 64;
            pts.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r });
          }
        },
        bezierCurveTo: (cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number) => {
          const p0 = cur;
          for (let i = 1; i <= 32; i++) {
            const t = i / 32;
            const mt = 1 - t;
            pts.push({
              x: mt ** 3 * p0.x + 3 * mt ** 2 * t * cp1x + 3 * mt * t ** 2 * cp2x + t ** 3 * x,
              y: mt ** 3 * p0.y + 3 * mt ** 2 * t * cp1y + 3 * mt * t ** 2 * cp2y + t ** 3 * y,
            });
          }
          cur = { x, y };
        },
        closePath: () => {},
      };
      traceIrisPath(fakePathCtx as unknown as CanvasRenderingContext2D, shape, cx, cy, width, height, 1);
      return pts;
    };

    const pointInPoly = (pt: Pt, poly: Pt[]) => {
      let inside = false;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        const xi = poly[i].x;
        const yi = poly[i].y;
        const xj = poly[j].x;
        const yj = poly[j].y;
        if ((yi > pt.y) !== (yj > pt.y) && pt.x < ((xj - xi) * (pt.y - yi)) / (yj - yi) + xi) {
          inside = !inside;
        }
      }
      return inside;
    };

    const shapes = ['iris-circle', 'iris-heart', 'iris-star', 'iris-diamond', 'iris-hexagon'] as const;
    const ratios = ['9:16', '16:9', '1:1'] as const;
    for (const ratio of ratios) {
      const { width, height } = getOutputDimensions(ratio);
      const testPoints: Pt[] = [
        { x: 0, y: 0 },
        { x: width, y: 0 },
        { x: 0, y: height },
        { x: width, y: height },
        { x: width / 2, y: 0 },
        { x: width / 2, y: height },
      ];
      for (const shape of shapes) {
        const poly = recordPolygon(shape, width / 2, height / 2, width, height);
        for (const pt of testPoints) {
          expect(pointInPoly(pt, poly), `${shape} ${ratio} point (${pt.x},${pt.y})`).toBe(true);
        }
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
