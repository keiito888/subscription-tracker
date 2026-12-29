import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Modal } from '../Modal';

describe('Modal', () => {
  it('renders nothing when closed and renders dialog attributes when open', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal isOpen={false} onClose={onClose} labelledBy="test-modal-title">
        <h2 id="test-modal-title">テストモーダル</h2>
      </Modal>
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    rerender(
      <Modal isOpen={true} onClose={onClose} labelledBy="test-modal-title">
        <h2 id="test-modal-title">テストモーダル</h2>
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      </Modal>
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'test-modal-title');
  });

  it('calls onClose on Escape key and overlay mousedown', () => {
    const onClose = vi.fn();
    render(
      <Modal isOpen={true} onClose={onClose} labelledBy="test-modal-title">
        <h2 id="test-modal-title">テストモーダル</h2>
        <button type="button">内部ボタン</button>
      </Modal>
    );

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    const dialog = screen.getByRole('dialog');
    const overlay = dialog.parentElement!;
    fireEvent.mouseDown(dialog);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.mouseDown(overlay);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('locks body scroll while open and restores it when closed', () => {
    document.body.style.overflow = 'auto';
    const onClose = vi.fn();
    const { unmount } = render(
      <Modal isOpen={true} onClose={onClose} labelledBy="test-modal-title">
        <h2 id="test-modal-title">テストモーダル</h2>
      </Modal>
    );

    expect(document.body.style.overflow).toBe('hidden');
    unmount();
    expect(document.body.style.overflow).toBe('auto');
  });
});
