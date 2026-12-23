import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { BackupBundle } from '../../src/types/index.ts';
import { withBundleDb } from './bundleStore.ts';
import { sqliteDbFile, sqliteRoot } from './localRuntime.ts';
import { withLocalWriteLock } from './localWriteLock.ts';

export const DEFAULT_ATTACHMENT_FOLDERS = [
  'avtal',
  'ritningar',
  'garanti',
  'dokumentation',
  'lathundar',
  'bilder',
  'ovrigt',
] as const;

export type AttachmentLinkMode = 'managed' | 'linked';

const FOLDER_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const FILE_ID_RE = /^[a-z0-9][a-z0-9_-]{1,63}$/i;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export interface AttachmentRegistryRecord {
  fileId: string;
  relativePath: string;
  folder: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  entityType: string;
  entityId: string;
  linkMode: AttachmentLinkMode;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export interface AttachmentFolderInfo {
  name: string;
  relativePath: string;
  fileCount: number;
  diskFileCount: number;
  isDefault: boolean;
}

export type OrphanKind = 'unlinked' | 'missing_on_disk' | 'unindexed_on_disk';

export interface AttachmentOrphanItem {
  kind: OrphanKind;
  fileId?: string;
  folder: string;
  relativePath: string;
  fileName: string;
  sizeBytes: number;
  entityType?: string;
  entityId?: string;
  linkMode?: AttachmentLinkMode;
  reason: string;
}

export function guessMimeTypeFromFileName(fileName: string): string {
  const ext = extname(fileName || '').toLowerCase();
  switch (ext) {
    case '.pdf': return 'application/pdf';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.webp': return 'image/webp';
    case '.gif': return 'image/gif';
    case '.svg': return 'image/svg+xml';
    case '.txt': return 'text/plain; charset=utf-8';
    case '.csv': return 'text/csv; charset=utf-8';
    case '.docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    default: return 'application/octet-stream';
  }
}

export function sanitizeFolderName(raw: string): string {
  const normalized = raw
    .trim()
    .toLowerCase()
    .replaceAll('å', 'a')
    .replaceAll('ä', 'a')
    .replaceAll('ö', 'o')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  if (!FOLDER_NAME_RE.test(normalized)) {
    throw new Error('Mappnamn måste bestå av små bokstäver (a-z), siffror, bindestreck eller understreck utan mellanslag.');
  }
  return normalized;
}

export function sanitizeSafeFileName(raw: string): string {
  const base = basename(raw || 'fil').trim();
  const ext = extname(base).toLowerCase().replace(/[^a-z0-9.]/g, '').slice(0, 12);
  const stem = base
    .slice(0, ext ? base.length - ext.length : base.length)
    .toLowerCase()
    .replaceAll('å', 'a')
    .replaceAll('ä', 'a')
    .replaceAll('ö', 'o')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64) || 'fil';
  return `${stem}${ext}`;
}

function teamFolder(root:string,...parts:string[]) {
  const dir=join(root,...parts);
  mkdirSync(dir,{recursive:true});
  if(relative(dir,realpathSync(dir))) throw Error('Ogiltig länk i teamets bilagemapp.');
  return dir;
}

function checkTeamRecord(root:string,row:AttachmentRegistryRecord) {
  if(!FILE_ID_RE.test(row.fileId)||row.linkMode!=='managed'||!/^data\/attachments\/[^/\\:]+\/[^/\\:]+$/.test(row.relativePath))
    throw Error('Ogiltig bilagepost. Kontrollera synken av Teamdata.');
  const file=resolveRecordAbsolutePath(root,join(root,'data','attachments'),row);
  if(existsSync(file)&&relative(file,realpathSync(file))) throw Error('Ogiltig länk till bilaga.');
}

export function writeTeamRecords(root:string,before:AttachmentRegistryRecord[],after:AttachmentRegistryRecord[], registerDir = join(root,'register')){
  const dir=teamFolder(registerDir);
  const old=new Map(before.map(row=>[row.fileId,JSON.stringify(row)]));
  for(const row of after){
    const value=JSON.stringify(row);
    if(old.get(row.fileId)!==value){
      checkTeamRecord(root,row);
      const file=join(dir,row.fileId+'.json'),tmp=file+'.'+randomBytes(8).toString('hex')+'.tmp';
      writeFileSync(tmp,value,{flag:'wx'});
      try {renameSync(tmp,file);} finally {if(existsSync(tmp)) unlinkSync(tmp);}
    }
    old.delete(row.fileId);
  }
  for(const id of old.keys()) if(FILE_ID_RE.test(id)) unlinkSync(join(dir,id+'.json'));
}

function readTeamRecords(root:string) {
  const dir=teamFolder(process.env.FASTIGHET_TEAM_REGISTER || join(root,'register'));
  return readdirSync(dir).filter(name=>name.endsWith('.json')).map(name=>{
    const file=join(dir,name);
    if(!lstatSync(file).isFile()) throw Error('Ogiltig bilagefil.');
    const row:AttachmentRegistryRecord=JSON.parse(readFileSync(file,'utf8'));
    checkTeamRecord(root,row);
    if(row.fileId+'.json'!==name) throw Error('Kontrollera konflikt i bilageregistret.');
    return row;
  });
}

export function attachmentsBaseRoot(customRoot?: string): { root: string; attachmentsDir: string; isSqlite: boolean } {
  if(!customRoot && process.env.FASTIGHET_TEAM_DATA){
    const root=process.env.FASTIGHET_TEAM_DATA;
    return {root,attachmentsDir:teamFolder(root,'data','attachments'),isSqlite:false};
  }
  const sqlite = customRoot || sqliteRoot();
  if (sqlite) {
    const root = realpathSync(sqlite);
    const dataDir = join(root, 'data');
    mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    const attachmentsDir = join(dataDir, 'attachments');
    mkdirSync(attachmentsDir, { recursive: true, mode: 0o700 });
    return { root, attachmentsDir, isSqlite: true };
  }
  const fallbackRoot = process.cwd();
  const attachmentsDir = join(fallbackRoot, 'data', 'attachments');
  mkdirSync(attachmentsDir, { recursive: true, mode: 0o700 });
  return { root: fallbackRoot, attachmentsDir, isSqlite: false };
}

function assertInside(baseDir: string, targetPath: string): void {
  const rel = relative(baseDir, targetPath);
  if (rel === '' || rel === '..' || rel.startsWith('..' + sep) || rel.includes('\0')) {
    throw new Error('Ogiltig filsökväg utanför data/attachments.');
  }
}

export function resolveRecordAbsolutePath(root: string, attachmentsDir: string, record: Pick<AttachmentRegistryRecord, 'relativePath' | 'linkMode'>): string {
  const cleanRel = String(record.relativePath || '').replace(/\\/g, '/');
  if (!cleanRel || cleanRel.includes('\0')) {
    throw new Error('Ogiltig filsökväg.');
  }
  if (record.linkMode === 'linked') {
    const absPath = isAbsolute(cleanRel) ? resolve(cleanRel) : resolve(root, cleanRel);
    return absPath;
  }
  const absPath = join(root, ...cleanRel.replace(/^\/+/, '').split('/'));
  assertInside(attachmentsDir, absPath);
  return absPath;
}

export function ensureDefaultAttachmentFolders(customRoot?: string): string {
  const { attachmentsDir } = attachmentsBaseRoot(customRoot);
  for (const folder of DEFAULT_ATTACHMENT_FOLDERS) {
    const dir = join(attachmentsDir, folder);
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  return attachmentsDir;
}

export function ensureAttachmentRegistryTable(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS attachment_registry (
      file_id TEXT PRIMARY KEY NOT NULL,
      relative_path TEXT NOT NULL,
      folder TEXT NOT NULL,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL DEFAULT 0 CHECK(size_bytes >= 0),
      entity_type TEXT NOT NULL DEFAULT '',
      entity_id TEXT NOT NULL DEFAULT '',
      link_mode TEXT NOT NULL DEFAULT 'managed',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    ) STRICT;
    CREATE INDEX IF NOT EXISTS attachment_registry_folder_idx ON attachment_registry(folder);
    CREATE INDEX IF NOT EXISTS attachment_registry_entity_idx ON attachment_registry(entity_type, entity_id);
  `);
  // Safe additive migration for existing fastighet.db files created before link_mode existed.
  const cols = db.prepare('PRAGMA table_info(attachment_registry)').all() as Array<{ name?: string }>;
  if (!cols.some((c) => c.name === 'link_mode')) {
    db.exec(`ALTER TABLE attachment_registry ADD COLUMN link_mode TEXT NOT NULL DEFAULT 'managed'`);
  }
}

function jsonRegistryPath(attachmentsDir: string): string {
  return join(attachmentsDir, '.registry.json');
}

function normalizeLinkMode(raw: unknown): AttachmentLinkMode {
  return raw === 'linked' ? 'linked' : 'managed';
}

function readRegistry(customRoot?: string): AttachmentRegistryRecord[] {
  const { root, attachmentsDir, isSqlite } = attachmentsBaseRoot(customRoot);
  const dbPath = isSqlite ? sqliteDbFile(root) : join(root, 'fastighet.db');
  if (isSqlite && existsSync(dbPath)) {
    return withBundleDb(dbPath, (db) => {
      ensureAttachmentRegistryTable(db);
      const rows = db
        .prepare(
          `SELECT file_id, relative_path, folder, file_name, mime_type, size_bytes,
                  entity_type, entity_id, link_mode, created_at, updated_at, updated_by
           FROM attachment_registry ORDER BY updated_at DESC, file_id ASC`
        )
        .all() as Array<Record<string, unknown>>;
      return rows.map((r) => ({
        fileId: String(r.file_id),
        relativePath: String(r.relative_path),
        folder: String(r.folder),
        fileName: String(r.file_name),
        mimeType: String(r.mime_type),
        sizeBytes: Number(r.size_bytes) || 0,
        entityType: String(r.entity_type || ''),
        entityId: String(r.entity_id || ''),
        linkMode: normalizeLinkMode(r.link_mode),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
        updatedBy: String(r.updated_by),
      }));
    });
  }
  if (!customRoot && process.env.FASTIGHET_TEAM_DATA) return readTeamRecords(root);
  const file = jsonRegistryPath(attachmentsDir);
  if (!existsSync(file)) return [];
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    return Array.isArray(parsed)
      ? parsed.map((r) => ({ ...r, linkMode: normalizeLinkMode((r as Record<string, unknown>)?.linkMode) }))
      : [];
  } catch {
    return [];
  }
}

function mutateRegistry<T>(customRoot: string | undefined, fn: (db: DatabaseSync | null, fallbackRows: AttachmentRegistryRecord[]) => { nextRows?: AttachmentRegistryRecord[]; result: T }): T {
  const { root, attachmentsDir, isSqlite } = attachmentsBaseRoot(customRoot);
  const dbPath = isSqlite ? sqliteDbFile(root) : join(root, 'fastighet.db');
  const run = () => {
    if (isSqlite && existsSync(dbPath)) {
      return withBundleDb(dbPath, (db) => {
        ensureAttachmentRegistryTable(db);
        const { result } = fn(db, []);
        return result;
      });
    }
    const existing = readRegistry(customRoot);
    const { nextRows, result } = fn(null, structuredClone(existing));
    if (nextRows) {
      if (!customRoot && process.env.FASTIGHET_TEAM_DATA) writeTeamRecords(root,existing,nextRows,process.env.FASTIGHET_TEAM_REGISTER);
      else writeFileSync(jsonRegistryPath(attachmentsDir), JSON.stringify(nextRows, null, 2), { mode: 0o600 });
    }
    return result;
  };
  return isSqlite ? withLocalWriteLock(root, run) : run();
}

export function listAttachmentRecords(customRoot?: string): AttachmentRegistryRecord[] {
  ensureDefaultAttachmentFolders(customRoot);
  return readRegistry(customRoot);
}

export function listAttachmentFolders(customRoot?: string): AttachmentFolderInfo[] {
  const attachmentsDir = ensureDefaultAttachmentFolders(customRoot);
  const records = readRegistry(customRoot);
  const countByFolder = new Map<string, number>();
  for (const r of records) {
    countByFolder.set(r.folder, (countByFolder.get(r.folder) || 0) + 1);
  }
  const defaultSet = new Set<string>(DEFAULT_ATTACHMENT_FOLDERS);
  const entries = readdirSync(attachmentsDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && FOLDER_NAME_RE.test(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b));

  return entries.map((name) => {
    const folderDir = join(attachmentsDir, name);
    let diskFileCount = 0;
    try {
      diskFileCount = readdirSync(folderDir, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).length;
    } catch {
      diskFileCount = 0;
    }
    return {
      name,
      relativePath: `data/attachments/${name}`,
      fileCount: countByFolder.get(name) || 0,
      diskFileCount,
      isDefault: defaultSet.has(name),
    };
  });
}

export function createAttachmentFolder(rawName: string, customRoot?: string): AttachmentFolderInfo {
  const name = sanitizeFolderName(rawName);
  const attachmentsDir = ensureDefaultAttachmentFolders(customRoot);
  const target = join(attachmentsDir, name);
  assertInside(attachmentsDir, target);
  if (existsSync(target)) {
    throw new Error(`Mappen "${name}" finns redan.`);
  }
  mkdirSync(target, { recursive: false, mode: 0o700 });
  return {
    name,
    relativePath: `data/attachments/${name}`,
    fileCount: 0,
    diskFileCount: 0,
    isDefault: (DEFAULT_ATTACHMENT_FOLDERS as readonly string[]).includes(name),
  };
}

export function renameAttachmentFolder(
  oldRaw: string,
  newRaw: string,
  actor: string,
  customRoot?: string
): { oldName: string; newName: string; updatedRecords: number } {
  const oldName = sanitizeFolderName(oldRaw);
  const newName = sanitizeFolderName(newRaw);
  if (oldName === newName) throw new Error('Nytt mappnamn är samma som det nuvarande.');
  const attachmentsDir = ensureDefaultAttachmentFolders(customRoot);
  const srcDir = join(attachmentsDir, oldName);
  const dstDir = join(attachmentsDir, newName);
  assertInside(attachmentsDir, srcDir);
  assertInside(attachmentsDir, dstDir);
  if (!existsSync(srcDir) || !lstatSync(srcDir).isDirectory()) {
    throw new Error(`Mappen "${oldName}" hittades inte.`);
  }
  if (existsSync(dstDir)) {
    throw new Error(`Målmappen "${newName}" finns redan.`);
  }

  return mutateRegistry(customRoot, (db, rows) => {
    renameSync(srcDir, dstDir);
    const nowIso = new Date().toISOString();
    const oldPrefix = `data/attachments/${oldName}/`;
    const newPrefix = `data/attachments/${newName}/`;
    if (db) {
      const matched = db
        .prepare('SELECT file_id, relative_path FROM attachment_registry WHERE folder = ?')
        .all(oldName) as Array<{ file_id: string; relative_path: string }>;
      const upd = db.prepare(
        'UPDATE attachment_registry SET folder = ?, relative_path = ?, updated_at = ?, updated_by = ? WHERE file_id = ?'
      );
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const row of matched) {
          const nextPath = row.relative_path.startsWith(oldPrefix)
            ? newPrefix + row.relative_path.slice(oldPrefix.length)
            : `data/attachments/${newName}/${basename(row.relative_path)}`;
          upd.run(newName, nextPath, nowIso, actor, row.file_id);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      return { result: { oldName, newName, updatedRecords: matched.length } };
    }
    let updatedRecords = 0;
    const nextRows = rows.map((r) => {
      if (r.folder !== oldName) return r;
      updatedRecords += 1;
      const nextPath = r.relativePath.startsWith(oldPrefix)
        ? newPrefix + r.relativePath.slice(oldPrefix.length)
        : `data/attachments/${newName}/${basename(r.relativePath)}`;
      return { ...r, folder: newName, relativePath: nextPath, updatedAt: nowIso, updatedBy: actor };
    });
    return { nextRows, result: { oldName, newName, updatedRecords } };
  });
}

export function deleteAttachmentFolder(
  rawName: string,
  moveToFolder: string | undefined,
  actor: string,
  customRoot?: string
): { deleted: string; movedFiles: number } {
  const name = sanitizeFolderName(rawName);
  const attachmentsDir = ensureDefaultAttachmentFolders(customRoot);
  const srcDir = join(attachmentsDir, name);
  assertInside(attachmentsDir, srcDir);
  if (!existsSync(srcDir) || !lstatSync(srcDir).isDirectory()) {
    throw new Error(`Mappen "${name}" hittades inte.`);
  }
  const diskFiles = readdirSync(srcDir).filter((f) => !f.startsWith('.'));
  let movedFiles = 0;

  if (diskFiles.length > 0) {
    if (!moveToFolder) {
      throw new Error(`Mappen "${name}" innehåller ${diskFiles.length} fil(er). Flytta filerna eller ange en målmapp innan radering.`);
    }
    const targetName = sanitizeFolderName(moveToFolder);
    if (targetName === name) throw new Error('Målmappen måste vara en annan mapp.');
    const targetDir = join(attachmentsDir, targetName);
    assertInside(attachmentsDir, targetDir);
    if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true, mode: 0o700 });

    mutateRegistry(customRoot, (db, rows) => {
      const nowIso = new Date().toISOString();
      const oldPrefix = `data/attachments/${name}/`;
      const newPrefix = `data/attachments/${targetName}/`;
      for (const f of diskFiles) {
        const srcFile = join(srcDir, f);
        let dstFile = join(targetDir, f);
        if (existsSync(dstFile)) {
          dstFile = join(targetDir, `${randomBytes(3).toString('hex')}-${f}`);
        }
        renameSync(srcFile, dstFile);
        movedFiles += 1;
      }
      if (db) {
        const matched = db
          .prepare('SELECT file_id, relative_path FROM attachment_registry WHERE folder = ?')
          .all(name) as Array<{ file_id: string; relative_path: string }>;
        const upd = db.prepare(
          'UPDATE attachment_registry SET folder = ?, relative_path = ?, updated_at = ?, updated_by = ? WHERE file_id = ?'
        );
        db.exec('BEGIN IMMEDIATE');
        try {
          for (const row of matched) {
            const nextPath = row.relative_path.startsWith(oldPrefix)
              ? newPrefix + row.relative_path.slice(oldPrefix.length)
              : `data/attachments/${targetName}/${basename(row.relative_path)}`;
            upd.run(targetName, nextPath, nowIso, actor, row.file_id);
          }
          db.exec('COMMIT');
        } catch (err) {
          db.exec('ROLLBACK');
          throw err;
        }
        return { result: true };
      }
      const nextRows = rows.map((r) => {
        if (r.folder !== name) return r;
        const nextPath = r.relativePath.startsWith(oldPrefix)
          ? newPrefix + r.relativePath.slice(oldPrefix.length)
          : `data/attachments/${targetName}/${basename(r.relativePath)}`;
        return { ...r, folder: targetName, relativePath: nextPath, updatedAt: nowIso, updatedBy: actor };
      });
      return { nextRows, result: true };
    });
  }

  rmdirSync(srcDir);
  return { deleted: name, movedFiles };
}

export function storeAttachmentFile(
  opts: {
    fileId?: string;
    folder?: string;
    fileName: string;
    mimeType?: string;
    buffer: Buffer;
    entityType?: string;
    entityId?: string;
    actor: string;
  },
  customRoot?: string
): AttachmentRegistryRecord {
  if (!Buffer.isBuffer(opts.buffer) || opts.buffer.length === 0) {
    throw new Error('Filen är tom.');
  }
  if (opts.buffer.length > MAX_UPLOAD_BYTES) {
    throw new Error('Filen överstiger maxstorleken på 50 MB.');
  }
  const folder = sanitizeFolderName(opts.folder || 'ovrigt');
  const attachmentsDir = ensureDefaultAttachmentFolders(customRoot);
  const folderDir = join(attachmentsDir, folder);
  assertInside(attachmentsDir, folderDir);
  if (!existsSync(folderDir)) mkdirSync(folderDir, { recursive: true, mode: 0o700 });

  const fileId = opts.fileId && FILE_ID_RE.test(opts.fileId.trim())
    ? opts.fileId.trim()
    : `fil-${randomBytes(6).toString('hex')}`;
  const safeName = sanitizeSafeFileName(opts.fileName);
  const diskName = safeName.startsWith(fileId) ? safeName : `${fileId}-${safeName}`;
  const targetPath = join(folderDir, diskName);
  assertInside(folderDir, targetPath);

  if(process.env.FASTIGHET_TEAM_DATA && (relative(folderDir,realpathSync(folderDir)) || (existsSync(targetPath)&&!lstatSync(targetPath).isFile()))) throw Error('Ogiltig bilagesökväg.');
  writeFileSync(targetPath, opts.buffer, { mode: 0o600 });
  const relativePath = `data/attachments/${folder}/${diskName}`;
  const nowIso = new Date().toISOString();
  const record: AttachmentRegistryRecord = {
    fileId,
    relativePath,
    folder,
    fileName: safeName,
    mimeType: (opts.mimeType || 'application/octet-stream').trim() || 'application/octet-stream',
    sizeBytes: opts.buffer.length,
    entityType: (opts.entityType || '').trim(),
    entityId: (opts.entityId || '').trim(),
    linkMode: 'managed',
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: opts.actor,
  };

  return mutateRegistry(customRoot, (db, rows) => {
    if (db) {
      db.prepare(`
        INSERT INTO attachment_registry
          (file_id, relative_path, folder, file_name, mime_type, size_bytes, entity_type, entity_id, link_mode, created_at, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(file_id) DO UPDATE SET
          relative_path=excluded.relative_path,
          folder=excluded.folder,
          file_name=excluded.file_name,
          mime_type=excluded.mime_type,
          size_bytes=excluded.size_bytes,
          entity_type=excluded.entity_type,
          entity_id=excluded.entity_id,
          link_mode=excluded.link_mode,
          updated_at=excluded.updated_at,
          updated_by=excluded.updated_by
      `).run(
        record.fileId, record.relativePath, record.folder, record.fileName, record.mimeType,
        record.sizeBytes, record.entityType, record.entityId, record.linkMode, record.createdAt, record.updatedAt, record.updatedBy
      );
      return { result: record };
    }
    const nextRows = [record, ...rows.filter((r) => r.fileId !== record.fileId)];
    return { nextRows, result: record };
  });
}

/**
 * Link an existing file in place (link_mode = 'linked') using a relative path from the Fastighetssystem workspace root.
 * Never copies, moves, or duplicates the user's source file.
 */
export function linkExternalFile(
  opts: {
    filePath: string;
    folder?: string;
    entityType: string;
    entityId: string;
    actor: string;
    fileId?: string;
  },
  customRoot?: string
): AttachmentRegistryRecord {
  const { root } = attachmentsBaseRoot(customRoot);
  if(!customRoot && process.env.FASTIGHET_TEAM_DATA) throw Error('Ladda upp filen som bilaga så att teamet kan öppna den på andra datorer.');
  const rawPath = String(opts.filePath || '').trim();
  if (!rawPath || rawPath.includes('\0')) {
    throw new Error('Ange en giltig filsökväg.');
  }
  const absPath = isAbsolute(rawPath) ? resolve(rawPath) : resolve(root, rawPath.replace(/\\/g, '/'));
  if (!existsSync(absPath)) {
    throw new Error('Källfilen hittades inte på disk.');
  }
  const lstat = lstatSync(absPath);
  if (lstat.isSymbolicLink() || !lstat.isFile()) {
    throw new Error('Endast vanliga filer (inte symboliska länkar eller mappar) kan länkas.');
  }
  const relPath = relative(root, absPath).replace(/\\/g, '/');
  if (!relPath || relPath.includes('\0')) {
    throw new Error('Kunde inte beräkna relativ sökväg för filen.');
  }
  const folder = sanitizeFolderName(opts.folder || 'ovrigt');
  const fileName = basename(absPath);
  const mimeType = guessMimeTypeFromFileName(fileName);
  const nowIso = new Date().toISOString();

  return mutateRegistry(customRoot, (db, rows) => {
    const existing = db
      ? (() => {
          const r = db
            .prepare('SELECT file_id, created_at FROM attachment_registry WHERE relative_path = ? AND link_mode = ?')
            .get(relPath, 'linked') as { file_id?: string; created_at?: string } | undefined;
          return r?.file_id ? { fileId: String(r.file_id), createdAt: String(r.created_at || nowIso) } : null;
        })()
      : (() => {
          const found = rows.find((r) => r.relativePath === relPath && r.linkMode === 'linked');
          return found ? { fileId: found.fileId, createdAt: found.createdAt } : null;
        })();

    const fileId =
      existing?.fileId ||
      (opts.fileId && FILE_ID_RE.test(opts.fileId.trim()) ? opts.fileId.trim() : `fil-${randomBytes(6).toString('hex')}`);

    const record: AttachmentRegistryRecord = {
      fileId,
      relativePath: relPath,
      folder,
      fileName,
      mimeType,
      sizeBytes: lstat.size,
      entityType: (opts.entityType || '').trim(),
      entityId: (opts.entityId || '').trim(),
      linkMode: 'linked',
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      updatedBy: opts.actor,
    };

    if (db) {
      db.prepare(`
        INSERT INTO attachment_registry
          (file_id, relative_path, folder, file_name, mime_type, size_bytes, entity_type, entity_id, link_mode, created_at, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(file_id) DO UPDATE SET
          relative_path=excluded.relative_path,
          folder=excluded.folder,
          file_name=excluded.file_name,
          mime_type=excluded.mime_type,
          size_bytes=excluded.size_bytes,
          entity_type=excluded.entity_type,
          entity_id=excluded.entity_id,
          link_mode='linked',
          updated_at=excluded.updated_at,
          updated_by=excluded.updated_by
      `).run(
        record.fileId, record.relativePath, record.folder, record.fileName, record.mimeType,
        record.sizeBytes, record.entityType, record.entityId, 'linked', record.createdAt, record.updatedAt, record.updatedBy
      );
      return { result: record };
    }
    const nextRows = [record, ...rows.filter((r) => r.fileId !== record.fileId)];
    return { nextRows, result: record };
  });
}

/** File metadata for a registered source; never reads its contents. */
export function knowledgeAttachmentVersion(record: AttachmentRegistryRecord, customRoot?: string): string | null {
  try {
    const {root, attachmentsDir} = attachmentsBaseRoot(customRoot);
    const abs = resolveRecordAbsolutePath(root, attachmentsDir, record);
    const stat = lstatSync(abs);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_UPLOAD_BYTES) return null;
    return [stat.size, stat.mtimeMs, stat.ctimeMs, record.entityId, record.folder, record.relativePath].join('|');
  } catch { return null; }
}

export function readAttachmentBinary(
  fileId: string,
  customRoot?: string
): { record: AttachmentRegistryRecord; buffer: Buffer } | null {
  if (!FILE_ID_RE.test(fileId.trim())) return null;
  const { root, attachmentsDir } = attachmentsBaseRoot(customRoot);
  const record = readRegistry(customRoot).find((r) => r.fileId === fileId.trim());
  if (!record) return null;
  const absPath = resolveRecordAbsolutePath(root, attachmentsDir, record);
  if (!existsSync(absPath)) return null;
  const stat = lstatSync(absPath);
  if (stat.isSymbolicLink() || !stat.isFile()) return null;
  return { record, buffer: readFileSync(absPath) };
}

export function readExternalPreviewFile(
  rawPath: string,
  customRoot?: string
): { fileName: string; mimeType: string; sizeBytes: number; relativePath: string; buffer: Buffer } | null {
  const { root } = attachmentsBaseRoot(customRoot);
  const clean = String(rawPath || '').trim();
  if (!clean || clean.includes('\0')) return null;
  const absPath = isAbsolute(clean) ? resolve(clean) : resolve(root, clean.replace(/\\/g, '/'));
  if (!existsSync(absPath)) return null;
  const stat = lstatSync(absPath);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size > MAX_UPLOAD_BYTES) return null;
  const fileName = basename(absPath);
  return {
    fileName,
    mimeType: guessMimeTypeFromFileName(fileName),
    sizeBytes: stat.size,
    relativePath: relative(root, absPath).replace(/\\/g, '/'),
    buffer: readFileSync(absPath),
  };
}

/**
 * Reassign a registered file between properties and/or categories.
 * For link_mode = 'linked', updates metadata ONLY without touching or moving the user's source file on disk.
 * For link_mode = 'managed', moves the file under data/attachments/<targetFolder> if the folder changed.
 */
export function reassignAttachmentRecord(
  opts: {
    fileId: string;
    targetFolder?: string;
    entityType?: string;
    entityId?: string;
    actor: string;
  },
  customRoot?: string
): AttachmentRegistryRecord {
  const { root, attachmentsDir } = attachmentsBaseRoot(customRoot);
  return mutateRegistry(customRoot, (db, rows) => {
    const existing = db
      ? (() => {
          const r = db.prepare('SELECT * FROM attachment_registry WHERE file_id = ?').get(opts.fileId) as Record<string, unknown> | undefined;
          if (!r) return null;
          return {
            fileId: String(r.file_id),
            relativePath: String(r.relative_path),
            folder: String(r.folder),
            fileName: String(r.file_name),
            mimeType: String(r.mime_type),
            sizeBytes: Number(r.size_bytes) || 0,
            entityType: String(r.entity_type || ''),
            entityId: String(r.entity_id || ''),
            linkMode: normalizeLinkMode(r.link_mode),
            createdAt: String(r.created_at),
            updatedAt: String(r.updated_at),
            updatedBy: String(r.updated_by),
          };
        })()
      : rows.find((r) => r.fileId === opts.fileId) || null;
    if (!existing) throw new Error('Bilagan hittades inte i registret.');

    const nextFolder = opts.targetFolder ? sanitizeFolderName(opts.targetFolder) : existing.folder;
    const nextEntityType = opts.entityType !== undefined ? opts.entityType.trim() : existing.entityType;
    const nextEntityId = opts.entityId !== undefined ? opts.entityId.trim() : existing.entityId;
    let nextRel = existing.relativePath;

    if (existing.linkMode !== 'linked' && nextFolder !== existing.folder) {
      const targetDir = join(attachmentsDir, nextFolder);
      assertInside(attachmentsDir, targetDir);
      if (!existsSync(targetDir)) mkdirSync(targetDir, { recursive: true, mode: 0o700 });
      const srcAbs = join(root, ...existing.relativePath.split('/'));
      const diskName = basename(existing.relativePath);
      const dstAbs = join(targetDir, diskName);
      assertInside(attachmentsDir, srcAbs);
      assertInside(attachmentsDir, dstAbs);
      if (existsSync(srcAbs) && srcAbs !== dstAbs) {
        renameSync(srcAbs, dstAbs);
      }
      nextRel = `data/attachments/${nextFolder}/${diskName}`;
    }

    const nowIso = new Date().toISOString();
    const updated: AttachmentRegistryRecord = {
      ...existing,
      folder: nextFolder,
      relativePath: nextRel,
      entityType: nextEntityType,
      entityId: nextEntityId,
      updatedAt: nowIso,
      updatedBy: opts.actor,
    };

    if (db) {
      db.prepare(
        'UPDATE attachment_registry SET folder = ?, relative_path = ?, entity_type = ?, entity_id = ?, updated_at = ?, updated_by = ? WHERE file_id = ?'
      ).run(nextFolder, nextRel, nextEntityType, nextEntityId, nowIso, opts.actor, opts.fileId);
      return { result: updated };
    }
    return { nextRows: rows.map((r) => (r.fileId === opts.fileId ? updated : r)), result: updated };
  });
}

/**
 * Unlink a registered file from fastighet.db WITHOUT ever deleting or modifying the source file on disk.
 */
export function unlinkAttachmentRecord(
  fileId: string,
  customRoot?: string
): { removedRecord: boolean; record: AttachmentRegistryRecord | null } {
  return mutateRegistry<{ removedRecord: boolean; record: AttachmentRegistryRecord | null }>(customRoot, (db, rows) => {
    if (db) {
      const r = db.prepare('SELECT * FROM attachment_registry WHERE file_id = ?').get(fileId) as Record<string, unknown> | undefined;
      if (!r) return { result: { removedRecord: false, record: null } };
      const record: AttachmentRegistryRecord = {
        fileId: String(r.file_id),
        relativePath: String(r.relative_path),
        folder: String(r.folder),
        fileName: String(r.file_name),
        mimeType: String(r.mime_type),
        sizeBytes: Number(r.size_bytes) || 0,
        entityType: String(r.entity_type || ''),
        entityId: String(r.entity_id || ''),
        linkMode: normalizeLinkMode(r.link_mode),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
        updatedBy: String(r.updated_by),
      };
      db.prepare('DELETE FROM attachment_registry WHERE file_id = ?').run(fileId);
      return { result: { removedRecord: true, record } };
    }
    const found = rows.find((r) => r.fileId === fileId) || null;
    if (!found) return { result: { removedRecord: false, record: null } };
    return {
      nextRows: rows.filter((r) => r.fileId !== fileId),
      result: { removedRecord: true, record: found },
    };
  });
}

export function moveAttachmentFile(
  fileId: string,
  targetFolderRaw: string,
  actor: string,
  customRoot?: string
): AttachmentRegistryRecord {
  return reassignAttachmentRecord({ fileId, targetFolder: targetFolderRaw, actor }, customRoot);
}

export function registerUnindexedDiskFile(
  relativePath: string,
  entityType: string,
  entityId: string,
  actor: string,
  customRoot?: string
): AttachmentRegistryRecord {
  const cleanRel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const parts = cleanRel.split('/');
  if (parts.length !== 4 || parts[0] !== 'data' || parts[1] !== 'attachments') {
    throw new Error('Filen måste ligga under data/attachments/<mapp>/<filnamn>.');
  }
  const folder = sanitizeFolderName(parts[2]);
  const { root, attachmentsDir } = attachmentsBaseRoot(customRoot);
  const absPath = join(root, ...parts);
  assertInside(attachmentsDir, absPath);
  if (!existsSync(absPath) || !lstatSync(absPath).isFile()) {
    throw new Error('Filen finns inte på disk.');
  }
  const stat = statSync(absPath);
  const diskName = parts[3];
  const fileId = `fil-${randomBytes(6).toString('hex')}`;
  const nowIso = new Date().toISOString();
  const record: AttachmentRegistryRecord = {
    fileId,
    relativePath: cleanRel,
    folder,
    fileName: diskName,
    mimeType: guessMimeTypeFromFileName(diskName),
    sizeBytes: stat.size,
    entityType: entityType.trim(),
    entityId: entityId.trim(),
    linkMode: 'managed',
    createdAt: nowIso,
    updatedAt: nowIso,
    updatedBy: actor,
  };
  return mutateRegistry(customRoot, (db, rows) => {
    if (db) {
      db.prepare(`
        INSERT INTO attachment_registry
          (file_id, relative_path, folder, file_name, mime_type, size_bytes, entity_type, entity_id, link_mode, created_at, updated_at, updated_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        record.fileId, record.relativePath, record.folder, record.fileName, record.mimeType,
        record.sizeBytes, record.entityType, record.entityId, 'managed', record.createdAt, record.updatedAt, record.updatedBy
      );
      return { result: record };
    }
    return { nextRows: [record, ...rows], result: record };
  });
}

export function deleteAttachmentOrphan(
  opts: { fileId?: string; relativePath?: string; deleteFileOnDisk?: boolean },
  customRoot?: string
): { removedRecord: boolean; removedFile: boolean } {
  const { root, attachmentsDir } = attachmentsBaseRoot(customRoot);
  let removedRecord = false;
  let removedFile = false;
  let targetRel = opts.relativePath;
  let wasLinked = false;

  if (opts.fileId) {
    mutateRegistry(customRoot, (db, rows) => {
      if (db) {
        const existing = db.prepare('SELECT relative_path, link_mode FROM attachment_registry WHERE file_id = ?').get(opts.fileId!) as
          | { relative_path: string; link_mode?: string }
          | undefined;
        if (existing) {
          targetRel = targetRel || existing.relative_path;
          wasLinked = normalizeLinkMode(existing.link_mode) === 'linked';
          db.prepare('DELETE FROM attachment_registry WHERE file_id = ?').run(opts.fileId!);
          removedRecord = true;
        }
        return { result: true };
      }
      const match = rows.find((r) => r.fileId === opts.fileId);
      if (match) {
        targetRel = targetRel || match.relativePath;
        wasLinked = match.linkMode === 'linked';
        removedRecord = true;
        return { nextRows: rows.filter((r) => r.fileId !== opts.fileId), result: true };
      }
      return { result: false };
    });
  }

  // Never delete user source files for link_mode = 'linked'.
  if (opts.deleteFileOnDisk && targetRel && !wasLinked) {
    const cleanRel = targetRel.replace(/\\/g, '/').replace(/^\/+/, '');
    const absPath = join(root, ...cleanRel.split('/'));
    assertInside(attachmentsDir, absPath);
    if (existsSync(absPath) && lstatSync(absPath).isFile()) {
      unlinkSync(absPath);
      removedFile = true;
    }
  }

  return { removedRecord, removedFile };
}

export function detectAttachmentOrphans(bundle: BackupBundle, customRoot?: string): AttachmentOrphanItem[] {
  const { root, attachmentsDir } = attachmentsBaseRoot(customRoot);
  ensureDefaultAttachmentFolders(customRoot);
  const records = readRegistry(customRoot);

  const entityIds = new Map<string, Set<string>>();
  const data = (bundle?.data || {}) as unknown as Record<string, unknown>;
  const addIds = (type: string, key: string) => {
    const set = new Set<string>();
    const list = data[key];
    if (Array.isArray(list)) {
      for (const item of list) {
        if (item && typeof item === 'object' && typeof (item as Record<string, unknown>).id === 'string') {
          set.add(String((item as Record<string, unknown>).id));
        }
      }
    }
    entityIds.set(type, set);
  };
  addIds('property', 'properties');
  addIds('workorder', 'workorders');
  addIds('project', 'projects');
  addIds('document', 'propDocs');
  addIds('occupancy', 'occupancies');

  const orphans: AttachmentOrphanItem[] = [];
  const indexedPaths = new Set<string>();

  for (const r of records) {
    const normalizedRel = r.relativePath.replace(/\\/g, '/');
    indexedPaths.add(normalizedRel);
    let existsOnDisk = false;
    try {
      const absPath = resolveRecordAbsolutePath(root, attachmentsDir, r);
      existsOnDisk = existsSync(absPath) && lstatSync(absPath).isFile();
    } catch {
      existsOnDisk = false;
    }

    if (!existsOnDisk) {
      orphans.push({
        kind: 'missing_on_disk',
        fileId: r.fileId,
        folder: r.folder,
        relativePath: normalizedRel,
        fileName: r.fileName,
        sizeBytes: r.sizeBytes,
        entityType: r.entityType,
        entityId: r.entityId,
        linkMode: r.linkMode,
        reason: r.linkMode === 'linked'
          ? 'Länkad fil saknas på den sparade relativa sökvägen i OneDrive.'
          : 'Registrerad i fastighet.db men filen saknas på disk.',
      });
      continue;
    }

    const hasLink = Boolean(r.entityType && r.entityId);
    const targetExists = hasLink && (entityIds.get(r.entityType)?.has(r.entityId) ?? true);
    if (!hasLink || !targetExists) {
      orphans.push({
        kind: 'unlinked',
        fileId: r.fileId,
        folder: r.folder,
        relativePath: normalizedRel,
        fileName: r.fileName,
        sizeBytes: r.sizeBytes,
        entityType: r.entityType,
        entityId: r.entityId,
        linkMode: r.linkMode,
        reason: hasLink
          ? `Kopplad till ${r.entityType} (${r.entityId}) som inte längre finns i databasen.`
          : 'Filen saknar koppling till fastighet, ärende, projekt eller dokument.',
      });
    }
  }

  // Scan managed disk folders for unindexed files
  for (const dirEntry of readdirSync(attachmentsDir, { withFileTypes: true })) {
    if (!dirEntry.isDirectory() || !FOLDER_NAME_RE.test(dirEntry.name)) continue;
    const folderDir = join(attachmentsDir, dirEntry.name);
    for (const fileEntry of readdirSync(folderDir, { withFileTypes: true })) {
      if (!fileEntry.isFile() || fileEntry.name.startsWith('.')) continue;
      const rel = `data/attachments/${dirEntry.name}/${fileEntry.name}`;
      if (!indexedPaths.has(rel)) {
        let sizeBytes = 0;
        try {
          sizeBytes = statSync(join(folderDir, fileEntry.name)).size;
        } catch {
          sizeBytes = 0;
        }
        orphans.push({
          kind: 'unindexed_on_disk',
          folder: dirEntry.name,
          relativePath: rel,
          fileName: fileEntry.name,
          sizeBytes,
          linkMode: 'managed',
          reason: 'Filen ligger på disk men saknar post i fastighet.db.',
        });
      }
    }
  }

  return orphans;
}

const SKIPPED_SCAN_DIRS = new Set(['node_modules', '.git', 'app', 'backup', 'dist', '.next', 'runtime']);
const SUPPORTED_SCAN_EXTS = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff',
  '.docx', '.doc', '.xlsx', '.xls', '.csv', '.txt', '.md', '.rtf', '.dwg',
]);

export interface LocalFolderBrowseResult {
  baseRoot: string;
  currentPath: string;
  relativePath: string;
  parentPath: string | null;
  folders: Array<{ name: string; fullPath: string; relativePath: string }>;
}

export function browseLocalFolders(requestedPath?: string, customRoot?: string): LocalFolderBrowseResult {
  const { root } = attachmentsBaseRoot(customRoot);
  const target = requestedPath && requestedPath.trim()
    ? (isAbsolute(requestedPath.trim()) ? resolve(requestedPath.trim()) : resolve(root, requestedPath.trim().replace(/\\/g, '/')))
    : root;
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    throw new Error('Den valda mappen finns inte eller är inte en katalog.');
  }
  const entries = readdirSync(target, { withFileTypes: true })
    .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !SKIPPED_SCAN_DIRS.has(e.name.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  const parent = resolve(target, '..');
  return {
    baseRoot: root,
    currentPath: target,
    relativePath: relative(root, target).replace(/\\/g, '/') || '.',
    parentPath: parent !== target ? parent : null,
    folders: entries.map((e) => {
      const fullPath = join(target, e.name);
      return {
        name: e.name,
        fullPath,
        relativePath: relative(root, fullPath).replace(/\\/g, '/'),
      };
    }),
  };
}

export interface ScannedDiskFile {
  relativePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  modifiedAt: string;
  alreadyLinked: boolean;
  existingFileId?: string;
}

export function scanLocalFolderForDocuments(
  opts: { folderPath: string; includeSubfolders?: boolean; maxFiles?: number; offset?: number },
  customRoot?: string
): { baseRoot: string; scannedDir: string; files: ScannedDiskFile[]; truncated: boolean; nextOffset?: number } {
  const { root } = attachmentsBaseRoot(customRoot);
  const raw = String(opts.folderPath || '').trim() || '.';
  const scannedDir = isAbsolute(raw) ? resolve(raw) : resolve(root, raw.replace(/\\/g, '/'));
  if (!existsSync(scannedDir) || !statSync(scannedDir).isDirectory()) {
    throw new Error('Den valda mappen hittades inte.');
  }
  const includeSubfolders = opts.includeSubfolders !== false;
  const maxFiles = Math.min(5000, Math.max(1, opts.maxFiles ?? 1500));
  const linkedByRel = new Map<string, string>();
  for (const r of readRegistry(customRoot)) {
    linkedByRel.set(r.relativePath.replace(/\\/g, '/'), r.fileId);
  }

  const files: ScannedDiskFile[] = [];
  let truncated = false;
  const offset = Math.max(0, Math.floor(opts.offset || 0));
  let eligible = 0;

  const walk = (dir: string, depth: number) => {
    if (files.length >= maxFiles || depth > 64) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'sv'));
    for (const entry of entries) {
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (entry.name.startsWith('.') || entry.isSymbolicLink()) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!includeSubfolders) continue;
        if (SKIPPED_SCAN_DIRS.has(entry.name.toLowerCase())) continue;
        walk(full, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (lower.startsWith('fastighet.db') || lower === 'fastighet.lock') continue;
      const ext = extname(lower);
      if (!SUPPORTED_SCAN_EXTS.has(ext)) continue;
      const rel = relative(root, full).replace(/\\/g, '/');
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (eligible++ < offset) continue;
      const existingFileId = linkedByRel.get(rel);
      files.push({
        relativePath: rel,
        fileName: entry.name,
        mimeType: guessMimeTypeFromFileName(entry.name),
        sizeBytes: st.size,
        modifiedAt: st.mtime.toISOString(),
        alreadyLinked: Boolean(existingFileId),
        existingFileId,
      });
    }
  };

  walk(scannedDir, 0);
  return { baseRoot: root, scannedDir, files, truncated, ...(truncated && files.length === maxFiles ? {nextOffset:offset + files.length} : {}) };
}
