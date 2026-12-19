import type { BackupBundle } from '../types/index.ts';

/**
 * Databasportabilitet: öppna exportformat (JSON/CSV/SQL) så att systemet
 * lätt kan integreras med och migreras till andra databaser.
 * Se docs/DATABAS.md.
 */

export const SUPPORTED_BUNDLE_VERSION = 3;

export type PortableSqlDialect = 'sqlite' | 'postgres' | 'mysql';

export interface BundleValidation {
  ok: boolean;
  bundle?: BackupBundle;
  errors: string[];
}

/** Validera en importerad export (BackupBundle eller omni-databas-omslag). */
export function validateImportBundle(input: unknown): BundleValidation {
  const errors: string[] = [];
  if (!input || typeof input !== 'object') {
    return { ok: false, errors: ['Filen innehåller ingen JSON-objektstruktur.'] };
  }
  let candidate: Record<string, unknown> = input as Record<string, unknown>;
  // omni-databas-omslag: { format: 'omni-databas', version: 2, data: BackupBundle }
  if (candidate.format === 'omni-databas') {
    if (typeof candidate.data === 'string') {
      return { ok: false, errors: ['Filen är krypterad. Exportera okrypterad JSON för migrering.'] };
    }
    candidate = (candidate.data || {}) as Record<string, unknown>;
  }
  const version = candidate.version;
  if (typeof version !== 'number') errors.push('Schemaversion (version) saknas eller är inte ett tal.');
  else if (version > SUPPORTED_BUNDLE_VERSION) {
    errors.push(
      `Schemaversion ${version} är nyare än stödd version ${SUPPORTED_BUNDLE_VERSION}. Uppdatera systemet före import.`
    );
  }
  const data = candidate.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    errors.push('Fältet data saknas eller är inte ett objekt med samlingar.');
  }
  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, bundle: candidate as unknown as BackupBundle, errors: [] };
}

/** Alla array-samlingar i en bundle (registers expanderas som egna samlingar). */
export function bundleCollections(bundle: BackupBundle): Record<string, Array<Record<string, unknown>>> {
  const out: Record<string, Array<Record<string, unknown>>> = {};
  const data = (bundle.data || {}) as Record<string, unknown>;
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value)) out[key] = value as Array<Record<string, unknown>>;
    else if (key === 'registers' && value && typeof value === 'object') {
      for (const [regKey, regValue] of Object.entries(value as Record<string, unknown>)) {
        if (Array.isArray(regValue)) out[`registers_${regKey}`] = regValue as Array<Record<string, unknown>>;
      }
    }
  }
  return out;
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** En CSV per samling. Nästlade objekt/arrayer JSON-kodas i cellen (förlustfritt). */
export function collectionToCsv(rows: Array<Record<string, unknown>>): string {
  const columns: string[] = [];
  for (const row of rows) {
    for (const key of Object.keys(row || {})) if (!columns.includes(key)) columns.push(key);
  }
  if (columns.length === 0) return '';
  const lines = [columns.map(csvCell).join(',')];
  for (const row of rows) lines.push(columns.map((c) => csvCell(row?.[c])).join(','));
  return lines.join('\n') + '\n';
}

export function bundleToCsvFiles(bundle: BackupBundle): Record<string, string> {
  const files: Record<string, string> = {};
  for (const [name, rows] of Object.entries(bundleCollections(bundle))) {
    files[`${name}.csv`] = collectionToCsv(rows);
  }
  return files;
}

function sqlIdent(name: string, dialect: PortableSqlDialect): string {
  const clean = name.replace(/[^A-Za-z0-9_]/g, '_');
  return dialect === 'mysql' ? `\`${clean}\`` : `"${clean}"`;
}

function sqlLiteral(value: unknown, dialect: PortableSqlDialect): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (typeof value === 'boolean') {
    if (dialect === 'postgres') return value ? 'TRUE' : 'FALSE';
    return value ? '1' : '0';
  }
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return `'${text.replace(/'/g, "''")}'`;
}

function columnType(rows: Array<Record<string, unknown>>, column: string, dialect: PortableSqlDialect): string {
  let sawNumber = false;
  let sawFloat = false;
  let sawBool = false;
  for (const row of rows) {
    const v = row?.[column];
    if (v === null || v === undefined) continue;
    if (typeof v === 'boolean') sawBool = true;
    else if (typeof v === 'number') {
      sawNumber = true;
      if (!Number.isInteger(v)) sawFloat = true;
    } else return dialect === 'postgres' ? 'TEXT' : dialect === 'mysql' ? 'LONGTEXT' : 'TEXT';
  }
  if (sawBool && !sawNumber) return dialect === 'postgres' ? 'BOOLEAN' : 'INTEGER';
  if (sawFloat) return dialect === 'postgres' ? 'DOUBLE PRECISION' : dialect === 'mysql' ? 'DOUBLE' : 'REAL';
  if (sawNumber) return dialect === 'mysql' ? 'BIGINT' : 'INTEGER';
  return 'TEXT';
}

/**
 * Generisk, förlustfri SQL-dump av alla samlingar (CREATE TABLE + INSERT).
 * För relationellt normaliserat schema, se src/utils/sqlMigration.ts.
 */
export function bundleToSql(bundle: BackupBundle, dialect: PortableSqlDialect = 'sqlite'): string {
  const lines: string[] = [
    `-- Fastighetssystem export ${bundle.exportedAt || ''} (schema version ${bundle.version})`,
    `-- Dialekt: ${dialect}. Nästlade fält lagras som JSON-text.`,
  ];
  if (dialect === 'sqlite') lines.push('PRAGMA foreign_keys = OFF;', 'BEGIN TRANSACTION;');
  if (dialect === 'postgres') lines.push('BEGIN;');
  for (const [name, rows] of Object.entries(bundleCollections(bundle))) {
    const columns: string[] = [];
    for (const row of rows) for (const k of Object.keys(row || {})) if (!columns.includes(k)) columns.push(k);
    if (columns.length === 0) continue;
    const table = sqlIdent(name, dialect);
    lines.push(`DROP TABLE IF EXISTS ${table};`);
    lines.push(
      `CREATE TABLE ${table} (${columns.map((c) => `${sqlIdent(c, dialect)} ${columnType(rows, c, dialect)}`).join(', ')});`
    );
    for (const row of rows) {
      lines.push(
        `INSERT INTO ${table} (${columns.map((c) => sqlIdent(c, dialect)).join(', ')}) VALUES (${columns
          .map((c) => sqlLiteral(row?.[c], dialect))
          .join(', ')});`
      );
    }
  }
  if (dialect !== 'mysql') lines.push('COMMIT;');
  return lines.join('\n') + '\n';
}
