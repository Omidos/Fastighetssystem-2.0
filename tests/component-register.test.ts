import { beforeEach, describe, expect, it } from 'vitest';
import type { BackupBundle, PropertyComponent } from '../src/types/index.ts';
import { memoryDriver } from '../src/services/memoryDriver.ts';
import {
  applyComponentReplacement,
  buildMaintenanceForecast,
  componentDueStatus,
  componentDueYear,
  demoSeedComponents,
  validateComponentInput,
} from '../src/utils/componentPlan.ts';
import { canAccessRegister, isRegisterKind, normalizeRegisters } from '../src/utils/registerStore.ts';
import { buildDemoBundle } from '../src/utils/fastighetDomain.ts';
import { mkProperty, mkUser } from './helpers.ts';

const mkComponent = (overrides: Partial<PropertyComponent> = {}): PropertyComponent => ({
  id: 'komp-1',
  propertyId: 'prop-a',
  name: 'Takbeläggning',
  kind: 'Tak',
  installationYear: 2000,
  lifespanYears: 30,
  replacementCostSek: 1_000_000,
  condition: 3,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...overrides,
});

describe('Komponentregister: åtgärdsår och status', () => {
  it('räknar åtgärdsår som installationsår + livslängd', () => {
    expect(componentDueYear(mkComponent())).toBe(2030);
    expect(componentDueYear(mkComponent({ installationYear: 1995, lifespanYears: 25 }))).toBe(2020);
  });

  it('klassar förfallet, nära förestående och senare', () => {
    expect(componentDueStatus(mkComponent({ installationYear: 1990, lifespanYears: 30 }), 2026)).toBe('overdue');
    expect(componentDueStatus(mkComponent({ installationYear: 2000, lifespanYears: 27 }), 2026)).toBe('due-soon');
    expect(componentDueStatus(mkComponent({ installationYear: 2000, lifespanYears: 26 }), 2026)).toBe('due-soon');
    expect(componentDueStatus(mkComponent({ installationYear: 2020, lifespanYears: 30 }), 2026)).toBe('ok');
  });
});

describe('Underhållsplan: 10-årsprognos', () => {
  const components = [
    mkComponent({ id: 'overdue-1', name: 'Gammalt tak', installationYear: 1990, lifespanYears: 30, replacementCostSek: 500_000 }),
    mkComponent({ id: 'overdue-2', name: 'Gammal hiss', kind: 'Hiss', propertyId: 'prop-b', installationYear: 1995, lifespanYears: 25, replacementCostSek: 300_000 }),
    mkComponent({ id: 'y2026', name: 'Ventilation', kind: 'Ventilation', installationYear: 2006, lifespanYears: 20, replacementCostSek: 200_000 }),
    mkComponent({ id: 'y2028a', name: 'Fasad', kind: 'Fasad', installationYear: 1988, lifespanYears: 40, replacementCostSek: 800_000 }),
    mkComponent({ id: 'y2028b', name: 'Fönster', kind: 'Fönster', propertyId: 'prop-b', installationYear: 1998, lifespanYears: 30, replacementCostSek: 400_000 }),
    mkComponent({ id: 'y2035', name: 'Stammar', kind: 'Stammar (VVS)', installationYear: 1985, lifespanYears: 50, replacementCostSek: 2_000_000 }),
    mkComponent({ id: 'later', name: 'Nytt tak', installationYear: 2024, lifespanYears: 30, replacementCostSek: 900_000 }),
  ];

  it('grupperar per år, visar förfallet separat och summerar kostnader', () => {
    const plan = buildMaintenanceForecast(components, { fromYear: 2026, years: 10 });
    expect(plan.byYear).toHaveLength(10);
    expect(plan.byYear[0].year).toBe(2026);
    expect(plan.byYear[9].year).toBe(2035);

    expect(plan.overdue.items.map((c) => c.id)).toEqual(['overdue-1', 'overdue-2']);
    expect(plan.overdue.costSek).toBe(800_000);

    expect(plan.byYear[0].items.map((c) => c.id)).toEqual(['y2026']);
    expect(plan.byYear[0].costSek).toBe(200_000);
    expect(plan.byYear[2].items.map((c) => c.id).sort()).toEqual(['y2028a', 'y2028b']);
    expect(plan.byYear[2].costSek).toBe(1_200_000);
    expect(plan.byYear[9].costSek).toBe(2_000_000);
    // Tomma år finns med och kostar 0.
    expect(plan.byYear[1]).toMatchObject({ year: 2027, items: [], costSek: 0 });

    expect(plan.windowCostSek).toBe(3_400_000);
    expect(plan.totalCostSek).toBe(4_200_000);
    expect(plan.later.items.map((c) => c.id)).toEqual(['later']);
    expect(plan.later.costSek).toBe(900_000);
  });

  it('filtrerar prognosen per fastighet', () => {
    const plan = buildMaintenanceForecast(components, { fromYear: 2026, propertyId: 'prop-b' });
    expect(plan.overdue.items.map((c) => c.id)).toEqual(['overdue-2']);
    expect(plan.overdue.costSek).toBe(300_000);
    expect(plan.byYear[2].costSek).toBe(400_000);
    expect(plan.totalCostSek).toBe(700_000);
    expect(plan.later.items).toHaveLength(0);
  });

  it('hanterar tomt register', () => {
    const plan = buildMaintenanceForecast([], { fromYear: 2026 });
    expect(plan.totalCostSek).toBe(0);
    expect(plan.overdue.items).toHaveLength(0);
    expect(plan.byYear).toHaveLength(10);
  });
});

describe('Komponentregister: validering', () => {
  const valid = {
    propertyId: 'prop-a',
    name: 'Tak',
    kind: 'Tak',
    installationYear: 2010,
    lifespanYears: 30,
    replacementCostSek: 850_000,
    condition: 3,
  };

  it('godkänner giltig komponent', () => {
    expect(validateComponentInput(valid, { currentYear: 2026 })).toEqual([]);
  });

  it('nekar orimliga år, livslängd, kostnad, skick och typ', () => {
    const errors = validateComponentInput(
      {
        propertyId: '',
        name: ' ',
        kind: 'Rymdskepp',
        installationYear: 1800,
        lifespanYears: 0,
        replacementCostSek: -5,
        condition: 7,
      },
      { currentYear: 2026 }
    );
    expect(errors.length).toBeGreaterThanOrEqual(7);
    expect(errors.join(' ')).toMatch(/Installationsår/);
    expect(errors.join(' ')).toMatch(/Livslängd/);
    expect(errors.join(' ')).toMatch(/Schablonkostnad/);
    expect(errors.join(' ')).toMatch(/Skick/);
  });

  it('nekar framtida installationsår och för lång livslängd', () => {
    expect(
      validateComponentInput({ ...valid, installationYear: 2040 }, { currentYear: 2026 }).join(' ')
    ).toMatch(/Installationsår/);
    expect(
      validateComponentInput({ ...valid, lifespanYears: 500 }, { currentYear: 2026 }).join(' ')
    ).toMatch(/Livslängd/);
    expect(
      validateComponentInput({ ...valid, replacementCostSek: Number.NaN }, { currentYear: 2026 }).join(' ')
    ).toMatch(/Schablonkostnad/);
  });

  it('validerar bara skickade fält vid partiell uppdatering', () => {
    expect(validateComponentInput({ condition: 4 }, { partial: true })).toEqual([]);
    expect(validateComponentInput({ condition: 9 }, { partial: true })).toHaveLength(1);
    expect(validateComponentInput({}, { partial: true })).toEqual([]);
  });
});

describe('Komponentregister: utbyte/renovering', () => {
  it('uppdaterar installationsår, behåller historik och räknar om åtgärdsår', () => {
    const before = mkComponent({ installationYear: 1990, lifespanYears: 30, condition: 2 });
    expect(componentDueYear(before)).toBe(2020);

    const after = applyComponentReplacement(before, {
      year: 2026,
      replacementCostSek: 1_300_000,
      lifespanYears: 35,
      note: 'Omlagt papptak',
      actor: 'Förvaltaren',
      date: '2026-06-01',
    });
    expect(after.installationYear).toBe(2026);
    expect(after.replacementCostSek).toBe(1_300_000);
    expect(after.lifespanYears).toBe(35);
    expect(after.condition).toBe(5);
    expect(componentDueYear(after)).toBe(2061);
    expect(after.history).toHaveLength(1);
    expect(after.history?.[0]).toMatchObject({
      date: '2026-06-01',
      by: 'Förvaltaren',
      previousInstallationYear: 1990,
    });
    expect(after.history?.[0].text).toMatch(/Utbytt\/renoverad 2026/);
    // Originalet rörs inte.
    expect(before.installationYear).toBe(1990);
    expect(before.history).toBeUndefined();

    // Prognosen flyttar åtgärden ur förfallet.
    const plan = buildMaintenanceForecast([after], { fromYear: 2026 });
    expect(plan.overdue.items).toHaveLength(0);
    expect(plan.later.items).toHaveLength(1);
  });

  it('nekar ogiltigt utbytesår', () => {
    expect(() => applyComponentReplacement(mkComponent(), { year: 1800 })).toThrow(/Installationsår/);
  });
});

describe('Komponentregister: lagring i demoläge (memoryDriver)', () => {
  const seed = (): BackupBundle => ({
    version: 3,
    exportedAt: '2026-01-01T00:00:00Z',
    app: 'Test',
    counts: {},
    data: {
      properties: [
        mkProperty({ id: 'prop-a', name: 'Ängsgården' }),
        mkProperty({ id: 'prop-b', name: 'Solrosen' }),
      ],
      registers: { maintenances: [], contracts: [], depreciationClasses: [], spareParts: [], components: [] },
    },
  });

  beforeEach(() => {
    memoryDriver.loadBundle(seed());
  });

  it('skapar, uppdaterar och tar bort komponenter', () => {
    const created = memoryDriver.createRegisterItem(
      'components',
      {
        propertyId: 'prop-a',
        name: 'Personhiss A',
        kind: 'Hiss',
        location: 'Trapphus A',
        installationYear: 2001,
        lifespanYears: 25,
        replacementCostSek: 1_800_000,
        condition: 3,
      },
      'Förvaltaren'
    );
    expect(created.id).toMatch(/^komp-/);
    expect(created.updatedBy).toBe('Förvaltaren');
    expect(memoryDriver.getRegister('components')).toHaveLength(1);

    const updated = memoryDriver.updateRegisterItem('components', created.id, { condition: 2 });
    expect(updated.condition).toBe(2);
    expect(updated.updatedAt).toBeTruthy();

    memoryDriver.deleteRegisterItem('components', created.id);
    expect(memoryDriver.getRegister('components')).toHaveLength(0);
  });

  it('nekar komponent på okänd fastighet och ogiltiga värden', () => {
    expect(() =>
      memoryDriver.createRegisterItem('components', {
        propertyId: 'okand',
        name: 'Tak',
        kind: 'Tak',
        installationYear: 2010,
        lifespanYears: 30,
        replacementCostSek: 100_000,
        condition: 3,
      })
    ).toThrow(/befintlig fastighet/);
    expect(() =>
      memoryDriver.createRegisterItem('components', {
        propertyId: 'prop-a',
        name: 'Tak',
        kind: 'Tak',
        installationYear: 2010,
        lifespanYears: -1,
        replacementCostSek: 100_000,
        condition: 3,
      })
    ).toThrow(/Livslängd/);
    expect(memoryDriver.getRegister('components')).toHaveLength(0);
  });

  it('stoppar samtidig ändring med föråldrad expectedUpdatedAt', () => {
    const created = memoryDriver.createRegisterItem('components', {
      propertyId: 'prop-a',
      name: 'Fasad',
      kind: 'Fasad',
      installationYear: 1990,
      lifespanYears: 40,
      replacementCostSek: 2_000_000,
      condition: 3,
    });
    const first = memoryDriver.updateRegisterItem('components', created.id, {
      condition: 4,
      expectedUpdatedAt: created.updatedAt,
    });
    expect(first.condition).toBe(4);
    expect(() =>
      memoryDriver.updateRegisterItem('components', created.id, {
        condition: 1,
        expectedUpdatedAt: created.updatedAt,
      })
    ).toThrow(/ändrats av någon annan/);
    // expectedUpdatedAt lagras inte på posten.
    expect(
      (memoryDriver.getRegister('components')[0] as unknown as Record<string, unknown>).expectedUpdatedAt
    ).toBeUndefined();
  });

  it('flyttar och raderar komponenter med fastigheten', () => {
    memoryDriver.createRegisterItem('components', {
      propertyId: 'prop-a',
      name: 'Ventilation',
      kind: 'Ventilation',
      installationYear: 2006,
      lifespanYears: 20,
      replacementCostSek: 600_000,
      condition: 3,
    });
    expect(memoryDriver.getPropertyLinkCounts('prop-a').components).toBe(1);

    memoryDriver.removeProperty('prop-a', 'move', 'prop-b', 'Admin');
    expect(memoryDriver.getRegister('components')[0].propertyId).toBe('prop-b');

    memoryDriver.removeProperty('prop-b', 'delete', undefined, 'Admin');
    expect(memoryDriver.getRegister('components')).toHaveLength(0);
  });
});

describe('Komponentregister: registerkoppling och demo', () => {
  it('är ett känt register med behörigheter', () => {
    expect(isRegisterKind('components')).toBe(true);
    expect(canAccessRegister(mkUser('admin'), 'components', 'edit')).toBe(true);
    expect(canAccessRegister(mkUser('coordinator'), 'components', 'edit')).toBe(true);
    expect(canAccessRegister(mkUser('viewer'), 'components', 'edit')).toBe(false);
    expect(normalizeRegisters(undefined).components).toEqual([]);
    expect(normalizeRegisters({}).components).toEqual([]);
  });

  it('demoseed ger förfallna och kommande åtgärder på demofastigheter', () => {
    const now = new Date().toISOString();
    const year = new Date(now).getFullYear();
    const seed = demoSeedComponents(now);
    expect(seed.length).toBeGreaterThanOrEqual(10);
    expect(seed.every((c) => /^demo-prop-[1-6]$/.test(c.propertyId))).toBe(true);
    expect(validateComponentInput(seed[0], { currentYear: year })).toEqual([]);

    const plan = buildMaintenanceForecast(seed, { fromYear: year, years: 10 });
    expect(plan.overdue.items.length).toBeGreaterThanOrEqual(1);
    expect(plan.windowCostSek).toBeGreaterThan(0);
    expect(plan.totalCostSek).toBeGreaterThan(plan.windowCostSek);
  });

  it('demobundeln innehåller komponenter kopplade till befintliga fastigheter', () => {
    const bundle = buildDemoBundle();
    const components = bundle.data.registers?.components || [];
    const propertyIds = new Set((bundle.data.properties || []).map((p) => p.id));
    expect(components.length).toBeGreaterThanOrEqual(10);
    expect(components.every((c) => propertyIds.has(c.propertyId))).toBe(true);
  });
});
