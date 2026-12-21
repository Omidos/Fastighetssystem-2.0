import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('säkerhets- och startfixar', () => {
  it('servern lyssnar bara lokalt som standard (HOST=127.0.0.1)', () => {
    const server = read('server.ts');
    expect(server).toContain("const host = (process.env.HOST || '127.0.0.1').trim()");
    expect(server).not.toContain("process.env.HOST || '0.0.0.0'");
    // Varning vid medveten LAN-exponering
    expect(server).toContain('nås från nätverket');
  });

  it('forwarded-headers litas bara på med TRUST_PROXY=true', () => {
    const server = read('server.ts');
    expect(server).toContain('export function trustProxyEnabled()');
    expect(server).toContain("if (!trustProxyEnabled()) return false;");
    expect(server).toContain(
      "(trustProxyEnabled() ? req.headers['x-forwarded-host'] : undefined)"
    );
  });

  it('generös JSON-gräns gäller bara stora nyttolaster', () => {
    const server = read('server.ts');
    expect(server).toContain("express.json({ limit: '25mb' })");
    expect(server).toContain("express.json({ limit: '5mb' })");
    expect(server).toContain('LARGE_JSON_PATHS');
  });

  it('xlsx är den fixade SheetJS-versionen, inte sårbara 0.18.5', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.dependencies.xlsx).toContain('@e965/xlsx');
    expect(pkg.dependencies.xlsx).not.toContain('0.18.5');
  });

  it('synkkonflikter upptäcks även för samma användare och bevarar båda värdena', () => {
    const sync = read('server/sqlite/oneDriveEventSync.ts');
    expect(sync).not.toContain('differentUser');
    expect(sync).toContain('localValues');
    expect(sync).toContain('incomingValues');
  });

  it('standalone/demo-bygget finns och demoläget är tydligt märkt', () => {
    const pkg = JSON.parse(read('package.json'));
    expect(pkg.scripts['build:standalone']).toContain('scripts/build-standalone.mjs');
    expect(pkg.scripts['build:demo']).toContain('--demo');
    expect(read('scripts/build-standalone.mjs')).toContain('__FASTIGHET_DEMO__');
    expect(read('src/components/LoginGate.tsx')).toContain('startDemoApiSession');
    expect(pkg.scripts['build:demo:pages']).toContain('scripts/build-demo-pages.mjs');
    const pages = read('scripts/build-demo-pages.mjs');
    expect(pages).toContain('window.__FASTIGHET_DEMO__=true');
    expect(pages).toContain("path.join(root, 'dist-demo-pages')");
    expect(pages).not.toContain("path.join(root, 'docs')");
    expect(read('vite.demo-pages.config.ts')).toContain("outDir: 'dist-demo-pages'");
    expect(read('vite.config.ts')).toContain('__FASTIGHET_DEMO_BUILD__: false');
  });

  it('den enda Windows-startfilen har CRLF, UTF-8-kodsida och svenska meddelanden', () => {
    const raw = readFileSync(join(root, 'Starta-Fastighetssystem.bat'));
    expect(raw.includes(Buffer.from('\r\n'))).toBe(true);
    // Inga ensamma LF: hela filen ska ha CRLF så cmd.exe parsar den rätt.
    expect(raw.toString('utf8').replaceAll('\r\n', '')).not.toContain('\n');
    const bat = raw.toString('utf8');
    expect(bat).toContain('chcp 65001');
    expect(bat).toContain('Node.js saknas');
    expect(bat).toContain('Använd det kompletta startpaketet');
    expect(bat).toContain('https://nodejs.org');
    for (const mode of ['--team', '--skapa-team', '--sqlite', '--onedrive', '--install', '--genvag', '--release', '--lokal-overgang', '--help']) {
      expect(bat, mode).toContain(mode);
    }
    // Den inbäddade PowerShell-releasekroppen hittas via sin markör, exakt en gång.
    expect(bat.split(':FASTIGHET_POWERSHELL')).toHaveLength(2);
    expect(bat).toContain("':FASTIGHET_'+'POWERSHELL'");
  });

  it('den enda Linux-startfilen har samma lägen och svenska meddelanden', () => {
    const sh = read('Starta-Fastighetssystem.sh');
    expect(sh.startsWith('#!/usr/bin/env bash')).toBe(true);
    expect(sh).toContain('set -euo pipefail');
    expect(sh).toContain('Node.js saknas');
    expect(sh).toContain('https://nodejs.org');
    for (const mode of ['--team', '--skapa-team', '--sqlite', '--onedrive', '--install', '--genvag', '--release', '--lokal-overgang', '--help']) {
      expect(sh, mode).toContain(mode);
    }
  });

  it('lokal övergång är en hjälpfil som startfilen anropar, inte en egen startfil', () => {
    const helper = read('distribution/onedrive/lokal-overgang.cjs');
    expect(helper).toContain('Starta-Fastighetssystem.bat');
    expect(read('Starta-Fastighetssystem.bat')).toContain('lokal-overgang.cjs');
  });
});

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { LocalRecordStore } from '../server/sqlite/localRecordStore.ts';
import { OneDriveEventSyncManager } from '../server/sqlite/oneDriveEventSync.ts';
import type { BackupBundle } from '../src/types/index.ts';

describe('samtidig ändring av samma användare', () => {
  it('loggar konflikt med båda värdena bevarade', async () => {
    const localDir = mkdtempSync(join(tmpdir(), 'fastighet-conflict-local-'));
    const syncDir = mkdtempSync(join(tmpdir(), 'fastighet-conflict-sync-'));
    const store = new LocalRecordStore(join(localDir, 'fastighet.db'));
    store.ensureInitialized({
      app: 'Fastighetssystem',
      version: 3,
      exportedAt: '2026-12-19T00:00:00.000Z',
      counts: {},
      data: {
        properties: [
          { id: 'prop-1', name: 'Exempelhuset', address: 'Exempelgatan 1' },
        ],
        passageInventory: [
          {
            id: 'pas-001',
            propertyId: 'prop-1',
            status: 'Åtgärd',
            notes: 'Initial notering',
          },
        ],
        users: [
          { id: 'usr-admin', name: 'Test Admin', role: 'admin', active: true },
        ],
      },
    } as unknown as BackupBundle);

    const manager = new OneDriveEventSyncManager({
      localStateDir: localDir,
      store,
      defaultUserName: 'Exempel Användare',
      watchIntervalMs: 60_000,
    });
    try {
      await manager.updateConfig({
        syncDir,
        userName: 'Exempel Användare',
        enabled: true,
      });
      // Lokal ändring av samma användare (dator A) höjer versionen.
      store.patchRecord(
        'passage_inventory',
        'pas-001',
        { notes: 'Lokal ändring från dator A' },
        'Exempel Användare'
      );
      // Samma användare på dator B skickar en ändring byggd på gammal version.
      await manager.simulateColleagueEvent({
        colleagueName: 'Exempel Användare',
        table: 'passage_inventory',
        recordId: 'pas-001',
        payload: { notes: 'Samtidig ändring från dator B' },
        forceConflict: true,
      });
      await manager.scanOnce();

      const status = manager.getStatus();
      expect(status.conflictCount).toBe(1);
      const conflict = status.conflicts[0];
      expect(conflict.incomingBy).toBe('Exempel Användare');
      expect(conflict.localBy).toBe('Exempel Användare');
      expect(conflict.fields).toEqual(['notes']);
      expect(conflict.localValues?.notes).toBe('Lokal ändring från dator A');
      expect(conflict.incomingValues?.notes).toBe('Samtidig ändring från dator B');
    } finally {
      manager.stop();
      rmSync(localDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
      rmSync(syncDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  });
});
