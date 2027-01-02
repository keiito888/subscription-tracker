import React from 'react';
import {
  Plus,
  FileSpreadsheet,
  Sparkles,
  Calendar,
  Download,
  Smartphone,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';
import {
  THEME_LABELS,
  getNextThemePreference,
  type ThemePreference,
} from '../utils/theme';

interface HeaderProps {
  onOpenAddModal: () => void;
  onOpenMfModal: () => void;
  onOpenWasteModal: () => void;
  onOpenCalendarModal: () => void;
  onOpenBackupModal: () => void;
  wasteCount: number;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  themePreference?: ThemePreference;
  onCycleTheme?: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  onOpenAddModal,
  onOpenMfModal,
  onOpenWasteModal,
  onOpenCalendarModal,
  onOpenBackupModal,
  wasteCount,
  canInstallApp = false,
  onInstallApp,
  themePreference = 'system',
  onCycleTheme,
}) => {
  const nextTheme = getNextThemePreference(themePreference);
  const ThemeIcon =
    themePreference === 'dark' ? Moon : themePreference === 'light' ? Sun : Monitor;

  return (
    <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* ロゴ */}
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center shadow-md shadow-emerald-200 dark:shadow-none text-white font-bold text-xl">
              S
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-emerald-700 to-teal-600 dark:from-emerald-400 dark:to-teal-300">
                  SubTrack
                </span>
                <span className="text-xs px-2 py-0.5 rounded-full font-medium bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/70">
                  家計簿連携
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 hidden sm:block">
                サブスク一元管理 &amp; 自動検知断捨離ツール
              </p>
            </div>
          </div>

          {/* アクションボタン群 */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {/* 無駄検知・断捨離ボタン */}
            <button
              type="button"
              onClick={onOpenWasteModal}
              aria-label={wasteCount > 0 ? `断捨離診断 (${wasteCount}件の候補)` : '断捨離診断'}
              className={`relative inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-semibold rounded-lg transition-all ${
                wasteCount > 0
                  ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-sm shadow-amber-200 dark:shadow-none animate-pulse motion-reduce:animate-none'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200'
              }`}
              title="無駄サブスクの診断と断捨離シミュレーション"
            >
              <Sparkles className="w-4 h-4" />
              <span className="hidden sm:inline">断捨離診断</span>
              {wasteCount > 0 && (
                <span className="bg-red-600 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                  {wasteCount}
                </span>
              )}
            </button>

            {/* マネーフォワード連携ボタン */}
            <button
              type="button"
              onClick={onOpenMfModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs sm:text-sm font-medium rounded-lg bg-orange-50 hover:bg-orange-100 text-orange-700 border border-orange-200 dark:bg-orange-950/50 dark:hover:bg-orange-900/50 dark:text-orange-300 dark:border-orange-800/70 transition-colors"
              title="マネーフォワード ME の明細CSVからサブスクを自動検知"
            >
              <FileSpreadsheet className="w-4 h-4 text-orange-600 dark:text-orange-400" />
              <span className="hidden sm:inline">マネフォ連携</span>
              <span className="sm:hidden">MF連携</span>
            </button>

            {/* カレンダー連携ボタン */}
            <button
              type="button"
              onClick={onOpenCalendarModal}
              aria-label="更新通知・カレンダー連携を開く"
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800 rounded-lg transition-colors"
              title="更新通知・カレンダー連携 (.ics / Googleカレンダー)"
            >
              <Calendar className="w-5 h-5" />
            </button>

            {/* バックアップ・復元ボタン */}
            <button
              type="button"
              onClick={onOpenBackupModal}
              aria-label="データ管理・バックアップを開く"
              className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800 rounded-lg transition-colors"
              title="バックアップ・エクスポート・初期化"
            >
              <Download className="w-5 h-5" />
            </button>

            {/* テーマ切替ボタン */}
            {onCycleTheme && (
              <button
                type="button"
                onClick={onCycleTheme}
                aria-label={`テーマ切替: 現在${THEME_LABELS[themePreference]}（クリックで${THEME_LABELS[nextTheme]}）`}
                title={`テーマ: ${THEME_LABELS[themePreference]}（クリックで${THEME_LABELS[nextTheme]}へ切替）`}
                className="p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-300 dark:hover:text-white dark:hover:bg-slate-800 rounded-lg transition-colors"
              >
                <ThemeIcon className="w-5 h-5" />
              </button>
            )}

            {/* アプリインストールボタン (PWA対応環境のみ) */}
            {canInstallApp && onInstallApp && (
              <button
                type="button"
                onClick={onInstallApp}
                aria-label="アプリをインストール"
                className="p-2 text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 dark:text-emerald-400 dark:hover:text-emerald-300 dark:hover:bg-emerald-950/60 rounded-lg transition-colors"
                title="ホーム画面・デスクトップにアプリとしてインストール"
              >
                <Smartphone className="w-5 h-5" />
              </button>
            )}

            {/* 新規登録ボタン */}
            <button
              type="button"
              onClick={onOpenAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-200 dark:shadow-none transition-all hover:scale-105"
            >
              <Plus className="w-4 h-4" />
              <span>追加</span>
            </button>
          </div>
        </div>
      </div>
    </header>
  );
};
