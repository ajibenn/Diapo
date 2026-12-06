import type {
  AspectRatio,
  FitMode,
  LoadedPhotoAsset,
  ProjectState,
  TransitionType,
} from '../types/project';
import { resolveFrameAtTime } from './timeline';

let scratchCanvas: HTMLCanvasElement | null = null;
let tinyCanvas: HTMLCanvasElement | null = null;

function getScratchCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!scratchCanvas) scratchCanvas = document.createElement('canvas');
  if (scratchCanvas.width !== width) scratchCanvas.width = width;
  if (scratchCanvas.height !== height) scratchCanvas.height = height;
  return scratchCanvas;
}

function getTinyCanvas(width: number, height: number): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (!tinyCanvas) tinyCanvas = document.createElement('canvas');
  if (tinyCanvas.width !== width) tinyCanvas.width = width;
  if (tinyCanvas.height !== height) tinyCanvas.height = height;
  return tinyCanvas;
}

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

function drawBlurredPhoto(
  ctx: CanvasRenderingContext2D,
  asset: LoadedPhotoAsset,
  fitMode: FitMode,
  width: number,
  height: number,
  blurFactor: number,
): void {
  if (blurFactor <= 0.03) {
    drawPhotoFitted(ctx, asset, fitMode, width, height);
    return;
  }

  const scratch = getScratchCanvas(width, height);
  const sCtx = scratch?.getContext('2d') ?? null;
  const downScale = Math.max(0.035, 1 - blurFactor * 0.94);
  const tinyW = Math.max(8, Math.round(width * downScale));
  const tinyH = Math.max(8, Math.round(height * downScale));
  const tiny = getTinyCanvas(width, height);
  const tCtx = tiny?.getContext('2d') ?? null;

  if (scratch && sCtx && tiny && tCtx) {
    sCtx.fillStyle = '#000000';
    sCtx.fillRect(0, 0, width, height);
    drawPhotoFitted(sCtx, asset, fitMode, width, height);

    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = 'high';
    tCtx.clearRect(0, 0, tinyW + 2, tinyH + 2);
    tCtx.drawImage(scratch, 0, 0, width, height, 0, 0, tinyW, tinyH);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(tiny, 0, 0, tinyW, tinyH, 0, 0, width, height);
    ctx.restore();
    return;
  }

  drawPhotoFitted(ctx, asset, fitMode, width, height);
}

export function traceIrisPath(
  ctx: CanvasRenderingContext2D,
  type: Extract<
    TransitionType,
    'iris-circle' | 'iris-heart' | 'iris-star' | 'iris-diamond' | 'iris-hexagon'
  >,
  cx: number,
  cy: number,
  width: number,
  height: number,
  eased: number,
): void {
  const diag = Math.hypot(width, height);
  ctx.beginPath();
  switch (type) {
    case 'iris-circle': {
      const radius = Math.max(0.5, diag * 0.55 * eased);
      ctx.arc(cx, cy, radius, 0, Math.PI * 2);
      break;
    }
    case 'iris-diamond': {
      const radius = Math.max(0.5, diag * 0.85 * eased);
      ctx.moveTo(cx, cy - radius);
      ctx.lineTo(cx + radius, cy);
      ctx.lineTo(cx, cy + radius);
      ctx.lineTo(cx - radius, cy);
      ctx.closePath();
      break;
    }
    case 'iris-hexagon': {
      const radius = Math.max(0.5, diag * 0.65 * eased);
      for (let i = 0; i < 6; i++) {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const x = cx + Math.cos(angle) * radius;
        const y = cy + Math.sin(angle) * radius;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      break;
    }
    case 'iris-star': {
      const radius = Math.max(0.5, diag * 1.25 * eased);
      const spikes = 5;
      const innerR = radius * 0.45;
      for (let i = 0; i < spikes * 2; i++) {
        const r = i % 2 === 0 ? radius : innerR;
        const angle = (Math.PI / spikes) * i - Math.PI / 2;
        const x = cx + Math.cos(angle) * r;
        const y = cy + Math.sin(angle) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      break;
    }
    case 'iris-heart': {
      const s = Math.max(1, diag * 2.5 * eased);
      const topY = cy - s * 0.58;
      ctx.moveTo(cx, topY + s * 0.35);
      ctx.bezierCurveTo(
        cx - s * 0.5,
        topY - s * 0.35,
        cx - s * 1.15,
        topY + s * 0.35,
        cx,
        topY + s * 1.05,
      );
      ctx.bezierCurveTo(
        cx + s * 1.15,
        topY + s * 0.35,
        cx + s * 0.5,
        topY - s * 0.35,
        cx,
        topY + s * 0.35,
      );
      ctx.closePath();
      break;
    }
  }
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
    case 'blur-peak': {
      const blurFactor = Math.sin(p * Math.PI);
      const blend = Math.max(0, Math.min(1, (p - 0.35) / 0.3));
      ctx.save();
      if (blend < 1) {
        ctx.globalAlpha = 1 - blend;
        drawBlurredPhoto(ctx, from, state.fitMode, width, height, blurFactor);
      }
      if (blend > 0) {
        ctx.globalAlpha = blend;
        drawBlurredPhoto(ctx, to, state.fitMode, width, height, blurFactor);
      }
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
    case 'curtain': {
      drawPhotoFitted(ctx, to, state.fitMode, width, height);
      const offset = eased * (width / 2);

      ctx.save();
      ctx.translate(-offset, 0);
      ctx.beginPath();
      ctx.rect(0, 0, width / 2, height);
      ctx.clip();
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      ctx.restore();

      ctx.save();
      ctx.translate(offset, 0);
      ctx.beginPath();
      ctx.rect(width / 2, 0, width / 2, height);
      ctx.clip();
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      ctx.restore();
      break;
    }
    case 'spin': {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      if (p < 0.5) {
        const t = easeInOut(p * 2);
        const s = Math.max(0.01, 1 - t);
        ctx.rotate(t * Math.PI);
        ctx.scale(s, s);
        ctx.globalAlpha = Math.max(0, 1 - t * 0.9);
        ctx.translate(-width / 2, -height / 2);
        drawPhotoFitted(ctx, from, state.fitMode, width, height);
      } else {
        const t = easeInOut((p - 0.5) * 2);
        const s = Math.max(0.01, t);
        ctx.rotate(-(1 - t) * Math.PI);
        ctx.scale(s, s);
        ctx.globalAlpha = Math.min(1, 0.1 + t * 0.9);
        ctx.translate(-width / 2, -height / 2);
        drawPhotoFitted(ctx, to, state.fitMode, width, height);
      }
      ctx.restore();
      break;
    }
    case 'flip': {
      ctx.save();
      ctx.translate(width / 2, height / 2);
      if (p < 0.5) {
        const sx = Math.max(0.01, Math.cos(eased * Math.PI));
        ctx.scale(sx, 1);
        ctx.translate(-width / 2, -height / 2);
        drawPhotoFitted(ctx, from, state.fitMode, width, height);
      } else {
        const sx = Math.max(0.01, -Math.cos(eased * Math.PI));
        ctx.scale(sx, 1);
        ctx.translate(-width / 2, -height / 2);
        drawPhotoFitted(ctx, to, state.fitMode, width, height);
      }
      ctx.restore();
      break;
    }
    case 'iris-circle':
    case 'iris-heart':
    case 'iris-star':
    case 'iris-diamond':
    case 'iris-hexagon': {
      drawPhotoFitted(ctx, from, state.fitMode, width, height);
      if (eased > 0) {
        ctx.save();
        traceIrisPath(ctx, frame.type, width / 2, height / 2, width, height, eased);
        ctx.clip();
        drawPhotoFitted(ctx, to, state.fitMode, width, height);
        ctx.restore();
      }
      break;
    }
  }
}
