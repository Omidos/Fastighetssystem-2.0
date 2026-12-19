import fs from 'fs';
import path from 'path';
import { BackupBundle } from '../src/types/index.ts';
import { mergeBundles } from '../src/utils/vaultMerge.ts';
import {
  checkExternalLocalSqliteUpdate,
  detachLocalSqlite,
  getSqliteDbInfo,
  isSqliteDetached,
  loadLocalSqlite,
  reattachLocalSqlite,
  saveLocalSqlite,
  sqliteDbFile,
  sqliteRoot,
  sqliteRuntimeDir,
} from './sqlite/localRuntime';

export function checkExternalLocalDbUpdate(): { updated: boolean; bundle?: BackupBundle; generation?: number } {
  const localSqlite = sqliteRoot();
  if (localSqlite) {
    return checkExternalLocalSqliteUpdate(localSqlite);
  }
  return { updated: false };
}

const SIBLING_DATA_DIR = path.resolve(process.cwd(), '..', 'data');
const DEFAULT_SHARED_DIR = path.resolve(process.cwd(), 'shared-data');
const DEFAULT_DB_FILENAME = 'fastighet-databas.json';
const MAX_DAILY_BACKUPS = 100;

let lastKnownDiskMtimeMs: number | null = null;
let lastKnownBaseBundle: BackupBundle | null = null;
let jsonDbDetached = false;

export function isLocalDbDetached(): boolean {
  return sqliteRoot() ? isSqliteDetached() : jsonDbDetached;
}

export function detachLocalDb(): void {
  if (sqliteRoot()) {
    detachLocalSqlite();
  } else {
    jsonDbDetached = true;
    lastKnownDiskMtimeMs = null;
    lastKnownBaseBundle = null;
  }
}

export function reattachLocalDb(): BackupBundle | null {
  const localSqlite = sqliteRoot();
  if (localSqlite) {
    return reattachLocalSqlite(localSqlite);
  }
  jsonDbDetached = false;
  return loadLocalDb();
}

export function getLocalDbDir(): string {
  const localSqlite = sqliteRoot();
  if (localSqlite) return sqliteRuntimeDir(localSqlite);
  const configured = (process.env.FASTIGHET_DATA_DIR || '').trim();
  if (configured) return path.resolve(configured);
  if (fs.existsSync(SIBLING_DATA_DIR)) return SIBLING_DATA_DIR;
  return DEFAULT_SHARED_DIR;
}

export function getLocalDbPath(): string {
  const localSqlite = sqliteRoot();
  if (localSqlite) return sqliteDbFile(localSqlite);
  const configuredFile = (process.env.FASTIGHET_DB_FILE || '').trim();
  const fileName = configuredFile || DEFAULT_DB_FILENAME;
  return path.join(getLocalDbDir(), fileName);
}

export interface LocalDbStatusResult {
  dbConnected: boolean;
  detached?: boolean;
  engine?: 'sqlite' | 'json';
  fileName?: string;
  fileExists?: boolean;
  backupCount?: number;
  latestBackup?: string | null;
  readOnly?: boolean;
  readOnlyReason?: string | null;
  lockHolder?: { host: string; pid: number; since: string; heartbeat: string } | null;
  lastSavedAt: string | null;
  filePath: string;
  directoryPath: string;
}

export function getLocalDbStatus(): LocalDbStatusResult {
  const localSqlite = sqliteRoot();
  if (localSqlite) {
    const info = getSqliteDbInfo(localSqlite);
    return {
      dbConnected: info.connected,
      detached: info.detached,
      engine: 'sqlite',
      fileName: info.fileName,
      fileExists: info.fileExists,
      backupCount: info.backupCount,
      latestBackup: info.latestBackup,
      readOnly: info.readOnly,
      readOnlyReason: info.readOnlyReason,
      lockHolder: info.lockHolder,
      lastSavedAt: info.lastSavedAt,
      filePath: info.fileName,
      directoryPath: 'data',
    };
  }
  const dir = getLocalDbDir();
  const filePath = getLocalDbPath();
  const fileName = path.basename(filePath);
  if (jsonDbDetached) {
    return {
      dbConnected: false,
      detached: true,
      engine: 'json',
      fileName,
      fileExists: fs.existsSync(filePath),
      lastSavedAt: null,
      filePath: fileName,
      directoryPath: path.basename(dir),
    };
  }
  try {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
    if (fs.existsSync(filePath)) {
      const stat = fs.statSync(filePath);
      return {
        dbConnected: stat.isFile(),
        detached: false,
        engine: 'json',
        fileName,
        fileExists: true,
        lastSavedAt: stat.mtime ? stat.mtime.toISOString() : null,
        filePath,
        directoryPath: dir,
      };
    }
    return {
      dbConnected: true,
      detached: false,
      engine: 'json',
      fileName,
      fileExists: false,
      lastSavedAt: null,
      filePath,
      directoryPath: dir,
    };
  } catch {
    return { dbConnected: false, detached: false, engine: 'json', fileName, fileExists: false, lastSavedAt: null, filePath, directoryPath: dir };
  }
}

export function loadLocalDb(): BackupBundle | null {
  const localSqlite = sqliteRoot();
  if (localSqlite) return loadLocalSqlite(localSqlite);
  if (jsonDbDetached) return null;
  const filePath = getLocalDbPath();
  if (!fs.existsSync(filePath)) return null;
  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw) as BackupBundle;
    if (!parsed || typeof parsed !== 'object' || !parsed.data) return null;
    try {
      lastKnownDiskMtimeMs = fs.statSync(filePath).mtimeMs;
      lastKnownBaseBundle = JSON.parse(raw) as BackupBundle;
    } catch {
      // ignore stat/clone error
    }
    return parsed;
  } catch (err) {
    console.error('[localDb] Kunde inte läsa lokal databasfil:', err);
    return null;
  }
}

// An explicit purge never merges with a newer copy or overwrites it after an error.
export function saveLocalDb(bundle: BackupBundle, purgeBackup = false, strict = purgeBackup): boolean {
  const localSqlite = sqliteRoot();
  if (localSqlite) {
    if (isSqliteDetached()) return false;
    try { return saveLocalSqlite(localSqlite, bundle, purgeBackup); }
    catch (error) {
      console.error('[sqlite] Ändringen kunde inte sparas.', error);
      return false;
    }
  }
  if (jsonDbDetached) return false;
  let wrote = false;
  try {
    const dir = getLocalDbDir();
    const backupsDir = path.join(dir, 'Backup');
    fs.mkdirSync(backupsDir, { recursive: true });

    const filePath = getLocalDbPath();
    let bundleToWrite = bundle;

    // Flerlagers konfliktskydd: kontrollera om filen ändrats externt sedan senaste inläsning/sparning
    let purgeBaseline: string | null = null;
    if (strict) {
      purgeBaseline = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : null;
      if (purgeBaseline === null ? Boolean(lastKnownBaseBundle) || purgeBackup :
          !lastKnownBaseBundle || JSON.stringify(JSON.parse(purgeBaseline)) !== JSON.stringify(lastKnownBaseBundle)) {
        return false;
      }
    }
    if (!strict && fs.existsSync(filePath) && lastKnownDiskMtimeMs !== null && lastKnownBaseBundle) {
      try {
        const currentStat = fs.statSync(filePath);
        if (currentStat.mtimeMs > lastKnownDiskMtimeMs + 50) {
          const diskRaw = fs.readFileSync(filePath, 'utf-8');
          const diskBundle = JSON.parse(diskRaw) as BackupBundle;
          if (diskBundle && diskBundle.data) {
            const conflictBackup = path.join(
              backupsDir,
              `fastighet-databas-pre-merge-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
            );
            fs.writeFileSync(conflictBackup, diskRaw, 'utf-8');
            bundleToWrite = mergeBundles(lastKnownBaseBundle, bundle, diskBundle);
            console.warn('[localDb] Extern ändring upptäckt — 3-vägs merge utförd utan dataförlust.');
          }
        }
      } catch (mergeErr) {
        console.error('[localDb] Konfliktkontroll misslyckades, sparar ändå:', mergeErr);
      }
    }

    const tmpPath = `${filePath}.tmp.${process.pid}`;
    const serialized = JSON.stringify(bundleToWrite, null, 2);

    if (purgeBackup && purgeBaseline !== null) {
      fs.writeFileSync(path.join(backupsDir, `fastighet-databas-fore-rensning-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}.json`),
        purgeBaseline, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
    }
    try {
      fs.writeFileSync(tmpPath, serialized, 'utf-8');
      if (strict && (purgeBaseline === null ? fs.existsSync(filePath) : fs.readFileSync(filePath, 'utf8') !== purgeBaseline)) {
        throw new Error('Databasfilen ändrades under sparandet.');
      }
      fs.renameSync(tmpPath, filePath);
    } catch (renameErr: unknown) {
      const code = (renameErr as NodeJS.ErrnoException)?.code;
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {
        // ignore cleanup error
      }
      if (!strict && (code === 'EBUSY' || code === 'EPERM' || code === 'EXDEV')) {
        fs.writeFileSync(filePath, serialized, 'utf-8');
      } else {
        throw renameErr;
      }
    }

    wrote = true;
    try {
      lastKnownDiskMtimeMs = fs.statSync(filePath).mtimeMs;
      lastKnownBaseBundle = JSON.parse(serialized) as BackupBundle;
    } catch {
      // ignore stat update error
    }

    // Daglig säkerhetskopia i delad mapp (skriv aldrig över samma dag, behåll 100 dagar)
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const dailyPath = path.join(backupsDir, `fastighet-databas-${today}.json`);
    if (!fs.existsSync(dailyPath)) {
      fs.writeFileSync(dailyPath, serialized, 'utf-8');
    }
    try {
      const cutoffDate = new Date(now.getTime() - MAX_DAILY_BACKUPS * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const files = fs
        .readdirSync(backupsDir)
        .filter((f) => /^fastighet-databas-\d{4}-\d{2}-\d{2}\.json$/.test(f))
        .sort();
      for (const f of files) {
        const datePart = f.slice('fastighet-databas-'.length, 'fastighet-databas-'.length + 10);
        if (datePart < cutoffDate) {
          fs.unlinkSync(path.join(backupsDir, f));
        }
      }
    } catch {
      // ignore backup pruning error
    }
  } catch (err) {
    console.error('[localDb] Kunde inte spara lokal databasfil:', err);
  }
  return wrote;
}
