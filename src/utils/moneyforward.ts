import type {
  MoneyForwardRecord,
  DetectedCandidate,
  Category,
  BillingCycle,
  Subscription,
} from '../types/subscription';
import type { KnownServicePreset } from './constants';
import { CYCLE_LABELS, findKnownServicePreset } from './constants';
import {
  advanceBillingDate,
  formatCurrency,
  formatLocalDate,
  isActiveSubscription,
  parseDateParts,
  rollForwardBillingDate,
} from './calculations';
import { generateSubscriptionId } from './storage';

/**
 * ファイルのエンコーディング (UTF-8 または Shift_JIS) を自動判定してテキストに変換
 */
export async function readCsvFileAsText(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  
  // まず UTF-8 (厳格モード) で試行
  try {
    const utf8Decoder = new TextDecoder('utf-8', { fatal: true });
    return utf8Decoder.decode(buffer);
  } catch {
    // UTF-8 で失敗した場合 Shift_JIS でデコード (マネーフォワード標準)
    try {
      const sjisDecoder = new TextDecoder('shift-jis');
      return sjisDecoder.decode(buffer);
    } catch {
      // フォールバック
      const fallbackDecoder = new TextDecoder('utf-8');
      return fallbackDecoder.decode(buffer);
    }
  }
}

/**
 * CSV文字列を行とカラムに分割 (クォート対応)
 */
export function parseCsvRows(csvText: string): string[][] {
  const normalizedText = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < normalizedText.length; i++) {
    const char = normalizedText[i];
    const nextChar = normalizedText[i + 1];

    if (char === '"') {
      if (inQuotes && nextChar === '"') {
        currentField += '"';
        i++; // スキップ
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === ',' && !inQuotes) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if ((char === '\r' || char === '\n') && !inQuotes) {
      if (char === '\r' && nextChar === '\n') {
        i++;
      }
      currentRow.push(currentField.trim());
      if (currentRow.length > 1 || (currentRow.length === 1 && currentRow[0] !== '')) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += char;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    rows.push(currentRow);
  }

  return rows;
}

/**
 * マネーフォワード ME のCSVをレコード配列に変換
 */
export function parseMoneyForwardCsv(csvText: string): MoneyForwardRecord[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) return [];

  // ヘッダー行探索 (「計算対象」「日付」「内容」を含む行)
  let headerIndex = -1;
  for (let i = 0; i < Math.min(rows.length, 10); i++) {
    const joined = rows[i].join(',');
    if (joined.includes('日付') && joined.includes('内容') && joined.includes('金額')) {
      headerIndex = i;
      break;
    }
  }

  if (headerIndex === -1) {
    return [];
  }

  const header = rows[headerIndex].map((h) => h.replace(/["\s\uFEFF]/g, ''));
  const isTargetIdx = header.findIndex((h) => h.includes('計算対象'));
  const dateIdx = header.findIndex((h) => h.includes('日付'));
  const contentIdx = header.findIndex((h) => h.includes('内容'));
  const amountIdx = header.findIndex((h) => h.includes('金額'));
  const institutionIdx = header.findIndex((h) => h.includes('保有金融機関'));
  const majorCatIdx = header.findIndex((h) => h.includes('大項目'));
  const minorCatIdx = header.findIndex((h) => h.includes('中項目'));
  const memoIdx = header.findIndex((h) => h.includes('メモ'));
  const transferIdx = header.findIndex((h) => h.includes('振替'));
  const idIdx = header.findIndex((h) => h.includes('ID') || h.includes('id'));

  if (dateIdx < 0 || contentIdx < 0 || amountIdx < 0) {
    return [];
  }

  const records: MoneyForwardRecord[] = [];

  for (let i = headerIndex + 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.length < 3) continue;

    const rawAmountStr = (row[amountIdx] ?? '')
      .replace(/[−－ー]/g, '-')
      .replace(/[,円¥￥\s]/g, '');
    const parsedAmount = parseFloat(rawAmountStr);
    const amountVal = Number.isFinite(parsedAmount) ? parsedAmount : 0;

    const record: MoneyForwardRecord = {
      isTarget: isTargetIdx >= 0 ? row[isTargetIdx] === '1' || row[isTargetIdx] === '対象' : true,
      date: dateIdx >= 0 ? row[dateIdx] : '',
      content: contentIdx >= 0 ? row[contentIdx] : '',
      amount: amountVal,
      institution: institutionIdx >= 0 ? row[institutionIdx] : '',
      majorCategory: majorCatIdx >= 0 ? row[majorCatIdx] : '',
      minorCategory: minorCatIdx >= 0 ? row[minorCatIdx] : '',
      memo: memoIdx >= 0 ? row[memoIdx] : '',
      isTransfer: transferIdx >= 0 ? row[transferIdx] === '1' : false,
      id: idIdx >= 0 ? row[idIdx] : `mf-${i}-${Date.now()}`,
    };

    if (record.date && record.content) {
      records.push(record);
    }
  }

  return records;
}

/**
 * サービス名のクレンジング (カブシキガイシャ、決済プレフィックスなどを正規化)
 */
export function cleanServiceName(rawName: string): string {
  let cleaned = rawName
    .replace(/^カ\)\s*|^（株）\s*|^株式会社\s*/, '')
    .replace(/\s*カ\)$|\s*（株）$|\s*株式会社$/, '')
    .replace(/^(AMAZON\.CO\.JP|AMAZON|アマゾン)\s*/i, 'Amazon ')
    .replace(/^APPLE\s*COM\s*BILL/i, 'Apple Services')
    .replace(/^GOOGLE\s*\*/i, 'Google ')
    .replace(/\s+\d{6,}.*$/, '') // 末尾の注文番号や長い数字を除去
    .trim();

  // 既知のキーワードマッチング（汎用グループは元のサービス名を保持）
  const preset = findKnownServicePreset(cleaned);
  if (preset && !preset.isGenericGroup) {
    return preset.name;
  }

  return cleaned;
}

function getRecordUtcTimestamp(dateStr: string): number {
  const parts = parseDateParts(dateStr);
  if (!parts) return 0;
  return Date.UTC(parts.year, parts.month - 1, parts.day);
}

function classifyIntervalDays(diffDays: number): { cycle: BillingCycle; score: number } | null {
  if (diffDays >= 6 && diffDays <= 8) return { cycle: 'weekly', score: 25 };
  if (diffDays >= 25 && diffDays <= 35) return { cycle: 'monthly', score: 30 };
  if (diffDays >= 80 && diffDays <= 105) return { cycle: 'quarterly', score: 30 };
  if (diffDays >= 340 && diffDays <= 390) return { cycle: 'yearly', score: 30 };
  return null;
}

function detectCycleFromIntervals(
  sortedEntries: { timestamp: number }[]
): { cycle: BillingCycle; score: number } | null {
  const counts = new Map<BillingCycle, { count: number; score: number; firstSeen: number }>();
  let order = 0;

  for (let i = 0; i < sortedEntries.length - 1; i++) {
    const newer = sortedEntries[i].timestamp;
    const older = sortedEntries[i + 1].timestamp;
    if (newer <= 0 || older <= 0) continue;
    const diffDays = Math.round((newer - older) / (1000 * 60 * 60 * 24));
    if (diffDays <= 0) continue;

    const classified = classifyIntervalDays(diffDays);
    if (!classified) continue;

    const existing = counts.get(classified.cycle);
    if (existing) {
      existing.count += 1;
    } else {
      counts.set(classified.cycle, { count: 1, score: classified.score, firstSeen: order });
    }
    order++;
  }

  let best: { cycle: BillingCycle; count: number; score: number; firstSeen: number } | null = null;
  for (const [cycle, info] of counts.entries()) {
    if (!best || info.count > best.count || (info.count === best.count && info.firstSeen < best.firstSeen)) {
      best = { cycle, ...info };
    }
  }

  return best ? { cycle: best.cycle, score: best.score } : null;
}

/**
 * マネーフォワードMEのレコード群からサブスク候補を自動検出
 */
export function detectSubscriptionsFromMF(records: MoneyForwardRecord[]): DetectedCandidate[] {
  // 負の金額が含まれる（通常のマネーフォワードME形式）場合は負の金額のみを支出として抽出し、返金・入金を除外する
  const hasNegativeAmounts = records.some((r) => r.amount < 0);
  const expenseRecords = records.filter(
    (r) =>
      r.isTarget &&
      !r.isTransfer &&
      r.majorCategory !== '収入' &&
      (hasNegativeAmounts ? r.amount < 0 : r.amount > 0)
  );

  // サービス名（クレンジング後）ごとにグループ化
  const groups: Record<
    string,
    {
      cleanName: string;
      preset?: KnownServicePreset;
      entries: {
        record: MoneyForwardRecord;
        absAmount: number;
        timestamp: number;
        normalizedDate: string;
      }[];
      institutions: string[];
    }
  > = {};

  for (const r of expenseRecords) {
    const absAmount = Math.abs(r.amount);
    const cleanName = cleanServiceName(r.content);
    const preset = findKnownServicePreset(r.content) ?? findKnownServicePreset(cleanName);
    const groupKey = preset?.splitByAmount
      ? `${cleanName.toLowerCase()}::${absAmount}`
      : cleanName.toLowerCase();
    const parts = parseDateParts(r.date);
    const normalizedDate = parts
      ? formatLocalDate(new Date(parts.year, parts.month - 1, parts.day))
      : r.date;
    const timestamp = getRecordUtcTimestamp(r.date);

    if (!groups[groupKey]) {
      groups[groupKey] = {
        cleanName,
        preset,
        entries: [],
        institutions: [],
      };
    } else if (!groups[groupKey].preset && preset) {
      groups[groupKey].preset = preset;
    }

    groups[groupKey].entries.push({
      record: r,
      absAmount,
      timestamp,
      normalizedDate,
    });
    if (r.institution && !groups[groupKey].institutions.includes(r.institution)) {
      groups[groupKey].institutions.push(r.institution);
    }
  }

  const candidates: DetectedCandidate[] = [];

  for (const group of Object.values(groups)) {
    // レコード全体を日付の新しい順（降順）でソートして金額と日付の対応を維持する
    const sortedEntries = [...group.entries].sort((a, b) => b.timestamp - a.timestamp);
    const sortedDates = sortedEntries.map((e) => e.normalizedDate);
    const sortedAmounts = sortedEntries.map((e) => e.absAmount);
    const mostRecentEntry = sortedEntries[0];
    const mostRecentDate = mostRecentEntry?.normalizedDate || '';
    const latestAmount = mostRecentEntry?.absAmount ?? 0;

    // 既知サービスかチェック
    const matchedPreset = group.preset ?? findKnownServicePreset(group.cleanName);

    let cycle: BillingCycle = matchedPreset?.defaultCycle || 'monthly';
    let similarityScore = 0;
    let suggestedCategory: Category = matchedPreset?.category || 'other';
    let hasPeriodicInterval = false;

    // 既知のサブスクなら一発で高スコア
    if (matchedPreset) {
      similarityScore += 70;
    }

    // 出現回数・周期による判定
    if (sortedEntries.length >= 2) {
      similarityScore += 25;

      const intervalMatch = detectCycleFromIntervals(sortedEntries);
      if (intervalMatch) {
        cycle = intervalMatch.cycle;
        similarityScore += intervalMatch.score;
        hasPeriodicInterval = true;
      }

      // 金額の一致チェック
      const allSameAmount = sortedAmounts.every((a) => a === latestAmount);
      if (allSameAmount) {
        similarityScore += 20;
      }
    }

    // 大項目・中項目からのカテゴリ推測
    const sampleRecord = mostRecentEntry?.record;
    if (suggestedCategory === 'other' && sampleRecord) {
      const catText = `${sampleRecord.majorCategory} ${sampleRecord.minorCategory}`;
      if (catText.includes('通信') || catText.includes('インターネット') || catText.includes('携帯')) {
        suggestedCategory = 'communication';
      } else if (catText.includes('エンタメ') || catText.includes('映画') || catText.includes('音楽')) {
        suggestedCategory = 'video';
      } else if (catText.includes('書籍') || catText.includes('新聞')) {
        suggestedCategory = 'reading';
      } else if (catText.includes('健康') || catText.includes('ジム')) {
        suggestedCategory = 'fitness';
      }
    }

    // サブスク候補基準：既知サービス または 周期性ありかつスコア45以上
    if (matchedPreset || (hasPeriodicInterval && similarityScore >= 45)) {
      // 次回請求予定日を推定 (最新の日付 + 1周期、過去日の場合は今日以降まで繰り越し)
      let nextEstimatedDate = '';
      if (mostRecentDate) {
        const parts = parseDateParts(mostRecentDate);
        if (parts) {
          const baseDateStr = formatLocalDate(new Date(parts.year, parts.month - 1, parts.day));
          const firstNext = advanceBillingDate(baseDateStr, cycle, parts.day);
          nextEstimatedDate = rollForwardBillingDate({
            nextBillingDate: firstNext,
            cycle,
            firstBillingDate: baseDateStr,
          });
        }
      }

      candidates.push({
        id: generateSubscriptionId('candidate'),
        name: group.cleanName,
        cleanName: group.cleanName,
        amount: latestAmount,
        cycle,
        occurrences: sortedEntries.length,
        dates: sortedDates,
        institution: group.institutions.join(', ') || 'クレカ決済',
        suggestedCategory,
        nextEstimatedDate: nextEstimatedDate || formatLocalDate(new Date()),
        similarityScore: Math.min(similarityScore, 100),
      });
    }
  }

  // スコア順、出現回数順にソート
  return candidates.sort((a, b) => b.similarityScore - a.similarityScore || b.occurrences - a.occurrences);
}

export interface SubscriptionDiffItem {
  field: 'price' | 'nextBillingDate' | 'cycle' | 'paymentMethod';
  label: string;
  before: string;
  after: string;
}

export interface CandidateMatchResult {
  candidate: DetectedCandidate;
  existing?: Subscription;
  diffs: SubscriptionDiffItem[];
  action: 'create' | 'update' | 'unchanged';
}

/**
 * 検出候補と既存サブスクを比較し、安全に反映可能な差分項目を返す
 */
export function computeCandidateDiff(
  candidate: DetectedCandidate,
  existing: Subscription,
  referenceDate: Date = new Date()
): SubscriptionDiffItem[] {
  const diffs: SubscriptionDiffItem[] = [];
  const todayStr = formatLocalDate(referenceDate);

  // 金額: JPY 建てのみ比較（外貨サブスクを円金額で上書きしない）
  if (existing.currency === 'JPY' && candidate.amount > 0 && candidate.amount !== existing.price) {
    diffs.push({
      field: 'price',
      label: '金額',
      before: formatCurrency(existing.price, 'JPY'),
      after: formatCurrency(candidate.amount, 'JPY'),
    });
  }

  // 次回請求日: 過去日への巻き戻しを防ぐ（候補が未来 or 既存が期限超過のときのみ）
  if (
    parseDateParts(candidate.nextEstimatedDate) &&
    candidate.nextEstimatedDate !== existing.nextBillingDate &&
    (candidate.nextEstimatedDate > existing.nextBillingDate || existing.nextBillingDate < todayStr)
  ) {
    diffs.push({
      field: 'nextBillingDate',
      label: '次回請求日',
      before: existing.nextBillingDate,
      after: candidate.nextEstimatedDate,
    });
  }

  // 請求周期: 複数回引き落としで周期確認できた場合のみ比較
  if (candidate.occurrences >= 2 && candidate.cycle !== existing.cycle) {
    diffs.push({
      field: 'cycle',
      label: '請求周期',
      before: CYCLE_LABELS[existing.cycle].label,
      after: CYCLE_LABELS[candidate.cycle].label,
    });
  }

  // 決済方法: 「楽天カード (末尾4219)」と「楽天カード」のような包含一致は同一扱い
  const institution = candidate.institution.trim();
  if (institution && institution !== 'クレカ決済') {
    const existingMethod = existing.paymentMethod.trim();
    const isSame = existingMethod === institution || existingMethod.includes(institution);
    if (!isSame) {
      diffs.push({
        field: 'paymentMethod',
        label: '決済方法',
        before: existingMethod || '未設定',
        after: institution,
      });
    }
  }

  return diffs;
}

/**
 * 検出候補を既存の課金中サブスクと照合し、新規・更新・変更なしに分類
 */
export function matchCandidatesToExisting(
  candidates: DetectedCandidate[],
  existingSubscriptions: Subscription[],
  referenceDate: Date = new Date()
): CandidateMatchResult[] {
  const activeExisting = existingSubscriptions.filter(isActiveSubscription);
  const usedExistingIds = new Set<string>();

  return candidates.map((candidate) => {
    const candLower = candidate.name.trim().toLowerCase();
    const preset = findKnownServicePreset(candidate.name);

    const matchedPool = activeExisting.filter((s) => {
      if (usedExistingIds.has(s.id)) return false;
      const nameExact = s.name.trim().toLowerCase() === candLower;
      const nameNormalized =
        !preset?.isGenericGroup && cleanServiceName(s.name).trim().toLowerCase() === candLower;
      if (!nameExact && !nameNormalized) return false;

      if (preset?.splitByAmount) {
        return s.currency === 'JPY' && s.price === candidate.amount;
      }
      return true;
    });

    if (matchedPool.length === 0) {
      return { candidate, diffs: [], action: 'create' as const };
    }

    matchedPool.sort((a, b) => {
      const aExact = a.name.trim().toLowerCase() === candLower ? 0 : 1;
      const bExact = b.name.trim().toLowerCase() === candLower ? 0 : 1;
      if (aExact !== bExact) return aExact - bExact;
      return Math.abs(a.price - candidate.amount) - Math.abs(b.price - candidate.amount);
    });

    const matched = matchedPool[0];
    usedExistingIds.add(matched.id);
    const diffs = computeCandidateDiff(candidate, matched, referenceDate);

    return {
      candidate,
      existing: matched,
      diffs,
      action: diffs.length > 0 ? ('update' as const) : ('unchanged' as const),
    };
  });
}

/**
 * ユーザー固有項目を保持したまま、差分項目のみを既存サブスクへ反映
 */
export function applyCandidateUpdate(
  existing: Subscription,
  candidate: DetectedCandidate,
  diffs: SubscriptionDiffItem[],
  nowIso: string = new Date().toISOString()
): Subscription {
  const fields = new Set(diffs.map((d) => d.field));
  return {
    ...existing,
    price: fields.has('price') ? candidate.amount : existing.price,
    nextBillingDate: fields.has('nextBillingDate')
      ? candidate.nextEstimatedDate
      : existing.nextBillingDate,
    firstBillingDate: fields.has('nextBillingDate')
      ? candidate.dates[0] ?? existing.firstBillingDate
      : existing.firstBillingDate,
    cycle: fields.has('cycle') ? candidate.cycle : existing.cycle,
    paymentMethod: fields.has('paymentMethod') ? candidate.institution : existing.paymentMethod,
    updatedAt: nowIso,
  };
}

/**
 * 動作確認用マネーフォワードMEデモCSVデータ生成
 */
export function getSampleMoneyForwardCsv(): string {
  const today = new Date();
  const getPastDate = (monthsAgo: number, day: number) => {
    const d = new Date(today.getFullYear(), today.getMonth() - monthsAgo, day);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dayStr = String(d.getDate()).padStart(2, '0');
    return `${y}/${m}/${dayStr}`;
  };

  return `"計算対象","日付","内容","金額（円）","保有金融機関","大項目","中項目","メモ","振替","ID"
"1","${getPastDate(0, 15)}","NETFLIX.COM","-1490","楽天カード","エンタメ","映画・動画","スタンダードプラン","0","mf-101"
"1","${getPastDate(1, 15)}","NETFLIX.COM","-1490","楽天カード","エンタメ","映画・動画","スタンダードプラン","0","mf-102"
"1","${getPastDate(2, 15)}","NETFLIX.COM","-1490","楽天カード","エンタメ","映画・動画","スタンダードプラン","0","mf-103"
"1","${getPastDate(0, 5)}","SPOTIFY JAPAN","-980","三井住友カード","エンタメ","音楽","プレミアム個人","0","mf-104"
"1","${getPastDate(1, 5)}","SPOTIFY JAPAN","-980","三井住友カード","エンタメ","音楽","プレミアム個人","0","mf-105"
"1","${getPastDate(2, 5)}","SPOTIFY JAPAN","-980","三井住友カード","エンタメ","音楽","プレミアム個人","0","mf-106"
"1","${getPastDate(0, 20)}","OPENAI *CHATGPT SUBSCRIPTION","-3000","三井住友カード","通信費","その他通信費","Plus会員","0","mf-107"
"1","${getPastDate(1, 20)}","OPENAI *CHATGPT SUBSCRIPTION","-3000","三井住友カード","通信費","その他通信費","Plus会員","0","mf-108"
"1","${getPastDate(0, 28)}","APPLE COM BILL","-1200","楽天カード","通信費","その他通信費","iCloud 2TB","0","mf-109"
"1","${getPastDate(1, 28)}","APPLE COM BILL","-1200","楽天カード","通信費","その他通信費","iCloud 2TB","0","mf-110"
"1","${getPastDate(0, 1)}","チョコザップ 会費","-3278","楽天カード","健康・医療","フィットネス","月会費","0","mf-111"
"1","${getPastDate(1, 1)}","チョコザップ 会費","-3278","楽天カード","健康・医療","フィットネス","月会費","0","mf-112"
"1","${getPastDate(0, 10)}","セブンイレブン 渋谷店","-648","PayPay","食費","食料品","昼食","0","mf-113"
"1","${getPastDate(0, 12)}","スターバックスコーヒー","-590","PayPay","カフェ","カフェ","コーヒー","0","mf-114"
`;
}
