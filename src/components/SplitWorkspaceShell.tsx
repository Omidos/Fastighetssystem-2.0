import React, { useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { Columns2, RotateCcw, X } from 'lucide-react';

export type SnapSide = 'none' | 'left' | 'right';

export const SPLIT_VIEW_TOGGLE_EVENT = 'fastighet:toggle-split-view';
export const SPLIT_VIEW_STATE_EVENT = 'fastighet:split-view-state';
export const SPLIT_VIEW_SNAP_EVENT = 'fastighet:snap-window';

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

export function snapWorkspaceWindow(side: SnapSide): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(SPLIT_VIEW_SNAP_EVENT, { detail: { side } }));
}

function buildSplitPaneUrl(view?: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('splitPane', '2');
  const resolved = view || document.documentElement.dataset.currentView;
  if (resolved) {
    url.searchParams.set('snapView', resolved);
  }
  return url.toString();
}

const DESKTOP_MIN_W = 640;
const DESKTOP_MIN_H = 521;
const MIN_MODAL_W = 400;
const MIN_MODAL_H = 280;

function isDesktopViewport(): boolean {
  return window.innerWidth >= DESKTOP_MIN_W && window.innerHeight >= DESKTOP_MIN_H;
}

function svgIcon(paths: string): string {
  return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const ICON_GRIP = svgIcon('<circle cx="9" cy="9" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/><circle cx="15" cy="15" r="1"/>');
const ICON_RESET = svgIcon('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>');
const ICON_LEFT = svgIcon('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>');
const ICON_RIGHT = svgIcon('<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>');
const ICON_MAX = svgIcon('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>');
const ICON_UNMAX = svgIcon('<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>');
const ICON_CLOSE = svgIcon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');

/**
 * Ger ALLA .ds-modal-panel i hela systemet (t.ex. Passage & Larm-inventering,
 * Fastighetsägare, Ekonomi, Skapa ärende, Profil m.fl.) samma fönsterlist,
 * dra-för-att-flytta, manuell storleksändring, maximera, Snap Assist och kryss
 * längst upp till höger — utan att ändra befintlig design eller formulärlogik.
 */
function enhanceGenericModalPanel(panel: HTMLElement): void {
  if (
    panel.dataset.dsWindowEnhanced === '1' ||
    panel.classList.contains('ds-detail-dialog--windowed') ||
    panel.querySelector('.ds-modal-window-bar')
  ) {
    return;
  }

  // Hoppa över snabbsök-paletten (Cmd+K) så den förblir en ren sökruta
  if (panel.querySelector('input[placeholder*="Sök i hela"]')) {
    return;
  }

  panel.dataset.dsWindowEnhanced = '1';
  panel.classList.add('ds-generic-windowed');
  if (getComputedStyle(panel).position === 'static') {
    panel.style.position = 'relative';
  }

  let mode: 'normal' | 'maximized' | 'snap-left' | 'snap-right' = 'normal';
  let offsetX = 0;
  let offsetY = 0;
  let customW: number | null = null;
  let customH: number | null = null;

  const bar = document.createElement('div');
  bar.className = 'ds-modal-window-bar ds-generic-window-bar hidden sm:flex items-center justify-between gap-2 px-2.5 select-none shrink-0';
  bar.title = 'Dra för att flytta · Dubbelklicka för att maximera';

  const leftWrap = document.createElement('div');
  leftWrap.className = 'flex items-center gap-1.5 min-w-0';
  leftWrap.style.color = 'var(--ds-muted)';
  leftWrap.innerHTML = ICON_GRIP;

  const actions = document.createElement('div');
  actions.className = 'flex items-center gap-1 shrink-0';

  const mkBtn = (html: string, title: string, extraClass = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ds-modal-win-btn cursor-pointer ${extraClass}`.trim();
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = html;
    return b;
  };

  const resetBtn = mkBtn(ICON_RESET, 'Återställ storlek och position');
  resetBtn.style.display = 'none';
  const leftBtn = mkBtn(ICON_LEFT, 'Fäst till vänster och välj fönster bredvid (Snap Assist)', 'hidden xl:inline-flex');
  const rightBtn = mkBtn(ICON_RIGHT, 'Fäst till höger och välj fönster bredvid (Snap Assist)', 'hidden xl:inline-flex');
  const maxBtn = mkBtn(ICON_MAX, 'Maximera fönster');
  const closeBtn = mkBtn(ICON_CLOSE, 'Stäng fönster', 'ds-modal-win-close');

  const syncVisuals = () => {
    const customized = mode !== 'normal' || offsetX !== 0 || offsetY !== 0 || customW !== null || customH !== null;
    resetBtn.style.display = customized ? 'inline-flex' : 'none';
    leftBtn.classList.toggle('ds-modal-win-btn--active', mode === 'snap-left');
    rightBtn.classList.toggle('ds-modal-win-btn--active', mode === 'snap-right');
    maxBtn.innerHTML = mode === 'maximized' ? ICON_UNMAX : ICON_MAX;
    maxBtn.title = mode === 'maximized' ? 'Återställ storlek' : 'Maximera fönster';
    maxBtn.setAttribute('aria-label', maxBtn.title);

    panel.classList.toggle('ds-generic-windowed--maximized', mode === 'maximized' || mode === 'snap-left' || mode === 'snap-right');

    if (mode === 'normal') {
      panel.style.width = customW ? `${customW}px` : '';
      panel.style.maxWidth = customW ? 'calc(100% - 24px)' : '';
      panel.style.height = customH ? `${customH}px` : '';
      panel.style.maxHeight = customH ? 'calc(100% - 24px)' : '';
      panel.style.transform = offsetX !== 0 || offsetY !== 0 ? `translate3d(${offsetX}px, ${offsetY}px, 0)` : '';
    } else {
      panel.style.width = '';
      panel.style.maxWidth = '';
      panel.style.height = '';
      panel.style.maxHeight = '';
      panel.style.transform = '';
    }
  };

  const resetAll = () => {
    const wasSnapped = mode === 'snap-left' || mode === 'snap-right';
    mode = 'normal';
    offsetX = 0;
    offsetY = 0;
    customW = null;
    customH = null;
    syncVisuals();
    if (wasSnapped) snapWorkspaceWindow('none');
  };

  resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    resetAll();
  });

  leftBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (mode === 'snap-left') {
      mode = 'normal';
      snapWorkspaceWindow('none');
    } else {
      mode = 'snap-left';
      snapWorkspaceWindow('left');
    }
    syncVisuals();
  });

  rightBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (mode === 'snap-right') {
      mode = 'normal';
      snapWorkspaceWindow('none');
    } else {
      mode = 'snap-right';
      snapWorkspaceWindow('right');
    }
    syncVisuals();
  });

  maxBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const wasSnapped = mode === 'snap-left' || mode === 'snap-right';
    mode = mode === 'maximized' ? 'normal' : 'maximized';
    if (wasSnapped) snapWorkspaceWindow('none');
    syncVisuals();
  });

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (mode === 'snap-left' || mode === 'snap-right') {
      snapWorkspaceWindow('none');
    }
    const existingClose = panel.querySelector<HTMLButtonElement>(
      'button[aria-label^="Stäng"]:not(.ds-modal-win-close), button[title^="Stäng"]:not(.ds-modal-win-close)'
    );
    if (existingClose) {
      existingClose.click();
      return;
    }
    const cancelBtn = Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).find(
      (btn) => btn.textContent?.trim().toLowerCase() === 'avbryt'
    );
    if (cancelBtn) {
      cancelBtn.click();
      return;
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });

  // Drag för att flytta
  bar.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !isDesktopViewport()) return;
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    bar.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startY = event.clientY;
    const origX = mode === 'normal' ? offsetX : 0;
    const origY = mode === 'normal' ? offsetY : 0;
    if (mode !== 'normal') {
      const wasSnapped = mode === 'snap-left' || mode === 'snap-right';
      mode = 'normal';
      if (wasSnapped) snapWorkspaceWindow('none');
    }

    const onMove = (me: PointerEvent) => {
      const maxX = Math.max(120, Math.floor(window.innerWidth * 0.42));
      const maxY = Math.max(80, Math.floor(window.innerHeight * 0.38));
      offsetX = Math.max(-maxX, Math.min(maxX, origX + (me.clientX - startX)));
      offsetY = Math.max(-maxY, Math.min(maxY, origY + (me.clientY - startY)));
      syncVisuals();
    };
    const onUp = (ue: PointerEvent) => {
      bar.releasePointerCapture(ue.pointerId);
      bar.removeEventListener('pointermove', onMove);
      bar.removeEventListener('pointerup', onUp);
      bar.removeEventListener('pointercancel', onUp);
    };
    bar.addEventListener('pointermove', onMove);
    bar.addEventListener('pointerup', onUp);
    bar.addEventListener('pointercancel', onUp);
  });

  bar.addEventListener('dblclick', (event) => {
    if ((event.target as HTMLElement).closest('button')) return;
    const wasSnapped = mode === 'snap-left' || mode === 'snap-right';
    mode = mode === 'maximized' ? 'normal' : 'maximized';
    if (wasSnapped) snapWorkspaceWindow('none');
    syncVisuals();
  });

  actions.append(resetBtn);
  if (!isSplitPaneChild()) {
    actions.append(leftBtn, rightBtn);
  }
  actions.append(maxBtn, closeBtn);
  bar.append(leftWrap, actions);

  // Lägg in fönsterlisten överst
  panel.insertBefore(bar, panel.firstChild);

  // Lägg in storlekshandtag (höger, botten, hörn)
  const makeResizer = (dir: 'e' | 's' | 'se', cls: string) => {
    const h = document.createElement('div');
    h.className = `${cls} hidden sm:block`;
    h.setAttribute('aria-hidden', 'true');
    if (dir === 'se') {
      h.className = `${cls} hidden sm:flex items-end justify-end`;
      h.title = 'Dra för att ändra storlek';
    }
    h.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || !isDesktopViewport() || mode !== 'normal') return;
      event.preventDefault();
      event.stopPropagation();
      const rect = panel.getBoundingClientRect();
      h.setPointerCapture(event.pointerId);
      const startX = event.clientX;
      const startY = event.clientY;
      const startW = rect.width;
      const startH = rect.height;

      const onMove = (me: PointerEvent) => {
        const maxW = Math.max(MIN_MODAL_W, window.innerWidth - 24);
        const maxH = Math.max(MIN_MODAL_H, window.innerHeight - 24);
        customW = dir === 's' ? startW : Math.max(MIN_MODAL_W, Math.min(maxW, Math.round(startW + (me.clientX - startX))));
        customH = dir === 'e' ? startH : Math.max(MIN_MODAL_H, Math.min(maxH, Math.round(startH + (me.clientY - startY))));
        syncVisuals();
      };
      const onUp = (ue: PointerEvent) => {
        h.releasePointerCapture(ue.pointerId);
        h.removeEventListener('pointermove', onMove);
        h.removeEventListener('pointerup', onUp);
        h.removeEventListener('pointercancel', onUp);
      };
      h.addEventListener('pointermove', onMove);
      h.addEventListener('pointerup', onUp);
      h.addEventListener('pointercancel', onUp);
    });
    panel.appendChild(h);
  };

  makeResizer('e', 'ds-modal-resize-e');
  makeResizer('s', 'ds-modal-resize-s');
  makeResizer('se', 'ds-modal-resize-se');
}

const SNAP_ASSIST_VIEWS: Array<{ id: string; label: string }> = [
  { id: 'properties', label: 'Lokaler' },
  { id: 'projects', label: 'Projekt' },
  { id: 'workorders', label: 'Ärenden' },
  { id: 'passageInventory', label: 'Passage & Larm' },
];

/**
 * Tillåter 2 fullständiga Fastighetssystem-fönster bredvid varandra (Windows 11 Snap Assist
 * samt manuell delad vy) på breda/ultrawide-skärmar (>= 1280px), med dragbar avdelare
 * och automatisk fönsterfrihet på alla .ds-modal-panel i hela appen.
 */
export const SplitWorkspaceShell: React.FC<PropsWithChildren> = ({ children }) => {
  const isChild = useMemo(() => isSplitPaneChild(), []);
  const [snapSide, setSnapSide] = useState<SnapSide>('none');
  const [splitOpen, setSplitOpen] = useState(false);
  const [pane2Url, setPane2Url] = useState<string>('');
  const [ratio, setRatio] = useState(50);
  const [dragging, setDragging] = useState(false);

  // Global modal window enhancer: gäller ALLA .ds-modal-panel på ALLA sidor
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const scan = () => {
      document.querySelectorAll<HTMLElement>('.ds-modal-panel').forEach(enhanceGenericModalPanel);
    };
    scan();
    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (isChild || typeof window === 'undefined') return;
    const onToggle = () => {
      setSplitOpen((prev) => {
        const next = !prev;
        if (next) {
          setSnapSide('left');
          setPane2Url(buildSplitPaneUrl());
        } else {
          setSnapSide('none');
        }
        return next;
      });
    };
    const onSnap = (event: Event) => {
      const side = (event as CustomEvent<{ side: SnapSide }>).detail?.side ?? 'none';
      if (side === 'none') {
        setSnapSide('none');
        setSplitOpen(false);
      } else {
        setSnapSide(side);
        setSplitOpen(true);
        setPane2Url(buildSplitPaneUrl());
      }
    };
    window.addEventListener(SPLIT_VIEW_TOGGLE_EVENT, onToggle);
    window.addEventListener(SPLIT_VIEW_SNAP_EVENT, onSnap);
    return () => {
      window.removeEventListener(SPLIT_VIEW_TOGGLE_EVENT, onToggle);
      window.removeEventListener(SPLIT_VIEW_SNAP_EVENT, onSnap);
    };
  }, [isChild]);

  useEffect(() => {
    if (isChild || typeof window === 'undefined') return;
    window.dispatchEvent(new CustomEvent(SPLIT_VIEW_STATE_EVENT, { detail: { open: splitOpen, side: snapSide } }));
  }, [isChild, splitOpen, snapSide]);

  // Stäng delad vy automatiskt om skärmen blir för smal
  useEffect(() => {
    if (isChild || typeof window === 'undefined') return;
    const onResize = () => {
      if (window.innerWidth < 1200 && splitOpen) {
        setSplitOpen(false);
        setSnapSide('none');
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
      const rawPct = (moveEvent.clientX / Math.max(1, window.innerWidth)) * 100;
      const pct = snapSide === 'right' ? 100 - rawPct : rawPct;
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

  const isPrimaryRight = snapSide === 'right';

  return (
    <div
      className={`flex w-full h-dvh overflow-hidden ${isPrimaryRight ? 'flex-row-reverse' : 'flex-row'}`}
      style={{ backgroundColor: 'var(--ds-surface-2)' }}
    >
      {/* Primärt fönster — transform: translateZ(0) avgränsar fixed-modaler till denna halva! */}
      <div
        className="ds-split-pane h-full overflow-y-auto overflow-x-hidden min-w-0 relative"
        style={{ width: `${ratio}%`, transform: 'translateZ(0)' }}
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

      {/* Fönster 2 (Windows 11 Snap Assist — öppnar direkt på samma vy eller valfri vy bredvid) */}
      <section
        aria-label="Fönster 2 — Snap Assist"
        className="flex-1 h-full min-w-0 flex flex-col overflow-hidden"
        style={{ backgroundColor: 'var(--ds-surface)' }}
      >
        <div
          className="min-h-9 px-3 py-1 border-b flex flex-wrap items-center justify-between gap-2 shrink-0 select-none"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderColor: 'var(--ds-border-soft)',
          }}
        >
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold mr-1" style={{ color: 'var(--ds-ink-strong)' }}>
              <Columns2 className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
              <span>Fönster 2</span>
            </span>
            {SNAP_ASSIST_VIEWS.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setPane2Url(buildSplitPaneUrl(v.id))}
                className="px-2 py-0.5 rounded-md text-[11px] font-medium border transition-colors cursor-pointer hover:border-[var(--ds-accent)]"
                style={{
                  backgroundColor: 'var(--ds-surface)',
                  borderColor: 'var(--ds-border)',
                  color: 'var(--ds-ink)',
                }}
                title={`Öppna ${v.label} i fönster 2`}
              >
                {v.label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1 shrink-0">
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
              onClick={() => {
                setSplitOpen(false);
                setSnapSide('none');
              }}
              className="ds-modal-win-btn ds-modal-win-close cursor-pointer"
              title="Stäng fönster 2"
              aria-label="Stäng fönster 2"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <iframe
          key={pane2Url}
          src={pane2Url || buildSplitPaneUrl()}
          title="Fastighetssystem — Fönster 2"
          className="w-full flex-1 border-0"
          style={{ pointerEvents: dragging ? 'none' : 'auto' }}
        />
      </section>
    </div>
  );
};
