import { useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import type { AspectRatio, FitMode } from '../types/project';

interface TopBarProps {
  aspectRatio: AspectRatio;
  fitMode: FitMode;
  canExport: boolean;
  hasContent: boolean;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  onFitModeChange: (mode: FitMode) => void;
  onReset: () => void;
  onExportClick: () => void;
}

const RATIOS: AspectRatio[] = ['9:16', '16:9', '1:1'];

export function TopBar({
  aspectRatio,
  fitMode,
  canExport,
  hasContent,
  onAspectRatioChange,
  onFitModeChange,
  onReset,
  onExportClick,
}: TopBarProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);

  const handleResetClick = () => {
    if (!hasContent) {
      onReset();
      return;
    }
    if (!confirmingReset) {
      setConfirmingReset(true);
      return;
    }
    setConfirmingReset(false);
    onReset();
  };

  return (
    <header className="top-bar">
      <div className="ratio-group" role="group" aria-label="Format vidéo">
        {RATIOS.map((ratio) => (
          <button
            key={ratio}
            type="button"
            className={`pill-btn ${aspectRatio === ratio ? 'active' : ''}`}
            onClick={() => onAspectRatioChange(ratio)}
          >
            {ratio}
          </button>
        ))}
      </div>

      <button
        type="button"
        className="pill-btn fit-btn"
        onClick={() => onFitModeChange(fitMode === 'blur-fit' ? 'cover' : 'blur-fit')}
        title="Mode de cadrage des photos"
      >
        {fitMode === 'blur-fit' ? 'Fond flouté' : 'Remplir'}
      </button>

      <div className="top-actions">
        <button
          type="button"
          className={`icon-text-btn ${confirmingReset ? 'danger' : ''}`}
          onClick={handleResetClick}
          onBlur={() => setConfirmingReset(false)}
          aria-label={confirmingReset ? 'Confirmer Nouveau' : 'Nouveau'}
        >
          <RotateCcw size={15} />
          <span>{confirmingReset ? 'Effacer ?' : 'Nouveau'}</span>
        </button>

        <button
          type="button"
          className="primary-btn"
          disabled={!canExport}
          onClick={onExportClick}
        >
          <Download size={15} />
          <span>Exporter</span>
        </button>
      </div>
    </header>
  );
}
