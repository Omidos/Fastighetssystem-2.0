import type {
  Occupancy,
  Property,
  PurchaseCategory,
  PurchaseItem,
  PurchaseStatus,
} from '../types/index.ts';
import {
  normalizeCaseNo,
  normalizeDateValue,
  resolveWorkOrderPropertyAndOccupancy,
} from './workorderImport.ts';

function cleanStr(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\r\n/g, '\n').trim();
}

function normKey(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface ParsedSekValue {
  amount: number;
  valid: boolean;
  hasPlaceholder: boolean;
}

/**
 * Tolkar svenska beloppstexter från CSV/Excel, t.ex.:
 * "4 000 kr", "3670,5", "1110.40 kr", "-222 816 kr", "1 557,00\n", "?".
 */
export function parseSwedishSek(raw: unknown): ParsedSekValue {
  if (typeof raw === 'number') {
    if (Number.isFinite(raw)) {
      return { amount: Math.round(raw * 100) / 100, valid: true, hasPlaceholder: false };
    }
    return { amount: 0, valid: false, hasPlaceholder: false };
  }

  const trimmed = cleanStr(raw).replace(/\s+/g, ' ');
  if (!trimmed) {
    return { amount: 0, valid: false, hasPlaceholder: false };
  }

  if (/^(\?+|tbd|ej\s*klart|okänt|inväntar.*)$/i.test(trimmed)) {
    return { amount: 0, valid: false, hasPlaceholder: true };
  }

  // Normalisera Unicode-minus, mellanslag (inkl. NBSP), valuta och decimaltecken
  let normalized = trimmed
    .replace(/[−–—]/g, '-')
    .replace(/\u00A0/g, '')
    .replace(/\s+/g, '')
    .replace(/kr|sek|:-/gi, '');

  // Om både punkt och komma förekommer: sista är decimaltecken
  if (normalized.includes(',') && normalized.includes('.')) {
    if (normalized.lastIndexOf(',') > normalized.lastIndexOf('.')) {
      normalized = normalized.replace(/\./g, '').replace(',', '.');
    } else {
      normalized = normalized.replace(/,/g, '');
    }
  } else if (normalized.includes(',')) {
    normalized = normalized.replace(',', '.');
  }

  if (!/^-?\d+(\.\d+)?$/.test(normalized)) {
    return { amount: 0, valid: false, hasPlaceholder: false };
  }

  const num = Number(normalized);
  if (!Number.isFinite(num)) {
    return { amount: 0, valid: false, hasPlaceholder: false };
  }

  return {
    amount: Math.round(num * 100) / 100,
    valid: true,
    hasPlaceholder: false,
  };
}

export function normalizePurchaseStatus(raw: unknown): PurchaseStatus {
  const low = cleanStr(raw).toLowerCase();
  if (!low) return 'Beställt';
  if (low === 'klart' || low === 'klar' || low === 'avslutad' || low === 'stängd') return 'Klart';
  if (low === 'fakturerat' || low === 'fakturerad') return 'Fakturerat';
  if (low === 'levererat' || low === 'levererad') return 'Levererat';
  if (low === 'planerat' || low === 'planerad') return 'Planerat';
  if (low === 'beställt' || low === 'beställd' || low.startsWith('pågå')) return 'Beställt';
  return 'Beställt';
}

export function cleanSupplierName(raw: unknown): string {
  return cleanStr(raw)
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/[:;,]+$/g, '')
    .trim();
}

export function cleanOrderedBy(raw: unknown): string {
  return cleanStr(raw)
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Kända FASTIGHETSSYSTEM-alias, smeknamn, fastighetsbeteckningar och vanliga stavfel i Beställningar-listor.
 * Mappas mot befintliga objektnr/adresser i fastighetsregistret.
 */
const VERKSAMHET_ALIAS_RULES: Array<{ test: RegExp; objectNo?: string; addressHint?: string; nameHint?: string }> = [];

export function resolvePurchasePropertyAndOccupancy(
  verksamhetRaw: string,
  propertyIdRaw: string,
  properties: Property[],
  occupancies: Occupancy[],
  descriptionFallback?: string
): { property?: Property; occupancy?: Occupancy } {
  const verksamhet = cleanStr(verksamhetRaw);
  const propertyId = cleanStr(propertyIdRaw);

  // 1. Direkt propertyId eller alias-regel
  let aliasObjNo: string | undefined;
  let aliasAddr: string | undefined;
  let aliasName: string | undefined;

  if (!propertyId && verksamhet) {
    const matchedRule = VERKSAMHET_ALIAS_RULES.find((rule) => rule.test.test(verksamhet));
    if (matchedRule) {
      aliasObjNo = matchedRule.objectNo;
      aliasAddr = matchedRule.addressHint;
      aliasName = matchedRule.nameHint;
    }
  }

  const firstAttempt = resolveWorkOrderPropertyAndOccupancy(
    {
      propertyId: propertyId || undefined,
      buildingNo: aliasObjNo,
      address: aliasAddr || verksamhet,
      occupancyName: aliasName || verksamhet,
    },
    properties,
    occupancies
  );
  if (firstAttempt.property) {
    return firstAttempt;
  }

  // 2. Fallback: matcha mot fastighetsbeteckning (propertyCode)
  if (verksamhet) {
    const vNorm = normKey(verksamhet);
    const byCode = properties.find(
      (p) => p.propertyCode && normKey(p.propertyCode) === vNorm
    );
    if (byCode) {
      return resolveWorkOrderPropertyAndOccupancy(
        { propertyId: byCode.id, occupancyName: verksamhet },
        properties,
        occupancies
      );
    }
  }

  // 3. Fallback: matcha känd fastighetsadress/namn ur beskrivningen om Verksamhet saknas eller är generisk
  const desc = cleanStr(descriptionFallback);
  if (!propertyId && desc) {
    const matchedRule = VERKSAMHET_ALIAS_RULES.find((rule) => rule.test.test(desc));
    if (matchedRule) {
      const descAttempt = resolveWorkOrderPropertyAndOccupancy(
        {
          buildingNo: matchedRule.objectNo,
          address: matchedRule.addressHint,
          occupancyName: matchedRule.nameHint || verksamhet,
        },
        properties,
        occupancies
      );
      if (descAttempt.property) {
        return descAttempt;
      }
    }
  }

  return {};
}

export function extractCaseAndDiaryNo(
  what: string,
  explicitCaseNo?: string,
  explicitDiaryNo?: string
): { caseNo?: string; diaryNo?: string } {
  let caseNo = cleanStr(explicitCaseNo);
  let diaryNo = cleanStr(explicitDiaryNo);

  if (!caseNo && what) {
    const fa = what.match(/\b(FA-\d{6}-\d+)\b/i);
    if (fa) {
      caseNo = normalizeCaseNo(fa[1]);
    }
  } else if (caseNo) {
    caseNo = normalizeCaseNo(caseNo);
  }

  if (!diaryNo && what) {
    const dnr = what.match(/\b(?:DNR|Diarienr)\s*:?\s*([A-ZÅÄÖ]{2,6}-\d{4}-\d+(?:-\d+)?)\b/i);
    if (dnr) {
      diaryNo = dnr[1].toUpperCase();
    } else {
      const hvo = what.match(/\b(HVO-\d{4}-\d+(?:-\d+)?)\b/i);
      if (hvo) diaryNo = hvo[1].toUpperCase();
    }
  }

  return {
    caseNo: caseNo || undefined,
    diaryNo: diaryNo || undefined,
  };
}

/**
 * Bestämmer dominerande budgetår för en importerad beställningslista (t.ex. 2026 när 375 av 377 rader är 2026
 * och 2 rader är sena 2025-beställningar som levererats/fakturerats under budgetåret 2026).
 */
export function inferBatchBudgetYear(
  rows: Array<Record<string, unknown>>,
  fallbackYear = new Date().getFullYear()
): number {
  const counts = new Map<number, number>();
  let total = 0;

  for (const row of rows) {
    const explicitYear = Number(row.year);
    if (Number.isInteger(explicitYear) && explicitYear >= 2000 && explicitYear <= 2100) {
      counts.set(explicitYear, (counts.get(explicitYear) || 0) + 1);
      total++;
      continue;
    }
    const iso = normalizeDateValue(row.date);
    if (iso) {
      const y = Number(iso.slice(0, 4));
      if (Number.isInteger(y) && y >= 2000 && y <= 2100) {
        counts.set(y, (counts.get(y) || 0) + 1);
        total++;
      }
    }
  }

  if (total === 0) return fallbackYear;

  let dominantYear = fallbackYear;
  let dominantCount = 0;
  for (const [y, cnt] of counts.entries()) {
    if (cnt > dominantCount) {
      dominantCount = cnt;
      dominantYear = y;
    }
  }

  // Använd budgetåret när en majoritet (>= 75 %) av raderna tillhör samma budgetår
  return dominantCount / total >= 0.75 ? dominantYear : fallbackYear;
}

function stablePurchaseHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

export function purchaseFingerprint(item: Pick<PurchaseItem, 'date' | 'what' | 'verksamhet' | 'supplier' | 'amountSek' | 'category'>): string {
  return [
    cleanStr(item.date),
    normKey(cleanStr(item.what)),
    normKey(cleanStr(item.verksamhet)),
    normKey(cleanSupplierName(item.supplier)),
    String(Math.round((Number(item.amountSek) || 0) * 100)),
    item.category,
  ].join('|');
}

export function normalizeImportedPurchase(
  raw: Record<string, unknown>,
  properties: Property[],
  occupancies: Occupancy[],
  index: number,
  nowIso: string,
  options?: { batchBudgetYear?: number }
): PurchaseItem | null {
  const what = cleanStr(raw.what);
  const orderedBy = cleanOrderedBy(raw.orderedBy);
  const verksamhetRaw = cleanStr(raw.verksamhet).replace(/\s+/g, ' ');
  const supplier = cleanSupplierName(raw.supplier);
  const comment = cleanStr(raw.comment);
  const deliveryDate = cleanStr(raw.deliveryDate);
  const date = normalizeDateValue(raw.date) || nowIso.slice(0, 10);

  const driftParsed = parseSwedishSek(raw.driftAmountSek);
  const investParsed = parseSwedishSek(raw.investAmountSek);
  const genericParsed = parseSwedishSek(raw.amountSek);

  // Hoppa över helt tomma rader utan beskrivning, belopp, leverantör och verksamhet (t.ex. "2026-04-27;Exempelperson;;;;;;;Klart;;")
  const hasAnyAmount = driftParsed.valid || investParsed.valid || genericParsed.valid || driftParsed.hasPlaceholder || investParsed.hasPlaceholder;
  if (!what && !hasAnyAmount && !supplier && !verksamhetRaw) {
    return null;
  }

  // Avgör kategori och belopp (respektera alltid separata kolumner för drift vs investering)
  let category: PurchaseCategory = 'drift';
  let amountSek = 0;
  let categoryManual = true;

  if (investParsed.valid || (investParsed.hasPlaceholder && !driftParsed.valid)) {
    category = 'invest';
    amountSek = investParsed.amount;
    categoryManual = true;
  } else if (driftParsed.valid || driftParsed.hasPlaceholder) {
    category = 'drift';
    amountSek = driftParsed.amount;
    categoryManual = true;
  } else if (genericParsed.valid) {
    amountSek = genericParsed.amount;
    const rawCat = cleanStr(raw.category).toLowerCase();
    if (rawCat.startsWith('inv')) {
      category = 'invest';
      categoryManual = true;
    } else if (rawCat.startsWith('drift') || rawCat.startsWith('underh')) {
      category = 'drift';
      categoryManual = true;
    } else {
      category = 'drift';
      categoryManual = false;
    }
  } else {
    const rawCat = cleanStr(raw.category).toLowerCase();
    category = rawCat.startsWith('inv') ? 'invest' : 'drift';
    amountSek = 0;
    categoryManual = true;
  }

  // Budgetår: explicit fält vinner, annars dominerande budgetår för kalkylbladet, annars datumets år
  const explicitYear = Number(raw.year);
  const dateYear = Number(date.slice(0, 4));
  let year: number;
  if (Number.isInteger(explicitYear) && explicitYear >= 2000 && explicitYear <= 2100 && raw._hasExplicitYear) {
    year = explicitYear;
  } else if (options?.batchBudgetYear && (!dateYear || Math.abs(options.batchBudgetYear - dateYear) <= 1)) {
    year = options.batchBudgetYear;
  } else if (Number.isInteger(dateYear) && dateYear >= 2000 && dateYear <= 2100) {
    year = dateYear;
  } else {
    year = options?.batchBudgetYear || new Date().getFullYear();
  }

  const { property, occupancy } = resolvePurchasePropertyAndOccupancy(
    verksamhetRaw,
    cleanStr(raw.propertyId),
    properties,
    occupancies,
    what
  );

  const verksamhet = verksamhetRaw || occupancy?.name || property?.name || '';
  const kstl = cleanStr(raw.kstl) || occupancy?.kstl || occupancy?.costCenters?.[0]?.code || undefined;
  const status = normalizePurchaseStatus(raw.status);

  const { caseNo, diaryNo } = extractCaseAndDiaryNo(
    what,
    cleanStr(raw.caseNo),
    cleanStr(raw.diaryNo)
  );

  const existingId = cleanStr(raw.id);
  const fp = purchaseFingerprint({
    date,
    what: what || supplier || verksamhet || `rad-${index + 1}`,
    verksamhet,
    supplier,
    amountSek,
    category,
  });

  const id =
    existingId && !existingId.startsWith('purchases-')
      ? existingId
      : `pur-imp-${stablePurchaseHash(fp)}-${index + 1}`;

  return {
    id,
    date,
    year,
    what: what || supplier || 'Beställning',
    orderedBy: orderedBy || 'Lokalsamordnare',
    verksamhet,
    propertyId: property?.id || cleanStr(raw.propertyId) || undefined,
    occupancyId: occupancy?.id,
    projectId: cleanStr(raw.projectId) || undefined,
    kstl,
    supplier,
    amountSek,
    isNew: category === 'invest',
    singleInvoice: true,
    category,
    categoryManual,
    status,
    source: 'manual',
    refId: cleanStr(raw.refId) || undefined,
    caseNo,
    diaryNo,
    deliveryDate: deliveryDate || undefined,
    comment: comment || undefined,
  };
}

/**
 * Slår ihop importerade beställningar med befintliga utan att skapa dubbletter vid omimport,
 * samtidigt som genuint identiska rader i samma fil behålls via förekomsträknare.
 */
export function mergePurchases(existing: PurchaseItem[], incoming: PurchaseItem[]): PurchaseItem[] {
  const result = [...existing];
  const idxById = new Map<string, number>();
  const idxByOccKey = new Map<string, number>();
  const existingFpCounts = new Map<string, number>();

  result.forEach((p, idx) => {
    if (p.id) idxById.set(p.id, idx);
    const fp = purchaseFingerprint(p);
    const occ = (existingFpCounts.get(fp) || 0) + 1;
    existingFpCounts.set(fp, occ);
    idxByOccKey.set(`${fp}#${occ}`, idx);
  });

  const incomingFpCounts = new Map<string, number>();

  for (const item of incoming) {
    const fp = purchaseFingerprint(item);
    const occ = (incomingFpCounts.get(fp) || 0) + 1;
    incomingFpCounts.set(fp, occ);
    const occKey = `${fp}#${occ}`;

    const existingIdx = idxById.has(item.id)
      ? idxById.get(item.id)
      : idxByOccKey.get(occKey);

    if (existingIdx !== undefined) {
      const prev = result[existingIdx];
      const merged: Record<string, unknown> = { ...prev };
      for (const [k, v] of Object.entries(item)) {
        if (v === undefined || v === null) continue;
        if (typeof v === 'string' && v.trim() === '') continue;
        if (Array.isArray(v) && v.length === 0) continue;
        merged[k] = v;
      }
      result[existingIdx] = {
        ...(merged as unknown as PurchaseItem),
        id: prev.id,
      };
    } else {
      const nextIdx = result.length;
      result.push(item);
      idxById.set(item.id, nextIdx);
      idxByOccKey.set(occKey, nextIdx);
    }
  }

  return result;
}
