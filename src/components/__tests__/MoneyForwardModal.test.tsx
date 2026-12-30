import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Subscription } from '../../types/subscription';
import { MoneyForwardModal } from '../MoneyForwardModal';

describe('MoneyForwardModal', () => {
  it('detects Apple Services from sample CSV and populates cancelUrl and software category on import', async () => {
    const user = userEvent.setup();
    const onImport = vi.fn<(subs: Subscription[]) => void>();
    const onClose = vi.fn();

    render(
      <MoneyForwardModal
        isOpen={true}
        onClose={onClose}
        onImport={onImport}
        existingNames={[]}
      />
    );

    await user.click(screen.getByRole('button', { name: 'サンプルCSVで試す' }));

    expect(screen.getByText('Apple Services (iCloud / Apple One)')).toBeInTheDocument();
    expect(screen.getByText('チョコザップ 会費')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /一括追加/ }));

    expect(onImport).toHaveBeenCalledTimes(1);
    const imported = onImport.mock.calls[0][0];
    const apple = imported.find((s) => s.name === 'Apple Services (iCloud / Apple One)');
    expect(apple).toBeDefined();
    expect(apple?.category).toBe('software');
    expect(apple?.cancelUrl).toBe('https://support.apple.com/ja-jp/HT202039');

    const choco = imported.find((s) => s.name === 'チョコザップ 会費');
    expect(choco).toBeDefined();
    expect(choco?.category).toBe('fitness');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('previews diffs for existing subscriptions, disables unchanged ones, and passes updated subs on confirm', async () => {
    const user = userEvent.setup();
    const onImport = vi.fn<(newSubs: Subscription[], updatedSubs?: Subscription[]) => void>();
    const onClose = vi.fn();

    const existing: Subscription[] = [
      {
        id: 'nf-1',
        name: 'Netflix',
        price: 1200,
        currency: 'JPY',
        cycle: 'monthly',
        category: 'video',
        status: 'active',
        nextBillingDate: '2026-01-15',
        paymentMethod: '旧カード',
        usageFrequency: 'daily',
        satisfaction: 5,
        memo: '保持されるメモ',
        notifyDaysBefore: 3,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'sp-1',
        name: 'Spotify Premium',
        price: 980,
        currency: 'JPY',
        cycle: 'monthly',
        category: 'music',
        status: 'active',
        nextBillingDate: '2099-01-05',
        paymentMethod: '三井住友カード',
        usageFrequency: 'weekly',
        satisfaction: 4,
        notifyDaysBefore: 3,
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ];

    render(
      <MoneyForwardModal
        isOpen={true}
        onClose={onClose}
        onImport={onImport}
        existingSubscriptions={existing}
      />
    );

    await user.click(screen.getByRole('button', { name: 'サンプルCSVで試す' }));

    expect(screen.getByText('更新対象')).toBeInTheDocument();
    expect(screen.getByText('金額: ¥1,200 → ¥1,490')).toBeInTheDocument();
    expect(screen.getByText('登録済（変更なし）')).toBeInTheDocument();

    const spotifyCheckbox = screen.getByLabelText(/Spotify Premium/).closest('label')?.querySelector('input[type="checkbox"]');
    expect(spotifyCheckbox).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /新規 3 件追加・1 件を差分更新/ }));

    expect(onImport).toHaveBeenCalledTimes(1);
    const [toCreate, toUpdate] = onImport.mock.calls[0];
    expect(toCreate).toHaveLength(3);
    expect(toUpdate).toHaveLength(1);
    expect(toUpdate?.[0]).toMatchObject({
      id: 'nf-1',
      price: 1490,
      paymentMethod: '楽天カード',
      memo: '保持されるメモ',
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
