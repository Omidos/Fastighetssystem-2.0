import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ClipboardPaste,
  Database,
  FileSearch,
  FolderOpen,
  Link2,
  Link2Off,
  Loader2,
  RefreshCw,
  Search,
  ShieldCheck,
  Table2,
  X,
} from 'lucide-react';
import { api } from '../services/api.ts';
import type { Property } from '../types/index.ts';
import { parseAnyDatabaseJson } from '../utils/vault.ts';
import { AttachmentRegistryPanel } from './AttachmentRegistryPanel.tsx';
import { DocumentFolderImportView } from './DocumentFolderImportView.tsx';
import { ArchiveToolView } from './ArchiveToolView.tsx';
import { PrivacyScrubberView } from './PrivacyScrubberView.tsx';

export type AdminToolsTab = 'tables' | 'database' | 'attachments' | 'import' | 'rco' | 'archive';

interface TableSchemaItem {
  table: string;
  collectionKey: string;
  label: string;
  rowCount: number;
  columns: string[];
  foreignKeys: Array<{
    field: string;
    column: string;
    targetTable: string;
    targetCollectionKey: string;
    targetLabel: string;
  }>;
}

interface TableRowItem {
  recordId: string;
  rowVersion: string;
  updatedAt: string;
  updatedBy: string;
  data: Record<string, unknown>;
  relations: Record<string, { targetTable: string; targetId: string; label: string }>;
}

interface TsvPreview {
  table: string;
  headers: string[];
  recognizedHeaders: string[];
  unknownHeaders: string[];
  rows: Array<{
    lineNumber: number;
    action: 'insert' | 'update' | 'error';
    recordId: string;
    changes: Record<string, unknown>;
    errors: string[];
  }>;
  summary: { total: number; inserts: number; updates: number; errors: number };
  valid: boolean;
}

export interface DatabaseTableToolViewProps {
  properties: Property[];
  initialTab?: AdminToolsTab;
  visibleTabs?: AdminToolsTab[];
  onDataChanged?: () => void;
}

const ALL_ADMIN_TOOLS_TABS: AdminToolsTab[] = ['tables', 'database', 'attachments', 'import', 'rco', 'archive'];

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'boolean') return val ? 'Ja' : 'Nej';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

function escapeTsvCell(val: unknown): string {
  const s = val === null || val === undefined ? '' : typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[\t\r\n"]/.test(s)) return `"${s.replaceAll('"', '""')}"`;
  return s;
}

export const DatabaseTableToolView: React.FC<DatabaseTableToolViewProps> = ({
  properties,
  initialTab = 'tables',
  visibleTabs,
  onDataChanged,
}) => {
  const visibleTabsKey = visibleTabs && visibleTabs.length > 0 ? visibleTabs.join(',') : '';
  const allowedTabs = useMemo<AdminToolsTab[]>(
    () => (visibleTabsKey ? (visibleTabsKey.split(',') as AdminToolsTab[]) : ALL_ADMIN_TOOLS_TABS),
    [visibleTabsKey]
  );
  const [activeTab, setActiveTab] = useState<AdminToolsTab>(() =>
    allowedTabs.includes(initialTab) ? initialTab : allowedTabs[0]
  );
  const [schemaLoading, setSchemaLoading] = useState(false);
  const [dbConnected, setDbConnected] = useState(true);
  const [dbEngine, setDbEngine] = useState<'sqlite' | 'json'>('sqlite');
  const [dbFileName, setDbFileName] = useState<string>('fastighet.db');
  const [dbStatusDetail, setDbStatusDetail] = useState<{
    lastSavedAt?: string | null;
    backupCount?: number;
    latestBackup?: string | null;
    propertyCount?: number;
    fileExists?: boolean;
  } | null>(null);
  const [tables, setTables] = useState<TableSchemaItem[]>([]);
  const [tableFilter, setTableFilter] = useState('');
  const [selectedTable, setSelectedTable] = useState<string>('properties');

  const [rowsLoading, setRowsLoading] = useState(false);
  const [columns, setColumns] = useState<string[]>([]);
  const [rows, setRows] = useState<TableRowItem[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [fkFilter, setFkFilter] = useState<{ field: string; value: string; label: string } | null>(null);

  const [editingCell, setEditingCell] = useState<{
    recordId: string;
    field: string;
    value: string;
    rowVersion: string;
  } | null>(null);
  const [savingCell, setSavingCell] = useState(false);

  const [showTsvPanel, setShowTsvPanel] = useState(false);
  const [tsvInput, setTsvInput] = useState('');
  const [tsvPreview, setTsvPreview] = useState<TsvPreview | null>(null);
  const [tsvBusy, setTsvBusy] = useState(false);

  const [dbBusy, setDbBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const nextTab = allowedTabs.includes(initialTab) ? initialTab : allowedTabs[0];
    setActiveTab((prev) => (prev === nextTab ? prev : nextTab));
  }, [initialTab, allowedTabs]);

  const loadSchema = useCallback(async () => {
    setSchemaLoading(true);
    try {
      const [schema, status] = await Promise.all([
        api.getSqliteSchema(),
        fetch('/api/db-status', { cache: 'no-store', credentials: 'same-origin' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null),
      ]);
      setDbConnected(Boolean(schema.dbConnected && !schema.detached));
      setDbEngine(schema.engine || 'sqlite');
      setDbFileName(schema.fileName || 'fastighet.db');
      setTables(schema.tables || []);
      if (status) {
        setDbStatusDetail({
          lastSavedAt: status.lastSavedAt ?? null,
          backupCount: status.backupCount ?? 0,
          latestBackup: status.latestBackup ?? null,
          propertyCount: status.propertyCount ?? 0,
          fileExists: status.fileExists,
        });
      }
      if (schema.tables?.length) {
        setSelectedTable((prev) =>
          schema.tables.some((t) => t.table === prev) ? prev : schema.tables[0].table
        );
      }
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte läsa databasschemat.' });
    } finally {
      setSchemaLoading(false);
    }
  }, []);

  const loadRows = useCallback(async () => {
    if (!dbConnected || !selectedTable) {
      setRows([]);
      setTotalRows(0);
      return;
    }
    setRowsLoading(true);
    try {
      const res = await api.getSqliteTableRows(selectedTable, {
        search: search.trim() || undefined,
        filterField: fkFilter?.field,
        filterValue: fkFilter?.value,
        page,
        pageSize: 50,
      });
      setColumns(res.columns);
      setRows(res.rows);
      setTotalRows(res.total);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte läsa tabellen.' });
      setRows([]);
      setTotalRows(0);
    } finally {
      setRowsLoading(false);
    }
  }, [dbConnected, selectedTable, search, fkFilter, page]);

  useEffect(() => {
    if (activeTab === 'tables' || activeTab === 'database') {
      void loadSchema();
    }
  }, [activeTab, loadSchema]);

  useEffect(() => {
    if (activeTab === 'tables' && dbConnected) {
      void loadRows();
    }
  }, [activeTab, dbConnected, loadRows]);

  const filteredTables = useMemo(() => {
    const q = tableFilter.trim().toLowerCase();
    if (!q) return tables;
    return tables.filter((t) => t.table.toLowerCase().includes(q) || t.label.toLowerCase().includes(q));
  }, [tables, tableFilter]);

  const activeTableMeta = useMemo(
    () => tables.find((t) => t.table === selectedTable) || null,
    [tables, selectedTable]
  );

  const visibleColumns = useMemo(() => columns.slice(0, 12), [columns]);

  const handleSaveCell = async () => {
    if (!editingCell) return;
    setSavingCell(true);
    setNotice(null);
    try {
      const res = await api.patchSqliteTableRow(
        selectedTable,
        editingCell.recordId,
        { [editingCell.field]: editingCell.value },
        editingCell.rowVersion
      );
      setRows((prev) => prev.map((r) => (r.recordId === editingCell.recordId ? res.row : r)));
      setEditingCell(null);
      setNotice({ kind: 'ok', text: `Sparade ändring i ${selectedTable} (${editingCell.recordId}).` });
      onDataChanged?.();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte spara ändringen.' });
    } finally {
      setSavingCell(false);
    }
  };

  const handleCopyTsv = async () => {
    if (!rows.length) return;
    const cols = columns.length ? columns : ['id'];
    const headerLine = cols.join('\t');
    const bodyLines = rows.map((row) =>
      cols.map((col) => escapeTsvCell(col === 'id' ? row.recordId : row.data[col])).join('\t')
    );
    const tsv = [headerLine, ...bodyLines].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      setNotice({ kind: 'ok', text: `Kopierade ${rows.length} rader från ${selectedTable} (klistra in direkt i Excel).` });
    } catch {
      setTsvInput(tsv);
      setShowTsvPanel(true);
      setNotice({ kind: 'ok', text: 'Tabbseparerad text lades i textrutan nedan för kopiering.' });
    }
  };

  const handlePreviewTsv = async () => {
    setTsvBusy(true);
    setNotice(null);
    setTsvPreview(null);
    try {
      const res = await api.importSqliteTableTsv(selectedTable, tsvInput, true);
      setTsvPreview(res.preview);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte förhandsgranska Excel-data.' });
    } finally {
      setTsvBusy(false);
    }
  };

  const handleCommitTsv = async () => {
    if (!tsvPreview?.valid) return;
    setTsvBusy(true);
    setNotice(null);
    try {
      const res = await api.importSqliteTableTsv(selectedTable, tsvInput, false);
      setNotice({
        kind: 'ok',
        text: `Sparade till ${selectedTable}: ${res.preview.summary.updates} uppdaterade, ${res.preview.summary.inserts} nya rader.`,
      });
      setTsvInput('');
      setTsvPreview(null);
      setShowTsvPanel(false);
      await loadSchema();
      await loadRows();
      onDataChanged?.();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte spara Excel-importen.' });
    } finally {
      setTsvBusy(false);
    }
  };

  const handleDisconnectDb = async () => {
    setDbBusy(true);
    setNotice(null);
    try {
      await api.disconnectDatabaseExpress();
      setDbConnected(false);
      setTables([]);
      setRows([]);
      setTotalRows(0);
      setNotice({ kind: 'ok', text: 'Databasen är bortkopplad. Appen är i tomt läge och skrivning är spärrad.' });
      await loadSchema();
      onDataChanged?.();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte koppla bort databasen.' });
    } finally {
      setDbBusy(false);
    }
  };

  const handleConnectDb = async () => {
    setDbBusy(true);
    setNotice(null);
    try {
      const res = await api.connectDatabaseExpress();
      setDbConnected(Boolean(res.dbConnected));
      setNotice({ kind: 'ok', text: `Anslöt ${res.fileName || 'fastighet.db'} (${res.propertyCount} fastigheter).` });
      await loadSchema();
      onDataChanged?.();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte koppla databasen.' });
    } finally {
      setDbBusy(false);
    }
  };

  const handleImportJsonFile = async (file: File) => {
    setDbBusy(true);
    setNotice(null);
    try {
      const text = await file.text();
      const parsed = parseAnyDatabaseJson(text);
      const res = await api.connectDatabaseExpress(parsed.bundle);
      setDbConnected(Boolean(res.dbConnected));
      setNotice({ kind: 'ok', text: `Läste in ${file.name} (${res.propertyCount} fastigheter).` });
      await loadSchema();
      onDataChanged?.();
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Ogiltig FASTIGHETSSYSTEM-databasfil.' });
    } finally {
      setDbBusy(false);
    }
  };

  const jumpToRelation = (targetTable: string, targetId: string, label: string) => {
    setSelectedTable(targetTable);
    setFkFilter({ field: 'id', value: targetId, label: `${targetTable}: ${label}` });
    setSearch('');
    setPage(1);
    setEditingCell(null);
  };

  return (
    <div className="space-y-4">
      <div className="ds-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Verktygsflikar">
          {allowedTabs.includes('tables') && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tables'}
              onClick={() => setActiveTab('tables')}
              className={`${activeTab === 'tables' ? 'ds-btn-primary' : 'ds-btn-secondary'} inline-flex items-center gap-1.5 text-xs`}
            >
              <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Databastabeller</span>
            </button>
          )}
          {allowedTabs.includes('database') && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'database'}
              onClick={() => setActiveTab('database')}
              className={`${activeTab === 'database' ? 'ds-btn-primary' : 'ds-btn-secondary'} inline-flex items-center gap-1.5 text-xs`}
            >
              <Database className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Databashantering</span>
            </button>
          )}
          {allowedTabs.includes('import') && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'import'}
              onClick={() => setActiveTab('import')}
              className={`${activeTab === 'import' ? 'ds-btn-primary' : 'ds-btn-secondary'} inline-flex items-center gap-1.5 text-xs`}
            >
              <FileSearch className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Fil- &amp; dokumentimport</span>
            </button>
          )}
          {allowedTabs.includes('attachments') && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'attachments'}
              onClick={() => setActiveTab('attachments')}
              className={`${activeTab === 'attachments' ? 'ds-btn-primary' : 'ds-btn-secondary'} inline-flex items-center gap-1.5 text-xs`}
            >
              <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Bilagor &amp; mappar</span>
            </button>
          )}
          {allowedTabs.includes('rco') && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'rco'}
              onClick={() => setActiveTab('rco')}
              className={`${activeTab === 'rco' ? 'ds-btn-primary' : 'ds-btn-secondary'} inline-flex items-center gap-1.5 text-xs`}
            >
              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>RCO-analys</span>
            </button>
          )}
          {allowedTabs.includes('archive') && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'archive'}
              onClick={() => setActiveTab('archive')}
              className={`${activeTab === 'archive' ? 'ds-btn-primary' : 'ds-btn-secondary'} inline-flex items-center gap-1.5 text-xs`}
            >
              <Archive className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Arkiv</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-medium"
            style={
              dbConnected
                ? {
                    backgroundColor: 'color-mix(in srgb, var(--ds-ok) 12%, var(--ds-surface))',
                    borderColor: 'color-mix(in srgb, var(--ds-ok) 35%, transparent)',
                    color: 'var(--ds-ink-strong)',
                  }
                : {
                    backgroundColor: 'color-mix(in srgb, var(--ds-danger) 12%, var(--ds-surface))',
                    borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                    color: 'var(--ds-danger)',
                  }
            }
          >
            <Database className="w-3.5 h-3.5" aria-hidden="true" />
            {dbConnected ? `${dbFileName} (${dbEngine === 'sqlite' ? 'SQLite' : 'JSON'})` : 'Frånkopplad (tomt läge)'}
          </span>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="ds-card px-3 py-2 text-xs flex items-center justify-between gap-2"
          style={{
            borderColor: notice.kind === 'ok' ? 'var(--ds-ok)' : 'var(--ds-danger)',
            color: notice.kind === 'ok' ? 'var(--ds-ink-strong)' : 'var(--ds-danger)',
          }}
        >
          <span className="inline-flex items-center gap-1.5">
            {notice.kind === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            {notice.text}
          </span>
          <button type="button" onClick={() => setNotice(null)} title="Stäng meddelande" aria-label="Stäng meddelande" className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {activeTab === 'archive' && <ArchiveToolView onDataChanged={onDataChanged}/> }

      {activeTab === 'rco' && <PrivacyScrubberView properties={properties} initialSystem="rco" embedded />}

      {activeTab === 'attachments' && <AttachmentRegistryPanel properties={properties} />}

      {activeTab === 'import' && <DocumentFolderImportView properties={properties} />}

      {activeTab === 'database' && (
        <div className="ds-card p-5 space-y-4 max-w-3xl">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-[var(--ds-ink-strong)]">Databashantering</h2>
              <p className="text-xs text-[var(--ds-muted)] mt-0.5">
                Koppla eller koppla bort den lokala databasen. När databasen är bortkopplad visas noll poster och all skrivning är spärrad.
              </p>
            </div>
            <button
              type="button"
              disabled={schemaLoading}
              onClick={() => void loadSchema()}
              className="ds-btn-secondary !px-2.5 !py-1.5 text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${schemaLoading ? 'animate-spin' : ''}`} />
              <span>Uppdatera</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-lg border border-[var(--ds-border)]">
              <div className="text-[var(--ds-muted)]">Status</div>
              <div className="font-semibold mt-0.5 text-[var(--ds-ink-strong)]">
                {dbConnected ? 'Ansluten' : 'Frånkopplad (tomt läge · 0 poster)'}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-[var(--ds-border)]">
              <div className="text-[var(--ds-muted)]">Aktiv databas</div>
              <div className="font-semibold mt-0.5 text-[var(--ds-ink-strong)]">
                {dbConnected ? `${dbFileName} (${dbEngine === 'sqlite' ? 'SQLite' : 'JSON'})` : 'Ingen databas ansluten'}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-[var(--ds-border)]">
              <div className="text-[var(--ds-muted)]">Fastigheter i minne</div>
              <div className="font-semibold mt-0.5 tabular-nums text-[var(--ds-ink-strong)]">
                {dbConnected ? dbStatusDetail?.propertyCount ?? 0 : 0}
              </div>
            </div>
            <div className="p-3 rounded-lg border border-[var(--ds-border)]">
              <div className="text-[var(--ds-muted)]">Säkerhetskopior (backup/)</div>
              <div className="font-semibold mt-0.5 text-[var(--ds-ink-strong)]">
                {dbStatusDetail?.backupCount ?? 0} st{dbStatusDetail?.latestBackup ? ` · ${dbStatusDetail.latestBackup}` : ''}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--ds-border)]">
            <button
              type="button"
              disabled={dbBusy || dbConnected}
              onClick={() => void handleConnectDb()}
              className="ds-btn-primary text-xs inline-flex items-center gap-1.5"
            >
              {dbBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
              <span>Koppla DB ({dbFileName})</span>
            </button>

            <button
              type="button"
              disabled={dbBusy || !dbConnected}
              onClick={() => void handleDisconnectDb()}
              className="ds-btn-secondary text-xs inline-flex items-center gap-1.5"
            >
              <Link2Off className="w-3.5 h-3.5" />
              <span>Koppla bort</span>
            </button>

            <button
              type="button"
              disabled={dbBusy}
              onClick={() => importFileRef.current?.click()}
              className="ds-btn-secondary text-xs inline-flex items-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>Läs in JSON-export</span>
            </button>

            <input
              ref={importFileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (f) void handleImportJsonFile(f);
              }}
            />
          </div>
        </div>
      )}

      {activeTab === 'tables' && (
        !dbConnected ? (
          <div className="ds-card p-6 text-center space-y-3">
            <Link2Off className="w-7 h-7 mx-auto text-[var(--ds-danger)]" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[var(--ds-ink-strong)]">Ingen databas ansluten (tomt läge)</h2>
            <p className="text-xs text-[var(--ds-muted)] max-w-md mx-auto">
              Databasen är bortkopplad. Inga tabellrader visas och ändringar är spärrade tills du kopplar databasen igen.
            </p>
            <button
              type="button"
              disabled={dbBusy}
              onClick={() => void handleConnectDb()}
              className="ds-btn-primary text-xs inline-flex items-center gap-1.5"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>Koppla DB</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left table sidebar */}
            <aside className="ds-card p-3.5 lg:col-span-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2 pb-0.5">
                <span className="text-xs font-semibold text-[var(--ds-ink-strong)]">Tabeller ({tables.length})</span>
                <button
                  type="button"
                  onClick={() => void loadSchema()}
                  className="p-1.5 rounded-md hover:bg-[var(--ds-surface-hover)] text-[var(--ds-ink)] cursor-pointer transition-colors"
                  aria-label="Ladda om tabeller"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${schemaLoading ? 'animate-spin' : ''}`} />
                </button>
              </div>
              <input
                type="text"
                value={tableFilter}
                onChange={(e) => setTableFilter(e.target.value)}
                placeholder="Filtrera tabell..."
                className="ds-input w-full text-xs !py-1.5"
              />
              <div className="max-h-[60vh] overflow-y-auto space-y-1 pr-0.5">
                {filteredTables.map((t) => {
                  const active = t.table === selectedTable;
                  return (
                    <button
                      key={t.table}
                      type="button"
                      aria-current={active ? 'true' : undefined}
                      onClick={() => {
                        setSelectedTable(t.table);
                        setFkFilter(null);
                        setSearch('');
                        setPage(1);
                        setEditingCell(null);
                        setTsvPreview(null);
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        active
                          ? 'font-semibold border-[var(--ds-accent)] shadow-[inset_3px_0_0_var(--ds-accent)]'
                          : 'border-transparent text-[var(--ds-ink)] hover:bg-[var(--ds-surface-hover)] hover:border-[var(--ds-border-soft)]'
                      }`}
                      style={
                        active
                          ? { backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-ink-strong)' }
                          : undefined
                      }
                    >
                      <span className="truncate" title={t.table}>{t.label}</span>
                      <span
                        className="tabular-nums text-[11px] font-semibold shrink-0"
                        style={{ color: active ? 'var(--ds-accent)' : 'var(--ds-muted)' }}
                      >
                        {t.rowCount}
                      </span>
                    </button>
                  );
                })}
              </div>
            </aside>

            {/* Main table inspector / editor */}
            <section className="ds-card p-3 lg:col-span-9 space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-[var(--ds-ink-strong)] truncate">
                    {activeTableMeta?.label || selectedTable}{' '}
                    <span className="text-xs font-normal text-[var(--ds-muted)]">({selectedTable} · {totalRows} rader)</span>
                  </h2>
                  {activeTableMeta && activeTableMeta.foreignKeys.length > 0 && (
                    <p className="text-[11px] text-[var(--ds-muted)] mt-0.5">
                      Relationer: {activeTableMeta.foreignKeys.map((fk) => `${fk.field} → ${fk.targetTable}`).join(', ')}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleCopyTsv()}
                    disabled={!rows.length}
                    className="ds-btn-secondary !px-2.5 !py-1 text-xs inline-flex items-center gap-1.5"
                  >
                    <ClipboardCopy className="w-3.5 h-3.5" />
                    <span>Kopiera för Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowTsvPanel((v) => !v);
                      setTsvPreview(null);
                    }}
                    className="ds-btn-secondary !px-2.5 !py-1 text-xs inline-flex items-center gap-1.5"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    <span>Klistra in från Excel</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void loadRows()}
                    className="ds-btn-secondary !px-2 !py-1 text-xs inline-flex items-center gap-1"
                    aria-label="Ladda om rader"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${rowsLoading ? 'animate-spin' : ''}`} />
                  </button>
                </div>
              </div>

              {/* Search & active foreign key filter */}
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ds-muted)]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setPage(1);
                    }}
                    placeholder={`Sök i ${selectedTable}...`}
                    className="ds-input w-full text-xs !pl-8 !py-1.5"
                  />
                </div>
                {fkFilter && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs border border-[var(--ds-accent-border)] bg-[var(--ds-accent-soft)] text-[var(--ds-accent)]">
                    Filter: {fkFilter.label}
                    <button
                      type="button"
                      onClick={() => setFkFilter(null)}
                      className="cursor-pointer"
                      aria-label="Rensa relationsfilter"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                )}
              </div>

              {/* Excel TSV paste & validation panel */}
              {showTsvPanel && (
                <div className="p-3 rounded-lg border border-[var(--ds-border)] space-y-2.5 bg-[var(--ds-surface-soft)]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--ds-ink-strong)]">
                      Klistra in från Excel (tabbseparerat med rubrikrad)
                    </span>
                    <button type="button" onClick={() => setShowTsvPanel(false)} className="p-1 cursor-pointer">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--ds-muted)]">
                    Tips: Klicka först <strong>Kopiera för Excel</strong> för att få rätt kolumnrubriker (inkl. <code>id</code> för uppdatering av befintliga rader).
                  </p>
                  <textarea
                    rows={5}
                    value={tsvInput}
                    onChange={(e) => {
                      setTsvInput(e.target.value);
                      setTsvPreview(null);
                    }}
                    placeholder={`id\tname\taddress\nprop-1\tExempelhus\tExempelgatan 1`}
                    className="ds-input w-full font-mono text-xs"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={tsvBusy || !tsvInput.trim()}
                      onClick={() => void handlePreviewTsv()}
                      className="ds-btn-secondary text-xs inline-flex items-center gap-1.5"
                    >
                      {tsvBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                      <span>Förhandsgranska & validera</span>
                    </button>
                    {tsvPreview?.valid && (
                      <button
                        type="button"
                        disabled={tsvBusy}
                        onClick={() => void handleCommitTsv()}
                        className="ds-btn-primary text-xs inline-flex items-center gap-1.5"
                      >
                        <Database className="w-3.5 h-3.5" />
                        <span>
                          Spara till SQLite ({tsvPreview.summary.updates} uppd., {tsvPreview.summary.inserts} nya)
                        </span>
                      </button>
                    )}
                  </div>

                  {tsvPreview && (
                    <div className="space-y-2 pt-2 border-t border-[var(--ds-border)] text-xs">
                      <div className="flex flex-wrap gap-3">
                        <span>Totalt: <strong>{tsvPreview.summary.total}</strong></span>
                        <span>Uppdateras: <strong>{tsvPreview.summary.updates}</strong></span>
                        <span>Nya: <strong>{tsvPreview.summary.inserts}</strong></span>
                        <span className={tsvPreview.summary.errors > 0 ? 'text-[var(--ds-danger)] font-semibold' : ''}>
                          Fel: {tsvPreview.summary.errors}
                        </span>
                      </div>
                      {tsvPreview.unknownHeaders.length > 0 && (
                        <p className="text-[11px] text-[var(--ds-muted)]">
                          Ignorerade kolumner: {tsvPreview.unknownHeaders.join(', ')}
                        </p>
                      )}
                      <div className="max-h-48 overflow-auto border border-[var(--ds-border)] rounded">
                        <table className="w-full text-left text-[11px]">
                          <thead>
                            <tr className="border-b border-[var(--ds-border)]">
                              <th className="px-2 py-1">Rad</th>
                              <th className="px-2 py-1">Åtgärd</th>
                              <th className="px-2 py-1">ID</th>
                              <th className="px-2 py-1">Ändringar / Fel</th>
                            </tr>
                          </thead>
                          <tbody>
                            {tsvPreview.rows.slice(0, 50).map((r) => (
                              <tr key={r.lineNumber} className="border-b border-[var(--ds-border)]">
                                <td className="px-2 py-1 tabular-nums">{r.lineNumber}</td>
                                <td className="px-2 py-1 font-medium">
                                  {r.action === 'error' ? (
                                    <span className="text-[var(--ds-danger)]">Fel</span>
                                  ) : r.action === 'update' ? (
                                    'Uppdatera'
                                  ) : (
                                    'Ny rad'
                                  )}
                                </td>
                                <td className="px-2 py-1 font-mono">{r.recordId}</td>
                                <td className="px-2 py-1">
                                  {r.errors.length > 0 ? (
                                    <span className="text-[var(--ds-danger)]">{r.errors.join(' ')}</span>
                                  ) : (
                                    Object.entries(r.changes)
                                      .map(([k, v]) => `${k}=${String(v ?? '')}`)
                                      .join(', ')
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Data grid */}
              <div className="overflow-x-auto border border-[var(--ds-border)] rounded-lg">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-soft)]">
                      {visibleColumns.map((col) => (
                        <th key={col} className="px-2.5 py-2 font-semibold whitespace-nowrap text-[var(--ds-ink-strong)]">
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rowsLoading ? (
                      <tr>
                        <td colSpan={Math.max(visibleColumns.length, 1)} className="px-3 py-6 text-center text-[var(--ds-muted)]">
                          Laddar rader...
                        </td>
                      </tr>
                    ) : rows.length === 0 ? (
                      <tr>
                        <td colSpan={Math.max(visibleColumns.length, 1)} className="px-3 py-6 text-center text-[var(--ds-muted)]">
                          Inga rader hittades i {selectedTable}.
                        </td>
                      </tr>
                    ) : (
                      rows.map((row) => (
                        <tr key={row.recordId} className="border-b border-[var(--ds-border)] hover:bg-[var(--ds-surface-soft)]">
                          {visibleColumns.map((col) => {
                            const isEditing =
                              editingCell?.recordId === row.recordId && editingCell?.field === col;
                            const rel = row.relations[col];
                            const rawVal = col === 'id' ? row.recordId : row.data[col];
                            const isReadonly = col === 'id' || col === 'createdAt' || col === 'updatedAt' || col === 'updatedBy';

                            return (
                              <td key={col} className="px-2.5 py-1.5 align-top max-w-[240px]">
                                {isEditing ? (
                                  <div className="flex items-center gap-1">
                                    <input
                                      type="text"
                                      value={editingCell.value}
                                      onChange={(e) => setEditingCell({ ...editingCell, value: e.target.value })}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') void handleSaveCell();
                                        if (e.key === 'Escape') setEditingCell(null);
                                      }}
                                      autoFocus
                                      className="ds-input text-xs !py-0.5 !px-1.5 min-w-[120px]"
                                    />
                                    <button
                                      type="button"
                                      disabled={savingCell}
                                      onClick={() => void handleSaveCell()}
                                      className="ds-btn-primary !px-1.5 !py-0.5 text-[11px]"
                                      aria-label="Spara cell"
                                    >
                                      <Check className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingCell(null)}
                                      className="ds-btn-secondary !px-1.5 !py-0.5 text-[11px]"
                                      aria-label="Avbryt"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      onClick={() => {
                                        if (isReadonly) return;
                                        setEditingCell({
                                          recordId: row.recordId,
                                          field: col,
                                          value: formatCellValue(rawVal),
                                          rowVersion: row.rowVersion,
                                        });
                                      }}
                                      title={isReadonly ? formatCellValue(rawVal) : 'Klicka för att redigera'}
                                      className={`truncate ${isReadonly ? 'text-[var(--ds-muted)] font-mono' : 'cursor-pointer hover:underline'}`}
                                    >
                                      {formatCellValue(rawVal) || '–'}
                                    </span>
                                    {rel && (
                                      <button
                                        type="button"
                                        onClick={() => jumpToRelation(rel.targetTable, rel.targetId, rel.label)}
                                        title={`Öppna ${rel.label} i ${rel.targetTable}`}
                                        className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] border border-[var(--ds-accent-border)] bg-[var(--ds-accent-soft)] text-[var(--ds-accent)] cursor-pointer"
                                      >
                                        <ArrowRight className="w-2.5 h-2.5" />
                                        <span className="max-w-[90px] truncate">{rel.label}</span>
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pagination */}
              {totalRows > 50 && (
                <div className="flex items-center justify-between text-xs text-[var(--ds-muted)]">
                  <span>
                    Sida {page} av {Math.max(1, Math.ceil(totalRows / 50))}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={page <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="ds-btn-secondary !px-2 !py-1 text-xs"
                    >
                      Föregående
                    </button>
                    <button
                      type="button"
                      disabled={page * 50 >= totalRows}
                      onClick={() => setPage((p) => p + 1)}
                      className="ds-btn-secondary !px-2 !py-1 text-xs"
                    >
                      Nästa
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )
      )}
    </div>
  );
};
