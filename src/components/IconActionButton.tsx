import React, { Children, forwardRef, isValidElement, type ButtonHTMLAttributes, type ReactElement, type ReactNode } from 'react';
import { Archive, ArchiveRestore, Bell, Pencil, Plus, Trash2, Printer, Download, Copy, HelpCircle, X, Upload, Eye, EyeOff, RefreshCw, Save, Search, RotateCcw, Share2, FolderSync, Link2, Link2Off, History, Check, Eraser, ExternalLink, Settings, FileText } from 'lucide-react';

// A single visual vocabulary for recurring actions. Navigation, form submit
// buttons, contextual links and destructive confirmation buttons remain textual.
const glyphs = {
  archive: Archive, restore: ArchiveRestore, reminder: Bell, edit: Pencil,
  add: Plus, delete: Trash2, print: Printer, export: Download, copy: Copy,
  help: HelpCircle, close: X, import: Upload, preview: Eye, hide: EyeOff,
  refresh: RefreshCw, save: Save, search: Search, reset: RotateCcw,
  share: Share2, move: FolderSync, link: Link2, unlink: Link2Off,
  history: History, check: Check, clear: Eraser, open: ExternalLink,
  settings: Settings, document: FileText,
} as const;
export type IconAction = keyof typeof glyphs;
const actionLabels: Record<IconAction, string> = {
 archive: 'Arkivera', restore: 'Återställ', reminder: 'Påminn mig', edit: 'Redigera', add: 'Lägg till', delete: 'Ta bort', print: 'Skriv ut', export: 'Exportera', copy: 'Kopiera', help: 'Hjälp', close: 'Stäng', import: 'Importera', preview: 'Förhandsgranska', hide: 'Dölj', refresh: 'Uppdatera', save: 'Spara', search: 'Sök', reset: 'Återställ', share: 'Dela', move: 'Flytta', link: 'Koppla', unlink: 'Ta bort koppling', history: 'Historik', check: 'Markera som klar', clear: 'Rensa', open: 'Öppna', settings: 'Inställningar', document: 'Dokument',
};
const fallbackGlyphLabels: Record<string,string> = { ChevronLeft:'Föregående', ChevronRight:'Nästa', ArrowLeft:'Tillbaka', ArrowRight:'Nästa', ZoomOut:'Zooma ut', ZoomIn:'Zooma in', Maximize2:'Expandera', Minimize2:'Minimera', Lock:'Lås', Unlock:'Lås upp', PanelLeftClose:'Dölj panel', PanelLeftOpen:'Visa panel', Check:'Markera som klar', CheckCircle2:'Markera som klar', History:'Historik', Eye:'Förhandsgranska', EyeOff:'Dölj', Camera:'Ta bild', CopyPlus:'Duplicera', Play:'Starta', StopCircle:'Stoppa' };

type ElementProps = { children?: ReactNode; className?: string; style?: React.CSSProperties; 'aria-hidden'?: boolean | string; 'data-tooltip'?: string; size?: number | string };
function titleText(children: ReactNode): string {
  return Children.toArray(children).map(child => {
    if (typeof child === 'string' || typeof child === 'number') return String(child);
    if (isValidElement<ElementProps>(child) && (child.type === React.Fragment || (typeof child.type === 'string' && child.type !== 'svg' && !child.props['aria-hidden']))) return titleText(child.props.children);
    return '';
  }).filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
}
function iconChild(children: ReactNode): ReactElement<ElementProps> | null {
  for (const child of Children.toArray(children)) {
    if (!isValidElement<ElementProps>(child)) continue;
    if (child.type === 'svg' || (typeof child.type !== 'string' && child.type !== React.Fragment)) return child;
    const inner = iconChild(child.props.children);
    if (inner) return inner;
  }
  return null;
}
function componentName(el: ReactElement<ElementProps> | null): string {
  if (!el || typeof el.type === 'string') return '';
  const type = el.type as { displayName?: string; name?: string; render?: { displayName?: string; name?: string } };
  return type.displayName || type.render?.displayName || type.name || type.render?.name || '';
}

export interface IconActionButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  action?: IconAction;
  label?: string;
  'data-tooltip'?: string;
  'data-tooltip-align'?: string;
}
/** Keep native button semantics, existing handlers, disabled states, colors and refs.
 * Existing text is read as the name rather than rendered, and never used as HTML. */
export const IconActionButton = forwardRef<HTMLButtonElement, IconActionButtonProps>(function IconActionButton({
  action, label, children, className = '', title, 'aria-label': ariaLabel, 'data-tooltip': tooltip, ...props
}, ref) {
  const visibleLabel = titleText(children);
  const existing = iconChild(children), existingName = componentName(existing);
  const fallbackLabel = action ? actionLabels[action] : fallbackGlyphLabels[existingName] || '';
  const accessibleName = ariaLabel || label || title || visibleLabel || tooltip || fallbackLabel;
  const resolvedTitle = title || tooltip || label || visibleLabel || accessibleName;
  const feedback = /Loader|Spinner/.test(existingName) || (/Check/.test(existingName) && /kopierad|kopierat|sparad|klar/i.test(visibleLabel));
  const kind = action === 'archive' && /återställ/i.test(visibleLabel || accessibleName) ? 'restore' : action;
  const Glyph = kind ? glyphs[kind] : null;
  // Preserve loading and copied states; preserve original semantic glyphs for
  // special actions such as QR, file formats, or module-specific work.
  const useOriginal = existing && (feedback || !Glyph);
  const icon = useOriginal ? React.cloneElement(existing!, { 'aria-hidden': true }) : Glyph ? <Glyph aria-hidden="true" style={existing?.props.style} className={existing?.props.className} /> : existing ? React.cloneElement(existing, { 'aria-hidden': true }) : null;
  const variant = /(?:^|\s)ds-btn-(primary|secondary|accent|danger)(?:\s|$)/.test(className) || /bg-(?:slate|rose|red|emerald|teal|blue)-[5689]00/.test(className) ? '' : 'ds-btn-secondary';
  return <button {...props} ref={ref} className={`${variant} ds-icon-btn ds-action-icon ${className}`.trim()} data-action={kind} aria-label={accessibleName || undefined} title={resolvedTitle || undefined} data-tooltip={tooltip || resolvedTitle || undefined}>{icon}</button>;
});
