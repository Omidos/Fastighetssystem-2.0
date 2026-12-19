import { AppUser, Property, WorkOrder } from '../types/index.ts';
import { FAULT_CATEGORIES } from './fastighetDomain.ts';
import { PERMISSION_ROLES } from './permissions.ts';

export type AnalyticsPeriod = 'all' | '12m' | 'ytd' | '90d' | '30d' | 'custom';
export type AnalyticsStatusFilter = 'all' | 'open' | 'closed';
export type AnalyticsPriorityFilter = 'all' | '1' | '2' | '3';
export type AnalyticsCategoryMode = 'registered' | 'virtual';
export type AnalyticsDimension = 'month' | 'property' | 'category' | 'group' | 'user';
export type AnalyticsMetric = 'count' | 'resolution';
export type KeywordConfidence = 'hög' | 'medel' | 'låg';
export type CategoryIssueFlag = 'missing' | 'generic_other' | 'mismatch' | 'ok';

export type CategoryKeywordRules = Record<string, string[]>;

export interface AnalyticsFilterState {
  period: AnalyticsPeriod;
  fromDate: string;
  toDate: string;
  status: AnalyticsStatusFilter;
  priority: AnalyticsPriorityFilter;
  propertyId: string;
  includeArchived: boolean;
  categoryMode: AnalyticsCategoryMode;
}

export interface WorkOrderKeywordAnalysis {
  workOrderId: string;
  registeredCategory: string;
  suggestedCategory: string | null;
  effectiveCategory: string;
  matchedKeywords: string[];
  score: number;
  confidence: KeywordConfidence | null;
  issueFlag: CategoryIssueFlag;
  isUncategorized: boolean;
}

export interface ResolutionStats {
  resolvedCount: number;
  meanHours: number | null;
  medianHours: number | null;
  minHours: number | null;
  maxHours: number | null;
}

export interface AnalyticsBucket {
  key: string;
  label: string;
  sublabel?: string;
  totalCount: number;
  openCount: number;
  closedCount: number;
  sharePct: number;
  resolution: ResolutionStats;
  workOrderIds: string[];
}

export interface RecurringHotspot {
  key: string;
  propertyId: string;
  propertyName: string;
  category: string;
  totalCount: number;
  openCount: number;
  resolution: ResolutionStats;
  workOrderIds: string[];
}

export interface TopFreeTextWord {
  word: string;
  count: number;
  uncategorizedCount: number;
  mappedCategory: string | null;
  workOrderIds: string[];
}

export interface AssigneeResolution {
  userName: string;
  groupName: string;
  matchedUserId: string | null;
}

export interface WorkorderAnalyticsResult {
  filteredWorkOrders: WorkOrder[];
  analysesById: Record<string, WorkOrderKeywordAnalysis>;
  totalCount: number;
  openCount: number;
  closedCount: number;
  resolution: ResolutionStats;
  missingCategoryCount: number;
  genericOtherCount: number;
  mismatchCount: number;
  suggestionCount: number;
  categorizedPct: number;
  buckets: Record<AnalyticsDimension, AnalyticsBucket[]>;
  hotspots: RecurringHotspot[];
  topWords: TopFreeTextWord[];
}

const STORAGE_KEY = 'fastighet_wo_keyword_rules_v2';

export const UNASSIGNED_LABEL = 'Ej tilldelad';
export const EXTERNAL_GROUP_LABEL = 'Extern / Övrig handläggare';
export const MISSING_CATEGORY_LABEL = 'Saknar kategori';

const GENERIC_CATEGORY_NORMALIZED = new Set([
  'ovrigt',
  'annat',
  'okategoriserat',
  'okand',
  'ej angiven',
  'ej vald',
  '1 ej vald',
  'reparation',
  'ingen',
  '-',
]);

// Mappning mellan Reqs-kategorier och systemets huvudkategorier (förhindrar falska "felkategori"-flaggor)
const REQS_CATEGORY_CANONICAL: Record<string, string> = {
  'el och belysning': 'El & belysning',
  lampbyte: 'El & belysning',
  'vvs - vattenror och avlopp': 'VVS',
  'stopp i avlopp': 'VVS',
  'kran/duschmunstycke': 'VVS',
  oversvamning: 'VVS',
  'vitvaror kok': 'Vitvaror & Kök',
  'vitvaror tvattstuga': 'Vitvaror & Kök',
  storkoksmaskiner: 'Vitvaror & Kök',
  'larm/passage': 'Lås & passage',
  las: 'Lås & passage',
  dorrautomatik: 'Dörrautomatik',
  dorr: 'Byggnad & ytskikt',
  persienner: 'Byggnad & ytskikt',
  kokselement: 'Värme & Kyla',
  besiktning: 'Besiktning & Avflyttning',
  montering: 'Möbler & Inventarier',
  demontering: 'Möbler & Inventarier',
  transport: 'Möbler & Inventarier',
  'iordningstalla lokalen': 'Möbler & Inventarier',
};

export const DEFAULT_CATEGORY_KEYWORD_RULES: CategoryKeywordRules = {
  'Lås & passage': [
    'lås',
    'nyckel',
    'nycklar',
    'cylinder',
    'tagg',
    'taggar',
    'bricka',
    'passer',
    'passage',
    'kortläsare',
    'läsare',
    'rco',
    'assalås',
    'kodlås',
    'porttelefon',
    'eltrycke',
    'slutbleck',
    'entredörr',
    'bakdörr',
    'låskista',
    'taggläsare',
    'kodläsare',
    'nyckelgömma',
    'medicinskåp',
    'läkemedelslådor',
    'skåplås',
    'olåst',
  ],
  Dörrautomatik: [
    'dörrautomatik',
    'dörröppnare',
    'dörrstängare',
    'armbågskontakt',
    'automatdörr',
    'tryckknapp',
    'dörrmotor',
    'öppningsautomatik',
    'svängdörr',
    'free swing',
    'freeswing',
    'stänger sig',
    'öppnas inte automatiskt',
    'öppnar inte automatiskt',
    'dörrarmatur',
  ],
  Hiss: [
    'hiss',
    'hissen',
    'hissdörr',
    'hisslarm',
    'personhiss',
    'varuhiss',
    'lyftbord',
    'trapphiss',
    'hisschakt',
  ],
  Larm: [
    'larm',
    'inbrottslarm',
    'trygghetslarm',
    'överfallslarm',
    'personlarm',
    'dörrlarm',
    'larmcentral',
    'detektor',
    'siren',
    'fellarm',
    'sabotagelarm',
    'nödtelefon',
    'ringklocka',
  ],
  'Brandskydd (SBA)': [
    'brand',
    'brandlarm',
    'branddörr',
    'brandsläckare',
    'kolsyresläckare',
    'släckare',
    'rökdetektor',
    'sprinkler',
    'utrymning',
    'utrymningsväg',
    'nödutgång',
    'nödbelysning',
    'sba',
    'brandcell',
    'brandvarnare',
    'rökfång',
    'hänvisningsskylt',
  ],
  'El & belysning': [
    'el',
    'belysning',
    'utebelysning',
    'lampa',
    'lampor',
    'glödlampa',
    'ljuskälla',
    'lysrör',
    'led',
    'eluttag',
    'vägguttag',
    'väggkontakt',
    'uttag',
    'säkring',
    'jordfelsbrytare',
    'ström',
    'strömlöst',
    'armatur',
    'dimmer',
    'strömbrytare',
    'elcentral',
    'rörelsevakt',
    'rörelsesensor',
    'sensorlampa',
    'taklampa',
    'nattbelysning',
    'nattlampa',
    'spegelbelysning',
    'fasadbelysning',
    'spisvakt',
    'blinkar',
    'flimrar',
    'sladd',
    'timer',
    'elektriker',
  ],
  'Värme & Kyla': [
    'värme',
    'element',
    'radiator',
    'termostat',
    'kallt',
    'varmt',
    'kyla',
    'kylaggregat',
    'ac',
    'luftkonditionering',
    'fjärrvärme',
    'golvvärme',
    'temperatur',
    'värmepump',
    'inomhusklimat',
    'dragigt',
  ],
  'Ventilation (OVK)': [
    'ventilation',
    'ovk',
    'fläkt',
    'frånluft',
    'tilluft',
    'don',
    'ventil',
    'luftflöde',
    'köksfläkt',
    'imkanal',
    'instängt',
    'dålig luft',
    'aggregat',
    'filterbyte',
  ],
  VVS: [
    'vvs',
    'vatten',
    'läcka',
    'läcker',
    'läckt',
    'läckage',
    'droppar',
    'avlopp',
    'stopp',
    'toalett',
    'wc',
    'handfat',
    'tvättställ',
    'blandare',
    'kran',
    'dusch',
    'duschslang',
    'golvbrunn',
    'rör',
    'varmvatten',
    'kallvatten',
    'spolar',
    'spolning',
    'spolknapp',
    'cistern',
    'vattenlås',
    'fukt',
    'vask',
    'diskho',
    'utslagsvask',
    'toalettsits',
    'toastol',
    'duschmunstycke',
    'duschavlopp',
    'strålsamlare',
    'vattenuppsamlare',
    'översvämning',
    'spola',
    'rinner',
    'badrum',
  ],
  'Byggnad & ytskikt': [
    'vägg',
    'golv',
    'golvlist',
    'tak',
    'taket',
    'innertak',
    'takplatta',
    'takfönster',
    'fönster',
    'fönstr',
    'hasp',
    'dörr',
    'dörrkarm',
    'dörrblad',
    'dörrhandtag',
    'dörrstopp',
    'skjutdörr',
    'köksluck',
    'skafferidörr',
    'skåpsdörr',
    'garderobsdörr',
    'bänkskiva',
    'sockel',
    'karm',
    'list',
    'måla',
    'målning',
    'målare',
    'tapet',
    'kakel',
    'klinker',
    'matta',
    'tröskel',
    'spricka',
    'sprickor',
    'fasad',
    'tätlist',
    'persienn',
    'vridpinne',
    'markis',
    'handtag',
    'gångjärn',
    'snickeri',
    'snickare',
    'glasruta',
    'glasmästare',
    'fönsterbänk',
    'torklina',
  ],
  'IT & Datorer': [
    'dator',
    'skärm',
    'monitor',
    'skrivare',
    'printer',
    'tangentbord',
    'mus',
    'docka',
    'dockningsstation',
    'inloggning',
    'program',
    'it',
    'laptop',
    'ipad',
    'surfplatta',
    'telefon',
    'mobil',
  ],
  'Nätverk & Fiber': [
    'nätverk',
    'wifi',
    'wi-fi',
    'fiber',
    'internet',
    'switch',
    'router',
    'accesspunkt',
    'nätverksuttag',
    'patchpanel',
    'uppkoppling',
    'täckning',
    'lan',
  ],
  'Kameror & AV': [
    'kamera',
    'övervakning',
    'tv',
    'projektor',
    'högtalare',
    'mikrofon',
    'konferens',
    'ljud',
    'bild',
    'skärmdelning',
    'hörslinga',
    'antenn',
    'hdmi',
  ],
  'Vitvaror & Kök': [
    'diskmaskin',
    'tvättmaskin',
    'torktumlare',
    'torkskåp',
    'kylskåp',
    'frysskåp',
    'kyl/frys',
    'frys',
    'spis',
    'spishäll',
    'induktionshäll',
    'ugn',
    'ugnslucka',
    'kombiugn',
    'mikro',
    'mikrovågsugn',
    'kaffemaskin',
    'kaffebrygg',
    'vattenkokare',
    'vitvara',
    'vitvaror',
    'storkök',
    'kokgryta',
    'robot coupe',
    'kylrum',
    'värmeskåp',
    'isbitmaskin',
    'centrifugerar',
    'tempsticka',
    'diskbänk',
  ],
  'Möbler & Inventarier': [
    'möbel',
    'möbler',
    'stol',
    'bord',
    'matbord',
    'skrivbord',
    'kontorsstol',
    'säng',
    'vårdsäng',
    'madrass',
    'soffa',
    'fåtölj',
    'pall',
    'pallar',
    'duschpall',
    'armstöd',
    'taklyft',
    'skåp',
    'omklädningsskåp',
    'kontorsskåp',
    'mobilskåp',
    'laddskåp',
    'badrumsskåp',
    'hylla',
    'hyllor',
    'bokhylla',
    'garderob',
    'klädskåp',
    'spegel',
    'rullgardin',
    'gardin',
    'gardinstänger',
    'tavla',
    'tavlor',
    'whiteboard',
    'anslagstavla',
    'aktivitetstavla',
    'sanitetspåshållare',
    'pappershållare',
    'toapappershållare',
    'tvålhållare',
    'dispenser',
    'pappersfack',
    'papperskorg',
    'krokar',
    'klädhängare',
    'hatthylla',
    'skoställ',
    'väggklocka',
    'flytt',
    'hämtning',
  ],
  'Besiktning & Avflyttning': [
    'besiktning',
    'besiktiga',
    'besiktas',
    'slutbesiktning',
    'avflyttningsbesiktning',
    'flyttstäd',
    'inflyttning',
    'avflyttning',
    'tömd lägenhet',
    'tom lägenhet',
    'redo för besiktning',
  ],
  Skadedjur: [
    'skadedjur',
    'anticimex',
    'myror',
    'myrdosor',
    'myrdosa',
    'svartmyror',
    'silverfisk',
    'råtta',
    'råttor',
    'möss',
    'geting',
    'getingbo',
    'bananflugor',
    'vägglöss',
    'kackerlack',
    'skalbagg',
    'fluga',
    'flugor',
  ],
  'Utemiljö & Städ': [
    'trädgård',
    'uteplats',
    'balkong',
    'altan',
    'staket',
    'grind',
    'snöröjning',
    'halkbekämpning',
    'sandning',
    'ogräs',
    'buskar',
    'gräsklipp',
    'parkering',
    'soprum',
    'miljöhus',
    'sopor',
    'grovsopor',
    'soptunna',
    'avfallskärl',
    'klotter',
    'sanering',
    'städning',
    'storstäd',
    'städas',
    'städad',
  ],
  Övrigt: [],
};

const SWEDISH_STOP_WORDS = new Set([
  'och',
  'att',
  'det',
  'som',
  'för',
  'med',
  'inte',
  'har',
  'till',
  'den',
  'var',
  'kan',
  'ska',
  'vid',
  'från',
  'eller',
  'men',
  'om',
  'ett',
  'en',
  'på',
  'av',
  'är',
  'i',
  'vi',
  'ni',
  'de',
  'dem',
  'jag',
  'mig',
  'dig',
  'oss',
  'sig',
  'sin',
  'sitt',
  'sina',
  'vår',
  'vårt',
  'våra',
  'min',
  'mitt',
  'mina',
  'din',
  'ditt',
  'dina',
  'han',
  'hon',
  'denna',
  'detta',
  'dessa',
  'här',
  'där',
  'när',
  'hur',
  'vad',
  'vem',
  'vilken',
  'vilket',
  'vilka',
  'alla',
  'allt',
  'någon',
  'något',
  'några',
  'ingen',
  'inget',
  'inga',
  'mer',
  'mest',
  'mycket',
  'lite',
  'också',
  'även',
  'bara',
  'redan',
  'igen',
  'sedan',
  'efter',
  'före',
  'innan',
  'under',
  'över',
  'mellan',
  'genom',
  'mot',
  'utan',
  'inom',
  'hos',
  'blir',
  'blev',
  'blivit',
  'vara',
  'varit',
  'hade',
  'haft',
  'gör',
  'göra',
  'gjort',
  'gjorde',
  'går',
  'gick',
  'gått',
  'kommer',
  'kom',
  'kommit',
  'finns',
  'fanns',
  'får',
  'fick',
  'fått',
  'vill',
  'ville',
  'skulle',
  'kunde',
  'måste',
  'behöver',
  'behövs',
  'behöva',
  'hej',
  'tack',
  'gärna',
  'snälla',
  'vänligen',
  'mvh',
  'hälsningar',
  'ärende',
  'ärendet',
  'felanmälan',
  'gäller',
  'avser',
  'fungerar',
  'funkar',
  'trasig',
  'trasigt',
  'trasiga',
  'fel',
  'problem',
  'behov',
  'kontroll',
  'titta',
  'kolla',
  'åtgärda',
  'åtgärd',
  'byte',
  'byta',
  'sätta',
  'upp',
  'ner',
  'in',
  'ut',
  'bort',
  'fram',
  'kvar',
  'idag',
  'igår',
  'imorgon',
  'vecka',
  'månad',
  'plan',
  'rum',
  'lokal',
  'lokalen',
  'hus',
  'huset',
  'avdelning',
  'enhet',
  'våning',
  'samt',
  'dock',
  'dvs',
  't.ex',
  'tex',
  'etc',
  'ca',
  'nya',
  'nytt',
  'ny',
  'gamla',
  'gammal',
  'stor',
  'stora',
  'liten',
  'hela',
  'helt',
  'ofta',
  'ibland',
  'alltid',
  'aldrig',
  'just',
  'nu',
  'då',
  'så',
  'ju',
  'väl',
  'nog',
  'rätt',
  'bra',
  'dåligt',
  'ej',
  'inte',
  'utan',
  'verkar',
  'sitter',
  'står',
  'ligger',
  'öppna',
  'stänga',
  'stänger',
  'öppnar',
  'hör',
  'ses',
  'kontakt',
  'kontakta',
  'ring',
  'ringa',
  'mail',
  'mejl',
  'beställning',
  'beställa',
  // Reqs / GDPR-texttvätt / leverantörsbrus som inte är tekniska problemord
  'förvaltningsobjekt',
  'ärendenummer',
  'byggnad',
  'mark',
  'angående',
  'plats',
  'nummer',
  'ditt',
  'sönder',
  'skickat',
  'åtgärdat',
  'åtgärdas',
  'åtgärdad',
  'lägenhet',
  'lgh',
  'hjälp',
  'akut',
  'prio',
  'sef',
  'kopal',
  'exempelbolaget',
  'exempelbolagets',
  'trianon',
  'riksbyggen',
  'riksbyggens',
  'rikshem',
  'brinova',
  'intern',
  'service',
  'kännedom',
  'bild',
  'bilder',
  'bifogat',
  'namn',
  'telefon',
  'post',
  'personnummer',
  'konto',
  'önskar',
  'tacksam',
  'väldigt',
  'slutat',
  'lagt',
  'ringt',
  'mejlat',
  'kollar',
  'tagit',
  'brukaren',
  'brukare',
  'personalen',
  'personal',
  'verksamheten',
  'verksamhet',
  'kund',
  'registrerat',
  'tilldelat',
  'lägenheten',
  'lägenheter',
  'bytas',
  'ann',
  'man',
  'två',
  'tre',
  'skall',
  'boka',
  'snarast',
  'fortfarande',
  'undrar',
  'stycken',
  'dialog',
  'möjligt',
  'tidigare',
  'saknas',
  'önskas',
  'andra',
  'redo',
  'tom',
  'tömd',
  'lossnat',
  'utanför',
  'inne',
  'saker',
  'fort',
  'fast',
  'hänga',
  'källaren',
  'stadsfastigheter',
  'exempelfastigheter',
  'mkb',
  'assemblin',
  'certego',
  'avslutas',
  'avslutar',
  'avslutad',
  'ärendet',
  'kontaktat',
  'beställt',
  'utfört',
  'utförd',
  'klart',
  'klar',
  'fixat',
]);

const SWEDISH_MONTH_SHORT = [
  'jan',
  'feb',
  'mar',
  'apr',
  'maj',
  'jun',
  'jul',
  'aug',
  'sep',
  'okt',
  'nov',
  'dec',
];

export function normalizeSwedishText(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(/å/g, 'a')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/é/g, 'e')
    .replace(/ü/g, 'u')
    .replace(/[^a-z0-9\s/-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cloneDefaultKeywordRules(): CategoryKeywordRules {
  const out: CategoryKeywordRules = {};
  for (const cat of FAULT_CATEGORIES) {
    out[cat] = [...(DEFAULT_CATEGORY_KEYWORD_RULES[cat] || [])];
  }
  return out;
}

export function loadCategoryKeywordRules(): CategoryKeywordRules {
  const defaults = cloneDefaultKeywordRules();
  if (typeof window === 'undefined' || !window.localStorage) return defaults;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return defaults;
    const merged: CategoryKeywordRules = { ...defaults };
    for (const [cat, list] of Object.entries(parsed)) {
      if (!Array.isArray(list)) continue;
      merged[cat] = Array.from(
        new Set(
          list
            .map((v) => String(v || '').trim().toLowerCase())
            .filter((v) => v.length >= 2)
        )
      );
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function saveCategoryKeywordRules(rules: CategoryKeywordRules): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rules));
  } catch {
    // Ignore storage quota issues
  }
}

export function resetCategoryKeywordRules(): CategoryKeywordRules {
  const defaults = cloneDefaultKeywordRules();
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage issues
    }
  }
  return defaults;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchKeywordInText(normalizedText: string, rawKeyword: string): boolean {
  if (!normalizedText) return false;
  const kw = normalizeSwedishText(rawKeyword);
  if (!kw || kw.length < 2) return false;

  // Short keywords (2–3 chars like "el", "wc", "ac", "tv", "it") require strict word boundaries
  // so they never trigger false positives inside longer words (e.g. "el" in "meddelande").
  if (kw.length <= 3 && !kw.includes(' ')) {
    const re = new RegExp(`(?:^|\\s|/|-)${escapeRegExp(kw)}(?:$|\\s|/|-)`, 'i');
    return re.test(normalizedText);
  }

  // Multi-word phrases match directly as phrase
  if (kw.includes(' ')) {
    return normalizedText.includes(kw);
  }

  // 4+ char Swedish stems support compound words (e.g. "läcka" in "vattenläcka", "dörrstängare")
  return normalizedText.includes(kw);
}

export function isClosedWorkOrder(wo: WorkOrder): boolean {
  return wo.status === 'Klart' || wo.status === 'Stängd';
}

export function parseWorkOrderDate(value?: string | null): Date | null {
  if (!value) return null;
  const trimmed = String(value).trim();
  if (!trimmed) return null;
  const isoCandidate = /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T12:00:00` : trimmed;
  const d = new Date(isoCandidate);
  if (Number.isNaN(d.getTime())) return null;
  return d;
}

export function getWorkOrderResolutionHours(wo: WorkOrder): number | null {
  if (!isClosedWorkOrder(wo)) return null;
  const start = parseWorkOrderDate(wo.createdAt);
  const end = parseWorkOrderDate(wo.closedAt) || parseWorkOrderDate(wo.updatedAt);
  if (!start || !end) return null;
  const diffMs = end.getTime() - start.getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return null;
  return diffMs / (1000 * 60 * 60);
}

export function computeResolutionStats(workOrders: WorkOrder[]): ResolutionStats {
  const durations: number[] = [];
  for (const wo of workOrders) {
    const hrs = getWorkOrderResolutionHours(wo);
    if (hrs !== null) durations.push(hrs);
  }
  if (durations.length === 0) {
    return {
      resolvedCount: 0,
      meanHours: null,
      medianHours: null,
      minHours: null,
      maxHours: null,
    };
  }
  durations.sort((a, b) => a - b);
  const sum = durations.reduce((acc, v) => acc + v, 0);
  const mid = Math.floor(durations.length / 2);
  const medianHours =
    durations.length % 2 === 0
      ? (durations[mid - 1] + durations[mid]) / 2
      : durations[mid];

  return {
    resolvedCount: durations.length,
    meanHours: sum / durations.length,
    medianHours,
    minHours: durations[0],
    maxHours: durations[durations.length - 1],
  };
}

export function formatResolutionDuration(hours: number | null | undefined): string {
  if (hours === null || hours === undefined || !Number.isFinite(hours)) return '—';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `${mins} min`;
  }
  if (hours < 24) {
    return `${hours.toFixed(1).replace('.', ',')} tim`;
  }
  const days = hours / 24;
  if (days < 10) {
    return `${days.toFixed(1).replace('.', ',')} dgr`;
  }
  return `${Math.round(days)} dgr`;
}

export function classifyWorkOrderByKeywords(
  wo: WorkOrder,
  rules: CategoryKeywordRules,
  categoryMode: AnalyticsCategoryMode
): WorkOrderKeywordAnalysis {
  const registeredRaw = String(wo.faultCategory || '').trim();
  const registeredNorm = normalizeSwedishText(registeredRaw);
  const isMissing = !registeredRaw;
  const isGenericOther = !isMissing && GENERIC_CATEGORY_NORMALIZED.has(registeredNorm);

  const titleNorm = normalizeSwedishText(wo.title || '');
  const descNorm = normalizeSwedishText(wo.description || '');
  const notesNorm = normalizeSwedishText(wo.internalNotes || '');
  const logsNorm = normalizeSwedishText(
    Array.isArray(wo.logs)
      ? wo.logs
          .slice(0, 8)
          .map((l) => l.text || '')
          .join(' ')
      : ''
  );

  const canonicalRegistered = REQS_CATEGORY_CANONICAL[registeredNorm] || registeredRaw;
  const canonicalRegisteredNorm = normalizeSwedishText(canonicalRegistered);

  let bestCategory: string | null = null;
  let bestScore = 0;
  let bestMatches: string[] = [];
  let registeredScore = 0;

  for (const [category, keywords] of Object.entries(rules)) {
    if (!keywords || keywords.length === 0) continue;
    if (GENERIC_CATEGORY_NORMALIZED.has(normalizeSwedishText(category))) continue;

    let score = 0;
    const matched: string[] = [];
    for (const kw of keywords) {
      let kwScore = 0;
      if (matchKeywordInText(titleNorm, kw)) kwScore += 3;
      if (matchKeywordInText(descNorm, kw)) kwScore += 2;
      if (matchKeywordInText(notesNorm, kw)) kwScore += 1.5;
      if (matchKeywordInText(logsNorm, kw)) kwScore += 1;

      if (kwScore > 0) {
        score += kwScore;
        if (!matched.includes(kw)) matched.push(kw);
      }
    }

    const catNorm = normalizeSwedishText(category);
    if (catNorm === registeredNorm || catNorm === canonicalRegisteredNorm) {
      registeredScore = score;
    }

    if (score > bestScore || (score === bestScore && score > 0 && matched.length > bestMatches.length)) {
      bestScore = score;
      bestCategory = category;
      bestMatches = matched;
    }
  }

  let confidence: KeywordConfidence | null = null;
  if (bestCategory && bestScore > 0) {
    if (bestScore >= 5 || bestMatches.length >= 2) {
      confidence = 'hög';
    } else if (bestScore >= 3) {
      confidence = 'medel';
    } else {
      confidence = 'låg';
    }
  }

  let issueFlag: CategoryIssueFlag = 'ok';
  if (isMissing) {
    issueFlag = 'missing';
  } else if (isGenericOther) {
    issueFlag = 'generic_other';
  } else if (
    bestCategory &&
    normalizeSwedishText(bestCategory) !== registeredNorm &&
    normalizeSwedishText(bestCategory) !== canonicalRegisteredNorm &&
    registeredScore === 0 &&
    bestScore >= 5 &&
    !(
      canonicalRegisteredNorm === 'dorrautomatik' &&
      normalizeSwedishText(bestCategory) === 'byggnad & ytskikt' &&
      bestMatches.every((m) => m.includes('dörr'))
    )
  ) {
    issueFlag = 'mismatch';
  }

  let effectiveCategory: string;
  if (categoryMode === 'virtual') {
    if ((isMissing || isGenericOther) && bestCategory) {
      effectiveCategory = bestCategory;
    } else if (issueFlag === 'mismatch' && bestCategory) {
      effectiveCategory = bestCategory;
    } else {
      effectiveCategory = canonicalRegistered || registeredRaw || MISSING_CATEGORY_LABEL;
    }
  } else {
    effectiveCategory = registeredRaw || MISSING_CATEGORY_LABEL;
  }

  return {
    workOrderId: wo.id,
    registeredCategory: registeredRaw,
    suggestedCategory: bestCategory,
    effectiveCategory,
    matchedKeywords: bestMatches,
    score: bestScore,
    confidence,
    issueFlag,
    isUncategorized: isMissing || isGenericOther,
  };
}

const ROLE_LABEL_MAP: Record<string, string> = Object.fromEntries(
  PERMISSION_ROLES.map((r) => [r.key, r.label])
);

const GROUP_NAME_HINTS: Array<{ pattern: RegExp; group: string }> = [
  { pattern: /lokalsamord/i, group: 'Lokalsamordnare (Fastighetssystem)' },
  { pattern: /hvo\s*felanm|felanmälan/i, group: 'HVO Felanmälan' },
  { pattern: /\bsef\b|serviceförvaltning/i, group: 'Serviceförvaltningen (SEF)' },
  { pattern: /stadsfastighet/i, group: 'Stadsfastigheter' },
  { pattern: /intern\s*service/i, group: 'Intern service' },
  {
    pattern: /hyresvärd|exempelbolaget|trianon|riksbyggen|rikshem|exempelfastigheter|\bmkb\b|brinova|castellum|vasakronan/i,
    group: 'Hyresvärd',
  },
  {
    pattern: /entreprenör|kopal|assemblin|certego|anticimex|electrolux|ocab|kone|otis|schindler/i,
    group: 'Entreprenör',
  },
  { pattern: /vaktm|teknik|drift/i, group: 'Drift & Vaktmästare' },
  { pattern: /dispatch/i, group: 'Dispatcher' },
  { pattern: /projekt/i, group: 'Projektledare' },
  { pattern: /ekonomi/i, group: 'Ekonomi' },
  { pattern: /chef|ledning/i, group: 'Chef' },
  { pattern: /admin/i, group: 'Administratör' },
  { pattern: /vård|omsorg|beställ/i, group: 'Vårdpersonal / Beställare' },
];

export function resolveWorkOrderAssigneeInfo(
  wo: WorkOrder,
  users: AppUser[]
): AssigneeResolution {
  const raw = String(wo.assignedTo || '').trim();
  if (!raw || /^(ej\s*tilldelad|ingen|-|okänd)$/i.test(raw)) {
    return {
      userName: UNASSIGNED_LABEL,
      groupName: UNASSIGNED_LABEL,
      matchedUserId: null,
    };
  }

  const rawNorm = normalizeSwedishText(raw);
  const matchedUser = users.find((u) => {
    const nameNorm = normalizeSwedishText(u.name || '');
    const userNorm = normalizeSwedishText(u.username || '');
    const initNorm = normalizeSwedishText(u.initials || '');
    return (
      u.id === raw ||
      (nameNorm && nameNorm === rawNorm) ||
      (userNorm && userNorm === rawNorm) ||
      (initNorm && initNorm === rawNorm)
    );
  });

  if (matchedUser) {
    return {
      userName: matchedUser.name || raw,
      groupName: ROLE_LABEL_MAP[matchedUser.role] || matchedUser.title || 'Övrig roll',
      matchedUserId: matchedUser.id,
    };
  }

  for (const hint of GROUP_NAME_HINTS) {
    if (hint.pattern.test(raw)) {
      return {
        userName: raw,
        groupName: hint.group,
        matchedUserId: null,
      };
    }
  }

  return {
    userName: raw,
    groupName: EXTERNAL_GROUP_LABEL,
    matchedUserId: null,
  };
}

function getPeriodBounds(
  period: AnalyticsPeriod,
  fromDate: string,
  toDate: string,
  referenceNow: Date
): { start: Date | null; end: Date | null } {
  if (period === 'all') return { start: null, end: null };

  const end = new Date(referenceNow);
  end.setHours(23, 59, 59, 999);

  if (period === 'custom') {
    const s = fromDate ? parseWorkOrderDate(fromDate) : null;
    const e = toDate ? parseWorkOrderDate(toDate) : null;
    if (s) s.setHours(0, 0, 0, 0);
    if (e) e.setHours(23, 59, 59, 999);
    return { start: s, end: e };
  }

  const start = new Date(referenceNow);
  start.setHours(0, 0, 0, 0);

  if (period === '30d') {
    start.setDate(start.getDate() - 30);
  } else if (period === '90d') {
    start.setDate(start.getDate() - 90);
  } else if (period === 'ytd') {
    start.setMonth(0, 1);
  } else if (period === '12m') {
    start.setFullYear(start.getFullYear() - 1);
    start.setDate(1);
  }

  return { start, end };
}

function formatMonthLabel(monthKey: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!m) return monthKey;
  const year = m[1];
  const monthIdx = Number(m[2]) - 1;
  const short = SWEDISH_MONTH_SHORT[monthIdx] || m[2];
  return `${short} ${year}`;
}

function buildBuckets(
  items: WorkOrder[],
  totalFilteredCount: number,
  keyExtractor: (wo: WorkOrder) => { key: string; label: string; sublabel?: string },
  sortMode: 'count' | 'keyAsc' = 'count'
): AnalyticsBucket[] {
  const grouped = new Map<
    string,
    { label: string; sublabel?: string; workOrders: WorkOrder[] }
  >();

  for (const wo of items) {
    const info = keyExtractor(wo);
    const existing = grouped.get(info.key);
    if (existing) {
      existing.workOrders.push(wo);
    } else {
      grouped.set(info.key, {
        label: info.label,
        sublabel: info.sublabel,
        workOrders: [wo],
      });
    }
  }

  const list: AnalyticsBucket[] = [];
  for (const [key, entry] of grouped.entries()) {
    let closedCount = 0;
    for (const wo of entry.workOrders) {
      if (isClosedWorkOrder(wo)) closedCount += 1;
    }
    const totalCount = entry.workOrders.length;
    const openCount = totalCount - closedCount;
    list.push({
      key,
      label: entry.label,
      sublabel: entry.sublabel,
      totalCount,
      openCount,
      closedCount,
      sharePct: totalFilteredCount > 0 ? (totalCount / totalFilteredCount) * 100 : 0,
      resolution: computeResolutionStats(entry.workOrders),
      workOrderIds: entry.workOrders.map((w) => w.id),
    });
  }

  if (sortMode === 'keyAsc') {
    list.sort((a, b) => a.key.localeCompare(b.key));
  } else {
    list.sort((a, b) => b.totalCount - a.totalCount || a.label.localeCompare(b.label, 'sv'));
  }

  return list;
}

export function extractTopFreeTextWords(
  workOrders: WorkOrder[],
  analysesById: Record<string, WorkOrderKeywordAnalysis>,
  rules: CategoryKeywordRules,
  limit = 24
): TopFreeTextWord[] {
  // Build lookup: normalized keyword -> category
  const keywordToCategory = new Map<string, string>();
  for (const [category, words] of Object.entries(rules)) {
    if (GENERIC_CATEGORY_NORMALIZED.has(normalizeSwedishText(category))) continue;
    for (const w of words) {
      const norm = normalizeSwedishText(w);
      if (norm && !keywordToCategory.has(norm)) {
        keywordToCategory.set(norm, category);
      }
    }
  }

  const stats = new Map<
    string,
    { display: string; count: number; uncategorizedCount: number; woIds: Set<string> }
  >();

  for (const wo of workOrders) {
    const analysis = analysesById[wo.id];
    const isUncat = analysis ? analysis.isUncategorized : !wo.faultCategory;
    const rawText = `${wo.title || ''} ${wo.description || ''} ${wo.internalNotes || ''}`.toLowerCase();
    const tokens = rawText.match(/[a-zåäö]{3,}/gi) || [];
    const seenInWo = new Set<string>();

    for (const tokenRaw of tokens) {
      const token = tokenRaw.toLowerCase();
      if (token.length < 3 || token.length > 32) continue;
      if (SWEDISH_STOP_WORDS.has(token)) continue;
      if (seenInWo.has(token)) continue;
      seenInWo.add(token);

      const existing = stats.get(token);
      if (existing) {
        existing.count += 1;
        if (isUncat) existing.uncategorizedCount += 1;
        existing.woIds.add(wo.id);
      } else {
        stats.set(token, {
          display: token,
          count: 1,
          uncategorizedCount: isUncat ? 1 : 0,
          woIds: new Set([wo.id]),
        });
      }
    }
  }

  const out: TopFreeTextWord[] = [];
  for (const entry of stats.values()) {
    if (entry.count < 2 && workOrders.length >= 6) continue;
    const norm = normalizeSwedishText(entry.display);
    let mappedCategory: string | null = keywordToCategory.get(norm) || null;
    if (!mappedCategory) {
      for (const [kwNorm, cat] of keywordToCategory.entries()) {
        if (kwNorm.length >= 4 && norm.includes(kwNorm)) {
          mappedCategory = cat;
          break;
        }
      }
    }
    out.push({
      word: entry.display,
      count: entry.count,
      uncategorizedCount: entry.uncategorizedCount,
      mappedCategory,
      workOrderIds: Array.from(entry.woIds),
    });
  }

  out.sort(
    (a, b) =>
      b.count - a.count ||
      b.uncategorizedCount - a.uncategorizedCount ||
      a.word.localeCompare(b.word, 'sv')
  );
  return out.slice(0, limit);
}

export function buildWorkorderAnalytics(params: {
  workorders: WorkOrder[];
  properties: Property[];
  users: AppUser[];
  filters: AnalyticsFilterState;
  rules: CategoryKeywordRules;
  referenceNow?: Date;
}): WorkorderAnalyticsResult {
  const { workorders, properties, users, filters, rules } = params;
  const referenceNow = params.referenceNow || new Date();
  const { start, end } = getPeriodBounds(
    filters.period,
    filters.fromDate,
    filters.toDate,
    referenceNow
  );

  const propById = new Map<string, Property>();
  for (const p of properties) {
    propById.set(p.id, p);
  }

  const filteredWorkOrders = workorders.filter((wo) => {
    if (!filters.includeArchived && wo.archived) return false;
    if (filters.status === 'open' && isClosedWorkOrder(wo)) return false;
    if (filters.status === 'closed' && !isClosedWorkOrder(wo)) return false;
    if (filters.priority !== 'all' && String(wo.priority) !== filters.priority) return false;
    if (filters.propertyId !== 'all' && wo.propertyId !== filters.propertyId) return false;

    if (start || end) {
      const created = parseWorkOrderDate(wo.createdAt);
      if (!created) return false;
      if (start && created < start) return false;
      if (end && created > end) return false;
    }

    return true;
  });

  const analysesById: Record<string, WorkOrderKeywordAnalysis> = {};
  let closedCount = 0;
  let missingCategoryCount = 0;
  let genericOtherCount = 0;
  let mismatchCount = 0;
  let suggestionCount = 0;

  for (const wo of filteredWorkOrders) {
    if (isClosedWorkOrder(wo)) closedCount += 1;
    const analysis = classifyWorkOrderByKeywords(wo, rules, filters.categoryMode);
    analysesById[wo.id] = analysis;

    if (analysis.issueFlag === 'missing') missingCategoryCount += 1;
    if (analysis.issueFlag === 'generic_other') genericOtherCount += 1;
    if (analysis.issueFlag === 'mismatch') mismatchCount += 1;
    if (analysis.issueFlag !== 'ok' && analysis.suggestedCategory) {
      suggestionCount += 1;
    }
  }

  const totalCount = filteredWorkOrders.length;
  const openCount = totalCount - closedCount;
  const resolution = computeResolutionStats(filteredWorkOrders);
  const wellCategorized = Math.max(0, totalCount - missingCategoryCount - genericOtherCount);
  const categorizedPct = totalCount > 0 ? (wellCategorized / totalCount) * 100 : 100;

  const assigneeCache = new Map<string, AssigneeResolution>();
  const getAssignee = (wo: WorkOrder): AssigneeResolution => {
    const cached = assigneeCache.get(wo.id);
    if (cached) return cached;
    const res = resolveWorkOrderAssigneeInfo(wo, users);
    assigneeCache.set(wo.id, res);
    return res;
  };

  const monthBuckets = buildBuckets(
    filteredWorkOrders,
    totalCount,
    (wo) => {
      const d = parseWorkOrderDate(wo.createdAt);
      if (!d) return { key: '0000-00', label: 'Okänt datum' };
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const key = `${y}-${m}`;
      return { key, label: formatMonthLabel(key) };
    },
    'keyAsc'
  );

  const propertyBuckets = buildBuckets(
    filteredWorkOrders,
    totalCount,
    (wo) => {
      const prop = propById.get(wo.propertyId);
      const label = prop?.name || wo.address || wo.occupancyName || 'Okänd fastighet';
      const sublabel = prop?.address || wo.buildingNo || undefined;
      return { key: wo.propertyId || `unknown:${label}`, label, sublabel };
    },
    'count'
  );

  const categoryBuckets = buildBuckets(
    filteredWorkOrders,
    totalCount,
    (wo) => {
      const eff = analysesById[wo.id]?.effectiveCategory || MISSING_CATEGORY_LABEL;
      return { key: eff, label: eff };
    },
    'count'
  );

  const groupBuckets = buildBuckets(
    filteredWorkOrders,
    totalCount,
    (wo) => {
      const info = getAssignee(wo);
      return { key: info.groupName, label: info.groupName };
    },
    'count'
  );

  const userBuckets = buildBuckets(
    filteredWorkOrders,
    totalCount,
    (wo) => {
      const info = getAssignee(wo);
      return {
        key: `${info.userName}::${info.groupName}`,
        label: info.userName,
        sublabel: info.groupName !== info.userName ? info.groupName : undefined,
      };
    },
    'count'
  );

  // Recurring Hotspots: Property x Effective Category
  const hotspotMap = new Map<
    string,
    { propertyId: string; propertyName: string; category: string; items: WorkOrder[] }
  >();
  for (const wo of filteredWorkOrders) {
    const prop = propById.get(wo.propertyId);
    const propertyName = prop?.name || wo.address || wo.occupancyName || 'Okänd fastighet';
    const category = analysesById[wo.id]?.effectiveCategory || MISSING_CATEGORY_LABEL;
    const key = `${wo.propertyId || propertyName}::${category}`;
    const existing = hotspotMap.get(key);
    if (existing) {
      existing.items.push(wo);
    } else {
      hotspotMap.set(key, {
        propertyId: wo.propertyId,
        propertyName,
        category,
        items: [wo],
      });
    }
  }

  const hotspots: RecurringHotspot[] = Array.from(hotspotMap.entries())
    .map(([key, h]) => ({
      key,
      propertyId: h.propertyId,
      propertyName: h.propertyName,
      category: h.category,
      totalCount: h.items.length,
      openCount: h.items.filter((w) => !isClosedWorkOrder(w)).length,
      resolution: computeResolutionStats(h.items),
      workOrderIds: h.items.map((w) => w.id),
    }))
    .filter((h) => h.totalCount >= 2 || filteredWorkOrders.length <= 10)
    .sort((a, b) => b.totalCount - a.totalCount || b.openCount - a.openCount)
    .slice(0, 10);

  const topWords = extractTopFreeTextWords(filteredWorkOrders, analysesById, rules, 24);

  return {
    filteredWorkOrders,
    analysesById,
    totalCount,
    openCount,
    closedCount,
    resolution,
    missingCategoryCount,
    genericOtherCount,
    mismatchCount,
    suggestionCount,
    categorizedPct,
    buckets: {
      month: monthBuckets,
      property: propertyBuckets,
      category: categoryBuckets,
      group: groupBuckets,
      user: userBuckets,
    },
    hotspots,
    topWords,
  };
}
