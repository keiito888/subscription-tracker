import React, { useState, useCallback } from 'react';
import type { Currency, Subscription } from '../types/subscription';
import { DEFAULT_EXCHANGE_RATES } from '../utils/constants';
import {
  assessWasteRisk,
  getMonthlyEquivalent,
  getYearlyEquivalent,
  getMonthlyEquivalentJpy,
  getYearlyEquivalentJpy,
  formatCurrency,
  formatLocalDate,
  getDaysUntilNextBilling,
  isWasteCandidate,
  summarizeCanceledSavings,
} from '../utils/calculations';
import confetti from 'canvas-confetti';
import { getSafeHttpUrl } from '../utils/storage';
import {
  X,
  Sparkles,
  ExternalLink,
  CheckCircle,
  Clock,
} from 'lucide-react';
import { Modal } from './Modal';

interface WasteCleanerModalProps {
  isOpen: boolean;
  onClose: () => void;
  subscriptions: Subscription[];
  exchangeRates?: Record<Currency, number>;
  onUpdateSubscription: (sub: Subscription) => void;
}

export const WasteCleanerModal: React.FC<WasteCleanerModalProps> = ({
  isOpen,
  onClose,
  subscriptions,
  exchangeRates = DEFAULT_EXCHANGE_RATES,
  onUpdateSubscription,
}) => {
  const [justCanceledIds, setJustCanceledIds] = useState<string[]>([]);

  const handleClose = useCallback(() => {
    setJustCanceledIds([]);
    onClose();
  }, [onClose]);

  // 解約完了ハンドラ (紙吹雪エフェクト発火！)
  const handleMarkCanceled = useCallback(
    (sub: Subscription) => {
      confetti({
        particleCount: 100,
        spread: 70,
        origin: { y: 0.6 },
        disableForReducedMotion: true,
      });

      setJustCanceledIds((prev) => [...prev, sub.id]);
      onUpdateSubscription({
        ...sub,
        status: 'canceled',
        canceledAt: sub.canceledAt ?? formatLocalDate(new Date()),
        updatedAt: new Date().toISOString(),
      });
    },
    [onUpdateSubscription]
  );

  // 解約予定へ切り替え
  const handleMarkCanceling = useCallback(
    (sub: Subscription) => {
      onUpdateSubscription({
        ...sub,
        status: 'canceling',
        updatedAt: new Date().toISOString(),
      });
    },
    [onUpdateSubscription]
  );

  // 断捨離候補アイテム抽出
  const wasteList = subscriptions
    .filter((s) => isWasteCandidate(s, exchangeRates))
    .map((s) => ({
      sub: s,
      assessment: assessWasteRisk(s, exchangeRates),
      monthly: getMonthlyEquivalent(s),
      yearly: getYearlyEquivalent(s),
      monthlyJpy: getMonthlyEquivalentJpy(s, exchangeRates),
      yearlyJpy: getYearlyEquivalentJpy(s, exchangeRates),
      daysLeft: getDaysUntilNextBilling(s.nextBillingDate),
    }))
    .sort((a, b) => b.assessment.score - a.assessment.score);

  // 節約可能総額 (JPY換算ベース)
  const totalMonthlyPotential = wasteList.reduce((acc, item) => acc + item.monthlyJpy, 0);
  const totalYearlyPotential = wasteList.reduce((acc, item) => acc + item.yearlyJpy, 0);

  // 今回のセッションで解約達成した金額 (現在も解約済のサブスクのみ JPY換算ベース)
  const savedAnnualSoFar = subscriptions
    .filter((s) => s.status === 'canceled' && justCanceledIds.includes(s.id))
    .reduce((acc, s) => acc + getYearlyEquivalentJpy(s, exchangeRates), 0);

  // これまでの解約済みサブスク累計実績 (永続データベース)
  const canceledSummary = summarizeCanceledSavings(subscriptions, exchangeRates);

  return (
    <Modal isOpen={isOpen} onClose={handleClose} labelledBy="waste-modal-title" maxWidthClass="max-w-2xl">
      {/* ヘッダー */}
      <div className="flex items-center justify-between pb-4 border-b border-slate-100 dark:border-slate-800">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-rose-100 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
            <Sparkles className="w-5 h-5 text-rose-600 dark:text-rose-400" />
          </div>
          <div>
            <h3 id="waste-modal-title" className="text-lg font-bold text-slate-900 dark:text-slate-100">
              無駄サブスク断捨離シミュレーター
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              満足度が低い・使っていないサブスクを整理して固定費を削減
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

        {/* 節約シミュレーション看板 */}
        <div className="mt-4 p-5 rounded-2xl bg-gradient-to-r from-rose-600 to-orange-500 text-white shadow-lg shadow-rose-200 dark:shadow-none">
          <div className="flex items-center justify-between text-xs text-rose-100 mb-1">
            <span>見直すだけで削減できる固定費</span>
            <span className="bg-white/20 px-2 py-0.5 rounded-full font-bold">
              候補 {wasteList.length} 件
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl sm:text-4xl font-black tracking-tight">
              {formatCurrency(totalYearlyPotential)}
            </span>
            <span className="text-sm font-semibold text-rose-100">/ 年間の節約</span>
          </div>
          <p className="text-xs text-rose-100 mt-2">
            月々 {formatCurrency(totalMonthlyPotential)} の手取りが増えるのと同じ効果があります！
          </p>

          {savedAnnualSoFar > 0 && (
            <div className="mt-3 pt-3 border-t border-white/20 flex items-center justify-between text-xs font-bold text-amber-200">
              <span>🎉 今回の整理で年間削減達成:</span>
              <span className="text-base text-white font-black">
                +{formatCurrency(savedAnnualSoFar)} /年
              </span>
            </div>
          )}
        </div>

        {/* 候補リスト */}
        <div className="mt-5 space-y-3 max-h-96 overflow-y-auto pr-1">
          {wasteList.length > 0 ? (
            wasteList.map(({ sub, assessment, daysLeft, monthly, yearly, yearlyJpy }) => {
              const isCanceling = sub.status === 'canceling';

              return (
                <div
                  key={sub.id}
                  className={`p-4 rounded-2xl border transition-all ${
                    isCanceling
                      ? 'bg-rose-50/50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/70'
                      : 'bg-white dark:bg-slate-800/60 border-slate-200/90 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3 mb-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="font-bold text-slate-900 dark:text-slate-100 text-base">{sub.name}</h4>
                        <span
                          className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                            assessment.severity === 'high'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                          }`}
                        >
                          断捨離推奨 (スコア {assessment.score})
                        </span>
                      </div>
                      <p className="text-xs text-rose-600 dark:text-rose-400 font-medium mt-0.5">
                        {assessment.reason}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-sm font-black text-slate-900 dark:text-slate-100">
                        {formatCurrency(yearly, sub.currency)} /年
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        ({formatCurrency(monthly, sub.currency)}/月)
                      </div>
                      {sub.currency !== 'JPY' && (
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">
                          約{formatCurrency(yearlyJpy, 'JPY')}/年
                        </div>
                      )}
                    </div>
                  </div>

                  {/* 次回更新日と手順 */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs py-2 border-t border-slate-100 dark:border-slate-700/70 mt-2">
                    <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                      <span>次回更新: {sub.nextBillingDate}</span>
                      <span
                        className={`font-bold ${
                          daysLeft < 0
                            ? 'text-slate-600 dark:text-slate-300'
                            : daysLeft === 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-slate-800 dark:text-slate-100'
                        }`}
                      >
                        (
                        {daysLeft < 0
                          ? `${Math.abs(daysLeft)}日超過`
                          : daysLeft === 0
                          ? '本日！'
                          : `あと${daysLeft}日`}
                        )
                      </span>
                    </div>

                    {sub.cancelProcedureNote && (
                      <span className="text-[11px] text-slate-500 dark:text-slate-400 italic max-w-xs truncate">
                        💡 {sub.cancelProcedureNote}
                      </span>
                    )}
                  </div>

                  {/* アクションボタン */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-700/70 mt-1">
                    {(() => {
                      const safeCancelUrl = getSafeHttpUrl(sub.cancelUrl);
                      return safeCancelUrl ? (
                        <a
                          href={safeCancelUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 font-bold underline"
                        >
                          <span>解約ページを開く</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-400 dark:text-slate-500">解約URL未登録</span>
                      );
                    })()}

                    <div className="flex items-center gap-2">
                      {!isCanceling && (
                        <button
                          type="button"
                          onClick={() => handleMarkCanceling(sub)}
                          className="px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/50 hover:bg-amber-100 dark:hover:bg-amber-900/50 rounded-xl border border-amber-200 dark:border-amber-800/70 transition-colors"
                        >
                          解約予定にする
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleMarkCanceled(sub)}
                        className="px-3.5 py-1.5 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-sm transition-transform hover:scale-105 flex items-center gap-1"
                      >
                        <CheckCircle className="w-3.5 h-3.5" />
                        <span>解約完了！</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="p-8 text-center bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/70 rounded-2xl">
              <CheckCircle className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto mb-2" />
              <h4 className="font-bold text-emerald-900 dark:text-emerald-200 text-sm">無駄なサブスクはありません！</h4>
              <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-1">
                現在登録されているすべてのサブスクは満足度が高く、定期的に活用されています。素晴らしい管理状態です！
              </p>
            </div>
          )}
        </div>

        {/* これまでの解約累計（永続実績） */}
        {canceledSummary.count > 0 && (
          <div className="mt-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                これまでの解約累計（{canceledSummary.count}件）
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300">
                <strong className="text-emerald-700 dark:text-emerald-400">
                  年間 {formatCurrency(canceledSummary.yearlyJpy)} 削減中
                </strong>
                <span className="ml-2 text-[11px] text-slate-500 dark:text-slate-400">
                  （月 {formatCurrency(canceledSummary.monthlyJpy)}）
                </span>
              </div>
            </div>

            <ul className="divide-y divide-slate-200/70 dark:divide-slate-700/70 max-h-36 overflow-y-auto text-xs">
              {canceledSummary.items.map(({ sub, yearlyJpy }) => (
                <li
                  key={sub.id}
                  className="py-1.5 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-700 dark:text-slate-200 truncate block">
                      {sub.name}
                    </span>
                    {sub.canceledAt && (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">
                        解約日: {sub.canceledAt}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                    {formatCurrency(yearlyJpy)}/年
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* 閉じるボタン */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 mt-4 text-right">
          <button
            type="button"
            onClick={handleClose}
            className="px-5 py-2 text-xs font-bold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl transition-colors"
          >
            完了
          </button>
        </div>
    </Modal>
  );
};
