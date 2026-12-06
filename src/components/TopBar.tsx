import { ArrowLeft, Download, Redo2, Undo2 } from 'lucide-react';
import type { AspectRatio, FitMode } from '../types/project';

interface TopBarProps {
  projectName: string;
  aspectRatio: AspectRatio;
  fitMode: FitMode;
  canExport: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onBackToProjects: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onAspectRatioChange: (ratio: AspectRatio) => void;
  onFitModeChange: (mode: FitMode) => void;
  onExportClick: () => void;
}

const RATIOS: AspectRatio[] = ['9:16', '16:9', '1:1'];

export function TopBar({
  projectName,
  aspectRatio,
  fitMode,
  canExport,
  canUndo,
  canRedo,
  onBackToProjects,
  onUndo,
  onRedo,
  onAspectRatioChange,
  onFitModeChange,
  onExportClick,
}: TopBarProps) {
  return (
    <header className="top-bar">
      <div className="top-bar-row">
        <button
          type="button"
          className="icon-text-btn"
          onClick={onBackToProjects}
          aria-label="Projets"
        >
          <ArrowLeft size={15} />
          <span>Projets</span>
        </button>

        <span className="top-project-name" title={projectName}>
          {projectName}
        </span>

        <div className="undo-redo-group">
          <button
            type="button"
            className="icon-btn"
            disabled={!canUndo}
            onClick={onUndo}
            aria-label="Annuler"
            title="Annuler"
          >
            <Undo2 size={16} />
          </button>
          <button
            type="button"
            className="icon-btn"
            disabled={!canRedo}
            onClick={onRedo}
            aria-label="Rétablir"
            title="Rétablir"
          >
            <Redo2 size={16} />
          </button>
        </div>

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

      <div className="top-bar-row">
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
      </div>
    </header>
  );
}
