import { useCallback, useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import type { LoadedPhotoAsset, ProjectState } from '../types/project';
import { getTotalDuration } from '../engine/timeline';
import { getOutputDimensions, renderFrame } from '../engine/renderer';
import { AudioPreviewController } from '../engine/audioPreview';

interface PreviewPlayerProps {
  state: ProjectState;
  assets: Map<string, LoadedPhotoAsset>;
  audioBlobs: Map<string, Blob>;
  onPlayingChange?: (playing: boolean) => void;
}

function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function PreviewPlayer({
  state,
  assets,
  audioBlobs,
  onPlayingChange,
}: PreviewPlayerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtrlRef = useRef<AudioPreviewController | null>(null);
  const rafRef = useRef<number | null>(null);
  const playbackTokenRef = useRef(0);
  const isPlayingRef = useRef(false);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);

  const totalDurationMs = getTotalDuration(state);
  const stateRef = useRef(state);
  stateRef.current = state;
  const assetsRef = useRef(assets);
  assetsRef.current = assets;
  const totalRef = useRef(totalDurationMs);
  totalRef.current = totalDurationMs;
  const currentTimeRef = useRef(currentTimeMs);
  currentTimeRef.current = currentTimeMs;

  if (!audioCtrlRef.current) {
    audioCtrlRef.current = new AudioPreviewController();
  }

  useEffect(() => {
    return () => {
      playbackTokenRef.current++;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      audioCtrlRef.current?.dispose();
    };
  }, []);

  useEffect(() => {
    audioCtrlRef.current?.pruneCache(new Set(state.audioClips.map((c) => c.mediaId)));
  }, [state.audioClips]);

  const drawAt = useCallback((timeMs: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dims = getOutputDimensions(stateRef.current.aspectRatio);
    if (canvas.width !== dims.width || canvas.height !== dims.height) {
      canvas.width = dims.width;
      canvas.height = dims.height;
    }
    const ctx = canvas.getContext('2d');
    if (ctx) {
      renderFrame(ctx, stateRef.current, timeMs, assetsRef.current);
    }
  }, []);

  useEffect(() => {
    if (isPlayingRef.current) return;
    if (currentTimeRef.current > totalDurationMs) {
      setCurrentTimeMs(0);
      drawAt(0);
    } else {
      drawAt(currentTimeRef.current);
    }
  }, [state, assets, totalDurationMs, drawAt]);

  const stopPlayback = useCallback(() => {
    playbackTokenRef.current++;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    audioCtrlRef.current?.stop();
    isPlayingRef.current = false;
    setIsPlaying(false);
    onPlayingChange?.(false);
  }, [onPlayingChange]);

  const startPlayback = useCallback(
    async (fromMs: number) => {
      const maxDur = totalRef.current;
      if (maxDur <= 0) return;

      const token = ++playbackTokenRef.current;
      const startPos = fromMs >= maxDur ? 0 : fromMs;
      isPlayingRef.current = true;
      setIsPlaying(true);
      onPlayingChange?.(true);

      const hasAudio = stateRef.current.audioClips.length > 0;
      const perfStart = performance.now();

      try {
        if (hasAudio) {
          const started = await audioCtrlRef.current?.start(
            stateRef.current.audioClips,
            audioBlobs,
            startPos,
          );
          if (!started || token !== playbackTokenRef.current) {
            return;
          }
        } else if (token !== playbackTokenRef.current) {
          return;
        }
      } catch {
        if (token === playbackTokenRef.current) {
          stopPlayback();
        }
        return;
      }

      const tick = () => {
        if (token !== playbackTokenRef.current) return;
        const nowMs = hasAudio
          ? (audioCtrlRef.current?.getCurrentTimeMs() ?? startPos)
          : startPos + (performance.now() - perfStart);

        if (nowMs >= totalRef.current) {
          setCurrentTimeMs(0);
          drawAt(0);
          stopPlayback();
          return;
        }

        setCurrentTimeMs(nowMs);
        drawAt(nowMs);
        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    },
    [audioBlobs, drawAt, onPlayingChange, stopPlayback],
  );

  // Stop playback if timeline media changes while playing
  useEffect(() => {
    if (isPlayingRef.current) {
      stopPlayback();
    }
  }, [state.photos, state.audioClips, stopPlayback]);

  const handleTogglePlay = () => {
    if (isPlaying) {
      stopPlayback();
    } else {
      void startPlayback(currentTimeMs);
    }
  };

  const handleScrub = (nextMs: number) => {
    if (isPlayingRef.current) {
      stopPlayback();
    }
    setCurrentTimeMs(nextMs);
    drawAt(nextMs);
  };

  const aspectClass =
    state.aspectRatio === '16:9'
      ? 'ratio-16-9'
      : state.aspectRatio === '1:1'
        ? 'ratio-1-1'
        : 'ratio-9-16';

  return (
    <section className="preview-section" aria-label="Aperçu du montage">
      <div className="preview-stage">
        <div className={`preview-frame ${aspectClass}`}>
          <canvas ref={canvasRef} className="preview-canvas" />
          {state.photos.length === 0 && state.audioClips.length === 0 && (
            <div className="preview-empty">Ajoutez des photos ci-dessous</div>
          )}
        </div>
      </div>

      <div className="preview-controls">
        <button
          type="button"
          className="play-btn"
          onClick={handleTogglePlay}
          disabled={totalDurationMs <= 0}
          aria-label={isPlaying ? 'Pause' : 'Lecture'}
        >
          {isPlaying ? <Pause size={18} /> : <Play size={18} />}
        </button>

        <input
          type="range"
          className="scrub-slider"
          min={0}
          max={Math.max(1, totalDurationMs)}
          step={50}
          value={Math.min(currentTimeMs, Math.max(1, totalDurationMs))}
          disabled={totalDurationMs <= 0}
          onChange={(e) => handleScrub(Number(e.target.value))}
          aria-label="Position de lecture"
        />

        <span className="time-readout">
          {formatTime(currentTimeMs)} / {formatTime(totalDurationMs)}
        </span>
      </div>
    </section>
  );
}
