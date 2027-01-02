import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Subscription } from '../../types/subscription';
import { DEFAULT_EXCHANGE_RATES } from '../../utils/constants';
import { Dashboard } from '../Dashboard';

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

describe('Dashboard', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 12, 0, 0)); // 2026-06-10 local
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('aggregates JPY and USD subscriptions in JPY and displays exchange rate notice', () => {
    const subs: Subscription[] = [
      makeSub({ id: 'jpy', name: 'Netflix', price: 1000, currency: 'JPY', cycle: 'monthly' }),
      makeSub({ id: 'usd', name: 'Claude Pro', price: 20, currency: 'USD', cycle: 'monthly' }), // 3,000 JPY
      makeSub({ id: 'canceled', name: 'Old App', price: 5000, status: 'canceled' }),
    ];

    render(<Dashboard subscriptions={subs} onOpenWasteModal={vi.fn()} />);

    const monthlyCard = screen.getByText('月額換算 合計').closest('div')!.parentElement!;
    expect(within(monthlyCard).getByText('¥4,000')).toBeInTheDocument();
    const yearlyCard = screen.getByText('年間総支出 予測').closest('div')!.parentElement!;
    expect(within(yearlyCard).getByText('¥48,000')).toBeInTheDocument();
    expect(within(yearlyCard).getByText('¥4,000')).toBeInTheDocument();
    expect(screen.getByText(/1 USD = ¥150/)).toBeInTheDocument();
  });

  it('shows overdue banner and invokes onRollForwardOverdue on click', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const onRollForwardOverdue = vi.fn();

    const subs: Subscription[] = [
      makeSub({ id: 'old', name: '期限切れサービス', nextBillingDate: '2020-01-01', status: 'active' }),
      makeSub({ id: 'paused', name: '停止中サービス', nextBillingDate: '2020-01-01', status: 'paused' }),
    ];

    render(
      <Dashboard
        subscriptions={subs}
        onOpenWasteModal={vi.fn()}
        onRollForwardOverdue={onRollForwardOverdue}
      />
    );

    expect(screen.getByText(/請求日を過ぎたままのサブスクが 1 件あります/)).toBeInTheDocument();
    expect(screen.getByText('期限切れサービス')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '次回請求日へ一括更新' }));
    expect(onRollForwardOverdue).toHaveBeenCalledTimes(1);
  });

  it('displays 本日更新！ consistently in the KPI card when daysLeft is 0', () => {
    const subs: Subscription[] = [
      makeSub({ id: 'today', name: 'Today App', nextBillingDate: '2026-06-10', status: 'active' }),
    ];

    render(<Dashboard subscriptions={subs} onOpenWasteModal={vi.fn()} />);

    expect(screen.getByText(/最速: Today App \(本日更新！\)/)).toBeInTheDocument();
    expect(screen.queryByText(/あと0日/)).not.toBeInTheDocument();
  });

  it('applies custom exchange rates and lets users edit or reset them', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const onUpdateExchangeRates = vi.fn();
    const subs: Subscription[] = [
      makeSub({ id: 'usd', name: 'Claude Pro', price: 20, currency: 'USD', cycle: 'monthly' }),
    ];

    render(
      <Dashboard
        subscriptions={subs}
        exchangeRates={{ JPY: 1, USD: 160, EUR: 170 }}
        onUpdateExchangeRates={onUpdateExchangeRates}
        onOpenWasteModal={vi.fn()}
      />
    );

    const monthlyCard = screen.getByText('月額換算 合計').closest('div')!.parentElement!;
    expect(within(monthlyCard).getByText('¥3,200')).toBeInTheDocument();
    expect(screen.getByText(/1 USD = ¥160 \/ 1 EUR = ¥170/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'レート編集' }));
    const usdInput = screen.getByLabelText('USD円換算レート');
    await user.clear(usdInput);
    await user.type(usdInput, '155');
    await user.click(screen.getByRole('button', { name: '保存' }));
    expect(onUpdateExchangeRates).toHaveBeenCalledWith({ JPY: 1, USD: 155, EUR: 170 });

    await user.click(screen.getByRole('button', { name: 'レート編集' }));
    await user.click(screen.getByRole('button', { name: '初期値に戻す' }));
    expect(onUpdateExchangeRates).toHaveBeenCalledWith({ ...DEFAULT_EXCHANGE_RATES });
  });

  it('displays payment method breakdown and notifies selection on click', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const onSelectPaymentMethod = vi.fn();
    const subs: Subscription[] = [
      makeSub({ id: '1', name: 'A', paymentMethod: '楽天カード', price: 1000, cycle: 'monthly' }),
      makeSub({ id: '2', name: 'B', paymentMethod: '楽天カード', price: 2000, cycle: 'monthly' }),
      makeSub({ id: '3', name: 'C', paymentMethod: '三井住友カード', price: 1500, cycle: 'monthly' }),
    ];

    render(
      <Dashboard
        subscriptions={subs}
        selectedPaymentMethod="楽天カード"
        onSelectPaymentMethod={onSelectPaymentMethod}
        onOpenWasteModal={vi.fn()}
      />
    );

    expect(screen.getByText('決済方法別支出割合')).toBeInTheDocument();
    const rakutenBtn = screen.getByRole('button', { name: /楽天カード/ });
    expect(rakutenBtn).toHaveAttribute('aria-pressed', 'true');
    expect(within(rakutenBtn).getByText('¥3,000/月')).toBeInTheDocument();
    expect(within(rakutenBtn).getByText('年額 ¥36,000')).toBeInTheDocument();
    expect(within(rakutenBtn).getByText('2件 (67%)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /三井住友カード/ }));
    expect(onSelectPaymentMethod).toHaveBeenCalledWith('三井住友カード');

    await user.click(screen.getByRole('button', { name: '絞り込み解除' }));
    expect(onSelectPaymentMethod).toHaveBeenCalledWith('all');
  });

  it('displays category breakdown as filter buttons and notifies selection and clear', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    const onSelectCategory = vi.fn();
    const subs: Subscription[] = [
      makeSub({ id: '1', name: 'Netflix', category: 'video', price: 1500, cycle: 'monthly' }),
      makeSub({ id: '2', name: 'Spotify', category: 'music', price: 1000, cycle: 'monthly' }),
    ];

    render(
      <Dashboard
        subscriptions={subs}
        selectedCategory="video"
        onSelectCategory={onSelectCategory}
        onOpenWasteModal={vi.fn()}
      />
    );

    const videoBtn = screen.getByRole('button', { name: /動画・配信/ });
    expect(videoBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: /音楽・ポッドキャスト/ }));
    expect(onSelectCategory).toHaveBeenCalledWith('music');

    await user.click(screen.getByRole('button', { name: '絞り込み解除' }));
    expect(onSelectCategory).toHaveBeenCalledWith('all');
  });

  it('renders 12-month cashflow forecast and toggles month breakdown on click', async () => {
    vi.useRealTimers();
    vi.setSystemTime(new Date(2026, 5, 10, 12, 0, 0));
    const user = userEvent.setup();
    const subs: Subscription[] = [
      makeSub({ id: 'm1', name: 'Monthly App', price: 1000, cycle: 'monthly', nextBillingDate: '2026-06-15' }),
      makeSub({ id: 'y1', name: 'Yearly Suite', price: 12000, cycle: 'yearly', nextBillingDate: '2026-09-20' }),
    ];

    render(<Dashboard subscriptions={subs} onOpenWasteModal={vi.fn()} />);

    expect(screen.getByText('今後12ヶ月の支払い予定')).toBeInTheDocument();
    expect(screen.getByText(/最大:/)).toBeInTheDocument();

    const septBtn = screen.getByRole('button', { name: /2026年9月 ¥13,000 \(2件\)/ });
    await user.click(septBtn);

    expect(septBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('2026年9月の引き落とし予定 (2件 / 合計 ¥13,000)')).toBeInTheDocument();
    expect(screen.getByText('Yearly Suite')).toBeInTheDocument();
    expect(screen.getByText('年払い')).toBeInTheDocument();

    await user.click(septBtn);
    expect(septBtn).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByText(/2026年9月の引き落とし予定/)).not.toBeInTheDocument();
  });

  it('shows cumulative canceled savings inside the waste potential card', () => {
    const subs: Subscription[] = [
      makeSub({ id: 'active-1', price: 1000, status: 'active' }),
      makeSub({ id: 'c-1', name: 'Old App 1', price: 1000, status: 'canceled', canceledAt: '2026-06-01' }),
      makeSub({ id: 'c-2', name: 'Old App 2', price: 2000, status: 'canceled', canceledAt: '2026-06-05' }),
    ];

    render(<Dashboard subscriptions={subs} onOpenWasteModal={vi.fn()} />);

    expect(screen.getByText('解約累計: 2件（年¥36,000削減済）')).toBeInTheDocument();
  });
});
