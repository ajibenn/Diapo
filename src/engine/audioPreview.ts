import type { AudioClip } from '../types/project';
import { computeAudioGain, getAudioClipEffectiveDuration } from './timeline';

export interface AudioScheduleItem {
  clipId: string;
  mediaId: string;
  delayMs: number;
  offsetMs: number;
  playDurationMs: number;
  clipLocalStartMs: number;
  clip: AudioClip;
}

export function computeAudioSchedule(clips: AudioClip[], startAtMs: number): AudioScheduleItem[] {
  const safeStart = Math.max(0, startAtMs);
  const items: AudioScheduleItem[] = [];
  let cursorMs = 0;

  for (const clip of clips) {
    const effDuration = getAudioClipEffectiveDuration(clip);
    if (effDuration <= 0) continue;

    const clipEndMs = cursorMs + effDuration;
    if (clipEndMs > safeStart) {
      const intoClip = Math.max(0, safeStart - cursorMs);
      const delayMs = Math.max(0, cursorMs - safeStart);
      const playDurationMs = effDuration - intoClip;
      items.push({
        clipId: clip.id,
        mediaId: clip.mediaId,
        delayMs,
        offsetMs: clip.trimStartMs + intoClip,
        playDurationMs,
        clipLocalStartMs: intoClip,
        clip,
      });
    }
    cursorMs = clipEndMs;
  }

  return items;
}

export function scheduleGainEnvelope(
  gainParam: AudioParam,
  ctxStartTimeSec: number,
  item: AudioScheduleItem,
): void {
  const { clip, clipLocalStartMs, playDurationMs } = item;
  const effDur = getAudioClipEffectiveDuration(clip);
  const localEnd = clipLocalStartMs + playDurationMs;

  const breakpoints = new Set<number>([clipLocalStartMs, localEnd]);
  if (clip.fadeInMs > clipLocalStartMs && clip.fadeInMs < localEnd) {
    breakpoints.add(clip.fadeInMs);
  }
  const fadeOutStart = effDur - clip.fadeOutMs;
  if (fadeOutStart > clipLocalStartMs && fadeOutStart < localEnd) {
    breakpoints.add(fadeOutStart);
  }
  if (clip.fadeInMs > 0 && clip.fadeOutMs > 0 && clip.fadeInMs > fadeOutStart) {
    const cross = (clip.fadeInMs * effDur) / (clip.fadeInMs + clip.fadeOutMs);
    if (cross > clipLocalStartMs && cross < localEnd) {
      breakpoints.add(cross);
    }
  }

  const sorted = Array.from(breakpoints).sort((a, b) => a - b);
  const firstGain = computeAudioGain(clip, sorted[0]);
  gainParam.setValueAtTime(firstGain, ctxStartTimeSec);

  for (let i = 1; i < sorted.length; i++) {
    const tMs = sorted[i];
    const targetTimeSec = ctxStartTimeSec + (tMs - clipLocalStartMs) / 1000;
    const gainVal = computeAudioGain(clip, tMs);
    gainParam.linearRampToValueAtTime(gainVal, targetTimeSec);
  }
}

export class AudioPreviewController {
  private ctx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private activeSources: AudioBufferSourceNode[] = [];
  private anchorCtxTime = 0;
  private anchorPlayMs = 0;
  private running = false;
  private playbackToken = 0;

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  private async getDecodedBuffer(ctx: AudioContext, mediaId: string, blob: Blob): Promise<AudioBuffer> {
    const cached = this.bufferCache.get(mediaId);
    if (cached) return cached;
    const buf = await blob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(buf);
    this.bufferCache.set(mediaId, decoded);
    return decoded;
  }

  pruneCache(activeMediaIds: Set<string>): void {
    for (const key of this.bufferCache.keys()) {
      if (!activeMediaIds.has(key)) {
        this.bufferCache.delete(key);
      }
    }
  }

  async start(
    clips: AudioClip[],
    audioBlobs: Map<string, Blob>,
    startAtMs: number,
  ): Promise<boolean> {
    this.stop();
    const token = ++this.playbackToken;
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (token !== this.playbackToken) {
      return false;
    }

    const schedule = computeAudioSchedule(clips, startAtMs);
    const decodedMap = new Map<string, AudioBuffer>();
    for (const item of schedule) {
      const blob = audioBlobs.get(item.mediaId);
      if (blob && !decodedMap.has(item.mediaId)) {
        const decoded = await this.getDecodedBuffer(ctx, item.mediaId, blob);
        if (token !== this.playbackToken) {
          return false;
        }
        decodedMap.set(item.mediaId, decoded);
      }
    }

    if (token !== this.playbackToken) {
      return false;
    }

    const now = ctx.currentTime + 0.03;
    this.anchorCtxTime = now;
    this.anchorPlayMs = startAtMs;
    this.running = true;

    for (const item of schedule) {
      const buffer = decodedMap.get(item.mediaId);
      if (!buffer) continue;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const gain = ctx.createGain();
      const whenSec = now + item.delayMs / 1000;
      const offsetSec = Math.min(buffer.duration, item.offsetMs / 1000);
      const durationSec = Math.max(0, Math.min(item.playDurationMs / 1000, buffer.duration - offsetSec));
      if (durationSec <= 0) continue;

      scheduleGainEnvelope(gain.gain, whenSec, item);
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(whenSec, offsetSec, durationSec);
      this.activeSources.push(source);
    }

    return true;
  }

  getCurrentTimeMs(): number {
    if (!this.running || !this.ctx) {
      return this.anchorPlayMs;
    }
    return Math.max(
      this.anchorPlayMs,
      this.anchorPlayMs + (this.ctx.currentTime - this.anchorCtxTime) * 1000,
    );
  }

  stop(): void {
    this.playbackToken++;
    this.running = false;
    for (const src of this.activeSources) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // Ignore already stopped nodes
      }
    }
    this.activeSources = [];
  }

  dispose(): void {
    this.stop();
    this.bufferCache.clear();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
