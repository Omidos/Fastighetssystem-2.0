import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  insightFingerprint,
  loadIgnoredInsights,
  saveIgnoredInsights,
  visibleInsights,
} from '../src/utils/insightIgnore.ts';

const insights = [
  { id: 'triage-queue', title: '3 ärenden väntar' },
  { id: 'due-soon', title: '2 förfaller snart' },
];

describe('Fastighetshjälpen ignorera (Verktyg + frivillig widget av som standard)', () => {
  it('döljer ignorerad insikt men visar den igen när den ändras', () => {
    const ignored = [insightFingerprint(insights[0])];
    expect(visibleInsights(insights, ignored).map((i) => i.id)).toEqual(['due-soon']);
    const changed = [{ id: 'triage-queue', title: '5 ärenden väntar' }];
    expect(visibleInsights(changed, ignored)).toHaveLength(1);
  });

  it('sparar och läser valet, tål trasig lagring', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    saveIgnoredInsights(storage, ['a|1', 'a|1', 'b|2']);
    expect(loadIgnoredInsights(storage)).toEqual(['a|1', 'b|2']);
    store.set([...store.keys()][0], 'inte json');
    expect(loadIgnoredInsights(storage)).toEqual([]);
    expect(loadIgnoredInsights(null)).toEqual([]);
  });

  it('ingen banner på översikten; bor i Verktyg, frivillig widget av som standard', () => {
    const dash = readFileSync('src/components/DashboardOverview.tsx', 'utf8');
    expect(dash).not.toContain('FastighetshjalpenInsightsPanel');
    expect(dash).toContain('ramImportNode'); // frivillig widget, av som standard
    const app = readFileSync('src/App.tsx', 'utf8');
    const toolsAt = app.indexOf("currentView === 'jsonGraph'");
    expect(app.indexOf('<FastighetshjalpenInsightsPanel')).toBeGreaterThan(0);
    expect(app.indexOf('<RamImportPanel')).toBeGreaterThan(0);
    expect(app.match(/<FastighetshjalpenInsightsPanel/g)).toHaveLength(2); // Verktyg + frivillig widget
    const panels = readFileSync('src/components/FastighetshjalpenPanels.tsx', 'utf8');
    expect(panels).toContain('Ignorera alla Fastighetshjälpens insikter');
    expect(panels).toContain('Visa igen');
  });
});
