import type { Subscription, BillingCycle, Currency } from '../types/subscription';
import { DEFAULT_EXCHANGE_RATES } from './constants';

/**
 * 指定通貨をJPY換算値に変換
 */
export function toJpyEquivalent(
  amount: number,
  currency: Currency = 'JPY',
  rates: Record<Currency, number> = DEFAULT_EXCHANGE_RATES
): number {
  const rate = rates[currency] ?? 1;
  return Math.round(amount * rate);
}

/**
 * 月額換算値を算出（元通貨）
 */
export function getMonthlyEquivalent(sub: Pick<Subscription, 'price' | 'cycle'>): number {
  switch (sub.cycle) {
    case 'monthly':
      return sub.price;
    case 'yearly':
      return sub.price / 12;
    case 'quarterly':
      return sub.price / 3;
    case 'weekly':
      return (sub.price * 52) / 12;
    default:
      return sub.price;
  }
}

/**
 * 年額換算値を算出（元通貨）
 */
export function getYearlyEquivalent(sub: Pick<Subscription, 'price' | 'cycle'>): number {
  switch (sub.cycle) {
    case 'monthly':
      return sub.price * 12;
    case 'yearly':
      return sub.price;
    case 'quarterly':
      return sub.price * 4;
    case 'weekly':
      return sub.price * 52;
    default:
      return sub.price * 12;
  }
}

/**
 * 月額換算値を算出（JPY換算）
 */
export function getMonthlyEquivalentJpy(
  sub: Pick<Subscription, 'price' | 'cycle' | 'currency'>,
  rates: Record<Currency, number> = DEFAULT_EXCHANGE_RATES
): number {
  return toJpyEquivalent(getMonthlyEquivalent(sub), sub.currency, rates);
}

/**
 * 年額換算値を算出（JPY換算）
 */
export function getYearlyEquivalentJpy(
  sub: Pick<Subscription, 'price' | 'cycle' | 'currency'>,
  rates: Record<Currency, number> = DEFAULT_EXCHANGE_RATES
): number {
  return toJpyEquivalent(getYearlyEquivalent(sub), sub.currency, rates);
}

/**
 * ローカルタイム基準で Date を YYYY-MM-DD 形式にフォーマット
 */
export function formatLocalDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * YYYY-MM-DD または YYYY/M/D 形式の日付文字列を安全にパース
 */
export function parseDateParts(dateStr: string): { year: number; month: number; day: number } | null {
  if (!dateStr) return null;
  const match = dateStr.trim().match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() !== month - 1 ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/**
 * 月末日をクランプしながら月数を加算 (例: 1/31 + 1ヶ月 -> 2/28)
 */
export function addMonthsClamped(date: Date, months: number): Date {
  const targetYear = date.getFullYear();
  const targetMonthIndex = date.getMonth() + months;
  const originalDay = date.getDate();

  // 対象月の末日を取得
  const lastDayOfTargetMonth = new Date(targetYear, targetMonthIndex + 1, 0).getDate();
  const clampedDay = Math.min(originalDay, lastDayOfTargetMonth);

  return new Date(targetYear, targetMonthIndex, clampedDay);
}

/**
 * YYYY-MM-DD に指定日数を加算した日付文字列を返す
 */
export function addDaysToDateStr(dateStr: string, days: number): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return dateStr;
  const date = new Date(parts.year, parts.month - 1, parts.day + days);
  return formatLocalDate(date);
}

/**
 * 次回更新日までの残り日数を取得 (今日 = 0, 明日 = 1, 昨日 = -1)
 * UTC 00:00 同士の差分で算出し DST の影響を防ぐ
 */
export function getDaysUntilNextBilling(
  nextDateStr: string,
  referenceDate: Date = new Date()
): number {
  const parts = parseDateParts(nextDateStr);
  if (!parts) return 9999;

  const todayUtc = Date.UTC(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  const targetUtc = Date.UTC(parts.year, parts.month - 1, parts.day);

  return Math.round((targetUtc - todayUtc) / (1000 * 60 * 60 * 24));
}

/**
 * 次回更新日を1周期分進める (月末ロールオーバー防止付き)
 *
 * anchorDay（本来の請求日 1-31）を渡すと、月末クランプで縮んだ日付を
 * 次の周期で元の請求日へ戻す (例: 1/31 → 2/28 → 3/31)。
 * 週次は日数加算のため anchorDay を無視する。
 */
export function advanceBillingDate(
  dateStr: string,
  cycle: BillingCycle,
  anchorDay?: number
): string {
  const parts = parseDateParts(dateStr);
  if (!parts) return dateStr;

  if (cycle === 'weekly') {
    return formatLocalDate(new Date(parts.year, parts.month - 1, parts.day + 7));
  }

  const monthsToAdd = cycle === 'yearly' ? 12 : cycle === 'quarterly' ? 3 : 1;
  // アンカーは「現在日が月末クランプで縮んでいる」場合のみ適用する。
  // ユーザーが請求日を手動で変更した場合 (例: 31日→15日) に古いアンカーで上書きしないため。
  const isMonthEnd = parts.day === new Date(parts.year, parts.month, 0).getDate();
  const useAnchor =
    anchorDay !== undefined &&
    Number.isInteger(anchorDay) &&
    anchorDay <= 31 &&
    anchorDay > parts.day &&
    isMonthEnd;
  const targetDay = useAnchor ? anchorDay : parts.day;
  const targetMonthIndex = parts.month - 1 + monthsToAdd;
  const lastDayOfTargetMonth = new Date(parts.year, targetMonthIndex + 1, 0).getDate();

  return formatLocalDate(
    new Date(parts.year, targetMonthIndex, Math.min(targetDay, lastDayOfTargetMonth))
  );
}

/**
 * 請求日アンカー（本来の請求日）を取得。firstBillingDate の日を基準とする。
 */
export function getBillingAnchorDay(
  sub: Pick<Subscription, 'firstBillingDate'>
): number | undefined {
  if (!sub.firstBillingDate) return undefined;
  return parseDateParts(sub.firstBillingDate)?.day;
}

/**
 * 請求日を過ぎたまま更新されていない契約中サブスクか判定
 * 無料体験・解約予定・停止・解約済みは課金継続と限らないため対象外
 */
export function isOverdueSubscription(
  sub: Pick<Subscription, 'status' | 'nextBillingDate'>,
  referenceDate: Date = new Date()
): boolean {
  if (sub.status !== 'active') return false;
  if (!parseDateParts(sub.nextBillingDate)) return false;
  return getDaysUntilNextBilling(sub.nextBillingDate, referenceDate) < 0;
}

/**
 * 過ぎた請求日を、今日以降の直近の請求日まで周期単位で繰り越す
 * 請求日アンカー（firstBillingDate、なければ現在の請求日の日）を維持する
 */
export function rollForwardBillingDate(
  sub: Pick<Subscription, 'nextBillingDate' | 'cycle' | 'firstBillingDate'>,
  referenceDate: Date = new Date()
): string {
  const parts = parseDateParts(sub.nextBillingDate);
  if (!parts) return sub.nextBillingDate;

  const anchorDay = getBillingAnchorDay(sub) ?? parts.day;
  let date = sub.nextBillingDate;
  // 週次で約20年分を上限にして無限ループを防ぐ
  for (let guard = 0; guard < 1000; guard++) {
    if (getDaysUntilNextBilling(date, referenceDate) >= 0) break;
    date = advanceBillingDate(date, sub.cycle, anchorDay);
  }
  return date;
}

/**
 * 無駄サブスク判定 (断捨離候補・解約推奨判定)
 */
export interface WasteRiskAssessment {
  isWaste: boolean;
  score: number; // 0-100 (高いほど解約推奨度が高い)
  reason: string;
  severity: 'high' | 'medium' | 'low';
}

export function assessWasteRisk(
  sub: Subscription,
  rates: Record<Currency, number> = DEFAULT_EXCHANGE_RATES
): WasteRiskAssessment {
  // 解約済み・一時停止は対象外
  if (sub.status === 'canceled' || sub.status === 'paused') {
    return { isWaste: false, score: 0, reason: '', severity: 'low' };
  }

  const monthlyPrice = getMonthlyEquivalent(sub);
  const monthlyPriceJpy = getMonthlyEquivalentJpy(sub, rates);
  let score = 0;
  const reasons: string[] = [];

  // 満足度による加点
  if (sub.satisfaction === 1) {
    score += 45;
    reasons.push('満足度が極めて低い (★1)');
  } else if (sub.satisfaction === 2) {
    score += 30;
    reasons.push('満足度が低い (★2)');
  }

  // 利用頻度による加点
  if (sub.usageFrequency === 'rare') {
    score += 40;
    reasons.push('ほとんど利用していない');
  } else if (sub.usageFrequency === 'monthly') {
    score += 20;
    reasons.push('月数回しか利用していない');
  }

  // 価格インパクト加点 (JPY換算ベース)
  if (monthlyPriceJpy >= 3000) {
    score += 15;
    if (sub.satisfaction <= 2 || sub.usageFrequency === 'rare') {
      const priceText =
        sub.currency === 'JPY'
          ? formatCurrency(monthlyPriceJpy, 'JPY')
          : `${formatCurrency(monthlyPrice, sub.currency)} (約${formatCurrency(monthlyPriceJpy, 'JPY')})`;
      reasons.push(`月額換算 ${priceText} と高額`);
    }
  }

  // 無料体験中で解約検討
  if (sub.status === 'trial') {
    score += 10;
  }

  const isWaste = score >= 40;
  const severity: 'high' | 'medium' | 'low' = score >= 70 ? 'high' : score >= 40 ? 'medium' : 'low';

  return {
    isWaste,
    score,
    reason: reasons.join(' / ') || '定期的な見直しを推奨',
    severity,
  };
}

/**
 * 課金対象（契約中・無料体験中・解約予定）かどうかを判定
 */
export function isActiveSubscription(sub: Pick<Subscription, 'status'>): boolean {
  return sub.status === 'active' || sub.status === 'trial' || sub.status === 'canceling';
}

/**
 * 指定日数以内に次回更新が迫っているか判定
 */
export function isUpcomingSubscription(
  sub: Pick<Subscription, 'status' | 'nextBillingDate'>,
  windowDays = 7,
  referenceDate?: Date
): boolean {
  if (!isActiveSubscription(sub)) return false;
  const daysLeft = getDaysUntilNextBilling(sub.nextBillingDate, referenceDate);
  return daysLeft >= 0 && daysLeft <= windowDays;
}

/**
 * 断捨離診断の対象（無駄リスクあり または 解約予定）かどうかを判定
 */
export function isWasteCandidate(
  sub: Subscription,
  rates: Record<Currency, number> = DEFAULT_EXCHANGE_RATES
): boolean {
  if (!isActiveSubscription(sub)) return false;
  return sub.status === 'canceling' || assessWasteRisk(sub, rates).isWaste;
}

export const UNSET_PAYMENT_METHOD = '未設定';

/**
 * 決済方法の表示・集計キーを正規化（空文字・空白のみは「未設定」）
 */
export function normalizePaymentMethod(method?: string): string {
  const trimmed = (method ?? '').trim();
  return trimmed || UNSET_PAYMENT_METHOD;
}

export interface PaymentMethodSummary {
  paymentMethod: string;
  monthlyTotal: number;
  yearlyTotal: number;
  count: number;
  percent: number;
}

/**
 * 課金対象サブスクを決済方法別に集計（JPY換算・月額合計降順）
 */
export function aggregateByPaymentMethod(
  subscriptions: Subscription[],
  rates: Record<Currency, number> = DEFAULT_EXCHANGE_RATES
): PaymentMethodSummary[] {
  const totals = new Map<string, { monthlyTotal: number; yearlyTotal: number; count: number }>();
  let grandTotalMonthly = 0;

  for (const sub of subscriptions) {
    if (!isActiveSubscription(sub)) continue;
    const key = normalizePaymentMethod(sub.paymentMethod);
    const monthly = getMonthlyEquivalentJpy(sub, rates);
    const yearly = getYearlyEquivalentJpy(sub, rates);
    grandTotalMonthly += monthly;

    const current = totals.get(key);
    if (current) {
      current.monthlyTotal += monthly;
      current.yearlyTotal += yearly;
      current.count += 1;
    } else {
      totals.set(key, { monthlyTotal: monthly, yearlyTotal: yearly, count: 1 });
    }
  }

  return Array.from(totals.entries())
    .map(([paymentMethod, data]) => ({
      paymentMethod,
      monthlyTotal: data.monthlyTotal,
      yearlyTotal: data.yearlyTotal,
      count: data.count,
      percent: grandTotalMonthly > 0 ? (data.monthlyTotal / grandTotalMonthly) * 100 : 0,
    }))
    .sort(
      (a, b) =>
        b.monthlyTotal - a.monthlyTotal ||
        b.count - a.count ||
        a.paymentMethod.localeCompare(b.paymentMethod, 'ja')
    );
}

export interface CashflowEvent {
  subscription: Subscription;
  date: string; // YYYY-MM-DD
  amountJpy: number;
  isLumpSum: boolean; // yearly | quarterly
}

export interface MonthlyCashflowBucket {
  monthKey: string; // YYYY-MM
  year: number;
  month: number; // 1-12
  totalJpy: number;
  events: CashflowEvent[];
  hasLumpSum: boolean;
}

export interface CashflowForecast {
  months: MonthlyCashflowBucket[];
  totalJpy: number;
  averageMonthlyJpy: number;
  maxMonthlyJpy: number;
  peakMonthKey: string | null;
}

/**
 * 今後 monthCount ヶ月分の実引き落とし予定（キャッシュフロー予測）を算出（JPY換算）
 */
export function buildMonthlyCashflowForecast(
  subscriptions: Subscription[],
  rates: Record<Currency, number> = DEFAULT_EXCHANGE_RATES,
  referenceDate: Date = new Date(),
  monthCount = 12
): CashflowForecast {
  const safeMonthCount = Math.max(1, Math.floor(monthCount));
  const startYear = referenceDate.getFullYear();
  const startMonthIndex = referenceDate.getMonth();
  const months: MonthlyCashflowBucket[] = [];
  const bucketMap = new Map<string, MonthlyCashflowBucket>();

  for (let i = 0; i < safeMonthCount; i++) {
    const d = new Date(startYear, startMonthIndex + i, 1);
    const year = d.getFullYear();
    const month = d.getMonth() + 1;
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    const bucket: MonthlyCashflowBucket = {
      monthKey,
      year,
      month,
      totalJpy: 0,
      events: [],
      hasLumpSum: false,
    };
    months.push(bucket);
    bucketMap.set(monthKey, bucket);
  }

  const firstBucket = months[0];
  const lastBucket = months[months.length - 1];
  const windowStartStr = `${firstBucket.monthKey}-01`;
  const lastDay = new Date(lastBucket.year, lastBucket.month, 0).getDate();
  const windowEndStr = `${lastBucket.monthKey}-${String(lastDay).padStart(2, '0')}`;

  for (const sub of subscriptions) {
    if (!isActiveSubscription(sub)) continue;
    const parsedNext = parseDateParts(sub.nextBillingDate);
    if (!parsedNext) continue;

    const normalizedNext = formatLocalDate(
      new Date(parsedNext.year, parsedNext.month - 1, parsedNext.day)
    );
    const isOverdueActive =
      sub.status === 'active' && getDaysUntilNextBilling(normalizedNext, referenceDate) < 0;
    let cursor = isOverdueActive
      ? rollForwardBillingDate({ ...sub, nextBillingDate: normalizedNext }, referenceDate)
      : normalizedNext;
    const anchorDay = getBillingAnchorDay(sub) ?? parsedNext.day;
    const amountJpy = toJpyEquivalent(sub.price, sub.currency, rates);
    const isLumpSum = sub.cycle === 'yearly' || sub.cycle === 'quarterly';

    for (let guard = 0; guard < 100 && cursor <= windowEndStr; guard++) {
      if (cursor >= windowStartStr) {
        const bucket = bucketMap.get(cursor.slice(0, 7));
        if (bucket) {
          bucket.events.push({ subscription: sub, date: cursor, amountJpy, isLumpSum });
          bucket.totalJpy += amountJpy;
          if (isLumpSum) {
            bucket.hasLumpSum = true;
          }
        }
        if (sub.status === 'canceling') {
          break;
        }
      } else if (sub.status !== 'active') {
        break;
      }

      const nextCursor = advanceBillingDate(cursor, sub.cycle, anchorDay);
      if (nextCursor === cursor) break;
      cursor = nextCursor;
    }
  }

  let totalJpy = 0;
  let maxMonthlyJpy = 0;
  let peakMonthKey: string | null = null;

  for (const bucket of months) {
    bucket.events.sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        b.amountJpy - a.amountJpy ||
        a.subscription.name.localeCompare(b.subscription.name, 'ja')
    );
    totalJpy += bucket.totalJpy;
    if (bucket.totalJpy > maxMonthlyJpy) {
      maxMonthlyJpy = bucket.totalJpy;
      peakMonthKey = bucket.monthKey;
    }
  }

  return {
    months,
    totalJpy,
    averageMonthlyJpy: Math.round(totalJpy / months.length),
    maxMonthlyJpy,
    peakMonthKey,
  };
}

export interface CanceledSavingsItem {
  sub: Subscription;
  monthlyJpy: number;
  yearlyJpy: number;
}

export interface CanceledSavingsSummary {
  count: number;
  monthlyJpy: number;
  yearlyJpy: number;
  items: CanceledSavingsItem[];
}

/**
 * 解約済みサブスクの累計節約額・履歴を集計（JPY換算・解約日降順）
 */
export function summarizeCanceledSavings(
  subscriptions: Subscription[],
  rates: Record<Currency, number> = DEFAULT_EXCHANGE_RATES
): CanceledSavingsSummary {
  const items: CanceledSavingsItem[] = subscriptions
    .filter((s) => s.status === 'canceled')
    .map((sub) => ({
      sub,
      monthlyJpy: getMonthlyEquivalentJpy(sub, rates),
      yearlyJpy: getYearlyEquivalentJpy(sub, rates),
    }))
    .sort(
      (a, b) =>
        (b.sub.canceledAt ?? '').localeCompare(a.sub.canceledAt ?? '') ||
        b.sub.updatedAt.localeCompare(a.sub.updatedAt) ||
        b.yearlyJpy - a.yearlyJpy
    );

  return {
    count: items.length,
    monthlyJpy: items.reduce((acc, item) => acc + item.monthlyJpy, 0),
    yearlyJpy: items.reduce((acc, item) => acc + item.yearlyJpy, 0),
    items,
  };
}

/**
 * 通貨フォーマット (JPY, USD, EUR)
 */
export function formatCurrency(amount: number, currency: Currency = 'JPY'): string {
  if (currency === 'USD') {
    return `$${amount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }
  if (currency === 'EUR') {
    return `€${amount.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
  }
  return `¥${Math.round(amount).toLocaleString()}`;
}
