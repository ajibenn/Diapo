import { useRef } from 'react';
import { ArrowDown, ArrowUp, Music, Plus, Scissors, Trash2 } from 'lucide-react';
import type { AudioClip } from '../types/project';
import {
  DEFAULT_AUDIO_FADE_MS,
  getAudioClipEffectiveDuration,
  getAudioTrackDuration,
} from '../engine/timeline';

interface AudioTrackProps {
  clips: AudioClip[];
  photoTrackDurationMs: number;
  loopPhotos: boolean;
  onAddAudioClips: (files: File[]) => Promise<void>;
  onUpdateClip: (
    clipId: string,
    patch: Partial<Pick<AudioClip, 'trimStartMs' | 'trimEndMs' | 'volume' | 'fadeInMs' | 'fadeOutMs'>>,
  ) => void;
  onReorderClips: (fromIndex: number, toIndex: number) => void;
  onRemoveClip: (clipId: string) => void;
}

function formatSec(ms: number): string {
  const s = ms / 1000;
  return s >= 60
    ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
    : `${s.toFixed(1)}s`;
}

export function AudioTrack({
  clips,
  photoTrackDurationMs,
  loopPhotos,
  onAddAudioClips,
  onUpdateClip,
  onReorderClips,
  onRemoveClip,
}: AudioTrackProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const audioTotalMs = getAudioTrackDuration(clips);
  const extraBlackMs = photoTrackDurationMs > 0 ? Math.max(0, audioTotalMs - photoTrackDurationMs) : 0;

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    await onAddAudioClips(Array.from(fileList));
    if (inputRef.current) inputRef.current.value = '';
  };

  let cursorMs = 0;

  return (
    <section className="audio-section" aria-label="Piste musique">
      <div className="section-header">
        <span className="section-title">
          <Music size={14} /> Musique ({formatSec(audioTotalMs)})
        </span>
        {extraBlackMs > 0 && (
          <span className="black-tail-badge">
            {loopPhotos
              ? `Photos en boucle (+${formatSec(extraBlackMs)})`
              : `+${formatSec(extraBlackMs)} sur fond noir`}
          </span>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="audio/*"
        multiple
        hidden
        onChange={(e) => void handleFiles(e.target.files)}
      />

      {clips.length === 0 ? (
        <button
          type="button"
          className="add-audio-banner"
          onClick={() => inputRef.current?.click()}
        >
          <Plus size={18} />
          <span>Ajouter une musique</span>
        </button>
      ) : (
        <div className="audio-list">
          {clips.map((clip, index) => {
            const effDur = getAudioClipEffectiveDuration(clip);
            const clipStartInTrack = cursorMs;
            const clipEndInTrack = clipStartInTrack + effDur;
            cursorMs = clipEndInTrack;

            const canCutToPhotos =
              photoTrackDurationMs > 0 &&
              clipStartInTrack < photoTrackDurationMs &&
              clipEndInTrack > photoTrackDurationMs;
            const targetTrimEnd = clip.trimStartMs + (photoTrackDurationMs - clipStartInTrack);

            return (
              <div key={clip.id} className="audio-card">
                <div className="audio-card-top">
                  <span className="audio-name" title={clip.name}>
                    {clip.name} ({formatSec(effDur)})
                  </span>
                  <div className="audio-card-btns">
                    {clips.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={index === 0}
                          onClick={() => onReorderClips(index, index - 1)}
                          aria-label="Monter la musique"
                        >
                          <ArrowUp size={14} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          disabled={index === clips.length - 1}
                          onClick={() => onReorderClips(index, index + 1)}
                          aria-label="Descendre la musique"
                        >
                          <ArrowDown size={14} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="icon-btn danger"
                      onClick={() => onRemoveClip(clip.id)}
                      aria-label={`Supprimer ${clip.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                <div className="audio-sliders">
                  <label className="slider-row">
                    <span>Début {formatSec(clip.trimStartMs)}</span>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0, clip.trimEndMs - 500)}
                      step={500}
                      value={clip.trimStartMs}
                      onChange={(e) => onUpdateClip(clip.id, { trimStartMs: Number(e.target.value) })}
                    />
                  </label>
                  <label className="slider-row">
                    <span>Fin {formatSec(clip.trimEndMs)}</span>
                    <input
                      type="range"
                      min={Math.min(clip.sourceDurationMs, clip.trimStartMs + 500)}
                      max={clip.sourceDurationMs}
                      step={500}
                      value={clip.trimEndMs}
                      onChange={(e) => onUpdateClip(clip.id, { trimEndMs: Number(e.target.value) })}
                    />
                  </label>
                </div>

                <div className="audio-toggles">
                  <label className="slider-row compact">
                    <span>Vol {Math.round(clip.volume * 100)}%</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={clip.volume}
                      onChange={(e) => onUpdateClip(clip.id, { volume: Number(e.target.value) })}
                    />
                  </label>

                  <button
                    type="button"
                    className={`pill-btn ${clip.fadeInMs > 0 ? 'active' : ''}`}
                    onClick={() =>
                      onUpdateClip(clip.id, {
                        fadeInMs: clip.fadeInMs > 0 ? 0 : Math.min(DEFAULT_AUDIO_FADE_MS, Math.floor(effDur / 2)),
                      })
                    }
                  >
                    Fondu entrée
                  </button>

                  <button
                    type="button"
                    className={`pill-btn ${clip.fadeOutMs > 0 ? 'active' : ''}`}
                    onClick={() =>
                      onUpdateClip(clip.id, {
                        fadeOutMs: clip.fadeOutMs > 0 ? 0 : Math.min(DEFAULT_AUDIO_FADE_MS, Math.floor(effDur / 2)),
                      })
                    }
                  >
                    Fondu 0%
                  </button>

                  {canCutToPhotos && (
                    <button
                      type="button"
                      className="pill-btn accent"
                      onClick={() => onUpdateClip(clip.id, { trimEndMs: targetTrimEnd })}
                    >
                      <Scissors size={12} />
                      <span>Couper à la fin des photos</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          <button
            type="button"
            className="add-more-audio-btn"
            onClick={() => inputRef.current?.click()}
          >
            <Plus size={15} />
            <span>Ajouter une autre musique</span>
          </button>
        </div>
      )}
    </section>
  );
}
