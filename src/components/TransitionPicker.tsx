import { X } from 'lucide-react';
import type { TransitionType } from '../types/project';

interface TransitionPickerProps {
  current: TransitionType;
  onSelect: (transition: TransitionType) => void;
  onApplyAll: (transition: TransitionType) => void;
  onClose: () => void;
}

const TRANSITIONS: Array<{ id: TransitionType; label: string }> = [
  { id: 'none', label: 'Aucune' },
  { id: 'crossfade', label: 'Fondu enchaîné' },
  { id: 'fade-black', label: 'Fondu au noir' },
  { id: 'slide-left', label: 'Glissé gauche' },
  { id: 'slide-right', label: 'Glissé droite' },
  { id: 'zoom-soft', label: 'Zoom doux' },
  { id: 'blur-fade', label: 'Flou enchaîné' },
  { id: 'blur-peak', label: 'Flou franc' },
  { id: 'wipe', label: 'Balayage' },
  { id: 'curtain', label: 'Rideau' },
  { id: 'spin', label: 'Rotation' },
  { id: 'flip', label: 'Carte' },
  { id: 'iris-circle', label: 'Rond' },
  { id: 'iris-heart', label: 'Cœur' },
  { id: 'iris-star', label: 'Étoile' },
  { id: 'iris-diamond', label: 'Losange' },
  { id: 'iris-hexagon', label: 'Hexagone' },
];

export function TransitionPicker({
  current,
  onSelect,
  onApplyAll,
  onClose,
}: TransitionPickerProps) {
  return (
    <div className="inspector-panel" role="dialog" aria-label="Choix de transition">
      <div className="inspector-header">
        <span>Transition</span>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Fermer">
          <X size={16} />
        </button>
      </div>

      <div className="transition-grid">
        {TRANSITIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`pill-btn ${current === item.id ? 'active' : ''}`}
            onClick={() => onSelect(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="inspector-actions">
        <button type="button" className="pill-btn" onClick={() => onApplyAll(current)}>
          Appliquer à toutes
        </button>
      </div>
    </div>
  );
}
