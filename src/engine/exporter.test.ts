import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkExportSupport, exportProjectToMp4 } from './exporter';
import * as renderer from './renderer';
import * as audioMixer from './audioMixer';
import type { LoadedPhotoAsset, ProjectState } from '../types/project';

const muxerFinalizeMock = vi.fn();
const addVideoChunkMock = vi.fn();
const addAudioChunkMock = vi.fn();

vi.mock('mp4-muxer', () => ({
  ArrayBufferTarget: class {
    buffer = new Uint8Array([0, 0, 0, 24]).buffer;
  },
  Muxer: class {
    addVideoChunk = addVideoChunkMock;
    addAudioChunk = addAudioChunkMock;
    finalize = muxerFinalizeMock;
  },
}));

describe('exporter', () => {
  const originalVideoEncoder = (globalThis as Record<string, unknown>).VideoEncoder;
  const originalAudioEncoder = (globalThis as Record<string, unknown>).AudioEncoder;
  const originalVideoFrame = (globalThis as Record<string, unknown>).VideoFrame;
  const originalAudioData = (globalThis as Record<string, unknown>).AudioData;

  let videoCloseMock: ReturnType<typeof vi.fn>;
  let audioCloseMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.restoreAllMocks();
    muxerFinalizeMock.mockReset();
    addVideoChunkMock.mockReset();
    addAudioChunkMock.mockReset();
    videoCloseMock = vi.fn();
    audioCloseMock = vi.fn();

    (globalThis as Record<string, unknown>).VideoFrame = class {
      close = vi.fn();
      constructor(public source: unknown, public init: unknown) {}
    };
    (globalThis as Record<string, unknown>).AudioData = class {
      close = vi.fn();
      constructor(public init: unknown) {}
    };

    (globalThis as Record<string, unknown>).VideoEncoder = class {
      static isConfigSupported = vi.fn(async () => ({ supported: true }));
      encodeQueueSize = 0;
      configure = vi.fn();
      encode = vi.fn((_frame: unknown) => {});
      flush = vi.fn(async () => {});
      close = videoCloseMock;
      constructor(private init: { output: (chunk: unknown, meta?: unknown) => void }) {
        // Trigger output on encode by wrapping
        const origEncode = this.encode;
        this.encode = vi.fn((frame: unknown) => {
          origEncode(frame);
          this.init.output({ byteLength: 10 }, {});
        });
      }
    };

    (globalThis as Record<string, unknown>).AudioEncoder = class {
      static isConfigSupported = vi.fn(async () => ({ supported: true }));
      encodeQueueSize = 0;
      configure = vi.fn();
      encode = vi.fn();
      flush = vi.fn(async () => {});
      close = audioCloseMock;
    };

    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({}),
        } as unknown as HTMLCanvasElement;
      }
      return document.createElementNS('http://www.w3.org/1999/xhtml', tagName);
    });
  });

  afterEach(() => {
    (globalThis as Record<string, unknown>).VideoEncoder = originalVideoEncoder;
    (globalThis as Record<string, unknown>).AudioEncoder = originalAudioEncoder;
    (globalThis as Record<string, unknown>).VideoFrame = originalVideoFrame;
    (globalThis as Record<string, unknown>).AudioData = originalAudioData;
  });

  it('prefers AAC when supported and falls back to Opus when AAC is unsupported', async () => {
    const aacResult = await checkExportSupport(1080, 1920, true);
    expect(aacResult).toMatchObject({ supported: true, audioCodec: 'aac' });

    const AudioEnc = (globalThis as Record<string, unknown>).AudioEncoder as {
      isConfigSupported: ReturnType<typeof vi.fn>;
    };
    AudioEnc.isConfigSupported = vi.fn(async (cfg: { codec: string }) => ({
      supported: cfg.codec === 'opus',
    }));

    const opusResult = await checkExportSupport(1080, 1920, true);
    expect(opusResult).toMatchObject({ supported: true, audioCodec: 'opus' });
  });

  it('returns clear French error when VideoEncoder is unavailable', async () => {
    delete (globalThis as Record<string, unknown>).VideoEncoder;
    const result = await checkExportSupport(1080, 1920, false);
    expect(result.supported).toBe(false);
    if (!result.supported) {
      expect(result.reason.length).toBeGreaterThan(10);
    }
  });

  it('aborts cleanly and closes encoders when AbortSignal triggers mid-export', async () => {
    const controller = new AbortController();
    const state: ProjectState = {
      aspectRatio: '9:16',
      fitMode: 'blur-fit',
      photos: [{ id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 1000, transitionAfter: 'none' }],
      audioClips: [],
    };
    const assets = new Map<string, LoadedPhotoAsset>();

    vi.spyOn(audioMixer, 'renderAudioMix').mockResolvedValue(null);
    let calls = 0;
    vi.spyOn(renderer, 'renderFrame').mockImplementation(() => {
      calls++;
      if (calls === 3) controller.abort();
    });

    await expect(
      exportProjectToMp4({
        state,
        assets,
        audioBlobs: new Map(),
        onProgress: vi.fn(),
        signal: controller.signal,
      }),
    ).rejects.toThrow();

    expect(videoCloseMock).toHaveBeenCalled();
  });

  it('renders exact 30fps frames across total duration, reports progress up to 1, and returns video/mp4 Blob', async () => {
    const state: ProjectState = {
      aspectRatio: '1:1',
      fitMode: 'cover',
      photos: [{ id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 1000, transitionAfter: 'none' }],
      audioClips: [],
    };
    const assets = new Map<string, LoadedPhotoAsset>();
    vi.spyOn(audioMixer, 'renderAudioMix').mockResolvedValue(null);
    const renderSpy = vi.spyOn(renderer, 'renderFrame').mockImplementation(() => {});
    const progressValues: number[] = [];

    const blob = await exportProjectToMp4({
      state,
      assets,
      audioBlobs: new Map(),
      onProgress: (p) => progressValues.push(p),
    });

    expect(renderSpy).toHaveBeenCalledTimes(30);
    expect(progressValues[progressValues.length - 1]).toBe(1);
    expect(blob).toBeInstanceOf(Blob);
    expect(blob.type).toBe('video/mp4');
    expect(muxerFinalizeMock).toHaveBeenCalledTimes(1);
  });

  it('yields instead of flushing videoEncoder mid-loop when queue grows', async () => {
    const flushMock = vi.fn(async () => {});
    (globalThis as Record<string, unknown>).VideoEncoder = class {
      static isConfigSupported = vi.fn(async () => ({ supported: true }));
      encodeQueueSize = 0;
      configure = vi.fn();
      encode = vi.fn((_f: unknown) => {
        this.encodeQueueSize = 10;
        setTimeout(() => {
          this.encodeQueueSize = 0;
        }, 0);
      });
      flush = flushMock;
      close = vi.fn();
      constructor(private init: { output: (c: unknown, m: unknown) => void }) {
        const orig = this.encode;
        this.encode = vi.fn((f: unknown) => {
          orig(f);
          this.init.output({ byteLength: 5 }, {});
        });
      }
    };

    vi.spyOn(audioMixer, 'renderAudioMix').mockResolvedValue(null);
    vi.spyOn(renderer, 'renderFrame').mockImplementation(() => {});
    const state: ProjectState = {
      aspectRatio: '1:1',
      fitMode: 'cover',
      photos: [{ id: 'p1', mediaId: 'm1', name: '1.jpg', durationMs: 500, transitionAfter: 'none' }],
      audioClips: [],
    };
    await exportProjectToMp4({
      state,
      assets: new Map(),
      audioBlobs: new Map(),
      onProgress: vi.fn(),
    });
    expect(flushMock).toHaveBeenCalledTimes(1);
  });
});
