import { IconActionButton } from './IconActionButton';
import React, { useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { dismissHelpHint, shouldShowHelpHint } from '../utils/helpHint.ts';

/**
 * Första besöket: EN liten notis nere i hörnet. Aldrig modal, aldrig rundtur,
 * blockerar ingenting. Avfärdas permanent; hjälpen finns alltid kvar via ?.
 */
export const HelpHintChip: React.FC<{ onOpenHelp: () => void }> = ({ onOpenHelp }) => {
  const [visible, setVisible] = useState(() =>
    shouldShowHelpHint(typeof window !== 'undefined' ? window.localStorage : null),
  );
  if (!visible) return null;
  const dismiss = () => {
    dismissHelpHint(window.localStorage);
    setVisible(false);
  };
  return (
    <div
      role="note"
      className="fixed z-40 flex max-w-[calc(100vw-2rem)] items-center gap-2 rounded-full border px-3 py-2 text-xs shadow-lg"
      style={{
        backgroundColor: 'var(--ds-surface)', borderColor: 'var(--ds-border)', color: 'var(--ds-ink)',
        // Ovanför sidfoten (Anmäl bugg/version) på dator och mobil, med safe-area.
        bottom: 'calc(3.75rem + env(safe-area-inset-bottom, 0px))',
        right: 'max(1rem, env(safe-area-inset-right, 0px))',
      }}
    >
      <HelpCircle size={15} aria-hidden="true" style={{ color: 'var(--ds-accent)' }} />
      <IconActionButton action="open"
        type="button"
        className="cursor-pointer font-medium"
        title="Öppna hjälpen för den här sidan"
        onClick={() => { dismiss(); onOpenHelp(); }}
      >
        Tryck ? när du behöver hjälp.
      </IconActionButton>
      <IconActionButton action="close"
        type="button"
        className="cursor-pointer"
        title="Stäng tipset för gott"
        aria-label="Stäng tipset för gott"
        onClick={dismiss}
      >
        <X size={14} aria-hidden="true" />
      </IconActionButton>
    </div>
  );
};
