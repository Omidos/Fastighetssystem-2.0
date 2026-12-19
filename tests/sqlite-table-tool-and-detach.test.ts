import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { BackupBundle } from '../src/types/index.ts';
import {
  detachLocalSqlite,
  getSqliteDbInfo,
  isSqliteDetached,
  loadLocalSqlite,
  reattachLocalSqlite,
  saveLocalSqlite,
} from '../server/sqlite/localRuntime.ts';
import {
  applyTsvImport,
  getRelationalSchema,
  patchRelationalRow,
  previewTsvImport,
  queryRelationalTable,
} from '../server/sqlite/tableInspector.ts';

function makeSyntheticBundle(): BackupBundle {
  return {
    app: 'Fastighetssystem',
    version: 2,
    exportedAt: '2026-12-14T00:00:00.000Z',
    data: {
      propertyOwners: [{ id: 'own-1', name: 'Exempel Ägare AB' }],
      properties: [
        {
          id: 'prop-1',
          ownerId: 'own-1',
          objectNo: '9001',
          name: 'Exempelhuset',
          address: 'Testgatan 1',
          propertyDesignation: 'Exempel 1:2',
        },
      ],
      occupancies: [
        {
          id: 'occ-1',
          propertyId: 'prop-1',
          name: 'Fiktiv Verksamhet',
        },
      ],
      users: [
        {
          id: 'usr-admin',
          name: 'Admin',
          email: 'admin@example.invalid',
          role: 'admin',
          active: true,
          passwordHash: 'secret-hash',
          passwordSalt: 'secret-salt',
        },
      ],
      workorders: [],
      projects: [],
    },
  } as unknown as BackupBundle;
}

describe('SQLite detach/reattach and relational table tool', () => {
  const dirs: string[] = [];

  afterEach(() => {
    while (dirs.length > 0) {
      const dir = dirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('detaches fastighet.db cleanly, blocks writes while detached, and reattaches intact data', () => {
    const root = mkdtempSync(join(tmpdir(), 'fastighet-detach-test-'));
    dirs.push(root);
    const bundle = makeSyntheticBundle();

    // Ensure clean initial attached state and create fastighet.db
    reattachLocalSqlite(root);
    expect(saveLocalSqlite(root, bundle, false)).toBe(true);
    expect(getSqliteDbInfo(root).connected).toBe(true);

    // Detach: reads return null, writes throw, info reports detached
    detachLocalSqlite();
    expect(isSqliteDetached()).toBe(true);
    expect(loadLocalSqlite(root)).toBeNull();
    expect(getSqliteDbInfo(root).connected).toBe(false);
    expect(getSqliteDbInfo(root).detached).toBe(true);
    expect(() => saveLocalSqlite(root, bundle, false)).toThrow(/frånkopplad/i);

    // Re-attach: restores original fastighet.db records
    const restored = reattachLocalSqlite(root);
    expect(isSqliteDetached()).toBe(false);
    expect(restored?.data?.properties?.length).toBe(1);
    expect(restored?.data?.properties?.[0]?.name).toBe('Exempelhuset');
    expect(getSqliteDbInfo(root).connected).toBe(true);
  });

  it('inspects schema, resolves foreign-key relations, and strips user password secrets', () => {
    const bundle = makeSyntheticBundle();
    const schema = getRelationalSchema(bundle);
    const propsMeta = schema.find((t) => t.table === 'properties');
    const occMeta = schema.find((t) => t.table === 'occupancies');

    expect(propsMeta?.rowCount).toBe(1);
    expect(occMeta?.foreignKeys.some((fk) => fk.field === 'propertyId' && fk.targetTable === 'properties')).toBe(true);

    const occQuery = queryRelationalTable(bundle, 'occupancies');
    expect(occQuery?.rows[0]?.relations.propertyId).toEqual({
      targetTable: 'properties',
      targetId: 'prop-1',
      label: 'Exempelhuset',
    });

    const userQuery = queryRelationalTable(bundle, 'users');
    expect(userQuery?.rows[0]?.data.passwordHash).toBeUndefined();
    expect(userQuery?.rows[0]?.data.passwordSalt).toBeUndefined();
  });

  it('enforces optimistic row version and property designation validation on direct edits', () => {
    const bundle = makeSyntheticBundle();
    const queried = queryRelationalTable(bundle, 'properties')!;
    const row = queried.rows[0];

    const conflict = patchRelationalRow(bundle, 'properties', row.recordId, { name: 'Nytt namn' }, 'stale-version', 'Admin');
    expect(conflict.ok).toBe(false);
    if (!conflict.ok) expect(conflict.status).toBe(409);

    const badDesig = patchRelationalRow(
      bundle,
      'properties',
      row.recordId,
      { propertyDesignation: 'Testgatan 1' },
      row.rowVersion,
      'Admin'
    );
    expect(badDesig.ok).toBe(false);

    const okEdit = patchRelationalRow(
      bundle,
      'properties',
      row.recordId,
      { name: 'Uppdaterat Exempelhus', propertyDesignation: 'Exempel 2:5' },
      row.rowVersion,
      'Admin'
    );
    expect(okEdit.ok).toBe(true);
    if (okEdit.ok) {
      expect(okEdit.row.data.name).toBe('Uppdaterat Exempelhus');
      expect(okEdit.row.data.propertyDesignation).toBe('Exempel 2:5');
      expect(okEdit.row.updatedBy).toBe('Admin');
    }
  });

  it('validates and commits Excel TSV paste/import with foreign key checks', () => {
    const bundle = makeSyntheticBundle();

    // Invalid foreign key caught in preview
    const badTsv = 'id\tpropertyId\tname\nocc-new\tprop-missing\tOgiltig Rad';
    const badPreview = previewTsvImport(bundle, 'occupancies', badTsv)!;
    expect(badPreview.valid).toBe(false);
    expect(badPreview.summary.errors).toBe(1);

    // Valid update + insert
    const goodTsv = [
      'id\tpropertyId\tname',
      'occ-1\tprop-1\tUppdaterad Verksamhet',
      'occ-2\tprop-1\tNy Fiktiv Verksamhet',
    ].join('\n');
    const goodPreview = previewTsvImport(bundle, 'occupancies', goodTsv)!;
    expect(goodPreview.valid).toBe(true);
    expect(goodPreview.summary).toEqual({ total: 2, inserts: 1, updates: 1, errors: 0 });

    const applied = applyTsvImport(bundle, 'occupancies', goodTsv, 'Admin');
    expect(applied.ok).toBe(true);
    if (applied.ok) {
      const updatedList = applied.bundle.data.occupancies || [];
      expect(updatedList).toHaveLength(2);
      expect(updatedList.find((o) => o.id === 'occ-1')?.name).toBe('Uppdaterad Verksamhet');
      expect(updatedList.find((o) => o.id === 'occ-2')?.name).toBe('Ny Fiktiv Verksamhet');
    }
  });
});
