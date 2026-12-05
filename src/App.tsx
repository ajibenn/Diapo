import { useEffect, useRef, useState } from 'react';
import { getPhotoTrackDuration } from './engine/timeline';
import { useProjectStore } from './state/useProjectStore';
import { TopBar } from './components/TopBar';
import { PreviewPlayer } from './components/PreviewPlayer';
import { PhotoTimeline } from './components/PhotoTimeline';
import { PhotoInspector } from './components/PhotoInspector';
import { TransitionPicker } from './components/TransitionPicker';
import { AudioTrack } from './components/AudioTrack';
import { ExportModal } from './components/ExportModal';

interface AppProps {
  onBusyChange?: (busy: boolean) => void;
}

export default function App({ onBusyChange }: AppProps) {
  const {
    state,
    assets,
    audioBlobs,
    addPhotos,
    reorderPhotos,
    setPhotoDuration,
    applyDurationToAll,
    removePhoto,
    setTransition,
    applyTransitionToAll,
    addAudioClips,
    updateAudioClip,
    reorderAudioClips,
    removeAudioClip,
    setAspectRatio,
    setFitMode,
    setLoopPhotos,
    resetProject,
  } = useProjectStore();

  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [transitionPhotoId, setTransitionPhotoId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const hasInteractedRef = useRef(false);

  const selectedPhotoIndex = state.photos.findIndex((p) => p.id === selectedPhotoId);
  const selectedPhoto = selectedPhotoIndex >= 0 ? state.photos[selectedPhotoIndex] : null;
  const transitionPhoto = state.photos.find((p) => p.id === transitionPhotoId) ?? null;

  const photoTrackDurationMs = getPhotoTrackDuration(state.photos);
  const canExport = state.photos.length > 0;
  const hasContent = state.photos.length > 0 || state.audioClips.length > 0;

  useEffect(() => {
    onBusyChange?.(isPlaying || isExporting || hasInteractedRef.current);
  }, [isPlaying, isExporting, onBusyChange]);

  const markInteracted = () => {
    if (!hasInteractedRef.current) {
      hasInteractedRef.current = true;
      onBusyChange?.(true);
    }
  };

  return (
    <div className="app-shell">
      <TopBar
        aspectRatio={state.aspectRatio}
        fitMode={state.fitMode}
        canExport={canExport}
        hasContent={hasContent}
        onAspectRatioChange={(ratio) => {
          markInteracted();
          setAspectRatio(ratio);
        }}
        onFitModeChange={(mode) => {
          markInteracted();
          setFitMode(mode);
        }}
        onReset={() => {
          setSelectedPhotoId(null);
          setTransitionPhotoId(null);
          void resetProject();
        }}
        onExportClick={() => setIsExporting(true)}
      />

      <PreviewPlayer
        state={state}
        assets={assets}
        audioBlobs={audioBlobs}
        onPlayingChange={setIsPlaying}
      />

      <div className="editor-workspace">
        <PhotoTimeline
          photos={state.photos}
          assets={assets}
          loopPhotos={state.loopPhotos}
          selectedPhotoId={selectedPhotoId}
          activeTransitionPhotoId={transitionPhotoId}
          onAddPhotos={async (files) => {
            markInteracted();
            await addPhotos(files);
          }}
          onToggleLoopPhotos={(loop) => {
            markInteracted();
            setLoopPhotos(loop);
          }}
          onSelectPhoto={(id) => {
            setTransitionPhotoId(null);
            setSelectedPhotoId((prev) => (prev === id ? null : id));
          }}
          onSelectTransition={(id) => {
            setSelectedPhotoId(null);
            setTransitionPhotoId((prev) => (prev === id ? null : id));
          }}
          onReorderPhotos={(from, to) => {
            markInteracted();
            reorderPhotos(from, to);
          }}
        />

        {selectedPhoto && (
          <PhotoInspector
            photo={selectedPhoto}
            index={selectedPhotoIndex}
            totalPhotos={state.photos.length}
            onSetDuration={(ms) => {
              markInteracted();
              setPhotoDuration(selectedPhoto.id, ms);
            }}
            onApplyAll={(ms) => {
              markInteracted();
              applyDurationToAll(ms);
            }}
            onMove={(toIndex) => {
              markInteracted();
              reorderPhotos(selectedPhotoIndex, toIndex);
            }}
            onRemove={() => {
              markInteracted();
              removePhoto(selectedPhoto.id);
              setSelectedPhotoId(null);
            }}
            onClose={() => setSelectedPhotoId(null)}
          />
        )}

        {transitionPhoto && (
          <TransitionPicker
            current={transitionPhoto.transitionAfter}
            onSelect={(t) => {
              markInteracted();
              setTransition(transitionPhoto.id, t);
            }}
            onApplyAll={(t) => {
              markInteracted();
              applyTransitionToAll(t);
            }}
            onClose={() => setTransitionPhotoId(null)}
          />
        )}

        <AudioTrack
          clips={state.audioClips}
          photoTrackDurationMs={photoTrackDurationMs}
          loopPhotos={state.loopPhotos}
          onAddAudioClips={async (files) => {
            markInteracted();
            await addAudioClips(files);
          }}
          onUpdateClip={(id, patch) => {
            markInteracted();
            updateAudioClip(id, patch);
          }}
          onReorderClips={(from, to) => {
            markInteracted();
            reorderAudioClips(from, to);
          }}
          onRemoveClip={(id) => {
            markInteracted();
            removeAudioClip(id);
          }}
        />
      </div>

      {isExporting && (
        <ExportModal
          state={state}
          assets={assets}
          audioBlobs={audioBlobs}
          onClose={() => setIsExporting(false)}
        />
      )}
    </div>
  );
}
