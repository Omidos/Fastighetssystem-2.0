/**
 * Lokalmodellen.
 *
 * - En lokal har en adress och objektnumret är lokalens nyckel (unikt).
 * - En lokal kan ha flera verksamheter. Kostnadsstället är verksamhetens nyckel:
 *   en verksamhet kan ha flera kostnadsställen, men ett kostnadsställe tillhör bara en verksamhet.
 *   En lokal har därmed flera kostnadsställen genom sina verksamheter.
 * - Passage är aldrig lokalens egenskap. En lokal kan ha flera passagesystem, och varje är en
 *   inventarie (kategori Passagesystem).
 *
 * Samma regler används av servern och demoläget.
 */
import type { CostCenterEntry, Installation, Occupancy, Property } from '../types/index.ts';

const norm = (s: string | undefined) => String(s ?? '').trim();
const key = (s: string | undefined) => norm(s).toUpperCase();

/** Verksamhetens kostnadsställen (primärt först, utan dubbletter). */
export function occupancyCostCenters(o: Pick<Occupancy, 'kstl' | 'costCenters' | 'name'>): CostCenterEntry[] {
  const out: CostCenterEntry[] = [];
  const seen = new Set<string>();
  const add = (code: string | undefined, name?: string) => {
    const c = norm(code);
    if (!c || seen.has(key(c))) return;
    seen.add(key(c));
    out.push({ code: c, name: norm(name) || o.name });
  };
  add(o.kstl, o.costCenters?.find((x) => key(x.code) === key(o.kstl))?.name);
  for (const cc of o.costCenters || []) add(cc.code || (cc as CostCenterEntry & { kstl?: string }).kstl, cc.name);
  return out;
}

/** Alla kostnadsställen i en lokal, genom dess verksamheter, med verksamheten de hör till. */
export function propertyCostCenters(
  occupancies: Occupancy[],
  propertyId: string
): Array<CostCenterEntry & { occupancyId: string; occupancyName: string }> {
  return occupancies
    .filter((o) => o.propertyId === propertyId && !o.endDate)
    .flatMap((o) =>
      occupancyCostCenters(o).map((cc) => ({ ...cc, occupancyId: o.id, occupancyName: o.name }))
    );
}

/** Verksamheten som äger ett kostnadsställe, om någon. */
export function findKstlOwner(occupancies: Occupancy[], code: string, exceptOccupancyId?: string): Occupancy | undefined {
  const k = key(code);
  if (!k) return undefined;
  return occupancies.find(
    (o) => o.id !== exceptOccupancyId && occupancyCostCenters(o).some((cc) => key(cc.code) === k)
  );
}

/**
 * Kostnadsställe-validering.
 * I Fastighetssystem kan samma kostnadsställe delas av flera verksamheter/enheter (t.ex. 6739 på Mathildenborg
 * eller 5139 på Kalkbrottet), så dubbletter tvärs verksamheter tillåts.
 */
export function assertKstlAvailable(
  _occupancies: Occupancy[],
  _data: Pick<Occupancy, 'kstl' | 'costCenters' | 'name'>,
  _exceptOccupancyId?: string
): void {
  // Tillåt delade kostnadsställen mellan verksamheter; dubbletter inom samma verksamhet filtreras i occupancyCostCenters.
}

/** Objektnumret är lokalens nyckel och måste vara unikt. */
export function assertObjectNoAvailable(
  properties: Pick<Property, 'id' | 'objectNo' | 'name'>[],
  objectNo: string | undefined,
  exceptPropertyId?: string
): void {
  const k = key(objectNo);
  if (!k) return;
  const owner = properties.find((p) => p.id !== exceptPropertyId && key(p.objectNo) === k);
  if (owner) throw new Error(`Objektnummer ${norm(objectNo)} används redan av lokalen ${owner.name}.`);
}

/**
 * Vilken verksamhet och vilket kostnadsställe ett ärende hör till.
 * Har lokalen bara en verksamhet väljs den automatiskt. Anges ett kostnadsställe som inte hör till
 * verksamheten används verksamhetens primära.
 */
export function resolveOccupancyAndKstl(
  occupancies: Occupancy[],
  propertyId: string,
  requestedOccupancyId?: string,
  requestedKstl?: string
): { occupancyId?: string; kstl: string } {
  const active = occupancies.filter((o) => o.propertyId === propertyId && !o.endDate);
  let occ = requestedOccupancyId ? active.find((o) => o.id === requestedOccupancyId) : undefined;
  if (!occ && requestedKstl) occ = active.find((o) => occupancyCostCenters(o).some((c) => key(c.code) === key(requestedKstl)));
  if (!occ && active.length === 1) occ = active[0];
  if (!occ) return { kstl: norm(requestedKstl) };
  const codes = occupancyCostCenters(occ).map((c) => c.code);
  const kstl = requestedKstl && codes.some((c) => key(c) === key(requestedKstl)) ? norm(requestedKstl) : codes[0] || '';
  return { occupancyId: occ.id, kstl };
}

/** Passagesystemen i en lokal (aktiva eller planerade). Passage är alltid inventarier. */
export function passageSystemsOf(installations: Installation[], propertyId: string): string[] {
  const kinds = new Set(['Passagesystem', 'Porttelefon', 'Kodlås']);
  return Array.from(
    new Set(
      installations
        .filter(
          (i) =>
            i.propertyId === propertyId &&
            kinds.has(i.kind) &&
            ['Aktiv', 'Pågående installation', 'Planerad'].includes(i.status)
        )
        .map((i) => norm(i.system))
        .filter(Boolean)
    )
  );
}

const PASSAGE_KINDS = new Set([
  'Passagesystem',
  'Porttelefon',
  'Kodlås',
  'Mekaniskt (nycklar)',
]);
const ALARM_KINDS = new Set(['Larm', 'Larmcentral', 'Kameror & CCTV']);

/** Klassificerar en inventarie som Passage eller Larm (annars null). */
export function classifyPassageOrAlarm(
  inst: Pick<Installation, 'kind' | 'system' | 'customFields'>
): 'passage' | 'alarm' | null {
  if (PASSAGE_KINDS.has(inst.kind)) return 'passage';
  if (ALARM_KINDS.has(inst.kind)) return 'alarm';
  const kindLow = norm(inst.kind).toLowerCase();
  const sys = norm(inst.system).toLowerCase();
  const combined = `${kindLow} ${sys}`;
  if (/(rco|aptus|assa|arx|passage|porttelefon|kodlås|hotellås|tagg)/.test(combined)) return 'passage';
  if (/(larm|inbrott|överfall)/.test(combined)) return 'alarm';
  const cf = inst.customFields;
  if (cf && (cf.alarm || cf.alarmTransmitter || cf.alarmModel || cf.hwId)) return 'alarm';
  return null;
}

/** Validerar externa länkar (exempel.se / Teams) — tillåter endast http/https. */
export function sanitizeExternalUrl(raw?: string): string {
  const s = norm(raw);
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (!s.includes(':') && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(s)) return `https://${s}`;
  return '';
}

// Officiella sidor från Exempelkommunens sitemap (exempel.se)
const EXEMPEL_BOENDE_BASE = 'https://exempel.se/Vard--och-omsorgsboenden-i-Exempel/Alla-vard--och-omsorgsboenden/';
const EXEMPEL_BOENDE_SLUGS = [] as string[];

const EXEMPEL_MOTESPLATS_SENIOR_BASE = 'https://exempel.se/Motesplatser-for-seniorer/';
const EXEMPEL_MOTESPLATS_VUXNA_BASE = 'https://exempel.se/Motesplatser-for-vuxna-med-psykisk-ohalsa/';
const EXEMPEL_MOTESPLATS_ENTRIES: ReadonlyArray<{ slug: string; key: string; base: string; requirePrefix?: boolean }> = [];

const toMatchKey = (raw?: string): string =>
  norm(raw)
    .toLowerCase()
    .replace(/[åä]/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/é/g, 'e')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const BOENDE_MATCHERS = [...EXEMPEL_BOENDE_SLUGS]
  .map((slug) => ({ slug, key: toMatchKey(slug), url: `${EXEMPEL_BOENDE_BASE}${slug}.html` }))
  .sort((a, b) => b.key.length - a.key.length);

const hasWholeTerm = (haystack: string, needle: string): boolean => {
  if (!haystack || !needle) return false;
  if (haystack === needle) return true;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^| )${escaped}(?:s|en|et)?(?: |$)`).test(haystack);
};

const NON_BOENDE_RE = /\b(hemtjanst|hemsjukvard|motesplats|dagverksamhet|korttid|kontor|administration|gemensam|kok|lokalvards|hsl|rehab)\b/;

/** Matchar verksamhets- eller fastighetsnamn mot officiell exempel.se-sida (boenden & mötesplatser). */
export function resolveExempelSeUrl(occupancyName?: string, propertyName?: string): string {
  const occKey = toMatchKey(occupancyName);
  const propKey = toMatchKey(propertyName);
  const isMotesplats = occKey.includes('motesplats');

  for (const mp of EXEMPEL_MOTESPLATS_ENTRIES) {
    if (mp.requirePrefix && !isMotesplats) continue;
    if (hasWholeTerm(occKey, mp.key) || (isMotesplats && hasWholeTerm(propKey, mp.key))) {
      return `${mp.base}${mp.slug}.html`;
    }
  }

  for (const b of BOENDE_MATCHERS) {
    if (hasWholeTerm(occKey, b.key)) return b.url;
  }

  if (propKey && !NON_BOENDE_RE.test(occKey)) {
    for (const b of BOENDE_MATCHERS) {
      if (hasWholeTerm(propKey, b.key)) return b.url;
    }
  }

  return '';
}

type ImportedCostCenter = CostCenterEntry & { id?: string; kstl?: string };

type LegacyProperty = Property & {
  kstl?: string;
  costCenterIds?: string[];
  costCenters?: ImportedCostCenter[];
  accessSystem?: string;
};

export interface LokalMigrationResult {
  properties: Property[];
  occupancies: Occupancy[];
  createdOccupancies: number;
  /** Kostnadsställen på lokalen som redan tillhörde en annan verksamhet och därför inte skapades om. */
  skipped: Array<{ propertyId: string; code: string; owner: string }>;
}

const GENERIC_NAMES = new Set(['', 'primärt kostnadsställe', 'verksamhet', 'kostnadsställe']);
const GENERIC_CONTACTS = new Set(['', 'kontaktperson', 'verksamhetskontakt', '-', '–']);

const isRealContact = (v: string | undefined): boolean => {
  const s = norm(v);
  return Boolean(s && !GENERIC_CONTACTS.has(s.toLowerCase()));
};

/**
 * Migrering & databasstädning (idempotent):
 * 1. Kostnadsställen som låg direkt på lokalen blir verksamheter och accessSystem tas bort.
 * 2. Fasta lokaltyper (facilityType) rensas från Fastighet (fastigheten har bara benämning).
 * 3. Felplacerade kontaktpersoner på verksamhet/fastighet flyttas till fastighetens Förvaltare (propertyManager).
 * 4. Personfält (contactName, contactPhone, contactEmail, sectionManager, orderer) rensas från Verksamhet.
 * 5. Dubbletter där businessBranch/facilityType/unit upprepar verksamhetens namn tas bort.
 */
export function migrateLokalModel(properties: Property[], occupancies: Occupancy[]): LokalMigrationResult {
  const occs = [...occupancies];
  const skipped: LokalMigrationResult['skipped'] = [];
  let created = 0;

  // Samla eventuell felplacerad förvaltare från verksamheterna per fastighet innan personfält rensas
  const occContactByProp = new Map<string, { name?: string; phone?: string; email?: string }>();
  for (const o of occs) {
    if (!o.propertyId) continue;
    const prev = occContactByProp.get(o.propertyId) || {};
    if (!prev.name && isRealContact(o.contactName)) prev.name = norm(o.contactName);
    if (!prev.phone && norm(o.contactPhone)) prev.phone = norm(o.contactPhone);
    if (!prev.email && norm(o.contactEmail)) prev.email = norm(o.contactEmail);
    if (prev.name || prev.phone || prev.email) occContactByProp.set(o.propertyId, prev);
  }

  const outProps = properties.map((p0) => {
    const p = p0 as LegacyProperty;
    const entries: CostCenterEntry[] = [];
    const seen = new Set<string>();
    const add = (code: string | undefined, name?: string) => {
      const c = norm(code);
      if (!c || seen.has(key(c))) return;
      seen.add(key(c));
      entries.push({ code: c, name: norm(name) });
    };
    if ('kstl' in p || 'costCenters' in p) {
      for (const cc of p.costCenters || []) {
        // En registerpost med id och kstl under fastigheten är en sammanställning,
        // inte ett besked om att det finns en ny verksamhet på adressen.
        if (cc.id && cc.kstl && p.costCenterIds?.includes(cc.id)) continue;
        add(cc.code, cc.name);
      }
      add(p.kstl, p.costCenters?.find((x) => key(x.code) === key(p.kstl))?.name);
    }

    for (const e of entries) {
      const owner = findKstlOwner(occs, e.code);
      if (owner) {
        if (owner.propertyId !== p.id) skipped.push({ propertyId: p.id, code: e.code, owner: owner.name });
        continue;
      }
      const generic = GENERIC_NAMES.has(e.name.toLowerCase());
      const sameName = occs.some((o) => o.propertyId === p.id && o.name.toLowerCase() === (e.name || p.name).toLowerCase());
      const name = generic ? (sameName ? `${p.name} (${e.code})` : p.name) : sameName ? `${e.name} (${e.code})` : e.name;
      occs.push({
        id: `occ-mig-${p.id}-${e.code}`.replace(/\s+/g, '-'),
        propertyId: p.id,
        name,
        typeText: undefined,
        kstl: e.code,
        costCenters: [{ code: e.code, name }],
        startDate: undefined,
        endDate: null,
        history: [
          {
            date: new Date().toISOString().slice(0, 10),
            text: 'Skapad från kostnadsställe som låg direkt på lokalen',
          },
        ],
      });
      created += 1;
    }

    const fromOcc = occContactByProp.get(p.id);
    const propManager =
      norm(p.propertyManager) ||
      (isRealContact(p.contactPerson) ? norm(p.contactPerson) : '') ||
      fromOcc?.name ||
      undefined;
    const propManagerPhone =
      norm(p.propertyManagerPhone) || norm(p.contactPhone) || fromOcc?.phone || undefined;
    const propManagerEmail =
      norm(p.propertyManagerEmail) || norm(p.contactEmail) || fromOcc?.email || undefined;

    const {
      kstl: _k,
      costCenters: _c,
      accessSystem: _a,
      facilityType: _ft,
      contactPerson: _cp,
      contactEmail: _ce,
      contactPhone: _cph,
      ...rest
    } = p;

    const isPublicWebUrl = (u: string | undefined) =>
      Boolean(u && /^https?:\/\/(www\.)?(exempel\.se|exempel\.se|exempel\.se)/i.test(u.trim()));
    const rawSp = norm(p.sharepointUrl);
    const rawWeb = norm(p.websiteUrl);
    const nextWebsiteUrl = rawWeb || (isPublicWebUrl(rawSp) ? rawSp : undefined);
    const nextSharepointUrl = rawSp && !isPublicWebUrl(rawSp) ? rawSp : undefined;

    return {
      ...rest,
      websiteUrl: nextWebsiteUrl,
      sharepointUrl: nextSharepointUrl,
      propertyManager: propManager,
      propertyManagerPhone: propManagerPhone,
      propertyManagerEmail: propManagerEmail,
    } as Property;
  });

  const propNameById = new Map<string, string>(outProps.map((p) => [p.id, p.name]));

  // Städning av verksamheter: ta bort dubbletter mot occ.name, ta bort personfält och fyll officiell exempel.se-länk
  const cleanOccs = occs.map((o) => {
    const cleanName = norm(o.name);
    const lowName = cleanName.toLowerCase();
    const dedup = (v: string | undefined) => {
      const s = norm(v);
      if (!s || s.toLowerCase() === lowName) return undefined;
      return s;
    };
    const nextBranch = dedup(o.businessBranch);
    const nextFt = dedup(o.facilityType);
    const nextUnit = dedup(o.unit);
    const existingWeb = sanitizeExternalUrl(o.websiteUrl);
    const resolvedWeb = existingWeb || resolveExempelSeUrl(cleanName, propNameById.get(o.propertyId)) || undefined;
    const {
      contactName: _cn,
      contactPhone: _cp,
      contactEmail: _ce,
      sectionManager: _sm,
      orderer: _ord,
      ...restOcc
    } = o;
    return {
      ...restOcc,
      name: cleanName,
      websiteUrl: resolvedWeb,
      businessBranch: nextBranch,
      facilityType:
        nextFt && nextBranch && nextFt.toLowerCase() === nextBranch.toLowerCase() ? undefined : nextFt,
      unit:
        nextUnit &&
        ((nextBranch && nextUnit.toLowerCase() === nextBranch.toLowerCase()) ||
          (nextFt && nextUnit.toLowerCase() === nextFt.toLowerCase()))
          ? undefined
          : nextUnit,
    } as Occupancy;
  });

  return { properties: outProps, occupancies: cleanOccs, createdOccupancies: created, skipped };
}

/**
 * Importerat kostnadsställe för en lokal: kostnadsstället hör till en verksamhet.
 * - Finns det redan på en verksamhet i lokalen händer inget.
 * - Tillhör det en verksamhet i en annan lokal avvisas det (nyckeln är unik) och en varning returneras.
 * - Har lokalen exakt en verksamhet läggs det till på den. Annars skapas en ny verksamhet.
 */
export function attachKstlToProperty(
  occupancies: Occupancy[],
  property: Pick<Property, 'id' | 'name' | 'facilityType'>,
  rawCode: string,
  newOccupancyId: string
): { occupancies: Occupancy[]; warning?: string; created: boolean } {
  const code = norm(rawCode);
  if (!code) return { occupancies, created: false };
  const owner = findKstlOwner(occupancies, code);
  if (owner) {
    return owner.propertyId === property.id
      ? { occupancies, created: false }
      : { occupancies, created: false, warning: `Kostnadsstället ${code} tillhör redan verksamheten ${owner.name}.` };
  }
  const active = occupancies.filter((o) => o.propertyId === property.id && !o.endDate);
  if (active.length === 1) {
    const only = active[0];
    const merged = occupancyCostCenters({ ...only, costCenters: [...(only.costCenters || []), { code, name: only.name }] });
    return {
      occupancies: occupancies.map((o) =>
        o.id === only.id ? { ...o, kstl: o.kstl || code, costCenters: merged } : o
      ),
      created: false,
    };
  }
  const name = active.length === 0 ? property.name : `${property.name} (${code})`;
  const created: Occupancy = {
    id: newOccupancyId,
    propertyId: property.id,
    name,
    facilityType: property.facilityType,
    kstl: code,
    costCenters: [{ code, name }],
    endDate: null,
    history: [{ date: new Date().toISOString().slice(0, 10), text: 'Skapad vid import av lokal med kostnadsställe' }],
  };
  return { occupancies: [...occupancies, created], created: true };
}
