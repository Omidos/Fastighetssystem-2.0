import { Occupancy, PassageAlarmInventoryItem, Property } from '../types/index.ts';

export interface ParsedPassageCsvResult {
  items: PassageAlarmInventoryItem[];
  skippedFooterRows: number;
  matchedProperties: number;
  matchedOccupancies: number;
}

function normalizeText(v?: string | null): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normalizeAddr(v?: string | null): string {
  return normalizeText(v)
    .replace(/,\s*exempelstaden$/i, '')
    .replace(/\./g, '')
    .replace(/\s*-\s*/g, '-');
}

function normalizeObjectNo(v?: string | null): string {
  return String(v ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '');
}

export function parseSwedishNumber(raw?: string | null): number | null {
  if (!raw) return null;
  const cleaned = String(raw)
    .replace(/\u00a0/g, ' ')
    .replace(/kr/gi, '')
    .replace(/sek/gi, '')
    .replace(/\s+/g, '')
    .replace(',', '.');
  if (!cleaned || !/^-?\d+(\.\d+)?$/.test(cleaned)) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function parseSwedishInt(raw?: string | null): number | null {
  const n = parseSwedishNumber(raw);
  if (n === null) return null;
  return Math.round(n);
}

/**
 * RFC-4180 CSV-parser som hanterar BOM, semikolon eller komma samt flerradiga citattecken.
 */
export function parseRawCsvMatrix(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLineEnd = clean.indexOf('\n');
  const headerSample = firstLineEnd >= 0 ? clean.slice(0, firstLineEnd) : clean;
  const semicolonCount = (headerSample.match(/;/g) || []).length;
  const commaCount = (headerSample.match(/,/g) || []).length;
  const delimiter = semicolonCount >= commaCount ? ';' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

const FOOTER_LABELS = new Set([
  'total besökta',
  'kvarstående',
  'totalt offline',
  'finns inte',
  'klart',
  'pågående',
  '2027',
  'flyttar',
  'övriga dörrar',
  'medicinskåp',
]);

function isSummaryOrLegendRow(rowObj: Record<string, string>): boolean {
  const objNo = normalizeText(rowObj.objectNo);
  const name = normalizeText(rowObj.propertyName);
  const addr = normalizeText(rowObj.address);
  if (!objNo && !addr) {
    if (!name) return true;
    if (FOOTER_LABELS.has(name)) return true;
    if (/^\d{4}$/.test(name)) return true;
  }
  return false;
}

function mapHeaderToField(header: string): keyof PassageAlarmInventoryItem | null {
  const h = normalizeText(header);
  if (!h) return null;
  if (/^objek(t)?nummer$|^objektnr$|^objekt$/.test(h)) return 'objectNo';
  if (/^benämning$|^lokal$|^fastighet$|^namn$/.test(h)) return 'propertyName';
  if (/^verksamhet$/.test(h)) return 'occupancyName';
  if (/^adress$|^gatuadress$/.test(h)) return 'address';
  if (/^fastighetsägare$|^hyresvärd$/.test(h)) return 'landlord';
  if (/^passage$|^passagesystem$/.test(h)) return 'passageSystem';
  if (/^status$/.test(h)) return 'status';
  if (/^taggtyp$|^tagg$/.test(h)) return 'tagType';
  if (/^porttelefon$/.test(h)) return 'intercom';
  if (/^central\s*switch$|^switch$/.test(h)) return 'centralSwitch';
  if (/^mac-?adress$|^mac$/.test(h)) return 'macAddress';
  if (/^central\s*ip$|^ip-?adress$|^ip$/.test(h)) return 'centralIp';
  if (/^centralenhet$/.test(h)) return 'centralUnit';
  if (/^port$|^switchport$/.test(h)) return 'switchPort';
  if (/^besökt$/.test(h)) return 'visitedDate';
  if (/^prio$|^prioritet$/.test(h)) return 'priority';
  if (/^datum\s*install$|^installationsdatum$/.test(h)) return 'installDate';
  if (/^avtal$/.test(h)) return 'contractNo';
  if (/^anbud$/.test(h)) return 'tenderCostSek';
  if (/^leverantör$/.test(h)) return 'supplier';
  if (/^ritningar$/.test(h)) return 'drawings';
  if (/^medicinskåp$/.test(h)) return 'medicineCabinets';
  if (/^offline-?dörrar$/.test(h)) return 'offlineDoors';
  if (/^hotellås$/.test(h)) return 'hotelLocks';
  if (/^personal$/.test(h)) return 'staffCount';
  if (/^serviceavtal$/.test(h)) return 'serviceContract';
  if (/^kontakt\s*leverantör$/.test(h)) return 'supplierContact';
  if (/^leverantör\s*tel/.test(h)) return 'supplierContactInfo';
  if (/^taggläsare$/.test(h)) return 'tagReader';
  if (/^ups$/.test(h)) return 'ups';
  if (/^anteckningar$|^notering$|^kommentar$/.test(h)) return 'notes';
  if (/^larm\s*hw\s*id$/.test(h)) return 'alarmHwId';
  if (/^larm\s*verksamhet$/.test(h)) return 'alarmActivity';
  if (/^larm\s*aktiv$/.test(h)) return 'alarmActive';
  if (/^larm\s*modell$/.test(h)) return 'alarmModel';
  if (/^larm\s*teknologi$/.test(h)) return 'alarmTechnology';
  return null;
}

export function matchPropertyAndOccupancy(
  row: Pick<PassageAlarmInventoryItem, 'objectNo' | 'propertyName' | 'occupancyName' | 'address'>,
  properties: Property[],
  occupancies: Occupancy[]
): { property?: Property; occupancy?: Occupancy } {
  const objNorm = normalizeObjectNo(row.objectNo);
  const addrNorm = normalizeAddr(row.address);
  const nameNorm = normalizeText(row.propertyName);

  let property: Property | undefined;

  if (objNorm && !objNorm.startsWith('AVTALSAKNAS')) {
    property = properties.find((p) => normalizeObjectNo(p.objectNo) === objNorm);
  }
  if (!property && addrNorm) {
    property = properties.find((p) => normalizeAddr(p.address) === addrNorm);
  }
  if (!property && nameNorm) {
    property = properties.find((p) => {
      const pn = normalizeText(p.name);
      return pn === nameNorm || (pn.length > 4 && (pn.includes(nameNorm) || nameNorm.includes(pn)));
    });
  }

  let occupancy: Occupancy | undefined;
  const occNorm = normalizeText(row.occupancyName);
  if (property) {
    const propOccs = occupancies.filter((o) => o.propertyId === property!.id);
    if (occNorm) {
      occupancy = propOccs.find((o) => {
        const on = normalizeText(o.name);
        const ot = normalizeText(o.typeText || o.facilityType);
        return (
          on === occNorm ||
          ot === occNorm ||
          on.includes(occNorm) ||
          occNorm.includes(on) ||
          (Boolean(ot) && (occNorm.includes(ot) || ot.includes(occNorm)))
        );
      });
    }
    if (!occupancy && propOccs.length === 1) {
      occupancy = propOccs[0];
    }
  }

  return { property, occupancy };
}

export function parsePassageAlarmCsv(
  csvText: string,
  properties: Property[],
  occupancies: Occupancy[],
  updatedBy?: string
): ParsedPassageCsvResult {
  const matrix = parseRawCsvMatrix(csvText);
  if (matrix.length < 2) {
    return { items: [], skippedFooterRows: 0, matchedProperties: 0, matchedOccupancies: 0 };
  }

  const headers = matrix[0];
  const colFields = headers.map(mapHeaderToField);
  const nowIso = new Date().toISOString();

  const items: PassageAlarmInventoryItem[] = [];
  let skippedFooterRows = 0;
  let matchedProperties = 0;
  let matchedOccupancies = 0;

  for (let r = 1; r < matrix.length; r++) {
    const cells = matrix[r];
    const rawMap: Record<string, string> = {};
    for (let c = 0; c < colFields.length; c++) {
      const field = colFields[c];
      if (!field) continue;
      const val = (cells[c] ?? '').trim();
      if (val && !rawMap[field]) {
        rawMap[field] = val;
      }
    }

    if (isSummaryOrLegendRow(rawMap)) {
      skippedFooterRows++;
      continue;
    }

    const baseDraft = {
      objectNo: rawMap.objectNo || '',
      propertyName: rawMap.propertyName || '',
      occupancyName: rawMap.occupancyName || '',
      address: rawMap.address || '',
    };

    const { property, occupancy } = matchPropertyAndOccupancy(baseDraft, properties, occupancies);
    if (property) matchedProperties++;
    if (occupancy) matchedOccupancies++;

    items.push({
      id: `pas-${Date.now().toString(36)}-${r}-${Math.random().toString(36).slice(2, 6)}`,
      propertyId: property?.id,
      occupancyId: occupancy?.id,
      objectNo: baseDraft.objectNo || property?.objectNo || '',
      propertyName: baseDraft.propertyName || property?.name || '',
      occupancyName: baseDraft.occupancyName || occupancy?.name || '',
      address: baseDraft.address || property?.address || '',
      landlord: rawMap.landlord || property?.landlord || '',
      passageSystem: rawMap.passageSystem || '',
      status: rawMap.status || '',
      tagType: rawMap.tagType || '',
      intercom: rawMap.intercom || '',
      centralSwitch: rawMap.centralSwitch || '',
      macAddress: rawMap.macAddress || '',
      centralIp: rawMap.centralIp || '',
      centralUnit: rawMap.centralUnit || '',
      switchPort: rawMap.switchPort || '',
      visitedDate: rawMap.visitedDate || '',
      priority: rawMap.priority || '',
      installDate: rawMap.installDate || '',
      contractNo: rawMap.contractNo || '',
      tenderCostSek: parseSwedishNumber(rawMap.tenderCostSek),
      supplier: rawMap.supplier || '',
      drawings: rawMap.drawings || '',
      medicineCabinets: parseSwedishInt(rawMap.medicineCabinets),
      offlineDoors: parseSwedishInt(rawMap.offlineDoors),
      hotelLocks: rawMap.hotelLocks || '',
      staffCount: rawMap.staffCount || '',
      serviceContract: rawMap.serviceContract || '',
      supplierContact: rawMap.supplierContact || '',
      supplierContactInfo: rawMap.supplierContactInfo || '',
      tagReader: rawMap.tagReader || '',
      ups: rawMap.ups || '',
      notes: rawMap.notes || '',
      alarmHwId: rawMap.alarmHwId || '',
      alarmActivity: rawMap.alarmActivity || '',
      alarmActive: rawMap.alarmActive || '',
      alarmModel: rawMap.alarmModel || '',
      alarmTechnology: rawMap.alarmTechnology || '',
      updatedAt: nowIso,
      updatedBy: updatedBy || undefined,
    });
  }

  return { items, skippedFooterRows, matchedProperties, matchedOccupancies };
}

function buildMergeFingerprint(item: PassageAlarmInventoryItem): string {
  return [
    normalizeObjectNo(item.objectNo),
    normalizeText(item.propertyName),
    normalizeText(item.occupancyName),
    normalizeAddr(item.address),
    normalizeText(item.centralIp),
    normalizeText(item.alarmHwId),
  ].join('|');
}

export function mergePassageInventoryItems(
  existing: PassageAlarmInventoryItem[],
  incoming: PassageAlarmInventoryItem[]
): PassageAlarmInventoryItem[] {
  const byFingerprint = new Map<string, PassageAlarmInventoryItem>();
  existing.forEach((item) => {
    byFingerprint.set(buildMergeFingerprint(item), item);
  });

  incoming.forEach((inc) => {
    const fp = buildMergeFingerprint(inc);
    const prev = byFingerprint.get(fp);
    if (prev) {
      byFingerprint.set(fp, {
        ...prev,
        ...inc,
        id: prev.id,
        propertyId: inc.propertyId || prev.propertyId,
        occupancyId: inc.occupancyId || prev.occupancyId,
      });
    } else {
      byFingerprint.set(fp, inc);
    }
  });

  return Array.from(byFingerprint.values());
}

export function buildPassageInventoryExportRows(
  items: PassageAlarmInventoryItem[]
): Record<string, unknown>[] {
  return items.map((item) => ({
    Objektnummer: item.objectNo,
    Benämning: item.propertyName,
    Verksamhet: item.occupancyName,
    Adress: item.address,
    Fastighetsägare: item.landlord,
    Passage: item.passageSystem,
    Status: item.status,
    Taggtyp: item.tagType,
    Porttelefon: item.intercom,
    'Central Switch': item.centralSwitch,
    Macadress: item.macAddress,
    'Central IP': item.centralIp,
    Centralenhet: item.centralUnit,
    Port: item.switchPort,
    Besökt: item.visitedDate,
    Prio: item.priority,
    'Datum install': item.installDate,
    Avtal: item.contractNo,
    'Anbud (kr)': item.tenderCostSek ?? '',
    Leverantör: item.supplier,
    Ritningar: item.drawings,
    Medicinskåp: item.medicineCabinets ?? '',
    'Offline-dörrar': item.offlineDoors ?? '',
    Hotellås: item.hotelLocks,
    Personal: item.staffCount,
    Serviceavtal: item.serviceContract,
    'Kontakt leverantör': item.supplierContact,
    'Leverantör Tel och email': item.supplierContactInfo,
    Taggläsare: item.tagReader,
    UPS: item.ups,
    Anteckningar: item.notes,
    'Larm HW ID': item.alarmHwId,
    'Larm verksamhet': item.alarmActivity,
    'Larm aktiv': item.alarmActive,
    'Larm modell': item.alarmModel,
    'Larm teknologi': item.alarmTechnology,
  }));
}
