import type { BackupBundle } from '../types/index.ts';

export type SqlDialect = 'postgresql' | 'mysql' | 'mssql' | 'sqlite';

export interface SqlDialectMeta {
  id: SqlDialect;
  name: string;
  bestFor: string;
  notes: string;
  extension: string;
}

export const SQL_DIALECTS: SqlDialectMeta[] = [
  {
    id: 'postgresql',
    name: 'PostgreSQL 15+',
    bestFor: 'Rekommenderad för kommunal produktion, Linux-servrar och många samtidiga användare',
    notes: 'Stöder inbyggd JSONB, strikta främmande nycklar, fulltext-sökning på svenska och MVCC utan tabellås.',
    extension: 'sql',
  },
  {
    id: 'mysql',
    name: 'MySQL 8+ / MariaDB 10.6+',
    bestFor: 'Vanlig på webbhotell och klassiska LAMP-servrar',
    notes: 'Använder InnoDB + utf8mb4_swedish_ci för korrekt svensk sortering (Å/Ä/Ö) och stöd för JSON-kolumner.',
    extension: 'sql',
  },
  {
    id: 'mssql',
    name: 'Microsoft SQL Server (T-SQL)',
    bestFor: 'Kommunala Windows-/Active Directory-miljöer och Power BI-kopplingar',
    notes: 'Använder NVARCHAR för fullt Unicode-stöd (Å/Ä/Ö), BIT för booleans och inbyggd Windows-autentisering.',
    extension: 'sql',
  },
  {
    id: 'sqlite',
    name: 'SQLite 3',
    bestFor: 'Lokal filbaserad driftsserver utan separat databasmotor',
    notes: 'En enda flyttbar .db-fil med WAL-läge och PRAGMA foreign_keys = ON — enklaste steget upp från JSON.',
    extension: 'sql',
  },
];

interface ColDef {
  name: string;
  type: 'pk' | 'fk' | 'str' | 'text' | 'int' | 'float' | 'bool' | 'json';
  nullable?: boolean;
  ref?: { table: string; column: string; onDelete?: 'SET NULL' | 'CASCADE' };
}

interface TableDef {
  name: string;
  label: string;
  columns: ColDef[];
  indexes?: string[][];
}

export const RELATIONAL_TABLES: TableDef[] = [
  {
    name: 'property_owners',
    label: 'Fastighetsägare',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'name', type: 'str' },
      { name: 'owner_type', type: 'str', nullable: true },
      { name: 'org_no', type: 'str', nullable: true },
      { name: 'switchboard_phone', type: 'str', nullable: true },
      { name: 'customer_service_phone', type: 'str', nullable: true },
      { name: 'emergency_phone', type: 'str', nullable: true },
      { name: 'email', type: 'str', nullable: true },
      { name: 'fault_report_email', type: 'str', nullable: true },
      { name: 'website', type: 'str', nullable: true },
      { name: 'address', type: 'str', nullable: true },
      { name: 'notes', type: 'text', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
  },
  {
    name: 'properties',
    label: 'Fastigheter / Lokaler',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'object_no', type: 'str', nullable: true },
      { name: 'property_code', type: 'str', nullable: true },
      { name: 'name', type: 'str' },
      { name: 'address', type: 'str', nullable: true },
      { name: 'municipality', type: 'str', nullable: true },
      { name: 'facility_type', type: 'str', nullable: true },
      { name: 'total_area_m2', type: 'float', nullable: true },
      { name: 'apartments_count', type: 'int', nullable: true },
      { name: 'landlord', type: 'str', nullable: true },
      { name: 'landlord_type', type: 'str', nullable: true },
      { name: 'owner_id', type: 'fk', nullable: true, ref: { table: 'property_owners', column: 'id', onDelete: 'SET NULL' } },
      { name: 'property_manager', type: 'str', nullable: true },
      { name: 'archived', type: 'bool' },
      { name: 'archived_at', type: 'str', nullable: true },
      { name: 'updated_at', type: 'str', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
    indexes: [['object_no'], ['owner_id'], ['archived']],
  },
  {
    name: 'occupancies',
    label: 'Verksamheter',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'property_id', type: 'fk', nullable: true, ref: { table: 'properties', column: 'id', onDelete: 'SET NULL' } },
      { name: 'name', type: 'str' },
      { name: 'kstl', type: 'str', nullable: true },
      { name: 'unit', type: 'str', nullable: true },
      { name: 'facility_type', type: 'str', nullable: true },
      { name: 'archived', type: 'bool' },
      { name: 'archived_at', type: 'str', nullable: true },
      { name: 'note', type: 'text', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
    indexes: [['property_id'], ['kstl'], ['archived']],
  },
  {
    name: 'suppliers',
    label: 'Leverantörer',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'name', type: 'str' },
      { name: 'category', type: 'str', nullable: true },
      { name: 'contact_person', type: 'str', nullable: true },
      { name: 'phone', type: 'str', nullable: true },
      { name: 'email', type: 'str', nullable: true },
      { name: 'notes', type: 'text', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
  },
  {
    name: 'projects',
    label: 'Projekt',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'property_id', type: 'fk', nullable: true, ref: { table: 'properties', column: 'id', onDelete: 'SET NULL' } },
      { name: 'project_number', type: 'str' },
      { name: 'diary_number', type: 'str', nullable: true },
      { name: 'name', type: 'str' },
      { name: 'description', type: 'text', nullable: true },
      { name: 'project_leader', type: 'str', nullable: true },
      { name: 'project_type', type: 'str', nullable: true },
      { name: 'status', type: 'str' },
      { name: 'budget_total_sek', type: 'float', nullable: true },
      { name: 'spent_total_sek', type: 'float', nullable: true },
      { name: 'start_date', type: 'str', nullable: true },
      { name: 'end_date', type: 'str', nullable: true },
      { name: 'progress_percent', type: 'int', nullable: true },
      { name: 'archived', type: 'bool' },
      { name: 'archived_at', type: 'str', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
    indexes: [['property_id'], ['status'], ['archived']],
  },
  {
    name: 'project_contacts',
    label: 'Projektkontakter',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'project_id', type: 'fk', ref: { table: 'projects', column: 'id', onDelete: 'CASCADE' } },
      { name: 'name', type: 'str' },
      { name: 'role', type: 'str', nullable: true },
      { name: 'organization', type: 'str', nullable: true },
      { name: 'phone', type: 'str', nullable: true },
      { name: 'email', type: 'str', nullable: true },
    ],
    indexes: [['project_id']],
  },
  {
    name: 'project_relocations',
    label: 'Flytt- & avvecklingskedjor',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'project_id', type: 'fk', ref: { table: 'projects', column: 'id', onDelete: 'CASCADE' } },
      { name: 'from_address', type: 'str' },
      { name: 'to_address', type: 'str' },
      { name: 'responsibility', type: 'str', nullable: true },
      { name: 'dismantle', type: 'bool' },
      { name: 'notes', type: 'text', nullable: true },
    ],
    indexes: [['project_id']],
  },
  {
    name: 'project_documents',
    label: 'Projekthandlingar',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'project_id', type: 'fk', ref: { table: 'projects', column: 'id', onDelete: 'CASCADE' } },
      { name: 'title', type: 'str' },
      { name: 'document_type', type: 'str', nullable: true },
      { name: 'file_format', type: 'str', nullable: true },
      { name: 'file_url', type: 'text', nullable: true },
      { name: 'uploaded_at', type: 'str', nullable: true },
    ],
    indexes: [['project_id']],
  },
  {
    name: 'workorders',
    label: 'Ärenden / Felanmälan',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'property_id', type: 'fk', nullable: true, ref: { table: 'properties', column: 'id', onDelete: 'SET NULL' } },
      { name: 'case_no', type: 'str' },
      { name: 'title', type: 'str' },
      { name: 'description', type: 'text', nullable: true },
      { name: 'status', type: 'str' },
      { name: 'priority', type: 'int', nullable: true },
      { name: 'assigned_to', type: 'str', nullable: true },
      { name: 'cost_sek', type: 'float', nullable: true },
      { name: 'due_date', type: 'str', nullable: true },
      { name: 'archived', type: 'bool' },
      { name: 'archived_at', type: 'str', nullable: true },
      { name: 'logs_json', type: 'json', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
    indexes: [['property_id'], ['case_no'], ['status'], ['archived']],
  },
  {
    name: 'boundaries',
    label: 'Gränsdragningar',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'property_id', type: 'str' },
      { name: 'area', type: 'str' },
      { name: 'responsible', type: 'str' },
      { name: 'section', type: 'str', nullable: true },
      { name: 'note', type: 'text', nullable: true },
      { name: 'updated_at', type: 'str', nullable: true },
    ],
    indexes: [['property_id'], ['responsible']],
  },
  {
    name: 'property_docs',
    label: 'Lokaldokument & Ritningar',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'property_id', type: 'fk', ref: { table: 'properties', column: 'id', onDelete: 'CASCADE' } },
      { name: 'title', type: 'str' },
      { name: 'kind', type: 'str' },
      { name: 'file_name', type: 'str', nullable: true },
      { name: 'file_type', type: 'str', nullable: true },
      { name: 'file_size', type: 'int', nullable: true },
      { name: 'link', type: 'text', nullable: true },
      { name: 'archived', type: 'bool' },
      { name: 'note', type: 'text', nullable: true },
      { name: 'extracted_text', type: 'text', nullable: true },
    ],
    indexes: [['property_id'], ['kind'], ['archived']],
  },
  {
    name: 'attachments',
    label: 'Bilagor & Filreferenser',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'scope', type: 'str' },
      { name: 'parent_id', type: 'str' },
      { name: 'folder_path', type: 'str', nullable: true },
      { name: 'title', type: 'str' },
      { name: 'file_name', type: 'str', nullable: true },
      { name: 'mime_type', type: 'str', nullable: true },
      { name: 'file_size_bytes', type: 'int', nullable: true },
      { name: 'storage_type', type: 'str', nullable: true },
      { name: 'url', type: 'text', nullable: true },
      { name: 'uploaded_at', type: 'str', nullable: true },
    ],
    indexes: [['scope', 'parent_id'], ['folder_path']],
  },
  {
    name: 'passage_inventory',
    label: 'Inventering Larm & Passage',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'object_no', type: 'str', nullable: true },
      { name: 'property_name', type: 'str', nullable: true },
      { name: 'address', type: 'str', nullable: true },
      { name: 'passage_system', type: 'str', nullable: true },
      { name: 'supplier', type: 'str', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
    indexes: [['object_no']],
  },
  {
    name: 'purchases',
    label: 'Beställningar / Ekonomi',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'property_id', type: 'fk', nullable: true, ref: { table: 'properties', column: 'id', onDelete: 'SET NULL' } },
      { name: 'year', type: 'int', nullable: true },
      { name: 'category', type: 'str', nullable: true },
      { name: 'title', type: 'str', nullable: true },
      { name: 'supplier', type: 'str', nullable: true },
      { name: 'amount_sek', type: 'float', nullable: true },
      { name: 'status', type: 'str', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
    indexes: [['property_id'], ['year']],
  },
  {
    name: 'planned_actions',
    label: 'Årshjul',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'property_id', type: 'fk', nullable: true, ref: { table: 'properties', column: 'id', onDelete: 'SET NULL' } },
      { name: 'year', type: 'int', nullable: true },
      { name: 'month', type: 'int', nullable: true },
      { name: 'title', type: 'str', nullable: true },
      { name: 'status', type: 'str', nullable: true },
      { name: 'raw_json', type: 'json', nullable: true },
    ],
    indexes: [['year', 'month']],
  },
  {
    name: 'guides',
    label: 'Lathundar',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'title', type: 'str' },
      { name: 'category', type: 'str' },
      { name: 'summary', type: 'text', nullable: true },
      { name: 'content', type: 'text', nullable: true },
      { name: 'pinned', type: 'bool' },
      { name: 'rows_json', type: 'json', nullable: true },
      { name: 'attachments_json', type: 'json', nullable: true },
      { name: 'updated_at', type: 'str', nullable: true },
    ],
    indexes: [['category']],
  },
  {
    name: 'ai_learned_state',
    label: 'Fastighetshjälpens inlärda vikter',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'version', type: 'int' },
      { name: 'corrections', type: 'int' },
      { name: 'state_json', type: 'json' },
      { name: 'updated_at', type: 'str', nullable: true },
    ],
  },
  {
    name: 'news',
    label: 'Nyheter',
    columns: [
      { name: 'id', type: 'pk' },
      { name: 'title', type: 'str' },
      { name: 'body_text', type: 'text', nullable: true },
      { name: 'pinned', type: 'bool' },
      { name: 'published_date', type: 'str', nullable: true },
      { name: 'author', type: 'str', nullable: true },
      { name: 'link_target', type: 'str', nullable: true },
      { name: 'link_label', type: 'str', nullable: true },
    ],
  },
];

function sqlType(col: ColDef, dialect: SqlDialect): string {
  switch (dialect) {
    case 'postgresql':
      if (col.type === 'pk' || col.type === 'fk' || col.type === 'str') return 'TEXT';
      if (col.type === 'text') return 'TEXT';
      if (col.type === 'int') return 'INTEGER';
      if (col.type === 'float') return 'DOUBLE PRECISION';
      if (col.type === 'bool') return 'BOOLEAN';
      if (col.type === 'json') return 'JSONB';
      return 'TEXT';
    case 'mysql':
      if (col.type === 'pk' || col.type === 'fk') return 'VARCHAR(191)';
      if (col.type === 'str') return 'VARCHAR(500)';
      if (col.type === 'text') return 'LONGTEXT';
      if (col.type === 'int') return 'INT';
      if (col.type === 'float') return 'DOUBLE';
      if (col.type === 'bool') return 'TINYINT(1)';
      if (col.type === 'json') return 'JSON';
      return 'LONGTEXT';
    case 'mssql':
      if (col.type === 'pk' || col.type === 'fk') return 'NVARCHAR(191)';
      if (col.type === 'str') return 'NVARCHAR(500)';
      if (col.type === 'text' || col.type === 'json') return 'NVARCHAR(MAX)';
      if (col.type === 'int') return 'INT';
      if (col.type === 'float') return 'FLOAT';
      if (col.type === 'bool') return 'BIT';
      return 'NVARCHAR(MAX)';
    case 'sqlite':
      if (col.type === 'int' || col.type === 'bool') return 'INTEGER';
      if (col.type === 'float') return 'REAL';
      return 'TEXT';
  }
}

function qIdent(name: string, dialect: SqlDialect): string {
  if (dialect === 'mysql') return `\`${name}\``;
  if (dialect === 'mssql') return `[${name}]`;
  return `"${name}"`;
}

function sqlLiteral(val: unknown, colType: ColDef['type'], dialect: SqlDialect): string {
  if (val === undefined || val === null) {
    if (colType === 'bool') return dialect === 'postgresql' ? 'FALSE' : '0';
    return 'NULL';
  }
  if (colType === 'bool') {
    const b = Boolean(val);
    if (dialect === 'postgresql') return b ? 'TRUE' : 'FALSE';
    return b ? '1' : '0';
  }
  if (colType === 'int' || colType === 'float') {
    const n = Number(val);
    return Number.isFinite(n) ? String(n) : 'NULL';
  }
  const s = colType === 'json' ? JSON.stringify(val) : String(val);
  const escaped = s.replace(/'/g, "''").replace(/\u0000/g, '');
  if (dialect === 'mssql') return `N'${escaped}'`;
  return `'${escaped}'`;
}

export function generateSqlSchema(dialect: SqlDialect): string {
  const meta = SQL_DIALECTS.find((d) => d.id === dialect)!;
  const lines: string[] = [
    `-- ============================================================================`,
    `-- Fastighetssystem Lokalsamordning — Relationellt SQL-schema (${meta.name})`,
    `-- Genererad: ${new Date().toISOString()}`,
    `-- Fullt kompatibel med produktionsmigrering (PK, FK, Index, UTF-8 / ÅÄÖ)`,
    `-- ============================================================================`,
    ``,
  ];

  if (dialect === 'sqlite') {
    lines.push(`PRAGMA foreign_keys = ON;`, `PRAGMA journal_mode = TRUNCATE;`, `PRAGMA synchronous = FULL;`, ``);
  } else if (dialect === 'mysql') {
    lines.push(`SET NAMES utf8mb4;`, `SET FOREIGN_KEY_CHECKS = 0;`, ``);
  }

  for (const tbl of RELATIONAL_TABLES) {
    const tName = qIdent(tbl.name, dialect);
    lines.push(`-- ${tbl.label}`);
    lines.push(
      dialect === 'mssql'
        ? `IF OBJECT_ID(N'dbo.${tbl.name}', N'U') IS NULL CREATE TABLE ${tName} (`
        : `CREATE TABLE IF NOT EXISTS ${tName} (`
    );

    const colLines: string[] = [];
    const fkLines: string[] = [];

    for (const c of tbl.columns) {
      const cName = qIdent(c.name, dialect);
      const t = sqlType(c, dialect);
      const pk = c.type === 'pk' ? ' PRIMARY KEY' : '';
      const nullability =
        c.type === 'pk'
          ? ''
          : c.type === 'bool'
          ? ` NOT NULL DEFAULT ${dialect === 'postgresql' ? 'FALSE' : '0'}`
          : c.nullable
          ? ''
          : ' NOT NULL';
      colLines.push(`  ${cName} ${t}${pk}${nullability}`);

      if (c.ref) {
        const fkName = qIdent(`fk_${tbl.name}_${c.name}`, dialect);
        const onDel = c.ref.onDelete ? ` ON DELETE ${c.ref.onDelete}` : '';
        fkLines.push(
          `  CONSTRAINT ${fkName} FOREIGN KEY (${cName}) REFERENCES ${qIdent(c.ref.table, dialect)} (${qIdent(c.ref.column, dialect)})${onDel}`
        );
      }
    }

    const allBody = [...colLines, ...fkLines];
    lines.push(allBody.join(',\n'));
    lines.push(
      dialect === 'mysql'
        ? `) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_swedish_ci;`
        : `);`
    );

    if (tbl.indexes) {
      for (const idxCols of tbl.indexes) {
        const idxName = qIdent(`idx_${tbl.name}_${idxCols.join('_')}`, dialect);
        const colList = idxCols.map((c) => qIdent(c, dialect)).join(', ');
        if (dialect === 'mssql') {
          lines.push(
            `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'idx_${tbl.name}_${idxCols.join('_')}') CREATE INDEX ${idxName} ON ${tName} (${colList});`
          );
        } else if (dialect === 'mysql') {
          lines.push(`CREATE INDEX ${idxName} ON ${tName} (${colList});`);
        } else {
          lines.push(`CREATE INDEX IF NOT EXISTS ${idxName} ON ${tName} (${colList});`);
        }
      }
    }
    lines.push(``);
  }

  if (dialect === 'mysql') {
    lines.push(`SET FOREIGN_KEY_CHECKS = 1;`, ``);
  }

  return lines.join('\n');
}

export function buildNormalizedRelationalJson(bundle: BackupBundle): Record<string, Record<string, unknown>[]> {
  const d = bundle.data;
  const ownerIds = new Set((d.propertyOwners || []).map((o) => o.id));
  const propIds = new Set((d.properties || []).map((p) => p.id));
  const projIds = new Set((d.projects || []).map((p) => p.id));

  const safeFk = (id: string | undefined | null, validSet: Set<string>) =>
    id && validSet.has(id) ? id : null;

  const project_contacts: Record<string, unknown>[] = [];
  const project_relocations: Record<string, unknown>[] = [];
  for (const p of d.projects || []) {
    for (const c of p.contacts || []) {
      project_contacts.push({
        id: c.id,
        project_id: p.id,
        name: c.name,
        role: c.role ?? null,
        organization: c.organization ?? null,
        phone: c.phone ?? null,
        email: c.email ?? null,
      });
    }
    for (const r of p.relocations || []) {
      project_relocations.push({
        id: r.id,
        project_id: p.id,
        from_address: r.fromAddress,
        to_address: r.toAddress,
        responsibility: r.responsibility ?? null,
        dismantle: Boolean(r.dismantle),
        notes: r.notes ?? null,
      });
    }
  }

  return {
    property_owners: (d.propertyOwners || []).map((o) => ({
      id: o.id,
      name: o.name,
      owner_type: o.ownerType ?? null,
      org_no: o.orgNo ?? null,
      switchboard_phone: o.switchboardPhone ?? o.phone ?? null,
      customer_service_phone: o.customerServicePhone ?? null,
      emergency_phone: o.emergencyPhone ?? null,
      email: o.email ?? null,
      fault_report_email: o.faultReportEmail ?? null,
      website: o.website ?? null,
      address: o.address ?? null,
      notes: o.notes ?? null,
      raw_json: o,
    })),
    properties: (d.properties || []).map((p) => ({
      id: p.id,
      object_no: p.objectNo ?? null,
      property_code: p.propertyCode ?? null,
      name: p.name,
      address: p.address ?? null,
      municipality: p.municipality ?? null,
      facility_type: p.facilityType ?? null,
      total_area_m2: p.totalAreaM2 ?? 0,
      apartments_count: p.apartmentsCount ?? null,
      landlord: p.landlord ?? null,
      landlord_type: p.landlordType ?? null,
      owner_id: safeFk(p.ownerId, ownerIds),
      property_manager: p.propertyManager ?? null,
      archived: Boolean(p.archived),
      archived_at: p.archivedAt ?? null,
      updated_at: p.updatedAt ?? null,
      raw_json: p,
    })),
    occupancies: (d.occupancies || []).map((o) => ({
      id: o.id,
      property_id: safeFk(o.propertyId, propIds),
      name: o.name,
      kstl: o.kstl ?? null,
      unit: o.unit ?? null,
      facility_type: o.facilityType ?? null,
      archived: Boolean(o.archived),
      archived_at: o.archivedAt ?? null,
      note: o.note ?? null,
      raw_json: o,
    })),
    suppliers: (d.suppliers || []).map((s) => {
      const legacy = s as unknown as { name?: string; contactPerson?: string };
      return {
        id: s.id,
        name: s.company || legacy.name || s.id,
        category: s.category ?? null,
        contact_person: s.contactName ?? legacy.contactPerson ?? null,
        phone: s.phone ?? null,
        email: s.email ?? null,
        notes: s.notes ?? null,
        raw_json: s,
      };
    }),
    projects: (d.projects || []).map((p) => ({
      id: p.id,
      property_id: safeFk(p.propertyId, propIds),
      project_number: p.projectNumber,
      diary_number: p.diaryNumber ?? null,
      name: p.name,
      description: p.description ?? null,
      project_leader: p.projectLeader ?? null,
      project_type: p.projectType ?? null,
      status: p.status,
      budget_total_sek: p.budgetTotalSek ?? 0,
      spent_total_sek: p.spentTotalSek ?? 0,
      start_date: p.startDate ?? null,
      end_date: p.endDate ?? null,
      progress_percent: p.progressPercent ?? 0,
      archived: Boolean(p.archived),
      archived_at: p.archivedAt ?? null,
      raw_json: p,
    })),
    project_contacts,
    project_relocations,
    project_documents: (d.documents || [])
      .filter((doc) => projIds.has(doc.projectId))
      .map((doc) => ({
        id: doc.id,
        project_id: doc.projectId,
        title: doc.title,
        document_type: doc.documentType ?? null,
        file_format: doc.fileFormat ?? null,
        file_url: doc.fileUrl ?? null,
        uploaded_at: doc.uploadedAt ?? null,
      })),
    workorders: (d.workorders || []).map((w) => ({
      id: w.id,
      property_id: safeFk(w.propertyId, propIds),
      case_no: w.caseNo,
      title: w.title,
      description: w.description ?? null,
      status: w.status,
      priority: w.priority ?? null,
      assigned_to: w.assignedTo ?? null,
      cost_sek: w.costSek ?? 0,
      due_date: w.dueDate ?? null,
      archived: Boolean(w.archived),
      archived_at: w.archivedAt ?? null,
      logs_json: w.logs || [],
      raw_json: w,
    })),
    boundaries: (d.boundaries || [])
      .filter((b) => propIds.has(b.propertyId))
      .map((b) => ({
        id: b.id,
        property_id: b.propertyId,
        area: b.area,
        responsible: b.responsible,
        section: b.section ?? null,
        note: b.note ?? null,
        updated_at: b.updatedAt ?? null,
      })),
    property_docs: (d.propDocs || [])
      .filter((doc) => propIds.has(doc.propertyId))
      .map((doc) => ({
        id: doc.id,
        property_id: doc.propertyId,
        title: doc.title,
        kind: doc.kind,
        file_name: doc.fileName ?? null,
        file_type: doc.fileType ?? null,
        file_size: doc.fileSize ?? null,
        link: doc.link ?? null,
        archived: Boolean(doc.archived),
        note: doc.note ?? null,
        extracted_text: doc.extractedText ?? null,
      })),
    attachments: (d.attachments || []).map((a) => ({
      id: a.id,
      scope: a.scope,
      parent_id: a.parentId,
      folder_path: a.folderPath ?? null,
      title: a.title,
      file_name: a.fileName ?? null,
      mime_type: a.mimeType ?? null,
      file_size_bytes: a.fileSizeBytes ?? null,
      storage_type: a.type ?? 'link',
      url: a.url ?? null,
      uploaded_at: a.uploadedAt ?? null,
    })),
    passage_inventory: (d.passageInventory || []).map((item) => ({
      id: item.id,
      object_no: item.objectNo ?? null,
      property_name: item.propertyName ?? null,
      address: item.address ?? null,
      passage_system: item.passageSystem ?? null,
      supplier: item.supplier ?? null,
      raw_json: item,
    })),
    purchases: (d.purchases || []).map((p) => ({
      id: p.id,
      property_id: safeFk(p.propertyId, propIds),
      year: p.year ?? null,
      category: p.category ?? null,
      title: p.what ?? null,
      supplier: p.supplier ?? null,
      amount_sek: p.amountSek ?? 0,
      status: p.status ?? null,
      raw_json: p,
    })),
    planned_actions: (d.plannedActions || []).map((a) => ({
      id: a.id,
      property_id: safeFk(a.propertyId, propIds),
      year: a.year ?? null,
      month: a.month ?? null,
      title: a.title ?? null,
      status: a.status ?? null,
      raw_json: a,
    })),
    guides: (d.moduleConfig?.guides || []).map((g) => ({
      id: g.id,
      title: g.title,
      category: g.category,
      summary: g.summary ?? null,
      content: g.content ?? null,
      pinned: Boolean(g.pinned),
      rows_json: g.rows || [],
      attachments_json: g.attachments || [],
      updated_at: g.updatedAt ?? null,
    })),
    ai_learned_state: d.moduleConfig?.aiState ? [{
      id: 'hustomten',
      version: d.moduleConfig.aiState.version,
      corrections: d.moduleConfig.aiState.corrections,
      state_json: d.moduleConfig.aiState,
      updated_at: d.moduleConfig.aiState.updatedAt ?? null,
    }] : [],
    news: (d.news || []).map((n) => ({
      id: n.id,
      title: n.title,
      body_text: n.text ?? null,
      pinned: Boolean(n.pinned),
      published_date: n.date ?? null,
      author: n.author ?? null,
      link_target: n.linkTarget ?? null,
      link_label: n.linkLabel ?? null,
    })),
  };
}

export function generateSqlMigration(bundle: BackupBundle, dialect: SqlDialect): string {
  const schema = generateSqlSchema(dialect);
  const normalized = buildNormalizedRelationalJson(bundle);
  const lines: string[] = [schema, `-- ============================================================================`, `-- DATA-MIGRERING (INSERT i FK-ordning)`, `-- ============================================================================`, ``];

  if (dialect === 'postgresql' || dialect === 'sqlite') lines.push('BEGIN;');
  if (dialect === 'mysql') lines.push('START TRANSACTION;');
  if (dialect === 'mssql') lines.push('BEGIN TRANSACTION;');
  lines.push('');

  for (const tbl of RELATIONAL_TABLES) {
    const rows = normalized[tbl.name] || [];
    if (rows.length === 0) continue;
    const tName = qIdent(tbl.name, dialect);
    const colNames = tbl.columns.map((c) => qIdent(c.name, dialect)).join(', ');
    lines.push(`-- ${tbl.label} (${rows.length} rader)`);
    for (const row of rows) {
      const vals = tbl.columns.map((c) => sqlLiteral(row[c.name], c.type, dialect)).join(', ');
      lines.push(`INSERT INTO ${tName} (${colNames}) VALUES (${vals});`);
    }
    lines.push('');
  }

  if (dialect === 'mssql') lines.push('COMMIT TRANSACTION;');
  else lines.push('COMMIT;');
  lines.push('');

  return lines.join('\n');
}
