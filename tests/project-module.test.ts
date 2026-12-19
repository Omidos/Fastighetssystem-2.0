import { describe, expect, it } from 'vitest';
import {
  buildProjectChecklist,
  checklistProgress,
  costOfDoingNothing,
  rankProjectProperties,
  suggestEtapp,
  supplierFollowUpSummary,
  warrantyStatus,
  PROJECT_PHASES,
} from '../src/utils/projectModule.ts';
import { buildInsights } from '../src/utils/aiCore.ts';
import type { Project, WorkOrder } from '../src/types/index.ts';

const wo = (propertyId: string, title: string, priority: 1 | 2 | 3 = 2): WorkOrder =>
  ({
    id: Math.random().toString(36),
    propertyId,
    title,
    description: '',
    faultCategory: 'Dörr & Passage',
    priority,
    createdAt: new Date().toISOString(),
  }) as WorkOrder;

describe('projektmodul', () => {
  it('skapar färdig checklista med alla faser och säkerhetsregeln', () => {
    const checklist = buildProjectChecklist();
    const phases = [...new Set(checklist.items.map((i) => i.phase))];
    expect(phases).toEqual([...PROJECT_PHASES]);
    expect(checklist.items.some((i) => i.title.includes('får inte stå öppen'))).toBe(true);
    expect(checklist.items.some((i) => i.title.includes('vaktbolag och chefstöd'))).toBe(true);
    expect(checklist.items.some((i) => i.title.includes('Slutbesiktning'))).toBe(true);
    expect(checklist.items.some((i) => i.title.includes('aldrig betalas två gånger'))).toBe(true);
  });

  it('räknar framsteg och nästa steg', () => {
    const checklist = buildProjectChecklist();
    checklist.items[0].done = true;
    checklist.items[1].done = true;
    const progress = checklistProgress({ checklists: [checklist] });
    expect(progress.done).toBe(2);
    expect(progress.nextItem?.title).toBe(checklist.items[2].title);
    expect(progress.currentPhase).toBe('Behov');
  });

  it('beräknar kostnad för att inte åtgärda och återbetalningstid', () => {
    const ranked = rankProjectProperties(
      ['a', 'b'],
      [wo('a', 'Dörren låser inte', 1), wo('a', 'Dörr står öppen'), wo('b', 'Lampa trasig')]
    );
    expect(ranked[0].propertyId).toBe('a');
    expect(ranked[0].acuteCostPerYearSek).toBe(2 * (1400 + 750));
    const cost = costOfDoingNothing(ranked, 21500, 5);
    expect(cost.perYearSek).toBe(3 * 2150);
    expect(cost.paybackYears).toBe(3.3);
    expect(cost.savingSek).toBe(3 * 2150 * 5 - 21500);
  });

  it('föreslår etapp 1 inom budget, resten senare', () => {
    const ranked = rankProjectProperties(['a', 'b', 'c'], [wo('c', 'Larm piper', 1), wo('c', 'Dörr låser inte', 1), wo('b', 'Dörr kärvar')]);
    const etapp = suggestEtapp(ranked, 200000, 100000);
    expect(etapp.etapp1).toEqual(['c', 'b']);
    expect(etapp.later).toEqual(['a']);
    expect(etapp.etapp1CostSek).toBe(200000);
  });

  it('bevakar garantitid', () => {
    const today = new Date('2026-12-20T00:00:00');
    expect(warrantyStatus(undefined, today).state).toBe('ingen');
    expect(warrantyStatus('2028-01-01', today).state).toBe('aktiv');
    expect(warrantyStatus('2027-02-01', today).state).toBe('löper-ut-snart');
    expect(warrantyStatus('2026-01-01', today).state).toBe('utgången');
  });

  it('sammanfattar leverantörsuppföljning och ger garantiinsikt', () => {
    const project = {
      id: 'p1',
      name: 'Byte dörrautomatik',
      warrantyEndDate: '2027-02-01',
      supplierBids: [{ id: 'b1', supplierName: 'Exempel Passage AB', chosen: true }],
      followUp: {
        supplierNotes: [
          { supplierName: 'Exempel Passage AB', problems: 2, warrantyCases: 1, agreementFollowed: false, note: 'Får fixa det.' },
        ],
      },
    } as Project;
    const summary = supplierFollowUpSummary(project);
    expect(summary[0]).toMatchObject({ problems: 2, warrantyCases: 1, agreementFollowed: false });
    const insights = buildInsights({
      workorders: [],
      components: [],
      properties: [],
      projects: [project],
      now: new Date('2026-12-20T00:00:00'),
    });
    expect(insights.some((i) => i.module === 'Projekt' && i.title.includes('Garanti'))).toBe(true);
  });
});
