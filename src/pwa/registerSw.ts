import { registerSW } from 'virtual:pwa-register';

export interface SwUpdateCoordinator {
  onNeedRefresh: () => void;
  onVisibilityChange: (hidden: boolean) => void;
}

export function createSwUpdateCoordinator(
  isBusy: () => boolean,
  applyUpdate: () => void,
): SwUpdateCoordinator {
  let pendingUpdate = false;

  const tryApply = () => {
    if (!pendingUpdate || isBusy()) {
      return;
    }
    pendingUpdate = false;
    applyUpdate();
  };

  return {
    onNeedRefresh() {
      pendingUpdate = true;
      tryApply();
    },
    onVisibilityChange(hidden: boolean) {
      if (!hidden) {
        tryApply();
      }
    },
  };
}

export function initServiceWorker(isBusy: () => boolean): void {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return;
  }

  let updateSWFn: ((reloadPage?: boolean) => Promise<void>) | null = null;
  const coordinator = createSwUpdateCoordinator(isBusy, () => {
    void updateSWFn?.(true);
  });

  updateSWFn = registerSW({
    immediate: true,
    onNeedRefresh() {
      coordinator.onNeedRefresh();
    },
  });

  document.addEventListener('visibilitychange', () => {
    coordinator.onVisibilityChange(document.hidden);
  });
}
