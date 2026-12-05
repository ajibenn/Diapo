import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import type { LoadedPhotoAsset, ProjectState } from './types/project';

const mockUpdateAudioClip = vi.fn();
const mockSetPhotoDuration = vi.fn();
const mockApplyDurationToAll = vi.fn();
const mockSetTransition = vi.fn();
const mockApplyTransitionToAll = vi.fn();
const mockRemovePhoto = vi.fn();
const mockResetProject = vi.fn(async () => {});
const mockSetLoopPhotos = vi.fn();

let mockState: ProjectState = {
  aspectRatio: '9:16',
  fitMode: 'blur-fit',
  loopPhotos: false,
  photos: [],
  audioClips: [],
};

vi.mock('./state/useProjectStore', () => ({
  useProjectStore: () => ({
    state: mockState,
    assets: new Map<string, LoadedPhotoAsset>(),
    audioBlobs: new Map<string, Blob>(),
    hydrated: true,
    addPhotos: vi.fn(async () => {}),
    reorderPhotos: vi.fn(),
    setPhotoDuration: mockSetPhotoDuration,
    applyDurationToAll: mockApplyDurationToAll,
    removePhoto: mockRemovePhoto,
    setTransition: mockSetTransition,
    applyTransitionToAll: mockApplyTransitionToAll,
    addAudioClips: vi.fn(async () => {}),
    updateAudioClip: mockUpdateAudioClip,
    reorderAudioClips: vi.fn(),
    removeAudioClip: vi.fn(),
    setAspectRatio: vi.fn(),
    setFitMode: vi.fn(),
    setLoopPhotos: mockSetLoopPhotos,
    resetProject: mockResetProject,
  }),
}));

vi.mock('./components/PreviewPlayer', () => ({
  PreviewPlayer: () => <div data-testid="preview-player" />,
}));

describe('App editor UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      photos: [],
      audioClips: [],
    };
  });

  it('renders sober controls without artificial copy and disables export when empty', () => {
    render(<App />);
    expect(screen.queryByText(/baboo/i)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '9:16' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '16:9' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '1:1' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Nouveau/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Exporter/i })).toBeDisabled();
    expect(screen.getByText(/Ajouter une musique/i)).toBeInTheDocument();
  });

  it('opens photo inspector, transition picker, and trims audio to photo end', () => {
    mockState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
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

    render(<App />);
    expect(screen.getByRole('button', { name: /Exporter/i })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Photo 1' }));
    expect(screen.getByRole('button', { name: /Appliquer à toutes/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Supprimer' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Transition après photo 1/i }));
    expect(screen.getByRole('button', { name: /Glissé gauche/i })).toBeInTheDocument();

    const cutToPhotosBtn = screen.getByRole('button', { name: /Couper à la fin des photos/i });
    expect(cutToPhotosBtn).toBeInTheDocument();
    fireEvent.click(cutToPhotosBtn);
    expect(mockUpdateAudioClip).toHaveBeenCalledWith('a1', { trimEndMs: 5400 });
  });

  it('toggles loopPhotos and displays loop indicator when music exceeds photos', () => {
    mockState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      loopPhotos: true,
      photos: [
        { id: 'p1', mediaId: 'm1', name: 'un.jpg', durationMs: 3000, transitionAfter: 'none' },
      ],
      audioClips: [
        {
          id: 'a1',
          mediaId: 'au1',
          name: 'musique.mp3',
          sourceDurationMs: 10000,
          trimStartMs: 0,
          trimEndMs: 10000,
          volume: 1,
          fadeInMs: 1500,
          fadeOutMs: 1500,
        },
      ],
    };

    render(<App />);
    const loopBtn = screen.getByRole('button', { name: /Boucler/i });
    expect(loopBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(loopBtn);
    expect(mockSetLoopPhotos).toHaveBeenCalledWith(false);
    expect(screen.getByText(/Photos en boucle/i)).toBeInTheDocument();
  });
});
