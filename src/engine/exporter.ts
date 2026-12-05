import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { LoadedPhotoAsset, ProjectState } from '../types/project';
import { renderAudioMix } from './audioMixer';
import { getOutputDimensions, renderFrame } from './renderer';
import { getTotalDuration } from './timeline';

export type ExportSupport =
  | { supported: true; videoCodec: string; audioCodec: 'aac' | 'opus' }
  | { supported: false; reason: string };

const VIDEO_CODEC_CANDIDATES = [
  'avc1.4d002a',
  'avc1.42002a',
  'avc1.4d001f',
  'avc1.42001f',
];

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Export annulé', 'AbortError');
  }
}

function yieldToEventLoop(ms = 0): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function checkExportSupport(
  width: number,
  height: number,
  hasAudio: boolean,
): Promise<ExportSupport> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return {
      supported: false,
      reason: "Ce navigateur ne permet pas d'exporter la vidéo localement (WebCodecs indisponible).",
    };
  }

  let supportedVideoCodec: string | null = null;
  for (const codec of VIDEO_CODEC_CANDIDATES) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: 6_000_000,
        framerate: 30,
      });
      if (check.supported) {
        supportedVideoCodec = codec;
        break;
      }
    } catch {
      // Try next H.264 profile
    }
  }

  if (!supportedVideoCodec) {
    return {
      supported: false,
      reason: "L'encodage vidéo H.264 n'est pas supporté sur cet appareil.",
    };
  }

  if (!hasAudio) {
    return { supported: true, videoCodec: supportedVideoCodec, audioCodec: 'aac' };
  }

  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return {
      supported: false,
      reason: "L'encodage audio local n'est pas disponible sur ce navigateur.",
    };
  }

  try {
    const aacCheck = await AudioEncoder.isConfigSupported({
      codec: 'mp4a.40.2',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });
    if (aacCheck.supported) {
      return { supported: true, videoCodec: supportedVideoCodec, audioCodec: 'aac' };
    }
  } catch {
    // Fallback to Opus
  }

  try {
    const opusCheck = await AudioEncoder.isConfigSupported({
      codec: 'opus',
      sampleRate: 48000,
      numberOfChannels: 2,
      bitrate: 128_000,
    });
    if (opusCheck.supported) {
      return { supported: true, videoCodec: supportedVideoCodec, audioCodec: 'opus' };
    }
  } catch {
    // Unsupported
  }

  return {
    supported: false,
    reason: "Aucun format d'encodage audio compatible MP4 n'est supporté sur cet appareil.",
  };
}

export interface ExportProjectParams {
  state: ProjectState;
  assets: Map<string, LoadedPhotoAsset>;
  audioBlobs: Map<string, Blob>;
  onProgress: (ratio: number) => void;
  signal?: AbortSignal;
}

export async function exportProjectToMp4({
  state,
  assets,
  audioBlobs,
  onProgress,
  signal,
}: ExportProjectParams): Promise<Blob> {
  throwIfAborted(signal);

  const totalDurationMs = getTotalDuration(state);
  if (totalDurationMs <= 0) {
    throw new Error('Aucun contenu à exporter.');
  }

  const { width, height } = getOutputDimensions(state.aspectRatio);
  const support = await checkExportSupport(width, height, state.audioClips.length > 0);
  if (!support.supported) {
    throw new Error(support.reason);
  }
  throwIfAborted(signal);

  const audioBuffer = await renderAudioMix(state.audioClips, audioBlobs, totalDurationMs);
  throwIfAborted(signal);

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width,
      height,
      frameRate: 30,
    },
    audio: audioBuffer
      ? {
          codec: support.audioCodec,
          numberOfChannels: 2,
          sampleRate: audioBuffer.sampleRate,
        }
      : undefined,
    fastStart: 'in-memory',
  });

  let encoderFailure: Error | null = null;
  let videoEncoder: VideoEncoder | null = null;
  let audioEncoder: AudioEncoder | null = null;

  const closeEncoders = () => {
    try {
      videoEncoder?.close();
    } catch {
      // Ignore already closed encoder
    }
    try {
      audioEncoder?.close();
    } catch {
      // Ignore already closed encoder
    }
  };

  const onAbort = () => {
    closeEncoders();
  };
  signal?.addEventListener('abort', onAbort, { once: true });

  try {
    videoEncoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (signal?.aborted) return;
        try {
          muxer.addVideoChunk(chunk, meta);
        } catch (err) {
          encoderFailure = err instanceof Error ? err : new Error(String(err));
        }
      },
      error: (err) => {
        encoderFailure = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure({
      codec: support.videoCodec,
      width,
      height,
      bitrate: 6_000_000,
      framerate: 30,
    });

    if (audioBuffer) {
      audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          if (signal?.aborted) return;
          try {
            muxer.addAudioChunk(chunk, meta);
          } catch (err) {
            encoderFailure = err instanceof Error ? err : new Error(String(err));
          }
        },
        error: (err) => {
          encoderFailure = err instanceof Error ? err : new Error(String(err));
        },
      });
      audioEncoder.configure({
        codec: support.audioCodec === 'aac' ? 'mp4a.40.2' : 'opus',
        sampleRate: audioBuffer.sampleRate,
        numberOfChannels: 2,
        bitrate: 128_000,
      });
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error("Impossible d'initialiser le canvas d'export.");
    }

    const fps = 30;
    const frameStepMs = 1000 / fps;
    const frameDurationUs = Math.round(1_000_000 / fps);
    const totalFrames = Math.max(1, Math.round((totalDurationMs / 1000) * fps));
    const videoProgressWeight = audioBuffer ? 0.9 : 1;

    for (let i = 0; i < totalFrames; i++) {
      throwIfAborted(signal);
      if (encoderFailure) throw encoderFailure;

      const timeMs = i * frameStepMs;
      renderFrame(ctx, state, timeMs, assets);

      const frame = new VideoFrame(canvas, {
        timestamp: Math.round((i * 1_000_000) / fps),
        duration: frameDurationUs,
      });
      videoEncoder.encode(frame, { keyFrame: i % 60 === 0 });
      frame.close();

      while (videoEncoder.encodeQueueSize > 8) {
        throwIfAborted(signal);
        if (encoderFailure) throw encoderFailure;
        await yieldToEventLoop(5);
      }

      if (i % 4 === 3) {
        await yieldToEventLoop(0);
      }
      onProgress(((i + 1) / totalFrames) * videoProgressWeight);
    }

    throwIfAborted(signal);
    await videoEncoder.flush();
    if (encoderFailure) throw encoderFailure;

    if (audioBuffer && audioEncoder) {
      const sampleRate = audioBuffer.sampleRate;
      const totalSamples = audioBuffer.length;
      const left = audioBuffer.getChannelData(0);
      const right = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : left;
      const chunkSamples = 1024;
      let chunkCounter = 0;

      for (let offset = 0; offset < totalSamples; offset += chunkSamples) {
        throwIfAborted(signal);
        if (encoderFailure) throw encoderFailure;

        const count = Math.min(chunkSamples, totalSamples - offset);
        const planar = new Float32Array(count * 2);
        planar.set(left.subarray(offset, offset + count), 0);
        planar.set(right.subarray(offset, offset + count), count);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / sampleRate) * 1_000_000),
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();

        while (audioEncoder.encodeQueueSize > 16) {
          throwIfAborted(signal);
          if (encoderFailure) throw encoderFailure;
          await yieldToEventLoop(5);
        }

        chunkCounter++;
        if (chunkCounter % 25 === 0) {
          await yieldToEventLoop(0);
        }
        onProgress(0.9 + ((offset + count) / totalSamples) * 0.1);
      }

      throwIfAborted(signal);
      await audioEncoder.flush();
      if (encoderFailure) throw encoderFailure;
    }

    throwIfAborted(signal);
    muxer.finalize();
    onProgress(1);
    return new Blob([target.buffer], { type: 'video/mp4' });
  } finally {
    signal?.removeEventListener('abort', onAbort);
    closeEncoders();
  }
}
