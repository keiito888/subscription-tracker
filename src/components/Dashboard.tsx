import { useState } from 'react';
import type { Category, Currency, Subscription } from '../types/subscription';
import {
  getMonthlyEquivalentJpy,
  getYearlyEquivalentJpy,
  formatCurrency,
  getDaysUntilNextBilling,
  isActiveSubscription,
  isUpcomingSubscription,
  isWasteCandidate,
  isOverdueSubscription,
  aggregateByPaymentMethod,
  buildMonthlyCashflowForecast,
  summarizeCanceledSavings,
} from '../utils/calculations';
import {
  CATEGORIES,
  CYCLE_LABELS,
  DEFAULT_EXCHANGE_RATES,
  PAYMENT_METHOD_COLORS,
} from '../utils/constants';
import { getSafeHttpUrl } from '../utils/storage';
import {
  CreditCard,
  AlertTriangle,
  AlertCircle,
  Calendar,
  ChevronRight,
  ExternalLink,
  Sparkles,
  RefreshCw,
} from 'lucide-react';

interface DashboardProps {
  subscriptions: Subscription[];
  exchangeRates?: Record<Currency, number>;
  onUpdateExchangeRates?: (rates: Record<Currency, number>) => void;
  selectedCategory?: Category | 'all';
  onSelectCategory?: (category: Category | 'all') => void;
  selectedPaymentMethod?: string;
  onSelectPaymentMethod?: (paymentMethod: string) => void;
  onOpenWasteModal: () => void;
  onSelectSubscription?: (sub: Subscription) => void;
  onRollForwardOverdue?: () => void;
}

function formatCompactYen(amount: number): string {
  if (amount <= 0) return '¥0';
  if (amount >= 10000) {
    const man = amount / 10000;
    const formatted = man >= 10 ? man.toFixed(0) : man.toFixed(1).replace(/\.0$/, '');
    return `¥${formatted}万`;
  }
  return formatCurrency(amount);
}

export const Dashboard: React.FC<DashboardProps> = ({
  subscriptions,
  exchangeRates = DEFAULT_EXCHANGE_RATES,
  onUpdateExchangeRates,
  selectedCategory = 'all',
  onSelectCategory,
  selectedPaymentMethod = 'all',
  onSelectPaymentMethod,
  onOpenWasteModal,
  onSelectSubscription,
  onRollForwardOverdue,
}) => {
  const [isEditingRates, setIsEditingRates] = useState(false);
  const [usdInput, setUsdInput] = useState('');
  const [eurInput, setEurInput] = useState('');
  const [rateError, setRateError] = useState('');
  const [selectedCashflowMonth, setSelectedCashflowMonth] = useState<string | null>(null);

  // アクティブなサブスクのみ集計
  const activeSubs = subscriptions.filter(isActiveSubscription);

  const hasForeignCurrency = activeSubs.some((s) => s.currency !== 'JPY');
  const totalMonthly = activeSubs.reduce((acc, s) => acc + getMonthlyEquivalentJpy(s, exchangeRates), 0);
  const totalYearly = activeSubs.reduce((acc, s) => acc + getYearlyEquivalentJpy(s, exchangeRates), 0);

  // 7日以内の更新予定
  const upcomingSubs = activeSubs
    .filter((s) => isUpcomingSubscription(s, 7))
    .map((s) => ({ sub: s, daysLeft: getDaysUntilNextBilling(s.nextBillingDate) }))
    .sort((a, b) => a.daysLeft - b.daysLeft);

  // 請求日を過ぎたまま更新されていない契約中サブスク
  const overdueSubs = subscriptions.filter((s) => isOverdueSubscription(s));

  // 無駄サブスク（断捨離候補）の集計
  const wasteItems = activeSubs.filter((s) => isWasteCandidate(s, exchangeRates));

  const wasteYearlySavings = wasteItems.reduce(
    (acc, sub) => acc + getYearlyEquivalentJpy(sub, exchangeRates),
    0
  );

  // これまでの解約済みサブスク累計実績 (JPY換算)
  const canceledSummary = summarizeCanceledSavings(subscriptions, exchangeRates);

  // カテゴリ別集計 (JPY換算)
  const categoryTotals: Record<string, { total: number; count: number }> = {};
  for (const sub of activeSubs) {
    const monthly = getMonthlyEquivalentJpy(sub, exchangeRates);
    if (!categoryTotals[sub.category]) {
      categoryTotals[sub.category] = { total: 0, count: 0 };
    }
    categoryTotals[sub.category].total += monthly;
    categoryTotals[sub.category].count += 1;
  }

  const sortedCategories = Object.entries(categoryTotals)
    .map(([catKey, data]) => ({
      catKey: catKey as Category,
      info: CATEGORIES[catKey as keyof typeof CATEGORIES] || CATEGORIES.other,
      total: data.total,
      count: data.count,
      percent: totalMonthly > 0 ? (data.total / totalMonthly) * 100 : 0,
    }))
    .sort((a, b) => b.total - a.total);

  // 決済方法別集計 (JPY換算)
  const paymentMethodSummaries = aggregateByPaymentMethod(activeSubs, exchangeRates);

  // 今後12ヶ月の支払い予定 (JPY換算)
  const cashflow = buildMonthlyCashflowForecast(activeSubs, exchangeRates);
  const peakMonth = cashflow.peakMonthKey
    ? cashflow.months.find((m) => m.monthKey === cashflow.peakMonthKey) ?? null
    : null;
  const selectedBucket = selectedCashflowMonth
    ? cashflow.months.find((m) => m.monthKey === selectedCashflowMonth) ?? null
    : null;

  return (
    <div className="space-y-6">
      {overdueSubs.length > 0 && onRollForwardOverdue && (
        <div
          role="status"
          className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-2.5 text-sm text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div>
              <div className="font-bold">
                請求日を過ぎたままのサブスクが {overdueSubs.length} 件あります
              </div>
              <div className="text-xs text-amber-800 dark:text-amber-300 mt-0.5 break-words">
                {overdueSubs.map((s) => s.name).join('、')}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onRollForwardOverdue}
            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            次回請求日へ一括更新
          </button>
        </div>
      )}
      {hasForeignCurrency && (
        <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-100/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 rounded-xl px-3.5 py-2 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              ※ 外貨建てサブスクは参考レートで円換算して集計しています（1 USD = ¥{exchangeRates.USD} / 1 EUR = ¥{exchangeRates.EUR}）
            </span>
            {onUpdateExchangeRates && !isEditingRates && (
              <button
                type="button"
                onClick={() => {
                  setUsdInput(String(exchangeRates.USD));
                  setEurInput(String(exchangeRates.EUR));
                  setRateError('');
                  setIsEditingRates(true);
                }}
                className="text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 font-semibold underline"
              >
                レート編集
              </button>
            )}
          </div>
          {onUpdateExchangeRates && isEditingRates && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const usd = Number(usdInput);
                const eur = Number(eurInput);
                if (
                  !Number.isFinite(usd) ||
                  usd <= 0 ||
                  usd > 10000 ||
                  !Number.isFinite(eur) ||
                  eur <= 0 ||
                  eur > 10000
                ) {
                  setRateError('為替レートは 0 より大きく 10000 以下の数値を入力してください。');
                  return;
                }
                setRateError('');
                onUpdateExchangeRates({ JPY: 1, USD: usd, EUR: eur });
                setIsEditingRates(false);
              }}
              className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200 dark:border-slate-700"
            >
              <label className="inline-flex items-center gap-1">
                <span className="font-semibold text-slate-700 dark:text-slate-200">1 USD = ¥</span>
                <input
                  type="number"
                  step="any"
                  aria-label="USD円換算レート"
                  value={usdInput}
                  onChange={(e) => {
                    setUsdInput(e.target.value);
                    setRateError('');
                  }}
                  className="w-20 px-2 py-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="inline-flex items-center gap-1">
                <span className="font-semibold text-slate-700 dark:text-slate-200">1 EUR = ¥</span>
                <input
                  type="number"
                  step="any"
                  aria-label="EUR円換算レート"
                  value={eurInput}
                  onChange={(e) => {
                    setEurInput(e.target.value);
                    setRateError('');
                  }}
                  className="w-20 px-2 py-1 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-900 dark:text-slate-100"
                />
              </label>
              <button
                type="submit"
                className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
              >
                保存
              </button>
              <button
                type="button"
                onClick={() => {
                  setRateError('');
                  onUpdateExchangeRates({ ...DEFAULT_EXCHANGE_RATES });
                  setIsEditingRates(false);
                }}
                className="px-3 py-1 rounded-lg bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 font-semibold"
              >
                初期値に戻す
              </button>
              <button
                type="button"
                onClick={() => {
                  setRateError('');
                  setIsEditingRates(false);
                }}
                className="px-2.5 py-1 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-800 font-medium"
              >
                キャンセル
              </button>
              {rateError && (
                <span
                  role="alert"
                  className="w-full flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium"
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{rateError}</span>
                </span>
              )}
            </form>
          )}
        </div>
      )}
      {/* 4分割メイン指標カード */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* 月額換算 */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">月額換算 合計</span>
            <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            {formatCurrency(totalMonthly)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            契約数: <span className="font-semibold text-slate-700 dark:text-slate-200">{activeSubs.length}件</span>
          </div>
        </div>

        {/* 年間総コスト */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm relative overflow-hidden">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider">年間総支出 予測</span>
            <div className="w-8 h-8 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              ¥
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-slate-100 tracking-tight">
            {formatCurrency(totalYearly)}
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-2">
            月平均: <span className="font-semibold text-slate-700 dark:text-slate-200">{formatCurrency(totalMonthly)}</span>
          </div>
        </div>

        {/* 更新間近アラート */}
        <div
          className={`p-5 rounded-2xl border shadow-sm transition-colors ${
            upcomingSubs.length > 0
              ? 'bg-amber-50/60 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/70 text-amber-900 dark:text-amber-100'
              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100'
          }`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              7日以内の更新
            </span>
            <div
              className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                upcomingSubs.length > 0
                  ? 'bg-amber-100 dark:bg-amber-900/60 text-amber-700 dark:text-amber-300'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <Calendar className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            {upcomingSubs.length}
            <span className="text-sm font-normal text-slate-600 dark:text-slate-400 ml-1">件</span>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300 mt-2 truncate">
            {upcomingSubs.length > 0 ? (
              <span>
                最速: {upcomingSubs[0].sub.name} (
                {upcomingSubs[0].daysLeft === 0 ? '本日更新！' : `あと${upcomingSubs[0].daysLeft}日`})
              </span>
            ) : (
              <span>直近の更新予定なし</span>
            )}
          </div>
        </div>

        {/* 断捨離ポテンシャル（節約可能額） */}
        <button
          type="button"
          onClick={onOpenWasteModal}
          className="text-left w-full bg-gradient-to-br from-rose-50 to-orange-50 dark:from-rose-950/50 dark:to-orange-950/40 border border-rose-200 dark:border-rose-800/70 p-5 rounded-2xl shadow-sm cursor-pointer hover:shadow-md hover:scale-[1.01] transition-all group focus:outline-none focus:ring-2 focus:ring-rose-500/40"
        >
          <div className="flex items-center justify-between text-rose-700 dark:text-rose-300 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1">
              <Sparkles className="w-3.5 h-3.5 text-amber-500 dark:text-amber-400" />
              節約ポテンシャル
            </span>
            <span className="text-xs font-bold bg-rose-200/80 dark:bg-rose-900/70 text-rose-800 dark:text-rose-200 px-2 py-0.5 rounded-full">
              {wasteItems.length}件
            </span>
          </div>
          <div className="text-2xl sm:text-3xl font-extrabold text-rose-700 dark:text-rose-300 tracking-tight">
            {formatCurrency(wasteYearlySavings)}
            <span className="text-xs font-normal text-rose-600 dark:text-rose-400 ml-1">/年</span>
          </div>
          <div className="flex items-center justify-between text-xs text-rose-700 dark:text-rose-300 font-medium mt-2">
            <span>不要サブスク削減診断</span>
            <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
          </div>
          {canceledSummary.count > 0 && (
            <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold mt-1.5 pt-1.5 border-t border-rose-200/70 dark:border-rose-800/60">
              解約累計: {canceledSummary.count}件（年{formatCurrency(canceledSummary.yearlyJpy)}削減済）
            </div>
          )}
        </button>
      </div>

      {/* 直近更新のアラートバナー (ある場合のみ強調表示) */}
      {upcomingSubs.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300/80 dark:border-amber-800/70 rounded-2xl p-4 sm:p-5 shadow-sm">
          <div className="flex items-center gap-2 mb-3">
            <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
            <h3 className="font-bold text-amber-900 dark:text-amber-200 text-sm sm:text-base">
              まもなく更新！解約・見直し確認アラート ({upcomingSubs.length}件)
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {upcomingSubs.map(({ sub, daysLeft }) => (
              <div
                key={sub.id}
                className="bg-white dark:bg-slate-900 rounded-xl p-3.5 border border-amber-200 dark:border-amber-800/70 shadow-sm flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-slate-800 dark:text-slate-100 text-sm truncate">{sub.name}</span>
                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                        daysLeft <= 1
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 animate-bounce motion-reduce:animate-none'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      }`}
                    >
                      {daysLeft === 0 ? '本日更新！' : `あと${daysLeft}日`}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 mb-2">
                    更新日: <span className="font-semibold text-slate-700 dark:text-slate-200">{sub.nextBillingDate}</span> /{' '}
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{formatCurrency(sub.price, sub.currency)}</span>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                  {(() => {
                    const safeCancelUrl = getSafeHttpUrl(sub.cancelUrl);
                    return safeCancelUrl ? (
                      <a
                        href={safeCancelUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 font-semibold underline"
                      >
                        解約ページ直通
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">解約URL未設定</span>
                    );
                  })()}
                  {onSelectSubscription && (
                    <button
                      onClick={() => onSelectSubscription(sub)}
                      className="text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium"
                    >
                      詳細確認
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* カテゴリ別内訳 */}
      {sortedCategories.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-3 flex flex-wrap items-center justify-between gap-2">
            <span>カテゴリ別支出割合</span>
            {selectedCategory !== 'all' && onSelectCategory ? (
              <button
                type="button"
                onClick={() => onSelectCategory('all')}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 underline"
              >
                絞り込み解除
              </button>
            ) : (
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                {onSelectCategory ? '月額換算ベース（クリックで絞り込み）' : '月額換算ベース'}
              </span>
            )}
          </h3>

          {/* ビジュアル積層バー */}
          <div className="w-full h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex mb-4">
            {sortedCategories.map(({ catKey, info, percent }) => (
              <div
                key={catKey}
                style={{ width: `${percent}%`, backgroundColor: info.color }}
                className="h-full transition-all hover:opacity-80"
                title={`${info.name}: ${percent.toFixed(1)}%`}
              />
            ))}
          </div>

          {/* カテゴリごとのリスト */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {sortedCategories.map(({ catKey, info, total, count, percent }) => {
              const isSelected = selectedCategory === catKey;
              const content = (
                <>
                  <div className="flex items-center gap-2 mb-1">
                    <div
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: info.color }}
                    />
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate">{info.name}</span>
                  </div>
                  <div className="flex items-baseline justify-between mt-1">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">{formatCurrency(total)}/月</span>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      {count}件 ({percent.toFixed(0)}%)
                    </span>
                  </div>
                </>
              );

              if (onSelectCategory) {
                return (
                  <button
                    key={catKey}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectCategory(catKey)}
                    className={`text-left p-2.5 rounded-xl border transition-colors flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-emerald-500/30 ${
                      isSelected
                        ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/50 dark:border-emerald-600 ring-1 ring-emerald-200 dark:ring-emerald-800'
                        : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/60 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {content}
                  </button>
                );
              }

              return (
                <div
                  key={catKey}
                  className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/60 flex flex-col justify-between"
                >
                  {content}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 決済方法別内訳 */}
      {paymentMethodSummaries.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm">
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100 mb-3 flex flex-wrap items-center justify-between gap-2">
            <span>決済方法別支出割合</span>
            {selectedPaymentMethod !== 'all' && onSelectPaymentMethod ? (
              <button
                type="button"
                onClick={() => onSelectPaymentMethod('all')}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 underline"
              >
                絞り込み解除
              </button>
            ) : (
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                {onSelectPaymentMethod ? '月額換算ベース（クリックで絞り込み）' : '月額換算ベース'}
              </span>
            )}
          </h3>

          {/* ビジュアル積層バー */}
          <div className="w-full h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex mb-4">
            {paymentMethodSummaries.map((item, idx) => (
              <div
                key={item.paymentMethod}
                style={{
                  width: `${item.percent}%`,
                  backgroundColor: PAYMENT_METHOD_COLORS[idx % PAYMENT_METHOD_COLORS.length],
                }}
                className="h-full transition-all hover:opacity-80"
                title={`${item.paymentMethod}: ${item.percent.toFixed(1)}%`}
              />
            ))}
          </div>

          {/* 決済方法ごとのリスト */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {paymentMethodSummaries.map((item, idx) => {
              const color = PAYMENT_METHOD_COLORS[idx % PAYMENT_METHOD_COLORS.length];
              const isSelected = selectedPaymentMethod === item.paymentMethod;
              const content = (
                <>
                  <div className="flex items-center gap-2 mb-1">
                    <div
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: color }}
                    />
                    <span
                      className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate"
                      title={item.paymentMethod}
                    >
                      {item.paymentMethod}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between gap-2 mt-1">
                    <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {formatCurrency(item.monthlyTotal)}/月
                    </span>
                    <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                      {item.count}件 ({item.percent.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    年額 {formatCurrency(item.yearlyTotal)}
                  </div>
                </>
              );

              if (onSelectPaymentMethod) {
                return (
                  <button
                    key={item.paymentMethod}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => onSelectPaymentMethod(item.paymentMethod)}
                    className={`text-left p-2.5 rounded-xl border transition-colors flex flex-col justify-between focus:outline-none focus:ring-2 focus:ring-emerald-500/30 ${
                      isSelected
                        ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/50 dark:border-emerald-600 ring-1 ring-emerald-200 dark:ring-emerald-800'
                        : 'border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/60 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                  >
                    {content}
                  </button>
                );
              }

              return (
                <div
                  key={item.paymentMethod}
                  className="p-2.5 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/60 flex flex-col justify-between"
                >
                  {content}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 今後12ヶ月の支払い予定（キャッシュフロー予測） */}
      {activeSubs.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 border border-slate-200/80 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">今後12ヶ月の支払い予定</h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              <span>
                12ヶ月計{' '}
                <strong className="text-slate-900 dark:text-slate-100">{formatCurrency(cashflow.totalJpy)}</strong>
              </span>
              {peakMonth && (
                <span>
                  最大:{' '}
                  <strong className={peakMonth.hasLumpSum ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}>
                    {peakMonth.year}年{peakMonth.month}月 {formatCurrency(peakMonth.totalJpy)}
                  </strong>
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" />
              通常月
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500" />
              年払い・四半期払い集中月
            </span>
            <span>月をクリックで内訳表示（解約予定は次回1回のみ計上）</span>
          </div>

          <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5 sm:gap-2 items-end">
            {cashflow.months.map((m, idx) => {
              const isSelected = selectedCashflowMonth === m.monthKey;
              const heightPct =
                cashflow.maxMonthlyJpy > 0 && m.totalJpy > 0
                  ? Math.max(8, Math.round((m.totalJpy / cashflow.maxMonthlyJpy) * 100))
                  : 0;
              const showYear = idx === 0 || m.month === 1;

              return (
                <button
                  key={m.monthKey}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`${m.year}年${m.month}月 ${formatCurrency(m.totalJpy)} (${m.events.length}件)`}
                  onClick={() =>
                    setSelectedCashflowMonth((prev) => (prev === m.monthKey ? null : m.monthKey))
                  }
                  className={`flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-colors focus:outline-none focus:ring-2 focus:ring-emerald-500/30 ${
                    isSelected
                      ? 'border-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/50 dark:border-emerald-600 ring-1 ring-emerald-200 dark:ring-emerald-800'
                      : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/70 hover:border-slate-200 dark:hover:border-slate-700'
                  }`}
                >
                  <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums leading-none">
                    {formatCompactYen(m.totalJpy)}
                  </span>
                  <div className="w-full h-24 flex items-end justify-center bg-slate-100/80 dark:bg-slate-800 rounded-lg p-1">
                    {heightPct > 0 && (
                      <div
                        style={{ height: `${heightPct}%` }}
                        className={`w-full rounded-md transition-all ${
                          m.hasLumpSum ? 'bg-amber-500' : 'bg-emerald-500'
                        }`}
                      />
                    )}
                  </div>
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 leading-none">
                    {m.month}月
                  </span>
                  <span className="text-[9px] text-slate-400 dark:text-slate-500 leading-none h-2.5">
                    {showYear ? `${m.year}` : ''}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedBucket && (
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/60 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  {selectedBucket.year}年{selectedBucket.month}月の引き落とし予定 (
                  {selectedBucket.events.length}件 / 合計 {formatCurrency(selectedBucket.totalJpy)})
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedCashflowMonth(null)}
                  className="text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white underline"
                >
                  閉じる
                </button>
              </div>

              {selectedBucket.events.length > 0 ? (
                <ul className="divide-y divide-slate-200/70 dark:divide-slate-700/70 text-xs">
                  {selectedBucket.events.map((ev, idx) => (
                    <li
                      key={`${ev.subscription.id}-${ev.date}-${idx}`}
                      className="py-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                          {ev.date.slice(5).replace('-', '/')}
                        </span>
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate">
                          {ev.subscription.name}
                        </span>
                        {ev.isLumpSum && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70 font-bold shrink-0">
                            {ev.subscription.cycle === 'yearly'
                              ? '年払い'
                              : CYCLE_LABELS[ev.subscription.cycle].short}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-bold text-slate-900 dark:text-slate-100">
                          {formatCurrency(ev.amountJpy)}
                        </span>
                        {ev.subscription.currency !== 'JPY' && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            ({formatCurrency(ev.subscription.price, ev.subscription.currency)})
                          </span>
                        )}
                        {onSelectSubscription && (
                          <button
                            type="button"
                            onClick={() => onSelectSubscription(ev.subscription)}
                            className="text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 font-semibold underline"
                          >
                            詳細
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500 dark:text-slate-400">この月の引き落とし予定はありません。</p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
