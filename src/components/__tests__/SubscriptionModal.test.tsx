import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SubscriptionModal } from '../SubscriptionModal';

describe('SubscriptionModal', () => {
  it('focuses the service name input when opened', () => {
    render(<SubscriptionModal isOpen={true} onClose={vi.fn()} onSave={vi.fn()} />);

    expect(screen.getByLabelText(/サービス名/)).toHaveFocus();
  });

  it('resets currency to JPY and clears cancelUrl when switching presets', async () => {
    const user = userEvent.setup();
    render(<SubscriptionModal isOpen={true} onClose={vi.fn()} onSave={vi.fn()} />);

    const currencySelect = screen.getByLabelText('通貨');
    await user.selectOptions(currencySelect, 'USD');
    expect(currencySelect).toHaveValue('USD');

    const nameInput = screen.getByLabelText(/サービス名/);
    await user.type(nameInput, 'Netflix');
    await user.click(screen.getByRole('button', { name: /Netflix/ }));

    expect(currencySelect).toHaveValue('JPY');
    const cancelUrlInput = screen.getByLabelText(/解約ページURL/);
    expect(cancelUrlInput).toHaveValue('https://www.netflix.com/youraccount');

    await user.clear(nameInput);
    await user.type(nameInput, 'chocozap');
    await user.click(screen.getByRole('button', { name: /ジム・フィットネス/ }));

    expect(cancelUrlInput).toHaveValue('');
  });

  it('shows inline alert instead of silently returning when cancelUrl is invalid', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<SubscriptionModal isOpen={true} onClose={vi.fn()} onSave={onSave} />);

    await user.type(screen.getByLabelText(/サービス名/), 'Test App');
    const cancelUrlInput = screen.getByLabelText(/解約ページURL/);
    await user.type(cancelUrlInput, 'javascript:alert(1)');

    const form = cancelUrlInput.closest('form')!;
    fireEvent.submit(form);

    expect(screen.getByRole('alert')).toHaveTextContent('http:// または https://');
    expect(onSave).not.toHaveBeenCalled();
  });
});
