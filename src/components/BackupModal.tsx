import React, { useRef, useState } from 'react';
import type { Currency, Subscription } from '../types/subscription';
import {
  exportSubscriptionsAsJson,
  exportSubscriptionsAsCsv,
  getInitialSampleData,
  parseBackupFile,
} from '../utils/storage';
import {
  X,
  Download,
  Upload,
  FileSpreadsheet,
  RotateCcw,
  Trash2,
  Database,
  AlertCircle,
} from 'lucide-react';
import { Modal } from './Modal';
import { ConfirmDialog } from './ConfirmDialog';

interface BackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  subscriptions: Subscription[];
  exchangeRates?: Record<Currency, number>;
  onRestore: (subs: Subscription[], restoredExchangeRates?: Record<Currency, number>) => boolean | void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

type ConfirmAction = 'reset-sample' | 'clear-all' | null;

export const BackupModal: React.FC<BackupModalProps> = ({
  isOpen,
  onClose,
  subscriptions,
  exchangeRates,
  onRestore,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);

  const handleClose = () => {
    setErrorMsg('');
    setConfirmAction(null);
    onClose();
  };

  const handleJsonUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg('');
    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed: unknown = JSON.parse(event.target?.result as string);
        const result = parseBackupFile(parsed);
        if (!result) {
          setErrorMsg('無効なデータ形式です。SubTrack で出力した JSON バックアップファイルを選択してください。');
          return;
        }
        if (result.totalInputCount > 0 && result.valid.length === 0) {
          setErrorMsg('有効なサブスクデータが見つかりませんでした。ファイル内容をご確認ください。');
          return;
        }

        const saved = result.exchangeRates
          ? onRestore(result.valid, result.exchangeRates)
          : onRestore(result.valid);
        if (saved === false) {
          return;
        }
        const skipNote =
          result.skippedCount > 0 ? `（不正な ${result.skippedCount}件はスキップされました）` : '';
        const msg = result.exchangeRates
          ? `${result.valid.length}件のデータと為替レート設定を復元しました！${skipNote}`
          : result.skippedCount > 0
          ? `${result.valid.length}件のデータを復元しました${skipNote}。`
          : `${result.valid.length}件のデータの復元が完了しました！`;
        onNotify(msg, 'success');
        handleClose();
      } catch (err) {
        console.error(err);
        setErrorMsg('ファイルの読み込みに失敗しました。有効な JSON ファイルかご確認ください。');
      }
    };
    reader.readAsText(file);
  };

  const handleExecuteConfirm = () => {
    if (confirmAction === 'reset-sample') {
      const saved = onRestore(getInitialSampleData());
      if (saved === false) {
        setConfirmAction(null);
        return;
      }
      onNotify('サンプルデータを再読み込みしました。', 'success');
      handleClose();
    } else if (confirmAction === 'clear-all') {
      const saved = onRestore([]);
      if (saved === false) {
        setConfirmAction(null);
        return;
      }
      onNotify('すべてのデータを初期化しました。', 'success');
      handleClose();
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen && confirmAction === null}
        onClose={handleClose}
        labelledBy="backup-modal-title"
        maxWidthClass="max-w-xl"
      >
        {/* ヘッダー */}
        <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center">
              <Database className="w-5 h-5" />
            </div>
            <div>
              <h3 id="backup-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
                データ管理 &amp; バックアップ
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                データの書き出し、バックアップの復元、サンプル初期化
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="閉じる"
            className="p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 space-y-4">
          {errorMsg && (
            <div
              role="alert"
              className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* エクスポート */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">データのエクスポート</span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  exportSubscriptionsAsJson(subscriptions, exchangeRates);
                  onNotify('JSONバックアップをダウンロードしました。', 'success');
                }}
                className="flex items-center justify-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition-colors"
              >
                <Download className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>JSONバックアップ保存</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  exportSubscriptionsAsCsv(subscriptions);
                  onNotify('CSVファイルをダウンロードしました。', 'success');
                }}
                className="flex items-center justify-center gap-2 px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition-colors"
              >
                <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span>CSVエクスポート (Excel)</span>
              </button>
            </div>
          </div>

          {/* インポート */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">バックアップの復元</span>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              保存したJSONファイルを選択して登録データと為替レート設定を復元します（旧形式の配列JSONにも対応）。
            </p>
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json"
                onChange={handleJsonUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-2 px-4 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition-colors"
              >
                <Upload className="w-4 h-4 text-slate-600 dark:text-slate-400" />
                <span>JSONファイルから復元</span>
              </button>
            </div>
          </div>

          {/* 初期化 / サンプルリセット */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2">
            <span className="text-xs font-bold text-slate-700 dark:text-slate-200">サンプルデータ・全消去</span>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmAction('reset-sample')}
                className="flex items-center gap-1.5 px-3 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                <span>サンプルデータを再読み込み</span>
              </button>

              <button
                type="button"
                onClick={() => setConfirmAction('clear-all')}
                className="flex items-center gap-1.5 px-3 py-2 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 border border-rose-200 dark:border-rose-800/70 text-rose-700 dark:text-rose-300 rounded-xl text-xs font-semibold transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                <span>全データを初期化 (クリア)</span>
              </button>
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 mt-4 text-right">
          <button
            type="button"
            onClick={handleClose}
            className="px-5 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition-colors"
          >
            閉じる
          </button>
        </div>
      </Modal>

      <ConfirmDialog
        isOpen={isOpen && confirmAction !== null}
        title={confirmAction === 'reset-sample' ? 'サンプルデータの再読み込み' : '全データの初期化'}
        message={
          confirmAction === 'reset-sample'
            ? '現在のデータをサンプルデータで上書きしますか？'
            : '本当にすべてのデータを削除しますか？この操作は取り消せません。'
        }
        confirmLabel={confirmAction === 'reset-sample' ? '上書きする' : 'すべて削除'}
        variant={confirmAction === 'reset-sample' ? 'warning' : 'danger'}
        onConfirm={handleExecuteConfirm}
        onCancel={() => setConfirmAction(null)}
      />
    </>
  );
};
