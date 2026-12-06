export type AspectRatio = '9:16' | '16:9' | '1:1';

export type FitMode = 'blur-fit' | 'cover';

export type TransitionType =
  | 'none'
  | 'crossfade'
  | 'fade-black'
  | 'slide-left'
  | 'slide-right'
  | 'zoom-soft'
  | 'blur-fade'
  | 'wipe'
  | 'spin'
  | 'flip'
  | 'curtain'
  | 'blur-peak'
  | 'iris-circle'
  | 'iris-heart'
  | 'iris-star'
  | 'iris-diamond'
  | 'iris-hexagon';

export interface PhotoItem {
  id: string;
  mediaId: string;
  name: string;
  durationMs: number;
  transitionAfter: TransitionType;
}

export interface AudioClip {
  id: string;
  mediaId: string;
  name: string;
  sourceDurationMs: number;
  trimStartMs: number;
  trimEndMs: number;
  volume: number;
  fadeInMs: number;
  fadeOutMs: number;
}

export interface ProjectState {
  aspectRatio: AspectRatio;
  fitMode: FitMode;
  loopPhotos: boolean;
  photos: PhotoItem[];
  audioClips: AudioClip[];
}

export interface ProjectHistory {
  past: ProjectState[];
  future: ProjectState[];
}

export interface ProjectRecord {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  state: ProjectState;
  history: ProjectHistory;
}

export interface LoadedPhotoAsset {
  mediaId: string;
  bitmap: ImageBitmap;
  blurredBg: HTMLCanvasElement | ImageBitmap;
  width: number;
  height: number;
}

export type ResolvedFrame =
  | { kind: 'empty' }
  | { kind: 'black' }
  | { kind: 'single'; photoIndex: number }
  | {
      kind: 'transition';
      fromIndex: number;
      toIndex: number;
      type: TransitionType;
      progress: number;
    };
