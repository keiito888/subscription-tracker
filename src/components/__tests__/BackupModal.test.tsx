import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BackupModal } from '../BackupModal';

describe('BackupModal', () => {
  it('shows an error alert when loading an invalid JSON file', async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn();
    const onNotify = vi.fn();

    const { container } = render(
      <BackupModal
        isOpen={true}
        onClose={vi.fn()}
        subscriptions={[]}
        onRestore={onRestore}
        onNotify={onNotify}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const badFile = new File(['{invalid json'], 'broken.json', { type: 'application/json' });
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await user.upload(fileInput, badFile);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('ファイルの読み込みに失敗しました');
    });
    expect(onRestore).not.toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it('restores valid JSON backup and notifies user', async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn();
    const onNotify = vi.fn();
    const onClose = vi.fn();

    const { container } = render(
      <BackupModal
        isOpen={true}
        onClose={onClose}
        subscriptions={[]}
        onRestore={onRestore}
        onNotify={onNotify}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const validFile = new File(
      [JSON.stringify([{ id: 's1', name: 'Netflix', price: 1490, nextBillingDate: '2026-07-01' }])],
      'backup.json',
      { type: 'application/json' }
    );

    await user.upload(fileInput, validFile);

    await waitFor(() => {
      expect(onRestore).toHaveBeenCalledTimes(1);
    });
    expect(onRestore.mock.calls[0][0]).toHaveLength(1);
    expect(onRestore.mock.calls[0][0][0]).toMatchObject({ id: 's1', name: 'Netflix', price: 1490 });
    expect(onNotify).toHaveBeenCalledWith('1件のデータの復元が完了しました！', 'success');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('opens confirm dialog and clears all data on confirm', async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn();
    const onNotify = vi.fn();

    render(
      <BackupModal
        isOpen={true}
        onClose={vi.fn()}
        subscriptions={[]}
        onRestore={onRestore}
        onNotify={onNotify}
      />
    );

    await user.click(screen.getByRole('button', { name: '全データを初期化 (クリア)' }));
    expect(screen.getByText('全データの初期化')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'すべて削除' }));
    expect(onRestore).toHaveBeenCalledWith([]);
    expect(onNotify).toHaveBeenCalledWith('すべてのデータを初期化しました。', 'success');
  });

  it('does not show success notification or close modal when restore/clear fails to save', async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn().mockReturnValue(false);
    const onNotify = vi.fn();
    const onClose = vi.fn();

    const { container } = render(
      <BackupModal
        isOpen={true}
        onClose={onClose}
        subscriptions={[]}
        onRestore={onRestore}
        onNotify={onNotify}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const validFile = new File(
      [JSON.stringify([{ id: 's1', name: 'Netflix', price: 1490, nextBillingDate: '2026-07-01' }])],
      'backup.json',
      { type: 'application/json' }
    );
    await user.upload(fileInput, validFile);

    await waitFor(() => {
      expect(onRestore).toHaveBeenCalledTimes(1);
    });
    expect(onNotify).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: '全データを初期化 (クリア)' }));
    await user.click(screen.getByRole('button', { name: 'すべて削除' }));

    expect(onRestore).toHaveBeenCalledTimes(2);
    expect(onNotify).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('restores v2 JSON backup including custom exchange rates', async () => {
    const user = userEvent.setup();
    const onRestore = vi.fn().mockReturnValue(true);
    const onNotify = vi.fn();
    const onClose = vi.fn();

    const { container } = render(
      <BackupModal
        isOpen={true}
        onClose={onClose}
        subscriptions={[]}
        onRestore={onRestore}
        onNotify={onNotify}
      />
    );

    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const v2File = new File(
      [
        JSON.stringify({
          version: 2,
          exportedAt: '2027-01-02T00:00:00.000Z',
          subscriptions: [{ id: 's1', name: 'Claude Pro', price: 20, currency: 'USD', nextBillingDate: '2027-02-01' }],
          exchangeRates: { JPY: 1, USD: 162, EUR: 175 },
        }),
      ],
      'backup-v2.json',
      { type: 'application/json' }
    );

    await user.upload(fileInput, v2File);

    await waitFor(() => {
      expect(onRestore).toHaveBeenCalledTimes(1);
    });
    expect(onRestore.mock.calls[0][0]).toHaveLength(1);
    expect(onRestore.mock.calls[0][1]).toEqual({ JPY: 1, USD: 162, EUR: 175 });
    expect(onNotify).toHaveBeenCalledWith('1件のデータと為替レート設定を復元しました！', 'success');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
