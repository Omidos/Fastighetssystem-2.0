import { BackupBundle } from '../types/index.ts';
import { isStandaloneHtmlRuntime } from './standaloneMode.ts';
import { parseAnyDatabaseJson } from './vault.ts';
import { mergeBundles } from './vaultMerge.ts';

export type LocalFileLinkStatus =
  | 'unlinked'
  | 'needs-permission'
  | 'connected'
  | 'syncing'
  | 'conflict'
  | 'error';

export interface LocalFileConflictInfo {
  knownModified: number;
  diskModified: number;
  detectedAt: string;
}

export interface LocalFileDbSnapshot {
  initialized: boolean;
  supported: boolean;
  inIframe: boolean;
  status: LocalFileLinkStatus;
  fileName: string | null;
  pathNote: string | null;
  lastSyncedAt: string | null;
  lastKnownModified: number | null;
  externalUpdateAvailable: boolean;
  externalModifiedAt: string | null;
  conflictInfo: LocalFileConflictInfo | null;
  hasLocalCache: boolean;
  localCacheSavedAt: string | null;
  pendingSync: boolean;
  errorMessage: string | null;
}

interface FileHandlePermissionDescriptor {
  mode?: 'read' | 'readwrite';
}

interface WritableStreamLike {
  write: (data: string) => Promise<void>;
  close: () => Promise<void>;
}

export interface FileSystemFileHandleLike {
  name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<WritableStreamLike>;
  queryPermission?: (desc?: FileHandlePermissionDescriptor) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc?: FileHandlePermissionDescriptor) => Promise<'granted' | 'denied' | 'prompt'>;
}

export interface LoginPickedFile {
  fileName: string;
  rawText: string;
  lastModified: number;
  handle?: FileSystemFileHandleLike;
}

interface StoredHandleRecord {
  handle: FileSystemFileHandleLike;
  name: string;
  linkedAt: string;
}

interface StoredCacheRecord {
  bundle: BackupBundle;
  savedAt: string;
}

const IDB_NAME = 'fastighet-local-file-sync';
const IDB_VERSION = 2;
const IDB_STORE_HANDLES = 'handles';
const IDB_STORE_CACHE = 'cache';
const IDB_KEY_HANDLE = 'shared-db-file';
const IDB_KEY_CACHE = 'latest-bundle';
const IDB_KEY_BASE = 'last-synced-base';

type Listener = (snap: LocalFileDbSnapshot) => void;
type BackupFetcher = () => Promise<BackupBundle>;
type BackupRestorer = (bundle: BackupBundle) => Promise<void>;

let activeHandle: FileSystemFileHandleLike | null = null;
let backupFetcher: BackupFetcher | null = null;
let backupRestorer: BackupRestorer | null = null;
let authTokenGetter: (() => string) | null = null;
let saveTimer: number | null = null;
let initialized = false;
let focusListenerAttached = false;
let lastFocusCheckMs = 0;
let lastKnownModified: number | null = null;
let lastSyncedBundle: BackupBundle | null = null;

function cloneBundle(bundle: BackupBundle): BackupBundle {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(bundle);
    }
  } catch {
    // Fallback to JSON clone
  }
  return JSON.parse(JSON.stringify(bundle)) as BackupBundle;
}

const listeners = new Set<Listener>();

function checkSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showOpenFilePicker?: unknown }).showOpenFilePicker === 'function' &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  );
}

function checkInIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

const PATH_NOTE_STORAGE_KEY = 'fastighet-local-file-path-note';

function readStoredPathNote(): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const val = window.localStorage.getItem(PATH_NOTE_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function writeStoredPathNote(value: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (value && value.trim()) {
      window.localStorage.setItem(PATH_NOTE_STORAGE_KEY, value.trim());
    } else {
      window.localStorage.removeItem(PATH_NOTE_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

let state: LocalFileDbSnapshot = {
  initialized: false,
  supported: checkSupported(),
  inIframe: checkInIframe(),
  status: 'unlinked',
  fileName: null,
  pathNote: readStoredPathNote(),
  lastSyncedAt: null,
  lastKnownModified: null,
  externalUpdateAvailable: false,
  externalModifiedAt: null,
  conflictInfo: null,
  hasLocalCache: false,
  localCacheSavedAt: null,
  pendingSync: false,
  errorMessage: null,
};

function emit(patch: Partial<LocalFileDbSnapshot>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn(state));
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB saknas i denna webbläsare'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE_HANDLES)) {
        db.createObjectStore(IDB_STORE_HANDLES);
      }
      if (!db.objectStoreNames.contains(IDB_STORE_CACHE)) {
        db.createObjectStore(IDB_STORE_CACHE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Kunde inte öppna IndexedDB'));
  });
}

async function withIdb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  const db = await openIdb();
  try {
    return await fn(db);
  } finally {
    try {
      db.close();
    } catch {
      // ignore close errors
    }
  }
}

async function idbGetHandle(): Promise<StoredHandleRecord | null> {
  try {
    return await withIdb(
      (db) =>
        new Promise<StoredHandleRecord | null>((resolve) => {
          const tx = db.transaction(IDB_STORE_HANDLES, 'readonly');
          const req = tx.objectStore(IDB_STORE_HANDLES).get(IDB_KEY_HANDLE);
          let result: StoredHandleRecord | null = null;
          req.onsuccess = () => {
            result = (req.result as StoredHandleRecord) || null;
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        })
    );
  } catch {
    return null;
  }
}

async function idbSetHandle(record: StoredHandleRecord): Promise<void> {
  try {
    await withIdb(
      (db) =>
        new Promise<void>((resolve) => {
          const tx = db.transaction(IDB_STORE_HANDLES, 'readwrite');
          tx.objectStore(IDB_STORE_HANDLES).put(record, IDB_KEY_HANDLE);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        })
    );
  } catch {
    // ignore storage quota errors
  }
}

async function idbClearHandle(): Promise<void> {
  try {
    await withIdb(
      (db) =>
        new Promise<void>((resolve) => {
          const tx = db.transaction(IDB_STORE_HANDLES, 'readwrite');
          tx.objectStore(IDB_STORE_HANDLES).delete(IDB_KEY_HANDLE);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        })
    );
  } catch {
    // ignore
  }
}

async function idbGetCache(): Promise<StoredCacheRecord | null> {
  try {
    return await withIdb(
      (db) =>
        new Promise<StoredCacheRecord | null>((resolve) => {
          const tx = db.transaction(IDB_STORE_CACHE, 'readonly');
          const req = tx.objectStore(IDB_STORE_CACHE).get(IDB_KEY_CACHE);
          let result: StoredCacheRecord | null = null;
          req.onsuccess = () => {
            result = (req.result as StoredCacheRecord) || null;
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        })
    );
  } catch {
    return null;
  }
}

async function idbSetCache(record: StoredCacheRecord): Promise<void> {
  try {
    await withIdb(
      (db) =>
        new Promise<void>((resolve) => {
          const tx = db.transaction(IDB_STORE_CACHE, 'readwrite');
          tx.objectStore(IDB_STORE_CACHE).put(record, IDB_KEY_CACHE);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        })
    );
  } catch {
    // ignore storage quota errors
  }
}

async function idbGetBase(): Promise<BackupBundle | null> {
  try {
    return await withIdb(
      (db) =>
        new Promise<BackupBundle | null>((resolve) => {
          const tx = db.transaction(IDB_STORE_CACHE, 'readonly');
          const req = tx.objectStore(IDB_STORE_CACHE).get(IDB_KEY_BASE);
          let result: BackupBundle | null = null;
          req.onsuccess = () => {
            const rec = req.result as StoredCacheRecord | undefined;
            result = rec?.bundle || null;
          };
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => resolve(null);
          tx.onabort = () => resolve(null);
        })
    );
  } catch {
    return null;
  }
}

async function idbSetBase(bundle: BackupBundle | null): Promise<void> {
  try {
    await withIdb(
      (db) =>
        new Promise<void>((resolve) => {
          const tx = db.transaction(IDB_STORE_CACHE, 'readwrite');
          if (bundle) {
            tx.objectStore(IDB_STORE_CACHE).put(
              { bundle, savedAt: new Date().toISOString() } satisfies StoredCacheRecord,
              IDB_KEY_BASE
            );
          } else {
            tx.objectStore(IDB_STORE_CACHE).delete(IDB_KEY_BASE);
          }
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        })
    );
  } catch {
    // ignore storage quota errors
  }
}

async function writeBundleToHandle(
  handle: FileSystemFileHandleLike,
  bundle: BackupBundle
): Promise<number> {
  const writable = await handle.createWritable();
  await writable.write(JSON.stringify(bundle, null, 2));
  await writable.close();
  try {
    const writtenFile = await handle.getFile();
    return writtenFile.lastModified;
  } catch {
    return Date.now();
  }
}

async function loadFromHandleAndSync(
  handle: FileSystemFileHandleLike,
  options?: { mergePendingLocal?: boolean }
): Promise<void> {
  if (!backupRestorer || !backupFetcher) {
    throw new Error('Databaskopplingen är inte redo.');
  }
  const file = await handle.getFile();
  const raw = await file.text();
  let modifiedMs = file.lastModified;
  let syncedBundle: BackupBundle;

  if (raw.trim()) {
    const parsed = parseAnyDatabaseJson(raw);
    if (options?.mergePendingLocal) {
      const mine = await backupFetcher();
      const base = lastSyncedBundle || (await idbGetBase()) || parsed.bundle;
      const merged = mergeBundles(base, mine, parsed.bundle);
      await backupRestorer(merged);
      modifiedMs = await writeBundleToHandle(handle, merged);
      await localFileDb.saveLocalCache(merged);
      syncedBundle = merged;
    } else {
      await backupRestorer(parsed.bundle);
      await localFileDb.saveLocalCache(parsed.bundle);
      syncedBundle = parsed.bundle;
    }
  } else {
    // Tom fil — skriv nuvarande databas direkt till filen
    const current = await backupFetcher();
    modifiedMs = await writeBundleToHandle(handle, current);
    await localFileDb.saveLocalCache(current);
    syncedBundle = current;
  }

  activeHandle = handle;
  lastKnownModified = modifiedMs;
  lastSyncedBundle = cloneBundle(syncedBundle);
  await idbSetBase(lastSyncedBundle);
  await idbSetHandle({
    handle,
    name: handle.name,
    linkedAt: new Date().toISOString(),
  });
  emit({
    status: 'connected',
    fileName: handle.name,
    lastSyncedAt: new Date().toISOString(),
    lastKnownModified: modifiedMs,
    externalUpdateAvailable: false,
    externalModifiedAt: null,
    conflictInfo: null,
    pendingSync: false,
    errorMessage: null,
  });
}

function explainFilePickerError(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'SecurityError' || /cross origin|sub frame/i.test(msg)) {
    return 'Filväljaren blockeras i inbäddad ram. Öppna i egen flik eller använd Ladda ner / Importera .json.';
  }
  return msg || 'Kunde inte öppna filen.';
}

function attachFocusWatcher() {
  if (focusListenerAttached || typeof window === 'undefined') return;
  focusListenerAttached = true;
  window.addEventListener('focus', () => {
    const now = Date.now();
    if (now - lastFocusCheckMs < 500) return;
    lastFocusCheckMs = now;
    void localFileDb.checkExternalChanges();
  });
}

export const localFileDb = {
  configure(fetcher: BackupFetcher, restorer: BackupRestorer) {
    backupFetcher = fetcher;
    backupRestorer = restorer;
  },

  setAuthTokenGetter(getter: () => string) {
    authTokenGetter = getter;
  },

  getSnapshot(): LocalFileDbSnapshot {
    return state;
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    listener(state);
    return () => {
      listeners.delete(listener);
    };
  },

  async saveLocalCache(bundle: BackupBundle): Promise<void> {
    const savedAt = new Date().toISOString();
    await idbSetCache({ bundle, savedAt });
    emit({ hasLocalCache: true, localCacheSavedAt: savedAt });
  },

  async loadLocalCache(): Promise<BackupBundle | null> {
    const rec = await idbGetCache();
    if (rec?.bundle) {
      emit({ hasLocalCache: true, localCacheSavedAt: rec.savedAt });
      return rec.bundle;
    }
    return null;
  },

  async init(): Promise<void> {
    attachFocusWatcher();
    if (initialized) {
      if (!state.initialized) emit({ initialized: true });
      return;
    }
    initialized = true;
    try {
      const supported = checkSupported();
      emit({ supported, inIframe: checkInIframe() });

      const cached = await idbGetCache();
      if (cached?.bundle) {
        emit({ hasLocalCache: true, localCacheSavedAt: cached.savedAt });
      }

      if (!supported) return;

      if (activeHandle && state.status === 'connected') {
        return;
      }

      const saved = await idbGetHandle();
      if (!saved?.handle) return;

      activeHandle = saved.handle;
      try {
        const perm = saved.handle.queryPermission
          ? await saved.handle.queryPermission({ mode: 'readwrite' })
          : 'prompt';
        if (perm === 'granted') {
          emit({ status: 'syncing', fileName: saved.name, errorMessage: null });
          await loadFromHandleAndSync(saved.handle);
        } else {
          emit({
            status: 'needs-permission',
            fileName: saved.name,
            errorMessage: null,
          });
        }
      } catch {
        emit({
          status: 'needs-permission',
          fileName: saved.name,
          pendingSync: true,
          errorMessage: null,
        });
      }
    } finally {
      emit({ initialized: true });
    }
  },

  async reverifyAndSync(): Promise<boolean> {
    if (!checkSupported()) return false;

    const saved = activeHandle
      ? { handle: activeHandle, name: state.fileName || activeHandle.name }
      : await idbGetHandle();
    if (!saved?.handle) return false;

    activeHandle = saved.handle;
    try {
      const perm = saved.handle.queryPermission
        ? await saved.handle.queryPermission({ mode: 'readwrite' })
        : 'prompt';
      if (perm !== 'granted') {
        emit({
          status: 'needs-permission',
          fileName: saved.name,
          errorMessage: null,
        });
        return false;
      }

      if (state.pendingSync && backupFetcher) {
        const synced = await this.syncNow({ merge: true });
        if (synced) {
          emit({ pendingSync: false });
          return true;
        }
      }

      if (state.status !== 'connected') {
        emit({ status: 'syncing', fileName: saved.name, errorMessage: null });
        await loadFromHandleAndSync(saved.handle);
        emit({ pendingSync: false });
        return true;
      }

      await this.checkExternalChanges();
      emit({ pendingSync: false });
      return true;
    } catch {
      emit({ pendingSync: true });
      return false;
    }
  },

  /** Read-only check for the active file; does not merge or write any data. */
  async verifyLinkedFile(): Promise<boolean> {
    if (!activeHandle || state.status !== 'connected') return false;
    try {
      await activeHandle.getFile();
      return true;
    } catch {
      return false;
    }
  },

  async checkExternalChanges(): Promise<boolean> {
    if (!activeHandle) return false;
    if (state.status !== 'connected') return false;
    if (lastKnownModified === null) return false;
    try {
      const diskFile = await activeHandle.getFile();
      if (diskFile.lastModified > lastKnownModified) {
        emit({
          externalUpdateAvailable: true,
          externalModifiedAt: new Date(diskFile.lastModified).toISOString(),
        });
        return true;
      }
      if (state.externalUpdateAvailable) {
        emit({
          externalUpdateAvailable: false,
          externalModifiedAt: null,
        });
      }
      return false;
    } catch {
      return false;
    }
  },

  async linkExistingFile(): Promise<boolean> {
    if (!checkSupported()) {
      emit({
        status: 'error',
        errorMessage: 'Webbläsaren stöder inte File System Access API. Använd Chrome/Edge eller Importera .json.',
      });
      return false;
    }
    try {
      const picker = (
        window as unknown as {
          showOpenFilePicker: (opts: unknown) => Promise<FileSystemFileHandleLike[]>;
        }
      ).showOpenFilePicker;
      const [handle] = await picker({
        multiple: false,
        types: [
          {
            description: 'Fastighetssystem Databas (JSON)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      if (!handle) return false;
      emit({ status: 'syncing', fileName: handle.name, errorMessage: null });
      await loadFromHandleAndSync(handle);
      return true;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return false;
      emit({
        status: activeHandle ? 'needs-permission' : 'error',
        errorMessage: explainFilePickerError(err),
      });
      return false;
    }
  },

  async peekSavedHandle(): Promise<{ fileName: string } | null> {
    if (!checkSupported() || checkInIframe()) return null;
    const saved = await idbGetHandle();
    if (!saved?.handle) return null;
    return { fileName: saved.name || saved.handle.name };
  },

  async pickFileForLogin(): Promise<LoginPickedFile | null> {
    if (!checkSupported() || checkInIframe()) {
      throw new Error('FILE_PICKER_UNAVAILABLE');
    }
    try {
      const picker = (
        window as unknown as {
          showOpenFilePicker: (opts: unknown) => Promise<FileSystemFileHandleLike[]>;
        }
      ).showOpenFilePicker;
      const [handle] = await picker({
        multiple: false,
        types: [
          {
            description: 'Fastighetssystem Databas (JSON)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      if (!handle) return null;
      const file = await handle.getFile();
      if (file.size > 25 * 1024 * 1024) {
        throw new Error('Databasfilen är större än 25 MB.');
      }
      const rawText = await file.text();
      return {
        fileName: handle.name || file.name,
        rawText,
        lastModified: file.lastModified,
        handle,
      };
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return null;
      throw err;
    }
  },

  async readSavedHandleForLogin(): Promise<LoginPickedFile | null> {
    if (!checkSupported() || checkInIframe()) return null;
    const saved = await idbGetHandle();
    if (!saved?.handle) return null;
    const perm = saved.handle.requestPermission
      ? await saved.handle.requestPermission({ mode: 'readwrite' })
      : 'granted';
    if (perm !== 'granted') {
      throw new Error('Behörighet nekades. Klicka igen för att tillåta åtkomst till filen.');
    }
    const file = await saved.handle.getFile();
    if (file.size > 25 * 1024 * 1024) {
      throw new Error('Databasfilen är större än 25 MB.');
    }
    const rawText = await file.text();
    return {
      fileName: saved.name || saved.handle.name || file.name,
      rawText,
      lastModified: file.lastModified,
      handle: saved.handle,
    };
  },

  async stageLinkedHandle(
    handle: FileSystemFileHandleLike,
    bundle: BackupBundle,
    lastModified: number
  ): Promise<void> {
    activeHandle = handle;
    lastKnownModified = lastModified;
    lastSyncedBundle = cloneBundle(bundle);
    await idbSetBase(lastSyncedBundle);
    await this.saveLocalCache(bundle);
    await idbSetHandle({
      handle,
      name: handle.name,
      linkedAt: new Date().toISOString(),
    });
    emit({
      status: 'connected',
      fileName: handle.name,
      lastSyncedAt: new Date().toISOString(),
      lastKnownModified: lastModified,
      externalUpdateAvailable: false,
      externalModifiedAt: null,
      conflictInfo: null,
      pendingSync: false,
      errorMessage: null,
    });
  },

  async createNewSharedFile(): Promise<boolean> {
    if (!checkSupported()) {
      emit({
        status: 'error',
        errorMessage: 'Webbläsaren stöder inte File System Access API. Använd Chrome/Edge eller Ladda ner .json.',
      });
      return false;
    }
    if (!backupFetcher) return false;
    try {
      const picker = (
        window as unknown as {
          showSaveFilePicker: (opts: unknown) => Promise<FileSystemFileHandleLike>;
        }
      ).showSaveFilePicker;
      const handle = await picker({
        suggestedName: 'fastighet-databas.json',
        types: [
          {
            description: 'Fastighetssystem Databas (JSON)',
            accept: { 'application/json': ['.json'] },
          },
        ],
      });
      if (!handle) return false;
      emit({ status: 'syncing', fileName: handle.name, errorMessage: null });
      const bundle = await backupFetcher();
      const modifiedMs = await writeBundleToHandle(handle, bundle);
      await this.saveLocalCache(bundle);
      activeHandle = handle;
      lastKnownModified = modifiedMs;
      lastSyncedBundle = cloneBundle(bundle);
      await idbSetBase(lastSyncedBundle);
      await idbSetHandle({
        handle,
        name: handle.name,
        linkedAt: new Date().toISOString(),
      });
      emit({
        status: 'connected',
        fileName: handle.name,
        lastSyncedAt: new Date().toISOString(),
        lastKnownModified: modifiedMs,
        externalUpdateAvailable: false,
        externalModifiedAt: null,
        conflictInfo: null,
        pendingSync: false,
        errorMessage: null,
      });
      return true;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return false;
      emit({
        status: activeHandle ? 'needs-permission' : 'error',
        errorMessage: explainFilePickerError(err),
      });
      return false;
    }
  },

  async reconnectSavedFile(): Promise<boolean> {
    const saved = activeHandle
      ? { handle: activeHandle, name: state.fileName || activeHandle.name }
      : await idbGetHandle();
    if (!saved?.handle) {
      return this.linkExistingFile();
    }
    try {
      const perm = saved.handle.requestPermission
        ? await saved.handle.requestPermission({ mode: 'readwrite' })
        : 'granted';
      if (perm !== 'granted') {
        emit({
          status: 'needs-permission',
          fileName: saved.name,
          errorMessage: 'Behörighet nekades. Klicka igen för att tillåta skrivning.',
        });
        return false;
      }
      const hadPendingLocal = state.pendingSync;
      emit({ status: 'syncing', fileName: saved.name, errorMessage: null });
      await loadFromHandleAndSync(saved.handle, { mergePendingLocal: hadPendingLocal });
      return true;
    } catch (err) {
      emit({
        status: 'error',
        errorMessage: explainFilePickerError(err),
      });
      return false;
    }
  },

  async reloadFromFile(): Promise<boolean> {
    if (!activeHandle || !backupRestorer) return false;
    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
    }
    try {
      emit({ status: 'syncing', errorMessage: null });
      const file = await activeHandle.getFile();
      const raw = await file.text();
      if (!raw.trim()) {
        throw new Error('Databasfilen på disk är tom.');
      }
      const parsed = parseAnyDatabaseJson(raw);
      await backupRestorer(parsed.bundle);
      await this.saveLocalCache(parsed.bundle);
      lastKnownModified = file.lastModified;
      lastSyncedBundle = cloneBundle(parsed.bundle);
      await idbSetBase(lastSyncedBundle);
      emit({
        status: 'connected',
        lastSyncedAt: new Date().toISOString(),
        lastKnownModified: file.lastModified,
        externalUpdateAvailable: false,
        externalModifiedAt: null,
        conflictInfo: null,
        pendingSync: false,
        errorMessage: null,
      });
      return true;
    } catch (err) {
      emit({
        status: 'error',
        errorMessage: explainFilePickerError(err),
      });
      return false;
    }
  },

  async syncNow(options?: { force?: boolean; merge?: boolean }): Promise<boolean> {
    if (!activeHandle || !backupFetcher) return false;
    if (
      state.status !== 'connected' &&
      state.status !== 'syncing' &&
      state.status !== 'conflict' &&
      state.status !== 'error'
    ) {
      return false;
    }
    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
    }
    try {
      const diskFile = await activeHandle.getFile();
      const diskHasNewerChanges =
        lastKnownModified !== null && diskFile.lastModified > lastKnownModified;
      const shouldMergeWithDisk =
        !options?.force &&
        (diskHasNewerChanges ||
          (Boolean(options?.merge) && (state.status === 'conflict' || state.externalUpdateAvailable)));

      // Krockkontroll precis före skrivning
      if (shouldMergeWithDisk && !options?.merge) {
        emit({
          status: 'conflict',
          externalUpdateAvailable: true,
          externalModifiedAt: new Date(diskFile.lastModified).toISOString(),
          conflictInfo: {
            knownModified: lastKnownModified ?? diskFile.lastModified,
            diskModified: diskFile.lastModified,
            detectedAt: new Date().toISOString(),
          },
          pendingSync: true,
          errorMessage: null,
        });
        return false;
      }

      emit({ status: 'syncing', errorMessage: null });

      let bundleToWrite = await backupFetcher();

      if (shouldMergeWithDisk && options?.merge) {
        try {
          const diskRaw = await diskFile.text();
          if (diskRaw.trim()) {
            const parsedDisk = parseAnyDatabaseJson(diskRaw);
            const base = lastSyncedBundle || (await idbGetBase()) || parsedDisk.bundle;
            bundleToWrite = mergeBundles(base, bundleToWrite, parsedDisk.bundle);
            if (backupRestorer) {
              await backupRestorer(bundleToWrite);
            }
          }
        } catch (mergeErr) {
          emit({
            status: 'conflict',
            externalUpdateAvailable: true,
            externalModifiedAt: new Date(diskFile.lastModified).toISOString(),
            conflictInfo: {
              knownModified: lastKnownModified ?? diskFile.lastModified,
              diskModified: diskFile.lastModified,
              detectedAt: new Date().toISOString(),
            },
            pendingSync: true,
            errorMessage: `Kunde inte slå ihop automatiskt: ${explainFilePickerError(mergeErr)}`,
          });
          return false;
        }
      }

      const modifiedMs = await writeBundleToHandle(activeHandle, bundleToWrite);
      await this.saveLocalCache(bundleToWrite);
      lastKnownModified = modifiedMs;
      lastSyncedBundle = cloneBundle(bundleToWrite);
      await idbSetBase(lastSyncedBundle);
      emit({
        status: 'connected',
        lastSyncedAt: new Date().toISOString(),
        lastKnownModified: modifiedMs,
        externalUpdateAvailable: false,
        externalModifiedAt: null,
        conflictInfo: null,
        pendingSync: false,
        errorMessage: null,
      });
      return true;
    } catch (err) {
      try {
        const bundle = await backupFetcher();
        await this.saveLocalCache(bundle);
      } catch {
        // ignore cache fallback error
      }
      emit({
        status: 'error',
        pendingSync: true,
        errorMessage: explainFilePickerError(err),
      });
      return false;
    }
  },

  async overwriteWithLocalChanges(): Promise<boolean> {
    return this.syncNow({ force: true });
  },

  dismissConflict(): void {
    if (state.status === 'conflict') {
      emit({ status: 'connected', conflictInfo: null });
    }
  },

  scheduleAutoSave(): void {
    if (!activeHandle) {
      if (state.fileName || state.status === 'needs-permission' || state.status === 'error') {
        emit({ pendingSync: true });
      }
      if (backupFetcher) {
        void backupFetcher()
          .then((b) => this.saveLocalCache(b))
          .catch(() => {});
      }
      return;
    }
    if (state.status !== 'connected') {
      emit({ pendingSync: true });
      if (backupFetcher) {
        void backupFetcher()
          .then((b) => this.saveLocalCache(b))
          .catch(() => {});
      }
      return;
    }
    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
    }
    saveTimer = window.setTimeout(() => {
      saveTimer = null;
      void this.syncNow({ merge: true });
    }, 600);
  },

  async downloadStandaloneHtml(fileName = 'omni-fastighetssystem.html'): Promise<boolean> {
    try {
      const token = authTokenGetter ? authTokenGetter() : '';
      const res = await fetch('/api/standalone/html', {
        cache: 'no-store',
        credentials: 'same-origin',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!res.ok) {
        throw new Error(`Kunde inte hämta HTML-filen (HTTP ${res.status}).`);
      }
      const html = await res.text();
      if (!html.includes('__OMNI_STANDALONE__')) {
        throw new Error(
          'Webbläsaren returnerade en autentiseringssida istället för HTML-filen. Öppna appen i eget fönster och försök igen.'
        );
      }
      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
      emit({ errorMessage: null });
      return true;
    } catch (err) {
      emit({ errorMessage: explainFilePickerError(err) });
      return false;
    }
  },

  async downloadManualJson(suggestedName?: string): Promise<boolean> {
    try {
      let bundle: BackupBundle | null = null;
      if (backupFetcher) {
        try {
          bundle = await backupFetcher();
        } catch {
          bundle = null;
        }
      }
      if (!bundle && typeof window !== 'undefined' && !isStandaloneHtmlRuntime()) {
        const token = authTokenGetter ? authTokenGetter() : '';
        const res = await fetch('/api/standalone/json', {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (res.ok) {
          bundle = (await res.json()) as BackupBundle;
        }
      }
      if (!bundle) {
        throw new Error('Kunde inte hämta databasdata.');
      }
      const blob = new Blob([JSON.stringify(bundle, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        suggestedName || `fastighet-databas-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 15000);
      return true;
    } catch (err) {
      emit({ errorMessage: explainFilePickerError(err) });
      return false;
    }
  },

  async importManualJson(file: File): Promise<boolean> {
    if (!backupRestorer) return false;
    try {
      const raw = await file.text();
      const parsed = parseAnyDatabaseJson(raw);
      await backupRestorer(parsed.bundle);
      await this.saveLocalCache(parsed.bundle);
      emit({
        lastSyncedAt: new Date().toISOString(),
        errorMessage: null,
      });
      if (activeHandle && state.status === 'connected') {
        this.scheduleAutoSave();
      }
      return true;
    } catch (err) {
      emit({ errorMessage: explainFilePickerError(err) });
      return false;
    }
  },

  setPathNote(note: string): void {
    const clean = note.trim() || null;
    writeStoredPathNote(clean);
    emit({ pathNote: clean });
  },

  async unlinkFile(): Promise<void> {
    if (saveTimer !== null) {
      window.clearTimeout(saveTimer);
      saveTimer = null;
    }
    activeHandle = null;
    lastKnownModified = null;
    lastSyncedBundle = null;
    await idbClearHandle();
    await idbSetBase(null);
    emit({
      status: 'unlinked',
      fileName: null,
      lastSyncedAt: null,
      lastKnownModified: null,
      externalUpdateAvailable: false,
      externalModifiedAt: null,
      conflictInfo: null,
      pendingSync: false,
      errorMessage: null,
    });
  },
};
