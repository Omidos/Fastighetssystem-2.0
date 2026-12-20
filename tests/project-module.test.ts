import { describe, expect, it } from 'vitest';
import {
  blockedItems,
  buildChecklistForProjectType,
  buildProjectChecklist,
  buildRelocationChecklist,
  changeLogSummary,
  checklistProgress,
  costOfDoingNothing,
  evaluateItemAction,
  needsAnalysisApproved,
  needsAnalysisComplete,
  needsChangeRequiresLog,
  rankProjectProperties,
  suggestEtapp,
  supplierFollowUpSummary,
  warrantyStatus,
  PROJECT_PHASES,
  RELOCATION_PHASES,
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

describe('flytt-/startchecklista med beroenden och ändringslogg', () => {
  it('skapar faser i rätt ordning med roller och beroenden', () => {
    const checklist = buildRelocationChecklist('flytt');
    const phases = [...new Set(checklist.items.map((i) => i.phase))];
    expect(phases).toEqual([...RELOCATION_PHASES]);
    const passage = checklist.items.find((i) => i.phase === 'Passage');
    expect(passage?.dependsOnPhase).toBe('Bygg/ombyggnad');
    expect(passage?.responsible).toBe('Passageleverantör');
    expect(checklist.items.find((i) => i.phase === 'IT/nätverk')?.dependsOnPhase).toBe('Bygg/ombyggnad');
    expect(checklist.items.some((i) => i.title.includes('Täta avstämningar'))).toBe(true);
    expect(buildChecklistForProjectType('Ny verksamhet/fastighet (start)').templateId).toBe('ny-verksamhet-start');
    expect(buildChecklistForProjectType('Dörrautomatik').templateId).toBe('projektchecklista-standard');
  });

  it('blockerar IT/passage tills bygget är klart', () => {
    const checklist = buildRelocationChecklist('start');
    const blocked = blockedItems(checklist.items);
    expect(blocked.some((b) => b.item.phase === 'Passage' && b.reason.includes('Väntar på: Bygg/ombyggnad'))).toBe(true);
    const passage = checklist.items.find((i) => i.phase === 'Passage')!;
    const denied = evaluateItemAction(checklist.items, passage.id, 'start');
    expect(denied.ok).toBe(false);
    expect(denied.reason).toContain('Väntar på: Bygg/ombyggnad klart');
    // Bygg klart (och föregående faser) → passage får påbörjas.
    const items = checklist.items.map((i) =>
      ['Behovsanalys', 'Beslut/godkännande', 'Projektering', 'Bygg/ombyggnad'].includes(i.phase || '')
        ? { ...i, done: true, status: 'klar' as const }
        : i
    );
    const allowed = evaluateItemAction(items, passage.id, 'start');
    expect(allowed.ok).toBe(true);
    expect(allowed.items?.find((i) => i.id === passage.id)?.status).toBe('pågår');
    expect(allowed.changeEntry).toBeUndefined();
  });

  it('override kräver anledning och skapar ändringsloggpost', () => {
    const checklist = buildRelocationChecklist('flytt');
    const larm = checklist.items.find((i) => i.phase === 'Larm')!;
    const result = evaluateItemAction(checklist.items, larm.id, 'start', {
      overrideReason: 'Bygget klart i praktiken, avstämt med byggledaren',
      decidedBy: 'Lokalsamordnare',
      date: '2026-12-20',
    });
    expect(result.ok).toBe(true);
    expect(result.changeEntry?.dependencyOverride).toBe(true);
    expect(result.changeEntry?.description).toContain('Bygget klart i praktiken');
    expect(result.items?.find((i) => i.id === larm.id)?.overrideReason).toContain('avstämt');
  });

  it('behovsanalys: komplett, godkänd och ändring kräver logg', () => {
    const detail = {
      passageDoors: 3,
      entranceSolution: 'tagg' as const,
      alarmZones: '1 sektion',
      accessRights: 'Personal',
      operatingHours: 'Dygnet runt',
      securityRequirements: 'Låst dörr',
      itNeeds: 'Wi-Fi',
    };
    expect(needsAnalysisComplete(detail)).toBe(true);
    expect(needsAnalysisComplete({ passageDoors: 3 })).toBe(false);
    expect(needsAnalysisApproved(detail)).toBe(false);
    const approved = { ...detail, approvedByName: 'Exempel Chef', approvedByRole: 'Enhetschef', approvedAt: '2026-12-01' };
    expect(needsAnalysisApproved(approved)).toBe(true);
    expect(needsChangeRequiresLog(detail, { ...detail, passageDoors: 5 })).toBe(false);
    expect(needsChangeRequiresLog(approved, { ...approved, passageDoors: 5 })).toBe(true);
    expect(needsChangeRequiresLog(approved, { ...approved, entranceSolution: 'porttelefon' })).toBe(true);
    expect(needsChangeRequiresLog(approved, approved)).toBe(false);
  });

  it('ändringslogg summerar kostnad, försening och sena ändringar + Fastighetshjälpen-insikt', () => {
    const project = {
      id: 'p-flytt',
      name: 'Flytt av verksamhet (demo)',
      changeLog: [
        { id: '1', description: 'Passage 3 → 5 dörrar', decidedBy: 'Chef', date: '2026-12-02', costSek: 48000, delayDays: 5, status: 'godkänd' as const, afterNeedsApproval: true },
        { id: '2', description: 'Larm tillkommer halvvägs', decidedBy: 'Chef', date: '2026-12-10', costSek: 65000, delayDays: 7, status: 'godkänd' as const, afterNeedsApproval: true },
        { id: '3', description: 'Porttelefon i stället för tagg', decidedBy: 'Chef', date: '2026-12-18', costSek: 32000, delayDays: 4, status: 'förslag' as const, afterNeedsApproval: true },
      ],
    } as Project;
    const summary = changeLogSummary(project);
    expect(summary.approved).toBe(2);
    expect(summary.totalCostSek).toBe(113000);
    expect(summary.totalDelayDays).toBe(12);
    expect(summary.afterNeedsApproval).toBe(2);
    expect(summary.lateChanges).toBe(true);
    const insights = buildInsights({
      workorders: [], components: [], properties: [], projects: [project],
      now: new Date('2026-12-20T00:00:00'),
    });
    expect(insights.some((i) => i.module === 'Projekt' && i.title.includes('Sena ändringar'))).toBe(true);
  });
});
