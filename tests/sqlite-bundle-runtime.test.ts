import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { commitBundleDb, createBundleDb, loadBundleDb, SqliteWriteConflict, withBundleDb } from '../server/sqlite/bundleStore';
import { createLocalSnapshot } from '../server/sqlite/localBackup';
import type { BackupBundle } from '../src/types';
import { ensureDailyLocalSqliteBackup, pruneLocalSqliteBackups, sqliteRoot } from '../server/sqlite/localRuntime';

function sample() {
  return {
    version: 3, app: 'Fastighetssystem', exportedAt: '2021-01-01', counts: {},
    data: {
      propertyOwners: [{ id: 'owner', name: 'Fiktiv ägare' }],
      properties: [
        { id: 'p', ownerId: 'owner', objectNo: '0042', name: 'Exempelhus', address: 'Exempelgatan 1', propertyDesignation: 'Exempel SÄBO' },
        { id: 'p2', propertyCode: 'GODKÄND-1:15' },
      ],
      occupancies: [{ id: 'occ', propertyId: 'p', name: 'Fiktiv mottagning', costCenters: [{ code: '006' }] }],
      projects: [{ id: 'job', propertyId: 'p', contacts: [{ id: 'c', v: 'ok' }], relocations: [] }],
      tasks: [{ id: 't', projectId: 'job', custom: { flag: true } }],
      budgets: [{ year: 2028 }],
      attachments: [{ id: 'a', scope: 'property', parentId: 'p', hint: 'Fiktivt värde' }],
      outcome: { 2028: {} },
      customModule: [{ k: "Fiktiv apostrof ' och svenska ÅÄÖ" }],
    },
  };
}

describe('SQLite för fullständiga FASTIGHETSSYSTEM-backuper', () => {
  it('lagrar alla fält, skiljer mellan beteckning och adress, indexerar relationerna och bevarar objektnummer', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fastighet-bundle-'));
    const file = join(dir, 'fastighet.db');
    try {
      const fixture = sample();
      const backup = fixture as unknown as BackupBundle;
      const report = createBundleDb(file, backup);
      expect(report.notices).toEqual([{ propertyId: 'p', issue: 'activity' }, { propertyId: 'p2', issue: 'normalized' }]);
      expect(fixture.data.properties[0].propertyDesignation).toBe('Exempel SÄBO');
      const restored = loadBundleDb(file);
      expect(restored).toEqual({
        generation: 1,
        bundle: { ...fixture,
          data: { ...fixture.data, properties: [
            { ...fixture.data.properties[0], propertyDesignation: '' },
            { ...fixture.data.properties[1], propertyDesignation: 'GODKÄND 1:15' },
          ] },
        },
      });
      withBundleDb(file, (db) => {
        expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
        expect(db.prepare('SELECT owner_id, object_no, address FROM properties WHERE record_id=?').get('p')).toEqual({
          owner_id: 'owner', object_no: '0042', address: 'Exempelgatan 1',
        });
        expect(db.prepare('SELECT project_id FROM project_tasks WHERE record_id=?').get('t')?.project_id).toBe('job');
      });
      expect(() => createBundleDb(file, backup)).toThrow(/EEXIST/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('blockerar gammal generation, behåller versionsnummer och kan läsa en återställd snapshot', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fastighet-bundle-'));
    const file = join(dir, 'fastighet.db');
    const snapshot = join(dir, 'backup.db');
    try {
      createBundleDb(file, sample() as unknown as BackupBundle);
      const older = loadBundleDb(file);
      const newer = loadBundleDb(file);
      newer.bundle.data.properties![0].name = 'Nytt fiktivt namn';
      newer.bundle.data.projects![0].contacts = [];
      expect(commitBundleDb(file, newer.bundle, newer.generation)).toBe(2);
      older.bundle.data.properties![0].name = 'Inaktuell version';
      expect(() => commitBundleDb(file, older.bundle, older.generation)).toThrow(SqliteWriteConflict);
      withBundleDb(file, (db) => {
        expect(db.prepare('SELECT version FROM properties WHERE record_id=?').get('p')?.version).toBe(2);
        expect(db.prepare('SELECT version FROM properties WHERE record_id=?').get('p2')?.version).toBe(1);
        expect(db.prepare('SELECT COUNT(*) AS n FROM project_contacts').get()?.n).toBe(0);
        createLocalSnapshot(db, snapshot);
        expect(() => createLocalSnapshot(db, snapshot)).toThrow(/EEXIST/);
      });
      expect(loadBundleDb(snapshot).bundle.data.properties![0].name).toBe('Nytt fiktivt namn');
      expect(loadBundleDb(snapshot).bundle.data.projects![0].contacts).toEqual([]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('stänger säkert vid ogiltig eller länkad fil och städar vid misslyckad import', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fastighet-bundle-'));
    const file = join(dir, 'fastighet.db');
    try {
      const invalid = sample();
      invalid.data.occupancies.push(invalid.data.occupancies[0]);
      expect(() => createBundleDb(file, invalid as unknown as BackupBundle)).toThrow(/Dubblett/);
      expect(existsSync(file)).toBe(false);
      writeFileSync(file, 'inte SQLite');
      expect(() => loadBundleDb(file)).toThrow();
      const link = join(dir, 'linked.db');
      symlinkSync(file, link);
      expect(() => loadBundleDb(link)).toThrow(/utan länkar/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('vägrar bindning utanför loopback och direkt körning i OneDrive-mapp', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fastighet-onedrive-'));
    const old = { FASTIGHET_SQLITE_ROOT: process.env.FASTIGHET_SQLITE_ROOT, HOST: process.env.HOST, OneDrive: process.env.OneDrive };
    try {
      process.env.FASTIGHET_SQLITE_ROOT = dir;
      process.env.HOST = '0.0.0.0';
      expect(() => sqliteRoot()).toThrow(/loopback/);
      process.env.HOST = '127.0.0.1';
      process.env.OneDrive = dir;
      expect(() => sqliteRoot()).toThrow(/lokalt/);
    } finally {
      for (const [k,v] of Object.entries(old)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

it('kör skrivningar låsfritt utan att skapa fastighet.lock och städar bort kvarlämnad legacy fastighet.lock', async () => {
  const { withLocalWriteLock } = await import('../server/sqlite/localWriteLock');
  const dir = mkdtempSync(join(tmpdir(), 'fastighet-lock-'));
  const lock = join(dir, 'fastighet.lock');
  try {
    expect(withLocalWriteLock(dir, () => {
      expect(existsSync(lock)).toBe(false);
      return 7;
    })).toBe(7);
    expect(existsSync(lock)).toBe(false);
    // Any leftover legacy fastighet.lock from earlier versions is cleaned up automatically and never blocks writes
    writeFileSync(lock, JSON.stringify({ host: 'annan-dator', pid: 4321, since: Date.now() - 5000, heartbeat: Date.now() - 2000 }));
    expect(withLocalWriteLock(dir, () => true)).toBe(true);
    expect(existsSync(lock)).toBe(false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('sparar högst en återställbar kopia per svensk kalenderdag även utan skrivningar', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fastighet-daily-'));
  const time = new Date('2026-12-13T23:59:00Z');
  try {
    expect(ensureDailyLocalSqliteBackup(dir, time)).toBeNull();
    createBundleDb(join(dir, 'fastighet.db'), sample() as unknown as BackupBundle);
    const first = ensureDailyLocalSqliteBackup(dir, time)!;
    expect(first).toBe(join(dir, 'backup', 'fastighet-2026-12-14.db'));
    expect(ensureDailyLocalSqliteBackup(dir, new Date('2026-12-14T20:00:00Z'))).toBeNull();
    const next = ensureDailyLocalSqliteBackup(dir, new Date('2026-12-14T23:01:00Z'))!;
    expect(next).toBe(join(dir, 'backup', 'fastighet-2026-12-15.db'));
    expect(loadBundleDb(next)).toEqual(loadBundleDb(first));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('behåller 30 svenska kalenderdagar, tre uppdateringskopior och manuella filer', () => {
  const root = mkdtempSync(join(tmpdir(), 'fastighet-30-'));
  try {
    createBundleDb(join(root,'fastighet.db'),sample() as unknown as BackupBundle);
    ensureDailyLocalSqliteBackup(root,new Date('2026-10-01T10:00:00Z'));
    const backup = (s:string) => join(root,'backup','fastighet-'+s+'.db');
    for (const s of ['manuell','2026-10-31','2026-11-01','2026-11-02','2026-11-03','2026-11-04']) {
      if (s === 'manuell') writeFileSync(backup(s), 'fixture');
      else createBundleDb(backup(s+'T10-00-00-000Z-fore-uppdatering'), sample() as unknown as BackupBundle);
    }
    const last=ensureDailyLocalSqliteBackup(root,new Date('2026-11-29T23:15:00Z'));
    expect(existsSync(backup('2026-10-01'))).toBe(false);
    expect(existsSync(backup('manuell'))).toBe(true);
    expect(existsSync(backup('2026-11-01T10-00-00-000Z-fore-uppdatering'))).toBe(false);
    expect(existsSync(backup('2026-11-02T10-00-00-000Z-fore-uppdatering'))).toBe(true);
    expect(last).toBe(backup('2026-11-30'));
    expect(loadBundleDb(last!,true).bundle.data.projects?.[0]?.id).toBe('job');
  } finally { rmSync(root,{recursive:true,force:true}); }
});

it('behåller föregående dagskopia vid exklusivt SQLite-lås och kan försöka igen', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const root = mkdtempSync(join(tmpdir(), 'fastighet-exclusive-'));
  const file = join(root,'fastighet.db');
  try {
    createBundleDb(file,sample() as unknown as BackupBundle);
    const first = ensureDailyLocalSqliteBackup(root,new Date('2026-10-01T10:00:00Z'));
    const later = new Date('2026-12-01T10:00:00Z');
    const other = new DatabaseSync(file);
    try {
      other.exec('BEGIN EXCLUSIVE');
      expect(() => ensureDailyLocalSqliteBackup(root,later)).toThrow(/locked|busy/i);
      expect(existsSync(first!)).toBe(true);
    } finally { other.close(); }
    const next = ensureDailyLocalSqliteBackup(root,later);
    expect(loadBundleDb(next!,true).bundle.data.projects?.[0]?.id).toBe('job');
    expect(existsSync(first!)).toBe(false);
  } finally { rmSync(root,{recursive:true,force:true}); }
}, 20000);


it.each(['', 'inte SQLite'])('ersätter inte en felaktig dagsfil tyst (%j), utan sparar en ny verifierad kopia', (invalid) => {
  const root = mkdtempSync(join(tmpdir(), 'fastighet-daily-invalid-'));
  const file = join(root, 'fastighet.db');
  const earlier = new Date('2026-12-13T10:00:00Z');
  const today = new Date('2026-12-14T10:00:00Z');
  const dir = join(root, 'backup');
  const target = join(dir, 'fastighet-2026-12-14.db');
  try {
    createBundleDb(file, sample() as unknown as BackupBundle);
    const previous = ensureDailyLocalSqliteBackup(root, earlier)!;
    const prevBytes = readFileSync(previous);
    writeFileSync(target, invalid);
    expect(ensureDailyLocalSqliteBackup(root, today)).toBe(target);
    expect(loadBundleDb(target, true)).toEqual(loadBundleDb(file, true));
    expect(readFileSync(previous)).toEqual(prevBytes);
    expect(loadBundleDb(previous, true).bundle.data.projects?.[0]?.id).toBe('job');
    const invalidCopies = readdirSync(dir).filter(name => name.startsWith('fastighet-2026-12-14.db.invalid-'));
    expect(invalidCopies).toHaveLength(1);
    expect(readFileSync(join(dir, invalidCopies[0]), 'utf8')).toBe(invalid);
    const goodBytes = readFileSync(target);
    expect(ensureDailyLocalSqliteBackup(root, today)).toBeNull();
    expect(readFileSync(target)).toEqual(goodBytes);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

it('gallrar inte bort senaste giltiga kopian när nyare dagsfiler är korrupta', () => {
  const root = mkdtempSync(join(tmpdir(), 'fastighet-invalid-prune-'));
  try {
    createBundleDb(join(root, 'fastighet.db'), sample() as unknown as BackupBundle);
    const previous = ensureDailyLocalSqliteBackup(root, new Date('2026-12-13T10:00:00Z'))!;
    const bytes = readFileSync(previous);
    const corrupt = join(root, 'backup', 'fastighet-2026-12-14.db');
    writeFileSync(corrupt, 'inte SQLite');
    expect(pruneLocalSqliteBackups(root, 1, new Date('2026-12-15T10:00:00Z'))).toEqual([]);
    expect(readFileSync(previous)).toEqual(bytes);
    expect(loadBundleDb(previous, true).bundle.data.projects?.[0]?.id).toBe('job');
    expect(readFileSync(corrupt, 'utf8')).toBe('inte SQLite');
  } finally { rmSync(root, {recursive: true, force: true}); }
});


it('bevarar en främmande SQLite-fil och skapar en ny dagsbackup, utan att förväxla okänd schemaversion med korruption', () => {
  const root = mkdtempSync(join(tmpdir(), 'fastighet-daily-foreign-'));
  const day = new Date('2026-12-14T10:00:00Z');
  try {
    createBundleDb(join(root, 'fastighet.db'), sample() as unknown as BackupBundle);
    const previous = ensureDailyLocalSqliteBackup(root, new Date('2026-12-13T10:00:00Z'))!;
    const target = join(root, 'backup', 'fastighet-2026-12-14.db');
    const foreign = new DatabaseSync(target);
    try { foreign.exec('CREATE TABLE unrelated (id INTEGER); INSERT INTO unrelated VALUES (1)'); }
    finally { foreign.close(); }
    const original = readFileSync(target);
    expect(ensureDailyLocalSqliteBackup(root, day)).toBe(target);
    const names = readdirSync(join(root, 'backup')).filter(n => n.startsWith('fastighet-2026-12-14.db.invalid-'));
    expect(names).toHaveLength(1);
    expect(readFileSync(join(root, 'backup', names[0]))).toEqual(original);
    const future = new DatabaseSync(target);
    try { future.exec('PRAGMA user_version=2'); } finally { future.close(); }
    const futureBytes = readFileSync(target);
    expect(() => ensureDailyLocalSqliteBackup(root, day)).toThrow(/databasversion/);
    expect(readFileSync(target)).toEqual(futureBytes);
    expect(existsSync(previous)).toBe(true);
  } finally { rmSync(root, {recursive: true, force: true}); }
});

it('flyttar inte en giltig dagsbackup som tillfälligt är exklusivt låst', () => {
  const root = mkdtempSync(join(tmpdir(), 'fastighet-daily-target-locked-'));
  const day = new Date('2026-12-14T10:00:00Z');
  try {
    createBundleDb(join(root, 'fastighet.db'), sample() as unknown as BackupBundle);
    const target = ensureDailyLocalSqliteBackup(root, day)!;
    const bytes = readFileSync(target);
    const lock = new DatabaseSync(target);
    try {
      lock.exec('BEGIN EXCLUSIVE');
      expect(() => ensureDailyLocalSqliteBackup(root, day)).toThrow(/locked|busy/i);
      expect(readdirSync(join(root, 'backup'))).toEqual(['fastighet-2026-12-14.db']);
    } finally { lock.close(); }
    expect(readFileSync(target)).toEqual(bytes);
    expect(ensureDailyLocalSqliteBackup(root, day)).toBeNull();
  } finally { rmSync(root, {recursive: true, force: true}); }
}, 20000);

it('behåller tidigare återställbar backup när den nya lokala kopian saknar förväntad tabell', () => {
  const root = mkdtempSync(join(tmpdir(), 'fastighet-daily-bad-source-'));
  const file = join(root, 'fastighet.db');
  try {
    createBundleDb(file, sample() as unknown as BackupBundle);
    const previous = ensureDailyLocalSqliteBackup(root, new Date('2026-12-13T10:00:00Z'))!;
    const bytes = readFileSync(previous);
    withBundleDb(file, db => db.exec('DROP TABLE project_tasks'));
    expect(() => ensureDailyLocalSqliteBackup(root, new Date('2026-12-14T10:00:00Z'), 1)).toThrow(/återställas/);
    expect(readFileSync(previous)).toEqual(bytes);
    expect(loadBundleDb(previous, true).bundle.data.projects?.[0]?.id).toBe('job');
  } finally { rmSync(root, {recursive: true, force: true}); }
});

it('reparerar en syntetisk team-dagskopia och lämnar lokala användare och importfiler utanför teamkopian', () => {
  const root = mkdtempSync(join(tmpdir(), 'fastighet-daily-team-'));
  const originalArchive = process.env.FASTIGHET_TEAM_ARCHIVE;
  process.env.FASTIGHET_TEAM_ARCHIVE = join(root, 'synthetic-team');
  try {
    const fixture = sample() as unknown as BackupBundle;
    fixture.data.users = [{ id: 'synthetic-user' }] as unknown as BackupBundle['data']['users'];
    fixture.data.importFiles = [{ id: 'synthetic-import' }] as unknown as BackupBundle['data']['importFiles'];
    const file = join(root, 'fastighet.db');
    createBundleDb(file, fixture);
    const earlier = ensureDailyLocalSqliteBackup(root, new Date('2026-12-13T10:00:00Z'))!;
    const folder = join(root, 'synthetic-team', 'backup');
    const target = join(folder, 'fastighet-2026-12-14.db');
    writeFileSync(target, '');
    expect(ensureDailyLocalSqliteBackup(root, new Date('2026-12-14T10:00:00Z'))).toBe(target);
    expect(loadBundleDb(target, true).bundle.data.users).toEqual([]);
    expect(loadBundleDb(target, true).bundle.data.importFiles).toEqual([]);
    expect(loadBundleDb(file, true).bundle.data.users).toHaveLength(1);
    expect(loadBundleDb(file, true).bundle.data.importFiles).toHaveLength(1);
    expect(loadBundleDb(earlier, true).bundle.data.projects?.[0]?.id).toBe('job');
    expect(readdirSync(folder).filter(n => n.startsWith('fastighet-2026-12-14.db.invalid-'))).toHaveLength(1);
  } finally {
    if (originalArchive === undefined) delete process.env.FASTIGHET_TEAM_ARCHIVE;
    else process.env.FASTIGHET_TEAM_ARCHIVE = originalArchive;
    rmSync(root, {recursive: true, force: true});
  }
});
