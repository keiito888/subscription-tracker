import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  THEME_STORAGE_KEY,
  getSystemPrefersDark,
  resolveTheme,
  getNextThemePreference,
  loadThemePreference,
  saveThemePreference,
  applyResolvedTheme,
} from '../theme';

describe('theme utilities', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.querySelector('meta[name="theme-color"]')?.remove();
  });

  it('cycles theme preferences in system -> light -> dark -> system order', () => {
    expect(getNextThemePreference('system')).toBe('light');
    expect(getNextThemePreference('light')).toBe('dark');
    expect(getNextThemePreference('dark')).toBe('system');
  });

  it('resolves explicit and system preferences', () => {
    expect(resolveTheme('light', true)).toBe('light');
    expect(resolveTheme('dark', false)).toBe('dark');
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
  });

  it('safely returns false when window.matchMedia is unavailable', () => {
    vi.stubGlobal('matchMedia', undefined);
    expect(getSystemPrefersDark()).toBe(false);
  });

  it('reads matchMedia result when available', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: true }));
    expect(getSystemPrefersDark()).toBe(true);
  });

  it('loads, saves, and falls back to system on invalid values or storage errors', () => {
    expect(loadThemePreference()).toBe('system');
    expect(saveThemePreference('dark')).toBe(true);
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(loadThemePreference()).toBe('dark');

    localStorage.setItem(THEME_STORAGE_KEY, 'unknown');
    expect(loadThemePreference()).toBe('system');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });
    expect(loadThemePreference()).toBe('system');
    expect(saveThemePreference('light')).toBe(false);
    errorSpy.mockRestore();
  });

  it('applies dark class and updates meta[name="theme-color"]', () => {
    const meta = document.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    meta.setAttribute('content', '#059669');
    document.head.appendChild(meta);

    applyResolvedTheme('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(meta.getAttribute('content')).toBe('#0f172a');

    applyResolvedTheme('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(meta.getAttribute('content')).toBe('#059669');
  });
});
