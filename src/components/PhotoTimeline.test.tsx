import '@testing-library/jest-dom/vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoTimeline } from './PhotoTimeline';
import type { LoadedPhotoAsset, PhotoItem } from '../types/project';

describe('PhotoTimeline touch drag-and-drop', () => {
  const originalPointerEvent = globalThis.PointerEvent;

  beforeEach(() => {
    vi.useFakeTimers();
    if (!globalThis.PointerEvent) {
      globalThis.PointerEvent = MouseEvent as unknown as typeof PointerEvent;
    }
  });
  afterEach(() => {
    vi.useRealTimers();
    globalThis.PointerEvent = originalPointerEvent;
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
        loopPhotos={false}
        selectedPhotoId={null}
        activeTransitionPhotoId={null}
        onAddPhotos={vi.fn(async () => {})}
        onToggleLoopPhotos={vi.fn()}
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

  it('renders a floating drag preview following pointer coordinates and removes it on drop', () => {
    const photos: PhotoItem[] = [
      { id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'crossfade' },
      { id: 'p2', mediaId: 'm2', name: '2.jpg', durationMs: 3000, transitionAfter: 'none' },
    ];

    const { container } = render(
      <PhotoTimeline
        photos={photos}
        assets={new Map<string, LoadedPhotoAsset>()}
        loopPhotos={false}
        selectedPhotoId={null}
        activeTransitionPhotoId={null}
        onAddPhotos={vi.fn(async () => {})}
        onToggleLoopPhotos={vi.fn()}
        onSelectPhoto={vi.fn()}
        onSelectTransition={vi.fn()}
        onReorderPhotos={vi.fn()}
      />,
    );

    const card1 = screen.getByRole('button', { name: 'Photo 1' });
    expect(container.querySelector('.drag-ghost')).toBeNull();

    fireEvent.pointerDown(card1, { pointerId: 1, clientX: 40, clientY: 180 });
    act(() => {
      vi.advanceTimersByTime(200);
    });

    const ghost = container.querySelector('.drag-ghost') as HTMLElement | null;
    expect(ghost).not.toBeNull();
    expect(ghost?.style.left).toBe('40px');
    expect(ghost?.style.top).toBe('180px');

    fireEvent.pointerMove(card1, { pointerId: 1, clientX: 145, clientY: 210 });
    expect(ghost?.style.left).toBe('145px');
    expect(ghost?.style.top).toBe('210px');

    fireEvent.pointerUp(card1, { pointerId: 1, clientX: 145, clientY: 210 });
    expect(container.querySelector('.drag-ghost')).toBeNull();
  });
});
