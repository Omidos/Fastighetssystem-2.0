import { snapshotLocalSqlite } from './localRuntime.ts';
import { copyFileSync } from 'node:fs';
import { SyncReceipts } from './syncReceipts.ts';
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync, openSync, readSync, closeSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { Response } from 'express';
import { isObject, str, type Row } from './model.ts';
import { createBundleDb, loadBundleDb } from './bundleStore.ts';
import {
  isDeletableRecordTable,
  LocalRecordStore,
  RecordStoreError,
  resolveRecordTable,
  stripSecretFields,
} from './localRecordStore.ts';

export type SyncOperation = 'create' | 'patch' | 'delete';

export interface SyncEventFile {
  eventId: string;
  ts: string;
  by: string;
  clientId: string;
  op: SyncOperation;
  table: string;
  recordId: string;
  baseVersion: number;
  payload: Row;
}

export interface SyncConfig {
  syncDir: string;
  userName: string;
  clientId: string;
  enabled: boolean;
}

export interface SyncConflictEntry {
  id: string;
  eventId: string;
  ts: string;
  detectedAt: string;
  table: string;
  recordId: string;
  fields: string[];
  incomingBy: string;
  localBy: string;
  baseVersion: number;
  localVersion: number;
  summary: string;
  /** Värdena som stod lokalt när konflikten upptäcktes (bevarade för granskning). */
  localValues?: Record<string, unknown>;
  /** Värdena i den inkommande ändringen (bevarade för granskning). */
  incomingValues?: Record<string, unknown>;
}

export interface SyncRecentEvent {
  eventId: string;
  ts: string;
  by: string;
  clientId: string;
  isSelf: boolean;
  op: SyncOperation;
  table: string;
  recordId: string;
  fields: string[];
  conflict?: boolean;
}

export interface SyncTombstone {
  table: string;
  recordId: string;
  deletedAt: string;
  by: string;
  eventId: string;
}

export interface SyncPeerStatus {
  clientId: string;
  userName: string;
  lastSeenAt: string;
  lastSyncAt: string | null;
  activeProperties: number;
  archivedProperties: number;
  generation: number;
  lastBaseSnapshotId: string | null;
  pendingCount: number;
  outboxCount: number;
  conflictCount: number;
  isSelf?: boolean;
  inSyncWithLatestSnapshot?: boolean;
  matchesActiveCount?: boolean;
}

export interface SyncState {
  appliedIds: string[];
  conflicts: SyncConflictEntry[];
  recentEvents: SyncRecentEvent[];
  tombstones?: Record<string, SyncTombstone>;
  lastSyncAt: string | null;
  lastBaseSnapshotId?: string | null;
  lastBaseSnapshotAt?: string | null;
}

export interface BaseSnapshotMeta {
  snapshotId: string;
  exportedAt: string;
  by: string;
  clientId: string;
  generation: number;
  activeProperties: number;
  archivedProperties?: number;
  reason?: 'manual' | 'archive-purge';
  summary?: string;
  includedEventIds?: string[];
  sha256?: string;
  tombstones?: Record<string, SyncTombstone>;
}

interface OutboxEntry {
  fileName: string;
  event: SyncEventFile;
  queuedAt: string;
}

export interface SyncScanResult {
  appliedCount: number;
  skippedCount: number;
  flushedOutboxCount: number;
  conflictCount: number;
  authors: string[];
  tables: string[];
  events: SyncRecentEvent[];
  lastSyncAt: string | null;
  error?: string;
}

export interface SyncStatusResponse {
  config: SyncConfig;
  defaultTestSyncDir: string;
  active: boolean;
  syncDirReady: boolean;
  baseDbExists: boolean;
  pendingCount: number;
  appliedCount: number;
  outboxCount: number;
  conflictCount: number;
  conflicts: SyncConflictEntry[];
  recentEvents: SyncRecentEvent[];
  lastSyncAt: string | null;
  lastBaseSnapshotId?: string | null;
  lastBaseSnapshotAt?: string | null;
  latestBaseSnapshotId?: string | null;
  latestBaseSnapshotAt?: string | null;
  latestBaseSnapshotBy?: string | null;
  latestBaseSnapshotSummary?: string | null;
  activePropertiesCount?: number;
  archivedPropertiesCount?: number;
  peers?: SyncPeerStatus[];
  behindPeerCount?: number;
  lastError: string | null;
  dbPath: string;
  generation: number;
  sseClients: number;
}

export interface CompactResult {
  ok: boolean;
  snapshotId: string;
  baseDbPath: string;
  archiveDir: string;
  archivedCount: number;
  compactedAt: string;
}

const MAX_EVENT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_RECENT_EVENTS = 60;

const MAX_TOMBSTONES = 5_000;
const MAX_PRE_SNAPSHOT_BACKUPS = 3;
const PEER_HEARTBEAT_INTERVAL_MS = 5 * 60_000;
const PEER_ACTIVE_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
const WATCH_INTERVAL_MS = 15_000;
const SSE_PING_INTERVAL_MS = 20_000;

const FORBIDDEN_SYNC_SEGMENTS = new Set(['node_modules', '.git', 'dist', 'public']);

function toUtcCompact(iso: string): string {
  return iso.replace(/[-:]/g, '').replace(/\./g, '');
}

function toAsciiSlug(name: string): string {
  const normalized = str(name)
    .toLowerCase()
    .replaceAll('å', 'a')
    .replaceAll('ä', 'a')
    .replaceAll('ö', 'o')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return normalized || 'user';
}

function renameAtomicSync(src: string, dest: string): void {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      renameSync(src, dest);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException)?.code;
      lastErr = error;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') {
        throw error;
      }
      // Brief synchronous backoff for Windows file indexer / AV scan locks
      const until = Date.now() + 25 * (attempt + 1);
      while (Date.now() < until) {
        // spin wait
      }
    }
  }
  throw lastErr;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const resolved = resolve(filePath);
  const dir = dirname(resolved);
  mkdirSync(dir, { recursive: true });
  const baseName = basename(resolved);
  const tmpPath = join(dir, `.${baseName}.tmp.${process.pid}.${randomBytes(4).toString('hex')}`);
  const serialized = JSON.stringify(data);
  try {
    writeFileSync(tmpPath, serialized, { encoding: 'utf8', mode: 0o600 });
    renameAtomicSync(tmpPath, resolved);
  } catch (error) {
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    throw error;
  }
}

function ensureInside(baseDir: string, targetPath: string): string {
  const resolvedBase = resolve(baseDir);
  const resolvedTarget = resolve(targetPath);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + sep)) {
    throw new RecordStoreError(400, 'Otillåten filsökväg utanför synkmappen.', 'PATH_OUTSIDE_SYNC_DIR');
  }
  return resolvedTarget;
}

function isValidEventFile(raw: unknown): raw is SyncEventFile {
  if (!isObject(raw)) return false;
  if (typeof raw.eventId !== 'string' || !raw.eventId.trim()) return false;
  if (typeof raw.ts !== 'string' || !raw.ts.trim()) return false;
  if (typeof raw.by !== 'string' || !raw.by.trim()) return false;
  if (typeof raw.clientId !== 'string' || !raw.clientId.trim()) return false;
  if (raw.op !== 'create' && raw.op !== 'patch' && raw.op !== 'delete') return false;
  if (typeof raw.table !== 'string' || !resolveRecordTable(raw.table)) return false;
  if (typeof raw.recordId !== 'string' || !raw.recordId.trim()) return false;
  if (typeof raw.baseVersion !== 'number' || !Number.isFinite(raw.baseVersion) || raw.baseVersion < 0) {
    return false;
  }
  if (!isObject(raw.payload)) return false;
  return true;
}

export interface OneDriveSyncOptions {
  localStateDir: string;
  store: LocalRecordStore;
  defaultSyncDir?: string;
  localOnly?: boolean;
  defaultUserName?: string;
  watchIntervalMs?: number;
  onExternalApplied?: (result: SyncScanResult) => void;
}

export class OneDriveEventSyncManager {
  readonly localStateDir: string;
  readonly configPath: string;
  readonly statePath: string;
  readonly outboxPath: string;
  readonly defaultTestSyncDir: string;
  readonly store: LocalRecordStore;

  private config: SyncConfig;
  private readonly localOnly: boolean;
  private state: SyncState;
  private appliedIdSet: Set<string>;
  private outbox: OutboxEntry[];
  private lastError: string | null = null;
  private watchTimer: ReturnType<typeof setInterval> | null = null;
  private scanning = false;
  private readonly watchIntervalMs: number;
  private readonly onExternalApplied?: (result: SyncScanResult) => void;
  private readonly sseClients = new Set<{ res: Response; pingTimer: ReturnType<typeof setInterval> }>();
  private metaCache?: { key: string; value: Partial<BaseSnapshotMeta> };
  private readonly fileEventIdCache = new Map<string, string>();
  private readonly receipts: SyncReceipts;
  private lastPeerWriteAt = 0;

  constructor(options: OneDriveSyncOptions) {
    this.localStateDir = resolve(options.localStateDir);
    mkdirSync(this.localStateDir, { recursive: true });
    this.configPath = join(this.localStateDir, 'sync_config.json');
    this.statePath = join(this.localStateDir, 'sync_state.json');
    this.outboxPath = join(this.localStateDir, 'sync_outbox.json');
    this.defaultTestSyncDir = resolve(
      options.defaultSyncDir || join(this.localStateDir, 'onedrive-team-sync')
    );
    this.store = options.store;
    const envWatchMs = Number(process.env.FASTIGHET_SYNC_WATCH_MS || '');
    const defaultWatchMs =
      Number.isFinite(envWatchMs) && envWatchMs >= 100 && envWatchMs <= 60_000
        ? Math.floor(envWatchMs)
        : WATCH_INTERVAL_MS;
    this.watchIntervalMs = options.watchIntervalMs ?? defaultWatchMs;
    this.onExternalApplied = options.onExternalApplied;

    this.localOnly = options.localOnly === true;
    this.config = this.loadConfig(options.defaultUserName || 'Användare');
    if (this.localOnly) this.config = { ...this.config, syncDir: '', enabled: false };
    this.state = this.loadState();
    this.receipts = new SyncReceipts(join(this.localStateDir, 'sync-receipts.db'), this.state.appliedIds);
    this.appliedIdSet = this.receipts.ids;
    this.outbox = this.loadOutbox();
    for (const entry of [...this.state.recentEvents].reverse()) this.trackFields(entry);
  }

  private fieldKey(event: SyncEventFile | SyncRecentEvent, field: string) {
    return JSON.stringify([resolveRecordTable(event.table)?.table, event.recordId, field]);
  }

  private trackFields(event: SyncRecentEvent) {
    if (event.op !== 'patch') return;
    for (const field of event.fields) {
      const key = this.fieldKey(event, field);
      const clock = event.ts + '/' + event.eventId;
      this.receipts.track(key, clock);
    }
  }

  private loadConfig(defaultUserName: string): SyncConfig {
    const envSyncDir = (process.env.FASTIGHET_SYNC_DIR || '').trim();
    const fallbackClientId = `pc-${randomBytes(2).toString('hex')}`;
    if (existsSync(this.configPath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.configPath, 'utf8')) as Partial<SyncConfig>;
        return {
          syncDir: typeof parsed.syncDir === 'string' ? parsed.syncDir : envSyncDir,
          userName: typeof parsed.userName === 'string' && parsed.userName.trim()
            ? parsed.userName.trim()
            : defaultUserName,
          clientId: typeof parsed.clientId === 'string' && parsed.clientId.trim()
            ? parsed.clientId.trim()
            : fallbackClientId,
          enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : Boolean(parsed.syncDir),
        };
      } catch {
        // fall through to default config
      }
    }
    const initial: SyncConfig = {
      syncDir: envSyncDir,
      userName: defaultUserName,
      clientId: fallbackClientId,
      enabled: Boolean(envSyncDir),
    };
    writeJsonAtomic(this.configPath, initial);
    return initial;
  }

  private loadState(): SyncState {
    if (existsSync(this.statePath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.statePath, 'utf8')) as Partial<SyncState>;
        const tombstones: Record<string, SyncTombstone> = {};
        if (parsed.tombstones && isObject(parsed.tombstones)) {
          for (const [k, v] of Object.entries(parsed.tombstones)) {
            if (
              isObject(v) &&
              typeof v.table === 'string' &&
              typeof v.recordId === 'string' &&
              typeof v.deletedAt === 'string'
            ) {
              tombstones[k] = {
                table: v.table,
                recordId: v.recordId,
                deletedAt: v.deletedAt,
                by: typeof v.by === 'string' ? v.by : 'Admin',
                eventId: typeof v.eventId === 'string' ? v.eventId : '',
              };
            }
          }
        }
        return {
          appliedIds: Array.isArray(parsed.appliedIds)
            ? parsed.appliedIds.filter((x): x is string => typeof x === 'string')
            : [],
          conflicts: Array.isArray(parsed.conflicts) ? parsed.conflicts : [],
          recentEvents: Array.isArray(parsed.recentEvents) ? parsed.recentEvents : [],
          tombstones,
          lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : null,
          lastBaseSnapshotId: typeof parsed.lastBaseSnapshotId === 'string' ? parsed.lastBaseSnapshotId : null,
          lastBaseSnapshotAt: typeof parsed.lastBaseSnapshotAt === 'string' ? parsed.lastBaseSnapshotAt : null,
        };
      } catch {
        // fall through to clean state
      }
    }
    const initial: SyncState = {
      appliedIds: [],
      conflicts: [],
      recentEvents: [],
      tombstones: {},
      lastSyncAt: null,
      lastBaseSnapshotId: null,
      lastBaseSnapshotAt: null,
    };
    writeJsonAtomic(this.statePath, initial);
    return initial;
  }

  private loadOutbox(): OutboxEntry[] {
    if (!existsSync(this.outboxPath)) return [];
    try {
      const parsed = JSON.parse(readFileSync(this.outboxPath, 'utf8'));
      return Array.isArray(parsed) ? (parsed as OutboxEntry[]) : [];
    } catch {
      return [];
    }
  }

  private saveConfig(): void {
    writeJsonAtomic(this.configPath, this.config);
  }

  private saveState(): void {
    if (this.state.recentEvents.length > MAX_RECENT_EVENTS) {
      this.state.recentEvents = this.state.recentEvents.slice(0, MAX_RECENT_EVENTS);
    }
    if (this.state.tombstones) {
      const entries = Object.entries(this.state.tombstones);
      if (entries.length > MAX_TOMBSTONES) {
        entries.sort((a, b) => b[1].deletedAt.localeCompare(a[1].deletedAt));
        this.state.tombstones = Object.fromEntries(entries.slice(0, MAX_TOMBSTONES));
      }
    }
    this.receipts.flush();
    // The local index is authoritative, JSON only needs a small recent window.
    this.state.appliedIds = this.state.appliedIds.slice(-256);
    writeJsonAtomic(this.statePath, this.state);
  }

  private recordTombstone(table: string, recordId: string, deletedAt: string, by: string, eventId: string): void {
    const resolved = resolveRecordTable(table);
    const normTable = resolved?.table || table;
    const key = `${normTable}:${recordId}`;
    if (!this.state.tombstones) this.state.tombstones = {};
    const existing = this.state.tombstones[key];
    if (!existing || deletedAt >= existing.deletedAt) {
      this.state.tombstones[key] = { table: normTable, recordId, deletedAt, by, eventId };
    }
  }

  private getTombstone(table: string, recordId: string): SyncTombstone | null {
    const resolved = resolveRecordTable(table);
    const normTable = resolved?.table || table;
    return this.state.tombstones?.[`${normTable}:${recordId}`] || null;
  }

  private clearTombstone(table: string, recordId: string): void {
    const resolved = resolveRecordTable(table);
    const normTable = resolved?.table || table;
    if (this.state.tombstones) {
      delete this.state.tombstones[`${normTable}:${recordId}`];
    }
  }

  private saveOutbox(): void {
    writeJsonAtomic(this.outboxPath, this.outbox);
  }

  private markApplied(eventId: string): void {
    if (!this.appliedIdSet.has(eventId)) {
      this.receipts.add(eventId);
      this.state.appliedIds.push(eventId);
    }
  }

  private pushRecentEvent(entry: SyncRecentEvent): void {
    this.trackFields(entry);
    this.state.recentEvents = [
      entry,
      ...this.state.recentEvents.filter((e) => e.eventId !== entry.eventId),
    ].slice(0, MAX_RECENT_EVENTS);
  }

  validateSyncDirPath(rawPath: string): string {
    const trimmed = str(rawPath).trim();
    if (!trimmed) return '';
    if (trimmed.includes('\0')) {
      throw new RecordStoreError(400, 'Ogiltiga tecken i synkmappens sökväg.', 'INVALID_SYNC_DIR');
    }
    const resolved = resolve(trimmed);
    const parts = resolved.split(/[\\/]+/).filter(Boolean);
    if (parts.some((p) => FORBIDDEN_SYNC_SEGMENTS.has(p))) {
      throw new RecordStoreError(
        400,
        'Synkmappen får inte ligga i en intern programkatalog (dist, public, .git, node_modules).',
        'FORBIDDEN_SYNC_DIR'
      );
    }
    if (existsSync(resolved) && !statSync(resolved).isDirectory()) {
      throw new RecordStoreError(400, 'Vald synksökväg är en fil, inte en mapp.', 'SYNC_DIR_NOT_DIRECTORY');
    }
    return resolved;
  }

  getSyncSubdirs(syncDir = this.config.syncDir): {
    root: string;
    baseDir: string;
    eventsDir: string;
    archiveDir: string;
    peersDir: string;
    baseDbPath: string;
    baseMetaPath: string;
  } | null {
    if (this.localOnly) return null;
    const clean = str(syncDir).trim();
    if (!clean) return null;
    const root = resolve(clean);
    const baseDir = ensureInside(root, join(root, 'base'));
    const eventsDir = ensureInside(root, join(root, 'events'));
    const archiveDir = ensureInside(root, join(root, 'archive'));
    const peersDir = ensureInside(root, join(root, 'peers'));
    const baseDbPath = ensureInside(baseDir, join(baseDir, 'fastighet-base.db'));
    const baseMetaPath = ensureInside(baseDir, join(baseDir, 'snapshot-meta.json'));
    return { root, baseDir, eventsDir, archiveDir, peersDir, baseDbPath, baseMetaPath };
  }

  private snapshotHash(file: string) {
    const fd = openSync(file, 'r');
    try {
      const hash = createHash('sha256');
      const buffer = Buffer.allocUnsafe(256 * 1024);
      let bytes: number;
      while ((bytes = readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, bytes));
      return hash.digest('hex');
    } finally { closeSync(fd); }
  }

  private publishTeamBase(destination: string) {
    // Build a fresh team database without the users and importFiles collections.
    const { bundle } = this.store.readFullBundle();
    bundle.data.users = [];
    bundle.data.importFiles = [];
    bundle.counts = { ...bundle.counts, users: 0, importFiles: 0 };
    const tmp = join(dirname(destination), '.team-' + randomBytes(8).toString('hex') + '.tmp');
    try {
      if(process.env.FASTIGHET_TEAM_ARCHIVE){
        const local=join(this.localStateDir,basename(tmp));
        try {
          createBundleDb(local,bundle,false);
          copyFileSync(local,tmp);
          if(this.snapshotHash(local)!==this.snapshotHash(tmp)) throw Error('Grundkopia kunde inte verifieras.');
        } finally {
          for(const file of [local,local+'-journal']) if(existsSync(file)) unlinkSync(file);
        }
      } else createBundleDb(tmp, bundle, false);
      renameAtomicSync(tmp, destination);
    } finally {
      if (existsSync(tmp)) unlinkSync(tmp);
    }
  }

  async ensureSyncDirectoryStructure(syncDir = this.config.syncDir): Promise<boolean> {
    const dirs = this.getSyncSubdirs(syncDir);
    if (!dirs) return false;
    if(process.env.FASTIGHET_TEAM_DATA && (!existsSync(dirs.baseDbPath)||!existsSync(dirs.baseMetaPath)))
      throw Error('Teamets grunddata saknas. Kontrollera OneDrive innan ni fortsätter.');
    mkdirSync(dirs.baseDir, { recursive: true });
    mkdirSync(dirs.eventsDir, { recursive: true });
    mkdirSync(dirs.archiveDir, { recursive: true });
    mkdirSync(dirs.peersDir, { recursive: true });
    if (!process.env.FASTIGHET_TEAM_DATA && !existsSync(dirs.baseDbPath) && existsSync(this.store.dbPath)) {
      this.publishTeamBase(dirs.baseDbPath);
    }
    return true;
  }

  async start(): Promise<void> {
    if (this.config.enabled && this.config.syncDir) {
      try {
        await this.ensureSyncDirectoryStructure(this.config.syncDir);
        await this.scanOnce();
      } catch (error) {
        this.lastError = error instanceof Error ? error.message : String(error);
      }
    }
    if (!this.watchTimer) {
      this.watchTimer = setInterval(() => {
        if (!this.config.enabled || !this.config.syncDir) return;
        void this.scanOnce().catch((error) => {
          this.lastError = error instanceof Error ? error.message : String(error);
        });
      }, this.watchIntervalMs);
      this.watchTimer.unref();
    }
  }

  stop(): void {
    if (this.watchTimer) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
    for (const client of this.sseClients) {
      clearInterval(client.pingTimer);
      try {
        client.res.end();
      } catch {
        // ignore
      }
    }
    this.sseClients.clear();
  }

  getConfig(): SyncConfig {
    return { ...this.config };
  }

  async updateConfig(input: Partial<SyncConfig>): Promise<SyncStatusResponse> {
    if (this.localOnly) {
      if (input.enabled || input.syncDir) throw new RecordStoreError(403, 'Extern synk är avstängd i strikt lokalt SQLite-läge.', 'LOCAL_ONLY');
      return this.getStatus();
    }
    const nextSyncDir =
      input.syncDir !== undefined ? this.validateSyncDirPath(input.syncDir) : this.config.syncDir;
    const nextUserName =
      input.userName !== undefined && str(input.userName).trim()
        ? str(input.userName).trim().slice(0, 80)
        : this.config.userName;
    const nextEnabled =
      input.enabled !== undefined ? Boolean(input.enabled) : this.config.enabled;

    if (this.outbox.length && this.config.syncDir && nextSyncDir !== this.config.syncDir)
      throw new RecordStoreError(409, 'Skicka väntande ändringar innan du byter mapp.', 'PENDING_SYNC');
    if (nextEnabled && !nextSyncDir) {
      throw new RecordStoreError(
        400,
        'Ange en sökväg till den delade OneDrive-mappen innan synk aktiveras.',
        'MISSING_SYNC_DIR'
      );
    }

    if (nextSyncDir !== this.config.syncDir) { this.fileEventIdCache.clear(); this.lastPeerWriteAt = 0; }
    this.config = {
      ...this.config,
      syncDir: nextSyncDir,
      userName: nextUserName,
      enabled: nextEnabled,
    };
    this.saveConfig();
    this.lastError = null;

    if (this.config.syncDir && this.config.enabled) {
      await this.ensureSyncDirectoryStructure(this.config.syncDir);
      await this.scanOnce();
    }

    const status = this.getStatus();
    this.broadcastSse('status', status);
    return status;
  }

  /**
   * Build and atomically write an immutable event JSON file to <syncDir>/events/
   * (or queue locally in sync_outbox.json if offline/unreachable).
   */
  emitLocalEvent(input: {
    op: SyncOperation;
    table: string;
    recordId: string;
    baseVersion: number;
    payload: Row;
    by?: string;
    ts?: string;
  }): { event: SyncEventFile; fileName: string; writtenToSyncDir: boolean; queuedOffline: boolean } {
    const ts = input.ts || new Date().toISOString();
    const utcCompact = toUtcCompact(ts);
    const rand = randomBytes(3).toString('hex');
    const actor = str(input.by).trim() || this.config.userName || 'Användare';
    const userSlug = toAsciiSlug(actor);
    const eventId = `evt-${utcCompact}-${rand}`;
    const fileName = `${utcCompact}_${userSlug}_${rand}.json`;

    const event: SyncEventFile = {
      eventId,
      ts,
      by: actor,
      clientId: this.config.clientId,
      op: input.op,
      table: input.table,
      recordId: input.recordId,
      baseVersion: Math.max(0, Math.floor(input.baseVersion)),
      payload: stripSecretFields(input.payload),
    };

    if (['users', 'import_files'].includes(resolveRecordTable(event.table)?.table || '')) {
      return { event, fileName, writtenToSyncDir: false, queuedOffline: false };
    }
    // Always mark own event as applied so the watcher never replays it locally
    this.markApplied(event.eventId);
    if (event.op === 'delete') {
      this.recordTombstone(event.table, event.recordId, event.ts, event.by, event.eventId);
    } else if (event.op === 'create') {
      this.clearTombstone(event.table, event.recordId);
    }
    this.pushRecentEvent({
      eventId: event.eventId,
      ts: event.ts,
      by: event.by,
      clientId: event.clientId,
      isSelf: true,
      op: event.op,
      table: event.table,
      recordId: event.recordId,
      fields: Object.keys(event.payload),
    });
    this.saveState();

    if (!this.config.syncDir || this.localOnly) {
      return { event, fileName, writtenToSyncDir: false, queuedOffline: false };
    }

    const written = this.config.enabled && this.tryWriteEventFileToSyncDir(fileName, event);
    if (!written) {
      this.outbox.push({ fileName, event, queuedAt: new Date().toISOString() });
      this.saveOutbox();
      return { event, fileName, writtenToSyncDir: false, queuedOffline: true };
    }

    this.writePeerHeartbeatIfNeeded();
    return { event, fileName, writtenToSyncDir: true, queuedOffline: false };
  }

  private tryWriteEventFileToSyncDir(fileName: string, event: SyncEventFile): boolean {
    const dirs = this.getSyncSubdirs(this.config.syncDir);
    if (!dirs) return false;
    try {
      mkdirSync(dirs.eventsDir, { recursive: true });
      const targetPath = ensureInside(dirs.eventsDir, join(dirs.eventsDir, fileName));
      const tmpPath = ensureInside(
        dirs.eventsDir,
        join(dirs.eventsDir, `.${fileName}.tmp.${process.pid}.${randomBytes(3).toString('hex')}`)
      );
      writeFileSync(tmpPath, JSON.stringify(event), { encoding: 'utf8', mode: 0o600 });
      renameAtomicSync(tmpPath, targetPath);
      return true;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      return false;
    }
  }

  private flushOutbox(): number {
    if (this.outbox.length === 0 || !this.config.enabled || !this.config.syncDir) return 0;
    const remaining: OutboxEntry[] = [];
    let flushed = 0;
    for (const item of this.outbox) {
      if (this.tryWriteEventFileToSyncDir(item.fileName, item.event)) {
        flushed += 1;
      } else {
        remaining.push(item);
      }
    }
    if (flushed > 0) {
      this.outbox = remaining;
      this.saveOutbox();
    }
    return flushed;
  }

  /**
   * Scan <syncDir>/events/*.json in strict chronological filename order, apply any unseen events
   * idempotently to local SQLite, detect conflicts, and emit SSE updates for colleague changes.
   */
  async scanOnce(): Promise<SyncScanResult> {
    if (this.scanning) {
      return {
        appliedCount: 0,
        skippedCount: 0,
        flushedOutboxCount: 0,
        conflictCount: 0,
        authors: [],
        tables: [],
        events: [],
        lastSyncAt: this.state.lastSyncAt,
      };
    }

    const dirs = this.getSyncSubdirs(this.config.syncDir);
    if (!this.config.enabled || !dirs) {
      return {
        appliedCount: 0,
        skippedCount: 0,
        flushedOutboxCount: 0,
        conflictCount: 0,
        authors: [],
        tables: [],
        events: [],
        lastSyncAt: this.state.lastSyncAt,
      };
    }

    this.scanning = true;
    try {
      const previousSnapshot = this.state.lastBaseSnapshotId;
      const previousIds = this.appliedIdSet.size;
      const flushedOutboxCount = this.flushOutbox();
      if (!existsSync(dirs.eventsDir)) {
        mkdirSync(dirs.eventsDir, { recursive: true });
      }

      let appliedCount = 0;
      let skippedCount = 0;
      let conflictCount = 0;
      const authorSet = new Set<string>();
      const tableSet = new Set<string>();
      const appliedEvents: SyncRecentEvent[] = [];

      // 0. Check whether a colleague published a newer baseline snapshot (base/snapshot-meta.json + base/fastighet-base.db)
      if (existsSync(dirs.baseMetaPath) && existsSync(dirs.baseDbPath)) {
        const rawMeta = this.readLatestSnapshotMeta(dirs);
        if (!rawMeta?.snapshotId) throw new Error('Väntar på läsbar synkinformation.');
        if (
          typeof rawMeta.snapshotId === 'string' &&
          rawMeta.snapshotId.trim() &&
          rawMeta.snapshotId !== this.state.lastBaseSnapshotId
        ) {
          if (rawMeta.clientId === this.config.clientId) {
            this.state.lastBaseSnapshotId = rawMeta.snapshotId;
            this.state.lastBaseSnapshotAt = typeof rawMeta.exportedAt === 'string' ? rawMeta.exportedAt : null;
          } else {
            if (this.outbox.length) throw new Error('Lokala ändringar väntar på synk.');
            if (rawMeta.sha256 && this.snapshotHash(dirs.baseDbPath) !== rawMeta.sha256) {
              throw new Error('Väntar på matchande databas och metadata från OneDrive.');
            }
            // A new team profile was just seeded from this exact snapshot.
            if(process.env.FASTIGHET_TEAM_ARCHIVE && process.env.FASTIGHET_TEAM_WORK) {
              if(this.snapshotHash(join(process.env.FASTIGHET_TEAM_WORK,'fastighet.db'))!==rawMeta.sha256)
                snapshotLocalSqlite(process.env.FASTIGHET_TEAM_WORK,'fore-synk');
            } else await this.createLocalPreSnapshotBackup();
            const incoming = loadBundleDb(dirs.baseDbPath, true);
            const existingLocal = this.store.readFullBundle();
            const mergedBundle = {
              ...incoming.bundle,
              data: {
                ...incoming.bundle.data,
                // Always preserve local user accounts/passwords on this workstation
                users: existingLocal.bundle.data.users,
                importFiles: existingLocal.bundle.data.importFiles,
              },
            };
            const included = new Set(rawMeta.includedEventIds || []);
            const replay: SyncEventFile[] = [];
            for (const name of readdirSync(dirs.eventsDir).sort()) {
              if (!name.endsWith('.json') || name.startsWith('.')) continue;
              const file = join(dirs.eventsDir, name);
              const stat = lstatSync(file);
              if (!stat.isFile() || stat.size > MAX_EVENT_FILE_BYTES) continue;
              const evt = JSON.parse(readFileSync(file, 'utf8'));
              if (isValidEventFile(evt) && this.appliedIdSet.has(evt.eventId) && !included.has(evt.eventId)) replay.push(evt);
            }
            if (rawMeta.sha256 && this.snapshotHash(dirs.baseDbPath) !== rawMeta.sha256) throw new Error('Basen ändrades under hämtningen.');
            this.store.syncFromBundle(mergedBundle);
            if (Array.isArray(rawMeta.includedEventIds)) {
              for (const evtId of rawMeta.includedEventIds) {
                if (typeof evtId === 'string' && evtId.trim()) {
                  this.markApplied(evtId);
                }
              }
            }
            if (rawMeta.tombstones && isObject(rawMeta.tombstones)) {
              for (const tomb of Object.values(rawMeta.tombstones)) {
                if (
                  isObject(tomb) &&
                  typeof tomb.table === 'string' &&
                  typeof tomb.recordId === 'string' &&
                  typeof tomb.deletedAt === 'string'
                ) {
                  this.recordTombstone(
                    tomb.table,
                    tomb.recordId,
                    tomb.deletedAt,
                    typeof tomb.by === 'string' ? tomb.by : 'Admin',
                    typeof tomb.eventId === 'string' ? tomb.eventId : rawMeta.snapshotId
                  );
                }
              }
            }
            for (const evt of replay) {
              const outcome = this.applyExternalEvent(evt);
              if (outcome.conflict) {
                conflictCount++;
                this.state.conflicts = [outcome.conflict, ...this.state.conflicts].slice(0, 100);
              }
            }
            this.state.lastBaseSnapshotId = rawMeta.snapshotId;
            this.state.lastBaseSnapshotAt = typeof rawMeta.exportedAt === 'string' ? rawMeta.exportedAt : new Date().toISOString();
            const snapBy = str(rawMeta.by).trim() || 'Kollega';
            const snapTs = typeof rawMeta.exportedAt === 'string' ? rawMeta.exportedAt : new Date().toISOString();
            const snapLabel =
              typeof rawMeta.summary === 'string' && rawMeta.summary.trim()
                ? rawMeta.summary.trim()
                : rawMeta.reason === 'archive-purge'
                ? 'samordnad arkivrensning'
                : 'komplett nuläge';
            const snapEvent: SyncRecentEvent = {
              eventId: rawMeta.snapshotId,
              ts: snapTs,
              by: snapBy,
              clientId: str(rawMeta.clientId) || 'snapshot',
              isSelf: false,
              op: rawMeta.reason === 'archive-purge' ? 'delete' : 'patch',
              table: 'properties',
              recordId: 'bas-snapshot',
              fields: [snapLabel],
            };
            this.pushRecentEvent(snapEvent);
            appliedCount += 1;
            authorSet.add(snapBy);
            tableSet.add('properties');
            appliedEvents.push(snapEvent);
          }
        }
      }

      const files = readdirSync(dirs.eventsDir)
        .filter((name) => !name.startsWith('.') && name.toLowerCase().endsWith('.json'))
        .sort((a, b) => a.localeCompare(b));

      const present = new Set(files);
      for (const name of this.fileEventIdCache.keys()) {
        if (!present.has(name)) this.fileEventIdCache.delete(name);
      }
      for (const fileName of files) {
        // Published event files are immutable. Retry unreadable files on the next pass.
        const cached = this.fileEventIdCache.get(fileName);
        if (cached && this.appliedIdSet.has(cached)) { skippedCount++; continue; }
        const fullPath = ensureInside(dirs.eventsDir, join(dirs.eventsDir, fileName));
        let stat;
        try {
          stat = lstatSync(fullPath);
        } catch {
          continue;
        }
        if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_EVENT_FILE_BYTES) {
          continue;
        }

        let parsed: unknown;
        try {
          parsed = JSON.parse(readFileSync(fullPath, 'utf8'));
        } catch {
          // Ignore malformed or not-yet-readable files safely
          continue;
        }
        if (!isValidEventFile(parsed)) continue;

        this.fileEventIdCache.set(fileName, parsed.eventId);
        if (this.appliedIdSet.has(parsed.eventId)) {
          skippedCount += 1;
          continue;
        }

        const applyOutcome = this.applyExternalEvent(parsed);
        this.markApplied(parsed.eventId);

        const recentEntry: SyncRecentEvent = {
          eventId: parsed.eventId,
          ts: parsed.ts,
          by: parsed.by,
          clientId: parsed.clientId,
          isSelf: parsed.clientId === this.config.clientId,
          op: parsed.op,
          table: parsed.table,
          recordId: parsed.recordId,
          fields: Object.keys(parsed.payload || {}),
          conflict: Boolean(applyOutcome.conflict),
        };
        if (!applyOutcome.suppressed) {
          this.pushRecentEvent(recentEntry);
        }

        if (applyOutcome.conflict) {
          conflictCount += 1;
          this.state.conflicts = [applyOutcome.conflict, ...this.state.conflicts].slice(0, 100);
        }

        if (!applyOutcome.suppressed) {
          appliedCount += 1;
          authorSet.add(parsed.by);
          tableSet.add(parsed.table);
          appliedEvents.push(recentEntry);
        } else {
          skippedCount += 1;
        }
      }

      const nowIso = new Date().toISOString();
      this.state.lastSyncAt = nowIso;
      if (previousSnapshot !== this.state.lastBaseSnapshotId || previousIds !== this.appliedIdSet.size || flushedOutboxCount) {
        this.saveState();
      }
      if (!this.outbox.length) this.lastError = null;
      this.writePeerHeartbeatIfNeeded(previousSnapshot !== this.state.lastBaseSnapshotId || flushedOutboxCount > 0);

      const result: SyncScanResult = {
        appliedCount,
        skippedCount,
        flushedOutboxCount,
        conflictCount,
        authors: [...authorSet],
        tables: [...tableSet],
        events: appliedEvents,
        lastSyncAt: nowIso,
      };

      if (appliedCount > 0) {
        try {
          this.onExternalApplied?.(result);
        } catch (callbackErr) {
          console.error('[sync] onExternalApplied error:', callbackErr);
        }
        this.broadcastSse('sync', {
          count: result.appliedCount,
          authors: result.authors,
          tables: result.tables,
          conflictCount: result.conflictCount,
          events: result.events,
          lastSyncAt: result.lastSyncAt,
        });
      }

      return result;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      return {
        appliedCount: 0,
        skippedCount: 0,
        flushedOutboxCount: 0,
        conflictCount: 0,
        authors: [],
        tables: [],
        events: [],
        lastSyncAt: this.state.lastSyncAt,
        error: this.lastError,
      };
    } finally {
      this.scanning = false;
    }
  }

  private async createLocalPreSnapshotBackup(): Promise<void> {
    if (!existsSync(this.store.dbPath)) return;
    try {
      const backupsDir = join(this.localStateDir, 'backups');
      mkdirSync(backupsDir, { recursive: true });
      if (!lstatSync(backupsDir).isDirectory()) throw Error('Ogiltig backupmapp.');
      const stamp = new Date()
        .toISOString()
        .replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2}).*$/, '$1$2$3-$4$5$6');
      const target = join(backupsDir, `pre-sync-snapshot-${stamp}-${randomBytes(2).toString('hex')}.db`);
      await this.store.exportAtomicBackup(target);
      const existing = readdirSync(backupsDir)
        .filter((name) => /^pre-sync-snapshot-\d{8}-\d{6}-[a-f0-9]{4}\.db$/.test(name))
        .sort((a, b) => b.localeCompare(a));
      for (const old of existing.slice(MAX_PRE_SNAPSHOT_BACKUPS)) {
        try {
          const st = lstatSync(join(backupsDir, old));
          if (st.isFile() && st.nlink === 1) unlinkSync(join(backupsDir, old));
        } catch {
          // ignore prune error
        }
      }
    } catch (error) {
      throw new Error('Lokal säkerhetskopia misslyckades. Synk pausad.', { cause: error });
    }
  }

  private applyExternalEvent(
    event: SyncEventFile
  ): { conflict: SyncConflictEntry | null; suppressed?: boolean } {
    const resolved = resolveRecordTable(event.table);
    if (!resolved || ['users', 'import_files'].includes(resolved.table)) return { conflict: null, suppressed: true };

    if (event.op === 'create') {
      const tomb = this.getTombstone(resolved.table, event.recordId);
      if (tomb && event.ts <= tomb.deletedAt) {
        return { conflict: null, suppressed: true };
      }
      this.clearTombstone(resolved.table, event.recordId);
      this.store.createRecord(resolved.table, event.payload, event.by, {
        recordId: event.recordId,
        timestamp: event.ts,
        idempotent: true,
        skipFkValidation: true,
      });
      return { conflict: null };
    }

    if (event.op === 'delete') {
      this.recordTombstone(resolved.table, event.recordId, event.ts, event.by, event.eventId);
      if (isDeletableRecordTable(resolved.table)) {
        this.store.deleteRecord(resolved.table, event.recordId, event.by, {
          idempotent: true,
          timestamp: event.ts,
        });
      }
      return { conflict: null };
    }

    // op === 'patch'
    const existing = this.store.getRecord(resolved.table, event.recordId);
    if (!existing) {
      const tomb = this.getTombstone(resolved.table, event.recordId);
      if (tomb) {
        if (event.ts <= tomb.deletedAt) {
          // Suppress stale pre-purge patch so permanently purged records are never resurrected
          return { conflict: null, suppressed: true };
        }
        const fields = Object.keys(event.payload || {});
        const conflict: SyncConflictEntry = {
          id: `cnf-${randomBytes(4).toString('hex')}`,
          eventId: event.eventId,
          ts: event.ts,
          detectedAt: new Date().toISOString(),
          table: resolved.table,
          recordId: event.recordId,
          fields,
          incomingBy: event.by,
          localBy: tomb.by,
          baseVersion: event.baseVersion,
          localVersion: 0,
          summary: `${event.by} försökte ändra ${resolved.table}/${event.recordId} (${fields.join(', ') || 'fält'}), men posten rensades permanent av ${tomb.by}. Ändringen lades inte in automatiskt.`,
        };
        return { conflict };
      }
      // Record doesn't exist locally yet (e.g. out-of-order delivery) — materialize idempotently
      this.store.createRecord(resolved.table, event.payload, event.by, {
        recordId: event.recordId,
        timestamp: event.ts,
        idempotent: true,
        skipFkValidation: true,
      });
      return { conflict: null };
    }

    let conflict: SyncConflictEntry | null = null;
    const localVersion = existing.version;
    const localBy = existing.updatedBy || 'Okänd';

    // Samtidig ändring upptäcks oavsett om det är samma användare på två
    // datorer eller två olika användare: den lokala posten har ändrats sedan
    // den version den inkommande ändringen byggde på, och minst ett fält
    // får ett annat värde än det lokala. Båda värdena bevaras i
    // konfliktposten så att inget försvinner tyst vid "sista vinner".
    if (localVersion > event.baseVersion) {
      const localData = (existing.record || {}) as Record<string, unknown>;
      const differing = Object.keys(event.payload || {}).filter(
        (field) => JSON.stringify(localData[field]) !== JSON.stringify(event.payload[field])
      );
      if (differing.length > 0) {
        const cap = (value: unknown): unknown => {
          const text = typeof value === 'string' ? value : JSON.stringify(value);
          return text && text.length > 500 ? `${text.slice(0, 500)}…` : value;
        };
        const localValues: Record<string, unknown> = {};
        const incomingValues: Record<string, unknown> = {};
        for (const field of differing) {
          localValues[field] = cap(localData[field]);
          incomingValues[field] = cap(event.payload[field]);
        }
        conflict = {
          id: `cnf-${randomBytes(4).toString('hex')}`,
          eventId: event.eventId,
          ts: event.ts,
          detectedAt: new Date().toISOString(),
          table: resolved.table,
          recordId: event.recordId,
          fields: differing,
          incomingBy: event.by,
          localBy,
          baseVersion: event.baseVersion,
          localVersion,
          summary:
            `Samtidig ändring i ${resolved.table}/${event.recordId} (${differing.join(', ')}) — ` +
            `lokal version v${localVersion} (${localBy}) mot inkommande bas v${event.baseVersion} (${event.by}). ` +
            'Båda värdena är bevarade i konfliktlistan för granskning.',
          localValues,
          incomingValues,
        };
      }
    }

    const patch = { ...event.payload };
    for (const field of Object.keys(patch)) {
      const latest = this.receipts.fields.get(this.fieldKey(event, field));
      if (latest && latest > event.ts + '/' + event.eventId) delete patch[field];
    }
    if (!Object.keys(patch).length) return { conflict, suppressed: true };
    this.store.patchRecord(resolved.table, event.recordId, patch, event.by, {
      timestamp: event.ts,
      skipFkValidation: true,
    });

    return { conflict };
  }

  /**
   * Create a fresh atomic base/fastighet-base.db snapshot via SQLite backup()
   * and move all already-applied events/*.json into archive/<YYYYMMDD-HHMMSS>/.
   */
  async compactSnapshot(options?: {
    reason?: 'manual' | 'archive-purge';
    summary?: string;
    skipPreScan?: boolean;
  }): Promise<CompactResult> {
    if (!this.config.enabled) throw new RecordStoreError(409, 'Koppla upp innan du publicerar.', 'NOT_CONNECTED');
    const dirs = this.getSyncSubdirs(this.config.syncDir);
    if (!dirs) {
      throw new RecordStoreError(400, 'Ingen synkmapp är konfigurerad.', 'MISSING_SYNC_DIR');
    }
    await this.ensureSyncDirectoryStructure(this.config.syncDir);

    // Ensure all pending events are ingested before taking the compacted base snapshot
    if (this.config.enabled && !options?.skipPreScan) {
      const scan = await this.scanOnce();
      if (scan.error) throw new Error(scan.error);
    }
    if (this.scanning || this.outbox.length) throw new Error("Synk pågår eller väntar på OneDrive.");

    this.publishTeamBase(dirs.baseDbPath);
    const digest = this.snapshotHash(dirs.baseDbPath);

    const stamp = new Date()
      .toISOString()
      .replace(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2}).*$/, '$1$2$3-$4$5$6');
    const archiveBatchDir = ensureInside(dirs.archiveDir, join(dirs.archiveDir, stamp));
    mkdirSync(archiveBatchDir, { recursive: true });

    const compactedAt = new Date().toISOString();
    const { active: activeProperties, archived: archivedProperties } = this.store.propertyCounts();
    const snapshotMeta: BaseSnapshotMeta = {
      snapshotId: `snap-${toUtcCompact(compactedAt)}-${randomBytes(3).toString('hex')}`,
      exportedAt: compactedAt,
      by: this.config.userName || 'Admin',
      clientId: this.config.clientId,
      generation: this.store.getGeneration(),
      activeProperties,
      archivedProperties,
      reason: options?.reason || 'manual',
      summary: options?.summary || (options?.reason === 'archive-purge' ? 'Samordnad arkivrensning' : 'Publicerat nuläge'),
      sha256: digest,
      includedEventIds: [...this.appliedIdSet],
      tombstones: this.state.tombstones || {},
    };
    writeJsonAtomic(dirs.baseMetaPath, snapshotMeta);
    // Never archive the event files before the matching metadata has been written.
    let archivedCount = 0;
    const files = readdirSync(dirs.eventsDir)
      .filter((name) => !name.startsWith('.') && name.toLowerCase().endsWith('.json'))
      .sort((a, b) => a.localeCompare(b));

    for (const fileName of files) {
      const srcPath = ensureInside(dirs.eventsDir, join(dirs.eventsDir, fileName));
      try {
        const parsed = JSON.parse(readFileSync(srcPath, 'utf8'));
        if (!isValidEventFile(parsed)) continue;
        if (!this.appliedIdSet.has(parsed.eventId)) continue;
        const destPath = ensureInside(archiveBatchDir, join(archiveBatchDir, fileName));
        renameAtomicSync(srcPath, destPath);
        archivedCount += 1;
      } catch {
        // Leave unread/unreadable files untouched
      }
    }


    this.metaCache = undefined;
    this.state.lastBaseSnapshotId = snapshotMeta.snapshotId;
    this.state.lastBaseSnapshotAt = compactedAt;
    this.saveState();
    this.writePeerHeartbeatIfNeeded(true);

    this.broadcastSse('status', this.getStatus());
    return {
      ok: true,
      snapshotId: snapshotMeta.snapshotId,
      baseDbPath: dirs.baseDbPath,
      archiveDir: archiveBatchDir,
      archivedCount,
      compactedAt,
    };
  }

  clearConflicts(conflictId?: string): SyncStatusResponse {
    if (conflictId) {
      this.state.conflicts = this.state.conflicts.filter((c) => c.id !== conflictId);
    } else {
      this.state.conflicts = [];
    }
    this.saveState();
    const status = this.getStatus();
    this.broadcastSse('status', status);
    return status;
  }

  /**
   * Drop a real immutable colleague JSON event file atomically into <syncDir>/events/.
   * The background watcher will pick it up on its next pass, apply it to SQLite, and broadcast SSE.
   */
  async simulateColleagueEvent(options?: {
    colleagueName?: string;
    table?: string;
    recordId?: string;
    payload?: Row;
    forceConflict?: boolean;
  }): Promise<{ fileName: string; filePath: string; event: SyncEventFile }> {
    if (!this.config.enabled || !this.config.syncDir) {
      throw new RecordStoreError(
        400,
        'Aktivera OneDrive Team-Synk och ange en synkmapp innan du simulerar en kollega.',
        'SYNC_NOT_ENABLED'
      );
    }
    await this.ensureSyncDirectoryStructure(this.config.syncDir);
    const dirs = this.getSyncSubdirs(this.config.syncDir)!;

    const colleagueName = str(options?.colleagueName).trim() || 'Kollega';
    let targetTable = options?.table ? resolveRecordTable(options.table)?.table || 'passage_inventory' : 'passage_inventory';
    let targetRecordId = str(options?.recordId).trim();
    let baseVersion = 1;
    let op: SyncOperation = 'patch';
    let payload: Row = options?.payload ? stripSecretFields(options.payload) : {};

    if (!targetRecordId) {
      const passageRows = this.store.listRecords('passage_inventory', 1);
      if (passageRows.length > 0) {
        targetTable = 'passage_inventory';
        targetRecordId = passageRows[0].recordId;
        baseVersion = options?.forceConflict
          ? Math.max(0, passageRows[0].version - 1)
          : passageRows[0].version;
        if (Object.keys(payload).length === 0) {
          payload = {
            status: 'OK',
            notes: `Kontrollerad via OneDrive-synk (${new Date().toISOString().slice(11, 19)} UTC)`,
          };
        }
      } else {
        const propRows = this.store.listRecords('properties', 1);
        if (propRows.length > 0) {
          targetTable = 'properties';
          targetRecordId = propRows[0].recordId;
          baseVersion = options?.forceConflict
            ? Math.max(0, propRows[0].version - 1)
            : propRows[0].version;
          if (Object.keys(payload).length === 0) {
            payload = {
              notes: `Uppdaterad av ${colleagueName} (${new Date().toISOString().slice(11, 19)} UTC)`,
            };
          }
        } else {
          op = 'create';
          targetTable = 'passage_inventory';
          targetRecordId = `pas-sim-${randomBytes(3).toString('hex')}`;
          baseVersion = 0;
          if (Object.keys(payload).length === 0) {
            payload = {
              id: targetRecordId,
              propertyName: 'Testlokal (Simulerad)',
              systemType: 'RCO',
              status: 'OK',
              notes: `Skapad av ${colleagueName} via OneDrive-synk`,
            };
          }
        }
      }
    } else {
      const existing = this.store.getRecord(targetTable, targetRecordId);
      if (existing) {
        baseVersion = options?.forceConflict ? Math.max(0, existing.version - 1) : existing.version;
      } else {
        op = 'create';
        baseVersion = 0;
      }
      if (Object.keys(payload).length === 0) {
        payload = { status: 'OK' };
      }
    }

    const ts = new Date().toISOString();
    const utcCompact = toUtcCompact(ts);
    const rand = randomBytes(3).toString('hex');
    const fileName = `${utcCompact}_${toAsciiSlug(colleagueName)}_${rand}.json`;
    const event: SyncEventFile = {
      eventId: `evt-${utcCompact}-${rand}`,
      ts,
      by: colleagueName,
      clientId: `pc-sim-${randomBytes(2).toString('hex')}`,
      op,
      table: targetTable,
      recordId: targetRecordId,
      baseVersion,
      payload,
    };

    const targetPath = ensureInside(dirs.eventsDir, join(dirs.eventsDir, fileName));
    const tmpPath = ensureInside(
      dirs.eventsDir,
      join(dirs.eventsDir, `.${fileName}.tmp.${process.pid}.${randomBytes(3).toString('hex')}`)
    );
    writeFileSync(tmpPath, JSON.stringify(event), { encoding: 'utf8', mode: 0o600 });
    renameAtomicSync(tmpPath, targetPath);

    return { fileName, filePath: targetPath, event };
  }

  private getPropertyCounts(): { active: number; archived: number } {
    try {
      if (!existsSync(this.store.dbPath)) return { active: 0, archived: 0 };
      return this.store.propertyCounts();
    } catch {
      return { active: 0, archived: 0 };
    }
  }

  private writePeerHeartbeatIfNeeded(force = false): void {
    const dirs = this.getSyncSubdirs(this.config.syncDir);
    if (!this.config.enabled || !dirs) return;
    try {
      if (!force && Date.now() - this.lastPeerWriteAt < PEER_HEARTBEAT_INTERVAL_MS) return;
      const counts = this.getPropertyCounts();
      const generation = existsSync(this.store.dbPath) ? this.store.getGeneration() : 0;
      const now = Date.now();
      mkdirSync(dirs.peersDir, { recursive: true });
      const safeId = toAsciiSlug(this.config.clientId) || 'client';
      const peerPath = ensureInside(dirs.peersDir, join(dirs.peersDir, `${safeId}.json`));
      const payload: SyncPeerStatus = {
        clientId: this.config.clientId,
        userName: this.config.userName || 'Användare',
        lastSeenAt: new Date(now).toISOString(),
        lastSyncAt: this.state.lastSyncAt,
        activeProperties: counts.active,
        archivedProperties: counts.archived,
        generation,
        lastBaseSnapshotId: this.state.lastBaseSnapshotId ?? null,
        pendingCount: 0,
        outboxCount: this.outbox.length,
        conflictCount: this.state.conflicts.length,
      };
      writeJsonAtomic(peerPath, payload);
      this.lastPeerWriteAt = now;
    } catch {
      // Non-fatal: never block sync if peer heartbeat file is temporarily locked by OneDrive
    }
  }

  private readLatestSnapshotMeta(
    dirs: NonNullable<ReturnType<OneDriveEventSyncManager['getSyncSubdirs']>>
  ): Partial<BaseSnapshotMeta> | null {
    try {
      if (!existsSync(dirs.baseMetaPath)) return null;
      const stat = lstatSync(dirs.baseMetaPath, { bigint: true });
      if (!stat.isFile()) return null;
      const key = [dirs.baseMetaPath, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('|');
      if (this.metaCache?.key === key) return this.metaCache.value;
      const parsed = JSON.parse(readFileSync(dirs.baseMetaPath, 'utf8'));
      if (!isObject(parsed)) return null;
      this.metaCache = { key, value: parsed as Partial<BaseSnapshotMeta> };
      return this.metaCache.value;
    } catch {
      return null;
    }
  }

  private readPeers(
    dirs: NonNullable<ReturnType<OneDriveEventSyncManager['getSyncSubdirs']>>,
    latestBaseSnapshotId: string | null,
    ownActiveProperties: number | undefined
  ): { peers: SyncPeerStatus[]; behindPeerCount: number } {
    if (!existsSync(dirs.peersDir)) return { peers: [], behindPeerCount: 0 };
    const peers: SyncPeerStatus[] = [];
    const now = Date.now();
    try {
      const files = readdirSync(dirs.peersDir).filter(
        (name) => !name.startsWith('.') && name.toLowerCase().endsWith('.json')
      );
      for (const fileName of files) {
        const fullPath = ensureInside(dirs.peersDir, join(dirs.peersDir, fileName));
        try {
          const st = lstatSync(fullPath);
          if (!st.isFile() || st.isSymbolicLink() || st.size > 64 * 1024) continue;
          const raw = JSON.parse(readFileSync(fullPath, 'utf8'));
          if (!isObject(raw) || typeof raw.clientId !== 'string' || typeof raw.userName !== 'string') continue;
          const isSelf = raw.clientId === this.config.clientId;
          const peerSnap = typeof raw.lastBaseSnapshotId === 'string' ? raw.lastBaseSnapshotId : null;
          const peerActive = typeof raw.activeProperties === 'number' ? raw.activeProperties : 0;
          const peerArchived = typeof raw.archivedProperties === 'number' ? raw.archivedProperties : 0;
          const inSyncWithLatestSnapshot = !latestBaseSnapshotId || peerSnap === latestBaseSnapshotId;
          const matchesActiveCount =
            typeof ownActiveProperties !== 'number' ? true : peerActive === ownActiveProperties;
          peers.push({
            clientId: raw.clientId,
            userName: raw.userName,
            lastSeenAt: typeof raw.lastSeenAt === 'string' ? raw.lastSeenAt : '',
            lastSyncAt: typeof raw.lastSyncAt === 'string' ? raw.lastSyncAt : null,
            activeProperties: peerActive,
            archivedProperties: peerArchived,
            generation: typeof raw.generation === 'number' ? raw.generation : 0,
            lastBaseSnapshotId: peerSnap,
            pendingCount: typeof raw.pendingCount === 'number' ? raw.pendingCount : 0,
            outboxCount: typeof raw.outboxCount === 'number' ? raw.outboxCount : 0,
            conflictCount: typeof raw.conflictCount === 'number' ? raw.conflictCount : 0,
            isSelf,
            inSyncWithLatestSnapshot,
            matchesActiveCount,
          });
        } catch {
          // Ignore transiently locked/corrupt peer file
        }
      }
    } catch {
      return { peers: [], behindPeerCount: 0 };
    }

    peers.sort((a, b) => {
      if (a.isSelf && !b.isSelf) return -1;
      if (!a.isSelf && b.isSelf) return 1;
      return (b.lastSeenAt || '').localeCompare(a.lastSeenAt || '');
    });

    const behindPeerCount = peers.filter((p) => {
      if (p.isSelf) return false;
      const seenMs = p.lastSeenAt ? Date.parse(p.lastSeenAt) : NaN;
      const recentlyActive = Number.isNaN(seenMs) || now - seenMs <= PEER_ACTIVE_WINDOW_MS;
      if (!recentlyActive) return false;
      return !p.inSyncWithLatestSnapshot || !p.matchesActiveCount || p.outboxCount > 0;
    }).length;

    return { peers, behindPeerCount };
  }

  getStatus(): SyncStatusResponse {
    const dirs = this.getSyncSubdirs(this.config.syncDir);
    let syncDirReady = false;
    let baseDbExists = false;
    let pendingCount = 0;
    let latestMeta: Partial<BaseSnapshotMeta> | null = null;

    if (dirs) {
      try {
        syncDirReady = existsSync(dirs.eventsDir) && existsSync(dirs.baseDir) && existsSync(dirs.archiveDir);
        baseDbExists = existsSync(dirs.baseDbPath);
        latestMeta = this.readLatestSnapshotMeta(dirs);
        if (existsSync(dirs.eventsDir)) {
          const files = readdirSync(dirs.eventsDir).filter(
            (name) => !name.startsWith('.') && name.toLowerCase().endsWith('.json')
          );
          const present = new Set(files);
          for (const cachedName of this.fileEventIdCache.keys()) {
            if (!present.has(cachedName)) this.fileEventIdCache.delete(cachedName);
          }
          for (const fileName of files) {
            let cachedEventId = this.fileEventIdCache.get(fileName);
            if (!cachedEventId) {
              const fullPath = ensureInside(dirs.eventsDir, join(dirs.eventsDir, fileName));
              try {
                const info = lstatSync(fullPath);
                if (!info.isFile() || info.size > MAX_EVENT_FILE_BYTES) continue;
                const parsed = JSON.parse(readFileSync(fullPath, 'utf8'));
                if (isValidEventFile(parsed)) {
                  cachedEventId = parsed.eventId;
                  this.fileEventIdCache.set(fileName, cachedEventId);
                }
              } catch {
                // ignore unreadable file when counting
              }
            }
            if (cachedEventId && !this.appliedIdSet.has(cachedEventId)) {
              pendingCount += 1;
            }
          }
        }
      } catch {
        syncDirReady = false;
      }
    }

    let activePropertiesCount: number | undefined;
    let archivedPropertiesCount: number | undefined;
    try {
      if (existsSync(this.store.dbPath)) {
        const counts = this.getPropertyCounts();
        activePropertiesCount = counts.active;
        archivedPropertiesCount = counts.archived;
      }
    } catch {
      activePropertiesCount = undefined;
      archivedPropertiesCount = undefined;
    }

    const latestBaseSnapshotId =
      typeof latestMeta?.snapshotId === 'string' ? latestMeta.snapshotId : null;
    const latestBaseSnapshotAt =
      typeof latestMeta?.exportedAt === 'string' ? latestMeta.exportedAt : null;
    const latestBaseSnapshotBy =
      typeof latestMeta?.by === 'string' ? latestMeta.by : null;
    const latestBaseSnapshotSummary =
      typeof latestMeta?.summary === 'string' ? latestMeta.summary : null;

    const peerInfo =
      dirs && syncDirReady
        ? this.readPeers(dirs, latestBaseSnapshotId, activePropertiesCount)
        : { peers: [], behindPeerCount: 0 };

    return {
      config: { ...this.config },
      defaultTestSyncDir: this.defaultTestSyncDir,
      active: Boolean(this.config.enabled && this.config.syncDir && syncDirReady),
      syncDirReady,
      baseDbExists,
      pendingCount,
      appliedCount: this.appliedIdSet.size,
      outboxCount: this.outbox.length,
      conflictCount: this.state.conflicts.length,
      conflicts: this.state.conflicts,
      recentEvents: this.state.recentEvents,
      lastSyncAt: this.state.lastSyncAt,
      lastBaseSnapshotId: this.state.lastBaseSnapshotId ?? null,
      lastBaseSnapshotAt: this.state.lastBaseSnapshotAt ?? null,
      latestBaseSnapshotId,
      latestBaseSnapshotAt,
      latestBaseSnapshotBy,
      latestBaseSnapshotSummary,
      activePropertiesCount,
      archivedPropertiesCount,
      peers: peerInfo.peers,
      behindPeerCount: peerInfo.behindPeerCount,
      lastError: this.lastError,
      dbPath: this.store.dbPath,
      generation: this.store.getGeneration(),
      sseClients: this.sseClients.size,
    };
  }

  attachSseClient(res: Response): () => void {
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    res.write(`: connected\n\n`);
    res.write(`event: status\ndata: ${JSON.stringify(this.getStatus())}\n\n`);

    const pingTimer = setInterval(() => {
      try {
        res.write(`: ping ${new Date().toISOString()}\n\n`);
      } catch {
        cleanup();
      }
    }, SSE_PING_INTERVAL_MS);
    pingTimer.unref();

    const client = { res, pingTimer };
    this.sseClients.add(client);

    const cleanup = () => {
      clearInterval(pingTimer);
      this.sseClients.delete(client);
    };

    return cleanup;
  }

  broadcastSse(eventName: string, data: unknown): void {
    if (this.sseClients.size === 0) return;
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of [...this.sseClients]) {
      try {
        client.res.write(payload);
      } catch {
        clearInterval(client.pingTimer);
        this.sseClients.delete(client);
      }
    }
  }
}
