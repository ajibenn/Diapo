import { ArrowLeft, ArrowRight, Trash2, X } from 'lucide-react';
import type { PhotoItem } from '../types/project';

interface PhotoInspectorProps {
  photo: PhotoItem;
  index: number;
  totalPhotos: number;
  onSetDuration: (durationMs: number) => void;
  onApplyAll: (durationMs: number) => void;
  onMove: (toIndex: number) => void;
  onRemove: () => void;
  onClose: () => void;
}

export function PhotoInspector({
  photo,
  index,
  totalPhotos,
  onSetDuration,
  onApplyAll,
  onMove,
  onRemove,
  onClose,
}: PhotoInspectorProps) {
  return (
    <div className="inspector-panel" role="dialog" aria-label={`Réglages photo ${index + 1}`}>
      <div className="inspector-header">
        <span>Photo {index + 1} — {(photo.durationMs / 1000).toFixed(1)} s</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <X size={16} />
        </button>
      </div>

      <div className="inspector-row">
        <label htmlFor="photo-duration-range">Durée</label>
        <input
          id="photo-duration-range"
          type="range"
          min={1000}
          max={10000}
          step={500}
          value={photo.durationMs}
          onChange={(e) => onSetDuration(Number(e.target.value))}
        />
      </div>

      <div className="inspector-actions">
        {totalPhotos > 1 && (
          <>
            <button
              type="button"
              className="icon-btn"
              disabled={index === 0}
              onClick={() => onMove(index - 1)}
              aria-label="Déplacer à gauche"
            >
              <ArrowLeft size={14} />
            </button>
            <button
              type="button"
              className="icon-btn"
              disabled={index === totalPhotos - 1}
              onClick={() => onMove(index + 1)}
              aria-label="Déplacer à droite"
            >
              <ArrowRight size={14} />
            </button>
          </>
        )}
        <button type="button" className="pill-btn" onClick={() => onApplyAll(photo.durationMs)}>
          Appliquer à toutes
        </button>
        <button type="button" className="pill-btn danger" onClick={onRemove}>
          <Trash2 size={14} />
          <span>Supprimer</span>
        </button>
      </div>
    </div>
  );
}
