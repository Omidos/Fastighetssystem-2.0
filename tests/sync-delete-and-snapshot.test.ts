import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { BackupBundle } from '../src/types/index.ts';
import { diffLegacyBundleToSyncEvents } from '../server/sqlite/legacySyncDiff.ts';
import { LocalRecordStore } from '../server/sqlite/localRecordStore.ts';
import { OneDriveEventSyncManager } from '../server/sqlite/oneDriveEventSync.ts';
import { commitBundleDb, createBundleDb } from '../server/sqlite/bundleStore.ts';
import { checkExternalLocalSqliteUpdate, loadLocalSqlite } from '../server/sqlite/localRuntime.ts';

function makeProperties(count: number) {
  return Array.from({ length: count }, (_, idx) => ({
    id: `prop-${idx + 1}`,
    objectNo: String(1000 + idx + 1),
    name: `Lokal ${idx + 1}`,
    address: `Testgatan ${idx + 1}`,
    propertyDesignation: `TEST ${idx + 1}:1`,
    archived: false,
    updatedAt: '2026-12-18T10:00:00.000Z',
    updatedBy: 'Omid',
  }));
}

function makeBundle(propertyCount: number, userHash = 'hash-default'): BackupBundle {
  return {
    app: 'Fastighetssystem',
    version: 3,
    exportedAt: '2026-12-18T10:00:00.000Z',
    counts: {},
    data: {
      properties: makeProperties(propertyCount),
      occupancies: [],
      projects: [
        {
          id: 'proj-1',
          propertyId: 'prop-1',
          name: 'Takrenovering',
          status: 'Pågående',
          updatedAt: '2026-12-18T10:00:00.000Z',
          updatedBy: 'Omid',
        },
      ],
      users: [
        {
          id: 'usr-admin',
          name: 'Admin',
          role: 'admin',
          active: true,
          passwordHash: userHash,
        },
      ],
    },
  } as unknown as BackupBundle;
}

describe('Sync delete propagation, baseline snapshot adoption & Local AI network isolation', () => {
  const tempDirs: string[] = [];
  const managers: OneDriveEventSyncManager[] = [];

  const makeTempDir = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (managers.length > 0) {
      managers.pop()!.stop();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('emits create, patch, and delete events across properties and projects while excluding users & secrets', () => {
    const before = makeBundle(113, 'secret-a').data as unknown as Record<string, unknown>;
    const after = makeBundle(98, 'secret-b').data as unknown as Record<string, unknown>;
    // Also remove proj-1 and edit prop-1
    after.projects = [];
    (after.properties as Array<Record<string, unknown>>)[0].name = 'Lokal 1 Uppdaterad';
    (after.properties as Array<Record<string, unknown>>)[0].passwordHash = 'must-strip';

    const events = diffLegacyBundleToSyncEvents(before, after, () => 2, 'Omid');

    const propDeletes = events.filter((e) => e.table === 'properties' && e.op === 'delete');
    expect(propDeletes).toHaveLength(15);
    expect(propDeletes.map((e) => e.recordId)).toContain('prop-99');
    expect(propDeletes.map((e) => e.recordId)).toContain('prop-113');

    const projDeletes = events.filter((e) => e.table === 'projects' && e.op === 'delete');
    expect(projDeletes).toHaveLength(1);
    expect(projDeletes[0].recordId).toBe('proj-1');

    const propPatch = events.find((e) => e.table === 'properties' && e.op === 'patch' && e.recordId === 'prop-1');
    expect(propPatch).toBeDefined();
    expect(propPatch?.payload.name).toBe('Lokal 1 Uppdaterad');
    expect(propPatch?.payload.passwordHash).toBeUndefined();

    // Users table must never be emitted over OneDrive sync
    expect(events.some((e) => e.table === 'users')).toBe(false);
  });

  it('automatically syncs colleague from 113 to 98 properties when Admin publishes a clean baseline snapshot (preserving colleague local users)', async () => {
    const sharedSyncDir = makeTempDir('fastighet-shared-sync-');
    const adminLocalDir = makeTempDir('fastighet-admin-local-');
    const colleagueLocalDir = makeTempDir('fastighet-colleague-local-');

    // Admin has already cleaned down to 98 properties locally
    const adminStore = new LocalRecordStore(join(adminLocalDir, 'fastighet.db'));
    adminStore.ensureInitialized(makeBundle(98, 'admin-local-hash'));

    // Colleague is stuck on 113 properties with their own local user passwordHash
    const colleagueStore = new LocalRecordStore(join(colleagueLocalDir, 'fastighet.db'));
    colleagueStore.ensureInitialized(makeBundle(113, 'colleague-private-hash'));

    const adminSync = new OneDriveEventSyncManager({
      localStateDir: adminLocalDir,
      store: adminStore,
      defaultUserName: 'Omid',
    });
    const colleagueSync = new OneDriveEventSyncManager({
      localStateDir: colleagueLocalDir,
      store: colleagueStore,
      defaultUserName: 'Kollega',
    });
    managers.push(adminSync, colleagueSync);

    await adminSync.updateConfig({ syncDir: sharedSyncDir, userName: 'Omid', enabled: true });
    await colleagueSync.updateConfig({ syncDir: sharedSyncDir, userName: 'Kollega', enabled: true });

    // Confirm colleague still has 113 before snapshot publish
    expect(colleagueStore.listRecords('properties', 500)).toHaveLength(113);

    // Admin clicks "Publicera nuläge till kollegor" (compactSnapshot)
    const compact = await adminSync.compactSnapshot();
    expect(compact.ok).toBe(true);
    expect(existsSync(join(sharedSyncDir, 'base', 'snapshot-meta.json'))).toBe(true);

    // Colleague scans once -> automatically pulls 98-property baseline snapshot!
    const scan = await colleagueSync.scanOnce();
    expect(scan.appliedCount).toBeGreaterThanOrEqual(1);
    expect(colleagueStore.listRecords('properties', 500)).toHaveLength(98);

    // Colleague's local user passwordHash MUST remain untouched
    const colleagueUsers = colleagueStore.readFullBundle().bundle.data.users as unknown as Array<Record<string, unknown>>;
    expect(colleagueUsers[0].passwordHash).toBe('colleague-private-hash');

    // Second scan is idempotent (0 new changes)
    const rescan = await colleagueSync.scanOnce();
    expect(rescan.appliedCount).toBe(0);
  });

  it('detects direct external updates to fastighet.db on disk without false positives', () => {
    const dir = makeTempDir('fastighet-direct-sqlite-');
    const dbFile = join(dir, 'fastighet.db');
    createBundleDb(dbFile, makeBundle(113), false);

    // Load baseline (113 properties, gen 1)
    const initial = loadLocalSqlite(dir);
    expect(initial?.data.properties).toHaveLength(113);
    expect(checkExternalLocalSqliteUpdate(dir).updated).toBe(false);

    // Simulate OneDrive updating fastighet.db from colleague (98 properties, gen 2)
    commitBundleDb(dbFile, makeBundle(98), 1);
    // Ensure mtime advances even on fast filesystems
    const future = new Date(Date.now() + 2000);
    utimesSync(dbFile, future, future);

    const detected = checkExternalLocalSqliteUpdate(dir);
    expect(detected.updated).toBe(true);
    expect(detected.generation).toBe(2);
    expect(detected.bundle?.data.properties).toHaveLength(98);

    // Subsequent poll with no changes returns updated: false
    expect(checkExternalLocalSqliteUpdate(dir).updated).toBe(false);
  });


  it('prevents zombie resurrection via tombstones, creates pre-snapshot recovery backup, and reports post-purge edits as conflicts', async () => {
    const sharedSyncDir = makeTempDir('fastighet-purge-tombstone-sync-');
    const adminLocalDir = makeTempDir('fastighet-purge-admin-');
    const colleagueLocalDir = makeTempDir('fastighet-purge-colleague-');

    const adminStore = new LocalRecordStore(join(adminLocalDir, 'fastighet.db'));
    adminStore.ensureInitialized(makeBundle(10, 'admin-hash'));
    const colleagueStore = new LocalRecordStore(join(colleagueLocalDir, 'fastighet.db'));
    colleagueStore.ensureInitialized(makeBundle(10, 'colleague-hash'));

    const adminSync = new OneDriveEventSyncManager({
      localStateDir: adminLocalDir,
      store: adminStore,
      defaultUserName: 'Omid',
    });
    const colleagueSync = new OneDriveEventSyncManager({
      localStateDir: colleagueLocalDir,
      store: colleagueStore,
      defaultUserName: 'Kollega',
    });
    managers.push(adminSync, colleagueSync);

    await adminSync.updateConfig({ syncDir: sharedSyncDir, userName: 'Omid', enabled: true });
    await colleagueSync.updateConfig({ syncDir: sharedSyncDir, userName: 'Kollega', enabled: true });

    // Admin permanently purges prop-10 and publishes coordinated archive-purge snapshot
    const purgeTs = '2026-12-18T12:00:00.000Z';
    adminStore.deleteRecord('properties', 'prop-10', 'Omid', { timestamp: purgeTs });
    adminSync.emitLocalEvent({
      op: 'delete',
      table: 'properties',
      recordId: 'prop-10',
      baseVersion: 1,
      payload: {},
      by: 'Omid',
      ts: purgeTs,
    });
    const compact = await adminSync.compactSnapshot({
      reason: 'archive-purge',
      summary: 'Samordnad arkivrensning (1 post)',
      skipPreScan: true,
    });
    expect(compact.snapshotId).toMatch(/^snap-/);

    // Simulate a late-arriving pre-purge patch lingering in OneDrive events/ (older than purgeTs)
    writeFileSync(
      join(sharedSyncDir, 'events', '20261218T115500000Z_stale_abc.json'),
      JSON.stringify({
        eventId: 'evt-stale-pre-purge',
        ts: '2026-12-18T11:55:00.000Z',
        by: 'Kollega',
        clientId: 'pc-other',
        op: 'patch',
        table: 'properties',
        recordId: 'prop-10',
        baseVersion: 1,
        payload: { name: 'Borde inte återuppstå' },
      }),
      'utf8'
    );

    // Colleague scans -> adopts snapshot, saves local pre-snapshot backup, and suppresses stale patch!
    await colleagueSync.scanOnce();
    expect(colleagueStore.listRecords('properties', 500)).toHaveLength(9);
    expect(colleagueStore.getRecord('properties', 'prop-10')).toBeNull();
    expect(colleagueSync.getStatus().conflictCount).toBe(0);

    // Verify local pre-snapshot recovery backup was automatically written on colleague's machine
    const colleagueBackupsDir = join(colleagueLocalDir, 'backups');
    expect(existsSync(colleagueBackupsDir)).toBe(true);
    const backupFiles = readdirSync(colleagueBackupsDir).filter((f) => f.startsWith('pre-sync-snapshot-'));
    expect(backupFiles.length).toBeGreaterThanOrEqual(1);

    // Now simulate an offline colleague edit made AFTER the purge timestamp -> should NOT resurrect, MUST log conflict
    writeFileSync(
      join(sharedSyncDir, 'events', '20261218T120500000Z_offline_def.json'),
      JSON.stringify({
        eventId: 'evt-post-purge-edit',
        ts: '2026-12-18T12:05:00.000Z',
        by: 'OfflineKollega',
        clientId: 'pc-offline',
        op: 'patch',
        table: 'properties',
        recordId: 'prop-10',
        baseVersion: 1,
        payload: { notes: 'Redigerad offline efter rensning' },
      }),
      'utf8'
    );

    const postScan = await colleagueSync.scanOnce();
    expect(postScan.conflictCount).toBe(1);
    expect(colleagueStore.getRecord('properties', 'prop-10')).toBeNull();
    expect(colleagueSync.getStatus().conflicts[0].summary).toContain('rensades permanent');
  });

  it('tracks peer workstation status and detects when a colleague lags behind until synced', async () => {
    const sharedSyncDir = makeTempDir('fastighet-peers-sync-');
    const adminLocalDir = makeTempDir('fastighet-peers-admin-');
    const colleagueLocalDir = makeTempDir('fastighet-peers-colleague-');

    const adminStore = new LocalRecordStore(join(adminLocalDir, 'fastighet.db'));
    adminStore.ensureInitialized(makeBundle(98, 'admin-hash'));
    const colleagueStore = new LocalRecordStore(join(colleagueLocalDir, 'fastighet.db'));
    colleagueStore.ensureInitialized(makeBundle(113, 'colleague-hash'));

    const adminSync = new OneDriveEventSyncManager({
      localStateDir: adminLocalDir,
      store: adminStore,
      defaultUserName: 'Omid',
    });
    const colleagueSync = new OneDriveEventSyncManager({
      localStateDir: colleagueLocalDir,
      store: colleagueStore,
      defaultUserName: 'Kollega',
    });
    managers.push(adminSync, colleagueSync);

    await adminSync.updateConfig({ syncDir: sharedSyncDir, userName: 'Omid', enabled: true });
    await colleagueSync.updateConfig({ syncDir: sharedSyncDir, userName: 'Kollega', enabled: true });

    // Before Admin publishes baseline, colleague still reports 113 vs Admin's 98
    const statusBefore = adminSync.getStatus();
    expect(statusBefore.peers?.length).toBe(2);
    expect(statusBefore.behindPeerCount).toBe(1);
    const colleagueBefore = statusBefore.peers?.find((p) => !p.isSelf);
    expect(colleagueBefore?.activeProperties).toBe(113);
    expect(colleagueBefore?.matchesActiveCount).toBe(false);

    // Admin publishes clean 98-property baseline -> colleague scans and converges
    await adminSync.compactSnapshot({ reason: 'archive-purge', summary: 'Rensade 15 dubbletter' });
    await colleagueSync.scanOnce();

    const statusAfter = adminSync.getStatus();
    expect(statusAfter.behindPeerCount).toBe(0);
    const colleagueAfter = statusAfter.peers?.find((p) => !p.isSelf);
    expect(colleagueAfter?.activeProperties).toBe(98);
    expect(colleagueAfter?.inSyncWithLatestSnapshot).toBe(true);
    expect(colleagueAfter?.matchesActiveCount).toBe(true);
  });
});
