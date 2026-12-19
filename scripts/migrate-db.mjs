#!/usr/bin/env node
/**
 * Migreringsverktyg: konvertera en Fastighetssystem-export (JSON) till
 * SQL (sqlite/postgres/mysql), CSV per samling eller validerad JSON.
 *
 * Exempel:
 *   node scripts/migrate-db.mjs export.json --format sql --dialect postgres --out migration.sql
 *   node scripts/migrate-db.mjs export.json --format csv --out ./csv-export
 *   node scripts/migrate-db.mjs export.json --format json --out validerad.json
 *
 * Inga beroenden. Se docs/DATABAS.md.
 */
import fs from 'node:fs';
import path from 'node:path';

const SUPPORTED_VERSION = 3;

function parseArgs(argv) {
  const args = { format: 'sql', dialect: 'sqlite', out: '' };
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--format') args.format = argv[++i];
    else if (a === '--dialect') args.dialect = argv[++i];
    else if (a === '--out') args.out = argv[++i];
    else if (a === '--help' || a === '-h') args.help = true;
    else positional.push(a);
  }
  args.input = positional[0];
  return args;
}

function fail(msg) {
  console.error(`Fel: ${msg}`);
  process.exit(1);
}

function loadBundle(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch {
    fail(`Kunde inte läsa ${file}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    fail('Filen är inte giltig JSON.');
  }
  if (parsed && parsed.format === 'omni-databas') {
    if (typeof parsed.data === 'string') fail('Filen är krypterad. Exportera okrypterad JSON för migrering.');
    parsed = parsed.data;
  }
  if (!parsed || typeof parsed !== 'object') fail('Exporten saknar objektstruktur.');
  if (typeof parsed.version !== 'number') fail('Schemaversion (version) saknas.');
  if (parsed.version > SUPPORTED_VERSION) {
    fail(`Schemaversion ${parsed.version} är nyare än stödd version ${SUPPORTED_VERSION}.`);
  }
  if (!parsed.data || typeof parsed.data !== 'object') fail('Fältet data saknas.');
  return parsed;
}

function collections(bundle) {
  const out = {};
  for (const [key, value] of Object.entries(bundle.data || {})) {
    if (Array.isArray(value)) out[key] = value;
    else if (key === 'registers' && value && typeof value === 'object') {
      for (const [rk, rv] of Object.entries(value)) if (Array.isArray(rv)) out[`registers_${rk}`] = rv;
    }
  }
  return out;
}

function columnsOf(rows) {
  const cols = [];
  for (const row of rows) for (const k of Object.keys(row || {})) if (!cols.includes(k)) cols.push(k);
  return cols;
}

function csvCell(v) {
  if (v === null || v === undefined) return '';
  const t = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return /[",\n\r;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

function toCsv(rows) {
  const cols = columnsOf(rows);
  if (!cols.length) return '';
  return [cols.map(csvCell).join(','), ...rows.map((r) => cols.map((c) => csvCell(r?.[c])).join(','))].join('\n') + '\n';
}

const ident = (n, d) => {
  const clean = String(n).replace(/[^A-Za-z0-9_]/g, '_');
  return d === 'mysql' ? `\`${clean}\`` : `"${clean}"`;
};

function literal(v, d) {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return d === 'postgres' ? (v ? 'TRUE' : 'FALSE') : v ? '1' : '0';
  const t = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return `'${t.replace(/'/g, "''")}'`;
}

function colType(rows, col, d) {
  let num = false, float = false, bool = false;
  for (const r of rows) {
    const v = r?.[col];
    if (v === null || v === undefined) continue;
    if (typeof v === 'boolean') bool = true;
    else if (typeof v === 'number') { num = true; if (!Number.isInteger(v)) float = true; }
    else return d === 'mysql' ? 'LONGTEXT' : 'TEXT';
  }
  if (bool && !num) return d === 'postgres' ? 'BOOLEAN' : 'INTEGER';
  if (float) return d === 'postgres' ? 'DOUBLE PRECISION' : d === 'mysql' ? 'DOUBLE' : 'REAL';
  if (num) return d === 'mysql' ? 'BIGINT' : 'INTEGER';
  return 'TEXT';
}

function toSql(bundle, dialect) {
  const lines = [`-- Fastighetssystem export ${bundle.exportedAt || ''} (schema version ${bundle.version})`, `-- Dialekt: ${dialect}`];
  if (dialect === 'sqlite') lines.push('PRAGMA foreign_keys = OFF;', 'BEGIN TRANSACTION;');
  if (dialect === 'postgres') lines.push('BEGIN;');
  for (const [name, rows] of Object.entries(collections(bundle))) {
    const cols = columnsOf(rows);
    if (!cols.length) continue;
    const table = ident(name, dialect);
    lines.push(`DROP TABLE IF EXISTS ${table};`);
    lines.push(`CREATE TABLE ${table} (${cols.map((c) => `${ident(c, dialect)} ${colType(rows, c, dialect)}`).join(', ')});`);
    for (const r of rows) {
      lines.push(`INSERT INTO ${table} (${cols.map((c) => ident(c, dialect)).join(', ')}) VALUES (${cols.map((c) => literal(r?.[c], dialect)).join(', ')});`);
    }
  }
  if (dialect !== 'mysql') lines.push('COMMIT;');
  return lines.join('\n') + '\n';
}

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.input) {
  console.log('Användning: node scripts/migrate-db.mjs <export.json> [--format sql|csv|json] [--dialect sqlite|postgres|mysql] [--out fil|mapp]');
  process.exit(args.help ? 0 : 1);
}
if (!['sql', 'csv', 'json'].includes(args.format)) fail(`Okänt format: ${args.format}`);
if (!['sqlite', 'postgres', 'mysql'].includes(args.dialect)) fail(`Okänd dialekt: ${args.dialect}`);

const bundle = loadBundle(args.input);
const cols = collections(bundle);
const total = Object.values(cols).reduce((n, r) => n + r.length, 0);

if (args.format === 'csv') {
  const dir = args.out || 'csv-export';
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, rows] of Object.entries(cols)) fs.writeFileSync(path.join(dir, `${name}.csv`), toCsv(rows));
  console.log(`Skrev ${Object.keys(cols).length} CSV-filer (${total} poster) till ${dir}/`);
} else {
  const content = args.format === 'sql' ? toSql(bundle, args.dialect) : JSON.stringify(bundle, null, 2) + '\n';
  if (args.out) {
    fs.writeFileSync(args.out, content);
    console.log(`Skrev ${args.out} (${Object.keys(cols).length} samlingar, ${total} poster).`);
  } else {
    process.stdout.write(content);
  }
}
