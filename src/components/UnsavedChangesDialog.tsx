import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Save, Trash2, X } from 'lucide-react';

interface UnsavedChangesDialogProps {
  open: boolean;
  canSave: boolean;
  onContinue: () => void;
  onDiscard: () => void;
  onSave: () => void;
}

/**
 * Gemensam bekräftelsedialog för osparade ändringar i alla redigeringsmodaler.
 * Användaren väljer tydligt mellan Fortsätt redigera, Kasta ändringar eller Spara.
 */
export const UnsavedChangesDialog: React.FC<UnsavedChangesDialogProps> = ({
  open,
  canSave,
  onContinue,
  onDiscard,
  onSave,
}) => {
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onContinue();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onContinue]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="ds-modal-backdrop"
      style={{ zIndex: 130 }}
      onClick={(e) => {
        e.stopPropagation();
        onContinue();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="ds-unsaved-title"
        aria-describedby="ds-unsaved-desc"
        data-ds-window-enhanced="1"
        onClick={(e) => e.stopPropagation()}
        className="ds-modal-panel ds-view-enter w-full max-w-md p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div
              className="aspect-square w-9 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3
                id="ds-unsaved-title"
                className="text-sm font-bold leading-snug"
                style={{ color: 'var(--ds-ink-strong)' }}
              >
                Osparade ändringar
              </h3>
              <p
                id="ds-unsaved-desc"
                className="text-xs leading-relaxed mt-1"
                style={{ color: 'var(--ds-muted)' }}
              >
                Du har ändringar som inte har sparats ännu. Vill du spara eller kasta dem innan du stänger?
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onContinue}
            className="ds-modal-win-btn shrink-0 cursor-pointer"
            title="Fortsätt redigera"
            aria-label="Fortsätt redigera"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>

        <div
          className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <button
            type="button"
            onClick={onContinue}
            className="ds-btn-secondary px-3 py-1.5 text-xs font-medium cursor-pointer"
          >
            Fortsätt redigera
          </button>
          <button
            type="button"
            onClick={onDiscard}
            className="ds-btn-danger inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Kasta ändringar</span>
          </button>
          {canSave && (
            <button
              type="button"
              onClick={onSave}
              className="ds-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Spara</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
