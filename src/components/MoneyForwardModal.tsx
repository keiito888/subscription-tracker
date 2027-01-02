import React, { useState } from 'react';
import type { Subscription } from '../types/subscription';
import type { CandidateMatchResult } from '../utils/moneyforward';
import {
  readCsvFileAsText,
  parseMoneyForwardCsv,
  detectSubscriptionsFromMF,
  getSampleMoneyForwardCsv,
  matchCandidatesToExisting,
  applyCandidateUpdate,
} from '../utils/moneyforward';
import { findKnownServicePreset, CYCLE_LABELS } from '../utils/constants';
import { formatCurrency } from '../utils/calculations';
import { generateSubscriptionId } from '../utils/storage';
import {
  X,
  Upload,
  FileSpreadsheet,
  AlertCircle,
  HelpCircle,
  Sparkles,
  ArrowRight,
  Loader2,
} from 'lucide-react';
import { Modal } from './Modal';

interface MoneyForwardModalProps {
  isOpen: boolean;
  onClose: () => void;
  onImport: (newSubs: Subscription[], updatedSubs?: Subscription[]) => void;
  existingSubscriptions?: Subscription[];
  existingNames?: string[];
}

export const MoneyForwardModal: React.FC<MoneyForwardModalProps> = ({
  isOpen,
  onClose,
  onImport,
  existingSubscriptions,
  existingNames,
}) => {
  const [matchResults, setMatchResults] = useState<CandidateMatchResult[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [totalRecordsParsed, setTotalRecordsParsed] = useState(0);
  const [fileName, setFileName] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const resetState = () => {
    setMatchResults([]);
    setSelectedIds(new Set());
    setTotalRecordsParsed(0);
    setFileName('');
    setErrorMsg('');
    setIsDragging(false);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  // CSVテキストをパースして候補検出
  const processCsvText = (csvText: string, name: string) => {
    try {
      setIsProcessing(true);
      setErrorMsg('');
      const records = parseMoneyForwardCsv(csvText);
      setTotalRecordsParsed(records.length);
      setFileName(name);

      if (records.length === 0) {
        setErrorMsg('有効な明細データが見つかりませんでした。マネーフォワードMEの「収入・支出詳細」CSVかご確認ください。');
        setMatchResults([]);
        setSelectedIds(new Set());
        return;
      }

      const detected = detectSubscriptionsFromMF(records);
      const results: CandidateMatchResult[] = existingSubscriptions
        ? matchCandidatesToExisting(detected, existingSubscriptions)
        : detected.map((c) => {
            const isAlreadyAdded = (existingNames ?? []).some(
              (n) => n.toLowerCase() === c.name.toLowerCase()
            );
            return {
              candidate: c,
              diffs: [],
              action: isAlreadyAdded ? 'unchanged' : 'create',
            };
          });
      setMatchResults(results);

      // 新規候補および差分ありの既存候補をデフォルト選択
      const initialSelected = new Set<string>();
      results.forEach((m) => {
        if (m.action === 'create' || m.action === 'update') {
          initialSelected.add(m.candidate.id);
        }
      });
      setSelectedIds(initialSelected);
    } catch (e) {
      console.error(e);
      setErrorMsg('CSVの解析中にエラーが発生しました。ファイル形式をご確認ください。');
    } finally {
      setIsProcessing(false);
    }
  };

  // ファイル読み込み共通ハンドラ
  const loadCsvFile = async (file: File) => {
    const isCsv =
      file.name.toLowerCase().endsWith('.csv') ||
      file.type === 'text/csv' ||
      file.type === 'application/vnd.ms-excel' ||
      file.type === '';
    if (!isCsv) {
      setErrorMsg('CSVファイル (.csv) を選択またはドロップしてください。');
      return;
    }

    try {
      const text = await readCsvFileAsText(file);
      processCsvText(text, file.name);
    } catch (err) {
      console.error(err);
      setErrorMsg('ファイルの読み込みに失敗しました。');
    }
  };

  // ファイル選択ハンドラ
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await loadCsvFile(file);
  };

  // ドラッグ＆ドロップハンドラ
  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await loadCsvFile(file);
  };

  // デモ用サンプルCSV読み込み
  const handleLoadSample = () => {
    const sampleCsv = getSampleMoneyForwardCsv();
    processCsvText(sampleCsv, 'moneyforward_sample.csv (デモデータ)');
  };

  // 選択トグル
  const handleToggleSelect = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setSelectedIds(next);
  };

  const selectableResults = matchResults.filter((m) => m.action !== 'unchanged');

  const selectedCreateCount = matchResults.filter(
    (m) => m.action === 'create' && selectedIds.has(m.candidate.id)
  ).length;
  const selectedUpdateCount = matchResults.filter(
    (m) => m.action === 'update' && selectedIds.has(m.candidate.id)
  ).length;
  const selectedTotalCount = selectedCreateCount + selectedUpdateCount;

  // 全選択・全解除（選択可能な候補のみ対象）
  const handleToggleAll = () => {
    if (selectableResults.length === 0) return;
    if (selectedIds.size === selectableResults.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableResults.map((m) => m.candidate.id)));
    }
  };

  // 一括インポート・差分更新実行
  const handleConfirmImport = () => {
    const nowIso = new Date().toISOString();
    const toCreate: Subscription[] = matchResults
      .filter((m) => m.action === 'create' && selectedIds.has(m.candidate.id))
      .map(({ candidate: c }) => {
        // 既知プリセットから解約URL等を補完
        const preset = findKnownServicePreset(c.name);

        return {
          id: generateSubscriptionId('sub-mf'),
          name: c.name,
          price: c.amount,
          currency: 'JPY',
          cycle: c.cycle,
          category: c.suggestedCategory,
          status: 'active',
          // 直近の実引き落とし日を請求日アンカーとして記録
          firstBillingDate: c.dates[0],
          nextBillingDate: c.nextEstimatedDate,
          paymentMethod: c.institution || 'マネフォ連携',
          cancelUrl: preset?.cancelUrl,
          cancelProcedureNote: preset?.cancelNote,
          usageFrequency: 'weekly',
          satisfaction: 4,
          memo: `マネーフォワードMEの明細から自動検出 (${c.occurrences}回引き落とし確認)`,
          notifyDaysBefore: 3,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      });

    const toUpdate: Subscription[] = matchResults
      .filter(
        (m): m is CandidateMatchResult & { existing: Subscription } =>
          m.action === 'update' && Boolean(m.existing) && selectedIds.has(m.candidate.id)
      )
      .map((m) => applyCandidateUpdate(m.existing, m.candidate, m.diffs, nowIso));

    onImport(toCreate, toUpdate);
    handleClose();
  };

  const confirmButtonLabel =
    selectedCreateCount > 0 && selectedUpdateCount > 0
      ? `新規 ${selectedCreateCount} 件追加・${selectedUpdateCount} 件を差分更新`
      : selectedUpdateCount > 0
      ? `選択した ${selectedUpdateCount} 件を差分更新`
      : `選択した ${selectedCreateCount} 件を一括追加`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      labelledBy="mf-modal-title"
      maxWidthClass="max-w-3xl"
    >
      {/* ヘッダー */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-orange-100 dark:bg-orange-950/60 text-orange-700 dark:text-orange-400 flex items-center justify-center">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div>
            <h3 id="mf-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
              マネーフォワード ME 家計簿CSV連携
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              明細から毎月の固定引き落とし・定期課金を自動検知して取り込みます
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

      {/* 説明 & アップロードエリア */}
      <div className="mt-4 space-y-4">
        <div className="p-3.5 bg-orange-50/60 dark:bg-orange-950/30 border border-orange-200 dark:border-orange-800/70 rounded-2xl text-xs text-orange-900 dark:text-orange-200 space-y-1">
          <div className="font-bold flex items-center gap-1.5">
            <HelpCircle className="w-4 h-4 text-orange-600 dark:text-orange-400" />
            <span>マネーフォワード ME からのCSV出力方法</span>
          </div>
          <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
            マネーフォワード ME（Web版）にログイン →「家計」→「家計簿」→「収入・支出詳細」右上の「CSVダウンロード」より取得できます（Shift_JIS / UTF-8 両対応）。
          </p>
        </div>

        {/* ドロップ & 選択ゾーン */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-2xl p-6 text-center transition-all flex flex-col items-center justify-center gap-2 ${
            isDragging
              ? 'border-orange-500 bg-orange-50/70 dark:bg-orange-950/40'
              : 'border-slate-200 dark:border-slate-700 hover:border-orange-400 dark:hover:border-orange-500 bg-slate-50/50 dark:bg-slate-800/50'
          }`}
        >
          <div className="w-12 h-12 rounded-full bg-orange-100 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center">
            <Upload className="w-6 h-6" />
          </div>
          <div className="text-sm font-bold text-slate-800 dark:text-slate-100">
            {isDragging
              ? 'ここにCSVファイルをドロップしてください'
              : 'マネーフォワード ME のCSVファイルをドラッグ＆ドロップ、または選択'}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
            ファイルはすべてブラウザ内（ローカル）でのみ解析され、外部サーバーへ送信されることは一切ありません。
          </p>

          <div className="flex items-center gap-3 mt-2">
            <label className="cursor-pointer px-4 py-2 bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs rounded-xl shadow-sm transition-colors">
              ファイルを選択
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={handleLoadSample}
              className="px-4 py-2 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold text-xs rounded-xl border border-slate-200 dark:border-slate-700 transition-colors flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>サンプルCSVで試す</span>
            </button>
          </div>

          {isProcessing && (
            <div className="flex items-center gap-2 text-xs text-orange-600 dark:text-orange-400 font-bold mt-2">
              <Loader2 className="w-4 h-4 animate-spin motion-reduce:animate-none" />
              <span>明細CSVを解析中...</span>
            </div>
          )}

          {fileName && !isProcessing && (
            <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-1">
              読み込み完了: {fileName} ({totalRecordsParsed}行の明細)
            </span>
          )}
        </div>

        {/* エラーメッセージ */}
        {errorMsg && (
          <div
            role="alert"
            className="p-3 bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* 検出結果リスト */}
        {matchResults.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  検出されたサブスク候補 ({matchResults.length}件)
                </h4>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  (選択中: {selectedTotalCount}件)
                </span>
              </div>
              {selectableResults.length > 0 && (
                <button
                  type="button"
                  onClick={handleToggleAll}
                  className="text-xs text-orange-600 dark:text-orange-400 hover:text-orange-700 dark:hover:text-orange-300 font-semibold"
                >
                  {selectedIds.size === selectableResults.length ? '全選択を解除' : 'すべて選択'}
                </button>
              )}
            </div>

            <div className="border border-slate-200 dark:border-slate-700 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {matchResults.map((result) => {
                const { candidate: cand, action, diffs } = result;
                const isUnchanged = action === 'unchanged';
                const isUpdate = action === 'update';
                const isChecked = !isUnchanged && selectedIds.has(cand.id);

                return (
                  <label
                    key={cand.id}
                    className={`p-3.5 flex items-start gap-3 transition-colors ${
                      isUnchanged
                        ? 'bg-slate-50/70 dark:bg-slate-800/40 opacity-75 cursor-default'
                        : isChecked
                        ? isUpdate
                          ? 'bg-blue-50/50 dark:bg-blue-950/40 cursor-pointer'
                          : 'bg-orange-50/40 dark:bg-orange-950/30 cursor-pointer'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      disabled={isUnchanged}
                      onChange={() => !isUnchanged && handleToggleSelect(cand.id)}
                      className="mt-0.5 w-4 h-4 text-orange-600 rounded border-slate-300 dark:border-slate-600 focus:ring-orange-500 disabled:opacity-50"
                    />

                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                          {cand.name}
                        </span>
                        {action === 'unchanged' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 font-semibold">
                            登録済（変更なし）
                          </span>
                        )}
                        {action === 'update' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800/70 font-semibold">
                            更新対象
                          </span>
                        )}
                        {action === 'create' && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-orange-100 dark:bg-orange-950/60 text-orange-800 dark:text-orange-300 font-semibold">
                            新規
                          </span>
                        )}
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold">
                          信頼度 {cand.similarityScore}%
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        <span>{cand.institution}</span>
                        <span>•</span>
                        <span>{cand.occurrences}回引き落とし</span>
                        <span>•</span>
                        <span>次回推定: {cand.nextEstimatedDate}</span>
                      </div>

                      {isUpdate && diffs.length > 0 && (
                        <ul className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-blue-900 dark:text-blue-200">
                          {diffs.map((d) => (
                            <li
                              key={d.field}
                              className="px-2 py-0.5 rounded-lg bg-blue-100/80 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800/70 font-medium"
                            >
                              {d.label}: {d.before} → {d.after}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-sm font-black text-slate-900 dark:text-slate-100">
                        {formatCurrency(cand.amount)}
                      </div>
                      <div className="text-[11px] text-slate-400 dark:text-slate-500">
                        {CYCLE_LABELS[cand.cycle]?.short || '月'}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* フッターアクション */}
        <div className="flex items-center justify-between pt-4 border-t border-slate-100 dark:border-slate-800">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            ※ 取り込み後も自由に編集・削除できます
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl transition-colors"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={selectedTotalCount === 0}
              onClick={handleConfirmImport}
              className="px-5 py-2 text-xs font-bold bg-orange-600 hover:bg-orange-700 disabled:opacity-50 text-white rounded-xl shadow-sm shadow-orange-200 dark:shadow-none transition-all flex items-center gap-1.5"
            >
              <span>{confirmButtonLabel}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
