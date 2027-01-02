import React from 'react';
import type { Currency, Subscription } from '../types/subscription';
import {
  getMonthlyEquivalent,
  getMonthlyEquivalentJpy,
  toJpyEquivalent,
  formatCurrency,
  getDaysUntilNextBilling,
  advanceBillingDate,
  getBillingAnchorDay,
  assessWasteRisk,
  isActiveSubscription,
} from '../utils/calculations';
import {
  CATEGORIES,
  CYCLE_LABELS,
  STATUS_LABELS,
  FREQUENCY_LABELS,
  DEFAULT_EXCHANGE_RATES,
} from '../utils/constants';
import { generateGoogleCalendarUrl } from '../utils/calendar';
import { getSafeHttpUrl } from '../utils/storage';
import {
  ExternalLink,
  Edit2,
  Trash2,
  CalendarPlus,
  RefreshCw,
  Star,
  AlertTriangle,
  CreditCard,
} from 'lucide-react';

interface SubscriptionCardProps {
  subscription: Subscription;
  exchangeRates?: Record<Currency, number>;
  onEdit: (sub: Subscription) => void;
  onDelete: (id: string) => void;
  onUpdate: (sub: Subscription) => void;
}

export const SubscriptionCard: React.FC<SubscriptionCardProps> = ({
  subscription,
  exchangeRates = DEFAULT_EXCHANGE_RATES,
  onEdit,
  onDelete,
  onUpdate,
}) => {
  const categoryInfo = CATEGORIES[subscription.category] || CATEGORIES.other;
  const cycleInfo = CYCLE_LABELS[subscription.cycle] || CYCLE_LABELS.monthly;
  const statusInfo = STATUS_LABELS[subscription.status] || STATUS_LABELS.active;
  const daysLeft = getDaysUntilNextBilling(subscription.nextBillingDate);
  const monthlyEq = getMonthlyEquivalent(subscription);
  const monthlyEqJpy = getMonthlyEquivalentJpy(subscription, exchangeRates);
  const priceJpy = toJpyEquivalent(subscription.price, subscription.currency, exchangeRates);
  const wasteRisk = assessWasteRisk(subscription, exchangeRates);
  const isInactive = !isActiveSubscription(subscription);

  // 次回日付へワンクリックで進める（今月分の支払いが済んだ場合）
  const handleAdvanceDate = () => {
    const nextDate = advanceBillingDate(
      subscription.nextBillingDate,
      subscription.cycle,
      getBillingAnchorDay(subscription)
    );
    onUpdate({
      ...subscription,
      // 請求日アンカー未記録なら、進める前の日付を基準として記録
      firstBillingDate: subscription.firstBillingDate ?? subscription.nextBillingDate,
      nextBillingDate: nextDate,
      updatedAt: new Date().toISOString(),
    });
  };

  return (
    <div
      className={`rounded-2xl border transition-all duration-200 flex flex-col justify-between overflow-hidden shadow-sm hover:shadow-md ${
        isInactive
          ? 'bg-slate-50/70 dark:bg-slate-900/60 border-slate-200/90 dark:border-slate-800'
          : wasteRisk.isWaste
          ? 'bg-white dark:bg-slate-900 border-rose-300 dark:border-rose-700/80 ring-1 ring-rose-200 dark:ring-rose-900/60'
          : daysLeft >= 0 && daysLeft <= 3
          ? 'bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700/80 ring-1 ring-amber-200 dark:ring-amber-900/60'
          : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
      }`}
    >
      <div className="p-5">
        {/* ヘッダー: カテゴリとステータス */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <span
            className={`text-xs px-2.5 py-0.5 rounded-full font-semibold border ${categoryInfo.bgColor} ${categoryInfo.textColor} ${categoryInfo.borderColor}`}
          >
            {categoryInfo.name}
          </span>
          <div className="flex items-center gap-1.5">
            <span
              className={`text-xs px-2 py-0.5 rounded-full font-medium border ${statusInfo.badgeClass}`}
            >
              {statusInfo.label}
            </span>
          </div>
        </div>

        {/* サービス名と金額 */}
        <div className="mb-3">
          <h4 className="text-lg font-bold text-slate-900 dark:text-slate-100 truncate" title={subscription.name}>
            {subscription.name}
          </h4>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
              {formatCurrency(subscription.price, subscription.currency)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400 font-medium">/ {cycleInfo.short}</span>
            {subscription.cycle !== 'monthly' && (
              <span className="text-xs text-slate-400 dark:text-slate-500">
                (月額換算 {formatCurrency(monthlyEq, subscription.currency)})
              </span>
            )}
          </div>
          {subscription.currency !== 'JPY' && (
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {subscription.cycle === 'monthly'
                ? `約${formatCurrency(monthlyEqJpy, 'JPY')} / 月`
                : `約${formatCurrency(priceJpy, 'JPY')} / ${cycleInfo.short}（月額換算 約${formatCurrency(monthlyEqJpy, 'JPY')}）`}
            </div>
          )}
        </div>

        {/* 次回更新日とカウントダウン */}
        <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-100 dark:border-slate-700/70 mb-3 space-y-1">
          {isInactive ? (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  {subscription.status === 'canceled'
                    ? subscription.canceledAt
                      ? '解約日:'
                      : '最終記録日:'
                    : '停止前の請求日:'}
                </span>
                <span className="font-bold text-slate-700 dark:text-slate-200">
                  {subscription.status === 'canceled' && subscription.canceledAt
                    ? subscription.canceledAt
                    : subscription.nextBillingDate}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">課金状態:</span>
                <span className="font-semibold text-slate-500 dark:text-slate-400 text-[11px]">
                  {subscription.status === 'canceled' ? '解約済（課金なし）' : '一時停止中（課金停止）'}
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">次回請求日:</span>
                <span className="font-bold text-slate-800 dark:text-slate-100">{subscription.nextBillingDate}</span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-slate-400 font-medium">残り日数:</span>
                <span
                  className={`font-bold px-1.5 py-0.5 rounded text-[11px] ${
                    daysLeft < 0
                      ? 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200'
                      : daysLeft === 0
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 font-extrabold'
                      : daysLeft <= 3
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 font-extrabold'
                      : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                  }`}
                >
                  {daysLeft < 0
                    ? `${Math.abs(daysLeft)}日超過`
                    : daysLeft === 0
                    ? '本日請求！'
                    : `あと ${daysLeft} 日`}
                </span>
              </div>
            </>
          )}
        </div>

        {/* 決済方法 & 満足度 & 頻度 */}
        <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 mb-3">
          <div className="flex items-center gap-1.5 truncate">
            <CreditCard className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" />
            <span className="truncate">{subscription.paymentMethod || '未設定'}</span>
          </div>

          <div className="flex items-center justify-between pt-1">
            <div className="flex items-center gap-0.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <Star
                  key={star}
                  className={`w-3.5 h-3.5 ${
                    star <= subscription.satisfaction
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-slate-200 dark:text-slate-700'
                  }`}
                />
              ))}
            </div>
            <span className="text-[11px] px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 rounded">
              {FREQUENCY_LABELS[subscription.usageFrequency]?.label || '未設定'}
            </span>
          </div>
        </div>

        {/* 解約推奨・無駄警告バッジ */}
        {wasteRisk.isWaste && (
          <div className="bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800/70 rounded-xl p-2.5 mb-3 text-xs">
            <div className="flex items-center gap-1 text-rose-700 dark:text-rose-300 font-bold mb-0.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>解約・見直し推奨</span>
            </div>
            <p className="text-[11px] text-rose-600 dark:text-rose-300/90 leading-tight">{wasteRisk.reason}</p>
          </div>
        )}

        {/* メモ */}
        {subscription.memo && (
          <p className="text-xs text-slate-500 dark:text-slate-400 italic bg-slate-50/80 dark:bg-slate-800/60 p-2 rounded-lg border border-slate-100 dark:border-slate-700/70 mb-2 truncate">
            {subscription.memo}
          </p>
        )}
      </div>

      {/* フッターアクションバー */}
      <div className="px-5 py-3 bg-slate-50/80 dark:bg-slate-800/50 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
        {/* 解約リンク */}
        {isInactive ? (
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
            {subscription.status === 'canceled' ? '解約済み' : '一時停止中'}
          </span>
        ) : (() => {
          const safeCancelUrl = getSafeHttpUrl(subscription.cancelUrl);
          return safeCancelUrl ? (
            <a
              href={safeCancelUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:underline"
              title="解約手続きページを開く"
            >
              <span>解約ページ</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          ) : (
            <span className="text-[11px] text-slate-400 dark:text-slate-500">解約URLなし</span>
          );
        })()}

        <div className="flex items-center gap-1">
          {!isInactive && (
            <>
              {/* 更新日を次期へ進める */}
              <button
                type="button"
                onClick={handleAdvanceDate}
                aria-label={`${subscription.name}の次回請求日を1周期先へ繰り延べる`}
                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 rounded-lg transition-colors"
                title={`次回請求日を1周期先(${cycleInfo.label})へ繰り延べる`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>

              {/* Google カレンダーに追加 */}
              <a
                href={generateGoogleCalendarUrl(subscription)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`${subscription.name}をGoogleカレンダーに追加`}
                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 rounded-lg transition-colors"
                title="Googleカレンダーにリマインダー追加"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
              </a>
            </>
          )}

          {/* 編集 */}
          <button
            type="button"
            onClick={() => onEdit(subscription)}
            aria-label={`${subscription.name}を編集`}
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
            title="編集"
          >
            <Edit2 className="w-3.5 h-3.5" />
          </button>

          {/* 削除 */}
          <button
            type="button"
            onClick={() => onDelete(subscription.id)}
            aria-label={`${subscription.name}を削除`}
            className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition-colors"
            title="削除"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
