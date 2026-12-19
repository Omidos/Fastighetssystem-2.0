/**
 * STRIKT LOCAL-FIRST INDEXEDDB & FILMOTOR FÖR OMNI FASTIGHETSSYSTEM (Fastighetssystem)
 *
 * - All filtolkning (.xls, .xlsx, .csv, .json), mappning, förhandsvisning och export
 *   sker 100 % lokalt i webbläsaren. Ingen nätverkstrafik skickas någonsin.
 * - All sparad data lagras i lokal IndexedDB ("omni-fastighet-local-db").
 * - Använder aldrig localStorage som huvuddatabas.
 */

import * as XLSX from 'xlsx';
import {
  FULL_SYSTEM_TARGET,
  ImportExportTarget,
  SYSTEM_MODULES,
  SYSTEM_MODULE_LIST,
  SystemModuleDefinition,
  SystemModuleField,
  SystemModuleKey,
} from '../config/systemModules.ts';
import type {
  BackupBundle,
  CostCenterEntry,
  Occupancy,
  ProjectChecklistTemplate,
  Property,
  PropertyManager,
  PropertyOwner,
  Supplier,
} from '../types/index.ts';
import { convertFastighetV2ToBundle, isFastighetV2DatabaseJson } from './fastighetV2Adapter.ts';
import { parseAnyDatabaseJson } from './vault.ts';
import { normalizeImportedWorkOrder } from './workorderImport.ts';
import { inferBatchBudgetYear, normalizeImportedPurchase } from './purchaseImport.ts';
import {
  DEFAULT_CHECKLIST_TEMPLATES,
  FASTIGHET_SEED_OCCUPANCIES,
  FASTIGHET_SEED_PROPERTIES,
  FASTIGHET_SEED_PROPERTY_MANAGERS,
  FASTIGHET_SEED_PROPERTY_OWNERS,
} from './fastighetSeedData.ts';

export type LocalFileFormat = 'xlsx' | 'xls' | 'csv' | 'json';

export interface ParsedSheet {
  name: string;
  headers: string[];
  rows: string[][];
}

export interface ParsedLocalImportFile {
  fileName: string;
  fileSize: number;
  extension: LocalFileFormat;
  sheets: ParsedSheet[];
  /** Om filen är en JSON-backup med flera moduler (t.ex. Hela systemet). */
  fullSystemJson?: Record<string, Record<string, unknown>[]>;
  /** Komplett tolkad databas-bundle (inkl. installationer, budget, mallar, loggar m.m.). */
  fullSystemBundle?: BackupBundle;
}

/** Mappningsvärde per källkolumn: "" (Importera inte) eller "<moduleKey>::<fieldKey>". */
export type ColumnMappingValue = '' | `${string}::${string}`;

export interface MappedImportResult {
  tables: Record<string, Record<string, unknown>[]>;
  warnings: string[];
  totalRows: number;
}

interface StoredModuleTable {
  moduleKey: string;
  updatedAt: string;
  records: Record<string, unknown>[];
}

interface StoredSingleRecord extends Record<string, unknown> {
  _recordKey: string;
}

export interface LocalDailyBackupEntry {
  id: string;
  dateKey: string; // YYYY-MM-DD
  kind: 'daily' | 'manual';
  label?: string;
  createdAt: string;
  counts: Record<string, number>;
  tables: Record<string, Record<string, unknown>[]>;
}

export interface StoredEmbeddedBlob {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  blob: Blob;
  createdAt: string;
}

export interface RecordLockState {
  locked: boolean;
  lockedByOther: boolean;
  lockedBy: string | null;
  lockedAt: string | null;
  expired: boolean;
}

const DB_NAME = 'omni-fastighet-local-db';
const DB_VERSION = 6;
const STORE_TABLES = 'module_tables'; // Äldre monolitisk store (behålls för säker migrering)
const STORE_DAILY_BACKUPS = 'daily_backups';
const STORE_EMBEDDED_BLOBS = 'embedded_blobs';
const STORE_APP_META = 'app_meta';
const TEMP_SESSION_PREFIX = 'omni_import_tmp_';

export const RECORD_LOCK_TTL_MS = 30 * 60 * 1000; // 30 minuter
export const DAILY_BACKUP_RETENTION_DAYS = 100;
export const EMBEDDED_BLOB_MAX_BYTES = 2 * 1024 * 1024; // 2 MB för offline-inbäddade filer

const EXTRA_PER_RECORD_STORES = [
  'keys',
  'contracts',
  'suppliers',
  'propertyOwners',
  'propertyManagers',
  'checklistTemplates',
  'todos',
] as const;
const PER_RECORD_STORE_KEYS = new Set<string>([
  ...SYSTEM_MODULE_LIST.map((m) => m.key),
  ...EXTRA_PER_RECORD_STORES,
]);

function isPerRecordStore(moduleKey: string): boolean {
  return PER_RECORD_STORE_KEYS.has(moduleKey);
}

function normalizeKeySegment(value: unknown): string {
  return String(value ?? '').trim();
}

export function computeRecordKey(
  moduleKey: string,
  record: Record<string, unknown>,
  fallbackIndex?: number
): string {
  if (moduleKey === 'properties') {
    const objNo = normalizeKeySegment(record.objectNo);
    if (objNo) return `obj:${objNo.toLowerCase()}`;
  }
  const mod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[moduleKey];
  if (mod) {
    const idVal = normalizeKeySegment(record[mod.idField]);
    if (idVal) return idVal;
    for (const mk of mod.matchKeys) {
      const v = normalizeKeySegment(record[mk]);
      if (v) return `${mk}:${v.toLowerCase()}`;
    }
  }
  const id = normalizeKeySegment(record.id);
  if (id) return id;
  return `${moduleKey}-${Date.now().toString(36)}-${fallbackIndex ?? Math.random().toString(36).slice(2, 7)}`;
}

function stripInternalRecordKey(raw: Record<string, unknown>): Record<string, unknown> {
  if (!('_recordKey' in raw)) return { ...raw };
  const copy = { ...raw };
  delete copy._recordKey;
  return copy;
}

export function stripRecordLockFields<T extends Record<string, unknown>>(record: T): T {
  const copy: Record<string, unknown> = { ...record };
  if ('lockedBy' in copy) copy.lockedBy = null;
  if ('lockedAt' in copy) copy.lockedAt = null;
  return copy as T;
}

export function getRecordLockState(
  record?: { lockedBy?: string | null; lockedAt?: string | null } | null,
  currentUserName?: string
): RecordLockState {
  const lockedBy = record?.lockedBy ? String(record.lockedBy).trim() : null;
  const lockedAt = record?.lockedAt ? String(record.lockedAt).trim() : null;
  if (!lockedBy) {
    return { locked: false, lockedByOther: false, lockedBy: null, lockedAt: null, expired: false };
  }
  let expired = false;
  if (lockedAt) {
    const ts = Date.parse(lockedAt);
    if (Number.isFinite(ts) && Date.now() - ts > RECORD_LOCK_TTL_MS) {
      expired = true;
    }
  }
  const locked = !expired;
  const normalizedCurrent = (currentUserName || '').trim().toLowerCase();
  const normalizedLockedBy = lockedBy.toLowerCase();
  const lockedByOther = locked && (!normalizedCurrent || normalizedLockedBy !== normalizedCurrent);
  return { locked, lockedByOther, lockedBy, lockedAt, expired };
}

export function assertRecordNotLockedByOther(
  record?: { lockedBy?: string | null; lockedAt?: string | null } | null,
  currentUserName?: string
): void {
  const state = getRecordLockState(record, currentUserName);
  if (state.lockedByOther && state.lockedBy) {
    throw new Error(
      `Posten redigeras just nu av ${state.lockedBy}. Vänta tills redigeringen är klar innan du sparar.`
    );
  }
}

function openOmniDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB stöds inte i denna webbläsare.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_TABLES)) {
        db.createObjectStore(STORE_TABLES, { keyPath: 'moduleKey' });
      }
      for (const storeKey of PER_RECORD_STORE_KEYS) {
        if (!db.objectStoreNames.contains(storeKey)) {
          const store = db.createObjectStore(storeKey, { keyPath: '_recordKey' });
          store.createIndex('by_id', 'id', { unique: false });
          store.createIndex('by_updatedAt', 'updatedAt', { unique: false });
        }
      }
      if (!db.objectStoreNames.contains(STORE_DAILY_BACKUPS)) {
        const bStore = db.createObjectStore(STORE_DAILY_BACKUPS, { keyPath: 'id' });
        bStore.createIndex('by_dateKey', 'dateKey', { unique: false });
        bStore.createIndex('by_createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_EMBEDDED_BLOBS)) {
        db.createObjectStore(STORE_EMBEDDED_BLOBS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_APP_META)) {
        db.createObjectStore(STORE_APP_META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Kunde inte öppna lokal IndexedDB.'));
  });
}

async function readLegacyTable(db: IDBDatabase, moduleKey: string): Promise<Record<string, unknown>[]> {
  if (!db.objectStoreNames.contains(STORE_TABLES)) return [];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_TABLES, 'readonly');
    const req = tx.objectStore(STORE_TABLES).get(moduleKey);
    req.onsuccess = () => {
      const entry = req.result as StoredModuleTable | undefined;
      resolve(Array.isArray(entry?.records) ? entry.records : []);
    };
    req.onerror = () => reject(req.error || new Error(`Kunde inte läsa äldre ${moduleKey}.`));
  });
}

async function migrateLegacyRecordsIfNeeded(
  db: IDBDatabase,
  moduleKey: string
): Promise<Record<string, unknown>[]> {
  const legacy = await readLegacyTable(db, moduleKey);
  if (legacy.length === 0) return [];
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(moduleKey, 'readwrite');
    const store = tx.objectStore(moduleKey);
    legacy.forEach((rec, idx) => {
      const item: StoredSingleRecord = {
        ...rec,
        _recordKey: computeRecordKey(moduleKey, rec, idx),
      };
      store.put(item);
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error(`Kunde inte migrera ${moduleKey}.`));
  });
  return legacy;
}

export async function readModuleTable(moduleKey: string): Promise<Record<string, unknown>[]> {
  const db = await openOmniDb();
  try {
    if (isPerRecordStore(moduleKey) && db.objectStoreNames.contains(moduleKey)) {
      const rows = await new Promise<StoredSingleRecord[]>((resolve, reject) => {
        const tx = db.transaction(moduleKey, 'readonly');
        const req = tx.objectStore(moduleKey).getAll();
        req.onsuccess = () => resolve((req.result as StoredSingleRecord[]) || []);
        req.onerror = () =>
          reject(req.error || new Error(`Kunde inte läsa ${moduleKey} från IndexedDB.`));
      });
      if (rows.length > 0) {
        return rows.map(stripInternalRecordKey);
      }
      // Engångsmigrering från tidigare module_tables om per-post-lagret är tomt
      return await migrateLegacyRecordsIfNeeded(db, moduleKey);
    }
    return await readLegacyTable(db, moduleKey);
  } finally {
    db.close();
  }
}

export async function getRecordByKey(
  moduleKey: string,
  keyOrId: string
): Promise<Record<string, unknown> | null> {
  const cleanKey = normalizeKeySegment(keyOrId);
  if (!cleanKey) return null;
  const db = await openOmniDb();
  try {
    if (!isPerRecordStore(moduleKey) || !db.objectStoreNames.contains(moduleKey)) {
      const list = await readLegacyTable(db, moduleKey);
      return (
        list.find(
          (r) =>
            normalizeKeySegment(r.id) === cleanKey ||
            normalizeKeySegment(r.objectNo).toLowerCase() === cleanKey.toLowerCase()
        ) || null
      );
    }
    return await new Promise<Record<string, unknown> | null>((resolve, reject) => {
      const tx = db.transaction(moduleKey, 'readonly');
      const store = tx.objectStore(moduleKey);
      const directKey =
        moduleKey === 'properties' && !cleanKey.startsWith('obj:')
          ? `obj:${cleanKey.toLowerCase()}`
          : cleanKey;
      const req = store.get(directKey);
      req.onsuccess = () => {
        if (req.result) {
          resolve(stripInternalRecordKey(req.result as StoredSingleRecord));
          return;
        }
        const rawReq = store.get(cleanKey);
        rawReq.onsuccess = () => {
          if (rawReq.result) {
            resolve(stripInternalRecordKey(rawReq.result as StoredSingleRecord));
            return;
          }
          if (store.indexNames.contains('by_id')) {
            const idxReq = store.index('by_id').get(cleanKey);
            idxReq.onsuccess = () =>
              resolve(
                idxReq.result ? stripInternalRecordKey(idxReq.result as StoredSingleRecord) : null
              );
            idxReq.onerror = () => resolve(null);
          } else {
            resolve(null);
          }
        };
        rawReq.onerror = () => resolve(null);
      };
      req.onerror = () => reject(req.error || new Error(`Kunde inte läsa post i ${moduleKey}.`));
    });
  } finally {
    db.close();
  }
}

export async function putSingleRecord(
  moduleKey: string,
  record: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const db = await openOmniDb();
  try {
    const clean = stripInternalRecordKey(record);
    if (!isPerRecordStore(moduleKey) || !db.objectStoreNames.contains(moduleKey)) {
      const existing = await readLegacyTable(db, moduleKey);
      const id = normalizeKeySegment(clean.id);
      const next = id
        ? [...existing.filter((r) => normalizeKeySegment(r.id) !== id), clean]
        : [...existing, clean];
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_TABLES, 'readwrite');
        tx.objectStore(STORE_TABLES).put({
          moduleKey,
          updatedAt: new Date().toISOString(),
          records: next,
        } satisfies StoredModuleTable);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(`Kunde inte spara post i ${moduleKey}.`));
      });
      return clean;
    }

    const nextKey = computeRecordKey(moduleKey, clean);
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(moduleKey, 'readwrite');
      const store = tx.objectStore(moduleKey);
      const id = normalizeKeySegment(clean.id);
      const writeItem = () => {
        store.put({
          ...clean,
          _recordKey: nextKey,
        } satisfies StoredSingleRecord);
      };

      // Om objektnummer ändrats för en befintlig fastighet: rensa gammal nyckel med samma id
      if (id && store.indexNames.contains('by_id')) {
        const idxReq = store.index('by_id').getAll(id);
        idxReq.onsuccess = () => {
          const matches = (idxReq.result as StoredSingleRecord[]) || [];
          for (const m of matches) {
            if (m._recordKey && m._recordKey !== nextKey) {
              store.delete(m._recordKey);
            }
          }
          writeItem();
        };
        idxReq.onerror = () => writeItem();
      } else {
        writeItem();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`Kunde inte spara post i ${moduleKey}.`));
    });
    return clean;
  } finally {
    db.close();
  }
}

export async function deleteSingleRecord(moduleKey: string, keyOrId: string): Promise<void> {
  const cleanKey = normalizeKeySegment(keyOrId);
  if (!cleanKey) return;
  const db = await openOmniDb();
  try {
    if (!isPerRecordStore(moduleKey) || !db.objectStoreNames.contains(moduleKey)) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(moduleKey, 'readwrite');
      const store = tx.objectStore(moduleKey);
      store.delete(cleanKey);
      if (moduleKey === 'properties' && !cleanKey.startsWith('obj:')) {
        store.delete(`obj:${cleanKey.toLowerCase()}`);
      }
      if (store.indexNames.contains('by_id')) {
        const idxReq = store.index('by_id').getAll(cleanKey);
        idxReq.onsuccess = () => {
          const matches = (idxReq.result as StoredSingleRecord[]) || [];
          for (const m of matches) {
            if (m._recordKey) store.delete(m._recordKey);
          }
        };
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`Kunde inte ta bort post i ${moduleKey}.`));
    });
  } finally {
    db.close();
  }
}

export async function acquireRecordLock<T extends Record<string, unknown>>(
  moduleKey: string,
  record: T,
  actorName: string
): Promise<T> {
  const key = computeRecordKey(moduleKey, record);
  const existing = (await getRecordByKey(moduleKey, String(record.id || key))) || record;
  assertRecordNotLockedByOther(existing, actorName);
  const lockedRecord: Record<string, unknown> = {
    ...record,
    lockedBy: actorName,
    lockedAt: new Date().toISOString(),
  };
  await putSingleRecord(moduleKey, lockedRecord);
  return lockedRecord as T;
}

export async function releaseRecordLock<T extends Record<string, unknown>>(
  moduleKey: string,
  record: T
): Promise<T> {
  const unlockedRecord = stripRecordLockFields(record);
  await putSingleRecord(moduleKey, unlockedRecord);
  return unlockedRecord;
}

export async function clearAllRecordLocks(moduleKey?: string): Promise<void> {
  const targets = moduleKey ? [moduleKey] : SYSTEM_MODULE_LIST.map((m) => m.key);
  const db = await openOmniDb();
  try {
    for (const key of targets) {
      if (!db.objectStoreNames.contains(key)) continue;
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(key, 'readwrite');
        const store = tx.objectStore(key);
        const req = store.getAll();
        req.onsuccess = () => {
          const rows = (req.result as StoredSingleRecord[]) || [];
          for (const row of rows) {
            if (row.lockedBy || row.lockedAt) {
              store.put({ ...row, lockedBy: null, lockedAt: null });
            }
          }
        };
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error(`Kunde inte rensa lås i ${key}.`));
      });
    }
  } finally {
    db.close();
  }
}

export async function readAllModuleTables(): Promise<Record<string, Record<string, unknown>[]>> {
  const out: Record<string, Record<string, unknown>[]> = {};
  for (const mod of SYSTEM_MODULE_LIST) {
    out[mod.key] = await readModuleTable(mod.key);
  }
  return out;
}

const PUBLIC_WEB_URL_RE = /^https?:\/\/(www\.)?(exempel\.se|exempel\.se|exempel\.se)/i;
const PLACEHOLDER_OBJ_NO_RE = /^(saknas\d*|auto-[a-z0-9-]+)$/i;
const NON_ZERO_PRESERVE_FIELDS = new Set([
  'totalAreaM2',
  'areaSqm',
  'apartmentsCount',
  'baseRentYearSek',
  'lat',
  'lng',
  'budgetTotalSek',
  'spentTotalSek',
  'costSek',
]);

function normMatchText(value: unknown): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function normAddressKey(value: unknown): string {
  const base = String(value ?? '')
    .split(',')[0]
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    // Normalisera t.ex. "Exempelgatan 1 A" -> "exempelgatan 1a"
    .replace(/(\d)\s+([a-zåäö])\b/gi, '$1$2');
  return base;
}

function isEmptyMergeValue(value: unknown): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === 'string') {
    const t = value.trim();
    return t === '' || t === '-' || t === '–' || t === '—';
  }
  return false;
}

/**
 * Icke-destruktiv fältsammanslagning: bevarar befintliga ifyllda värden (t.ex. offentliga
 * koordinater, postadress, hyresvärd, exempel.se-hemsida) när importen har tomma celler.
 */
export function mergeRecordNonDestructive<T extends Record<string, unknown>>(
  existing: T,
  incoming: Record<string, unknown>
): T {
  const out: Record<string, unknown> = { ...existing };

  for (const [k, rawVal] of Object.entries(incoming)) {
    if (k === '_recordKey') continue;
    if (k === 'id') {
      if (isEmptyMergeValue(out.id) && !isEmptyMergeValue(rawVal)) out.id = rawVal;
      continue;
    }
    if (isEmptyMergeValue(rawVal)) continue;

    // Skydda icke-noll numeriska värden (t.ex. area, lat, lng, platser) från tomma 0-defaultvärden
    if (
      NON_ZERO_PRESERVE_FIELDS.has(k) &&
      typeof rawVal === 'number' &&
      rawVal === 0 &&
      typeof out[k] === 'number' &&
      (out[k] as number) !== 0
    ) {
      continue;
    }

    // Uppgradera aldrig ett riktigt objektnummer tillbaka till SaknasXX
    if (k === 'objectNo') {
      const existingObj = String(out.objectNo ?? '').trim();
      const incomingObj = String(rawVal).trim();
      if (existingObj && !PLACEHOLDER_OBJ_NO_RE.test(existingObj) && PLACEHOLDER_OBJ_NO_RE.test(incomingObj)) {
        continue;
      }
      out.objectNo = incomingObj;
      if (!PLACEHOLDER_OBJ_NO_RE.test(incomingObj)) {
        out.objectNoAuto = false;
      }
      continue;
    }

    // Publika exempel.se/hemso.se/exempelfastigheter.se-länkar hör hemma i websiteUrl, inte sharepointUrl
    if (k === 'sharepointUrl' && typeof rawVal === 'string' && PUBLIC_WEB_URL_RE.test(rawVal.trim())) {
      if (isEmptyMergeValue(out.websiteUrl)) {
        out.websiteUrl = rawVal.trim();
      }
      continue;
    }

    // Slå ihop kostnadsställen (Verksamhet äger sina KSTL) utan att tappa befintliga koder
    if (k === 'costCenters' && Array.isArray(rawVal)) {
      const existingList = Array.isArray(out.costCenters) ? (out.costCenters as CostCenterEntry[]) : [];
      const byCode = new Map<string, CostCenterEntry>();
      for (const cc of existingList) {
        const code = String(cc?.code ?? '').trim();
        if (code) byCode.set(code.toUpperCase(), { code, name: String(cc.name ?? '').trim() });
      }
      for (const cc of rawVal as CostCenterEntry[]) {
        const code = String(cc?.code ?? '').trim();
        if (code) {
          const prev = byCode.get(code.toUpperCase());
          byCode.set(code.toUpperCase(), {
            code,
            name: String(cc.name ?? '').trim() || prev?.name || '',
          });
        }
      }
      out.costCenters = Array.from(byCode.values());
      continue;
    }

    out[k] = rawVal;
  }

  return out as T;
}

function makeAllMatchKeys(
  record: Record<string, unknown>,
  mod?: SystemModuleDefinition
): string[] {
  const keys: string[] = [];
  const add = (k: string, val: string) => {
    if (val) keys.push(`${k}:${val}`);
  };

  const idField = mod?.idField || 'id';
  add('id', normMatchText(record[idField]));

  if (!mod) return keys;

  for (const field of mod.matchKeys) {
    const raw = record[field];
    if (field === 'address') {
      add('address', normAddressKey(raw));
    } else if (field === 'objectNo') {
      const v = normMatchText(raw);
      if (v && !PLACEHOLDER_OBJ_NO_RE.test(v)) add('objectNo', v);
    } else if (field === 'kstl') {
      const v = normMatchText(raw);
      if (v) add('kstl', v);
      if (Array.isArray(record.costCenters)) {
        for (const cc of record.costCenters as CostCenterEntry[]) {
          const code = normMatchText(cc?.code);
          if (code) add('kstl', code);
        }
      }
    } else {
      add(field, normMatchText(raw));
    }
  }

  // Extra stabil nyckel för verksamheter kopplade till samma fastighet
  if (mod.key === 'occupancies') {
    const pid = normMatchText(record.propertyId);
    const name = normMatchText(record.name);
    if (pid && name) add('prop_name', `${pid}::${name}`);
  }

  return Array.from(new Set(keys));
}

function findMatchingIndex(
  keys: string[],
  indexByKey: Map<string, number>
): number | undefined {
  for (const mk of keys) {
    const idx = indexByKey.get(mk);
    if (idx !== undefined) return idx;
  }
  return undefined;
}

/**
 * Slår ihop Fastigheter (adress + objektnummer) med befintliga poster och offentlig
 * grunddata från exempel.se / Stadsatlas / Exempelfastigheter / Exempelbolaget utan att skriva över ifyllda fält med tomma.
 */
export function mergePropertiesWithDefaults(
  existing: Property[],
  incoming: Property[],
  includePublicSeed = false
): Property[] {
  const propMod = SYSTEM_MODULES.properties;
  const merged: Property[] = [];
  const indexByKey = new Map<string, number>();

  const registerKeys = (rec: Property, idx: number) => {
    for (const mk of makeAllMatchKeys(rec as unknown as Record<string, unknown>, propMod)) {
      if (!indexByKey.has(mk)) indexByKey.set(mk, idx);
    }
  };

  // 1. Lägg in befintliga användarposter först (bevarar deras stabila ID:n)
  for (const p of existing) {
    const clean = stripInternalRecordKey(p as unknown as Record<string, unknown>) as unknown as Property;
    const idx = merged.length;
    merged.push(clean);
    registerKeys(clean, idx);
  }

  // 2. Berika / komplettera med inbyggd offentlig grunddata (fyller bara saknade fält, skapar saknade fastigheter)
  if (includePublicSeed) {
    for (const seed of FASTIGHET_SEED_PROPERTIES) {
      const seedClean = { ...seed };
      const keys = makeAllMatchKeys(seedClean as unknown as Record<string, unknown>, propMod);
      const matchIdx = findMatchingIndex(keys, indexByKey);
      if (matchIdx !== undefined) {
        // Offentlig grunddata ligger som bas, befintliga användarändringar vinner över seed
        merged[matchIdx] = mergeRecordNonDestructive(
          seedClean as unknown as Record<string, unknown>,
          merged[matchIdx] as unknown as Record<string, unknown>
        ) as unknown as Property;
        merged[matchIdx].id = existing[matchIdx]?.id || merged[matchIdx].id;
        registerKeys(merged[matchIdx], matchIdx);
      } else {
        const idx = merged.length;
        merged.push(seedClean);
        registerKeys(seedClean, idx);
      }
    }
  }

  // 3. Slå ihop inkommande importerade fastigheter (inkommande icke-tomma fält vinner, tomma bevarar grunddata)
  for (const inc of incoming) {
    const cleanInc = stripInternalRecordKey(inc as unknown as Record<string, unknown>) as unknown as Property;
    const keys = makeAllMatchKeys(cleanInc as unknown as Record<string, unknown>, propMod);
    const matchIdx = findMatchingIndex(keys, indexByKey);
    if (matchIdx !== undefined) {
      const updated = mergeRecordNonDestructive(
        merged[matchIdx] as unknown as Record<string, unknown>,
        cleanInc as unknown as Record<string, unknown>
      ) as unknown as Property;
      merged[matchIdx] = updated;
      registerKeys(updated, matchIdx);
    } else {
      const idx = merged.length;
      merged.push(cleanInc);
      registerKeys(cleanInc, idx);
    }
  }

  return merged;
}

/**
 * Löser en verksamhets koppling (propertyId) mot sammanslagna Fastigheter
 * via ID, objektnummer, fastighetsbeteckning, normaliserad gatuadress eller fastighetsnamn.
 */
function resolvePropertyIdForOccupancy(
  rawRef: string | undefined,
  mergedProperties: Property[]
): string | undefined {
  const ref = String(rawRef ?? '').trim();
  if (!ref) return undefined;
  const low = normMatchText(ref);
  const addrLow = normAddressKey(ref);

  const exactId = mergedProperties.find((p) => normMatchText(p.id) === low);
  if (exactId) return exactId.id;
  const byObj = mergedProperties.find(
    (p) => p.objectNo && !PLACEHOLDER_OBJ_NO_RE.test(p.objectNo) && normMatchText(p.objectNo) === low
  );
  if (byObj) return byObj.id;
  const byCode = mergedProperties.find((p) => p.propertyCode && normMatchText(p.propertyCode) === low);
  if (byCode) return byCode.id;
  const byAddr = mergedProperties.find((p) => p.address && normAddressKey(p.address) === addrLow);
  if (byAddr) return byAddr.id;
  const byName = mergedProperties.find((p) => normMatchText(p.name) === low);
  if (byName) return byName.id;
  return ref;
}

/**
 * Slår ihop Verksamheter (Hemtjänst, SÄBO, Vårdboende, HSL m.fl. — ägare av KSTL & exempel.se-hemsida)
 * med befintliga poster och offentlig grunddata, korrekt kopplade till sammanslagna Fastigheter.
 */
export function mergeOccupanciesWithDefaults(
  existing: Occupancy[],
  incoming: Occupancy[],
  mergedProperties: Property[],
  includePublicSeed = false
): Occupancy[] {
  const merged: Occupancy[] = [];

  const getKstlSet = (o: Occupancy): string[] => {
    const codes = new Set<string>();
    if (o.kstl && o.kstl.trim()) codes.add(normMatchText(o.kstl));
    for (const cc of o.costCenters || []) {
      if (cc?.code && cc.code.trim()) codes.add(normMatchText(cc.code));
    }
    return Array.from(codes);
  };

  const findMatch = (cand: Occupancy): number => {
    const candId = normMatchText(cand.id);
    const candPid = normMatchText(cand.propertyId);
    const candName = normMatchText(cand.name);
    const candKstls = getKstlSet(cand);

    if (candId) {
      const idx = merged.findIndex((o) => normMatchText(o.id) === candId);
      if (idx >= 0) return idx;
    }
    if (candPid && candKstls.length > 0) {
      const idx = merged.findIndex(
        (o) => normMatchText(o.propertyId) === candPid && getKstlSet(o).some((c) => candKstls.includes(c))
      );
      if (idx >= 0) return idx;
    }
    if (candPid && candName) {
      const idx = merged.findIndex(
        (o) => normMatchText(o.propertyId) === candPid && normMatchText(o.name) === candName
      );
      if (idx >= 0) return idx;
    }
    if (candKstls.length > 0) {
      const idx = merged.findIndex((o) => getKstlSet(o).some((c) => candKstls.includes(c)));
      if (idx >= 0) return idx;
    }
    if (candName && !candPid) {
      const idx = merged.findIndex((o) => normMatchText(o.name) === candName);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  // Mappa seed-propertyId (t.ex. prop-exempel) till faktiskt ID i mergedProperties
  const seedPropIdToActual = new Map<string, string>();
  for (const sp of FASTIGHET_SEED_PROPERTIES) {
    const resolved =
      mergedProperties.find((p) => p.id === sp.id)?.id ||
      (sp.objectNo
        ? mergedProperties.find((p) => normMatchText(p.objectNo) === normMatchText(sp.objectNo))?.id
        : undefined) ||
      (sp.address
        ? mergedProperties.find((p) => normAddressKey(p.address) === normAddressKey(sp.address))?.id
        : undefined) ||
      mergedProperties.find((p) => normMatchText(p.name) === normMatchText(sp.name))?.id;
    if (resolved) seedPropIdToActual.set(sp.id, resolved);
  }

  // 1. Befintliga verksamheter
  for (const o of existing) {
    const clean = stripInternalRecordKey(o as unknown as Record<string, unknown>) as unknown as Occupancy;
    const resolvedPid = resolvePropertyIdForOccupancy(clean.propertyId, mergedProperties);
    merged.push({ ...clean, propertyId: resolvedPid || clean.propertyId });
  }

  // 2. Offentlig grunddata för verksamheter (inkl. exempel.se-hemsidor)
  if (includePublicSeed) {
    for (const seed of FASTIGHET_SEED_OCCUPANCIES) {
      const actualPid = seedPropIdToActual.get(seed.propertyId);
      if (!actualPid) continue;
      const seedOcc: Occupancy = {
        ...seed,
        propertyId: actualPid,
        costCenters: seed.costCenters ? seed.costCenters.map((cc) => ({ ...cc })) : undefined,
      };
      const idx = findMatch(seedOcc);
      if (idx >= 0) {
        const prevId = merged[idx].id;
        merged[idx] = mergeRecordNonDestructive(
          seedOcc as unknown as Record<string, unknown>,
          merged[idx] as unknown as Record<string, unknown>
        ) as unknown as Occupancy;
        merged[idx].id = prevId;
      } else {
        merged.push(seedOcc);
      }
    }
  }

  // 3. Importerade verksamheter (slås ihop icke-destruktivt med befintlig & offentlig data)
  for (const inc of incoming) {
    const cleanInc = stripInternalRecordKey(inc as unknown as Record<string, unknown>) as unknown as Occupancy;
    const resolvedPid = resolvePropertyIdForOccupancy(cleanInc.propertyId, mergedProperties);
    const prepared: Occupancy = {
      ...cleanInc,
      propertyId: resolvedPid || cleanInc.propertyId,
    };
    const idx = findMatch(prepared);
    if (idx >= 0) {
      const prevId = merged[idx].id;
      const prevPid = merged[idx].propertyId;
      const updated = mergeRecordNonDestructive(
        merged[idx] as unknown as Record<string, unknown>,
        prepared as unknown as Record<string, unknown>
      ) as unknown as Occupancy;
      updated.id = prevId;
      if (!updated.propertyId) updated.propertyId = prevPid;
      merged[idx] = updated;
    } else {
      merged.push(prepared);
    }
  }

  return merged;
}

export async function writeModuleTable(
  moduleKey: string,
  incoming: Record<string, unknown>[],
  mode: 'merge' | 'replace' = 'merge'
): Promise<Record<string, unknown>[]> {
  const mod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[moduleKey];
  const existing = mode === 'replace' ? [] : await readModuleTable(moduleKey);

  let nextRecords: Record<string, unknown>[];
  const recordsToPut: Record<string, unknown>[] = [];

  if (mode === 'replace') {
    nextRecords = incoming.map((r) => stripInternalRecordKey(r));
    recordsToPut.push(...nextRecords);
  } else {
    const merged = existing.map((r) => ({ ...r }));
    const indexByKey = new Map<string, number>();
    const registerKeys = (rec: Record<string, unknown>, idx: number) => {
      for (const mk of makeAllMatchKeys(rec, mod)) {
        if (!indexByKey.has(mk)) indexByKey.set(mk, idx);
      }
    };
    merged.forEach((rec, idx) => registerKeys(rec, idx));

    for (const rec of incoming) {
      const cleanRec = stripInternalRecordKey(rec);
      const keys = makeAllMatchKeys(cleanRec, mod);
      const matchIdx = findMatchingIndex(keys, indexByKey);
      if (matchIdx !== undefined) {
        merged[matchIdx] = mergeRecordNonDestructive(merged[matchIdx], cleanRec);
        registerKeys(merged[matchIdx], matchIdx);
        recordsToPut.push(merged[matchIdx]);
      } else {
        const idx = merged.length;
        merged.push(cleanRec);
        registerKeys(cleanRec, idx);
        recordsToPut.push(cleanRec);
      }
    }
    nextRecords = merged;
  }

  const db = await openOmniDb();
  try {
    if (isPerRecordStore(moduleKey) && db.objectStoreNames.contains(moduleKey)) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(moduleKey, 'readwrite');
        const store = tx.objectStore(moduleKey);
        if (mode === 'replace') {
          store.clear();
        }
        recordsToPut.forEach((rec, idx) => {
          store.put({
            ...rec,
            _recordKey: computeRecordKey(moduleKey, rec, idx),
          } satisfies StoredSingleRecord);
        });
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error || new Error(`Kunde inte spara ${moduleKey} i IndexedDB.`));
      });
    } else {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_TABLES, 'readwrite');
        const payload: StoredModuleTable = {
          moduleKey,
          updatedAt: new Date().toISOString(),
          records: nextRecords,
        };
        tx.objectStore(STORE_TABLES).put(payload);
        tx.oncomplete = () => resolve();
        tx.onerror = () =>
          reject(tx.error || new Error(`Kunde inte spara ${moduleKey} i IndexedDB.`));
      });
    }
  } finally {
    db.close();
  }

  return nextRecords;
}

export async function writeAllModuleTables(
  tables: Record<string, Record<string, unknown>[]>,
  mode: 'replace' | 'merge' = 'replace'
): Promise<Record<string, Record<string, unknown>[]>> {
  const result: Record<string, Record<string, unknown>[]> = {};
  const keysToWrite = new Set<string>([
    ...SYSTEM_MODULE_LIST.map((m) => m.key),
    ...Object.keys(tables),
  ]);

  for (const key of keysToWrite) {
    const incoming = Array.isArray(tables[key]) ? tables[key] : [];
    if (mode === 'replace') {
      result[key] = await writeModuleTable(key, incoming, 'replace');
    } else if (incoming.length > 0) {
      result[key] = await writeModuleTable(key, incoming, 'merge');
    } else {
      result[key] = await readModuleTable(key);
    }
  }
  return result;
}

/**
 * Synkar in befintlig lokal appdata i IndexedDB enbart för tabeller som ännu är tomma,
 * så Export-sidan omedelbart kan arbeta mot lokal IndexedDB utan dubbletter.
 */
export async function seedEmptyIndexedDbTables(
  initialTables: Record<string, Record<string, unknown>[]>
): Promise<Record<string, Record<string, unknown>[]>> {
  const current = await readAllModuleTables();
  const next = { ...current };
  for (const mod of SYSTEM_MODULE_LIST) {
    const existing = current[mod.key] || [];
    const incoming = initialTables[mod.key] || [];
    if (existing.length === 0 && incoming.length > 0) {
      next[mod.key] = await writeModuleTable(mod.key, incoming, 'replace');
    }
  }
  if (Array.isArray(initialTables.todos) && initialTables.todos.length > 0) {
    const existingTodos = await readModuleTable('todos');
    if (existingTodos.length === 0) {
      next.todos = await writeModuleTable('todos', initialTables.todos, 'replace');
    }
  }
  return next;
}

/* ---------------- Automatisk daglig säkerhetskopia (100 dagar) & manuell backup ---------------- */

export function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getCutoffDateKey(retentionDays = DAILY_BACKUP_RETENTION_DAYS, now = new Date()): string {
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  return getLocalDateKey(cutoff);
}

function sanitizeTablesForBackup(
  tables: Record<string, Record<string, unknown>[]>
): { tables: Record<string, Record<string, unknown>[]>; counts: Record<string, number> } {
  const cleanTables: Record<string, Record<string, unknown>[]> = {};
  const counts: Record<string, number> = {};
  for (const mod of SYSTEM_MODULE_LIST) {
    const list = Array.isArray(tables[mod.key]) ? tables[mod.key] : [];
    cleanTables[mod.key] = list.map((rec) => stripRecordLockFields(stripInternalRecordKey(rec)));
    counts[mod.key] = cleanTables[mod.key].length;
  }
  if (Array.isArray(tables.todos)) {
    cleanTables.todos = tables.todos.map((rec) => stripRecordLockFields(stripInternalRecordKey(rec)));
    counts.todos = cleanTables.todos.length;
  }
  return { tables: cleanTables, counts };
}

export async function pruneExpiredDailyBackups(
  retentionDays = DAILY_BACKUP_RETENTION_DAYS
): Promise<number> {
  const cutoff = getCutoffDateKey(retentionDays);
  const db = await openOmniDb();
  try {
    if (!db.objectStoreNames.contains(STORE_DAILY_BACKUPS)) return 0;
    return await new Promise<number>((resolve, reject) => {
      const tx = db.transaction(STORE_DAILY_BACKUPS, 'readwrite');
      const store = tx.objectStore(STORE_DAILY_BACKUPS);
      const req = store.getAll();
      let deleted = 0;
      req.onsuccess = () => {
        const entries = (req.result as LocalDailyBackupEntry[]) || [];
        for (const entry of entries) {
          if (entry?.dateKey && entry.dateKey < cutoff) {
            store.delete(entry.id);
            deleted++;
          }
        }
      };
      tx.oncomplete = () => resolve(deleted);
      tx.onerror = () => reject(tx.error || new Error('Kunde inte rensa gamla säkerhetskopior.'));
    });
  } finally {
    db.close();
  }
}

/**
 * Skapar en automatisk daglig säkerhetskopia högst en gång per kalenderdag (YYYY-MM-DD)
 * utan att skriva över en befintlig daglig kopia för samma datum, samt rensar kopior äldre än 100 dagar.
 */
export async function ensureAutomaticDailyBackup(
  sourceTables?: Record<string, Record<string, unknown>[]>
): Promise<{ created: boolean; dateKey: string; prunedCount: number }> {
  const todayKey = getLocalDateKey();
  const dailyId = `daily:${todayKey}`;
  const db = await openOmniDb();
  let exists = false;
  try {
    if (db.objectStoreNames.contains(STORE_DAILY_BACKUPS)) {
      exists = await new Promise<boolean>((resolve, reject) => {
        const tx = db.transaction(STORE_DAILY_BACKUPS, 'readonly');
        const req = tx.objectStore(STORE_DAILY_BACKUPS).get(dailyId);
        req.onsuccess = () => resolve(Boolean(req.result));
        req.onerror = () => reject(req.error || new Error('Kunde inte kontrollera daglig backup.'));
      });
    }
  } finally {
    db.close();
  }

  let created = false;
  if (!exists) {
    const rawTables = sourceTables || (await readAllModuleTables());
    const { tables, counts } = sanitizeTablesForBackup(rawTables);
    const total = Object.values(counts).reduce((sum, c) => sum + c, 0);
    if (total > 0) {
      const entry: LocalDailyBackupEntry = {
        id: dailyId,
        dateKey: todayKey,
        kind: 'daily',
        label: `Automatisk daglig (${todayKey})`,
        createdAt: new Date().toISOString(),
        counts,
        tables,
      };
      const writeDb = await openOmniDb();
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = writeDb.transaction(STORE_DAILY_BACKUPS, 'readwrite');
          const store = tx.objectStore(STORE_DAILY_BACKUPS);
          // Dubbelkontroll i transaktionen så befintlig kopia för dagen aldrig skrivs över
          const check = store.get(dailyId);
          check.onsuccess = () => {
            if (!check.result) {
              store.put(entry);
              created = true;
            }
          };
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error || new Error('Kunde inte spara daglig säkerhetskopia.'));
        });
      } finally {
        writeDb.close();
      }
    }
  }

  const prunedCount = await pruneExpiredDailyBackups(DAILY_BACKUP_RETENTION_DAYS);
  return { created, dateKey: todayKey, prunedCount };
}

export async function createManualBackup(
  sourceTables?: Record<string, Record<string, unknown>[]>,
  label?: string
): Promise<LocalDailyBackupEntry> {
  const now = new Date();
  const dateKey = getLocalDateKey(now);
  const rawTables = sourceTables || (await readAllModuleTables());
  const { tables, counts } = sanitizeTablesForBackup(rawTables);
  const entry: LocalDailyBackupEntry = {
    id: `manual:${now.toISOString()}-${Math.random().toString(36).slice(2, 6)}`,
    dateKey,
    kind: 'manual',
    label: label?.trim() || `Manuell säkerhetskopia (${dateKey})`,
    createdAt: now.toISOString(),
    counts,
    tables,
  };

  const db = await openOmniDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DAILY_BACKUPS, 'readwrite');
      tx.objectStore(STORE_DAILY_BACKUPS).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Kunde inte skapa manuell säkerhetskopia.'));
    });
  } finally {
    db.close();
  }

  await pruneExpiredDailyBackups(DAILY_BACKUP_RETENTION_DAYS);
  return entry;
}

export async function listLocalBackups(): Promise<LocalDailyBackupEntry[]> {
  const db = await openOmniDb();
  try {
    if (!db.objectStoreNames.contains(STORE_DAILY_BACKUPS)) return [];
    const list = await new Promise<LocalDailyBackupEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE_DAILY_BACKUPS, 'readonly');
      const req = tx.objectStore(STORE_DAILY_BACKUPS).getAll();
      req.onsuccess = () => resolve((req.result as LocalDailyBackupEntry[]) || []);
      req.onerror = () => reject(req.error || new Error('Kunde inte läsa säkerhetskopior.'));
    });
    return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  } finally {
    db.close();
  }
}

export async function deleteLocalBackup(id: string): Promise<void> {
  const db = await openOmniDb();
  try {
    if (!db.objectStoreNames.contains(STORE_DAILY_BACKUPS)) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_DAILY_BACKUPS, 'readwrite');
      tx.objectStore(STORE_DAILY_BACKUPS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Kunde inte ta bort säkerhetskopia.'));
    });
  } finally {
    db.close();
  }
}

export function downloadLocalBackup(entry: LocalDailyBackupEntry): string {
  const suffix = entry.kind === 'daily' ? 'daglig' : 'manuell';
  const fileName = `omni-fastighet-backup-${suffix}-${entry.dateKey}.json`;
  const payload = {
    format: 'omni-local-db',
    version: 2,
    backupKind: entry.kind,
    dateKey: entry.dateKey,
    exportedAt: entry.createdAt,
    counts: entry.counts,
    data: entry.tables,
  };
  downloadBlobLocally(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' }),
    fileName
  );
  return fileName;
}

/* ---------------- Inbäddade små offline-bilagor (Blob i IndexedDB) ---------------- */

export async function saveEmbeddedBlob(
  file: Blob,
  meta: { id?: string; name: string; mimeType?: string }
): Promise<StoredEmbeddedBlob> {
  if (file.size > EMBEDDED_BLOB_MAX_BYTES) {
    throw new Error(
      `Filen är för stor för offline-inbäddning (max ${(EMBEDDED_BLOB_MAX_BYTES / (1024 * 1024)).toFixed(0)} MB). Använd Länk istället.`
    );
  }
  const entry: StoredEmbeddedBlob = {
    id: meta.id || `blob-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: meta.name,
    mimeType: meta.mimeType || file.type || 'application/octet-stream',
    size: file.size,
    blob: file,
    createdAt: new Date().toISOString(),
  };
  const db = await openOmniDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_EMBEDDED_BLOBS, 'readwrite');
      tx.objectStore(STORE_EMBEDDED_BLOBS).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Kunde inte spara fil i IndexedDB.'));
    });
    return entry;
  } finally {
    db.close();
  }
}

export async function getEmbeddedBlob(id: string): Promise<StoredEmbeddedBlob | null> {
  if (!id) return null;
  const db = await openOmniDb();
  try {
    if (!db.objectStoreNames.contains(STORE_EMBEDDED_BLOBS)) return null;
    return await new Promise<StoredEmbeddedBlob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_EMBEDDED_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_EMBEDDED_BLOBS).get(id);
      req.onsuccess = () => resolve((req.result as StoredEmbeddedBlob) || null);
      req.onerror = () => reject(req.error || new Error('Kunde inte läsa inbäddad fil.'));
    });
  } finally {
    db.close();
  }
}

export async function deleteEmbeddedBlob(id: string): Promise<void> {
  if (!id) return;
  const db = await openOmniDb();
  try {
    if (!db.objectStoreNames.contains(STORE_EMBEDDED_BLOBS)) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_EMBEDDED_BLOBS, 'readwrite');
      tx.objectStore(STORE_EMBEDDED_BLOBS).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Kunde inte radera inbäddad fil.'));
    });
  } finally {
    db.close();
  }
}

/* ---------------- Lättviktig app-metadata i IndexedDB (t.ex. Bas-URL) ---------------- */

export async function getAppMetaValue<T = string>(key: string): Promise<T | null> {
  const db = await openOmniDb();
  try {
    if (!db.objectStoreNames.contains(STORE_APP_META)) return null;
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(STORE_APP_META, 'readonly');
      const req = tx.objectStore(STORE_APP_META).get(key);
      req.onsuccess = () => {
        const res = req.result as { key: string; value: T } | undefined;
        resolve(res ? res.value : null);
      };
      req.onerror = () => reject(req.error || new Error(`Kunde inte läsa inställning ${key}.`));
    });
  } finally {
    db.close();
  }
}

export async function setAppMetaValue<T = string>(key: string, value: T): Promise<void> {
  const db = await openOmniDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_APP_META, 'readwrite');
      tx.objectStore(STORE_APP_META).put({ key, value, updatedAt: new Date().toISOString() });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`Kunde inte spara inställning ${key}.`));
    });
  } finally {
    db.close();
  }
}

/**
 * Rensar omedelbart all temporär importdata i sessionStorage (och ev. kvarliggande temp-nycklar).
 */
export function purgeTemporaryImportStorage(): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      const toRemove: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && (k.startsWith(TEMP_SESSION_PREFIX) || /import/i.test(k))) {
          toRemove.push(k);
        }
      }
      for (const k of toRemove) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // Ignore storage access restrictions
  }
}

/* ---------------- Lokal filtolkning (.xls, .xlsx, .csv, .json) ---------------- */

function detectExtension(fileName: string): LocalFileFormat {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.csv') || lower.endsWith('.tsv') || lower.endsWith('.txt')) return 'csv';
  if (lower.endsWith('.xls')) return 'xls';
  return 'xlsx';
}

async function decodeTextLocally(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

function isLeadingSummaryPreambleRow(firstRow: string[], secondRow: string[]): boolean {
  if (!firstRow.length || !secondRow.length) return false;
  const firstNonEmpty = firstRow.filter((c) => c !== '');
  const secondNonEmpty = secondRow.filter((c) => c !== '');
  if (secondNonEmpty.length < 3) return false;

  const hasTotalsKeyword = firstNonEmpty.some((c) =>
    /^(totalt|summa|sammanfattning)\b|kvar\s+att\s+använda/i.test(c)
  );
  const hasLeadingBlanks = firstRow.length >= 2 && firstRow[0] === '' && firstRow[1] === '';
  const secondLooksLikeHeaders =
    secondRow[0] !== '' &&
    secondNonEmpty.every((c) => c.length <= 60 && !/\bkr$/i.test(c));

  return secondLooksLikeHeaders && (hasTotalsKeyword || (hasLeadingBlanks && firstNonEmpty.length < secondNonEmpty.length));
}

export function matrixToParsedSheet(name: string, matrix: unknown[][]): ParsedSheet {
  const cleaned = matrix.map((row) =>
    Array.isArray(row) ? row.map((cell) => (cell == null ? '' : String(cell).trim())) : []
  );

  // Normalt är rad 1 (index 0) kolumnrubriker; hoppa automatiskt över inledande TOTALT-/summeringsrad (t.ex. Beställningar.csv)
  const headerIdx =
    cleaned.length >= 2 && isLeadingSummaryPreambleRow(cleaned[0], cleaned[1]) ? 1 : 0;

  const rawHeaderRow = cleaned[headerIdx] || [];
  const dataSlice = cleaned.slice(headerIdx + 1);
  const colCount = Math.max(
    rawHeaderRow.length,
    ...dataSlice.map((r) => r.length),
    0
  );

  const headers: string[] = [];
  for (let i = 0; i < colCount; i++) {
    const h = (rawHeaderRow[i] || '').trim();
    headers.push(h || `Kolumn ${i + 1}`);
  }

  const rows = dataSlice
    .map((r) => {
      const padded = new Array<string>(headers.length).fill('');
      for (let i = 0; i < headers.length; i++) padded[i] = r[i] ?? '';
      return padded;
    })
    .filter((r) => r.some((cell) => cell !== ''));

  return { name, headers, rows };
}

function objectsToParsedSheet(name: string, items: Record<string, unknown>[]): ParsedSheet {
  const keySet = new Set<string>();
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    for (const k of Object.keys(item)) keySet.add(k);
  }
  const headers = Array.from(keySet);
  const rows = items.map((item) =>
    headers.map((h) => {
      const val = item?.[h];
      if (val == null) return '';
      if (typeof val === 'object') return JSON.stringify(val);
      return String(val);
    })
  );
  return { name, headers, rows };
}

const EXTRA_FULL_SYSTEM_KEYS = [
  'installations',
  'templates',
  'budgets',
  'propertyLogs',
  'keys',
  'suppliers',
  'propertyOwners',
  'propertyManagers',
  'checklistTemplates',
  'documents',
  'meetings',
  'tasks',
  'propDocs',
  'equipment',
  'boundaries',
  'plannedActions',
  'attachments',
  'todos',
  'news',
  'absences',
] as const;

function extractFullSystemFromJson(
  parsed: unknown
): { tables: Record<string, Record<string, unknown>[]>; bundle?: BackupBundle } | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;

  let bundle: BackupBundle | undefined;
  let container: Record<string, unknown>;

  if (isFastighetV2DatabaseJson(parsed)) {
    bundle = convertFastighetV2ToBundle(parsed);
    container = bundle.data as unknown as Record<string, unknown>;
  } else {
    try {
      const parsedDb = parseAnyDatabaseJson(JSON.stringify(parsed));
      bundle = parsedDb.bundle;
      container = parsedDb.bundle.data as unknown as Record<string, unknown>;
    } catch {
      const obj = parsed as Record<string, unknown>;
      container = (
        obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)
          ? obj.data
          : obj.tables && typeof obj.tables === 'object' && !Array.isArray(obj.tables)
          ? obj.tables
          : obj
      ) as Record<string, unknown>;
    }
  }

  const knownKeys = new Set<string>([
    ...SYSTEM_MODULE_LIST.map((m) => m.key),
    ...EXTRA_FULL_SYSTEM_KEYS,
  ]);
  const out: Record<string, Record<string, unknown>[]> = {};
  let foundAny = false;

  for (const mod of SYSTEM_MODULE_LIST) {
    const v = container[mod.key];
    if (Array.isArray(v)) {
      out[mod.key] = v.filter(
        (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
      );
      foundAny = true;
    }
  }

  for (const k of EXTRA_FULL_SYSTEM_KEYS) {
    const v = container[k];
    if (knownKeys.has(k) && Array.isArray(v) && v.length > 0) {
      out[k] = v.filter(
        (item): item is Record<string, unknown> => Boolean(item && typeof item === 'object')
      );
      foundAny = true;
    }
  }

  if (!foundAny) return null;

  if (!bundle) {
    const counts: Record<string, number> = {};
    for (const [k, v] of Object.entries(container)) {
      if (Array.isArray(v)) counts[k] = v.length;
    }
    bundle = {
      version: 3,
      exportedAt: new Date().toISOString(),
      app: 'Lokalsamordning Vård & Omsorg',
      counts,
      data: container as unknown as BackupBundle['data'],
    };
  }

  return { tables: out, bundle };
}

export async function parseLocalImportFile(file: File): Promise<ParsedLocalImportFile> {
  const extension = detectExtension(file.name);

  if (extension === 'json') {
    const rawText = (await decodeTextLocally(file)).replace(/^\uFEFF/, '').trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      throw new Error('JSON-filen har ogiltig syntax och kunde inte läsas lokalt.');
    }

    const extracted = extractFullSystemFromJson(parsed);
    const fullSystem = extracted?.tables || null;
    const fullSystemBundle = extracted?.bundle;
    const sheets: ParsedSheet[] = [];

    if (Array.isArray(parsed)) {
      const objs = parsed.filter(
        (x): x is Record<string, unknown> => Boolean(x && typeof x === 'object' && !Array.isArray(x))
      );
      sheets.push(objectsToParsedSheet(file.name.replace(/\.json$/i, ''), objs));
    } else if (fullSystem) {
      for (const mod of SYSTEM_MODULE_LIST) {
        const list = fullSystem[mod.key] || [];
        if (list.length > 0) {
          sheets.push(objectsToParsedSheet(mod.label, list));
        }
      }
      for (const k of EXTRA_FULL_SYSTEM_KEYS) {
        const list = fullSystem[k] || [];
        if (list.length > 0) {
          sheets.push(objectsToParsedSheet(k, list));
        }
      }
      if (sheets.length === 0) {
        // Tom JSON-databas: skapa tomma flikar från SYSTEM_MODULES
        for (const mod of SYSTEM_MODULE_LIST) {
          sheets.push({
            name: mod.label,
            headers: mod.fields.map((f) => f.label),
            rows: [],
          });
        }
      }
    } else {
      throw new Error('JSON-filen innehåller varken en lista av poster eller systemets tabellstruktur.');
    }

    return {
      fileName: file.name,
      fileSize: file.size,
      extension,
      sheets,
      fullSystemJson: fullSystem || undefined,
      fullSystemBundle,
    };
  }

  // Tabellfiler: .xls, .xlsx, .csv — 100 % lokalt med SheetJS
  let workbook: XLSX.WorkBook;
  if (extension === 'csv') {
    const text = (await decodeTextLocally(file)).replace(/^\uFEFF/, '');
    const sampleLines = text.split(/\r?\n/, 3).join('\n');
    const semiCount = (sampleLines.match(/;/g) || []).length;
    const commaCount = (sampleLines.match(/,/g) || []).length;
    const tabCount = (sampleLines.match(/\t/g) || []).length;
    const fsChar =
      tabCount > semiCount && tabCount > commaCount
        ? '\t'
        : semiCount >= commaCount && semiCount > 0
        ? ';'
        : ',';
    workbook = XLSX.read(text, { type: 'string', FS: fsChar, raw: true });
  } else {
    const buf = await file.arrayBuffer();
    workbook = XLSX.read(new Uint8Array(buf), { type: 'array', raw: false });
  }

  const sheets: ParsedSheet[] = workbook.SheetNames.map((sheetName) => {
    const ws = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      raw: false,
      defval: '',
    });
    return matrixToParsedSheet(sheetName, matrix);
  });

  if (sheets.length === 0) {
    throw new Error('Filen innehåller inga blad eller kolumner.');
  }

  return {
    fileName: file.name,
    fileSize: file.size,
    extension,
    sheets,
  };
}

/* ---------------- Snipe-IT-mappning & typkonvertering ---------------- */

export function suggestColumnMappings(
  headers: string[],
  targetModuleKey: SystemModuleKey
): ColumnMappingValue[] {
  const mod: SystemModuleDefinition = SYSTEM_MODULES[targetModuleKey];
  const used = new Set<string>();

  return headers.map((rawHeader) => {
    const clean = rawHeader.trim();
    if (!clean) return '';
    const lower = clean.toLowerCase();

    // 1. Exakt match på fältnyckel eller fältetikett i vald tabell
    const exact = mod.fields.find(
      (f) =>
        !used.has(f.key) &&
        (f.key.toLowerCase() === lower || f.label.toLowerCase() === lower)
    );
    if (exact) {
      used.add(exact.key);
      return `${mod.key}::${exact.key}` as ColumnMappingValue;
    }

    // 2. Regex-hint i vald tabell
    const hintMatch = mod.fields.find(
      (f) => !used.has(f.key) && f.hints && f.hints.test(clean)
    );
    if (hintMatch) {
      used.add(hintMatch.key);
      return `${mod.key}::${hintMatch.key}` as ColumnMappingValue;
    }

    return '';
  });
}

function coerceValue(raw: string, field: SystemModuleField): unknown {
  const trimmed = raw.trim();
  if (!trimmed) {
    return field.defaultValue !== undefined ? field.defaultValue : '';
  }

  if (field.type === 'number') {
    const normalized = trimmed
      .replace(/\s+/g, '')
      .replace(/kr|sek|m²|kvm|%/gi, '')
      .replace(',', '.');
    const num = Number(normalized);
    return Number.isFinite(num) ? num : field.defaultValue ?? 0;
  }

  if (field.type === 'boolean') {
    return /^(ja|yes|true|1|sant|x)$/i.test(trimmed);
  }

  if (field.type === 'date') {
    const iso = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (iso) {
      return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
    }
    return trimmed;
  }

  return trimmed;
}

export function buildMappedImportPreview(
  headers: string[],
  rows: string[][],
  targetModuleKey: SystemModuleKey,
  mappings: ColumnMappingValue[],
  context?: { properties?: Property[]; occupancies?: Occupancy[] }
): MappedImportResult {
  const primaryMod: SystemModuleDefinition = SYSTEM_MODULES[targetModuleKey];
  const tables: Record<string, Record<string, unknown>[]> = {
    [targetModuleKey]: [],
  };
  const warnings: string[] = [];

  // Gruppera mappade kolumner per måltabell
  const colBindings: Array<{
    colIndex: number;
    moduleKey: string;
    field: SystemModuleField;
  }> = [];

  mappings.forEach((val, colIndex) => {
    if (!val || !val.includes('::')) return;
    const [mKey, fKey] = val.split('::');
    const mod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[mKey];
    const field = mod?.fields.find((f) => f.key === fKey);
    if (mod && field) {
      colBindings.push({ colIndex, moduleKey: mKey, field });
      if (!tables[mKey]) tables[mKey] = [];
    }
  });

  if (colBindings.length === 0) {
    warnings.push('Minst en kolumn måste mappas till ett fält innan importen kan sparas.');
    return { tables, warnings, totalRows: 0 };
  }

  const nowIso = new Date().toISOString();
  const batchStamp = Date.now().toString(36);

  // Förberäkna dominerande budgetår för beställningslistor så sena föregående-års-ordrar i årets kalkylblad hamnar på rätt budgetår
  let purchaseBatchBudgetYear: number | undefined;
  const hasExplicitPurchaseYearMapping =
    targetModuleKey === 'purchases' &&
    colBindings.some((b) => b.moduleKey === 'purchases' && b.field.key === 'year');

  if (targetModuleKey === 'purchases') {
    const dateBinding = colBindings.find((b) => b.moduleKey === 'purchases' && b.field.key === 'date');
    const yearBinding = colBindings.find((b) => b.moduleKey === 'purchases' && b.field.key === 'year');
    const preRows = rows.map((row) => ({
      date: dateBinding ? row[dateBinding.colIndex] ?? '' : '',
      year: yearBinding ? coerceValue(row[yearBinding.colIndex] ?? '', yearBinding.field) : undefined,
    }));
    purchaseBatchBudgetYear = inferBatchBudgetYear(preRows);
  }

  rows.forEach((row, rowIdx) => {
    // Samla värden per berörd måltabell för denna rad
    const rowByTable: Record<string, Record<string, unknown>> = {};
    const hasDataByTable: Record<string, boolean> = {};

    for (const binding of colBindings) {
      const raw = row[binding.colIndex] ?? '';
      if (!rowByTable[binding.moduleKey]) {
        rowByTable[binding.moduleKey] = {};
      }
      if (raw.trim() !== '') {
        hasDataByTable[binding.moduleKey] = true;
      }
      rowByTable[binding.moduleKey][binding.field.key] = coerceValue(raw, binding.field);
    }

    // Skapa huvudposten om minst ett fält hade data
    let primaryId: string | null = null;
    if (hasDataByTable[targetModuleKey]) {
      const rec: Record<string, unknown> = {};
      for (const f of primaryMod.fields) {
        if (f.defaultValue !== undefined) rec[f.key] = f.defaultValue;
      }
      Object.assign(rec, rowByTable[targetModuleKey]);
      primaryId = String(rec[primaryMod.idField] || `${targetModuleKey}-${batchStamp}-${rowIdx + 1}`);
      rec[primaryMod.idField] = primaryId;
      rec.createdAt = rec.createdAt || nowIso;
      rec.updatedAt = nowIso;
      if (targetModuleKey === 'workorders') {
        const normalizedWo = normalizeImportedWorkOrder(
          rec,
          context?.properties || [],
          context?.occupancies || [],
          rowIdx,
          nowIso
        );
        primaryId = normalizedWo.id;
        tables[targetModuleKey].push(normalizedWo as unknown as Record<string, unknown>);
      } else if (targetModuleKey === 'purchases') {
        if (hasExplicitPurchaseYearMapping) {
          rec._hasExplicitYear = true;
        }
        const normalizedPurchase = normalizeImportedPurchase(
          rec,
          context?.properties || [],
          context?.occupancies || [],
          rowIdx,
          nowIso,
          { batchBudgetYear: purchaseBatchBudgetYear }
        );
        if (normalizedPurchase) {
          primaryId = normalizedPurchase.id;
          tables[targetModuleKey].push(normalizedPurchase as unknown as Record<string, unknown>);
        }
      } else {
        tables[targetModuleKey].push(rec);
      }
    }

    // Skapa relaterade poster (t.ex. Verksamheter kopplat från Fastigheter)
    for (const [mKey, partial] of Object.entries(rowByTable)) {
      if (mKey === targetModuleKey) continue;
      if (!hasDataByTable[mKey]) continue;

      const relMod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[mKey];
      if (!relMod) continue;

      const rec: Record<string, unknown> = {};
      for (const f of relMod.fields) {
        if (f.defaultValue !== undefined) rec[f.key] = f.defaultValue;
      }
      Object.assign(rec, partial);
      rec[relMod.idField] = String(
        rec[relMod.idField] || `${mKey}-${batchStamp}-${rowIdx + 1}`
      );

      // Koppla automatiskt främmande nyckel från huvudposten om definierat i SYSTEM_MODULES
      const fkRule = relMod.foreignKeyFrom?.[targetModuleKey];
      if (fkRule && primaryId && !rec[fkRule.targetField]) {
        rec[fkRule.targetField] = primaryId;
      }

      tables[mKey].push(rec);
    }
  });

  // Kontrollera obligatoriska fält
  for (const [mKey, list] of Object.entries(tables)) {
    const mod = (SYSTEM_MODULES as Record<string, SystemModuleDefinition>)[mKey];
    if (!mod || list.length === 0) continue;
    for (const reqField of mod.fields.filter((f) => f.required)) {
      const missingCount = list.filter((r) => !String(r[reqField.key] ?? '').trim()).length;
      if (missingCount > 0) {
        warnings.push(
          `${mod.label}: ${missingCount} rad(er) saknar värde för obligatoriskt fält "${reqField.label}".`
        );
      }
    }
  }

  const totalRows = Object.values(tables).reduce((sum, list) => sum + list.length, 0);
  return { tables, warnings, totalRows };
}

/* ---------------- Lokal export (.xlsx, .xls, .csv, .json) & Tom databas ---------------- */

function downloadBlobLocally(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
    a.remove();
  }, 1500);
}

function escapeCsvCell(val: unknown): string {
  const s = val == null ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[;"\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function buildCsvBlob(headers: string[], rows: unknown[][]): Blob {
  const lines = [
    headers.map(escapeCsvCell).join(';'),
    ...rows.map((r) => r.map(escapeCsvCell).join(';')),
  ];
  // UTF-8 med BOM så svenska Excel visar åäö direkt utan teckenfel
  return new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
}

function buildWorkbookBlob(
  sheets: Array<{ name: string; headers: string[]; rows: unknown[][] }>,
  format: 'xlsx' | 'xls'
): Blob {
  const wb = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const aoa: unknown[][] = [sheet.headers, ...sheet.rows];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    const safeName = sheet.name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Blad';
    XLSX.utils.book_append_sheet(wb, ws, safeName);
  }

  if (format === 'xls') {
    try {
      const out = XLSX.write(wb, { bookType: 'biff8', type: 'array' }) as ArrayBuffer;
      return new Blob([out], { type: 'application/vnd.ms-excel' });
    } catch {
      const out = XLSX.write(wb, { bookType: 'xlml', type: 'string' }) as string;
      return new Blob([out], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    }
  }

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

function getExportFieldValue(
  moduleKey: string,
  record: Record<string, unknown>,
  fieldKey: string
): unknown {
  if (moduleKey === 'purchases') {
    if (fieldKey === 'driftAmountSek') {
      if (record.driftAmountSek !== undefined && record.driftAmountSek !== '') return record.driftAmountSek;
      return record.category === 'drift' ? record.amountSek ?? '' : '';
    }
    if (fieldKey === 'investAmountSek') {
      if (record.investAmountSek !== undefined && record.investAmountSek !== '') return record.investAmountSek;
      return record.category === 'invest' ? record.amountSek ?? '' : '';
    }
  }
  return record[fieldKey] ?? '';
}

export function exportLocalRecords(options: {
  target: ImportExportTarget;
  format: LocalFileFormat;
  selectedFieldKeys: string[];
  tables: Record<string, Record<string, unknown>[]>;
}): string {
  const { target, format, selectedFieldKeys, tables } = options;
  const dateStamp = new Date().toISOString().slice(0, 10);

  if (target === FULL_SYSTEM_TARGET) {
    const fileName = `omni-fastighet-hela-systemet-${dateStamp}.${format}`;
    if (format === 'json') {
      const data: Record<string, Record<string, unknown>[]> = {};
      for (const mod of SYSTEM_MODULE_LIST) {
        data[mod.key] = (tables[mod.key] || []).map((r) =>
          stripRecordLockFields(stripInternalRecordKey(r))
        );
      }
      const payload = {
        format: 'omni-local-db',
        version: 2,
        exportedAt: new Date().toISOString(),
        scope: 'all',
        data,
      };
      downloadBlobLocally(
        new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' }),
        fileName
      );
      return fileName;
    }

    const sheets = SYSTEM_MODULE_LIST.map((mod) => {
      const headers = mod.fields.map((f) => f.label);
      const recs = (tables[mod.key] || []).map((r) => stripRecordLockFields(r));
      const rows = recs.map((r) => mod.fields.map((f) => getExportFieldValue(mod.key, r, f.key)));
      return { name: mod.label, headers, rows };
    });

    if (format === 'csv') {
      // CSV stöder ett blad: slå ihop med modulkolumn
      const headers = ['Modul', 'ID', 'Namn / Rubrik', 'JSON-data'];
      const rows: unknown[][] = [];
      for (const mod of SYSTEM_MODULE_LIST) {
        for (const raw of tables[mod.key] || []) {
          const r = stripRecordLockFields(stripInternalRecordKey(raw));
          rows.push([
            mod.label,
            r[mod.idField] ?? '',
            r.name ?? r.title ?? r.what ?? '',
            JSON.stringify(r),
          ]);
        }
      }
      downloadBlobLocally(buildCsvBlob(headers, rows), fileName);
      return fileName;
    }

    downloadBlobLocally(buildWorkbookBlob(sheets, format), fileName);
    return fileName;
  }

  const mod: SystemModuleDefinition = SYSTEM_MODULES[target];
  const fields = mod.fields.filter((f) => selectedFieldKeys.includes(f.key));
  const activeFields = fields.length > 0 ? fields : mod.fields;
  const records = (tables[mod.key] || []).map((r) =>
    stripRecordLockFields(stripInternalRecordKey(r))
  );
  const fileName = `omni-fastighet-${mod.key}-${dateStamp}.${format}`;

  if (format === 'json') {
    const filteredRecords = records.map((r) => {
      const out: Record<string, unknown> = {};
      for (const f of activeFields) {
        out[f.key] = getExportFieldValue(mod.key, r, f.key);
      }
      return out;
    });
    const payload = {
      format: 'omni-local-db',
      version: 2,
      exportedAt: new Date().toISOString(),
      scope: mod.key,
      data: { [mod.key]: filteredRecords },
    };
    downloadBlobLocally(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' }),
      fileName
    );
    return fileName;
  }

  const headers = activeFields.map((f) => f.label);
  const rows = records.map((r) => activeFields.map((f) => getExportFieldValue(mod.key, r, f.key)));

  if (format === 'csv') {
    downloadBlobLocally(buildCsvBlob(headers, rows), fileName);
    return fileName;
  }

  downloadBlobLocally(buildWorkbookBlob([{ name: mod.label, headers, rows }], format), fileName);
  return fileName;
}

/**
 * Skapar och laddar ner en helt tom databas / strukturmall utifrån SYSTEM_MODULES.
 */
export function exportEmptyDatabaseTemplate(format: LocalFileFormat): string {
  const dateStamp = new Date().toISOString().slice(0, 10);
  const fileName = `omni-fastighet-tom-databas-${dateStamp}.${format}`;

  if (format === 'json') {
    const data: Record<string, unknown[]> = {};
    const schema: Record<string, string[]> = {};
    for (const mod of SYSTEM_MODULE_LIST) {
      data[mod.key] = [];
      schema[mod.key] = mod.fields.map((f) => f.key);
    }
    const payload = {
      format: 'omni-local-db',
      version: 1,
      emptyTemplate: true,
      exportedAt: new Date().toISOString(),
      schema,
      data,
    };
    downloadBlobLocally(
      new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8;' }),
      fileName
    );
    return fileName;
  }

  if (format === 'csv') {
    // Tom CSV-mall för alla moduler i strukturformat
    const headers = ['Modul', 'Fältnyckel', 'Kolumnrubrik', 'Typ', 'Obligatorisk'];
    const rows: unknown[][] = [];
    for (const mod of SYSTEM_MODULE_LIST) {
      for (const f of mod.fields) {
        rows.push([mod.label, f.key, f.label, f.type, f.required ? 'Ja' : 'Nej']);
      }
    }
    downloadBlobLocally(buildCsvBlob(headers, rows), fileName);
    return fileName;
  }

  const sheets = SYSTEM_MODULE_LIST.map((mod) => ({
    name: mod.label,
    headers: mod.fields.map((f) => f.label),
    rows: [] as unknown[][],
  }));
  downloadBlobLocally(buildWorkbookBlob(sheets, format), fileName);
  return fileName;
}

/* ---------------- Per-record IndexedDB helpers: Fastighetsägare, Förvaltare, Leverantörer, Mallar ---------------- */

async function putPerRecordItem<T extends { id: string }>(storeKey: string, record: T): Promise<T> {
  const db = await openOmniDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeKey, 'readwrite');
      tx.objectStore(storeKey).put({
        ...record,
        _recordKey: record.id,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`Kunde inte spara i ${storeKey}.`));
    });
    return record;
  } finally {
    db.close();
  }
}

async function deletePerRecordItem(storeKey: string, id: string): Promise<void> {
  const db = await openOmniDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(storeKey, 'readwrite');
      tx.objectStore(storeKey).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error(`Kunde inte ta bort från ${storeKey}.`));
    });
  } finally {
    db.close();
  }
}

export async function readPropertyOwners(): Promise<PropertyOwner[]> {
  return (await readModuleTable('propertyOwners')) as unknown as PropertyOwner[];
}

export async function savePropertyOwner(owner: PropertyOwner): Promise<PropertyOwner> {
  const next: PropertyOwner = { ...owner, updatedAt: new Date().toISOString() };
  return putPerRecordItem('propertyOwners', next);
}

export async function deletePropertyOwner(id: string): Promise<void> {
  await deletePerRecordItem('propertyOwners', id);
}

export async function readPropertyManagers(): Promise<PropertyManager[]> {
  return (await readModuleTable('propertyManagers')) as unknown as PropertyManager[];
}

export async function savePropertyManager(manager: PropertyManager): Promise<PropertyManager> {
  const next: PropertyManager = {
    ...manager,
    propertyIds: Array.from(new Set(manager.propertyIds || [])),
    updatedAt: new Date().toISOString(),
  };
  return putPerRecordItem('propertyManagers', next);
}

export async function deletePropertyManager(id: string): Promise<void> {
  await deletePerRecordItem('propertyManagers', id);
}

export async function readChecklistTemplates(): Promise<ProjectChecklistTemplate[]> {
  return (await readModuleTable('checklistTemplates')) as unknown as ProjectChecklistTemplate[];
}

export async function saveChecklistTemplate(
  template: ProjectChecklistTemplate
): Promise<ProjectChecklistTemplate> {
  const next: ProjectChecklistTemplate = {
    ...template,
    updatedAt: new Date().toISOString(),
  };
  return putPerRecordItem('checklistTemplates', next);
}

export async function deleteChecklistTemplate(id: string): Promise<void> {
  await deletePerRecordItem('checklistTemplates', id);
}

export async function syncSuppliersStore(suppliers: Supplier[]): Promise<void> {
  await writeModuleTable(
    'suppliers',
    suppliers as unknown as Record<string, unknown>[],
    'replace'
  );
}

