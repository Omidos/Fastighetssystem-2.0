import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Archive, X } from 'lucide-react';

interface ArchiveConfirmModalProps {
  isOpen: boolean;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  requireKeyword?: boolean;
  keyword?: string;
  zIndexClass?: string;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}

export const ArchiveConfirmModal: React.FC<ArchiveConfirmModalProps> = ({
  isOpen,
  title,
  description,
  confirmLabel = 'Arkivera',
  requireKeyword = false,
  keyword = 'Arkivera',
  zIndexClass = 'z-[65]',
  onClose,
  onConfirm,
}) => {
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setConfirmText('');
      setBusy(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, busy, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const keywordSatisfied =
    !requireKeyword || confirmText.trim().toLowerCase() === keyword.trim().toLowerCase();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !keywordSatisfied) return;
    setBusy(true);
    try {
      await onConfirm();
      setConfirmText('');
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      className={`ds-modal-backdrop ${zIndexClass}`}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="ds-modal-panel max-w-md"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <h2 className="text-base font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
            {title}
          </h2>
          <button
            type="button"
            onClick={() => !busy && onClose()}
            className="ds-icon-btn ds-btn-secondary cursor-pointer"
            aria-label="Stäng"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs">
          <p style={{ color: 'var(--ds-ink)' }}>{description}</p>

          {requireKeyword && (
            <div>
              <label
                className="block text-xs font-semibold mb-1"
                style={{ color: 'var(--ds-muted)' }}
              >
                Skriv <span className="font-mono font-bold">{keyword}</span> för att bekräfta
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder={keyword}
                autoFocus
                className="ds-input w-full text-xs"
              />
            </div>
          )}
        </div>

        <div
          className="px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <button
            type="button"
            onClick={() => !busy && onClose()}
            disabled={busy}
            className="ds-btn-secondary cursor-pointer"
          >
            Avbryt
          </button>
          <button
            type="submit"
            disabled={busy || !keywordSatisfied}
            className="ds-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Archive className="w-3.5 h-3.5" />
            <span>{busy ? 'Arkiverar...' : confirmLabel}</span>
          </button>
        </div>
      </form>
    </div>,
    document.body
  );
};
