import { buildProjectChecklist, buildRelocationChecklist } from './projectModule.ts';
import {
  AppNotification,
  BoundaryParty,
  BoundaryRule,
  CostResponsibility,
  CustomerTrackPortalData,
  EquipmentType,
  FacilityType,
  NewsItem,
  Project,
  Property,
  PurchaseCategory,
  PurchaseItem,
  Supplier,
  TodoItem,
  WorkOrder,
  WorkOrderLogEntry,
  Installation,
  ContractRecord,
  KeyRecord,
  KeyLifecycleStatus,
} from '../types/index.ts';
import { defaultSeedSpareParts } from './cmmsPro.ts';
import { demoSeedComponents } from './componentPlan.ts';
import { customerStatusLabel } from './workOrderFlow.ts';
import {
  FASTIGHET_SEED_BOUNDARIES,
  FASTIGHET_SEED_BUDGETS,
  FASTIGHET_SEED_INSTALLATIONS,
  FASTIGHET_SEED_OCCUPANCIES,
  FASTIGHET_SEED_PROPERTIES,
  FASTIGHET_SEED_PURCHASES,
  FASTIGHET_SEED_SUPPLIERS,
} from './fastighetSeedData.ts';

export const INVEST_LIMIT_SEK = 25000;
export const DEFAULT_KSTL = '';

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function formatDistanceSv(meters: number): string {
  if (meters >= 1000) {
    return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
  }
  return `${Math.round(meters)} m`;
}

export function rankNearestProperties(
  lat: number,
  lng: number,
  properties: Property[],
  maxCount = 5
): Array<{ property: Property; distanceMeters: number; distanceLabel: string }> {
  return properties
    .filter((p): p is Property & { lat: number; lng: number } => p.lat !== undefined && p.lng !== undefined)
    .map((p) => {
      const distanceMeters = haversineMeters(lat, lng, p.lat, p.lng);
      return {
        property: p,
        distanceMeters,
        distanceLabel: formatDistanceSv(distanceMeters),
      };
    })
    .sort((a, b) => a.distanceMeters - b.distanceMeters)
    .slice(0, maxCount);
}

export const ORG_CONFIG = {
  name: 'Fastighetssystem',
  shortName: 'Fastighetssystem',
  kstl: '',
  invoiceUrl: '',
  invoiceAddressLines: [] as string[],
};

export function resolveOrgShortName(config?: Pick<import('../types/index.ts').ModuleConfig, 'orgShortName' | 'orgName'>): string {
  return (config?.orgShortName || config?.orgName || ORG_CONFIG.shortName).trim() || 'Verksamhet';
}

export function resolveOrgDisplayName(config?: Pick<import('../types/index.ts').ModuleConfig, 'orgName' | 'orgShortName'>): string {
  return (config?.orgName || config?.orgShortName || 'Fastighetssystem').trim() || 'Fastighetssystem';
}

export const FAULT_CATEGORIES = [
  'Lås & passage',
  'Passage och larm',
  'Hiss',
  'Larm',
  'Brandskydd (SBA)',
  'El & belysning',
  'Värme & Kyla',
  'Ventilation (OVK)',
  'VVS',
  'Byggnad & ytskikt',
  'IT & Datorer',
  'Nätverk & Fiber',
  'Kameror & AV',
  'Vitvaror & Kök',
  'Möbler & Inventarier',
  'Besiktning & Avflyttning',
  'Skadedjur',
  'Utemiljö & Städ',
  'Övrigt',
] as const;

export const RESP_AREAS = [
  'IT & Datorer',
  'Nätverk & Fiber',
  'Kameror & AV',
  'Inventarier & Möbler',
  'El och belysning',
  'VVS',
  'Ventilation (OVK)',
  'Byggnad och ytskikt',
  'Vitvaror',
  'Städ',
  'Utemiljö och snö',
  'Passage och larm',
  'Hiss',
  'Lås och nycklar',
  'Passage',
  'Larm',
  'Brand',
] as const;

export const RESP_PARTIES: BoundaryParty[] = [
  'Fastighetsägaren',
  'Verksamheten',
  'KT sköter',
  'Gemensamt',
  'Oklart',
];

export const SBA_OPTIONS = [
  'Fastighetsägaren',
  'Verksamheten',
  'KT sköter',
  'Gemensamt',
  'Oklart (?)',
] as const;

export const PLAN_CATEGORIES = [
  'IT & Infrastruktur',
  'Inventering & Översyn',
  'Ventilation & OVK',
  'Fastighetsunderhåll',
  'Hyresavtal & Översyn',
  'Arbetsmiljö & Drift',
  'Säkerhet & SBA',
] as const;

export const CHECKLISTS: Record<string, string[]> = {
  'IT & Nätverk': [
    'Kontrollera strömförsörjning och patchkablage',
    'Verifiera länkstatus på switch eller fiberkonverter',
    'Testa uppkoppling på arbetsplatsen',
    'Uppdatera inventarieregistret vid utbyte',
  ],
  Fastighetsunderhåll: [
    'Bedöm skada och kostnadsansvar enligt gränsdragning',
    'Kontakta fastighetsägare eller ramavtalsleverantör',
    'Dokumentera åtgärd och kontrollera funktion på plats',
  ],
  'Planerad inventering': [
    'Stäm av datorer, skärmar och AV-utrustning på plats',
    'Kontrollera nätverksuttag, switchar och kablage',
    'Notera vitvaror, möbler och eventuell säkerhetsutrustning',
    'Uppdatera status och serienummer i lokalkortet',
  ],
  'Passage och larm': [
    'Strömförsörjning kontrollerad',
    'Sensorer och tryckknapp kontrollerade',
    'Öppning och stängning testad',
    'Felanmält till fastighetsägaren om det är deras ansvar',
  ],
};

export function checklistForTitle(title: string, faultCategory: string): string[] {
  if (/inventer/i.test(title)) return CHECKLISTS['Planerad inventering'];
  if (/nätverk|fiber|switch|dator|wi-?fi|kamera/i.test(title) || ['IT & Datorer', 'Nätverk & Fiber', 'Kameror & AV'].includes(faultCategory)) {
    return CHECKLISTS['IT & Nätverk'];
  }
  if (/dörrautomatik/i.test(title)) return CHECKLISTS['Passage och larm'];
  if (['VVS', 'Ventilation (OVK)', 'El & belysning', 'Byggnad & ytskikt'].includes(faultCategory)) {
    return CHECKLISTS.Fastighetsunderhåll;
  }
  return [];
}

export function suggestCostResponsibility(faultCategory: string): CostResponsibility {
  if (
    [
      'VVS',
      'Ventilation (OVK)',
      'Värme & Kyla',
      'Passage och larm',
      'Hiss',
      'Hiss & dörrautomatik',
      'El & belysning',
      'Byggnad & ytskikt',
    ].includes(faultCategory)
  ) {
    return 'landlord';
  }
  return 'fastighet';
}

export function classifyPurchase(opts: {
  source: 'manual' | 'project' | 'workorder';
  isNew: boolean;
  singleInvoice: boolean;
  amountSek: number;
  categoryManual?: PurchaseCategory | '';
}): PurchaseCategory {
  if (opts.categoryManual === 'drift' || opts.categoryManual === 'invest') {
    return opts.categoryManual;
  }
  if (opts.source === 'project') return 'invest';
  if (opts.isNew && opts.singleInvoice && opts.amountSek > INVEST_LIMIT_SEK) return 'invest';
  return 'drift';
}

export function purchaseCategoryReason(opts: {
  source: 'manual' | 'project' | 'workorder';
  isNew: boolean;
  singleInvoice: boolean;
  amountSek: number;
  category: PurchaseCategory;
  categoryManual?: boolean;
}): string {
  if (opts.categoryManual) return 'Ändrat manuellt från automatisk regel.';
  if (opts.source === 'project') return 'Projektkostnad klassas alltid som investering.';
  if (opts.isNew && opts.singleInvoice && opts.amountSek > INVEST_LIMIT_SEK) {
    return `Nyinköp över ${INVEST_LIMIT_SEK.toLocaleString('sv-SE')} kr på en faktura klassas som investering.`;
  }
  if (opts.isNew && opts.amountSek <= INVEST_LIMIT_SEK) {
    return `Under investeringsgränsen (${INVEST_LIMIT_SEK.toLocaleString('sv-SE')} kr) → driftkostnad.`;
  }
  return 'Reparation, service eller löpande underhåll → driftkostnad.';
}

export function actionFromTitle(title: string): string {
  if (!title) return 'åtgärda ärendet';
  const trimmed = title.trim();
  return 'åtgärda ' + trimmed.charAt(0).toLowerCase() + trimmed.slice(1);
}

export function buildOrderEmail(params: {
  supplier?: Supplier;
  property?: Property;
  workOrder: WorkOrder;
  signerName: string;
  includeDescription?: boolean;
  includeLatestLog?: boolean;
}): { subject: string; body: string } {
  const {
    supplier,
    property,
    workOrder,
    signerName,
    includeDescription = true,
    includeLatestLog = false,
  } = params;
  const firstName = (supplier?.contactName || '').trim().split(/\s+/)[0] || 'kollega';
  const verksamhet = property?.name || 'Vårdboendet';
  const action = actionFromTitle(workOrder.title).replace(/[.\s]+$/, '');

  const subject = `Beställning: ${action.charAt(0).toUpperCase() + action.slice(1)} – ${verksamhet} (${workOrder.caseNo})`;

  const detailLines: string[] = [];
  if (includeDescription && workOrder.description?.trim()) {
    detailLines.push(`Felbeskrivning: ${workOrder.description.trim()}`);
  }
  if (includeLatestLog && workOrder.logs.length > 0) {
    const latest = workOrder.logs[0];
    detailLines.push(`Senaste notering (${latest.by}): ${latest.text}`);
  }

  const body = [
    `Hej ${firstName},`,
    '',
    `På ${verksamhet} behöver de hjälp att ${action}.`,
    'Kan ni vara behjälplig med detta?',
    ...(detailLines.length > 0 ? ['', ...detailLines] : []),
    '',
    `Verksamhet: ${verksamhet}`,
    `Rum / Plats: ${workOrder.room || 'Enligt kontakt på plats'}`,
    `Kontakt på plats: ${property?.contactPerson || 'Enhetschef på plats'}`,
    `Telefon: ${property?.contactPhone || '–'}`,
    `Adress: ${property?.address || ''}`,
    ...(ORG_CONFIG.invoiceAddressLines.length > 0
      ? [
          '',
          'Fakturaadress:',
          ...ORG_CONFIG.invoiceAddressLines.map((line) =>
            line.includes('KSTL') ? `Ref: KSTL ${workOrder.kstl || ORG_CONFIG.kstl} / ${workOrder.caseNo}` : line
          ),
        ]
      : workOrder.kstl
      ? ['', `Referens / KSTL: ${workOrder.kstl} / ${workOrder.caseNo}`]
      : []),
    ...(ORG_CONFIG.invoiceUrl ? ['', 'Faktureringslänk:', `Länk: ${ORG_CONFIG.invoiceUrl}`] : []),
    '',
    'Vänligen återkoppla när ärendet påbörjas samt när arbetet är utfört.',
    'Tack på förhand!',
    '------------------------------------------------------------------------------------------',
    '',
    'Med vänliga hälsningar,',
    signerName || 'Lokalsamordnare',
  ].join('\n');

  return { subject, body };
}

export function buildWorkOrderShareText(params: {
  property?: Property;
  workOrder: WorkOrder;
  supplier?: Supplier;
}): string {
  const { property, workOrder, supplier } = params;
  const latestLog = workOrder.logs[0];
  const lines = [
    `${workOrder.title} (${workOrder.caseNo})`,
    `Verksamhet: ${property?.name || 'Okänd lokal'}${workOrder.room ? ` · ${workOrder.room}` : ''}`,
    property?.address ? `Adress: ${property.address}` : '',
    `Status: ${workOrder.status} · Prio ${workOrder.priority} · Ref KSTL ${workOrder.kstl || ORG_CONFIG.kstl}`,
    workOrder.description ? `Fel: ${workOrder.description}` : '',
    latestLog ? `Senast gjort (${latestLog.by}): ${latestLog.text}` : '',
    supplier
      ? `Leverantör: ${supplier.company}${supplier.phone ? ` · ${supplier.phone}` : ''}${supplier.email ? ` (${supplier.email})` : ''}`
      : '',
  ].filter(Boolean);

  return lines.join('\n');
}

export function buildEmlContent(params: {
  toEmail: string;
  toName?: string;
  subject: string;
  body: string;
}): string {
  const toHeader = params.toEmail
    ? params.toName
      ? `"${params.toName.replace(/"/g, '')}" <${params.toEmail}>`
      : params.toEmail
    : '';
  const headers = [
    'X-Unsent: 1',
    toHeader ? `To: ${toHeader}` : '',
    `Subject: ${params.subject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
  ].filter(Boolean);

  const normalizedBody = params.body.replace(/\r?\n/g, '\r\n');
  return `${headers.join('\r\n')}\r\n\r\n${normalizedBody}\r\n`;
}

export const EXEMPEL_CARE_FACILITIES: Array<{
  id: string;
  name: string;
  address: string;
  objectNo: string;
  areaM2: number;
  landlord: string;
  lat: number;
  lng: number;
  pageSlug: string;
}> = [];

export const ACCESS_SYSTEMS: string[] = [
  'Dell / HP Arbetsstation',
  'Cisco / Aruba Nätverksswitch',
  'Fibernod / Router',
  'Axis Kamera / CCTV',
  'Konferensskärm / AV',
  'Kök & Vitvaror',
  'Passagesystem',
  'Larmcentral',
  'Brandskyddssystem',
  'Övrigt system',
];

export const EQUIPMENT_TYPES: EquipmentType[] = [
  'Dator / Arbetsstation',
  'Nätverksswitch / Fiber',
  'Kamera / CCTV',
  'AV / Skärm',
  'Vitvara',
  'Möbel / Inredning',
  'Dörr',
  'Dörrautomatik',
  'Passagecentral',
  'Kortläsare',
  'Porttelefon',
  'Larmcentral',
  'Kodlås',
  'Övrigt',
];

export const PRIMARY_FACILITY_TYPES: FacilityType[] = [
  'Kontor & Administration',
  'Skola & Förskola',
  'Kultur & Mötesplats',
  'Lager & Drift',
  'Handel & Service',
  'Bostäder',
  'Vård & Omsorg',
  'Annan lokal',
];

export const FASTIGHET_FACILITY_TYPES: Record<
  string,
  { label: string; short: string; color: string }
> = {
  'Kontor & Administration': { label: 'Kontor & Administration', short: 'Kontor', color: '#475569' },
  'Skola & Förskola': { label: 'Skola & Förskola', short: 'Skola', color: '#0284c7' },
  'Kultur & Mötesplats': { label: 'Kultur & Mötesplats', short: 'Kultur', color: '#d97706' },
  'Lager & Drift': { label: 'Lager & Drift', short: 'Drift', color: '#0d9488' },
  'Handel & Service': { label: 'Handel & Service', short: 'Service', color: '#0369a1' },
  Bostäder: { label: 'Bostäder', short: 'Bostad', color: '#059669' },
  'Vård & Omsorg': { label: 'Vård & Omsorg', short: 'Vård', color: '#0f766e' },
  'Annan lokal': { label: 'Annan lokal', short: 'Lokal', color: '#64748b' },
  // Bakåtkompatibla typer för befintliga databaser
  'Särskilt boende (SÄBO)': { label: 'Vård & Omsorg (SÄBO)', short: 'Vård', color: '#0f766e' },
  Hemtjänst: { label: 'Vård & Service', short: 'Service', color: '#0284c7' },
  Mötesplats: { label: 'Kultur & Mötesplats', short: 'Kultur', color: '#d97706' },
  Hemvårdshubb: { label: 'Drift & Service', short: 'Drift', color: '#0d9488' },
  Dagverksamhet: { label: 'Aktivitet & Dagverksamhet', short: 'Verks.', color: '#059669' },
  'LSS-boende': { label: 'Bostäder (LSS)', short: 'Bostad', color: '#6d28d9' },
  Vårdcentral: { label: 'Mottagning & Service', short: 'Mottagn.', color: '#0369a1' },
  'Rehabilitering & Korttidsboende': {
    label: 'Rehabilitering & Boende',
    short: 'Rehab',
    color: '#4338ca',
  },
  Hospice: { label: 'Vård & Omsorg', short: 'Vård', color: '#b45309' },
  'Psykiatri & Mottagning': { label: 'Mottagning', short: 'Mottagn.', color: '#be123c' },
  'Administrativ enhet': { label: 'Kontor & Administration', short: 'Kontor', color: '#475569' },
};

export type CustomListKey = 'facilityTypes' | 'units' | 'kitchenTypes' | 'allocationPrinciples';

export const DEFAULT_CUSTOM_LISTS: Record<CustomListKey, string[]> = {
  facilityTypes: [
    ...PRIMARY_FACILITY_TYPES,
    'Verksamhetslokal',
    'Mötesplats',
    'Korttidsboende och växelvårdsboende',
  ],
  units: ['ORDBO', 'HoF', 'VÅRDBO'],
  kitchenTypes: ['TKU', 'Tillagningskök', 'Mottagningskök', 'Avdelningskök'],
  allocationPrinciples: ['Nyckelfördelning', 'Ytfördelning', 'Direktfördelning'],
};

const cleanListValues = (arr: unknown, fallback: string[]): string[] => {
  if (!Array.isArray(arr)) return [...fallback];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const s = String(item ?? '').trim();
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
};

export function getResolvedCustomLists(
  moduleConfig?: { customLists?: Partial<Record<CustomListKey, string[]>> }
): Record<CustomListKey, string[]> {
  const cl = moduleConfig?.customLists;
  return {
    facilityTypes: cleanListValues(cl?.facilityTypes, DEFAULT_CUSTOM_LISTS.facilityTypes),
    units: cleanListValues(cl?.units, DEFAULT_CUSTOM_LISTS.units),
    kitchenTypes: cleanListValues(cl?.kitchenTypes, DEFAULT_CUSTOM_LISTS.kitchenTypes),
    allocationPrinciples: cleanListValues(
      cl?.allocationPrinciples,
      DEFAULT_CUSTOM_LISTS.allocationPrinciples
    ),
  };
}

export const OCC_SUFFIX = /[\s,–-]*vård\s*-?\s*och\s*-?\s*omsorgsboende(t|n)?\s*$/i;
export const OCC_SUFFIX_TYPE = 'Verksamhet';

export function cleanOccName(s: unknown): string {
  const t = String(s ?? '').trim();
  const c = t.replace(OCC_SUFFIX, '').trim();
  return c || t;
}

export function hasOccSuffix(s: unknown): boolean {
  return cleanOccName(s) !== String(s ?? '').trim();
}

const PROPERTY_ACTIVITY_NOISE_PATTERNS: RegExp[] = [
  /\s*\(\s*(?:drift|säbo|vårdbo|vårdboende|ordbo|hemtjänst|rehab|hsl|korttid|växelvård|mötesplats|lss|fastighet)\s*\)/gi,
  /\b(?:vård\s*-?\s*och\s*-?\s*omsorgsboende(?:t|n)?|särskilt\s+boende|särskilt|vårdboende|vårdbo|våbo|vård\s+och\s+bo|demensboende|gruppboende|grbo|säbo|ordbo|äbo|hemtjänst|hemvårdslokal|växelvård|korttid(?:sboende)?|mötesplats|resursområde|rehab|hsl|kra|fastighet|lss|svu\/kt|grp\s+och\s+vb|grp|vb|drift|natt|ledning|fördelningar|lokaler)\b/gi,
];

/**
 * Rensar bort verksamhetsbegrepp (t.ex. säbo, vårdbo, ordbo, hemtjänst, mötesplats, drift)
 * från ett fastighetsnamn. Faller tillbaka på adressen om inget fastighetsnamn återstår.
 */
export function cleanPropertyName(s: unknown, fallbackAddress?: string): string {
  const raw = cleanOccName(s);
  if (!raw) return String(fallbackAddress || '').trim();
  let out = raw;
  for (const re of PROPERTY_ACTIVITY_NOISE_PATTERNS) {
    out = out.replace(re, ' ');
  }
  out = out
    .replace(/\s*[,–-]+\s*(?=[/–,-]|$)/g, ' ')
    .replace(/^[\s,–/-]+|[\s,–/-]+$/g, '')
    .replace(/\s*\/\s*\/\s*/g, ' / ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const isOnlySymbolsOrDigits = !out || /^[\d\s.,/–-]+$/.test(out);
  if (isOnlySymbolsOrDigits) {
    return String(fallbackAddress || raw).replace(/\s{2,}/g, ' ').trim();
  }
  return out;
}

export function normalizeAddress(a: unknown): string {
  return String(a || '')
    .toLowerCase()
    .replace(/,.*$/, '')
    .replace(/\s+/g, ' ')
    .replace(/(\d+)\s*[a-zåäö]?\b(\s*[-–]\s*\d*\s*[a-zåäö]?\b)*/g, '$1')
    .replace(/([a-zåäö])v(?![a-zåäö])\.?/, '$1vägen')
    .replace(/([a-zåäö])g(?![a-zåäö])\.?/, '$1gatan')
    .trim();
}

export function houseLetter(a: unknown): string {
  const m = String(a || '')
    .toLowerCase()
    .replace(/,.*$/, '')
    .match(/\d+\s*([a-zåäö])(?![a-zåäö])(?!\s*[-–])/);
  return m ? m[1] : '';
}

export function sameHouseLetter(a: unknown, b: unknown): boolean {
  const x = houseLetter(a);
  const y = houseLetter(b);
  return !x || !y || x === y;
}

export function mapFacilityType(text: unknown): FacilityType {
  const t = String(text || '').toLowerCase();
  if (/kontor|admin/.test(t)) return 'Kontor & Administration';
  if (/skola|förskola|utbildning/.test(t)) return 'Skola & Förskola';
  if (/kultur|bibliotek|mötesplats|träffpunkt|café|cafe/.test(t)) return 'Kultur & Mötesplats';
  if (/lager|drift|verkstad|förråd/.test(t)) return 'Lager & Drift';
  if (/handel|butik|service|mottagning/.test(t)) return 'Handel & Service';
  if (/bostad|boende|lägenhet/.test(t)) return 'Bostäder';
  if (/vård|omsorg|säbo|hemtjänst|lss|rehab/.test(t)) return 'Vård & Omsorg';
  return 'Kontor & Administration';
}

export function approxPosition(address: unknown, seed = 0): { lat: number; lng: number } {
  const a = normalizeAddress(address);
  let h = seed;
  for (const c of a) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const j = (k: number) => (((h >>> k) & 1023) / 1023) - 0.5;
  return { lat: 58.985 + j(0) * 0.04, lng: 17.005 + j(10) * 0.06 };
}

export function installStatus(text: unknown): 'Planerad' | 'Pågående installation' | 'Aktiv' | 'Utbytt' | 'Avvecklad' {
  const t = String(text || '').toLowerCase().trim();
  if (/pågå|install/.test(t)) return 'Pågående installation';
  if (/planer|beställ/.test(t)) return 'Planerad';
  if (/utbytt|ersatt/.test(t)) return 'Utbytt';
  if (/avveckl|borttag/.test(t)) return 'Avvecklad';
  return 'Aktiv';
}

export const DOC_KIND_RENAMED: Record<string, import('../types/index.ts').PropertyDocKind> = {
  Avtal: 'Hyresavtal',
  Gränsdragning: 'Gränsdragningslista',
  Besiktning: 'Besiktningsprotokoll',
};

export const PROP_DOC_KINDS = [
  'Hyresavtal',
  'Hyresunderlag',
  'Gränsdragningslista',
  'Ritning',
  'Driftinstruktion',
  'Besiktningsprotokoll',
  'Funktionsprogram',
  'Serviceavtal',
  'Garanti',
  'Övrigt',
] as const;

export const PROP_DOC_LEVELS = ['Förvaltning', 'Lokal', 'Rum', 'Dörr'] as const;

export const CORE_MODULE_LIST: Array<{ key: 'dashboard' | 'properties' | 'settings'; label: string; description: string }> = [
  { key: 'properties', label: 'Fastigheter', description: 'Sökbar fastighetsdatabas med verksamheter, hyresavtal, dokument och historik' },
  { key: 'dashboard', label: 'Översikt', description: 'Startsida med nyheter och snabbvy (visas automatiskt när tillägg aktiveras)' },
  { key: 'settings', label: 'Inställningar', description: 'Organisation, ort, tilläggsmoduler, utseende och import/export' },
];

export const OPTIONAL_MODULE_LIST: Array<{
  key:
    | 'workorders'
    | 'components'
    | 'passage'
    | 'inspection'
    | 'fireSafety'
    | 'projects'
    | 'map'
    | 'economy'
    | 'annual'
    | 'lbp'
    | 'm365'
    | 'importExport'
    | 'reuse'
    | 'compare'
    | 'privacyScrub'
    | 'guidedFault'
    | 'jsonGraph'
    | 'drawings'
    | 'guides'
    | 'presentation';
  label: string;
  description: string;
}> = [
  { key: 'workorders', label: 'Ärenden', description: 'Felanmälan, checklistor, QR-kundportal och leverantörsbeställning' },
  { key: 'components', label: 'Komponenter & underhållsplan', description: 'Komponentregister med installationsår, livslängd, skick och schablonkostnad som genererar en 10-årig underhållsprognos per fastighet' },
  { key: 'passage', label: 'Inventarier & Nycklar', description: 'Inventarieregister, nycklar, utlåning och reservdelslager' },
  { key: 'inspection', label: 'Kontroller & Besiktning', description: 'OVK, hissbesiktning, kontroller och besiktningsprotokoll' },
  { key: 'fireSafety', label: 'Brandskydd (SBA)', description: 'Systematiskt brandskyddsarbete och SBA-ronder' },
  { key: 'projects', label: 'Projekt & Tidslinje', description: 'Projektportfölj, Kanban, mötesprotokoll, ritningar och Gantt' },
  { key: 'drawings', label: 'Ritningar', description: 'Samlad ritningsöversikt över alla objekt med direkt förhandsgranskning' },
  { key: 'presentation', label: 'Presentation', description: 'Visa systemet steg för steg med fiktiva uppgifter' },
  { key: 'guides', label: 'Lathundar', description: 'Samlade lathundar, rutiner, snabbreferenser och mallar för alla yrkesgrupper' },
  { key: 'map', label: 'Fastighetskarta', description: 'Interaktiv karta med lokaler, status och närhetsfilter' },
  { key: 'economy', label: 'Ekonomi', description: 'Beställningslista, 25 000 kr-regel, årsbudget och leverantörer' },
  { key: 'annual', label: 'Årshjul', description: 'Planerade kontroller per månad med direkt ärendekonvertering' },
  { key: 'lbp', label: 'Lokalbehovsplan', description: 'Nyckeltal, samnyttjande, kostnadsprognos 2023–2037 och lokalbestånd' },
  { key: 'reuse', label: 'Återbruk', description: 'Internt återbruk av möbler, vitvaror och utrustning mellan lokaler' },
  { key: 'compare', label: 'Jämför boenden', description: 'Intern sida-vid-sida-jämförelse av yta, lägenheter, KSTL och verksamheter' },
  { key: 'privacyScrub', label: 'Texttvätt (GDPR)', description: 'RAM-baserad anonymisering av personnummer, namn, mejl och telefon' },
  { key: 'guidedFault', label: 'Guidad felanmälan', description: 'Stegvis felanmälan, beställning och fråga med kvitto' },
  { key: 'jsonGraph', label: 'JSON-verktyg', description: 'Databastabeller för administratörer samt träd och graf för JSON-filer' },
  { key: 'm365', label: 'Microsoft 365', description: 'Teams-aviseringar, Outlook-synk och Graph-anropslogg' },
  { key: 'importExport', label: 'Import & Export', description: 'Excel-import, fältkoll och säkerhetskopia' },
];

/**
 * Alla tillägg är avstängda som standard så att appen startar rent i endast Fastigheter.
 * Administratören kan aktivera önskade tillägg stegvis under Inställningar → Moduler.
 */
export const ALWAYS_ON_MODULES = new Set<string>([]);

export const DEFAULT_OFF_OPTIONAL_MODULES = new Set<string>([
  'workorders',
  'passage',
  'inspection',
  'fireSafety',
  'projects',
  'map',
  'economy',
  'annual',
  'm365',
  'importExport',
]);

/**
 * Returnerar true när minst en övergripande verksamhetsmodul (utöver Fastigheter) är aktiverad.
 * När den är false startar appen direkt i Fastigheter utan Översikt eller andra sidomenyer.
 */
export function hasActiveAddonModules(config?: { modules?: Partial<Record<string, boolean>> }): boolean {
  const mods = config?.modules;
  if (!mods) return false;
  return (
    mods.workorders === true ||
    mods.projects === true ||
    mods.economy === true ||
    mods.annual === true ||
    mods.lbp === true
  );
}

/** Endast planerad ledighet i planeringssyfte. Sjukdom/VAB får aldrig registreras (GDPR Art. 9). */
export const ABSENCE_TYPES: Array<{
  type: 'Semester' | 'Tjänstledig' | 'Längre frånvaro';
  label: string;
  color: string;
}> = [
  { type: 'Semester', label: 'Semester', color: 'bg-sky-100 text-sky-900 border-sky-200' },
  { type: 'Tjänstledig', label: 'Tjänstledig', color: 'bg-slate-100 text-slate-900 border-slate-200' },
  { type: 'Längre frånvaro', label: 'Längre frånvaro', color: 'bg-teal-100 text-teal-900 border-teal-200' },
];

export const FORBIDDEN_ABSENCE_REASON_RE =
  /\b(sjuk|sjukdom|sjukfrånvaro|sjukskriv\w*|vab|vård av barn|läkar\w*|diagnos\w*|medicin\w*|rehab\w*)\b/i;

export function sanitizePlannedAbsenceType(
  raw?: unknown
): 'Semester' | 'Tjänstledig' | 'Längre frånvaro' | null {
  const val = String(raw ?? 'Semester').trim();
  if (!val || val === 'Semester') return 'Semester';
  if (val === 'Tjänstledig') return 'Tjänstledig';
  if (val === 'Längre frånvaro' || val === 'Föräldraledig' || val === 'Ledighet') return 'Längre frånvaro';
  if (FORBIDDEN_ABSENCE_REASON_RE.test(val)) return null;
  return null;
}

/** Raderar automatiskt avslutade ledigheter efter återkomst så ingen historik för efterkontroll lagras. */
export function pruneReturnedAbsences<T extends { to?: string; type?: unknown }>(
  items: T[],
  todayIso: string = new Date().toISOString().slice(0, 10)
): T[] {
  return (items || []).filter((item) => {
    if (!item || typeof item !== 'object') return false;
    if (sanitizePlannedAbsenceType(item.type) === null) return false;
    const toDate = String(item.to || '').slice(0, 10);
    if (!toDate) return false;
    return toDate >= todayIso;
  });
}

export const COORD_FOCUS: Array<[string, string]> = [
  ['it', 'IT, fiber & nätverk'],
  ['lokaler', 'Lokalsamordning & avtal'],
  ['projekt', 'Ombyggnad & projekt'],
  ['drift', 'Daglig drift & felanmälan'],
  ['ekonomi', 'Ekonomi & inköp'],
  ['inventarier', 'Inventarier & teknik'],
];

export const SLA_DAYS: Record<1 | 2 | 3, number> = {
  1: 2,
  2: 7,
  3: 14,
};

export function addDaysIso(isoDate: string, days: number): string {
  const base = isoDate ? new Date(`${isoDate.slice(0, 10)}T12:00:00Z`) : new Date();
  if (Number.isNaN(base.getTime())) return isoDate;
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

export function woDueDate(w: Pick<WorkOrder, 'dueDate' | 'createdAt' | 'priority'>): string {
  if (w.dueDate) return w.dueDate.slice(0, 10);
  return addDaysIso(w.createdAt || new Date().toISOString().slice(0, 10), SLA_DAYS[w.priority] || 7);
}

export function affectedWorkorders(
  workorders: WorkOrder[],
  absence: { user: string; from: string; to: string },
  todayIso: string
): { urgent: WorkOrder[]; canWait: WorkOrder[] } {
  const open = workorders.filter(
    (w) => w.assignedTo === absence.user && w.status !== 'Klart' && w.status !== 'Stängd'
  );
  const long = absence.to > addDaysIso(absence.from, 7);
  const urgent: WorkOrder[] = [];
  const canWait: WorkOrder[] = [];
  for (const w of open) {
    const due = woDueDate(w);
    const isUrgent =
      w.priority === 1 ||
      (w.priority === 2 && due <= absence.to) ||
      (long && due <= absence.to && w.priority === 3 && due < todayIso);
    if (isUrgent) urgent.push(w);
    else canWait.push(w);
  }
  const sortFn = (a: WorkOrder, b: WorkOrder) =>
    a.priority - b.priority || woDueDate(a).localeCompare(woDueDate(b));
  return { urgent: urgent.sort(sortFn), canWait: canWait.sort(sortFn) };
}

export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function holidayPresets(year: number): Array<{ label: string; from: string; to: string }> {
  const easter = easterSunday(year);
  return [
    { label: `Påsk ${year}`, from: addDaysIso(easter, -3), to: addDaysIso(easter, 4) },
    { label: `Sommar v.28–31 ${year}`, from: `${year}-07-06`, to: `${year}-07-31` },
    { label: `Jul & nyår ${year}`, from: `${year}-12-23`, to: `${year + 1}-01-03` },
  ];
}

// --- Excel Outcome Parser (shared/outcome.js) ---
const OUTCOME_MONTHS = ['jan', 'feb', 'mars', 'april', 'maj', 'jun', 'juli', 'aug', 'sept', 'okt', 'nov', 'dec'];

const cleanCell = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const dashCell = (v: unknown) => {
  const s = cleanCell(v);
  return s === '-' ? '' : s;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

export function toOutcomeNum(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = cleanCell(v).replace(/\s|\u00a0/g, '').replace(',', '.');
  if (!s || !/^-?\d+(\.\d+)?(e-?\d+)?$/i.test(s)) return null;
  return Number(s);
}

export function periodMonth(label: string): number {
  const m = /-\s*([a-zåäö]+)\.?$/i.exec(cleanCell(label).toLowerCase());
  if (!m) return 0;
  const i = OUTCOME_MONTHS.findIndex((x) => m[1].startsWith(x) || x.startsWith(m[1]));
  return i + 1;
}

const outcomeKindOf = (label: string): 'invest' | 'drift' | 'capital' | '' => {
  const s = cleanCell(label).toLowerCase();
  if (/avskrivning/.test(s)) return 'capital';
  if (/^investering/.test(s)) return 'invest';
  if (/^drift/.test(s)) return 'drift';
  return '';
};

const toOutcomeDate = (v: unknown): string => {
  const s = cleanCell(v);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{8}$/.test(s)) return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    return new Date(Math.round((Number(s) - 25569) * 864e5)).toISOString().slice(0, 10);
  }
  return '';
};

export function parseOutcomeWorkbook(
  sheets: Array<{ name: string; rows: string[][] }>,
  fileName = 'utfall.xlsx'
): { error?: string; data?: import('../types/index.ts').OutcomeData } {
  const find = (re: RegExp) => sheets.filter((s) => re.test(cleanCell(s.name)));
  const sum = find(/^sammanst/i)[0];
  if (!sum) {
    return {
      error: 'Filen saknar fliken Sammanställning. Välj ekonomens fil med utfall för drift och investering.',
    };
  }

  const years: Record<
    number,
    {
      periods: import('../types/index.ts').OutcomePeriod[];
      budget: import('../types/index.ts').OutcomeData['budget'];
    }
  > = {};
  let year = 0;
  let bCol = -1;
  let bYear = 0;
  const ensureY = (n: number) => (years[n] ||= { periods: [], budget: {} });

  for (const r of sum.rows) {
    const a = cleanCell(r[0]);
    if (/^\d{4}$/.test(a) && !cleanCell(r[1])) {
      year = Number(a);
      ensureY(year);
    }
    const kind = outcomeKindOf(cleanCell(r[1]));
    const sek = toOutcomeNum(r[2]);
    if (year && /^jan\b/i.test(a) && kind && sek !== null) {
      ensureY(year).periods.push({
        period: a,
        month: periodMonth(a),
        kind,
        sek: round2(sek),
      });
    }
    for (let c = 3; c < r.length; c++) {
      const head = /^budget\s+(\d{4})/i.exec(cleanCell(r[c]));
      if (head) {
        bCol = c;
        bYear = Number(head[1]);
        ensureY(bYear);
      }
    }
    if (bCol < 0) continue;
    const label = cleanCell(r[bCol]).toLowerCase();
    const val = toOutcomeNum(r[bCol + 1]);
    const b = ensureY(bYear).budget;
    if (val === null || !label) continue;
    if (/^totalt budget för drift/.test(label)) b.driftTotalSek = val;
    else if (/^drift ytterligare/.test(label)) b.driftExtraSek = val;
    else if (/^drift/.test(label)) b.driftSek = val;
    else if (/avskrivning/.test(label)) b.capitalSek = val;
    else if (/^investering/.test(label)) b.investSek = val;
  }

  const list = Object.keys(years)
    .map(Number)
    .filter((y) => years[y].periods.length > 0)
    .sort((a, b) => b - a);
  if (!list.length) {
    return { error: 'Fliken Sammanställning innehåller inga belopp per period.' };
  }

  const parseLedger = (rows: string[][], kind: 'drift' | 'invest'): import('../types/index.ts').OutcomeRow[] => {
    const hi = rows.findIndex(
      (r) => r.some((c) => /^konto$/i.test(cleanCell(c))) && r.some((c) => /^ver\.?\s*nr$/i.test(cleanCell(c)))
    );
    if (hi < 0) return [];
    const head = rows[hi].map((c) => cleanCell(c).toLowerCase());
    const col = (n: string) => head.indexOf(n);
    const c = {
      konto: col('konto'),
      kstl: col('kstl'),
      vht: col('vht'),
      obj: col('obj'),
      proj: col('proj'),
      verNr: head.findIndex((h) => /^ver\.?\s*nr$/.test(h)),
      date: head.findIndex((h) => /^ver\.?\s*datum$/.test(h)),
      just: col('just utfall'),
      utfall: col('utfall'),
      text: col('huvudtext'),
      radtext: col('radtext'),
      link: col('bild'),
    };
    const out: import('../types/index.ts').OutcomeRow[] = [];
    for (const r of rows.slice(hi + 1)) {
      const konto = dashCell(r[c.konto]);
      if (!/^\d{3,6}$/.test(konto)) continue;
      const sek = toOutcomeNum(r[c.just >= 0 ? c.just : c.utfall]);
      if (sek === null) continue;
      const text = cleanCell(r[c.text]);
      const sup = /^(.*?)\s+Slutk\b/.exec(text);
      const link = cleanCell(r[c.link]);
      out.push({
        kind,
        konto,
        kstl: dashCell(r[c.kstl]),
        vht: dashCell(r[c.vht]),
        obj: dashCell(r[c.obj]),
        proj: dashCell(r[c.proj]),
        verNr: dashCell(r[c.verNr]),
        date: toOutcomeDate(r[c.date]),
        sek: round2(sek),
        supplier: sup && !/^(mall|motbo|uppbokning)\b/i.test(sup[1]) ? sup[1].trim() : '',
        text,
        radtext: dashCell(r[c.radtext]),
        link: /^https:\/\//i.test(link) ? link : '',
      });
    }
    return out;
  };

  const parseNames = (rows: string[][]) => {
    const names = { konto: {} as Record<string, string>, vht: {} as Record<string, string>, obj: {} as Record<string, string>, supplier: {} as Record<string, string> };
    const hi = rows.findIndex(
      (r) => r.some((c) => /^objekt$/i.test(cleanCell(c))) && r.some((c) => /^leverantör$/i.test(cleanCell(c)))
    );
    if (hi < 0) return names;
    const head = rows[hi].map((c) => cleanCell(c).toLowerCase());
    const idx = (n: string) => head.indexOf(n);
    const colObj = idx('objekt');
    const colVht = idx('verksamhet');
    const colKonto = idx('konto');
    const colVer = idx('vernro');
    const colSup = idx('leverantör');
    for (const r of rows.slice(hi + 1)) {
      const splitCode = (v: unknown) => {
        const s = cleanCell(v);
        const m = /^(\S+)\s+(.+)$/.exec(s);
        return m ? ([m[1], m[2]] as const) : null;
      };
      const o = colObj >= 0 ? splitCode(r[colObj]) : null;
      if (o) names.obj[o[0]] = o[1];
      const v = colVht >= 0 ? splitCode(r[colVht]) : null;
      if (v) names.vht[v[0]] = v[1];
      const k = colKonto >= 0 ? splitCode(r[colKonto]) : null;
      if (k) names.konto[k[0]] = k[1];
      const ver = colVer >= 0 ? dashCell(r[colVer]) : '';
      const sup = colSup >= 0 ? cleanCell(r[colSup]) : '';
      if (ver && sup && sup !== '-') names.supplier[ver] = sup;
    }
    return names;
  };

  const primaryYear = list[0];
  const Y = years[primaryYear];
  const latest = (re: RegExp) =>
    find(re)
      .map((s) => ({ s, m: periodMonth(s.name) }))
      .filter((x) => x.m > 0)
      .sort((a, b) => b.m - a.m)[0];

  const d = latest(/^drift\s+jan-/i);
  const inv = latest(/^investering(ar)?\s+jan-/i);
  const names = parseNames(find(/^drift med verksamhet/i)[0]?.rows || []);
  const rows = [
    ...(d ? parseLedger(d.s.rows, 'drift') : []),
    ...(inv ? parseLedger(inv.s.rows, 'invest') : []),
  ];
  for (const r of rows) {
    if (names.supplier[r.verNr]) r.supplier = names.supplier[r.verNr];
  }
  const month = Math.max(0, ...Y.periods.map((p) => p.month));

  return {
    data: {
      year: primaryYear,
      period: Y.periods.find((p) => p.month === month)?.period || '',
      month,
      importedAt: new Date().toISOString().slice(0, 10),
      importedBy: 'Lokalsamordnare',
      fileName,
      budget: Y.budget,
      periods: Y.periods,
      previous: list.slice(1).map((y) => ({ year: y, periods: years[y].periods })),
      names: { konto: names.konto, vht: names.vht, obj: names.obj },
      detail: { drift: d ? cleanCell(d.s.name) : '', invest: inv ? cleanCell(inv.s.name) : '' },
      rows,
    },
  };
}

export function outcomeSummary(o: import('../types/index.ts').OutcomeData | null | undefined) {
  if (!o) return null;
  const b = o.budget || {};
  const budget = {
    invest: b.investSek || 0,
    drift: b.driftTotalSek ?? (b.driftSek || 0) + (b.driftExtraSek || 0),
    capital: b.capitalSek || 0,
  };
  const at = (kind: 'invest' | 'drift' | 'capital', month: number) =>
    o.periods.find((p) => p.kind === kind && p.month === month)?.sek ?? null;
  const totals = {
    invest: at('invest', o.month) || 0,
    drift: at('drift', o.month) || 0,
    capital: at('capital', o.month) || 0,
  };
  const months = [...new Set(o.periods.map((p) => p.month))].sort((a, b) => a - b);
  const periods = months.map((m) => ({
    month: m,
    period: o.periods.find((p) => p.month === m)?.period || '',
    invest: at('invest', m),
    drift: at('drift', m),
    capital: at('capital', m),
  }));
  const rowSum = (kind: 'drift' | 'invest') =>
    round2((o.rows || []).filter((r) => r.kind === kind).reduce((s, r) => s + r.sek, 0));
  const group = (
    keyOf: (r: import('../types/index.ts').OutcomeRow) => string,
    nameOf: (k: string) => string
  ) => {
    const m = new Map<
      string,
      { key: string; name: string; drift: number; invest: number; total: number; rows: number }
    >();
    for (const r of o.rows || []) {
      const k = keyOf(r);
      if (!k) continue;
      const g = m.get(k) || { key: k, name: nameOf(k), drift: 0, invest: 0, total: 0, rows: 0 };
      g[r.kind] = round2(g[r.kind] + r.sek);
      g.total = round2(g.total + r.sek);
      g.rows++;
      m.set(k, g);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  };
    return {
    year: o.year,
    source: o.source === 'manual' ? ('manual' as const) : ('excel' as const),
    period: o.period,
    month: o.month,
    importedAt: o.importedAt || '',
    importedBy: o.importedBy || '',
    fileName: o.fileName || '',
    detail: o.detail || { drift: '', invest: '' },
    budget,
    totals,
    left: {
      invest: round2(budget.invest - totals.invest),
      drift: round2(budget.drift - totals.drift),
      capital: round2(budget.capital - totals.capital),
    },
    periods,
    check: {
      drift: { rows: rowSum('drift'), summary: at('drift', periodMonth(o.detail?.drift || '')) },
      invest: { rows: rowSum('invest'), summary: at('invest', periodMonth(o.detail?.invest || '')) },
    },
    byObject: group((r) => r.obj, (k) => o.names?.obj?.[k] || ''),
    bySupplier: group((r) => r.supplier, () => ''),
    previous: o.previous || [],
  };
}

function csvCells(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') {
        q = false;
      } else {
        cur += c;
      }
    } else if (c === '"') {
      q = true;
    } else if (c === sep) {
      out.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out.map(cleanCell);
}

export function parseOutcomeCsv(text: string): {
  error?: string;
  skipped?: number;
  rows?: Array<{
    kind: 'drift' | 'invest';
    date: string;
    sek: number;
    supplier: string;
    text: string;
    konto: string;
    obj: string;
  }>;
} {
  const lines = String(text || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (lines.length < 2) {
    return { error: 'Filen har inga rader. Första raden ska vara rubriker: Datum, Slag, Belopp.' };
  }
  const sep = [';', '\t', ','].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const head = csvCells(lines[0], sep).map((h) => h.toLowerCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const c = {
    date: col(/^(datum|ver\.?\s*datum)$/),
    kind: col(/^slag$/),
    sek: col(/^(belopp|utfall|just utfall)(\s*\(kr\))?$/),
    supplier: col(/^leverantör$/),
    text: col(/^(text|huvudtext|vad)$/),
    konto: col(/^konto$/),
    obj: col(/^(objekt|obj)$/),
  };
  if (c.date < 0 || c.sek < 0) {
    return {
      error:
        'Filen saknar rubrikerna Datum och Belopp. Första raden ska vara rubriker: Datum; Slag; Belopp; Leverantör; Text; Konto; Objekt.',
    };
  }
  const rows: Array<{
    kind: 'drift' | 'invest';
    date: string;
    sek: number;
    supplier: string;
    text: string;
    konto: string;
    obj: string;
  }> = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    const r = csvCells(line, sep);
    const date = toOutcomeDate(r[c.date]);
    const sek = toOutcomeNum(r[c.sek]);
    if (!date || sek === null) {
      skipped++;
      continue;
    }
    rows.push({
      kind: /^inv/i.test(c.kind >= 0 ? r[c.kind] : '') ? 'invest' : 'drift',
      date,
      sek: round2(sek),
      supplier: c.supplier >= 0 ? r[c.supplier] : '',
      text: c.text >= 0 ? r[c.text] : '',
      konto: c.konto >= 0 ? dashCell(r[c.konto]) : '',
      obj: c.obj >= 0 ? dashCell(r[c.obj]) : '',
    });
  }
  return rows.length
    ? { rows, skipped }
    : { error: 'Ingen rad i filen har både datum (ÅÅÅÅ-MM-DD) och belopp.' };
}

export function rebuildManualOutcome(o: import('../types/index.ts').OutcomeData): import('../types/index.ts').OutcomeData {
  const mOf = (r: import('../types/index.ts').OutcomeRow) => Number(String(r.date).slice(5, 7)) || 0;
  const months = [...new Set((o.rows || []).map(mOf).filter(Boolean))].sort((a, b) => a - b);
  const label = (m: number) => `Jan-${OUTCOME_MONTHS[m - 1]}`;
  o.periods = months.flatMap((m) =>
    (['invest', 'drift'] as const).map((kind) => ({
      period: label(m),
      month: m,
      kind,
      sek: round2(
        (o.rows || [])
          .filter((r) => r.kind === kind && mOf(r) <= m)
          .reduce((s, r) => s + r.sek, 0)
      ),
    }))
  );
  o.month = months[months.length - 1] || 1;
  o.period = label(o.month);
  o.detail = {
    drift: `Drift ${label(o.month).toLowerCase()}`,
    invest: `Investering ${label(o.month).toLowerCase()}`,
  };
  return o;
}

export const PUBLIC_FRAMEWORK_SUPPLIERS: Supplier[] = [];

export function buildDemoBundle(): import('../types/index.ts').BackupBundle {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const in3Days = addDaysIso(today, 3);
  const in7Days = addDaysIso(today, 7);
  const ago2Days = addDaysIso(today, -2);
  const ago5Days = addDaysIso(today, -5);

  const demoUsers: import('../types/index.ts').AppUser[] = [
    {
      id: 'usr-demo-admin',
      name: 'Admin',
      username: 'admin',
      initials: 'AD',
      title: 'Systemadministratör (Demo)',
      email: 'admin@example.invalid',
      phone: '010-100 10 00',
      role: 'admin',
      dashboard: 'coordinator',
      active: true,
      hasCredential: true,
      createdAt: now,
    },
    {
      id: 'usr-demo-coord',
      name: 'Lokalsamordnare',
      username: 'lokalsamordnare',
      initials: 'LS',
      title: 'Lokalsamordnare',
      email: 'samordnare@example.invalid',
      phone: '010-100 10 02',
      role: 'coordinator',
      dashboard: 'coordinator',
      active: true,
      hasCredential: true,
      createdAt: now,
    },
    {
      id: 'usr-demo-disp',
      name: 'Dispatcher',
      username: 'dispatcher',
      initials: 'DI',
      title: 'Ärendekoordinator / Dispatcher',
      email: 'dispatcher@example.invalid',
      phone: '010-100 10 03',
      role: 'dispatcher',
      dashboard: 'dispatcher',
      active: true,
      hasCredential: true,
      createdAt: now,
    },
    {
      id: 'usr-demo-janitor',
      name: 'Vaktmästare',
      username: 'vaktmastare',
      initials: 'VM',
      title: 'Vaktmästare & Fältdrift',
      email: 'vaktmastare@example.invalid',
      phone: '010-100 10 04',
      role: 'janitor',
      dashboard: 'field',
      active: true,
      hasCredential: true,
      createdAt: now,
    },
    {
      id: 'usr-demo-manager',
      name: 'Chef',
      username: 'chef',
      initials: 'CH',
      title: 'Enhetschef',
      email: 'chef@example.invalid',
      phone: '010-100 10 05',
      role: 'manager',
      dashboard: 'manager',
      active: true,
      hasCredential: true,
      createdAt: now,
    },
    {
      id: 'usr-demo-care',
      name: 'Vårdpersonal',
      username: 'vardpersonal',
      initials: 'VP',
      title: 'Sjuksköterska / Beställare',
      email: 'vard@example.invalid',
      phone: '010-100 10 06',
      role: 'care_staff',
      dashboard: 'field',
      active: true,
      hasCredential: true,
      createdAt: now,
    },
  ];

  const demoPropsSeed = [
    { id: 'demo-prop-1', name: 'Kontorshus Centrum', objectNo: '1001', address: 'Storgatan 13', areaM2: 4200, facilityType: 'Kontor & Administration' as FacilityType, landlord: 'Fastighetsbolag Centrum AB', lat: 59.0049, lng: 17.0086 },
    { id: 'demo-prop-2', name: 'Kulturhus & Bibliotek Norr', objectNo: '1002', address: 'Norra Esplanaden 41', areaM2: 3450, facilityType: 'Kultur & Mötesplats' as FacilityType, landlord: 'Nordfastigheter AB', lat: 58.9924, lng: 17.0168 },
    { id: 'demo-prop-3', name: 'Servicecenter Väster', objectNo: '1003', address: 'Västra Hamngatan 1', areaM2: 2980, facilityType: 'Handel & Service' as FacilityType, landlord: 'Fastighetsbolag Centrum AB', lat: 58.9819, lng: 16.9195 },
    { id: 'demo-prop-4', name: 'Skola & Fritidshus Söder', objectNo: '1004', address: 'Södra Allén 28', areaM2: 3120, facilityType: 'Skola & Förskola' as FacilityType, landlord: 'Kommunala Lokaler AB', lat: 58.9847, lng: 17.0169 },
    { id: 'demo-prop-5', name: 'Träffpunkt Ekbacken', objectNo: '1005', address: 'Ekbacksvägen 44', areaM2: 4100, facilityType: 'Vård & Omsorg' as FacilityType, landlord: 'Fastighetsbolag Centrum AB', lat: 58.9656, lng: 17.0044 },
    { id: 'demo-prop-6', name: 'Teknisk Driftcentral Öster', objectNo: '1006', address: 'Industrivägen 22', areaM2: 1850, facilityType: 'Lager & Drift' as FacilityType, landlord: 'Fastighetsbolag Centrum AB', lat: 58.9978, lng: 17.0258 },
  ];

  const properties: Property[] = demoPropsSeed.map((item) => ({
    id: item.id,
    name: item.name,
    propertyCode: `LOK-${item.objectNo}`,
    objectNo: item.objectNo,
    address: item.address,
    municipality: '',
    facilityType: item.facilityType,
    totalAreaM2: item.areaM2,
    areaSqm: item.areaM2,
    landlord: item.landlord,
    landlordPhone: '010-200 30 00',
    faultReportEmail: 'felanmalan@fastighet.lokal',
    contractTerm: 'Tillsvidare',
    noticePeriod: '12 månader',
    sbaResponsible: 'Fastighetsägaren',
    sbaContact: 'Teknisk förvaltare',
    sbaLastCheck: ago5Days,
    sbaNextCheck: addDaysIso(today, 120),
    boundaryList: 'Standard gränsdragning 2026',
    kstl: DEFAULT_KSTL,
    contactPerson: 'Verksamhetskontakt',
    contactEmail: 'kontakt@example.invalid',
    contactPhone: '010-200 30 10',
    lat: item.lat,
    lng: item.lng,
    createdAt: now,
    updatedAt: now,
  }));

  const suppliers: Supplier[] = PUBLIC_FRAMEWORK_SUPPLIERS.map((s) => ({ ...s }));

  const installations: import('../types/index.ts').Installation[] = [
    {
      id: 'demo-inst-1',
      propertyId: 'demo-prop-1',
      system: 'Cisco Catalyst 9300 Core Switch',
      kind: 'Nätverk & Fiber',
      status: 'Aktiv',
      supplierId: 'sup-1',
      supplier: 'Atea Sverige AB',
      serviceNo: 'IT-NET-101',
      serviceEnd: '2028-12-31',
      serviceCostYear: 14500,
      ip: '192.0.2.10',
      startDate: '2025-03-10',
      note: 'Huvudswitch i serverrum plan 2 med redundant fiberupplänk.',
    },
    {
      id: 'demo-inst-2',
      propertyId: 'demo-prop-1',
      system: 'Dell OptiPlex Arbetsstationer (24 st)',
      kind: 'IT & Datorer',
      status: 'Aktiv',
      supplierId: 'sup-1',
      supplier: 'Atea Sverige AB',
      warrantyEnd: '2028-06-30',
      startDate: '2025-06-01',
      note: 'Kontorsarbetsplatser med dubbla 27"-skärmar och USB-C-dockning.',
    },
    {
      id: 'demo-inst-3',
      propertyId: 'demo-prop-2',
      system: 'Kat6A & Fiberstamnät Plan 1–3',
      kind: 'Kablage & Infrastruktur',
      status: 'Aktiv',
      supplierId: 'sup-2',
      supplier: 'Assemblin El AB',
      startDate: '2025-09-15',
      note: 'Nydraget datakablage till publika datorer och läsrum.',
    },
    {
      id: 'demo-inst-4',
      propertyId: 'demo-prop-3',
      system: 'Axis P3265 Dome Kamerasystem',
      kind: 'Kameror & CCTV',
      status: 'Aktiv',
      supplierId: 'sup-7',
      supplier: 'Nordisk Säkerhet & Teknik AB',
      serviceNo: 'CAM-302',
      serviceEnd: '2027-12-31',
      serviceCostYear: 9200,
      startDate: '2025-11-01',
      note: '4 st PoE-kameror vid entré, lastzon och parkering.',
    },
    {
      id: 'demo-inst-5',
      propertyId: 'demo-prop-4',
      system: 'Samsung 85" Konferens- & AV-paket',
      kind: 'AV & Telefoni',
      status: 'Pågående installation',
      supplierId: 'sup-1',
      supplier: 'Atea Sverige AB',
      plannedStart: today,
      plannedEnd: in7Days,
      note: 'Montering i stora hörsalen inkl. ljudsystem.',
    },
    {
      id: 'demo-inst-6',
      propertyId: 'demo-prop-5',
      system: 'Miele Storkök & Tvättmaskiner',
      kind: 'Vitvaror & Kök',
      status: 'Aktiv',
      supplierId: 'sup-3',
      supplier: 'Bravida Sverige AB',
      serviceNo: 'VIT-504',
      serviceEnd: '2027-09-30',
      serviceCostYear: 11800,
      startDate: '2024-08-20',
      note: 'Serviceavtal för diskmaskin och torktumlare i avdelningskök.',
    },
    {
      id: 'demo-inst-7',
      propertyId: 'demo-prop-6',
      system: 'RCO M5 Entrépassage',
      kind: 'Passagesystem',
      status: 'Aktiv',
      supplierId: 'sup-7',
      supplier: 'Nordisk Säkerhet & Teknik AB',
      serviceNo: 'SEC-601',
      serviceEnd: '2027-12-31',
      serviceCostYear: 7500,
      startDate: '2025-01-15',
      note: 'Kortläsare vid huvudentré och förråd.',
    },
  ];

  const equipment: import('../types/index.ts').EquipmentItem[] = [
    {
      id: 'demo-eq-1',
      propertyId: 'demo-prop-1',
      type: 'Dator / Arbetsstation',
      name: 'Reception Dator 01 (Dell OptiPlex)',
      location: 'Plan 1, Reception',
      brand: 'Dell',
      serial: 'DL-99421',
      status: 'I drift',
      history: [{ date: ago5Days, text: 'Kontrollerad och uppdaterad.' }],
    },
    {
      id: 'demo-eq-2',
      propertyId: 'demo-prop-1',
      type: 'Nätverksswitch / Fiber',
      name: 'Switch Rack Plan 2 (24-port PoE+)',
      location: 'Korskoppling 2B',
      brand: 'Cisco',
      serial: 'CS-44102',
      status: 'I drift',
      history: [],
    },
    {
      id: 'demo-eq-3',
      propertyId: 'demo-prop-3',
      type: 'Kamera / CCTV',
      name: 'Entrékamera Syd',
      location: 'Yttervägg entré',
      brand: 'Axis',
      serial: 'AX-77310',
      status: 'I drift',
      history: [],
    },
    {
      id: 'demo-eq-4',
      propertyId: 'demo-prop-4',
      type: 'AV / Skärm',
      name: 'Mötesrum Skärm 75"',
      location: 'Rum 204',
      brand: 'Samsung',
      serial: 'SM-22019',
      status: 'I drift',
      history: [],
    },
  ];

  const workorders: WorkOrder[] = [
    {
      id: 'demo-wo-checklista',
      caseNo: 'ÄR-2026-100',
      propertyId: 'demo-prop-1',
      title: 'Lås & Passage: Entrédörren går inte att låsa',
      description:
        'Entrédörren stänger inte ordentligt och går inte att låsa. Första linjen-checklista genomförd av verksamheten (påhittat demoärende).',
      faultCategory: 'Lås & Passage',
      room: 'Entré',
      floor: 'Plan 1',
      priority: 2,
      internallyPrioritized: false,
      type: 'Felanmälan',
      status: 'Ny',
      costResponsibility: 'fastighet',
      kstl: DEFAULT_KSTL,
      assignedTo: 'Ej tilldelad',
      orderedBy: 'Verksamheten',
      dueDate: today,
      costSek: 0,
      checklist: [],
      firstLineChecklist: {
        templateId: 'dorr-passage',
        templateTitle: 'Dörr / passage',
        answers: {
          'stanga-lasa': 'nej',
          'indikerar-oppen': 'ja',
          'vaktmastare-tittat': 'ja',
          hinder: 'nej',
          utrymning: 'nej',
        },
        acuteDanger: false,
        status: 'genomford',
        completedAt: now,
      },
      logs: [
        { id: 'l0', at: now, by: 'Verksamheten', kind: 'system', text: 'Ärende registrerat med första linjen-checklista' },
      ],
      orders: [],
      source: 'kundportal',
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-wo-1',
      caseNo: 'ÄR-2026-101',
      propertyId: 'demo-prop-1',
      title: 'Byte av nätverksswitch på plan 2',
      description: 'Två portar tappar PoE-ström till trådlösa accesspunkter i östra flygeln.',
      faultCategory: 'Nätverk & Fiber',
      room: 'Serverrum 2B',
      floor: 'Plan 2',
      priority: 1,
      type: 'Felanmälan',
      status: 'Pågår',
      costResponsibility: 'fastighet',
      kstl: DEFAULT_KSTL,
      assignedTo: 'Vaktmästare',
      orderedBy: 'Lokalsamordnare',
      supplierId: 'sup-1',
      supplierName: 'Atea Sverige AB',
      dueDate: in3Days,
      costSek: 8900,
      checklist: [
        { id: 'c1', text: 'Kontrollera patchkablage och SFP-modul', done: true },
        { id: 'c2', text: 'Byt ut switch och verifiera anslutning', done: false },
      ],
      logs: [
        { id: 'l1', at: ago2Days, by: 'Dispatcher', kind: 'assign', text: 'Tilldelad till Vaktmästare' },
      ],
      orders: [],
      createdAt: ago5Days,
      updatedAt: ago2Days,
    },
    {
      id: 'demo-wo-2',
      caseNo: 'ÄR-2026-102',
      propertyId: 'demo-prop-2',
      title: 'Ny arbetsstation och skärm till reception',
      description: 'Komplettera receptionsdisk med ny dator, dubbla skärmar och USB-C-docka.',
      faultCategory: 'IT & Datorer',
      room: 'Reception',
      floor: 'Plan 1',
      priority: 2,
      type: 'Anpassning',
      status: 'Pågår',
      costResponsibility: 'fastighet',
      kstl: DEFAULT_KSTL,
      assignedTo: 'Lokalsamordnare',
      orderedBy: 'Chef',
      supplierId: 'sup-1',
      supplierName: 'Atea Sverige AB',
      dueDate: in7Days,
      costSek: 14200,
      checklist: [],
      logs: [
        { id: 'demo-wo-2-start', at: today, by: 'Lokalsamordnare', kind: 'status', text: 'Pågår, leverans och montering samordnas med receptionen.' },
        { id: 'l2', at: ago2Days, by: 'Admin', kind: 'status', text: 'Beställning förberedd mot ramavtal' },
      ],
      orders: [],
      createdAt: ago2Days,
      updatedAt: ago2Days,
    },
    {
      id: 'demo-wo-3',
      caseNo: 'ÄR-2026-103',
      propertyId: 'demo-prop-3',
      title: 'Droppande blandare och läckage i pentry',
      description: 'Vatten droppar under diskbänk i personalpentry. Fastighetsägaren behöver kontaktas.',
      faultCategory: 'VVS',
      room: 'Pentry plan 1',
      floor: 'Plan 1',
      priority: 1,
      type: 'Felanmälan',
      status: 'Ny',
      costResponsibility: 'landlord',
      kstl: DEFAULT_KSTL,
      assignedTo: 'Ej tilldelad',
      orderedBy: 'Verksamheten',
      dueDate: today,
      costSek: 0,
      checklist: [],
      logs: [
        { id: 'l3', at: now, by: 'Dispatcher', kind: 'system', text: 'Ärende registrerat' },
      ],
      orders: [],
      createdAt: ago2Days,
      updatedAt: now,
    },
    {
      id: 'demo-wo-4',
      caseNo: 'ÄR-2026-104',
      propertyId: 'demo-prop-4',
      title: 'Flimrande LED-belysning i hörsalen',
      description: 'Tre armaturer i taket flimrar vid dimring.',
      faultCategory: 'El & belysning',
      room: 'Hörsal A',
      floor: 'Plan 1',
      priority: 3,
      type: 'Felanmälan',
      status: 'Ny',
      costResponsibility: 'landlord',
      kstl: DEFAULT_KSTL,
      assignedTo: 'Ej tilldelad',
      orderedBy: 'Vaktmästare',
      dueDate: in7Days,
      costSek: 0,
      checklist: [],
      logs: [],
      orders: [],
      createdAt: ago2Days,
      updatedAt: ago2Days,
    },
    {
      id: 'demo-wo-5',
      caseNo: 'ÄR-2026-105',
      propertyId: 'demo-prop-5',
      title: 'Justera höj- och sänkbart skrivbord',
      description: 'Kontrollboxen på arbetsplats 4 reagerar inte.',
      faultCategory: 'Möbler & Inventarier',
      room: 'Kontor 108',
      floor: 'Plan 1',
      priority: 3,
      type: 'Felanmälan',
      status: 'Tilldelad',
      costResponsibility: 'fastighet',
      kstl: DEFAULT_KSTL,
      assignedTo: 'Vaktmästare',
      dueDate: in7Days,
      costSek: 1200,
      checklist: [],
      logs: [],
      orders: [],
      createdAt: ago5Days,
      updatedAt: ago2Days,
    },
    {
      id: 'demo-wo-6',
      caseNo: 'ÄR-2026-106',
      propertyId: 'demo-prop-3',
      title: 'Kamera vid lastzon tappar bild nattetid',
      description: 'IR-belysning eller PoE-injektor behöver kontrolleras.',
      faultCategory: 'Kameror & AV',
      room: 'Lastzon',
      floor: 'Markplan',
      priority: 2,
      type: 'Felanmälan',
      status: 'Väntar',
      costResponsibility: 'fastighet',
      kstl: DEFAULT_KSTL,
      assignedTo: 'Lokalsamordnare',
      supplierId: 'sup-7',
      supplierName: 'Nordisk Säkerhet & Teknik AB',
      dueDate: in3Days,
      costSek: 3500,
      checklist: [],
      logs: [],
      orders: [],
      createdAt: ago5Days,
      updatedAt: ago2Days,
    },
  ];

  const projects: import('../types/index.ts').Project[] = [
    {
      id: 'demo-prj-1',
      propertyId: 'demo-prop-1',
      projectNumber: 'PRJ-2026-01',
      name: 'Fiberuppgradering & nytt Wi-Fi 6',
      description: 'Uppgradering av korskopplingar, fiberkablar och nya trådlösa accesspunkter i hela Kontorshus Centrum.',
      projectLeader: 'Lokalsamordnare',
      projectLeaderEmail: 'samordnare@example.invalid',
      projectType: 'Lokalanpassning',
      status: 'Genomförande',
      budgetTotalSek: 420000,
      spentTotalSek: 245000,
      startDate: ago5Days,
      endDate: addDaysIso(today, 45),
      progressPercent: 60,
      milestones: [
        { id: 'ms-1', projectId: 'demo-prj-1', title: 'Fiberdragning klar', targetDate: in3Days, completed: true },
        { id: 'ms-2', projectId: 'demo-prj-1', title: 'Driftsättning accesspunkter', targetDate: addDaysIso(today, 21), completed: false },
      ],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-prj-2',
      propertyId: 'demo-prop-2',
      projectNumber: 'PRJ-2026-02',
      name: 'Nya arbetsplatser & mötesrum',
      description: 'Ombyggnad av 2 våningar med ergonomi, AV-skärmar och akustikskivor.',
      projectLeader: 'Lokalsamordnare',
      projectLeaderEmail: 'samordnare@example.invalid',
      projectType: 'Lokalanpassning',
      status: 'Projektering',
      budgetTotalSek: 680000,
      spentTotalSek: 120000,
      startDate: today,
      endDate: addDaysIso(today, 90),
      progressPercent: 25,
      milestones: [],
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-prj-3',
      propertyId: 'demo-prop-4',
      projectNumber: 'PRJ-2026-03',
      name: 'LED-konvertering & närvarostyrning',
      description: 'Byte till energieffektiv LED-belysning i korridorer och samlingslokaler.',
      projectLeader: 'Chef',
      projectLeaderEmail: 'chef@example.invalid',
      projectType: 'Tekniska installationer',
      status: 'Upphandling',
      budgetTotalSek: 310000,
      spentTotalSek: 0,
      startDate: today,
      endDate: addDaysIso(today, 75),
      progressPercent: 15,
      milestones: [],
      createdAt: now,
      updatedAt: now,
    },
  ];

  projects.push({
    id: 'demo-prj-4',
    propertyId: 'demo-prop-1',
    propertyIds: ['demo-prop-1', 'demo-prop-2', 'demo-prop-3', 'demo-prop-4', 'demo-prop-5', 'demo-prop-6'],
    projectNumber: 'PRJ-2026-04',
    name: 'Byte av dörrautomatik — etapp 1 (demo)',
    description: 'Påhittat exempelprojekt: slitna dörrar och dörrautomatik byts på flera fastigheter. Dörren får aldrig stå öppen.',
    needsAnalysis: 'Dörrar och dörrautomatik går ofta sönder med akuta utryckningar som följd.',
    verksamhetspaverkan: 'Verksamheter pågår dygnet runt; arbete planeras med låst dörr före kvällen och information till verksamheten.',
    supplierBids: [
      { id: 'bid-1', supplierName: 'Exempel Passage AB', amountSek: 540000, priceListRef: 'Prislista 2026 (exempel)', agreementRef: 'Ramavtal exempel', chosen: true },
      { id: 'bid-2', supplierName: 'Demo El & Larm AB', amountSek: 610000, priceListRef: 'Prislista 2026 (exempel)' },
    ],
    acuteVisitSek: 1400,
    acuteHourSek: 750,
    warrantyEndDate: addDaysIso(today, 700),
    serviceAgreementRef: 'Serviceavtal exempel',
    followUp: { supplierNotes: [{ supplierName: 'Exempel Passage AB', problems: 1, warrantyCases: 0, agreementFollowed: true, note: 'Bra relation, snabba återkopplingar (exempel).' }] },
    projectLeader: 'Lokalsamordnare',
    projectLeaderEmail: 'samordnare@example.invalid',
    projectType: 'Passage och larm',
    status: 'Planering',
    budgetTotalSek: 540000,
    spentTotalSek: 0,
    startDate: today,
    endDate: addDaysIso(today, 180),
    progressPercent: 10,
    milestones: [],
    checklists: [buildProjectChecklist()],
    createdAt: now,
    updatedAt: now,
  });

  const flyttChecklist = buildRelocationChecklist('flytt');
  // Demo: behov, beslut, projektering och bygg klara — IT/passage får komma in.
  flyttChecklist.items.forEach((item) => {
    if (['Behovsanalys', 'Beslut/godkännande', 'Projektering', 'Bygg/ombyggnad', 'El'].includes(item.phase || '')) {
      item.done = true;
      item.status = 'klar';
      item.doneBy = 'Lokalsamordnare';
      item.doneAt = now;
    }
    if (item.phase === 'Passage') item.supplierName = 'Exempel Passage AB';
    if (item.phase === 'Larm') item.supplierName = 'Demo El & Larm AB';
    if (item.phase === 'IT/nätverk') item.supplierName = 'Exempel IT AB';
  });
  projects.push({
    id: 'demo-prj-5',
    propertyId: 'demo-prop-2',
    projectNumber: 'PRJ-2026-05',
    name: 'Flytt av verksamhet till nya lokaler (demo)',
    description: 'Påhittat exempel: verksamhet flyttar, många roller och leverantörer. IT och passage först när bygget är klart. Sena ändringar syns i ändringsloggen.',
    needsAnalysis: 'Passage på ingång och dörrar i avdelningen, larm och porttelefon enligt godkänd behovsanalys.',
    verksamhetspaverkan: 'Verksamheten pågår dygnet runt; flytt planeras med täta avstämningar.',
    needsAnalysisDetail: {
      passageDoors: 5,
      entranceSolution: 'porttelefon',
      alarmZones: '2 sektioner, detektorer i korridor och entré (exempel)',
      accessRights: 'Personal tagg till avdelning, besökare via porttelefon (exempel)',
      operatingHours: 'Dygnet runt',
      securityRequirements: 'Dörr får aldrig stå öppen; larmcentral ansluten',
      itNeeds: 'Wi-Fi i hela lokalen, 12 nätverksuttag (exempel)',
      approvedByName: 'Exempel Enhetschef',
      approvedByRole: 'Enhetschef (påhittad)',
      approvedAt: addDaysIso(today, -30),
    },
    changeLog: [
      {
        id: 'chg-demo-1',
        description: 'Passage utökas: först ingång + 2 dörrar i avdelningen, nu 5 dörrar totalt (exempel).',
        decidedBy: 'Exempel Enhetschef',
        date: addDaysIso(today, -18),
        costSek: 48000,
        delayDays: 5,
        affectedPhases: ['Passage', 'Projektering'],
        status: 'godkänd',
        afterNeedsApproval: true,
      },
      {
        id: 'chg-demo-2',
        description: 'Larm tillkommer halvvägs i projektet — sektioner och detektorer läggs till (exempel).',
        decidedBy: 'Chef (exempel)',
        date: addDaysIso(today, -9),
        costSek: 65000,
        delayDays: 7,
        affectedPhases: ['Larm', 'El'],
        status: 'godkänd',
        afterNeedsApproval: true,
      },
      {
        id: 'chg-demo-3',
        description: 'Porttelefon vid ingången i stället för bara tagg, beslutat när det mesta var klart (exempel).',
        decidedBy: 'Exempel Enhetschef',
        date: addDaysIso(today, -2),
        costSek: 32000,
        delayDays: 4,
        affectedPhases: ['Porttelefon', 'Passage'],
        status: 'godkänd',
        afterNeedsApproval: true,
      },
    ],
    supplierBids: [
      { id: 'bid-3', supplierName: 'Exempel Passage AB', amountSek: 210000, priceListRef: 'Prislista 2026 (exempel)', agreementRef: 'Ramavtal exempel', chosen: true },
      { id: 'bid-4', supplierName: 'Demo El & Larm AB', amountSek: 145000, priceListRef: 'Prislista 2026 (exempel)', chosen: true },
    ],
    projectLeader: 'Lokalsamordnare',
    projectLeaderEmail: 'samordnare@example.invalid',
    projectType: 'Verksamhetsflytt',
    responsibleUserId: 'usr-demo-coord',
    memberUserIds: ['usr-demo-disp'],
    status: 'Genomförande',
    budgetTotalSek: 850000,
    spentTotalSek: 520000,
    startDate: addDaysIso(today, -45),
    endDate: addDaysIso(today, 30),
    progressPercent: 55,
    milestones: [],
    checklists: [flyttChecklist],
    createdAt: now,
    updatedAt: now,
  });

  const tasks: import('../types/index.ts').ProjectTask[] = [
    {
      id: 'demo-task-1',
      projectId: 'demo-prj-1',
      title: 'Märka upp patchpaneler i plan 2',
      description: 'Dokumentera portnummer och VLAN.',
      assignedTo: 'Vaktmästare',
      assignedToEmail: 'vaktmastare@example.invalid',
      priority: 'Hög',
      status: 'Pågående',
      dueDate: in3Days,
      orderIndex: 1,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'demo-task-2',
      projectId: 'demo-prj-2',
      title: 'Beställa 12 st höj- och sänkbara skrivbord',
      description: 'Enligt ramavtal med Kinnarps.',
      assignedTo: 'Lokalsamordnare',
      assignedToEmail: 'samordnare@example.invalid',
      priority: 'Medium',
      status: 'Att göra',
      dueDate: in7Days,
      orderIndex: 2,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const purchases: PurchaseItem[] = [
    {
      id: 'demo-pur-1',
      date: ago5Days,
      year: 2026,
      what: '10 st Dell OptiPlex arbetsstationer inkl. skärm',
      orderedBy: 'Lokalsamordnare',
      verksamhet: 'Kontorshus Centrum',
      propertyId: 'demo-prop-1',
      supplier: 'Atea Sverige AB',
      amountSek: 138000,
      isNew: true,
      singleInvoice: true,
      category: 'invest',
      status: 'Beställt',
      source: 'manual',
    },
    {
      id: 'demo-pur-2',
      date: ago2Days,
      year: 2026,
      what: 'Fiberpatch & nätverkskablage (Cat6A)',
      orderedBy: 'Vaktmästare',
      verksamhet: 'Kulturhus & Bibliotek Norr',
      propertyId: 'demo-prop-2',
      supplier: 'Assemblin El AB',
      amountSek: 14500,
      isNew: true,
      singleInvoice: true,
      category: 'drift',
      status: 'Levererat',
      source: 'manual',
    },
    {
      id: 'demo-pur-3',
      date: ago2Days,
      year: 2026,
      what: 'Cisco nätverksswitch 24-port PoE+',
      orderedBy: 'Lokalsamordnare',
      verksamhet: 'Kontorshus Centrum',
      propertyId: 'demo-prop-1',
      supplier: 'Atea Sverige AB',
      amountSek: 8900,
      isNew: false,
      singleInvoice: true,
      category: 'drift',
      status: 'Beställt',
      source: 'workorder',
      refId: 'demo-wo-1',
      caseNo: 'ÄR-2026-101',
    },
    {
      id: 'demo-pur-4',
      date: today,
      year: 2026,
      what: 'Konferens- & AV-utrustning hörsal',
      orderedBy: 'Chef',
      verksamhet: 'Aktivitetshus Söder',
      propertyId: 'demo-prop-4',
      supplier: 'Atea Sverige AB',
      amountSek: 48500,
      isNew: true,
      singleInvoice: true,
      category: 'invest',
      status: 'Planerat',
      source: 'project',
      refId: 'demo-prj-2',
    },
  ];

  const news: NewsItem[] = [
    {
      id: 'demo-news-1',
      title: 'Fiberunderhåll i Kontorshus Centrum',
      text: 'Planerat nätverksarbete på torsdag kl 17:00–19:00. Lokalt Wi-Fi kan startas om kortvarigt.',
      pinned: true,
      audience: [],
      date: today,
      author: 'Lokalsamordnare',
    },
    {
      id: 'demo-news-2',
      title: 'Nya inventarielistor i lokalkorten',
      text: 'Nu kan datorer, switchar, kablar, kameror och vitvaror registreras direkt under Inventarier & teknik.',
      pinned: false,
      audience: [],
      date: ago2Days,
      author: 'Admin',
    },
  ];

  const todos: TodoItem[] = [
    {
      id: 'demo-todo-1',
      text: 'Följa upp leverans av arbetsstationer med Atea',
      done: false,
      category: 'drift',
      createdAt: ago2Days,
      createdBy: 'Lokalsamordnare',
    },
    {
      id: 'demo-todo-2',
      text: 'Inventera konferensutrustning plan 2',
      done: false,
      category: 'allmänt',
      createdAt: today,
      createdBy: 'Vaktmästare',
    },
    {
      id: 'demo-todo-3',
      text: 'Granska kvartalsutfall inför driftmöte',
      done: true,
      category: 'allmänt',
      createdAt: ago5Days,
      createdBy: 'Chef',
    },
  ];

  // Påhittade passage-objekt + taggar + lathundar (bara demo-data).
  const passageInventory: import('../types/index.ts').PassageAlarmInventoryItem[] = properties.slice(0, 6).map((prop, i) => {
    const variants = [
      { status: 'OK', passageSystem: 'RCO R-CARD M5', tagType: 'MIFARE DESFire', centralUnit: 'Central UC-50', tagReader: 'Läsare entré + avdelning', intercom: 'Porttelefon video', offlineDoors: 0, notes: 'Dörrmiljö entré: läsare, elslutbleck, dörrstängare kontrollerade.' },
      { status: 'Åtgärd behövs', passageSystem: 'ARX', tagType: 'MIFARE Classic', centralUnit: 'Central ARX-2', tagReader: 'Läsare huvudentré', intercom: 'Porttelefon ljud', offlineDoors: 2, notes: 'Två dörrar offline — kontrollera nätverk till central.' },
      { status: 'OK', passageSystem: 'Salto KS', tagType: 'Salto tagg', centralUnit: 'Central Salto Node', tagReader: 'Läsare personalentré', intercom: '—', offlineDoors: 0, notes: 'Taggar utlämnade med kvittens.' },
      { status: 'Uppföljning', passageSystem: 'RCO R-CARD M5', tagType: 'MIFARE DESFire', centralUnit: 'Central UC-50', tagReader: 'Läsare trapphus A/B', intercom: 'Porttelefon video', offlineDoors: 1, notes: 'Dörrstängare trapphus B slår igen för hårt.' },
      { status: 'Installation pågår', passageSystem: 'Bewator Entro', tagType: 'EM-tagg', centralUnit: 'Central Entro SR34i', tagReader: 'Läsare entré (ny)', intercom: 'Porttelefon under installation', offlineDoors: 0, notes: 'Ny dörrmiljö entré installeras, besiktning kvar.' },
      { status: 'Måste bytas', passageSystem: 'Äldre system', tagType: 'EM-tagg', centralUnit: 'Central (EOL)', tagReader: 'Läsare driftport', intercom: '—', offlineDoors: 3, notes: 'Centralen har nått livslängd — planera byte.' },
    ][i];
    return {
      id: `demo-passage-${i + 1}`, propertyId: prop.id, occupancyId: `demo-occ-${i + 1}`,
      objectNo: prop.objectNo || '', propertyName: prop.name, occupancyName: prop.name,
      address: prop.address, landlord: prop.landlord || '', status: variants.status,
      passageSystem: variants.passageSystem, tagType: variants.tagType, intercom: variants.intercom,
      centralSwitch: 'Switch teknikrum', macAddress: '', centralIp: '', centralUnit: variants.centralUnit,
      switchPort: '', visitedDate: ago5Days, priority: variants.status === 'OK' ? 'Låg' : 'Hög',
      installDate: '2023-05-15', contractNo: '', supplier: 'Exempel Leverantör AB', drawings: '',
      offlineDoors: variants.offlineDoors, hotelLocks: '', staffCount: '', serviceContract: 'Serviceavtal demo',
      supplierContact: '', supplierContactInfo: '', tagReader: variants.tagReader, ups: 'UPS 30 min',
      notes: variants.notes, alarmHwId: '', alarmActivity: '', alarmActive: 'Ja',
      alarmModel: 'Larmcentral demo', alarmTechnology: 'Trådbunden', updatedAt: now, updatedBy: 'Demo',
    };
  });

  const demoKeys: import('../types/index.ts').KeyRecord[] = [
    { id: 'demo-tagg-1', propertyId: 'demo-prop-1', keyNumber: 'TAG-1001', kind: 'Tagg', holderName: 'Personal A (demo)', accessGroup: 'Personal', status: 'Utlämnad', lifecycleStatus: 'active', issuedDate: ago5Days },
    { id: 'demo-tagg-2', propertyId: 'demo-prop-1', keyNumber: 'TAG-1002', kind: 'Tagg', holderName: 'Personal B (demo)', accessGroup: 'Personal', status: 'Utlämnad', lifecycleStatus: 'active', issuedDate: ago2Days },
    { id: 'demo-tagg-3', propertyId: 'demo-prop-5', keyNumber: 'TAG-5001', kind: 'Tagg', holderName: 'Nattpersonal (demo)', accessGroup: 'Natt', status: 'Utlämnad', lifecycleStatus: 'active', issuedDate: ago5Days },
    { id: 'demo-tagg-4', propertyId: 'demo-prop-4', keyNumber: 'TAG-4001', kind: 'Passerkort', holderName: 'Lärare (demo)', accessGroup: 'Skola', status: 'Återlämnad', lifecycleStatus: 'returned', issuedDate: ago5Days, returnedDate: ago2Days },
  ];

  const demoGuides: import('../types/index.ts').GuideItem[] = [
    {
      id: 'demo-guide-dorr', title: '🚪 Dörren stänger inte', category: 'Passage', pinned: true,
      summary: '👀 → 🧹 → 🔋 → 📞',
      content: '1 👀 Titta: står något i vägen för dörren?\n2 🧹 Rensa tröskel och dörrblad från grus/smuts.\n3 🚪 Stäng för hand — går det trögt? Notera var det tar emot.\n4 🔋 Läsaren lyser? Ingen lampa = anmäl direkt.\n5 📞 Dörren får ALDRIG stå öppen: ring jour/chefstöd och gör felanmälan.',
      rows: [
        { label: '👀 1', value: 'Hinder i vägen?' },
        { label: '🧹 2', value: 'Rensa tröskeln' },
        { label: '🚪 3', value: 'Stäng för hand, känn efter' },
        { label: '📞 4', value: 'Öppen dörr = ring jour direkt' },
      ],
      updatedAt: now, updatedBy: 'Demo',
    },
    {
      id: 'demo-guide-larm', title: '🔔 Larmet tjuter — tysta rätt', category: 'Larm', pinned: true,
      summary: '🔕 → 👀 → 📞 → ✅',
      content: '1 🔕 Tysta i panelen med din kod (om du har behörighet).\n2 👀 Läs av vilken zon/dörr panelen visar.\n3 🚪 Kontrollera dörren/sensorn på plats — är den stängd?\n4 📞 Har larmcentralen hört av sig? Ring dem om osäker.\n5 ✅ Återställ panelen först när orsaken är klar. Felanmäl om det upprepas.',
      rows: [
        { label: '🔕 1', value: 'Tysta i panelen' },
        { label: '👀 2', value: 'Vilken zon visar panelen?' },
        { label: '🚪 3', value: 'Kolla dörren på plats' },
        { label: '📞 4', value: 'Larmcentralen kontaktad?' },
      ],
      updatedAt: now, updatedBy: 'Demo',
    },
    {
      id: 'demo-guide-tagg', title: '🏷️ Taggen fungerar inte', category: 'Passage', pinned: true,
      summary: '🏷️ → 💡 → 🚪 → 📞',
      content: '1 🏷️ Håll taggen stilla mot läsaren i 2 sekunder.\n2 💡 Grön lampa = ok. Röd = ingen behörighet. Ingen lampa = läsaren saknar ström.\n3 🚪 Prova en annan dörr — fungerar taggen där är det läsaren.\n4 🧲 Håll taggen borta från mobil/magnetlås i plånboken.\n5 📞 Fungerar den ingenstans: felanmäl med taggnummer (står på taggen).',
      rows: [
        { label: '🏷️ 1', value: 'Håll stilla 2 sekunder' },
        { label: '💡 2', value: 'Grön/röd/ingen lampa?' },
        { label: '🚪 3', value: 'Prova annan dörr' },
        { label: '📞 4', value: 'Felanmäl med taggnummer' },
      ],
      updatedAt: now, updatedBy: 'Demo',
    },
  ];

  const occupancies: import('../types/index.ts').Occupancy[] = properties.map((p, idx) => ({
    id: `demo-occ-${idx + 1}`,
    propertyId: p.id,
    name: p.name,
    typeText: p.facilityType,
    facilityType: p.facilityType,
    unit: 'Verksamhet',
    kstl: DEFAULT_KSTL,
    contactName: 'Verksamhetskontakt',
    contactPhone: '010-200 30 10',
    contactEmail: 'kontakt@example.invalid',
    startDate: today,
    endDate: null,
    history: [{ date: today, text: 'Skapad i demoläge' }],
  }));

  return {
    version: 3,
    exportedAt: now,
    app: 'Lokalportal',
    counts: {
      properties: properties.length,
      suppliers: suppliers.length,
      workorders: workorders.length,
      projects: projects.length,
      purchases: purchases.length,
      installations: installations.length,
      users: demoUsers.length,
    },
    data: {
      properties,
      occupancies,
      projects,
      tasks,
      documents: [],
      meetings: [],
      templates: [],
      workorders,
      installations,
      equipment,
      boundaries: [],
      passageInventory,
      keys: demoKeys,
      suppliers,
      purchases,
      budgets: [
        { year: 2026, driftBudgetSek: 1850000, investBudgetSek: 24000000 },
        { year: 2027, driftBudgetSek: 1950000, investBudgetSek: 18000000 },
      ],
      plannedActions: [],
      propDocs: [],
      users: demoUsers,
      todos,
      news,
      absences: [],
      notifications: [],
      propertyLogs: [],
      outcome: {},
      registers: {
        maintenances: [],
        contracts: [],
        depreciationClasses: [],
        spareParts: defaultSeedSpareParts(now),
        components: demoSeedComponents(now),
      },
      moduleConfig: {
        modules: {},
        labels: {},
        orgName: 'Demo Organisation',
        orgShortName: 'Demo',
        orgCity: '',
        orgDefaultKstl: '',
        guides: demoGuides,
        updatedAt: now,
      },
    },
  };
}

export function buildInitialBundle(opts: {
  includeBaseData: boolean;
  demoAdmin?: boolean;
}): import('../types/index.ts').BackupBundle {
  if (opts.demoAdmin) {
    return buildDemoBundle();
  }

  const now = new Date().toISOString();
  const properties: Property[] = opts.includeBaseData
    ? FASTIGHET_SEED_PROPERTIES.map((item) => ({ ...item }))
    : [];

  const occupancies: import('../types/index.ts').Occupancy[] = opts.includeBaseData
    ? FASTIGHET_SEED_OCCUPANCIES.map((o) => ({
        ...o,
        costCenters: o.costCenters ? o.costCenters.map((cc) => ({ ...cc })) : undefined,
      }))
    : [];

  const installations: Installation[] = opts.includeBaseData
    ? FASTIGHET_SEED_INSTALLATIONS.map((ins) => ({
        ...ins,
        customFields: ins.customFields ? { ...ins.customFields } : undefined,
      }))
    : [];

  const boundaries: BoundaryRule[] = opts.includeBaseData
    ? FASTIGHET_SEED_BOUNDARIES.map((b) => ({ ...b }))
    : [];

  const suppliers: Supplier[] = opts.includeBaseData
    ? FASTIGHET_SEED_SUPPLIERS.map((s) => ({ ...s }))
    : [];

  const purchases: PurchaseItem[] = opts.includeBaseData
    ? FASTIGHET_SEED_PURCHASES.map((p) => ({ ...p }))
    : [];

  const budgets = opts.includeBaseData ? FASTIGHET_SEED_BUDGETS.map((b) => ({ ...b })) : [];

  const adminUser: import('../types/index.ts').AppUser = {
    id: 'usr-admin',
    name: 'Admin',
    username: 'admin',
    initials: 'AD',
    title: 'Systemadministratör',
    email: 'admin@example.invalid',
    phone: '',
    role: 'admin',
    dashboard: 'coordinator',
    active: true,
    hasCredential: true,
    createdAt: now,
  };

  return {
    version: 3,
    exportedAt: now,
    app: 'Lokalportal',
    counts: {
      properties: properties.length,
      installations: installations.length,
      purchases: purchases.length,
      suppliers: suppliers.length,
      users: 1,
    },
    data: {
      properties,
      occupancies,
      projects: [],
      tasks: [],
      documents: [],
      meetings: [],
      templates: [],
      workorders: [],
      installations,
      equipment: [],
      boundaries,
      keys: [],
      suppliers,
      propertyOwners: [],
      propertyManagers: [],
      checklistTemplates: [],
      purchases,
      budgets,
      plannedActions: [],
      propDocs: [],
      users: [adminUser],
      todos: [],
      news: [],
      absences: [],
      notifications: [],
      propertyLogs: [],
      outcome: {},
      moduleConfig: { modules: {}, labels: {}, guides: [], updatedAt: now },
    },
  };
}

export function buildWorkOrderChangeLogs(
  prev: WorkOrder,
  updates: Partial<WorkOrder>,
  actorName = 'Lokalsamordnare',
  nowIso = new Date().toISOString()
): WorkOrderLogEntry[] {
  const actor = actorName.trim() || 'Lokalsamordnare';
  const generated: WorkOrderLogEntry[] = [];
  const baseStamp = Date.now();

  if (updates.assignedTo !== undefined) {
    const prevAssigned = (prev.assignedTo || '').trim();
    const nextAssigned = String(updates.assignedTo || '').trim();
    if (nextAssigned !== prevAssigned) {
      generated.push({
        id: `log-asn-${baseStamp}-${generated.length}`,
        at: nowIso,
        by: actor,
        kind: 'assign',
        fromValue: prevAssigned || 'Ej tilldelad',
        toValue: nextAssigned || 'Ej tilldelad',
        text: `Handläggare ändrad: ${prevAssigned || 'Ej tilldelad'} → ${nextAssigned || 'Ej tilldelad'}`,
      });
    }
  }

  if (updates.status !== undefined && updates.status !== prev.status) {
    generated.push({
      id: `log-st-${baseStamp}-${generated.length}`,
      at: nowIso,
      by: actor,
      kind: 'status',
      fromValue: prev.status,
      toValue: updates.status,
      text: `Status ändrad: ${prev.status} → ${updates.status}`,
    });
  }

  if (updates.priority !== undefined && updates.priority !== prev.priority) {
    generated.push({
      id: `log-pri-${baseStamp}-${generated.length}`,
      at: nowIso,
      by: actor,
      kind: 'system',
      fromValue: `Prio ${prev.priority}`,
      toValue: `Prio ${updates.priority}`,
      text: `Prioritet ändrad: Prio ${prev.priority} → Prio ${updates.priority}`,
    });
  }

  if (updates.involved !== undefined) {
    const prevList = (prev.involved || []).map((s) => s.trim()).filter(Boolean);
    const nextList = (updates.involved || []).map((s) => s.trim()).filter(Boolean);
    const added = nextList.filter((n) => !prevList.includes(n));
    const removed = prevList.filter((n) => !nextList.includes(n));
    if (added.length > 0) {
      generated.push({
        id: `log-inv-add-${baseStamp}-${generated.length}`,
        at: nowIso,
        by: actor,
        kind: 'assign',
        text: `Medansvarig tillagd: ${added.join(', ')}`,
      });
    }
    if (removed.length > 0) {
      generated.push({
        id: `log-inv-rem-${baseStamp}-${generated.length}`,
        at: nowIso,
        by: actor,
        kind: 'assign',
        text: `Medansvarig borttagen: ${removed.join(', ')}`,
      });
    }
  }

  const baseLogs = Array.isArray(updates.logs) ? updates.logs : prev.logs || [];
  if (generated.length === 0) return baseLogs;
  return [...generated.reverse(), ...baseLogs];
}

export function generateCustomerTrackToken(seed = ''): string {
  const rand = Math.random().toString(36).slice(2, 10);
  const stamp = Date.now().toString(36);
  const cleanSeed = seed.replace(/[^a-z0-9]/gi, '').slice(-4).toLowerCase();
  return `trk-${stamp}${cleanSeed ? `-${cleanSeed}` : ''}-${rand}`;
}

export function buildCustomerTrackView(
  wo: WorkOrder,
  prop?: Pick<Property, 'name' | 'address'> | null
): CustomerTrackPortalData {
  const publicMessages = (wo.logs || [])
    .filter(
      (entry) =>
        entry.visibility === 'customer' ||
        entry.kind === 'customer_message' ||
        entry.kind === 'customer_reply'
    )
    .map((entry) => ({
      id: entry.id,
      at: entry.at,
      by: entry.by || 'Lokalsamordning',
      text: entry.text,
      kind: entry.kind || 'customer_message',
    }));

  return {
    token: wo.customerTrackToken || '',
    caseNo: wo.caseNo,
    title: wo.title,
    description: wo.description || '',
    faultCategory: wo.faultCategory || 'Övrigt',
    status: wo.status,
    customerStatus: customerStatusLabel(wo.status),
    room: wo.room || '',
    floor: wo.floor || '',
    propertyName: prop?.name || 'Lokal',
    propertyAddress: prop?.address || '',
    reporterName: wo.reporterName || wo.orderedBy || '',
    assignedTo: wo.assignedTo || '',
    createdAt: wo.createdAt,
    updatedAt: wo.updatedAt,
    closedAt: wo.closedAt || null,
    canReopen: wo.status === 'Klart' || wo.status === 'Stängd',
    publicMessages,
  };
}

// --- Unified Economy Engine (Server & Local Memory Parity) ---
export function deriveAllPurchases(params: {
  year?: number;
  projects: Project[];
  workorders: WorkOrder[];
  properties: Property[];
  manualPurchases: PurchaseItem[];
}): PurchaseItem[] {
  const { year, projects, workorders, properties, manualPurchases } = params;
  const propMap = new Map(properties.map((p) => [p.id, p]));
  const projectIds = new Set(projects.map((p) => p.id));

  const projectRows: PurchaseItem[] = projects
    .filter((p) => {
      if (!year) return true;
      const startY = Number(p.startDate?.slice(0, 4)) || 2026;
      const endY = Number(p.endDate?.slice(0, 4)) || startY;
      const updY = Number(p.updatedAt?.slice(0, 4)) || startY;
      return startY === year || endY === year || updY === year || (startY <= year && endY >= year);
    })
    .map((p) => {
      const isFinished = p.status === 'Avslutat';
      const isPlanned = p.status === 'Planering';
      const spent = Number(p.spentTotalSek) || 0;
      const budget = Number(p.budgetTotalSek) || 0;
      const amountSek = isFinished
        ? spent
        : spent > budget
        ? spent
        : budget || spent;
      const rowDate = isFinished
        ? (p.updatedAt ? p.updatedAt.slice(0, 10) : p.endDate || p.startDate)
        : p.startDate;
      return {
        id: `pur-prj-${p.id}`,
        date: rowDate,
        year: year || Number(rowDate?.slice(0, 4)) || 2026,
        what: isFinished
          ? `${p.projectType}: ${p.name} (Faktisk kostnad)`
          : `${p.projectType}: ${p.name}`,
        orderedBy: p.projectLeader,
        verksamhet: propMap.get(p.propertyId)?.name || 'Fastighet',
        propertyId: p.propertyId,
        projectId: p.id,
        supplier: 'Projektupphandling',
        amountSek,
        isNew: true,
        singleInvoice: false,
        category: 'invest' as const,
        status: isFinished ? ('Klart' as const) : isPlanned ? ('Planerat' as const) : ('Beställt' as const),
        projectStatus: p.status,
        source: 'project' as const,
        refId: p.id,
        caseNo: p.projectNumber,
        budgetDeviationComment: p.budgetDeviationComment,
        managerApprovalRequired: p.managerApprovalRequired,
        managerApprovedBy: p.managerApprovedBy,
      };
    });

  // Auto-derived workorders with costSek > 0 for BOTH Fastighetssystem and Verksamhet (skip project-linked WOs to prevent double counting)
  const woRows: PurchaseItem[] = workorders
    .filter((w) => Number(w.costSek) > 0 && w.costResponsibility !== 'landlord')
    .filter((w) => !(w.projectId && projectIds.has(w.projectId)))
    .filter((w) => {
      if (!year) return true;
      const createdY = Number(w.createdAt?.slice(0, 4));
      const updatedY = Number(w.updatedAt?.slice(0, 4));
      const dueY = Number(w.dueDate?.slice(0, 4));
      return createdY === year || updatedY === year || dueY === year;
    })
    .map((w) => {
      const isNew = /\bny(tt|a)?\b|nyinköp|inköp|utbyte|taggläsare|installation|laddstolpe/i.test(
        `${w.title} ${w.description || ''}`
      );
      const category = classifyPurchase({
        source: 'workorder',
        isNew,
        singleInvoice: true,
        amountSek: Number(w.costSek) || 0,
      });
      const isFinished = w.status === 'Klart' || w.status === 'Stängd';
      const rowDate =
        isFinished && w.updatedAt
          ? w.updatedAt.slice(0, 10)
          : (w.createdAt || new Date().toISOString()).slice(0, 10);
      return {
        id: `pur-wo-${w.id}`,
        date: rowDate,
        year: year || Number(rowDate.slice(0, 4)) || 2026,
        what: w.title,
        orderedBy: w.orderedBy || w.assignedTo || 'Lokalsamordnare',
        verksamhet: propMap.get(w.propertyId)?.name || 'Fastighet',
        propertyId: w.propertyId,
        kstl: w.kstl,
        supplier: w.supplierName || 'Ramavtalsleverantör',
        amountSek: Number(w.costSek) || 0,
        isNew,
        singleInvoice: true,
        category,
        status: isFinished ? ('Klart' as const) : ('Beställt' as const),
        source: 'workorder' as const,
        refId: w.id,
        caseNo: w.caseNo,
        budgetDeviationComment: w.budgetDeviationComment,
        managerApprovalRequired: w.managerApprovalRequired,
        managerApprovedBy: w.managerApprovedBy,
      };
    });

  const manualRows = (manualPurchases || [])
    .filter((r) => r.source === 'manual')
    .filter((r) => !year || r.year === year);

  return [...manualRows, ...woRows, ...projectRows].sort((a, b) =>
    b.date.localeCompare(a.date)
  );
}

// --- Guided Intake Triage & Multi-Discipline Checklists ---
export interface DisciplineTriageQuestion {
  id: string;
  question: string;
  yesTip?: string;
  noTip?: string;
  escalatePrio1OnYes?: boolean;
  emergencyAlertOnYes?: string;
  suggestedAssigneeOnYes?: string;
  suggestedAssigneeOnNo?: string;
  suggestedPriorityOnYes?: 1 | 2 | 3;
  suggestedPriorityOnNo?: 1 | 2 | 3;
}

export interface DisciplineTriageRule {
  discipline: string;
  categories: string[];
  questions: DisciplineTriageQuestion[];
}

export const DISCIPLINE_TRIAGE_RULES: DisciplineTriageRule[] = [
  {
    discipline: 'Passage & Dörrautomatik',
    categories: ['Lås & passage', 'Passage och larm'],
    questions: [
      {
        id: 'door_power',
        question: 'Lyser eller blinkar lampan på kortläsaren / dörröppnaren?',
        noTip: 'Kontrollera strömbrytare ovanför dörren (läget 0/I/II) eller om säkring löst ut innan felanmälan.',
        suggestedPriorityOnYes: 2,
        suggestedPriorityOnNo: 2,
        suggestedAssigneeOnYes: 'Passageansvarig',
        suggestedAssigneeOnNo: 'Vaktmästare',
      },
      {
        id: 'door_blocked',
        question: 'Står entrédörr, sluss eller nödutgång helt öppen / omöjlig att låsa?',
        escalatePrio1OnYes: true,
        emergencyAlertOnYes: 'Prio 1 aktiverad: Säkerhetsrisk på ytterdörr/lås. Tilldela jour eller ring säkerhetsleverantör omgående.',
        suggestedAssigneeOnYes: 'Passageansvarig',
      },
    ],
  },
  {
    discipline: 'Inbrottslarm',
    categories: ['Larm'],
    questions: [
      {
        id: 'alarm_code',
        question: 'Gäller problemet felsignal, sabotagelarm eller att larmet inte går att larma på?',
        yesTip: 'Kontrollera att alla fönster och dörrar i larmområdet är stängda. Ring larmcentralen vid akut pålarmningshinder.',
        escalatePrio1OnYes: true,
        emergencyAlertOnYes: 'Prio 1: Driftstörning på larm – kontrollera larmcentral/jour om lokalen inte kan larmas.',
        suggestedAssigneeOnYes: 'Passageansvarig',
      },
    ],
  },
  {
    discipline: 'Brandskydd (SBA)',
    categories: ['Brandskydd (SBA)'],
    questions: [
      {
        id: 'sba_exit',
        question: 'Blockera eller saknar utrymningsväg, branddörr eller brandlarm funktion?',
        escalatePrio1OnYes: true,
        emergencyAlertOnYes: 'KRITISK SBA-AVVIKELSE (Prio 1): Säkerställ fri utrymningsväg / brandcellsgräns direkt.',
        suggestedAssigneeOnYes: 'Lokalsamordnare',
      },
      {
        id: 'sba_battery',
        question: 'Piper en lokal brandvarnare eller saknas laddning på nödbelysning?',
        yesTip: 'Vaktmästare kan åtgärda batteribyte / provtryckning lokalt.',
        suggestedAssigneeOnYes: 'Vaktmästare',
        suggestedPriorityOnYes: 2,
      },
    ],
  },
  {
    discipline: 'El & belysning',
    categories: ['El & belysning'],
    questions: [
      {
        id: 'el_breaker',
        question: 'Har du kontrollerat elcentralen / jordfelsbrytaren (återställ 0 → 1)?',
        noTip: 'Tips: Prova att kontrollera närmaste elcentral och se om en automatsäkring eller jordfelsbrytare slagit ifrån (0 → 1).',
        suggestedAssigneeOnYes: 'Eljour / Fastighetsägaren',
        suggestedAssigneeOnNo: 'Vaktmästare',
      },
      {
        id: 'el_medfridge',
        question: 'Gäller felet ström till medicinkyl, läkemedelsskåp eller vårdkritisk utrustning?',
        escalatePrio1OnYes: true,
        emergencyAlertOnYes: 'Prio 1 (Medicinkyl / Läkemedel): Ring eljour / fastighetsägare omgående och säkra alternativ kylförvaring!',
        suggestedAssigneeOnYes: 'Fastighetsägaren',
      },
    ],
  },
  {
    discipline: 'Värme, Kyla & Ventilation',
    categories: ['Värme & Kyla', 'Ventilation (OVK)'],
    questions: [
      {
        id: 'hvac_medroom',
        question: 'Överstiger temperaturen +25 °C i läkemedelsrum / serverrum, eller saknas värme helt vintertid?',
        escalatePrio1OnYes: true,
        emergencyAlertOnYes: 'Prio 1: Kritisk temperaturavvikelse i vård-/läkemedelsrum! Eskalera till Fastighetsägare/jour.',
        suggestedAssigneeOnYes: 'Fastighetsägaren',
      },
      {
        id: 'hvac_window',
        question: 'Är termostat vred på max och fönster/ventiler kontrollerade i rummet?',
        noTip: 'Tips: Kontrollera att fönster är ordentligt stängda och att radiatortermostat inte står på frostskydd (*).',
        suggestedPriorityOnYes: 2,
        suggestedAssigneeOnYes: 'Fastighetsägaren',
      },
    ],
  },
  {
    discipline: 'VVS',
    categories: ['VVS'],
    questions: [
      {
        id: 'vvs_leak',
        question: 'Läcker vatten aktivt på golv, från tak eller avloppsstopp som svämmar över?',
        escalatePrio1OnYes: true,
        emergencyAlertOnYes: 'AKUT VATTENLÄCKA (Prio 1): Stäng av balofix/vatten om möjligt och ring fastighetsägarens jour direkt!',
        suggestedAssigneeOnYes: 'Fastighetsägaren',
      },
    ],
  },
  {
    discipline: 'Bygg & Lås',
    categories: ['Byggnad & ytskikt', 'Hiss', 'Möbler & Inventarier'],
    questions: [
      {
        id: 'bygg_trapped',
        question: 'Sitter någon fast i hiss eller är dörr/lås en akut säkerhets- eller fallrisk?',
        escalatePrio1OnYes: true,
        emergencyAlertOnYes: 'AKUT LARM (Prio 1): Kontakta hissjour / räddningstjänst via nödknapp omedelbart!',
        suggestedAssigneeOnYes: 'Fastighetsägaren',
      },
      {
        id: 'bygg_janitor',
        question: 'Är det en enklare lokaljustering (t.ex. dörrhandtag, krok, list, möbel)?',
        yesTip: 'Kan hanteras internt av vaktmästare.',
        suggestedAssigneeOnYes: 'Vaktmästare',
        suggestedPriorityOnYes: 3,
      },
    ],
  },
];

export function getTriageRuleForCategory(category: string): DisciplineTriageRule | undefined {
  return DISCIPLINE_TRIAGE_RULES.find((r) => r.categories.includes(category));
}

// --- Guided Hardware & Tag Order Catalog ---
export interface GuidedOrderTemplate {
  id: string;
  label: string;
  systemFilter: 'ARX' | 'Salto' | 'all';
  faultCategory: string;
  titlePrefix: string;
  unitCostSek: number;
  defaultQty: number;
  tagColor?: string;
  tagTech?: string;
  requiresDoorOrRoom: boolean;
  descriptionTemplate: string;
}

export const HARDWARE_ORDER_CATALOG: GuidedOrderTemplate[] = [
  {
    id: 'tpl-arx-4k',
    label: 'Vita Multitaggar (4K Mifare)',
    systemFilter: 'ARX',
    faultCategory: 'Lås & passage',
    titlePrefix: 'Beställning: Vita Multitaggar (4K)',
    unitCostSek: 95,
    defaultQty: 10,
    tagColor: 'Vit',
    tagTech: 'Mifare DESFire 4K / Multitagg',
    requiresDoorOrRoom: false,
    descriptionTemplate: 'Beställning av vita multitaggar (4K) för ARX-passagesystem och medicinskåp.',
  },
  {
    id: 'tpl-arx-1k',
    label: 'Blåa Standardtaggar (1K Mifare)',
    systemFilter: 'ARX',
    faultCategory: 'Lås & passage',
    titlePrefix: 'Beställning: Blåa Standardtaggar (1K)',
    unitCostSek: 55,
    defaultQty: 10,
    tagColor: 'Blå',
    tagTech: 'Mifare Classic 1K / Standard',
    requiresDoorOrRoom: false,
    descriptionTemplate: 'Beställning av blåa standardtaggar (1K) för personalpassage.',
  },
  {
    id: 'tpl-salto-tag',
    label: 'Salto / Offline-tagg eller armband',
    systemFilter: 'Salto',
    faultCategory: 'Lås & passage',
    titlePrefix: 'Beställning: Salto / Offline-tagg eller armband',
    unitCostSek: 110,
    defaultQty: 5,
    tagColor: 'Svart / Grå',
    tagTech: 'Salto / Offline DESFire',
    requiresDoorOrRoom: false,
    descriptionTemplate: 'Beställning av Salto-bricka eller trygghetsarmband för offline-läsare/boendedörr.',
  },
  {
    id: 'tpl-new-reader',
    label: 'Ny kort-/taggläsare (Medicinskåp / Förråd)',
    systemFilter: 'all',
    faultCategory: 'Lås & passage',
    titlePrefix: 'Beställning: Ny taggläsare (Medicinskåp/Förråd)',
    unitCostSek: 8500,
    defaultQty: 1,
    tagTech: 'Online / Offline läsare',
    requiresDoorOrRoom: true,
    descriptionTemplate: 'Installation av ny kort-/taggläsare inkl. dragning och inkoppling mot passagesystem.',
  },
  {
    id: 'tpl-offline-battery',
    label: 'Batteribyte Offline-läsare',
    systemFilter: 'Salto',
    faultCategory: 'Lås & passage',
    titlePrefix: 'Beställning: Batteribyte Offline-läsare',
    unitCostSek: 950,
    defaultQty: 1,
    tagTech: 'Salto / Offline batteripaket',
    requiresDoorOrRoom: true,
    descriptionTemplate: 'Batterivarning på offline-läsare/långskylt. Behöver batteribyte och funktionstest.',
  },
  {
    id: 'tpl-mech-janitor',
    label: 'Mekanisk nyckel / Dörrstängare / Vaktmästeriuppdrag',
    systemFilter: 'all',
    faultCategory: 'Byggnad & ytskikt',
    titlePrefix: 'Beställning: Nyckel / Dörrstängare / Vaktmästeri',
    unitCostSek: 650,
    defaultQty: 1,
    tagTech: 'Mekaniskt lås / Vaktmästeri',
    requiresDoorOrRoom: true,
    descriptionTemplate: 'Beställning av nyckelkopia, justering av dörrstängare eller vaktmästeriuppdrag.',
  },
];

export function getGuidedOrderTemplates(accessSystem?: string): Array<GuidedOrderTemplate & { recommended: boolean }> {
  const sys = String(accessSystem || '').toLowerCase();
  const isSalto = /salto|offline/.test(sys);
  const isArx = /arx|rco|ass?a|passagesystem/.test(sys);
  return HARDWARE_ORDER_CATALOG.map((item) => {
    const recommended =
      item.systemFilter === 'all' ||
      (isSalto && item.systemFilter === 'Salto') ||
      (isArx && item.systemFilter === 'ARX') ||
      (!isSalto && !isArx);
    return { ...item, recommended };
  }).sort((a, b) => Number(b.recommended) - Number(a.recommended));
}

export function resolveBoundaryResponsibility(
  propertyId: string,
  faultCategory: string,
  boundaries: BoundaryRule[],
): { party: string; costResp: CostResponsibility; note?: string } {
  const propRules = boundaries.filter((b) => b.propertyId === propertyId);
  const catLower = faultCategory.toLowerCase();
  const hit = propRules.find((b) => {
    const a = b.area.toLowerCase();
    return (
      a === catLower ||
      a.includes(catLower) ||
      catLower.includes(a) ||
      (/lås|passage/.test(catLower) && /passage|lås|nyck/.test(a)) ||
      (/värme|kyla|vent/.test(catLower) && /vent|värme|ovk/.test(a)) ||
      (/automatik/.test(catLower) && /automatik/.test(a)) ||
      (/brand/.test(catLower) && /brand/.test(a))
    );
  });
  if (hit) {
    const r = hit.responsible;
    const costResp: CostResponsibility =
      r === 'Fastighetsägaren' ? 'landlord' : r === 'Verksamheten' ? 'verksamhet' : 'fastighet';
    return { party: r, costResp, note: hit.note };
  }
  const fallback = suggestCostResponsibility(faultCategory);
  return {
    party:
      fallback === 'landlord'
        ? 'Fastighetsägaren'
        : fallback === 'verksamhet'
        ? 'Verksamheten'
        : 'Hyresgästen',
    costResp: fallback,
  };
}

// --- Portal Duplicate Detection (72h window, Property + Floor + Category + keywords >= 3 chars) ---
export function findDuplicateWorkOrders(params: {
  workorders: WorkOrder[];
  propertyId: string;
  floor?: string;
  faultCategory?: string;
  title?: string;
  description?: string;
  maxAgeHours?: number;
  nowMs?: number;
}): WorkOrder[] {
  const {
    workorders,
    propertyId,
    floor = '',
    faultCategory = '',
    title = '',
    description = '',
    maxAgeHours = 72,
    nowMs = Date.now(),
  } = params;
  if (!propertyId) return [];

  const normFloor = floor.trim().toLowerCase();
  const normCat = faultCategory.trim().toLowerCase();
  const cutoffMs = nowMs - maxAgeHours * 3600 * 1000;

  const tokenize = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .split(/[^a-zåäö0-9]+/i)
        .filter((w) => w.length >= 3)
    );
  const inputWords = tokenize(`${title} ${description}`);

  return workorders.filter((w) => {
    if (w.propertyId !== propertyId) return false;
    if (w.status === 'Klart' || w.status === 'Stängd') return false;
    const createdMs = Date.parse(w.createdAt || '');
    if (Number.isFinite(createdMs) && createdMs < cutoffMs) return false;
    if (normCat && (w.faultCategory || '').trim().toLowerCase() !== normCat) return false;
    const wFloor = (w.floor || '').trim().toLowerCase();
    if (normFloor && wFloor && wFloor !== normFloor) return false;

    if (inputWords.size === 0) return true;
    const existingWords = tokenize(`${w.title} ${w.description}`);
    for (const kw of inputWords) {
      if (existingWords.has(kw)) return true;
    }
    return false;
  });
}

// --- 10-Year Rent & KPI Index Projection ---
export interface PropertyRentSummary {
  baseRentYearSek: number;
  heatMediaSupplementSek: number;
  propertyTaxSupplementSek: number;
  remodelingSupplementSek: number;
  subtotalExVatSek: number;
  vatPercent: number;
  vatSek: number;
  totalInclVatSek: number;
  areaM2: number;
  sekPerSqmExVat: number;
  sekPerSqmInclVat: number;
  indexClausePercent: number;
}

export function computePropertyRentSummary(p: Property): PropertyRentSummary {
  const baseRentYearSek = Number(p.baseRentYearSek) || 0;
  const heatMediaSupplementSek = Number(p.heatMediaSupplementSek) || 0;
  const propertyTaxSupplementSek = Number(p.propertyTaxSupplementSek) || 0;
  const remodelingSupplementSek = Number(p.remodelingSupplementSek) || 0;
  const subtotalExVatSek =
    baseRentYearSek +
    heatMediaSupplementSek +
    propertyTaxSupplementSek +
    remodelingSupplementSek;
  const vatPercent = Number(p.vatPercent) || 0;
  const vatSek = Math.round(subtotalExVatSek * (vatPercent / 100));
  const totalInclVatSek = subtotalExVatSek + vatSek;
  const areaM2 = Number(p.areaSqm || p.totalAreaM2) || 0;
  return {
    baseRentYearSek,
    heatMediaSupplementSek,
    propertyTaxSupplementSek,
    remodelingSupplementSek,
    subtotalExVatSek,
    vatPercent,
    vatSek,
    totalInclVatSek,
    areaM2,
    sekPerSqmExVat: areaM2 > 0 ? Math.round(subtotalExVatSek / areaM2) : 0,
    sekPerSqmInclVat: areaM2 > 0 ? Math.round(totalInclVatSek / areaM2) : 0,
    indexClausePercent: Number(p.indexClausePercent) || 100,
  };
}

export interface TenYearKpiRow {
  yearIndex: number; // 0..10
  calendarYear: number;
  totalsByRate: Record<number, { annualSek: number; cumulativeSek: number; sekPerSqm: number }>;
}

export function calculateTenYearRentProjection(
  properties: Property | Property[],
  rates: number[] = [2, 3, 4],
  baseYear = new Date().getFullYear()
): {
  summary: PropertyRentSummary;
  rows: TenYearKpiRow[];
  tenYearDiffByRate: Record<number, number>;
} {
  const list = Array.isArray(properties) ? properties : [properties];
  const summaries = list.map(computePropertyRentSummary);
  const baseAnnual = summaries.reduce((s, r) => s + r.totalInclVatSek, 0);
  const totalArea = summaries.reduce((s, r) => s + r.areaM2, 0);
  const weightedClause =
    baseAnnual > 0
      ? summaries.reduce((s, r) => s + r.totalInclVatSek * (r.indexClausePercent / 100), 0) / baseAnnual
      : 1;

  const summary: PropertyRentSummary = {
    baseRentYearSek: summaries.reduce((s, r) => s + r.baseRentYearSek, 0),
    heatMediaSupplementSek: summaries.reduce((s, r) => s + r.heatMediaSupplementSek, 0),
    propertyTaxSupplementSek: summaries.reduce((s, r) => s + r.propertyTaxSupplementSek, 0),
    remodelingSupplementSek: summaries.reduce((s, r) => s + r.remodelingSupplementSek, 0),
    subtotalExVatSek: summaries.reduce((s, r) => s + r.subtotalExVatSek, 0),
    vatPercent: list.length === 1 ? summaries[0]?.vatPercent || 0 : 0,
    vatSek: summaries.reduce((s, r) => s + r.vatSek, 0),
    totalInclVatSek: baseAnnual,
    areaM2: totalArea,
    sekPerSqmExVat:
      totalArea > 0
        ? Math.round(summaries.reduce((s, r) => s + r.subtotalExVatSek, 0) / totalArea)
        : 0,
    sekPerSqmInclVat: totalArea > 0 ? Math.round(baseAnnual / totalArea) : 0,
    indexClausePercent: Math.round(weightedClause * 100),
  };

  const cumulatives: Record<number, number> = Object.fromEntries(rates.map((r) => [r, 0]));
  const rows: TenYearKpiRow[] = [];

  for (let yr = 0; yr <= 10; yr++) {
    const totalsByRate: TenYearKpiRow['totalsByRate'] = {};
    for (const rate of rates) {
      let annual = 0;
      for (const s of summaries) {
        const effRate = (rate / 100) * (s.indexClausePercent / 100);
        // Supplements other than base/remodeling also scale or whole rent scales with clause
        annual += s.totalInclVatSek * Math.pow(1 + effRate, yr);
      }
      const roundedAnnual = Math.round(annual);
      if (yr > 0) cumulatives[rate] += roundedAnnual;
      totalsByRate[rate] = {
        annualSek: roundedAnnual,
        cumulativeSek: cumulatives[rate],
        sekPerSqm: totalArea > 0 ? Math.round(roundedAnnual / totalArea) : 0,
      };
    }
    rows.push({
      yearIndex: yr,
      calendarYear: baseYear + yr,
      totalsByRate,
    });
  }

  const tenYearDiffByRate: Record<number, number> = {};
  const year10 = rows[10];
  for (const rate of rates) {
    tenYearDiffByRate[rate] = year10 ? year10.totalsByRate[rate].annualSek - Math.round(baseAnnual) : 0;
  }

  return { summary, rows, tenYearDiffByRate };
}

export function resolveKeyLifecycleStatus(
  key: Pick<KeyRecord, 'status' | 'returnedDate' | 'returnDueAt' | 'lifecycleStatus'>,
  todayIso = new Date().toISOString().slice(0, 10)
): KeyLifecycleStatus {
  if (key.status === 'Återlämnad' || Boolean(key.returnedDate)) return 'returned';
  if (key.status === 'Spärrad' || key.status === 'Förlorad') return 'blocked';
  const due = key.returnDueAt?.slice(0, 10);
  if (due && /^\d{4}-\d{2}-\d{2}$/.test(due) && due < todayIso) {
    return 'overdue';
  }
  return 'active';
}

export function keyLifecycleLabel(status: KeyLifecycleStatus): string {
  switch (status) {
    case 'overdue':
      return 'Försenad';
    case 'returned':
      return 'Återlämnad';
    case 'blocked':
      return 'Spärrad';
    default:
      return 'Aktiv';
  }
}

export interface SmartReminderAlert {
  refId: string;
  refType: string;
  dedupeKey: string;
  text: string;
  recipients: string[];
  kind: string;
}

// --- Smart In-App Reminders: Keys, Selected Contracts, Mandatory Checks & Cases ---
export function collectExpiryNotifications(params: {
  properties: Property[];
  existingNotifications: AppNotification[];
  recipients: string[];
  todayIso?: string;
  /** Inventarier: garanti, serviceavtal, livslängd och nästa kontroll. */
  installations?: Installation[];
  /** Avtalsregistret: opt-in påminnelser (ej automatiskt på löpande hyresavtal). */
  contracts?: ContractRecord[];
  /** Nycklar & taggar: påminnelse vid återlämnings-/spärrdatum eller försening. */
  keys?: KeyRecord[];
  /** Ärenden: måldatum (dueDate), påminnelse och väntar på leverantör. */
  workorders?: WorkOrder[];
}): SmartReminderAlert[] {
  const {
    properties,
    existingNotifications,
    recipients,
    todayIso = new Date().toISOString().slice(0, 10),
    installations = [],
    contracts = [],
    keys = [],
    workorders = [],
  } = params;
  const todayMs = Date.parse(`${todayIso}T12:00:00Z`);
  if (!Number.isFinite(todayMs) || recipients.length === 0) return [];

  const existingKeys = new Set<string>();
  for (const n of existingNotifications) {
    if (n.dedupeKey) existingKeys.add(n.dedupeKey);
    if (n.ref?.id) existingKeys.add(n.ref.id);
  }

  const out: SmartReminderAlert[] = [];
  const pushAlert = (alert: SmartReminderAlert) => {
    if (existingKeys.has(alert.dedupeKey)) return;
    existingKeys.add(alert.dedupeKey);
    out.push(alert);
  };

  const propName = new Map(properties.map((p) => [p.id, p.name]));

  // 1. Obligatoriska fastighetskontroller (SBA / OVK / Hiss) — hyresavtal påminner INTE automatiskt
  const safetyChecks: Array<{ field: 'sbaNextCheck' | 'ovkNextCheck' | 'elevatorNextCheck'; label: string }> = [
    { field: 'sbaNextCheck', label: 'SBA-kontroll' },
    { field: 'ovkNextCheck', label: 'OVK-besiktning' },
    { field: 'elevatorNextCheck', label: 'Hissbesiktning' },
  ];

  for (const prop of properties) {
    for (const c of safetyChecks) {
      const rawDate = prop[c.field];
      if (!rawDate || !/^\d{4}-\d{2}-\d{2}/.test(rawDate)) continue;
      const targetMs = Date.parse(`${rawDate.slice(0, 10)}T12:00:00Z`);
      if (!Number.isFinite(targetMs)) continue;
      const daysLeft = Math.ceil((targetMs - todayMs) / 86400000);
      if (daysLeft < 0 || daysLeft > 90) continue;
      const bucket = daysLeft <= 30 ? 30 : daysLeft <= 60 ? 60 : 90;
      const dedupeKey = `exp-${prop.id}-${c.field}-${rawDate.slice(0, 10)}-${bucket}`;
      pushAlert({
        refId: prop.id,
        refType: 'property',
        dedupeKey,
        kind: 'expiry',
        recipients,
        text: `Påminnelse (${daysLeft} dgr kvar): ${c.label} för ${prop.name} infaller ${rawDate.slice(0, 10)}.`,
      });
    }

    // Opt-in påminnelse för fastighetens hyresavtal endast om uttryckligen aktiverad
    if (prop.leaseReminderEnabled === true) {
      const leaseDate = prop.leaseReminderDate || prop.noticeDeadline;
      if (leaseDate && /^\d{4}-\d{2}-\d{2}/.test(leaseDate)) {
        const iso = leaseDate.slice(0, 10);
        const targetMs = Date.parse(`${iso}T12:00:00Z`);
        if (Number.isFinite(targetMs)) {
          const daysLeft = Math.ceil((targetMs - todayMs) / 86400000);
          if (daysLeft <= 30) {
            const bucket = daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : '30';
            pushAlert({
              refId: prop.id,
              refType: 'property',
              dedupeKey: `exp-lease-${prop.id}-${iso}-${bucket}`,
              kind: 'contract',
              recipients,
              text:
                daysLeft < 0
                  ? `Avtalspåminnelse: Hyresavtal för ${prop.name} passerade påminnelsedatum ${iso}.`
                  : daysLeft === 0
                  ? `Avtalspåminnelse idag: Hyresavtal för ${prop.name} (${iso}).`
                  : `Avtalspåminnelse (${daysLeft} dgr kvar): Hyresavtal för ${prop.name} (${iso}).`,
            });
          }
        }
      }
    }
  }

  // 2. Inventarier (serviceavtal, garanti, livslängd, kontroll)
  const pushDated = (refBase: string, refId: string, rawDate: string | undefined, label: string) => {
    if (!rawDate || !/^\d{4}-\d{2}-\d{2}/.test(rawDate)) return;
    const iso = rawDate.slice(0, 10);
    const targetMs = Date.parse(`${iso}T12:00:00Z`);
    if (!Number.isFinite(targetMs)) return;
    const daysLeft = Math.ceil((targetMs - todayMs) / 86400000);
    if (daysLeft < 0 || daysLeft > 90) return;
    const bucket = daysLeft <= 30 ? 30 : daysLeft <= 60 ? 60 : 90;
    const dedupeKey = `exp-${refBase}-${iso}-${bucket}`;
    pushAlert({
      refId,
      refType: 'property',
      dedupeKey,
      kind: 'expiry',
      recipients,
      text: `Påminnelse (${daysLeft} dgr kvar): ${label} infaller ${iso}.`,
    });
  };
  for (const inst of installations) {
    if (inst.status === 'Utbytt' || inst.status === 'Avvecklad') continue;
    const where = propName.get(inst.propertyId) || 'okänd lokal';
    const wEnd =
      inst.warrantyEnd ||
      (inst.purchaseDate && inst.warrantyMonths
        ? (() => {
            const d = new Date(`${inst.purchaseDate.slice(0, 10)}T00:00:00Z`);
            d.setUTCMonth(d.getUTCMonth() + inst.warrantyMonths!);
            return d.toISOString().slice(0, 10);
          })()
        : undefined);
    pushDated(`${inst.id}-warranty`, inst.propertyId, wEnd, `Garanti för ${inst.system} (${where})`);
    pushDated(`${inst.id}-service`, inst.propertyId, inst.serviceEnd, `Serviceavtal för ${inst.system} (${where})`);
    pushDated(`${inst.id}-eol`, inst.propertyId, inst.eolDate, `Livslängd för ${inst.system} (${where})`);
    pushDated(`${inst.id}-audit`, inst.propertyId, inst.nextAuditDate, `Kontroll av ${inst.system} (${where})`);
  }

  // 3. Avtal: endast opt-in (reminderEnabled === true), aldrig automatiskt på förlängande hyresavtal
  for (const c of contracts) {
    if (c.terminationDate) continue;
    if (c.reminderEnabled !== true) continue;
    const where = (c.propertyIds || []).map((id) => propName.get(id)).filter(Boolean).join(', ');
    const targetPropertyId = c.propertyIds?.[0] || c.id;
    let targetDate = c.reminderDate?.slice(0, 10);
    if (!targetDate && c.endDate && c.noticePeriodMonths) {
      const d = new Date(`${c.endDate.slice(0, 10)}T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - c.noticePeriodMonths);
      targetDate = d.toISOString().slice(0, 10);
    }
    if (!targetDate) targetDate = c.endDate?.slice(0, 10);
    if (!targetDate || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) continue;
    const targetMs = Date.parse(`${targetDate}T12:00:00Z`);
    if (!Number.isFinite(targetMs)) continue;
    const daysLeft = Math.ceil((targetMs - todayMs) / 86400000);
    const windowDays = c.reminderDate ? 7 : 90;
    if (daysLeft > windowDays) continue;
    const bucket = daysLeft < 0 ? 'overdue' : daysLeft === 0 ? 'today' : daysLeft <= 30 ? '30' : '90';
    pushAlert({
      refId: targetPropertyId,
      refType: 'contract',
      dedupeKey: `exp-contract-${c.id}-${targetDate}-${bucket}`,
      kind: 'contract',
      recipients,
      text:
        daysLeft < 0
          ? `Avtalspåminnelse: ${c.title}${where ? ` (${where})` : ''} passerade datum ${targetDate}.`
          : daysLeft === 0
          ? `Avtalspåminnelse idag: ${c.title}${where ? ` (${where})` : ''} (${targetDate}).`
          : `Avtalspåminnelse (${daysLeft} dgr kvar): ${c.title}${where ? ` (${where})` : ''} (${targetDate}).`,
    });
  }

  // 4. Nycklar & taggar: påminnelse vid återlämnings-/spärrdatum eller försening
  for (const k of keys) {
    if (k.archived) continue;
    const lifecycle = resolveKeyLifecycleStatus(k, todayIso);
    if (lifecycle === 'returned' || lifecycle === 'blocked') continue;
    const due = k.returnDueAt?.slice(0, 10);
    if (!due || !/^\d{4}-\d{2}-\d{2}$/.test(due)) continue;
    const targetMs = Date.parse(`${due}T12:00:00Z`);
    if (!Number.isFinite(targetMs)) continue;
    const daysLeft = Math.ceil((targetMs - todayMs) / 86400000);
    if (daysLeft > 7) continue;
    const where = propName.get(k.propertyId) || 'Lokal';
    const holder = k.issuedTo || k.holderName;
    if (daysLeft < 0) {
      pushAlert({
        refId: k.propertyId,
        refType: 'key',
        dedupeKey: `key-${k.id}-overdue-${due}`,
        kind: 'key',
        recipients,
        text: `Försenad ${k.kind.toLowerCase()} ${k.keyNumber} (${holder}, ${where}) – skulle återlämnas/spärras ${due}.`,
      });
    } else if (daysLeft === 0) {
      pushAlert({
        refId: k.propertyId,
        refType: 'key',
        dedupeKey: `key-${k.id}-due-${due}`,
        kind: 'key',
        recipients,
        text: `Återlämning/spärr idag: ${k.kind} ${k.keyNumber} (${holder}, ${where}) förfaller ${due}.`,
      });
    } else {
      pushAlert({
        refId: k.propertyId,
        refType: 'key',
        dedupeKey: `key-${k.id}-soon-${due}`,
        kind: 'key',
        recipients,
        text: `${k.kind} ${k.keyNumber} (${holder}, ${where}) ska återlämnas/spärras om ${daysLeft} dgr (${due}).`,
      });
    }
  }

  // 5. Ärenden: måldatum (dueDate) som närmar sig/passerats och leverantörsuppföljning
  for (const wo of workorders) {
    if (wo.status === 'Klart' || wo.status === 'Stängd') continue;
    const woRecipients = Array.from(
      new Set([wo.assignedTo, ...recipients].filter((name): name is string => Boolean(name && name.trim())))
    );
    if (woRecipients.length === 0) continue;

    // 5a. Måldatum (dueDate)
    const due = wo.dueDate?.slice(0, 10);
    if (due && /^\d{4}-\d{2}-\d{2}$/.test(due)) {
      const targetMs = Date.parse(`${due}T12:00:00Z`);
      if (Number.isFinite(targetMs)) {
        const daysLeft = Math.ceil((targetMs - todayMs) / 86400000);
        if (daysLeft < 0) {
          pushAlert({
            refId: wo.id,
            refType: 'workorder',
            dedupeKey: `wo-${wo.id}-due-overdue-${due}`,
            kind: 'workorder',
            recipients: woRecipients,
            text: `Förfallet ärende (${Math.abs(daysLeft)} dgr sent): ${wo.caseNo} – ${wo.title} (måldatum ${due}).`,
          });
        } else if (daysLeft <= 3) {
          pushAlert({
            refId: wo.id,
            refType: 'workorder',
            dedupeKey: `wo-${wo.id}-due-soon-${due}`,
            kind: 'workorder',
            recipients: woRecipients,
            text:
              daysLeft === 0
                ? `Måldatum idag: ${wo.caseNo} – ${wo.title}.`
                : `Måldatum om ${daysLeft} dgr: ${wo.caseNo} – ${wo.title} (${due}).`,
          });
        }
      }
    }

    // 5b. Väntar på leverantör / uppföljningsdatum
    const isWaitingVendor =
      Boolean(wo.waitingForVendor) ||
      wo.status === 'Hos leverantör' ||
      (wo.status === 'Väntar' &&
        (Boolean(wo.supplierId) || Boolean(wo.supplierName) || (wo.orders || []).length > 0));
    const vendorDate = (wo.vendorFollowUpDate || (isWaitingVendor ? wo.remindAt : undefined))?.slice(0, 10);
    let emittedVendorFromRemindAt = false;
    if (isWaitingVendor) {
      const supplierLabel = wo.supplierName ? ` (${wo.supplierName})` : '';
      if (vendorDate && /^\d{4}-\d{2}-\d{2}$/.test(vendorDate)) {
        const followMs = Date.parse(`${vendorDate}T12:00:00Z`);
        if (Number.isFinite(followMs)) {
          const daysLeft = Math.ceil((followMs - todayMs) / 86400000);
          if (daysLeft <= 0) {
            emittedVendorFromRemindAt = vendorDate === wo.remindAt?.slice(0, 10);
            pushAlert({
              refId: wo.id,
              refType: 'workorder',
              dedupeKey: `wo-${wo.id}-vendor-${vendorDate}`,
              kind: 'workorder',
              recipients: woRecipients,
              text: `Uppföljning leverantör: ${wo.caseNo} – ${wo.title}${supplierLabel} väntar på återkoppling (${vendorDate}).`,
            });
          }
        }
      } else if (wo.updatedAt && /^\d{4}-\d{2}-\d{2}/.test(wo.updatedAt)) {
        const updatedMs = Date.parse(`${wo.updatedAt.slice(0, 10)}T12:00:00Z`);
        if (Number.isFinite(updatedMs)) {
          const idleDays = Math.floor((todayMs - updatedMs) / 86400000);
          if (idleDays >= 5) {
            pushAlert({
              refId: wo.id,
              refType: 'workorder',
              dedupeKey: `wo-${wo.id}-vendor-stale-${todayIso.slice(0, 7)}`,
              kind: 'workorder',
              recipients: woRecipients,
              text: `Väntar på leverantör (${idleDays} dgr): ${wo.caseNo} – ${wo.title}${supplierLabel}.`,
            });
          }
        }
      }
    }

    // 5c. Manuell påminnelse på ärende (remindAt)
    const remindIso = wo.remindAt?.slice(0, 10);
    if (!emittedVendorFromRemindAt && remindIso && /^\d{4}-\d{2}-\d{2}$/.test(remindIso)) {
      const remMs = Date.parse(`${remindIso}T12:00:00Z`);
      if (Number.isFinite(remMs) && Math.ceil((remMs - todayMs) / 86400000) <= 0) {
        pushAlert({
          refId: wo.id,
          refType: 'workorder',
          dedupeKey: `wo-${wo.id}-remind-${remindIso}`,
          kind: 'workorder',
          recipients: woRecipients,
          text: `Påminnelse ärende: ${wo.caseNo} – ${wo.title} (${remindIso}).`,
        });
      }
    }
  }

  return out;
}







