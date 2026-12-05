import { describe, expect, it, vi } from 'vitest';
import { createSwUpdateCoordinator } from './registerSw';

describe('PWA background update coordinator', () => {
  it('defers reload while busy and applies update once idle on visibility restore', () => {
    let busy = true;
    const applyUpdate = vi.fn();

    const coordinator = createSwUpdateCoordinator(() => busy, applyUpdate);
    coordinator.onNeedRefresh();
    expect(applyUpdate).not.toHaveBeenCalled();

    coordinator.onVisibilityChange(false);
    expect(applyUpdate).not.toHaveBeenCalled();

    busy = false;
    coordinator.onVisibilityChange(false);
    expect(applyUpdate).toHaveBeenCalledTimes(1);
  });

  it('applies update immediately if not busy when needRefresh triggers', () => {
    const applyUpdate = vi.fn();
    const coordinator = createSwUpdateCoordinator(() => false, applyUpdate);
    coordinator.onNeedRefresh();
    expect(applyUpdate).toHaveBeenCalledTimes(1);
  });
});
