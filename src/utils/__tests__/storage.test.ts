import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Subscription } from '../../types/subscription';
import {
  getSafeHttpUrl,
  sanitizeSubscriptionRecord,
  parseSubscriptionsBackup,
  escapeCsvCell,
  buildSubscriptionsCsv,
  loadSubscriptions,
  saveSubscriptions,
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

    saveSubscriptions(sample);
    const loaded = loadSubscriptions();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('Saved Service');

    // Corrupted JSON falls back to initial sample data without throwing
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem('subtrack_subscriptions_v1', '{broken json');
    const recovered = loadSubscriptions();
    expect(recovered.length).toBeGreaterThan(0);
    errorSpy.mockRestore();
  });
});
