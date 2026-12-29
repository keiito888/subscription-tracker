import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import * as calendarUtils from '../../utils/calendar';
import type { Subscription } from '../../types/subscription';
import { CalendarModal } from '../CalendarModal';

function stubNotificationPermission(permission: NotificationPermission) {
  const mockNotification = Object.assign(vi.fn(), {
    permission,
    requestPermission: vi.fn().mockResolvedValue(permission),
  });
  Object.defineProperty(window, 'Notification', {
    value: mockNotification,
    configurable: true,
    writable: true,
  });
  return mockNotification;
}

describe('CalendarModal', () => {
  const originalNotification = (window as unknown as { Notification?: unknown }).Notification;

  afterEach(() => {
    if (originalNotification === undefined) {
      delete (window as unknown as { Notification?: unknown }).Notification;
    } else {
      Object.defineProperty(window, 'Notification', {
        value: originalNotification,
        configurable: true,
        writable: true,
      });
    }
    vi.restoreAllMocks();
  });

  it('syncs Notification.permission when reopened and explains denied state', () => {
    stubNotificationPermission('default');
    const { rerender } = render(
      <CalendarModal isOpen={true} onClose={vi.fn()} subscriptions={[]} />
    );

    expect(screen.getByRole('button', { name: '通知を許可する' })).toBeInTheDocument();

    rerender(<CalendarModal isOpen={false} onClose={vi.fn()} subscriptions={[]} />);
    stubNotificationPermission('denied');
    rerender(<CalendarModal isOpen={true} onClose={vi.fn()} subscriptions={[]} />);

    expect(screen.queryByRole('button', { name: '通知を許可する' })).not.toBeInTheDocument();
    expect(screen.getByText('ブロック中')).toBeInTheDocument();
    expect(screen.getByText(/サイト設定から通知を許可してください/)).toBeInTheDocument();
  });

  it('shows unsupported message when Notification API is unavailable', () => {
    delete (window as unknown as { Notification?: unknown }).Notification;

    render(<CalendarModal isOpen={true} onClose={vi.fn()} subscriptions={[]} />);

    expect(screen.queryByRole('button', { name: '通知を許可する' })).not.toBeInTheDocument();
    expect(screen.getByText('非対応')).toBeInTheDocument();
    expect(screen.getByText(/デスクトップ通知を利用できません/)).toBeInTheDocument();
  });

  it('passes includeRecurrence option when exporting .ics file', async () => {
    const user = userEvent.setup();
    const downloadSpy = vi.spyOn(calendarUtils, 'downloadIcsFile').mockImplementation(() => {});
    const subs: Subscription[] = [
      {
        id: 'cal-1',
        name: 'Netflix',
        price: 1490,
        currency: 'JPY',
        cycle: 'monthly',
        category: 'video',
        status: 'active',
        nextBillingDate: '2026-07-01',
        paymentMethod: 'Card',
        usageFrequency: 'daily',
        satisfaction: 5,
        notifyDaysBefore: 3,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    render(<CalendarModal isOpen={true} onClose={vi.fn()} subscriptions={subs} />);

    await user.click(screen.getByLabelText(/繰り返し予定にする（RRULE）/));
    await user.click(screen.getByRole('button', { name: /\.ics ファイルをダウンロード/ }));

    expect(downloadSpy).toHaveBeenCalledWith(subs, 'subscriptions.ics', {
      includeRecurrence: true,
    });
  });
});
