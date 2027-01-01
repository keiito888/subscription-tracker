export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[];
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
  prompt(): Promise<void>;
}

export function isStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const displayModeStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches === true;
  const iosStandalone =
    typeof navigator !== 'undefined' &&
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return displayModeStandalone || iosStandalone;
}

export function isOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

export interface RegisterServiceWorkerOptions {
  swUrl?: string;
  onUpdateAvailable?: (applyUpdate: () => void) => void;
  onReload?: () => void;
}

export async function registerServiceWorker(
  options: RegisterServiceWorkerOptions = {}
): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }

  const {
    swUrl = './sw.js',
    onUpdateAvailable,
    onReload = () => window.location.reload(),
  } = options;

  try {
    const registration = await navigator.serviceWorker.register(swUrl);

    let refreshing = false;
    const applyUpdate = () => {
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        onReload();
      });
      registration.waiting?.postMessage({ type: 'SKIP_WAITING' });
    };

    if (registration.waiting) {
      onUpdateAvailable?.(applyUpdate);
    }

    registration.addEventListener('updatefound', () => {
      const installing = registration.installing;
      if (!installing) return;
      installing.addEventListener('statechange', () => {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          onUpdateAvailable?.(applyUpdate);
        }
      });
    });

    return registration;
  } catch (e) {
    console.error('Failed to register service worker:', e);
    return null;
  }
}
