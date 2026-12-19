import type { Project, ProjectChecklist, ProjectChecklistItem, WorkOrder } from '../types/index.ts';

/**
 * Projektmodul: färdig projektchecklista från behov till uppföljning.
 * Principer: viktigaste först, säkerhet före kostnad, garantiärenden
 * betalas aldrig två gånger, uppföljning efter verkligheten.
 */

export const PROJECT_PHASES = [
  'Behov',
  'Budget & anbud',
  'Beslut',
  'Planering & verksamhetsinfo',
  'Genomförande',
  'Avstämningar',
  'Slutbesiktning',
  'Garanti',
  'Uppföljning',
] as const;
export type ProjectPhase = (typeof PROJECT_PHASES)[number];

const PHASE_ITEMS: Record<ProjectPhase, string[]> = {
  Behov: [
    'Vilka fastigheter berörs? Välj ur registret',
    'Behovsanalys: vad är problemet och hur ofta händer det?',
    'Verksamhetspåverkan: vilka verksamheter påverkas och hur?',
    'Felhistorik och komponentstatus insamlad per fastighet',
  ],
  'Budget & anbud': [
    'Vilka leverantörer kan göra jobbet?',
    'Anbud inhämtade med prislista kopplad',
    'Avtal kontrollerat (ramavtal, garanti, service)',
    'Omvärldsanalys vid behov genomförd',
    'Kostnad för att inte åtgärda beräknad (akuta utryckningar)',
    'Budget fastställd — räcker den till alla fastigheter eller behövs etapper?',
  ],
  Beslut: [
    'Beslut om genomförande och etappindelning fattat',
    'Ansvarig projektledare och kontaktpersoner utsedda',
  ],
  'Planering & verksamhetsinfo': [
    'Tidsplan per fastighet fastställd',
    'Verksamheter informerade om tider och påverkan',
    'Larmcentral informerad vid passage-/larmarbete',
    'Tillfällig säkring planerad om något går fel',
  ],
  Genomförande: [
    'SÄKERHETSREGEL: Dörren får inte stå öppen under några omständigheter',
    'Låst och säkrad dörr garanterad före kvällen varje arbetsdag',
    'Vid problem: vaktbolag och chefstöd kopplas in direkt',
    'Daglig återrapportering från leverantören',
  ],
  Avstämningar: [
    'Täta avstämningar med leverantören under projektets gång',
    'Avvikelser dokumenterade med åtgärd och ansvarig',
    'Budget mot utfall följt upp',
  ],
  Slutbesiktning: [
    'Slutbesiktning genomförd med protokoll',
    'Besiktningsanmärkningar åtgärdade eller tidsatta',
    'Dokumentation och relationshandlingar överlämnade',
  ],
  Garanti: [
    'Garantitid och garantivillkor registrerade',
    'Serviceavtal registrerat och bevakas',
    'Garantiärenden märks så de aldrig betalas två gånger',
  ],
  Uppföljning: [
    'Verkligheten: har det varit många problem efteråt?',
    'Har garanti- och serviceavtal följts av leverantören?',
    'Akuta utryckningar före/efter jämförda',
    'Leverantörsbedömning och relationsanteckning sparad',
  ],
};

let counter = 0;
const uid = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function buildProjectChecklist(now = new Date()): ProjectChecklist {
  const items: ProjectChecklistItem[] = PROJECT_PHASES.flatMap((phase) =>
    PHASE_ITEMS[phase].map((title) => ({ id: uid('pci'), title, done: false, phase }))
  );
  return {
    id: uid('pcl'),
    templateId: 'projektchecklista-standard',
    name: 'Projektchecklista — från behov till uppföljning',
    items,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export interface ChecklistProgress {
  total: number;
  done: number;
  percent: number;
  nextItem?: ProjectChecklistItem;
  currentPhase?: string;
  phaseProgress: { phase: string; done: number; total: number }[];
}

export function checklistProgress(project: Pick<Project, 'checklists'>): ChecklistProgress {
  const items = (project.checklists || []).flatMap((c) => c.items || []);
  const done = items.filter((i) => i.done).length;
  const nextItem = items.find((i) => !i.done);
  const phases = [...new Set(items.map((i) => i.phase || 'Övrigt'))];
  return {
    total: items.length,
    done,
    percent: items.length ? Math.round((done / items.length) * 100) : 0,
    nextItem,
    currentPhase: nextItem?.phase,
    phaseProgress: phases.map((phase) => {
      const inPhase = items.filter((i) => (i.phase || 'Övrigt') === phase);
      return { phase, done: inPhase.filter((i) => i.done).length, total: inPhase.length };
    }),
  };
}

export interface AcuteSchablon {
  visitSek: number;
  hourSek: number;
  hoursPerCase: number;
}
export const DEFAULT_ACUTE_SCHABLON: AcuteSchablon = { visitSek: 1400, hourSek: 750, hoursPerCase: 1 };

export function acuteCaseCost(s: AcuteSchablon = DEFAULT_ACUTE_SCHABLON): number {
  return s.visitSek + s.hourSek * s.hoursPerCase;
}

export interface PropertyProjectScore {
  propertyId: string;
  acuteCasesPerYear: number;
  acuteCostPerYearSek: number;
  securityCases: number;
  score: number;
  reasons: string[];
}

const SECURITY_WORDS = ['låser inte', 'går inte att låsa', 'står öppen', 'utrymning', 'larm', 'passage', 'dörr'];

/** Rangordna fastigheter efter besparing och säkerhetsrisk utifrån ärendehistorik. */
export function rankProjectProperties(
  propertyIds: string[],
  workorders: Pick<WorkOrder, 'propertyId' | 'title' | 'description' | 'faultCategory' | 'priority' | 'createdAt'>[],
  schablon: AcuteSchablon = DEFAULT_ACUTE_SCHABLON,
  yearsOfHistory = 1
): PropertyProjectScore[] {
  const perCase = acuteCaseCost(schablon);
  return propertyIds
    .map((propertyId) => {
      const cases = workorders.filter((w) => w.propertyId === propertyId);
      const securityCases = cases.filter((w) => {
        const text = `${w.title} ${w.description} ${w.faultCategory}`.toLowerCase();
        return w.priority === 1 || SECURITY_WORDS.some((word) => text.includes(word));
      }).length;
      const acuteCasesPerYear = cases.length / Math.max(yearsOfHistory, 0.1);
      const acuteCostPerYearSek = Math.round(acuteCasesPerYear * perCase);
      const score = acuteCostPerYearSek + securityCases * 5000;
      const reasons: string[] = [];
      if (cases.length) reasons.push(`${cases.length} ärenden i historiken`);
      if (securityCases) reasons.push(`${securityCases} säkerhetsrelaterade`);
      if (acuteCostPerYearSek) reasons.push(`ca ${acuteCostPerYearSek.toLocaleString('sv-SE')} kr/år i akuta utryckningar`);
      if (!reasons.length) reasons.push('Ingen ärendehistorik — schablon används');
      return { propertyId, acuteCasesPerYear, acuteCostPerYearSek, securityCases, score, reasons };
    })
    .sort((a, b) => b.score - a.score);
}

export interface CostOfDoingNothing {
  perYearSek: number;
  years: number;
  totalSek: number;
  projectCostSek: number;
  paybackYears: number | null;
  savingSek: number;
}

export function costOfDoingNothing(
  ranked: PropertyProjectScore[],
  projectCostSek: number,
  years = 5
): CostOfDoingNothing {
  const perYearSek = ranked.reduce((sum, r) => sum + r.acuteCostPerYearSek, 0);
  const totalSek = perYearSek * years;
  return {
    perYearSek,
    years,
    totalSek,
    projectCostSek,
    paybackYears: perYearSek > 0 ? Math.round((projectCostSek / perYearSek) * 10) / 10 : null,
    savingSek: totalSek - projectCostSek,
  };
}

/** Föreslå etapp 1 inom budget: högst rangordnade fastigheter först. */
export function suggestEtapp(
  ranked: PropertyProjectScore[],
  budgetSek: number,
  costPerPropertySek: number
): { etapp1: string[]; later: string[]; etapp1CostSek: number } {
  if (costPerPropertySek <= 0 || budgetSek <= 0) {
    return { etapp1: ranked.map((r) => r.propertyId), later: [], etapp1CostSek: 0 };
  }
  const fits = Math.max(0, Math.floor(budgetSek / costPerPropertySek));
  const etapp1 = ranked.slice(0, fits).map((r) => r.propertyId);
  return {
    etapp1,
    later: ranked.slice(fits).map((r) => r.propertyId),
    etapp1CostSek: etapp1.length * costPerPropertySek,
  };
}

export interface WarrantyStatus {
  state: 'ingen' | 'aktiv' | 'löper-ut-snart' | 'utgången';
  daysLeft: number | null;
  label: string;
}

export function warrantyStatus(warrantyEndDate?: string, today = new Date()): WarrantyStatus {
  if (!warrantyEndDate) return { state: 'ingen', daysLeft: null, label: 'Ingen garantitid registrerad' };
  const end = new Date(`${warrantyEndDate}T00:00:00`);
  const start = new Date(today.toISOString().slice(0, 10) + 'T00:00:00');
  const daysLeft = Math.round((end.getTime() - start.getTime()) / 86400000);
  if (daysLeft < 0) return { state: 'utgången', daysLeft, label: `Garantin gick ut ${warrantyEndDate}` };
  if (daysLeft <= 90) return { state: 'löper-ut-snart', daysLeft, label: `Garantin löper ut om ${daysLeft} dagar (${warrantyEndDate})` };
  return { state: 'aktiv', daysLeft, label: `Garanti till ${warrantyEndDate}` };
}

export interface SupplierFollowUp {
  supplierName: string;
  problems: number;
  warrantyCases: number;
  agreementFollowed: boolean | null;
  note: string;
}

export function supplierFollowUpSummary(project: Project): SupplierFollowUp[] {
  const names = new Set<string>();
  (project.supplierBids || []).forEach((b) => b.supplierName && names.add(b.supplierName));
  (project.followUp?.supplierNotes || []).forEach((n) => n.supplierName && names.add(n.supplierName));
  return [...names].map((supplierName) => {
    const note = (project.followUp?.supplierNotes || []).find((n) => n.supplierName === supplierName);
    return {
      supplierName,
      problems: note?.problems ?? 0,
      warrantyCases: note?.warrantyCases ?? 0,
      agreementFollowed: note?.agreementFollowed ?? null,
      note: note?.note ?? '',
    };
  });
}
