import {
  BoundaryParty,
  BoundaryRule,
  CostCenterEntry,
  Installation,
  InstallationKind,
  InstallationStatus,
  MasterExcelImportReport,
  Occupancy,
  Property,
  PurchaseItem,
  Supplier,
} from '../types/index.ts';
import type { ExportSheetInput } from './xlsxHelper.ts';
import { readPropertyDesignation } from './propertyDesignation.ts';

export const MASTER_EXCEL_SHEET_NAME = 'FASTIGHET_Master';

export const MASTER_EXCEL_HEADERS = [
  // Lokaler (nyckel: Objektnummer)
  'Objektnummer',
  'Benämning',
  'Adress',
  'Postadress',
  'Kommun',
  'Fastighetsbeteckning',
  'Fastighetsägare',
  'Förvaltare',
  'Telefon_Förvaltare',
  'Epost_Förvaltare',
  'Felanmälan_Hyresvärd',
  'Yta_m2',
  'Lägenheter_st',
  'Avtalsnummer',
  'Avtalstid',
  'Uppsägningstid',
  'Säg_upp_senast',
  'Anteckningar_Lokal',
  // Verksamheter (nyckel: Kostnadsställe)
  'Kostnadsställe',
  'Verksamhet',
  'Verksamhetsgren',
  'Webblänk_exempel_se',
  'Teams_länk',
  'Yta_Verksamhet',
  'Lägenheter_Verksamhet',
  // Inventarier — Passagesystem
  'Passagesystem',
  'Passage_Status',
  'Taggtyp',
  'Central_Switch',
  'Central_IP',
  'MAC_adress',
  'Port',
  'Taggläsare',
  'Centralenhet',
  'UPS',
  'Besökt',
  'Prio',
  'Datum_install',
  'Anbud',
  'Ritningar',
  'Personal',
  'Serviceavtal',
  'Säkerhetsleverantör',
  'Kontakt_Säkerhetsleverantör',
  'Leverantör_Tel_Email',
  'Passage_Anteckningar',
  // Inventarier — Larm
  'Larm',
  'Larmsändare',
  'HW_ID',
  'Larmmodell',
  'Teknologi',
  'Integration',
  // Inventarier — Brand, Porttelefon, Medicinskåp, Offline-dörrar
  'Brand_SBA',
  'Porttelefon',
  'Medicinskåp',
  'Offline_dörrar',
  'Lägenheter_Hotellås',
  // Gränsdragning & Styrande dokument
  'Gränsdragningslista',
  'Gränsdragning_Ansvar',
  'Styrande_Funktionsprogram',
  'SharePoint_Teams_Fil',
  // Beställningar (summering per lokal/kstl)
  'Beställningar_Antal',
  'Beställningar_Summa_SEK',
  'Beställningar_Senaste',
] as const;

export function cleanCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

export function normalizeKeyText(s: string): string {
  return cleanCell(s)
    .toLowerCase()
    .replace(/å/g, 'a')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/[^a-z0-9]/g, '');
}

export function normalizeAddressKey(addr: string): string {
  return cleanCell(addr)
    .toLowerCase()
    .replace(/\b(exempelstaden|exempel|limhamn|oxie|bunkeflostrand|tygelsjö|klagshamn)\b/g, '')
    .replace(/\b\d{3}\s?\d{2}\b/g, '')
    .replace(/grägnesberg/g, 'grangesberg')
    .replace(/hoghögsg/g, 'hohogsg')
    .replace(/bulltorftav/g, 'bulltoftav')
    .replace(/bultoftav/g, 'bulltoftav')
    .replace(/vägen(?=\b|\d)/g, 'v')
    .replace(/väg(?=\b|\d)/g, 'v')
    .replace(/gatan(?=\b|\d)/g, 'g')
    .replace(/([a-zåäö])g\.?\s+(?=\d)/g, '$1g')
    .replace(/([a-zåäö])v\.?\s+(?=\d)/g, '$1v')
    .replace(/å/g, 'a')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/[^a-z0-9]/g, '');
}

export function isPlaceholderObjectNo(val: string): boolean {
  const s = cleanCell(val).toUpperCase();
  if (!s) return true;
  if (s === '-' || s === '—' || s === 'SAKNAS' || s === 'N/A' || s === 'EJ ANGIVET') return true;
  if (/^U0?_?SAKNA\d*$/.test(s)) return true;
  if (/^ODEF\d*$/.test(s)) return true;
  return false;
}

export function isSaknasObjectNo(val: string): boolean {
  return /^SAKNAS\d+$/i.test(cleanCell(val));
}

export function parseAreaNumber(val: string): number {
  const s = cleanCell(val);
  if (!s) return 0;
  // Handle comma-separated area lists like "2454,2946" -> take max/latest or parse Swedish decimal
  if (/^\d+\s*,\s*\d{3,}$/.test(s)) {
    const nums = s
      .split(',')
      .map((x) => Number(x.replace(/[^\d.]/g, '')))
      .filter((n) => Number.isFinite(n) && n > 0);
    return nums.length > 0 ? Math.max(...nums) : 0;
  }
  const cleaned = s.replace(/\s+/g, '').replace(',', '.').replace(/[^\d.]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export function parseIntSafe(val: string): number | undefined {
  const s = cleanCell(val);
  if (!s) return undefined;
  const m = s.match(/\d+/);
  if (!m) return undefined;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : undefined;
}

export function normalizeDateStr(val: string): string {
  const s = cleanCell(val);
  if (!s) return '';
  // ISO timestamp "2027-01-01 00:00:00"
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (iso) return iso[1];
  // US M/D/YYYY from Excel CSV e.g. "8/18/2025" or "4/30/2026"
  const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    const m = mdy[1].padStart(2, '0');
    const d = mdy[2].padStart(2, '0');
    return `${mdy[3]}-${m}-${d}`;
  }
  return s;
}

export function parseKstlList(raw: string, occName?: string): CostCenterEntry[] {
  const s = cleanCell(raw);
  if (!s) return [];
  const parts = s
    .split(/[,;/\s]+/)
    .map((p) => p.trim())
    .filter((p) => /^\d{3,8}$/.test(p) || /^[A-Za-z0-9_-]{3,12}$/.test(p));
  const seen = new Set<string>();
  const entries: CostCenterEntry[] = [];
  for (const code of parts) {
    const k = code.toUpperCase();
    if (seen.has(k)) continue;
    seen.add(k);
    entries.push({ code, name: occName || '' });
  }
  return entries;
}

export function mapPassageStatus(statusRaw: string, systemRaw: string): InstallationStatus {
  const s = `${cleanCell(statusRaw)} ${cleanCell(systemRaw)}`.toLowerCase();
  if (/trasig|fungerar ej|ur drift/.test(s)) return 'Ur drift';
  if (/pågående|installeras|monteras/.test(s)) return 'Pågående installation';
  if (/planera|kommande|anbud/.test(s)) return 'Planerad';
  if (/avveckla|flyttar ut|utbytt/.test(s)) return 'Avvecklad';
  return 'Aktiv';
}

export function parseBoundaryParty(text: string): BoundaryParty {
  const s = cleanCell(text).toLowerCase();
  if (!s) return 'Oklart';
  if (/hyresvärd|\bhv\b|fastighetsägare/.test(s)) return 'Fastighetsägaren';
  if (/verksamhet/.test(s)) return 'Verksamheten';
  if (/hyresgäst|lokalnyttjare/.test(s)) return 'Hyresgästen';
  if (/gemensam/.test(s)) return 'Gemensamt';
  return 'Oklart';
}

/**
 * Skapar en enda Master-Excelflik (FASTIGHET_Master) med en rad per verksamhet och lokal
 * och samtliga sammanslagna fält (Lokaler, Verksamheter, Inventarier per systemtyp,
 * Gränsdragning och Beställnings-sammanfattning).
 */
export function buildMasterExcelSheet(params: {
  properties: Property[];
  occupancies: Occupancy[];
  installations: Installation[];
  boundaries?: BoundaryRule[];
  purchases?: PurchaseItem[];
}): ExportSheetInput {
  const { properties, occupancies, installations, boundaries = [], purchases = [] } = params;

  const occsByProp = new Map<string, Occupancy[]>();
  for (const occ of occupancies) {
    const arr = occsByProp.get(occ.propertyId) || [];
    arr.push(occ);
    occsByProp.set(occ.propertyId, arr);
  }

  const instsByProp = new Map<string, Installation[]>();
  for (const ins of installations) {
    const arr = instsByProp.get(ins.propertyId) || [];
    arr.push(ins);
    instsByProp.set(ins.propertyId, arr);
  }

  const boundsByProp = new Map<string, BoundaryRule[]>();
  for (const b of boundaries) {
    const arr = boundsByProp.get(b.propertyId) || [];
    arr.push(b);
    boundsByProp.set(b.propertyId, arr);
  }

  const purchByProp = new Map<string, PurchaseItem[]>();
  for (const p of purchases) {
    if (!p.propertyId) continue;
    const arr = purchByProp.get(p.propertyId) || [];
    arr.push(p);
    purchByProp.set(p.propertyId, arr);
  }

  const pickInstallation = (
    propInsts: Installation[],
    occ: Occupancy | null,
    kinds: InstallationKind[]
  ): Installation | undefined => {
    const matchingKind = propInsts.filter((i) => kinds.includes(i.kind));
    if (matchingKind.length === 0) return undefined;
    if (occ) {
      const exactOcc = matchingKind.find(
        (i) =>
          (i.occupancyId && i.occupancyId === occ.id) ||
          (occ.kstl && i.kstl && i.kstl === occ.kstl)
      );
      if (exactOcc) return exactOcc;
    }
    return matchingKind[0];
  };

  const sortedProps = [...properties].sort((a, b) =>
    (a.objectNo || a.name).localeCompare(b.objectNo || b.name, 'sv')
  );

  const rows: Array<Array<string | number | boolean | null | undefined>> = [];

  for (const prop of sortedProps) {
    const propOccs = occsByProp.get(prop.id) || [];
    const propInsts = instsByProp.get(prop.id) || [];
    const propBounds = boundsByProp.get(prop.id) || [];
    const propPurchases = purchByProp.get(prop.id) || [];

    const nonSbaBound = propBounds.find((b) => !/brand|sba/i.test(b.area));
    const sbaBound = propBounds.find((b) => /brand|sba/i.test(b.area));

    const rowTargets: Array<Occupancy | null> =
      propOccs.length > 0 ? propOccs : [null];

    for (const occ of rowTargets) {
      const occKstl =
        occ?.kstl ||
        (occ?.costCenters || [])
          .map((c) => c.code)
          .filter(Boolean)
          .join(', ') ||
        '';

      const passage = pickInstallation(propInsts, occ, ['Passagesystem', 'Kodlås', 'Mekaniskt (nycklar)']);
      const alarm = pickInstallation(propInsts, occ, ['Larm', 'Larmcentral']);
      const brand = pickInstallation(propInsts, occ, ['Brandskydd']);
      const intercom = pickInstallation(propInsts, occ, ['Porttelefon']);
      const medCab = pickInstallation(propInsts, occ, ['Medicinskåp']);
      const offlineDoors = pickInstallation(propInsts, occ, ['Dörrar & dörrautomatik']);

      const pCf = passage?.customFields || {};
      const aCf = alarm?.customFields || {};
      const oCf = offlineDoors?.customFields || {};

      // Match purchases for this occupancy/kstl if available, else property-level
      const matchedPurchases =
        occKstl && propPurchases.some((p) => p.kstl === occKstl)
          ? propPurchases.filter((p) => p.kstl === occKstl)
          : propPurchases;
      const purchaseSum = matchedPurchases.reduce((acc, p) => acc + (Number(p.amountSek) || 0), 0);
      const latestPurchase = matchedPurchases
        .map((p) => p.date)
        .filter(Boolean)
        .sort()
        .pop() || '';

      const brandText =
        brand?.note ||
        brand?.system ||
        prop.sbaNote ||
        sbaBound?.note ||
        '';

      const intercomText =
        intercom?.intercomNo ||
        intercom?.system ||
        passage?.intercomNo ||
        '';

      const medCabText =
        medCab?.note ||
        medCab?.system ||
        pCf.medicineCabinet ||
        '';

      const offlineDoorsText =
        offlineDoors?.note ||
        offlineDoors?.system ||
        pCf.offlineDoors ||
        '';

      const hotelLocksText =
        oCf.hotelLocks ||
        pCf.hotelLocks ||
        '';

      rows.push([
        // Lokaler
        prop.objectNo || '',
        prop.name || '',
        prop.address || '',
        prop.postalAddress || '',
        prop.municipality || 'Exempelstaden',
        readPropertyDesignation(prop),
        prop.landlord || '',
        prop.propertyManager || '',
        prop.propertyManagerPhone || prop.landlordPhone || '',
        prop.propertyManagerEmail || '',
        prop.faultReportEmail || '',
        prop.totalAreaM2 || prop.areaSqm || '',
        prop.apartmentsCount ?? '',
        prop.contractNumber || '',
        prop.contractTerm || '',
        prop.noticePeriod || '',
        prop.noticeDeadline || '',
        prop.note || '',
        // Verksamheter
        occKstl,
        occ?.name || '',
        occ?.businessBranch && occ.businessBranch.toLowerCase() !== (occ.name || '').toLowerCase()
          ? occ.businessBranch
          : '',
        occ?.websiteUrl || '',
        occ?.teamsUrl || '',
        occ?.areaText || '',
        occ?.apartmentsCount ?? '',
        // Passagesystem
        passage?.system || '',
        passage?.statusText || passage?.status || '',
        pCf.tagType || '',
        pCf.centralSwitch || '',
        passage?.ip || '',
        passage?.mac || '',
        pCf.port || '',
        pCf.tagReaders || '',
        pCf.centralUnit || '',
        pCf.ups || '',
        pCf.visitedDate || '',
        pCf.priority || '',
        passage?.startDate || pCf.installDate || '',
        pCf.tender || '',
        pCf.drawings || '',
        pCf.staffCount || '',
        passage?.serviceNo || pCf.serviceAgreement || '',
        passage?.supplier || alarm?.supplier || '',
        pCf.securityContact || '',
        pCf.supplierTelEmail || '',
        passage?.note || '',
        // Larm
        alarm?.system || pCf.alarm || '',
        aCf.alarmTransmitter || pCf.alarmTransmitter || '',
        alarm?.serial || aCf.hwId || pCf.hwId || '',
        alarm?.model || aCf.alarmModel || pCf.alarmModel || '',
        aCf.technology || pCf.technology || '',
        aCf.integration || pCf.integration || '',
        // Brand, Porttelefon, Medicinskåp, Offline-dörrar
        brandText,
        intercomText,
        medCabText,
        offlineDoorsText,
        hotelLocksText,
        // Gränsdragning & Styrande dokument
        prop.boundaryList || nonSbaBound?.area || '',
        prop.boundaryResponsibility || nonSbaBound?.note || '',
        prop.governingProgram || '',
        prop.sharepointUrl || '',
        // Beställningar
        matchedPurchases.length > 0 ? matchedPurchases.length : '',
        purchaseSum > 0 ? Math.round(purchaseSum) : '',
        latestPurchase,
      ]);
    }
  }

  return {
    name: MASTER_EXCEL_SHEET_NAME,
    headers: [...MASTER_EXCEL_HEADERS],
    rows,
    moneyCols: [MASTER_EXCEL_HEADERS.indexOf('Beställningar_Summa_SEK')],
  };
}

/** Identifierar om kolumnrubrikerna tillhör Master-Excel-formatet (FASTIGHET_Master eller kompatibel masterfil). */
export function isMasterExcelHeaders(headers: string[]): boolean {
  const norm = new Set(headers.map((h) => normalizeKeyText(h)));
  const hasObj = norm.has('objektnummer') || norm.has('objeknr') || norm.has('objektnr');
  const hasNameOrAddr = norm.has('benamning') || norm.has('adress');
  const hasMasterSignals =
    norm.has('kostnadsstalle') ||
    norm.has('passagesystem') ||
    norm.has('brandsba') ||
    norm.has('gransdragningslista') ||
    norm.has('enhetsnyckel') ||
    norm.has('larmsandare');
  return hasObj && hasNameOrAddr && hasMasterSignals;
}

const HEADER_ALIASES: Record<string, string[]> = {
  objectNo: ['objektnummer', 'objeknr', 'objektnr', 'objekt'],
  name: ['benamning', 'lokal', 'fastighet', 'fastighetsnamn'],
  address: ['adress', 'gatuadress'],
  postalAddress: ['postadress'],
  municipality: ['kommun', 'ort'],
  propertyDesignation: ['fastighetsbeteckning'],
  landlord: ['fastighetsagare', 'hyresvard', 'agare'],
  propertyManager: ['forvaltare'],
  propertyManagerPhone: ['telefonforvaltare'],
  propertyManagerEmail: ['epostforvaltare'],
  faultReportEmail: ['felanmalanhyresvard', 'felanmalan'],
  totalAreaM2: ['ytam2', 'yta', 'area'],
  apartmentsCount: ['lagenheterst', 'lagenheter'],
  contractNumber: ['avtalsnummer', 'avtalsnr'],
  contractTerm: ['avtalstid', 'avtal'],
  noticePeriod: ['uppsagningstid'],
  noticeDeadline: ['saguppsenast'],
  propertyNote: ['anteckningarlokal', 'anteckningar', 'antec'],
  kstl: ['kostnadsstalle', 'kstl'],
  verksamhet: ['verksamhet'],
  businessBranch: ['verksamhetsgren'],
  facilityType: ['verksamhetstyp', 'boendeform'],
  contactPerson: ['kontaktperson'],
  contactPhone: ['telefon'],
  contactEmail: ['epostkontakt', 'epost'],
  websiteUrl: ['webblankexempelse', 'webblank', 'hemsida', 'exempelse'],
  teamsUrl: ['teamslank', 'teams'],
  occAreaText: ['ytaverksamhet'],
  occApartmentsCount: ['lagenheterverksamhet'],
  passageSystem: ['passagesystem', 'passage'],
  passageStatus: ['passagestatus', 'status'],
  tagType: ['taggtyp'],
  centralSwitch: ['centralswitch'],
  centralIp: ['centralip'],
  mac: ['macadress'],
  port: ['port'],
  tagReaders: ['tagglasare'],
  centralUnit: ['centralenhet'],
  ups: ['ups'],
  visitedDate: ['besokt'],
  priority: ['prio'],
  installDate: ['datuminstall'],
  tender: ['anbud'],
  drawings: ['ritningar'],
  staffCount: ['personal'],
  serviceAgreement: ['serviceavtal'],
  securitySupplier: ['sakerhetsleverantor', 'leverantor'],
  securityContact: ['kontaktsakerhetsleverantor', 'kontaktleverantor'],
  supplierTelEmail: ['leverantortelemail', 'leverantortelochemail'],
  passageNote: ['passageanteckningar'],
  alarm: ['larm'],
  alarmTransmitter: ['larmsandare'],
  hwId: ['hwid'],
  alarmModel: ['larmmodell'],
  technology: ['teknologi'],
  integration: ['integration'],
  brandSba: ['brandsba', 'brand', 'sba'],
  intercom: ['porttelefon'],
  medicineCabinet: ['medicinskap'],
  offlineDoors: ['offlinedorrar'],
  hotelLocks: ['lagenheterhotellas', 'lagnheterhotellas'],
  boundaryList: ['gransdragningslista'],
  boundaryResponsibility: ['gransdragningansvar'],
  governingProgram: ['styrandefunktionsprogram'],
  sharepointUrl: ['sharepointteamsfil'],
};

function buildColLookup(headers: string[]): Record<string, number> {
  const normHeaders = headers.map((h) => normalizeKeyText(h));
  const map: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) {
      const idx = normHeaders.indexOf(alias);
      if (idx !== -1) {
        map[field] = idx;
        break;
      }
    }
  }
  return map;
}

function mergeNonEmpty<T extends string | undefined>(current: T, incoming: string): T {
  const clean = cleanCell(incoming);
  return (clean || current || '') as T;
}

export function importMasterExcelIntoState(params: {
  headers: string[];
  rows: string[][];
  existing: {
    properties: Property[];
    occupancies: Occupancy[];
    installations: Installation[];
    boundaries: BoundaryRule[];
    suppliers: Supplier[];
  };
  dryRun?: boolean;
  actorName?: string;
}): {
  properties: Property[];
  occupancies: Occupancy[];
  installations: Installation[];
  boundaries: BoundaryRule[];
  suppliers: Supplier[];
  report: MasterExcelImportReport;
} {
  const { headers, rows, existing, dryRun = false, actorName = 'Master-Excel Import' } = params;
  const col = buildColLookup(headers);
  const get = (row: string[], key: string): string => {
    const idx = col[key];
    return idx !== undefined && idx >= 0 ? cleanCell(row[idx]) : '';
  };

  const now = new Date().toISOString();
  const today = now.slice(0, 10);

  const properties: Property[] = existing.properties.map((p) => ({ ...p }));
  const occupancies: Occupancy[] = existing.occupancies.map((o) => ({
    ...o,
    costCenters: o.costCenters ? o.costCenters.map((c) => ({ ...c })) : undefined,
  }));
  const installations: Installation[] = existing.installations.map((i) => ({
    ...i,
    customFields: i.customFields ? { ...i.customFields } : undefined,
  }));
  const boundaries: BoundaryRule[] = existing.boundaries.map((b) => ({ ...b }));
  const suppliers: Supplier[] = existing.suppliers.map((s) => ({ ...s }));

  // Track highest SaknasXX number
  let maxSaknas = 0;
  for (const p of properties) {
    const m = cleanCell(p.objectNo).match(/^Saknas(\d+)$/i);
    if (m) maxSaknas = Math.max(maxSaknas, Number(m[1]));
  }
  const nextSaknas = () => {
    maxSaknas += 1;
    return `Saknas${String(maxSaknas).padStart(2, '0')}`;
  };

  // Indexes
  const propByObjNo = new Map<string, Property>();
  const propByAddrKey = new Map<string, Property>();
  for (const p of properties) {
    if (p.objectNo && !isPlaceholderObjectNo(p.objectNo)) {
      propByObjNo.set(p.objectNo.toUpperCase(), p);
    }
    const ak = normalizeAddressKey(p.address);
    if (ak) propByAddrKey.set(ak, p);
  }

  const supByKey = new Map<string, Supplier>();
  for (const s of suppliers) {
    supByKey.set(normalizeKeyText(s.company), s);
  }

  const report: MasterExcelImportReport = {
    dryRun,
    rowsProcessed: 0,
    propertiesCreated: 0,
    propertiesUpdated: 0,
    occupanciesCreated: 0,
    occupanciesUpdated: 0,
    installationsCreated: 0,
    installationsUpdated: 0,
    boundariesCreated: 0,
    suppliersCreated: 0,
    autoAssignedObjectNos: [],
    conflictsResolved: [],
    warnings: [],
  };

  const ensureSupplier = (nameRaw: string, contact?: string, telEmail?: string): Supplier | undefined => {
    const name = cleanCell(nameRaw);
    if (!name || name === '-' || /^nej$/i.test(name)) return undefined;
    const key = normalizeKeyText(name);
    const existingSup = supByKey.get(key);
    if (existingSup) {
      if (contact && !existingSup.contactName) existingSup.contactName = contact;
      return existingSup;
    }
    const emailMatch = cleanCell(telEmail).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    const phoneMatch = cleanCell(telEmail).match(/(?:\+46|0)[\d\s-]{6,}/);
    const created: Supplier = {
      id: `sup-m-${suppliers.length + 1}-${key.slice(0, 8)}`,
      company: name,
      scope: 'Säkerhet, Passage & Larm',
      contactName: cleanCell(contact),
      email: emailMatch ? emailMatch[0] : '',
      phone: phoneMatch ? phoneMatch[0].trim() : '',
      framework: false,
    };
    suppliers.push(created);
    supByKey.set(key, created);
    report.suppliersCreated += 1;
    return created;
  };

  for (const row of rows) {
    if (!row || row.every((c) => !cleanCell(c))) continue;
    const rawObjNo = get(row, 'objectNo');
    const name = get(row, 'name');
    const address = get(row, 'address');
    const verksamhet = get(row, 'verksamhet');
    const kstlRaw = get(row, 'kstl');

    if (!name && !address && !rawObjNo && !verksamhet) continue;
    report.rowsProcessed += 1;

    const addrKey = normalizeAddressKey(address);
    const hasRealObjNo = Boolean(rawObjNo && !isPlaceholderObjectNo(rawObjNo));
    let prop: Property | undefined;

    if (hasRealObjNo) {
      const byObj = propByObjNo.get(rawObjNo.toUpperCase());
      if (byObj) {
        const byObjAddrKey = normalizeAddressKey(byObj.address);
        // Check if colliding objectNo on completely different address
        if (addrKey && byObjAddrKey && addrKey !== byObjAddrKey && !byObjAddrKey.includes(addrKey) && !addrKey.includes(byObjAddrKey)) {
          const byAddr = propByAddrKey.get(addrKey);
          if (byAddr) {
            prop = byAddr;
          } else {
            const assigned = nextSaknas();
            report.conflictsResolved.push(
              `Objektnr ${rawObjNo} krockade på olika adresser (${byObj.address} vs ${address}) → ${name || address} fick ${assigned}`
            );
            report.autoAssignedObjectNos.push(`${assigned} (${name || address})`);
            prop = createNewProperty(assigned, true);
          }
        } else {
          prop = byObj;
        }
      }
    }

    if (!prop && addrKey) {
      prop = propByAddrKey.get(addrKey);
      // Upgrade SaknasXX to real objectNo if incoming row has one
      if (prop && hasRealObjNo && (!prop.objectNo || isSaknasObjectNo(prop.objectNo) || isPlaceholderObjectNo(prop.objectNo))) {
        prop.objectNo = rawObjNo;
        prop.objectNoAuto = false;
        propByObjNo.set(rawObjNo.toUpperCase(), prop);
      }
    }

    function createNewProperty(objectNo: string, auto: boolean): Property {
      const id = `prop-${normalizeKeyText(objectNo) || properties.length + 1}`;
      const p: Property = {
        id: properties.some((x) => x.id === id) ? `${id}-${properties.length + 1}` : id,
        name: name || verksamhet || address || objectNo,
        propertyCode: get(row, 'propertyDesignation') || objectNo,
        objectNo,
        objectNoAuto: auto,
        address: address || get(row, 'postalAddress') || '',
        postalAddress: get(row, 'postalAddress') || undefined,
        municipality: get(row, 'municipality') || 'Exempelstaden',
        totalAreaM2: parseAreaNumber(get(row, 'totalAreaM2')),
        areaSqm: parseAreaNumber(get(row, 'totalAreaM2')) || null,
        propertyDesignation: get(row, 'propertyDesignation') || undefined,
        landlord: get(row, 'landlord') || undefined,
        propertyManager: get(row, 'propertyManager') || get(row, 'contactPerson') || undefined,
        propertyManagerPhone: get(row, 'propertyManagerPhone') || get(row, 'contactPhone') || undefined,
        propertyManagerEmail: get(row, 'propertyManagerEmail') || get(row, 'contactEmail') || undefined,
        faultReportEmail: get(row, 'faultReportEmail') || undefined,
        apartmentsCount: parseIntSafe(get(row, 'apartmentsCount')),
        contractNumber: get(row, 'contractNumber') || undefined,
        contractTerm: normalizeDateStr(get(row, 'contractTerm')) || undefined,
        noticePeriod: normalizeDateStr(get(row, 'noticePeriod')) || undefined,
        noticeDeadline: normalizeDateStr(get(row, 'noticeDeadline')) || undefined,
        boundaryList: get(row, 'boundaryList') || undefined,
        boundaryResponsibility: get(row, 'boundaryResponsibility') || undefined,
        governingProgram: get(row, 'governingProgram') || undefined,
        websiteUrl:
          get(row, 'websiteUrl') ||
          (/^https?:\/\/(www\.)?(exempel\.se|exempel\.se|exempel\.se)/i.test(get(row, 'sharepointUrl'))
            ? get(row, 'sharepointUrl')
            : undefined),
        sharepointUrl:
          get(row, 'sharepointUrl') &&
          !/^https?:\/\/(www\.)?(exempel\.se|exempel\.se|exempel\.se)/i.test(get(row, 'sharepointUrl'))
            ? get(row, 'sharepointUrl')
            : undefined,
        sbaNote: get(row, 'brandSba') || undefined,
        note: get(row, 'propertyNote') || undefined,
        createdAt: now,
        updatedAt: now,
      };
      properties.push(p);
      propByObjNo.set(objectNo.toUpperCase(), p);
      if (addrKey) propByAddrKey.set(addrKey, p);
      report.propertiesCreated += 1;
      return p;
    }

    if (!prop) {
      const assignedObjNo = hasRealObjNo ? rawObjNo : nextSaknas();
      const isAuto = !hasRealObjNo;
      if (isAuto) {
        report.autoAssignedObjectNos.push(`${assignedObjNo} (${name || address})`);
      }
      prop = createNewProperty(assignedObjNo, isAuto);
    } else {
      // Update existing property with incoming non-empty values (latest/most complete wins)
      prop.name = mergeNonEmpty(prop.name, name);
      prop.address = mergeNonEmpty(prop.address, address);
      prop.postalAddress = mergeNonEmpty(prop.postalAddress, get(row, 'postalAddress')) || undefined;
      prop.municipality = mergeNonEmpty(prop.municipality, get(row, 'municipality')) || 'Exempelstaden';
      prop.propertyDesignation = mergeNonEmpty(prop.propertyDesignation, get(row, 'propertyDesignation')) || undefined;
      if (prop.propertyDesignation) prop.propertyCode = prop.propertyDesignation;
      prop.landlord = mergeNonEmpty(prop.landlord, get(row, 'landlord')) || undefined;
      prop.propertyManager = mergeNonEmpty(prop.propertyManager, get(row, 'propertyManager') || get(row, 'contactPerson')) || undefined;
      prop.propertyManagerPhone = mergeNonEmpty(prop.propertyManagerPhone, get(row, 'propertyManagerPhone') || get(row, 'contactPhone')) || undefined;
      prop.propertyManagerEmail = mergeNonEmpty(prop.propertyManagerEmail, get(row, 'propertyManagerEmail') || get(row, 'contactEmail')) || undefined;
      prop.faultReportEmail = mergeNonEmpty(prop.faultReportEmail, get(row, 'faultReportEmail')) || undefined;
      const area = parseAreaNumber(get(row, 'totalAreaM2'));
      if (area > 0) {
        prop.totalAreaM2 = area;
        prop.areaSqm = area;
      }
      const apts = parseIntSafe(get(row, 'apartmentsCount'));
      if (apts !== undefined) prop.apartmentsCount = apts;
      prop.contractNumber = mergeNonEmpty(prop.contractNumber, get(row, 'contractNumber')) || undefined;
      prop.contractTerm = mergeNonEmpty(prop.contractTerm, normalizeDateStr(get(row, 'contractTerm'))) || undefined;
      prop.noticePeriod = mergeNonEmpty(prop.noticePeriod, normalizeDateStr(get(row, 'noticePeriod'))) || undefined;
      prop.noticeDeadline = mergeNonEmpty(prop.noticeDeadline, normalizeDateStr(get(row, 'noticeDeadline'))) || undefined;
      prop.boundaryList = mergeNonEmpty(prop.boundaryList, get(row, 'boundaryList')) || undefined;
      prop.boundaryResponsibility = mergeNonEmpty(prop.boundaryResponsibility, get(row, 'boundaryResponsibility')) || undefined;
      prop.governingProgram = mergeNonEmpty(prop.governingProgram, get(row, 'governingProgram')) || undefined;
      const incomingSp = get(row, 'sharepointUrl');
      const spIsPublicWeb = /^https?:\/\/(www\.)?(exempel\.se|exempel\.se|exempel\.se)/i.test(incomingSp);
      const incomingWeb = get(row, 'websiteUrl') || (spIsPublicWeb ? incomingSp : '');
      prop.websiteUrl = mergeNonEmpty(prop.websiteUrl, incomingWeb) || undefined;
      if (!spIsPublicWeb) {
        prop.sharepointUrl = mergeNonEmpty(prop.sharepointUrl, incomingSp) || undefined;
      }
      prop.sbaNote = mergeNonEmpty(prop.sbaNote, get(row, 'brandSba')) || undefined;
      prop.note = mergeNonEmpty(prop.note, get(row, 'propertyNote')) || undefined;
      prop.updatedAt = now;
      report.propertiesUpdated += 1;
    }

    // --- 2. VERKSAMHETER (nyckel: Kostnadsställe) ---
    const occName = verksamhet || name || prop.name;
    const costCenters = parseKstlList(kstlRaw, occName);
    const primaryKstl = costCenters[0]?.code || cleanCell(kstlRaw);
    let occ: Occupancy | undefined;

    if (primaryKstl) {
      occ = occupancies.find(
        (o) =>
          o.propertyId === prop!.id &&
          (o.kstl === primaryKstl || (o.costCenters || []).some((c) => c.code === primaryKstl))
      );
    }
    if (!occ) {
      occ = occupancies.find(
        (o) =>
          o.propertyId === prop!.id &&
          normalizeKeyText(o.name) === normalizeKeyText(occName)
      );
    }

    const rawBranch = get(row, 'businessBranch');
    const cleanBranch =
      rawBranch && normalizeKeyText(rawBranch) !== normalizeKeyText(occName) ? rawBranch : undefined;

    if (!occ && (occName || primaryKstl)) {
      occ = {
        id: `occ-${prop.id}-${occupancies.length + 1}`,
        propertyId: prop.id,
        name: occName,
        businessBranch: cleanBranch,
        kstl: primaryKstl || undefined,
        costCenters: costCenters.length > 0 ? costCenters : undefined,
        websiteUrl: get(row, 'websiteUrl') || undefined,
        teamsUrl: get(row, 'teamsUrl') || undefined,
        areaText: get(row, 'occAreaText') || get(row, 'totalAreaM2') || undefined,
        apartmentsCount: parseIntSafe(get(row, 'occApartmentsCount')) ?? parseIntSafe(get(row, 'apartmentsCount')),
        contractNumber: get(row, 'contractNumber') || undefined,
      };
      occupancies.push(occ);
      report.occupanciesCreated += 1;
    } else if (occ) {
      if (primaryKstl) occ.kstl = primaryKstl;
      if (costCenters.length > 0) {
        const merged = new Map<string, CostCenterEntry>();
        for (const c of occ.costCenters || []) merged.set(c.code, c);
        for (const c of costCenters) merged.set(c.code, c);
        occ.costCenters = Array.from(merged.values());
      }
      if (cleanBranch) {
        occ.businessBranch = mergeNonEmpty(occ.businessBranch, cleanBranch) || undefined;
      }
      occ.websiteUrl = mergeNonEmpty(occ.websiteUrl, get(row, 'websiteUrl')) || undefined;
      occ.teamsUrl = mergeNonEmpty(occ.teamsUrl, get(row, 'teamsUrl')) || undefined;
      report.occupanciesUpdated += 1;
    }

    // --- 3. INVENTARIER (separata rader per systemtyp, kopplade till både Lokal och Verksamhet) ---
    const sup = ensureSupplier(
      get(row, 'securitySupplier'),
      get(row, 'securityContact'),
      get(row, 'supplierTelEmail')
    );

    const upsertInstallation = (
      kind: InstallationKind,
      system: string,
      fields: Partial<Installation>,
      customFields: Record<string, string>
    ) => {
      const cleanedCf: Record<string, string> = {};
      for (const [k, v] of Object.entries(customFields)) {
        const cv = cleanCell(v);
        if (cv) cleanedCf[k] = cv;
      }
      const exactIns = installations.find(
        (i) =>
          i.propertyId === prop!.id &&
          i.kind === kind &&
          (!occ || !i.occupancyId || i.occupancyId === occ.id)
      );
      const propKindMatches = installations.filter(
        (i) => i.propertyId === prop!.id && i.kind === kind
      );
      const sharedIns =
        exactIns ||
        propKindMatches.find((i) => normalizeKeyText(i.system) === normalizeKeyText(system)) ||
        (propKindMatches.length === 1 ? propKindMatches[0] : undefined);
      if (sharedIns) {
        sharedIns.system = mergeNonEmpty(sharedIns.system, system);
        if (occ && (!sharedIns.occupancyId || sharedIns.occupancyId === occ.id)) {
          sharedIns.occupancyId = occ.id;
          sharedIns.occupancyName = occ.name;
          if (occ.kstl) sharedIns.kstl = occ.kstl;
        }
        const existingIns = sharedIns;
        existingIns.objectNo = prop!.objectNo;
        if (fields.status) existingIns.status = fields.status;
        if (fields.statusText) existingIns.statusText = fields.statusText;
        if (fields.ip) existingIns.ip = fields.ip;
        if (fields.mac) existingIns.mac = fields.mac;
        if (fields.intercomNo) existingIns.intercomNo = fields.intercomNo;
        if (fields.supplier) existingIns.supplier = fields.supplier;
        if (fields.supplierId) existingIns.supplierId = fields.supplierId;
        if (fields.serviceNo) existingIns.serviceNo = fields.serviceNo;
        if (fields.startDate) existingIns.startDate = fields.startDate;
        if (fields.model) existingIns.model = fields.model;
        if (fields.serial) existingIns.serial = fields.serial;
        if (fields.note) existingIns.note = fields.note;
        existingIns.customFields = { ...(existingIns.customFields || {}), ...cleanedCf };
        report.installationsUpdated += 1;
      } else {
        installations.push({
          id: `ins-${prop!.id}-${normalizeKeyText(kind)}-${installations.length + 1}`,
          propertyId: prop!.id,
          occupancyId: occ?.id,
          occupancyName: occ?.name,
          kstl: occ?.kstl,
          objectNo: prop!.objectNo,
          kind,
          system,
          status: fields.status || 'Aktiv',
          statusText: fields.statusText,
          ip: fields.ip,
          mac: fields.mac,
          intercomNo: fields.intercomNo,
          supplier: fields.supplier,
          supplierId: fields.supplierId,
          serviceNo: fields.serviceNo,
          startDate: fields.startDate,
          model: fields.model,
          serial: fields.serial,
          note: fields.note,
          customFields: Object.keys(cleanedCf).length > 0 ? cleanedCf : undefined,
          history: [{ date: today, text: `Importerad via ${actorName}.` }],
        });
        report.installationsCreated += 1;
      }
    };

    // 3a. Passagesystem
    const passageSystem = get(row, 'passageSystem');
    const passageIp = get(row, 'centralIp');
    const passageMac = get(row, 'mac');
    const tagType = get(row, 'tagType');
    const centralSwitch = get(row, 'centralSwitch');
    const centralUnit = get(row, 'centralUnit');
    const passageStatusText = get(row, 'passageStatus');
    if (passageSystem || passageIp || passageMac || tagType || centralSwitch || centralUnit || passageStatusText) {
      upsertInstallation(
        'Passagesystem',
        passageSystem || 'Passagesystem',
        {
          status: mapPassageStatus(passageStatusText, passageSystem),
          statusText: passageStatusText || undefined,
          ip: passageIp || undefined,
          mac: passageMac || undefined,
          supplier: sup?.company || get(row, 'securitySupplier') || undefined,
          supplierId: sup?.id,
          serviceNo: get(row, 'serviceAgreement') || undefined,
          startDate: normalizeDateStr(get(row, 'installDate')) || undefined,
          note: get(row, 'passageNote') || undefined,
        },
        {
          tagType,
          centralSwitch,
          port: get(row, 'port'),
          tagReaders: get(row, 'tagReaders'),
          centralUnit,
          ups: get(row, 'ups'),
          visitedDate: normalizeDateStr(get(row, 'visitedDate')),
          priority: get(row, 'priority'),
          installDate: normalizeDateStr(get(row, 'installDate')),
          tender: get(row, 'tender'),
          drawings: get(row, 'drawings'),
          staffCount: get(row, 'staffCount'),
          serviceAgreement: get(row, 'serviceAgreement'),
          securityContact: get(row, 'securityContact'),
          supplierTelEmail: get(row, 'supplierTelEmail'),
        }
      );
    }

    // 3b. Larm
    const alarm = get(row, 'alarm');
    const alarmTransmitter = get(row, 'alarmTransmitter');
    const hwId = get(row, 'hwId');
    const alarmModel = get(row, 'alarmModel');
    const technology = get(row, 'technology');
    const integration = get(row, 'integration');
    if (alarm || alarmTransmitter || hwId || alarmModel || technology || integration) {
      upsertInstallation(
        'Larm',
        alarm || (alarmTransmitter ? `Larmsändare ${alarmTransmitter}` : 'Larmanläggning'),
        {
          status: 'Aktiv',
          model: alarmModel || undefined,
          serial: hwId || undefined,
          supplier: sup?.company || get(row, 'securitySupplier') || undefined,
          supplierId: sup?.id,
          serviceNo: get(row, 'serviceAgreement') || undefined,
        },
        {
          alarm,
          alarmTransmitter,
          hwId,
          alarmModel,
          technology,
          integration,
        }
      );
    }

    // 3c. Brandskydd / SBA
    const brandSba = get(row, 'brandSba');
    if (brandSba) {
      upsertInstallation(
        'Brandskydd',
        'Brand & SBA',
        {
          status: 'Aktiv',
          note: brandSba,
        },
        { brandSba }
      );
    }

    // 3d. Porttelefon
    const intercom = get(row, 'intercom');
    if (intercom && !/^nej$/i.test(intercom)) {
      upsertInstallation(
        'Porttelefon',
        `Porttelefon (${intercom})`,
        {
          status: 'Aktiv',
          intercomNo: intercom,
        },
        {}
      );
    }

    // 3e. Medicinskåp
    const medCab = get(row, 'medicineCabinet');
    if (medCab && !/^nej$/i.test(medCab)) {
      upsertInstallation(
        'Medicinskåp',
        'Medicinskåp',
        {
          status: 'Aktiv',
          note: medCab,
        },
        { medicineCabinet: medCab }
      );
    }

    // 3f. Offline-dörrar / Lägenhetslås
    const offlineDoors = get(row, 'offlineDoors');
    const hotelLocks = get(row, 'hotelLocks');
    if ((offlineDoors && !/^nej$/i.test(offlineDoors)) || (hotelLocks && !/^nej$/i.test(hotelLocks))) {
      upsertInstallation(
        'Dörrar & dörrautomatik',
        offlineDoors ? `Offline-dörrar (${offlineDoors})` : `Lägenhets-/Hotellås (${hotelLocks})`,
        {
          status: 'Aktiv',
          note: [offlineDoors ? `Offline-dörrar: ${offlineDoors}` : '', hotelLocks ? `Lägenheter/Hotellås: ${hotelLocks}` : '']
            .filter(Boolean)
            .join(' · '),
        },
        { offlineDoors, hotelLocks }
      );
    }

    // --- 4. GRÄNSDRAGNING ---
    const bList = get(row, 'boundaryList');
    const bResp = get(row, 'boundaryResponsibility');
    if (bList || bResp) {
      const areaLabel = bList || 'Gränsdragning & underhåll';
      const existsB = boundaries.some(
        (b) => b.propertyId === prop!.id && normalizeKeyText(b.area) === normalizeKeyText(areaLabel)
      );
      if (!existsB) {
        boundaries.push({
          id: `bnd-${prop.id}-${boundaries.length + 1}`,
          propertyId: prop.id,
          area: areaLabel,
          responsible: parseBoundaryParty(bResp || bList),
          note: bResp || bList,
          updatedAt: today,
        });
        report.boundariesCreated += 1;
      }
    }
  }

  return { properties, occupancies, installations, boundaries, suppliers, report };
}
