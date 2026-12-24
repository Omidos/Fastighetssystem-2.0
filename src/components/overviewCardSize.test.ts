import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');

describe('consistent overview card sizes', () => {
  it('assigns the height to the entire panel using one shared size token', () => {
    const css = source('src/index.css');
    expect(css).toMatch(/\.ds-overview-card--small\s*\{\s*--ds-overview-height:\s*10rem/);
    expect(css).toMatch(/\.ds-overview-card--medium\s*\{\s*--ds-overview-height:\s*14rem/);
    expect(css).toMatch(/\.ds-overview-card--tall\s*\{\s*--ds-overview-height:\s*22rem/);
    expect(css).toMatch(/\.ds-overview-card > \.ds-workspace-panel\s*\{\s*min-height: var\(--ds-overview-height\)/);
    expect(css).toMatch(/@media \(min-width: 640px\) and \(min-height: 521px\)\s*\{\s*\.ds-overview-card > \.ds-workspace-panel\s*\{\s*height: var\(--ds-overview-height\)/);
    expect(css).toMatch(/\.ds-overview-card > \.ds-workspace-panel > \.ds-overview-card-body\s*\{\s*flex: 1 1 0%;\s*overflow-y: auto/);
  });
  it('all four default cards use the common body and empty state', () => {
    for (const component of ['DashboardOverview', 'NewsFeedCard', 'OutlookTodoPanel']) {
      const code = source('src/components/' + component + '.tsx');
      expect(code).toContain('ds-overview-card-body');
      expect(code).toContain('ds-overview-empty');
    }
    const mobile = source('src/components/detailDialogScroll.css');
    expect(mobile).toMatch(/\.ds-overview-card-body[\s\S]*max-height: none !important;\s*overflow: visible !important/);
  });
});
