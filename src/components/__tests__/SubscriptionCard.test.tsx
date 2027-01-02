import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Subscription } from '../../types/subscription';
import { SubscriptionCard } from '../SubscriptionCard';

function makeSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-card-1',
    name: 'Sample App',
    price: 1000,
    currency: 'JPY',
    cycle: 'monthly',
    category: 'software',
    status: 'active',
    nextBillingDate: '2026-06-01',
    paymentMethod: '楽天カード',
    cancelUrl: 'https://example.com/cancel',
    usageFrequency: 'daily',
    satisfaction: 5,
    notifyDaysBefore: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('SubscriptionCard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 12, 0, 0)); // 2026-06-10 local
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows overdue countdown, advance button, and calendar link for active subscriptions', () => {
    render(
      <SubscriptionCard
        subscription={makeSub({ status: 'active', nextBillingDate: '2026-06-01' })}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.getByText('9日超過')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sample Appの次回請求日を1周期先へ繰り延べる' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sample AppをGoogleカレンダーに追加' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '解約ページ' })).toBeInTheDocument();
  });

  it('hides billing countdown, advance button, and calendar link for canceled and paused cards', () => {
    const { rerender } = render(
      <SubscriptionCard
        subscription={makeSub({ status: 'canceled', nextBillingDate: '2026-06-01' })}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.queryByText(/日超過/)).not.toBeInTheDocument();
    expect(screen.getByText('最終記録日:')).toBeInTheDocument();
    expect(screen.getByText('解約済（課金なし）')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /繰り延べる/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Googleカレンダー/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '解約ページ' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sample Appを編集' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sample Appを削除' })).toBeInTheDocument();

    rerender(
      <SubscriptionCard
        subscription={makeSub({ status: 'paused', nextBillingDate: '2026-06-01' })}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.queryByText(/日超過/)).not.toBeInTheDocument();
    expect(screen.getByText('停止前の請求日:')).toBeInTheDocument();
    expect(screen.getByText('一時停止中（課金停止）')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /繰り延べる/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Googleカレンダー/ })).not.toBeInTheDocument();
  });

  it('shows canceledAt date label when present on canceled cards', () => {
    render(
      <SubscriptionCard
        subscription={makeSub({
          status: 'canceled',
          nextBillingDate: '2026-06-01',
          canceledAt: '2026-06-08',
        })}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.getByText('解約日:')).toBeInTheDocument();
    expect(screen.getByText('2026-06-08')).toBeInTheDocument();
    expect(screen.queryByText('最終記録日:')).not.toBeInTheDocument();
  });

  it('shows JPY equivalent estimate for foreign currency cards following custom rates', () => {
    render(
      <SubscriptionCard
        subscription={makeSub({
          currency: 'USD',
          price: 20,
          cycle: 'monthly',
          nextBillingDate: '2026-06-20',
        })}
        exchangeRates={{ JPY: 1, USD: 160, EUR: 170 }}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
      />
    );

    expect(screen.getByText('$20')).toBeInTheDocument();
    expect(screen.getByText('約¥3,200 / 月')).toBeInTheDocument();
  });
});
