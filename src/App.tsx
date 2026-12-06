import { useEffect, useRef, useState } from 'react';
import { getPhotoTrackDuration } from './engine/timeline';
import { suggestTransitions } from './engine/autoTransitions';
import { useProjectStore } from './state/useProjectStore';
import { useProjectsManager } from './state/useProjectsManager';
import { useInstallPrompt } from './pwa/useInstallPrompt';
import { ProjectsScreen } from './components/ProjectsScreen';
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
    projects,
    activeProject,
    loading,
    openProject,
    createProject,
    renameProject,
    deleteProject,
    closeProjectToList,
    syncUpdatedProject,
  } = useProjectsManager();

  const { canInstall, promptInstall } = useInstallPrompt();

  const {
    state,
    assets,
    audioBlobs,
    canUndo,
    canRedo,
    undo,
    redo,
    flushPendingSave,
    addPhotos,
    reorderPhotos,
    setPhotoDuration,
    applyDurationToAll,
    removePhoto,
    setTransition,
    applyTransitionToAll,
    applyTransitionsMap,
    addAudioClips,
    updateAudioClip,
    reorderAudioClips,
    removeAudioClip,
    setAspectRatio,
    setFitMode,
    setLoopPhotos,
  } = useProjectStore(activeProject, syncUpdatedProject);

  const [selectedPhotoId, setSelectedPhotoId] = useState<string | null>(null);
  const [transitionPhotoId, setTransitionPhotoId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const hasInteractedRef = useRef(false);

  const activeId = activeProject?.id ?? null;
  useEffect(() => {
    setSelectedPhotoId(null);
    setTransitionPhotoId(null);
    setIsExporting(false);
    setIsPlaying(false);
  }, [activeId]);

  useEffect(() => {
    onBusyChange?.(Boolean(activeProject) && (isPlaying || isExporting || hasInteractedRef.current));
  }, [activeProject, isPlaying, isExporting, onBusyChange]);

  const markInteracted = () => {
    if (!hasInteractedRef.current) {
      hasInteractedRef.current = true;
      onBusyChange?.(true);
    }
  };

  if (loading) {
    return (
      <div className="app-shell projects-screen">
        <div className="projects-empty">Chargement…</div>
      </div>
    );
  }

  if (!activeProject) {
    return (
      <ProjectsScreen
        projects={projects}
        canInstall={canInstall}
        onInstall={() => void promptInstall()}
        onCreateProject={() => void createProject()}
        onOpenProject={openProject}
        onRenameProject={(id, name) => void renameProject(id, name)}
        onDeleteProject={(id) => void deleteProject(id)}
      />
    );
  }

  const selectedPhotoIndex = state.photos.findIndex((p) => p.id === selectedPhotoId);
  const selectedPhoto = selectedPhotoIndex >= 0 ? state.photos[selectedPhotoIndex] : null;
  const transitionPhoto = state.photos.find((p) => p.id === transitionPhotoId) ?? null;

  const photoTrackDurationMs = getPhotoTrackDuration(state.photos);
  const canExport = state.photos.length > 0;

  return (
    <div className="app-shell">
      <TopBar
        projectName={activeProject.name}
        aspectRatio={state.aspectRatio}
        fitMode={state.fitMode}
        canExport={canExport}
        canUndo={canUndo}
        canRedo={canRedo}
        onBackToProjects={() => {
          flushPendingSave();
          closeProjectToList();
        }}
        onUndo={() => {
          markInteracted();
          undo();
        }}
        onRedo={() => {
          markInteracted();
          redo();
        }}
        onAspectRatioChange={(ratio) => {
          markInteracted();
          setAspectRatio(ratio);
        }}
        onFitModeChange={(mode) => {
          markInteracted();
          setFitMode(mode);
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
          onAutoTransitions={() => {
            markInteracted();
            applyTransitionsMap(suggestTransitions(state.photos, assets));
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
