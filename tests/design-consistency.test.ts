import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
const dialogCss = readFileSync(new URL('../src/components/detailDialogScroll.css', import.meta.url), 'utf8');
const workorders = readFileSync(new URL('../src/components/WorkorderManager.tsx', import.meta.url), 'utf8');
const overview = readFileSync(new URL('../src/components/DashboardOverview.tsx', import.meta.url), 'utf8');
const overviewLayout = readFileSync(new URL('../src/utils/overviewLayout.ts', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const detailDialog = readFileSync(new URL('../src/components/DetailDialogPanel.tsx', import.meta.url), 'utf8');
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
  it('ärendemodalen: felbeskrivningen visas före Stamdata & Utförande', () => {
    const body = workorders.slice(workorders.indexOf('ds-detail-dialog-body'));
    const stamdata = body.indexOf('Stamdata &amp; Utförande');
    expect(stamdata).toBeGreaterThan(-1);
    const description = body.indexOf('Beskrivning av fel');
    expect(description).toBeGreaterThan(-1);
    expect(description).toBeLessThan(stamdata);
    expect(body).not.toContain('<FastighetshjalpenSuggestionPanel');
    expect(stamdata).toBeLessThan(body.indexOf('Bilder & dokument'));
    for (const field of ['Prioritet (intern)', 'Ansvarig', 'Förfallodatum', 'Kostnad (kr)', 'Beställare', 'Våning / Rum', 'Inblandade'])
      expect(body.indexOf(field)).toBeGreaterThan(stamdata);
  });
  it('visar demoärenden från start och lägger status/prio före lokal', () => {
    expect(readFileSync(new URL("../src/components/LoginGate.tsx", import.meta.url), "utf8")).toContain("startDemoApiSession('usr-demo-coord')");
    expect(overview.match(/activeUser.role !== 'coordinator' \? 'all' : 'mine'/g)).toHaveLength(2);
    expect(app).toContain("setWorkorderSubTab(isDemoRuntime() && activeUser.role !== 'coordinator' ? 'list' : 'assignments')");
    const sidebarStart = app.indexOf('<WorkspaceSidebar');
    const sidebar = app.slice(sidebarStart, app.indexOf('activeProjectsCount=', sidebarStart));
    expect(sidebar).toContain("if (isDemoRuntime()) setWorkorderSubTab(activeUser.role === 'coordinator' ? 'assignments' : 'list')");
    const cols = workorders.slice(workorders.indexOf('const woColumns'), workorders.indexOf('const woTable'));
    const keys = [...cols.matchAll(/key: '([^']+)'/g)].map((match) => match[1]);
    expect(keys.slice(0, 6)).toEqual(['_batch', 'caseNo', 'title', 'status', 'priority', 'property']);
    const title = cols.slice(cols.indexOf("key: 'title'"), cols.indexOf("key: 'status'"));
    expect(title).toContain('<button');
    expect(title).toContain('setSelectedId(w.id)');
    expect(workorders).toContain('aria-label="Sök ärenden"');
  });
  it('Fastighetshjälpen håller sig borta: bara under ? och i Verktyg, aldrig i synfältet', () => {
    // Översikten: ingen widget, ingen nod
    expect(overview).not.toContain('fastighetshjalpen');
    expect(overviewLayout).not.toContain("'fastighetshjalpen'");
    expect(app).not.toContain('fastighetshjalpenNode');
    // Ärende­modalen: förslaget bara som helpContent under ?, inte i modalens kropp
    const body = workorders.slice(workorders.indexOf('ds-detail-dialog-body'));
    expect(body).not.toContain('<FastighetshjalpenSuggestionPanel');
    expect(workorders).toContain('helpContent={(');
    expect(workorders.indexOf('<FastighetshjalpenSuggestionPanel')).toBeLessThan(workorders.indexOf('ds-detail-dialog-body'));
    // ?-hjälpen visar innehållet först när den öppnas (opt-in)
    expect(detailDialog).toContain('{helpOpen && (');
    expect(detailDialog).toContain('{helpContent &&');
    // Verktyg är hans andra hem
    expect(app).toContain('id="verktyg-fastighetshjalpen"');
  });
});
