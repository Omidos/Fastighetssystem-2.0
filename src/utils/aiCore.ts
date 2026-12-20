/**
 * Fastighetshjälpen som kärna: central lokal intelligens som alla moduler matar
 * och använder. Ren logik, inga beroenden, körs i webbläsare/server/demo.
 *
 * Moduler: ärenden (aiMotor.ts), komponentrisk, naturligt språk-sök,
 * datakvalitet, ekonomiavvikelser, dokumenttolkning + autosortering av
 * mappar/avtal/ritningar, insiktsflöde till dashboard, mötesåtgärder och
 * en virtuell simulator för hela systemet.
 *
 * Principer: människan bekräftar konsekvensbeslut, kunden sätter aldrig
 * prioritet, allt lokalt, varje förslag har konfidens + förklaring.
 */
import { Fastighetshjälpen, mulberry32, simulateCases, tokenizeSwedish } from './aiMotor.ts';
import type { AiCase, AiLearnedState, AiSuggestion } from './aiMotor.ts';
import type { Project, Property, PropertyComponent, WorkOrder } from '../types/index.ts';
import { changeLogSummary, warrantyStatus } from './projectModule.ts';

// ---------------------------------------------------------------------------
// Händelsebuss: modulerna matar kärnan
// ---------------------------------------------------------------------------

export type AiEventKind =
  | 'workorder.created' | 'workorder.updated' | 'component.updated'
  | 'property.updated' | 'document.imported' | 'cost.registered'
  | 'meeting.saved' | 'feedback';

export interface AiEvent {
  kind: AiEventKind;
  at: string;
  module: string;
  entityId?: string;
  summary: string;
}

type Listener = (e: AiEvent) => void;

export class AiEventBus {
  private listeners = new Set<Listener>();
  private log: AiEvent[] = [];
  on(fn: Listener) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  emit(e: Omit<AiEvent, 'at'> & { at?: string }) {
    const event: AiEvent = { ...e, at: e.at ?? new Date().toISOString() };
    this.log.push(event);
    if (this.log.length > 500) this.log.splice(0, this.log.length - 500);
    for (const fn of this.listeners) fn(event);
    return event;
  }
  recent(limit = 50) { return this.log.slice(-limit); }
}

// ---------------------------------------------------------------------------
// Komponentrisk & underhållsprognos
// ---------------------------------------------------------------------------

export interface ComponentRisk {
  componentId: string;
  name: string;
  kind: string;
  propertyId: string;
  riskScore: number; // 0..1
  level: 'låg' | 'medel' | 'hög' | 'kritisk';
  dueYear: number;
  yearsLeft: number;
  reasons: string[];
  suggestedAction: string;
}

const SEASON_RISK: Record<string, number[]> = {
  // index 0=jan … säsongsförstärkning per komponenttyp
  Värmesystem: [1.3, 1.3, 1.1, 1, 0.9, 0.8, 0.8, 0.8, 0.9, 1.1, 1.25, 1.3],
  Tak: [1.2, 1.15, 1.05, 1, 0.9, 0.85, 0.85, 0.9, 1, 1.1, 1.2, 1.25],
  'Stammar (VVS)': [1.15, 1.15, 1, 1, 0.95, 0.95, 0.95, 0.95, 1, 1, 1.1, 1.15],
  Ventilation: [1.1, 1.1, 1, 0.95, 0.9, 1.05, 1.15, 1.1, 1, 0.95, 1.05, 1.1],
};

export function componentRisk(
  c: PropertyComponent,
  opts: { now?: Date; faultCountLastYear?: number } = {}
): ComponentRisk {
  const now = opts.now ?? new Date();
  const age = now.getFullYear() - c.installationYear;
  const dueYear = c.installationYear + c.lifespanYears;
  const yearsLeft = dueYear - now.getFullYear();
  const ageRatio = c.lifespanYears > 0 ? age / c.lifespanYears : 1;
  const reasons: string[] = [];
  // Weibull-liknande ålderskurva: risken accelererar mot livslängdens slut.
  let risk = 1 - Math.exp(-Math.pow(Math.max(ageRatio, 0), 3.2));
  if (ageRatio >= 1) reasons.push(`Passerad livslängd (${age} av ${c.lifespanYears} år)`);
  else if (ageRatio >= 0.8) reasons.push(`Nära livslängdens slut (${age} av ${c.lifespanYears} år)`);
  const conditionFactor = [0, 1.6, 1.35, 1.1, 0.85, 0.65][c.condition] ?? 1;
  risk *= conditionFactor;
  if (c.condition <= 2) reasons.push(`Dåligt skick (${c.condition}/5)`);
  const faults = opts.faultCountLastYear ?? 0;
  if (faults > 0) {
    risk *= 1 + Math.min(faults, 6) * 0.12;
    reasons.push(`${faults} felanmälningar senaste året`);
  }
  const season = SEASON_RISK[c.kind]?.[now.getMonth()] ?? 1;
  risk *= season;
  if (season >= 1.2) reasons.push('Säsongen belastar komponenttypen extra');
  risk = Math.min(0.99, Math.max(0.01, risk));
  const level = risk >= 0.75 ? 'kritisk' : risk >= 0.5 ? 'hög' : risk >= 0.25 ? 'medel' : 'låg';
  return {
    componentId: c.id, name: c.name, kind: c.kind, propertyId: c.propertyId,
    riskScore: Math.round(risk * 100) / 100, level, dueYear, yearsLeft, reasons,
    suggestedAction:
      level === 'kritisk' ? 'Planera utbyte snarast och skapa ärende'
      : level === 'hög' ? 'Ta med i nästa underhållsplan och besiktiga'
      : level === 'medel' ? 'Följ upp vid nästa rondering'
      : 'Ingen åtgärd nu',
  };
}

export function rankComponentRisks(
  components: PropertyComponent[],
  workorders: WorkOrder[] = [],
  now = new Date()
): ComponentRisk[] {
  const yearAgo = now.getTime() - 365 * 24 * 3600 * 1000;
  return components
    .map((c) => {
      const faults = workorders.filter(
        (w) => w.propertyId === c.propertyId &&
          new Date(w.createdAt).getTime() >= yearAgo &&
          (w.title + w.description).toLowerCase().includes(c.kind.toLowerCase().split(' ')[0])
      ).length;
      return componentRisk(c, { now, faultCountLastYear: faults });
    })
    .sort((a, b) => b.riskScore - a.riskScore);
}

// ---------------------------------------------------------------------------
// Naturligt språk-sök (svenska) mot register
// ---------------------------------------------------------------------------

export interface NlQuery {
  entity: 'components' | 'properties' | 'workorders' | 'unknown';
  kind?: string;
  olderThanYears?: number;
  newerThanYears?: number;
  area?: string;
  status?: string;
  priority?: 1 | 2 | 3;
  freeText: string;
  explanation: string[];
}

const KIND_WORDS: Record<string, string> = {
  hiss: 'Hiss', tak: 'Tak', fasad: 'Fasad', fonster: 'Fönster',
  ventilation: 'Ventilation', varmesystem: 'Värmesystem', varme: 'Värmesystem',
  stammar: 'Stammar (VVS)', elinstallation: 'Elinstallation', brandlarm: 'Brandlarm',
};

export function parseSwedishQuery(q: string): NlQuery {
  const text = q.toLowerCase();
  const explanation: string[] = [];
  const out: NlQuery = { entity: 'unknown', freeText: q, explanation };
  for (const [word, kind] of Object.entries(KIND_WORDS)) {
    if (text.includes(word)) { out.kind = kind; out.entity = 'components'; explanation.push(`Komponenttyp: ${kind}`); break; }
  }
  const older = text.match(/äldre än (\d+)|aldre an (\d+)|över (\d+) år|over (\d+) ar/);
  if (older) { out.olderThanYears = Number(older[1] ?? older[2] ?? older[3] ?? older[4]); explanation.push(`Äldre än ${out.olderThanYears} år`); }
  const newer = text.match(/yngre än (\d+)|under (\d+) år/);
  if (newer) { out.newerThanYears = Number(newer[1] ?? newer[2]); explanation.push(`Yngre än ${out.newerThanYears} år`); }
  if (/felanmäl|ärende|arende/.test(text)) { out.entity = 'workorders'; explanation.push('Söker ärenden'); }
  if (/fastighet/.test(text) && out.entity === 'unknown') { out.entity = 'properties'; explanation.push('Söker fastigheter'); }
  const prio = text.match(/prio(?:ritet)?\s*([123])/);
  if (prio) { out.priority = Number(prio[1]) as 1 | 2 | 3; out.entity = 'workorders'; explanation.push(`Prioritet ${out.priority}`); }
  for (const st of ['ny', 'tilldelad', 'pågår', 'klart', 'stängd']) {
    if (text.includes(st)) { out.status = st; explanation.push(`Status innehåller ”${st}”`); }
  }
  const area = text.match(/\bi ([a-zåäö-]+)(?:\s|$)/);
  if (area && !['hus', 'källaren', 'trapphuset'].includes(area[1])) {
    out.area = area[1]; explanation.push(`Område/plats: ${area[1]}`);
  }
  return out;
}

export function runComponentQuery(
  components: PropertyComponent[],
  properties: Property[],
  query: NlQuery,
  now = new Date()
): PropertyComponent[] {
  const propById = new Map(properties.map((p) => [p.id, p]));
  return components.filter((c) => {
    if (query.kind && c.kind !== query.kind) return false;
    const age = now.getFullYear() - c.installationYear;
    if (query.olderThanYears !== undefined && age <= query.olderThanYears) return false;
    if (query.newerThanYears !== undefined && age >= query.newerThanYears) return false;
    if (query.area) {
      const p = propById.get(c.propertyId);
      const hay = `${p?.name ?? ''} ${p?.address ?? ''} ${p?.municipality ?? ''} ${c.location ?? ''}`.toLowerCase();
      if (!hay.includes(query.area)) return false;
    }
    return true;
  });
}

// ---------------------------------------------------------------------------
// Datakvalitet
// ---------------------------------------------------------------------------

export interface DataQualityIssue {
  entity: string; id: string; problem: string; suggestion: string; severity: 'låg' | 'medel' | 'hög';
}

export function checkDataQuality(properties: Property[], components: PropertyComponent[]): DataQualityIssue[] {
  const issues: DataQualityIssue[] = [];
  const seenAddr = new Map<string, string>();
  for (const p of properties) {
    if (!p.address?.trim()) issues.push({ entity: 'Fastighet', id: p.id, problem: `${p.name} saknar adress`, suggestion: 'Fyll i adress för sök och karta', severity: 'medel' });
    if (!p.totalAreaM2) issues.push({ entity: 'Fastighet', id: p.id, problem: `${p.name} saknar area`, suggestion: 'Ange totalarea för nyckeltal', severity: 'låg' });
    const key = `${p.name}|${p.address}`.toLowerCase();
    if (seenAddr.has(key)) issues.push({ entity: 'Fastighet', id: p.id, problem: `Möjlig dubblett av ${seenAddr.get(key)}`, suggestion: 'Jämför och slå ihop vid behov', severity: 'hög' });
    else seenAddr.set(key, p.name);
  }
  const propIds = new Set(properties.map((p) => p.id));
  for (const c of components) {
    if (!propIds.has(c.propertyId)) issues.push({ entity: 'Komponent', id: c.id, problem: `${c.name} pekar på okänd fastighet`, suggestion: 'Koppla om till rätt fastighet', severity: 'hög' });
    if (!c.location?.trim()) issues.push({ entity: 'Komponent', id: c.id, problem: `${c.name} saknar placering`, suggestion: 'Ange hus/trapphus för rondering', severity: 'låg' });
  }
  return issues;
}

// ---------------------------------------------------------------------------
// Ekonomi: avvikelseupptäckt + prognos
// ---------------------------------------------------------------------------

export interface CostRecord { id: string; propertyId?: string; amountSek: number; date: string; supplier?: string; description?: string }
export interface CostAnomaly { id: string; reason: string; severity: 'medel' | 'hög'; amountSek: number }

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export function detectCostAnomalies(costs: CostRecord[]): CostAnomaly[] {
  const out: CostAnomaly[] = [];
  const amounts = costs.map((c) => Math.abs(c.amountSek)).filter((a) => a > 0);
  const med = median(amounts);
  const mad = median(amounts.map((a) => Math.abs(a - med))) || med * 0.5 || 1;
  const seen = new Map<string, string>();
  for (const c of costs) {
    const z = Math.abs(Math.abs(c.amountSek) - med) / (1.4826 * mad);
    if (z > 6 && Math.abs(c.amountSek) > med * 3) {
      out.push({ id: c.id, reason: `Beloppet avviker kraftigt från medianen (${Math.round(med)} kr)`, severity: 'hög', amountSek: c.amountSek });
    }
    const dupKey = `${c.supplier ?? ''}|${c.amountSek}|${c.date.slice(0, 7)}`.toLowerCase();
    if (c.supplier && seen.has(dupKey)) {
      out.push({ id: c.id, reason: `Möjlig dubblettfaktura från ${c.supplier} samma månad och belopp`, severity: 'medel', amountSek: c.amountSek });
    } else seen.set(dupKey, c.id);
  }
  return out;
}

export function forecastCosts(costs: CostRecord[], monthsAhead = 12, now = new Date()) {
  const byMonth = new Map<string, number>();
  for (const c of costs) {
    const k = c.date.slice(0, 7);
    byMonth.set(k, (byMonth.get(k) ?? 0) + c.amountSek);
  }
  const months = [...byMonth.entries()].sort();
  const values = months.map(([, v]) => v);
  const avg = values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;
  // Enkel linjär trend + säsongsindex från historiken.
  const n = values.length;
  let slope = 0;
  if (n >= 3) {
    const xm = (n - 1) / 2; const ym = avg;
    let num = 0; let den = 0;
    values.forEach((v, i) => { num += (i - xm) * (v - ym); den += (i - xm) ** 2; });
    slope = den ? num / den : 0;
  }
  const season = new Array(12).fill(1);
  const seasonCount = new Array(12).fill(0);
  for (const [k, v] of months) {
    const m = Number(k.slice(5, 7)) - 1;
    if (avg > 0) { season[m] += v / avg - 1; seasonCount[m]++; }
  }
  for (let m = 0; m < 12; m++) if (seasonCount[m]) season[m] = 1 + (season[m] - 1) / seasonCount[m];
  const out: Array<{ month: string; forecastSek: number }> = [];
  for (let i = 1; i <= monthsAhead; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const base = Math.max(0, avg + slope * (n - 1 + i - (n - 1) / 2));
    out.push({
      month: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      forecastSek: Math.round(base * season[d.getMonth()]),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Dokumenttolkning: avtal, ritningar, övrigt + autosortering
// ---------------------------------------------------------------------------

export type DocKind =
  | 'Hyresavtal' | 'Serviceavtal' | 'Entreprenadavtal' | 'Avtal'
  | 'Planritning' | 'Fasadritning' | 'Sektionsritning' | 'Installationsritning' | 'Ritning'
  | 'Besiktningsprotokoll' | 'Faktura' | 'Garanti' | 'Manual' | 'Foto' | 'Övrigt dokument';

export interface DocInterpretation {
  kind: DocKind;
  confidence: number;
  fields: {
    parties: string[];
    propertyHint?: string;
    floor?: string;
    scale?: string;
    revision?: string;
    startDate?: string;
    endDate?: string;
    noticePeriod?: string;
    amountsSek: number[];
    indexClause: boolean;
    dates: string[];
  };
  explanation: string[];
}

const DOC_SIGNALS: Array<{ kind: DocKind; words: string[]; weight: number }> = [
  { kind: 'Hyresavtal', words: ['hyresavtal', 'hyresgäst', 'hyresvard', 'hyra', 'lokalhyra', 'uppsägningstid'], weight: 3 },
  { kind: 'Serviceavtal', words: ['serviceavtal', 'service', 'underhållsavtal', 'jour'], weight: 3 },
  { kind: 'Entreprenadavtal', words: ['entreprenad', 'ab04', 'abt06', 'byggherre', 'entreprenör'], weight: 3 },
  { kind: 'Planritning', words: ['planritning', 'planlösning', 'våningsplan'], weight: 3 },
  { kind: 'Fasadritning', words: ['fasadritning', 'fasad mot'], weight: 3 },
  { kind: 'Sektionsritning', words: ['sektionsritning', 'sektion a'], weight: 3 },
  { kind: 'Installationsritning', words: ['installationsritning', 'elritning', 'vvs-ritning', 'ventilationsritning'], weight: 3 },
  { kind: 'Ritning', words: ['ritning', 'skala 1:', 'ritningsnummer'], weight: 1 },
  { kind: 'Besiktningsprotokoll', words: ['besiktningsprotokoll', 'besiktning', 'anmärkningar'], weight: 3 },
  { kind: 'Faktura', words: ['faktura', 'fakturanummer', 'moms', 'att betala', 'ocr'], weight: 3 },
  { kind: 'Garanti', words: ['garanti', 'garantitid', 'garantibevis'], weight: 3 },
  { kind: 'Manual', words: ['manual', 'bruksanvisning', 'skötselanvisning', 'driftinstruktion'], weight: 3 },
];

export function interpretDocument(input: {
  fileName: string;
  path?: string;
  text?: string;
  mimeType?: string;
}): DocInterpretation {
  const hay = `${input.path ?? ''} ${input.fileName} ${input.text ?? ''}`.toLowerCase();
  const explanation: string[] = [];
  let best: { kind: DocKind; score: number } = { kind: 'Övrigt dokument', score: 0 };
  let second = 0;
  for (const sig of DOC_SIGNALS) {
    let score = 0;
    for (const w of sig.words) if (hay.includes(w)) score += sig.weight;
    if (score > best.score) { second = best.score; best = { kind: sig.kind, score }; }
    else second = Math.max(second, score);
  }
  if (best.score === 0 && (input.mimeType?.startsWith('image/') || /\.(jpg|jpeg|png|heic)$/i.test(input.fileName))) {
    best = { kind: 'Foto', score: 2 };
    explanation.push('Bildfil utan textsignaler → foto');
  }
  if (best.score > 0) explanation.push(`Textsignaler för ${best.kind}`);
  const confidence = best.score === 0 ? 0.2 : Math.min(0.97, 0.45 + best.score * 0.09 + (best.score - second) * 0.04);

  const text = input.text ?? '';
  const dates = [...text.matchAll(/\b(20\d{2})-(\d{2})-(\d{2})\b/g)].map((m) => m[0]);
  const amounts = [...text.matchAll(/([\d\s]{3,})\s*(kr|sek|:-)/gi)]
    .map((m) => Number(m[1].replace(/\s/g, '')))
    .filter((n) => Number.isFinite(n) && n > 0);
  const parties: string[] = [];
  for (const re of [/hyresvärd[:\s]+([A-ZÅÄÖ][\wåäöÅÄÖ&.\- ]{2,40})/i, /hyresgäst[:\s]+([A-ZÅÄÖ][\wåäöÅÄÖ&.\- ]{2,40})/i,
    /leverantör[:\s]+([A-ZÅÄÖ][\wåäöÅÄÖ&.\- ]{2,40})/i, /entreprenör[:\s]+([A-ZÅÄÖ][\wåäöÅÄÖ&.\- ]{2,40})/i]) {
    const m = text.match(re);
    if (m) parties.push(m[1].trim().replace(/\s+/g, ' '));
  }
  const scale = text.match(/skala\s*(1:\d+)/i)?.[1] ?? hay.match(/1:(\d{2,3})/)?.[0];
  const revision = text.match(/\brev(?:ision)?\.?\s*([A-Z0-9]{1,3})\b/i)?.[1];
  const floor = hay.match(/plan\s*(\d+)|våning\s*(\d+)|vaning\s*(\d+)/)?.slice(1).find(Boolean);
  const notice = text.match(/uppsägningstid[:\s]+([^\n.,;]{3,40})/i)?.[1]?.trim();
  const sortedDates = [...dates].sort();
  return {
    kind: best.kind,
    confidence: Math.round(confidence * 100) / 100,
    fields: {
      parties,
      floor: floor ? `Plan ${floor}` : undefined,
      scale, revision, noticePeriod: notice,
      startDate: sortedDates[0],
      endDate: sortedDates.length > 1 ? sortedDates[sortedDates.length - 1] : undefined,
      amountsSek: amounts,
      indexClause: /index(klausul|reglering|uppräkning)|kpi/i.test(text),
      dates,
    },
    explanation,
  };
}

export interface FilingSuggestion {
  destination: string; // "Fastighet / Kategori"
  propertyId?: string;
  propertyName?: string;
  category: DocKind;
  confidence: number;
  explanation: string[];
  needsReview: boolean;
}

export function suggestFiling(
  doc: { fileName: string; path?: string; text?: string; mimeType?: string },
  properties: Property[],
  opts: { autoThreshold?: number } = {}
): FilingSuggestion {
  const interp = interpretDocument(doc);
  const hay = `${doc.path ?? ''} ${doc.fileName} ${doc.text ?? ''}`.toLowerCase();
  let bestProp: Property | undefined;
  let bestScore = 0;
  for (const p of properties) {
    let score = 0;
    for (const token of [p.name, p.address, p.propertyCode, p.objectNo ?? '']) {
      const t = token.toLowerCase().trim();
      if (t.length >= 3 && hay.includes(t)) score += t.length;
    }
    if (score > bestScore) { bestScore = score; bestProp = p; }
  }
  const explanation = [...interp.explanation];
  if (bestProp) explanation.push(`Fastighetsträff: ${bestProp.name}`);
  else explanation.push('Ingen fastighet identifierad i namn/text');
  const confidence = Math.round(
    Math.min(0.98, interp.confidence * (bestProp ? 1 : 0.55)) * 100
  ) / 100;
  const threshold = opts.autoThreshold ?? 0.85;
  return {
    destination: `${bestProp?.name ?? 'Okänd fastighet'} / ${interp.kind}`,
    propertyId: bestProp?.id,
    propertyName: bestProp?.name,
    category: interp.kind,
    confidence,
    explanation,
    needsReview: confidence < threshold || !bestProp,
  };
}

// --- Mappinventering: dubbletter, stöd, granskningskö, ångra -------------

export interface ImportFile {
  path: string;
  sizeBytes: number;
  hash?: string;
  text?: string;
  mimeType?: string;
}

export interface ImportPlanItem {
  file: ImportFile;
  status: 'redo' | 'dubblett' | 'ostödd' | 'granska';
  suggestion?: FilingSuggestion;
  reason?: string;
}

const SUPPORTED_EXT = /\.(pdf|docx?|xlsx?|txt|md|csv|jpg|jpeg|png|heic|dwg|dxf)$/i;

export function planFolderImport(
  files: ImportFile[],
  properties: Property[],
  existingHashes: Set<string> = new Set()
): ImportPlanItem[] {
  const seen = new Map<string, string>();
  return files.map((file) => {
    if (!SUPPORTED_EXT.test(file.path)) {
      return { file, status: 'ostödd', reason: 'Filtypen stöds inte för tolkning' };
    }
    if (file.sizeBytes === 0) return { file, status: 'ostödd', reason: 'Tom eller skadad fil' };
    const hash = file.hash ?? `${file.path.split('/').pop()}|${file.sizeBytes}`;
    if (existingHashes.has(hash) || seen.has(hash)) {
      return { file, status: 'dubblett', reason: `Samma innehåll som ${seen.get(hash) ?? 'befintligt dokument'}` };
    }
    seen.set(hash, file.path);
    const suggestion = suggestFiling(
      { fileName: file.path.split('/').pop() ?? file.path, path: file.path, text: file.text, mimeType: file.mimeType },
      properties
    );
    return { file, status: suggestion.needsReview ? 'granska' : 'redo', suggestion };
  });
}

export interface FilingRecord {
  id: string;
  filePath: string;
  destination: string;
  at: string;
  by: string;
  undone?: boolean;
}

/** Revisionslogg för sortering — varje placering kan ångras. */
export class FilingLog {
  private records: FilingRecord[] = [];
  file(rec: Omit<FilingRecord, 'id' | 'at'> & { at?: string }): FilingRecord {
    const r: FilingRecord = {
      ...rec,
      id: `filing-${this.records.length + 1}`,
      at: rec.at ?? new Date().toISOString(),
    };
    this.records.push(r);
    return r;
  }
  undo(id: string): FilingRecord | null {
    const r = this.records.find((x) => x.id === id && !x.undone);
    if (!r) return null;
    r.undone = true;
    return r;
  }
  active() { return this.records.filter((r) => !r.undone); }
  all() { return [...this.records]; }
}

// ---------------------------------------------------------------------------
// Insikter till dashboard/planering
// ---------------------------------------------------------------------------

export interface AiInsight {
  id: string;
  title: string;
  detail: string;
  severity: 'info' | 'varning' | 'akut';
  module: string;
  score: number;
}

export function buildInsights(input: {
  workorders: WorkOrder[];
  components: PropertyComponent[];
  properties: Property[];
  costs?: CostRecord[];
  projects?: Project[];
  now?: Date;
}): AiInsight[] {
  const now = input.now ?? new Date();
  const out: AiInsight[] = [];
  const risks = rankComponentRisks(input.components, input.workorders, now);
  const critical = risks.filter((r) => r.level === 'kritisk' || r.level === 'hög');
  if (critical.length) {
    out.push({
      id: 'risk-components', module: 'Underhållsplan',
      title: `${critical.length} komponenter med hög felrisk`,
      detail: critical.slice(0, 3).map((r) => `${r.name} (${r.kind}, risk ${Math.round(r.riskScore * 100)}%)`).join('; '),
      severity: critical.some((r) => r.level === 'kritisk') ? 'akut' : 'varning',
      score: 90,
    });
  }
  const dueSoon = input.components.filter((c) => {
    const due = c.installationYear + c.lifespanYears;
    return due >= now.getFullYear() && due <= now.getFullYear() + 1;
  });
  if (dueSoon.length) {
    const cost = dueSoon.reduce((a, c) => a + c.replacementCostSek, 0);
    out.push({
      id: 'due-soon', module: 'Underhållsplan',
      title: `${dueSoon.length} komponenter förfaller inom ett år`,
      detail: `Schablonkostnad totalt ${cost.toLocaleString('sv-SE')} kr`,
      severity: 'varning', score: 70,
    });
  }
  // Trend: kategori som ökar senaste 30 dagarna mot föregående 30.
  const day = 24 * 3600 * 1000;
  const recent = new Map<string, number>();
  const before = new Map<string, number>();
  for (const w of input.workorders) {
    const t = new Date(w.createdAt).getTime();
    if (t >= now.getTime() - 30 * day) recent.set(w.faultCategory, (recent.get(w.faultCategory) ?? 0) + 1);
    else if (t >= now.getTime() - 60 * day) before.set(w.faultCategory, (before.get(w.faultCategory) ?? 0) + 1);
  }
  for (const [cat, n] of recent) {
    const prev = before.get(cat) ?? 0;
    if (n >= 4 && n >= prev * 2) {
      out.push({
        id: `trend-${cat}`, module: 'Ärenden',
        title: `Felanmälningar om ${cat} ökar`,
        detail: `${n} senaste 30 dagarna mot ${prev} perioden innan`,
        severity: 'varning', score: 65,
      });
    }
  }
  const triage = input.workorders.filter((w) => w.internallyPrioritized === false && w.status !== 'Stängd');
  if (triage.length) {
    out.push({
      id: 'triage-queue', module: 'Ärenden',
      title: `${triage.length} ärenden väntar på intern prioritering`,
      detail: 'Fastighetshjälpen har förslag redo i triage-kön',
      severity: 'info', score: 50,
    });
  }
  if (input.costs?.length) {
    const anomalies = detectCostAnomalies(input.costs);
    if (anomalies.length) {
      out.push({
        id: 'cost-anomalies', module: 'Ekonomi',
        title: `${anomalies.length} kostnadsavvikelser att granska`,
        detail: anomalies[0].reason,
        severity: 'varning', score: 60,
      });
    }
  }
  const dq = checkDataQuality(input.properties, input.components).filter((i) => i.severity === 'hög');
  if (dq.length) {
    out.push({
      id: 'data-quality', module: 'Register',
      title: `${dq.length} datakvalitetsproblem`,
      detail: dq[0].problem,
      severity: 'info', score: 40,
    });
  }
  for (const project of input.projects || []) {
    const w = warrantyStatus(project.warrantyEndDate, now);
    if (w.state === 'löper-ut-snart' || w.state === 'utgången') {
      out.push({
        id: `warranty-${project.id}`, module: 'Projekt',
        title: `Garanti: ${project.name}`,
        detail: `${w.label}. Kontrollera fel inom garanti innan nya ärenden betalas.`,
        severity: w.state === 'utgången' ? 'info' : 'varning', score: 75,
      });
    }
    const changes = changeLogSummary(project);
    if (changes.lateChanges) {
      out.push({
        id: `late-changes-${project.id}`, module: 'Projekt',
        title: `Sena ändringar: ${project.name}`,
        detail: `${changes.afterNeedsApproval} godkända ändringar efter godkänd behovsanalys, totalt ${changes.totalCostSek.toLocaleString('sv-SE')} kr och ${changes.totalDelayDays} dagars försening. Täta avstämningar och beslut i ändringsloggen håller ordningen.`,
        severity: 'varning', score: 70,
      });
    }
  }
  return out.sort((a, b) => b.score - a.score);
}

// ---------------------------------------------------------------------------
// Möten/projekt: åtgärdspunkter ur anteckningar (extraktivt, lokalt)
// ---------------------------------------------------------------------------

export function extractActionItems(notes: string): Array<{ text: string; owner?: string; due?: string }> {
  const out: Array<{ text: string; owner?: string; due?: string }> = [];
  for (const line of notes.split(/\n|(?<=[.!?])\s+/)) {
    const t = line.trim();
    if (t.length < 8) continue;
    if (!/(ska|behöver|måste|ansvarar|åtgärd|följer upp|beställ|kontakta|skicka|boka)/i.test(t)) continue;
    const owner = t.match(/^([A-ZÅÄÖ][a-zåäö]+)\s+(ska|ansvarar|behöver)/)?.[1];
    const due = t.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1]
      ?? t.match(/senast\s+([a-zåäö]+dag|\d{1,2}\/\d{1,2})/i)?.[1];
    out.push({ text: t.replace(/^[-*•]\s*/, ''), owner, due });
  }
  return out.slice(0, 20);
}

export function summarizeNotes(notes: string, maxSentences = 3): string {
  const sentences = notes.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length > 15);
  if (sentences.length <= maxSentences) return sentences.join(' ');
  const freq = new Map<string, number>();
  for (const t of tokenizeSwedish(notes)) freq.set(t, (freq.get(t) ?? 0) + 1);
  return sentences
    .map((s, i) => ({
      s, i,
      score: tokenizeSwedish(s).reduce((a, t) => a + (freq.get(t) ?? 0), 0) / Math.max(1, s.length / 40),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSentences)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.s)
    .join(' ');
}

// ---------------------------------------------------------------------------
// Virtuell simulator för hela systemet
// ---------------------------------------------------------------------------

export interface SimulatedWorld {
  properties: Property[];
  components: PropertyComponent[];
  cases: AiCase[];
  costs: CostRecord[];
  files: ImportFile[];
  expectedFiling: Array<{ path: string; propertyName: string; kind: DocKind }>;
}

export function simulateWorld(seed = 7): SimulatedWorld {
  const rnd = mulberry32(seed);
  const names = ['Eken', 'Björken', 'Centrumhuset', 'Sjögläntan', 'Tallbo'];
  const areas = ['Centrum', 'Norr', 'Söder', 'Väster', 'Öster'];
  const properties = names.map((name, i) => ({
    id: `sim-prop-${i + 1}`,
    name: `Fastighet ${name}`,
    propertyCode: `SIM-${i + 1}`,
    address: `Exempelgatan ${i + 1}, ${areas[i]}`,
    municipality: 'Exempelstad',
    totalAreaM2: 1000 + Math.floor(rnd() * 4000),
  })) as Property[];
  const kinds = ['Tak', 'Fasad', 'Fönster', 'Hiss', 'Ventilation', 'Värmesystem', 'Stammar (VVS)', 'Elinstallation', 'Brandlarm'] as const;
  const components: PropertyComponent[] = [];
  for (const p of properties) {
    for (const kind of kinds) {
      if (rnd() < 0.25) continue;
      components.push({
        id: `sim-comp-${components.length + 1}`,
        propertyId: p.id,
        name: `${kind} ${p.name}`,
        kind,
        location: 'Hus A',
        installationYear: 1990 + Math.floor(rnd() * 35),
        lifespanYears: 15 + Math.floor(rnd() * 30),
        replacementCostSek: 50000 + Math.floor(rnd() * 900000),
        condition: (1 + Math.floor(rnd() * 5)) as PropertyComponent['condition'],
        createdAt: '2026-01-01T00:00:00.000Z',
      });
    }
  }
  const cases = simulateCases(300, seed);
  const costs: CostRecord[] = [];
  for (let i = 0; i < 60; i++) {
    const d = new Date(2025, Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 27));
    costs.push({
      id: `sim-cost-${i}`,
      propertyId: properties[Math.floor(rnd() * properties.length)].id,
      amountSek: 2000 + Math.floor(rnd() * 20000),
      date: d.toISOString().slice(0, 10),
      supplier: ['Exempelservice AB', 'Driftpartner AB', 'Fastighetsteknik AB'][Math.floor(rnd() * 3)],
    });
  }
  costs.push({ id: 'sim-cost-outlier', amountSek: 950000, date: '2026-01-15', supplier: 'Exempelservice AB' });

  const files: ImportFile[] = [];
  const expectedFiling: SimulatedWorld['expectedFiling'] = [];
  const docSpecs: Array<{ kind: DocKind; file: string; text: string }> = [
    { kind: 'Hyresavtal', file: 'hyresavtal.pdf', text: 'Hyresavtal mellan hyresvärd: Exempelfastigheter AB och hyresgäst: Café Exempel AB. Hyra 12000 kr. Uppsägningstid: 9 månader. Indexklausul KPI. 2026-01-01 till 2029-12-31.' },
    { kind: 'Serviceavtal', file: 'serviceavtal-hiss.pdf', text: 'Serviceavtal för hissunderhåll och jour. Leverantör: Hissservice AB. 45000 kr per år. 2026-01-01 till 2028-12-31.' },
    { kind: 'Planritning', file: 'planritning-plan2.pdf', text: 'Planritning våningsplan 2. Skala 1:100. Rev B. Ritningsnummer A-102.' },
    { kind: 'Fasadritning', file: 'fasad-mot-soder.pdf', text: 'Fasadritning fasad mot söder. Skala 1:50. Rev A.' },
    { kind: 'Besiktningsprotokoll', file: 'besiktning.pdf', text: 'Besiktningsprotokoll med anmärkningar om ventilation. Besiktning 2026-03-15.' },
    { kind: 'Faktura', file: 'faktura-123.pdf', text: 'Faktura fakturanummer 123. Att betala 8500 kr inkl moms. OCR 123456.' },
    { kind: 'Garanti', file: 'garantibevis.pdf', text: 'Garantibevis. Garantitid 5 år från 2026-01-01.' },
    { kind: 'Manual', file: 'manual-ventilation.pdf', text: 'Manual och skötselanvisning för ventilationsaggregat. Driftinstruktion.' },
  ];
  for (const p of properties.slice(0, 3)) {
    for (const spec of docSpecs) {
      const path = `Import/${p.name}/${spec.file}`;
      files.push({
        path, sizeBytes: 10000 + Math.floor(rnd() * 50000),
        hash: `hash-${path}`,
        text: `${p.name} ${p.address}. ${spec.text}`,
      });
      expectedFiling.push({ path, propertyName: p.name, kind: spec.kind });
    }
  }
  // Dubblett + ostödd fil för att testa planen.
  files.push({ ...files[0], path: 'Import/kopia.pdf' });
  files.push({ path: 'Import/program.exe', sizeBytes: 1234, hash: 'hash-exe' });
  return { properties, components, cases, costs, files, expectedFiling };
}

export interface WorldEval {
  filingAccuracy: number;
  kindAccuracy: number;
  duplicatesFound: number;
  unsupportedFound: number;
  anomaliesFound: number;
  insights: number;
}

export function evaluateWorld(world: SimulatedWorld): WorldEval {
  const plan = planFolderImport(world.files, world.properties);
  let kindOk = 0; let fileOk = 0;
  for (const exp of world.expectedFiling) {
    const item = plan.find((p) => p.file.path === exp.path);
    if (item?.suggestion?.category === exp.kind) kindOk++;
    if (item?.suggestion?.propertyName === exp.propertyName && item?.suggestion?.category === exp.kind) fileOk++;
  }
  const n = world.expectedFiling.length || 1;
  return {
    filingAccuracy: Math.round((fileOk / n) * 1000) / 1000,
    kindAccuracy: Math.round((kindOk / n) * 1000) / 1000,
    duplicatesFound: plan.filter((p) => p.status === 'dubblett').length,
    unsupportedFound: plan.filter((p) => p.status === 'ostödd').length,
    anomaliesFound: detectCostAnomalies(world.costs).length,
    insights: buildInsights({
      workorders: [], components: world.components, properties: world.properties, costs: world.costs,
    }).length,
  };
}

// ---------------------------------------------------------------------------
// Kärnan: en ingång för alla moduler
// ---------------------------------------------------------------------------

export class HustomteCore {
  readonly bus = new AiEventBus();
  private engine: Fastighetshjälpen;
  constructor(cases: AiCase[] = [], learned?: AiLearnedState | null) {
    this.engine = new Fastighetshjälpen(cases, learned);
  }
  suggestWorkOrder(text: string, propertyId?: string, components?: PropertyComponent[], excludeCaseId?: string): AiSuggestion {
    return this.engine.suggest({ text, propertyId, components, excludeCaseId });
  }
  learnFromFeedback(fb: Parameters<Fastighetshjälpen['learn']>[0]) {
    const state = this.engine.learn(fb);
    this.bus.emit({ kind: 'feedback', module: 'Fastighetshjälpen', summary: `Rättelse inlärd (${state.corrections} totalt)` });
    return state;
  }
  exportLearnedState() { return this.engine.exportState(); }
  resetLearnedState() { this.engine.resetLearned(); }
  get caseCount() { return this.engine.caseCount; }
}
