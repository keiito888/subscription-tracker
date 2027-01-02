import React, { useState } from 'react';
import type { Subscription } from '../types/subscription';
import {
  downloadIcsFile,
  getBrowserNotificationPermission,
  getExportableCalendarSubscriptions,
  requestNotificationPermission,
  showBrowserNotification,
} from '../utils/calendar';
import type { BrowserNotificationPermission } from '../utils/calendar';
import {
  X,
  Calendar,
  Download,
  Bell,
  CheckCircle2,
  Smartphone,
} from 'lucide-react';
import { Modal } from './Modal';

interface CalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  subscriptions: Subscription[];
}

export const CalendarModal: React.FC<CalendarModalProps> = ({
  isOpen,
  onClose,
  subscriptions,
}) => {
  const [includeRecurrence, setIncludeRecurrence] = useState(false);
  const [, setPermTick] = useState(0);
  const notifPermission: BrowserNotificationPermission = isOpen
    ? getBrowserNotificationPermission()
    : 'unsupported';

  const exportableSubs = getExportableCalendarSubscriptions(subscriptions);

  const handleRequestNotif = async () => {
    await requestNotificationPermission();
    const latest = getBrowserNotificationPermission();
    setPermTick((n) => n + 1);
    if (latest === 'granted') {
      showBrowserNotification('SubTrack 通知有効化', {
        body: 'サブスクの更新日前に通知を受け取れるようになりました。',
      });
    }
  };

  const handleDownloadIcs = () => {
    downloadIcsFile(exportableSubs, 'subscriptions.ics', { includeRecurrence });
  };

  return (
    <Modal isOpen={isOpen} onClose={onClose} labelledBy="calendar-modal-title" maxWidthClass="max-w-xl">
      {/* ヘッダー */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-blue-100 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <Calendar className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <h3 id="calendar-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
              更新日リマインダー &amp; カレンダー連携
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              スマホやPCのカレンダーに更新日を登録し、解約忘れを防止
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="閉じる"
          className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="mt-4 space-y-4">
        {/* iCalダウンロード */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-slate-700 dark:text-slate-300" />
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                カレンダーファイル (.ics) 一括エクスポート
              </span>
            </div>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            契約中・無料体験中・解約予定のサブスクの次回更新日・金額・解約リンクを含んだカレンダーファイルを書き出します。iPhoneのカレンダー、Googleカレンダー、Outlookにまとめてインポートでき、各サブスクで設定した事前通知日数でアラームが設定されます。
          </p>
          <label className="flex items-start gap-2 pt-1 cursor-pointer text-xs text-slate-700 dark:text-slate-200">
            <input
              type="checkbox"
              checked={includeRecurrence}
              onChange={(e) => setIncludeRecurrence(e.target.checked)}
              className="mt-0.5 w-4 h-4 text-blue-600 rounded border-slate-300 dark:border-slate-600 focus:ring-blue-500"
            />
            <span>
              <span className="font-semibold">
                契約中サブスクを請求周期に合わせて繰り返し予定にする（RRULE）
              </span>
              <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                ※ 無料体験中・解約予定のサブスクは単発イベントとして出力されます
              </span>
            </span>
          </label>
          <div className="pt-2">
            <button
              type="button"
              disabled={exportableSubs.length === 0}
              onClick={handleDownloadIcs}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold rounded-xl shadow-sm transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>.ics ファイルをダウンロード ({exportableSubs.length}件)</span>
            </button>
          </div>
        </div>

        {/* Google カレンダー */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2">
          <div className="flex items-center gap-2">
            <Calendar className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <span className="text-sm font-bold text-slate-900 dark:text-slate-100">Google カレンダー個別追加</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            各サブスクカードの右下にある「カレンダー追加アイコン（<Calendar className="w-3.5 h-3.5 inline mx-0.5 text-blue-600 dark:text-blue-400" />）」をクリックすると、ワンタップでGoogleカレンダーにリマインダーを登録できます。
          </p>
        </div>

        {/* ブラウザ通知 */}
        <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Bell className="w-5 h-5 text-amber-600 dark:text-amber-400" />
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">ブラウザ通知</span>
            </div>
            {notifPermission === 'granted' && (
              <span className="text-xs text-emerald-700 dark:text-emerald-400 font-bold flex items-center gap-1">
                <CheckCircle2 className="w-4 h-4" />
                有効化済み
              </span>
            )}
            {notifPermission === 'denied' && (
              <span className="text-xs text-rose-700 dark:text-rose-300 font-bold bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800/70 px-2 py-0.5 rounded-lg">
                ブロック中
              </span>
            )}
            {notifPermission === 'unsupported' && (
              <span className="text-xs text-slate-600 dark:text-slate-300 font-bold bg-slate-200 dark:bg-slate-700 px-2 py-0.5 rounded-lg">
                非対応
              </span>
            )}
            {notifPermission === 'default' && (
              <button
                type="button"
                onClick={handleRequestNotif}
                className="px-3 py-1 text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white rounded-lg shadow-sm"
              >
                通知を許可する
              </button>
            )}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {notifPermission === 'denied'
              ? 'ブラウザの設定で通知がブロックされています。サイト設定から通知を許可してください。'
              : notifPermission === 'unsupported'
              ? 'お使いのブラウザ環境ではデスクトップ通知を利用できません。カレンダー連携（.ics / Google カレンダー）をご利用ください。'
              : 'ブラウザ通知を許可すると、アプリを開いた際に更新間近のサブスクがある場合にデスクトップ通知を表示します。'}
          </p>
        </div>
      </div>

      <div className="pt-4 border-t border-slate-100 dark:border-slate-800 mt-4 text-right">
        <button
          type="button"
          onClick={onClose}
          className="px-5 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition-colors"
        >
          閉じる
        </button>
      </div>
    </Modal>
  );
};
