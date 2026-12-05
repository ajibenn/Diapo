import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PreviewPlayer } from './PreviewPlayer';
import * as renderer from '../engine/renderer';
import type { LoadedPhotoAsset, ProjectState } from '../types/project';

describe('PreviewPlayer render efficiency & async safety', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancelRaf = globalThis.cancelAnimationFrame;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancelRaf;
  });

  it('renders only once per animation frame tick during playback', async () => {
    let rafCb: FrameRequestCallback | null = null;
    globalThis.requestAnimationFrame = vi.fn((cb: FrameRequestCallback) => {
      rafCb = cb;
      return 1;
    });
    globalThis.cancelAnimationFrame = vi.fn();

    const getCtxSpy = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as CanvasRenderingContext2D);
    const renderSpy = vi.spyOn(renderer, 'renderFrame').mockImplementation(() => {});
    const state: ProjectState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      photos: [{ id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'none' }],
      audioClips: [],
    };

    try {
      render(
        <PreviewPlayer
          state={state}
          assets={new Map<string, LoadedPhotoAsset>()}
          audioBlobs={new Map()}
        />,
      );

      renderSpy.mockClear();

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Lecture' }));
      });

      expect(rafCb).not.toBeNull();
      renderSpy.mockClear();

      await act(async () => {
        rafCb!(performance.now() + 16);
      });

      expect(renderSpy).toHaveBeenCalledTimes(1);
    } finally {
      getCtxSpy.mockRestore();
    }
  });
});
