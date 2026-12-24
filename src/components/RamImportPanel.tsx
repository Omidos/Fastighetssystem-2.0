import { IconActionButton } from './IconActionButton';
// Tillfällig DB-import i RAM — ENDAST demo. Komponenten laddas bara i
// demo-bygget (__FASTIGHET_DEMO_BUILD__); releasebygget innehåller den inte.
// Filen parsas helt lokalt i webbläsarens minne: ingen uppladdning, ingen
// localStorage/IndexedDB. Omladdning, utloggning eller stängd flik = borta.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Database, Eraser, FileUp, ShieldAlert, X } from 'lucide-react';
import type { AppUser, BackupBundle } from '../types/index.ts';
import { memoryDriver } from '../services/memoryDriver.ts';
import { setApiSessionMode, setApiUserId, setRamImportActive, startDemoApiSession } from '../services/api.ts';
import { omniVault } from '../utils/vault.ts';
import {
  RAM_COLLECTION_LABELS,
  bundleFromOwnDbTables,
  guessCollection,
  tablesFromJson,
  tablesToBundle,
  type RamCollection,
  type RamTable,
} from '../utils/ramImport.ts';

interface Pending {
  fileName: string;
  tables: RamTable[];
  bundle: BackupBundle | null;
  ownDb: boolean;
  mapping: Record<string, RamCollection>;
}

async function parseSqlite(buffer: ArrayBuffer): Promise<RamTable[]> {
  // asm.js-varianten (ren JS, ingen binär wasm-fil) så demon kan serveras
  // som textfiler från GitHub Pages. Laddas först vid SQLite-import.
  const { default: initSqlJs } = await import('sql.js/dist/sql-asm.js');
  const SQL = await initSqlJs();
  const db = new SQL.Database(new Uint8Array(buffer));
  try {
    const names = db.exec(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'",
    )[0]?.values.map((v) => String(v[0])) || [];
    const tables: RamTable[] = [];
    for (const name of names) {
      const safe = '"' + name.replaceAll('"', '""') + '"';
      const result = db.exec(`SELECT * FROM ${safe} LIMIT 20000`)[0];
      if (!result) { tables.push({ name, columns: [], rows: [] }); continue; }
      const rows = result.values.map((values) =>
        Object.fromEntries(result.columns.map((col, i) => {
          const v = values[i];
          return [col, v instanceof Uint8Array ? `[binär ${v.length} byte]` : v];
        })));
      tables.push({ name, columns: result.columns, rows });
    }
    return tables;
  } finally {
    db.close();
  }
}

async function parseSpreadsheet(buffer: ArrayBuffer): Promise<RamTable[]> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array' });
  return wb.SheetNames.map((name) => {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[name], { defval: '' });
    const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    return { name, columns, rows };
  }).filter((t) => t.rows.length > 0);
}

async function parseFile(file: File): Promise<Pending> {
  const buffer = await file.arrayBuffer();
  const head = new TextDecoder().decode(buffer.slice(0, 16));
  const lower = file.name.toLowerCase();
  if (head.startsWith('SQLite format 3') || /\.(db|sqlite|sqlite3)$/.test(lower)) {
    const tables = await parseSqlite(buffer);
    const bundle = bundleFromOwnDbTables(tables);
    return {
      fileName: file.name, tables, bundle, ownDb: Boolean(bundle),
      mapping: Object.fromEntries(tables.map((t) => [t.name, guessCollection(t.name)])),
    };
  }
  if (/\.(xlsx|xls|csv)$/.test(lower)) {
    const tables = await parseSpreadsheet(buffer);
    if (!tables.length) throw new Error('Inga rader hittades i filen.');
    return {
      fileName: file.name, tables, bundle: null, ownDb: false,
      mapping: Object.fromEntries(tables.map((t) => [t.name, guessCollection(t.name)])),
    };
  }
  if (/\.json$/.test(lower)) {
    const { tables, bundle } = tablesFromJson(JSON.parse(new TextDecoder().decode(buffer)));
    return {
      fileName: file.name, tables, bundle, ownDb: Boolean(bundle),
      mapping: Object.fromEntries(tables.map((t) => [t.name, guessCollection(t.name)])),
    };
  }
  throw new Error('Filtypen stöds inte. Välj .db, .sqlite, .xlsx, .csv eller .json.');
}

export const RamImportPanel: React.FC<{
  onApplied: (user: AppUser) => void;
  onCleared: (user: AppUser) => void;
}> = ({ onApplied, onCleared }) => {
  const [active, setActive] = useState<string | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      setPending(await parseFile(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Kunde inte läsa filen.');
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const onDragOver = (e: DragEvent) => { e.preventDefault(); setDragging(true); };
    const onDragLeave = () => setDragging(false);
    const onDrop = (e: DragEvent) => {
      e.preventDefault(); setDragging(false);
      void handleFile(e.dataTransfer?.files?.[0]);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleFile]);

  const apply = () => {
    if (!pending) return;
    const base = memoryDriver.exportVaultBundle();
    const demoAdmin = memoryDriver.getUsers().find((u) => u.role === 'admin') || memoryDriver.getUsers()[0];
    const bundle = pending.bundle
      ? (JSON.parse(JSON.stringify(pending.bundle)) as BackupBundle)
      : tablesToBundle(pending.tables, pending.mapping, base).bundle;
    const users = Array.isArray(bundle.data.users) ? bundle.data.users : [];
    if (demoAdmin && !users.some((u) => u.id === demoAdmin.id)) {
      bundle.data.users = [demoAdmin, ...users];
    }
    if (!bundle.data.moduleConfig) bundle.data.moduleConfig = base.data.moduleConfig;
    setRamImportActive(true);
    setApiSessionMode('demo');
    memoryDriver.loadBundle(bundle);
    omniVault.startDemoMode();
    const admin = memoryDriver.getUsers().find((u) => u.id === demoAdmin?.id) || memoryDriver.getUsers()[0];
    if (admin) setApiUserId(admin.id);
    setActive(pending.fileName);
    setPending(null);
    if (admin) onApplied(admin);
  };

  const clear = () => {
    setRamImportActive(false);
    const user = startDemoApiSession();
    setActive(null);
    onCleared(user);
  };

  const counts = pending?.bundle
    ? Object.entries(pending.bundle.data)
        .filter(([, v]) => Array.isArray(v) && v.length > 0)
        .map(([k, v]) => `${k}: ${(v as unknown[]).length}`)
    : [];

  return (
    <>
      {dragging && (
        <div className="fixed inset-0 z-[90] grid place-items-center pointer-events-none"
          style={{ background: 'rgba(15,118,110,.18)', backdropFilter: 'blur(2px)' }} aria-hidden="true">
          <div className="ds-card px-6 py-4 text-center font-semibold">
            <Database className="mx-auto mb-1" size={28} />
            Släpp filen — den läses bara i RAM
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 px-3 py-3 text-xs"
        style={active ? { borderColor: '#eab308', borderWidth: 1 } : undefined}>
        <Database size={15} aria-hidden="true" />
        {active ? (
          <>
            <strong>Tillfällig data i RAM — sparas inte</strong>
            <span style={{ color: 'var(--ds-muted)' }}>{active} · försvinner vid omladdning/utloggning</span>
            <button type="button" onClick={clear}
              className="ml-auto inline-flex items-center gap-1 font-semibold cursor-pointer"
              style={{ color: '#b91c1c' }} aria-label="Rensa RAM-importen nu">
              <Eraser size={14} /> Rensa nu
            </button>
          </>
        ) : (
          <>
            <span>db/Excel/JSON · bara i RAM, sparas inte</span>
            <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}
              className="ml-auto inline-flex items-center gap-1 font-semibold cursor-pointer"
              style={{ color: 'var(--ds-accent)' }} aria-label="Ladda in databasfil tillfälligt i RAM">
              <FileUp size={14} /> {busy ? 'Läser…' : 'Ladda in fil'}
            </button>
          </>
        )}
        <input ref={inputRef} type="file" className="hidden"
          accept=".db,.sqlite,.sqlite3,.xlsx,.xls,.csv,.json"
          aria-label="Välj databas-, Excel- eller JSON-fil"
          onChange={(e) => { void handleFile(e.target.files?.[0]); e.target.value = ''; }} />
        {error && <span role="alert" style={{ color: '#b91c1c' }}>{error}</span>}
      </div>

      {pending && (
        <div className="fixed inset-0 z-[95] grid place-items-center p-3"
          style={{ background: 'rgba(0,0,0,.45)' }} role="dialog" aria-modal="true"
          aria-label="Förhandsvisning av RAM-import">
          <div className="ds-card w-full max-w-2xl max-h-[90vh] overflow-auto p-4 text-sm">
            <div className="flex items-start gap-2">
              <Database size={20} aria-hidden="true" />
              <div className="min-w-0">
                <strong className="block truncate">{pending.fileName}</strong>
                <span style={{ color: 'var(--ds-muted)' }}>
                  {pending.ownDb ? 'Fastighetssystems egen databas/export känns igen.' : 'Kontrollera mappningen innan du laddar in.'}
                </span>
              </div>
              <IconActionButton action="close" type="button" className="ml-auto cursor-pointer" aria-label="Stäng"
                onClick={() => setPending(null)}><X size={18} /></IconActionButton>
            </div>

            <p className="mt-3 flex gap-2 rounded-lg p-2" style={{ background: '#fef9c3', color: '#713f12' }}>
              <ShieldAlert size={18} className="shrink-0" aria-hidden="true" />
              <span>
                <strong>GDPR:</strong> filen lämnar aldrig din dator — den parsas i webbläsarens
                minne, laddas inte upp och sparas ingenstans. Den försvinner vid omladdning,
                utloggning eller stängd flik. Använd ändå bara data du får hantera på den här datorn.
              </span>
            </p>

            {pending.bundle ? (
              <p className="mt-3">{counts.join(' · ') || 'Inga samlingar hittades.'}</p>
            ) : (
              <div className="mt-3 space-y-2">
                {pending.tables.map((table) => (
                  <div key={table.name} className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{table.name}</span>
                    <span style={{ color: 'var(--ds-muted)' }}>
                      {table.rows.length} rader · {table.columns.slice(0, 6).join(', ')}
                      {table.columns.length > 6 ? '…' : ''}
                    </span>
                    <select className="ml-auto" aria-label={`Mappning för ${table.name}`}
                      value={pending.mapping[table.name] || 'ignore'}
                      onChange={(e) => setPending({
                        ...pending,
                        mapping: { ...pending.mapping, [table.name]: e.target.value as RamCollection },
                      })}>
                      {Object.entries(RAM_COLLECTION_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 flex flex-wrap gap-2 justify-end">
              <button type="button" className="cursor-pointer font-semibold px-3 py-2"
                onClick={() => setPending(null)}>Avbryt</button>
              <button type="button" className="cursor-pointer font-semibold px-3 py-2 rounded-lg text-white"
                style={{ background: 'var(--ds-accent, #0f766e)' }} onClick={apply}>
                Ladda in i RAM
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
