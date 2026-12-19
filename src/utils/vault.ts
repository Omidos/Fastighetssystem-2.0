import {
  AppUser,
  BackupBundle,
  GateStep,
  OmniVaultFile,
  VaultKeySlot,
  VaultSnapshotEntry,
} from '../types/index.ts';
import { mergeBackups, mergeBundles } from './vaultMerge.ts';
import { convertFastighetV2ToBundle, isFastighetV2DatabaseJson } from './fastighetV2Adapter.ts';

const IDB_NAME = 'omni-pekare';
const IDB_STORE = 'handles';
const IDB_KEY = 'fil';

const KDF_ITERATIONS = 310000;
const MAX_BACKUPS = 5;

interface FileHandlePermissionDescriptor {
  mode?: 'read' | 'readwrite';
}

interface WritableStreamLike {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

export interface VaultFileHandle {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<WritableStreamLike>;
  queryPermission?: (desc?: FileHandlePermissionDescriptor) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: FileHandlePermissionDescriptor) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface StoredPointerRecord {
  handle: VaultFileHandle;
  name: string;
  linkedAt: string;
}

interface VaultPayload {
  db: BackupBundle;
  backups: VaultSnapshotEntry[];
}

export interface VaultProbeResult {
  step: GateStep;
  fileName?: string;
  missingWarning?: string;
  supportedPicker: boolean;
  inIframe: boolean;
}

export interface VaultSnapshotState {
  connected: boolean;
  fallbackMode: boolean;
  isDemo: boolean;
  fileName: string | null;
  lastSavedAt: string | null;
  backups: VaultSnapshotEntry[];
}

// --- Pure helpers ---
export function deriveUsername(user: Partial<AppUser>): string {
  if (user.username && user.username.trim()) {
    return user.username.trim().toLowerCase();
  }
  if (user.id === 'usr-admin' || user.role === 'admin') {

  }
  if (user.email && user.email.includes('@')) {
    return user.email.split('@')[0].trim().toLowerCase();
  }
  const first = String(user.name || 'user').trim().split(/\s+/)[0] || 'user';
  return first
    .toLowerCase()
    .replace(/[åä]/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/[^a-z0-9._-]/g, '');
}

export type EncryptedOmniVaultFile = OmniVaultFile & {
  salt: string;
  nycklar: VaultKeySlot[];
  iv: string;
  data: string;
};

export type PlainOmniVaultFile = OmniVaultFile & {
  data: BackupBundle;
};

export function isEncryptedOmniVaultFile(obj: unknown): obj is EncryptedOmniVaultFile {
  if (!obj || typeof obj !== 'object') return false;
  const r = obj as Record<string, unknown>;
  return (
    r.format === 'omni-databas' &&
    typeof r.salt === 'string' &&
    Array.isArray(r.nycklar) &&
    typeof r.iv === 'string' &&
    typeof r.data === 'string'
  );
}

export function isPlainOmniVaultFile(obj: unknown): obj is PlainOmniVaultFile {
  if (!obj || typeof obj !== 'object') return false;
  const r = obj as Record<string, unknown>;
  return (
    r.format === 'omni-databas' &&
    typeof r.data === 'object' &&
    r.data !== null &&
    typeof (r.data as Record<string, unknown>).data === 'object'
  );
}

export function isOmniVaultFile(obj: unknown): obj is OmniVaultFile {
  return isPlainOmniVaultFile(obj) || isEncryptedOmniVaultFile(obj);
}

export function extractPlainVaultBundle(obj: unknown): BackupBundle | null {
  if (isPlainOmniVaultFile(obj)) {
    return obj.data;
  }
  return null;
}

export interface ParsedDatabaseImport {
  bundle: BackupBundle;
  backups: VaultSnapshotEntry[];
  sourceFormat: 'omni-databas' | 'backup-bundle' | 'raw-db' | 'fastighet-v2';
  hasAdminPassword: boolean;
  counts: {
    properties: number;
    occupancies: number;
    installations: number;
    workorders: number;
    projects: number;
    suppliers: number;
    users: number;
  };
}

/**
 * Tolkar alla giltiga databas-/backupfiler (.json):
 * - forstagangs-databas.json / omni-databas.json (v2 okrypterad)
 * - fastighet-backup-*.json (BackupBundle)
 * - fastighet-db.json (rå databassnapshot med properties/occupancies direkt på roten)
 */
export function parseAnyDatabaseJson(rawText: string): ParsedDatabaseImport {
  const clean = rawText.replace(/^\uFEFF/, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(clean);
  } catch {
    throw new Error('Filen kunde inte läsas som giltig JSON.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Filen innehåller inte en giltig databasstruktur.');
  }
  if (isEncryptedOmniVaultFile(parsed)) {
    throw new Error(
      'Det här är en äldre krypterad databasfil. Öppna den i gamla versionen eller exportera en okrypterad säkerhetskopia (.json).'
    );
  }

  let bundle: BackupBundle;
  let backups: VaultSnapshotEntry[] = [];
  let sourceFormat: ParsedDatabaseImport['sourceFormat'];

  if (isPlainOmniVaultFile(parsed)) {
    bundle = parsed.data;
    backups = Array.isArray(parsed.backups) ? parsed.backups : [];
    sourceFormat = 'omni-databas';
  } else if (isFastighetV2DatabaseJson(parsed)) {
    bundle = convertFastighetV2ToBundle(parsed);
    sourceFormat = 'fastighet-v2';
  } else {
    const rec = parsed as Record<string, unknown>;
    if (rec.data && typeof rec.data === 'object' && !Array.isArray(rec.data)) {
      const inner = rec.data as Record<string, unknown>;
      const hasKnownCollection =
        Array.isArray(inner.properties) ||
        Array.isArray(inner.workorders) ||
        Array.isArray(inner.occupancies) ||
        Array.isArray(inner.installations) ||
        Array.isArray(inner.users);
      if (!hasKnownCollection) {
        throw new Error('JSON-filen saknar fastighetsdata (properties/verksamheter/ärenden).');
      }
      const countsMap: Record<string, number> = {};
      for (const [k, v] of Object.entries(inner)) {
        if (Array.isArray(v)) countsMap[k] = v.length;
      }
      bundle = {
        version: typeof rec.version === 'number' ? rec.version : 1,
        exportedAt:
          typeof rec.exportedAt === 'string' ? rec.exportedAt : new Date().toISOString(),
        app: typeof rec.app === 'string' ? rec.app : 'lokalsamordning-fastighet',
        counts:
          rec.counts && typeof rec.counts === 'object' && !Array.isArray(rec.counts)
            ? (rec.counts as Record<string, number>)
            : countsMap,
        data: inner as unknown as BackupBundle['data'],
      };
      sourceFormat = 'backup-bundle';
    } else if (
      Array.isArray(rec.properties) ||
      Array.isArray(rec.occupancies) ||
      Array.isArray(rec.workorders) ||
      Array.isArray(rec.installations)
    ) {
      const countsMap: Record<string, number> = {};
      for (const [k, v] of Object.entries(rec)) {
        if (Array.isArray(v)) countsMap[k] = v.length;
      }
      bundle = {
        version: 1,
        exportedAt: new Date().toISOString(),
        app: 'lokalsamordning-fastighet',
        counts: countsMap,
        data: rec as unknown as BackupBundle['data'],
      };
      sourceFormat = 'raw-db';
    } else {
      throw new Error(
        'Okänt JSON-format. Välj forstagangs-databas.json, omni-databas.json eller en säkerhetskopia (.json).'
      );
    }
  }

  const d = (bundle.data || {}) as Partial<BackupBundle['data']>;
  if (Array.isArray(d.installations)) {
    d.installations = d.installations.map((inst) => {
      if (
        inst &&
        inst.status === 'Ur drift' &&
        inst.kind !== 'Larm' &&
        (!inst.statusText || /måste bytas|åtgärd/i.test(inst.statusText))
      ) {
        return { ...inst, status: 'Aktiv' as const };
      }
      return inst;
    });
  }
  const users = Array.isArray(d.users) ? d.users : [];
  const hasAdminPassword = users.some(
    (u) =>
      u &&
      u.active !== false &&
      (u.id === 'usr-admin' || u.role === 'admin' || deriveUsername(u) === 'admin') &&
      Boolean(u.passwordHash && u.passwordSalt)
  );

  return {
    bundle,
    backups,
    sourceFormat,
    hasAdminPassword,
    counts: {
      properties: Array.isArray(d.properties) ? d.properties.length : 0,
      occupancies: Array.isArray(d.occupancies) ? d.occupancies.length : 0,
      installations: Array.isArray(d.installations) ? d.installations.length : 0,
      workorders: Array.isArray(d.workorders) ? d.workorders.length : 0,
      projects: Array.isArray(d.projects) ? d.projects.length : 0,
      suppliers: Array.isArray(d.suppliers) ? d.suppliers.length : 0,
      users: users.length,
    },
  };
}

export function scrubPlainBundle(bundle: BackupBundle): BackupBundle {
  const clone = JSON.parse(JSON.stringify(bundle)) as BackupBundle;
  if (Array.isArray(clone.data?.users)) {
    clone.data.users = clone.data.users.map((u) => {
      const rec = { ...u } as AppUser & { losenHash?: string };
      delete rec.passwordHash;
      delete rec.passwordSalt;
      delete rec.losenHash;
      return rec;
    });
  }
  return clone;
}

export function detectLegacyBrowserData(): {
  hasData: boolean;
  counts: { properties: number; suppliers: number; users: number; workorders: number };
  rawKeys: string[];
} {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { hasData: false, counts: { properties: 0, suppliers: 0, users: 0, workorders: 0 }, rawKeys: [] };
  }
  const candidateKeys: string[] = [];
  let properties = 0;
  let suppliers = 0;
  let users = 0;
  let workorders = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (
        k.startsWith('omni-') ||
        k.startsWith('fastighet-db') ||
        k.startsWith('fastighet-backup') ||
        k === 'fastighet-active-user-id'
      ) {
        const raw = window.localStorage.getItem(k);
        if (!raw) continue;
        if (k.startsWith('omni-') || k.startsWith('fastighet-db') || k.startsWith('fastighet-backup')) {
          candidateKeys.push(k);
          try {
            const parsed = JSON.parse(raw);
            const data = parsed?.data || parsed;
            if (Array.isArray(data?.properties)) properties += data.properties.length;
            if (Array.isArray(data?.suppliers)) suppliers += data.suppliers.length;
            if (Array.isArray(data?.users)) users += data.users.length;
            if (Array.isArray(data?.workorders)) workorders += data.workorders.length;
          } catch {
            // ignore non-json
          }
        }
      }
    }
  } catch {
    // ignore storage access issues
  }
  const hasData = candidateKeys.length > 0 && properties + suppliers + users + workorders > 0;
  return {
    hasData,
    counts: { properties, suppliers, users, workorders },
    rawKeys: candidateKeys,
  };
}

export function clearLegacyBrowserData(extraKeys: string[] = []): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const keysToDelete = new Set<string>([...extraKeys, 'fastighet-active-user-id']);
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      if (k.startsWith('omni-') || k.startsWith('fastighet-db') || k.startsWith('fastighet-backup')) {
        keysToDelete.add(k);
      }
    }
    keysToDelete.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore
  }
}

export function checkPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function' &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function' &&
    typeof crypto !== 'undefined' &&
    typeof crypto.subtle !== 'undefined'
  );
}

export function checkInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

// --- Web Crypto helpers ---
function toBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(u8: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(u8.byteLength);
  copy.set(u8);
  return copy.buffer;
}

function randomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  crypto.getRandomValues(arr);
  return arr;
}

async function sha256Hex(input: string): Promise<string> {
  const enc = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(enc));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveKek(password: string, saltBytes: Uint8Array, iter: number): Promise<CryptoKey> {
  const pwBytes = new TextEncoder().encode(password);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(pwBytes),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(saltBytes),
      iterations: iter,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey', 'encrypt', 'decrypt']
  );
}

export async function hashPasswordPbkdf2(
  password: string,
  saltB64?: string
): Promise<{ salt: string; hash: string }> {
  const saltBytes = saltB64 ? fromBase64(saltB64) : randomBytes(16);
  const pwBytes = new TextEncoder().encode(password);
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(pwBytes),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(saltBytes),
      iterations: KDF_ITERATIONS,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return {
    salt: toBase64(saltBytes),
    hash: toBase64(new Uint8Array(bits)),
  };
}

export async function verifyPasswordPbkdf2(
  password: string,
  saltB64: string,
  expectedHashB64: string
): Promise<boolean> {
  try {
    const { hash } = await hashPasswordPbkdf2(password, saltB64);
    if (hash.length !== expectedHashB64.length) return false;
    let diff = 0;
    for (let i = 0; i < hash.length; i++) {
      diff |= hash.charCodeAt(i) ^ expectedHashB64.charCodeAt(i);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

function buildPlainEnvelope(
  db: BackupBundle,
  backups: VaultSnapshotEntry[],
  sparad = new Date().toISOString()
): OmniVaultFile {
  return {
    format: 'omni-databas',
    version: 2,
    krypterad: false,
    sparad,
    data: db,
    backups,
  };
}

// Bakåtkompatibel läsning av äldre v1 AES-256-filer
async function unwrapDataKey(slot: VaultKeySlot, password: string, iter: number): Promise<CryptoKey> {
  const kek = await deriveKek(password, fromBase64(slot.salt), iter);
  return crypto.subtle.unwrapKey(
    'raw',
    toArrayBuffer(fromBase64(slot.nyckel)),
    kek,
    { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(slot.iv)) },
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
}

async function decryptPayload(cek: CryptoKey, ivB64: string, dataB64: string): Promise<VaultPayload> {
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(fromBase64(ivB64)) },
    cek,
    toArrayBuffer(fromBase64(dataB64))
  );
  const text = new TextDecoder().decode(decrypted);
  const parsed = JSON.parse(text) as VaultPayload;
  if (!parsed || !parsed.db) {
    throw new Error('Dekrypterat valvinnehåll saknar databasobjekt.');
  }
  return {
    db: parsed.db,
    backups: Array.isArray(parsed.backups) ? parsed.backups : [],
  };
}

async function readEnvelopePayload(
  env: OmniVaultFile,
  legacyCek: CryptoKey | null
): Promise<VaultPayload> {
  if (isPlainOmniVaultFile(env)) {
    return {
      db: env.data as BackupBundle,
      backups: Array.isArray(env.backups) ? env.backups : [],
    };
  }
  if (isEncryptedOmniVaultFile(env) && legacyCek && env.iv && typeof env.data === 'string') {
    return decryptPayload(legacyCek, env.iv, env.data);
  }
  throw new Error('Kunde inte läsa databasfilen.');
}

// --- IndexedDB Handle Pointer (omni-pekare -> fil) ---
function openPointerDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB saknas'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB-fel'));
  });
}

async function idbReadPointer(): Promise<StoredPointerRecord | null> {
  try {
    const db = await openPointerDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
      req.onsuccess = () => resolve((req.result as StoredPointerRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function idbWritePointer(rec: StoredPointerRecord): Promise<void> {
  try {
    const db = await openPointerDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(rec, IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage errors
  }
}

async function idbClearPointer(): Promise<void> {
  try {
    const db = await openPointerDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(IDB_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

function isMissingFileError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  return (
    name === 'NotFoundError' ||
    /not found|could not be found|no longer exists|moved|deleted/i.test(msg)
  );
}

export function isIframePickerError(err: unknown): boolean {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  return name === 'SecurityError' || /cross origin|sub frame|iframe/i.test(msg);
}

// --- Vault Manager Singleton ---
type StateListener = (snap: VaultSnapshotState) => void;

class OmniVaultManager {
  private handle: VaultFileHandle | null = null;
  private envelope: OmniVaultFile | null = null;
  private unlocked = false;
  private legacyCek: CryptoKey | null = null;
  private pendingCredentials = new Map<string, { salt: string; hash: string } | null>();
  private backups: VaultSnapshotEntry[] = [];
  private fileName: string | null = null;
  private lastSavedAt: string | null = null;
  private lastKnownFileMtime = 0;
  private isDemo = false;
  private fallbackMode = false;

  private bundleFetcher: (() => Promise<BackupBundle>) | null = null;
  private externalReloadHandler: ((bundle: BackupBundle, notice: string) => Promise<void>) | null =
    null;
  private fileLostHandler: ((message: string) => void) | null = null;
  private bundleNormalizer: ((bundle: BackupBundle) => BackupBundle) | null = null;

  private saveTimer: number | null = null;
  private pollTimer: number | null = null;
  private isWriting = false;
  /** En sparning begärdes medan en annan pågick: kör en ny direkt efteråt. */
  private writeAgain = false;
  /** Senast inlästa/sparade läge i filen, grund för sammanslagning när flera sparar. */
  private baseDb: BackupBundle | null = null;
  private baseEnvelope: OmniVaultFile | null = null;
  private listeners = new Set<StateListener>();

  configureCallbacks(opts: {
    fetchBundle: () => Promise<BackupBundle>;
    onExternalReload: (bundle: BackupBundle, notice: string) => Promise<void>;
    onFileLost: (message: string) => void;
    normalizeBundle?: (bundle: BackupBundle) => BackupBundle;
  }) {
    this.bundleFetcher = opts.fetchBundle;
    this.externalReloadHandler = opts.onExternalReload;
    this.fileLostHandler = opts.onFileLost;
    this.bundleNormalizer = opts.normalizeBundle || null;
  }

  /** Sparar vad som nu ligger i filen, så att nästa sparning kan slås ihop med andras. */
  private markSynced(db: BackupBundle | null, env: OmniVaultFile | null) {
    if (!db || !env) {
      this.baseDb = null;
      this.baseEnvelope = null;
      return;
    }
    const copy = JSON.parse(JSON.stringify(db)) as BackupBundle;
    try {
      this.baseDb = this.bundleNormalizer ? this.bundleNormalizer(copy) : copy;
    } catch {
      this.baseDb = copy;
    }
    this.baseEnvelope = JSON.parse(JSON.stringify(env)) as OmniVaultFile;
  }

  /** Osparade lokala ändringar finns (väntande, pågående eller köad sparning). */
  private hasPendingLocalChanges(): boolean {
    return this.saveTimer !== null || this.isWriting || this.writeAgain;
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): VaultSnapshotState {
    return {
      connected: Boolean(this.unlocked && (this.handle || this.fallbackMode)),
      fallbackMode: this.fallbackMode,
      isDemo: this.isDemo,
      fileName: this.fileName,
      lastSavedAt: this.lastSavedAt,
      backups: this.backups,
    };
  }

  private emit() {
    const snap = this.getSnapshot();
    this.listeners.forEach((fn) => fn(snap));
  }

  async probeStartup(): Promise<VaultProbeResult> {
    const supportedPicker = checkPickerSupported();
    const inIframe = checkInIframe();

    const saved = await idbReadPointer();
    if (!saved?.handle) {
      return { step: 'choose-db', supportedPicker, inIframe };
    }

    this.handle = saved.handle;
    this.fileName = saved.name || saved.handle.name;

    try {
      const perm = saved.handle.queryPermission
        ? await saved.handle.queryPermission({ mode: 'readwrite' })
        : 'prompt';
      if (perm !== 'granted') {
        return {
          step: 'needs-permission',
          fileName: this.fileName,
          supportedPicker,
          inIframe,
        };
      }
      const file = await saved.handle.getFile();
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      if (!isOmniVaultFile(parsed)) {
        await idbClearPointer();
        this.handle = null;
        this.fileName = null;
        return {
          step: 'choose-db',
          supportedPicker,
          inIframe,
        };
      }
      this.envelope = parsed;
      this.lastKnownFileMtime = file.lastModified;
      this.fallbackMode = false;
      return {
        step: 'login',
        fileName: this.fileName,
        supportedPicker,
        inIframe,
      };
    } catch (err) {
      if (isMissingFileError(err)) {
        await idbClearPointer();
        this.handle = null;
        this.envelope = null;
        this.fileName = null;
        return {
          step: 'choose-db',
          missingWarning:
            'Databasfilen hittades inte där den låg. Den kan ha flyttats, bytt namn eller tagits bort. Systemet är tomt tills en databasfil är vald.',
          supportedPicker,
          inIframe,
        };
      }
      return {
        step: 'needs-permission',
        fileName: this.fileName || saved.name,
        supportedPicker,
        inIframe,
      };
    }
  }

  async reconnectSavedHandle(): Promise<{
    ok: boolean;
    step: GateStep;
    fileName?: string;
    error?: string;
  }> {
    if (!this.handle) {
      const saved = await idbReadPointer();
      if (saved?.handle) {
        this.handle = saved.handle;
        this.fileName = saved.name;
      }
    }
    if (!this.handle) {
      return { ok: false, step: 'choose-db', error: 'Ingen sparad filpekare hittades.' };
    }
    try {
      const perm = this.handle.requestPermission
        ? await this.handle.requestPermission({ mode: 'readwrite' })
        : 'granted';
      if (perm !== 'granted') {
        return {
          ok: false,
          step: 'needs-permission',
          fileName: this.fileName || this.handle.name,
          error: 'Webbläsaren gav inte skrivbehörighet till filen.',
        };
      }
      const file = await this.handle.getFile();
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      if (!isOmniVaultFile(parsed)) {
        throw new Error('Vald fil har inte formatet omni-databas.');
      }
      this.envelope = parsed;
      this.lastKnownFileMtime = file.lastModified;
      this.fallbackMode = false;
      return { ok: true, step: 'login', fileName: this.fileName || file.name };
    } catch (err) {
      if (isMissingFileError(err)) {
        await idbClearPointer();
        this.handle = null;
        this.envelope = null;
        this.fileName = null;
        return {
          ok: false,
          step: 'choose-db',
          error:
            'Databasfilen hittades inte där den låg. Den kan ha flyttats, bytt namn eller tagits bort. Systemet är tomt tills en databasfil är vald.',
        };
      }
      return {
        ok: false,
        step: 'needs-permission',
        fileName: this.fileName || undefined,
        error: err instanceof Error ? err.message : 'Kunde inte öppna filen.',
      };
    }
  }

  async pickExistingFileWithPicker(): Promise<{
    ok: boolean;
    fileName?: string;
    iframeBlocked?: boolean;
    error?: string;
  }> {
    try {
      const picker = (
        window as unknown as {
          showOpenFilePicker: (opts: unknown) => Promise<VaultFileHandle[]>;
        }
      ).showOpenFilePicker;
      const [handle] = await picker({
        multiple: false,
        types: [
          {
            description: 'Databasfil (omni-databas.json)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      if (!handle) return { ok: false };
      const file = await handle.getFile();
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      if (!isOmniVaultFile(parsed)) {
        return {
          ok: false,
          error: 'Vald fil har inte formatet omni-databas. Kontrollera filen.',
        };
      }
      this.handle = handle;
      this.envelope = parsed;
      this.fileName = handle.name;
      this.lastKnownFileMtime = file.lastModified;
      this.fallbackMode = false;
      this.isDemo = false;
      await idbWritePointer({
        handle,
        name: handle.name,
        linkedAt: new Date().toISOString(),
      });
      return { ok: true, fileName: handle.name };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return { ok: false };
      return {
        ok: false,
        iframeBlocked: isIframePickerError(err),
        error: isIframePickerError(err)
          ? 'Filväljaren blockeras i den inbäddade förhandsvisningen. Öppna appen i ett eget fönster eller ladda upp filen manuellt.'
          : err instanceof Error
          ? err.message
          : 'Kunde inte öppna databasfilen.',
      };
    }
  }

  async loadFromUploadedFile(file: File): Promise<{
    ok: boolean;
    fileName?: string;
    error?: string;
  }> {
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      if (!isOmniVaultFile(parsed)) {
        return {
          ok: false,
          error: 'Filen saknar formatet omni-databas. Välj en giltig databasfil (.json).',
        };
      }
      this.handle = null;
      this.envelope = parsed;
      this.fileName = file.name;
      this.lastKnownFileMtime = file.lastModified;
      this.fallbackMode = true;
      this.isDemo = false;
      return { ok: true, fileName: file.name };
    } catch {
      return { ok: false, error: 'Kunde inte tolka databasfilen som giltig JSON.' };
    }
  }

  async createNewEncryptedDatabase(opts: {
    adminPassword: string;
    initialBundle: BackupBundle;
    preferPicker?: boolean;
  }): Promise<{
    ok: boolean;
    fileName?: string;
    fallbackMode: boolean;
    iframeBlocked?: boolean;
    error?: string;
  }> {
    const pw = opts.adminPassword;
    if (pw.length < 8) {
      return { ok: false, fallbackMode: false, error: 'Lösenordet måste vara minst 8 tecken.' };
    }

    const usePicker = Boolean(opts.preferPicker && checkPickerSupported());
    let pickedHandle: VaultFileHandle | null = null;
    let fallback = !usePicker;

    if (usePicker) {
      try {
        const picker = (
          window as unknown as {
            showSaveFilePicker: (opts: unknown) => Promise<VaultFileHandle>;
          }
        ).showSaveFilePicker;
        pickedHandle = await picker({
          suggestedName: 'omni-databas.json',
          types: [
            {
              description: 'Databasfil (omni-databas.json)',
              accept: { 'application/json': ['.json'] },
            },
          ],
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          return { ok: false, fallbackMode: false };
        }
        if (isIframePickerError(err)) {
          return {
            ok: false,
            fallbackMode: true,
            iframeBlocked: true,
            error:
              'Webbläsaren nekar filväljaren i förhandsvisningens ram. Öppna appen i ett eget fönster eller välj "Skapa som nedladdningsbar fil".',
          };
        }
        fallback = true;
      }
    }

    const { salt: pwSalt, hash: pwHash } = await hashPasswordPbkdf2(pw);

    const bundleCopy = JSON.parse(JSON.stringify(opts.initialBundle)) as BackupBundle;
    const users = bundleCopy.data.users || [];
    const adminIdx = users.findIndex((u) => u.id === 'usr-admin' || u.role === 'admin');
    if (adminIdx >= 0) {
      users[adminIdx] = {
        ...users[adminIdx],
        username: 'admin',
        passwordSalt: pwSalt,
        passwordHash: pwHash,
        hasCredential: true,
        mustChangePassword: false,
      };
    } else {
      users.unshift({
        id: 'usr-admin',
        name: 'SystemAdmin',
        username: 'admin',
        initials: 'SA',
        title: 'Systemadministratör',
        email: '',
        role: 'admin',
        active: true,
        hasCredential: true,
        mustChangePassword: false,
        passwordSalt: pwSalt,
        passwordHash: pwHash,
        createdAt: new Date().toISOString(),
      });
    }
    bundleCopy.data.users = users;

    const now = new Date().toISOString();
    const env = buildPlainEnvelope(bundleCopy, [], now);
    const jsonText = JSON.stringify(env, null, 2);

    if (pickedHandle) {
      const writable = await pickedHandle.createWritable();
      await writable.write(jsonText);
      await writable.close();
      const file = await pickedHandle.getFile();
      this.handle = pickedHandle;
      this.fileName = pickedHandle.name;
      this.lastKnownFileMtime = file.lastModified;
      this.fallbackMode = false;
      await idbWritePointer({
        handle: pickedHandle,
        name: pickedHandle.name,
        linkedAt: now,
      });
    } else {
      this.handle = null;
      this.fileName = 'omni-databas.json';
      this.fallbackMode = true;
      fallback = true;
      triggerJsonDownload(jsonText, 'omni-databas.json');
    }

    this.envelope = env;
    this.unlocked = true;
    this.legacyCek = null;
    this.backups = [];
    this.lastSavedAt = now;
    this.markSynced(bundleCopy, env);
    this.isDemo = false;
    this.startExternalPoll();
    this.emit();

    return {
      ok: true,
      fileName: this.fileName || 'omni-databas.json',
      fallbackMode: fallback,
    };
  }

  async unlockWithCredentials(
    username: string,
    password: string
  ): Promise<{ user: AppUser; bundle: BackupBundle; backups: VaultSnapshotEntry[] }> {
    if (!this.envelope) {
      throw new Error('Ingen databasfil är vald.');
    }
    const cleanUser = username.trim().toLowerCase();
    if (!cleanUser || !password) {
      throw new Error('Fel användarnamn eller lösenord.');
    }

    // Okrypterad v2-fil (standard)
    if (isPlainOmniVaultFile(this.envelope)) {
      const db = this.envelope.data as BackupBundle;
      const backups = Array.isArray(this.envelope.backups) ? this.envelope.backups : [];
      const users = db.data?.users || [];
      const matched = users.find((u) => deriveUsername(u) === cleanUser && u.active !== false);
      if (!matched || !matched.passwordSalt || !matched.passwordHash) {
        throw new Error('Fel användarnamn eller lösenord.');
      }
      const valid = await verifyPasswordPbkdf2(password, matched.passwordSalt, matched.passwordHash);
      if (!valid) {
        throw new Error('Fel användarnamn eller lösenord.');
      }
      for (const u of users) {
        u.hasCredential = Boolean(u.passwordHash && u.passwordSalt);
      }

      this.unlocked = true;
      this.legacyCek = null;
      this.backups = backups;
      this.isDemo = false;
      this.lastSavedAt = this.envelope.sparad;
      this.markSynced(db, this.envelope);
      this.startExternalPoll();
      this.emit();

      return {
        user: matched,
        bundle: db,
        backups: this.backups,
      };
    }

    // Bakåtkompatibel upplåsning av äldre AES-256 v1-fil (sparas om som okrypterad JSON vid nästa sparning)
    if (
      isEncryptedOmniVaultFile(this.envelope) &&
      this.envelope.salt &&
      this.envelope.nycklar &&
      this.envelope.iv &&
      typeof this.envelope.data === 'string'
    ) {
      const slotId = await sha256Hex(`${this.envelope.salt}:${cleanUser}`);
      const slot = this.envelope.nycklar.find((k) => k.id === slotId);
      if (!slot) {
        throw new Error('Fel användarnamn eller lösenord.');
      }

      let cek: CryptoKey;
      try {
        cek = await unwrapDataKey(slot, password, this.envelope.kdf?.iter || KDF_ITERATIONS);
      } catch {
        throw new Error('Fel användarnamn eller lösenord.');
      }

      const payload = await decryptPayload(cek, this.envelope.iv, this.envelope.data);
      const users = payload.db.data?.users || [];
      const matched = users.find((u) => deriveUsername(u) === cleanUser && u.active !== false);
      if (!matched) {
        throw new Error('Kontot är inaktivt eller saknas i databasen.');
      }
      if (!matched.passwordSalt || !matched.passwordHash) {
        const { salt, hash } = await hashPasswordPbkdf2(password);
        matched.passwordSalt = salt;
        matched.passwordHash = hash;
      }
      for (const u of users) {
        u.hasCredential = Boolean(u.passwordHash && u.passwordSalt);
      }

      this.unlocked = true;
      this.legacyCek = cek;
      this.backups = payload.backups || [];
      this.isDemo = false;
      this.lastSavedAt = this.envelope.sparad;
      this.markSynced(payload.db, this.envelope);
      this.startExternalPoll();
      this.emit();
      // Migrera äldre krypterad fil till läsbar, okrypterad JSON vid sparning
      this.scheduleWrite();

      return {
        user: matched,
        bundle: payload.db,
        backups: this.backups,
      };
    }

    throw new Error('Ogiltigt databasformat.');
  }

  async setCredential(username: string, password: string): Promise<void> {
    if (this.isDemo || !this.unlocked || !this.envelope) return;
    const cleanUser = username.trim().toLowerCase();
    const { salt, hash } = await hashPasswordPbkdf2(password);
    this.pendingCredentials.set(cleanUser, { salt, hash });
    this.scheduleWrite();
  }

  async removeCredential(username: string): Promise<void> {
    if (this.isDemo || !this.unlocked || !this.envelope) return;
    const cleanUser = username.trim().toLowerCase();
    this.pendingCredentials.set(cleanUser, null);
    this.scheduleWrite();
  }

  async hasCredential(username: string): Promise<boolean> {
    if (!this.envelope) return false;
    const cleanUser = username.trim().toLowerCase();
    if (this.pendingCredentials.has(cleanUser)) {
      return this.pendingCredentials.get(cleanUser) !== null;
    }
    if (isPlainOmniVaultFile(this.envelope)) {
      const users = (this.envelope.data as BackupBundle).data?.users || [];
      const found = users.find((u) => deriveUsername(u) === cleanUser);
      return Boolean(found?.passwordHash && found?.passwordSalt);
    }
    if (this.envelope.salt && this.envelope.nycklar) {
      const id = await sha256Hex(`${this.envelope.salt}:${cleanUser}`);
      return this.envelope.nycklar.some((k) => k.id === id);
    }
    return false;
  }

  async renameCredential(oldUsername: string, newUsername: string, password?: string): Promise<void> {
    if (this.isDemo || !this.unlocked || !this.envelope) return;
    await this.removeCredential(oldUsername);
    if (password && password.length >= 8) {
      await this.setCredential(newUsername, password);
    }
  }

  async recordEncryptedBackup(bundle: BackupBundle, reason: string): Promise<void> {
    if (this.isDemo || !this.unlocked) return;
    const entry: VaultSnapshotEntry = {
      id: `bak-${Date.now()}`,
      at: new Date().toISOString(),
      reason,
      bundle: scrubPlainBundle(bundle),
    };
    this.backups = [entry, ...this.backups].slice(0, MAX_BACKUPS);
    await this.writeNow();
  }

  scheduleWrite(): void {
    if (this.isDemo || !this.unlocked || !this.envelope) return;
    if (!this.handle && !this.fallbackMode) return;
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
    }
    this.saveTimer = window.setTimeout(() => {
      this.saveTimer = null;
      void this.writeNow();
    }, 300);
  }

  async writeNow(): Promise<boolean> {
    if (this.isDemo || !this.unlocked || !this.envelope || !this.bundleFetcher) return false;
    if (this.isWriting) {
      // Tappa inte ändringen: spara igen när pågående sparning är klar.
      this.writeAgain = true;
      return false;
    }
    this.isWriting = true;
    this.writeAgain = false;
    let ok = false;
    try {
      let db = await this.bundleFetcher();
      if (this.pendingCredentials.size > 0 && Array.isArray(db.data?.users)) {
        db = JSON.parse(JSON.stringify(db)) as BackupBundle;
        const usersList = db.data.users || [];
        for (const [uname, cred] of this.pendingCredentials.entries()) {
          const target = usersList.find((u) => deriveUsername(u) === uname);
          if (target) {
            if (cred) {
              target.passwordSalt = cred.salt;
              target.passwordHash = cred.hash;
              target.hasCredential = true;
            } else {
              delete target.passwordSalt;
              delete target.passwordHash;
              target.hasCredential = false;
            }
          }
        }
        this.pendingCredentials.clear();
      }
      const mineAtFetch = db;
      let mergedWithOthers = false;

      if (this.handle) {
        // Verify file still exists at original location before writing
        let current: File;
        try {
          current = await this.handle.getFile();
        } catch (err) {
          if (isMissingFileError(err)) {
            this.stopExternalPoll();
            this.unlocked = false;
            this.legacyCek = null;
            this.handle = null;
            await idbClearPointer();
            this.emit();
            this.fileLostHandler?.(
              'Databasfilen hittas inte längre. Den kan ha flyttats. Logga in igen.'
            );
            return false;
          }
          throw err;
        }

        // Har någon annan sparat sedan vi senast läste filen? Slå då ihop deras
        // ändringar med våra i stället för att skriva över dem.
        if (this.baseDb && this.baseEnvelope) {
          let onDisk: OmniVaultFile | null = null;
          try {
            const parsed = JSON.parse(await current.text());
            if (isOmniVaultFile(parsed)) onDisk = parsed;
          } catch {
            onDisk = null;
          }
          if (onDisk && onDisk.sparad !== this.baseEnvelope.sparad) {
            const theirs = await readEnvelopePayload(onDisk, this.legacyCek);
            db = mergeBundles(this.baseDb, db, theirs.db);
            this.backups = mergeBackups(this.backups, theirs.backups, MAX_BACKUPS);
            mergedWithOthers = true;
          }
        }
      }

      const now = new Date().toISOString();
      const nextEnv = buildPlainEnvelope(db, this.backups, now);
      this.envelope = nextEnv;
      this.legacyCek = null;

      if (this.handle) {
        const writable = await this.handle.createWritable();
        await writable.write(JSON.stringify(nextEnv, null, 2));
        await writable.close();
        const refreshed = await this.handle.getFile();
        this.lastKnownFileMtime = refreshed.lastModified;
      }
      this.markSynced(db, nextEnv);
      this.lastSavedAt = now;
      this.emit();
      ok = true;
      if (mergedWithOthers) {
        // Visa de andras ändringar, men behåll det användaren hunnit ändra under sparningen.
        const mineNow = await this.bundleFetcher();
        const toShow = mergeBundles(mineAtFetch, mineNow, db);
        await this.externalReloadHandler?.(
          toShow,
          'Någon annan sparade samtidigt. Båda ändringarna är sparade.'
        );
      }
      return true;
    } catch (err) {
      if (isMissingFileError(err)) {
        this.stopExternalPoll();
        this.unlocked = false;
        this.legacyCek = null;
        this.handle = null;
        await idbClearPointer();
        this.emit();
        this.fileLostHandler?.(
          'Databasfilen hittas inte längre. Den kan ha flyttats. Logga in igen.'
        );
      }
      return false;
    } finally {
      this.isWriting = false;
      if (this.writeAgain && this.unlocked) {
        this.writeAgain = false;
        if (ok) {
          void this.writeNow();
        } else {
          this.scheduleWrite();
        }
      }
    }
  }

  async downloadEncryptedCopy(suggestedName?: string): Promise<boolean> {
    if (this.isDemo || !this.unlocked || !this.envelope) return false;
    await this.writeNow();
    const jsonText = JSON.stringify(this.envelope, null, 2);
    triggerJsonDownload(
      jsonText,
      suggestedName || this.fileName || `omni-databas-${new Date().toISOString().slice(0, 10)}.json`
    );
    return true;
  }

  /**
   * Skapar och laddar ner en komplett, okrypterad och läsbar offline-databasfil (omni-databas.json)
   * utifrån ett aktuellt BackupBundle — klar att lägga direkt i Fastigheter\data\omni-databas.json.
   */
  async exportEncryptedOfflineDatabase(opts: {
    adminPassword: string;
    bundle: BackupBundle;
    fileName?: string;
  }): Promise<{ ok: boolean; error?: string; fileName?: string }> {
    const pw = opts.adminPassword;
    if (pw.length < 8) {
      return { ok: false, error: 'Admin-lösenordet måste vara minst 8 tecken.' };
    }
    try {
      const { salt: pwSalt, hash: pwHash } = await hashPasswordPbkdf2(pw);
      const fastigheterPw = toBase64(randomBytes(24));
      const { salt: fSalt, hash: fHash } = await hashPasswordPbkdf2(fastigheterPw);

      const bundleCopy = JSON.parse(JSON.stringify(opts.bundle)) as BackupBundle;
      const users = bundleCopy.data.users || [];
      const now = new Date().toISOString();

      const adminIdx = users.findIndex((u) => u.id === 'usr-admin' || u.role === 'admin');
      const adminUser: AppUser =
        adminIdx >= 0
          ? {
              ...users[adminIdx],
              username: 'admin',
              passwordSalt: pwSalt,
              passwordHash: pwHash,
              hasCredential: true,
              mustChangePassword: false,
            }
          : {
              id: 'usr-admin',
              name: 'SystemAdmin',
              username: 'admin',
              initials: 'SA',
              title: 'Systemadministratör',
              email: '',
              role: 'admin',
              active: true,
              hasCredential: true,
              mustChangePassword: false,
              passwordSalt: pwSalt,
              passwordHash: pwHash,
              createdAt: now,
            };
      if (adminIdx >= 0) {
        users[adminIdx] = adminUser;
      } else {
        users.unshift(adminUser);
      }

      const fastigheterUser: AppUser = {
        id: 'usr-fastigheter-local',
        name: 'Lokalsamordnare',
        username: 'fastigheter',
        initials: 'LS',
        title: 'Lokalsamordnare',
        email: '',
        role: 'coordinator',
        active: true,
        hasCredential: true,
        mustChangePassword: false,
        passwordSalt: fSalt,
        passwordHash: fHash,
        createdAt: now,
      };
      const fIdx = users.findIndex((u) => u.username === 'fastigheter');
      if (fIdx >= 0) {
        users[fIdx] = fastigheterUser;
      } else {
        users.push(fastigheterUser);
      }
      bundleCopy.data.users = users;

      const env = buildPlainEnvelope(bundleCopy, [], now);
      const outName = opts.fileName || DEFAULT_VAULT_DB_NAME;
      triggerJsonDownload(JSON.stringify(env, null, 2), outName);
      return { ok: true, fileName: outName };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Kunde inte skapa offline-databas.',
      };
    }
  }

  private startExternalPoll() {
    this.stopExternalPoll();
    if (this.isDemo || !this.handle) return;
    this.pollTimer = window.setInterval(() => {
      void this.checkExternalUpdate();
    }, 5000);
  }

  private stopExternalPoll() {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async checkExternalUpdate() {
    // Osparade egna ändringar: läs inte in här, nästa sparning slår ihop med andras.
    if (this.isDemo || !this.handle || !this.unlocked || this.hasPendingLocalChanges()) return;
    try {
      const file = await this.handle.getFile();
      if (file.lastModified <= this.lastKnownFileMtime) return;
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      if (!isOmniVaultFile(parsed)) return;
      if (parsed.sparad === this.envelope?.sparad) {
        this.lastKnownFileMtime = file.lastModified;
        return;
      }
      const payload = await readEnvelopePayload(parsed, this.legacyCek);
      // Användaren kan ha ändrat något medan filen lästes: låt sparningen slå ihop.
      if (this.hasPendingLocalChanges()) return;
      this.envelope = parsed;
      this.backups = payload.backups || [];
      this.lastKnownFileMtime = file.lastModified;
      this.lastSavedAt = parsed.sparad;
      this.markSynced(payload.db, parsed);
      this.emit();
      await this.externalReloadHandler?.(
        payload.db,
        'Databasen uppdaterades av någon annan och är inläst på nytt.'
      );
    } catch {
      // ignore transient shared-folder lock during external sync
    }
  }

  startDemoMode() {
    if (this.saveTimer !== null) {
      window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.stopExternalPoll();
    this.unlocked = false;
    this.legacyCek = null;
    this.pendingCredentials.clear();
    this.isDemo = true;
    this.fallbackMode = false;
    this.emit();
  }

  async flushAndLogout(): Promise<void> {
    // Vänta in pågående sparning så att inget tappas vid utloggning.
    for (let i = 0; i < 100 && this.isWriting; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    if (this.saveTimer !== null || this.writeAgain) {
      if (this.saveTimer !== null) window.clearTimeout(this.saveTimer);
      this.saveTimer = null;
      this.writeAgain = false;
      await this.writeNow();
    }
    this.stopExternalPoll();
    this.unlocked = false;
    this.legacyCek = null;
    this.pendingCredentials.clear();
    this.isDemo = false;
    this.fallbackMode = false;
    this.backups = [];
    this.markSynced(null, null);
    this.emit();
  }

  async switchDatabaseFile(): Promise<void> {
    await this.flushAndLogout();
    this.handle = null;
    this.envelope = null;
    this.fileName = null;
    await idbClearPointer();
    this.emit();
  }
}

const DEFAULT_VAULT_DB_NAME = 'omni-databas.json';

function triggerJsonDownload(text: string, filename: string) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const omniVault = new OmniVaultManager();
