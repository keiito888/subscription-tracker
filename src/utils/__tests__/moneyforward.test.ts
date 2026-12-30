import { describe, it, expect, vi, afterEach } from 'vitest';
import type { DetectedCandidate, MoneyForwardRecord, Subscription } from '../../types/subscription';
import {
  parseCsvRows,
  parseMoneyForwardCsv,
  cleanServiceName,
  detectSubscriptionsFromMF,
  getSampleMoneyForwardCsv,
  matchCandidatesToExisting,
  applyCandidateUpdate,
} from '../moneyforward';

function makeRecord(overrides: Partial<MoneyForwardRecord> = {}): MoneyForwardRecord {
  return {
    isTarget: true,
    date: '2026/03/15',
    content: 'TEST SERVICE',
    amount: -1000,
    institution: '楽天カード',
    majorCategory: '通信費',
    minorCategory: 'その他',
    memo: '',
    isTransfer: false,
    id: 'rec-1',
    ...overrides,
  };
}

describe('moneyforward: CSV parsing', () => {
  it('strips UTF-8 BOM and parses quoted fields, escaped quotes, and embedded newlines', () => {
    const csv = '\uFEFF"日付","内容","メモ"\r\n"2026/03/01","NETFLIX, INC.","プラン ""Standard""\n更新"';
    const rows = parseCsvRows(csv);
    expect(rows).toEqual([
      ['日付', '内容', 'メモ'],
      ['2026/03/01', 'NETFLIX, INC.', 'プラン "Standard"\n更新'],
    ]);
  });

  it('parses MoneyForward CSV with header detection and target/transfer flags', () => {
    const csv = [
      'マネーフォワードME 出力',
      '"計算対象","日付","内容","金額（円）","保有金融機関","大項目","中項目","メモ","振替","ID"',
      '"1","2026/03/10","NETFLIX.COM","-1,490","楽天カード","エンタメ","動画","","0","id-1"',
      '"0","2026/03/11","除外明細","-500","楽天カード","食費","外食","","0","id-2"',
      '"1","2026/03/12","カード引落","-10000","銀行","振替","","","1","id-3"',
    ].join('\r\n');

    const records = parseMoneyForwardCsv(csv);
    expect(records).toHaveLength(3);
    expect(records[0]).toMatchObject({
      isTarget: true,
      date: '2026/03/10',
      content: 'NETFLIX.COM',
      amount: -1490,
      isTransfer: false,
    });
    expect(records[1].isTarget).toBe(false);
    expect(records[2].isTransfer).toBe(true);
  });
});

describe('moneyforward: cleanServiceName', () => {
  it('normalizes corporate prefixes, billing prefixes, trailing order IDs, and known services', () => {
    expect(cleanServiceName('株式会社 テストジム 123456789')).toBe('テストジム');
    expect(cleanServiceName('NETFLIX.COM')).toBe('Netflix');
    expect(cleanServiceName('OPENAI *CHATGPT SUBSCRIPTION')).toBe('ChatGPT Plus');
    expect(cleanServiceName('APPLE COM BILL')).toBe('Apple Services (iCloud / Apple One)');
    expect(cleanServiceName('GOOGLE *WORKSPACE 9876543')).toBe('Google WORKSPACE');
  });
});

describe('moneyforward: detectSubscriptionsFromMF', () => {
  it('picks the latest amount after a price change regardless of input row order', () => {
    const records: MoneyForwardRecord[] = [
      makeRecord({ id: '1', date: '2026/1/9', content: 'カスタムVPN', amount: -1000 }),
      makeRecord({ id: '2', date: '2026/3/9', content: 'カスタムVPN', amount: -1500 }),
      makeRecord({ id: '3', date: '2026/2/9', content: 'カスタムVPN', amount: -1000 }),
    ];

    const detected = detectSubscriptionsFromMF(records);
    expect(detected).toHaveLength(1);
    expect(detected[0].amount).toBe(1500);
    expect(detected[0].cycle).toBe('monthly');
    expect(detected[0].dates).toEqual(['2026-03-09', '2026-02-09', '2026-01-09']);
  });

  it('excludes refunds (positive amounts), transfers, and non-target records', () => {
    const records: MoneyForwardRecord[] = [
      makeRecord({ id: '1', date: '2026/01/15', content: 'NETFLIX.COM', amount: -1490 }),
      makeRecord({ id: '2', date: '2026/02/15', content: 'NETFLIX.COM', amount: 1490 }), // refund
      makeRecord({ id: '3', date: '2026/02/15', content: '除外ジム', amount: -5000, isTarget: false }),
      makeRecord({ id: '4', date: '2026/03/15', content: '除外ジム', amount: -5000, isTarget: false }),
      makeRecord({ id: '5', date: '2026/02/15', content: '口座振替', amount: -5000, isTransfer: true }),
      makeRecord({ id: '6', date: '2026/03/15', content: '口座振替', amount: -5000, isTransfer: true }),
    ];

    const detected = detectSubscriptionsFromMF(records);
    expect(detected).toHaveLength(1);
    expect(detected[0].name).toBe('Netflix');
    expect(detected[0].occurrences).toBe(1);
  });

  describe('next billing date estimation', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('keeps a month-end billing day when rolling forward across short months', () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 5, 10)); // 2026-06-10 (local)

      const records: MoneyForwardRecord[] = [
        makeRecord({ id: '1', date: '2025/12/31', content: '月末クラウド', amount: -980 }),
        makeRecord({ id: '2', date: '2026/01/31', content: '月末クラウド', amount: -980 }),
      ];

      const detected = detectSubscriptionsFromMF(records);
      expect(detected).toHaveLength(1);
      expect(detected[0].cycle).toBe('monthly');
      // 1/31 → 2/28 → 3/31 → 4/30 → 5/31 → 6/30 (not drifting to 6/28)
      expect(detected[0].nextEstimatedDate).toBe('2026-06-30');
    });
  });

  it('detects weekly, quarterly, and yearly billing cycles from date intervals', () => {
    const records: MoneyForwardRecord[] = [
      makeRecord({ id: 'w1', date: '2026/03/01', content: '週刊マガジン', amount: -500 }),
      makeRecord({ id: 'w2', date: '2026/03/08', content: '週刊マガジン', amount: -500 }),
      makeRecord({ id: 'q1', date: '2025/12/01', content: '四半期クラウド', amount: -6000 }),
      makeRecord({ id: 'q2', date: '2026/03/01', content: '四半期クラウド', amount: -6000 }),
      makeRecord({ id: 'y1', date: '2025/03/01', content: '年額ドメイン', amount: -2000 }),
      makeRecord({ id: 'y2', date: '2026/03/01', content: '年額ドメイン', amount: -2000 }),
    ];

    const detected = detectSubscriptionsFromMF(records);
    const byName = Object.fromEntries(detected.map((d) => [d.name, d]));
    expect(byName['週刊マガジン']?.cycle).toBe('weekly');
    expect(byName['四半期クラウド']?.cycle).toBe('quarterly');
    expect(byName['年額ドメイン']?.cycle).toBe('yearly');
  });

  it('detects recurring subscriptions from sample CSV and excludes one-off purchases', () => {
    const records = parseMoneyForwardCsv(getSampleMoneyForwardCsv());
    const detected = detectSubscriptionsFromMF(records);
    const names = detected.map((d) => d.name);

    expect(names).toContain('Netflix');
    expect(names).toContain('Spotify Premium');
    expect(names).toContain('ChatGPT Plus');
    expect(names).toContain('Apple Services (iCloud / Apple One)');
    expect(names).toContain('チョコザップ 会費');
    expect(names).not.toContain('セブンイレブン 渋谷店');
    expect(names).not.toContain('スターバックスコーヒー');

    const byName = Object.fromEntries(detected.map((d) => [d.name, d]));
    expect(byName['Apple Services (iCloud / Apple One)']?.suggestedCategory).toBe('software');
    expect(byName['チョコザップ 会費']?.suggestedCategory).toBe('fitness');
  });

  it('splits Apple billing records by amount and keeps generic carrier brand names separate', () => {
    const records: MoneyForwardRecord[] = [
      makeRecord({ id: 'a1', date: '2026/01/10', content: 'APPLE COM BILL', amount: -130 }),
      makeRecord({ id: 'a2', date: '2026/02/10', content: 'APPLE COM BILL', amount: -130 }),
      makeRecord({ id: 'a3', date: '2026/01/20', content: 'APPLE COM BILL', amount: -1080 }),
      makeRecord({ id: 'a4', date: '2026/02/20', content: 'APPLE COM BILL', amount: -1080 }),
      makeRecord({ id: 'c1', date: '2026/01/05', content: 'ahamo 利用料', amount: -2970 }),
      makeRecord({ id: 'c2', date: '2026/02/05', content: 'ahamo 利用料', amount: -2970 }),
      makeRecord({ id: 'c3', date: '2026/01/12', content: 'povo2.0', amount: -990 }),
      makeRecord({ id: 'c4', date: '2026/02/12', content: 'povo2.0', amount: -990 }),
    ];

    const detected = detectSubscriptionsFromMF(records);
    const appleItems = detected.filter((d) => d.name === 'Apple Services (iCloud / Apple One)');
    expect(appleItems).toHaveLength(2);
    expect(appleItems.map((d) => d.amount).sort((a, b) => a - b)).toEqual([130, 1080]);
    expect(appleItems.every((d) => d.suggestedCategory === 'software')).toBe(true);

    const ahamo = detected.find((d) => d.name === 'ahamo 利用料');
    const povo = detected.find((d) => d.name === 'povo2.0');
    expect(ahamo?.suggestedCategory).toBe('communication');
    expect(povo?.suggestedCategory).toBe('communication');
  });

  it('does not falsely detect repeated same-amount non-periodic cafe purchases', () => {
    const records: MoneyForwardRecord[] = [
      makeRecord({ id: 's1', date: '2026/03/01', content: 'スターバックスコーヒー', amount: -590 }),
      makeRecord({ id: 's2', date: '2026/03/04', content: 'スターバックスコーヒー', amount: -590 }),
    ];

    expect(detectSubscriptionsFromMF(records)).toHaveLength(0);
  });

  it('returns empty array when required CSV headers are missing and parses currency/fullwidth minus symbols', () => {
    expect(parseMoneyForwardCsv('col1,col2,col3\n1,2,3')).toEqual([]);

    const csv = [
      '"日付","内容","金額（円）"',
      '"2026/03/01","テストサービス","−¥1,500"',
    ].join('\r\n');
    const records = parseMoneyForwardCsv(csv);
    expect(records).toHaveLength(1);
    expect(records[0].amount).toBe(-1500);
  });
});

function makeExistingSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-existing-1',
    name: 'Netflix',
    price: 1200,
    currency: 'JPY',
    cycle: 'monthly',
    category: 'video',
    status: 'active',
    nextBillingDate: '2026-05-15',
    paymentMethod: '旧カード',
    usageFrequency: 'daily',
    satisfaction: 5,
    memo: '大事なメモ',
    cancelUrl: 'https://www.netflix.com/youraccount',
    notifyDaysBefore: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeCandidate(overrides: Partial<DetectedCandidate> = {}): DetectedCandidate {
  return {
    id: 'cand-1',
    name: 'Netflix',
    cleanName: 'Netflix',
    amount: 1490,
    cycle: 'monthly',
    occurrences: 3,
    dates: ['2026-06-15', '2026-05-15', '2026-04-15'],
    institution: '楽天カード',
    suggestedCategory: 'video',
    nextEstimatedDate: '2026-07-15',
    similarityScore: 100,
    ...overrides,
  };
}

describe('moneyforward: existing subscription diff & update', () => {
  const refDate = new Date(2026, 5, 20); // 2026-06-20

  it('detects price, nextBillingDate, cycle, and paymentMethod diffs and applies safely', () => {
    const existing = makeExistingSub({
      price: 1200,
      nextBillingDate: '2026-05-15',
      cycle: 'monthly',
      paymentMethod: '旧カード',
    });
    const candidate = makeCandidate({
      amount: 1490,
      nextEstimatedDate: '2026-07-15',
      cycle: 'yearly',
      institution: '三井住友カード',
    });

    const [result] = matchCandidatesToExisting([candidate], [existing], refDate);
    expect(result.action).toBe('update');
    expect(result.diffs.map((d) => d.field)).toEqual([
      'price',
      'nextBillingDate',
      'cycle',
      'paymentMethod',
    ]);

    const updated = applyCandidateUpdate(
      existing,
      candidate,
      result.diffs,
      '2026-06-20T00:00:00.000Z'
    );
    expect(updated).toMatchObject({
      id: existing.id,
      price: 1490,
      nextBillingDate: '2026-07-15',
      firstBillingDate: '2026-06-15',
      cycle: 'yearly',
      paymentMethod: '三井住友カード',
      memo: '大事なメモ',
      satisfaction: 5,
      usageFrequency: 'daily',
      cancelUrl: 'https://www.netflix.com/youraccount',
      updatedAt: '2026-06-20T00:00:00.000Z',
    });
  });

  it('protects foreign currency prices, future billing dates, and substring payment methods', () => {
    const usdExisting = makeExistingSub({
      name: 'ChatGPT Plus',
      currency: 'USD',
      price: 20,
      nextBillingDate: '2026-08-01',
      paymentMethod: '楽天カード (末尾4219)',
    });
    const candidate = makeCandidate({
      name: 'ChatGPT Plus',
      amount: 3000,
      nextEstimatedDate: '2026-07-15',
      institution: '楽天カード',
    });

    const [result] = matchCandidatesToExisting([candidate], [usdExisting], refDate);
    expect(result.action).toBe('unchanged');
    expect(result.diffs).toHaveLength(0);
  });

  it('skips canceled subscriptions and matches splitByAmount presets only when price matches', () => {
    const canceled = makeExistingSub({ status: 'canceled', name: 'Netflix' });
    const [canceledRes] = matchCandidatesToExisting([makeCandidate()], [canceled], refDate);
    expect(canceledRes.action).toBe('create');

    const apple130 = makeExistingSub({
      id: 'apple-130',
      name: 'Apple Services (iCloud / Apple One)',
      price: 130,
      nextBillingDate: '2026-07-10',
      paymentMethod: '楽天カード',
    });
    const apple1080Cand = makeCandidate({
      name: 'Apple Services (iCloud / Apple One)',
      amount: 1080,
      nextEstimatedDate: '2026-07-20',
      institution: '楽天カード',
    });
    const [appleRes] = matchCandidatesToExisting([apple1080Cand], [apple130], refDate);
    expect(appleRes.action).toBe('create');
  });
});
