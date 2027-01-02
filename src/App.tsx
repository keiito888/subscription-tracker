import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { Category, Currency, Subscription } from './types/subscription';
import { DEFAULT_EXCHANGE_RATES } from './utils/constants';
import {
  STORAGE_KEY,
  EXCHANGE_RATES_STORAGE_KEY,
  loadSubscriptionsWithStatus,
  parseSubscriptionsBackup,
  saveSubscriptions,
  loadExchangeRates,
  saveExchangeRates,
  sanitizeExchangeRates,
} from './utils/storage';
import {
  formatLocalDate,
  isUpcomingSubscription,
  isWasteCandidate,
  isOverdueSubscription,
  rollForwardBillingDate,
} from './utils/calculations';
import {
  getBrowserNotificationPermission,
  hasNotifiedToday,
  markNotifiedToday,
  showBrowserNotification,
} from './utils/calendar';
import { Header } from './components/Header';
import { Dashboard } from './components/Dashboard';
import { SubscriptionList } from './components/SubscriptionList';
import { SubscriptionModal } from './components/SubscriptionModal';
import { MoneyForwardModal } from './components/MoneyForwardModal';
import { WasteCleanerModal } from './components/WasteCleanerModal';
import { CalendarModal } from './components/CalendarModal';
import { BackupModal } from './components/BackupModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { CheckCircle2, AlertCircle, X, WifiOff, RefreshCw } from 'lucide-react';
import {
  isOnline,
  isStandaloneMode,
  registerServiceWorker,
  type BeforeInstallPromptEvent,
} from './utils/pwa';
import {
  THEME_STORAGE_KEY,
  applyResolvedTheme,
  getNextThemePreference,
  isThemePreference,
  loadThemePreference,
  resolveTheme,
  saveThemePreference,
  type ThemePreference,
} from './utils/theme';

interface ToastMessage {
  id: number;
  type: 'success' | 'error';
  text: string;
}

export const App: React.FC = () => {
  const [initialLoad] = useState(() => loadSubscriptionsWithStatus());
  const [subscriptions, setSubscriptions] = useState<Subscription[]>(initialLoad.subscriptions);
  const [exchangeRates, setExchangeRates] = useState<Record<Currency, number>>(() =>
    loadExchangeRates()
  );
  const [isDataCorrupted, setIsDataCorrupted] = useState<boolean>(
    initialLoad.status === 'corrupted'
  );
  const subscriptionsRef = useRef<Subscription[]>(initialLoad.subscriptions);

  // モーダル表示状態
  const [isAddEditOpen, setIsAddEditOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<Subscription | null>(null);
  const [isMfOpen, setIsMfOpen] = useState(false);
  const [isWasteOpen, setIsWasteOpen] = useState(false);
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [pendingDeleteSub, setPendingDeleteSub] = useState<Subscription | null>(null);
  const [isRollForwardConfirmOpen, setIsRollForwardConfirmOpen] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<Category | 'all'>('all');
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState<string>('all');
  const [themePreference, setThemePreference] = useState<ThemePreference>(() =>
    loadThemePreference()
  );
  const [online, setOnline] = useState<boolean>(() => isOnline());
  const [deferredInstallPrompt, setDeferredInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [applyPwaUpdate, setApplyPwaUpdate] = useState<(() => void) | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((text: string, type: 'success' | 'error' = 'success') => {
    setToast({ id: Date.now(), type, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 初回マウント時の更新間近通知チェック（同日重複を抑止）
  useEffect(() => {
    if (getBrowserNotificationPermission() !== 'granted') return;
    const todayStr = formatLocalDate(new Date());
    if (hasNotifiedToday(todayStr)) return;

    const urgent = initialLoad.subscriptions.filter((s) =>
      isUpcomingSubscription(s, Math.max(0, s.notifyDaysBefore ?? 3))
    );

    if (urgent.length > 0) {
      const shown = showBrowserNotification('【SubTrack】更新間近のサブスクがあります', {
        body: `${urgent.map((u) => u.name).join('、')} の請求・更新が間近です。確認してください。`,
      });
      if (shown) {
        markNotifiedToday(todayStr);
      }
    }
  }, [initialLoad.subscriptions]);

  // オンライン・オフライン状態および PWA インストールイベント監視
  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    const handleBeforeInstallPrompt = (event: Event) => {
      if (isStandaloneMode()) return;
      event.preventDefault();
      setDeferredInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      setDeferredInstallPrompt(null);
      showToast('SubTrack をアプリとしてインストールしました。');
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [showToast]);

  // 本番ビルドのみ Service Worker を登録
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    void registerServiceWorker({
      onUpdateAvailable: (apply) => setApplyPwaUpdate(() => apply),
    });
  }, []);

  // テーマ反映および OS 設定変更の監視
  useEffect(() => {
    applyResolvedTheme(resolveTheme(themePreference));
    if (themePreference !== 'system') return;
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = () => {
      applyResolvedTheme(resolveTheme('system', mql.matches));
    };
    mql.addEventListener('change', handleChange);
    return () => mql.removeEventListener('change', handleChange);
  }, [themePreference]);

  const handleInstallApp = useCallback(async () => {
    if (!deferredInstallPrompt) return;
    await deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice;
    if (choice.outcome === 'accepted') {
      setDeferredInstallPrompt(null);
    }
  }, [deferredInstallPrompt]);

  // マルチタブ間の localStorage 更新を同期
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY) {
        setThemePreference(isThemePreference(event.newValue) ? event.newValue : 'system');
        return;
      }

      if (event.key === EXCHANGE_RATES_STORAGE_KEY) {
        if (event.newValue === null) {
          setExchangeRates({ ...DEFAULT_EXCHANGE_RATES });
          return;
        }
        try {
          const parsed: unknown = JSON.parse(event.newValue);
          setExchangeRates(sanitizeExchangeRates(parsed));
        } catch {
          // 不正なJSONは無視
        }
        return;
      }

      if (event.key !== STORAGE_KEY) return;
      if (event.newValue === null) {
        subscriptionsRef.current = [];
        setSubscriptions([]);
        setIsDataCorrupted(false);
        return;
      }
      try {
        const parsed: unknown = JSON.parse(event.newValue);
        const result = parseSubscriptionsBackup(parsed);
        if (!result) return;
        subscriptionsRef.current = result.valid;
        setSubscriptions(result.valid);
        setIsDataCorrupted(false);
      } catch {
        // 他タブから不正なJSONが入った場合は現状態を維持
      }
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  // 変更時にlocalStorage自動保存（関数型更新と保存成否チェック）
  const applySubscriptionsUpdate = useCallback(
    (updater: (prev: Subscription[]) => Subscription[], successMessage?: string): boolean => {
      const next = updater(subscriptionsRef.current);
      subscriptionsRef.current = next;
      setSubscriptions(next);
      const saved = saveSubscriptions(next);
      if (!saved) {
        showToast(
          'データの保存に失敗しました。ブラウザの保存容量やプライベートモード設定を確認してください。',
          'error'
        );
      } else if (successMessage) {
        showToast(successMessage, 'success');
      }
      return saved;
    },
    [showToast]
  );

  // 1件追加または更新
  const handleSaveSubscription = (sub: Subscription) => {
    let isEdit = false;
    const saved = applySubscriptionsUpdate((prev) => {
      isEdit = prev.some((s) => s.id === sub.id);
      return isEdit ? prev.map((s) => (s.id === sub.id ? sub : s)) : [sub, ...prev];
    });
    if (saved) {
      showToast(isEdit ? `「${sub.name}」を更新しました。` : `「${sub.name}」を追加しました。`);
    }
  };

  // 1件更新
  const handleUpdateSingle = (sub: Subscription) => {
    applySubscriptionsUpdate((prev) => prev.map((s) => (s.id === sub.id ? sub : s)));
  };

  // 1件削除確認モーダルを開く
  const handleDeleteSubscription = (id: string) => {
    const target = subscriptionsRef.current.find((s) => s.id === id);
    if (!target) return;
    setPendingDeleteSub(target);
  };

  const handleConfirmDelete = () => {
    if (!pendingDeleteSub) return;
    const targetId = pendingDeleteSub.id;
    const targetName = pendingDeleteSub.name;
    applySubscriptionsUpdate(
      (prev) => prev.filter((s) => s.id !== targetId),
      `「${targetName}」を削除しました。`
    );
    setPendingDeleteSub(null);
  };

  // 請求日を過ぎた契約中サブスクを、今日以降の直近の請求日へ一括で繰り越す
  const overdueSubs = subscriptions.filter((s) => isOverdueSubscription(s));

  const handleConfirmRollForward = () => {
    const now = new Date();
    const nowIso = now.toISOString();
    let count = 0;
    const next = subscriptionsRef.current.map((s) => {
      if (!isOverdueSubscription(s, now)) return s;
      count++;
      return {
        ...s,
        // 請求日アンカー未記録なら、繰り越し前の日付を基準として記録
        firstBillingDate: s.firstBillingDate ?? s.nextBillingDate,
        nextBillingDate: rollForwardBillingDate(s, now),
        updatedAt: nowIso,
      };
    });
    setIsRollForwardConfirmOpen(false);
    if (count === 0) return;
    applySubscriptionsUpdate(() => next, `${count}件の次回請求日を更新しました。`);
  };

  // マネフォCSVからの一括追加・既存サブスク差分更新
  const handleImportMoneyForward = (
    newSubs: Subscription[],
    updatedSubs: Subscription[] = []
  ) => {
    if (newSubs.length === 0 && updatedSubs.length === 0) return;
    const updatedMap = new Map(updatedSubs.map((s) => [s.id, s]));
    const message =
      newSubs.length > 0 && updatedSubs.length > 0
        ? `${newSubs.length}件を追加・${updatedSubs.length}件を差分更新しました。`
        : updatedSubs.length > 0
        ? `${updatedSubs.length}件のサブスクを差分更新しました。`
        : `${newSubs.length}件のサブスクを取り込みました。`;
    applySubscriptionsUpdate(
      (prev) => [...newSubs, ...prev.map((s) => updatedMap.get(s.id) ?? s)],
      message
    );
  };

  // バックアップ復元
  const handleRestore = (
    restored: Subscription[],
    restoredExchangeRates?: Record<Currency, number>
  ): boolean => {
    const saved = applySubscriptionsUpdate(() => restored);
    if (!saved) {
      return false;
    }
    setIsDataCorrupted(false);
    if (restoredExchangeRates) {
      const sanitized = sanitizeExchangeRates(restoredExchangeRates);
      setExchangeRates(sanitized);
      const ratesSaved = saveExchangeRates(sanitized);
      if (!ratesSaved) {
        showToast(
          '為替レートの保存に失敗しました。ブラウザの保存容量やプライベートモード設定を確認してください。',
          'error'
        );
        return false;
      }
    }
    return true;
  };

  // 編集モーダルを開く
  const handleOpenEdit = (sub: Subscription) => {
    setEditingSub(sub);
    setIsAddEditOpen(true);
  };

  // 新規追加モーダルを開く
  const handleOpenAdd = () => {
    setEditingSub(null);
    setIsAddEditOpen(true);
  };

  const handleUpdateExchangeRates = useCallback(
    (nextRates: Record<Currency, number>) => {
      const sanitized = sanitizeExchangeRates(nextRates);
      setExchangeRates(sanitized);
      const saved = saveExchangeRates(sanitized);
      if (!saved) {
        showToast(
          '為替レートの保存に失敗しました。ブラウザの保存容量やプライベートモード設定を確認してください。',
          'error'
        );
      } else {
        showToast(`為替レートを更新しました（1 USD = ¥${sanitized.USD} / 1 EUR = ¥${sanitized.EUR}）。`);
      }
    },
    [showToast]
  );

  const handleSelectCategoryFromDashboard = useCallback((category: Category | 'all') => {
    setSelectedCategory((prev) => (category === 'all' || prev === category ? 'all' : category));
  }, []);

  const handleSelectPaymentMethodFromDashboard = useCallback((method: string) => {
    setSelectedPaymentMethod((prev) => (method === 'all' || prev === method ? 'all' : method));
  }, []);

  const handleCycleTheme = useCallback(() => {
    const next = getNextThemePreference(themePreference);
    setThemePreference(next);
    const saved = saveThemePreference(next);
    if (!saved) {
      showToast(
        'テーマ設定の保存に失敗しました。ブラウザの保存容量やプライベートモード設定を確認してください。',
        'error'
      );
    }
  }, [themePreference, showToast]);

  // 無駄サブスク（断捨離推奨）件数
  const wasteCount = subscriptions.filter((s) => isWasteCandidate(s, exchangeRates)).length;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors">
      {/* ナビゲーションバー */}
      <Header
        onOpenAddModal={handleOpenAdd}
        onOpenMfModal={() => setIsMfOpen(true)}
        onOpenWasteModal={() => setIsWasteOpen(true)}
        onOpenCalendarModal={() => setIsCalendarOpen(true)}
        onOpenBackupModal={() => setIsBackupOpen(true)}
        wasteCount={wasteCount}
        canInstallApp={deferredInstallPrompt !== null}
        onInstallApp={handleInstallApp}
        themePreference={themePreference}
        onCycleTheme={handleCycleTheme}
      />

      {/* メインコンテンツ */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
        {isDataCorrupted && (
          <div
            role="alert"
            className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-2xl px-4 py-3 flex items-start justify-between gap-3 text-xs text-rose-800 dark:text-rose-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed font-medium">
                保存データの読み込みに失敗したためサンプルデータを表示しています（破損データはブラウザ内に退避済み）。バックアップファイルから復元してください。
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsDataCorrupted(false)}
              aria-label="警告を閉じる"
              className="p-1 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-900/60 transition-colors shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {!online && (
          <div
            role="status"
            className="bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-2xl px-4 py-2.5 flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-200 font-medium"
          >
            <WifiOff className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
            <span>
              オフラインで動作中です。データはこのブラウザ内に保存され、そのまま確認・編集できます。
            </span>
          </div>
        )}

        {applyPwaUpdate && (
          <div
            role="status"
            className="bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-900 dark:text-emerald-200"
          >
            <div className="flex items-center gap-2 font-semibold">
              <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>新しいバージョンの SubTrack が利用可能です</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={applyPwaUpdate}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-colors"
              >
                今すぐ更新
              </button>
              <button
                type="button"
                onClick={() => setApplyPwaUpdate(null)}
                aria-label="更新通知を閉じる"
                className="p-1 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* ダッシュボード */}
        <Dashboard
          subscriptions={subscriptions}
          exchangeRates={exchangeRates}
          onUpdateExchangeRates={handleUpdateExchangeRates}
          selectedCategory={selectedCategory}
          onSelectCategory={handleSelectCategoryFromDashboard}
          selectedPaymentMethod={selectedPaymentMethod}
          onSelectPaymentMethod={handleSelectPaymentMethodFromDashboard}
          onOpenWasteModal={() => setIsWasteOpen(true)}
          onSelectSubscription={handleOpenEdit}
          onRollForwardOverdue={() => setIsRollForwardConfirmOpen(true)}
        />

        {/* サブスク一覧セクション */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              契約サブスク一覧
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">
              合計 {subscriptions.length} 件登録
            </span>
          </div>

          <SubscriptionList
            subscriptions={subscriptions}
            exchangeRates={exchangeRates}
            selectedCategory={selectedCategory}
            onSelectCategory={setSelectedCategory}
            selectedPaymentMethod={selectedPaymentMethod}
            onSelectPaymentMethod={setSelectedPaymentMethod}
            onEdit={handleOpenEdit}
            onDelete={handleDeleteSubscription}
            onUpdate={handleUpdateSingle}
            onAddNew={handleOpenAdd}
          />
        </section>
      </main>

      {/* フッター */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-6 mt-12 text-center text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span className="font-bold text-slate-700 dark:text-slate-200">SubTrack</span>
            <span>—</span>
            <span>マネーフォワード ME 連携 &amp; サブスク断捨離ツール</span>
          </div>
          <div>すべてのデータはブラウザ（localStorage）に安全に保存されます</div>
        </div>
      </footer>

      {/* トースト通知 */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 right-5 z-50 max-w-sm flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-lg border text-xs font-semibold ${
            toast.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              : 'bg-emerald-50 dark:bg-emerald-950 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
          )}
          <span className="leading-snug">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="通知を閉じる"
            className="p-1 rounded-lg hover:bg-black/5 dark:hover:bg-white/10 transition-colors ml-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* モーダル群 */}
      <SubscriptionModal
        key={isAddEditOpen ? editingSub?.id ?? 'new-sub' : 'closed'}
        isOpen={isAddEditOpen}
        onClose={() => setIsAddEditOpen(false)}
        onSave={handleSaveSubscription}
        subscriptionToEdit={editingSub}
      />

      <MoneyForwardModal
        isOpen={isMfOpen}
        onClose={() => setIsMfOpen(false)}
        onImport={handleImportMoneyForward}
        existingSubscriptions={subscriptions}
      />

      <WasteCleanerModal
        isOpen={isWasteOpen}
        onClose={() => setIsWasteOpen(false)}
        subscriptions={subscriptions}
        exchangeRates={exchangeRates}
        onUpdateSubscription={handleUpdateSingle}
      />

      <CalendarModal
        isOpen={isCalendarOpen}
        onClose={() => setIsCalendarOpen(false)}
        subscriptions={subscriptions}
      />

      <BackupModal
        isOpen={isBackupOpen}
        onClose={() => setIsBackupOpen(false)}
        subscriptions={subscriptions}
        exchangeRates={exchangeRates}
        onRestore={handleRestore}
        onNotify={showToast}
      />

      <ConfirmDialog
        isOpen={pendingDeleteSub !== null}
        title="サブスクの削除"
        message={`「${pendingDeleteSub?.name ?? ''}」を削除してもよろしいですか？この操作は取り消せません。`}
        confirmLabel="削除する"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDeleteSub(null)}
      />

      <ConfirmDialog
        isOpen={isRollForwardConfirmOpen}
        title="次回請求日の一括更新"
        message={`請求日を過ぎた ${overdueSubs.length} 件（${overdueSubs
          .map((s) => s.name)
          .join('、')}）の次回請求日を、今日以降の直近の請求日へ進めます。すでに解約したものがあれば、先にステータスを「解約済」に変更してください。`}
        confirmLabel="一括更新する"
        variant="warning"
        onConfirm={handleConfirmRollForward}
        onCancel={() => setIsRollForwardConfirmOpen(false)}
      />
    </div>
  );
};

export default App;
