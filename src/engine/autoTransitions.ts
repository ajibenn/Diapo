import type { LoadedPhotoAsset, PhotoItem, TransitionType } from '../types/project';

export interface PhotoVisualMetrics {
  aspect: 'portrait' | 'landscape' | 'square';
  brightness: number;
  avgColor: [number, number, number];
  centerDetailRatio: number;
  centerWarmRatio: number;
}

const STRONG_EFFECTS = new Set<TransitionType>([
  'iris-heart',
  'iris-star',
  'iris-diamond',
  'iris-hexagon',
  'spin',
  'flip',
  'curtain',
]);

const analysisCache = new WeakMap<LoadedPhotoAsset, PhotoVisualMetrics>();
let analyzerCanvas: HTMLCanvasElement | null = null;

function getAspectCategory(width: number, height: number): 'portrait' | 'landscape' | 'square' {
  if (height > width * 1.1) return 'portrait';
  if (width > height * 1.1) return 'landscape';
  return 'square';
}

export function analyzeImageData(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  naturalWidth: number,
  naturalHeight: number,
): PhotoVisualMetrics {
  const aspect = getAspectCategory(naturalWidth, naturalHeight);
  const totalPixels = Math.max(1, width * height);

  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumLuma = 0;

  const luma = new Float32Array(totalPixels);
  for (let i = 0; i < totalPixels; i++) {
    const p = i * 4;
    const r = data[p];
    const g = data[p + 1];
    const b = data[p + 2];
    sumR += r;
    sumG += g;
    sumB += b;
    const y = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    luma[i] = y;
    sumLuma += y;
  }

  let centerDetailSum = 0;
  let centerDetailCount = 0;
  let edgeDetailSum = 0;
  let edgeDetailCount = 0;

  let warmCount = 0;
  let warmTotal = 0;

  for (let y = 1; y < height; y++) {
    for (let x = 1; x < width; x++) {
      const idx = y * width + x;
      const grad = Math.abs(luma[idx] - luma[idx - 1]) + Math.abs(luma[idx] - luma[idx - width]);

      const inCenter =
        x >= width * 0.25 && x <= width * 0.75 && y >= height * 0.15 && y <= height * 0.7;
      if (inCenter) {
        centerDetailSum += grad;
        centerDetailCount++;
      } else {
        edgeDetailSum += grad;
        edgeDetailCount++;
      }

      const inWarmZone =
        x >= width * 0.3 && x <= width * 0.7 && y >= height * 0.15 && y <= height * 0.65;
      if (inWarmZone) {
        warmTotal++;
        const p = idx * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        if (r > 95 && g > 40 && b > 20 && r > g && r > b && r - b > 18 && Math.abs(r - g) > 10) {
          warmCount++;
        }
      }
    }
  }

  const centerAvg = centerDetailCount > 0 ? centerDetailSum / centerDetailCount : 0;
  const edgeAvg = edgeDetailCount > 0 ? edgeDetailSum / edgeDetailCount : 0;
  const centerDetailRatio = centerAvg / Math.max(0.015, edgeAvg);
  const centerWarmRatio = warmTotal > 0 ? warmCount / warmTotal : 0;

  return {
    aspect,
    brightness: sumLuma / totalPixels,
    avgColor: [sumR / totalPixels, sumG / totalPixels, sumB / totalPixels],
    centerDetailRatio,
    centerWarmRatio,
  };
}

export function analyzePhotoAsset(asset?: LoadedPhotoAsset): PhotoVisualMetrics {
  if (!asset) {
    return {
      aspect: 'portrait',
      brightness: 0.5,
      avgColor: [128, 128, 128],
      centerDetailRatio: 1,
      centerWarmRatio: 0.05,
    };
  }

  const cached = analysisCache.get(asset);
  if (cached) return cached;

  const fallback: PhotoVisualMetrics = {
    aspect: getAspectCategory(asset.width, asset.height),
    brightness: 0.5,
    avgColor: [128, 128, 128],
    centerDetailRatio: 1,
    centerWarmRatio: 0.05,
  };

  if (typeof document === 'undefined') {
    return fallback;
  }

  try {
    if (!analyzerCanvas) {
      analyzerCanvas = document.createElement('canvas');
    }
    const size = 32;
    analyzerCanvas.width = size;
    analyzerCanvas.height = size;
    const ctx = analyzerCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(asset.bitmap, 0, 0, size, size);
    const imgData = ctx.getImageData(0, 0, size, size);
    const metrics = analyzeImageData(imgData.data, size, size, asset.width, asset.height);
    analysisCache.set(asset, metrics);
    return metrics;
  } catch {
    return fallback;
  }
}

function pickFromCandidates(
  candidates: TransitionType[],
  recentHistory: TransitionType[],
  offset = 0,
): TransitionType {
  const last = recentHistory[recentHistory.length - 1];
  const recentWindow = recentHistory.slice(-3);
  const rotated = candidates.map((_, idx) => candidates[(idx + offset) % candidates.length]);

  const fresh = rotated.find((t) => t !== last && !recentWindow.includes(t));
  if (fresh) return fresh;

  const nonRepeating = rotated.find((t) => t !== last);
  return nonRepeating ?? rotated[0];
}

export function pickTransitionForMetrics(
  prev: PhotoVisualMetrics,
  next: PhotoVisualMetrics,
  recentHistory: TransitionType[],
  pairIndex = 0,
): TransitionType {
  const brightnessDelta = Math.abs(next.brightness - prev.brightness);
  const dr = next.avgColor[0] - prev.avgColor[0];
  const dg = next.avgColor[1] - prev.avgColor[1];
  const db = next.avgColor[2] - prev.avgColor[2];
  const colorDelta = Math.sqrt(dr * dr + dg * dg + db * db) / Math.sqrt(3 * 255 * 255);
  const orientationChanged = prev.aspect !== next.aspect;
  const subjectScore = Math.max(prev.centerDetailRatio, next.centerDetailRatio);
  const warmSubject = Math.max(prev.centerWarmRatio, next.centerWarmRatio);
  const strongUsedRecently = recentHistory.slice(-2).some((t) => STRONG_EFFECTS.has(t));

  if (brightnessDelta > 0.28) {
    return pickFromCandidates(['fade-black', 'blur-peak'], recentHistory, pairIndex);
  }

  if (subjectScore > 1.35 && warmSubject > 0.18) {
    return strongUsedRecently
      ? pickFromCandidates(['zoom-soft', 'iris-circle', 'crossfade'], recentHistory, pairIndex)
      : pickFromCandidates(['iris-heart', 'iris-circle', 'zoom-soft'], recentHistory, pairIndex);
  }

  if (colorDelta < 0.16 && !orientationChanged) {
    return pickFromCandidates(['crossfade', 'zoom-soft', 'blur-fade', 'blur-peak'], recentHistory, pairIndex);
  }

  if (orientationChanged || colorDelta >= 0.28) {
    return strongUsedRecently
      ? pickFromCandidates(['slide-left', 'slide-right', 'wipe', 'zoom-soft'], recentHistory, pairIndex)
      : pickFromCandidates(
          [
            'curtain',
            'slide-left',
            'flip',
            'spin',
            'iris-diamond',
            'slide-right',
            'iris-hexagon',
            'iris-star',
            'wipe',
          ],
          recentHistory,
          pairIndex,
        );
  }

  return pickFromCandidates(
    ['crossfade', 'zoom-soft', 'iris-circle', 'slide-left', 'blur-fade'],
    recentHistory,
    pairIndex,
  );
}

export function suggestTransitions(
  photos: PhotoItem[],
  assets: Map<string, LoadedPhotoAsset>,
): Record<string, TransitionType> {
  const result: Record<string, TransitionType> = {};
  if (photos.length < 2) {
    return result;
  }

  const metricsList = photos.map((p) => analyzePhotoAsset(assets.get(p.mediaId)));
  const recent: TransitionType[] = [];

  for (let i = 0; i < photos.length - 1; i++) {
    const chosen = pickTransitionForMetrics(metricsList[i], metricsList[i + 1], recent, i);
    result[photos[i].id] = chosen;
    recent.push(chosen);
  }

  return result;
}
