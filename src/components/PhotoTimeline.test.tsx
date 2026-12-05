import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoTimeline } from './PhotoTimeline';
import type { LoadedPhotoAsset, PhotoItem } from '../types/project';

describe('PhotoTimeline touch drag-and-drop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('suppresses trailing click after long-press drag and prevents context menu', () => {
    const onSelectPhoto = vi.fn();
    const onReorderPhotos = vi.fn();
    const photos: PhotoItem[] = [
      { id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'crossfade' },
      { id: 'p2', mediaId: 'm2', name: '2.jpg', durationMs: 3000, transitionAfter: 'none' },
    ];

    render(
      <PhotoTimeline
        photos={photos}
        assets={new Map<string, LoadedPhotoAsset>()}
        selectedPhotoId={null}
        activeTransitionPhotoId={null}
        onAddPhotos={vi.fn(async () => {})}
        onSelectPhoto={onSelectPhoto}
        onSelectTransition={vi.fn()}
        onReorderPhotos={onReorderPhotos}
      />,
    );

    const card1 = screen.getByRole('button', { name: 'Photo 1' });
    const card2 = screen.getByRole('button', { name: 'Photo 2' });

    const ctxEvt = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    card1.dispatchEvent(ctxEvt);
    expect(ctxEvt.defaultPrevented).toBe(true);

    const origElementFromPoint = document.elementFromPoint;
    document.elementFromPoint = vi.fn(() => card2);

    try {
      fireEvent.pointerDown(card1, { pointerId: 1, clientX: 10, clientY: 10 });
      act(() => {
        vi.advanceTimersByTime(200);
      });
      fireEvent.pointerMove(card1, { pointerId: 1, clientX: 120, clientY: 10 });
      fireEvent.pointerUp(card1, { pointerId: 1, clientX: 120, clientY: 10 });
      fireEvent.click(card1);

      expect(onReorderPhotos).toHaveBeenCalledWith(0, 1);
      expect(onSelectPhoto).not.toHaveBeenCalled();
    } finally {
      document.elementFromPoint = origElementFromPoint;
    }
  });
});
