import type { AudioClip, PhotoItem, ProjectState, ResolvedFrame } from '../types/project';

export const DEFAULT_PHOTO_DURATION_MS = 3000;
export const DEFAULT_TRANSITION_DURATION_MS = 1140;
export const MAX_TRANSITION_DURATION_MS = 1600;
export const DEFAULT_AUDIO_FADE_MS = 1500;

export function getEffectiveTransitionDuration(a: PhotoItem, b: PhotoItem): number {
  if (a.transitionAfter === 'none') {
    return 0;
  }
  const shortest = Math.min(a.durationMs, b.durationMs);
  if (shortest <= 0) {
    return 0;
  }
  const averaged = Math.round(((a.durationMs + b.durationMs) / 2) * 0.38);
  return Math.min(MAX_TRANSITION_DURATION_MS, Math.floor(shortest * 0.46), averaged);
}

export function getPhotoTrackDuration(photos: PhotoItem[]): number {
  if (photos.length === 0) {
    return 0;
  }
  let total = 0;
  for (let i = 0; i < photos.length; i++) {
    total += Math.max(0, photos[i].durationMs);
    if (i < photos.length - 1) {
      total -= getEffectiveTransitionDuration(photos[i], photos[i + 1]);
    }
  }
  return Math.max(0, total);
}

export function getAudioClipEffectiveDuration(clip: AudioClip): number {
  return Math.max(0, clip.trimEndMs - clip.trimStartMs);
}

export function getAudioTrackDuration(clips: AudioClip[]): number {
  return clips.reduce((sum, clip) => sum + getAudioClipEffectiveDuration(clip), 0);
}

export function getTotalDuration(state: ProjectState): number {
  return Math.max(getPhotoTrackDuration(state.photos), getAudioTrackDuration(state.audioClips));
}

export function resolveFrameAtTime(
  photos: PhotoItem[],
  timeMs: number,
  loopPhotos = false,
): ResolvedFrame {
  if (photos.length === 0) {
    return { kind: 'empty' };
  }
  const totalPhotoMs = getPhotoTrackDuration(photos);
  if (totalPhotoMs <= 0) {
    return { kind: 'black' };
  }
  let t = Math.max(0, timeMs);
  if (t >= totalPhotoMs) {
    if (!loopPhotos) {
      return { kind: 'black' };
    }
    t = t % totalPhotoMs;
  }

  let cursorStart = 0;
  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];
    const photoEnd = cursorStart + Math.max(0, photo.durationMs);
    if (i < photos.length - 1) {
      const nextPhoto = photos[i + 1];
      const transDur = getEffectiveTransitionDuration(photo, nextPhoto);
      const transStart = photoEnd - transDur;
      if (transDur > 0 && t >= transStart && t < photoEnd) {
        return {
          kind: 'transition',
          fromIndex: i,
          toIndex: i + 1,
          type: photo.transitionAfter,
          progress: (t - transStart) / transDur,
        };
      }
      if (t < photoEnd) {
        return { kind: 'single', photoIndex: i };
      }
      cursorStart = transStart;
    } else if (t < photoEnd) {
      return { kind: 'single', photoIndex: i };
    }
  }

  return { kind: 'black' };
}

export function computeAudioGain(clip: AudioClip, localTimeMs: number): number {
  const duration = getAudioClipEffectiveDuration(clip);
  if (duration <= 0 || localTimeMs < 0 || localTimeMs > duration) {
    return 0;
  }
  const baseVolume = Math.max(0, Math.min(1, clip.volume));
  const fadeInFactor = clip.fadeInMs > 0 ? Math.min(1, localTimeMs / clip.fadeInMs) : 1;
  const fadeOutFactor = clip.fadeOutMs > 0 ? Math.min(1, (duration - localTimeMs) / clip.fadeOutMs) : 1;
  return baseVolume * Math.min(fadeInFactor, fadeOutFactor);
}
