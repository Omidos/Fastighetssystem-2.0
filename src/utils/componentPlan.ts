/**
 * Komponentregister + underhållsplan: validering, prognosberäkning och
 * utbytesflöde. Ren logik utan lagring — samma regler används av servern,
 * demoläget (memoryDriver) och gränssnittet.
 *
 * Åtgärdsår = installationsår + förväntad livslängd. Komponenter vars
 * åtgärdsår redan passerat visas som förfallna (separat, först i planen).
 */
import type {
  ComponentCondition,
  PropertyComponent,
  PropertyComponentKind,
} from '../types/index.ts';

export const COMPONENT_KINDS: PropertyComponentKind[] = [
  'Tak',
  'Fasad',
  'Fönster',
  'Hiss',
  'Ventilation',
  'Värmesystem',
  'Stammar (VVS)',
  'Elinstallation',
  'Brandlarm',
  'Övrigt',
];

/** Rimliga schabloner för livslängd per typ — förslag i formuläret, användaren kan ändra. */
export const COMPONENT_DEFAULT_LIFESPAN: Record<PropertyComponentKind, number> = {
  Tak: 30,
  Fasad: 40,
  Fönster: 30,
  Hiss: 25,
  Ventilation: 20,
  Värmesystem: 25,
  'Stammar (VVS)': 50,
  Elinstallation: 40,
  Brandlarm: 15,
  Övrigt: 20,
};

export const CONDITION_LABELS: Record<ComponentCondition, string> = {
  1: '1 – Mycket dåligt',
  2: '2 – Dåligt',
  3: '3 – Godtagbart',
  4: '4 – Gott',
  5: '5 – Mycket gott',
};

export const COMPONENT_YEAR_MIN = 1900;
export const COMPONENT_LIFESPAN_MIN = 1;
export const COMPONENT_LIFESPAN_MAX = 150;
export const COMPONENT_COST_MAX_SEK = 1_000_000_000;

export interface ComponentInput {
  propertyId?: unknown;
  occupancyId?: unknown;
  name?: unknown;
  kind?: unknown;
  location?: unknown;
  installationYear?: unknown;
  lifespanYears?: unknown;
  replacementCostSek?: unknown;
  condition?: unknown;
  notes?: unknown;
}

const isInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v);

/**
 * Validerar komponentdata. Med `partial: true` kontrolleras bara fält som
 * faktiskt skickats med (PATCH); annars krävs alla obligatoriska fält.
 * Returnerar svenska felmeddelanden (tom lista = giltigt).
 */
export function validateComponentInput(
  input: ComponentInput,
  opts: { partial?: boolean; currentYear?: number } = {}
): string[] {
  const errors: string[] = [];
  const partial = Boolean(opts.partial);
  const currentYear = opts.currentYear ?? new Date().getFullYear();
  const has = (key: keyof ComponentInput) => input[key] !== undefined;

  if (!partial || has('propertyId')) {
    if (typeof input.propertyId !== 'string' || !input.propertyId.trim()) {
      errors.push('Komponenten måste höra till en fastighet.');
    }
  }
  if (!partial || has('name')) {
    if (typeof input.name !== 'string' || !input.name.trim()) {
      errors.push('Namn krävs för komponenten.');
    } else if (input.name.trim().length > 200) {
      errors.push('Namnet får vara högst 200 tecken.');
    }
  }
  if (!partial || has('kind')) {
    if (
      typeof input.kind !== 'string' ||
      !(COMPONENT_KINDS as string[]).includes(input.kind)
    ) {
      errors.push(`Typ måste vara en av: ${COMPONENT_KINDS.join(', ')}.`);
    }
  }
  if (!partial || has('installationYear')) {
    if (
      !isInt(input.installationYear) ||
      input.installationYear < COMPONENT_YEAR_MIN ||
      input.installationYear > currentYear + 1
    ) {
      errors.push(
        `Installationsår måste vara ett heltal mellan ${COMPONENT_YEAR_MIN} och ${currentYear + 1}.`
      );
    }
  }
  if (!partial || has('lifespanYears')) {
    if (
      !isInt(input.lifespanYears) ||
      input.lifespanYears < COMPONENT_LIFESPAN_MIN ||
      input.lifespanYears > COMPONENT_LIFESPAN_MAX
    ) {
      errors.push(
        `Livslängd måste vara ett heltal mellan ${COMPONENT_LIFESPAN_MIN} och ${COMPONENT_LIFESPAN_MAX} år.`
      );
    }
  }
  if (!partial || has('replacementCostSek')) {
    const cost = input.replacementCostSek;
    if (
      typeof cost !== 'number' ||
      !Number.isFinite(cost) ||
      cost < 0 ||
      cost > COMPONENT_COST_MAX_SEK
    ) {
      errors.push(
        `Schablonkostnad måste vara ett tal mellan 0 och ${COMPONENT_COST_MAX_SEK.toLocaleString('sv-SE')} kr.`
      );
    }
  }
  if (!partial || has('condition')) {
    if (!isInt(input.condition) || input.condition < 1 || input.condition > 5) {
      errors.push('Skick måste vara ett heltal mellan 1 och 5.');
    }
  }
  for (const key of ['location', 'notes', 'occupancyId'] as const) {
    if (has(key) && input[key] !== null && typeof input[key] !== 'string') {
      errors.push(`Fältet ${key} måste vara text.`);
    }
  }
  if (typeof input.notes === 'string' && input.notes.length > 5000) {
    errors.push('Anteckningen får vara högst 5 000 tecken.');
  }
  if (typeof input.location === 'string' && input.location.length > 300) {
    errors.push('Placeringen får vara högst 300 tecken.');
  }
  return errors;
}

/** År då komponenten beräknas behöva bytas/renoveras. */
export function componentDueYear(component: Pick<PropertyComponent, 'installationYear' | 'lifespanYears'>): number {
  return component.installationYear + component.lifespanYears;
}

export type ComponentDueStatus = 'overdue' | 'due-soon' | 'ok';

export function componentDueStatus(
  component: Pick<PropertyComponent, 'installationYear' | 'lifespanYears'>,
  currentYear = new Date().getFullYear()
): ComponentDueStatus {
  const due = componentDueYear(component);
  if (due < currentYear) return 'overdue';
  if (due <= currentYear + 2) return 'due-soon';
  return 'ok';
}

export interface ForecastYear {
  year: number;
  items: PropertyComponent[];
  costSek: number;
}

export interface MaintenanceForecast {
  fromYear: number;
  /** Antal år i prognosfönstret (standard 10). */
  years: number;
  /** Förfallna komponenter (åtgärdsår före fromYear) — visas separat/först. */
  overdue: { items: PropertyComponent[]; costSek: number };
  /** Ett element per år i fönstret, även tomma år. */
  byYear: ForecastYear[];
  /** Komponenter med åtgärdsår efter prognosfönstret. */
  later: { items: PropertyComponent[]; costSek: number };
  /** Summa för förfallet + prognosfönstret (exklusive "senare"). */
  totalCostSek: number;
  /** Summa för enbart prognosfönstret. */
  windowCostSek: number;
}

const byDueThenCost = (a: PropertyComponent, b: PropertyComponent) =>
  componentDueYear(a) - componentDueYear(b) ||
  b.replacementCostSek - a.replacementCostSek ||
  a.name.localeCompare(b.name, 'sv');

/**
 * Bygger underhållsprognos grupperad per år. `propertyId` begränsar till en
 * fastighet; utan den gäller prognosen hela beståndet.
 */
export function buildMaintenanceForecast(
  components: PropertyComponent[],
  opts: { fromYear?: number; years?: number; propertyId?: string } = {}
): MaintenanceForecast {
  const fromYear = opts.fromYear ?? new Date().getFullYear();
  const years = Math.max(1, Math.min(50, Math.trunc(opts.years ?? 10)));
  const scoped = (components || []).filter(
    (c) => !opts.propertyId || c.propertyId === opts.propertyId
  );

  const overdueItems: PropertyComponent[] = [];
  const laterItems: PropertyComponent[] = [];
  const byYear: ForecastYear[] = Array.from({ length: years }, (_, i) => ({
    year: fromYear + i,
    items: [],
    costSek: 0,
  }));

  for (const component of scoped) {
    const due = componentDueYear(component);
    if (due < fromYear) {
      overdueItems.push(component);
    } else if (due >= fromYear + years) {
      laterItems.push(component);
    } else {
      const bucket = byYear[due - fromYear];
      bucket.items.push(component);
      bucket.costSek += component.replacementCostSek || 0;
    }
  }

  overdueItems.sort(byDueThenCost);
  laterItems.sort(byDueThenCost);
  for (const bucket of byYear) bucket.items.sort(byDueThenCost);

  const sum = (items: PropertyComponent[]) =>
    items.reduce((acc, c) => acc + (c.replacementCostSek || 0), 0);
  const overdueCost = sum(overdueItems);
  const windowCost = byYear.reduce((acc, y) => acc + y.costSek, 0);

  return {
    fromYear,
    years,
    overdue: { items: overdueItems, costSek: overdueCost },
    byYear,
    later: { items: laterItems, costSek: sum(laterItems) },
    totalCostSek: overdueCost + windowCost,
    windowCostSek: windowCost,
  };
}

export interface ReplaceComponentInput {
  /** År utbytet/renoveringen utfördes (blir nytt installationsår). */
  year: number;
  replacementCostSek?: number;
  lifespanYears?: number;
  condition?: ComponentCondition;
  note?: string;
  actor?: string;
  /** ISO-datum för historikposten; standard idag. */
  date?: string;
}

/**
 * Markerar en komponent som utbytt/renoverad: installationsåret uppdateras
 * (prognosen räknas om automatiskt), kostnad/livslängd/skick kan justeras
 * och åtgärden läggs till i komponentens historik. Returnerar en ny kopia.
 */
export function applyComponentReplacement(
  component: PropertyComponent,
  input: ReplaceComponentInput
): PropertyComponent {
  const errors = validateComponentInput(
    {
      installationYear: input.year,
      ...(input.replacementCostSek !== undefined
        ? { replacementCostSek: input.replacementCostSek }
        : {}),
      ...(input.lifespanYears !== undefined
        ? { lifespanYears: input.lifespanYears }
        : {}),
      ...(input.condition !== undefined ? { condition: input.condition } : {}),
    },
    { partial: true }
  );
  if (errors.length) throw new Error(errors.join(' '));

  const date = (input.date || new Date().toISOString()).slice(0, 10);
  const text =
    `Utbytt/renoverad ${input.year} (tidigare installationsår ${component.installationYear})` +
    (input.note?.trim() ? ` – ${input.note.trim()}` : '');
  return {
    ...component,
    installationYear: input.year,
    ...(input.replacementCostSek !== undefined
      ? { replacementCostSek: input.replacementCostSek }
      : {}),
    ...(input.lifespanYears !== undefined
      ? { lifespanYears: input.lifespanYears }
      : {}),
    condition: input.condition ?? 5,
    history: [
      ...(component.history || []),
      {
        date,
        text,
        ...(input.actor ? { by: input.actor } : {}),
        previousInstallationYear: component.installationYear,
      },
    ],
  };
}

/**
 * Påhittade exempelkomponenter för demoläget, kopplade till demofastigheterna
 * (demo-prop-1 … demo-prop-6). Åren räknas relativt innevarande år så att
 * demon alltid visar förfallet, nära förestående och senare åtgärder.
 */
export function demoSeedComponents(nowIso: string): PropertyComponent[] {
  const y = new Date(nowIso).getFullYear();
  const seed = (
    n: number,
    propertyId: string,
    name: string,
    kind: PropertyComponentKind,
    location: string,
    installationYear: number,
    lifespanYears: number,
    replacementCostSek: number,
    condition: ComponentCondition,
    notes: string
  ): PropertyComponent => ({
    id: `demo-komp-${n}`,
    propertyId,
    name,
    kind,
    location,
    installationYear,
    lifespanYears,
    replacementCostSek,
    condition,
    notes,
    history: [{ date: nowIso.slice(0, 10), text: 'Skapad i demoläge (påhittad exempeldata)' }],
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  return [
    seed(1, 'demo-prop-1', 'Takbeläggning, huvudbyggnad', 'Tak', 'Tak, hela byggnaden', y - 32, 30, 1_450_000, 2, 'Papptak med begynnande blåsor; åtgärd förfallen i exemplet.'),
    seed(2, 'demo-prop-1', 'Fasadputs, gatusida', 'Fasad', 'Fasad mot gatan', y - 24, 40, 2_100_000, 3, 'Sprickor vid fönsterbänkar, i övrigt godtagbart skick.'),
    seed(3, 'demo-prop-1', 'Personhiss A', 'Hiss', 'Trapphus A', y - 23, 25, 1_850_000, 3, 'Modernisering planeras inom ett par år.'),
    seed(4, 'demo-prop-2', 'Ventilationsaggregat LB01', 'Ventilation', 'Fläktrum, plan 3', y - 18, 20, 680_000, 3, 'Filter och remmar byts löpande; aggregatbyte i prognosen.'),
    seed(5, 'demo-prop-2', 'Fönster, läsesal', 'Fönster', 'Läsesal, norra fasaden', y - 12, 30, 940_000, 4, '2-glasfönster i gott skick.'),
    seed(6, 'demo-prop-3', 'Fjärrvärmeundercentral', 'Värmesystem', 'Undercentral, källare', y - 21, 25, 520_000, 3, 'Värmeväxlare och styrutrustning.'),
    seed(7, 'demo-prop-3', 'Brandlarmscentral', 'Brandlarm', 'Elrum, entréplan', y - 16, 15, 310_000, 2, 'Centralen har passerat förväntad livslängd i exemplet.'),
    seed(8, 'demo-prop-4', 'Stammar, avlopp', 'Stammar (VVS)', 'Hela byggnaden', y - 38, 50, 3_400_000, 3, 'Relining eller stambyte på längre sikt.'),
    seed(9, 'demo-prop-4', 'Elcentraler och stigare', 'Elinstallation', 'Elrum samt stigare', y - 34, 40, 1_150_000, 3, 'Delvis utbytt; återstående centraler i prognosen.'),
    seed(10, 'demo-prop-5', 'Tak, låglutande del', 'Tak', 'Tak över entré', y - 9, 30, 760_000, 4, 'Omlagt för nio år sedan i exemplet.'),
    seed(11, 'demo-prop-5', 'Hiss B', 'Hiss', 'Trapphus B', y - 6, 25, 1_720_000, 5, 'Nyinstallerad hiss.'),
    seed(12, 'demo-prop-6', 'Ventilation, verkstad', 'Ventilation', 'Verkstadshall', y - 19, 20, 540_000, 2, 'Fläktar med missljud; byte nära förestående.'),
  ];
}
