import React, { useEffect, useState, type PropsWithChildren } from 'react';
import { UnsavedChangesDialog } from './UnsavedChangesDialog.tsx';
import { clearAllFormDrafts } from '../utils/formDrafts.ts';

const DESKTOP_MIN_W = 640;
const DESKTOP_MIN_H = 521;
const MIN_MODAL_W = 400;
const MIN_MODAL_H = 280;

const GUARD_CLOSE_EVENT = 'fastighet:guard-modal-close';

interface PendingGuardClose {
  panel: HTMLElement;
  doClose: () => void;
  canSave: boolean;
}

function isDesktopViewport(): boolean {
  return window.innerWidth >= DESKTOP_MIN_W && window.innerHeight >= DESKTOP_MIN_H;
}

function isEditOrFormModal(panel: HTMLElement): boolean {
  if (panel.getAttribute('role') === 'alertdialog') return false;
  if (panel.querySelector('input[placeholder*="Sök i hela"]')) return false;
  return (
    panel.classList.contains('ds-form-dialog') ||
    panel.tagName === 'FORM' ||
    Boolean(panel.querySelector('form')) ||
    panel.dataset.dsDirty === '1'
  );
}

function findSaveAction(panel: HTMLElement): { form?: HTMLFormElement; button?: HTMLButtonElement } {
  const form =
    panel.tagName === 'FORM'
      ? (panel as HTMLFormElement)
      : panel.querySelector<HTMLFormElement>('form');
  if (form) return { form };

  const submitBtn = panel.querySelector<HTMLButtonElement>('button[type="submit"]:not([disabled])');
  if (submitBtn) return { button: submitBtn };

  const saveBtn = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:not([disabled])')).find((btn) => {
    const label = (btn.textContent || btn.getAttribute('aria-label') || '').trim().toLowerCase();
    return label === 'spara' || label.startsWith('spara ') || label.startsWith('skapa ');
  });
  if (saveBtn) return { button: saveBtn };

  return {};
}

function pulseModalFeedback(panel: HTMLElement): void {
  panel.classList.remove('ds-modal-shake');
  void panel.offsetWidth;
  panel.classList.add('ds-modal-shake');
  window.setTimeout(() => panel.classList.remove('ds-modal-shake'), 240);
}

/**
 * Gemensam stängningsvakt för alla modaler: om användaren har osparade ändringar
 * visas frågan Spara / Kasta ändringar / Fortsätt redigera.
 */
export function requestGuardedModalClose(panel: HTMLElement | null, doClose: () => void): void {
  if (!panel || panel.dataset.dsDirty !== '1') {
    doClose();
    return;
  }
  const saveTarget = findSaveAction(panel);
  const canSave = Boolean(saveTarget.form || saveTarget.button);
  window.dispatchEvent(
    new CustomEvent<PendingGuardClose>(GUARD_CLOSE_EVENT, {
      detail: { panel, doClose, canSave },
    })
  );
}

function svgIcon(paths: string): string {
  return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

const ICON_GRIP = svgIcon('<circle cx="9" cy="9" r="1"/><circle cx="15" cy="9" r="1"/><circle cx="9" cy="15" r="1"/><circle cx="15" cy="15" r="1"/>');
const ICON_RESET = svgIcon('<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>');
const ICON_HELP = svgIcon('<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>');
const ICON_MAX = svgIcon('<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>');
const ICON_UNMAX = svgIcon('<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>');
const ICON_CLOSE = svgIcon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>');

function triggerUnderlyingModalClose(panel: HTMLElement): void {
  const existingClose = panel.querySelector<HTMLButtonElement>(
    'button[aria-label^="Stäng"]:not(.ds-modal-win-close):not(.ds-generic-help-close), button[title^="Stäng"]:not(.ds-modal-win-close):not(.ds-generic-help-close)'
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
}

/**
 * Ger ALLA .ds-modal-panel i hela systemet (t.ex. Passage & Larm-inventering,
 * Fastighetsägare, Ekonomi, Skapa ärende, Ny lokal, Profil m.fl.) exakt samma
 * fönsterlist med dra-för-att-flytta, manuell storleksändring samt [?], Maximera
 * och [×] på samma nivå längst upp till höger.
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

  let mode: 'normal' | 'maximized' = 'normal';
  let offsetX = 0;
  let offsetY = 0;
  let customW: number | null = null;
  let customH: number | null = null;
  let helpOpen = false;

  const bar = document.createElement('div');
  bar.className = 'ds-modal-window-bar ds-generic-window-bar flex items-center justify-between gap-2 px-2.5 select-none shrink-0';
  bar.title = 'Dra för att flytta · Dubbelklicka för att maximera';

  const leftWrap = document.createElement('div');
  leftWrap.className = 'hidden sm:flex items-center gap-1.5 min-w-0';
  leftWrap.style.color = 'var(--ds-muted)';
  leftWrap.innerHTML = ICON_GRIP;

  const actions = document.createElement('div');
  actions.className = 'flex items-center gap-1.5 sm:gap-1 ml-auto shrink-0';

  const mkBtn = (html: string, title: string, extraClass = '') => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `ds-modal-win-btn cursor-pointer ${extraClass}`.trim();
    b.title = title;
    b.setAttribute('aria-label', title);
    b.innerHTML = html;
    return b;
  };

  const resetBtn = mkBtn(ICON_RESET, 'Återställ storlek och position', 'hidden sm:inline-flex');
  resetBtn.style.display = 'none';
  const helpBtn = mkBtn(ICON_HELP, 'Hjälp om den här dialogrutan');
  const maxBtn = mkBtn(ICON_MAX, 'Maximera fönster', 'hidden sm:inline-flex');
  const closeBtn = mkBtn(ICON_CLOSE, 'Stäng fönster', 'ds-modal-win-close');

  // Flytande skuggad hjälpruta (samma som i DetailDialogPanel)
  const helpPopover = document.createElement('div');
  helpPopover.setAttribute('role', 'note');
  helpPopover.className = 'ds-detail-help-popover ds-view-enter rounded-xl border p-3.5 text-xs leading-relaxed';
  helpPopover.style.display = 'none';
  const headingText = panel.querySelector('h1, h2, h3, h4')?.textContent?.trim() || 'Dialogruta';
  helpPopover.innerHTML = `
    <div class="flex items-start justify-between gap-2 mb-1.5">
      <div class="flex items-center gap-1.5 font-semibold" style="color: var(--ds-ink-strong)">
        <span style="color: var(--ds-accent); display: inline-flex">${ICON_HELP}</span>
        <span>Fastighetshjälpen — ${headingText.replace(/</g, '&lt;')}</span>
      </div>
      <button type="button" class="ds-modal-win-btn shrink-0 cursor-pointer ds-generic-help-close" title="Stäng hjälprutan" aria-label="Stäng hjälprutan">${ICON_CLOSE}</button>
    </div>
    <p style="color: var(--ds-ink)">Här visar eller redigerar du uppgifterna. Du kan flytta fönstret i listen högst upp, ändra storlek i kanterna, maximera eller stänga med krysset eller Escape. Osparade ändringar frågar innan stängning.</p>
  `;
  helpPopover.querySelector('.ds-generic-help-close')?.addEventListener('click', (e) => {
    e.stopPropagation();
    helpOpen = false;
    syncHelp();
  });

  const syncHelp = () => {
    helpPopover.style.display = helpOpen ? 'block' : 'none';
    helpBtn.classList.toggle('ds-modal-win-btn--active', helpOpen);
    helpBtn.setAttribute('aria-expanded', String(helpOpen));
    helpBtn.setAttribute('aria-pressed', String(helpOpen));
  };

  helpBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    helpOpen = !helpOpen;
    syncHelp();
  });

  const syncVisuals = () => {
    const customized = mode !== 'normal' || offsetX !== 0 || offsetY !== 0 || customW !== null || customH !== null;
    resetBtn.style.display = customized ? 'inline-flex' : 'none';
    maxBtn.innerHTML = mode === 'maximized' ? ICON_UNMAX : ICON_MAX;
    maxBtn.title = mode === 'maximized' ? 'Återställ storlek' : 'Maximera fönster';
    maxBtn.setAttribute('aria-label', maxBtn.title);

    panel.classList.toggle('ds-generic-windowed--maximized', mode === 'maximized');

    if (mode === 'normal') {
      panel.style.width = customW ? `${customW}px` : '';
      panel.style.maxWidth = customW ? 'calc(100vw - 24px)' : '';
      panel.style.height = customH ? `${customH}px` : '';
      panel.style.maxHeight = customH ? 'calc(100dvh - 24px)' : '';
      panel.style.transform = offsetX !== 0 || offsetY !== 0 ? `translate3d(${offsetX}px, ${offsetY}px, 0)` : '';
    } else {
      panel.style.width = '';
      panel.style.maxWidth = '';
      panel.style.height = '';
      panel.style.maxHeight = '';
      panel.style.transform = '';
    }
  };

  resetBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    mode = 'normal';
    offsetX = 0;
    offsetY = 0;
    customW = null;
    customH = null;
    syncVisuals();
  });

  maxBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    mode = mode === 'maximized' ? 'normal' : 'maximized';
    syncVisuals();
  });

  closeBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    requestGuardedModalClose(panel, () => triggerUnderlyingModalClose(panel));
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
    if (mode !== 'normal') mode = 'normal';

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
    mode = mode === 'maximized' ? 'normal' : 'maximized';
    syncVisuals();
  });

  actions.append(resetBtn, helpBtn, maxBtn, closeBtn);
  bar.append(leftWrap, actions);

  panel.insertBefore(helpPopover, panel.firstChild);
  panel.insertBefore(bar, panel.firstChild);

  const makeResizer = (dir: 'e' | 's' | 'se', cls: string) => {
    const h = document.createElement('div');
    h.className = dir === 'se' ? `${cls} hidden sm:flex items-end justify-end` : `${cls} hidden sm:block`;
    h.setAttribute('aria-hidden', 'true');
    if (dir === 'se') h.title = 'Dra för att ändra storlek';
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

/**
 * Ger enhetlig fönsterhantering och skydd mot oavsiktlig stängning (klick utanför
 * samt fråga om spara/kasta osparade ändringar) på alla .ds-modal-panel i hela appen.
 */
export const SplitWorkspaceShell: React.FC<PropsWithChildren> = ({ children }) => {
  const [pendingClose, setPendingClose] = useState<PendingGuardClose | null>(null);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const scan = () => {
      document.querySelectorAll<HTMLElement>('.ds-modal-panel').forEach(enhanceGenericModalPanel);
    };
    scan();
    const observer = new MutationObserver(scan);
    observer.observe(document.body, { childList: true, subtree: true });

    // Spåra om användaren redigerat något fält i en modal
    const markDirty = (event: Event) => {
      if (!event.isTrusted) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (target.tagName !== 'INPUT' && target.tagName !== 'TEXTAREA' && target.tagName !== 'SELECT') return;
      if (target instanceof HTMLInputElement) {
        if (target.type === 'search' || (target.placeholder && /sök/i.test(target.placeholder))) return;
      }
      const panel = target.closest<HTMLElement>('.ds-modal-panel');
      if (!panel || panel.getAttribute('role') === 'alertdialog') return;
      panel.dataset.dsDirty = '1';
    };

    const clearDirtyOnSubmit = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const panel = target?.closest<HTMLElement>('.ds-modal-panel');
      if (panel) panel.dataset.dsDirty = '0';
    };

    const keepDirtyOnInvalid = (event: Event) => {
      const target = event.target as HTMLElement | null;
      const panel = target?.closest<HTMLElement>('.ds-modal-panel');
      if (panel) panel.dataset.dsDirty = '1';
    };

    // Spärra oavsiktligt klick utanför modalen när användaren skapar/redigerar
    const blockBackdropClose = (event: Event) => {
      const target = event.target as HTMLElement | null;
      if (!target || !target.classList.contains('ds-modal-backdrop')) return;
      const panel = target.querySelector<HTMLElement>(':scope > .ds-modal-panel');
      if (!panel) return;
      if (isEditOrFormModal(panel)) {
        event.preventDefault();
        event.stopPropagation();
        if (event.type === 'click') {
          pulseModalFeedback(panel);
        }
      }
    };

    // Bevaka Escape när det finns osparade ändringar i översta modalen
    const guardEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // Låt alertdialog (t.ex. Osparade ändringar / Ta bort) hantera Escape själv
      if (document.querySelector('[role="alertdialog"]')) return;
      const panels = Array.from(document.querySelectorAll<HTMLElement>('.ds-modal-panel')).filter(
        (p) => p.getAttribute('role') !== 'alertdialog'
      );
      const topPanel = panels[panels.length - 1];
      if (!topPanel || topPanel.dataset.dsDirty !== '1') return;
      event.preventDefault();
      event.stopPropagation();
      requestGuardedModalClose(topPanel, () => triggerUnderlyingModalClose(topPanel));
    };

    const onGuardRequest = (event: Event) => {
      const detail = (event as CustomEvent<PendingGuardClose>).detail;
      if (detail) setPendingClose(detail);
    };

    document.addEventListener('input', markDirty, true);
    document.addEventListener('change', markDirty, true);
    document.addEventListener('submit', clearDirtyOnSubmit, true);
    document.addEventListener('invalid', keepDirtyOnInvalid, true);
    document.addEventListener('mousedown', blockBackdropClose, true);
    document.addEventListener('click', blockBackdropClose, true);
    window.addEventListener('keydown', guardEscape, true);
    window.addEventListener(GUARD_CLOSE_EVENT, onGuardRequest);

    return () => {
      observer.disconnect();
      document.removeEventListener('input', markDirty, true);
      document.removeEventListener('change', markDirty, true);
      document.removeEventListener('submit', clearDirtyOnSubmit, true);
      document.removeEventListener('invalid', keepDirtyOnInvalid, true);
      document.removeEventListener('mousedown', blockBackdropClose, true);
      document.removeEventListener('click', blockBackdropClose, true);
      window.removeEventListener('keydown', guardEscape, true);
      window.removeEventListener(GUARD_CLOSE_EVENT, onGuardRequest);
    };
  }, []);

  return (
    <>
      {children}
      <UnsavedChangesDialog
        open={Boolean(pendingClose)}
        canSave={Boolean(pendingClose?.canSave)}
        onContinue={() => setPendingClose(null)}
        onDiscard={() => {
          if (!pendingClose) return;
          const { panel, doClose } = pendingClose;
          panel.dataset.dsDirty = '0';
          setPendingClose(null);
          const discardDraftBtn = Array.from(panel.querySelectorAll<HTMLButtonElement>('button')).find(
            (btn) => btn.textContent?.trim().toLowerCase() === 'kasta utkast'
          );
          if (discardDraftBtn) {
            discardDraftBtn.click();
          }
          clearAllFormDrafts();
          doClose();
        }}
        onSave={() => {
          if (!pendingClose) return;
          const { panel } = pendingClose;
          panel.dataset.dsDirty = '0';
          setPendingClose(null);
          const saveTarget = findSaveAction(panel);
          if (saveTarget.form) {
            if (typeof saveTarget.form.requestSubmit === 'function') {
              saveTarget.form.requestSubmit();
            } else {
              saveTarget.form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            }
          } else if (saveTarget.button) {
            saveTarget.button.click();
          }
        }}
      />
    </>
  );
};
