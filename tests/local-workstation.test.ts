import { afterEach, expect, it } from 'vitest';
import { existsSync, mkdtempSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LocalRecordStore } from '../server/sqlite/localRecordStore';
import { OneDriveEventSyncManager } from '../server/sqlite/oneDriveEventSync';
import { SyncReceipts } from '../server/sqlite/syncReceipts';
import { LocalKnowledge } from '../server/sqlite/localKnowledge';
import { createBundleDb, loadBundleDb } from '../server/sqlite/bundleStore';
import { pruneLocalSqliteBackups } from '../server/sqlite/localRuntime';
import type { BackupBundle } from '../src/types';

const roots: string[] = [];
function folder() {
  const root = mkdtempSync(join(tmpdir(), 'fastighet-local-test-'));
  roots.push(root);
  return root;
}
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

async function workstation(team: string, name: string) {
  const dir = folder();
  const store = new LocalRecordStore(join(dir, 'work.db'));
  store.ensureInitialized({
    version: 3, app: 'Fastighetssystem', counts: {}, exportedAt: new Date().toISOString(),
    data: { properties: [{ id: 'p', name: 'Test' }], users: [{ id: 'u', passwordHash: 'synthetic' }] },
  } as unknown as BackupBundle);
  const options = { localStateDir: dir, store, defaultUserName: name };
  const sync = new OneDriveEventSyncManager(options);
  await sync.updateConfig({ syncDir: team, enabled: true, userName: name });
  const edit = (value: string, ts: string) => {
    const payload = { name: value };
    store.patchRecord('properties','p',payload,name,{timestamp:ts});
    sync.emitLocalEvent({ op:'patch', table:'properties', recordId:'p', baseVersion:1, payload, ts, by:name });
  };
  return { dir, store, sync, options, edit };
}

it('converges on the same field across simultaneous edits and restart', { timeout: 30_000 }, async () => {
  const team = folder();
  const a = await workstation(team,'A'), b = await workstation(team,'B');
  a.edit('First','2026-01-01T10:00:00.000Z');
  b.edit('Second','2026-01-01T10:00:01.000Z');
  const restarted = new OneDriveEventSyncManager(b.options);
  expect((await restarted.scanOnce()).conflictCount).toBe(1);
  expect((await a.sync.scanOnce()).conflictCount).toBe(1);
  for (const client of [a,b]) expect(client.store.getRecord('properties','p')?.record.name).toBe('Second');
  expect((await restarted.scanOnce()).appliedCount).toBe(0);
});

it('does not rewrite state on idle scans or copy local accounts to the team', { timeout: 30_000 }, async () => {
  const team = folder();
  const a = await workstation(team,'A');
  a.edit('A',new Date().toISOString());
  const file = join(a.dir,'sync_state.json');
  utimesSync(file,1000,1000);
  for(let i=0;i<20;i++) await a.sync.scanOnce();
  expect(statSync(file).mtimeMs).toBe(1000000);
  const base = join(team,'base','fastighet-base.db');
  expect(loadBundleDb(base).bundle.data.users).toEqual([]);
  expect(existsSync(join(team,'sync-receipts.db'))).toBe(false);
  expect(readdirSync(join(team,'events'))).toHaveLength(1);
});

it('keeps unsynced edits when a peer publishes a baseline and refuses a failed recovery copy', { timeout: 30_000 }, async () => {
  const team = folder();
  const a = await workstation(team,'A'), b = await workstation(team,'B');
  await a.sync.compactSnapshot();
  b.edit('Keep', new Date().toISOString());
  const blocked = join(b.dir,'backups');
  writeFileSync(blocked,'unavailable');
  expect((await b.sync.scanOnce()).error).toMatch(/säkerhetskopia/);
  expect(b.store.getRecord('properties','p')?.record.name).toBe('Keep');
  rmSync(blocked);
  expect((await b.sync.scanOnce()).error).toBeUndefined();
  expect(b.store.getRecord('properties','p')?.record.name).toBe('Keep');
});

it('retains the first receipt after 10001 events and a restart', () => {
  const file = join(folder(),'receipts.db');
  const index = new SyncReceipts(file,[]);
  for(let i=0;i<10001;i++) index.add(String(i));
  index.flush();
  expect(new SyncReceipts(file,[]).ids.has('0')).toBe(true);
});

it('expires only disposable import text, preserving folder settings', () => {
  const file = join(folder(),'index.db');
  const k = new LocalKnowledge(file);
  k.watchFolder('examples',true);
  k.saveImportCache('sample','v1','a'.repeat(64),'test','ocr');
  k.close();
  const db = new DatabaseSync(file);
  db.exec('UPDATE cache_expiry SET saved=0');
  db.close();
  const reopened = new LocalKnowledge(file);
  expect(reopened.importCache('sample','v1')).toBeUndefined();
  expect(reopened.watchedFolders()).toHaveLength(1);
  reopened.close();
});

it('never prunes manual or pre-update copies as daily files', () => {
  const dir = folder(), backup = join(dir,'backup');
  mkdirSync(backup);
  for(const name of ['manual','2026-01-01T10-00-00-000Z-fore-uppdatering','2026-01-02','2026-01-03']) {
    const file = join(backup,'fastighet-'+name+'.db');
    if (name === 'manual' || name.includes('fore-uppdatering')) writeFileSync(file, 'test');
    else createBundleDb(file, {
      app: 'Fastighetssystem', version: 3, exportedAt: '2026-01-01', counts: {},
      data: { properties: [{ id: 'p', name: 'Fiktivt test' }] },
    } as unknown as BackupBundle);
  }
  expect(pruneLocalSqliteBackups(dir,1)).toEqual(['fastighet-2026-01-02.db']);
});

it('rejects mismatched snapshot metadata without replacing local records', { timeout: 30_000 }, async () => {
  const team = folder();
  const a = await workstation(team,'A'), b = await workstation(team,'B');
  a.edit('After',new Date().toISOString());
  await a.sync.compactSnapshot();
  const meta = join(team,'base','snapshot-meta.json');
  writeFileSync(meta,JSON.stringify({snapshotId:'fault',clientId:'other',sha256:'bad'}));
  expect((await b.sync.scanOnce()).error).toMatch(/matchande/);
  expect(b.store.getRecord('properties','p')?.record.name).toBe('Test');
});

it('keeps new local account updates out of shared event files', { timeout: 30_000 }, async () => {
  const team = folder();
  const a = await workstation(team,'A');
  const sent = a.sync.emitLocalEvent({op:'patch',table:'users',recordId:'u',baseVersion:1,payload:{name:'Example'}});
  expect(sent.writtenToSyncDir).toBe(false);
  expect(readdirSync(join(team,'events'))).toHaveLength(0);
});
