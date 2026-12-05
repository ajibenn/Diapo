import type { AspectRatio, FitMode, LoadedPhotoAsset, ProjectState } from '../types/project';
import { resolveFrameAtTime } from './timeline';

export function getOutputDimensions(ratio: AspectRatio): { width: number; height: number } {
  switch (ratio) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '16:9':
      return { width: 1920, height: 1080 };
    case '1:1':
      return { width: 1080, height: 1080 };
  }
}

function drawCovered(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  width: number,
  height: number,
): void {
  const scale = Math.max(width / srcW, height / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = (width - drawW) / 2;
  const dy = (height - drawH) / 2;
  ctx.drawImage(source, dx, dy, drawW, drawH);
}

function drawContained(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcW: number,
  srcH: number,
  width: number,
  height: number,
): void {
  const scale = Math.min(width / srcW, height / srcH);
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = (width - drawW) / 2;
  const dy = (height - drawH) / 2;
  ctx.drawImage(source, dx, dy, drawW, drawH);
}

export function drawPhotoFitted(
  ctx: CanvasRenderingContext2D,
  asset: LoadedPhotoAsset,
  fitMode: FitMode,
  width: number,
  height: number,
): void {
  if (fitMode === 'cover') {
    drawCovered(ctx, asset.bitmap, asset.width, asset.height, width, height);
    return;
  }

  const bgW = asset.blurredBg.width || asset.width;
  const bgH = asset.blurredBg.height || asset.height;
  drawCovered(ctx, asset.blurredBg, bgW, bgH, width, height);
  drawContained(ctx, asset.bitmap, asset.width, asset.height, width, height);
}

function easeInOut(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export function renderFrame(
  ctx: CanvasRenderingContext2D,
  state: ProjectState,
  timeMs: number,
  assets: Map<string, LoadedPhotoAsset>,
): void {
  const { width, height } = getOutputDimensions(state.aspectRatio);
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, width, height);

  const frame = resolveFrameAtTime(state.photos, timeMs, state.loopPhotos);
  if (frame.kind === 'empty' || frame.kind === 'black') {
    return;
  }

  if (frame.kind === 'single') {
    const photo = state.photos[frame.photoIndex];
    const asset = photo ? assets.get(photo.mediaId) : undefined;
    if (asset) {
      drawPhotoFitted(ctx, asset, state.fitMode, width, height);
    }
    return;
  }

  const fromPhoto = state.photos[frame.fromIndex];
  const toPhoto = state.photos[frame.toIndex];
  const fromAsset = fromPhoto ? assets.get(fromPhoto.mediaId) : undefined;
  const toAsset = toPhoto ? assets.get(toPhoto.mediaId) : undefined;

  if (!fromAsset && !toAsset) {
    return;
  }
  if (!fromAsset && toAsset) {
    drawPhotoFitted(ctx, toAsset, state.fitMode, width, height);
    return;
  }
  if (fromAsset && !toAsset) {
    drawPhotoFitted(ctx, fromAsset, state.fitMode, width, height);
    return;
  }

  const from = fromAsset!;
  const to = toAsset!;
  const p = Math.max(0, Math.min(1, frame.progress));
  const eased = easeInOut(p);

  switch (frame.type) {
    case 'none': {
      drawPhotoFitted(ctx, p < 0.5 ? from : to, state.fitMode, width, height);
      break;
    }
    case 'crossfade': {
      ctx.save();
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      ctx.globalAlpha = p;
      drawPhotoFitted(ctx, to, state.fitMode, width, height);
      ctx.restore();
      break;
    }
    case 'fade-black': {
      ctx.save();
      if (p < 0.5) {
        ctx.globalAlpha = 1 - p * 2;
        drawPhotoFitted(ctx, from, state.fitMode, width, height);
      } else {
        ctx.globalAlpha = (p - 0.5) * 2;
        drawPhotoFitted(ctx, to, state.fitMode, width, height);
      }
      ctx.restore();
      break;
    }
    case 'slide-left': {
      ctx.save();
      ctx.translate(-eased * width, 0);
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      ctx.restore();

      ctx.save();
      ctx.translate((1 - eased) * width, 0);
      drawPhotoFitted(ctx, to, state.fitMode, width, height);
      ctx.restore();
      break;
    }
    case 'slide-right': {
      ctx.save();
      ctx.translate(eased * width, 0);
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      ctx.restore();

      ctx.save();
      ctx.translate(-(1 - eased) * width, 0);
      drawPhotoFitted(ctx, to, state.fitMode, width, height);
      ctx.restore();
      break;
    }
    case 'zoom-soft': {
      ctx.save();
      ctx.globalAlpha = 1 - eased;
      ctx.translate(width / 2, height / 2);
      const fromScale = 1 + 0.12 * eased;
      ctx.scale(fromScale, fromScale);
      ctx.translate(-width / 2, -height / 2);
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = eased;
      ctx.translate(width / 2, height / 2);
      const toScale = 1.08 - 0.08 * eased;
      ctx.scale(toScale, toScale);
      ctx.translate(-width / 2, -height / 2);
      drawPhotoFitted(ctx, to, state.fitMode, width, height);
      ctx.restore();
      break;
    }
    case 'blur-fade': {
      const blurOut = Math.round(eased * 14);
      const blurIn = Math.round((1 - eased) * 14);

      ctx.save();
      ctx.globalAlpha = 1 - p;
      ctx.filter = blurOut > 0 ? `blur(${blurOut}px)` : 'none';
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      ctx.filter = 'none';
      ctx.restore();

      ctx.save();
      ctx.globalAlpha = p;
      ctx.filter = blurIn > 0 ? `blur(${blurIn}px)` : 'none';
      drawPhotoFitted(ctx, to, state.fitMode, width, height);
      ctx.filter = 'none';
      ctx.restore();
      break;
    }
    case 'wipe': {
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, width * eased, height);
      ctx.clip();
      drawPhotoFitted(ctx, to, state.fitMode, width, height);
      ctx.restore();
      break;
    }
  }
}
