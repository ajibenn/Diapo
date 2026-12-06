import { useEffect, useRef, useState } from 'react';
import { ArrowLeftRight, Plus, Repeat, Wand2 } from 'lucide-react';
import type { LoadedPhotoAsset, PhotoItem, TransitionType } from '../types/project';

interface PhotoTimelineProps {
  photos: PhotoItem[];
  assets: Map<string, LoadedPhotoAsset>;
  loopPhotos: boolean;
  selectedPhotoId: string | null;
  activeTransitionPhotoId: string | null;
  onAddPhotos: (files: File[]) => Promise<void>;
  onToggleLoopPhotos: (loop: boolean) => void;
  onAutoTransitions?: () => void;
  onSelectPhoto: (photoId: string) => void;
  onSelectTransition: (photoId: string) => void;
  onReorderPhotos: (fromIndex: number, toIndex: number) => void;
}

const TRANSITION_SHORT_LABEL: Record<TransitionType, string> = {
  none: 'Couper',
  crossfade: 'Fondu',
  'fade-black': 'Noir',
  'slide-left': '← Gliss.',
  'slide-right': 'Gliss. →',
  'zoom-soft': 'Zoom',
  'blur-fade': 'Flou',
  'blur-peak': 'Flou +',
  wipe: 'Balay.',
  curtain: 'Rideau',
  spin: 'Tourne',
  flip: 'Carte',
  'iris-circle': 'Rond',
  'iris-heart': 'Cœur',
  'iris-star': 'Étoile',
  'iris-diamond': 'Losange',
  'iris-hexagon': 'Hexa.',
};

function PhotoThumb({ asset, name }: { asset?: LoadedPhotoAsset; name: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !asset) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const size = 112;
    canvas.width = size;
    canvas.height = size;
    ctx.clearRect(0, 0, size, size);
    const scale = Math.max(size / asset.width, size / asset.height);
    const dw = asset.width * scale;
    const dh = asset.height * scale;
    ctx.drawImage(asset.bitmap, (size - dw) / 2, (size - dh) / 2, dw, dh);
  }, [asset]);

  return <canvas ref={canvasRef} className="thumb-canvas" aria-label={name} />;
}

export function PhotoTimeline({
  photos,
  assets,
  loopPhotos,
  selectedPhotoId,
  activeTransitionPhotoId,
  onAddPhotos,
  onToggleLoopPhotos,
  onAutoTransitions,
  onSelectPhoto,
  onSelectTransition,
  onReorderPhotos,
}: PhotoTimelineProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const dragStartRef = useRef<{ index: number; startX: number; startY: number; x: number; y: number } | null>(null);
  const draggingIndexRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);

  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [dragPos, setDragPos] = useState<{ x: number; y: number } | null>(null);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const onTouchMove = (e: TouchEvent) => {
      if (draggingIndexRef.current !== null && e.cancelable) {
        e.preventDefault();
      }
    };
    strip.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      strip.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    await onAddPhotos(Array.from(fileList));
    if (inputRef.current) inputRef.current.value = '';
  };

  const handlePointerDown = (index: number, e: React.PointerEvent<HTMLButtonElement>) => {
    clearLongPress();
    suppressNextClickRef.current = false;
    const target = e.currentTarget;
    const pointerId = e.pointerId;
    dragStartRef.current = {
      index,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
    };

    longPressTimerRef.current = window.setTimeout(() => {
      const current = dragStartRef.current;
      draggingIndexRef.current = index;
      suppressNextClickRef.current = true;
      setDraggingIndex(index);
      setHoverIndex(index);
      setDragPos({ x: current?.x ?? e.clientX, y: current?.y ?? e.clientY });
      try {
        target.setPointerCapture(pointerId);
      } catch {
        // Ignore capture failures on synthetic events
      }
    }, 180);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (draggingIndexRef.current === null) {
      if (dragStartRef.current) {
        const dx = Math.abs(e.clientX - dragStartRef.current.startX);
        const dy = Math.abs(e.clientY - dragStartRef.current.startY);
        if (dx > 8 || dy > 8) {
          clearLongPress();
          dragStartRef.current = null;
        } else {
          dragStartRef.current.x = e.clientX;
          dragStartRef.current.y = e.clientY;
        }
      }
      return;
    }

    setDragPos({ x: e.clientX, y: e.clientY });

    const elem =
      typeof document.elementFromPoint === 'function'
        ? document.elementFromPoint(e.clientX, e.clientY)
        : null;
    const itemEl = elem?.closest('[data-photo-index]') as HTMLElement | null;
    if (itemEl) {
      const idx = Number(itemEl.dataset.photoIndex);
      if (!Number.isNaN(idx)) {
        setHoverIndex(idx);
      }
    }
  };

  const finishDrag = () => {
    clearLongPress();
    const fromIdx = draggingIndexRef.current;
    if (fromIdx !== null && hoverIndex !== null && fromIdx !== hoverIndex) {
      onReorderPhotos(fromIdx, hoverIndex);
    }
    draggingIndexRef.current = null;
    setDraggingIndex(null);
    setHoverIndex(null);
    setDragPos(null);
    dragStartRef.current = null;
  };

  return (
    <section className="timeline-section" aria-label="Timeline des photos">
      <div className="section-header">
        <span className="section-title">Photos ({photos.length})</span>
        <div className="section-header-right">
          {photos.length > 1 && <span className="section-hint">Maintenir pour glisser</span>}
          {photos.length >= 2 && onAutoTransitions && (
            <button
              type="button"
              className="pill-btn accent loop-btn"
              onClick={onAutoTransitions}
              title="Choisir automatiquement des transitions adaptées aux photos"
            >
              <Wand2 size={12} />
              <span>Auto</span>
            </button>
          )}
          {photos.length > 0 && (
            <button
              type="button"
              className={`pill-btn loop-btn ${loopPhotos ? 'active' : ''}`}
              aria-pressed={loopPhotos}
              onClick={() => onToggleLoopPhotos(!loopPhotos)}
              title="Répéter les photos jusqu'à la fin de la musique"
            >
              <Repeat size={13} />
              <span>Boucler</span>
            </button>
          )}
        </div>
      </div>

      <div ref={stripRef} className="timeline-strip">
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => void handleFilesSelected(e.target.files)}
        />

        <button
          type="button"
          className="add-photo-btn"
          onClick={() => inputRef.current?.click()}
          aria-label="Ajouter des photos"
        >
          <Plus size={22} />
          <span>Photos</span>
        </button>

        {photos.map((photo, index) => {
          const isSelected = photo.id === selectedPhotoId;
          const isDragging = draggingIndex === index;
          const isDropTarget = draggingIndex !== null && hoverIndex === index && draggingIndex !== index;

          return (
            <div key={photo.id} className="timeline-node">
              <button
                type="button"
                data-photo-index={index}
                className={`photo-card ${isSelected ? 'selected' : ''} ${isDragging ? 'dragging' : ''} ${isDropTarget ? 'drop-target' : ''}`}
                aria-label={`Photo ${index + 1}`}
                onContextMenu={(e) => e.preventDefault()}
                onClick={() => {
                  if (suppressNextClickRef.current) {
                    suppressNextClickRef.current = false;
                    return;
                  }
                  if (draggingIndexRef.current === null) {
                    onSelectPhoto(photo.id);
                  }
                }}
                onPointerDown={(e) => handlePointerDown(index, e)}
                onPointerMove={handlePointerMove}
                onPointerUp={finishDrag}
                onPointerCancel={finishDrag}
              >
                <PhotoThumb asset={assets.get(photo.mediaId)} name={photo.name} />
                <span className="photo-badge">{(photo.durationMs / 1000).toFixed(1)}s</span>
              </button>

              {index < photos.length - 1 && (
                <button
                  type="button"
                  className={`transition-pill ${activeTransitionPhotoId === photo.id ? 'active' : ''}`}
                  aria-label={`Transition après photo ${index + 1}`}
                  onClick={() => onSelectTransition(photo.id)}
                >
                  <ArrowLeftRight size={12} />
                  <span>{TRANSITION_SHORT_LABEL[photo.transitionAfter]}</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {draggingIndex !== null && dragPos !== null && photos[draggingIndex] && (
        <div
          className="drag-ghost"
          style={{ left: `${dragPos.x}px`, top: `${dragPos.y}px` }}
          aria-hidden="true"
        >
          <PhotoThumb
            asset={assets.get(photos[draggingIndex].mediaId)}
            name={photos[draggingIndex].name}
          />
          <span className="photo-badge">
            {(photos[draggingIndex].durationMs / 1000).toFixed(1)}s
          </span>
        </div>
      )}
    </section>
  );
}
