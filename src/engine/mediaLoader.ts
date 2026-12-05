import type { LoadedPhotoAsset } from '../types/project';

export const MAX_PHOTO_DIMENSION = 1920;

export function computeScaledSize(
  srcWidth: number,
  srcHeight: number,
  maxDim: number = MAX_PHOTO_DIMENSION,
): { width: number; height: number } {
  if (srcWidth <= 0 || srcHeight <= 0) {
    return { width: 1, height: 1 };
  }
  const largest = Math.max(srcWidth, srcHeight);
  if (largest <= maxDim) {
    return { width: Math.round(srcWidth), height: Math.round(srcHeight) };
  }
  const scale = maxDim / largest;
  return {
    width: Math.max(1, Math.round(srcWidth * scale)),
    height: Math.max(1, Math.round(srcHeight * scale)),
  };
}

function createBlurredBackground(bitmap: ImageBitmap): HTMLCanvasElement {
  const bgSize = computeScaledSize(bitmap.width, bitmap.height, 160);
  const canvas = document.createElement('canvas');
  canvas.width = bgSize.width;
  canvas.height = bgSize.height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.filter = 'blur(12px) brightness(0.65)';
    ctx.drawImage(bitmap, -12, -12, bgSize.width + 24, bgSize.height + 24);
    ctx.filter = 'none';
  }
  return canvas;
}

export async function loadPhotoAsset(mediaId: string, blob: Blob): Promise<LoadedPhotoAsset> {
  const baseBitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const target = computeScaledSize(baseBitmap.width, baseBitmap.height, MAX_PHOTO_DIMENSION);

  let finalBitmap = baseBitmap;
  if (target.width !== baseBitmap.width || target.height !== baseBitmap.height) {
    try {
      finalBitmap = await createImageBitmap(baseBitmap, {
        resizeWidth: target.width,
        resizeHeight: target.height,
        resizeQuality: 'high',
      });
      baseBitmap.close();
    } catch {
      const offscreen = document.createElement('canvas');
      offscreen.width = target.width;
      offscreen.height = target.height;
      const octx = offscreen.getContext('2d');
      octx?.drawImage(baseBitmap, 0, 0, target.width, target.height);
      finalBitmap = await createImageBitmap(offscreen);
      baseBitmap.close();
    }
  }

  const blurredBg = createBlurredBackground(finalBitmap);
  return {
    mediaId,
    bitmap: finalBitmap,
    blurredBg,
    width: finalBitmap.width,
    height: finalBitmap.height,
  };
}

export async function decodeAudioMetadata(blob: Blob): Promise<{ durationMs: number }> {
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    return { durationMs: Math.max(100, Math.round(audioBuffer.duration * 1000)) };
  } finally {
    await ctx.close().catch(() => {});
  }
}
