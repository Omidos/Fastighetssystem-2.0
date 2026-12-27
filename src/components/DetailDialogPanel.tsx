import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useRef, useState, type CSSProperties, type PropsWithChildren } from 'react';
import { GripHorizontal, HelpCircle, Maximize2, Minimize2, PanelLeft, PanelRight, RotateCcw, X } from 'lucide-react';
import { isSplitPaneChild, snapWorkspaceWindow } from './SplitWorkspaceShell.tsx';
import './detailDialogScroll.css';

type WindowState = 'normal' | 'maximized' | 'dock-left' | 'dock-right';
type ResizeDir = 'e' | 's' | 'se';

const MIN_W = 420;
const MIN_H = 320;
const DESKTOP_MIN_W = 640;
const DESKTOP_MIN_H = 521;

function isDesktopViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth >= DESKTOP_MIN_W && window.innerHeight >= DESKTOP_MIN_H;
}

/**
 * Use direct ds-detail-dialog-header and ds-detail-dialog-body children.
 * A wide dialog scrolls its body; a compact dialog scrolls header and body together.
 * Every dialog gets a discreet "?" — Fastighetshjälpen explains the dialog on demand,
 * never as a forced tour.
 * On desktop, dialogs support drag-to-move, manual resize, left/right half docking,
 * maximize, restore, and a top-right window close button.
 */
export function DetailDialogPanel({
  children,
  style,
  helpTitle,
  helpText,
  helpContent,
  onClose,
  className = 'max-w-6xl',
  reserveHelpSpace = false,
}: PropsWithChildren<{
  style?: CSSProperties;
  helpTitle?: string;
  helpText?: string;
  /** Extra innehåll som bara visas när ? öppnas — Fastighetshjälpen bor här, diskret och opt-in. */
  helpContent?: React.ReactNode;
  onClose?: () => void;
  className?: string;
  reserveHelpSpace?: boolean;
}>) {
  const [helpOpen, setHelpOpen] = useState(false);
  const [windowState, setWindowState] = useState<WindowState>('normal');
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [customSize, setCustomSize] = useState<{ width: number; height: number } | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const isCustomized =
    windowState !== 'normal' || offset.x !== 0 || offset.y !== 0 || customSize !== null;

  const resetWindow = useCallback(() => {
    setWindowState((prev) => {
      if (prev === 'dock-left' || prev === 'dock-right') {
        snapWorkspaceWindow('none');
      }
      return 'normal';
    });
    setOffset({ x: 0, y: 0 });
    setCustomSize(null);
  }, []);

  const handleWindowClose = useCallback(() => {
    if (windowState === 'dock-left' || windowState === 'dock-right') {
      snapWorkspaceWindow('none');
    }
    if (onClose) {
      onClose();
      return;
    }
    const headerClose = panelRef.current?.querySelector<HTMLButtonElement>(
      '.ds-detail-dialog-header button[aria-label^="Stäng"]'
    );
    if (headerClose) {
      headerClose.click();
      return;
    }
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }, [onClose, windowState]);

  // Återställ automatiskt om skärmen krymps till mobilstorlek så inget hamnar utanför.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => {
      if (!isDesktopViewport()) {
        setWindowState('normal');
        setOffset({ x: 0, y: 0 });
        setCustomSize(null);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const startDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !isDesktopViewport()) return;
    if ((event.target as HTMLElement).closest('button')) return;
    event.preventDefault();
    const el = event.currentTarget;
    el.setPointerCapture(event.pointerId);

    const startX = event.clientX;
    const startY = event.clientY;
    const originX = windowState === 'normal' ? offset.x : 0;
    const originY = windowState === 'normal' ? offset.y : 0;

    if (windowState !== 'normal') {
      if (windowState === 'dock-left' || windowState === 'dock-right') {
        snapWorkspaceWindow('none');
      }
      setWindowState('normal');
    }

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const maxX = Math.max(120, Math.floor(window.innerWidth * 0.42));
      const maxY = Math.max(80, Math.floor(window.innerHeight * 0.38));
      setOffset({
        x: Math.max(-maxX, Math.min(maxX, originX + dx)),
        y: Math.max(-maxY, Math.min(maxY, originY + dy)),
      });
    };

    const onUp = (upEvent: PointerEvent) => {
      el.releasePointerCapture(upEvent.pointerId);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };

  const startResize = (dir: ResizeDir) => (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !isDesktopViewport() || windowState !== 'normal') return;
    event.preventDefault();
    event.stopPropagation();
    const panel = panelRef.current;
    if (!panel) return;
    const rect = panel.getBoundingClientRect();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);

    const startX = event.clientX;
    const startY = event.clientY;
    const startW = rect.width;
    const startH = rect.height;

    const onMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const maxW = Math.max(MIN_W, window.innerWidth - 24);
      const maxH = Math.max(MIN_H, window.innerHeight - 24);
      const nextW = dir === 's' ? startW : Math.max(MIN_W, Math.min(maxW, Math.round(startW + dx)));
      const nextH = dir === 'e' ? startH : Math.max(MIN_H, Math.min(maxH, Math.round(startH + dy)));
      setCustomSize({ width: nextW, height: nextH });
    };

    const onUp = (upEvent: PointerEvent) => {
      handle.releasePointerCapture(upEvent.pointerId);
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
    };

    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  };

  const windowStyle: CSSProperties = { ...style };
  if (windowState === 'normal') {
    if (customSize) {
      windowStyle.width = `${customSize.width}px`;
      windowStyle.maxWidth = 'calc(100% - 24px)';
      windowStyle.height = `${customSize.height}px`;
      windowStyle.maxHeight = 'calc(100% - 24px)';
    }
    if (offset.x !== 0 || offset.y !== 0) {
      windowStyle.transform = `translate3d(${offset.x}px, ${offset.y}px, 0)`;
    }
  }

  const stateClass =
    windowState === 'maximized' || windowState === 'dock-left' || windowState === 'dock-right'
      ? ' ds-detail-dialog--maximized'
      : '';

  const showSnapButtons = !isSplitPaneChild();

  return (
    <div
      ref={panelRef}
      className={`relative ds-modal-panel ds-detail-dialog ds-detail-dialog-scroll-safe ds-detail-dialog--windowed ${className}${reserveHelpSpace ? ' ds-detail-dialog--help-reserve' : ''}${stateClass}`}
      style={windowStyle}
      onMouseDown={(event) => event.stopPropagation()}
    >
      {/* Fönsterlist (endast desktop): dra för att flytta, dubbelklicka för att maximera, krysset längst upp till höger */}
      <div
        className="ds-modal-window-bar hidden sm:flex items-center justify-between gap-2 px-2.5 select-none shrink-0"
        onPointerDown={startDrag}
        onDoubleClick={() => {
          if (windowState === 'dock-left' || windowState === 'dock-right') {
            snapWorkspaceWindow('none');
            setWindowState('normal');
          } else {
            setWindowState((prev) => (prev === 'maximized' ? 'normal' : 'maximized'));
          }
        }}
        title="Dra för att flytta · Dubbelklicka för att maximera"
      >
        <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-medium" style={{ color: 'var(--ds-muted)' }}>
          <GripHorizontal className="w-3.5 h-3.5 opacity-60 shrink-0" aria-hidden="true" />
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isCustomized && (
            <button
              type="button"
              onClick={resetWindow}
              className="ds-modal-win-btn cursor-pointer"
              title="Återställ storlek och position"
              aria-label="Återställ storlek och position"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {showSnapButtons && (
            <>
              <button
                type="button"
                onClick={() => {
                  if (windowState === 'dock-left') {
                    setWindowState('normal');
                    snapWorkspaceWindow('none');
                  } else {
                    setWindowState('dock-left');
                    snapWorkspaceWindow('left');
                  }
                }}
                className={`ds-modal-win-btn hidden xl:inline-flex cursor-pointer${windowState === 'dock-left' ? ' ds-modal-win-btn--active' : ''}`}
                title={windowState === 'dock-left' ? 'Återställ från vänster halva' : 'Fäst på vänster halva och välj fönster bredvid (Snap Assist)'}
                aria-label={windowState === 'dock-left' ? 'Återställ från vänster halva' : 'Fäst på vänster halva'}
                aria-pressed={windowState === 'dock-left'}
              >
                <PanelLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (windowState === 'dock-right') {
                    setWindowState('normal');
                    snapWorkspaceWindow('none');
                  } else {
                    setWindowState('dock-right');
                    snapWorkspaceWindow('right');
                  }
                }}
                className={`ds-modal-win-btn hidden xl:inline-flex cursor-pointer${windowState === 'dock-right' ? ' ds-modal-win-btn--active' : ''}`}
                title={windowState === 'dock-right' ? 'Återställ från höger halva' : 'Fäst på höger halva och välj fönster bredvid (Snap Assist)'}
                aria-label={windowState === 'dock-right' ? 'Återställ från höger halva' : 'Fäst på höger halva'}
                aria-pressed={windowState === 'dock-right'}
              >
                <PanelRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              if (windowState === 'dock-left' || windowState === 'dock-right') {
                snapWorkspaceWindow('none');
                setWindowState('maximized');
              } else {
                setWindowState((prev) => (prev === 'maximized' ? 'normal' : 'maximized'));
              }
            }}
            className="ds-modal-win-btn cursor-pointer"
            title={windowState === 'maximized' ? 'Återställ storlek' : 'Maximera fönster'}
            aria-label={windowState === 'maximized' ? 'Återställ storlek' : 'Maximera fönster'}
          >
            {windowState === 'maximized' ? (
              <Minimize2 className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            onClick={handleWindowClose}
            className="ds-modal-win-btn ds-modal-win-close cursor-pointer"
            title="Stäng fönster"
            aria-label="Stäng fönster"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      <IconActionButton action="help"
        type="button"
        className={`ds-icon-btn ${helpOpen ? 'ds-btn-primary' : 'ds-btn-secondary'} ds-detail-help-btn absolute top-4 z-20 cursor-pointer${reserveHelpSpace ? ' ds-detail-help-btn--reserved' : ''}`}
        title={helpOpen ? 'Stäng hjälprutan' : 'Hjälp om den här dialogrutan'}
        aria-label="Hjälp om den här dialogrutan"
        aria-expanded={helpOpen}
        aria-pressed={helpOpen}
        onClick={() => setHelpOpen((v) => !v)}
      >
        <HelpCircle className="w-4 h-4" aria-hidden="true" />
      </IconActionButton>
      {helpOpen && (
        <div
          role="note"
          aria-label={`Fastighetshjälpen${helpTitle ? ` — ${helpTitle}` : ''}`}
          className="ds-detail-help-popover ds-view-enter rounded-xl border p-3.5 text-xs leading-relaxed"
        >
          <div className="flex items-start justify-between gap-2 mb-1.5">
            <div className="flex items-center gap-1.5 font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
              <HelpCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
              <span>Fastighetshjälpen{helpTitle ? ` — ${helpTitle}` : ''}</span>
            </div>
            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="ds-modal-win-btn shrink-0 cursor-pointer"
              title="Stäng hjälprutan"
              aria-label="Stäng hjälprutan"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
          <p style={{ color: 'var(--ds-ink)' }}>
            {helpText ||
              'Här ser och ändrar du uppgifterna. Viktigast först — mer information finns under utfällbara rubriker. Stäng med krysset eller Escape; osparade ändringar frågar först.'}
          </p>
          {helpContent && <div className="mt-2 pt-2 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>{helpContent}</div>}
        </div>
      )}
      {children}

      {/* Diskreta storlekshandtag på desktop i normalläge */}
      {windowState === 'normal' && (
        <>
          <div
            className="ds-modal-resize-e hidden sm:block"
            onPointerDown={startResize('e')}
            aria-hidden="true"
          />
          <div
            className="ds-modal-resize-s hidden sm:block"
            onPointerDown={startResize('s')}
            aria-hidden="true"
          />
          <div
            className="ds-modal-resize-se hidden sm:flex items-end justify-end"
            onPointerDown={startResize('se')}
            title="Dra för att ändra storlek"
            aria-hidden="true"
          />
        </>
      )}
    </div>
  );
}
