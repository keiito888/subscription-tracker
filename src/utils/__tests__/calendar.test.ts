import { describe, it, expect, vi, afterEach } from 'vitest';
import type { Subscription } from '../../types/subscription';
import {
  getExportableCalendarSubscriptions,
  escapeIcsText,
  foldIcsLine,
  generateGoogleCalendarUrl,
  generateIcsContent,
  getBrowserNotificationPermission,
  showBrowserNotification,
  hasNotifiedToday,
  markNotifiedToday,
  LAST_NOTIFICATION_DATE_KEY,
} from '../calendar';

function makeSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-cal-1',
    name: 'Netflix',
    price: 1490,
    currency: 'JPY',
    cycle: 'monthly',
    category: 'video',
    status: 'active',
    nextBillingDate: '2026-01-31',
    paymentMethod: '楽天カード',
    cancelUrl: 'https://www.netflix.com/youraccount',
    cancelProcedureNote: 'Webから解約; 毎月締切あり, 注意',
    usageFrequency: 'weekly',
    satisfaction: 4,
    notifyDaysBefore: 5,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('calendar: RFC 5545 helpers', () => {
  it('escapes backslashes, semicolons, commas, and newlines', () => {
    expect(escapeIcsText('A\\B; C, D\r\nE\nF')).toBe('A\\\\B\\; C\\, D\\nE\\nF');
  });

  it('folds lines to at most 75 UTF-8 octets without corrupting multi-byte Japanese characters', () => {
    const shortLine = 'SUMMARY:Short';
    expect(foldIcsLine(shortLine)).toBe(shortLine);

    const longJapanese = `DESCRIPTION:${'サブスク更新通知テスト'.repeat(10)}`;
    const folded = foldIcsLine(longJapanese, 75);
    const encoder = new TextEncoder();
    const physicalLines = folded.split('\r\n');

    expect(physicalLines.length).toBeGreaterThan(1);
    for (const line of physicalLines) {
      expect(encoder.encode(line).length).toBeLessThanOrEqual(75);
      expect(line).not.toContain('\uFFFD');
    }

    // Unfolding should restore the exact original string
    const unfolded = folded.replace(/\r\n /g, '');
    expect(unfolded).toBe(longJapanese);
  });

  it('filters out canceled and paused subscriptions for export', () => {
    const subs = [
      makeSub({ id: '1', status: 'active' }),
      makeSub({ id: '2', status: 'trial' }),
      makeSub({ id: '3', status: 'canceling' }),
      makeSub({ id: '4', status: 'paused' }),
      makeSub({ id: '5', status: 'canceled' }),
    ];
    expect(getExportableCalendarSubscriptions(subs).map((s) => s.id)).toEqual(['1', '2', '3']);
  });
});

describe('calendar: Google Calendar URL & .ics generation', () => {
  it('generates Google Calendar URL with exclusive next-day end date and sanitizes unsafe URLs', () => {
    const sub = makeSub({ nextBillingDate: '2026-01-31', cancelUrl: 'javascript:alert(1)' });
    const url = generateGoogleCalendarUrl(sub);

    expect(url).toContain('dates=20260131/20260201');
    expect(decodeURIComponent(url)).not.toContain('javascript:');
  });

  it('generates RFC 5545 compliant .ics content with exclusive DTEND and per-subscription VALARM trigger', () => {
    const subs = [
      makeSub({ id: 'a', nextBillingDate: '2026-01-31', notifyDaysBefore: 7 }),
      makeSub({
        id: 'b',
        name: 'Free Trial',
        nextBillingDate: '2026-03-10',
        notifyDaysBefore: 0,
        cancelUrl: 'javascript:evil()',
      }),
      makeSub({ id: 'c', status: 'paused', nextBillingDate: '2026-03-15' }),
    ];

    const ics = generateIcsContent(subs);
    const unfolded = ics.replace(/\r\n /g, '');

    expect(unfolded).toContain('BEGIN:VCALENDAR');
    expect(unfolded).toContain('END:VCALENDAR');
    expect(unfolded).toContain('DTSTART;VALUE=DATE:20260131');
    expect(unfolded).toContain('DTEND;VALUE=DATE:20260201');
    expect(unfolded).toContain('TRIGGER:-P7D');
    expect(unfolded).toContain('TRIGGER:PT0S');
    expect(unfolded).toContain('Webから解約\\; 毎月締切あり\\, 注意');
    expect(unfolded).not.toContain('javascript:');
    expect(unfolded).not.toContain('UID:c-');
    expect(unfolded).not.toContain('RRULE:');
  });

  it('outputs RRULE only for active subscriptions when includeRecurrence is true', () => {
    const subs = [
      makeSub({ id: 'm', status: 'active', cycle: 'monthly' }),
      makeSub({ id: 'y', status: 'active', cycle: 'yearly' }),
      makeSub({ id: 'q', status: 'active', cycle: 'quarterly' }),
      makeSub({ id: 'w', status: 'active', cycle: 'weekly' }),
      makeSub({ id: 't', status: 'trial', cycle: 'monthly' }),
      makeSub({ id: 'c', status: 'canceling', cycle: 'monthly' }),
    ];

    const ics = generateIcsContent(subs, { includeRecurrence: true }).replace(/\r\n /g, '');
    expect(ics).toContain('RRULE:FREQ=MONTHLY\r\n');
    expect(ics).toContain('RRULE:FREQ=YEARLY\r\n');
    expect(ics).toContain('RRULE:FREQ=MONTHLY;INTERVAL=3\r\n');
    expect(ics).toContain('RRULE:FREQ=WEEKLY\r\n');
    expect(ics.match(/RRULE:/g)).toHaveLength(4);
  });
});

describe('calendar: browser notification helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('returns unsupported and false without throwing when Notification API is absent', () => {
    const original = (window as unknown as { Notification?: unknown }).Notification;
    delete (window as unknown as { Notification?: unknown }).Notification;

    expect(getBrowserNotificationPermission()).toBe('unsupported');
    expect(showBrowserNotification('test')).toBe(false);

    if (original !== undefined) {
      Object.defineProperty(window, 'Notification', { value: original, configurable: true });
    }
  });

  it('catches constructor errors from new Notification and returns false', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    class ThrowingNotification {
      static permission: NotificationPermission = 'granted';
      constructor() {
        throw new TypeError('Illegal constructor');
      }
    }
    vi.stubGlobal('Notification', ThrowingNotification);

    expect(getBrowserNotificationPermission()).toBe('granted');
    expect(showBrowserNotification('test')).toBe(false);
    expect(errorSpy).toHaveBeenCalled();
  });

  it('tracks notification date to prevent duplicate same-day alerts', () => {
    expect(hasNotifiedToday('2026-06-10')).toBe(false);
    markNotifiedToday('2026-06-10');
    expect(localStorage.getItem(LAST_NOTIFICATION_DATE_KEY)).toBe('2026-06-10');
    expect(hasNotifiedToday('2026-06-10')).toBe(true);
    expect(hasNotifiedToday('2026-06-11')).toBe(false);
  });
});
