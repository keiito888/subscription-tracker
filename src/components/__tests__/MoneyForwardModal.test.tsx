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
});
