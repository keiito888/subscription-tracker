import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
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
});
