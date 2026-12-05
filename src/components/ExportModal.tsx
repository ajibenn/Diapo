import { useEffect, useRef, useState } from 'react';
import { Download, Share2, X } from 'lucide-react';
import type { LoadedPhotoAsset, ProjectState } from '../types/project';
import { exportProjectToMp4 } from '../engine/exporter';

interface ExportModalProps {
  state: ProjectState;
  assets: Map<string, LoadedPhotoAsset>;
  audioBlobs: Map<string, Blob>;
  onClose: () => void;
}

export function ExportModal({ state, assets, audioBlobs, onClose }: ExportModalProps) {
  const [progress, setProgress] = useState(0);
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputBlob, setOutputBlob] = useState<Blob | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    abortRef.current = controller;
    let createdUrl: string | null = null;

    (async () => {
      try {
        const blob = await exportProjectToMp4({
          state,
          assets,
          audioBlobs,
          onProgress: (ratio) => setProgress(ratio),
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        createdUrl = URL.createObjectURL(blob);
        setOutputBlob(blob);
        setOutputUrl(createdUrl);
      } catch (err) {
        if (controller.signal.aborted) return;
        setErrorMsg(err instanceof Error ? err.message : "Erreur pendant l'export vidéo.");
      }
    })();

    return () => {
      controller.abort();
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
      }
    };
  }, [state, assets, audioBlobs]);

  const handleCancel = () => {
    abortRef.current?.abort();
    onClose();
  };

  const canShareFile = (() => {
    if (!outputBlob || typeof navigator === 'undefined' || !navigator.share) return false;
    try {
      const file = new File([outputBlob], 'diapo.mp4', { type: 'video/mp4' });
      return navigator.canShare ? navigator.canShare({ files: [file] }) : true;
    } catch {
      return false;
    }
  })();

  const handleShare = async () => {
    if (!outputBlob || !navigator.share) return;
    try {
      const file = new File([outputBlob], 'diapo.mp4', { type: 'video/mp4' });
      await navigator.share({ files: [file], title: 'Diapo' });
    } catch {
      // User cancelled share sheet
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Export vidéo">
      <div className="modal-card">
        <div className="modal-header">
          <h2>Export MP4</h2>
          <button type="button" className="icon-btn" onClick={handleCancel} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>

        {errorMsg ? (
          <div className="modal-body">
            <p className="error-text">{errorMsg}</p>
            <button type="button" className="pill-btn" onClick={onClose}>
              Fermer
            </button>
          </div>
        ) : outputUrl ? (
          <div className="modal-body">
            <p className="success-text">Vidéo prête.</p>
            <div className="export-actions">
              <a className="primary-btn" href={outputUrl} download="diapo.mp4">
                <Download size={16} />
                <span>Enregistrer</span>
              </a>
              {canShareFile && (
                <button type="button" className="pill-btn" onClick={() => void handleShare()}>
                  <Share2 size={16} />
                  <span>Partager</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="modal-body">
            <p>Encodage en cours… {Math.round(progress * 100)} %</p>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
            <button type="button" className="pill-btn" onClick={handleCancel}>
              Annuler
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
