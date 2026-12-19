import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { api, clearMemoryApiSession, startVaultApiSession } from '../src/services/api.ts';
import { memoryDriver } from '../src/services/memoryDriver.ts';
import { buildInitialBundle } from '../src/utils/fastighetDomain.ts';
import { customerStatusLabel, isAwaitingInternalPriority } from '../src/utils/workOrderFlow.ts';
import { bundleToCsvFiles, bundleToSql, validateImportBundle } from '../src/utils/portability.ts';
import { computeWorkOrderSla } from '../src/utils/cmmsPro.ts';
import { mkProperty, mkUser } from './helpers.ts';
import type { WorkOrder } from '../src/types/index.ts';

function mkWorkOrder(overrides: Partial<WorkOrder> = {}): WorkOrder {
  return {
    id: 'wo-1', caseNo: 'ÄR-2026-101', propertyId: 'prop-1', title: 'Exempelärende',
    description: '', faultCategory: 'Övrigt', priority: 2, type: 'Felanmälan', status: 'Ny',
    costResponsibility: 'fastighet', kstl: '1000', assignedTo: '', dueDate: '2026-12-20',
    costSek: 0, checklist: [], logs: [], orders: [],
    createdAt: '2026-12-19T08:00:00.000Z', updatedAt: '2026-12-19T08:00:00.000Z',
    ...overrides,
  };
}
import type { BackupBundle } from '../src/types/index.ts';

function session() {
  const bundle = buildInitialBundle({ includeBaseData: false });
  const user = mkUser('admin');
  bundle.data.users = [user];
  bundle.data.properties = [mkProperty()];
  bundle.data.workorders = [];
  startVaultApiSession(bundle, user.id);
}

afterEach(clearMemoryApiSession);

describe('intern prioritet', () => {
  it('kundskickad prioritet ignoreras och ärendet hamnar i triage', async () => {
    session();
    const created = await api.submitPortalWorkOrder({
      propertyId: 'prop-1',
      title: 'Läckande kran',
      description: 'Det droppar under diskbänken.',
      reporterName: 'Anna Andersson',
      // Kunden försöker sätta högsta prioritet — ska ignoreras.
      ...({ priority: 1, costSek: 99999 } as Record<string, unknown>),
    } as Parameters<typeof api.submitPortalWorkOrder>[0]);
    expect(created.priority).toBe(2);
    expect(created.internallyPrioritized).toBe(false);
    expect(created.costSek).toBe(0);
    expect(isAwaitingInternalPriority(created)).toBe(true);
  });

  it('personal kan sätta prioritet internt och avslutar triage', async () => {
    session();
    const created = await api.submitPortalWorkOrder({
      propertyId: 'prop-1',
      title: 'Trasig dörrstängare',
      reporterName: 'Bo Bengtsson',
    });
    const updated = await api.updateWorkOrder(created.id, { priority: 1 });
    expect(updated.priority).toBe(1);
    expect(updated.internallyPrioritized).toBe(true);
    expect(isAwaitingInternalPriority(updated)).toBe(false);
  });

  it('kundstatus är förenklad och visar aldrig prioritet', () => {
    expect(customerStatusLabel('Ny')).toBe('Mottagen');
    expect(customerStatusLabel('Tilldelad')).toBe('Under handläggning');
    expect(customerStatusLabel('Hos leverantör')).toBe('Åtgärd pågår');
    expect(customerStatusLabel('Klart')).toBe('Klart');
  });

  it('riktvärden är vägledning, inte strikt SLA', () => {
    const wo = mkWorkOrder({ priority: 1, status: 'Pågår', createdAt: '2026-12-01T08:00:00.000Z' });
    const info = computeWorkOrderSla(wo, Date.parse('2026-12-10T08:00:00.000Z'));
    expect(info.label).toContain('riktvärde');
    expect(info.detail).toContain('inte SLA-krav');
  });
});

function sampleBundle(): BackupBundle {
  const bundle = buildInitialBundle({ includeBaseData: false });
  bundle.data.properties = [mkProperty()];
  bundle.data.workorders = [mkWorkOrder({ title: 'Exempelärende, med "citat"' })];
  return bundle;
}

describe('databasportabilitet', () => {
  it('validerar export och avvisar nyare schemaversion', () => {
    expect(validateImportBundle(sampleBundle()).ok).toBe(true);
    const newer = { ...sampleBundle(), version: 99 };
    const result = validateImportBundle(newer);
    expect(result.ok).toBe(false);
    expect(result.errors.join(' ')).toContain('nyare');
    expect(validateImportBundle({ format: 'omni-databas', data: 'krypterad' }).ok).toBe(false);
  });

  it('CSV per samling med korrekt escaping', () => {
    const files = bundleToCsvFiles(sampleBundle());
    expect(files['properties.csv']).toContain('id');
    expect(files['workorders.csv']).toContain('"Exempelärende, med ""citat"""');
  });

  it('SQL för sqlite och postgres', () => {
    const bundle = sampleBundle();
    const sqlite = bundleToSql(bundle, 'sqlite');
    expect(sqlite).toContain('CREATE TABLE "workorders"');
    expect(sqlite).toContain('INSERT INTO "workorders"');
    expect(sqlite).toContain('BEGIN TRANSACTION;');
    const pg = bundleToSql(bundle, 'postgres');
    expect(pg).toContain('CREATE TABLE "properties"');
    expect(pg).toContain('BEGIN;');
    const mysql = bundleToSql(bundle, 'mysql');
    expect(mysql).toContain('CREATE TABLE `workorders`');
  });

  it('export → import round-trip bevarar data', async () => {
    session();
    const created = await api.submitPortalWorkOrder({
      propertyId: 'prop-1',
      title: 'Round-trip-ärende',
      reporterName: 'Cia Ceder',
    });
    const exported = await api.getBackup();
    expect(validateImportBundle(exported).ok).toBe(true);
    // Importera till en färsk instans.
    const fresh = buildInitialBundle({ includeBaseData: false });
    const user = mkUser('admin');
    fresh.data.users = [user];
    fresh.data.properties = [];
    fresh.data.workorders = [];
    startVaultApiSession(fresh, user.id);
    memoryDriver.restoreBackup(exported, ['all'], true);
    const restored = memoryDriver.getWorkOrders();
    expect(restored.some((w) => w.id === created.id && w.title === 'Round-trip-ärende')).toBe(true);
  });

  it('CLI konverterar export till SQL och CSV', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'migrate-db-'));
    const input = path.join(dir, 'export.json');
    fs.writeFileSync(input, JSON.stringify(sampleBundle()));
    const sqlOut = path.join(dir, 'migration.sql');
    execFileSync('node', ['scripts/migrate-db.mjs', input, '--format', 'sql', '--dialect', 'postgres', '--out', sqlOut]);
    expect(fs.readFileSync(sqlOut, 'utf8')).toContain('INSERT INTO "workorders"');
    const csvDir = path.join(dir, 'csv');
    execFileSync('node', ['scripts/migrate-db.mjs', input, '--format', 'csv', '--out', csvDir]);
    expect(fs.existsSync(path.join(csvDir, 'workorders.csv'))).toBe(true);
  });
});
