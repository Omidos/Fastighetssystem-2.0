import { createHash } from 'node:crypto';
import type { BackupBundle } from '../../src/types/index.ts';
import { validatePropertyDesignation } from '../../src/utils/propertyDesignation.ts';
import { collections, isObject, makeRowId, str, type Row } from './model.ts';

export interface TableForeignKeyDef {
  field: string;
  column: string;
  targetTable: string;
  targetCollectionKey: string;
  targetLabel: string;
}

export interface TableSchemaInfo {
  table: string;
  collectionKey: string;
  label: string;
  rowCount: number;
  columns: string[];
  foreignKeys: TableForeignKeyDef[];
}

export interface TableRowView {
  recordId: string;
  rowVersion: string;
  updatedAt: string;
  updatedBy: string;
  data: Record<string, unknown>;
  relations: Record<string, { targetTable: string; targetId: string; label: string }>;
}

export interface TsvPreviewRow {
  lineNumber: number;
  action: 'insert' | 'update' | 'error';
  recordId: string;
  changes: Record<string, unknown>;
  errors: string[];
}

export interface TsvImportPreview {
  table: string;
  headers: string[];
  recognizedHeaders: string[];
  unknownHeaders: string[];
  rows: TsvPreviewRow[];
  summary: { total: number; inserts: number; updates: number; errors: number };
  valid: boolean;
}

const TABLE_LABELS: Record<string, string> = {
  properties: 'Fastigheter / Lokaler',
  occupancies: 'Verksamheter',
  property_owners: 'Fastighetsägare',
  property_managers: 'Förvaltare',
  workorders: 'Ärenden / Felanmälningar',
  projects: 'Projekt',
  project_tasks: 'Projektuppgifter',
  project_documents: 'Projektdokument',
  project_meetings: 'Projektmöten',
  project_templates: 'Projektmallar',
  checklist_templates: 'Checklistmallar',
  installations: 'Installationer',
  passage_inventory: 'Passage & Larm',
  equipment: 'Utrustning',
  keys: 'Nycklar',
  boundaries: 'Gränsdragningar',
  property_docs: 'Fastighetsdokument',
  property_logs: 'Fastighetslogg',
  suppliers: 'Leverantörer',
  purchases: 'Inköp',
  budgets: 'Budgetar',
  planned_actions: 'Planerade åtgärder',
  attachments: 'Bilagor',
  users: 'Användare',
  todos: 'Att göra',
  news: 'Nyheter',
  absences: 'Frånvaro',
  notifications: 'Aviseringar',
  import_files: 'Importfiler',
};

const FK_DEFS: TableForeignKeyDef[] = [
  { field: 'propertyId', column: 'property_id', targetTable: 'properties', targetCollectionKey: 'properties', targetLabel: 'Fastigheter / Lokaler' },
  { field: 'projectId', column: 'project_id', targetTable: 'projects', targetCollectionKey: 'projects', targetLabel: 'Projekt' },
  { field: 'occupancyId', column: 'occupancy_id', targetTable: 'occupancies', targetCollectionKey: 'occupancies', targetLabel: 'Verksamheter' },
  { field: 'ownerId', column: 'owner_id', targetTable: 'property_owners', targetCollectionKey: 'propertyOwners', targetLabel: 'Fastighetsägare' },
  { field: 'workOrderId', column: 'workorder_id', targetTable: 'workorders', targetCollectionKey: 'workorders', targetLabel: 'Ärenden / Felanmälningar' },
];

const BLOCKED_FIELDS = new Set(['passwordHash', 'passwordSalt', 'password', 'token', 'sessionToken']);
const READONLY_FIELDS = new Set(['id', 'createdAt']);

const TABLE_TO_COLLECTION = new Map<string, string>(
  collections.map(([collectionKey, table]) => [table, collectionKey])
);

export function resolveCollectionKey(tableOrKey: string): { table: string; collectionKey: string } | null {
  const trimmed = tableOrKey.trim();
  const byTable = TABLE_TO_COLLECTION.get(trimmed);
  if (byTable) return { table: trimmed, collectionKey: byTable };
  const match = collections.find(([key]) => key === trimmed);
  if (match) return { table: match[1], collectionKey: match[0] };
  return null;
}

function getCollectionRows(bundle: BackupBundle, collectionKey: string): Row[] {
  const data = bundle?.data as unknown as Record<string, unknown> | undefined;
  if (!data || !Array.isArray(data[collectionKey])) return [];
  return (data[collectionKey] as unknown[]).filter(isObject);
}

function stripSecrets(row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) {
    if (BLOCKED_FIELDS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

export function computeRowVersion(row: Row): string {
  return createHash('sha256').update(JSON.stringify(row)).digest('hex').slice(0, 16);
}

function buildTargetIndex(bundle: BackupBundle): Map<string, Map<string, string>> {
  const index = new Map<string, Map<string, string>>();
  for (const fk of FK_DEFS) {
    if (index.has(fk.targetTable)) continue;
    const map = new Map<string, string>();
    const rows = getCollectionRows(bundle, fk.targetCollectionKey);
    rows.forEach((row, i) => {
      const id = makeRowId(row, fk.targetCollectionKey, i);
      const label = str(row.name || row.title || row.objectNo || id).trim() || id;
      map.set(id, label);
    });
    index.set(fk.targetTable, map);
  }
  return index;
}

function discoverColumns(rows: Row[]): string[] {
  const priority = [
    'id', 'objectNo', 'name', 'title', 'propertyDesignation', 'address', 'municipality',
    'propertyId', 'projectId', 'occupancyId', 'ownerId', 'workOrderId',
    'status', 'type', 'category', 'role', 'email', 'phone', 'updatedAt', 'updatedBy',
  ];
  const seen = new Set<string>();
  for (const row of rows.slice(0, 200)) {
    for (const [key, val] of Object.entries(row)) {
      if (BLOCKED_FIELDS.has(key)) continue;
      if (val !== null && typeof val === 'object') continue;
      seen.add(key);
    }
  }
  const ordered = priority.filter((k) => seen.has(k));
  const rest = [...seen].filter((k) => !ordered.includes(k)).sort();
  return [...ordered, ...rest];
}

export function getRelationalSchema(bundle: BackupBundle): TableSchemaInfo[] {
  return collections.map(([collectionKey, table]) => {
    const rows = getCollectionRows(bundle, collectionKey);
    const cols = discoverColumns(rows);
    const activeFks = FK_DEFS.filter(
      (fk) =>
        fk.targetTable !== table &&
        (cols.includes(fk.field) || rows.some((r) => typeof r[fk.field] === 'string' && String(r[fk.field]).trim()))
    );
    return {
      table,
      collectionKey,
      label: TABLE_LABELS[table] || table,
      rowCount: rows.length,
      columns: cols,
      foreignKeys: activeFks,
    };
  });
}

export function queryRelationalTable(
  bundle: BackupBundle,
  tableName: string,
  opts: { search?: string; filterField?: string; filterValue?: string; page?: number; pageSize?: number } = {}
) {
  const resolved = resolveCollectionKey(tableName);
  if (!resolved) return null;
  const rows = getCollectionRows(bundle, resolved.collectionKey);
  const columns = discoverColumns(rows);
  const targetIndex = buildTargetIndex(bundle);
  const search = (opts.search || '').trim().toLowerCase();
  const filterField = (opts.filterField || '').trim();
  const filterValue = (opts.filterValue || '').trim();

  const mapped: TableRowView[] = [];
  rows.forEach((row, index) => {
    const recordId = makeRowId(row, resolved.collectionKey, index);
    if (filterField && filterValue) {
      const candidate = filterField === 'id' ? recordId : String(row[filterField] ?? '');
      if (candidate !== filterValue) return;
    }
    const clean = stripSecrets(row);
    if (search) {
      const haystack = Object.values(clean)
        .filter((v) => v !== null && typeof v !== 'object')
        .map((v) => String(v).toLowerCase())
        .join(' ');
      if (!haystack.includes(search) && !recordId.toLowerCase().includes(search)) return;
    }
    const relations: TableRowView['relations'] = {};
    for (const fk of FK_DEFS) {
      if (fk.targetTable === resolved.table) continue;
      const val = str(row[fk.field]).trim();
      if (!val) continue;
      const targetMap = targetIndex.get(fk.targetTable);
      if (targetMap?.has(val)) {
        relations[fk.field] = {
          targetTable: fk.targetTable,
          targetId: val,
          label: targetMap.get(val) || val,
        };
      }
    }
    mapped.push({
      recordId,
      rowVersion: computeRowVersion(row),
      updatedAt: str(row.updatedAt),
      updatedBy: str(row.updatedBy),
      data: clean,
      relations,
    });
  });

  const pageSize = Math.min(Math.max(Number(opts.pageSize) || 50, 1), 200);
  const page = Math.max(Number(opts.page) || 1, 1);
  const total = mapped.length;
  const start = (page - 1) * pageSize;
  const slice = mapped.slice(start, start + pageSize);

  return {
    table: resolved.table,
    collectionKey: resolved.collectionKey,
    label: TABLE_LABELS[resolved.table] || resolved.table,
    columns,
    foreignKeys: FK_DEFS.filter((fk) => fk.targetTable !== resolved.table && columns.includes(fk.field)),
    total,
    page,
    pageSize,
    rows: slice,
  };
}

function coerceFieldValue(existing: unknown, raw: unknown): unknown {
  if (raw === null || raw === undefined) return '';
  if (typeof existing === 'number' && typeof raw === 'string') {
    const trimmed = raw.trim().replace(',', '.');
    if (trimmed === '') return undefined;
    const num = Number(trimmed);
    if (!Number.isFinite(num)) throw new Error(`Ogiltigt numeriskt värde: "${raw}".`);
    return num;
  }
  if (typeof existing === 'boolean' && typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (['true', '1', 'ja', 'sant'].includes(lower)) return true;
    if (['false', '0', 'nej', 'falskt', ''].includes(lower)) return false;
    throw new Error(`Ogiltigt sant/falskt-värde: "${raw}".`);
  }
  return raw;
}

function validateRowFields(
  bundle: BackupBundle,
  table: string,
  row: Row,
  updates: Record<string, unknown>,
  targetIndex: Map<string, Map<string, string>>
): string[] {
  const errors: string[] = [];
  for (const [key, value] of Object.entries(updates)) {
    if (BLOCKED_FIELDS.has(key)) {
      errors.push(`Fältet "${key}" kan inte redigeras via tabellverktyget.`);
      continue;
    }
    if (READONLY_FIELDS.has(key)) continue;
    const fk = FK_DEFS.find((def) => def.field === key && def.targetTable !== table);
    if (fk && typeof value === 'string' && value.trim()) {
      const targetMap = targetIndex.get(fk.targetTable);
      if (!targetMap?.has(value.trim())) {
        errors.push(`Ogiltig koppling i "${key}": "${value.trim()}" finns inte i ${fk.targetLabel}.`);
      }
    }
  }
  if (table === 'properties' && Object.prototype.hasOwnProperty.call(updates, 'propertyDesignation')) {
    const occupancies = getCollectionRows(bundle, 'occupancies')
      .filter((o) => str(o.propertyId) === str(row.id))
      .map((o) => str(o.name));
    const check = validatePropertyDesignation(String(updates.propertyDesignation ?? ''), {
      address: String(updates.address ?? row.address ?? ''),
      objectNo: String(updates.objectNo ?? row.objectNo ?? ''),
      occupancyNames: occupancies,
    });
    if (check.issue) {
      errors.push(`Ogiltig fastighetsbeteckning (${check.issue}): får inte vara adress, objektnummer eller verksamhetsnamn.`);
    }
  }
  return errors;
}

export function patchRelationalRow(
  bundle: BackupBundle,
  tableName: string,
  recordId: string,
  updates: Record<string, unknown>,
  expectedVersion: string | undefined,
  actor: string
): { ok: true; bundle: BackupBundle; row: TableRowView } | { ok: false; status: number; error: string } {
  const resolved = resolveCollectionKey(tableName);
  if (!resolved) return { ok: false, status: 404, error: 'Tabellen hittades inte.' };
  if (!isObject(updates) || Object.keys(updates).length === 0) {
    return { ok: false, status: 400, error: 'Ange minst ett fält att uppdatera.' };
  }

  const nextBundle = structuredClone(bundle);
  const rows = getCollectionRows(nextBundle, resolved.collectionKey);
  const idx = rows.findIndex((r, i) => makeRowId(r, resolved.collectionKey, i) === recordId);
  if (idx < 0) return { ok: false, status: 404, error: 'Posten hittades inte i tabellen.' };

  const current = rows[idx];
  const currentVersion = computeRowVersion(current);
  if (expectedVersion && expectedVersion !== currentVersion) {
    return { ok: false, status: 409, error: 'Posten ändrades efter inläsning. Ladda om tabellen och försök igen.' };
  }

  const coerced: Record<string, unknown> = {};
  try {
    for (const [key, val] of Object.entries(updates)) {
      if (READONLY_FIELDS.has(key)) continue;
      if (BLOCKED_FIELDS.has(key)) {
        return { ok: false, status: 400, error: `Fältet "${key}" kan inte ändras här.` };
      }
      coerced[key] = coerceFieldValue(current[key], val);
    }
  } catch (err) {
    return { ok: false, status: 400, error: err instanceof Error ? err.message : 'Ogiltigt värde.' };
  }

  const targetIndex = buildTargetIndex(nextBundle);
  const errors = validateRowFields(nextBundle, resolved.table, current, coerced, targetIndex);
  if (errors.length > 0) {
    return { ok: false, status: 400, error: errors.join(' ') };
  }

  const updated: Row = {
    ...current,
    ...coerced,
    updatedAt: new Date().toISOString(),
    updatedBy: actor,
  };
  const dataObj = nextBundle.data as unknown as Record<string, unknown>;
  const list = Array.isArray(dataObj[resolved.collectionKey]) ? [...(dataObj[resolved.collectionKey] as Row[])] : [];
  list[idx] = updated;
  dataObj[resolved.collectionKey] = list;

  const relations: TableRowView['relations'] = {};
  for (const fk of FK_DEFS) {
    if (fk.targetTable === resolved.table) continue;
    const val = str(updated[fk.field]).trim();
    if (val && targetIndex.get(fk.targetTable)?.has(val)) {
      relations[fk.field] = { targetTable: fk.targetTable, targetId: val, label: targetIndex.get(fk.targetTable)!.get(val)! };
    }
  }

  return {
    ok: true,
    bundle: nextBundle,
    row: {
      recordId,
      rowVersion: computeRowVersion(updated),
      updatedAt: str(updated.updatedAt),
      updatedBy: str(updated.updatedBy),
      data: stripSecrets(updated),
      relations,
    },
  };
}

function parseTsvLines(tsvText: string): string[][] {
  const cleaned = tsvText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = cleaned.split('\n').filter((line) => line.trim().length > 0);
  return lines.map((line) => {
    const cells: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === '\t') {
        cells.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current);
    return cells;
  });
}

export function previewTsvImport(bundle: BackupBundle, tableName: string, tsvText: string): TsvImportPreview | null {
  const resolved = resolveCollectionKey(tableName);
  if (!resolved) return null;
  const matrix = parseTsvLines(tsvText);
  if (matrix.length < 2) {
    return {
      table: resolved.table,
      headers: matrix[0] || [],
      recognizedHeaders: [],
      unknownHeaders: [],
      rows: [],
      summary: { total: 0, inserts: 0, updates: 0, errors: 1 },
      valid: false,
    };
  }

  const headers = matrix[0].map((h) => h.trim());
  const existingRows = getCollectionRows(bundle, resolved.collectionKey);
  const existingById = new Map<string, Row>();
  existingRows.forEach((r, i) => existingById.set(makeRowId(r, resolved.collectionKey, i), r));
  const knownCols = new Set(discoverColumns(existingRows));
  for (const fk of FK_DEFS) knownCols.add(fk.field);
  ['id', 'name', 'title', 'objectNo', 'address', 'municipality', 'propertyDesignation', 'status', 'note'].forEach((k) => knownCols.add(k));

  const recognizedHeaders = headers.filter((h) => h && !BLOCKED_FIELDS.has(h) && knownCols.has(h));
  const unknownHeaders = headers.filter((h) => h && !recognizedHeaders.includes(h));
  const targetIndex = buildTargetIndex(bundle);

  const previewRows: TsvPreviewRow[] = [];
  let inserts = 0;
  let updates = 0;
  let errorsCount = 0;

  for (let i = 1; i < matrix.length; i += 1) {
    const cells = matrix[i];
    const rowErrors: string[] = [];
    const changes: Record<string, unknown> = {};
    let recordId = '';

    headers.forEach((header, colIdx) => {
      if (!header || BLOCKED_FIELDS.has(header)) return;
      const rawVal = (cells[colIdx] ?? '').trim();
      if (header === 'id') {
        recordId = rawVal;
        return;
      }
      if (!recognizedHeaders.includes(header)) return;
      changes[header] = rawVal;
    });

    const existing = recordId ? existingById.get(recordId) : undefined;
    const coerced: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(changes)) {
      if (READONLY_FIELDS.has(k)) continue;
      try {
        coerced[k] = coerceFieldValue(existing?.[k], v);
      } catch (err) {
        rowErrors.push(err instanceof Error ? err.message : `Ogiltigt värde i ${k}.`);
      }
    }

    const baseRow: Row = existing || { id: recordId || `imp-${Date.now()}-${i}` };
    rowErrors.push(...validateRowFields(bundle, resolved.table, baseRow, coerced, targetIndex));

    if (!existing && !coerced.name && !coerced.title && !recordId) {
      rowErrors.push('Ny rad saknar både id och namn/titel.');
    }

    const action: TsvPreviewRow['action'] = rowErrors.length > 0 ? 'error' : existing ? 'update' : 'insert';
    if (action === 'error') errorsCount += 1;
    else if (action === 'update') updates += 1;
    else inserts += 1;

    previewRows.push({
      lineNumber: i + 1,
      action,
      recordId: recordId || str(baseRow.id),
      changes: coerced,
      errors: rowErrors,
    });
  }

  return {
    table: resolved.table,
    headers,
    recognizedHeaders,
    unknownHeaders,
    rows: previewRows,
    summary: { total: previewRows.length, inserts, updates, errors: errorsCount },
    valid: errorsCount === 0 && previewRows.length > 0 && recognizedHeaders.length > 0,
  };
}

export function applyTsvImport(
  bundle: BackupBundle,
  tableName: string,
  tsvText: string,
  actor: string
): { ok: true; bundle: BackupBundle; preview: TsvImportPreview } | { ok: false; status: number; error: string; preview?: TsvImportPreview } {
  const preview = previewTsvImport(bundle, tableName, tsvText);
  if (!preview) return { ok: false, status: 404, error: 'Tabellen hittades inte.' };
  if (!preview.valid) {
    return {
      ok: false,
      status: 400,
      error: preview.summary.errors > 0
        ? `Importen innehåller ${preview.summary.errors} valideringsfel. Rätta dem innan sparning.`
        : 'Inga giltiga rader eller kolumner att importera.',
      preview,
    };
  }

  const resolved = resolveCollectionKey(tableName)!;
  const nextBundle = structuredClone(bundle);
  const dataObj = nextBundle.data as unknown as Record<string, unknown>;
  const list = Array.isArray(dataObj[resolved.collectionKey]) ? [...(dataObj[resolved.collectionKey] as Row[])] : [];
  const indexById = new Map<string, number>();
  list.forEach((r, idx) => indexById.set(makeRowId(r, resolved.collectionKey, idx), idx));
  const nowIso = new Date().toISOString();

  for (const row of preview.rows) {
    if (row.action === 'update') {
      const idx = indexById.get(row.recordId);
      if (idx !== undefined) {
        list[idx] = { ...list[idx], ...row.changes, updatedAt: nowIso, updatedBy: actor };
      }
    } else if (row.action === 'insert') {
      const newRow: Row = {
        id: row.recordId,
        ...row.changes,
        createdAt: nowIso,
        updatedAt: nowIso,
        updatedBy: actor,
      };
      indexById.set(row.recordId, list.length);
      list.push(newRow);
    }
  }

  dataObj[resolved.collectionKey] = list;
  return { ok: true, bundle: nextBundle, preview };
}
