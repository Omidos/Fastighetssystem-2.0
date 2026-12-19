import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { commitBundleDb, createBundleDb, loadBundleDb, SqliteWriteConflict, withBundleDb } from '../server/sqlite/bundleStore';
import { createLocalSnapshot } from '../server/sqlite/localBackup';
import type { BackupBundle } from '../src/types';
import { ensureDailyLocalSqliteBackup, sqliteRoot } from '../server/sqlite/localRuntime';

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
      writeFileSync(backup(s==='manuell'?s:s+'T10-00-00-000Z-fore-uppdatering'),'fixture');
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
