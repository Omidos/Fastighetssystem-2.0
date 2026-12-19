import type {
  CostResponsibility,
  Occupancy,
  Property,
  WorkOrder,
  WorkOrderLogEntry,
  WorkOrderStatus,
  WorkOrderType,
} from '../types/index.ts';

function cleanStr(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

export function normalizeDateValue(v: unknown): string {
  const s = cleanStr(v);
  if (!s) return '';
  // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm... or YYYY-MM-DD HH:mm
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  // Swedish DD/MM/YYYY or DD.MM.YYYY
  const dmy = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})$/);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    return `${dmy[3]}-${mm}-${dd}`;
  }
  // Excel serial date (e.g. 46359 -> 2026-12-03)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial >= 25569 && serial <= 80000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString().slice(0, 10);
      }
    }
  }
  return '';
}

export function normalizeDateTimeValue(v: unknown): string {
  const s = cleanStr(v);
  if (!s) return '';
  // Full ISO timestamp
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(s)) {
    const d = new Date(s.replace(' ', 'T'));
    if (!Number.isNaN(d.getTime())) return d.toISOString();
  }
  // Excel serial date + fractional time (e.g. 46364.5671875 from Reqs Arkiverades)
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const serial = Number(s);
    if (serial >= 25569 && serial <= 80000) {
      const utcMs = Math.round((serial - 25569) * 86400 * 1000);
      const d = new Date(utcMs);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString();
      }
    }
  }
  const dateOnly = normalizeDateValue(s);
  return dateOnly ? `${dateOnly}T12:00:00Z` : '';
}

function normKey(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normStreet(addr: string): string {
  return normKey(addr)
    .replace(/\b(gata|gatan|vag|vagen|alle|allen|torg|torget|plan)\b/g, (m) => {
      if (m.startsWith('gat')) return 'gata';
      if (m.startsWith('vag')) return 'vag';
      if (m.startsWith('all')) return 'alle';
      return m;
    })
    .replace(/([a-z])gatan\b/g, '$1gata')
    .replace(/([a-z])vagen\b/g, '$1vag')
    .replace(/\s+/g, '');
}

function stripStreetRange(streetNorm: string): string {
  // Matchar t.ex. "erikslustvag1721" -> "erikslustvag17" eller "amiralsgata81ab" -> "amiralsgata81"
  const m = streetNorm.match(/^([a-z]+)(\d+)/);
  return m ? `${m[1]}${m[2]}` : streetNorm;
}

function normFacilityName(name: string): string {
  return normKey(name)
    .replace(/\b(sabo|vb|ab|korttid|dagverksamhet|dagrehab|vardboende|aldreboende|gruppboende|motesplats|drift|gemensam|hemtjanst|hsl|rehab)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCaseNo(raw: string): string {
  const s = raw.trim();
  if (!s) return '';
  const faMatch = s.match(/\b(FA-\d{6}-\d+)\b/i);
  if (faMatch) return faMatch[1].toUpperCase();
  return s;
}

export function normalizeWorkOrderStatus(raw: string): WorkOrderStatus {
  const low = raw.trim().toLowerCase();
  if (!low || low === 'registrerad' || low === 'ny' || low === 'inkommen' || low === 'ej påbörjad') {
    return 'Ny';
  }
  if (low === 'tilldelad') return 'Tilldelad';
  if (low.startsWith('pågå') || low === 'under arbete') return 'Pågår';
  if (low === 'hos leverantör' || low === 'hos leverantor') return 'Hos leverantör';
  if (low.startsWith('vänta') || low === 'vilande' || low === 'beställd') return 'Väntar';
  if (low === 'klart' || low === 'klar' || low === 'åtgärdad' || low === 'utförd') return 'Klart';
  if (low === 'stängd' || low === 'avslutad') return 'Stängd';
  return 'Ny';
}

export function normalizeFaultCategory(raw: string): string {
  const s = raw.trim();
  if (!s || /^1\.\s*ej vald$/i.test(s) || /^ej vald$/i.test(s)) return 'Övrigt';
  return s;
}

export function extractPriorityFromText(explicit: unknown, internalNotes: string): 1 | 2 | 3 {
  if (typeof explicit === 'number' && (explicit === 1 || explicit === 2 || explicit === 3)) {
    return explicit;
  }
  const explicitNum = Number(String(explicit ?? '').trim());
  if (explicitNum === 1 || explicitNum === 2 || explicitNum === 3) {
    return explicitNum;
  }
  const m = internalNotes.match(/\bprio\s*([1-4])\b/i);
  if (m) {
    const p = Number(m[1]);
    if (p === 1) return 1;
    if (p === 2) return 2;
    return 3;
  }
  return 2;
}

export function deriveWorkOrderTitle(params: {
  title?: string;
  description?: string;
  faultCategory?: string;
  room?: string;
  occupancyName?: string;
  caseNo?: string;
}): string {
  const existing = cleanStr(params.title);
  if (existing) return existing;

  const desc = cleanStr(params.description);
  if (desc) {
    const lines = desc
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const meaningful =
      lines.find(
        (l) =>
          !/^(hej[\s!,.:]*|från:.*|avdelning\s+[a-z0-9\s\-–:]*|beskrivning:?|-+)$/i.test(l) &&
          l.length >= 6
      ) || lines[0] || '';
    const cleaned = meaningful
      .replace(/^hej[\s!,.:]+/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned) {
      const firstSentence = cleaned.split(/(?<=[.!?])\s+/)[0] || cleaned;
      const base = firstSentence.length > 82 ? `${firstSentence.slice(0, 79).trim()}…` : firstSentence;
      return base;
    }
  }

  return (
    [cleanStr(params.faultCategory), cleanStr(params.room || params.occupancyName)]
      .filter(Boolean)
      .join(' · ') ||
    cleanStr(params.caseNo) ||
    'Felanmälan'
  );
}

export function inferWorkOrderType(faultCategory: string, description: string): WorkOrderType {
  const hay = `${faultCategory} ${description}`.toLowerCase();
  if (/larm|passage|brand|utrymning|nödbelysning|taggläsare/.test(hay)) return 'Säkerhet';
  if (/anpass|ombygg|vikvägg|ljudabsorb|ljudisol|montering|uppsättning/.test(hay)) return 'Anpassning';
  return 'Felanmälan';
}

export function resolveWorkOrderPropertyAndOccupancy(
  rec: {
    propertyId?: string;
    buildingNo?: string;
    address?: string;
    occupancyName?: string;
  },
  properties: Property[],
  occupancies: Occupancy[]
): { property?: Property; occupancy?: Occupancy } {
  const propById = new Map<string, Property>();
  const propByObjNo = new Map<string, Property>();
  for (const p of properties) {
    propById.set(p.id, p);
    if (p.objectNo) {
      propByObjNo.set(p.objectNo.trim().toUpperCase(), p);
    }
    if (p.propertyCode) {
      propByObjNo.set(p.propertyCode.trim().toUpperCase(), p);
    }
  }

  let matchedProp: Property | undefined;

  // 1. Direkt propertyId
  const rawPropId = cleanStr(rec.propertyId);
  if (rawPropId) {
    matchedProp = propById.get(rawPropId) || propByObjNo.get(rawPropId.toUpperCase());
  }

  // 2. Matcha på Byggnadsnr / Objektnr
  const rawBldg = cleanStr(rec.buildingNo);
  if (!matchedProp && rawBldg) {
    matchedProp = propByObjNo.get(rawBldg.toUpperCase());
  }

  // 3. Matcha på Adress
  const rawAddr = cleanStr(rec.address);
  if (!matchedProp && rawAddr) {
    const targetAddr = normStreet(rawAddr);
    const targetStreetNo = stripStreetRange(targetAddr);
    matchedProp = properties.find((p) => {
      if (!p.address) return false;
      const parts = p.address.split(/[;,]/).map((s) => s.trim()).filter(Boolean);
      return parts.some((part) => {
        const pNorm = normStreet(part);
        if (!pNorm) return false;
        if (pNorm === targetAddr || pNorm.includes(targetAddr) || targetAddr.includes(pNorm)) return true;
        const pStreetNo = stripStreetRange(pNorm);
        return Boolean(targetStreetNo && pStreetNo && pStreetNo === targetStreetNo);
      });
    });
  }

  // 4. Matcha på Verksamhet mot Occupancies eller Property.name
  const rawOcc = cleanStr(rec.occupancyName);
  let matchedOcc: Occupancy | undefined;
  if (!matchedProp && rawOcc) {
    const occCore = normFacilityName(rawOcc);
    if (occCore.length >= 4) {
      matchedOcc = occupancies.find((o) => {
        const oCore = normFacilityName(o.name);
        return oCore && (oCore === occCore || oCore.includes(occCore) || occCore.includes(oCore));
      });
      if (matchedOcc) {
        matchedProp = propById.get(matchedOcc.propertyId);
      }
    }
    if (!matchedProp && occCore.length >= 4) {
      matchedProp = properties.find((p) => {
        const pCore = normFacilityName(p.name);
        return pCore && (pCore === occCore || pCore.includes(occCore) || occCore.includes(pCore));
      });
    }
  }

  // Matcha verksamhet inom vald fastighet
  if (matchedProp && !matchedOcc) {
    const propOccs = occupancies.filter((o) => o.propertyId === matchedProp!.id && !o.endDate);
    if (propOccs.length === 1) {
      matchedOcc = propOccs[0];
    } else if (propOccs.length > 1 && rawOcc) {
      const occNorm = normKey(rawOcc);
      const occCore = normFacilityName(rawOcc);
      matchedOcc =
        propOccs.find((o) => normKey(o.name) === occNorm) ||
        propOccs.find((o) => {
          const oCore = normFacilityName(o.name);
          return oCore && occCore && (oCore.includes(occCore) || occCore.includes(oCore));
        }) ||
        propOccs[0];
    }
  }

  return { property: matchedProp, occupancy: matchedOcc };
}

export function normalizeImportedWorkOrder(
  raw: Record<string, unknown>,
  properties: Property[],
  occupancies: Occupancy[],
  index: number,
  nowIso: string
): WorkOrder {
  const caseNo = normalizeCaseNo(cleanStr(raw.caseNo)) || `ÄR-IMP-${index + 1}`;
  const description = cleanStr(raw.description);
  const internalNotes = cleanStr(raw.internalNotes);
  const buildingNo = cleanStr(raw.buildingNo);
  const address = cleanStr(raw.address);
  const occupancyName = cleanStr(raw.occupancyName);
  const room = cleanStr(raw.room);
  const floor = cleanStr(raw.floor);
  const reporterName = cleanStr(raw.reporterName);
  const reporterContact = cleanStr(raw.reporterContact);
  const supplierName = cleanStr(raw.supplierName);
  const updatedBy = cleanStr(raw.updatedBy);
  const faultCategory = normalizeFaultCategory(cleanStr(raw.faultCategory));
  const status = normalizeWorkOrderStatus(cleanStr(raw.status));
  const priority = extractPriorityFromText(raw.priority, internalNotes);

  const rawAssigned = cleanStr(raw.assignedTo);
  const assignedParts = rawAssigned
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const assignedTo = assignedParts[0] || '';
  const involved = assignedParts.length > 1 ? assignedParts : undefined;

  const hasLinkedFile =
    typeof raw.hasLinkedFile === 'boolean'
      ? raw.hasLinkedFile
      : /^(ja|yes|true|1)$/i.test(cleanStr(raw.hasLinkedFile));

  const eventDate = normalizeDateValue(raw.eventDate);
  const dueDate = normalizeDateValue(raw.dueDate);
  const plannedDate = normalizeDateValue(raw.plannedDate);
  const closedAt =
    normalizeDateTimeValue(raw.closedAt) ||
    normalizeDateTimeValue(raw.archivedAt) ||
    normalizeDateTimeValue(raw.arkiverades) ||
    null;

  const { property, occupancy } = resolveWorkOrderPropertyAndOccupancy(
    {
      propertyId: cleanStr(raw.propertyId),
      buildingNo,
      address,
      occupancyName,
    },
    properties,
    occupancies
  );

  const title = deriveWorkOrderTitle({
    title: cleanStr(raw.title),
    description,
    faultCategory,
    room,
    occupancyName: occupancyName || occupancy?.name || property?.name,
    caseNo,
  });

  const existingLogs = Array.isArray(raw.logs) ? (raw.logs as WorkOrderLogEntry[]) : [];
  const logs: WorkOrderLogEntry[] = [...existingLogs];
  if (internalNotes && !logs.some((l) => l.text === internalNotes)) {
    logs.push({
      id: `log-imp-${caseNo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-1`,
      at: eventDate ? `${eventDate}T08:00:00Z` : nowIso,
      by: updatedBy || 'Import',
      text: internalNotes,
      kind: 'comment',
      visibility: 'internal',
    });
  }

  const rawType = cleanStr(raw.type) as WorkOrderType;
  const validTypes: WorkOrderType[] = ['Felanmälan', 'Säkerhet', 'Planerat underhåll', 'Anpassning'];
  const type: WorkOrderType = validTypes.includes(rawType)
    ? rawType
    : inferWorkOrderType(faultCategory, description);

  const kstl = cleanStr(raw.kstl) || occupancy?.kstl || occupancy?.costCenters?.[0]?.code || '';
  const costResponsibility: CostResponsibility =
    raw.costResponsibility === 'landlord' || raw.costResponsibility === 'verksamhet'
      ? raw.costResponsibility
      : 'fastighet';

  const id =
    cleanStr(raw.id) && !cleanStr(raw.id).startsWith('workorders-')
      ? cleanStr(raw.id)
      : `wo-${caseNo.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;

  const createdAt = cleanStr(raw.createdAt) && !cleanStr(raw.createdAt).startsWith(nowIso.slice(0, 10))
    ? cleanStr(raw.createdAt)
    : eventDate
    ? `${eventDate}T08:00:00Z`
    : nowIso;

  return {
    id,
    caseNo,
    propertyId: property?.id || cleanStr(raw.propertyId) || '',
    projectId: cleanStr(raw.projectId) || null,
    title,
    description,
    faultCategory,
    room: room || undefined,
    floor: floor || undefined,
    priority,
    type,
    status,
    costResponsibility,
    kstl,
    occupancyId: occupancy?.id,
    occupancyName: occupancyName || occupancy?.name || undefined,
    buildingNo: buildingNo || property?.objectNo || undefined,
    address: address || property?.address || undefined,
    hasLinkedFile,
    internalNotes: internalNotes || undefined,
    updatedBy: updatedBy || undefined,
    assignedTo,
    involved,
    reporterName: reporterName || undefined,
    reporterContact: reporterContact || undefined,
    supplierName: supplierName || undefined,
    dueDate,
    plannedDate: plannedDate || undefined,
    eventDate: eventDate || undefined,
    closedAt: closedAt || (status === 'Klart' || status === 'Stängd' ? (eventDate ? `${eventDate}T16:00:00Z` : null) : null),
    costSek: Number.isFinite(Number(raw.costSek)) ? Number(raw.costSek) : 0,
    checklist: Array.isArray(raw.checklist) ? raw.checklist : [],
    logs,
    orders: Array.isArray(raw.orders) ? raw.orders : [],
    source: cleanStr(raw.source) || 'csv-felanmalan',
    createdAt,
    updatedAt: closedAt || nowIso,
  };
}

function mergeWorkOrderLogs(
  prevLogs: WorkOrder['logs'] = [],
  incomingLogs: WorkOrder['logs'] = []
): WorkOrder['logs'] {
  const seen = new Set<string>();
  const merged: WorkOrder['logs'] = [];
  const pushUnique = (entry: WorkOrder['logs'][number]) => {
    const sig = `${(entry.at || '').trim()}|${(entry.by || '').trim().toLowerCase()}|${(entry.text || '').trim().toLowerCase()}`;
    const idKey = entry.id ? `id:${entry.id}` : '';
    if (seen.has(sig) || (idKey && seen.has(idKey))) return;
    seen.add(sig);
    if (idKey) seen.add(idKey);
    merged.push(entry);
  };
  for (const e of incomingLogs) pushUnique(e);
  for (const e of prevLogs) pushUnique(e);
  return merged.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}

function mergeNonEmptyRecord<T extends Record<string, unknown>>(prev: T, incoming: Partial<T>): T {
  const out: Record<string, unknown> = { ...prev };
  for (const [k, v] of Object.entries(incoming)) {
    if (v === undefined || v === null) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  return out as T;
}

export function mergeWorkOrdersByCaseNo(existing: WorkOrder[], incoming: WorkOrder[]): WorkOrder[] {
  const result = [...existing];
  const idxByCase = new Map<string, number>();
  const idxById = new Map<string, number>();

  result.forEach((w, idx) => {
    const caseKey = typeof w.caseNo === 'string' ? w.caseNo.trim().toLowerCase() : '';
    if (caseKey) idxByCase.set(caseKey, idx);
    if (w.id) idxById.set(w.id, idx);
  });

  for (const item of incoming) {
    const key = typeof item.caseNo === 'string' ? item.caseNo.trim().toLowerCase() : '';
    const existingIdx = key && idxByCase.has(key) ? idxByCase.get(key)! : idxById.get(item.id);
    if (existingIdx !== undefined) {
      const prev = result[existingIdx];
      const mergedChecklist = [...(prev.checklist || [])];
      for (const c of item.checklist || []) {
        if (!mergedChecklist.some((x) => x.id === c.id || (x.text && x.text === c.text))) {
          mergedChecklist.push(c);
        }
      }
      const mergedOrders = [...(prev.orders || [])];
      for (const o of item.orders || []) {
        if (!mergedOrders.some((x) => x.id === o.id)) {
          mergedOrders.push(o);
        }
      }
      result[existingIdx] = {
        ...mergeNonEmptyRecord(prev as unknown as Record<string, unknown>, item as unknown as Record<string, unknown>),
        id: prev.id,
        archived: prev.archived || item.archived || undefined,
        archivedAt: prev.archivedAt || item.archivedAt || undefined,
        logs: mergeWorkOrderLogs(prev.logs || [], item.logs || []),
        checklist: mergedChecklist,
        orders: mergedOrders,
      } as WorkOrder;
    } else {
      const nextIdx = result.length;
      result.push(item);
      if (key) idxByCase.set(key, nextIdx);
      idxById.set(item.id, nextIdx);
    }
  }

  return result;
}



