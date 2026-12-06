import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import type { LoadedPhotoAsset, ProjectRecord, ProjectState } from './types/project';

const mockUpdateAudioClip = vi.fn();
const mockSetPhotoDuration = vi.fn();
const mockApplyDurationToAll = vi.fn();
const mockSetTransition = vi.fn();
const mockApplyTransitionToAll = vi.fn();
const mockApplyTransitionsMap = vi.fn();
const mockRemovePhoto = vi.fn();
const mockSetLoopPhotos = vi.fn();
const mockUndo = vi.fn();
const mockRedo = vi.fn();
const mockOpenProject = vi.fn();
const mockCreateProject = vi.fn(async () => {});
const mockRenameProject = vi.fn(async () => {});
const mockDeleteProject = vi.fn(async () => {});
const mockCloseProjectToList = vi.fn();
const mockPromptInstall = vi.fn(async () => {});

let mockState: ProjectState = {
  aspectRatio: '9:16',
  fitMode: 'blur-fit',
  loopPhotos: false,
  photos: [],
  audioClips: [],
};

let mockProjects: ProjectRecord[] = [];
let mockActiveProject: ProjectRecord | null = null;
let mockLoading = false;
let mockCanUndo = false;
let mockCanRedo = false;
let mockCanInstall = false;

vi.mock('./state/useProjectsManager', () => ({
  useProjectsManager: () => ({
    projects: mockProjects,
    activeProject: mockActiveProject,
    loading: mockLoading,
    openProject: mockOpenProject,
    createProject: mockCreateProject,
    renameProject: mockRenameProject,
    deleteProject: mockDeleteProject,
    closeProjectToList: mockCloseProjectToList,
    syncUpdatedProject: vi.fn(),
  }),
}));

vi.mock('./state/useProjectStore', () => ({
  useProjectStore: () => ({
    state: mockState,
    assets: new Map<string, LoadedPhotoAsset>(),
    audioBlobs: new Map<string, Blob>(),
    hydrated: true,
    canUndo: mockCanUndo,
    canRedo: mockCanRedo,
    undo: mockUndo,
    redo: mockRedo,
    flushPendingSave: vi.fn(),
    addPhotos: vi.fn(async () => {}),
    reorderPhotos: vi.fn(),
    setPhotoDuration: mockSetPhotoDuration,
    applyDurationToAll: mockApplyDurationToAll,
    removePhoto: mockRemovePhoto,
    setTransition: mockSetTransition,
    applyTransitionToAll: mockApplyTransitionToAll,
    applyTransitionsMap: mockApplyTransitionsMap,
    addAudioClips: vi.fn(async () => {}),
    updateAudioClip: mockUpdateAudioClip,
    reorderAudioClips: vi.fn(),
    removeAudioClip: vi.fn(),
    setAspectRatio: vi.fn(),
    setFitMode: vi.fn(),
    setLoopPhotos: mockSetLoopPhotos,
    resetProject: vi.fn(async () => {}),
  }),
}));

vi.mock('./pwa/useInstallPrompt', () => ({
  useInstallPrompt: () => ({
    canInstall: mockCanInstall,
    promptInstall: mockPromptInstall,
  }),
}));

vi.mock('./components/PreviewPlayer', () => ({
  PreviewPlayer: () => <div data-testid="preview-player" />,
}));

function makeRecord(id: string, name: string, state: ProjectState): ProjectRecord {
  return {
    id,
    name,
    createdAt: 1000,
    updatedAt: 2000,
    state,
    history: { past: [], future: [] },
  };
}

describe('App multi-projects & editor UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      loopPhotos: false,
      photos: [],
      audioClips: [],
    };
    mockProjects = [];
    mockActiveProject = null;
    mockLoading = false;
    mockCanUndo = false;
    mockCanRedo = false;
    mockCanInstall = false;
  });

  it('renders ProjectsScreen at cold start with install prompt, create, rename, and delete', () => {
    mockCanInstall = true;
    const p1State: ProjectState = {
      ...mockState,
      photos: [{ id: 'ph1', mediaId: 'm1', name: '1.jpg', durationMs: 3000, transitionAfter: 'none' }],
    };
    mockProjects = [makeRecord('proj-1', 'Projet 1', p1State)];
    mockActiveProject = null;

    render(<App />);
    expect(screen.queryByText(/baboo/i)).not.toBeInTheDocument();
    expect(screen.getByText('Diapo')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Installer sur le téléphone/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nouveau projet/i })).toBeInTheDocument();
    expect(screen.getByText('Projet 1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Installer sur le téléphone/i }));
    expect(mockPromptInstall).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Supprimer Projet 1/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirmer/i }));
    expect(mockDeleteProject).toHaveBeenCalledWith('proj-1');
  });

  it('renders editor controls, Undo/Redo buttons, and disables export when empty', () => {
    mockActiveProject = makeRecord('proj-1', 'Projet 1', mockState);
    mockCanUndo = true;
    mockCanRedo = true;

    render(<App />);
    expect(screen.getByRole('button', { name: /Projets/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Annuler' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Rétablir' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '9:16' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '16:9' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1:1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exporter/i })).toBeDisabled();
    expect(screen.getByText(/Ajouter une musique/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(mockUndo).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Rétablir' }));
    expect(mockRedo).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: /Projets/i }));
    expect(mockCloseProjectToList).toHaveBeenCalledTimes(1);
  });

  it('opens photo inspector, transition picker, loop toggle, and trims audio to photo end', () => {
    mockState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      loopPhotos: true,
      photos: [
        { id: 'p1', mediaId: 'm1', name: 'un.jpg', durationMs: 3000, transitionAfter: 'crossfade' },
        { id: 'p2', mediaId: 'm2', name: 'deux.jpg', durationMs: 3000, transitionAfter: 'none' },
      ],
      audioClips: [
        {
          id: 'a1',
          mediaId: 'au1',
          name: 'musique.mp3',
          sourceDurationMs: 12000,
          trimStartMs: 0,
          trimEndMs: 12000,
          volume: 1,
          fadeInMs: 1500,
          fadeOutMs: 1500,
        },
      ],
    };
    mockActiveProject = makeRecord('proj-1', 'Projet 1', mockState);

    render(<App />);
    expect(screen.getByRole('button', { name: /Exporter/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Photo 1' }));
    expect(screen.getByRole('button', { name: /Appliquer à toutes/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Transition après photo 1/i }));
    expect(screen.getByRole('button', { name: /Glissé gauche/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rideau' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rotation' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Carte' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cœur' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Étoile' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Losange' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hexagone' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Auto/i }));
    expect(mockApplyTransitionsMap).toHaveBeenCalledTimes(1);

    const loopBtn = screen.getByRole('button', { name: /Boucler/i });
    expect(loopBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(loopBtn);
    expect(mockSetLoopPhotos).toHaveBeenCalledWith(false);
    expect(screen.getByText(/Photos en boucle/i)).toBeInTheDocument();

    const cutToPhotosBtn = screen.getByRole('button', { name: /Couper à la fin des photos/i });
    fireEvent.click(cutToPhotosBtn);
    expect(mockUpdateAudioClip).toHaveBeenCalledWith('a1', { trimEndMs: 4860 });
  });

  it('shows visible loading text instead of an empty black screen while loading', () => {
    mockLoading = true;
    render(<App />);
    expect(screen.getByText(/Chargement/i)).toBeInTheDocument();
  });
});
