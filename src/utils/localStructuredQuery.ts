import type {
  AppUser,
  BoundaryRule,
  Installation,
  Occupancy,
  PassageAlarmInventoryItem,
  PermissionModuleKey,
  PlannedAction,
  Project,
  Property,
  PropertyOwner,
  PurchaseItem,
  Supplier,
  WorkOrder,
} from '../types/index.ts';
import { canAccess, isOwnWorkOrder } from './permissions.ts';
import type { RegisterEvidence, StructuredRegister } from './localRegisterAnswers.ts';
import type { KnowledgeSearchHit } from './localKnowledgeBase.ts';
import {
  findGlossaryEntryInQuestion,
  foldSwedishDiacritics,
  getMergedFastighetGlossary,
  normalizeSwedishText,
  recordMatchesGlossaryEntry,
  textContainsGlossaryTerm,
  type FastighetGlossaryEntry,
} from './fastighetGlossary.ts';

export type QueryScope = 'active' | 'archived' | 'all' | 'open' | 'closed';

export interface StructuredQueryLoaders {
  getProperties(): Promise<Property[]>;
  getOccupancies(): Promise<Occupancy[]>;
  getPropertyOwners?(): Promise<PropertyOwner[]>;
  getProjects(): Promise<Project[]>;
  getWorkOrders(): Promise<WorkOrder[]>;
  getSuppliers(): Promise<Supplier[]>;
  getPurchases?(): Promise<PurchaseItem[]>;
  getPlannedActions?(): Promise<PlannedAction[]>;
  getInstallations?(): Promise<Installation[]>;
  getBoundaries?(): Promise<BoundaryRule[]>;
  getPassageInventory?(): Promise<PassageAlarmInventoryItem[]>;
}

export interface ConversationQueryContext {
  register: StructuredRegister;
  entityIds: string[];
  subjectLabel: string;
  baseEntityIds: string[];
  baseSubjectLabel: string;
  scope: QueryScope;
  ownerLabel?: string;
  glossaryTerm?: string;
  propertyId?: string;
  propertyName?: string;
  updatedAt: string;
}

export interface StructuredQueryResult {
  handled: boolean;
  answer: string;
  evidence?: RegisterEvidence;
  hits: KnowledgeSearchHit[];
  nextContext: ConversationQueryContext | null;
  modeLabel: string;
}

export interface MultiQuestionBatchResult {
  questions: string[];
  allHandled: boolean;
  anyHandled: boolean;
  combinedAnswer: string;
  evidence?: RegisterEvidence;
  hits: KnowledgeSearchHit[];
  nextContext: ConversationQueryContext | null;
  unhandledQuestions: string[];
  modeLabel: string;
}

const REGISTER_LABELS: Record<StructuredRegister, string> = {
  properties: 'Lokalregistret',
  occupancies: 'Verksamhetsregistret',
  propertyOwners: 'Fastighetsägarregistret',
  projects: 'Projektregistret',
  workorders: 'Ärenderegistret',
  suppliers: 'Leverantörsregistret',
  purchases: 'Inköps- och beställningsregistret',
  plannedActions: 'Årshjul och planerade åtgärder',
  installations: 'Inventarieregistret',
  boundaries: 'Gränsdragningslistor',
  passageInventory: 'Passage- och larminventering',
};

const REGISTER_PERMS: Record<StructuredRegister, PermissionModuleKey> = {
  properties: 'properties',
  occupancies: 'properties',
  propertyOwners: 'properties',
  projects: 'projects',
  workorders: 'workorders',
  suppliers: 'economy',
  purchases: 'economy',
  plannedActions: 'annual',
  installations: 'properties',
  boundaries: 'properties',
  passageInventory: 'passage',
};

const MAX_INLINE_LIST_ITEMS = 25;
const MAX_SOURCE_HITS = 20;

// ---------------------------------------------------------------------------
// Multi-question splitter
// ---------------------------------------------------------------------------

const POLITENESS_ONLY_RE =
  /^(?:svara\s+(?:kort|tydligt|snabbt|bara\s+med\s+(?:antalet|en\s+siffra))|tack|snälla|gärna)[.!?]*$/i;

export function splitMultiQuestions(rawInput: string): string[] {
  const cleaned = rawInput.replace(/\r\n?/g, '\n').trim();
  if (!cleaned) return [];

  // 1. Split on explicit newlines first
  const rawLines = cleaned
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const segments: string[] = [];
  for (const line of rawLines) {
    // 2. Split inline bulleted items like "- Fråga 1? - Fråga 2? - Lista alla..."
    const bulletParts = line
      .split(/(?:^|\s+)(?:[-•*]|(?:\d+[.)]))\s+(?=[A-ZÅÄÖa-zåäö])/)
      .map((p) => p.trim())
      .filter(Boolean);

    const candidates = bulletParts.length > 1 ? bulletParts : [line.replace(/^(?:[-•*]|\d+[.)])\s+/, '').trim()];

    for (const part of candidates) {
      // 3. Split multiple '?' sentences in a single line (e.g. "Fråga 1? Fråga 2?")
      const qParts = part.split(/(?<=\?)\s+(?=[^\s])/).map((p) => p.trim()).filter(Boolean);
      if (qParts.length > 1) {
        for (const qp of qParts) {
          if (POLITENESS_ONLY_RE.test(qp) && segments.length > 0) {
            segments[segments.length - 1] = `${segments[segments.length - 1]} ${qp}`;
          } else {
            segments.push(qp);
          }
        }
      } else if (part) {
        segments.push(part);
      }
    }
  }

  // Merge trailing politeness-only lines back into previous question
  const merged: string[] = [];
  for (const seg of segments) {
    if (POLITENESS_ONLY_RE.test(seg) && merged.length > 0) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${seg}`;
    } else if (seg.length > 0) {
      merged.push(seg);
    }
  }

  return merged.slice(0, 12);
}

// ---------------------------------------------------------------------------
// Formatting & normalization helpers
// ---------------------------------------------------------------------------

function fmtInt(n: number): string {
  return Math.round(n).toLocaleString('sv-SE');
}

function fmtSek(n: number): string {
  return `${Math.round(n).toLocaleString('sv-SE')} kr`;
}

function fmtArea(n: number): string {
  return `${Math.round(n).toLocaleString('sv-SE')} m²`;
}

function cleanQuestionText(question: string): string {
  return question
    .toLocaleLowerCase('sv-SE')
    .replace(/\b(?:svara\s+(?:kort|tydligt|bara\s+med\s+(?:antalet|en\s+siffra))|tack|snälla)\b/g, ' ')
    .replace(/[?!.,:;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normOwnerName(s?: string): string {
  return (s || '')
    .toLocaleLowerCase('sv-SE')
    .replace(/\b(ab|hb|kb|fastighets|fastigheter|förvaltning|exempelkommunen)\b/g, ' ')
    .replace(/[^a-zåäö0-9]+/g, ' ')
    .trim();
}

export function propertyMatchesOwnerRecord(prop: Property, owner: PropertyOwner): boolean {
  if (prop.ownerId && prop.ownerId === owner.id) return true;
  if (prop.ownerId && prop.ownerId !== owner.id) return false;
  const pLandlord = (prop.landlord || '').trim().toLocaleLowerCase('sv-SE');
  const oName = (owner.name || '').trim().toLocaleLowerCase('sv-SE');
  if (!pLandlord || !oName) return false;
  if (pLandlord === oName) return true;
  const pn = normOwnerName(prop.landlord);
  const on = normOwnerName(owner.name);
  if (pn && on && (pn === on || (pn.length >= 5 && on.length >= 5 && (pn.includes(on) || on.includes(pn))))) {
    return true;
  }
  return false;
}

function getPropertyArea(prop: Property): number | null {
  if (typeof prop.areaSqm === 'number' && Number.isFinite(prop.areaSqm) && prop.areaSqm > 0) {
    return prop.areaSqm;
  }
  if (typeof prop.totalAreaM2 === 'number' && Number.isFinite(prop.totalAreaM2) && prop.totalAreaM2 > 0) {
    return prop.totalAreaM2;
  }
  return null;
}

function getPropertyApartments(prop: Property, occByProp: Map<string, Occupancy[]>): number | null {
  if (typeof prop.apartmentsCount === 'number' && Number.isFinite(prop.apartmentsCount) && prop.apartmentsCount > 0) {
    return prop.apartmentsCount;
  }
  const occs = (occByProp.get(prop.id) || []).filter((o) => !o.archived);
  const occSum = occs.reduce((sum, o) => sum + (typeof o.apartmentsCount === 'number' && o.apartmentsCount > 0 ? o.apartmentsCount : 0), 0);
  return occSum > 0 ? occSum : null;
}

function uniqueById<T extends { id: string }>(rows: T[]): T[] {
  const map = new Map<string, T>();
  for (const row of rows) {
    if (row && typeof row.id === 'string' && row.id) {
      map.set(row.id, row);
    }
  }
  return Array.from(map.values());
}

function createCachedLoaders(loaders: StructuredQueryLoaders): StructuredQueryLoaders {
  const cache = new Map<string, Promise<unknown>>();
  const cached = <T,>(key: string, fn?: () => Promise<T[]>): (() => Promise<T[]>) => {
    return () => {
      if (!fn) return Promise.resolve([]);
      let existing = cache.get(key) as Promise<T[]> | undefined;
      if (!existing) {
        existing = fn().then((rows) => (Array.isArray(rows) ? rows : []));
        cache.set(key, existing);
      }
      return existing;
    };
  };
  return {
    getProperties: cached('properties', loaders.getProperties),
    getOccupancies: cached('occupancies', loaders.getOccupancies),
    getPropertyOwners: cached('propertyOwners', loaders.getPropertyOwners),
    getProjects: cached('projects', loaders.getProjects),
    getWorkOrders: cached('workorders', loaders.getWorkOrders),
    getSuppliers: cached('suppliers', loaders.getSuppliers),
    getPurchases: cached('purchases', loaders.getPurchases),
    getPlannedActions: cached('plannedActions', loaders.getPlannedActions),
    getInstallations: cached('installations', loaders.getInstallations),
    getBoundaries: cached('boundaries', loaders.getBoundaries),
    getPassageInventory: cached('passageInventory', loaders.getPassageInventory),
  };
}

// ---------------------------------------------------------------------------
// Source hit builders (for clickable Källor tab)
// ---------------------------------------------------------------------------

function makePropertyHits(props: Property[]): KnowledgeSearchHit[] {
  return props.slice(0, MAX_SOURCE_HITS).map((p) => {
    const area = getPropertyArea(p);
    const subtitleParts = [
      p.objectNo ? `Objektnr ${p.objectNo}` : '',
      p.address || '',
      area ? fmtArea(area) : '',
      p.landlord || '',
    ].filter(Boolean);
    return {
      score: 100,
      matchedTerms: [],
      relationBoosted: false,
      chunk: {
        id: `struct-prop-${p.id}`,
        kind: 'property',
        entityId: p.id,
        propertyId: p.id,
        title: p.name,
        subtitle: subtitleParts.join(' · ') || 'Lokal',
        body: [
          p.propertyDesignation ? `Fastighetsbeteckning: ${p.propertyDesignation}` : '',
          p.address ? `Adress: ${p.address}` : '',
          p.municipality ? `Kommun: ${p.municipality}` : '',
          area ? `Lokalyta: ${fmtArea(area)}` : '',
          p.landlord ? `Fastighetsägare: ${p.landlord}` : '',
          p.propertyManager ? `Förvaltare: ${p.propertyManager}` : '',
          p.sbaResponsible ? `SBA-ansvarig: ${p.sbaResponsible}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        tokens: [],
        tokenFreq: new Map(),
      },
    };
  });
}

function makeOccupancyHits(occs: Occupancy[], propMap: Map<string, Property>): KnowledgeSearchHit[] {
  return occs.slice(0, MAX_SOURCE_HITS).map((o) => {
    const prop = propMap.get(o.propertyId);
    const subtitleParts = [
      o.unit || o.facilityType || o.typeText || '',
      o.kstl ? `KSTL ${o.kstl}` : '',
      prop ? prop.name : '',
    ].filter(Boolean);
    return {
      score: 100,
      matchedTerms: [],
      relationBoosted: false,
      chunk: {
        id: `struct-occ-${o.id}`,
        kind: 'property',
        entityId: prop ? prop.id : o.propertyId,
        propertyId: prop ? prop.id : o.propertyId,
        title: o.name,
        subtitle: subtitleParts.join(' · ') || 'Verksamhet',
        body: [
          `Verksamhet: ${o.name}`,
          o.unit ? `Avdelning: ${o.unit}` : '',
          o.facilityType ? `Typ: ${o.facilityType}` : '',
          o.typeText ? `Beskrivning: ${o.typeText}` : '',
          o.kstl ? `KSTL: ${o.kstl}` : '',
          o.apartmentsCount ? `Lägenheter: ${o.apartmentsCount}` : '',
          prop ? `Lokal: ${prop.name} (${prop.address || ''})` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        tokens: [],
        tokenFreq: new Map(),
      },
    };
  });
}

function makeProjectHits(projects: Project[], propMap: Map<string, Property>): KnowledgeSearchHit[] {
  return projects.slice(0, MAX_SOURCE_HITS).map((pr) => {
    const prop = propMap.get(pr.propertyId);
    return {
      score: 100,
      matchedTerms: [],
      relationBoosted: false,
      chunk: {
        id: `struct-prj-${pr.id}`,
        kind: 'project',
        entityId: pr.id,
        propertyId: pr.propertyId,
        title: `${pr.projectNumber ? `${pr.projectNumber} · ` : ''}${pr.name}`,
        subtitle: [pr.status, pr.projectType, prop?.name || ''].filter(Boolean).join(' · '),
        body: [
          `Status: ${pr.status}`,
          `Typ: ${pr.projectType}`,
          `Projektledare: ${pr.projectLeader || '-'}`,
          `Budget: ${fmtSek(pr.budgetTotalSek || 0)} · Upparbetat: ${fmtSek(pr.spentTotalSek || 0)}`,
          prop ? `Lokal: ${prop.name}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        tokens: [],
        tokenFreq: new Map(),
      },
    };
  });
}

function makeWorkOrderHits(wos: WorkOrder[], propMap: Map<string, Property>): KnowledgeSearchHit[] {
  return wos.slice(0, MAX_SOURCE_HITS).map((w) => {
    const prop = propMap.get(w.propertyId);
    return {
      score: 100,
      matchedTerms: [],
      relationBoosted: false,
      chunk: {
        id: `struct-wo-${w.id}`,
        kind: 'workorder',
        entityId: w.id,
        propertyId: w.propertyId,
        title: `${w.caseNo} · ${w.title}`,
        subtitle: [w.status, `Prio ${w.priority}`, prop?.name || w.address || ''].filter(Boolean).join(' · '),
        body: [
          `Status: ${w.status} · Prioritet: ${w.priority}`,
          `Tilldelad: ${w.assignedTo || 'Ej tilldelad'}`,
          `Förfallodatum: ${w.dueDate || '-'}`,
          prop ? `Lokal: ${prop.name}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        tokens: [],
        tokenFreq: new Map(),
      },
    };
  });
}

function makeSupplierHits(suppliers: Supplier[]): KnowledgeSearchHit[] {
  return suppliers.slice(0, MAX_SOURCE_HITS).map((s) => ({
    score: 100,
    matchedTerms: [],
    relationBoosted: false,
    chunk: {
      id: `struct-sup-${s.id}`,
      kind: 'supplier',
      entityId: s.id,
      title: s.company,
      subtitle: [s.category || s.scope, s.framework ? 'Ramavtal' : '', s.validTo ? `t.o.m. ${s.validTo}` : '']
        .filter(Boolean)
        .join(' · '),
      body: [
        `Avtal: ${s.contractNumber || s.frameworkAgreement || '-'}`,
        `Kontakt: ${s.contactName || '-'} · ${s.email || ''} · ${s.phone || ''}`,
      ].join('\n'),
      tokens: [],
      tokenFreq: new Map(),
    },
  }));
}

function makePurchaseHits(purchases: PurchaseItem[], propMap: Map<string, Property>): KnowledgeSearchHit[] {
  return purchases.slice(0, MAX_SOURCE_HITS).map((p) => {
    const prop = p.propertyId ? propMap.get(p.propertyId) : undefined;
    return {
      score: 100,
      matchedTerms: [],
      relationBoosted: false,
      chunk: {
        id: `struct-pur-${p.id}`,
        kind: 'purchase',
        entityId: p.id,
        propertyId: p.propertyId,
        title: p.what || 'Beställning',
        subtitle: [fmtSek(p.amountSek || 0), p.supplier, `${p.year}`, p.status].filter(Boolean).join(' · '),
        body: [
          `Belopp: ${fmtSek(p.amountSek || 0)} (${p.category === 'invest' ? 'Investering' : 'Drift'})`,
          `Leverantör: ${p.supplier || '-'}`,
          `Verksamhet: ${p.verksamhet || '-'}`,
          prop ? `Lokal: ${prop.name}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        tokens: [],
        tokenFreq: new Map(),
      },
    };
  });
}

function makeOwnerHits(owners: PropertyOwner[]): KnowledgeSearchHit[] {
  return owners.slice(0, MAX_SOURCE_HITS).map((o) => ({
    score: 100,
    matchedTerms: [],
    relationBoosted: false,
    chunk: {
      id: `struct-owner-${o.id}`,
      kind: 'owner',
      entityId: o.id,
      title: o.name,
      subtitle: [o.ownerType || '', o.phone || o.switchboardPhone || ''].filter(Boolean).join(' · '),
      body: [
        `Typ: ${o.ownerType || '-'}`,
        o.faultReportEmail ? `Felanmälan: ${o.faultReportEmail}` : '',
        o.phone ? `Telefon: ${o.phone}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      tokens: [],
      tokenFreq: new Map(),
    },
  }));
}

function makeBoundaryHits(rules: BoundaryRule[], propMap: Map<string, Property>): KnowledgeSearchHit[] {
  return rules.slice(0, MAX_SOURCE_HITS).map((b) => {
    const isSef = b.propertyId === 'global-sef';
    const prop = isSef ? undefined : propMap.get(b.propertyId);
    const scopeLabel = isSef
      ? 'SEF-standard (Stadsfastigheter)'
      : prop
      ? `Lokalspecifik · ${prop.name}`
      : 'Lokalspecifik';
    return {
      score: 100,
      matchedTerms: [],
      relationBoosted: false,
      chunk: {
        id: `struct-bnd-${b.id}`,
        kind: 'boundary',
        entityId: b.id,
        propertyId: isSef ? undefined : b.propertyId,
        title: `${b.area} — ${b.responsible}`,
        subtitle: [scopeLabel, b.section || '', b.sourcePage ? `s. ${b.sourcePage}` : '']
          .filter(Boolean)
          .join(' · '),
        body: [
          `Källa: ${scopeLabel}`,
          `Område: ${b.area}`,
          `Ansvarig: ${b.responsible}`,
          b.section ? `Avsnitt: ${b.section}` : '',
          b.takeoverSchedule ? `Övertagande: ${b.takeoverSchedule}` : '',
          b.note ? `Notering: ${b.note}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        tokens: [],
        tokenFreq: new Map(),
      },
    };
  });
}

const BOUNDARY_SYNONYM_GROUPS: string[][] = [
  ['ventilation', 'fläkt', 'filter', 'ovk', 'luft', 'köksfläkt', 'aggregat'],
  ['vitvar', 'kyl', 'frys', 'spis', 'ugn', 'diskmaskin', 'tvättmaskin', 'torktumlare', 'torkskåp', 'mikro'],
  ['lås', 'cylinder', 'nyckel', 'beslag', 'handtag', 'dörrstängare', 'passage', 'tagg', 'porttelefon'],
  ['fönster', 'glas', 'persienn', 'solskydd', 'markis', 'fönsterputs'],
  ['dörr', 'entré', 'innerdörr', 'ytterdörr', 'dörrautomatik', 'port'],
  ['målning', 'tapet', 'ytskikt', 'vägg', 'golv', 'matta', 'parkett', 'innertak', 'kakel', 'klinker'],
  ['vvs', 'vatten', 'avlopp', 'kran', 'blandare', 'toalett', 'wc', 'handfat', 'dusch', 'rör', 'stopp', 'golvbrunn'],
  ['el', 'belysning', 'armatur', 'ljuskälla', 'lysrör', 'lampa', 'eluttag', 'säkring', 'jordfelsbrytare', 'elcentral'],
  ['värme', 'radiator', 'element', 'termostat', 'fjärrvärme', 'kyla', 'komfortkyla'],
  ['brand', 'brandskydd', 'brandlarm', 'brandsläckare', 'utrymning', 'nödbelysning', 'sprinkler', 'sba'],
  ['snöröjning', 'sandning', 'halkbekämpning', 'gård', 'utemiljö', 'gräs', 'trädgård', 'mark', 'parkering', 'staket'],
  ['tak', 'fasad', 'hängränna', 'stuprör', 'dränering', 'grund', 'balkong'],
  ['hiss', 'trapphiss', 'lyft'],
  ['städ', 'avfall', 'sopor', 'miljörum', 'skadedjur', 'sanering'],
];

const BOUNDARY_STOPWORDS = new Set([
  'vem', 'vems', 'vad', 'vilka', 'vilken', 'vilket', 'hur', 'när', 'var', 'är', 'det', 'som',
  'ansvarar', 'ansvar', 'ansvarig', 'ansvarsfördelning', 'ansvarsfördelningen',
  'sköter', 'står', 'betalar', 'byter', 'lagar', 'underhåller', 'rengör', 'fixar', 'gäller',
  'säger', 'enligt', 'gränsdragning', 'gränsdragningen', 'gränsdragningslista', 'gränsdragningslistan',
  'gränsdragningsregler', 'gränsdragningsregel', 'gränsdragningsrader', 'standard', 'sef',
  'hyresvärd', 'hyresvärden', 'hyresgäst', 'hyresgästen', 'fastighet', 'stadsfastigheter',
  'lokalspecifik', 'lokalspecifika', 'egen', 'egna', 'avvikande', 'avvikelser', 'avvikelse',
  'för', 'på', 'i', 'hos', 'om', 'av', 'med', 'och', 'eller', 'då', 'den', 'detta', 'dessa',
  'en', 'ett', 'har', 'finns', 'visa', 'lista', 'alla', 'lokal', 'lokalen', 'lokaler', 'fastighet',
  'fastigheten', 'fastigheter', 'vi', 'oss', 'man', 'ska', 'kan', 'mot', 'jämför',
]);

function stemSwedishBoundaryToken(token: string): string {
  const t = normalizeSwedishText(token);
  if (t.length <= 3) return t;
  const suffixes = ['erna', 'arna', 'orna', 'ets', 'ens', 'en', 'et', 'na', 'ar', 'er', 'or', 's'];
  for (const suf of suffixes) {
    if (t.endsWith(suf) && t.length - suf.length >= 3) {
      return t.slice(0, -suf.length);
    }
  }
  return t;
}

function extractBoundaryTopicTokens(question: string, prop: Property | null): string[] {
  let text = normalizeSwedishText(question);
  if (prop) {
    for (const part of [prop.name, prop.address, prop.propertyDesignation, prop.objectNo]) {
      if (!part) continue;
      const pNorm = normalizeSwedishText(part);
      if (pNorm.length >= 3) {
        text = text.replace(pNorm, ' ');
      }
      for (const word of pNorm.split(/\s+/)) {
        if (word.length >= 3) {
          text = text.replace(new RegExp(`(^|\\s)${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'g'), ' ');
        }
      }
    }
  }
  const rawTokens = text
    .split(/[^a-zåäö0-9]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !BOUNDARY_STOPWORDS.has(w));
  return Array.from(new Set(rawTokens));
}

function expandBoundaryToken(token: string): { primary: string; stem: string; synonyms: string[] } {
  const norm = normalizeSwedishText(token);
  const stem = stemSwedishBoundaryToken(norm);
  const synonyms: string[] = [];
  for (const group of BOUNDARY_SYNONYM_GROUPS) {
    const matched = group.some((g) => {
      const gn = normalizeSwedishText(g);
      return norm === gn || stem === gn || norm.startsWith(gn) || gn.startsWith(stem);
    });
    if (matched) {
      for (const g of group) synonyms.push(normalizeSwedishText(g));
    }
  }
  return { primary: norm, stem, synonyms: Array.from(new Set(synonyms)) };
}

function scoreBoundaryRule(rule: BoundaryRule, topicTokens: string[]): number {
  if (topicTokens.length === 0) return 0;
  const areaNorm = normalizeSwedishText(rule.area);
  const sectionNorm = normalizeSwedishText(rule.section || '');
  const noteNorm = normalizeSwedishText(rule.note || '');
  const fullNorm = `${areaNorm} ${sectionNorm} ${noteNorm}`;
  const fullFold = foldSwedishDiacritics(fullNorm);

  let score = 0;
  for (const tok of topicTokens) {
    const { primary, stem, synonyms } = expandBoundaryToken(tok);
    const pFold = foldSwedishDiacritics(primary);
    const sFold = foldSwedishDiacritics(stem);

    if (areaNorm === primary || areaNorm === stem) {
      score += 12;
    } else if (areaNorm.includes(primary) || (stem.length >= 3 && areaNorm.includes(stem))) {
      score += 8;
    } else if (sectionNorm.includes(primary) || (stem.length >= 3 && sectionNorm.includes(stem))) {
      score += 5;
    } else if (noteNorm.includes(primary) || (stem.length >= 3 && noteNorm.includes(stem))) {
      score += 4;
    } else if (pFold.length >= 3 && (fullFold.includes(pFold) || (sFold.length >= 3 && fullFold.includes(sFold)))) {
      score += 4;
    } else if (synonyms.some((syn) => syn.length >= 3 && areaNorm.includes(syn))) {
      score += 3.5;
    } else if (synonyms.some((syn) => syn.length >= 3 && fullNorm.includes(syn))) {
      score += 2;
    }
  }
  return score;
}

function formatBoundaryRuleLine(rule: BoundaryRule): string {
  const details = [
    rule.section ? rule.section : '',
    rule.note ? rule.note : '',
    rule.takeoverSchedule ? `Övertagande: ${rule.takeoverSchedule}` : '',
    rule.sourcePage ? `s. ${rule.sourcePage}` : '',
  ].filter(Boolean);
  return `- ${rule.area}: ${rule.responsible}${details.length > 0 ? ` (${details.join(' · ')})` : ''}`;
}

function isBoundaryResponsibilityQuestion(qNorm: string, prev: ConversationQueryContext | null): boolean {
  if (/(?<![\p{L}\p{N}])(gränsdragning(?:ar|en|slista|slistan|sregel|sregler|srader)?|ansvarsfördelning(?:en)?|hyresvärd\s+eller\s+hyresgäst|hyresvärden\s+eller\s+hyresgästen|fastighet\s+eller\s+stadsfastigheter|sef[- ]?standard)(?![\p{L}\p{N}])/iu.test(qNorm)) {
    return true;
  }
  if (/(?<![\p{L}\p{N}])(vem\s+(?:ansvarar\s+för|sköter|står\s+för|betalar(?:\s+för)?|byter|lagar|underhåller|rengör|fixar)|vems\s+ansvar\s+(?:är|ligger)|är\s+det\s+(?:hyresvärden|stadsfastigheter|hyresgästen|fastighet|vi)\s+som\s+(?:ansvarar|sköter|betalar|byter|lagar|står\s+för))(?![\p{L}\p{N}])/iu.test(qNorm)) {
    return true;
  }
  if (
    prev?.register === 'boundaries' &&
    /^(?:och\s+|vad\s+gäller\s+(?:för|om)\s+|hur\s+är\s+det\s+med\s+|men\s+)/i.test(qNorm) &&
    !/(?<![\p{L}\p{N}])(hur många lokaler|lokalyta|årshyra|projekt|ärende|leverantör|beställning)(?![\p{L}\p{N}])/iu.test(qNorm)
  ) {
    return true;
  }
  return false;
}

function makePlannedActionHits(actions: PlannedAction[], propMap: Map<string, Property>): KnowledgeSearchHit[] {
  return actions.slice(0, MAX_SOURCE_HITS).map((a) => {
    const prop = a.propertyId ? propMap.get(a.propertyId) : undefined;
    return {
      score: 100,
      matchedTerms: [],
      relationBoosted: false,
      chunk: {
        id: `struct-pa-${a.id}`,
        kind: 'planned_action',
        entityId: a.id,
        propertyId: a.propertyId,
        title: a.title,
        subtitle: [`${a.year}-${String(a.month).padStart(2, '0')}`, a.status, prop?.name || a.occupancyName || '']
          .filter(Boolean)
          .join(' · '),
        body: [`Ansvarig: ${a.responsible || '-'}`, `Kategori: ${a.category || '-'}`].join('\n'),
        tokens: [],
        tokenFreq: new Map(),
      },
    };
  });
}

// ---------------------------------------------------------------------------
// Intent & entity extraction helpers
// ---------------------------------------------------------------------------

const DOCUMENT_QUESTION_RE =
  /\b(dokument|pdf|docx|protokoll|ritning|ritningar|evakueringsplan|instruktion|besiktningsprotokoll|funktionsprogram|vad står i|vad säger avtalet|sammanfatta fil|sammanfatta dokument)\b/i;

function isFollowUpReference(qNorm: string, prev: ConversationQueryContext | null): boolean {
  if (!prev) return false;
  if (/\b(?:av|bland|utav)\s+(?:de|dem|dom|dessa)\b/i.test(qNorm)) return true;
  if (/\b(?:deras|dessa)\b/i.test(qNorm)) return true;
  if (/\b(?:lista|visa|räkna|summera|öppna)\s+(?:dem|de|dom|dessa)\b/i.test(qNorm)) return true;
  if (/\b(?:vilka|vilken|vilket)\s+(?:av\s+)?(?:dem|de|dom|dessa)\b/i.test(qNorm)) return true;
  if (/\b(?:har|är|tillhör|saknar|kostar)\s+(?:de|dem|dom)\b/i.test(qNorm)) return true;
  if (/\b(?:de|dem|dom)\s+(?:har|är|tillhör|saknar|kostar)\b/i.test(qNorm)) return true;
  if (/\bpå\s+(?:dem|de|dom|dessa)\b/i.test(qNorm)) return true;
  // Elliptic follow-up like "Hur stor är den sammanlagda lokalytan?" or "Hur många lägenheter?"
  // when there is no explicit register or owner named in the question
  if (
    prev.entityIds.length > 0 &&
    /^(?:hur stor är (?:den )?(?:sammanlagda|totala)\s+(?:lokal)?yta|vad är (?:den )?(?:sammanlagda|totala)\s+(?:lokal)?yta|hur många lägenheter|vilken är störst|vilken är minst|och\s+hur många)\b/i.test(
      qNorm
    ) &&
    !/\b(alla lokaler|totalt i systemet|i hela)\b/i.test(qNorm)
  ) {
    return true;
  }
  return false;
}

function detectScope(qNorm: string, register: StructuredRegister): QueryScope {
  if (/(?:inklusive arkiverade|även arkiverade|totalt inklusive arkiverade)/i.test(qNorm)) return 'all';
  if (/(?<![\p{L}\p{N}])arkiverad(?:e|t)?(?![\p{L}\p{N}])/iu.test(qNorm)) return 'archived';
  if (register === 'projects' || register === 'workorders') {
    if (/(?<![\p{L}\p{N}])(avslutad(?:e|t)?|stängd(?:a|t)?|klar(?:a|t)?|färdig(?:a|t)?)(?![\p{L}\p{N}])/iu.test(qNorm)) {
      return 'closed';
    }
    if (/(?<![\p{L}\p{N}])(öppn(?:a|at|et)|pågående|aktiv(?:a|t)?)(?![\p{L}\p{N}])/iu.test(qNorm)) {
      return 'open';
    }
  }
  return 'active';
}

function filterByScope<T extends { archived?: boolean; status?: string }>(
  rows: T[],
  scope: QueryScope,
  register: StructuredRegister
): T[] {
  return rows.filter((row) => {
    if (scope === 'archived') return row.archived === true;
    if (scope === 'all') return true;
    if (row.archived) return false;
    if (scope === 'open' || scope === 'closed') {
      if (register === 'projects') {
        const closed = row.status === 'Avslutat';
        return scope === 'closed' ? closed : !closed;
      }
      if (register === 'workorders') {
        const closed = row.status === 'Klart' || row.status === 'Stängd';
        return scope === 'closed' ? closed : !closed;
      }
    }
    return true;
  });
}

function detectExplicitRegister(qNorm: string): StructuredRegister | null {
  if (/(?<![\p{L}\p{N}])(gränsdragning(?:ar|slista)?|vem ansvarar för)(?![\p{L}\p{N}])/iu.test(qNorm)) return 'boundaries';
  if (/(?<![\p{L}\p{N}])(passagesystem|passageinventering|larmcentral|kortläsare|porttelefon)(?![\p{L}\p{N}])/iu.test(qNorm)) {
    return 'passageInventory';
  }
  if (/(?<![\p{L}\p{N}])(årshjul|planerade åtgärder|planerad åtgärd|åtgärder i årshjulet)(?![\p{L}\p{N}])/iu.test(qNorm)) {
    return 'plannedActions';
  }
  if (/(?<![\p{L}\p{N}])(inventari(?:er|e)|utrustning(?:ar)?|installation(?:er)?)(?![\p{L}\p{N}])/iu.test(qNorm)) {
    return 'installations';
  }
  if (/(?<![\p{L}\p{N}])(beställning(?:ar)?|inköp(?:en)?|faktur(?:a|or)|utfall|kostnad(?:er)? hos)(?![\p{L}\p{N}])/iu.test(qNorm)) {
    return 'purchases';
  }
  if (/(?<![\p{L}\p{N}])(ramavtalsleverantör(?:er)?|leverantör(?:er|en)?|ramavtal(?:en)?)(?![\p{L}\p{N}])/iu.test(qNorm)) {
    return 'suppliers';
  }
  if (
    /(?<![\p{L}\p{N}])(fastighetsägare(?:n)?|hyresvärd(?:ar|en)?)(?![\p{L}\p{N}])/iu.test(qNorm) &&
    !/(?<![\p{L}\p{N}])(lokal(?:er|en)?|fastighet(?:er|en)?|verksamhet(?:er|en)?|yta|lokalyta|hyra|årshyra|per\s+fastighetsägare|per\s+hyresvärd|tillhör|ägs av|som har)(?![\p{L}\p{N}])/iu.test(
      qNorm
    )
  ) {
    return 'propertyOwners';
  }
  if (/(?<![\p{L}\p{N}])(ärende(?:n|na|t)?|felanmäl(?:an|ningar))(?![\p{L}\p{N}])/iu.test(qNorm)) return 'workorders';
  if (/(?<![\p{L}\p{N}])(projekt(?:en|et)?|projektbudget)(?![\p{L}\p{N}])/iu.test(qNorm)) return 'projects';
  if (/(?<![\p{L}\p{N}])(verksamhet(?:er|en|erna)?)(?![\p{L}\p{N}])/iu.test(qNorm)) return 'occupancies';
  if (
    /(?<![\p{L}\p{N}])(lokal(?:er|en|erna)?|fastighet(?:er|en|erna)?|lokalyta|hyresavtal(?:en)?|årshyra|kvadratmeter|m2|m²|lägenhet(?:er|erna)?)(?![\p{L}\p{N}])/iu.test(
      qNorm
    )
  ) {
    return 'properties';
  }
  return null;
}

function extractOwnerClause(question: string): string | null {
  const q = question.replace(/[?!.,;:]+$/g, '').trim();
  const patterns = [
    /\b(?:som\s+)?(?:tillhör|hör\s+till|ägs\s+av|hyrs\s+av)\s+([A-ZÅÄÖa-zåäö0-9][A-ZÅÄÖa-zåäö0-9\s&()/-]{1,50}?)(?:\s+(?:har|och|som|i\s+exempelstaden|i\s+lund|totalt|just nu)\b|$)/i,
    /\b(?:hos|med)\s+(?:fastighetsägare(?:n)?|hyresvärd(?:en)?)\s+([A-ZÅÄÖa-zåäö0-9][A-ZÅÄÖa-zåäö0-9\s&()/-]{1,50}?)(?:\s+(?:har|och|som)\b|$)/i,
    /\b(?:fastighetsägare|hyresvärd)\s*[:=]?\s*([A-ZÅÄÖa-zåäö0-9][A-ZÅÄÖa-zåäö0-9\s&()/-]{1,50}?)(?:\s+(?:har|och|som)\b|$)/i,
    /\b(?:för|åt)\s+(stadsfastigheter(?:\s+exempelstaden)?|sef|mkb(?:\s+fastighets)?)\b/i,
    /\b([A-ZÅÄÖa-zåäö0-9]{3,32})(?::s|s)\s+(?:lokaler|fastigheter|lokalyta|yta|årshyra)\b/i,
  ];
  for (const re of patterns) {
    const m = q.match(re);
    if (m && m[1]) {
      const candidate = m[1].trim().replace(/\s+(?:i|på|med|som|och)$/i, '').trim();
      if (candidate.length >= 2 && !/^(?:oss|fastighet|alla|dem|de|dom|dessa|vilka|någon|ingen)$/i.test(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function resolveOwnerFilter(
  question: string,
  properties: Property[],
  owners: PropertyOwner[],
  glossary: FastighetGlossaryEntry[]
): {
  requested: boolean;
  label: string;
  matchedOwners: PropertyOwner[];
  internalOnly?: boolean;
  externalOnly?: boolean;
  filterProperties: (list: Property[]) => Property[];
} | null {
  const qNorm = normalizeSwedishText(question);

  // Check "interna lokaler" / "externa lokaler"
  if (/\b(interna|kommunala)\s+(lokaler|fastigheter)\b/i.test(qNorm)) {
    const internalOwners = owners.filter((o) => (o.ownerType || '').toLocaleLowerCase('sv-SE') === 'intern');
    return {
      requested: true,
      label: 'interna fastighetsägare',
      matchedOwners: internalOwners,
      internalOnly: true,
      filterProperties: (list) =>
        list.filter((p) => {
          if (internalOwners.some((o) => propertyMatchesOwnerRecord(p, o))) return true;
          const lt = `${p.landlordType || ''} ${p.landlord || ''}`.toLocaleLowerCase('sv-SE');
          return lt.includes('intern') || lt.includes('stadsfastigheter');
        }),
    };
  }
  if (/\bexterna\s+(lokaler|fastigheter)\b/i.test(qNorm)) {
    const externalOwners = owners.filter((o) => (o.ownerType || '').toLocaleLowerCase('sv-SE') === 'extern');
    const internalOwners = owners.filter((o) => (o.ownerType || '').toLocaleLowerCase('sv-SE') === 'intern');
    return {
      requested: true,
      label: 'externa fastighetsägare',
      matchedOwners: externalOwners,
      externalOnly: true,
      filterProperties: (list) =>
        list.filter((p) => {
          if (externalOwners.some((o) => propertyMatchesOwnerRecord(p, o))) return true;
          if (internalOwners.some((o) => propertyMatchesOwnerRecord(p, o))) return false;
          const lt = `${p.landlordType || ''} ${p.landlord || ''}`.toLocaleLowerCase('sv-SE');
          if (lt.includes('extern')) return true;
          return Boolean(p.landlord && !lt.includes('intern') && !lt.includes('stadsfastigheter'));
        }),
    };
  }

  // Extract explicit owner phrase (e.g. "tillhör Stadsfastigheter" or "tillhör OkändAB")
  const explicitClause = extractOwnerClause(question);
  const ownerGlossary = findGlossaryEntryInQuestion(explicitClause || question, 'fastighetsagare', glossary);

  // Also check if any known PropertyOwner name or property.landlord is directly mentioned in the question
  let candidateLabel = explicitClause || '';
  if (!candidateLabel && ownerGlossary) {
    candidateLabel = ownerGlossary.term;
  }

  if (!candidateLabel) {
    // Scan known owners & landlords sorted by name length descending to avoid partial shadowing
    const knownNames = new Set<string>();
    for (const o of owners) {
      if (o.name && o.name.trim().length >= 3) knownNames.add(o.name.trim());
    }
    for (const p of properties) {
      if (p.landlord && p.landlord.trim().length >= 3) knownNames.add(p.landlord.trim());
    }
    const sortedKnown = Array.from(knownNames).sort((a, b) => b.length - a.length);
    for (const name of sortedKnown) {
      const nNorm = normOwnerName(name);
      if (textContainsGlossaryTerm(qNorm, name) || (nNorm.length >= 4 && textContainsGlossaryTerm(qNorm, nNorm))) {
        candidateLabel = name;
        break;
      }
    }
  }

  if (!candidateLabel) return null;

  const searchTerms = Array.from(
    new Set(
      [
        candidateLabel,
        normOwnerName(candidateLabel),
        ...(ownerGlossary ? [ownerGlossary.term, ownerGlossary.expansion, ...ownerGlossary.synonyms] : []),
      ]
        .map((t) => normalizeSwedishText(t))
        .filter((t) => t.length >= 2)
    )
  );

  const matchesOwnerText = (text?: string): boolean => {
    if (!text) return false;
    const rawNorm = normalizeSwedishText(text);
    const stripped = normOwnerName(text);
    const rawFold = foldSwedishDiacritics(rawNorm);
    return searchTerms.some((term) => {
      const termFold = foldSwedishDiacritics(term);
      if (rawNorm === term || stripped === term) return true;
      if (term.length >= 4 && (rawNorm.includes(term) || rawFold.includes(termFold))) return true;
      if (term.length <= 4 && textContainsGlossaryTerm(rawNorm, term)) return true;
      return false;
    });
  };

  const matchedOwners = owners.filter((o) => matchesOwnerText(o.name));

  return {
    requested: true,
    label: ownerGlossary ? ownerGlossary.term : matchedOwners.length === 1 ? matchedOwners[0].name : candidateLabel,
    matchedOwners,
    filterProperties: (list) =>
      list.filter((prop) => {
        if (matchedOwners.some((o) => propertyMatchesOwnerRecord(prop, o))) return true;
        // If property is explicitly bound via ownerId to a DIFFERENT owner that does not match, don't false-match
        if (prop.ownerId) {
          const bound = owners.find((o) => o.id === prop.ownerId);
          if (bound) return matchesOwnerText(bound.name);
        }
        return matchesOwnerText(prop.landlord);
      }),
  };
}

function findMentionedProperty(question: string, properties: Property[]): Property | null {
  const qNorm = normalizeSwedishText(question);
  const qFold = foldSwedishDiacritics(qNorm);

  // 1. Check explicit objektnr (e.g. "objektnr 1081", "objektnummer 4001")
  const objMatch = question.match(/\b(?:objektnr|objektnummer|objekt)\s*[:#]?\s*([A-Za-z0-9-]{2,16})\b/i);
  if (objMatch) {
    const code = objMatch[1].toLocaleLowerCase('sv-SE');
    const byObj = properties.find((p) => (p.objectNo || '').toLocaleLowerCase('sv-SE') === code);
    if (byObj) return byObj;
  }

  // 2. Match property name / propertyDesignation / propertyCode (longest match first)
  const sorted = [...properties].sort((a, b) => (b.name?.length || 0) - (a.name?.length || 0));
  for (const prop of sorted) {
    const candidates = [prop.name, prop.propertyDesignation, prop.propertyCode].filter(
      (c): c is string => Boolean(c && c.trim().length >= 4)
    );
    for (const c of candidates) {
      if (textContainsGlossaryTerm(qNorm, c)) return prop;
      const cFold = foldSwedishDiacritics(normalizeSwedishText(c));
      if (cFold.length >= 5 && qFold.includes(cFold)) return prop;
    }
  }
  return null;
}

function findMentionedSupplier(question: string, suppliers: Supplier[], purchases: PurchaseItem[]): string | null {
  const qNorm = normalizeSwedishText(question);
  const names = new Set<string>();
  for (const s of suppliers) if (s.company?.trim().length >= 3) names.add(s.company.trim());
  for (const p of purchases) if (p.supplier?.trim().length >= 3) names.add(p.supplier.trim());
  const sorted = Array.from(names).sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    if (textContainsGlossaryTerm(qNorm, name)) return name;
    const shortName = name.replace(/\s+(ab|hb|kb|sverige|exempelstaden|service)$/i, '').trim();
    if (shortName.length >= 4 && textContainsGlossaryTerm(qNorm, shortName)) return name;
  }
  return null;
}

function findMentionedManager(question: string, properties: Property[]): string | null {
  const qNorm = normalizeSwedishText(question);
  const names = new Set<string>();
  for (const p of properties) {
    if (p.propertyManager && p.propertyManager.trim().length >= 3) names.add(p.propertyManager.trim());
    for (const m of p.propertyManagers || []) {
      if (m.name && m.name.trim().length >= 3) names.add(m.name.trim());
    }
  }
  const sorted = Array.from(names).sort((a, b) => b.length - a.length);
  for (const name of sorted) {
    if (textContainsGlossaryTerm(qNorm, name)) return name;
  }
  return null;
}

function findMentionedMunicipality(question: string, properties: Property[]): string | null {
  const m = question.match(/\bi\s+([A-ZÅÄÖa-zåäö-]{3,30})(?:[?!.,\s]|$)/i);
  if (!m) return null;
  const candidate = normalizeSwedishText(m[1]);
  if (!candidate || /^(?:systemet|registret|fastighet|år|månad|lokaler|lokalerna|projekt|ärenden|sverige|listan|databasen|bakgrunden|genomförande|planering)$/i.test(candidate)) {
    return null;
  }
  const known = new Set(properties.map((p) => normalizeSwedishText(p.municipality)).filter(Boolean));
  if (known.has(candidate)) {
    const match = properties.find((p) => normalizeSwedishText(p.municipality) === candidate);
    return match?.municipality || m[1];
  }
  // If the question explicitly says "i kommunen X" or "kommun X"
  if (/\bkommun(?:en)?\b/i.test(question)) {
    return m[1];
  }
  return null;
}

function extractKstl(question: string): string | null {
  const m = question.match(/\b(?:kstl|kostnadsställe|kostnadsstalle)\s*[:#]?\s*([0-9]{3,8})\b/i);
  return m ? m[1] : null;
}

function extractYear(question: string): number | null {
  const m = question.match(/\b(202[0-9]|203[0-5])\b/);
  return m ? Number(m[1]) : null;
}

function occupancyMatchesGlossary(
  occ: Occupancy,
  entry: FastighetGlossaryEntry,
  propMap: Map<string, Property>
): boolean {
  const ownFields = [occ.unit, occ.businessBranch, occ.facilityType, occ.typeText, occ.name];
  if (recordMatchesGlossaryEntry(ownFields, entry)) return true;
  // Only fall back to property facilityType when occupancy itself has no classification fields
  const hasOwnType = Boolean(occ.unit || occ.businessBranch || occ.facilityType || occ.typeText);
  if (!hasOwnType) {
    const prop = propMap.get(occ.propertyId);
    if (prop && recordMatchesGlossaryEntry([prop.facilityType, prop.facilityCategoryLeb, prop.governingProgram], entry)) {
      return true;
    }
  }
  return false;
}

function propertyMatchesGlossary(
  prop: Property,
  entry: FastighetGlossaryEntry,
  occByProp: Map<string, Occupancy[]>,
  propMap: Map<string, Property>
): boolean {
  if (recordMatchesGlossaryEntry([prop.facilityType, prop.facilityCategoryLeb, prop.governingProgram, prop.name], entry)) {
    return true;
  }
  const occs = (occByProp.get(prop.id) || []).filter((o) => !o.archived);
  return occs.some((occ) => occupancyMatchesGlossary(occ, entry, propMap));
}

function formatPropertyLine(prop: Property, owners: PropertyOwner[]): string {
  const area = getPropertyArea(prop);
  const owner = owners.find((o) => propertyMatchesOwnerRecord(prop, o))?.name || prop.landlord || '';
  const details = [
    prop.objectNo ? `objektnr ${prop.objectNo}` : '',
    area ? fmtArea(area) : '',
    owner || '',
  ].filter(Boolean);
  return details.length > 0 ? `- ${prop.name} (${details.join(' · ')})` : `- ${prop.name}`;
}

function formatOccupancyLine(occ: Occupancy, propMap: Map<string, Property>): string {
  const prop = propMap.get(occ.propertyId);
  const details = [
    occ.unit || occ.facilityType || occ.typeText || '',
    occ.kstl ? `KSTL ${occ.kstl}` : '',
    prop ? prop.name : '',
  ].filter(Boolean);
  return details.length > 0 ? `- ${occ.name} (${details.join(' · ')})` : `- ${occ.name}`;
}

// ---------------------------------------------------------------------------
// Core single-question structured evaluator
// ---------------------------------------------------------------------------

export async function answerStructuredQuestion(
  question: string,
  user: AppUser,
  rawLoaders: StructuredQueryLoaders,
  previousContext: ConversationQueryContext | null = null,
  customGlossary?: FastighetGlossaryEntry[]
): Promise<StructuredQueryResult> {
  const trimmed = question.trim();
  const notHandled = (): StructuredQueryResult => ({
    handled: false,
    answer: '',
    hits: [],
    nextContext: previousContext,
    modeLabel: '',
  });
  if (!trimmed) return notHandled();

  // Do not hijack document-content questions (Tier 2 handles linked documents),
  // EXCEPT gränsdragning / gränsdragningslista questions which are answered directly from structured boundary rules!
  const boundaryIntent = isBoundaryResponsibilityQuestion(cleanQuestionText(trimmed), previousContext);
  if (
    !boundaryIntent &&
    DOCUMENT_QUESTION_RE.test(trimmed) &&
    !/\b(hur många|antal|lista alla|sammanlagd|total)\b/i.test(trimmed)
  ) {
    return notHandled();
  }

  const loaders = createCachedLoaders(rawLoaders);
  const glossary = getMergedFastighetGlossary(customGlossary);
  const qNorm = cleanQuestionText(trimmed);
  const followUp = isFollowUpReference(qNorm, previousContext);
  const nowIso = new Date().toISOString();

  // Detect operation intent (Unicode-safe Swedish boundaries)
  const isCount = /(?<![\p{L}\p{N}])(hur många|antal(?:et)?|vad är antalet|räkna)(?![\p{L}\p{N}])/iu.test(qNorm);
  const isList =
    /(?<![\p{L}\p{N}])(lista|visa alla|visa vilka|vilka\s+(?:lokaler|fastigheter|verksamheter|projekt|ärenden|öppna\s+ärenden|leverantörer|beställningar|inköp|fastighetsägare|avtal|hyresavtal|av\s+de|av\s+dem)|ge mig en lista|räkna upp)(?![\p{L}\p{N}])/iu.test(
      qNorm
    );
  const isBreakdown =
    /(?<![\p{L}\p{N}])(per\s+(?:fastighetsägare|hyresvärd|ägare|verksamhetstyp|kategori|avdelning|status|kommun|förvaltare|leverantör|typ)|fördelning(?:en)?\s+(?:av|per|mellan))(?![\p{L}\p{N}])/iu.test(
      qNorm
    );
  const isAreaMetric =
    /(?<![\p{L}\p{N}])(lokalyta(?:n)?|yta(?:n)?|kvadratmeter|m2|m²|snittyta|genomsnitt(?:lig|liga)?\s+yta|störst(?:a)?\s+(?:lokal(?:er|en|erna)?|fastighet(?:er|en|erna)?)|minst(?:a)?\s+(?:lokal(?:er|en|erna)?|fastighet(?:er|en|erna)?)|störst|minst)(?![\p{L}\p{N}])/iu.test(
      qNorm
    );
  const isApartmentsMetric = /(?<![\p{L}\p{N}])(lägenhet(?:er|erna)?|lgh)(?![\p{L}\p{N}])/iu.test(qNorm);
  const isRentMetric = /(?<![\p{L}\p{N}])(årshyra(?:n)?|grundhyra(?:n)?|hyreskostnad(?:en)?|hyra(?:n)?)(?![\p{L}\p{N}])/iu.test(qNorm);
  const isBudgetMetric = /(?<![\p{L}\p{N}])(projektbudget|budget(?:en)?|upparbetat|upparbetad)(?![\p{L}\p{N}])/iu.test(qNorm);
  const isSpendMetric =
    /(?<![\p{L}\p{N}])(kostnad(?:en|er)?|belopp(?:et)?|hur mycket har vi (?:beställt|köpt|handlat|betalat)|totala inköp|totala beställningar|utfall)(?![\p{L}\p{N}])/iu.test(
      qNorm
    );
  const isSumOrAvg =
    /(?<![\p{L}\p{N}])(sammanlagd(?:a)?|total(?:a|t)?|summa(?:n)?|snitt|genomsnitt(?:lig|liga)?|hur stor|hur mycket|störst(?:a)?|minst(?:a)?|topp\s*\d+|dyrast(?:e|a)?)(?![\p{L}\p{N}])/iu.test(
      qNorm
    );
  const isExpiring = /(?<![\p{L}\p{N}])(går ut|löper ut|utgående|sägas upp|uppsägningstid|förfaller)(?![\p{L}\p{N}])/iu.test(qNorm);
  const isMissingQuery =
    /(?<![\p{L}\p{N}])(saknar|utan|inte har)\s+(?:sba|brandskydd|fastighetsägare|hyresvärd|yta|lokalyta|förvaltare|avtal|kontakt)/iu.test(
      qNorm
    );
  const isLookup =
    /^(?:vem\s+(?:äger|är\s+(?:förvaltare|fastighetsägare|hyresvärd|sba|ansvarig)|ansvarar\s+för)|vilken\s+(?:fastighetsägare|hyresvärd|förvaltare|kommun|adress)|vad\s+(?:är|har)\s+(?:objektnr|objektnummer|yta|lokalyta|adress|fastighetsbeteckning|kstl|kostnadsställe|årshyra|hyra|status|budget))/iu.test(
      qNorm
    );

  // Determine if this looks like a structured register query at all
  const explicitRegister = boundaryIntent ? 'boundaries' : detectExplicitRegister(qNorm);
  const glossaryBusinessTerm = findGlossaryEntryInQuestion(trimmed, 'verksamhet', glossary);
  const kstlCode = extractKstl(trimmed);

  const isStructuredIntent =
    boundaryIntent ||
    isCount ||
    isList ||
    isBreakdown ||
    isAreaMetric ||
    isApartmentsMetric ||
    isRentMetric ||
    isBudgetMetric ||
    isSpendMetric ||
    isExpiring ||
    isMissingQuery ||
    isLookup ||
    (followUp && (Boolean(glossaryBusinessTerm) || isSumOrAvg || /\b(lista|visa)\b/i.test(qNorm)));

  if (!isStructuredIntent) {
    return notHandled();
  }

  // Decide target register
  let targetRegister: StructuredRegister | null = explicitRegister;

  if (!targetRegister) {
    if (isBudgetMetric) targetRegister = 'projects';
    else if (isSpendMetric && !isRentMetric) targetRegister = 'purchases';
    else if (isAreaMetric || isRentMetric) {
      targetRegister = followUp && previousContext ? previousContext.register : 'properties';
      if (targetRegister === 'occupancies' && isAreaMetric) targetRegister = 'properties';
    } else if (isApartmentsMetric) {
      targetRegister = followUp && previousContext ? previousContext.register : 'properties';
    } else if (followUp && previousContext) {
      targetRegister = previousContext.register;
    } else if (glossaryBusinessTerm) {
      targetRegister = 'occupancies';
    } else if (kstlCode) {
      targetRegister = 'occupancies';
    } else if (isLookup) {
      targetRegister = 'properties';
    }
  }

  if (!targetRegister) {
    return notHandled();
  }

  // Permission check BEFORE loading data
  const requiredPerm = REGISTER_PERMS[targetRegister];
  if (!canAccess(user, requiredPerm, 'read')) {
    return {
      handled: true,
      answer: 'Du har inte behörighet att läsa det registret.',
      hits: [],
      nextContext: previousContext,
      modeLabel: 'Registerfråga · behörighetskontroll',
    };
  }

  const canReadProps = canAccess(user, 'properties', 'read');
  const canReadEconomy = canAccess(user, 'economy', 'read');
  const scope = detectScope(qNorm, targetRegister);

  try {
    // Load base properties + owners when permitted (needed for relational joins)
    const [allPropertiesRaw, allOwnersRaw, allOccupanciesRaw] = canReadProps
      ? await Promise.all([
          loaders.getProperties(),
          loaders.getPropertyOwners ? loaders.getPropertyOwners() : Promise.resolve([]),
          loaders.getOccupancies(),
        ])
      : [[], [], []];

    const allProperties = uniqueById(allPropertiesRaw);
    const allOwners = uniqueById(allOwnersRaw);
    const allOccupancies = uniqueById(allOccupanciesRaw);
    const propMap = new Map(allProperties.map((p) => [p.id, p]));
    const occByProp = new Map<string, Occupancy[]>();
    for (const occ of allOccupancies) {
      const list = occByProp.get(occ.propertyId) || [];
      list.push(occ);
      occByProp.set(occ.propertyId, list);
    }

    const ownerFilter = canReadProps ? resolveOwnerFilter(trimmed, allProperties, allOwners, glossary) : null;
    const mentionedProperty = canReadProps ? findMentionedProperty(trimmed, allProperties) : null;
    const mentionedManager = canReadProps ? findMentionedManager(trimmed, allProperties) : null;
    const mentionedMunicipality = canReadProps ? findMentionedMunicipality(trimmed, allProperties) : null;
    const yearFilter = extractYear(trimmed);

    // -----------------------------------------------------------------------
    // 0. SMART GRÄNSDRAGNING / ANSVARSFÖRDELNING (Lokalspecifik regel vs SEF-standard)
    // -----------------------------------------------------------------------
    if (boundaryIntent && loaders.getBoundaries) {
      const allRules = uniqueById(await loaders.getBoundaries());
      const sefRules = allRules.filter((b) => b.propertyId === 'global-sef');
      const localOnlyRules = allRules.filter((b) => b.propertyId !== 'global-sef');

      const wantsSefExplicitly = /\b(sef|stadsfastigheter|standard(?:lista|regler)?|generell(?:a)?)\b/i.test(qNorm);
      const targetProp =
        mentionedProperty ||
        (!wantsSefExplicitly && previousContext?.register === 'boundaries' && previousContext.propertyId
          ? propMap.get(previousContext.propertyId) || null
          : null);

      const asksWhichPropertiesHaveLocal =
        !targetProp &&
        /\b(vilka\s+(?:lokaler|fastigheter)|hur\s+många\s+(?:lokaler|fastigheter))\b/i.test(qNorm) &&
        /\b(egen|egna|lokalspecifik|avvikande|gränsdragning)\b/i.test(qNorm);

      if (asksWhichPropertiesHaveLocal) {
        const propIdsWithLocal = Array.from(new Set(localOnlyRules.map((r) => r.propertyId)))
          .map((id) => propMap.get(id))
          .filter((p): p is Property => Boolean(p && !p.archived));
        const lines = propIdsWithLocal.slice(0, MAX_INLINE_LIST_ITEMS).map((p) => {
          const count = localOnlyRules.filter((r) => r.propertyId === p.id).length;
          return `- ${p.name} (${count} lokalspecifik${count === 1 ? ' regel' : 'a regler'})`;
        });
        const answer =
          propIdsWithLocal.length === 0
            ? `Inga aktiva lokaler har lokalspecifika gränsdragningsregler registrerade ännu (generell SEF-standard har ${fmtInt(sefRules.length)} punkter).`
            : `${fmtInt(propIdsWithLocal.length)} aktiva lokaler har egna lokalspecifika gränsdragningsregler:\n${lines.join('\n')}`;
        return {
          handled: true,
          answer,
          evidence: {
            label: REGISTER_LABELS.boundaries,
            filter: 'Lokalspecifika gränsdragningslistor',
            checkedAt: nowIso,
            ids: localOnlyRules.map((r) => r.id),
            register: 'boundaries',
          },
          hits: makePropertyHits(propIdsWithLocal),
          nextContext: {
            register: 'boundaries',
            entityIds: propIdsWithLocal.map((p) => p.id),
            subjectLabel: 'lokaler med lokalspecifik gränsdragning',
            baseEntityIds: propIdsWithLocal.map((p) => p.id),
            baseSubjectLabel: 'lokaler med lokalspecifik gränsdragning',
            scope: 'active',
            updatedAt: nowIso,
          },
          modeLabel: 'Gränsdragning · direkt från lokal databas',
        };
      }

      const topicTokens = extractBoundaryTopicTokens(trimmed, targetProp);
      const propRules = targetProp ? allRules.filter((b) => b.propertyId === targetProp.id) : [];

      const rankRules = (list: BoundaryRule[]) =>
        list
          .map((rule) => ({ rule, score: scoreBoundaryRule(rule, topicTokens) }))
          .filter((item) => item.score > 0)
          .sort((a, b) => b.score - a.score)
          .map((item) => item.rule);

      const localMatches = topicTokens.length > 0 ? rankRules(propRules) : propRules;
      const sefMatches = topicTokens.length > 0 ? rankRules(sefRules) : sefRules;

      // Case 1: Specific property named (or carried from boundary follow-up context)
      if (targetProp) {
        const ownerObj = allOwners.find((o) => propertyMatchesOwnerRecord(targetProp, o));
        const ownerName = ownerObj?.name || targetProp.landlord || '';
        const isExternalLandlord =
          Boolean(ownerName) &&
          !/stadsfastigheter|exempelkommunen|intern/i.test(`${ownerName} ${targetProp.landlordType || ''}`);

        // 1a. Topic asked and matched a property-specific rule!
        if (topicTokens.length > 0 && localMatches.length > 0) {
          const topLocal = localMatches.slice(0, 6);
          const lines: string[] = [
            `Lokalspecifik gränsdragning för ${targetProp.name}:`,
            ...topLocal.map(formatBoundaryRuleLine),
          ];
          const topSef = sefMatches[0];
          if (topSef && topSef.responsible !== topLocal[0].responsible) {
            lines.push(
              '',
              `Avviker från SEF-standard: i generell SEF-standard ligger "${topSef.area}" på ${topSef.responsible}.`
            );
          }
          const combinedHits = makeBoundaryHits(
            topSef ? [...topLocal, topSef] : topLocal,
            propMap
          );
          return {
            handled: true,
            answer: lines.join('\n'),
            evidence: {
              label: REGISTER_LABELS.boundaries,
              filter: `Lokalspecifik · ${targetProp.name} · ${topicTokens.join(', ')}`,
              checkedAt: nowIso,
              ids: topLocal.map((r) => r.id),
              register: 'boundaries',
            },
            hits: combinedHits,
            nextContext: {
              register: 'boundaries',
              entityIds: topLocal.map((r) => r.id),
              subjectLabel: `lokalspecifik gränsdragning för ${targetProp.name}`,
              baseEntityIds: propRules.map((r) => r.id),
              baseSubjectLabel: `gränsdragning för ${targetProp.name}`,
              scope: 'active',
              propertyId: targetProp.id,
              propertyName: targetProp.name,
              updatedAt: nowIso,
            },
            modeLabel: 'Gränsdragning · lokalspecifik regel',
          };
        }

        // 1b. Topic asked, NO local override -> fall back to SEF standard clearly!
        if (topicTokens.length > 0 && sefMatches.length > 0) {
          const topSef = sefMatches.slice(0, 6);
          const lines: string[] = [
            `${targetProp.name} saknar egen avvikande gränsdragningsregel för detta — generell SEF-standard (Kommunfastigheter) gäller:`,
            ...topSef.map(formatBoundaryRuleLine),
          ];
          if (isExternalLandlord) {
            lines.push(
              '',
              `Obs: ${targetProp.name} har extern fastighetsägare (${ownerName}). Kontrollera lokalens hyresavtal om särskild gränsdragningsbilaga gäller.`
            );
          }
          return {
            handled: true,
            answer: lines.join('\n'),
            evidence: {
              label: REGISTER_LABELS.boundaries,
              filter: `SEF-standard (fallback för ${targetProp.name}) · ${topicTokens.join(', ')}`,
              checkedAt: nowIso,
              ids: topSef.map((r) => r.id),
              register: 'boundaries',
            },
            hits: makeBoundaryHits(topSef, propMap),
            nextContext: {
              register: 'boundaries',
              entityIds: topSef.map((r) => r.id),
              subjectLabel: `gränsdragning för ${targetProp.name}`,
              baseEntityIds: sefRules.map((r) => r.id),
              baseSubjectLabel: 'SEF-standard gränsdragning',
              scope: 'active',
              propertyId: targetProp.id,
              propertyName: targetProp.name,
              updatedAt: nowIso,
            },
            modeLabel: 'Gränsdragning · SEF-standard',
          };
        }

        // 1c. No specific topic -> overview of property's local overrides vs SEF standard
        if (topicTokens.length === 0) {
          const lines: string[] = [];
          if (propRules.length > 0) {
            lines.push(
              `${targetProp.name} har ${fmtInt(propRules.length)} lokalspecifika gränsdragningsregler (utöver SEF-standard med ${fmtInt(sefRules.length)} punkter):`
            );
            lines.push(...propRules.slice(0, 12).map(formatBoundaryRuleLine));
            if (propRules.length > 12) {
              lines.push(`… och ${propRules.length - 12} till (se fliken Gränsdragning på lokalkortet).`);
            }
          } else {
            lines.push(
              `${targetProp.name} har inga lokalspecifika avvikelser registrerade och följer generell SEF-standard (${fmtInt(sefRules.length)} punkter).`
            );
            if (isExternalLandlord) {
              lines.push(
                `Obs: Fastighetsägare är ${ownerName} — kontrollera om egen gränsdragningslista ska laddas upp under lokalkortet.`
              );
            }
          }
          return {
            handled: true,
            answer: lines.join('\n'),
            evidence: {
              label: REGISTER_LABELS.boundaries,
              filter: `${targetProp.name} · ${propRules.length > 0 ? 'Lokalspecifik' : 'SEF-standard'}`,
              checkedAt: nowIso,
              ids: (propRules.length > 0 ? propRules : sefRules).map((r) => r.id),
              register: 'boundaries',
            },
            hits: makeBoundaryHits(propRules.length > 0 ? propRules : sefRules.slice(0, 8), propMap),
            nextContext: {
              register: 'boundaries',
              entityIds: (propRules.length > 0 ? propRules : sefRules).map((r) => r.id),
              subjectLabel: `gränsdragning för ${targetProp.name}`,
              baseEntityIds: (propRules.length > 0 ? propRules : sefRules).map((r) => r.id),
              baseSubjectLabel: `gränsdragning för ${targetProp.name}`,
              scope: 'active',
              propertyId: targetProp.id,
              propertyName: targetProp.name,
              updatedAt: nowIso,
            },
            modeLabel: propRules.length > 0 ? 'Gränsdragning · lokalspecifik regel' : 'Gränsdragning · SEF-standard',
          };
        }

        // 1d. Topic asked on property, neither local nor SEF matched
        return {
          handled: true,
          answer: `Jag hittar ingen gränsdragningsregel för "${topicTokens.join(' ')}" varken lokalspecifikt på ${targetProp.name} eller i generell SEF-standard (${fmtInt(sefRules.length)} punkter). Prova ett annat begrepp som ventilation, fönster, lås, vitvaror, målning eller el.`,
          evidence: {
            label: REGISTER_LABELS.boundaries,
            filter: `${targetProp.name} · ingen träff på ${topicTokens.join(' ')}`,
            checkedAt: nowIso,
            ids: [],
            register: 'boundaries',
          },
          hits: [],
          nextContext: {
            register: 'boundaries',
            entityIds: [],
            subjectLabel: `gränsdragning för ${targetProp.name}`,
            baseEntityIds: propRules.map((r) => r.id),
            baseSubjectLabel: `gränsdragning för ${targetProp.name}`,
            scope: 'active',
            propertyId: targetProp.id,
            propertyName: targetProp.name,
            updatedAt: nowIso,
          },
          modeLabel: 'Gränsdragning · ingen träff',
        };
      }

      // Case 2: No specific property named -> answer from SEF standard + mention any property-specific overrides!
      if (topicTokens.length > 0) {
        const topSef = sefMatches.slice(0, 6);
        const matchingOverrides = rankRules(localOnlyRules).slice(0, 6);
        if (topSef.length > 0 || matchingOverrides.length > 0) {
          const lines: string[] = [];
          if (topSef.length > 0) {
            lines.push('Generell SEF-standard (Kommunfastigheter):');
            lines.push(...topSef.map(formatBoundaryRuleLine));
          }
          if (matchingOverrides.length > 0) {
            if (lines.length > 0) lines.push('');
            lines.push('Lokalspecifika avvikelser som finns registrerade:');
            lines.push(
              ...matchingOverrides.map((r) => {
                const pName = propMap.get(r.propertyId)?.name || r.propertyId;
                return `- ${pName} · ${r.area}: ${r.responsible}${r.note ? ` (${r.note})` : ''}`;
              })
            );
          }
          const hits = makeBoundaryHits([...topSef, ...matchingOverrides], propMap);
          return {
            handled: true,
            answer: lines.join('\n'),
            evidence: {
              label: REGISTER_LABELS.boundaries,
              filter: `SEF-standard & avvikelser · ${topicTokens.join(', ')}`,
              checkedAt: nowIso,
              ids: [...topSef, ...matchingOverrides].map((r) => r.id),
              register: 'boundaries',
            },
            hits,
            nextContext: {
              register: 'boundaries',
              entityIds: [...topSef, ...matchingOverrides].map((r) => r.id),
              subjectLabel: `gränsdragning om ${topicTokens.join(' ')}`,
              baseEntityIds: sefRules.map((r) => r.id),
              baseSubjectLabel: 'SEF-standard gränsdragning',
              scope: 'active',
              updatedAt: nowIso,
            },
            modeLabel: 'Gränsdragning · SEF-standard',
          };
        }

        return {
          handled: true,
          answer: `Jag hittar ingen registrerad gränsdragningsregel för "${topicTokens.join(' ')}" i SEF-standard (${fmtInt(sefRules.length)} punkter) eller bland lokalspecifika listor (${fmtInt(localOnlyRules.length)} punkter). Prova t.ex. ventilation, vitvaror, lås, fönster, målning, VVS eller brandskydd.`,
          evidence: {
            label: REGISTER_LABELS.boundaries,
            filter: `Ingen träff på ${topicTokens.join(' ')}`,
            checkedAt: nowIso,
            ids: [],
            register: 'boundaries',
          },
          hits: [],
          nextContext: {
            register: 'boundaries',
            entityIds: [],
            subjectLabel: 'gränsdragning',
            baseEntityIds: sefRules.map((r) => r.id),
            baseSubjectLabel: 'SEF-standard gränsdragning',
            scope: 'active',
            updatedAt: nowIso,
          },
          modeLabel: 'Gränsdragning · ingen träff',
        };
      }
    }

    // -----------------------------------------------------------------------
    // 1. DIRECT ENTITY LOOKUPS ("Vem äger X?", "Vad är KSTL för X?")
    // -----------------------------------------------------------------------
    if (isLookup && (mentionedProperty || (followUp && previousContext?.propertyId))) {
      const prop = mentionedProperty || (previousContext?.propertyId ? propMap.get(previousContext.propertyId) : null);
      if (prop) {

        const ownerObj = allOwners.find((o) => propertyMatchesOwnerRecord(prop, o));
        const ownerName = ownerObj?.name || prop.landlord || '';
        const occs = (occByProp.get(prop.id) || []).filter((o) => !o.archived);
        const area = getPropertyArea(prop);

        const facts: string[] = [];
        if (/(?<![\p{L}\p{N}])(äger|fastighetsägare|hyresvärd)(?![\p{L}\p{N}])/iu.test(qNorm)) {
          facts.push(ownerName ? `${prop.name} tillhör ${ownerName}.` : `${prop.name} saknar registrerad fastighetsägare.`);
        } else if (/(?<![\p{L}\p{N}])förvaltare(?![\p{L}\p{N}])/iu.test(qNorm)) {
          const mgrs = [
            prop.propertyManager,
            ...(prop.propertyManagers || []).map((m) => `${m.name}${m.phone ? ` (${m.phone})` : ''}`),
          ].filter(Boolean);
          const uniqueMgrs = Array.from(new Set(mgrs));
          facts.push(
            uniqueMgrs.length > 0
              ? `Förvaltare för ${prop.name}: ${uniqueMgrs.join(', ')}.`
              : `${prop.name} saknar registrerad förvaltare.`
          );
        } else if (/(?<![\p{L}\p{N}])sba(?![\p{L}\p{N}])/iu.test(qNorm)) {
          facts.push(
            prop.sbaResponsible
              ? `SBA-ansvarig för ${prop.name}: ${prop.sbaResponsible}${prop.sbaContact ? ` (${prop.sbaContact})` : ''}.`
              : `${prop.name} saknar registrerad SBA-ansvarig.`
          );
        } else if (/(?<![\p{L}\p{N}])(kstl|kostnadsställe)(?![\p{L}\p{N}])/iu.test(qNorm)) {
          const kstls = Array.from(
            new Set(
              occs.flatMap((o) => [o.kstl, ...(o.costCenters || []).map((c) => c.code)]).filter(Boolean)
            )
          );
          facts.push(
            kstls.length > 0
              ? `Kostnadsställe (KSTL) för ${prop.name}: ${kstls.join(', ')}.`
              : `${prop.name} saknar registrerat kostnadsställe.`
          );
        } else if (/\b(yta|lokalyta|kvadratmeter)\b/i.test(qNorm)) {
          facts.push(area ? `Lokalyta för ${prop.name}: ${fmtArea(area)}.` : `${prop.name} saknar registrerad lokalyta.`);
        } else if (/\b(objektnr|objektnummer)\b/i.test(qNorm)) {
          facts.push(prop.objectNo ? `Objektnummer för ${prop.name}: ${prop.objectNo}.` : `${prop.name} saknar objektnummer.`);
        } else if (/\b(fastighetsbeteckning)\b/i.test(qNorm)) {
          facts.push(
            prop.propertyDesignation
              ? `Fastighetsbeteckning för ${prop.name}: ${prop.propertyDesignation}.`
              : `${prop.name} saknar registrerad fastighetsbeteckning.`
          );
        } else if (/\b(adress)\b/i.test(qNorm)) {
          facts.push(prop.address ? `Adress för ${prop.name}: ${prop.address}${prop.municipality ? `, ${prop.municipality}` : ''}.` : `${prop.name} saknar registrerad adress.`);
        } else if (/\b(årshyra|hyra)\b/i.test(qNorm)) {
          facts.push(
            prop.baseRentYearSek
              ? `Grundhyra (årshyra) för ${prop.name}: ${fmtSek(prop.baseRentYearSek)}.`
              : `${prop.name} saknar registrerad årshyra.`
          );
        } else {
          facts.push(
            `${prop.name}: ${[
              prop.objectNo ? `Objektnr ${prop.objectNo}` : '',
              prop.address || '',
              area ? fmtArea(area) : '',
              ownerName ? `Fastighetsägare: ${ownerName}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}.`
          );
        }

        return {
          handled: true,
          answer: facts.join(' '),
          evidence: {
            label: REGISTER_LABELS.properties,
            filter: `Lokal: ${prop.name}`,
            checkedAt: nowIso,
            ids: [prop.id],
            register: 'properties',
          },
          hits: makePropertyHits([prop]),
          nextContext: {
            register: 'properties',
            entityIds: [prop.id],
            subjectLabel: prop.name,
            baseEntityIds: [prop.id],
            baseSubjectLabel: prop.name,
            scope: 'active',
            propertyId: prop.id,
            propertyName: prop.name,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }
    }

    // -----------------------------------------------------------------------
    // 2. PROPERTIES QUERIES
    // -----------------------------------------------------------------------
    if (targetRegister === 'properties') {
      let pool = filterByScope(allProperties, scope, 'properties');
      let basePool = pool;
      const filterDesc: string[] = [
        scope === 'all' ? 'Alla inklusive arkiverade' : scope === 'archived' ? 'Endast arkiverade' : 'Aktiva',
      ];
      let subjectLabel = scope === 'archived' ? 'arkiverade lokaler' : scope === 'all' ? 'registrerade lokaler' : 'aktiva lokaler';
      let baseSubjectLabel = subjectLabel;

      // Apply follow-up context if referring to previous properties
      if (followUp && previousContext && previousContext.register === 'properties' && !ownerFilter) {
        const useBaseForSiblingGlossary =
          Boolean(glossaryBusinessTerm) &&
          Boolean(previousContext.glossaryTerm) &&
          previousContext.glossaryTerm !== glossaryBusinessTerm?.term &&
          previousContext.baseEntityIds.length > 0;
        const sourceIds = new Set(useBaseForSiblingGlossary ? previousContext.baseEntityIds : previousContext.entityIds);
        pool = allProperties.filter((p) => sourceIds.has(p.id));
        basePool = allProperties.filter((p) => new Set(previousContext.baseEntityIds).has(p.id));
        subjectLabel = useBaseForSiblingGlossary ? previousContext.baseSubjectLabel : previousContext.subjectLabel;
        baseSubjectLabel = previousContext.baseSubjectLabel;
        filterDesc.push(`Följdfråga på: ${subjectLabel}`);
      } else if (followUp && previousContext && previousContext.register === 'occupancies') {
        const occIds = new Set(previousContext.entityIds);
        const linkedPropIds = new Set(allOccupancies.filter((o) => occIds.has(o.id)).map((o) => o.propertyId));
        pool = pool.filter((p) => linkedPropIds.has(p.id));
        basePool = pool;
        subjectLabel = `lokaler för ${previousContext.subjectLabel}`;
        baseSubjectLabel = subjectLabel;
        filterDesc.push(`Kopplade till: ${previousContext.subjectLabel}`);
      }

      if (ownerFilter) {
        pool = ownerFilter.filterProperties(pool);
        basePool = pool;
        subjectLabel = `${scope === 'archived' ? 'arkiverade ' : ''}lokaler som tillhör ${ownerFilter.label}`;
        baseSubjectLabel = subjectLabel;
        filterDesc.push(`Fastighetsägare: ${ownerFilter.label}`);
      }

      if (mentionedMunicipality) {
        pool = pool.filter((p) => normalizeSwedishText(p.municipality) === normalizeSwedishText(mentionedMunicipality));
        basePool = pool;
        subjectLabel = `${subjectLabel} i ${mentionedMunicipality}`;
        baseSubjectLabel = subjectLabel;
        filterDesc.push(`Kommun: ${mentionedMunicipality}`);
      }

      if (mentionedManager) {
        const mgrNorm = normalizeSwedishText(mentionedManager);
        pool = pool.filter((p) => {
          if (normalizeSwedishText(p.propertyManager) === mgrNorm) return true;
          return (p.propertyManagers || []).some((m) => normalizeSwedishText(m.name) === mgrNorm);
        });
        basePool = pool;
        subjectLabel = `${subjectLabel} med förvaltare ${mentionedManager}`;
        baseSubjectLabel = subjectLabel;
        filterDesc.push(`Förvaltare: ${mentionedManager}`);
      }

      if (kstlCode) {
        pool = pool.filter((p) =>
          (occByProp.get(p.id) || []).some(
            (o) => !o.archived && (o.kstl === kstlCode || (o.costCenters || []).some((c) => c.code === kstlCode))
          )
        );
        subjectLabel = `${subjectLabel} med KSTL ${kstlCode}`;
        filterDesc.push(`KSTL: ${kstlCode}`);
      }

      if (glossaryBusinessTerm) {
        pool = pool.filter((p) => propertyMatchesGlossary(p, glossaryBusinessTerm, occByProp, propMap));
        subjectLabel = `${subjectLabel} med ${glossaryBusinessTerm.term} (${glossaryBusinessTerm.expansion})`;
        filterDesc.push(`Verksamhetstyp: ${glossaryBusinessTerm.term}`);
      }

      if (isMissingQuery) {
        if (/\b(sba|brandskydd)\b/i.test(qNorm)) {
          pool = pool.filter((p) => !p.sbaResponsible?.trim());
          subjectLabel = `${subjectLabel} som saknar SBA-ansvarig`;
          filterDesc.push('Saknar SBA-ansvarig');
        } else if (/\b(fastighetsägare|hyresvärd)\b/i.test(qNorm)) {
          pool = pool.filter((p) => !p.ownerId && !p.landlord?.trim());
          subjectLabel = `${subjectLabel} som saknar fastighetsägare`;
          filterDesc.push('Saknar fastighetsägare');
        } else if (/\b(yta|lokalyta)\b/i.test(qNorm)) {
          pool = pool.filter((p) => getPropertyArea(p) === null);
          subjectLabel = `${subjectLabel} som saknar registrerad lokalyta`;
          filterDesc.push('Saknar lokalyta');
        } else if (/\bförvaltare\b/i.test(qNorm)) {
          pool = pool.filter((p) => !p.propertyManager?.trim() && !(p.propertyManagers && p.propertyManagers.length > 0));
          subjectLabel = `${subjectLabel} som saknar förvaltare`;
          filterDesc.push('Saknar förvaltare');
        }
      }

      if (isExpiring) {
        const today = new Date().toISOString().slice(0, 10);
        const monthsAhead = qNorm.match(/(\d+)\s*månad/i) ? Number(qNorm.match(/(\d+)\s*månad/i)![1]) : 12;
        const limitDate = new Date();
        limitDate.setMonth(limitDate.getMonth() + monthsAhead);
        const limitIso = yearFilter ? `${yearFilter}-12-31` : limitDate.toISOString().slice(0, 10);
        const startIso = yearFilter ? `${yearFilter}-01-01` : today;
        pool = pool
          .filter((p) => {
            const d = p.noticeDeadline || p.contractTo;
            return Boolean(d && d >= startIso && d <= limitIso);
          })
          .sort((a, b) => (a.noticeDeadline || a.contractTo || '').localeCompare(b.noticeDeadline || b.contractTo || ''));
        subjectLabel = yearFilter ? `lokaler med avtal som går ut ${yearFilter}` : `lokaler med avtal som går ut inom ${monthsAhead} månader`;
        filterDesc.push(`Avtalsslut/uppsägning: ${startIso} – ${limitIso}`);
      }

      // Breakdowns ("per fastighetsägare", "per kommun", "per förvaltare")
      if (isBreakdown) {
        const counts = new Map<string, { count: number; area: number }>();
        const groupByOwner = /\b(fastighetsägare|hyresvärd|ägare)\b/i.test(qNorm);
        const groupByMunicipality = /\bkommun\b/i.test(qNorm);
        const groupByManager = /\bförvaltare\b/i.test(qNorm);
        for (const p of pool) {
          let key = 'Ej angivet';
          if (groupByOwner) {
            key = allOwners.find((o) => propertyMatchesOwnerRecord(p, o))?.name || p.landlord || 'Saknar fastighetsägare';
          } else if (groupByMunicipality) {
            key = p.municipality || 'Ej angiven kommun';
          } else if (groupByManager) {
            key = p.propertyManager || p.propertyManagers?.[0]?.name || 'Saknar förvaltare';
          } else {
            key = p.facilityType || 'Ej klassad';
          }
          const prev = counts.get(key) || { count: 0, area: 0 };
          prev.count += 1;
          prev.area += getPropertyArea(p) || 0;
          counts.set(key, prev);
        }
        const sorted = Array.from(counts.entries()).sort((a, b) =>
          isAreaMetric ? b[1].area - a[1].area : b[1].count - a[1].count
        );
        const lines = sorted.slice(0, 20).map(([k, v]) =>
          isAreaMetric ? `- ${k}: ${fmtArea(v.area)} (${v.count} lokaler)` : `- ${k}: ${v.count} lokaler (${fmtArea(v.area)})`
        );
        const groupTitle = groupByOwner ? 'fastighetsägare' : groupByMunicipality ? 'kommun' : groupByManager ? 'förvaltare' : 'typ';
        return {
          handled: true,
          answer: `Fördelning av ${pool.length} ${subjectLabel} per ${groupTitle}:\n${lines.join('\n')}${sorted.length > 20 ? `\n… och ${sorted.length - 20} till.` : ''}`,
          evidence: {
            label: REGISTER_LABELS.properties,
            filter: `${filterDesc.join(' · ')} · Grupperat per ${groupTitle}`,
            checkedAt: nowIso,
            ids: pool.map((p) => p.id),
            register: 'properties',
          },
          hits: makePropertyHits(pool),
          nextContext: {
            register: 'properties',
            entityIds: pool.map((p) => p.id),
            subjectLabel,
            baseEntityIds: basePool.map((p) => p.id),
            baseSubjectLabel,
            scope,
            ownerLabel: ownerFilter?.label,
            glossaryTerm: glossaryBusinessTerm?.term,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      // Area aggregations (sum, avg, largest, smallest, top N)
      if (isAreaMetric) {
        const withArea = pool
          .map((p) => ({ prop: p, area: getPropertyArea(p) }))
          .filter((x): x is { prop: Property; area: number } => x.area !== null);
        const missingAreaCount = pool.length - withArea.length;

        const topMatch = qNorm.match(/\btopp\s*(\d+)\b/i);
        if (topMatch || /\b(störst(?:a)?|minst(?:a)?)\b/i.test(qNorm)) {
          const isSmallest = /\bminst(?:a)?\b/i.test(qNorm);
          const sorted = [...withArea].sort((a, b) => (isSmallest ? a.area - b.area : b.area - a.area));
          const limit = topMatch ? Math.min(15, Math.max(1, Number(topMatch[1]))) : /\b(vilka|lista|topp)\b/i.test(qNorm) ? 5 : 1;
          const picked = sorted.slice(0, limit);
          if (picked.length === 0) {
            return {
              handled: true,
              answer: `Ingen av ${subjectLabel} har registrerad lokalyta.`,
              evidence: { label: REGISTER_LABELS.properties, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: [], register: 'properties' },
              hits: [],
              nextContext: previousContext,
              modeLabel: 'Registerfråga · direkt från lokal databas',
            };
          }
          const answer =
            picked.length === 1
              ? `${isSmallest ? 'Minsta' : 'Största'} lokalen bland ${subjectLabel} är ${picked[0].prop.name} med ${fmtArea(picked[0].area)}.`
              : `${isSmallest ? 'Minsta' : 'Största'} ${picked.length} lokalerna bland ${subjectLabel}:\n${picked
                  .map((x, idx) => `${idx + 1}. ${x.prop.name} — ${fmtArea(x.area)}`)
                  .join('\n')}`;
          return {
            handled: true,
            answer,
            evidence: {
              label: REGISTER_LABELS.properties,
              filter: `${filterDesc.join(' · ')} · Sorterat på yta`,
              checkedAt: nowIso,
              ids: picked.map((x) => x.prop.id),
              register: 'properties',
            },
            hits: makePropertyHits(picked.map((x) => x.prop)),
            nextContext: {
              register: 'properties',
              entityIds: picked.map((x) => x.prop.id),
              subjectLabel: `${picked.length === 1 ? picked[0].prop.name : subjectLabel}`,
              baseEntityIds: basePool.map((p) => p.id),
              baseSubjectLabel,
              scope,
              propertyId: picked.length === 1 ? picked[0].prop.id : undefined,
              propertyName: picked.length === 1 ? picked[0].prop.name : undefined,
              updatedAt: nowIso,
            },
            modeLabel: 'Registerfråga · direkt från lokal databas',
          };
        }

        const totalArea = withArea.reduce((sum, x) => sum + x.area, 0);
        const avgArea = withArea.length > 0 ? totalArea / withArea.length : 0;
        const missingNote =
          missingAreaCount > 0
            ? ` (${withArea.length} av ${pool.length} har registrerad yta; ${missingAreaCount} saknar yta)`
            : '';
        const answer =
          pool.length === 0
            ? `Jag hittade inga ${subjectLabel} (0 m²).`
            : /(?:snitt|genomsnitt)/i.test(qNorm)
            ? `Genomsnittlig lokalyta för ${subjectLabel} är ${fmtArea(avgArea)} baserat på ${withArea.length} lokaler (totalt ${fmtArea(totalArea)})${missingNote}.`
            : `Sammanlagd lokalyta för ${pool.length} ${subjectLabel} är ${fmtArea(totalArea)}${missingNote}.`;

        return {
          handled: true,
          answer,
          evidence: {
            label: REGISTER_LABELS.properties,
            filter: `${filterDesc.join(' · ')} · Summerad lokalyta`,
            checkedAt: nowIso,
            ids: pool.map((p) => p.id),
            register: 'properties',
          },
          hits: makePropertyHits(pool),
          nextContext: {
            register: 'properties',
            entityIds: pool.map((p) => p.id),
            subjectLabel,
            baseEntityIds: basePool.map((p) => p.id),
            baseSubjectLabel,
            scope,
            ownerLabel: ownerFilter?.label,
            glossaryTerm: glossaryBusinessTerm?.term,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      // Apartments aggregation
      if (isApartmentsMetric) {
        const withApts = pool
          .map((p) => ({ prop: p, apts: getPropertyApartments(p, occByProp) }))
          .filter((x): x is { prop: Property; apts: number } => x.apts !== null);
        const totalApts = withApts.reduce((sum, x) => sum + x.apts, 0);
        return {
          handled: true,
          answer: `Totalt finns ${fmtInt(totalApts)} registrerade lägenheter fördelade på ${withApts.length} av ${pool.length} ${subjectLabel}.`,
          evidence: {
            label: REGISTER_LABELS.properties,
            filter: `${filterDesc.join(' · ')} · Antal lägenheter`,
            checkedAt: nowIso,
            ids: withApts.map((x) => x.prop.id),
            register: 'properties',
          },
          hits: makePropertyHits(withApts.map((x) => x.prop)),
          nextContext: {
            register: 'properties',
            entityIds: pool.map((p) => p.id),
            subjectLabel,
            baseEntityIds: basePool.map((p) => p.id),
            baseSubjectLabel,
            scope,
            ownerLabel: ownerFilter?.label,
            glossaryTerm: glossaryBusinessTerm?.term,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      // Annual rent aggregation
      if (isRentMetric) {
        const withRent = pool.filter((p) => typeof p.baseRentYearSek === 'number' && p.baseRentYearSek > 0);
        const totalRent = withRent.reduce((sum, p) => sum + (p.baseRentYearSek || 0), 0);
        const missingRent = pool.length - withRent.length;
        const note = missingRent > 0 ? ` (${withRent.length} av ${pool.length} har registrerad grundhyra)` : '';
        return {
          handled: true,
          answer:
            withRent.length === 0
              ? `Ingen av ${pool.length} ${subjectLabel} har registrerad årshyra.`
              : `Sammanlagd registrerad årshyra (grundhyra) för ${subjectLabel} är ${fmtSek(totalRent)}${note}.`,
          evidence: {
            label: REGISTER_LABELS.properties,
            filter: `${filterDesc.join(' · ')} · Summerad årshyra`,
            checkedAt: nowIso,
            ids: withRent.map((p) => p.id),
            register: 'properties',
          },
          hits: makePropertyHits(withRent),
          nextContext: {
            register: 'properties',
            entityIds: pool.map((p) => p.id),
            subjectLabel,
            baseEntityIds: basePool.map((p) => p.id),
            baseSubjectLabel,
            scope,
            ownerLabel: ownerFilter?.label,
            glossaryTerm: glossaryBusinessTerm?.term,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      // List properties
      if (isList || isExpiring || (isMissingQuery && !isCount)) {
        const sorted = [...pool].sort((a, b) => a.name.localeCompare(b.name, 'sv-SE'));
        if (sorted.length === 0) {
          return {
            handled: true,
            answer: `Jag hittade inga ${subjectLabel} i registret (0 träffar).`,
            evidence: { label: REGISTER_LABELS.properties, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: [], register: 'properties' },
            hits: [],
            nextContext: {
              register: 'properties',
              entityIds: [],
              subjectLabel,
              baseEntityIds: basePool.map((p) => p.id),
              baseSubjectLabel,
              scope,
              ownerLabel: ownerFilter?.label,
              glossaryTerm: glossaryBusinessTerm?.term,
              updatedAt: nowIso,
            },
            modeLabel: 'Registerfråga · direkt från lokal databas',
          };
        }
        const shown = sorted.slice(0, MAX_INLINE_LIST_ITEMS);
        const lines = shown.map((p) => {
          if (isExpiring) {
            const d = p.noticeDeadline || p.contractTo || '-';
            return `- ${p.name} (uppsägning/slut: ${d})`;
          }
          return formatPropertyLine(p, allOwners);
        });
        const overflow = sorted.length > MAX_INLINE_LIST_ITEMS ? `\n… och ${sorted.length - MAX_INLINE_LIST_ITEMS} till (samtliga poster finns i underlaget under Källor).` : '';
        return {
          handled: true,
          answer: `Det finns ${fmtInt(sorted.length)} ${subjectLabel}:\n${lines.join('\n')}${overflow}`,
          evidence: {
            label: REGISTER_LABELS.properties,
            filter: filterDesc.join(' · '),
            checkedAt: nowIso,
            ids: sorted.map((p) => p.id),
            register: 'properties',
          },
          hits: makePropertyHits(sorted),
          nextContext: {
            register: 'properties',
            entityIds: sorted.map((p) => p.id),
            subjectLabel,
            baseEntityIds: basePool.map((p) => p.id),
            baseSubjectLabel,
            scope,
            ownerLabel: ownerFilter?.label,
            glossaryTerm: glossaryBusinessTerm?.term,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      // Count properties
      const n = pool.length;
      const suffix = scope === 'all' ? ' inklusive arkiverade' : '';
      let answer: string;
      if (ownerFilter && n === 0) {
        answer = `Jag hittade inga ${subjectLabel} (0 matchande lokaler i registret).`;
      } else if (ownerFilter || mentionedMunicipality || mentionedManager || kstlCode || glossaryBusinessTerm || isMissingQuery) {
        answer = `Det finns ${fmtInt(n)} ${n === 1 ? subjectLabel.replace(/^aktiva lokaler/, 'aktiv lokal').replace(/^lokaler/, 'lokal') : subjectLabel}${suffix}.`;
      } else {
        const adj = scope === 'archived' ? (n === 1 ? 'arkiverad' : 'arkiverade') : scope === 'all' ? (n === 1 ? 'registrerad' : 'registrerade') : n === 1 ? 'aktiv' : 'aktiva';
        answer = `Det finns ${fmtInt(n)} ${adj} ${n === 1 ? 'lokal' : 'lokaler'}${suffix}.`;
      }

      return {
        handled: true,
        answer,
        evidence: {
          label: REGISTER_LABELS.properties,
          filter: filterDesc.join(' · '),
          checkedAt: nowIso,
          ids: pool.map((p) => p.id),
          register: 'properties',
        },
        hits: makePropertyHits(pool),
        nextContext: {
          register: 'properties',
          entityIds: pool.map((p) => p.id),
          subjectLabel,
          baseEntityIds: basePool.map((p) => p.id),
          baseSubjectLabel,
          scope,
          ownerLabel: ownerFilter?.label,
          glossaryTerm: glossaryBusinessTerm?.term,
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    // -----------------------------------------------------------------------
    // 3. OCCUPANCIES QUERIES (including ORDBO, SÄBO, VÅRDBO, HSL, HoF, LSS, KSTL & follow-ups!)
    // -----------------------------------------------------------------------
    if (targetRegister === 'occupancies') {
      let pool = filterByScope(allOccupancies, scope, 'occupancies');
      let basePool = pool;
      const filterDesc: string[] = [
        scope === 'all' ? 'Alla inklusive arkiverade' : scope === 'archived' ? 'Endast arkiverade' : 'Aktiva',
      ];
      let subjectLabel = scope === 'archived' ? 'arkiverade verksamheter' : scope === 'all' ? 'registrerade verksamheter' : 'aktiva verksamheter';
      let baseSubjectLabel = subjectLabel;
      let parentTotalForText: number | null = null;

      // Handle follow-up from previous occupancies OR properties turn
      if (followUp && previousContext) {
        if (previousContext.register === 'occupancies') {
          const isSiblingGlossaryFollowUp =
            Boolean(glossaryBusinessTerm) &&
            Boolean(previousContext.glossaryTerm) &&
            previousContext.glossaryTerm !== glossaryBusinessTerm?.term &&
            previousContext.baseEntityIds.length > 0;
          const idSet = new Set(isSiblingGlossaryFollowUp ? previousContext.baseEntityIds : previousContext.entityIds);
          pool = allOccupancies.filter((o) => idSet.has(o.id));
          basePool = allOccupancies.filter((o) => new Set(previousContext.baseEntityIds).has(o.id));
          subjectLabel = isSiblingGlossaryFollowUp ? previousContext.baseSubjectLabel : previousContext.subjectLabel;
          baseSubjectLabel = previousContext.baseSubjectLabel;
          parentTotalForText = pool.length;
          filterDesc.push(`Följdfråga på: ${subjectLabel}`);
        } else if (previousContext.register === 'properties') {
          const propIds = new Set(previousContext.entityIds);
          pool = pool.filter((o) => propIds.has(o.propertyId));
          basePool = pool;
          subjectLabel = `verksamheter i ${previousContext.subjectLabel}`;
          baseSubjectLabel = subjectLabel;
          parentTotalForText = pool.length;
          filterDesc.push(`Lokaler: ${previousContext.subjectLabel}`);
        }
      }

      if (mentionedProperty) {
        pool = pool.filter((o) => o.propertyId === mentionedProperty.id);
        basePool = pool;
        subjectLabel = `verksamheter på ${mentionedProperty.name}`;
        baseSubjectLabel = subjectLabel;
        filterDesc.push(`Lokal: ${mentionedProperty.name}`);
      }

      if (ownerFilter) {
        const ownerPropIds = new Set(ownerFilter.filterProperties(allProperties).map((p) => p.id));
        pool = pool.filter((o) => ownerPropIds.has(o.propertyId));
        basePool = pool;
        subjectLabel = `verksamheter hos ${ownerFilter.label}`;
        baseSubjectLabel = subjectLabel;
        filterDesc.push(`Fastighetsägare: ${ownerFilter.label}`);
      }

      if (kstlCode) {
        pool = pool.filter(
          (o) => o.kstl === kstlCode || (o.costCenters || []).some((c) => c.code === kstlCode)
        );
        subjectLabel = `verksamheter med KSTL ${kstlCode}`;
        filterDesc.push(`KSTL: ${kstlCode}`);
      }

      if (glossaryBusinessTerm) {
        if (parentTotalForText === null) parentTotalForText = pool.length;
        pool = pool.filter((o) => occupancyMatchesGlossary(o, glossaryBusinessTerm, propMap));
        filterDesc.push(`Kategori/ordlista: ${glossaryBusinessTerm.term} (${glossaryBusinessTerm.expansion})`);
      }

      // Breakdown per unit/category
      if (isBreakdown) {
        const counts = new Map<string, number>();
        for (const o of pool) {
          const key = o.unit || o.facilityType || o.businessBranch || o.typeText || 'Ej klassad';
          counts.set(key, (counts.get(key) || 0) + 1);
        }
        const sorted = Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
        const lines = sorted.slice(0, 20).map(([k, v]) => `- ${k}: ${v} verksamheter`);
        return {
          handled: true,
          answer: `Fördelning av ${fmtInt(pool.length)} ${subjectLabel}:\n${lines.join('\n')}`,
          evidence: {
            label: REGISTER_LABELS.occupancies,
            filter: `${filterDesc.join(' · ')} · Grupperat`,
            checkedAt: nowIso,
            ids: pool.map((o) => o.id),
            register: 'occupancies',
          },
          hits: makeOccupancyHits(pool, propMap),
          nextContext: {
            register: 'occupancies',
            entityIds: pool.map((o) => o.id),
            subjectLabel,
            baseEntityIds: basePool.map((o) => o.id),
            baseSubjectLabel,
            scope,
            glossaryTerm: glossaryBusinessTerm?.term,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      // Apartments count on occupancies
      if (isApartmentsMetric) {
        const withApts = pool.filter((o) => typeof o.apartmentsCount === 'number' && o.apartmentsCount > 0);
        const total = withApts.reduce((sum, o) => sum + (o.apartmentsCount || 0), 0);
        const label = glossaryBusinessTerm ? `${glossaryBusinessTerm.term}-verksamheter` : subjectLabel;
        return {
          handled: true,
          answer: `Det finns ${fmtInt(total)} registrerade lägenheter bland ${label} (${withApts.length} av ${pool.length} verksamheter har antal lägenheter angivet).`,
          evidence: {
            label: REGISTER_LABELS.occupancies,
            filter: `${filterDesc.join(' · ')} · Antal lägenheter`,
            checkedAt: nowIso,
            ids: withApts.map((o) => o.id),
            register: 'occupancies',
          },
          hits: makeOccupancyHits(withApts, propMap),
          nextContext: {
            register: 'occupancies',
            entityIds: pool.map((o) => o.id),
            subjectLabel: glossaryBusinessTerm ? `${glossaryBusinessTerm.term}-verksamheter` : subjectLabel,
            baseEntityIds: basePool.map((o) => o.id),
            baseSubjectLabel,
            scope,
            glossaryTerm: glossaryBusinessTerm?.term,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      // List occupancies
      if (isList) {
        const sorted = [...pool].sort((a, b) => a.name.localeCompare(b.name, 'sv-SE'));
        const label = glossaryBusinessTerm
          ? `${glossaryBusinessTerm.term}-verksamheter (${glossaryBusinessTerm.expansion})`
          : subjectLabel;
        if (sorted.length === 0) {
          return {
            handled: true,
            answer: `Jag hittade inga ${label} i registret (0 träffar).`,
            evidence: { label: REGISTER_LABELS.occupancies, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: [], register: 'occupancies' },
            hits: [],
            nextContext: {
              register: 'occupancies',
              entityIds: [],
              subjectLabel: label,
              baseEntityIds: basePool.map((o) => o.id),
              baseSubjectLabel,
              scope,
              glossaryTerm: glossaryBusinessTerm?.term,
              updatedAt: nowIso,
            },
            modeLabel: 'Registerfråga · direkt från lokal databas',
          };
        }
        const shown = sorted.slice(0, MAX_INLINE_LIST_ITEMS);
        const lines = shown.map((o) => formatOccupancyLine(o, propMap));
        const overflow = sorted.length > MAX_INLINE_LIST_ITEMS ? `\n… och ${sorted.length - MAX_INLINE_LIST_ITEMS} till (se Källor).` : '';
        return {
          handled: true,
          answer: `Det finns ${fmtInt(sorted.length)} ${label}:\n${lines.join('\n')}${overflow}`,
          evidence: {
            label: REGISTER_LABELS.occupancies,
            filter: filterDesc.join(' · '),
            checkedAt: nowIso,
            ids: sorted.map((o) => o.id),
            register: 'occupancies',
          },
          hits: makeOccupancyHits(sorted, propMap),
          nextContext: {
            register: 'occupancies',
            entityIds: sorted.map((o) => o.id),
            subjectLabel: label,
            baseEntityIds: basePool.map((o) => o.id),
            baseSubjectLabel,
            scope,
            glossaryTerm: glossaryBusinessTerm?.term,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      // Count occupancies
      const n = pool.length;
      let answer: string;
      const nextLabel = glossaryBusinessTerm
        ? `${glossaryBusinessTerm.term}-verksamheter (${glossaryBusinessTerm.expansion})`
        : subjectLabel;
      if (glossaryBusinessTerm && parentTotalForText !== null && followUp) {
        answer = `Av ${fmtInt(parentTotalForText)} ${baseSubjectLabel} är ${fmtInt(n)} ${glossaryBusinessTerm.term} (${glossaryBusinessTerm.expansion}).`;
      } else if (glossaryBusinessTerm) {
        answer = `Det finns ${fmtInt(n)} ${glossaryBusinessTerm.term}-verksamheter (${glossaryBusinessTerm.expansion}).`;
      } else if (mentionedProperty || ownerFilter || kstlCode) {
        answer = `Det finns ${fmtInt(n)} ${subjectLabel}.`;
      } else {
        const suffix = scope === 'all' ? ' inklusive arkiverade' : '';
        const adj = scope === 'archived' ? (n === 1 ? 'arkiverad' : 'arkiverade') : scope === 'all' ? (n === 1 ? 'registrerad' : 'registrerade') : n === 1 ? 'aktiv' : 'aktiva';
        answer = `Det finns ${fmtInt(n)} ${adj} ${n === 1 ? 'verksamhet' : 'verksamheter'}${suffix}.`;
      }

      return {
        handled: true,
        answer,
        evidence: {
          label: REGISTER_LABELS.occupancies,
          filter: filterDesc.join(' · '),
          checkedAt: nowIso,
          ids: pool.map((o) => o.id),
          register: 'occupancies',
        },
        hits: makeOccupancyHits(pool, propMap),
        nextContext: {
          register: 'occupancies',
          entityIds: pool.map((o) => o.id),
          subjectLabel: nextLabel,
          baseEntityIds: basePool.map((o) => o.id),
          baseSubjectLabel,
          scope,
          glossaryTerm: glossaryBusinessTerm?.term,
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    // -----------------------------------------------------------------------
    // 4. PROJECTS QUERIES
    // -----------------------------------------------------------------------
    if (targetRegister === 'projects') {
      const allProjects = uniqueById(await loaders.getProjects());
      let pool = filterByScope(allProjects, scope, 'projects');
      let basePool = pool;
      const filterDesc: string[] = [
        scope === 'open' ? 'Pågående/öppna' : scope === 'closed' ? 'Avslutade' : scope === 'archived' ? 'Arkiverade' : scope === 'all' ? 'Alla' : 'Ej arkiverade',
      ];
      let subjectLabel = scope === 'open' ? 'öppna projekt' : scope === 'closed' ? 'avslutade projekt' : 'projekt';

      if (followUp && previousContext) {
        if (previousContext.register === 'properties') {
          const propIds = new Set(previousContext.entityIds);
          pool = pool.filter((pr) => propIds.has(pr.propertyId));
          basePool = pool;
          subjectLabel = `${subjectLabel} för ${previousContext.subjectLabel}`;
          filterDesc.push(`Lokaler: ${previousContext.subjectLabel}`);
        } else if (previousContext.register === 'projects') {
          const ids = new Set(previousContext.entityIds);
          pool = allProjects.filter((pr) => ids.has(pr.id));
          subjectLabel = previousContext.subjectLabel;
          filterDesc.push(`Följdfråga på: ${subjectLabel}`);
        }
      }

      if (mentionedProperty) {
        pool = pool.filter((pr) => pr.propertyId === mentionedProperty.id);
        subjectLabel = `${subjectLabel} på ${mentionedProperty.name}`;
        filterDesc.push(`Lokal: ${mentionedProperty.name}`);
      }

      if (ownerFilter) {
        const ownerPropIds = new Set(ownerFilter.filterProperties(allProperties).map((p) => p.id));
        pool = pool.filter((pr) => ownerPropIds.has(pr.propertyId));
        subjectLabel = `${subjectLabel} hos ${ownerFilter.label}`;
        filterDesc.push(`Fastighetsägare: ${ownerFilter.label}`);
      }

      // Specific project status filter
      const statusMap: Array<[RegExp, string]> = [
        [/\bplanering\b/i, 'Planering'],
        [/\bprojektering\b/i, 'Projektering'],
        [/\bupphandling\b/i, 'Upphandling'],
        [/\bgenomförande\b/i, 'Genomförande'],
        [/\bslutbesiktning\b/i, 'Slutbesiktning'],
      ];
      for (const [re, statusName] of statusMap) {
        if (re.test(qNorm)) {
          pool = pool.filter((pr) => pr.status === statusName);
          subjectLabel = `projekt i status ${statusName}`;
          filterDesc.push(`Status: ${statusName}`);
          break;
        }
      }

      if (isBreakdown) {
        const counts = new Map<string, { count: number; budget: number }>();
        for (const pr of pool) {
          const key = /\btyp\b/i.test(qNorm) ? pr.projectType : pr.status;
          const prev = counts.get(key) || { count: 0, budget: 0 };
          prev.count += 1;
          prev.budget += pr.budgetTotalSek || 0;
          counts.set(key, prev);
        }
        const lines = Array.from(counts.entries())
          .sort((a, b) => b[1].count - a[1].count)
          .map(([k, v]) => `- ${k}: ${v.count} projekt (budget ${fmtSek(v.budget)})`);
        return {
          handled: true,
          answer: `Fördelning av ${fmtInt(pool.length)} ${subjectLabel}:\n${lines.join('\n')}`,
          evidence: { label: REGISTER_LABELS.projects, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((p) => p.id), register: 'projects' },
          hits: makeProjectHits(pool, propMap),
          nextContext: {
            register: 'projects',
            entityIds: pool.map((p) => p.id),
            subjectLabel,
            baseEntityIds: basePool.map((p) => p.id),
            baseSubjectLabel: subjectLabel,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      if (isBudgetMetric) {
        if (/\b(störst|dyrast)\b/i.test(qNorm) && pool.length > 0) {
          const top = [...pool].sort((a, b) => (b.budgetTotalSek || 0) - (a.budgetTotalSek || 0))[0];
          return {
            handled: true,
            answer: `Projektet med störst budget är ${top.name} (${top.projectNumber || 'utan nr'}) med ${fmtSek(top.budgetTotalSek || 0)} i budget och ${fmtSek(top.spentTotalSek || 0)} upparbetat.`,
            evidence: { label: REGISTER_LABELS.projects, filter: `${filterDesc.join(' · ')} · Störst budget`, checkedAt: nowIso, ids: [top.id], register: 'projects' },
            hits: makeProjectHits([top], propMap),
            nextContext: {
              register: 'projects',
              entityIds: [top.id],
              subjectLabel: top.name,
              baseEntityIds: basePool.map((p) => p.id),
              baseSubjectLabel: subjectLabel,
              scope,
              updatedAt: nowIso,
            },
            modeLabel: 'Registerfråga · direkt från lokal databas',
          };
        }
        const totalBudget = pool.reduce((sum, pr) => sum + (pr.budgetTotalSek || 0), 0);
        const totalSpent = pool.reduce((sum, pr) => sum + (pr.spentTotalSek || 0), 0);
        const pct = totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0;
        return {
          handled: true,
          answer: `Total projektbudget för ${fmtInt(pool.length)} ${subjectLabel} är ${fmtSek(totalBudget)}, varav ${fmtSek(totalSpent)} (${pct} %) är upparbetat.`,
          evidence: { label: REGISTER_LABELS.projects, filter: `${filterDesc.join(' · ')} · Budget & upparbetat`, checkedAt: nowIso, ids: pool.map((p) => p.id), register: 'projects' },
          hits: makeProjectHits(pool, propMap),
          nextContext: {
            register: 'projects',
            entityIds: pool.map((p) => p.id),
            subjectLabel,
            baseEntityIds: basePool.map((p) => p.id),
            baseSubjectLabel: subjectLabel,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      if (isList) {
        const sorted = [...pool].sort((a, b) => a.name.localeCompare(b.name, 'sv-SE'));
        if (sorted.length === 0) {
          return {
            handled: true,
            answer: `Jag hittade inga ${subjectLabel} i registret.`,
            evidence: { label: REGISTER_LABELS.projects, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: [], register: 'projects' },
            hits: [],
            nextContext: previousContext,
            modeLabel: 'Registerfråga · direkt från lokal databas',
          };
        }
        const lines = sorted.slice(0, MAX_INLINE_LIST_ITEMS).map((pr) => {
          const prop = propMap.get(pr.propertyId);
          return `- ${pr.name} (${[pr.projectNumber, pr.status, prop?.name || '', pr.budgetTotalSek ? fmtSek(pr.budgetTotalSek) : ''].filter(Boolean).join(' · ')})`;
        });
        const overflow = sorted.length > MAX_INLINE_LIST_ITEMS ? `\n… och ${sorted.length - MAX_INLINE_LIST_ITEMS} till (se Källor).` : '';
        return {
          handled: true,
          answer: `Det finns ${fmtInt(sorted.length)} ${subjectLabel}:\n${lines.join('\n')}${overflow}`,
          evidence: { label: REGISTER_LABELS.projects, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: sorted.map((p) => p.id), register: 'projects' },
          hits: makeProjectHits(sorted, propMap),
          nextContext: {
            register: 'projects',
            entityIds: sorted.map((p) => p.id),
            subjectLabel,
            baseEntityIds: basePool.map((p) => p.id),
            baseSubjectLabel: subjectLabel,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      return {
        handled: true,
        answer: `Det finns ${fmtInt(pool.length)} ${subjectLabel}.`,
        evidence: { label: REGISTER_LABELS.projects, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((p) => p.id), register: 'projects' },
        hits: makeProjectHits(pool, propMap),
        nextContext: {
          register: 'projects',
          entityIds: pool.map((p) => p.id),
          subjectLabel,
          baseEntityIds: basePool.map((p) => p.id),
          baseSubjectLabel: subjectLabel,
          scope,
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    // -----------------------------------------------------------------------
    // 5. WORKORDERS QUERIES (strictly enforcing care_staff own-workorder filter)
    // -----------------------------------------------------------------------
    if (targetRegister === 'workorders') {
      const rawWos = uniqueById(await loaders.getWorkOrders()).filter(
        (w) => user.role !== 'care_staff' || isOwnWorkOrder(user, w)
      );
      let pool = filterByScope(rawWos, scope, 'workorders');
      const filterDesc: string[] = [
        scope === 'open' ? 'Öppna' : scope === 'closed' ? 'Avslutade' : scope === 'archived' ? 'Arkiverade' : 'Ej arkiverade',
      ];
      let subjectLabel = scope === 'open' ? 'öppna ärenden' : scope === 'closed' ? 'avslutade ärenden' : 'ärenden';

      if (followUp && previousContext && previousContext.register === 'properties') {
        const propIds = new Set(previousContext.entityIds);
        pool = pool.filter((w) => propIds.has(w.propertyId));
        subjectLabel = `${subjectLabel} på ${previousContext.subjectLabel}`;
        filterDesc.push(`Lokaler: ${previousContext.subjectLabel}`);
      }

      if (mentionedProperty) {
        pool = pool.filter((w) => w.propertyId === mentionedProperty.id);
        subjectLabel = `${subjectLabel} på ${mentionedProperty.name}`;
        filterDesc.push(`Lokal: ${mentionedProperty.name}`);
      }

      if (ownerFilter) {
        const ownerPropIds = new Set(ownerFilter.filterProperties(allProperties).map((p) => p.id));
        pool = pool.filter((w) => ownerPropIds.has(w.propertyId));
        subjectLabel = `${subjectLabel} hos ${ownerFilter.label}`;
        filterDesc.push(`Fastighetsägare: ${ownerFilter.label}`);
      }

      if (/\b(prio\s*1|prioritet\s*1|högsta prioritet|akuta)\b/i.test(qNorm)) {
        pool = pool.filter((w) => w.priority === 1);
        subjectLabel = `${subjectLabel} med prio 1`;
        filterDesc.push('Prioritet: 1');
      }

      if (/\b(försenad(?:e)?|passerat förfallodatum)\b/i.test(qNorm)) {
        const today = new Date().toISOString().slice(0, 10);
        pool = pool.filter((w) => w.status !== 'Klart' && w.status !== 'Stängd' && Boolean(w.dueDate && w.dueDate < today));
        subjectLabel = 'försenade öppna ärenden';
        filterDesc.push(`Förfallodatum < ${today}`);
      }

      if (isBreakdown) {
        const counts = new Map<string, number>();
        for (const w of pool) {
          const key = /\bprioritet\b/i.test(qNorm) ? `Prio ${w.priority}` : w.status;
          counts.set(key, (counts.get(key) || 0) + 1);
        }
        const lines = Array.from(counts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([k, v]) => `- ${k}: ${v} ärenden`);
        return {
          handled: true,
          answer: `Fördelning av ${fmtInt(pool.length)} ${subjectLabel}:\n${lines.join('\n')}`,
          evidence: { label: REGISTER_LABELS.workorders, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((w) => w.id), register: 'workorders' },
          hits: makeWorkOrderHits(pool, propMap),
          nextContext: {
            register: 'workorders',
            entityIds: pool.map((w) => w.id),
            subjectLabel,
            baseEntityIds: pool.map((w) => w.id),
            baseSubjectLabel: subjectLabel,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      if (isList) {
        if (pool.length === 0) {
          return {
            handled: true,
            answer: `Det finns inga ${subjectLabel}.`,
            evidence: { label: REGISTER_LABELS.workorders, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: [], register: 'workorders' },
            hits: [],
            nextContext: previousContext,
            modeLabel: 'Registerfråga · direkt från lokal databas',
          };
        }
        const lines = pool.slice(0, MAX_INLINE_LIST_ITEMS).map((w) => {
          const prop = propMap.get(w.propertyId);
          return `- ${w.caseNo} ${w.title} (${[w.status, `Prio ${w.priority}`, prop?.name || ''].filter(Boolean).join(' · ')})`;
        });
        const overflow = pool.length > MAX_INLINE_LIST_ITEMS ? `\n… och ${pool.length - MAX_INLINE_LIST_ITEMS} till (se Källor).` : '';
        return {
          handled: true,
          answer: `Det finns ${fmtInt(pool.length)} ${subjectLabel}:\n${lines.join('\n')}${overflow}`,
          evidence: { label: REGISTER_LABELS.workorders, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((w) => w.id), register: 'workorders' },
          hits: makeWorkOrderHits(pool, propMap),
          nextContext: {
            register: 'workorders',
            entityIds: pool.map((w) => w.id),
            subjectLabel,
            baseEntityIds: pool.map((w) => w.id),
            baseSubjectLabel: subjectLabel,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      return {
        handled: true,
        answer: `Det finns ${fmtInt(pool.length)} ${pool.length === 1 ? subjectLabel.replace(/ärenden$/, 'ärende') : subjectLabel}.`,
        evidence: { label: REGISTER_LABELS.workorders, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((w) => w.id), register: 'workorders' },
        hits: makeWorkOrderHits(pool, propMap),
        nextContext: {
          register: 'workorders',
          entityIds: pool.map((w) => w.id),
          subjectLabel,
          baseEntityIds: pool.map((w) => w.id),
          baseSubjectLabel: subjectLabel,
          scope,
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    // -----------------------------------------------------------------------
    // 6. PROPERTY OWNERS QUERIES
    // -----------------------------------------------------------------------
    if (targetRegister === 'propertyOwners') {
      let pool = [...allOwners];
      let label = 'registrerade fastighetsägare';
      if (/\binterna\b/i.test(qNorm)) {
        pool = pool.filter((o) => (o.ownerType || '').toLocaleLowerCase('sv-SE') === 'intern');
        label = 'interna fastighetsägare';
      } else if (/\bexterna\b/i.test(qNorm)) {
        pool = pool.filter((o) => (o.ownerType || '').toLocaleLowerCase('sv-SE') === 'extern');
        label = 'externa fastighetsägare';
      }
      const activeProps = allProperties.filter((p) => !p.archived);
      if (isList) {
        const sorted = [...pool].sort((a, b) => a.name.localeCompare(b.name, 'sv-SE'));
        const lines = sorted.slice(0, MAX_INLINE_LIST_ITEMS).map((o) => {
          const count = activeProps.filter((p) => propertyMatchesOwnerRecord(p, o)).length;
          return `- ${o.name} (${count} aktiva lokaler${o.ownerType ? ` · ${o.ownerType}` : ''})`;
        });
        return {
          handled: true,
          answer: `Det finns ${fmtInt(sorted.length)} ${label}:\n${lines.join('\n')}`,
          evidence: { label: REGISTER_LABELS.propertyOwners, filter: label, checkedAt: nowIso, ids: sorted.map((o) => o.id), register: 'propertyOwners' },
          hits: makeOwnerHits(sorted),
          nextContext: {
            register: 'propertyOwners',
            entityIds: sorted.map((o) => o.id),
            subjectLabel: label,
            baseEntityIds: sorted.map((o) => o.id),
            baseSubjectLabel: label,
            scope: 'active',
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }
      return {
        handled: true,
        answer: `Det finns ${fmtInt(pool.length)} ${label}.`,
        evidence: { label: REGISTER_LABELS.propertyOwners, filter: label, checkedAt: nowIso, ids: pool.map((o) => o.id), register: 'propertyOwners' },
        hits: makeOwnerHits(pool),
        nextContext: {
          register: 'propertyOwners',
          entityIds: pool.map((o) => o.id),
          subjectLabel: label,
          baseEntityIds: pool.map((o) => o.id),
          baseSubjectLabel: label,
          scope: 'active',
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    // -----------------------------------------------------------------------
    // 7. SUPPLIERS QUERIES
    // -----------------------------------------------------------------------
    if (targetRegister === 'suppliers') {
      const allSuppliers = uniqueById(await loaders.getSuppliers());
      let pool = filterByScope(allSuppliers, scope, 'suppliers');
      let label = 'aktiva leverantörer';
      const filterDesc = [scope === 'archived' ? 'Arkiverade' : 'Aktiva'];

      if (/\bramavtal/i.test(qNorm)) {
        pool = pool.filter((s) => s.framework);
        label = 'ramavtalsleverantörer';
        filterDesc.push('Endast ramavtal');
      }
      if (isExpiring) {
        const today = new Date().toISOString().slice(0, 10);
        const limitDate = new Date();
        limitDate.setMonth(limitDate.getMonth() + 6);
        const limitIso = yearFilter ? `${yearFilter}-12-31` : limitDate.toISOString().slice(0, 10);
        pool = pool.filter((s) => Boolean(s.validTo && s.validTo >= today && s.validTo <= limitIso));
        label = 'leverantörsavtal som går ut snart';
        filterDesc.push(`Slutdatum t.o.m. ${limitIso}`);
      }

      if (isList || isExpiring) {
        const sorted = [...pool].sort((a, b) => a.company.localeCompare(b.company, 'sv-SE'));
        const lines = sorted.slice(0, MAX_INLINE_LIST_ITEMS).map(
          (s) => `- ${s.company} (${[s.category || s.scope, s.framework ? 'Ramavtal' : '', s.validTo ? `t.o.m. ${s.validTo}` : ''].filter(Boolean).join(' · ')})`
        );
        return {
          handled: true,
          answer:
            sorted.length === 0
              ? `Jag hittade inga ${label}.`
              : `Det finns ${fmtInt(sorted.length)} ${label}:\n${lines.join('\n')}`,
          evidence: { label: REGISTER_LABELS.suppliers, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: sorted.map((s) => s.id), register: 'suppliers' },
          hits: makeSupplierHits(sorted),
          nextContext: {
            register: 'suppliers',
            entityIds: sorted.map((s) => s.id),
            subjectLabel: label,
            baseEntityIds: sorted.map((s) => s.id),
            baseSubjectLabel: label,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      return {
        handled: true,
        answer: `Det finns ${fmtInt(pool.length)} ${label}.`,
        evidence: { label: REGISTER_LABELS.suppliers, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((s) => s.id), register: 'suppliers' },
        hits: makeSupplierHits(pool),
        nextContext: {
          register: 'suppliers',
          entityIds: pool.map((s) => s.id),
          subjectLabel: label,
          baseEntityIds: pool.map((s) => s.id),
          baseSubjectLabel: label,
          scope,
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    // -----------------------------------------------------------------------
    // 8. PURCHASES / ECONOMY QUERIES
    // -----------------------------------------------------------------------
    if (targetRegister === 'purchases') {
      const [allPurchasesRaw, allSuppliersRaw] = await Promise.all([
        loaders.getPurchases ? loaders.getPurchases() : Promise.resolve([]),
        canReadEconomy ? loaders.getSuppliers() : Promise.resolve([]),
      ]);
      const allPurchases = uniqueById(allPurchasesRaw);
      const allSuppliers = uniqueById(allSuppliersRaw);
      let pool = filterByScope(allPurchases, scope, 'purchases');
      const filterDesc = ['Ej arkiverade'];
      let label = 'beställningar';

      if (yearFilter) {
        pool = pool.filter((p) => p.year === yearFilter);
        label = `beställningar ${yearFilter}`;
        filterDesc.push(`År: ${yearFilter}`);
      }
      if (/\bdrift(?:kostnad|budget)?\b/i.test(qNorm)) {
        pool = pool.filter((p) => p.category === 'drift');
        label = `${label} (drift)`;
        filterDesc.push('Kategori: drift');
      } else if (/\binvestering(?:ar|s)?\b/i.test(qNorm)) {
        pool = pool.filter((p) => p.category === 'invest');
        label = `${label} (investering)`;
        filterDesc.push('Kategori: investering');
      }

      const mentionedSupplier = findMentionedSupplier(trimmed, allSuppliers, allPurchases);
      if (mentionedSupplier) {
        const sNorm = normalizeSwedishText(mentionedSupplier);
        pool = pool.filter((p) => normalizeSwedishText(p.supplier).includes(sNorm) || sNorm.includes(normalizeSwedishText(p.supplier)));
        label = `${label} hos ${mentionedSupplier}`;
        filterDesc.push(`Leverantör: ${mentionedSupplier}`);
      }

      if (mentionedProperty) {
        pool = pool.filter((p) => p.propertyId === mentionedProperty.id);
        label = `${label} på ${mentionedProperty.name}`;
        filterDesc.push(`Lokal: ${mentionedProperty.name}`);
      }

      if (kstlCode) {
        pool = pool.filter((p) => p.kstl === kstlCode);
        label = `${label} med KSTL ${kstlCode}`;
        filterDesc.push(`KSTL: ${kstlCode}`);
      }

      const totalSek = pool.reduce((sum, p) => sum + (p.amountSek || 0), 0);

      if (isBreakdown) {
        const totals = new Map<string, { count: number; sek: number }>();
        for (const p of pool) {
          const key = p.supplier || 'Ej angiven leverantör';
          const prev = totals.get(key) || { count: 0, sek: 0 };
          prev.count += 1;
          prev.sek += p.amountSek || 0;
          totals.set(key, prev);
        }
        const lines = Array.from(totals.entries())
          .sort((a, b) => b[1].sek - a[1].sek)
          .slice(0, 15)
          .map(([k, v]) => `- ${k}: ${fmtSek(v.sek)} (${v.count} st)`);
        return {
          handled: true,
          answer: `Sammanställning av ${fmtInt(pool.length)} ${label} (totalt ${fmtSek(totalSek)}):\n${lines.join('\n')}`,
          evidence: { label: REGISTER_LABELS.purchases, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((p) => p.id), register: 'purchases' },
          hits: makePurchaseHits(pool, propMap),
          nextContext: {
            register: 'purchases',
            entityIds: pool.map((p) => p.id),
            subjectLabel: label,
            baseEntityIds: pool.map((p) => p.id),
            baseSubjectLabel: label,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      if (isList) {
        const lines = pool.slice(0, MAX_INLINE_LIST_ITEMS).map(
          (p) => `- ${p.what} (${fmtSek(p.amountSek || 0)} · ${p.supplier || '-'} · ${p.status})`
        );
        return {
          handled: true,
          answer:
            pool.length === 0
              ? `Jag hittade inga ${label}.`
              : `Det finns ${fmtInt(pool.length)} ${label} (totalt ${fmtSek(totalSek)}):\n${lines.join('\n')}`,
          evidence: { label: REGISTER_LABELS.purchases, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((p) => p.id), register: 'purchases' },
          hits: makePurchaseHits(pool, propMap),
          nextContext: {
            register: 'purchases',
            entityIds: pool.map((p) => p.id),
            subjectLabel: label,
            baseEntityIds: pool.map((p) => p.id),
            baseSubjectLabel: label,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      if (isSpendMetric || isSumOrAvg) {
        return {
          handled: true,
          answer: `Totalt belopp för ${fmtInt(pool.length)} ${label} är ${fmtSek(totalSek)}.`,
          evidence: { label: REGISTER_LABELS.purchases, filter: `${filterDesc.join(' · ')} · Summerat belopp`, checkedAt: nowIso, ids: pool.map((p) => p.id), register: 'purchases' },
          hits: makePurchaseHits(pool, propMap),
          nextContext: {
            register: 'purchases',
            entityIds: pool.map((p) => p.id),
            subjectLabel: label,
            baseEntityIds: pool.map((p) => p.id),
            baseSubjectLabel: label,
            scope,
            updatedAt: nowIso,
          },
          modeLabel: 'Registerfråga · direkt från lokal databas',
        };
      }

      return {
        handled: true,
        answer: `Det finns ${fmtInt(pool.length)} ${label} till ett totalt belopp på ${fmtSek(totalSek)}.`,
        evidence: { label: REGISTER_LABELS.purchases, filter: filterDesc.join(' · '), checkedAt: nowIso, ids: pool.map((p) => p.id), register: 'purchases' },
        hits: makePurchaseHits(pool, propMap),
        nextContext: {
          register: 'purchases',
          entityIds: pool.map((p) => p.id),
          subjectLabel: label,
          baseEntityIds: pool.map((p) => p.id),
          baseSubjectLabel: label,
          scope,
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    // -----------------------------------------------------------------------
    // 9. PLANNED ACTIONS, INSTALLATIONS, BOUNDARIES, PASSAGE INVENTORY
    // -----------------------------------------------------------------------
    if (targetRegister === 'plannedActions') {
      const actions = uniqueById(loaders.getPlannedActions ? await loaders.getPlannedActions() : []);
      let pool = actions;
      if (yearFilter) pool = pool.filter((a) => a.year === yearFilter);
      if (mentionedProperty) pool = pool.filter((a) => a.propertyId === mentionedProperty.id);
      if (/\b(planerad|kommande|ej klar)\b/i.test(qNorm)) pool = pool.filter((a) => a.status !== 'Klar');
      const label = `planerade åtgärder${yearFilter ? ` ${yearFilter}` : ''}${mentionedProperty ? ` på ${mentionedProperty.name}` : ''}`;
      const answer = isList
        ? pool.length === 0
          ? `Jag hittade inga ${label}.`
          : `Det finns ${fmtInt(pool.length)} ${label}:\n${pool
              .slice(0, MAX_INLINE_LIST_ITEMS)
              .map((a) => `- ${a.title} (${a.year}-${String(a.month).padStart(2, '0')} · ${a.status})`)
              .join('\n')}`
        : `Det finns ${fmtInt(pool.length)} ${label}.`;
      return {
        handled: true,
        answer,
        evidence: { label: REGISTER_LABELS.plannedActions, filter: label, checkedAt: nowIso, ids: pool.map((a) => a.id), register: 'plannedActions' },
        hits: makePlannedActionHits(pool, propMap),
        nextContext: {
          register: 'plannedActions',
          entityIds: pool.map((a) => a.id),
          subjectLabel: label,
          baseEntityIds: pool.map((a) => a.id),
          baseSubjectLabel: label,
          scope: 'active',
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    if (targetRegister === 'installations') {
      const rows = uniqueById(loaders.getInstallations ? await loaders.getInstallations() : []);
      let pool = rows;
      if (mentionedProperty) pool = pool.filter((i) => i.propertyId === mentionedProperty.id);
      const label = `registrerade inventarier${mentionedProperty ? ` på ${mentionedProperty.name}` : ''}`;
      return {
        handled: true,
        answer: isList && pool.length > 0
          ? `Det finns ${fmtInt(pool.length)} ${label}:\n${pool
              .slice(0, MAX_INLINE_LIST_ITEMS)
              .map((i) => `- ${i.system} (${i.kind} · ${i.status})`)
              .join('\n')}`
          : `Det finns ${fmtInt(pool.length)} ${label}.`,
        evidence: { label: REGISTER_LABELS.installations, filter: label, checkedAt: nowIso, ids: pool.map((i) => i.id), register: 'installations' },
        hits: [],
        nextContext: {
          register: 'installations',
          entityIds: pool.map((i) => i.id),
          subjectLabel: label,
          baseEntityIds: pool.map((i) => i.id),
          baseSubjectLabel: label,
          scope: 'active',
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    if (targetRegister === 'boundaries') {
      const rows = uniqueById(loaders.getBoundaries ? await loaders.getBoundaries() : []);
      let pool = rows;
      if (mentionedProperty) pool = pool.filter((b) => b.propertyId === mentionedProperty.id);
      const label = `gränsdragningsrader${mentionedProperty ? ` för ${mentionedProperty.name}` : ''}`;
      return {
        handled: true,
        answer: isList && pool.length > 0
          ? `Det finns ${fmtInt(pool.length)} ${label}:\n${pool
              .slice(0, MAX_INLINE_LIST_ITEMS)
              .map((b) => `- ${b.area}: ${b.responsible}`)
              .join('\n')}`
          : `Det finns ${fmtInt(pool.length)} ${label}.`,
        evidence: { label: REGISTER_LABELS.boundaries, filter: label, checkedAt: nowIso, ids: pool.map((b) => b.id), register: 'boundaries' },
        hits: makeBoundaryHits(pool, propMap),
        nextContext: {
          register: 'boundaries',
          entityIds: pool.map((b) => b.id),
          subjectLabel: label,
          baseEntityIds: pool.map((b) => b.id),
          baseSubjectLabel: label,
          scope: 'active',
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    if (targetRegister === 'passageInventory') {
      const rows = uniqueById(loaders.getPassageInventory ? await loaders.getPassageInventory() : []);
      let pool = rows;
      if (mentionedProperty) pool = pool.filter((r) => r.propertyId === mentionedProperty.id);
      const label = `poster i passage- och larminventeringen${mentionedProperty ? ` för ${mentionedProperty.name}` : ''}`;
      return {
        handled: true,
        answer: isList && pool.length > 0
          ? `Det finns ${fmtInt(pool.length)} ${label}:\n${pool
              .slice(0, MAX_INLINE_LIST_ITEMS)
              .map((r) => `- ${r.propertyName || r.objectNo} (${r.passageSystem || '-'} · ${r.status || '-'})`)
              .join('\n')}`
          : `Det finns ${fmtInt(pool.length)} ${label}.`,
        evidence: { label: REGISTER_LABELS.passageInventory, filter: label, checkedAt: nowIso, ids: pool.map((r) => r.id), register: 'passageInventory' },
        hits: [],
        nextContext: {
          register: 'passageInventory',
          entityIds: pool.map((r) => r.id),
          subjectLabel: label,
          baseEntityIds: pool.map((r) => r.id),
          baseSubjectLabel: label,
          scope: 'active',
          updatedAt: nowIso,
        },
        modeLabel: 'Registerfråga · direkt från lokal databas',
      };
    }

    return notHandled();
  } catch {
    return {
      handled: true,
      answer: 'Jag kunde inte läsa registret just nu och kan därför inte ge ett säkert svar. Försök igen.',
      hits: [],
      nextContext: previousContext,
      modeLabel: 'Registerfråga · läsfel',
    };
  }
}

// ---------------------------------------------------------------------------
// Multi-question sequential batch runner (passing rolling context!)
// ---------------------------------------------------------------------------

export async function answerStructuredQuestionBatch(
  rawInput: string,
  user: AppUser,
  rawLoaders: StructuredQueryLoaders,
  initialContext: ConversationQueryContext | null = null,
  customGlossary?: FastighetGlossaryEntry[]
): Promise<MultiQuestionBatchResult> {
  const questions = splitMultiQuestions(rawInput);
  if (questions.length === 0) {
    return {
      questions: [],
      allHandled: false,
      anyHandled: false,
      combinedAnswer: '',
      hits: [],
      nextContext: initialContext,
      unhandledQuestions: [],
      modeLabel: '',
    };
  }

  const cachedLoaders = createCachedLoaders(rawLoaders);
  let rollingContext = initialContext;
  const parts: Array<{ question: string; result: StructuredQueryResult }> = [];
  const unhandledQuestions: string[] = [];

  for (const q of questions) {
    const res = await answerStructuredQuestion(q, user, cachedLoaders, rollingContext, customGlossary);
    parts.push({ question: q, result: res });
    if (res.handled) {
      rollingContext = res.nextContext;
    } else {
      unhandledQuestions.push(q);
    }
  }

  const handledParts = parts.filter((p) => p.result.handled);
  const allHandled = handledParts.length === parts.length;
  const anyHandled = handledParts.length > 0;

  if (parts.length === 1) {
    const only = parts[0].result;
    return {
      questions,
      allHandled: only.handled,
      anyHandled: only.handled,
      combinedAnswer: only.answer,
      evidence: only.evidence,
      hits: only.hits,
      nextContext: rollingContext,
      unhandledQuestions,
      modeLabel: only.modeLabel,
    };
  }

  // Format multi-question response clearly with numbered headings
  const formattedSections = parts
    .filter((p) => p.result.handled)
    .map((p, idx) => `${idx + 1}. ${p.question}\n${p.result.answer}`);

  // Merge unique source hits & combined evidence
  const seenHitIds = new Set<string>();
  const mergedHits: KnowledgeSearchHit[] = [];
  const mergedIds = new Set<string>();
  let lastEvidence: RegisterEvidence | undefined;

  for (const p of handledParts) {
    if (p.result.evidence) {
      lastEvidence = p.result.evidence;
      for (const id of p.result.evidence.ids) mergedIds.add(id);
    }
    for (const hit of p.result.hits) {
      if (!seenHitIds.has(hit.chunk.id) && mergedHits.length < MAX_SOURCE_HITS) {
        seenHitIds.add(hit.chunk.id);
        mergedHits.push(hit);
      }
    }
  }

  const combinedEvidence: RegisterEvidence | undefined = lastEvidence
    ? {
        label: `Flerdelsfråga (${handledParts.length} registerfrågor)`,
        filter: handledParts
          .map((p) => p.result.evidence?.filter)
          .filter(Boolean)
          .join(' | '),
        checkedAt: new Date().toISOString(),
        ids: Array.from(mergedIds),
        register: lastEvidence.register,
      }
    : undefined;

  return {
    questions,
    allHandled,
    anyHandled,
    combinedAnswer: formattedSections.join('\n\n'),
    evidence: combinedEvidence,
    hits: mergedHits,
    nextContext: rollingContext,
    unhandledQuestions,
    modeLabel: 'Registerfråga · direkt från lokal databas',
  };
}
