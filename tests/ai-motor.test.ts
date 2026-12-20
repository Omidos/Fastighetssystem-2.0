import { describe, expect, it } from 'vitest';
import { Fastighetshjälpen, simulateCases, evaluateEngine, sanitizeAiState } from '../src/utils/aiMotor.ts';
import {
  FilingLog, buildInsights, componentRisk, detectCostAnomalies, evaluateWorld,
  extractActionItems, forecastCosts, interpretDocument, parseSwedishQuery,
  planFolderImport, runComponentQuery, simulateWorld, suggestFiling,
} from '../src/utils/aiCore.ts';
import type { Property } from '../src/types/index.ts';

describe('Fastighetshjälpen: klassificering', () => {
  const engine = new Fastighetshjälpen(simulateCases(400, 1));
  it('klarar held-out syntetiska ärenden väl över baslinje', () => {
    const r = evaluateEngine(engine, simulateCases(300, 999));
    expect(r.categoryAccuracy).toBeGreaterThan(0.85);
    expect(r.priorityWithinOne).toBeGreaterThan(0.95);
  });
  it('förklarar förslag och upptäcker dubbletter', () => {
    const s = engine.suggest({ text: 'Vattenläcka i köket, det sprutar från röret' });
    expect(s.category).toBe('VVS');
    expect(s.priority).toBe(1);
    expect(s.explanation.rules.length + s.explanation.tokens.length).toBeGreaterThan(0);
    const dup = engine.suggest({ text: 'Lampan i korridoren blinkar' });
    expect(dup.duplicates.length).toBeGreaterThan(0);
  });
  it('är deterministisk', () => {
    const a = engine.suggest({ text: 'Hissen låter skrapande' });
    const b = engine.suggest({ text: 'Hissen låter skrapande' });
    expect(a).toEqual(b);
  });
  it('lär sig av rättelser', () => {
    const e = new Fastighetshjälpen(simulateCases(100, 5));
    const text = 'Zorblaxen i pannrummet visslar konstigt';
    const before = e.suggest({ text });
    for (let i = 0; i < 5; i++) {
      e.learn({ text, suggestedCategory: before.category, suggestedPriority: before.priority, finalCategory: 'Värme & Kyla', finalPriority: 2 });
    }
    expect(e.suggest({ text }).category).toBe('Värme & Kyla');
    expect(e.exportState().corrections).toBe(5);
    expect(sanitizeAiState(e.exportState()).corrections).toBe(5);
    expect(sanitizeAiState({ tokenCategory: { x: { VVS: 99 } } }).tokenCategory.x.VVS).toBe(6);
  });
  it('är snabb på måttlig data', () => {
    const t0 = Date.now();
    for (let i = 0; i < 100; i++) engine.suggest({ text: 'Ventilationen låter mycket i kontoret' });
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});

describe('Fastighetshjälpen som kärna', () => {
  const world = simulateWorld(7);
  it('komponentrisk stiger med ålder och dåligt skick', () => {
    const base = world.components[0];
    const young = componentRisk({ ...base, installationYear: 2024, lifespanYears: 30, condition: 5 });
    const old = componentRisk({ ...base, installationYear: 1990, lifespanYears: 25, condition: 1 });
    expect(old.riskScore).toBeGreaterThan(young.riskScore);
    expect(old.level).toBe('kritisk');
  });
  it('förstår svensk sökfråga', () => {
    const q = parseSwedishQuery('visa hissar äldre än 20 år i centrum');
    expect(q.kind).toBe('Hiss');
    expect(q.olderThanYears).toBe(20);
    const hits = runComponentQuery(world.components, world.properties, q, new Date('2026-01-01'));
    expect(hits.every((c) => c.kind === 'Hiss')).toBe(true);
  });
  it('hittar kostnadsavvikelser och prognostiserar', () => {
    expect(detectCostAnomalies(world.costs).length).toBeGreaterThan(0);
    expect(forecastCosts(world.costs, 12)).toHaveLength(12);
  });
  it('tolkar avtal och ritningar med fält', () => {
    const avtal = interpretDocument({ fileName: 'hyresavtal.pdf', text: 'Hyresavtal hyresvärd: Exempel AB hyresgäst: Café AB. Hyra 12000 kr. Uppsägningstid: 9 månader. Indexklausul KPI. 2026-01-01 till 2029-12-31.' });
    expect(avtal.kind).toBe('Hyresavtal');
    expect(avtal.fields.parties.length).toBeGreaterThanOrEqual(2);
    expect(avtal.fields.endDate).toBe('2029-12-31');
    expect(avtal.fields.indexClause).toBe(true);
    const ritning = interpretDocument({ fileName: 'plan.pdf', text: 'Planritning plan 2. Skala 1:100. Rev B.' });
    expect(ritning.kind).toBe('Planritning');
    expect(ritning.fields.scale).toBe('1:100');
    expect(ritning.fields.revision).toBe('B');
  });
  it('autosorterar med granskningskö, dubbletter och ångra — utan att skriva filer', () => {
    const plan = planFolderImport(world.files, world.properties);
    expect(plan.some((p) => p.status === 'dubblett')).toBe(true);
    expect(plan.some((p) => p.status === 'ostödd')).toBe(true);
    const log = new FilingLog();
    const rec = log.file({ filePath: 'a.pdf', destination: 'Fastighet Eken / Hyresavtal', by: 'test' });
    expect(log.active()).toHaveLength(1);
    log.undo(rec.id);
    expect(log.active()).toHaveLength(0);
    const ev = evaluateWorld(world);
    expect(ev.kindAccuracy).toBeGreaterThan(0.85);
    expect(ev.filingAccuracy).toBeGreaterThan(0.85);
  });
  it('insikter och mötesåtgärder', () => {
    const insights = buildInsights({ workorders: [], components: world.components, properties: world.properties, costs: world.costs });
    expect(insights.length).toBeGreaterThan(0);
    const actions = extractActionItems('Anna ska beställa filter senast 2027-01-15. Mötet var bra.');
    expect(actions[0].owner).toBe('Anna');
    expect(actions[0].due).toBe('2027-01-15');
  });
  it('sorteringsförslag kräver granskning vid okänd fastighet', () => {
    const props = world.properties as Property[];
    const s = suggestFiling({ fileName: 'hyresavtal.pdf', text: 'Hyresavtal hyra uppsägningstid' }, props);
    expect(s.needsReview).toBe(true);
  });
});

describe('Fastighetshjälpen: inlärd state i samma databas', () => {
  it('persisterar via moduleConfig, exporteras och kan nollställas', async () => {
    const { api, clearMemoryApiSession, startVaultApiSession } = await import('../src/services/api.ts');
    const { buildInitialBundle } = await import('../src/utils/fastighetDomain.ts');
    const { mkUser } = await import('./helpers.ts');
    const { emptyAiState } = await import('../src/utils/aiMotor.ts');
    const { generateSqlMigration } = await import('../src/utils/sqlMigration.ts');
    const bundle = buildInitialBundle({ includeBaseData: false });
    const user = mkUser('admin');
    bundle.data.users = [user];
    startVaultApiSession(bundle, user.id);
    try {
      const engine = new Fastighetshjälpen(simulateCases(50, 3));
      const learned = engine.learn({
        text: 'Kranen droppar', suggestedCategory: 'Övrigt', suggestedPriority: 3,
        finalCategory: 'VVS', finalPriority: 2,
      });
      const saved = await api.updateModuleConfig({ aiState: learned });
      expect(saved.aiState?.corrections).toBe(1);
      const exported = await api.getBackup();
      expect(exported.data.moduleConfig?.aiState?.corrections).toBe(1);
      const sql = generateSqlMigration(exported, 'postgresql');
      expect(sql).toContain('ai_learned_state');
      // Återställning (simulerad omstart/migrering) behåller inlärningen.
      await api.restoreBackup(exported, ['all']);
      const cfg = await api.getModuleConfig();
      expect(cfg.aiState?.corrections).toBe(1);
      const reset = await api.updateModuleConfig({ aiState: emptyAiState() });
      expect(reset.aiState?.corrections).toBe(0);
    } finally {
      clearMemoryApiSession();
    }
  });
});
