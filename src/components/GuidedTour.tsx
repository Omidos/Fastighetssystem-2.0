import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Compass, X } from 'lucide-react';
import {
  loadTourProgress,
  resumeIndex,
  saveTourProgress,
  visibleChapters,
} from '../utils/guidedTour.ts';
import { loadStoredLanguage, resolveLanguage } from '../i18n/index.ts';

/**
 * Genomgång av systemet — startas bara om användaren vill (från ?-hjälpen).
 * Aldrig automatiskt, aldrig tvingande: hoppa över eller avsluta när som
 * helst, fortsätt där du slutade nästa gång.
 */
export const GuidedTour: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  allowedViews: readonly string[];
  role?: string;
  onNavigateView: (view: string) => void;
}> = ({ isOpen, onClose, allowedViews, role, onNavigateView }) => {
  const chapters = visibleChapters(allowedViews, role);
  const [stepIndex, setStepIndex] = useState(0);
  const language = resolveLanguage({ stored: loadStoredLanguage() }) === 'en' ? 'en' : 'sv';
  const t = (sv: string, en: string) => (language === 'en' ? en : sv);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onNavigateRef = useRef(onNavigateView);
  onNavigateRef.current = onNavigateView;
  const chaptersRef = useRef(chapters);
  chaptersRef.current = chapters;

  useEffect(() => {
    if (!isOpen) return;
    const list = chaptersRef.current;
    if (!list.length) { onCloseRef.current(); return; }
    const start = resumeIndex(list, loadTourProgress());
    setStepIndex(start);
    onNavigateRef.current(list[start].view);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen]);

  if (!isOpen || !chapters[stepIndex]) return null;
  const chapter = chapters[stepIndex];
  const isLast = stepIndex === chapters.length - 1;
  const progressPct = Math.round(((stepIndex + 1) / chapters.length) * 100);

  const goTo = (nextIdx: number) => {
    setStepIndex(nextIdx);
    saveTourProgress({ chapterId: chapters[nextIdx].id, completed: false });
    onNavigateView(chapters[nextIdx].view);
  };
  const finish = () => {
    saveTourProgress({ chapterId: chapter.id, completed: true });
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-label={t('Genomgång av systemet', 'Guided tour of the system')}
      className="fixed bottom-5 right-5 z-50 w-[min(25rem,calc(100vw-2rem))] rounded-2xl border-2 shadow-2xl p-5 space-y-3"
      style={{ backgroundColor: 'var(--ds-modal-bg)', borderColor: 'var(--ds-accent)', color: 'var(--ds-ink)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--ds-accent)' }}>
          <Compass className="w-3.5 h-3.5" />
          <span>
            {t('Genomgång', 'Tour')} · {stepIndex + 1}/{chapters.length}
          </span>
        </span>
        <button
          type="button"
          onClick={onClose}
          title={t('Avsluta genomgången (du kan fortsätta senare)', 'Exit the tour (you can resume later)')}
          aria-label={t('Avsluta genomgången', 'Exit the tour')}
          className="ds-icon-btn ds-btn-secondary cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden" aria-hidden="true">
        <div className="h-full rounded-full transition-all" style={{ width: `${progressPct}%`, backgroundColor: 'var(--ds-accent)' }} />
      </div>

      <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>{chapter.title[language]}</h3>
      <p className="text-xs leading-relaxed" style={{ color: 'var(--ds-muted)' }}>{chapter.body[language]}</p>

      <div className="flex items-center justify-between pt-2 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
        <button
          type="button"
          disabled={stepIndex === 0}
          onClick={() => goTo(stepIndex - 1)}
          className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium disabled:opacity-40 cursor-pointer"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>{t('Föregående', 'Back')}</span>
        </button>
        <button
          type="button"
          onClick={onClose}
          className="text-xs font-medium underline cursor-pointer"
          title={t('Hoppa över — fortsätt där du slutade nästa gång', 'Skip — resume where you left off next time')}
        >
          {t('Hoppa över', 'Skip')}
        </button>
        {isLast ? (
          <button type="button" onClick={finish} className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold cursor-pointer">
            <Check className="w-3.5 h-3.5" />
            <span>{t('Klar!', 'Done!')}</span>
          </button>
        ) : (
          <button type="button" onClick={() => goTo(stepIndex + 1)} className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold cursor-pointer">
            <span>{t('Nästa', 'Next')}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};
