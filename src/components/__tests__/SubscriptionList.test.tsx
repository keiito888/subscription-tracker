import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Subscription } from '../../types/subscription';
import { SubscriptionList } from '../SubscriptionList';

function makeSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'sub-1',
    name: 'Test Service',
    price: 1000,
    currency: 'JPY',
    cycle: 'monthly',
    category: 'software',
    status: 'active',
    nextBillingDate: '2026-06-20',
    paymentMethod: '楽天カード',
    usageFrequency: 'daily',
    satisfaction: 5,
    notifyDaysBefore: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('SubscriptionList', () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 5, 10, 12, 0, 0));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('filters by search query (name, payment method, memo) and category', async () => {
    const user = userEvent.setup();
    const subs: Subscription[] = [
      makeSub({ id: '1', name: 'Netflix', category: 'video', paymentMethod: '楽天カード', memo: '家族視聴' }),
      makeSub({ id: '2', name: 'Spotify', category: 'music', paymentMethod: '三井住友カード', memo: '通勤用' }),
      makeSub({ id: '3', name: 'ChatGPT Plus', category: 'software', paymentMethod: 'Visa', memo: '仕事用' }),
    ];

    render(
      <SubscriptionList
        subscriptions={subs}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAddNew={vi.fn()}
      />
    );

    const searchInput = screen.getByLabelText('サブスク名、決済方法、メモで検索');
    await user.type(searchInput, '家族視聴');
    expect(screen.getByText('Netflix')).toBeInTheDocument();
    expect(screen.queryByText('Spotify')).not.toBeInTheDocument();

    await user.clear(searchInput);
    await user.type(searchInput, '三井住友');
    expect(screen.getByText('Spotify')).toBeInTheDocument();
    expect(screen.queryByText('Netflix')).not.toBeInTheDocument();

    await user.clear(searchInput);
    await user.selectOptions(screen.getByLabelText('カテゴリで絞り込み'), 'software');
    expect(screen.getByText('ChatGPT Plus')).toBeInTheDocument();
    expect(screen.queryByText('Netflix')).not.toBeInTheDocument();
  });

  it('sorts subscriptions by JPY-equivalent price descending', async () => {
    const user = userEvent.setup();
    const subs: Subscription[] = [
      makeSub({ id: '1', name: 'Cheap JPY', price: 500, currency: 'JPY' }),
      makeSub({ id: '2', name: 'USD Plan', price: 20, currency: 'USD' }), // 3,000 JPY
      makeSub({ id: '3', name: 'Mid JPY', price: 1500, currency: 'JPY' }),
    ];

    render(
      <SubscriptionList
        subscriptions={subs}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAddNew={vi.fn()}
      />
    );

    await user.selectOptions(screen.getByLabelText('並び順'), 'price_desc');
    const headings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(headings).toEqual(['USD Plan', 'Mid JPY', 'Cheap JPY']);
  });

  it('places canceled and paused subscriptions after active ones in date sorts and filters by tab', async () => {
    const user = userEvent.setup();
    const subs: Subscription[] = [
      makeSub({ id: 'c', name: 'Old Canceled', status: 'canceled', nextBillingDate: '2025-01-01' }),
      makeSub({ id: 'a1', name: 'Active Soon', status: 'active', nextBillingDate: '2026-06-12' }),
      makeSub({ id: 'p', name: 'Paused App', status: 'paused', nextBillingDate: '2025-03-01' }),
      makeSub({ id: 'a2', name: 'Active Later', status: 'trial', nextBillingDate: '2026-06-25' }),
    ];

    render(
      <SubscriptionList
        subscriptions={subs}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAddNew={vi.fn()}
      />
    );

    const ascHeadings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(ascHeadings).toEqual(['Active Soon', 'Active Later', 'Old Canceled', 'Paused App']);

    await user.selectOptions(screen.getByLabelText('並び順'), 'date_desc');
    const descHeadings = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(descHeadings).toEqual(['Active Later', 'Active Soon', 'Paused App', 'Old Canceled']);

    await user.click(screen.getByRole('button', { name: '課金中 (2)' }));
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
      'Active Later',
      'Active Soon',
    ]);

    await user.click(screen.getByRole('button', { name: '解約済・停止中 (2)' }));
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual([
      'Paused App',
      'Old Canceled',
    ]);
  });

  it('filters subscriptions by payment method select', async () => {
    const user = userEvent.setup();
    const subs: Subscription[] = [
      makeSub({ id: '1', name: 'Netflix', paymentMethod: '楽天カード' }),
      makeSub({ id: '2', name: 'Spotify', paymentMethod: '三井住友カード' }),
      makeSub({ id: '3', name: 'Other', paymentMethod: '   ' }),
    ];

    render(
      <SubscriptionList
        subscriptions={subs}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onUpdate={vi.fn()}
        onAddNew={vi.fn()}
      />
    );

    const paymentSelect = screen.getByLabelText('決済方法で絞り込み');
    await user.selectOptions(paymentSelect, '楽天カード');
    expect(screen.getByText('Netflix')).toBeInTheDocument();
    expect(screen.queryByText('Spotify')).not.toBeInTheDocument();

    await user.selectOptions(paymentSelect, '未設定');
    expect(screen.getByText('Other')).toBeInTheDocument();
    expect(screen.queryByText('Netflix')).not.toBeInTheDocument();
  });
});
