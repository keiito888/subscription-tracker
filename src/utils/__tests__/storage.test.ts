import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Subscription } from '../../types/subscription';
import {
  STORAGE_KEY,
  CORRUPTED_BACKUP_KEY,
  EXCHANGE_RATES_STORAGE_KEY,
  getSafeHttpUrl,
  sanitizeSubscriptionRecord,
  parseSubscriptionsBackup,
  buildBackupJsonPayload,
  parseBackupFile,
  escapeCsvCell,
  buildSubscriptionsCsv,
  loadSubscriptions,
  loadSubscriptionsWithStatus,
  saveSubscriptions,
  sanitizeExchangeRates,
  loadExchangeRates,
  saveExchangeRates,
} from '../storage';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
    clear: () => {
      store.clear();
    },
  };
}

describe('storage: URL sanitization & backup validation', () => {
  it('allows only http and https URLs', () => {
    expect(getSafeHttpUrl('https://example.com/cancel')).toBe('https://example.com/cancel');
    expect(getSafeHttpUrl('http://example.com')).toBe('http://example.com/');
    expect(getSafeHttpUrl('javascript:alert(1)')).toBeUndefined();
    expect(getSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBeUndefined();
    expect(getSafeHttpUrl('not a url')).toBeUndefined();
    expect(getSafeHttpUrl('')).toBeUndefined();
  });

  it('sanitizes valid records and rejects malformed ones', () => {
    expect(sanitizeSubscriptionRecord(null)).toBeNull();
    expect(sanitizeSubscriptionRecord([])).toBeNull();
    expect(sanitizeSubscriptionRecord({ name: '', price: 100 })).toBeNull();
    expect(sanitizeSubscriptionRecord({ name: 'Bad', price: -50 })).toBeNull();

    const sanitized = sanitizeSubscriptionRecord({
      id: 'sub-1',
      name: '  Notion  ',
      price: '1200',
      currency: 'INVALID',
      cycle: 'unknown',
      category: 'unknown',
      status: 'unknown',
      nextBillingDate: '2026/05/01',
      cancelUrl: 'javascript:alert(1)',
      notifyDaysBefore: 99,
      satisfaction: 10,
    });

    expect(sanitized).not.toBeNull();
    expect(sanitized).toMatchObject({
      id: 'sub-1',
      name: 'Notion',
      price: 1200,
      currency: 'JPY',
      cycle: 'monthly',
      category: 'other',
      status: 'active',
      nextBillingDate: '2026-05-01',
      cancelUrl: undefined,
      notifyDaysBefore: 30,
      satisfaction: 3,
    });
  });

  it('parses backup arrays and counts skipped invalid items', () => {
    expect(parseSubscriptionsBackup({ not: 'array' })).toBeNull();

    const result = parseSubscriptionsBackup([
      { name: 'Valid App', price: 500, nextBillingDate: '2026-06-01' },
      { name: '', price: 500 },
      { name: 'Negative', price: -10 },
    ]);

    expect(result).not.toBeNull();
    expect(result?.valid).toHaveLength(1);
    expect(result?.skippedCount).toBe(2);
  });

  it('regenerates unique IDs when duplicate IDs appear in a backup array', () => {
    const result = parseSubscriptionsBackup([
      { id: 'dup-id', name: 'Service A', price: 500, nextBillingDate: '2026-06-01' },
      { id: 'dup-id', name: 'Service B', price: 1000, nextBillingDate: '2026-06-02' },
    ]);

    expect(result).not.toBeNull();
    expect(result?.valid).toHaveLength(2);
    expect(result?.valid[0].id).toBe('dup-id');
    expect(result?.valid[1].id).not.toBe('dup-id');
    expect(new Set(result?.valid.map((s) => s.id)).size).toBe(2);
  });

  it('builds and parses v2 backup payloads with optional exchange rates and legacy arrays', () => {
    const sampleSub = sanitizeSubscriptionRecord({
      id: 'sub-v2',
      name: 'Claude Pro',
      price: 20,
      currency: 'USD',
      nextBillingDate: '2026-06-01',
    })!;

    const payload = buildBackupJsonPayload([sampleSub], { JPY: 1, USD: 158, EUR: 172 });
    expect(payload.version).toBe(2);
    expect(payload.exchangeRates).toEqual({ JPY: 1, USD: 158, EUR: 172 });
    expect(payload.subscriptions).toHaveLength(1);

    const parsedV2 = parseBackupFile(payload);
    expect(parsedV2).not.toBeNull();
    expect(parsedV2?.valid).toHaveLength(1);
    expect(parsedV2?.exchangeRates).toEqual({ JPY: 1, USD: 158, EUR: 172 });
    expect(parsedV2?.totalInputCount).toBe(1);

    const parsedNoRates = parseBackupFile({
      version: 2,
      subscriptions: [{ name: 'Spotify', price: 980, nextBillingDate: '2026-06-01' }],
    });
    expect(parsedNoRates?.valid).toHaveLength(1);
    expect(parsedNoRates?.exchangeRates).toBeUndefined();

    const parsedLegacy = parseBackupFile([
      { name: 'Legacy App', price: 500, nextBillingDate: '2026-06-01' },
      { name: '', price: 500 },
    ]);
    expect(parsedLegacy?.valid).toHaveLength(1);
    expect(parsedLegacy?.skippedCount).toBe(1);
    expect(parsedLegacy?.totalInputCount).toBe(2);
    expect(parsedLegacy?.exchangeRates).toBeUndefined();

    expect(parseBackupFile({ version: 2, subscriptions: 'not-array' })).toBeNull();
    expect(parseBackupFile(null)).toBeNull();
  });

  it('preserves valid canceledAt only when status is canceled', () => {
    const canceled = sanitizeSubscriptionRecord({
      id: 'sub-c1',
      name: 'Canceled App',
      price: 500,
      status: 'canceled',
      nextBillingDate: '2026-06-01',
      canceledAt: '2026/06/15',
    });
    expect(canceled?.canceledAt).toBe('2026-06-15');

    const badDate = sanitizeSubscriptionRecord({
      id: 'sub-c2',
      name: 'Canceled Bad Date',
      price: 500,
      status: 'canceled',
      nextBillingDate: '2026-06-01',
      canceledAt: '2025-02-29',
    });
    expect(badDate?.canceledAt).toBeUndefined();

    const activeWithCanceledAt = sanitizeSubscriptionRecord({
      id: 'sub-c3',
      name: 'Active App',
      price: 500,
      status: 'active',
      nextBillingDate: '2026-06-01',
      canceledAt: '2026-06-15',
    });
    expect(activeWithCanceledAt?.canceledAt).toBeUndefined();
  });
});

describe('storage: CSV export & formula injection protection', () => {
  it('prefixes formula characters and escapes quotes', () => {
    expect(escapeCsvCell('=SUM(A1:A2)')).toBe('"\'=SUM(A1:A2)"');
    expect(escapeCsvCell('+1234')).toBe('"\'+1234"');
    expect(escapeCsvCell('-cmd')).toBe('"\'-cmd"');
    expect(escapeCsvCell('@evil')).toBe('"\'@evil"');
    expect(escapeCsvCell('He said "hi"')).toBe('"He said ""hi"""');
  });

  it('builds BOM-prefixed CSV and omits unsafe cancel URLs', () => {
    const subs: Subscription[] = [
      {
        id: 'sub-1',
        name: '=HYPERLINK("http://evil")',
        price: 1000,
        currency: 'JPY',
        cycle: 'monthly',
        category: 'other',
        status: 'active',
        nextBillingDate: '2026-05-01',
        paymentMethod: 'Card',
        cancelUrl: 'javascript:alert(1)',
        usageFrequency: 'weekly',
        satisfaction: 4,
        memo: 'Line1\nLine2',
        notifyDaysBefore: 3,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const csv = buildSubscriptionsCsv(subs);
    expect(csv.startsWith('\uFEFFID,サービス名')).toBe(true);
    expect(csv).toContain('"\'=HYPERLINK(""http://evil"")"');
    expect(csv).not.toContain('javascript:');
  });
});

describe('storage: localStorage load & save', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', createMemoryStorage());
  });

  it('saves and reloads valid subscriptions and recovers from corrupted JSON', () => {
    const sample: Subscription[] = [
      {
        id: 'saved-1',
        name: 'Saved Service',
        price: 980,
        currency: 'JPY',
        cycle: 'monthly',
        category: 'music',
        status: 'active',
        nextBillingDate: '2026-06-10',
        paymentMethod: 'Card',
        usageFrequency: 'daily',
        satisfaction: 5,
        notifyDaysBefore: 3,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    const savedOk = saveSubscriptions(sample);
    expect(savedOk).toBe(true);
    const loaded = loadSubscriptions();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Saved Service');

    // Corrupted JSON is backed up, leaves STORAGE_KEY intact, and returns corrupted status
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(STORAGE_KEY, '{broken json');
    const recovered = loadSubscriptionsWithStatus();
    expect(recovered.status).toBe('corrupted');
    expect(recovered.subscriptions.length).toBeGreaterThan(0);
    expect(localStorage.getItem(CORRUPTED_BACKUP_KEY)).toBe('{broken json');
    expect(localStorage.getItem(STORAGE_KEY)).toBe('{broken json');
    errorSpy.mockRestore();
  });

  it('returns false when localStorage.setItem throws', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('localStorage', {
      ...createMemoryStorage(),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    });

    expect(saveSubscriptions([])).toBe(false);
    errorSpy.mockRestore();
  });

  it('sanitizes, saves, and loads custom exchange rates with fallback for invalid values', () => {
    expect(sanitizeExchangeRates({ USD: 155.5, EUR: -10, JPY: 99 })).toEqual({
      JPY: 1,
      USD: 155.5,
      EUR: 165,
    });
    expect(sanitizeExchangeRates({ USD: Number.NaN, EUR: 99999 })).toEqual({
      JPY: 1,
      USD: 150,
      EUR: 165,
    });

    expect(saveExchangeRates({ JPY: 1, USD: 160, EUR: 175 })).toBe(true);
    expect(loadExchangeRates()).toEqual({ JPY: 1, USD: 160, EUR: 175 });

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(EXCHANGE_RATES_STORAGE_KEY, '{invalid');
    expect(loadExchangeRates()).toEqual({ JPY: 1, USD: 150, EUR: 165 });
    errorSpy.mockRestore();
  });
});
