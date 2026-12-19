import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import type { BackupBundle } from '../src/types/index.ts';
import { LocalRecordStore, RecordStoreError } from '../server/sqlite/localRecordStore.ts';
import { OneDriveEventSyncManager } from '../server/sqlite/oneDriveEventSync.ts';

function makeSyntheticBundle(): BackupBundle {
  return {
    app: 'Fastighetssystem',
    version: 3,
    exportedAt: '2026-12-17T00:00:00.000Z',
    counts: {},
    data: {
      properties: [
        {
          id: 'prop-1',
          objectNo: '0042',
          name: 'Exempelhuset',
          address: 'Exempelgatan 1',
          propertyDesignation: 'EXEMPEL 1:15',
          updatedAt: '2026-12-17T00:00:00.000Z',
          updatedBy: 'Exempel Användare',
        },
      ],
      occupancies: [],
      passageInventory: [
        {
          id: 'pas-001',
          propertyId: 'prop-1',
          propertyName: 'Exempelhuset',
          systemType: 'RCO',
          status: 'Åtgärd',
          notes: 'Initial notering',
          updatedAt: '2026-12-17T00:00:00.000Z',
          updatedBy: 'Exempel Användare',
        },
      ],
      propDocs: [
        {
          id: 'doc-1',
          propertyId: 'prop-1',
          title: 'Hyresavtal Exempelhuset',
          category: 'Avtal',
          dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=',
        },
      ],
      attachments: [
        {
          id: 'att-1',
          propertyId: 'prop-1',
          fileName: 'ritning-plan1.pdf',
          mimeType: 'application/pdf',
        },
      ],
      users: [
        {
          id: 'usr-admin',
          name: 'Test Admin',
          role: 'admin',
          active: true,
          passwordHash: 'secret-hash-must-never-leak',
        },
      ],
    },
  } as unknown as BackupBundle;
}

describe('Local SQLite WAL Record Store & OneDrive Append-Only Event-Sync', () => {
  const tempDirs: string[] = [];
  const activeManagers: OneDriveEventSyncManager[] = [];

  const makeTempDir = (prefix: string) => {
    const dir = mkdtempSync(join(tmpdir(), prefix));
    tempDirs.push(dir);
    return dir;
  };

  afterEach(() => {
    while (activeManagers.length > 0) {
      activeManagers.pop()!.stop();
    }
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });

  it('never sends records or snapshots to a previously configured sync folder in SQLite local-only mode', async () => {
    const localDir = makeTempDir('fastighet-local-only-');
    const syncDir = join(localDir, 'external-sync');
    const store = new LocalRecordStore(join(localDir, 'fastighet.db'));
    store.ensureInitialized(makeSyntheticBundle());
    const configPath = join(localDir, 'sync_config.json');
    const original = JSON.stringify({ syncDir, enabled: true, clientId: 'fixture', userName: 'Test' });
    writeFileSync(configPath, original);
    const manager = new OneDriveEventSyncManager({ localStateDir: localDir, store, localOnly: true });
    activeManagers.push(manager);
    await manager.start();
    expect(manager.getConfig().enabled).toBe(false);
    expect(manager.getConfig().syncDir).toBe('');
    expect(manager.getSyncSubdirs(syncDir)).toBeNull();
    await expect(manager.updateConfig({ syncDir, enabled: true })).rejects.toThrow('Extern synk');
    await expect(manager.compactSnapshot()).rejects.toThrow();
    expect(existsSync(syncDir)).toBe(false);
    expect(readFileSync(configPath, 'utf8')).toBe(original);
  });

  it('opens local fastighet.db with WAL, foreign_keys=ON, enforces FK checks, bumps versions/generation, and lazy-loads heavy docs', async () => {
    const localDir = makeTempDir('fastighet-local-store-');
    const dbPath = join(localDir, 'fastighet.db');
    const store = new LocalRecordStore(dbPath);
    store.ensureInitialized(makeSyntheticBundle());

    // Verify WAL mode and schema compatibility
    const probe = new DatabaseSync(dbPath);
    try {
      const jm = String(probe.prepare('PRAGMA journal_mode').get()?.journal_mode || '').toLowerCase();
      expect(jm).toBe('wal');
      const aid = probe.prepare('PRAGMA application_id').get()?.application_id;
      const uv = probe.prepare('PRAGMA user_version').get()?.user_version;
      expect(aid).toBe(0x46415354);
      expect(uv).toBe(1);
    } finally {
      probe.close();
    }

    // Bootstrap omits heavy property_docs & attachments but sends precomputed per-property counts
    const boot = store.getBootstrapData();
    expect(boot.data.propDocs).toBeUndefined();
    expect(boot.data.attachments).toBeUndefined();
    expect(boot.docCountsByProperty['prop-1']).toBe(1);
    expect(boot.attachmentCountsByProperty['prop-1']).toBe(1);
    expect(boot.heavyTableCounts).toEqual({ property_docs: 1, attachments: 1 });
    // Secret fields stripped
    const users = boot.data.users as Array<Record<string, unknown>>;
    expect(users[0].passwordHash).toBeUndefined();

    // Lazy-load property docs
    const lazyDocs = store.getPropertyDocs('prop-1');
    expect(lazyDocs.docs).toHaveLength(1);
    expect(lazyDocs.docs[0].id).toBe('doc-1');
    expect(lazyDocs.attachments).toHaveLength(1);

    // POST validates FK references before INSERT
    expect(() =>
      store.createRecord(
        'passage_inventory',
        { id: 'pas-bad-fk', propertyId: 'non-existent-prop', status: 'OK' },
        'Exempel Användare'
      )
    ).toThrow(RecordStoreError);

    // POST valid record assigns position, version=1, bumps generation
    const genBefore = store.getGeneration();
    const created = store.createRecord(
      'passage_inventory',
      { id: 'pas-002', propertyId: 'prop-1', name: 'Entrédörr 2', status: 'Pågår' },
      'Exempel Användare'
    );
    expect(created.version).toBe(1);
    expect(created.generation).toBe(genBefore + 1);
    expect(created.updatedBy).toBe('Exempel Användare');

    // PATCH merges fields into raw_json, syncs index columns, bumps version & generation
    const patched = store.patchRecord(
      'passage_inventory',
      'pas-002',
      { status: 'OK', name: 'Entrédörr 2 (Klar)' },
      'Exempel Användare'
    );
    expect(patched.previousVersion).toBe(1);
    expect(patched.version).toBe(2);
    expect(patched.generation).toBe(created.generation + 1);
    expect(patched.record?.status).toBe('OK');
    expect(patched.record?.propertyId).toBe('prop-1');

    // DELETE blocked for users, allowed for passage_inventory
    expect(() => store.deleteRecord('users', 'usr-admin', 'Exempel Användare')).toThrow(RecordStoreError);
    const deleted = store.deleteRecord('passage_inventory', 'pas-002', 'Exempel Användare');
    expect(deleted.deleted).toBe(true);
    expect(store.getRecord('passage_inventory', 'pas-002')).toBeNull();

    // Atomic backup() export produces valid, 100% schema-compatible fastighet.db
    const exportedPath = join(localDir, 'exported-fastighet.db');
    await store.exportAtomicBackup(exportedPath);
    expect(existsSync(exportedPath)).toBe(true);
    expect(readFileSync(exportedPath).subarray(0, 15).toString('utf8')).toBe('SQLite format 3');
    const verified = LocalRecordStore.verifyExportedDb(exportedPath);
    expect(verified.valid).toBe(true);
    expect(verified.generation).toBe(deleted.generation);
  });

  it('auto-creates base/events/archive, writes atomic events, ingests colleague events live via watcher + SSE, detects conflicts, and compacts snapshots', async () => {
    const localStateDir = makeTempDir('fastighet-sync-local-');
    const syncDir = makeTempDir('fastighet-sync-onedrive-');
    const dbPath = join(localStateDir, 'fastighet.db');

    const store = new LocalRecordStore(dbPath);
    store.ensureInitialized(makeSyntheticBundle());

    const externalCallbacks: number[] = [];
    const manager = new OneDriveEventSyncManager({
      localStateDir,
      store,
      defaultUserName: 'Exempel Användare',
      watchIntervalMs: 150,
      onExternalApplied: (scan) => {
        externalCallbacks.push(scan.appliedCount);
      },
    });
    activeManagers.push(manager);

    // 1. Configuring sync auto-creates base/fastighet-base.db, events/, archive/
    const status = await manager.updateConfig({
      syncDir,
      userName: 'Exempel Användare',
      enabled: true,
    });
    await manager.start();

    expect(status.active).toBe(true);
    expect(status.baseDbExists).toBe(true);
    expect(existsSync(join(syncDir, 'base', 'fastighet-base.db'))).toBe(true);
    expect(existsSync(join(syncDir, 'events'))).toBe(true);
    expect(existsSync(join(syncDir, 'archive'))).toBe(true);
    // Sidecar files are stored locally, NEVER in OneDrive syncDir
    expect(existsSync(join(localStateDir, 'sync_config.json'))).toBe(true);
    expect(existsSync(join(localStateDir, 'sync_state.json'))).toBe(true);
    expect(existsSync(join(syncDir, 'sync_config.json'))).toBe(false);
    expect(existsSync(join(syncDir, 'sync_state.json'))).toBe(false);

    // 2. Local mutation emits atomic immutable JSON event file in events/ without leftover .tmp
    const patchRes = store.patchRecord('passage_inventory', 'pas-001', { status: 'Pågår' }, 'Exempel Användare');
    const emitted = manager.emitLocalEvent({
      op: 'patch',
      table: 'passage_inventory',
      recordId: 'pas-001',
      baseVersion: patchRes.previousVersion,
      payload: { status: 'Pågår' },
      by: 'Exempel Användare',
      ts: patchRes.updatedAt,
    });
    expect(emitted.writtenToSyncDir).toBe(true);
    expect(emitted.fileName).toMatch(/^\d{8}T\d{9}Z_exempel-anvandare_[0-9a-f]{6}\.json$/);
    const eventEntries = readdirSync(join(syncDir, 'events'));
    expect(eventEntries).toContain(emitted.fileName);
    expect(eventEntries.some((f) => f.startsWith('.'))).toBe(false);

    // Attach a mock SSE response to verify live SSE 'event: sync' emission
    const sseChunks: string[] = [];
    const mockRes = {
      setHeader: () => undefined,
      flushHeaders: () => undefined,
      write: (chunk: string) => {
        sseChunks.push(chunk);
        return true;
      },
      end: () => undefined,
    } as unknown as import('express').Response;
    const detachSse = manager.attachSseClient(mockRes);

    // 3. Simulate colleague dropping a conflicting event (baseVersion=1 while local is v2)
    // Editing a separate field (notes) tests field-level merge + conflict logging!
    const sim = await manager.simulateColleagueEvent({
      colleagueName: 'Kollega',
      table: 'passage_inventory',
      recordId: 'pas-001',
      payload: { notes: 'Kollega kontrollerade larmet på plats' },
      forceConflict: true,
    });
    expect(existsSync(sim.filePath)).toBe(true);

    // Wait for background watcher (150ms interval) to pick it up automatically (< 3s)
    const deadline = Date.now() + 2500;
    while (Date.now() < deadline && externalCallbacks.length === 0) {
      await new Promise((r) => setTimeout(r, 50));
    }
    detachSse();

    expect(externalCallbacks.length).toBeGreaterThanOrEqual(1);
    // Verify SQLite updated with field-level merge (Omid's status='Pågår' preserved AND Kollega's notes applied!)
    const updatedRow = store.getRecord('passage_inventory', 'pas-001');
    expect(updatedRow?.record.status).toBe('Pågår');
    expect(updatedRow?.record.notes).toBe('Kollega kontrollerade larmet på plats');
    expect(updatedRow?.version).toBe(3);

    // Verify conflict was detected and logged
    const statusAfter = manager.getStatus();
    expect(statusAfter.conflictCount).toBe(1);
    expect(statusAfter.conflicts[0].incomingBy).toBe('Kollega');
    expect(statusAfter.conflicts[0].localBy).toBe('Exempel Användare');
    expect(statusAfter.conflicts[0].fields).toEqual(['notes']);

    // Verify SSE broadcast fired 'event: sync' mentioning Kollega
    const syncSseChunk = sseChunks.find((c) => c.startsWith('event: sync\n'));
    expect(syncSseChunk).toBeDefined();
    expect(syncSseChunk).toContain('Kollega');

    // Verify idempotency: scanning again applies 0 events and keeps version at 3
    const rescan = await manager.scanOnce();
    expect(rescan.appliedCount).toBe(0);
    expect(store.getRecord('passage_inventory', 'pas-001')?.version).toBe(3);

    // Clear conflicts
    const clearedStatus = manager.clearConflicts();
    expect(clearedStatus.conflictCount).toBe(0);

    // 4. Snapshot compaction: updates base/fastighet-base.db atomically and moves applied events to archive/<timestamp>/
    const compacted = await manager.compactSnapshot();
    expect(compacted.ok).toBe(true);
    expect(compacted.archivedCount).toBe(2);
    expect(readdirSync(join(syncDir, 'events')).filter((f) => f.endsWith('.json'))).toHaveLength(0);
    expect(readdirSync(compacted.archiveDir).filter((f) => f.endsWith('.json'))).toHaveLength(2);
    const verifiedBase = LocalRecordStore.verifyExportedDb(compacted.baseDbPath);
    expect(verifiedBase.valid).toBe(true);

    // Dotfiles in events/ are always ignored
    writeFileSync(join(syncDir, 'events', '.partial.json.tmp'), '{broken json');
    const afterDotfile = await manager.scanOnce();
    expect(afterDotfile.error).toBeUndefined();
    expect(afterDotfile.appliedCount).toBe(0);
  });

  it('verifies live Express endpoints (/api/bootstrap, /api/records/*, /api/property/:id/docs, /api/sync/*, SSE /api/sync/stream, /api/export/db)', async () => {
    const localDataDir = makeTempDir('fastighet-e2e-local-');
    const syncDir = makeTempDir('fastighet-e2e-sync-');

    const probeSock = createServer();
    probeSock.listen(0, '127.0.0.1');
    await once(probeSock, 'listening');
    const port = (probeSock.address() as { port: number }).port;
    await new Promise<void>((resolve) => probeSock.close(() => resolve()));

    const baseUrl = `http://127.0.0.1:${port}`;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      NODE_ENV: 'production',
      FASTIGHET_DATA_DIR: localDataDir,
      FASTIGHET_SYNC_WATCH_MS: '250',
      ADMIN_PASSWORD: 'TestSyncPassword2026!',
    };
    delete env.FASTIGHET_SQLITE_ROOT;
    delete env.FASTIGHET_FASTIGHETER_PILOT;
    delete env.FASTIGHET_SYNC_DIR;

    const proc = spawn(process.execPath, ['--import', 'tsx', 'server.ts', '--port', String(port)], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let logs = '';
    proc.stdout?.on('data', (d) => { logs += String(d); });
    proc.stderr?.on('data', (d) => { logs += String(d); });

    try {
      // Wait for server health
      let ready = false;
      for (let i = 0; i < 100; i += 1) {
        if (proc.exitCode !== null) throw new Error(`Server exited early:\n${logs}`);
        try {
          const r = await fetch(`${baseUrl}/api/health`);
          if (r.ok) {
            ready = true;
            break;
          }
        } catch {
          // retry
        }
        await new Promise((r) => setTimeout(r, 100));
      }
      expect(ready).toBe(true);

      // Login as admin
      const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' },
        body: JSON.stringify({ username: 'admin', password: 'TestSyncPassword2026!' }),
      });
      expect(loginRes.status).toBe(200);
      const loginJson = (await loginRes.json()) as { token: string };
      const authHeaders = {
        Authorization: `Bearer ${loginJson.token}`,
        'Content-Type': 'application/json',
        'X-Requested-With': 'OmniFASTIGHET',
      };

      // 1. Configure OneDrive sync folder -> creates base/fastighet-base.db, events/, archive/
      const cfgRes = await fetch(`${baseUrl}/api/sync/config`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ syncDir, userName: 'Exempel Användare', enabled: true }),
      });
      expect(cfgRes.status).toBe(200);
      expect(existsSync(join(syncDir, 'base', 'fastighet-base.db'))).toBe(true);
      expect(existsSync(join(syncDir, 'events'))).toBe(true);
      expect(existsSync(join(syncDir, 'archive'))).toBe(true);

      // 2. GET /api/bootstrap excludes heavy tables and includes sync status
      const bootRes = await fetch(`${baseUrl}/api/bootstrap`, { headers: authHeaders });
      expect(bootRes.status).toBe(200);
      const bootJson = (await bootRes.json()) as {
        ok: boolean;
        data: Record<string, unknown>;
        docCountsByProperty: Record<string, number>;
        sync: { active: boolean };
      };
      expect(bootJson.ok).toBe(true);
      expect(bootJson.data.propDocs).toBeUndefined();
      expect(bootJson.data.attachments).toBeUndefined();
      expect(bootJson.sync.active).toBe(true);

      // 3. POST & PATCH /api/records/passage_inventory writes atomic event JSON in events/
      const createRes = await fetch(`${baseUrl}/api/records/passage_inventory`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ id: 'pas-e2e-1', name: 'Testcentral 1', status: 'Pågår' }),
      });
      expect(createRes.status).toBe(201);
      const patchRes = await fetch(`${baseUrl}/api/records/passage_inventory/pas-e2e-1`, {
        method: 'PATCH',
        headers: authHeaders,
        body: JSON.stringify({ status: 'OK' }),
      });
      expect(patchRes.status).toBe(200);
      const eventFiles = readdirSync(join(syncDir, 'events')).filter((f) => f.endsWith('.json'));
      expect(eventFiles.length).toBeGreaterThanOrEqual(2);

      // 4. Open live SSE /api/sync/stream and trigger /api/sync/simulate -> receives event: sync
      const sseController = new AbortController();
      const ssePromise = (async () => {
        let buffer = '';
        try {
          const res = await fetch(`${baseUrl}/api/sync/stream`, {
            headers: { Authorization: `Bearer ${loginJson.token}` },
            signal: sseController.signal,
          });
          expect(res.status).toBe(200);
          expect(res.headers.get('content-type')).toContain('text/event-stream');
          const reader = res.body!.getReader();
          const decoder = new TextDecoder();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            if (buffer.includes('event: sync') && buffer.includes('Kollega')) {
              sseController.abort();
              return buffer;
            }
          }
        } catch (err) {
          if (buffer.includes('event: sync') && buffer.includes('Kollega')) {
            return buffer;
          }
          if ((err as { name?: string })?.name !== 'AbortError') throw err;
        }
        return buffer;
      })();

      // Give SSE connection a moment to attach, then simulate colleague event
      await new Promise((r) => setTimeout(r, 200));
      const simRes = await fetch(`${baseUrl}/api/sync/simulate`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
          colleagueName: 'Kollega',
          table: 'passage_inventory',
          recordId: 'pas-e2e-1',
          payload: { notes: 'Verifierad live via SSE' },
        }),
      });
      expect(simRes.status).toBe(201);

      const sseOutput = await Promise.race([
        ssePromise,
        new Promise<string>((_, reject) =>
          setTimeout(() => {
            sseController.abort();
            reject(new Error('SSE event: sync did not arrive within 10 seconds'));
          }, 10_000)
        ),
      ]);
      expect(sseOutput).toContain('event: sync');
      expect(sseOutput).toContain('Kollega');

      // 5. GET /api/property/:id/docs lazy-loads docs cleanly
      const docsRes = await fetch(`${baseUrl}/api/property/prop-nonexistent/docs`, { headers: authHeaders });
      expect(docsRes.status).toBe(200);
      const docsJson = (await docsRes.json()) as { ok: boolean; docs: unknown[] };
      expect(docsJson.ok).toBe(true);
      expect(Array.isArray(docsJson.docs)).toBe(true);

      // 6. POST /api/sync/compact archives events and updates base/fastighet-base.db
      const compactRes = await fetch(`${baseUrl}/api/sync/compact`, {
        method: 'POST',
        headers: authHeaders,
      });
      expect(compactRes.status).toBe(200);
      const compactJson = (await compactRes.json()) as { ok: boolean; compact: { archivedCount: number } };
      expect(compactJson.ok).toBe(true);
      expect(compactJson.compact.archivedCount).toBeGreaterThanOrEqual(3);

      // 7. GET /api/export/db returns a clean, valid SQLite 3 database binary
      const exportRes = await fetch(`${baseUrl}/api/export/db`, {
        headers: { Authorization: `Bearer ${loginJson.token}` },
      });
      expect(exportRes.status).toBe(200);
      const exportBuf = Buffer.from(await exportRes.arrayBuffer());
      expect(exportBuf.subarray(0, 15).toString('utf8')).toBe('SQLite format 3');
      const exportVerifyPath = join(localDataDir, 'downloaded-verify.db');
      writeFileSync(exportVerifyPath, exportBuf);
      expect(LocalRecordStore.verifyExportedDb(exportVerifyPath).valid).toBe(true);
    } finally {
      if (proc.exitCode === null) {
        proc.kill(process.platform === 'win32' ? undefined : 'SIGTERM');
        await Promise.race([
          once(proc, 'exit'),
          new Promise((r) => setTimeout(r, 3000)),
        ]);
      }
    }
  }, 30_000);
});
