import type {
  Subscription,
  BillingCycle,
  Category,
  SubscriptionStatus,
  UsageFrequency,
  SatisfactionLevel,
  Currency,
} from '../types/subscription';
import { formatLocalDate, parseDateParts } from './calculations';
import { DEFAULT_EXCHANGE_RATES } from './constants';

export const STORAGE_KEY = 'subtrack_subscriptions_v1';
export const CORRUPTED_BACKUP_KEY = 'subtrack_subscriptions_corrupted_backup_v1';
export const EXCHANGE_RATES_STORAGE_KEY = 'subtrack_exchange_rates_v1';

/**
 * 為替レート設定を検証・正規化（JPY は常に 1、USD/EUR は 0超〜10000以下）
 */
export function sanitizeExchangeRates(raw: unknown): Record<Currency, number> {
  const result: Record<Currency, number> = { ...DEFAULT_EXCHANGE_RATES };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return result;
  }
  const obj = raw as Record<string, unknown>;
  for (const key of ['USD', 'EUR'] as const) {
    const val = typeof obj[key] === 'number' ? obj[key] : Number(obj[key]);
    if (Number.isFinite(val) && val > 0 && val <= 10000) {
      result[key] = val;
    }
  }
  result.JPY = 1;
  return result;
}

/**
 * 為替レート設定を localStorage から読み込み
 */
export function loadExchangeRates(): Record<Currency, number> {
  try {
    const raw = localStorage.getItem(EXCHANGE_RATES_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_EXCHANGE_RATES };
    const parsed: unknown = JSON.parse(raw);
    return sanitizeExchangeRates(parsed);
  } catch (e) {
    console.error('Failed to load exchange rates from localStorage:', e);
    return { ...DEFAULT_EXCHANGE_RATES };
  }
}

/**
 * 為替レート設定を localStorage へ保存（成功時は true、失敗時は false）
 */
export function saveExchangeRates(rates: Record<Currency, number>): boolean {
  try {
    const sanitized = sanitizeExchangeRates(rates);
    localStorage.setItem(EXCHANGE_RATES_STORAGE_KEY, JSON.stringify(sanitized));
    return true;
  } catch (e) {
    console.error('Failed to save exchange rates to localStorage:', e);
    return false;
  }
}

/**
 * 一意なIDを生成（crypto.randomUUID を優先）
 */
export function generateSubscriptionId(prefix = 'sub'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

const VALID_CYCLES: ReadonlySet<BillingCycle> = new Set([
  'monthly',
  'yearly',
  'quarterly',
  'weekly',
]);
const VALID_CATEGORIES: ReadonlySet<Category> = new Set([
  'video',
  'music',
  'software',
  'reading',
  'lifestyle',
  'fitness',
  'gaming',
  'communication',
  'other',
]);
const VALID_STATUSES: ReadonlySet<SubscriptionStatus> = new Set([
  'active',
  'trial',
  'canceling',
  'paused',
  'canceled',
]);
const VALID_FREQUENCIES: ReadonlySet<UsageFrequency> = new Set([
  'daily',
  'weekly',
  'monthly',
  'rare',
]);
const VALID_CURRENCIES: ReadonlySet<Currency> = new Set(['JPY', 'USD', 'EUR']);

/**
 * http / https の安全な URL のみ許可して返す
 */
export function getSafeHttpUrl(url?: string): string | undefined {
  if (!url) return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.href;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/**
 * 任意のオブジェクトを安全な Subscription 型へ検証・正規化
 */
export function sanitizeSubscriptionRecord(raw: unknown): Subscription | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }

  const obj = raw as Record<string, unknown>;
  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  const price = typeof obj.price === 'number' ? obj.price : Number(obj.price);

  if (!name || !Number.isFinite(price) || price < 0) {
    return null;
  }

  const currency: Currency =
    typeof obj.currency === 'string' && VALID_CURRENCIES.has(obj.currency as Currency)
      ? (obj.currency as Currency)
      : 'JPY';

  const cycle: BillingCycle =
    typeof obj.cycle === 'string' && VALID_CYCLES.has(obj.cycle as BillingCycle)
      ? (obj.cycle as BillingCycle)
      : 'monthly';

  const category: Category =
    typeof obj.category === 'string' && VALID_CATEGORIES.has(obj.category as Category)
      ? (obj.category as Category)
      : 'other';

  const status: SubscriptionStatus =
    typeof obj.status === 'string' && VALID_STATUSES.has(obj.status as SubscriptionStatus)
      ? (obj.status as SubscriptionStatus)
      : 'active';

  const usageFrequency: UsageFrequency =
    typeof obj.usageFrequency === 'string' &&
    VALID_FREQUENCIES.has(obj.usageFrequency as UsageFrequency)
      ? (obj.usageFrequency as UsageFrequency)
      : 'weekly';

  const rawSat = Number(obj.satisfaction);
  const satisfaction: SatisfactionLevel =
    Number.isInteger(rawSat) && rawSat >= 1 && rawSat <= 5
      ? (rawSat as SatisfactionLevel)
      : 3;

  const rawDate = typeof obj.nextBillingDate === 'string' ? obj.nextBillingDate.trim() : '';
  const parsedDate = parseDateParts(rawDate);
  const nextBillingDate = parsedDate
    ? formatLocalDate(new Date(parsedDate.year, parsedDate.month - 1, parsedDate.day))
    : formatLocalDate(new Date());

  const rawFirstDate = typeof obj.firstBillingDate === 'string' ? obj.firstBillingDate.trim() : '';
  const parsedFirstDate = parseDateParts(rawFirstDate);
  const firstBillingDate = parsedFirstDate
    ? formatLocalDate(new Date(parsedFirstDate.year, parsedFirstDate.month - 1, parsedFirstDate.day))
    : undefined;

  const rawCanceledAt = typeof obj.canceledAt === 'string' ? obj.canceledAt.trim() : '';
  const parsedCanceledAt = parseDateParts(rawCanceledAt);
  const canceledAt =
    status === 'canceled' && parsedCanceledAt
      ? formatLocalDate(
          new Date(parsedCanceledAt.year, parsedCanceledAt.month - 1, parsedCanceledAt.day)
        )
      : undefined;

  const rawNotify = Number(obj.notifyDaysBefore);
  const notifyDaysBefore =
    Number.isFinite(rawNotify) && rawNotify >= 0 ? Math.min(30, Math.floor(rawNotify)) : 3;

  const nowIso = new Date().toISOString();
  const id =
    typeof obj.id === 'string' && obj.id.trim().length > 0
      ? obj.id.trim()
      : generateSubscriptionId();

  return {
    id,
    name,
    price,
    currency,
    cycle,
    category,
    status,
    firstBillingDate,
    nextBillingDate,
    canceledAt,
    paymentMethod:
      typeof obj.paymentMethod === 'string' && obj.paymentMethod.trim()
        ? obj.paymentMethod.trim()
        : '未設定',
    cancelUrl: typeof obj.cancelUrl === 'string' ? getSafeHttpUrl(obj.cancelUrl) : undefined,
    cancelProcedureNote:
      typeof obj.cancelProcedureNote === 'string' && obj.cancelProcedureNote.trim()
        ? obj.cancelProcedureNote.trim()
        : undefined,
    usageFrequency,
    satisfaction,
    memo: typeof obj.memo === 'string' && obj.memo.trim() ? obj.memo.trim() : undefined,
    notifyDaysBefore,
    createdAt: typeof obj.createdAt === 'string' && obj.createdAt ? obj.createdAt : nowIso,
    updatedAt: typeof obj.updatedAt === 'string' && obj.updatedAt ? obj.updatedAt : nowIso,
  };
}

/**
 * バックアップ配列を検証・正規化して返す
 */
export function parseSubscriptionsBackup(
  raw: unknown
): { valid: Subscription[]; skippedCount: number } | null {
  if (!Array.isArray(raw)) {
    return null;
  }

  const valid: Subscription[] = [];
  const seenIds = new Set<string>();
  let skippedCount = 0;

  for (const item of raw) {
    const sanitized = sanitizeSubscriptionRecord(item);
    if (sanitized) {
      let uniqueId = sanitized.id;
      while (seenIds.has(uniqueId)) {
        uniqueId = generateSubscriptionId();
      }
      seenIds.add(uniqueId);
      valid.push(uniqueId === sanitized.id ? sanitized : { ...sanitized, id: uniqueId });
    } else {
      skippedCount++;
    }
  }

  return { valid, skippedCount };
}

export interface BackupFileV2 {
  version: 2;
  exportedAt: string;
  subscriptions: Subscription[];
  exchangeRates?: Record<Currency, number>;
}

export interface ParsedBackupFile {
  valid: Subscription[];
  skippedCount: number;
  totalInputCount: number;
  exchangeRates?: Record<Currency, number>;
}

/**
 * JSONバックアップ出力用ペイロードを構築（v2: 為替レート設定を同梱）
 */
export function buildBackupJsonPayload(
  subscriptions: Subscription[],
  exchangeRates?: Record<Currency, number>
): BackupFileV2 {
  const payload: BackupFileV2 = {
    version: 2,
    exportedAt: new Date().toISOString(),
    subscriptions,
  };
  if (exchangeRates) {
    payload.exchangeRates = sanitizeExchangeRates(exchangeRates);
  }
  return payload;
}

/**
 * JSONバックアップファイルを検証・正規化（v2 オブジェクト形式・旧配列形式の両対応）
 */
export function parseBackupFile(raw: unknown): ParsedBackupFile | null {
  if (Array.isArray(raw)) {
    const parsed = parseSubscriptionsBackup(raw);
    if (!parsed) return null;
    return {
      valid: parsed.valid,
      skippedCount: parsed.skippedCount,
      totalInputCount: raw.length,
    };
  }
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.subscriptions)) {
    return null;
  }
  const parsed = parseSubscriptionsBackup(obj.subscriptions);
  if (!parsed) return null;
  let exchangeRates: Record<Currency, number> | undefined;
  if (
    obj.exchangeRates &&
    typeof obj.exchangeRates === 'object' &&
    !Array.isArray(obj.exchangeRates)
  ) {
    exchangeRates = sanitizeExchangeRates(obj.exchangeRates);
  }
  return {
    valid: parsed.valid,
    skippedCount: parsed.skippedCount,
    totalInputCount: obj.subscriptions.length,
    exchangeRates,
  };
}

/**
 * Excel 数式インジェクション対策付き CSV セルエスケープ
 */
export function escapeCsvCell(value: string | number | undefined | null): string {
  const str = String(value ?? '');
  const formulaSafe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\r\n]/.test(formulaSafe) || formulaSafe !== str) {
    return `"${formulaSafe.replace(/"/g, '""')}"`;
  }
  return `"${formulaSafe}"`;
}

/**
 * CSV 文字列生成 (BOM付き UTF-8)
 */
export function buildSubscriptionsCsv(subscriptions: Subscription[]): string {
  const header = [
    'ID',
    'サービス名',
    '金額',
    '通貨',
    '請求周期',
    'カテゴリ',
    'ステータス',
    '次回更新日',
    '決済方法',
    '満足度',
    '利用頻度',
    '解約URL',
    'メモ',
  ];
  const rows = subscriptions.map((s) => [
    escapeCsvCell(s.id),
    escapeCsvCell(s.name),
    String(s.price),
    escapeCsvCell(s.currency),
    escapeCsvCell(s.cycle),
    escapeCsvCell(s.category),
    escapeCsvCell(s.status),
    escapeCsvCell(s.nextBillingDate),
    escapeCsvCell(s.paymentMethod),
    String(s.satisfaction),
    escapeCsvCell(s.usageFrequency),
    escapeCsvCell(getSafeHttpUrl(s.cancelUrl) || ''),
    escapeCsvCell(s.memo || ''),
  ]);

  return '\uFEFF' + [header.join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

/**
 * 初期サンプルデータ
 */
export function getInitialSampleData(): Subscription[] {
  const today = new Date();

  // 今月・来月の日付ヘルパー
  const getDateStr = (offsetDays: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() + offsetDays);
    return formatLocalDate(d);
  };

  return [
    {
      id: 'sub-netflix',
      name: 'Netflix',
      price: 1490,
      currency: 'JPY',
      cycle: 'monthly',
      category: 'video',
      status: 'active',
      nextBillingDate: getDateStr(3), // 3日後 (間近警告)
      paymentMethod: '楽天カード (末尾4219)',
      cancelUrl: 'https://www.netflix.com/youraccount',
      cancelProcedureNote: 'Webブラウザのアカウント設定から解約。次回請求日まではそのまま視聴可能。',
      usageFrequency: 'daily',
      satisfaction: 5,
      memo: 'スタンダードプラン。家族も利用。必須。',
      notifyDaysBefore: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'sub-chatgpt',
      name: 'ChatGPT Plus',
      price: 3000,
      currency: 'JPY',
      cycle: 'monthly',
      category: 'software',
      status: 'active',
      nextBillingDate: getDateStr(18),
      paymentMethod: '三井住友カード (末尾8890)',
      cancelUrl: 'https://chatgpt.com/#settings',
      cancelProcedureNote: '左下メニュー「設定」→「サブスクリプションの管理」から。',
      usageFrequency: 'daily',
      satisfaction: 5,
      memo: '業務・プライベート両面でフル活用中。',
      notifyDaysBefore: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'sub-adobe',
      name: 'Adobe Creative Cloud',
      price: 6578,
      currency: 'JPY',
      cycle: 'monthly',
      category: 'software',
      status: 'active',
      nextBillingDate: getDateStr(5), // 5日後
      paymentMethod: '三井住友カード (末尾8890)',
      cancelUrl: 'https://account.adobe.com/plans',
      cancelProcedureNote: '年間プラン月々払いは途中解約時に解約料がかかる規約に注意。',
      usageFrequency: 'rare',
      satisfaction: 2, // 満足度低・あまり使っていない → 断捨離候補！
      memo: 'Photoshop目的で契約したが最近Canvaばかりで触っていない。解約検討中。',
      notifyDaysBefore: 7,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'sub-chocozap',
      name: 'chocoZAP (チョコザップ)',
      price: 3278,
      currency: 'JPY',
      cycle: 'monthly',
      category: 'fitness',
      status: 'active',
      nextBillingDate: getDateStr(1), // 明日！
      paymentMethod: '楽天カード (末尾4219)',
      cancelProcedureNote: 'アプリのマイページから手続き。毎月10日締めで当月末退会。',
      usageFrequency: 'rare',
      satisfaction: 1, // 満足度1・使ってない → 緊急解約推奨！
      memo: '入会したものの3ヶ月間1度も行っていない。早く解約したい。',
      notifyDaysBefore: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'sub-spotify',
      name: 'Spotify Premium',
      price: 980,
      currency: 'JPY',
      cycle: 'monthly',
      category: 'music',
      status: 'active',
      nextBillingDate: getDateStr(12),
      paymentMethod: '三井住友カード (末尾8890)',
      cancelUrl: 'https://www.spotify.com/account/overview/',
      cancelProcedureNote: 'Webのアカウント概要「プランを変更」からFreeプランに切替。',
      usageFrequency: 'weekly',
      satisfaction: 4,
      memo: '通勤時によく聴く。満足。',
      notifyDaysBefore: 3,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'sub-amazon',
      name: 'Amazon Prime',
      price: 5900,
      currency: 'JPY',
      cycle: 'yearly',
      category: 'lifestyle',
      status: 'active',
      nextBillingDate: getDateStr(45),
      paymentMethod: 'Amazon Mastercard',
      cancelUrl: 'https://www.amazon.co.jp/mc/manage',
      cancelProcedureNote: 'プライム会員情報より手続き。',
      usageFrequency: 'daily',
      satisfaction: 5,
      memo: 'お急ぎ便とPrime Videoで十分元取れている。年払い継続。',
      notifyDaysBefore: 7,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
    {
      id: 'sub-kindle',
      name: 'Kindle Unlimited',
      price: 980,
      currency: 'JPY',
      cycle: 'monthly',
      category: 'reading',
      status: 'trial', // 無料体験中
      nextBillingDate: getDateStr(6),
      paymentMethod: 'Amazon Mastercard',
      cancelUrl: 'https://www.amazon.co.jp/kindle-dbs/ku/ku-central',
      cancelProcedureNote: 'Kindle Unlimited会員登録管理より解約。体験期間終了まで読める。',
      usageFrequency: 'monthly',
      satisfaction: 3,
      memo: '30日間無料体験中。終了前に解約しないと自動課金される！',
      notifyDaysBefore: 2,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
}

export interface LoadSubscriptionsResult {
  subscriptions: Subscription[];
  status: 'loaded' | 'initialized' | 'corrupted';
}

function backupCorruptedRawData(raw: string): void {
  try {
    localStorage.setItem(CORRUPTED_BACKUP_KEY, raw);
  } catch (e) {
    console.error('Failed to backup corrupted subscriptions data:', e);
  }
}

/**
 * サブスク一覧読み込み（読み込み状態付き）
 */
export function loadSubscriptionsWithStatus(): LoadSubscriptionsResult {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = getInitialSampleData();
      saveSubscriptions(initial);
      return { subscriptions: initial, status: 'initialized' };
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      console.error('Failed to parse subscriptions JSON from localStorage:', e);
      backupCorruptedRawData(raw);
      return { subscriptions: getInitialSampleData(), status: 'corrupted' };
    }

    const result = parseSubscriptionsBackup(parsed);
    if (!result || (Array.isArray(parsed) && parsed.length > 0 && result.valid.length === 0)) {
      backupCorruptedRawData(raw);
      return { subscriptions: getInitialSampleData(), status: 'corrupted' };
    }

    return { subscriptions: result.valid, status: 'loaded' };
  } catch (e) {
    console.error('Failed to load subscriptions from localStorage:', e);
    return { subscriptions: getInitialSampleData(), status: 'corrupted' };
  }
}

/**
 * サブスク一覧読み込み
 */
export function loadSubscriptions(): Subscription[] {
  return loadSubscriptionsWithStatus().subscriptions;
}

/**
 * サブスク一覧保存（成功時は true、失敗時は false）
 */
export function saveSubscriptions(subscriptions: Subscription[]): boolean {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(subscriptions));
    return true;
  } catch (e) {
    console.error('Failed to save subscriptions to localStorage:', e);
    return false;
  }
}

/**
 * JSONファイルとしてエクスポート（為替レート設定を同梱）
 */
export function exportSubscriptionsAsJson(
  subscriptions: Subscription[],
  exchangeRates?: Record<Currency, number>
): void {
  const payload = buildBackupJsonPayload(subscriptions, exchangeRates);
  const jsonStr = JSON.stringify(payload, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `subtrack-backup-${formatLocalDate(new Date())}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * CSVファイルとしてエクスポート
 */
export function exportSubscriptionsAsCsv(subscriptions: Subscription[]): void {
  const csvContent = buildSubscriptionsCsv(subscriptions);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `subtrack-export-${formatLocalDate(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
