import { IconActionButton } from './IconActionButton';
import React, { useState, type CSSProperties, type PropsWithChildren } from 'react';
import { HelpCircle } from 'lucide-react';
import './detailDialogScroll.css';

/**
 * Use direct ds-detail-dialog-header and ds-detail-dialog-body children.
 * A wide dialog scrolls its body; a compact dialog scrolls header and body together.
 * Every dialog gets a discreet "?" — Fastighetshjälpen explains the dialog on demand,
 * never as a forced tour.
 */
export function DetailDialogPanel({
  children,
  style,
  helpTitle,
  helpText,
  helpContent,
  className = 'max-w-6xl',
  reserveHelpSpace = false,
}: PropsWithChildren<{
  style?: CSSProperties;
  helpTitle?: string;
  helpText?: string;
  /** Extra innehåll som bara visas när ? öppnas — Fastighetshjälpen bor här, diskret och opt-in. */
  helpContent?: React.ReactNode;
  className?: string;
  reserveHelpSpace?: boolean;
}>) {
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div
      className={`relative ds-modal-panel ds-detail-dialog ds-detail-dialog-scroll-safe ${className}${reserveHelpSpace ? ' ds-detail-dialog--help-reserve' : ''}`}
      style={style}
      onMouseDown={(event) => event.stopPropagation()}
    >
      <IconActionButton action="help"
        type="button"
        className={`ds-icon-btn ds-btn-secondary ds-detail-help-btn absolute top-4 z-20 cursor-pointer${reserveHelpSpace ? ' ds-detail-help-btn--reserved' : ''}`}
        title="Hjälp om den här dialogrutan"
        aria-label="Hjälp om den här dialogrutan"
        aria-expanded={helpOpen}
        onClick={() => setHelpOpen((v) => !v)}
      >
        <HelpCircle className="w-4 h-4" aria-hidden="true" />
      </IconActionButton>
      {helpOpen && (
        <div
          role="note"
          className="mx-4 mt-12 rounded-lg border px-3 py-2 text-xs leading-relaxed"
          style={{ borderColor: 'var(--ds-border-soft)', backgroundColor: 'var(--ds-surface-2)', color: 'var(--ds-ink)' }}
        >
          <strong>Fastighetshjälpen{helpTitle ? ` — ${helpTitle}` : ''}:</strong>{' '}
          {helpText ||
            'Här ser och ändrar du uppgifterna. Viktigast först — mer information finns under utfällbara rubriker. Stäng med krysset eller Escape; osparade ändringar frågar först.'}
          {helpContent && <div className="mt-2">{helpContent}</div>}
        </div>
      )}
      {children}
    </div>
  );
}
