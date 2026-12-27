import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Trash2, X } from 'lucide-react';

interface DeleteConfirmDialogProps {
  open: boolean;
  title?: string;
  itemLabel?: string;
  description?: string;
  confirmLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void | Promise<void>;
}

/**
 * Kompakt bekräftelsedialog för radering (ersätter tvåklicks-röd papperskorg
 * som annars fastnar i rött läge). Stödjer Escape och klick utanför.
 */
export const DeleteConfirmDialog: React.FC<DeleteConfirmDialogProps> = ({
  open,
  title = 'Bekräfta borttagning',
  itemLabel,
  description = 'Den här posten tas bort permanent och går inte att ångra.',
  confirmLabel = 'Ta bort',
  busy = false,
  onCancel,
  onConfirm,
}) => {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, busy, onCancel]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="ds-modal-backdrop"
      style={{ zIndex: 120 }}
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ds-delete-confirm-title"
        aria-describedby="ds-delete-confirm-desc"
        data-ds-window-enhanced="1"
        onClick={(e) => e.stopPropagation()}
        className="ds-modal-panel ds-view-enter w-full max-w-sm p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="aspect-square w-9 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="ds-delete-confirm-title"
                className="text-sm font-bold leading-snug"
                style={{ color: 'var(--ds-ink-strong)' }}
              >
                {title}
              </h3>
              {itemLabel && (
                <p
                  className="text-xs font-semibold truncate mt-0.5"
                  style={{ color: 'var(--ds-ink)' }}
                >
                  {itemLabel}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="ds-modal-win-btn ds-modal-win-close shrink-0 cursor-pointer"
            title="Stäng"
            aria-label="Stäng"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <p
          id="ds-delete-confirm-desc"
          className="text-xs leading-relaxed"
          style={{ color: 'var(--ds-muted)' }}
        >
          {description}
        </p>

        <div className="flex items-center justify-end gap-2 pt-2 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="ds-btn-secondary px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            Avbryt
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className="ds-btn-danger inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
