import type {
  Project,
  ProjectChangeEntry,
  ProjectChecklist,
  ProjectChecklistItem,
  ProjectNeedsAnalysis,
  ProjectType,
  WorkOrder,
} from '../types/index.ts';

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

// ---------------------------------------------------------------------------
// Flytt av verksamhet / ny verksamhet (start): rätt ordning med beroenden.
// IT, passage, larm och porttelefon får inte komma in förrän bygget är klart.
// ---------------------------------------------------------------------------

export const RELOCATION_PHASES = [
  'Behovsanalys',
  'Beslut/godkännande',
  'Projektering',
  'Bygg/ombyggnad',
  'El',
  'IT/nätverk',
  'Passage',
  'Larm',
  'Porttelefon',
  'Inredning/utrustning',
  'Besiktning',
  'Inflyttning/start',
  'Uppföljning',
] as const;
export type RelocationPhase = (typeof RELOCATION_PHASES)[number];

export type RelocationKind = 'flytt' | 'start';

interface RelocationStep {
  title: string;
  responsible: string;
  dependsOnPhase?: RelocationPhase;
}

const RELOCATION_STEPS: Record<RelocationPhase, RelocationStep[]> = {
  Behovsanalys: [
    { title: 'Guidad behovsanalys ifylld: dörrar med passage, ingång (tagg/porttelefon), larm, behörigheter, tider, säkerhet, IT', responsible: 'Lokalsamordnare' },
    { title: 'Verksamheten har godkänt behovsanalysen (namn, roll, datum)', responsible: 'Verksamhet' },
    { title: 'Roller och leverantörer kartlagda — vem gör vad?', responsible: 'Lokalsamordnare' },
  ],
  'Beslut/godkännande': [
    { title: 'Beslut om flytt/start, budget och tidplan fattat', responsible: 'Chef', dependsOnPhase: 'Behovsanalys' },
    { title: 'Täta avstämningar inbokade (veckovis) med alla roller', responsible: 'Lokalsamordnare', dependsOnPhase: 'Behovsanalys' },
  ],
  Projektering: [
    { title: 'Projektering: ritningar, dörrlista, passage-/larmpunkter, IT-punkter', responsible: 'Lokalsamordnare', dependsOnPhase: 'Beslut/godkännande' },
    { title: 'Anbud och avtal klara per leverantör (bygg, el, IT, passage, larm)', responsible: 'Lokalsamordnare', dependsOnPhase: 'Beslut/godkännande' },
  ],
  'Bygg/ombyggnad': [
    { title: 'Bygg/ombyggnad genomförd enligt ritning', responsible: 'Bygg', dependsOnPhase: 'Projektering' },
    { title: 'Bygget klart och avstämt — först nu får IT och passage komma in', responsible: 'Lokalsamordnare', dependsOnPhase: 'Projektering' },
  ],
  El: [
    { title: 'El installation klar och provad (uttag, belysning, matning till passage/larm)', responsible: 'El', dependsOnPhase: 'Bygg/ombyggnad' },
  ],
  'IT/nätverk': [
    { title: 'IT/nätverk installerat och testat (switchar, Wi-Fi, uttag)', responsible: 'IT', dependsOnPhase: 'Bygg/ombyggnad' },
  ],
  Passage: [
    { title: 'Passage installerad enligt godkänd dörrlista och testad per dörr', responsible: 'Passageleverantör', dependsOnPhase: 'Bygg/ombyggnad' },
    { title: 'Behörigheter upplagda enligt behovsanalysen', responsible: 'Lokalsamordnare', dependsOnPhase: 'Passage' },
  ],
  Larm: [
    { title: 'Larm installerat, sektioner/detektorer enligt behovsanalysen', responsible: 'Larmleverantör', dependsOnPhase: 'Bygg/ombyggnad' },
    { title: 'Larmcentral ansluten och provlarm genomfört', responsible: 'Larmleverantör', dependsOnPhase: 'Larm' },
  ],
  Porttelefon: [
    { title: 'Porttelefon installerad vid ingång enligt behovsanalysen (tagg/porttelefon/båda)', responsible: 'Passageleverantör', dependsOnPhase: 'Bygg/ombyggnad' },
  ],
  'Inredning/utrustning': [
    { title: 'Inredning och utrustning på plats', responsible: 'Verksamhet', dependsOnPhase: 'Bygg/ombyggnad' },
    { title: 'Vaktmästare har gått igenom lokalerna (dörrar, sensorer, fel)', responsible: 'Vaktmästare', dependsOnPhase: 'Bygg/ombyggnad' },
  ],
  Besiktning: [
    { title: 'Besiktning genomförd med protokoll — passage, larm och porttelefon provade', responsible: 'Lokalsamordnare', dependsOnPhase: 'Passage' },
    { title: 'Besiktningsanmärkningar åtgärdade eller tidsatta', responsible: 'Lokalsamordnare', dependsOnPhase: 'Besiktning' },
  ],
  'Inflyttning/start': [
    { title: 'Inflyttning/start genomförd, verksamheten informerad och nycklar/taggar utlämnade', responsible: 'Verksamhet', dependsOnPhase: 'Besiktning' },
  ],
  Uppföljning: [
    { title: 'Uppföljning efter start: problem, ändringar, garanti- och serviceavtal', responsible: 'Lokalsamordnare', dependsOnPhase: 'Inflyttning/start' },
    { title: 'Ändringsloggen genomgången — vad lär vi oss till nästa flytt/start?', responsible: 'Lokalsamordnare', dependsOnPhase: 'Inflyttning/start' },
  ],
};

export function buildRelocationChecklist(kind: RelocationKind, now = new Date()): ProjectChecklist {
  const items: ProjectChecklistItem[] = RELOCATION_PHASES.flatMap((phase) =>
    RELOCATION_STEPS[phase].map((step) => ({
      id: uid('rci'),
      title: step.title,
      done: false,
      status: 'ej påbörjad' as const,
      phase,
      responsible: step.responsible,
      dependsOnPhase: step.dependsOnPhase,
    }))
  );
  return {
    id: uid('rcl'),
    templateId: kind === 'flytt' ? 'flytt-verksamhet' : 'ny-verksamhet-start',
    name: kind === 'flytt'
      ? 'Flyttchecklista — rätt ordning med beroenden'
      : 'Startchecklista — ny verksamhet/fastighet med beroenden',
    items,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };
}

export function isRelocationType(projectType?: ProjectType | string): RelocationKind | null {
  if (projectType === 'Flytt av verksamhet' || projectType === 'Verksamhetsflytt') return 'flytt';
  if (projectType === 'Ny verksamhet/fastighet (start)') return 'start';
  return null;
}

/** Rätt färdig checklista för projekttypen. */
export function buildChecklistForProjectType(projectType?: ProjectType | string): ProjectChecklist {
  const kind = isRelocationType(projectType);
  return kind ? buildRelocationChecklist(kind) : buildProjectChecklist();
}

/** Är alla punkter i en fas klara? Fas utan punkter räknas som klar. */
export function phaseComplete(items: ProjectChecklistItem[], phase: string): boolean {
  const inPhase = items.filter((i) => i.phase === phase);
  return inPhase.length === 0 || inPhase.every((i) => i.done);
}

export interface BlockedItem {
  item: ProjectChecklistItem;
  waitingFor: string;
  reason: string;
}

/** Punkter som väntar på en fas som inte är klar ännu. */
export function blockedItems(items: ProjectChecklistItem[]): BlockedItem[] {
  return items
    .filter((i) => !i.done && i.dependsOnPhase && !phaseComplete(items, i.dependsOnPhase))
    .map((item) => ({
      item,
      waitingFor: item.dependsOnPhase as string,
      reason: `Väntar på: ${item.dependsOnPhase} klart`,
    }));
}

export interface ItemActionResult {
  ok: boolean;
  reason?: string;
  items?: ProjectChecklistItem[];
  changeEntry?: ProjectChangeEntry;
}

/**
 * Påbörja eller klarmarkera en punkt med beroende-spärr.
 * Blockerad punkt kräver uttrycklig anledning — då skapas en ändringsloggpost.
 */
export function evaluateItemAction(
  items: ProjectChecklistItem[],
  itemId: string,
  action: 'start' | 'done',
  opts: { overrideReason?: string; decidedBy?: string; date?: string } = {}
): ItemActionResult {
  const item = items.find((i) => i.id === itemId);
  if (!item) return { ok: false, reason: 'Punkten hittades inte.' };
  const blocked = item.dependsOnPhase && !phaseComplete(items, item.dependsOnPhase);
  const override = opts.overrideReason?.trim();
  if (blocked && !override) {
    return { ok: false, reason: `Väntar på: ${item.dependsOnPhase} klart. Ange en anledning för att köra över beroendet — den loggas i ändringsloggen.` };
  }
  const nextItems = items.map((i) =>
    i.id !== itemId
      ? i
      : {
          ...i,
          done: action === 'done' ? true : i.done,
          status: action === 'done' ? ('klar' as const) : ('pågår' as const),
          overrideReason: blocked ? override : i.overrideReason,
        }
  );
  const changeEntry: ProjectChangeEntry | undefined = blocked
    ? {
        id: uid('chg'),
        description: `Beroende överkört: "${item.title}" (${item.phase}) ${action === 'done' ? 'klarmarkerades' : 'påbörjades'} innan ${item.dependsOnPhase} var klart. Anledning: ${override}`,
        decidedBy: opts.decidedBy || 'Lokalsamordnare',
        date: opts.date || new Date().toISOString().slice(0, 10),
        affectedPhases: [item.phase || '', item.dependsOnPhase as string].filter(Boolean),
        status: 'godkänd',
        dependencyOverride: true,
      }
    : undefined;
  return { ok: true, items: nextItems, changeEntry };
}

// --- Behovsanalys ----------------------------------------------------------

export const NEEDS_QUESTIONS: { key: keyof ProjectNeedsAnalysis; label: string }[] = [
  { key: 'passageDoors', label: 'Antal dörrar med passage' },
  { key: 'entranceSolution', label: 'Ingång: tagg, porttelefon eller båda?' },
  { key: 'alarmZones', label: 'Larm: sektioner och detektorer' },
  { key: 'accessRights', label: 'Behörigheter: vem ska komma in var?' },
  { key: 'operatingHours', label: 'Verksamhetstider' },
  { key: 'securityRequirements', label: 'Säkerhetskrav' },
  { key: 'itNeeds', label: 'IT-behov' },
];

export function needsAnalysisComplete(detail?: ProjectNeedsAnalysis): boolean {
  if (!detail) return false;
  return Boolean(
    (detail.passageDoors ?? 0) > 0 &&
    detail.entranceSolution &&
    detail.alarmZones?.trim() &&
    detail.accessRights?.trim() &&
    detail.operatingHours?.trim() &&
    detail.securityRequirements?.trim() &&
    detail.itNeeds?.trim()
  );
}

export function needsAnalysisApproved(detail?: ProjectNeedsAnalysis): boolean {
  return Boolean(detail?.approvedByName?.trim() && detail?.approvedAt);
}

const NEEDS_KEYS: (keyof ProjectNeedsAnalysis)[] = [
  'passageDoors', 'entranceSolution', 'alarmZones', 'accessRights',
  'operatingHours', 'securityRequirements', 'itNeeds',
];

/** Ändring av godkänd behovsanalys kräver post i ändringsloggen. */
export function needsChangeRequiresLog(
  current: ProjectNeedsAnalysis | undefined,
  next: ProjectNeedsAnalysis
): boolean {
  if (!needsAnalysisApproved(current)) return false;
  return NEEDS_KEYS.some((key) => String(current?.[key] ?? '') !== String(next[key] ?? ''));
}

// --- Ändringslogg ----------------------------------------------------------

export interface ChangeLogSummary {
  total: number;
  approved: number;
  afterNeedsApproval: number;
  dependencyOverrides: number;
  totalCostSek: number;
  totalDelayDays: number;
  lateChanges: boolean;
}

export function changeLogSummary(project: Pick<Project, 'changeLog'>): ChangeLogSummary {
  const log = project.changeLog || [];
  const approved = log.filter((c) => c.status === 'godkänd');
  const afterNeedsApproval = approved.filter((c) => c.afterNeedsApproval).length;
  return {
    total: log.length,
    approved: approved.length,
    afterNeedsApproval,
    dependencyOverrides: log.filter((c) => c.dependencyOverride).length,
    totalCostSek: approved.reduce((sum, c) => sum + (c.costSek || 0), 0),
    totalDelayDays: approved.reduce((sum, c) => sum + (c.delayDays || 0), 0),
    lateChanges: afterNeedsApproval >= 2,
  };
}
