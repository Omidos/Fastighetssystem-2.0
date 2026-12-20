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

  it('only the outer panel scrolls on narrow or short screens', () => {
    const css = source('detailDialogScroll.css');
    expect(css).toContain('@media (max-width: 639px), (max-height: 520px)');
    expect(css).toMatch(/\.ds-detail-dialog\.ds-modal-panel\s*{[^}]*overflow-y: auto/);
    expect(css).toMatch(/\.ds-detail-dialog > \.ds-detail-dialog-header,\s*\.ds-detail-dialog > \.ds-detail-dialog-body\s*{[^}]*overflow: visible/);
    expect(css).toMatch(/\.ds-overview-card-body[\s\S]*max-height: none !important/);
  });
});
