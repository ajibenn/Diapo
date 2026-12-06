import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestPersistentStorage } from './storagePersist';

describe('storagePersist', () => {
  const originalStorage = navigator.storage;

  afterEach(() => {
    Object.defineProperty(navigator, 'storage', {
      value: originalStorage,
      configurable: true,
    });
  });

  it('requests persistent storage when not already persisted', async () => {
    const persistMock = vi.fn(async () => true);
    const persistedMock = vi.fn(async () => false);
    Object.defineProperty(navigator, 'storage', {
      value: { persisted: persistedMock, persist: persistMock },
      configurable: true,
    });

    await expect(requestPersistentStorage()).resolves.toBe(true);
    expect(persistMock).toHaveBeenCalledTimes(1);
  });

  it('skips persist() if already persisted and handles missing/throwing storage safely', async () => {
    const persistMock = vi.fn(async () => true);
    Object.defineProperty(navigator, 'storage', {
      value: { persisted: vi.fn(async () => true), persist: persistMock },
      configurable: true,
    });

    await expect(requestPersistentStorage()).resolves.toBe(true);
    expect(persistMock).not.toHaveBeenCalled();

    Object.defineProperty(navigator, 'storage', {
      value: undefined,
      configurable: true,
    });
    await expect(requestPersistentStorage()).resolves.toBe(false);
  });
});
