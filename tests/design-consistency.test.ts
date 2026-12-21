import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const dialogCss = readFileSync(new URL('../src/components/detailDialogScroll.css', import.meta.url), 'utf8');
const workorders = readFileSync(new URL('../src/components/WorkorderManager.tsx', import.meta.url), 'utf8');
describe('enhetligt tema & modalordning', () => {
  it('maps legacy palette classes to design tokens on every page', () => {
    for (const token of ['--ds-accent', '--ds-ok', '--ds-warn', '--ds-danger', '--ds-radius', '--ds-shadow', '--ds-table-head-bg'])
      expect(css).toContain(token);
    expect(css).toContain('.bg-teal-600');
    expect(css).toContain('.bg-emerald-600');
    expect(css).toContain('.bg-amber-50');
    expect(css).toContain('.bg-red-600');
  });
  it('modal order is Mer, ?, X outermost with even gaps', () => {
    expect(dialogCss).toContain('--ds-modal-gap: 6px');
    expect(dialogCss).toContain('right: calc(var(--ds-modal-edge) + var(--ds-ctl-h, 36px) + var(--ds-modal-gap))');
    expect(dialogCss).toContain('button[aria-label^="Stäng"]');
    expect(dialogCss).toContain('translateX(calc(var(--ds-ctl-h, 36px) + var(--ds-modal-gap)))');
  });
  it('ärendemodalen: Stamdata & Utförande ligger längst upp, före felbeskrivning och Fastighetshjälpen', () => {
    const body = workorders.slice(workorders.indexOf('ds-detail-dialog-body'));
    const stamdata = body.indexOf('Stamdata &amp; Utförande');
    expect(stamdata).toBeGreaterThan(-1);
    expect(stamdata).toBeLessThan(body.indexOf('Beskrivning av fel'));
    expect(stamdata).toBeLessThan(body.indexOf('<FastighetshjalpenSuggestionPanel'));
    expect(stamdata).toBeLessThan(body.indexOf('Bilder & dokument'));
    for (const field of ['Prioritet (intern)', 'Ansvarig', 'Förfallodatum', 'Kostnad (kr)', 'Beställare', 'Våning / Rum', 'Inblandade'])
      expect(body.indexOf(field)).toBeGreaterThan(stamdata);
  });
});
