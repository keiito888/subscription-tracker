import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import confetti from 'canvas-confetti';
import type { Subscription } from '../../types/subscription';
import { WasteCleanerModal } from '../WasteCleanerModal';

vi.mock('canvas-confetti', () => ({
  default: vi.fn(),
}));

function makeWasteSub(overrides: Partial<Subscription> = {}): Subscription {
  return {
    id: 'waste-1',
    name: 'Unused Gym',
    price: 3000,
    currency: 'JPY',
    cycle: 'monthly',
    category: 'fitness',
    status: 'active',
    nextBillingDate: '2027-01-15',
    paymentMethod: 'Card',
    usageFrequency: 'rare',
    satisfaction: 1,
    notifyDaysBefore: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('WasteCleanerModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calls confetti with disableForReducedMotion and tracks saved amount only while canceled', async () => {
    const user = userEvent.setup();
    const wasteSub = makeWasteSub();
    const onUpdate = vi.fn();

    const { rerender } = render(
      <WasteCleanerModal
        isOpen={true}
        onClose={vi.fn()}
        subscriptions={[wasteSub]}
        onUpdateSubscription={onUpdate}
      />
    );

    await user.click(screen.getByRole('button', { name: '解約完了！' }));

    expect(confetti).toHaveBeenCalledWith(
      expect.objectContaining({ disableForReducedMotion: true })
    );
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'waste-1',
        status: 'canceled',
        canceledAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      })
    );

    rerender(
      <WasteCleanerModal
        isOpen={true}
        onClose={vi.fn()}
        subscriptions={[{ ...wasteSub, status: 'canceled' }]}
        onUpdateSubscription={onUpdate}
      />
    );
    expect(screen.getByText(/\+¥36,000 \/年/)).toBeInTheDocument();

    // Reactivated externally -> should no longer count toward saved annual total
    rerender(
      <WasteCleanerModal
        isOpen={true}
        onClose={vi.fn()}
        subscriptions={[{ ...wasteSub, status: 'active' }]}
        onUpdateSubscription={onUpdate}
      />
    );
    expect(screen.queryByText(/今回の整理で年間削減達成/)).not.toBeInTheDocument();
  });

  it('resets session canceled IDs when closed and reopened', async () => {
    const user = userEvent.setup();
    const wasteSub = makeWasteSub();
    const onClose = vi.fn();

    const { rerender } = render(
      <WasteCleanerModal
        isOpen={true}
        onClose={onClose}
        subscriptions={[wasteSub]}
        onUpdateSubscription={vi.fn()}
      />
    );

    await user.click(screen.getByRole('button', { name: '解約完了！' }));
    rerender(
      <WasteCleanerModal
        isOpen={true}
        onClose={onClose}
        subscriptions={[{ ...wasteSub, status: 'canceled' }]}
        onUpdateSubscription={vi.fn()}
      />
    );
    expect(screen.getByText(/今回の整理で年間削減達成/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '完了' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/今回の整理で年間削減達成/)).not.toBeInTheDocument();
  });

  it('persists cumulative canceled savings summary across modal reopen', () => {
    const canceledSubs: Subscription[] = [
      makeWasteSub({
        id: 'c1',
        name: 'Old Gym',
        price: 3000,
        status: 'canceled',
        canceledAt: '2026-12-20',
      }),
      makeWasteSub({
        id: 'c2',
        name: 'Old Cloud',
        price: 10,
        currency: 'USD',
        cycle: 'monthly',
        status: 'canceled',
        canceledAt: '2026-12-25',
      }),
    ];

    render(
      <WasteCleanerModal
        isOpen={true}
        onClose={vi.fn()}
        subscriptions={canceledSubs}
        exchangeRates={{ JPY: 1, USD: 160, EUR: 170 }}
        onUpdateSubscription={vi.fn()}
      />
    );

    expect(screen.getByText('これまでの解約累計（2件）')).toBeInTheDocument();
    expect(screen.getByText('年間 ¥55,200 削減中')).toBeInTheDocument();
    expect(screen.getByText('Old Cloud')).toBeInTheDocument();
    expect(screen.getByText('解約日: 2026-12-25')).toBeInTheDocument();
    expect(screen.getByText('Old Gym')).toBeInTheDocument();
    expect(screen.getByText('解約日: 2026-12-20')).toBeInTheDocument();
  });
});
