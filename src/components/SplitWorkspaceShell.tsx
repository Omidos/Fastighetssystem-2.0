import React, { useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { Columns2, RotateCcw, X } from 'lucide-react';

export const SPLIT_VIEW_TOGGLE_EVENT = 'fastighet:toggle-split-view';
export const SPLIT_VIEW_STATE_EVENT = 'fastighet:split-view-state';

export function isSplitPaneChild(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('splitPane') === '2';
  } catch {
    return false;
  }
}

export function toggleSplitWorkspace(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SPLIT_VIEW_TOGGLE_EVENT));
}

function buildSplitPaneUrl(): string {
  const url = new URL(window.location.href);
  url.searchParams.set('splitPane', '2');
  return url.toString();
}

/**
 * Tillåter 2 fullständiga Fastighetssystem-fönster bredvid varandra på breda/ultrawide-skärmar (>= 1280px),
 * med dragbar avdelare och kryssknapp längst upp till höger på fönster 2.
 */
export const SplitWorkspaceShell: React.FC<PropsWithChildren> = ({ children }) => {
  const isChild = useMemo(() => isSplitPaneChild(), []);
  const [splitOpen, setSplitOpen] = useState(false);
  const [ratio, setRatio] = useState(50);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (isChild || typeof window === 'undefined') return;
    const onToggle = () => setSplitOpen((prev) => !prev);
    window.addEventListener(SPLIT_VIEW_TOGGLE_EVENT, onToggle);
    return () => window.removeEventListener(SPLIT_VIEW_TOGGLE_EVENT, onToggle);
  }, [isChild]);

  useEffect(() => {
    if (isChild || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(SPLIT_VIEW_STATE_EVENT, { detail: { open: splitOpen } }));
  }, [isChild, splitOpen]);

  // Stäng delad vy automatiskt om skärmen blir för smal
  useEffect(() => {
    if (isChild || typeof window === 'undefined') return;
    const onResize = () => {
      if (window.innerWidth < 1200 && splitOpen) {
        setSplitOpen(false);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [isChild, splitOpen]);

  const startResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    setDragging(true);

    const onMove = (moveEvent: PointerEvent) => {
      const pct = (moveEvent.clientX / Math.max(1, window.innerWidth)) * 100;
      setRatio(Math.max(30, Math.min(70, Math.round(pct * 10) / 10)));
    };

    const onUp = (upEvent: PointerEvent) => {
      handle.releasePointerCapture(upEvent.pointerId);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      setDragging(false);
    };

    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  if (isChild || !splitOpen) {
    return <>{children}</>;
  }

  return (
    <div className="flex w-full h-dvh overflow-hidden" style={{ backgroundColor: 'var(--ds-surface-2)' }}>
      <div
        className="h-full overflow-y-auto overflow-x-hidden min-w-0"
        style={{ width: `${ratio}%` }}
      >
        {children}
      </div>

      {/* Dragbar avdelare i mitten */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Ändra bredd mellan fönster 1 och fönster 2"
        onPointerDown={startResize}
        onDoubleClick={() => setRatio(50)}
        title="Dra för att ändra fördelning · Dubbelklicka för 50/50"
        className="w-2 shrink-0 cursor-col-resize flex items-center justify-center group select-none"
        style={{ backgroundColor: 'var(--ds-border-soft)' }}
      >
        <div
          className="w-0.5 h-10 rounded-full transition-colors group-hover:bg-[var(--ds-accent)]"
          style={{ backgroundColor: 'var(--ds-muted)', opacity: 0.45 }}
        />
      </div>

      {/* Fönster 2 */}
      <section
        aria-label="Fönster 2"
        className="flex-1 h-full min-w-0 flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--ds-surface)' }}
      >
        <div
          className="h-8 px-3 border-b flex items-center justify-between gap-2 shrink-0 select-none"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderColor: 'var(--ds-border-soft)',
          }}
        >
          <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>
            <Columns2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Fönster 2</span>
          </div>
          <div className="flex items-center gap-1">
            {Math.abs(ratio - 50) > 1 && (
              <button
                type="button"
                onClick={() => setRatio(50)}
                className="ds-modal-win-btn cursor-pointer"
                title="Återställ till 50/50"
                aria-label="Återställ till 50/50"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSplitOpen(false)}
              className="ds-modal-win-btn ds-modal-win-close cursor-pointer"
              title="Stäng fönster 2"
              aria-label="Stäng fönster 2"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <iframe
          src={buildSplitPaneUrl()}
          title="Fastighetssystem — Fönster 2"
          className="w-full flex-1 border-0"
          style={{ pointerEvents: dragging ? 'none' : 'auto' }}
        />
      </section>
    </div>
  );
};
