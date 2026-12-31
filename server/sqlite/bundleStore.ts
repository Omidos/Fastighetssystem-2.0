import { closeSync, existsSync, lstatSync, openSync, unlinkSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { childCollections, cleanDesignationValues, collections, isObject, knownCollections, makeRowId, projectData, str, type Row } from './model';
import type { BackupBundle } from '../../src/types/index';

const applicationId = 0x46415354;
const schemaVersion = 1;
const ident = (value: string) => '"' + value.replaceAll('"', '""') + '"';
const sqliteJson = (value: unknown) => JSON.stringify(value);
type StoredRow = { record_id: string; raw_json: string };
type MetaRow = { generation: number; export_json: string; misc_json: string; arrays_json: string };
export class SqliteWriteConflict extends Error {
  constructor() { super('Databasen ändrades efter inläsning. Ladda om och försök igen.'); }
}

function schema(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE fastighet_meta (
      singleton INTEGER PRIMARY KEY CHECK (singleton=1),
      generation INTEGER NOT NULL,
      export_json TEXT NOT NULL CHECK (json_valid(export_json)),
      misc_json TEXT NOT NULL CHECK (json_valid(misc_json)),
      arrays_json TEXT NOT NULL CHECK (json_valid(arrays_json))
    ) STRICT;
    CREATE TABLE migration_notices (record_id TEXT NOT NULL, issue TEXT NOT NULL) STRICT;
  `);
  for (const [, table] of collections) {
    const current = ident(table);
    const ref = (target: string) => table === target
      ? 'TEXT' : `TEXT REFERENCES ${ident(target)}(record_id) DEFERRABLE INITIALLY DEFERRED`;
    db.exec(`CREATE TABLE ${current} (
      record_id TEXT PRIMARY KEY NOT NULL,
      position INTEGER NOT NULL CHECK(position >= 0),
      property_id ${ref('properties')},
      project_id ${ref('projects')},
      occupancy_id ${ref('occupancies')},
      owner_id ${ref('property_owners')},
      workorder_id ${ref('workorders')},
      object_no TEXT NOT NULL,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      property_designation TEXT NOT NULL,
      raw_json TEXT NOT NULL CHECK (json_valid(raw_json)),
      version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL
    ) STRICT;`);
    for (const index of ['property_id', 'project_id', 'occupancy_id', 'owner_id', 'workorder_id']) {
      db.exec(`CREATE INDEX ${ident(table + '_' + index + '_idx')} ON ${current}(${ident(index)})`);
    }
  }
  db.exec('CREATE INDEX properties_object_no_idx ON properties(object_no); CREATE INDEX properties_name_idx ON properties(name)');
  db.exec('CREATE INDEX properties_designation_idx ON properties(property_designation); CREATE INDEX occupancies_name_idx ON occupancies(name)');
  for (const [, table] of childCollections) {
    db.exec(`CREATE TABLE ${ident(table)} (
      project_id TEXT NOT NULL REFERENCES projects(record_id) ON DELETE CASCADE,
      record_id TEXT NOT NULL,
      position INTEGER NOT NULL CHECK(position >= 0),
      raw_json TEXT NOT NULL CHECK(json_valid(raw_json)),
      version INTEGER NOT NULL DEFAULT 1 CHECK(version >= 1),
      updated_at TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      PRIMARY KEY (project_id, record_id)
    ) STRICT;`);
  }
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
  db.exec(`PRAGMA application_id = ${applicationId}; PRAGMA user_version = ${schemaVersion}`);
}

function openDb(file: string, create: boolean, readOnly = false) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Databasfilen måste vara en vanlig lokal fil utan länkar.');
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: true, readOnly });
  try {
    db.exec('PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 5000;');
    if (!create) {
      const aid = db.prepare('PRAGMA application_id').get()?.application_id;
      const version = db.prepare('PRAGMA user_version').get()?.user_version;
      if (aid !== applicationId || version !== schemaVersion) throw new Error('Filen är inte en FASTIGHETSSYSTEM-databas för den här versionen.');
    }
    if (readOnly) return db;
    const journal = db.prepare('PRAGMA journal_mode = TRUNCATE').get()?.journal_mode;
    if (String(journal).toLowerCase() !== 'truncate') throw new Error('Kunde inte aktivera säkert journalläge (TRUNCATE) för Fastighetssystem.');
    db.exec('PRAGMA synchronous = FULL;');
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

function inWriteTransaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = run();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

function asRows(value: unknown): Row[] | undefined {
  return Array.isArray(value) && value.every(isObject) ? value : undefined;
}

function resolveLink(row: Row, key: string, ids: Set<string> | undefined): string | null {
  const value = str(row[key]).trim();
  return ids?.has(value) ? value : null;
}

function setCollection(db: DatabaseSync, key: string, table: string, items: Row[], idsets: Map<string, Set<string>>) {
  const statement = db.prepare(`INSERT INTO ${ident(table)}
    (record_id, position, property_id, project_id, occupancy_id, owner_id, workorder_id,
      object_no, name, address, property_designation, raw_json, updated_at, updated_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(record_id) DO UPDATE SET
      position=excluded.position, property_id=excluded.property_id, project_id=excluded.project_id,
      occupancy_id=excluded.occupancy_id, owner_id=excluded.owner_id, workorder_id=excluded.workorder_id,
      object_no=excluded.object_no, name=excluded.name, address=excluded.address,
      property_designation=excluded.property_designation, raw_json=excluded.raw_json,
      updated_at=excluded.updated_at, updated_by=excluded.updated_by,
      version=version + (raw_json <> excluded.raw_json)
    WHERE position <> excluded.position OR raw_json <> excluded.raw_json
      OR property_id IS NOT excluded.property_id OR project_id IS NOT excluded.project_id
      OR occupancy_id IS NOT excluded.occupancy_id OR owner_id IS NOT excluded.owner_id
      OR workorder_id IS NOT excluded.workorder_id`);
  for (const [i, row] of items.entries()) {
    statement.run(makeRowId(row, key, i), i,
      resolveLink(row, 'propertyId', idsets.get('properties')), resolveLink(row, 'projectId', idsets.get('projects')),
      resolveLink(row, 'occupancyId', idsets.get('occupancies')), resolveLink(row, 'ownerId', idsets.get('propertyOwners')),
      resolveLink(row, 'workOrderId', idsets.get('workorders')),
      str(row.objectNo), str(row.name || row.title), str(row.address), str(row.propertyDesignation),
      sqliteJson(projectData(row, key)), str(row.updatedAt), str(row.updatedBy));
  }
  const next = idsets.get(key);
  const drop = db.prepare(`DELETE FROM ${ident(table)} WHERE record_id=?`);
  for (const row of db.prepare(`SELECT record_id FROM ${ident(table)}`).all()) {
    const id = str(row.record_id);
    if (!next?.has(id)) drop.run(id);
  }
}

function setProjectChildren(db: DatabaseSync, childKey: string, table: string, projects: Row[]) {
  const upsert = db.prepare(`INSERT INTO ${ident(table)}
     (project_id, record_id, position, raw_json, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id,record_id) DO UPDATE SET position=excluded.position,
       raw_json=excluded.raw_json, updated_at=excluded.updated_at, updated_by=excluded.updated_by,
       version=version + (raw_json <> excluded.raw_json)
     WHERE position <> excluded.position OR raw_json <> excluded.raw_json`);
  const select = db.prepare(`SELECT record_id FROM ${ident(table)} WHERE project_id=?`);
  const drop = db.prepare(`DELETE FROM ${ident(table)} WHERE project_id=? AND record_id=?`);
  for (const [pIndex, project] of projects.entries()) {
    const id = makeRowId(project, 'projects', pIndex);
    const nested = project[childKey];
    // Nested arrays may contain arbitrary extension values; serialize each value losslessly.
    const all = Array.isArray(nested) ? nested : [];
    const ids = new Set<string>();
    for (const [i, value] of all.entries()) {
      const row = isObject(value) ? value : {};
      const childId = makeRowId(row, childKey, i);
      if (ids.has(childId)) throw new Error('Flera projektfält har samma identifierare.');
      ids.add(childId);
      upsert.run(id, childId, i, sqliteJson(value), str(row.updatedAt), str(row.updatedBy));
    }
    for (const child of select.all(id)) {
      if (!ids.has(str(child.record_id))) drop.run(id, str(child.record_id));
    }
  }
}

function writeBundle(db: DatabaseSync, bundle: BackupBundle, generation: number) {
  const { data: current, ...header } = bundle;
  const data = current as Row;
  const arrays = new Map<string, Row[]>();
  const idsets = new Map<string, Set<string>>();
  const misc = Object.fromEntries(Object.entries(data).filter(([key, value]) => !knownCollections.has(key) || !asRows(value)));
  for (const [key] of collections) {
    const items = asRows(data[key]);
    if (items) arrays.set(key, items);
    const ids = new Set<string>();
    items?.forEach((item, index) => {
      const id = makeRowId(item, key, index);
      if (ids.has(id)) throw new Error(`Dubblett i FASTIGHETSSYSTEM-tabellen ${key}.`);
      ids.add(id);
    });
    idsets.set(key, ids);
  }
  for (const [key, table] of collections) setCollection(db, key, table, arrays.get(key) ?? [], idsets);
  for (const [childKey, table] of childCollections) setProjectChildren(db, childKey, table, arrays.get('projects') ?? []);
  const nestedArrays = (arrays.get('projects') ?? []).map((p) => childCollections.filter(([key]) => Array.isArray(p[key])).map(([key]) => key));
  db.prepare(`INSERT INTO fastighet_meta VALUES (1, ?, ?, ?, ?) ON CONFLICT(singleton) DO UPDATE SET
    generation=excluded.generation, export_json=excluded.export_json,
    misc_json=excluded.misc_json, arrays_json=excluded.arrays_json`)
    .run(generation, sqliteJson(header), sqliteJson(misc), sqliteJson({ keys: [...arrays.keys()], nestedArrays }));
}

function readBundle(db: DatabaseSync): { bundle: BackupBundle; generation: number } {
  const meta = db.prepare('SELECT generation, export_json, misc_json, arrays_json FROM fastighet_meta WHERE singleton=1').get() as MetaRow | undefined;
  if (!meta) throw new Error('FASTIGHETSSYSTEM-databasen är inte fullständigt initierad.');
  const { keys, nestedArrays } = JSON.parse(meta.arrays_json) as {keys: string[]; nestedArrays: string[][]};
  const data = JSON.parse(meta.misc_json) as Row;
  for (const [key, table] of collections) {
    if (!keys.includes(key)) continue;
    const rows = db.prepare(`SELECT record_id, raw_json FROM ${ident(table)} ORDER BY position`).all() as StoredRow[];
    data[key] = rows.map((row, i) => {
      const restored = JSON.parse(row.raw_json) as Row;
      if (key === 'projects') for (const [childKey, childTable] of childCollections) {
        if (nestedArrays[i]?.includes(childKey)) {
          restored[childKey] = db.prepare(`SELECT raw_json FROM ${ident(childTable)} WHERE project_id=? ORDER BY position`)
            .all(row.record_id).map((child) => JSON.parse(str(child.raw_json)));
        }
      }
      return restored;
    });
  }
  return { bundle: { ...JSON.parse(meta.export_json), data }, generation: meta.generation };
}

export function createBundleDb(file: string, source: BackupBundle, cleanup = true) {
  const bundle = structuredClone(source);
  if (!isObject(bundle.data) || !Array.isArray(bundle.data.properties)) throw new Error('Backupfilen måste innehålla en fastighetslista.');
  const notices = cleanup ? cleanDesignationValues(bundle.data as Row) : [];
  closeSync(openSync(file, 'wx', 0o600));
  try {
    const db = openDb(file, true);
    try {
      inWriteTransaction(db, () => {
        schema(db);
        writeBundle(db, bundle, 1);
        const insert = db.prepare('INSERT INTO migration_notices VALUES (?, ?)');
        for (const n of notices) insert.run(n.propertyId, n.issue);
      });
    } finally { db.close(); }
  } catch (error) {
    unlinkSync(file);
    throw error;
  }
  return { notices };
}

export function loadBundleDb(file: string, readOnly = false) {
  const db = openDb(file, false, readOnly);
  try {
    db.exec('BEGIN');
    try { return readBundle(db); }
    finally { db.exec('ROLLBACK'); }
  } finally { db.close(); }
}

// Read-only validation of an existing backup. An unreadable/locked file is not
// evidence of corruption: let callers retry rather than moving or counting it.
export function isRestorableBundleDb(file: string): boolean {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Databasfilen måste vara en vanlig lokal fil utan länkar.');
  if (stat.size === 0) return false;
  let db: DatabaseSync | undefined;
  try {
    db = openDb(file, true, true);
    db.exec('BEGIN');
    if (db.prepare('PRAGMA application_id').get()?.application_id !== applicationId) return false;
    if (db.prepare('PRAGMA user_version').get()?.user_version !== schemaVersion) {
      // A newer/older valid database must not be treated as corrupt.
      throw new Error('Säkerhetskopians databasversion kan inte verifieras.');
    }
    if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') return false;
    if (!db.prepare('SELECT generation FROM fastighet_meta WHERE singleton=1').get()) return false;
    const { bundle, generation } = readBundle(db);
    return Array.isArray(bundle.data?.properties) && Number.isSafeInteger(generation) && generation > 0;
  } catch (error) {
    const sqlite = error as { errcode?: number; message?: string };
    const primary = typeof sqlite.errcode === 'number' ? sqlite.errcode & 255 : 0;
    // SQLITE_CORRUPT / SQLITE_NOTADB, missing application schema, invalid JSON.
    if (primary === 11 || primary === 26 ||
        (primary === 1 && /no such (?:table|column)/i.test(sqlite.message || '')) ||
        error instanceof SyntaxError) return false;
    throw error;
  } finally { db?.close(); }
}

export function commitBundleDb(file: string, bundle: BackupBundle, expectedGeneration: number) {
  if (!existsSync(file)) throw new SqliteWriteConflict();
  const db = openDb(file, false);
  try {
    return inWriteTransaction(db, () => {
      const before = readBundle(db);
      if (before.generation !== expectedGeneration) throw new SqliteWriteConflict();
      // Keep unknown extension keys from earlier versions, without resurrecting
      // any item in app-managed arrays that the user intentionally removed.
      const legacy = { ...before.bundle.data } as Row;
      for (const [key] of collections) delete legacy[key];
      const next = { ...before.bundle, ...bundle, data: { ...legacy, ...bundle.data } };
      // Every persistence path (including Admin imports) respects the same
      // separation, not just the two property form endpoints.
      const probe = structuredClone(next.data) as Row;
      const notices = cleanDesignationValues(probe);
      if (notices.some(n => n.issue !== 'normalized')) {
        throw new Error('En fastighetsbeteckning innehåller adress, objektnummer, verksamhet eller okänt format.');
      }
      const normalized = probe.properties;
      if (Array.isArray(normalized)) next.data.properties = normalized as BackupBundle['data']['properties'];
      writeBundle(db, next, expectedGeneration + 1);
      return expectedGeneration + 1;
    });
  } finally { db.close(); }
}

export function withBundleDb<T>(file: string, use: (db: DatabaseSync) => T): T {
  const db = openDb(file, false);
  try { return use(db); } finally { db.close(); }
}
