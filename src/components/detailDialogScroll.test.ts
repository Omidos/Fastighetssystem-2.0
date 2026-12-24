import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

describe('detail dialog scroll contract', () => {
  for (const component of ['WorkorderManager.tsx', 'ProjectDetail.tsx', 'PropertyRegister.tsx', 'GuidesView.tsx']) {
    it(`${component} uses the shared non-overlapping layout`, () => {
      const match = source(component).match(/<DetailDialogPanel\b[^>]*>([\s\S]*?)<\/DetailDialogPanel>/);
      expect(match).not.toBeNull();
      const parts = match![1].match(/<header\b[^>]*className="([^"]*)"[^>]*>[\s\S]*?<\/header>\s*<div\b[^>]*className="([^"]*)"/);
      expect(parts).not.toBeNull();
      expect(parts![1]).toContain('ds-detail-dialog-header');
      expect(parts![1]).not.toMatch(/\b(?:sticky|fixed|absolute|overflow-y-auto)\b/);
      expect(parts![2]).toContain('ds-detail-dialog-body');
    });
  }

  it('gives the new case form a scroll area between its heading and save controls', () => {
    const sourceFile = source('WorkorderManager.tsx');
    const form = sourceFile.slice(sourceFile.indexOf('{/* Create WorkOrder Modal */}'),
      sourceFile.indexOf('{orderModalOpen && selectedWo'));
    expect(form).toContain('aria-label="Uppgifter om nytt ärende"');
    expect(form).not.toMatch(/\bsticky\s+(?:top|bottom)-/);
  });

  it('does not render a clipped navigation breadcrumb on narrow viewports', () => {
    const navbar = source('Navbar.tsx');
    const crumb = navbar.slice(navbar.indexOf('Mobile menu toggle + High-contrast Breadcrumb'), navbar.indexOf('{/* Universal Search */}'));
    expect(crumb).toContain('hidden min-[480px]:flex');
  });

  it('keeps the ? help button clear of Mer and the close button', () => {
    const panel = source('DetailDialogPanel.tsx');
    const css = source('detailDialogScroll.css');
    expect(panel).toContain('ds-detail-help-btn--reserved');
    expect(panel).not.toContain('right-14');
    expect(panel).toContain('ds-detail-help-btn absolute top-4');
    // Ordning Mer, ?, X ytterst: ? vänster om krysset, jämna 6px-gap.
    expect(css).toContain('--ds-modal-gap: 6px');
    expect(css).toContain('right: calc(var(--ds-modal-edge) + var(--ds-ctl-h, 36px) + var(--ds-modal-gap))');
    expect(css).toContain('button[aria-label^="Stäng"]');
    expect(css).toContain('translateX(calc(var(--ds-ctl-h, 36px) + var(--ds-modal-gap)))');
  });

  it('property overview has no Avtal/Kopplade filer rows', () => {
    const register = source('PropertyRegister.tsx');
    expect(register).not.toContain('title="Avtal"');
    expect(register).not.toContain('title="Kopplade filer"');
  });

  it('project header exposes direct accessible actions, wraps and retains compact tabs', () => {
    const project = source('ProjectDetail.tsx');
    expect(project).toContain('reserveHelpSpace');
    expect(project).not.toContain('aria-label="Fler projektåtgärder"');
    expect(project).toContain('ds-project-action-bar');
    for (const label of ['Applicera mall', 'Duplicera projekt', 'Spara mall', 'Arkivera projekt']) expect(project).toContain(label);
    expect(project).toContain('setArchiveModalOpen(true)');
    expect(project).toContain('<LinkedReminderButton');
    expect(project).toContain('ds-detail-tabs--compact');
    expect(project).not.toContain('<span>Spara mall</span>\n            </button>\n          )}\n\n\n        </div>');
    const css = source('detailDialogScroll.css');
    expect(css).toMatch(/\.ds-detail-tabs--compact\s*{[^}]*flex-wrap: nowrap/);
  });

  it('only the outer panel scrolls on narrow or short screens', () => {
    const css = source('detailDialogScroll.css');
    expect(css).toContain('@media (max-width: 639px), (max-height: 520px)');
    expect(css).toMatch(/\.ds-detail-dialog\.ds-modal-panel\s*{[^}]*overflow-y: auto/);
    expect(css).toMatch(/\.ds-detail-dialog > \.ds-detail-dialog-header,\s*\.ds-detail-dialog > \.ds-detail-dialog-body\s*{[^}]*overflow: visible/);
    expect(css).toMatch(/\.ds-overview-card-body[\s\S]*max-height: none !important/);
  });
});

describe('mobile property detail + help chip (Omid screenshot)', () => {
  it('property tabs are compact chips, several per row, icon + short label', () => {
    const register = source('PropertyRegister.tsx');
    const css = source('detailDialogScroll.css');
    expect(register).toContain('ds-detail-tabs ds-detail-tabs--chips');
    expect(register).toContain("short: 'Taggar'");
    expect(register).toContain("short: 'Ekonomi'");
    expect(register).toContain('<TabIcon');
    expect(css).toMatch(/\.ds-detail-tabs--chips\s*{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\.ds-detail-tabs--chips \.ds-detail-tab[\s\S]*?width: auto/);
    expect(css).not.toMatch(/\.ds-detail-tabs--chips[^}]*overflow-x: auto/);
  });

  it('property header wraps with direct reminder and archive actions', () => {
    const register = source('PropertyRegister.tsx');
    const modal = register.slice(register.indexOf('LOKALKORT DETAIL MODAL'));
    expect(modal).toContain('flex flex-wrap items-center justify-between');
    const header = modal.slice(0, modal.indexOf('</header>'));
    expect(header).toContain('<LinkedReminderButton');
    expect(header).toContain('openArchivePropertyModal(selectedProperty)');
    expect(header).not.toContain('<span>Ärende</span>');
    expect(modal).not.toContain('Plats för den absoluta ?-knappen'); // plats reserveras av gemensam CSS
    expect(modal).toContain('text-lg leading-tight break-words');
    expect(modal).not.toContain('text-xl sm:text-2xl font-bold truncate');
  });

  it('help hint chip sits above the footer with safe-area', () => {
    const chip = source('HelpHintChip.tsx');
    expect(chip).toContain('3.75rem + env(safe-area-inset-bottom');
    expect(chip).toContain('env(safe-area-inset-right');
    expect(chip).not.toContain('bottom-4 right-4');
    expect(chip).toContain('Stäng tipset för gott');
  });
});
