import { describe, it, expect, vi, afterEach } from 'vitest';
import { isStandaloneMode, registerServiceWorker } from '../pwa';

describe('pwa utilities', () => {
  const originalMatchMedia = window.matchMedia;
  const originalServiceWorker = navigator.serviceWorker;
  const originalStandalone = (navigator as Navigator & { standalone?: boolean }).standalone;

  afterEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      value: originalMatchMedia,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'serviceWorker', {
      value: originalServiceWorker,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'standalone', {
      value: originalStandalone,
      configurable: true,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  it('detects standalone mode via matchMedia or navigator.standalone', () => {
    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: false }),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'standalone', {
      value: false,
      configurable: true,
      writable: true,
    });
    expect(isStandaloneMode()).toBe(false);

    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: true }),
      configurable: true,
      writable: true,
    });
    expect(isStandaloneMode()).toBe(true);

    Object.defineProperty(window, 'matchMedia', {
      value: vi.fn().mockReturnValue({ matches: false }),
      configurable: true,
      writable: true,
    });
    Object.defineProperty(navigator, 'standalone', {
      value: true,
      configurable: true,
      writable: true,
    });
    expect(isStandaloneMode()).toBe(true);
  });

  it('returns null when serviceWorker is unavailable', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    // Remove property so 'serviceWorker' in navigator is false
    delete (navigator as unknown as { serviceWorker?: unknown }).serviceWorker;
    expect(await registerServiceWorker()).toBeNull();
  });

  it('notifies update availability, posts SKIP_WAITING, and reloads once on controllerchange', async () => {
    const postMessage = vi.fn();
    const swListeners = new Map<string, Array<() => void>>();
    const registration = {
      waiting: { postMessage },
      installing: null,
      addEventListener: vi.fn(),
    };
    const mockSwContainer = {
      controller: {},
      register: vi.fn().mockResolvedValue(registration),
      addEventListener: vi.fn((type: string, listener: () => void) => {
        const list = swListeners.get(type) ?? [];
        list.push(listener);
        swListeners.set(type, list);
      }),
    };
    Object.defineProperty(navigator, 'serviceWorker', {
      value: mockSwContainer,
      configurable: true,
      writable: true,
    });

    const onReload = vi.fn();
    let capturedApply: (() => void) | undefined;
    const result = await registerServiceWorker({
      onUpdateAvailable: (apply) => {
        capturedApply = apply;
      },
      onReload,
    });

    expect(result).toBe(registration);
    expect(mockSwContainer.register).toHaveBeenCalledWith('./sw.js');
    expect(capturedApply).toBeDefined();

    capturedApply?.();
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });

    const controllerListeners = swListeners.get('controllerchange') ?? [];
    controllerListeners.forEach((fn) => fn());
    controllerListeners.forEach((fn) => fn());
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('catches registration errors and returns null', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.defineProperty(navigator, 'serviceWorker', {
      value: {
        register: vi.fn().mockRejectedValue(new Error('SW failed')),
      },
      configurable: true,
      writable: true,
    });

    expect(await registerServiceWorker()).toBeNull();
    expect(errorSpy).toHaveBeenCalled();
  });
});
