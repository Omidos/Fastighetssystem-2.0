import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dismissHelpHint, shouldShowHelpHint, HELP_HINT_STORAGE_KEY } from '../src/utils/helpHint.ts';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

describe('UI-feedback: demo-notis, ikoner, hjälp', () => {
  it('help hint shows once and dismissal persists', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
    };
    expect(shouldShowHelpHint(storage)).toBe(true);
    dismissHelpHint(storage);
    expect(store.get(HELP_HINT_STORAGE_KEY)).toBe('1');
    expect(shouldShowHelpHint(storage)).toBe(false);
    expect(shouldShowHelpHint(null)).toBe(false);
  });

  it('demo intro is a small expandable notice at the bottom of overview', () => {
    const intro = read('src/components/DemoIntro.tsx');
    expect(intro).toContain('Mer info');
    expect(intro).toContain('aria-expanded');
    expect(intro).not.toContain('grid gap-3 sm:grid-cols-3');
    const dash = read('src/components/DashboardOverview.tsx');
    expect(dash.indexOf('<DemoIntro />')).toBeGreaterThan(dash.indexOf('FastighetshjalpenInsightsPanel'));
    expect(dash.lastIndexOf('<DemoIntro />')).toBeGreaterThan(dash.length - 400);
  });

  it('topbar: demo badge cannot cover menu toggle; create button is + only', () => {
    const nav = read('src/components/Navbar.tsx');
    expect(nav).toContain('pointer-events-none hidden sm:inline-flex');
    expect(nav).toContain('aria-label="Skapa nytt"');
    expect(nav).not.toContain('<span>Ny</span>');
    expect(nav).not.toContain('<span className="sm:hidden">Ny</span>');
    expect(nav).toContain('aria-label="Hjälp om sidan"');
  });

  it('dialogs and pages have on-demand Fastighetshjälpen help', () => {
    const dialog = read('src/components/DetailDialogPanel.tsx');
    expect(dialog).toContain('Hjälp om den här dialogrutan');
    expect(dialog).toContain('Fastighetshjälpen');
    const help = read('src/components/PageHelpModal.tsx');
    expect(help).toContain('Fastighetshjälpen hjälper dig');
    expect(help).toContain('Nästa steg:');
    const app = read('src/App.tsx');
    expect(app).toContain('<HelpHintChip');
  });
});
