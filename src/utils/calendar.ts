import type { Subscription } from '../types/subscription';
import { addDaysToDateStr, formatCurrency } from './calculations';
import { getSafeHttpUrl } from './storage';

/**
 * カレンダー出力対象のサブスクを抽出 (解約済・一時停止を除外)
 */
export function getExportableCalendarSubscriptions(subscriptions: Subscription[]): Subscription[] {
  return subscriptions.filter(
    (s) => s.status !== 'canceled' && s.status !== 'paused' && Boolean(s.nextBillingDate)
  );
}

/**
 * RFC 5545 準拠のテキストエスケープ
 */
export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * RFC 5545 準拠の 75 オクテット行折り返し (UTF-8 コードポイント境界を維持)
 */
export function foldIcsLine(line: string, maxOctets = 75): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= maxOctets) {
    return line;
  }

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = encoder.encode(ch).length;
    const limit = chunks.length === 0 ? maxOctets : maxOctets - 1; // 継続行は先頭スペース1バイト分
    if (currentBytes + chBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ch;
      currentBytes = chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.join('\r\n ');
}

/**
 * Google カレンダーに追加するためのリンクURLを生成
 */
export function generateGoogleCalendarUrl(sub: Subscription): string {
  const title = encodeURIComponent(`【サブスク更新】${sub.name} (${formatCurrency(sub.price, sub.currency)})`);

  // 終日イベントは終了日に翌日 (exclusive) を指定
  const startFormatted = sub.nextBillingDate.replace(/-/g, '');
  const endFormatted = addDaysToDateStr(sub.nextBillingDate, 1).replace(/-/g, '');
  const dates = `${startFormatted}/${endFormatted}`;

  const safeCancelUrl = getSafeHttpUrl(sub.cancelUrl);
  const details = encodeURIComponent(
    `サービス名: ${sub.name}\n金額: ${formatCurrency(sub.price, sub.currency)} / 周期: ${sub.cycle}\n決済方法: ${sub.paymentMethod}\n${
      safeCancelUrl ? `解約リンク: ${safeCancelUrl}\n` : ''
    }${sub.cancelProcedureNote ? `解約手順・注意点: ${sub.cancelProcedureNote}\n` : ''}`
  );

  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${title}&dates=${dates}&details=${details}&trp=false`;
}

/**
 * iCalendar (.ics) ファイルのテキスト生成 (iPhone, Mac, Outlook対応 / RFC 5545準拠)
 */
export function generateIcsContent(subscriptions: Subscription[]): string {
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//SubTrack//Subscription Tracker//JA',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  const exportable = getExportableCalendarSubscriptions(subscriptions);
  const dtstamp = `${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`;

  for (const sub of exportable) {
    const startFormatted = sub.nextBillingDate.replace(/-/g, '');
    const endFormatted = addDaysToDateStr(sub.nextBillingDate, 1).replace(/-/g, '');
    const uid = `${sub.id}-${startFormatted}@subtrack.local`;
    const summary = escapeIcsText(
      `【サブスク更新】${sub.name} (${formatCurrency(sub.price, sub.currency)})`
    );

    const safeCancelUrl = getSafeHttpUrl(sub.cancelUrl);
    const descParts = [
      `サービス: ${sub.name}`,
      `金額: ${formatCurrency(sub.price, sub.currency)}`,
      `決済: ${sub.paymentMethod}`,
    ];
    if (safeCancelUrl) {
      descParts.push(`解約URL: ${safeCancelUrl}`);
    }
    if (sub.cancelProcedureNote) {
      descParts.push(`解約手順: ${sub.cancelProcedureNote}`);
    }
    const description = escapeIcsText(descParts.join('\n'));
    const notifyDays = Math.max(0, Math.floor(sub.notifyDaysBefore ?? 3));
    const trigger = notifyDays === 0 ? 'PT0S' : `-P${notifyDays}D`;

    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${dtstamp}`,
      `DTSTART;VALUE=DATE:${startFormatted}`,
      `DTEND;VALUE=DATE:${endFormatted}`,
      `SUMMARY:${summary}`,
      `DESCRIPTION:${description}`,
      'STATUS:CONFIRMED',
      'BEGIN:VALARM',
      `TRIGGER:${trigger}`,
      'ACTION:DISPLAY',
      `DESCRIPTION:${escapeIcsText(`サブスク更新通知: ${sub.name}`)}`,
      'END:VALARM',
      'END:VEVENT'
    );
  }

  lines.push('END:VCALENDAR');
  return lines.map((line) => foldIcsLine(line)).join('\r\n');
}

/**
 * .ics ファイルをダウンロード
 */
export function downloadIcsFile(subscriptions: Subscription[], filename = 'subscriptions.ics'): void {
  const content = generateIcsContent(subscriptions);
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * ブラウザ通知リクエスト
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (!('Notification' in window)) {
    return false;
  }
  if (Notification.permission === 'granted') {
    return true;
  }
  const result = await Notification.requestPermission();
  return result === 'granted';
}
