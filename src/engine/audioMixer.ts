import type { AudioClip } from '../types/project';
import { computeAudioSchedule, scheduleGainEnvelope } from './audioPreview';

export async function renderAudioMix(
  clips: AudioClip[],
  audioBlobs: Map<string, Blob>,
  totalDurationMs: number,
): Promise<AudioBuffer | null> {
  if (clips.length === 0 || totalDurationMs <= 0) {
    return null;
  }

  const schedule = computeAudioSchedule(clips, 0);
  if (schedule.length === 0) {
    return null;
  }

  const sampleRate = 48000;
  const totalFrames = Math.max(1, Math.ceil((totalDurationMs / 1000) * sampleRate));
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;
  const offlineCtx = new OfflineCtx(2, totalFrames, sampleRate);

  const decodedCache = new Map<string, AudioBuffer>();
  for (const item of schedule) {
    const blob = audioBlobs.get(item.mediaId);
    if (!blob || decodedCache.has(item.mediaId)) continue;
    const raw = await blob.arrayBuffer();
    const decoded = await offlineCtx.decodeAudioData(raw);
    decodedCache.set(item.mediaId, decoded);
  }

  for (const item of schedule) {
    const buffer = decodedCache.get(item.mediaId);
    if (!buffer) continue;
    const source = offlineCtx.createBufferSource();
    source.buffer = buffer;
    const gain = offlineCtx.createGain();
    const whenSec = item.delayMs / 1000;
    const offsetSec = Math.min(buffer.duration, item.offsetMs / 1000);
    const durationSec = Math.max(0, Math.min(item.playDurationMs / 1000, buffer.duration - offsetSec));
    if (durationSec <= 0) continue;

    scheduleGainEnvelope(gain.gain, whenSec, item);
    source.connect(gain);
    gain.connect(offlineCtx.destination);
    source.start(whenSec, offsetSec, durationSec);
  }

  return await offlineCtx.startRendering();
}
