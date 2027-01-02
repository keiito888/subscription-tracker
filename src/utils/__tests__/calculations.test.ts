import { describe, it, expect } from 'vitest';
import type { Subscription } from '../../types/subscription';
import {
  toJpyEquivalent,
  getMonthlyEquivalent,
  getYearlyEquivalent,
  getMonthlyEquivalentJpy,
  getYearlyEquivalentJpy,
  formatLocalDate,
  parseDateParts,
  addMonthsClamped,
  addDaysToDateStr,
  getDaysUntilNextBilling,
  advanceBillingDate,
  getBillingAnchorDay,
  assessWasteRisk,
  isActiveSubscription,
  isUpcomingSubscription,
  isWasteCandidate,
  isOverdueSubscription,
  rollForwardBillingDate,
  formatCurrency,
  normalizePaymentMethod,
  aggregateByPaymentMethod,
  buildMonthlyCashflowForecast,
  summarizeCanceledSavings,
  UNSET_PAYMENT_METHOD,
} from '../calculations';

function makeSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-test',
    name: 'Test Service',
    price: 1000,
    currency: 'JPY',
    cycle: 'monthly',
    category: 'software',
    status: 'active',
    nextBillingDate: '2026-05-15',
    paymentMethod: 'テストカード',
    usageFrequency: 'weekly',
    satisfaction: 4,
    notifyDaysBefore: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('calculations: currency & billing cycle equivalents', () => {
  it('converts JPY, USD, EUR amounts to JPY using default and custom rates', () => {
    expect(toJpyEquivalent(1000, 'JPY')).toBe(1000);
    expect(toJpyEquivalent(20, 'USD')).toBe(3000);
    expect(toJpyEquivalent(10, 'EUR')).toBe(1650);
    expect(toJpyEquivalent(10, 'USD', { JPY: 1, USD: 145, EUR: 160 })).toBe(1450);
  });

  it('computes monthly and yearly equivalents across all billing cycles', () => {
    expect(getMonthlyEquivalent({ price: 1200, cycle: 'monthly' })).toBe(1200);
    expect(getMonthlyEquivalent({ price: 12000, cycle: 'yearly' })).toBe(1000);
    expect(getMonthlyEquivalent({ price: 3000, cycle: 'quarterly' })).toBe(1000);
    expect(getMonthlyEquivalent({ price: 300, cycle: 'weekly' })).toBeCloseTo(1300, 5);

    expect(getYearlyEquivalent({ price: 1000, cycle: 'monthly' })).toBe(12000);
    expect(getYearlyEquivalent({ price: 5900, cycle: 'yearly' })).toBe(5900);
    expect(getYearlyEquivalent({ price: 3000, cycle: 'quarterly' })).toBe(12000);
    expect(getYearlyEquivalent({ price: 200, cycle: 'weekly' })).toBe(10400);
  });

  it('computes JPY monthly and yearly equivalents for foreign currencies', () => {
    expect(getMonthlyEquivalentJpy({ price: 20, cycle: 'monthly', currency: 'USD' })).toBe(3000);
    expect(getYearlyEquivalentJpy({ price: 10, cycle: 'monthly', currency: 'EUR' })).toBe(19800);
  });

  it('formats JPY, USD, and EUR currency strings', () => {
    expect(formatCurrency(1490, 'JPY')).toBe('¥1,490');
    expect(formatCurrency(19.99, 'USD')).toBe('$19.99');
    expect(formatCurrency(12.5, 'EUR')).toBe('€12.5');
  });
});

describe('calculations: date helpers', () => {
  it('formats local dates as YYYY-MM-DD', () => {
    expect(formatLocalDate(new Date(2026, 0, 5))).toBe('2026-01-05');
    expect(formatLocalDate(new Date(2026, 11, 31))).toBe('2026-12-31');
  });

  it('parses valid dates and rejects impossible calendar dates', () => {
    expect(parseDateParts('2026-02-28')).toEqual({ year: 2026, month: 2, day: 28 });
    expect(parseDateParts('2024/2/29')).toEqual({ year: 2024, month: 2, day: 29 });
    expect(parseDateParts('2025-02-29')).toBeNull();
    expect(parseDateParts('2026-04-31')).toBeNull();
    expect(parseDateParts('invalid')).toBeNull();
    expect(parseDateParts('')).toBeNull();
  });

  it('clamps month-end dates when adding months', () => {
    expect(formatLocalDate(addMonthsClamped(new Date(2026, 0, 31), 1))).toBe('2026-02-28');
    expect(formatLocalDate(addMonthsClamped(new Date(2024, 0, 31), 1))).toBe('2024-02-29');
    expect(formatLocalDate(addMonthsClamped(new Date(2024, 1, 29), 12))).toBe('2025-02-28');
  });

  it('adds days to a date string across month/year boundaries', () => {
    expect(addDaysToDateStr('2026-01-31', 1)).toBe('2026-02-01');
    expect(addDaysToDateStr('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysToDateStr('not-a-date', 1)).toBe('not-a-date');
  });

  it('calculates remaining days accurately using UTC midnight math', () => {
    const ref = new Date(2026, 2, 10, 23, 59, 0); // 2026-03-10 local
    expect(getDaysUntilNextBilling('2026-03-10', ref)).toBe(0);
    expect(getDaysUntilNextBilling('2026-03-11', ref)).toBe(1);
    expect(getDaysUntilNextBilling('2026-03-09', ref)).toBe(-1);
    expect(getDaysUntilNextBilling('invalid', ref)).toBe(9999);
  });

  it('advances billing date cleanly without rollover drift', () => {
    expect(advanceBillingDate('2026-01-31', 'monthly')).toBe('2026-02-28');
    expect(advanceBillingDate('2026-01-31', 'quarterly')).toBe('2026-04-30');
    expect(advanceBillingDate('2024-02-29', 'yearly')).toBe('2025-02-28');
    expect(advanceBillingDate('2026-03-28', 'weekly')).toBe('2026-04-04');
  });

  it('advanceBillingDate keeps the original billing day across clamped months when anchorDay is given', () => {
    expect(advanceBillingDate('2026-02-28', 'monthly', 31)).toBe('2026-03-31');
    expect(advanceBillingDate('2026-04-30', 'monthly', 31)).toBe('2026-05-31');
    expect(advanceBillingDate('2026-02-28', 'monthly', 30)).toBe('2026-03-30');
    expect(advanceBillingDate('2025-02-28', 'yearly', 29)).toBe('2026-02-28');
    expect(advanceBillingDate('2026-03-28', 'weekly', 31)).toBe('2026-04-04');
    // invalid anchor is ignored
    expect(advanceBillingDate('2026-02-28', 'monthly', 0)).toBe('2026-03-28');
    // anchor is ignored when the current date was not clamped (user changed billing day)
    expect(advanceBillingDate('2026-03-15', 'monthly', 31)).toBe('2026-04-15');
    expect(advanceBillingDate('2026-04-30', 'monthly', 15)).toBe('2026-05-30');
  });

  it('getBillingAnchorDay reads the day from firstBillingDate', () => {
    expect(getBillingAnchorDay({ firstBillingDate: '2026-01-31' })).toBe(31);
    expect(getBillingAnchorDay({ firstBillingDate: undefined })).toBeUndefined();
    expect(getBillingAnchorDay({ firstBillingDate: 'invalid' })).toBeUndefined();
  });
});

describe('calculations: waste risk & status predicates', () => {
  it('excludes canceled and paused subscriptions from waste risk', () => {
    const canceled = makeSub({ status: 'canceled', satisfaction: 1, usageFrequency: 'rare' });
    const paused = makeSub({ status: 'paused', satisfaction: 1, usageFrequency: 'rare' });
    expect(assessWasteRisk(canceled)).toEqual({ isWaste: false, score: 0, reason: '', severity: 'low' });
    expect(assessWasteRisk(paused)).toEqual({ isWaste: false, score: 0, reason: '', severity: 'low' });
  });

  it('scores high-risk waste candidates and applies JPY-equivalent price threshold for USD', () => {
    const expensiveUsd = makeSub({
      price: 25,
      currency: 'USD', // 3750 JPY >= 3000
      satisfaction: 2,
      usageFrequency: 'rare',
    });
    const result = assessWasteRisk(expensiveUsd);
    expect(result.isWaste).toBe(true);
    expect(result.score).toBe(85); // 30 + 40 + 15
    expect(result.severity).toBe('high');
    expect(result.reason).toContain('$25');
    expect(result.reason).toContain('¥3,750');
  });

  it('evaluates unified status predicates consistently', () => {
    const ref = new Date(2026, 4, 10); // 2026-05-10
    expect(isActiveSubscription({ status: 'active' })).toBe(true);
    expect(isActiveSubscription({ status: 'trial' })).toBe(true);
    expect(isActiveSubscription({ status: 'canceling' })).toBe(true);
    expect(isActiveSubscription({ status: 'paused' })).toBe(false);
    expect(isActiveSubscription({ status: 'canceled' })).toBe(false);

    expect(isUpcomingSubscription({ status: 'active', nextBillingDate: '2026-05-15' }, 7, ref)).toBe(true);
    expect(isUpcomingSubscription({ status: 'paused', nextBillingDate: '2026-05-15' }, 7, ref)).toBe(false);
    expect(isUpcomingSubscription({ status: 'active', nextBillingDate: '2026-05-09' }, 7, ref)).toBe(false);

    const cancelingHappy = makeSub({ status: 'canceling', satisfaction: 5, usageFrequency: 'daily' });
    const pausedWaste = makeSub({ status: 'paused', satisfaction: 1, usageFrequency: 'rare' });
    expect(isWasteCandidate(cancelingHappy)).toBe(true);
    expect(isWasteCandidate(pausedWaste)).toBe(false);
  });
});

describe('calculations: overdue billing dates', () => {
  const today = new Date(2026, 5, 10); // 2026-06-10 (local)

  it('isOverdueSubscription is true only for active subscriptions past their billing date', () => {
    expect(isOverdueSubscription(makeSub({ nextBillingDate: '2026-06-09' }), today)).toBe(true);
    expect(isOverdueSubscription(makeSub({ nextBillingDate: '2026-06-10' }), today)).toBe(false);
    expect(isOverdueSubscription(makeSub({ nextBillingDate: '2026-07-01' }), today)).toBe(false);
    for (const status of ['trial', 'canceling', 'paused', 'canceled'] as const) {
      expect(isOverdueSubscription(makeSub({ status, nextBillingDate: '2026-01-01' }), today)).toBe(false);
    }
    expect(isOverdueSubscription(makeSub({ nextBillingDate: 'invalid' }), today)).toBe(false);
  });

  it('rollForwardBillingDate advances to the first billing date on or after today', () => {
    expect(rollForwardBillingDate(makeSub({ nextBillingDate: '2026-03-15' }), today)).toBe('2026-06-15');
    expect(rollForwardBillingDate(makeSub({ nextBillingDate: '2026-05-10' }), today)).toBe('2026-06-10');
    expect(
      rollForwardBillingDate(makeSub({ nextBillingDate: '2026-05-01', cycle: 'weekly' }), today)
    ).toBe('2026-06-12');
    expect(
      rollForwardBillingDate(makeSub({ nextBillingDate: '2025-03-01', cycle: 'yearly' }), today)
    ).toBe('2027-03-01');
  });

  it('rollForwardBillingDate keeps a month-end anchor across short months', () => {
    expect(rollForwardBillingDate(makeSub({ nextBillingDate: '2026-01-31' }), today)).toBe('2026-06-30');
    expect(
      rollForwardBillingDate(
        makeSub({ nextBillingDate: '2026-02-28', firstBillingDate: '2026-01-31' }),
        today
      )
    ).toBe('2026-06-30');
  });

  it('rollForwardBillingDate leaves non-overdue or invalid dates unchanged', () => {
    expect(rollForwardBillingDate(makeSub({ nextBillingDate: '2026-07-01' }), today)).toBe('2026-07-01');
    expect(rollForwardBillingDate(makeSub({ nextBillingDate: 'invalid' }), today)).toBe('invalid');
  });
});

describe('calculations: payment method aggregation', () => {
  it('normalizes blank payment methods to 未設定 and trims whitespace', () => {
    expect(normalizePaymentMethod('  楽天カード  ')).toBe('楽天カード');
    expect(normalizePaymentMethod('   ')).toBe(UNSET_PAYMENT_METHOD);
    expect(normalizePaymentMethod(undefined)).toBe(UNSET_PAYMENT_METHOD);
  });

  it('aggregates active subscriptions by payment method in JPY sorted by monthly total desc', () => {
    const subs: Subscription[] = [
      makeSub({ id: '1', paymentMethod: '楽天カード', price: 1000, cycle: 'monthly' }),
      makeSub({ id: '2', paymentMethod: ' 楽天カード ', price: 12000, cycle: 'yearly' }), // 1000/mo, 12000/yr
      makeSub({ id: '3', paymentMethod: '三井住友カード', price: 20, currency: 'USD', cycle: 'monthly' }), // 3200/mo at 160
      makeSub({ id: '4', paymentMethod: '', price: 500, cycle: 'monthly' }),
      makeSub({ id: '5', paymentMethod: '解約済カード', price: 9999, status: 'canceled' }),
      makeSub({ id: '6', paymentMethod: '停止中カード', price: 9999, status: 'paused' }),
    ];

    const summaries = aggregateByPaymentMethod(subs, { JPY: 1, USD: 160, EUR: 170 });
    expect(summaries).toHaveLength(3);
    expect(summaries[0]).toMatchObject({
      paymentMethod: '三井住友カード',
      monthlyTotal: 3200,
      yearlyTotal: 38400,
      count: 1,
    });
    expect(summaries[1]).toMatchObject({
      paymentMethod: '楽天カード',
      monthlyTotal: 2000,
      yearlyTotal: 24000,
      count: 2,
    });
    expect(summaries[2]).toMatchObject({
      paymentMethod: UNSET_PAYMENT_METHOD,
      monthlyTotal: 500,
      yearlyTotal: 6000,
      count: 1,
    });
    expect(summaries.reduce((acc, s) => acc + s.percent, 0)).toBeCloseTo(100, 5);
  });
});

describe('calculations: 12-month cashflow forecast', () => {
  const refDate = new Date(2026, 5, 10); // 2026-06-10 local

  it('projects monthly, yearly, quarterly, weekly, overdue, canceling, and foreign currency billing events', () => {
    const subs: Subscription[] = [
      makeSub({
        id: 'monthly-anchor',
        name: 'Monthly End',
        price: 1000,
        cycle: 'monthly',
        firstBillingDate: '2026-01-31',
        nextBillingDate: '2026-04-30', // overdue -> rolls forward to 2026-06-30
      }),
      makeSub({
        id: 'yearly-usd',
        name: 'Annual Tool',
        price: 100,
        currency: 'USD', // 16,000 JPY
        cycle: 'yearly',
        nextBillingDate: '2026-09-15',
      }),
      makeSub({
        id: 'quarterly-jpy',
        name: 'Quarterly Box',
        price: 3000,
        cycle: 'quarterly',
        nextBillingDate: '2026-07-01',
      }),
      makeSub({
        id: 'canceling-once',
        name: 'Canceling App',
        price: 500,
        cycle: 'monthly',
        status: 'canceling',
        nextBillingDate: '2026-06-20',
      }),
      makeSub({
        id: 'weekly-app',
        name: 'Weekly Plan',
        price: 200,
        cycle: 'weekly',
        nextBillingDate: '2026-06-24', // 6/24 in Jun (1x), Jul has 7/1,8,15,22,29 (5x)
      }),
      makeSub({
        id: 'inactive-canceled',
        name: 'Old App',
        price: 9999,
        status: 'canceled',
        nextBillingDate: '2026-06-15',
      }),
      makeSub({
        id: 'past-trial',
        name: 'Old Trial',
        price: 1000,
        status: 'trial',
        nextBillingDate: '2026-05-01',
      }),
    ];

    const forecast = buildMonthlyCashflowForecast(subs, { JPY: 1, USD: 160, EUR: 170 }, refDate, 12);
    expect(forecast.months).toHaveLength(12);
    expect(forecast.months[0].monthKey).toBe('2026-06');
    expect(forecast.months[11].monthKey).toBe('2027-05');

    // 2026-06: Monthly End (1000 on 6/30) + Canceling App (500 on 6/20) + Weekly Plan (200 on 6/24)
    expect(forecast.months[0].totalJpy).toBe(1700);
    expect(forecast.months[0].hasLumpSum).toBe(false);

    // 2026-07: Monthly End (1000 on 7/31) + Quarterly Box (3000 on 7/1) + Weekly Plan (1000 = 5x200)
    const july = forecast.months[1];
    expect(july.monthKey).toBe('2026-07');
    expect(july.totalJpy).toBe(5000);
    expect(july.hasLumpSum).toBe(true);
    expect(july.events.some((e) => e.subscription.id === 'canceling-once')).toBe(false);
    expect(july.events.some((e) => e.date === '2026-07-31')).toBe(true);

    // 2026-09: Annual Tool (16000) + Monthly End (1000) + Weekly Plan (4x200 = 800 on 9/2,9,16,23,30 -> 5x200 = 1000)
    const sept = forecast.months[3];
    expect(sept.monthKey).toBe('2026-09');
    expect(sept.hasLumpSum).toBe(true);
    expect(sept.totalJpy).toBe(18000);
    expect(forecast.peakMonthKey).toBe('2026-09');
    expect(forecast.maxMonthlyJpy).toBe(18000);

    // 2027-02: month-end anchor clamps 31 -> 28, then 2027-03 restores 31
    expect(
      forecast.months
        .find((m) => m.monthKey === '2027-02')
        ?.events.some((e) => e.date === '2027-02-28')
    ).toBe(true);
    expect(
      forecast.months
        .find((m) => m.monthKey === '2027-03')
        ?.events.some((e) => e.date === '2027-03-31')
    ).toBe(true);

    expect(forecast.totalJpy).toBe(forecast.months.reduce((acc, m) => acc + m.totalJpy, 0));
    expect(forecast.averageMonthlyJpy).toBe(Math.round(forecast.totalJpy / 12));
  });
});

describe('calculations: canceled savings summary', () => {
  it('sums canceled subscriptions in JPY and orders by canceledAt desc, updatedAt desc, yearlyJpy desc', () => {
    const subs: Subscription[] = [
      makeSub({
        id: 'active-1',
        name: 'Active App',
        price: 5000,
        status: 'active',
      }),
      makeSub({
        id: 'c-old',
        name: 'Older Canceled',
        price: 1000,
        status: 'canceled',
        canceledAt: '2026-05-01',
        updatedAt: '2026-05-01T00:00:00.000Z',
      }),
      makeSub({
        id: 'c-new-usd',
        name: 'Newer USD Canceled',
        price: 10,
        currency: 'USD', // 1600/mo, 19200/yr at 160
        status: 'canceled',
        canceledAt: '2026-06-01',
        updatedAt: '2026-06-01T00:00:00.000Z',
      }),
      makeSub({
        id: 'c-nodate',
        name: 'No Date Canceled',
        price: 500,
        status: 'canceled',
        updatedAt: '2026-04-01T00:00:00.000Z',
      }),
    ];

    const summary = summarizeCanceledSavings(subs, { JPY: 1, USD: 160, EUR: 170 });
    expect(summary.count).toBe(3);
    expect(summary.monthlyJpy).toBe(3100);
    expect(summary.yearlyJpy).toBe(37200);
    expect(summary.items.map((i) => i.sub.id)).toEqual(['c-new-usd', 'c-old', 'c-nodate']);
  });
});
