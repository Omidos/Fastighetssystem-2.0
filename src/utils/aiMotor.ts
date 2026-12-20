/**
 * Fastighetshjälpen — systemets egen lätta inlärningsmotor.
 *
 * Inte en språkmodell och ingen moln-AI. Fastighetshjälpen är en hybrid av fyra
 * små, förklarbara lager som körs helt lokalt (webbläsare/server/demo):
 *
 *  1. Svensk textnormalisering + fastighetsordbok (synonymer, stamning,
 *     tecken-trigram för stavfel — inspirerat av subword-idén i fastText).
 *  2. Statistisk klassificerare (Naive Bayes med komplementviktning) som
 *     tränas på systemets egna ärenden.
 *  3. Fallminne (case-based reasoning): TF–IDF-likhet mot tidigare ärenden,
 *     används både som röst och för dubblettupptäckt.
 *  4. Kunskapsgraf-regler: kategori → sannolik komponenttyp, komponentens
 *     skick/ålder och fuzzy brådskesignaler (vatten, brand, inlåst …).
 *
 * Personalen bekräftar eller rättar varje förslag. Rättelser lär motorn
 * direkt (online-inlärning med avklingning) och sparas som liten JSON i
 * moduleConfig — exporterbart och migrerbart, inga personuppgifter i
 * vikterna (bara ord→kategori-räknare).
 *
 * Kunden ser aldrig förslag eller prioritet: motorn föreslår internt,
 * människan bestämmer.
 */
import { FAULT_CATEGORIES } from './fastighetDomain.ts';
import type { PropertyComponent, PropertyComponentKind } from '../types/index.ts';
import {
  checklistSignals,
  type FirstLineChecklistRecord,
} from './firstLineChecklists.ts';

export const AI_MOTOR_NAME = 'Fastighetshjälpen';
export const AI_STATE_VERSION = 1;

export interface AiCase {
  id: string;
  text: string;
  category: string;
  priority: 1 | 2 | 3;
  propertyId?: string;
  componentKind?: string;
  createdAt?: string;
}

export interface AiLearnedState {
  version: number;
  /** ord -> kategori -> delta-vikt från personalens rättelser */
  tokenCategory: Record<string, Record<string, number>>;
  /** ord -> prioritet ("1"|"2"|"3") -> delta-vikt */
  tokenPriority: Record<string, Record<string, number>>;
  corrections: number;
  updatedAt: string;
}

export const emptyAiState = (): AiLearnedState => ({
  version: AI_STATE_VERSION,
  tokenCategory: {},
  tokenPriority: {},
  corrections: 0,
  updatedAt: new Date(0).toISOString(),
});

export interface AiSuggestion {
  category: string;
  categoryConfidence: number; // 0..1
  priority: 1 | 2 | 3;
  priorityConfidence: number;
  componentKind: PropertyComponentKind | null;
  duplicates: Array<{ id: string; similarity: number; category: string; text: string }>;
  explanation: {
    tokens: Array<{ token: string; weight: number }>;
    cases: Array<{ id: string; similarity: number; category: string }>;
    rules: string[];
  };
  /** true när motorn är osäker och personalen bör titta extra noga. */
  uncertain: boolean;
}

// ---------------------------------------------------------------------------
// Svensk normalisering
// ---------------------------------------------------------------------------

const STOPWORDS = new Set(
  'och det den som är har inte med för till från vid på av en ett i om men så vi jag man ska kan vill få har hade blir blev vara varit där här när hur vad vem alla någon något ingen mycket lite mer mest andra samma egna vår vårt våra deras hans hennes sin sitt sina mig dig sig oss er dem dom de du ni han hon hen the and'.split(' ')
);

const fold = (s: string) =>
  s.replace(/å/g, 'a').replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/é/g, 'e');

const STEM_SUFFIXES = [
  'igheterna', 'igheternas', 'igheterna', 'ighetern', 'igheterna',
  'heterna', 'heternas', 'heterna', 'heter', 'heten',
  'arnas', 'ernas', 'ornas', 'arna', 'erna', 'orna',
  'andens', 'endens', 'anden', 'enden', 'andet', 'endet',
  'arens', 'erens', 'orens', 'aren', 'eren', 'oren',
  'ande', 'ende', 'arne', 'erne', 'orne',
  'ens', 'ets', 'ars', 'ers', 'ors',
  'ar', 'er', 'or', 'en', 'et', 'na', 'ne',
  'a', 'e', 't', 's',
];

export function stemSwedish(word: string): string {
  let w = word;
  for (const suf of STEM_SUFFIXES) {
    if (w.length - suf.length >= 4 && w.endsWith(suf)) {
      w = w.slice(0, -suf.length);
      break;
    }
  }
  return w;
}

/** Tokeniserar svensk text: ord, stammar, bigram och tecken-trigram. */
export function tokenizeSwedish(text: string): string[] {
  const raw = String(text ?? '')
    .toLowerCase()
    .replace(/[^a-zåäöé0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  const out: string[] = [];
  const stems: string[] = [];
  for (const w of raw) {
    const st = stemSwedish(fold(w));
    stems.push(st);
    out.push(st);
    // Subword-trigram gör motorn tålig mot stavfel/sammansättningar.
    if (st.length >= 6) {
      for (let i = 0; i + 3 <= st.length; i++) out.push('~' + st.slice(i, i + 3));
    }
  }
  for (let i = 0; i + 1 < stems.length; i++) out.push(stems[i] + ' ' + stems[i + 1]);
  return out;
}

// ---------------------------------------------------------------------------
// Fastighetsordbok: synonymer/signaler -> kategori, komponent, brådska
// ---------------------------------------------------------------------------

interface LexEntry {
  category: string;
  component?: PropertyComponentKind;
  urgency?: number; // 0..1 fuzzy brådska
  weight?: number;
}

const L = (category: string, component?: PropertyComponentKind, urgency = 0, weight = 2): LexEntry => ({
  category, component, urgency, weight,
});

export const FASTIGHETSORDBOK: Record<string, LexEntry> = {
  // VVS / vatten
  kran: L('VVS', 'Stammar (VVS)', 0.2), blandare: L('VVS', 'Stammar (VVS)'),
  vattenlacka: L('VVS', 'Stammar (VVS)', 1, 4), lacka: L('VVS', 'Stammar (VVS)', 0.6),
  lacker: L('VVS', 'Stammar (VVS)', 0.6), dropp: L('VVS', 'Stammar (VVS)', 0.3),
  avlopp: L('VVS', 'Stammar (VVS)', 0.5), stopp: L('VVS', 'Stammar (VVS)', 0.6),
  toalett: L('VVS', 'Stammar (VVS)', 0.4), wc: L('VVS', 'Stammar (VVS)', 0.4),
  spol: L('VVS', 'Stammar (VVS)', 0.3), ror: L('VVS', 'Stammar (VVS)', 0.5),
  vatten: L('VVS', 'Stammar (VVS)', 0.4), dusch: L('VVS'), tvattstall: L('VVS'),
  // Värme & kyla
  varme: L('Värme & Kyla', 'Värmesystem', 0.5), element: L('Värme & Kyla', 'Värmesystem', 0.4),
  radiator: L('Värme & Kyla', 'Värmesystem', 0.4), kallt: L('Värme & Kyla', 'Värmesystem', 0.6),
  frys: L('Värme & Kyla', 'Värmesystem', 0.7), varm: L('Värme & Kyla', 'Värmesystem', 0.3),
  ac: L('Värme & Kyla', 'Värmesystem', 0.2), kyla: L('Värme & Kyla', 'Värmesystem', 0.2),
  termostat: L('Värme & Kyla', 'Värmesystem'), panna: L('Värme & Kyla', 'Värmesystem', 0.6),
  // Ventilation
  ventilation: L('Ventilation (OVK)', 'Ventilation', 0.3), flakt: L('Ventilation (OVK)', 'Ventilation', 0.3),
  luft: L('Ventilation (OVK)', 'Ventilation', 0.2), ovk: L('Ventilation (OVK)', 'Ventilation'),
  filter: L('Ventilation (OVK)', 'Ventilation'), imma: L('Ventilation (OVK)', 'Ventilation', 0.2),
  lukt: L('Ventilation (OVK)', 'Ventilation', 0.3), fukt: L('Ventilation (OVK)', undefined, 0.5),
  // El & belysning
  el: L('El & belysning', 'Elinstallation', 0.4), lampa: L('El & belysning', 'Elinstallation'),
  belysning: L('El & belysning', 'Elinstallation'), strom: L('El & belysning', 'Elinstallation', 0.7),
  stromavbrott: L('El & belysning', 'Elinstallation', 0.9, 4), sakring: L('El & belysning', 'Elinstallation', 0.5),
  uttag: L('El & belysning', 'Elinstallation', 0.3), gnist: L('El & belysning', 'Elinstallation', 1, 4),
  // Lås & passage / dörrar
  las: L('Lås & passage', undefined, 0.5), nyckel: L('Lås & passage', undefined, 0.5),
  inlast: L('Lås & passage', undefined, 1, 4), passage: L('Lås & passage', undefined, 0.4),
  tagg: L('Lås & passage', undefined, 0.4), kodlas: L('Lås & passage', undefined, 0.5),
  dorr: L('Dörrautomatik', undefined, 0.4), dorrautomatik: L('Dörrautomatik', undefined, 0.5),
  oppna: L('Dörrautomatik', undefined, 0.3), stang: L('Dörrautomatik', undefined, 0.3),
  // Hiss
  hiss: L('Hiss', 'Hiss', 0.6, 3), fastnat: L('Hiss', 'Hiss', 1, 3),
  // Larm / brand
  larm: L('Larm', 'Brandlarm', 0.8, 3), brand: L('Brandskydd (SBA)', 'Brandlarm', 1, 4),
  rok: L('Brandskydd (SBA)', 'Brandlarm', 1, 4), brandvarn: L('Brandskydd (SBA)', 'Brandlarm', 0.7),
  sba: L('Brandskydd (SBA)', 'Brandlarm'), slacker: L('Brandskydd (SBA)', 'Brandlarm'),
  // Byggnad
  tak: L('Byggnad & ytskikt', 'Tak', 0.5), fasad: L('Byggnad & ytskikt', 'Fasad', 0.3),
  fonster: L('Byggnad & ytskikt', 'Fönster', 0.4), spricka: L('Byggnad & ytskikt', undefined, 0.4),
  malning: L('Byggnad & ytskikt'), golv: L('Byggnad & ytskikt'), vagg: L('Byggnad & ytskikt'),
  // IT / nätverk / AV
  dator: L('IT & Datorer'), skrivare: L('IT & Datorer'), inlogg: L('IT & Datorer'),
  natverk: L('Nätverk & Fiber'), wifi: L('Nätverk & Fiber'), fiber: L('Nätverk & Fiber'),
  internet: L('Nätverk & Fiber'), kamera: L('Kameror & AV'), projektor: L('Kameror & AV'),
  skarm: L('Kameror & AV'),
  // Vitvaror / kök
  kyl: L('Vitvaror & Kök', undefined, 0.4), frysbox: L('Vitvaror & Kök', undefined, 0.5),
  diskmaskin: L('Vitvaror & Kök', undefined, 0.4), spis: L('Vitvaror & Kök', undefined, 0.4),
  tvattmaskin: L('Vitvaror & Kök', undefined, 0.4), ugn: L('Vitvaror & Kök'),
  // Övrigt
  skadedjur: L('Skadedjur', undefined, 0.5, 3), ratt: L('Skadedjur', undefined, 0.6),
  myr: L('Skadedjur', undefined, 0.3), sno: L('Utemiljö & Städ', undefined, 0.4),
  halk: L('Utemiljö & Städ', undefined, 0.7), stad: L('Utemiljö & Städ'),
  sopor: L('Utemiljö & Städ'), mobel: L('Möbler & Inventarier'), stol: L('Möbler & Inventarier'),
  bord: L('Möbler & Inventarier'),
};

const LEXICON_NORM = new Map<string, LexEntry>();
for (const [word, e] of Object.entries(FASTIGHETSORDBOK)) {
  LEXICON_NORM.set(stemSwedish(fold(word)), e);
}

const CATEGORY_COMPONENT: Record<string, PropertyComponentKind> = {
  VVS: 'Stammar (VVS)',
  'Värme & Kyla': 'Värmesystem',
  'Ventilation (OVK)': 'Ventilation',
  'El & belysning': 'Elinstallation',
  Hiss: 'Hiss',
  Larm: 'Brandlarm',
  'Brandskydd (SBA)': 'Brandlarm',
  'Byggnad & ytskikt': 'Fasad',
};

const URGENCY_PHRASES: Array<{ re: RegExp; score: number; label: string }> = [
  { re: /brand|rök|rok\b|eld/i, score: 1, label: 'brand/rök' },
  { re: /vattenläcka|vattenlacka|översvämning|oversvamning|sprut/i, score: 1, label: 'vattenläcka' },
  { re: /inlåst|inlast|fastnat i hiss|hiss.*fast/i, score: 1, label: 'person fast/inlåst' },
  { re: /strömavbrott|stromavbrott|ingen ström|ingen strom|gnist/i, score: 0.9, label: 'strömproblem' },
  { re: /ingen värme|ingen varme|kallt.*(inne|lokal|rum)|fryser/i, score: 0.8, label: 'ingen värme' },
  { re: /avlopp.*stopp|stopp i avlopp|toalett.*(stopp|översväm)/i, score: 0.8, label: 'avloppsstopp' },
  { re: /akut|brådskande|bradskande|omedelbart|farligt/i, score: 0.8, label: 'akut-markering' },
  { re: /läcker|lacker|dropp/i, score: 0.55, label: 'läckage' },
  { re: /trasig|fungerar inte|ur funktion|fel på/i, score: 0.35, label: 'funktion ur drift' },
];

// ---------------------------------------------------------------------------
// Motorn
// ---------------------------------------------------------------------------

interface IndexedCase extends AiCase {
  tokens: string[];
  tf: Map<string, number>;
}

const DECAY = 0.995; // avklingning per rättelse för gamla deltan

export class Fastighetshjälpen {
  private cases: IndexedCase[] = [];
  private df = new Map<string, number>();
  private catToken = new Map<string, Map<string, number>>();
  private catCount = new Map<string, number>();
  private priToken = new Map<string, Map<string, number>>();
  private priCount = new Map<string, number>();
  private vocab = new Set<string>();
  state: AiLearnedState;

  constructor(cases: AiCase[] = [], learned?: AiLearnedState | null) {
    this.state = learned && learned.version === AI_STATE_VERSION
      ? JSON.parse(JSON.stringify(learned)) as AiLearnedState
      : emptyAiState();
    for (const c of cases) this.indexCase(c);
    // Ordboken som pseudo-observationer: motorn kan något redan dag ett.
    for (const [word, e] of LEXICON_NORM) {
      this.addCount(this.catToken, e.category, word, e.weight ?? 2);
      this.catCount.set(e.category, (this.catCount.get(e.category) ?? 0) + 0.5);
      this.vocab.add(word);
    }
  }

  private addCount(map: Map<string, Map<string, number>>, key: string, token: string, w: number) {
    let m = map.get(key);
    if (!m) { m = new Map(); map.set(key, m); }
    m.set(token, (m.get(token) ?? 0) + w);
  }

  private indexCase(c: AiCase) {
    const tokens = tokenizeSwedish(c.text);
    const tf = new Map<string, number>();
    for (const t of tokens) { tf.set(t, (tf.get(t) ?? 0) + 1); this.vocab.add(t); }
    for (const t of tf.keys()) this.df.set(t, (this.df.get(t) ?? 0) + 1);
    this.cases.push({ ...c, tokens, tf });
    this.catCount.set(c.category, (this.catCount.get(c.category) ?? 0) + 1);
    this.priCount.set(String(c.priority), (this.priCount.get(String(c.priority)) ?? 0) + 1);
    for (const [t, n] of tf) {
      const w = Math.min(n, 3);
      this.addCount(this.catToken, c.category, t, w);
      this.addCount(this.priToken, String(c.priority), t, w);
    }
  }

  get caseCount() { return this.cases.length; }

  private nbScores(
    tokens: string[],
    table: Map<string, Map<string, number>>,
    counts: Map<string, number>,
    learned: Record<string, Record<string, number>>,
    keys: string[]
  ): Map<string, number> {
    const V = Math.max(this.vocab.size, 50);
    const total = [...counts.values()].reduce((a, b) => a + b, 0) || 1;
    const scores = new Map<string, number>();
    for (const key of keys) {
      const m = table.get(key);
      const denom = (m ? [...m.values()].reduce((a, b) => a + b, 0) : 0) + V;
      let s = Math.log(((counts.get(key) ?? 0) + 0.5) / (total + 0.5 * keys.length));
      for (const t of tokens) {
        const learnedDelta = learned[t]?.[key] ?? 0;
        const c = (m?.get(t) ?? 0) + Math.max(learnedDelta, -0.9);
        s += Math.log((c + 1) / denom);
      }
      scores.set(key, s);
    }
    return scores;
  }

  private idf(token: string): number {
    const df = this.df.get(token) ?? 0;
    return Math.log(1 + this.cases.length / (1 + df)) + 0.1;
  }

  private similarCases(tokens: string[], propertyId?: string, limit = 5) {
    const qtf = new Map<string, number>();
    for (const t of tokens) qtf.set(t, (qtf.get(t) ?? 0) + 1);
    let qNorm = 0;
    for (const [t, n] of qtf) qNorm += (n * this.idf(t)) ** 2;
    qNorm = Math.sqrt(qNorm) || 1;
    const scored: Array<{ c: IndexedCase; sim: number }> = [];
    for (const c of this.cases) {
      let dot = 0; let cNorm = 0;
      for (const [t, n] of c.tf) {
        const w = n * this.idf(t);
        cNorm += w * w;
        const q = qtf.get(t);
        if (q) dot += q * this.idf(t) * w;
      }
      let sim = dot / (qNorm * (Math.sqrt(cNorm) || 1));
      if (propertyId && c.propertyId === propertyId) sim *= 1.15; // samma hus väger tyngre
      if (sim > 0.05) scored.push({ c, sim: Math.min(sim, 1) });
    }
    return scored.sort((a, b) => b.sim - a.sim).slice(0, limit);
  }

  suggest(input: {
    text: string;
    propertyId?: string;
    components?: PropertyComponent[];
    excludeCaseId?: string;
    /** Första-linjen-checklista från felanmälan — fakta före gissning. */
    firstLineChecklist?: FirstLineChecklistRecord | null;
  }): AiSuggestion {
    const tokens = tokenizeSwedish(input.text);
    const categories = [...FAULT_CATEGORIES] as string[];
    const rules: string[] = [];

    // Lager 2: Naive Bayes
    const nb = this.nbScores(tokens, this.catToken, this.catCount, this.state.tokenCategory, categories);
    // Lager 1: ordbok
    const lex = new Map<string, number>();
    let urgency = 0;
    let lexComponent: PropertyComponentKind | undefined;
    const hitTokens: Array<{ token: string; weight: number }> = [];
    for (const t of new Set(tokens)) {
      const e = LEXICON_NORM.get(t);
      if (!e) continue;
      lex.set(e.category, (lex.get(e.category) ?? 0) + (e.weight ?? 2));
      urgency = Math.max(urgency, e.urgency ?? 0);
      if (e.component && !lexComponent) lexComponent = e.component;
      hitTokens.push({ token: t, weight: e.weight ?? 2 });
    }
    if (hitTokens.length) rules.push(`Ordboksträffar: ${hitTokens.map((h) => h.token).join(', ')}`);
    // Lager 3: fallminne
    const sims = this.similarCases(tokens, input.propertyId)
      .filter((s) => s.c.id !== input.excludeCaseId);
    const caseVote = new Map<string, number>();
    for (const s of sims) caseVote.set(s.c.category, (caseVote.get(s.c.category) ?? 0) + s.sim);

    // Fusion: normalisera varje lager till 0..1 och vikta.
    const norm = (m: Map<string, number>) => {
      const vals = categories.map((c) => m.get(c) ?? -Infinity);
      const max = Math.max(...vals);
      const exps = vals.map((v) => Math.exp(Math.max(v - max, -30)));
      const sum = exps.reduce((a, b) => a + b, 0) || 1;
      return new Map(categories.map((c, i) => [c, exps[i] / sum]));
    };
    const normPlain = (m: Map<string, number>) => {
      const sum = [...m.values()].reduce((a, b) => a + b, 0);
      return new Map(categories.map((c) => [c, sum ? (m.get(c) ?? 0) / sum : 0]));
    };
    const pNb = norm(nb);
    const pLex = normPlain(lex);
    const pCase = normPlain(caseVote);
    const hasLex = lex.size > 0;
    const hasCase = caseVote.size > 0;
    const wNb = 0.5;
    const wLex = hasLex ? 0.25 : 0;
    const wCase = hasCase ? 0.25 : 0;
    const wSum = wNb + wLex + wCase;
    const fused = categories
      .map((c) => ({
        c,
        p: (wNb * (pNb.get(c) ?? 0) + wLex * (pLex.get(c) ?? 0) + wCase * (pCase.get(c) ?? 0)) / wSum,
      }))
      .sort((a, b) => b.p - a.p);
    const category = fused[0].c;
    const margin = fused[0].p - (fused[1]?.p ?? 0);
    const categoryConfidence = Math.min(0.98, Math.max(0.05, fused[0].p * 0.7 + margin * 0.6));

    // Prioritet: NB + fuzzy brådska + komponentens skick (lager 4)
    const priNb = this.nbScores(tokens, this.priToken, this.priCount, this.state.tokenPriority, ['1', '2', '3']);
    const priVals = ['1', '2', '3'].map((k) => priNb.get(k) ?? -Infinity);
    const priMax = Math.max(...priVals);
    const priExp = priVals.map((v) => Math.exp(Math.max(v - priMax, -30)));
    const priSum = priExp.reduce((a, b) => a + b, 0) || 1;
    const priP = priExp.map((v) => v / priSum); // [P1,P2,P3]
    for (const u of URGENCY_PHRASES) {
      if (u.re.test(input.text)) {
        urgency = Math.max(urgency, u.score);
        rules.push(`Brådskesignal: ${u.label}`);
      }
    }
    // Första-linjen-checklista: svaren väger tyngre än fritextgissningar.
    const flSignals = checklistSignals(input.firstLineChecklist);
    if (flSignals.urgency > 0) urgency = Math.max(urgency, flSignals.urgency);
    rules.push(...flSignals.rules);
    const componentKind = lexComponent ?? CATEGORY_COMPONENT[category] ?? null;
    let componentBoost = 0;
    if (componentKind && input.components?.length) {
      const rel = input.components.filter(
        (c) => c.kind === componentKind && (!input.propertyId || c.propertyId === input.propertyId)
      );
      const worst = rel.sort((a, b) => a.condition - b.condition)[0];
      if (worst) {
        const age = new Date().getFullYear() - worst.installationYear;
        const overdue = age >= worst.lifespanYears;
        if (worst.condition <= 2 || overdue) {
          componentBoost = 0.2;
          rules.push(
            `Komponenten ${worst.name} (${worst.kind}) har skick ${worst.condition}/5${overdue ? ' och passerad livslängd' : ''}`
          );
        }
      }
    }
    // Förväntad prioritetspoäng 1..3, dras mot 1 av brådska.
    const expected = priP[0] * 1 + priP[1] * 2 + priP[2] * 3;
    const adjusted = expected - urgency * 1.1 - componentBoost;
    const priority = (adjusted <= 1.45 ? 1 : adjusted <= 2.35 ? 2 : 3) as 1 | 2 | 3;
    const priorityConfidence = Math.min(
      0.95,
      Math.max(0.1, (priP[priority - 1] ?? 0.33) * 0.6 + urgency * 0.35 + 0.1)
    );

    const duplicates = sims
      .filter((s) => s.sim >= 0.55)
      .map((s) => ({ id: s.c.id, similarity: Math.round(s.sim * 100) / 100, category: s.c.category, text: s.c.text }));

    return {
      category,
      categoryConfidence: Math.round(categoryConfidence * 100) / 100,
      priority,
      priorityConfidence: Math.round(priorityConfidence * 100) / 100,
      componentKind,
      duplicates,
      explanation: {
        tokens: hitTokens.sort((a, b) => b.weight - a.weight).slice(0, 6),
        cases: sims.slice(0, 3).map((s) => ({
          id: s.c.id,
          similarity: Math.round(s.sim * 100) / 100,
          category: s.c.category,
        })),
        rules,
      },
      uncertain: categoryConfidence < 0.45,
    };
  }

  /**
   * Online-inlärning: personalen bekräftar eller rättar ett förslag.
   * Rätt kategori/prioritet förstärks, fel förslag försvagas, gamla
   * deltan klingar av så motorn följer verksamhetens språk över tid.
   */
  learn(feedback: {
    text: string;
    suggestedCategory: string;
    suggestedPriority: 1 | 2 | 3;
    finalCategory: string;
    finalPriority: 1 | 2 | 3;
  }): AiLearnedState {
    for (const table of [this.state.tokenCategory, this.state.tokenPriority]) {
      for (const key of Object.keys(table)) {
        for (const sub of Object.keys(table[key])) {
          table[key][sub] *= DECAY;
          if (Math.abs(table[key][sub]) < 0.01) delete table[key][sub];
        }
        if (!Object.keys(table[key]).length) delete table[key];
      }
    }
    const tokens = [...new Set(tokenizeSwedish(feedback.text))].filter((t) => !t.startsWith('~'));
    const bump = (
      table: Record<string, Record<string, number>>,
      token: string,
      key: string,
      delta: number
    ) => {
      table[token] = table[token] ?? {};
      table[token][key] = Math.max(-3, Math.min(6, (table[token][key] ?? 0) + delta));
    };
    const catCorrect = feedback.suggestedCategory === feedback.finalCategory;
    const priCorrect = feedback.suggestedPriority === feedback.finalPriority;
    for (const t of tokens) {
      bump(this.state.tokenCategory, t, feedback.finalCategory, catCorrect ? 0.4 : 1.2);
      if (!catCorrect) bump(this.state.tokenCategory, t, feedback.suggestedCategory, -1.0);
      bump(this.state.tokenPriority, t, String(feedback.finalPriority), priCorrect ? 0.3 : 0.9);
      if (!priCorrect) bump(this.state.tokenPriority, t, String(feedback.suggestedPriority), -0.7);
    }
    this.state.corrections += 1;
    this.state.updatedAt = new Date().toISOString();
    return this.exportState();
  }

  exportState(): AiLearnedState {
    return JSON.parse(JSON.stringify(this.state)) as AiLearnedState;
  }

  resetLearned() {
    this.state = emptyAiState();
  }
}

/** Bygger träningsfall från systemets ärenden (endast internt prioriterade). */
export function casesFromWorkOrders(
  workorders: Array<{
    id: string; title: string; description: string; faultCategory: string;
    priority: 1 | 2 | 3; propertyId: string; internallyPrioritized?: boolean; createdAt: string;
  }>
): AiCase[] {
  return workorders
    .filter((w) => w.internallyPrioritized !== false && w.faultCategory)
    .map((w) => ({
      id: w.id,
      text: `${w.title}. ${w.description}`,
      category: w.faultCategory,
      priority: w.priority,
      propertyId: w.propertyId,
      createdAt: w.createdAt,
    }));
}

// ---------------------------------------------------------------------------
// Virtuell simulator: syntetiska svenska felanmälningar för träning/test
// ---------------------------------------------------------------------------

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimTemplate { category: string; priority: 1 | 2 | 3; texts: string[] }

export const SIM_TEMPLATES: SimTemplate[] = [
  { category: 'VVS', priority: 1, texts: ['Vattenläcka under diskbänken, det sprutar vatten', 'Rör har spruckit i källaren, översvämning på golvet', 'Toaletten svämmar över, stopp i avloppet'] },
  { category: 'VVS', priority: 2, texts: ['Kranen droppar i köket', 'Dåligt tryck i duschen', 'Blandaren läcker lite vid handtaget'] },
  { category: 'Värme & Kyla', priority: 1, texts: ['Ingen värme i hela lokalen, det är iskallt inne', 'Elementen är kalla trots att det är minusgrader'] },
  { category: 'Värme & Kyla', priority: 3, texts: ['Det är lite varmt i mötesrummet på eftermiddagen', 'Termostaten verkar visa fel temperatur'] },
  { category: 'Ventilation (OVK)', priority: 2, texts: ['Ventilationen låter mycket i kontoret', 'Dålig luft och imma på fönstren', 'Fläkten i badrummet fungerar inte'] },
  { category: 'El & belysning', priority: 1, texts: ['Strömavbrott i hela trapphuset', 'Det gnistrar från eluttaget i köket'] },
  { category: 'El & belysning', priority: 3, texts: ['Lampan i korridoren blinkar', 'Belysningen i förrådet är trasig'] },
  { category: 'Lås & passage', priority: 1, texts: ['Person inlåst i lokalen, låset har gått i baklås', 'Ytterdörren går inte att låsa'] },
  { category: 'Lås & passage', priority: 2, texts: ['Passagetaggen fungerar inte vid entrén', 'Kodlåset svarar inte på koden'] },
  { category: 'Dörrautomatik', priority: 2, texts: ['Automatiska dörren öppnar inte', 'Dörrautomatiken stänger för snabbt'] },
  { category: 'Hiss', priority: 1, texts: ['Hissen har fastnat mellan våningarna med person i', 'Hissen står stilla och larmar'] },
  { category: 'Hiss', priority: 3, texts: ['Hissen låter skrapande när den åker', 'Knappen till våning 3 i hissen är trög'] },
  { category: 'Larm', priority: 1, texts: ['Larmet går utan anledning i byggnaden', 'Inbrottslarmet tjuter konstant'] },
  { category: 'Brandskydd (SBA)', priority: 1, texts: ['Brandvarnaren piper och det luktar rök', 'Rök i trapphuset'] },
  { category: 'Brandskydd (SBA)', priority: 3, texts: ['Brandsläckaren ska kontrolleras enligt SBA', 'Brandvarnaren behöver nytt batteri'] },
  { category: 'Byggnad & ytskikt', priority: 2, texts: ['Spricka i fasaden vid entrén', 'Fönstret går inte att stänga ordentligt', 'Taket läcker vid kraftigt regn'] },
  { category: 'IT & Datorer', priority: 2, texts: ['Skrivaren på plan 2 fungerar inte', 'Datorn startar inte efter uppdatering'] },
  { category: 'Nätverk & Fiber', priority: 2, texts: ['Wifi fungerar inte i konferensrummet', 'Ingen internetanslutning i lokalen'] },
  { category: 'Kameror & AV', priority: 3, texts: ['Projektorn visar suddig bild', 'Kameran vid parkeringen är offline'] },
  { category: 'Vitvaror & Kök', priority: 2, texts: ['Diskmaskinen läcker vatten på golvet', 'Kylen håller inte kylan'] },
  { category: 'Skadedjur', priority: 2, texts: ['Råttor har setts vid soprummet', 'Myror i köket'] },
  { category: 'Utemiljö & Städ', priority: 2, texts: ['Halkigt vid entrén, behöver sandas', 'Snö blockerar infarten'] },
  { category: 'Möbler & Inventarier', priority: 3, texts: ['Stolen i väntrummet är trasig', 'Bordet i personalrummet vinglar'] },
];

const SIM_PLACES = ['i hus A', 'på plan 2', 'i källaren', 'vid entrén', 'i trapphus B', 'i lokalen', 'på vinden', 'i garaget'];
const SIM_OPENERS = ['', 'Hej, ', 'Anmälan: ', 'Det är problem — ', ''];
const TYPO_SWAPS: Array<[RegExp, string]> = [
  [/ä/g, 'a'], [/ö/g, 'o'], [/å/g, 'a'], [/ck/g, 'k'], [/lj/g, 'j'],
];

/** Genererar deterministiska syntetiska ärenden (påhittade) för träning/utvärdering. */
export function simulateCases(count: number, seed = 42): AiCase[] {
  const rnd = mulberry32(seed);
  const out: AiCase[] = [];
  for (let i = 0; i < count; i++) {
    const tpl = SIM_TEMPLATES[Math.floor(rnd() * SIM_TEMPLATES.length)];
    let text = tpl.texts[Math.floor(rnd() * tpl.texts.length)];
    if (rnd() < 0.5) text += ' ' + SIM_PLACES[Math.floor(rnd() * SIM_PLACES.length)];
    text = SIM_OPENERS[Math.floor(rnd() * SIM_OPENERS.length)] + text;
    if (rnd() < 0.25) {
      const [re, rep] = TYPO_SWAPS[Math.floor(rnd() * TYPO_SWAPS.length)];
      text = text.replace(re, rep);
    }
    out.push({
      id: `sim-${seed}-${i}`,
      text,
      category: tpl.category,
      priority: tpl.priority,
      propertyId: `sim-fastighet-${1 + Math.floor(rnd() * 5)}`,
    });
  }
  return out;
}

export interface AiEvalResult {
  total: number;
  categoryAccuracy: number;
  priorityAccuracy: number;
  priorityWithinOne: number;
  confusion: Array<{ expected: string; got: string; count: number }>;
}

export function evaluateEngine(engine: Fastighetshjälpen, cases: AiCase[]): AiEvalResult {
  let catOk = 0; let priOk = 0; let priNear = 0;
  const conf = new Map<string, number>();
  for (const c of cases) {
    const s = engine.suggest({ text: c.text, propertyId: c.propertyId, excludeCaseId: c.id });
    if (s.category === c.category) catOk++;
    else conf.set(`${c.category} → ${s.category}`, (conf.get(`${c.category} → ${s.category}`) ?? 0) + 1);
    if (s.priority === c.priority) priOk++;
    if (Math.abs(s.priority - c.priority) <= 1) priNear++;
  }
  const n = cases.length || 1;
  return {
    total: cases.length,
    categoryAccuracy: Math.round((catOk / n) * 1000) / 1000,
    priorityAccuracy: Math.round((priOk / n) * 1000) / 1000,
    priorityWithinOne: Math.round((priNear / n) * 1000) / 1000,
    confusion: [...conf.entries()]
      .map(([k, count]) => { const [expected, got] = k.split(' → '); return { expected, got, count }; })
      .sort((a, b) => b.count - a.count)
      .slice(0, 8),
  };
}

/** Saniterar inlärd state från klient/lagring: bara små tal-tabeller, storlekstak. */
export function sanitizeAiState(raw: unknown): AiLearnedState {
  const empty = emptyAiState();
  if (!raw || typeof raw !== 'object') return empty;
  const r = raw as Record<string, unknown>;
  if (JSON.stringify(raw).length > 512 * 1024) return empty;
  const cleanTable = (v: unknown): Record<string, Record<string, number>> => {
    const out: Record<string, Record<string, number>> = {};
    if (!v || typeof v !== 'object') return out;
    for (const [token, sub] of Object.entries(v as Record<string, unknown>).slice(0, 5000)) {
      if (!sub || typeof sub !== 'object') continue;
      const clean: Record<string, number> = {};
      for (const [k, n] of Object.entries(sub as Record<string, unknown>).slice(0, 40)) {
        if (typeof n === 'number' && Number.isFinite(n)) clean[k.slice(0, 80)] = Math.max(-3, Math.min(6, n));
      }
      if (Object.keys(clean).length) out[token.slice(0, 80)] = clean;
    }
    return out;
  };
  return {
    version: AI_STATE_VERSION,
    tokenCategory: cleanTable(r.tokenCategory),
    tokenPriority: cleanTable(r.tokenPriority),
    corrections: typeof r.corrections === 'number' ? Math.max(0, Math.floor(r.corrections)) : 0,
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : empty.updatedAt,
  };
}
