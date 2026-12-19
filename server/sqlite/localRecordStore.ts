import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { backup as sqliteBackup, DatabaseSync } from 'node:sqlite';
import type { BackupBundle } from '../../src/types/index.ts';
import {
  childCollections,
  collections,
  isObject,
  knownCollections,
  makeRowId,
  projectData,
  str,
  type Row,
} from './model.ts';
import { createBundleDb, loadBundleDb } from './bundleStore.ts';

const APPLICATION_ID = 0x46415354;
const SCHEMA_VERSION = 1;
const BUSY_TIMEOUT_MS = 15_000;

const ident = (value: string) => '"' + value.replaceAll('"', '""') + '"';

const TABLE_TO_COLLECTION = new Map<string, string>(
  collections.map(([collectionKey, table]) => [table, collectionKey])
);

const COLLECTION_TO_TABLE = new Map<string, string>(
  collections.map(([collectionKey, table]) => [collectionKey, table])
);

/** Tables that may never be deleted via the generic record endpoint. */
const PROTECTED_DELETE_TABLES = new Set<string>(['users']);

/** Secret fields that must never be exposed or modified via generic record endpoints. */
export const SECRET_RECORD_FIELDS = new Set<string>([
  'passwordHash',
  'passwordSalt',
  'password',
  'token',
  'sessionToken',
]);

/** Heavy tables excluded from /api/bootstrap and lazy-loaded per property instead. */
export const HEAVY_BOOTSTRAP_COLLECTIONS = new Set<string>(['propDocs', 'attachments']);

interface FkCheckDef {
  field: string;
  column: string;
  targetTable: string;
  label: string;
}

const FK_CHECKS: FkCheckDef[] = [
  { field: 'propertyId', column: 'property_id', targetTable: 'properties', label: 'Fastighet' },
  { field: 'projectId', column: 'project_id', targetTable: 'projects', label: 'Projekt' },
  { field: 'occupancyId', column: 'occupancy_id', targetTable: 'occupancies', label: 'Verksamhet' },
  { field: 'ownerId', column: 'owner_id', targetTable: 'property_owners', label: 'Fastighetsägare' },
  { field: 'workOrderId', column: 'workorder_id', targetTable: 'workorders', label: 'Ärende' },
];

export interface ResolvedTable {
  table: string;
  collectionKey: string;
}

export function resolveRecordTable(tableOrKey: string): ResolvedTable | null {
  const clean = String(tableOrKey || '').trim();
  if (!clean) return null;
  const colFromTable = TABLE_TO_COLLECTION.get(clean);
  if (colFromTable) return { table: clean, collectionKey: colFromTable };
  const tableFromCol = COLLECTION_TO_TABLE.get(clean);
  if (tableFromCol) return { table: tableFromCol, collectionKey: clean };
  return null;
}

export function isDeletableRecordTable(table: string): boolean {
  return TABLE_TO_COLLECTION.has(table) && !PROTECTED_DELETE_TABLES.has(table);
}

export function stripSecretFields(record: Row): Row {
  const out: Row = {};
  for (const [key, val] of Object.entries(record)) {
    if (SECRET_RECORD_FIELDS.has(key)) continue;
    out[key] = val;
  }
  return out;
}

export interface StoredRecordMeta {
  table: string;
  collectionKey: string;
  recordId: string;
  position: number;
  record: Row;
  version: number;
  updatedAt: string;
  updatedBy: string;
}

export interface RecordMutationResult {
  table: string;
  collectionKey: string;
  recordId: string;
  record: Row | null;
  version: number;
  previousVersion: number;
  previousUpdatedBy: string;
  updatedAt: string;
  updatedBy: string;
  generation: number;
  alreadyExisted?: boolean;
  deleted?: boolean;
}

export interface BootstrapPayload {
  generation: number;
  data: Record<string, unknown>;
  docCountsByProperty: Record<string, number>;
  attachmentCountsByProperty: Record<string, number>;
  heavyTableCounts: {
    property_docs: number;
    attachments: number;
  };
}

export class RecordStoreError extends Error {
  status: number;
  code: string;
  constructor(status: number, message: string, code = 'RECORD_STORE_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * Re-entrant process-local write mutex (RLock equivalent for Node.js single-threaded runtime
 * with async backup/sync serialization).
 */
class ProcessWriteLock {
  private depth = 0;
  private asyncChain: Promise<void> = Promise.resolve();

  runSync<T>(fn: () => T): T {
    this.depth += 1;
    try {
      return fn();
    } finally {
      this.depth -= 1;
    }
  }

  async runAsync<T>(fn: () => Promise<T> | T): Promise<T> {
    if (this.depth > 0) {
      return await fn();
    }
    let release!: () => void;
    const prev = this.asyncChain;
    this.asyncChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    this.depth += 1;
    try {
      return await fn();
    } finally {
      this.depth -= 1;
      release();
    }
  }
}

export class LocalRecordStore {
  readonly dbPath: string;
  private readonly lock = new ProcessWriteLock();

  constructor(dbPath: string) {
    this.dbPath = dbPath;
  }

  /**
   * Ensure local fastighet.db exists and is initialized with the exact Fastighetssystem schema.
   * Never modifies the schema of an existing fastighet.db.
   */
  ensureInitialized(seedBundle: BackupBundle): void {
    this.lock.runSync(() => {
      mkdirSync(dirname(this.dbPath), { recursive: true });
      if (!existsSync(this.dbPath)) {
        createBundleDb(this.dbPath, seedBundle, false);
      }
      // Switch the local working copy to WAL + foreign_keys + 15s busy_timeout
      const db = this.openConnection();
      db.close();
    });
  }

  /**
   * Open a local SQLite connection with required pragmas:
   * - PRAGMA foreign_keys = ON
   * - PRAGMA journal_mode = WAL
   * - PRAGMA busy_timeout = 15000 (15.0s)
   */
  private openConnection(): DatabaseSync {
    const db = new DatabaseSync(this.dbPath, { enableForeignKeyConstraints: true });
    try {
      db.exec(`PRAGMA trusted_schema = OFF; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};`);
      const aid = db.prepare('PRAGMA application_id').get()?.application_id;
      const userVer = db.prepare('PRAGMA user_version').get()?.user_version;
      if (aid !== APPLICATION_ID || userVer !== SCHEMA_VERSION) {
        throw new RecordStoreError(400, 'Filen är inte en giltig Fastighetssystem SQLite-databas.', 'INVALID_DB');
      }
      db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  private withTx<T>(db: DatabaseSync, fn: () => T): T {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        db.exec('ROLLBACK');
      } catch {
        // ignore rollback error if already rolled back
      }
      throw error;
    }
  }

  private bumpGeneration(db: DatabaseSync, ensureCollectionKey?: string): number {
    const meta = db
      .prepare('SELECT generation, arrays_json FROM fastighet_meta WHERE singleton = 1')
      .get() as { generation: number; arrays_json: string } | undefined;
    if (!meta) {
      throw new RecordStoreError(500, 'fastighet_meta saknas i databasen.', 'MISSING_META');
    }
    const nextGen = Number(meta.generation || 0) + 1;
    let nextArraysJson = meta.arrays_json;
    if (ensureCollectionKey) {
      try {
        const parsed = JSON.parse(meta.arrays_json) as { keys: string[]; nestedArrays: string[][] };
        if (Array.isArray(parsed.keys) && !parsed.keys.includes(ensureCollectionKey)) {
          parsed.keys.push(ensureCollectionKey);
          nextArraysJson = JSON.stringify(parsed);
        }
      } catch {
        // keep existing arrays_json
      }
    }
    db.prepare('UPDATE fastighet_meta SET generation = ?, arrays_json = ? WHERE singleton = 1').run(
      nextGen,
      nextArraysJson
    );
    return nextGen;
  }

  private validateForeignKeys(db: DatabaseSync, table: string, record: Row): Record<string, string | null> {
    const resolvedLinks: Record<string, string | null> = {
      property_id: null,
      project_id: null,
      occupancy_id: null,
      owner_id: null,
      workorder_id: null,
    };
    for (const fk of FK_CHECKS) {
      const rawVal = str(record[fk.field]).trim();
      if (!rawVal) {
        resolvedLinks[fk.column] = null;
        continue;
      }
      if (fk.targetTable === table) {
        resolvedLinks[fk.column] = rawVal;
        continue;
      }
      const found = db
        .prepare(`SELECT 1 AS ok FROM ${ident(fk.targetTable)} WHERE record_id = ? LIMIT 1`)
        .get(rawVal);
      if (!found) {
        throw new RecordStoreError(
          400,
          `Ogiltig referens: ${fk.label} (${fk.field}="${rawVal}") finns inte i ${fk.targetTable}.`,
          'INVALID_FOREIGN_KEY'
        );
      }
      resolvedLinks[fk.column] = rawVal;
    }
    return resolvedLinks;
  }

  private extractIndexColumns(record: Row): {
    objectNo: string;
    name: string;
    address: string;
    propertyDesignation: string;
  } {
    return {
      objectNo: str(record.objectNo),
      name: str(record.name || record.title),
      address: str(record.address),
      propertyDesignation: str(record.propertyDesignation),
    };
  }

  propertyCounts(): { active: number; archived: number } {
    const db = this.openConnection();
    try {
      const row = db.prepare(`SELECT count(*) AS total,
        count(*) FILTER (WHERE json_extract(raw_json, '$.archived') = 1) AS archived
        FROM properties`).get()!;
      return { active: Number(row.total) - Number(row.archived), archived: Number(row.archived) };
    } finally { db.close(); }
  }

  getGeneration(): number {
    if (!existsSync(this.dbPath)) return 0;
    const db = this.openConnection();
    try {
      const row = db.prepare('SELECT generation FROM fastighet_meta WHERE singleton = 1').get() as
        | { generation: number }
        | undefined;
      return Number(row?.generation || 0);
    } finally {
      db.close();
    }
  }

  getRecord(tableOrKey: string, recordId: string): StoredRecordMeta | null {
    const resolved = resolveRecordTable(tableOrKey);
    if (!resolved) {
      throw new RecordStoreError(400, `Okänd tabell: ${tableOrKey}`, 'UNKNOWN_TABLE');
    }
    const cleanId = str(recordId).trim();
    if (!cleanId) return null;
    const db = this.openConnection();
    try {
      const row = db
        .prepare(
          `SELECT record_id, position, raw_json, version, updated_at, updated_by
           FROM ${ident(resolved.table)} WHERE record_id = ? LIMIT 1`
        )
        .get(cleanId) as
        | {
            record_id: string;
            position: number;
            raw_json: string;
            version: number;
            updated_at: string;
            updated_by: string;
          }
        | undefined;
      if (!row) return null;
      return {
        table: resolved.table,
        collectionKey: resolved.collectionKey,
        recordId: row.record_id,
        position: Number(row.position),
        record: JSON.parse(row.raw_json) as Row,
        version: Number(row.version || 1),
        updatedAt: str(row.updated_at),
        updatedBy: str(row.updated_by),
      };
    } finally {
      db.close();
    }
  }

  listRecords(tableOrKey: string, limit = 500): StoredRecordMeta[] {
    const resolved = resolveRecordTable(tableOrKey);
    if (!resolved) {
      throw new RecordStoreError(400, `Okänd tabell: ${tableOrKey}`, 'UNKNOWN_TABLE');
    }
    const safeLimit = Math.max(1, Math.min(5000, Math.floor(limit)));
    const db = this.openConnection();
    try {
      const rows = db
        .prepare(
          `SELECT record_id, position, raw_json, version, updated_at, updated_by
           FROM ${ident(resolved.table)} ORDER BY position ASC LIMIT ?`
        )
        .all(safeLimit) as Array<{
        record_id: string;
        position: number;
        raw_json: string;
        version: number;
        updated_at: string;
        updated_by: string;
      }>;
      return rows.map((row) => ({
        table: resolved.table,
        collectionKey: resolved.collectionKey,
        recordId: row.record_id,
        position: Number(row.position),
        record: stripSecretFields(JSON.parse(row.raw_json) as Row),
        version: Number(row.version || 1),
        updatedAt: str(row.updated_at),
        updatedBy: str(row.updated_by),
      }));
    } finally {
      db.close();
    }
  }

  createRecord(
    tableOrKey: string,
    payload: Row,
    actor: string,
    options?: {
      recordId?: string;
      timestamp?: string;
      idempotent?: boolean;
      skipFkValidation?: boolean;
    }
  ): RecordMutationResult {
    const resolved = resolveRecordTable(tableOrKey);
    if (!resolved) {
      throw new RecordStoreError(400, `Okänd tabell: ${tableOrKey}`, 'UNKNOWN_TABLE');
    }
    if (!isObject(payload)) {
      throw new RecordStoreError(400, 'Postdata måste vara ett JSON-objekt.', 'INVALID_PAYLOAD');
    }
    const cleanActor = str(actor).trim() || 'Okänd';
    const ts = options?.timestamp || new Date().toISOString();

    return this.lock.runSync(() => {
      const db = this.openConnection();
      try {
        return this.withTx(db, () => {
          const sanitized = stripSecretFields(payload);
          const candidateId =
            str(options?.recordId).trim() ||
            str(sanitized.id).trim() ||
            `${resolved.table.slice(0, 4)}-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;

          const existing = db
            .prepare(
              `SELECT record_id, position, raw_json, version, updated_at, updated_by
               FROM ${ident(resolved.table)} WHERE record_id = ? LIMIT 1`
            )
            .get(candidateId) as
            | {
                record_id: string;
                position: number;
                raw_json: string;
                version: number;
                updated_at: string;
                updated_by: string;
              }
            | undefined;

          if (existing) {
            if (!options?.idempotent) {
              throw new RecordStoreError(
                409,
                `Posten "${candidateId}" finns redan i ${resolved.table}.`,
                'DUPLICATE_RECORD'
              );
            }
            const currentObj = JSON.parse(existing.raw_json) as Row;
            const merged: Row = {
              ...currentObj,
              ...sanitized,
              id: candidateId,
              updatedAt: ts,
              updatedBy: cleanActor,
            };
            const links = options?.skipFkValidation
              ? this.resolveLinksLenient(db, resolved.table, merged)
              : this.validateForeignKeys(db, resolved.table, merged);
            const idx = this.extractIndexColumns(merged);
            const nextVersion = Number(existing.version || 1) + 1;
            const jsonText = JSON.stringify(projectData(merged, resolved.collectionKey));

            db.prepare(
              `UPDATE ${ident(resolved.table)}
               SET property_id = ?, project_id = ?, occupancy_id = ?, owner_id = ?, workorder_id = ?,
                   object_no = ?, name = ?, address = ?, property_designation = ?,
                   raw_json = ?, version = ?, updated_at = ?, updated_by = ?
               WHERE record_id = ?`
            ).run(
              links.property_id,
              links.project_id,
              links.occupancy_id,
              links.owner_id,
              links.workorder_id,
              idx.objectNo,
              idx.name,
              idx.address,
              idx.propertyDesignation,
              jsonText,
              nextVersion,
              ts,
              cleanActor,
              candidateId
            );
            const generation = this.bumpGeneration(db, resolved.collectionKey);
            return {
              table: resolved.table,
              collectionKey: resolved.collectionKey,
              recordId: candidateId,
              record: stripSecretFields(merged),
              version: nextVersion,
              previousVersion: Number(existing.version || 1),
              previousUpdatedBy: str(existing.updated_by),
              updatedAt: ts,
              updatedBy: cleanActor,
              generation,
              alreadyExisted: true,
            };
          }

          const record: Row = {
            ...sanitized,
            id: candidateId,
            createdAt: str(sanitized.createdAt) || ts,
            updatedAt: ts,
            updatedBy: cleanActor,
          };

          const links = options?.skipFkValidation
            ? this.resolveLinksLenient(db, resolved.table, record)
            : this.validateForeignKeys(db, resolved.table, record);
          const idx = this.extractIndexColumns(record);
          const maxPosRow = db
            .prepare(`SELECT COALESCE(MAX(position), -1) AS max_pos FROM ${ident(resolved.table)}`)
            .get() as { max_pos: number };
          const nextPosition = Number(maxPosRow?.max_pos ?? -1) + 1;
          const jsonText = JSON.stringify(projectData(record, resolved.collectionKey));

          db.prepare(
            `INSERT INTO ${ident(resolved.table)}
              (record_id, position, property_id, project_id, occupancy_id, owner_id, workorder_id,
               object_no, name, address, property_designation, raw_json, version, updated_at, updated_by)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
          ).run(
            candidateId,
            nextPosition,
            links.property_id,
            links.project_id,
            links.occupancy_id,
            links.owner_id,
            links.workorder_id,
            idx.objectNo,
            idx.name,
            idx.address,
            idx.propertyDesignation,
            jsonText,
            ts,
            cleanActor
          );

          const generation = this.bumpGeneration(db, resolved.collectionKey);
          return {
            table: resolved.table,
            collectionKey: resolved.collectionKey,
            recordId: candidateId,
            record: stripSecretFields(record),
            version: 1,
            previousVersion: 0,
            previousUpdatedBy: '',
            updatedAt: ts,
            updatedBy: cleanActor,
            generation,
            alreadyExisted: false,
          };
        });
      } finally {
        db.close();
      }
    });
  }

  patchRecord(
    tableOrKey: string,
    recordId: string,
    patchPayload: Row,
    actor: string,
    options?: {
      timestamp?: string;
      skipFkValidation?: boolean;
    }
  ): RecordMutationResult {
    const resolved = resolveRecordTable(tableOrKey);
    if (!resolved) {
      throw new RecordStoreError(400, `Okänd tabell: ${tableOrKey}`, 'UNKNOWN_TABLE');
    }
    const cleanId = str(recordId).trim();
    if (!cleanId) {
      throw new RecordStoreError(400, 'recordId krävs.', 'MISSING_ID');
    }
    if (!isObject(patchPayload)) {
      throw new RecordStoreError(400, 'Ändringsdata måste vara ett JSON-objekt.', 'INVALID_PAYLOAD');
    }
    const cleanActor = str(actor).trim() || 'Okänd';
    const ts = options?.timestamp || new Date().toISOString();

    return this.lock.runSync(() => {
      const db = this.openConnection();
      try {
        return this.withTx(db, () => {
          const existing = db
            .prepare(
              `SELECT record_id, position, raw_json, version, updated_at, updated_by
               FROM ${ident(resolved.table)} WHERE record_id = ? LIMIT 1`
            )
            .get(cleanId) as
            | {
                record_id: string;
                position: number;
                raw_json: string;
                version: number;
                updated_at: string;
                updated_by: string;
              }
            | undefined;

          if (!existing) {
            throw new RecordStoreError(
              404,
              `Posten "${cleanId}" hittades inte i ${resolved.table}.`,
              'NOT_FOUND'
            );
          }

          const currentObj = JSON.parse(existing.raw_json) as Row;
          const sanitizedPatch = stripSecretFields(patchPayload);
          delete sanitizedPatch.id;

          const merged: Row = {
            ...currentObj,
            ...sanitizedPatch,
            id: cleanId,
            updatedAt: ts,
            updatedBy: cleanActor,
          };

          const links = options?.skipFkValidation
            ? this.resolveLinksLenient(db, resolved.table, merged)
            : this.validateForeignKeys(db, resolved.table, merged);
          const idx = this.extractIndexColumns(merged);
          const previousVersion = Number(existing.version || 1);
          const nextVersion = previousVersion + 1;
          const jsonText = JSON.stringify(projectData(merged, resolved.collectionKey));

          db.prepare(
            `UPDATE ${ident(resolved.table)}
             SET property_id = ?, project_id = ?, occupancy_id = ?, owner_id = ?, workorder_id = ?,
                 object_no = ?, name = ?, address = ?, property_designation = ?,
                 raw_json = ?, version = ?, updated_at = ?, updated_by = ?
             WHERE record_id = ?`
          ).run(
            links.property_id,
            links.project_id,
            links.occupancy_id,
            links.owner_id,
            links.workorder_id,
            idx.objectNo,
            idx.name,
            idx.address,
            idx.propertyDesignation,
            jsonText,
            nextVersion,
            ts,
            cleanActor,
            cleanId
          );

          const generation = this.bumpGeneration(db, resolved.collectionKey);
          return {
            table: resolved.table,
            collectionKey: resolved.collectionKey,
            recordId: cleanId,
            record: stripSecretFields(merged),
            version: nextVersion,
            previousVersion,
            previousUpdatedBy: str(existing.updated_by),
            updatedAt: ts,
            updatedBy: cleanActor,
            generation,
          };
        });
      } finally {
        db.close();
      }
    });
  }

  deleteRecord(
    tableOrKey: string,
    recordId: string,
    actor: string,
    options?: { idempotent?: boolean; timestamp?: string }
  ): RecordMutationResult {
    const resolved = resolveRecordTable(tableOrKey);
    if (!resolved) {
      throw new RecordStoreError(400, `Okänd tabell: ${tableOrKey}`, 'UNKNOWN_TABLE');
    }
    if (!isDeletableRecordTable(resolved.table)) {
      throw new RecordStoreError(
        403,
        `Radering är inte tillåten för tabellen ${resolved.table}.`,
        'DELETE_NOT_ALLOWED'
      );
    }
    const cleanId = str(recordId).trim();
    if (!cleanId) {
      throw new RecordStoreError(400, 'recordId krävs.', 'MISSING_ID');
    }
    const cleanActor = str(actor).trim() || 'Okänd';
    const ts = options?.timestamp || new Date().toISOString();

    return this.lock.runSync(() => {
      const db = this.openConnection();
      try {
        return this.withTx(db, () => {
          const existing = db
            .prepare(
              `SELECT record_id, version, updated_by FROM ${ident(resolved.table)} WHERE record_id = ? LIMIT 1`
            )
            .get(cleanId) as { record_id: string; version: number; updated_by: string } | undefined;

          if (!existing) {
            if (options?.idempotent) {
              return {
                table: resolved.table,
                collectionKey: resolved.collectionKey,
                recordId: cleanId,
                record: null,
                version: 0,
                previousVersion: 0,
                previousUpdatedBy: '',
                updatedAt: ts,
                updatedBy: cleanActor,
                generation: this.getGenerationInTx(db),
                deleted: false,
              };
            }
            throw new RecordStoreError(
              404,
              `Posten "${cleanId}" hittades inte i ${resolved.table}.`,
              'NOT_FOUND'
            );
          }

          db.prepare(`DELETE FROM ${ident(resolved.table)} WHERE record_id = ?`).run(cleanId);
          const generation = this.bumpGeneration(db);
          return {
            table: resolved.table,
            collectionKey: resolved.collectionKey,
            recordId: cleanId,
            record: null,
            version: Number(existing.version || 1),
            previousVersion: Number(existing.version || 1),
            previousUpdatedBy: str(existing.updated_by),
            updatedAt: ts,
            updatedBy: cleanActor,
            generation,
            deleted: true,
          };
        });
      } finally {
        db.close();
      }
    });
  }

  private getGenerationInTx(db: DatabaseSync): number {
    const row = db.prepare('SELECT generation FROM fastighet_meta WHERE singleton = 1').get() as
      | { generation: number }
      | undefined;
    return Number(row?.generation || 0);
  }

  private resolveLinksLenient(db: DatabaseSync, table: string, record: Row): Record<string, string | null> {
    const resolvedLinks: Record<string, string | null> = {
      property_id: null,
      project_id: null,
      occupancy_id: null,
      owner_id: null,
      workorder_id: null,
    };
    for (const fk of FK_CHECKS) {
      const rawVal = str(record[fk.field]).trim();
      if (!rawVal) continue;
      if (fk.targetTable === table) {
        resolvedLinks[fk.column] = rawVal;
        continue;
      }
      const found = db
        .prepare(`SELECT 1 AS ok FROM ${ident(fk.targetTable)} WHERE record_id = ? LIMIT 1`)
        .get(rawVal);
      if (found) {
        resolvedLinks[fk.column] = rawVal;
      }
    }
    return resolvedLinks;
  }

  /**
   * Bootstrap payload excluding heavy document/attachment tables (property_docs, attachments),
   * providing precomputed counts per property for fast initial load.
   */
  getBootstrapData(): BootstrapPayload {
    const db = this.openConnection();
    try {
      const meta = db
        .prepare('SELECT generation, misc_json, arrays_json FROM fastighet_meta WHERE singleton = 1')
        .get() as { generation: number; misc_json: string; arrays_json: string } | undefined;
      if (!meta) {
        throw new RecordStoreError(500, 'FASTIGHETSSYSTEM-databasen är inte initierad.', 'MISSING_META');
      }
      const { keys, nestedArrays } = JSON.parse(meta.arrays_json) as {
        keys: string[];
        nestedArrays: string[][];
      };
      const data: Record<string, unknown> = JSON.parse(meta.misc_json) as Row;

      for (const [key, table] of collections) {
        if (HEAVY_BOOTSTRAP_COLLECTIONS.has(key)) continue;
        if (!keys.includes(key)) {
          data[key] = [];
          continue;
        }
        const rows = db
          .prepare(`SELECT record_id, raw_json FROM ${ident(table)} ORDER BY position ASC`)
          .all() as Array<{ record_id: string; raw_json: string }>;
        data[key] = rows.map((row, idx) => {
          const parsed = stripSecretFields(JSON.parse(row.raw_json) as Row);
          if (key === 'projects') {
            for (const [childKey, childTable] of childCollections) {
              if (nestedArrays[idx]?.includes(childKey)) {
                parsed[childKey] = db
                  .prepare(`SELECT raw_json FROM ${ident(childTable)} WHERE project_id = ? ORDER BY position ASC`)
                  .all(row.record_id)
                  .map((c) => JSON.parse(str((c as { raw_json: string }).raw_json)));
              }
            }
          }
          return parsed;
        });
      }

      const docCountsByProperty: Record<string, number> = {};
      const docCountRows = db
        .prepare(
          `SELECT property_id, COUNT(*) AS cnt FROM property_docs WHERE property_id IS NOT NULL GROUP BY property_id`
        )
        .all() as Array<{ property_id: string; cnt: number }>;
      for (const row of docCountRows) {
        if (row.property_id) docCountsByProperty[row.property_id] = Number(row.cnt || 0);
      }

      const attachmentCountsByProperty: Record<string, number> = {};
      const attCountRows = db
        .prepare(
          `SELECT property_id, COUNT(*) AS cnt FROM attachments WHERE property_id IS NOT NULL GROUP BY property_id`
        )
        .all() as Array<{ property_id: string; cnt: number }>;
      for (const row of attCountRows) {
        if (row.property_id) attachmentCountsByProperty[row.property_id] = Number(row.cnt || 0);
      }

      const totalDocs = Number(
        (db.prepare('SELECT COUNT(*) AS cnt FROM property_docs').get() as { cnt: number } | undefined)?.cnt || 0
      );
      const totalAtts = Number(
        (db.prepare('SELECT COUNT(*) AS cnt FROM attachments').get() as { cnt: number } | undefined)?.cnt || 0
      );

      return {
        generation: Number(meta.generation || 0),
        data,
        docCountsByProperty,
        attachmentCountsByProperty,
        heavyTableCounts: {
          property_docs: totalDocs,
          attachments: totalAtts,
        },
      };
    } finally {
      db.close();
    }
  }

  /** Lazy-load documents and attachments for a single property from local SQLite. */
  getPropertyDocs(propertyId: string): { propertyId: string; docs: Row[]; attachments: Row[] } {
    const cleanId = str(propertyId).trim();
    if (!cleanId) {
      throw new RecordStoreError(400, 'propertyId krävs.', 'MISSING_ID');
    }
    const db = this.openConnection();
    try {
      const docRows = db
        .prepare('SELECT raw_json FROM property_docs WHERE property_id = ? ORDER BY position ASC')
        .all(cleanId) as Array<{ raw_json: string }>;
      const attRows = db
        .prepare('SELECT raw_json FROM attachments WHERE property_id = ? ORDER BY position ASC')
        .all(cleanId) as Array<{ raw_json: string }>;
      return {
        propertyId: cleanId,
        docs: docRows.map((r) => stripSecretFields(JSON.parse(r.raw_json) as Row)),
        attachments: attRows.map((r) => stripSecretFields(JSON.parse(r.raw_json) as Row)),
      };
    } finally {
      db.close();
    }
  }

  /** Read the complete BackupBundle from local fastighet.db (preserving 100% compatibility with fastighetStorage). */
  readFullBundle(): { bundle: BackupBundle; generation: number } {
    const db = this.openConnection();
    try {
      const meta = db
        .prepare('SELECT generation, export_json, misc_json, arrays_json FROM fastighet_meta WHERE singleton = 1')
        .get() as
        | { generation: number; export_json: string; misc_json: string; arrays_json: string }
        | undefined;
      if (!meta) throw new RecordStoreError(500, 'FASTIGHETSSYSTEM-databasen är inte fullständigt initierad.', 'MISSING_META');
      const { keys, nestedArrays } = JSON.parse(meta.arrays_json) as {
        keys: string[];
        nestedArrays: string[][];
      };
      const data = JSON.parse(meta.misc_json) as Row;
      for (const [key, table] of collections) {
        if (!keys.includes(key)) continue;
        const rows = db
          .prepare(`SELECT record_id, raw_json FROM ${ident(table)} ORDER BY position ASC`)
          .all() as Array<{ record_id: string; raw_json: string }>;
        data[key] = rows.map((row, i) => {
          const restored = JSON.parse(row.raw_json) as Row;
          if (key === 'projects') {
            for (const [childKey, childTable] of childCollections) {
              if (nestedArrays[i]?.includes(childKey)) {
                restored[childKey] = db
                  .prepare(`SELECT raw_json FROM ${ident(childTable)} WHERE project_id = ? ORDER BY position ASC`)
                  .all(row.record_id)
                  .map((child) => JSON.parse(str((child as { raw_json: string }).raw_json)));
              }
            }
          }
          return restored;
        });
      }
      return {
        bundle: { ...(JSON.parse(meta.export_json) as Record<string, unknown>), data } as BackupBundle,
        generation: Number(meta.generation || 1),
      };
    } finally {
      db.close();
    }
  }

  /**
   * Synchronize a full BackupBundle into local fastighet.db (used when legacy endpoints mutate fastighetStorage).
   * Preserves exact schema and increments generation.
   */
  syncFromBundle(bundle: BackupBundle): number {
    return this.lock.runSync(() => {
      if (!existsSync(this.dbPath)) {
        mkdirSync(dirname(this.dbPath), { recursive: true });
        createBundleDb(this.dbPath, bundle, false);
        const conn = this.openConnection();
        conn.close();
        return 1;
      }
      const db = this.openConnection();
      try {
        return this.withTx(db, () => {
          const meta = db
            .prepare('SELECT generation FROM fastighet_meta WHERE singleton = 1')
            .get() as { generation: number } | undefined;
          const nextGen = Number(meta?.generation || 0) + 1;

          const { data: current, ...header } = bundle;
          const data = (current || {}) as Row;
          const arrays = new Map<string, Row[]>();
          const idsets = new Map<string, Set<string>>();
          const asRows = (val: unknown): Row[] | undefined =>
            Array.isArray(val) && val.every(isObject) ? val : undefined;

          const misc = Object.fromEntries(
            Object.entries(data).filter(([key, value]) => !knownCollections.has(key) || !asRows(value))
          );

          for (const [key] of collections) {
            const items = asRows(data[key]);
            if (items) arrays.set(key, items);
            const ids = new Set<string>();
            items?.forEach((item, index) => {
              ids.add(makeRowId(item, key, index));
            });
            idsets.set(key, ids);
          }

          const resolveLink = (row: Row, field: string, ids: Set<string> | undefined): string | null => {
            const v = str(row[field]).trim();
            return ids?.has(v) ? v : null;
          };

          for (const [key, table] of collections) {
            const items = arrays.get(key) ?? [];
            const stmt = db.prepare(`INSERT INTO ${ident(table)}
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
              stmt.run(
                makeRowId(row, key, i),
                i,
                resolveLink(row, 'propertyId', idsets.get('properties')),
                resolveLink(row, 'projectId', idsets.get('projects')),
                resolveLink(row, 'occupancyId', idsets.get('occupancies')),
                resolveLink(row, 'ownerId', idsets.get('propertyOwners')),
                resolveLink(row, 'workOrderId', idsets.get('workorders')),
                str(row.objectNo),
                str(row.name || row.title),
                str(row.address),
                str(row.propertyDesignation),
                JSON.stringify(projectData(row, key)),
                str(row.updatedAt),
                str(row.updatedBy)
              );
            }

            const nextIds = idsets.get(key);
            const drop = db.prepare(`DELETE FROM ${ident(table)} WHERE record_id = ?`);
            for (const row of db.prepare(`SELECT record_id FROM ${ident(table)}`).all()) {
              const id = str((row as { record_id: string }).record_id);
              if (!nextIds?.has(id)) drop.run(id);
            }
          }

          for (const [childKey, childTable] of childCollections) {
            const projects = arrays.get('projects') ?? [];
            const upsert = db.prepare(`INSERT INTO ${ident(childTable)}
              (project_id, record_id, position, raw_json, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(project_id, record_id) DO UPDATE SET position=excluded.position,
                raw_json=excluded.raw_json, updated_at=excluded.updated_at, updated_by=excluded.updated_by,
                version=version + (raw_json <> excluded.raw_json)
              WHERE position <> excluded.position OR raw_json <> excluded.raw_json`);
            const select = db.prepare(`SELECT record_id FROM ${ident(childTable)} WHERE project_id = ?`);
            const drop = db.prepare(`DELETE FROM ${ident(childTable)} WHERE project_id = ? AND record_id = ?`);
            for (const [pIndex, project] of projects.entries()) {
              const pid = makeRowId(project, 'projects', pIndex);
              const all = Array.isArray(project[childKey]) ? (project[childKey] as unknown[]) : [];
              const ids = new Set<string>();
              for (const [i, value] of all.entries()) {
                const row = isObject(value) ? value : {};
                const cid = makeRowId(row, childKey, i);
                if (ids.has(cid)) continue;
                ids.add(cid);
                upsert.run(pid, cid, i, JSON.stringify(value), str(row.updatedAt), str(row.updatedBy));
              }
              for (const child of select.all(pid)) {
                const cid = str((child as { record_id: string }).record_id);
                if (!ids.has(cid)) drop.run(pid, cid);
              }
            }
          }

          const nestedArrays = (arrays.get('projects') ?? []).map((p) =>
            childCollections.filter(([k]) => Array.isArray(p[k])).map(([k]) => k)
          );
          db.prepare(
            `INSERT INTO fastighet_meta VALUES (1, ?, ?, ?, ?)
             ON CONFLICT(singleton) DO UPDATE SET
               generation=excluded.generation, export_json=excluded.export_json,
               misc_json=excluded.misc_json, arrays_json=excluded.arrays_json`
          ).run(
            nextGen,
            JSON.stringify(header),
            JSON.stringify(misc),
            JSON.stringify({ keys: [...arrays.keys()], nestedArrays })
          );
          return nextGen;
        });
      } finally {
        db.close();
      }
    });
  }

  /**
   * Export a consistent snapshot of the local fastighet.db using SQLite's built-in backup() API
   * to a temporary file followed by atomic rename (os.replace equivalent).
   */
  async exportAtomicBackup(destinationPath: string): Promise<string> {
    return this.lock.runAsync(async () => {
      const destDir = dirname(destinationPath);
      mkdirSync(destDir, { recursive: true });
      const tmpPath = join(
        destDir,
        `.fastighet-export-${process.pid}-${randomBytes(4).toString('hex')}.tmp`
      );
      const db = this.openConnection();
      try {
        await sqliteBackup(db, tmpPath);
      } catch (error) {
        try {
          if (existsSync(tmpPath)) unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
        throw error;
      } finally {
        db.close();
      }
      try {
        let lastErr: unknown;
        let renamed = false;
        for (let attempt = 0; attempt < 8; attempt += 1) {
          try {
            renameSync(tmpPath, destinationPath);
            renamed = true;
            break;
          } catch (err) {
            const code = (err as NodeJS.ErrnoException)?.code;
            lastErr = err;
            if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') throw err;
            await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
          }
        }
        if (!renamed) throw lastErr;
      } catch (error) {
        try {
          if (existsSync(tmpPath)) unlinkSync(tmpPath);
        } catch {
          // ignore cleanup failure
        }
        throw error;
      }
      return destinationPath;
    });
  }

  /** Verify an exported SQLite file is readable and 100% compatible with loadBundleDb. */
  static verifyExportedDb(filePath: string): { valid: boolean; generation: number } {
    const loaded = loadBundleDb(filePath);
    return { valid: Boolean(loaded?.bundle?.data), generation: loaded.generation };
  }
}
