import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from '../../App';
import { STORAGE_KEY, CORRUPTED_BACKUP_KEY, EXCHANGE_RATES_STORAGE_KEY } from '../../utils/storage';
import { THEME_STORAGE_KEY } from '../../utils/theme';
import { formatLocalDate } from '../../utils/calculations';

describe('App persistence and multi-tab sync', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('shows corruption alert and preserves raw corrupted data when localStorage JSON is broken', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(STORAGE_KEY, '{corrupted');

    render(<App />);

    expect(screen.getByRole('alert')).toHaveTextContent('保存データの読み込みに失敗したため');
    expect(localStorage.getItem(CORRUPTED_BACKUP_KEY)).toBe('{corrupted');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{corrupted');
    errorSpy.mockRestore();
  });

  it('shows an error toast instead of success toast when saving fails', async () => {
    const user = userEvent.setup();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'sub-existing',
          name: 'Existing App',
          price: 1000,
          currency: 'JPY',
          cycle: 'monthly',
          category: 'software',
          status: 'active',
          nextBillingDate: '2027-01-15',
          paymentMethod: 'Card',
          usageFrequency: 'daily',
          satisfaction: 5,
          notifyDaysBefore: 3,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    render(<App />);

    await user.click(screen.getByRole('button', { name: 'Existing Appを削除' }));
    await user.click(screen.getByRole('button', { name: '削除する' }));

    expect(screen.getByRole('status')).toHaveTextContent('データの保存に失敗しました');
    expect(screen.queryByText(/削除しました。/)).not.toBeInTheDocument();
    errorSpy.mockRestore();
  });

  it('syncs subscriptions when another tab dispatches a storage event', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
    render(<App />);

    expect(screen.getByText('合計 0 件登録')).toBeInTheDocument();

    const updated = [
      {
        id: 'tab-sub-1',
        name: 'Other Tab Service',
        price: 1200,
        currency: 'JPY',
        cycle: 'monthly',
        category: 'music',
        status: 'active',
        nextBillingDate: '2027-02-01',
        paymentMethod: 'Card',
        usageFrequency: 'weekly',
        satisfaction: 4,
        notifyDaysBefore: 3,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: STORAGE_KEY,
          newValue: JSON.stringify(updated),
        })
      );
    });

    expect(screen.getByText('合計 1 件登録')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 4, name: 'Other Tab Service' })).toBeInTheDocument();
  });

  it('fires browser notification only once per day when mounted with upcoming subscriptions', () => {
    const mockNotification = vi.fn();
    Object.defineProperty(mockNotification, 'permission', { value: 'granted' });
    vi.stubGlobal('Notification', mockNotification);

    const today = formatLocalDate(new Date());
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'urgent-1',
          name: 'Urgent App',
          price: 980,
          currency: 'JPY',
          cycle: 'monthly',
          category: 'video',
          status: 'active',
          nextBillingDate: today,
          paymentMethod: 'Card',
          usageFrequency: 'daily',
          satisfaction: 5,
          notifyDaysBefore: 3,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );

    const { unmount } = render(<App />);
    expect(mockNotification).toHaveBeenCalledTimes(1);
    unmount();

    render(<App />);
    expect(mockNotification).toHaveBeenCalledTimes(1);
  });

  it('filters subscription list when clicking a payment method summary button and toggles off on second click', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'pm-1',
          name: 'Rakuten Sub',
          price: 1000,
          currency: 'JPY',
          cycle: 'monthly',
          category: 'video',
          status: 'active',
          nextBillingDate: '2027-02-01',
          paymentMethod: '楽天カード',
          usageFrequency: 'daily',
          satisfaction: 5,
          notifyDaysBefore: 3,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'pm-2',
          name: 'SMBC Sub',
          price: 2000,
          currency: 'JPY',
          cycle: 'monthly',
          category: 'software',
          status: 'active',
          nextBillingDate: '2027-02-05',
          paymentMethod: '三井住友カード',
          usageFrequency: 'daily',
          satisfaction: 5,
          notifyDaysBefore: 3,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );

    render(<App />);

    const smbcBtn = screen.getByRole('button', { name: /三井住友カード/ });
    await user.click(smbcBtn);
    expect(smbcBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { level: 4, name: 'SMBC Sub' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 4, name: 'Rakuten Sub' })).not.toBeInTheDocument();

    await user.click(smbcBtn);
    expect(smbcBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('heading', { level: 4, name: 'Rakuten Sub' })).toBeInTheDocument();
  });

  it('filters subscription list when clicking a category summary button and stays synced with category select', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'cat-1',
          name: 'Video Sub',
          price: 1500,
          currency: 'JPY',
          cycle: 'monthly',
          category: 'video',
          status: 'active',
          nextBillingDate: '2027-02-01',
          paymentMethod: '楽天カード',
          usageFrequency: 'daily',
          satisfaction: 5,
          notifyDaysBefore: 3,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'cat-2',
          name: 'Music Sub',
          price: 980,
          currency: 'JPY',
          cycle: 'monthly',
          category: 'music',
          status: 'active',
          nextBillingDate: '2027-02-05',
          paymentMethod: '楽天カード',
          usageFrequency: 'daily',
          satisfaction: 5,
          notifyDaysBefore: 3,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );

    render(<App />);

    const videoBtn = screen.getByRole('button', { name: /動画・配信/ });
    const categorySelect = screen.getByLabelText('カテゴリで絞り込み');

    await user.click(videoBtn);
    expect(videoBtn).toHaveAttribute('aria-pressed', 'true');
    expect(categorySelect).toHaveValue('video');
    expect(screen.getByRole('heading', { level: 4, name: 'Video Sub' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 4, name: 'Music Sub' })).not.toBeInTheDocument();

    await user.click(videoBtn);
    expect(videoBtn).toHaveAttribute('aria-pressed', 'false');
    expect(categorySelect).toHaveValue('all');
    expect(screen.getByRole('heading', { level: 4, name: 'Music Sub' })).toBeInTheDocument();

    await user.selectOptions(categorySelect, 'music');
    expect(screen.getByRole('button', { name: /音楽・ポッドキャスト/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('updates an existing subscription diff while adding new ones from MoneyForward sample CSV', async () => {
    const user = userEvent.setup();
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify([
        {
          id: 'nf-existing',
          name: 'Netflix',
          price: 1200,
          currency: 'JPY',
          cycle: 'monthly',
          category: 'video',
          status: 'active',
          nextBillingDate: '2026-01-15',
          paymentMethod: '楽天カード',
          usageFrequency: 'daily',
          satisfaction: 5,
          memo: '既存メモ保持テスト',
          notifyDaysBefore: 3,
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ])
    );

    render(<App />);

    await user.click(screen.getByRole('button', { name: /マネフォ連携/ }));
    await user.click(screen.getByRole('button', { name: 'サンプルCSVで試す' }));
    await user.click(screen.getByRole('button', { name: /新規 4 件追加・1 件を差分更新/ }));

    expect(screen.getByRole('status')).toHaveTextContent('4件を追加・1件を差分更新しました。');
    expect(screen.getByText('合計 5 件登録')).toBeInTheDocument();
    expect(screen.getByText('既存メモ保持テスト')).toBeInTheDocument();
    expect(screen.getByText('¥1,490')).toBeInTheDocument();
  });

  it('toggles offline status banner on offline and online events', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
    render(<App />);

    expect(screen.queryByText(/オフラインで動作中です/)).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText(/オフラインで動作中です/)).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText(/オフラインで動作中です/)).not.toBeInTheDocument();
  });

  it('shows install button on beforeinstallprompt and calls prompt on click', async () => {
    const user = userEvent.setup();
    localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
    render(<App />);

    expect(screen.queryByRole('button', { name: 'アプリをインストール' })).not.toBeInTheDocument();

    const promptMock = vi.fn().mockResolvedValue(undefined);
    const installEvent = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), {
      platforms: ['web'],
      userChoice: Promise.resolve({ outcome: 'accepted' as const, platform: 'web' }),
      prompt: promptMock,
    });

    act(() => {
      window.dispatchEvent(installEvent);
    });

    const installButton = screen.getByRole('button', { name: 'アプリをインストール' });
    await user.click(installButton);

    expect(promptMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'アプリをインストール' })).not.toBeInTheDocument();
  });

  it('restores subscriptions and custom exchange rates from a v2 JSON backup via BackupModal', async () => {
    const user = userEvent.setup();
    localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
    render(<App />);

    await user.click(screen.getByRole('button', { name: 'データ管理・バックアップを開く' }));

    const fileInput = document.querySelector('input[type="file"][accept=".json"]') as HTMLInputElement;
    const backupFile = new File(
      [
        JSON.stringify({
          version: 2,
          exportedAt: '2027-01-02T00:00:00.000Z',
          subscriptions: [
            {
              id: 'restored-usd',
              name: 'Claude Pro',
              price: 20,
              currency: 'USD',
              cycle: 'monthly',
              category: 'software',
              status: 'active',
              nextBillingDate: '2027-02-01',
              paymentMethod: 'Card',
              usageFrequency: 'daily',
              satisfaction: 5,
              notifyDaysBefore: 3,
              createdAt: '2026-01-01T00:00:00.000Z',
              updatedAt: '2026-01-01T00:00:00.000Z',
            },
          ],
          exchangeRates: { JPY: 1, USD: 160, EUR: 170 },
        }),
      ],
      'backup-v2.json',
      { type: 'application/json' }
    );

    await user.upload(fileInput, backupFile);

    expect(await screen.findByText('合計 1 件登録')).toBeInTheDocument();
    expect(screen.getByText(/1 USD = ¥160 \/ 1 EUR = ¥170/)).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(EXCHANGE_RATES_STORAGE_KEY) || '{}')).toEqual({
      JPY: 1,
      USD: 160,
      EUR: 170,
    });
  });

  it('cycles theme preference, persists to localStorage, toggles html.dark, and syncs via storage event', async () => {
    const user = userEvent.setup();
    localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
    render(<App />);

    // Initial: system (matchMedia unavailable -> light)
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // system -> light
    await user.click(screen.getByRole('button', { name: 'テーマ切替: 現在システム（クリックでライト）' }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // light -> dark
    await user.click(screen.getByRole('button', { name: 'テーマ切替: 現在ライト（クリックでダーク）' }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // dark -> system
    await user.click(screen.getByRole('button', { name: 'テーマ切替: 現在ダーク（クリックでシステム）' }));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('system');
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    // Multi-tab sync -> dark
    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: THEME_STORAGE_KEY,
          newValue: 'dark',
        })
      );
    });
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(
      screen.getByRole('button', { name: 'テーマ切替: 現在ダーク（クリックでシステム）' })
    ).toBeInTheDocument();
  });
});
