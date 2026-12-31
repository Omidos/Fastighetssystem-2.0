import {randomUUID,createHash} from 'node:crypto';
import {writeFileSync,constants,copyFileSync,readFileSync,renameSync,rmSync,existsSync, lstatSync, mkdirSync, readdirSync, realpathSync, statSync, unlinkSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, dirname, sep } from 'node:path';
import type { BackupBundle } from '../../src/types/index';
import { commitBundleDb, createBundleDb, isRestorableBundleDb, loadBundleDb, SqliteWriteConflict, withBundleDb } from './bundleStore';
import { createLocalSnapshot } from './localBackup';
import {
  acquireEditLease,
  acquireSessionLock,
  getSessionLockStatus,
  releaseEditLease,
  releaseSessionLock,
  withLocalWriteLock,
  type SessionLockStatus,
} from './localWriteLock';

export { acquireEditLease, releaseEditLease };

export const DEFAULT_MAX_SQLITE_BACKUPS = 30;

// Validate existing ancestors as well, so a redirected models/ or backup/ cannot bypass the check.
export function localPath(input: string): string {
  const full = resolve(input);
  let ancestor = full;
  while (!existsSync(ancestor) && dirname(ancestor) !== ancestor) ancestor = dirname(ancestor);
  const actual = resolve(realpathSync(ancestor), relative(ancestor, full));
  const roots = ['OneDrive', 'OneDriveCommercial', 'OneDriveConsumer', 'FASTIGHET_ONEDRIVE_ROOT', 'FASTIGHET_SYNC_DIR'];
  if (actual.startsWith('\\\\') || actual.split(sep).some(part => /^onedrive(?:$| - )/i.test(part)) ||
      roots.some(key => {
        const base = process.env[key]?.trim();
        if (!base) return false;
        const rel = relative(resolve(base), actual);
        return rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
      })) throw new Error('Arbetsfiler måste ligga lokalt. Använd teamstarten för OneDrive. Ingen databas har flyttats.');
  return full;
}

let baseline: { generation: number; fileIdentity: string; mtimeMs: number; size: number } | null = null;
let detached = false;
const now = () => new Date().toISOString().replaceAll(':', '-').replaceAll('.', '-');

export function isSqliteDetached(): boolean {
  return detached;
}

export function detachLocalSqlite(): void {
  detached = true;
  baseline = null;
}

export function sqliteRoot() {
  const configured = process.env.FASTIGHET_SQLITE_ROOT?.trim();
  if (!configured) return null;
  if (!isAbsolute(configured)) throw new Error('Fastighetssystem SQLite behöver en absolut sökväg till startmappen.');
  const root = realpathSync(configured);
  if (!statSync(root).isDirectory()) throw new Error('Startmappen för Fastighetssystem är inte en katalog.');
  const host = process.env.HOST?.trim();
  if (host !== '127.0.0.1' && host !== '::1') throw new Error('Fastighetssystem SQLite får bara lyssna på lokal loopback-adress.');
  localPath(join(root, 'data'));
  localPath(join(root, 'backup'));
  localPath(sqliteDbFile(root));
  return localPath(root);
}

export function initLocalSqliteSession(root: string): SessionLockStatus {
  return acquireSessionLock(root);
}

export function shutdownLocalSqliteSession(root: string): void {
  releaseSessionLock(root);
}

function subdirectory(root: string, name: 'data' | 'backup') {
  const target = join(root, name);
  try { mkdirSync(target, { mode: 0o700 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  const stat = lstatSync(target);
  const resolved = realpathSync(target);
  const samePath = process.platform === 'win32'
    ? resolved.toLowerCase() === target.toLowerCase()
    : resolved === target;
  if (stat.isSymbolicLink() || !stat.isDirectory() || !samePath) {
    throw new Error('Fastighetssystemets interna mappar får inte vara länkar.');
  }
  return resolved;
}
export function sqliteRuntimeDir(root: string) { return subdirectory(root, 'data'); }
export function sqliteDbFile(root: string) {
  const name = process.env.FASTIGHET_SQLITE_NAME || 'fastighet.db';
  if (!/^(?:data[\\/])?[^\\/:]+\.db$/i.test(name)) throw Error('Ogiltigt databasnamn.');
  return join(root, name);
}

function fileMeta(file: string) {
  const s = lstatSync(file, { bigint: true });
  return {
    fileIdentity: `${s.dev}:${s.ino}:${s.birthtimeNs}`,
    mtimeMs: Number(s.mtimeMs),
    size: Number(s.size),
  };
}

function fileIdentity(file: string) {
  return fileMeta(file).fileIdentity;
}

export function loadLocalSqlite(root: string) {
  if (detached) return null;
  const file = sqliteDbFile(root);
  if (!existsSync(file)) { baseline = null; return null; }
  const metaBefore = fileMeta(file);
  const loaded = loadBundleDb(file);
  const metaAfter = fileMeta(file);
  if (metaBefore.fileIdentity !== metaAfter.fileIdentity) throw new SqliteWriteConflict();
  baseline = { generation: loaded.generation, ...metaAfter };
  return loaded.bundle;
}

/**
 * Lightweight check for a local database change outside this process.
 * Only opens SQLite if the file's mtime, size, or inode changed since the last local load/commit.
 */
export function checkExternalLocalSqliteUpdate(root: string): {
  updated: boolean;
  bundle?: BackupBundle;
  generation?: number;
} {
  if (detached) return { updated: false };
  const file = sqliteDbFile(root);
  if (!existsSync(file)) return { updated: false };
  try {
    const meta = fileMeta(file);
    if (
      baseline &&
      meta.fileIdentity === baseline.fileIdentity &&
      meta.mtimeMs === baseline.mtimeMs &&
      meta.size === baseline.size
    ) {
      return { updated: false };
    }
    const loaded = loadBundleDb(file);
    const metaAfter = fileMeta(file);
    if (
      baseline &&
      metaAfter.fileIdentity === baseline.fileIdentity &&
      loaded.generation === baseline.generation
    ) {
      baseline = { generation: loaded.generation, ...metaAfter };
      return { updated: false };
    }
    baseline = { generation: loaded.generation, ...metaAfter };
    return { updated: true, bundle: loaded.bundle, generation: loaded.generation };
  } catch {
    // Transient OneDrive / SQLite busy lock: safely retry on next tick
    return { updated: false };
  }
}

export function reattachLocalSqlite(root: string) {
  detached = false;
  return loadLocalSqlite(root);
}

export function getSqliteDbInfo(root: string) {
  const file = sqliteDbFile(root);
  const fileExists = existsSync(file);
  let lastSavedAt: string | null = null;
  if (fileExists) {
    try {
      const stat = lstatSync(file);
      if (stat.isFile()) lastSavedAt = stat.mtime.toISOString();
    } catch {
      lastSavedAt = null;
    }
  }
  let backupCount = 0;
  let latestBackup: string | null = null;
  try {
    const backupDir = backupFolder(root);
    if (existsSync(backupDir)) {
      const files = readdirSync(backupDir)
        .filter((name) => /^fastighet-.*\.db$/i.test(name))
        .sort();
      backupCount = files.length;
      latestBackup = files.length > 0 ? files[files.length - 1] : null;
    }
  } catch {
    backupCount = 0;
    latestBackup = null;
  }
  const lockStatus = getSessionLockStatus(root);
  return {
    engine: 'sqlite' as const,
    connected: !detached && fileExists,
    detached,
    fileName: process.env.FASTIGHET_SQLITE_NAME || 'fastighet.db',
    fileExists,
    lastSavedAt,
    backupCount,
    latestBackup,
    readOnly: lockStatus.readOnly,
    readOnlyReason: lockStatus.readOnlyReason,
    lockHolder: lockStatus.lockHolder,
  };
}

export function saveLocalSqlite(root: string, bundle: BackupBundle, purgeBackup: boolean) {
  if (detached) throw new Error('Databasen är frånkopplad. Koppla databasen innan ändringar kan sparas.');
  return withLocalWriteLock(root, () => {
    const file = sqliteDbFile(root);
    if (!baseline) {
      if (existsSync(file)) throw new SqliteWriteConflict();
      createBundleDb(file, bundle);
      baseline = { generation: 1, ...fileMeta(file) };
    } else {
      if (!existsSync(file) || baseline.fileIdentity !== fileIdentity(file)) throw new SqliteWriteConflict();
      if (purgeBackup) snapshotLocalSqlite(root, 'fore-rensning');
      const nextGeneration = commitBundleDb(file, bundle, baseline.generation);
      baseline = { generation: nextGeneration, ...fileMeta(file) };
    }
    runDailySqliteBackup(root);
    return true;
  });
}

const stockholmDay = (date: Date) => new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

function backupFolder(root:string){
  const archive=process.env.FASTIGHET_TEAM_ARCHIVE;
  if(!archive) return localPath(join(root,'backup'));
  const dir=join(archive,'backup');
  mkdirSync(dir,{recursive:true});
  if(relative(dir,realpathSync(dir))) throw Error('Kontrollera teamets backupmapp.');
  return dir;
}

function snapshot(root:string,file:string,target:string){
  if(!process.env.FASTIGHET_TEAM_ARCHIVE)
    return withBundleDb(file, (db) => createLocalSnapshot(db,target));
  const {bundle}=loadBundleDb(file,true);
  bundle.data.users=[];
  bundle.data.importFiles=[];
  bundle.counts={...bundle.counts,users:0,importFiles:0};
  const name=randomUUID()+'.tmp';
  const temp=join(subdirectory(root,'backup'),name);
  const stage=target+'.'+name;
  try {
    createBundleDb(temp,bundle,false);
    loadBundleDb(temp,true);
    copyFileSync(temp,stage,constants.COPYFILE_EXCL);
    const digest=(f:string)=>createHash('sha256').update(readFileSync(f)).digest('hex');
    if(digest(stage)!==digest(temp)) throw Error('Kunde inte verifiera teamkopian.');
    if(existsSync(target)) throw Object.assign(Error('Kopian finns redan.'),{code:'EEXIST'});
    renameSync(stage,target);
  } finally {rmSync(temp,{force:true});rmSync(temp+"-journal",{force:true});rmSync(stage,{force:true});}
}

// Automatic retention runs only after a new verified snapshot. Explicit count limits are
// supported for maintenance of daily files only. Do not follow links or touch manual copies.
export function pruneLocalSqliteBackups(root: string, maxSnapshots = DEFAULT_MAX_SQLITE_BACKUPS, date = new Date()): string[] {
  const dir = backupFolder(root);
  if (!existsSync(dir) || !lstatSync(dir).isDirectory()) return [];
  const today = stockholmDay(date);
  const cutoff = Date.parse(today) - 29 * 86400000;
  const automatic = maxSnapshots === DEFAULT_MAX_SQLITE_BACKUPS;
  const counts = new Map<string,number>();
  const removed: string[] = [];
  for (const name of readdirSync(dir).sort().reverse()) {
    const m = /^fastighet-(\d{4}-\d{2}-\d{2})(?:T\d{2}-\d{2}-\d{2}-\d{3}Z-(fore-uppdatering|fore-rensning|fore-synk))?\.db$/.exec(name);
    if (!m || (m[2] && !automatic) || m[1] > today) continue;
    const day = Date.parse(m[1]);
    if (!Number.isFinite(day) || new Date(day).toISOString().slice(0,10) !== m[1]) continue;
    const kind = m[2] || 'daily';
    const file = join(dir, name);
    try {
      const st = lstatSync(file);
      if (!st.isFile() || st.nlink !== 1 || !isRestorableBundleDb(file)) continue;
      const count = (counts.get(kind) || 0) + 1;
      counts.set(kind,count);
      const limit = kind === 'fore-uppdatering' || kind === 'fore-synk' ? 3 : Math.max(1, Math.floor(maxSnapshots));
      if (count <= limit && (!automatic || day >= cutoff || count === 1)) continue;
      unlinkSync(file);
      removed.push(name);
    } catch { /* Retry locked files after the next verified backup. */ }
  }
  return removed;
}

/** One consistent copy per Swedish calendar day, including days with no edits. */
export function ensureDailyLocalSqliteBackup(root: string, date = new Date(), maxSnapshots = DEFAULT_MAX_SQLITE_BACKUPS) {
  const file = sqliteDbFile(root);
  if (!existsSync(file)) return null;
  const day = stockholmDay(date);
  const target = join(process.env.FASTIGHET_TEAM_ARCHIVE?backupFolder(root):subdirectory(root,'backup'), 'fastighet-' + day + '.db');
  const alreadyDone = () => {
    try {
      const st = lstatSync(target);
      if (!st.isFile() || st.nlink !== 1) throw new Error('Dagens backup är inte en vanlig fil utan länkar.');
      return isRestorableBundleDb(target);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  };
  if (alreadyDone()) return null;

  // Keep the invalid bytes outside the automatic retention pattern. Recheck
  // identity and validation first, in case another process repaired the file.
  if (existsSync(target)) {
    const before = fileMeta(target);
    if (alreadyDone()) return null;
    const after = fileMeta(target);
    if (before.fileIdentity !== after.fileIdentity || before.mtimeMs !== after.mtimeMs || before.size !== after.size) {
      throw new Error('Dagens backup ändrades under kontrollen. Försöker igen.');
    }
    renameSync(target, target + '.invalid-' + randomUUID());
    console.warn('[sqlite] Ogiltig dagsbackup bevarad separat; försöker skapa en verifierad kopia.');
  }
  try {
    snapshot(root,file,target);
    if (!isRestorableBundleDb(target)) throw new Error('Dagens backup kunde inte återställas. Tidigare kopior behålls.');
    pruneLocalSqliteBackups(root, maxSnapshots, date);
    return target;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST' && alreadyDone()) return null;
    throw error;
  }
}

function runDailySqliteBackup(root: string) {
  try {
    const saved=ensureDailyLocalSqliteBackup(root);
    if(saved && process.env.FASTIGHET_TEAM_ARCHIVE) {
      const warning=join(process.env.FASTIGHET_TEAM_ARCHIVE,'backupfel.log');
      if(existsSync(warning)&&lstatSync(warning).isFile()) unlinkSync(warning);
    }
  }
  catch (error) {
    if(process.env.FASTIGHET_TEAM_ARCHIVE) {
      try {
        const warning=join(process.env.FASTIGHET_TEAM_ARCHIVE,'backupfel.log');
        if(!existsSync(warning)) writeFileSync(warning,new Date().toISOString()+' Backup misslyckades. Kontrollera ledig plats, behörighet och OneDrive. Vänta med rensning.',{flag:'wx'});
      } catch { /* The destination itself may be unavailable. */ }
    }
    console.error('[sqlite] Den dagliga säkerhetskopian misslyckades; Fastighetssystem försöker igen.', error); }
}

export function startDailySqliteBackups(root: string) {
  runDailySqliteBackup(root);
  return setInterval(() => runDailySqliteBackup(root), 15 * 60 * 1000).unref();
}

export function snapshotLocalSqlite(root: string, reason: 'fore-uppdatering' | 'fore-rensning' | 'fore-synk') {
  const dest = join(process.env.FASTIGHET_TEAM_ARCHIVE?backupFolder(root):subdirectory(root,'backup'), 'fastighet-' + now() + '-' + reason + '.db');
  snapshot(root,sqliteDbFile(root),dest);
  pruneLocalSqliteBackups(root);
  return dest;
}

export function readSqliteMigrationReport(root: string) {
  return withBundleDb(sqliteDbFile(root), db => db.prepare(
    'SELECT record_id AS propertyId, issue FROM migration_notices ORDER BY record_id',
  ).all());
}
