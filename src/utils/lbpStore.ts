import type { Occupancy, Property } from '../types/index.ts';

export type LbpDeptCode = 'VÅRDBO' | 'ORDBO' | 'HoF' | 'STAB' | 'Ej klassad';

export interface LbpRecord {
  id: string;
  sourcePropertyId?: string;
  occupancyText?: string;
  n: string;
  v: LbpDeptCode;
  t: string;
  o: string;
  a: string;
  fk: string;
  fn: string;
  y: number;
  l: number;
  s: string;
  p: string;
  _status?: 'Ny' | 'Ändrad';
}

export interface LbpForecastPoint {
  year: number;
  int: number;
  ext: number;
}

export interface LbpDeptStat {
  code: LbpDeptCode;
  name: string;
  total: number;
  sharePct: number;
  ext: number;
  int: number;
  staff: number;
  shared: number;
}

export const LBP_DEPT_META: Record<LbpDeptCode, { name: string; staff: number }> = {
  VÅRDBO: { name: 'Vård och omsorg', staff: 0 },
  ORDBO: { name: 'Ordinärt boende', staff: 0 },
  HoF: { name: 'Hälsa & förebyggande', staff: 0 },
  STAB: { name: 'Stab & Myndighet', staff: 0 },
  'Ej klassad': { name: 'Ej klassad', staff: 0 },
};

export const LBP_DEPT_STATS_2026: LbpDeptStat[] = [];

export const LBP_BASELINE_2026 = {
  totalLocs: 0,
  extLocs: 0,
  intLocs: 0,
  sharedLocs: 0,
  sharedPct: 0,
  totalAreaSqm: 0,
  totalStaff: 0,
  totalCostMnkr: 0,
  costSharePct: 0,
  avgRentAll: 0,
  avgRentExt: 0,
  avgRentInt: 0,
  rentDiffExtInt: 0,
};

export const LBP_TOTAL_STAFF = LBP_BASELINE_2026.totalStaff;
export const LBP_AVG_RENT_ALL = LBP_BASELINE_2026.avgRentAll;
export const LBP_RENT_DIFF_EXT_INT = LBP_BASELINE_2026.rentDiffExtInt;

export const LBP_BASE_FORECAST: LbpForecastPoint[] = [];

export const LBP_INITIAL_RAW: Array<Omit<LbpRecord, 'id'>> = [];

export function buildSeededLbpRecords(): LbpRecord[] {
  return LBP_INITIAL_RAW.map((r, i) => ({ ...r, id: `lbp_init_${i}` }));
}

/**
 * Ensures older local IndexedDB instances seeded with the earlier 6-record stub
 * are non-destructively upgraded to include all 108 baseline LBP records while
 * preserving any user-added or user-edited records.
 */
export function ensureFullLbpSeed(existing: LbpRecord[]): { records: LbpRecord[]; changed: boolean } {
  const seeded = buildSeededLbpRecords();
  if (!existing.length) {
    return { records: seeded, changed: true };
  }
  const hasAllInit = existing.filter((r) => r.id.startsWith('lbp_init_')).length >= seeded.length;
  if (hasAllInit) {
    return { records: existing, changed: false };
  }
  // Keep any user-modified or custom records, and backfill all 108 baseline records by signature
  const makeSig = (r: Pick<LbpRecord, 'n' | 'v' | 'o' | 'a' | 'y'>) =>
    `${normText(r.n)}|${r.v}|${normCode(r.o)}|${normText(r.a)}|${Math.round(r.y || 0)}`;

  const existingBySig = new Map<string, LbpRecord>();
  const customRecords: LbpRecord[] = [];
  for (const r of existing) {
    if (!r.id.startsWith('lbp_init_') || r._status) {
      customRecords.push(r);
    }
    existingBySig.set(makeSig(r), r);
  }

  const merged: LbpRecord[] = seeded.map((base) => {
    const prev = existingBySig.get(makeSig(base));
    return prev && prev._status ? { ...prev, id: base.id } : base;
  });

  const mergedSigs = new Set(merged.map((r) => makeSig(r)));
  for (const c of customRecords) {
    if (!mergedSigs.has(makeSig(c))) {
      merged.push(c);
    }
  }
  return { records: merged, changed: true };
}

const LBP_DB_NAME = 'omni-lbp-local-db';
const LBP_STORE_NAME = 'lokaler';
const LBP_DB_VERSION = 1;

class LbpIndexedDb {
  private db: IDBDatabase | null = null;

  async open(): Promise<IDBDatabase> {
    if (this.db) return this.db;
    if (typeof indexedDB === 'undefined') {
      throw new Error('IndexedDB saknas');
    }
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(LBP_DB_NAME, LBP_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LBP_STORE_NAME)) {
          db.createObjectStore(LBP_STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        this.db = req.result;
        resolve(this.db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async getAll(): Promise<LbpRecord[]> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(LBP_STORE_NAME, 'readonly').objectStore(LBP_STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as LbpRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
  }

  async put(record: LbpRecord): Promise<LbpRecord> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(LBP_STORE_NAME, 'readwrite').objectStore(LBP_STORE_NAME).put(record);
      req.onsuccess = () => resolve(record);
      req.onerror = () => reject(req.error);
    });
  }

  async delete(id: string): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const req = db.transaction(LBP_STORE_NAME, 'readwrite').objectStore(LBP_STORE_NAME).delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  async replaceAll(records: LbpRecord[]): Promise<void> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(LBP_STORE_NAME, 'readwrite');
      const store = tx.objectStore(LBP_STORE_NAME);
      store.clear();
      records.forEach((rec, idx) => {
        store.put({ ...rec, id: rec.id || `lbp_${Date.now()}_${idx}` });
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
}

export const lbpDb = new LbpIndexedDb();

function normText(v?: string): string {
  return String(v || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normCode(v?: string): string {
  return String(v || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function matchLbpRecordToProperty(
  rec: LbpRecord,
  properties: Property[]
): Property | undefined {
  if (!properties.length) return undefined;
  if (rec.o && rec.o !== '-') {
    const tokens = rec.o
      .split(/[,;/]/)
      .map((s) => normCode(s))
      .filter((s) => s.length >= 3);
    for (const tok of tokens) {
      const hit = properties.find(
        (p) => normCode(p.objectNo) === tok || normCode(p.propertyCode) === tok
      );
      if (hit) return hit;
    }
  }
  if (rec.a && rec.a !== '-') {
    const aNorm = normText(rec.a);
    const hit = properties.find((p) => {
      const pa = normText(p.address);
      return Boolean(pa && (pa === aNorm || pa.includes(aNorm) || aNorm.includes(pa)));
    });
    if (hit) return hit;
  }
  const nNorm = normText(rec.n);
  if (nNorm.length >= 3) {
    return properties.find((p) => normText(p.name) === nNorm);
  }
  return undefined;
}

function inferDeptForProperty(prop: Property, propOccs: Occupancy[]): LbpDeptCode {
  const hay = [
    prop.name,
    prop.governingProgram,
    ...propOccs.map(
      (o) => `${o.name} ${o.unit || ''} ${o.businessBranch || ''} ${o.typeText || ''}`
    ),
  ]
    .join(' ')
    .toLowerCase();
  if (/(stab|myndighet|huvudkontor|larmcentral|vaktmästeri|ledarna)/.test(hay)) return 'STAB';
  if (/(mötesplats|dagverksamhet|träffpunkt|senior|hof|hälsa|rehab)/.test(hay)) return 'HoF';
  if (
    /(hemtjänst|ordinärt|ordbo)/.test(
      hay
    )
  ) {
    return 'ORDBO';
  }
  return 'VÅRDBO';
}

export function mergeFastighetPropertiesIntoLbp(
  existing: LbpRecord[],
  properties: Property[],
  occupancies: Occupancy[]
): { records: LbpRecord[]; added: number; updated: number } {
  const next = existing.map((r) => ({ ...r }));
  let added = 0;
  let updated = 0;
  const occByProp = new Map<string, Occupancy[]>();
  for (const occ of occupancies) {
    const list = occByProp.get(occ.propertyId) || [];
    list.push(occ);
    occByProp.set(occ.propertyId, list);
  }

  for (const prop of properties) {
    const match = next.find((r) => matchLbpRecordToProperty(r, [prop]) !== undefined);
    const sqm = Number(prop.areaSqm ?? prop.totalAreaM2 ?? 0) || 0;
    const apts = Number(prop.apartmentsCount ?? 0) || 0;
    const endYear = (prop.contractEndYear || prop.contractTo || '').match(/\d{4}/)?.[0] || '';
    const isInternal =
      /stadsfastighet/i.test(prop.landlord || '') ||
      /intern/i.test(prop.landlordType || '');

    if (match) {
      let dirty = false;
      if (sqm > 0 && match.y === 0) {
        match.y = sqm;
        dirty = true;
      }
      if (apts > 0 && match.l === 0) {
        match.l = apts;
        dirty = true;
      }
      if (endYear && match.s === '-') {
        match.s = endYear;
        dirty = true;
      }
      if (dirty) {
        match._status = match._status === 'Ny' ? 'Ny' : 'Ändrad';
        updated++;
      }
    } else {
      const pOccs = occByProp.get(prop.id) || [];
      next.push({
        id: `lbp_prop_${prop.id}`,
        n: prop.name,
        v: inferDeptForProperty(prop, pOccs),
        t: prop.facilityCategoryLeb || pOccs[0]?.typeText || 'Verksamhetslokal',
        o: prop.objectNo || prop.propertyCode || '-',
        a: prop.address || '-',
        fk: isInternal ? 'Intern' : prop.landlord ? 'Extern' : '-',
        fn: prop.landlord || (isInternal ? 'Stadsfastigheter' : '-'),
        y: sqm,
        l: apts,
        s: endYear || '-',
        p: prop.allocationPrinciple || '-',
        _status: 'Ny',
      });
      added++;
    }
  }

  return { records: next, added, updated };
}

/** Live projection. No IndexedDB seed, imported planning copy or duplicate occupancy area. */
export function buildLiveLbpRecords(properties: Property[], occupancies: Occupancy[], date = new Date().toISOString().slice(0, 10)): LbpRecord[] {
  const activeByProperty = new Map<string, Occupancy[]>();
  for (const occ of occupancies) {
    if (occ.archived || (occ.endDate && occ.endDate <= date) || (occ.startDate && occ.startDate > date)) continue;
    const group = activeByProperty.get(occ.propertyId) || [];
    group.push(occ);
    activeByProperty.set(occ.propertyId, group);
  }
  const positive = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };
  const dept = (occ: Occupancy): LbpDeptCode => {
    const label = [occ.typeText, occ.facilityType, occ.businessBranch, occ.unit, occ.name].filter(Boolean).join(' ').toLowerCase();
    if (/\b(stab|myndighet|huvudkontor)\b/.test(label)) return 'STAB';
    if (/mötesplats|dagverksamhet|träffpunkt|hälsa.{0,8}förebygg|\bhof\b/.test(label)) return 'HoF';
    if (/hemtjänst|ordinärt boende|\bordbo\b/.test(label)) return 'ORDBO';
    if (/vård.{0,14}omsorgsboende|vårdbo|särskilt boende|säbo/.test(label)) return 'VÅRDBO';
    return 'Ej klassad';
  };
  const seen = new Set<string>();
  return properties.filter((p) => !p.archived).flatMap((p) => {
    const key = p.objectNo?.trim() ? 'obj:' + p.objectNo.trim().toUpperCase() : 'id:' + p.id;
    if (seen.has(key)) return [];
    seen.add(key);
    const group = activeByProperty.get(p.id) || [];
    const classified = [...new Set(group.map(dept).filter((d) => d !== 'Ej klassad'))];
    const owner = String(p.landlordType || '').trim().toLowerCase();
    const internal = /^intern/.test(owner) || /stadsfastighet/i.test(p.landlord || '');
    const external = /^extern/.test(owner) || Boolean(p.landlord && p.landlord.trim() !== '-');
    return [{
      id: 'lbp_prop_' + p.id, sourcePropertyId: p.id,
      n: p.name, occupancyText: [...new Set(group.map((o) => o.name).filter(Boolean))].join(', '),
      v: classified.length === 1 ? classified[0] : 'Ej klassad',
      t: [...new Set(group.map((o) => o.typeText || o.facilityType || '').filter(Boolean))].join(', ') || p.facilityCategoryLeb || '-',
      o: p.objectNo || p.propertyCode || '-', a: p.address || '-',
      fk: internal ? 'Intern' : external ? 'Extern' : '-', fn: p.landlord || '-',
      y: positive(p.areaSqm) || positive(p.totalAreaM2), l: positive(p.apartmentsCount),
      s: (p.contractEndYear || p.contractTo || '').match(/\d{4}/)?.[0] || '-', p: p.allocationPrinciple || '-',
    }];
  });
}
