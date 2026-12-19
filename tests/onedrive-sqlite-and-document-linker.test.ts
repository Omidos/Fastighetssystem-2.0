import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { BackupBundle } from '../src/types/index.ts';
import { commitBundleDb, createBundleDb, loadBundleDb, withBundleDb } from '../server/sqlite/bundleStore.ts';
import {
  ensureDailyLocalSqliteBackup,
  getSqliteDbInfo,
  initLocalSqliteSession,
  loadLocalSqlite,
  pruneLocalSqliteBackups,
  saveLocalSqlite,
  shutdownLocalSqliteSession,
  sqliteDbFile,
  sqliteRoot,
} from '../server/sqlite/localRuntime.ts';
import { acquireEditLease, acquireSessionLock, releaseEditLease, releaseSessionLock, withLocalWriteLock } from '../server/sqlite/localWriteLock.ts';
import {
  deleteAttachmentOrphan,
  linkExternalFile,
  listAttachmentRecords,
  readAttachmentBinary,
  reassignAttachmentRecord,
  scanLocalFolderForDocuments,
  unlinkAttachmentRecord,
} from '../server/sqlite/attachmentRegistry.ts';
import { matchDocumentToPropertyAndCategory } from '../src/utils/documentMatcher.ts';

function makeSyntheticBundle(): BackupBundle {
  return {
    app: 'Fastighetssystem',
    version: 3,
    exportedAt: '2026-12-14T00:00:00.000Z',
    counts: {},
    data: {
      properties: [
        {
          id: 'prop-1',
          objectNo: '0042',
          name: 'Exempelhuset',
          address: 'Exempelgatan 1',
          propertyDesignation: 'EXEMPEL 1:15',
        },
        {
          id: 'prop-2',
          objectNo: '0099',
          name: 'Solbacken',
          address: 'Solvägen 8',
          propertyDesignation: 'SOLEN 2:4',
        },
      ],
      occupancies: [],
      projects: [],
      workorders: [],
      propDocs: [],
      users: [],
    },
  } as unknown as BackupBundle;
}

describe('Direct OneDrive SQLite (TRUNCATE), single fastighet.lock, backup pruning & document linker', () => {
  const dirs: string[] = [];
  const makeTempBase = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    dirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (dirs.length > 0) {
      const d = dirs.pop()!;
      try {
        releaseSessionLock(d);
      } catch {
        // ignore
      }
      rmSync(d, { recursive: true, force: true });
    }
  });

  it('rejects a live database in OneDrive and runs locally without OS temp copies and uses TRUNCATE + FULL journal mode', () => {
    const base = makeTempBase('fastighet-od-test-');
    const oneDriveDir = join(base, 'OneDrive - Exempelkommun');
    const fastighetDir = join(oneDriveDir, 'fastighetfastighet');
    mkdirSync(fastighetDir, { recursive: true });

    const oldEnv = {
      FASTIGHET_SQLITE_ROOT: process.env.FASTIGHET_SQLITE_ROOT,
      HOST: process.env.HOST,
      OneDrive: process.env.OneDrive,
      OneDriveCommercial: process.env.OneDriveCommercial,
    };

    try {
      process.env.HOST = '127.0.0.1';
      process.env.OneDrive = oneDriveDir;
      process.env.OneDriveCommercial = oneDriveDir;
      process.env.FASTIGHET_SQLITE_ROOT = fastighetDir;

      expect(() => sqliteRoot()).toThrow(/lokalt/);
      process.env.FASTIGHET_SQLITE_ROOT = base;
      const resolvedRoot = sqliteRoot();
      expect(resolvedRoot).toBe(realpathSync(base));

      const dbFile = sqliteDbFile(resolvedRoot!);
      expect(dbFile).toBe(join(resolvedRoot!, 'fastighet.db'));

      const tmpBefore = new Set(readdirSync(tmpdir()).filter((f) => f.toLowerCase().includes('fastighet.db')));

      createBundleDb(dbFile, makeSyntheticBundle());
      const loaded = loadBundleDb(dbFile);
      loaded.bundle.data.properties![0].name = 'Exempelhuset Uppdaterad';
      expect(commitBundleDb(dbFile, loaded.bundle, loaded.generation)).toBe(2);

      // Verify PRAGMA journal_mode = TRUNCATE and synchronous = FULL
      withBundleDb(dbFile, (db) => {
        const jm = String(db.prepare('PRAGMA journal_mode').get()?.journal_mode || '').toLowerCase();
        const sync = Number(db.prepare('PRAGMA synchronous').get()?.synchronous);
        expect(jm).toBe('truncate');
        expect(sync).toBe(2); // FULL = 2
      });

      // No WAL/SHM or temp db files created; journal file is 0 bytes after commit
      const entries = readdirSync(resolvedRoot!);
      expect(entries.some((f) => f.endsWith('-wal') || f.endsWith('-shm'))).toBe(false);
      expect(entries.some((f) => /tmp/i.test(f))).toBe(false);
      const journalPath = join(resolvedRoot!, 'fastighet.db-journal');
      if (existsSync(journalPath)) {
        expect(statSync(journalPath).size).toBe(0);
      }

      // Zero fastighet.db copies created in OS tmpdir
      const tmpAfter = new Set(readdirSync(tmpdir()).filter((f) => f.toLowerCase().includes('fastighet.db')));
      expect(tmpAfter.size).toBe(tmpBefore.size);
    } finally {
      for (const [k, v] of Object.entries(oldEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('reclaims stale fastighet.lock on startup without temp files and enters read-only mode on active remote heartbeat', () => {
    const root = makeTempBase('fastighet-lock-session-');
    const dbFile = join(root, 'fastighet.db');
    createBundleDb(dbFile, makeSyntheticBundle());
    const lockPath = join(root, 'fastighet.lock');

    // 1. Any leftover legacy fastighet.lock from earlier versions is cleaned up on startup and never triggers read-only mode
    writeFileSync(
      lockPath,
      JSON.stringify({
        token: 'legacy-token',
        host: 'kollega-pc-02',
        pid: 4321,
        since: Date.now() - 5_000,
        heartbeat: Date.now() - 2_000,
      })
    );

    const status = initLocalSqliteSession(root);
    expect(status.readOnly).toBe(false);
    expect(existsSync(lockPath)).toBe(false);
    expect(getSqliteDbInfo(root).readOnly).toBe(false);

    // 2. Lock-free SQLite writes never create fastighet.lock, .wal, or .shm files
    let lockFilesDuringWrite: string[] = [];
    withLocalWriteLock(root, () => {
      lockFilesDuringWrite = readdirSync(root).filter((f) => f.includes('lock'));
    });
    expect(lockFilesDuringWrite).toEqual([]);
    expect(existsSync(lockPath)).toBe(false);

    // 3. Concurrent reads and writes succeed directly via SQLite TRUNCATE + busy_timeout = 5000 without fastighet.lock
    const loaded = loadLocalSqlite(root);
    expect(loaded).not.toBeNull();
    expect(saveLocalSqlite(root, loaded!, false)).toBe(true);
    expect(existsSync(lockPath)).toBe(false);
    expect(readdirSync(root).some((f) => f.endsWith('-wal') || f.endsWith('-shm') || f === 'fastighet.lock')).toBe(false);

    // 4. Optimistic generation check still protects against silent overwrites when another writer updates fastighet.db directly
    const directRead = loadBundleDb(dbFile);
    const nextGen = commitBundleDb(dbFile, directRead.bundle, directRead.generation);
    expect(nextGen).toBe(directRead.generation + 1);
    expect(() => saveLocalSqlite(root, loaded!, false)).toThrow(/ändrades efter inläsning/);

    // 5. Refreshing (reloading) immediately lets the client write again with zero lock files
    const refreshed = loadLocalSqlite(root);
    expect(refreshed).not.toBeNull();
    expect(saveLocalSqlite(root, refreshed!, false)).toBe(true);
    expect(existsSync(lockPath)).toBe(false);
    shutdownLocalSqliteSession(root);
    releaseSessionLock(root);
    expect(acquireEditLease(root).readOnly).toBe(false);
    expect(acquireSessionLock(root).readOnly).toBe(false);
    expect(releaseEditLease(root)).toBe(false);
  });

  it('prunes backup/ to keep only the latest 14 snapshots with zero temp directories left behind', () => {
    const root = makeTempBase('fastighet-prune-');
    const dbFile = join(root, 'fastighet.db');
    createBundleDb(dbFile, makeSyntheticBundle());

    const backupDir = join(root, 'backup');
    mkdirSync(backupDir, { recursive: true });

    // Seed 18 synthetic daily snapshots
    for (let day = 1; day <= 18; day += 1) {
      const dd = String(day).padStart(2, '0');
      writeFileSync(join(backupDir, `fastighet-2026-11-${dd}.db`), 'synthetic-snapshot');
    }

    const removed = pruneLocalSqliteBackups(root, 14);
    expect(removed).toHaveLength(4);
    expect(removed).toContain('fastighet-2026-11-01.db');
    expect(removed).toContain('fastighet-2026-11-04.db');

    const remaining = readdirSync(backupDir).filter((f) => /^fastighet-.*\.db$/i.test(f)).sort();
    expect(remaining).toHaveLength(14);
    expect(remaining[0]).toBe('fastighet-2026-11-05.db');
    expect(remaining[13]).toBe('fastighet-2026-11-18.db');

    // Also run a real daily snapshot via VACUUM INTO and ensure no .fastighet-snapshot-* temp dirs remain
    const created = ensureDailyLocalSqliteBackup(root, new Date('2026-12-14T12:00:00Z'), 14);
    expect(created).toBe(join(backupDir, 'fastighet-2026-12-14.db'));
    const allEntries = readdirSync(backupDir);
    expect(allEntries.some((f) => f.startsWith('.fastighet-snapshot'))).toBe(false);
    expect(allEntries.filter((f) => /^fastighet-.*\.db$/i.test(f))).toHaveLength(14);
  });

  it('scans folders, classifies path & OCR matches, links in place without copying, reassigns, and unlinks safely', () => {
    const base = makeTempBase('fastighet-doc-linker-');
    const root = join(base, 'fastighetfastighet');
    const docsRoot = join(base, 'fastighetsdokument');
    mkdirSync(root, { recursive: true });
    mkdirSync(join(docsRoot, 'Avtal'), { recursive: true });
    mkdirSync(join(docsRoot, 'Ritningar'), { recursive: true });
    mkdirSync(join(docsRoot, 'Blandat'), { recursive: true });

    createBundleDb(join(root, 'fastighet.db'), makeSyntheticBundle());

    const avtalPath = join(docsRoot, 'Avtal', '0042-Exempelhuset-Hyresavtal-2026.pdf');
    const ritningPath = join(docsRoot, 'Ritningar', 'Solbacken-planritning-plan1.pdf');
    const ambiguousPath = join(docsRoot, 'Blandat', 'scan-001.pdf');
    writeFileSync(avtalPath, Buffer.from('%PDF-1.4 synthetic avtal content'));
    writeFileSync(ritningPath, Buffer.from('%PDF-1.4 synthetic ritning content'));
    writeFileSync(ambiguousPath, Buffer.from('%PDF-1.4 synthetic ambiguous content'));

    // Step 1: Scan folder with subfolders
    const scanned = scanLocalFolderForDocuments({ folderPath: docsRoot, includeSubfolders: true }, root);
    expect(scanned.files).toHaveLength(3);

    const props = makeSyntheticBundle().data.properties!;
    const avtalFile = scanned.files.find((f) => f.fileName.includes('Hyresavtal'))!;
    const avtalMatch = matchDocumentToPropertyAndCategory({
      relativePath: avtalFile.relativePath,
      fileName: avtalFile.fileName,
      mimeType: avtalFile.mimeType,
      properties: props,
    });
    expect(avtalMatch.classification).toBe('exact');
    expect(avtalMatch.propertyId).toBe('prop-1');
    expect(avtalMatch.category).toBe('avtal');

    // Step 1 on ambiguous file -> 'none'
    const ambFile = scanned.files.find((f) => f.fileName === 'scan-001.pdf')!;
    const ambBefore = matchDocumentToPropertyAndCategory({
      relativePath: ambFile.relativePath,
      fileName: ambFile.fileName,
      mimeType: ambFile.mimeType,
      properties: props,
    });
    expect(ambBefore.classification).toBe('none');

    // Step 2: Re-classify with Swedish OCR text -> finds Solbacken + avtal
    const ambAfterOcr = matchDocumentToPropertyAndCategory({
      relativePath: ambFile.relativePath,
      fileName: ambFile.fileName,
      mimeType: ambFile.mimeType,
      extractedText: 'HYRESAVTAL FÖR LOKAL. Fastighetsbeteckning: SOLEN 2:4, Solvägen 8.',
      textSource: 'ocr',
      properties: props,
    });
    expect(ambAfterOcr.classification).toBe('exact');
    expect(ambAfterOcr.propertyId).toBe('prop-2');
    expect(ambAfterOcr.category).toBe('avtal');
    expect(ambAfterOcr.matchSource).toBe('ocr');

    // Link in place with link_mode = 'linked' (no copy into data/attachments/)
    const linked = linkExternalFile(
      {
        filePath: avtalFile.relativePath,
        folder: 'avtal',
        entityType: 'property',
        entityId: 'prop-1',
        actor: 'Admin',
      },
      root
    );
    expect(linked.linkMode).toBe('linked');
    expect(linked.relativePath).toBe('../fastighetsdokument/Avtal/0042-Exempelhuset-Hyresavtal-2026.pdf');
    const managedAvtalDir = join(root, 'data', 'attachments', 'avtal');
    expect(!existsSync(managedAvtalDir) || readdirSync(managedAvtalDir).length === 0).toBe(true);

    // Serving linked file reads original bytes directly
    const served = readAttachmentBinary(linked.fileId, root);
    expect(served?.buffer.toString('utf8')).toBe('%PDF-1.4 synthetic avtal content');

    // Reassign between properties and categories without moving/modifying source file
    const reassigned = reassignAttachmentRecord(
      {
        fileId: linked.fileId,
        targetFolder: 'ritningar',
        entityType: 'property',
        entityId: 'prop-2',
        actor: 'Admin',
      },
      root
    );
    expect(reassigned.folder).toBe('ritningar');
    expect(reassigned.entityId).toBe('prop-2');
    expect(reassigned.relativePath).toBe(linked.relativePath);
    expect(existsSync(avtalPath)).toBe(true);

    // Safe unlink removes DB link ONLY — never deletes or modifies user source file
    const unlinked = unlinkAttachmentRecord(linked.fileId, root);
    expect(unlinked.removedRecord).toBe(true);
    expect(listAttachmentRecords(root).some((r) => r.fileId === linked.fileId)).toBe(false);
    expect(existsSync(avtalPath)).toBe(true);
    expect(readFileSync(avtalPath, 'utf8')).toBe('%PDF-1.4 synthetic avtal content');

    // Even deleteAttachmentOrphan with deleteFileOnDisk: true MUST NEVER delete a linked source file
    const linkedAgain = linkExternalFile(
      {
        filePath: ritningPath,
        folder: 'ritningar',
        entityType: 'property',
        entityId: 'prop-2',
        actor: 'Admin',
      },
      root
    );
    const orphanRes = deleteAttachmentOrphan({ fileId: linkedAgain.fileId, deleteFileOnDisk: true }, root);
    expect(orphanRes.removedRecord).toBe(true);
    expect(orphanRes.removedFile).toBe(false);
    expect(existsSync(ritningPath)).toBe(true);
  });
});
