import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useMemo, useRef, useState } from 'react';
import { OutcomeData } from '../types/index.ts';
import { outcomeSummary, parseOutcomeCsv, parseOutcomeWorkbook } from '../utils/fastighetDomain.ts';
import { readWorkbookFile, triggerBlobDownload, writeWorkbookBlob } from '../utils/xlsxHelper.ts';
import { formatSEK, SYSTEM_TODAY } from '../utils/formatters.ts';
import {
  UploadCloud,
  Download,
  Trash2,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  Plus,
  PenLine,
} from 'lucide-react';

interface OutcomeTabProps {
  outcomeData: OutcomeData | null;
  availableYears: number[];
  selectedYear: number;
  canEdit?: boolean;
  onSelectYear: (year: number) => void;
  onImportOutcome: (data: OutcomeData) => Promise<void>;
  onDeleteOutcome: (year: number) => Promise<void>;
  onAddManualRow?: (
    year: number,
    payload: {
      date: string;
      kind: 'drift' | 'invest';
      sek: number;
      supplier?: string;
      text?: string;
      konto?: string;
      obj?: string;
    }
  ) => Promise<void>;
  onImportManualRows?: (
    year: number,
    rows: Array<{
      kind: 'drift' | 'invest';
      date: string;
      sek: number;
      supplier?: string;
      text?: string;
      konto?: string;
      obj?: string;
    }>
  ) => Promise<number>;
  onUpdateManualBudget?: (
    year: number,
    budget: { driftSek?: number; driftTotalSek?: number; investSek?: number; capitalSek?: number }
  ) => Promise<void>;
  onDeleteManualRow?: (year: number, rowId: string) => Promise<void>;
}

export const OutcomeTab: React.FC<OutcomeTabProps> = ({
  outcomeData,
  availableYears,
  selectedYear,
  canEdit = true,
  onSelectYear,
  onImportOutcome,
  onDeleteOutcome,
  onAddManualRow,
  onImportManualRows,
  onUpdateManualBudget,
  onDeleteManualRow,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const csvFileRef = useRef<HTMLInputElement>(null);
  const [statusMsg, setStatusMsg] = useState<{ text: string; err?: boolean } | null>(null);
  const [importing, setImporting] = useState(false);
  const [kindFilter, setKindFilter] = useState<'all' | 'drift' | 'invest'>('all');
  const [rowSearch, setRowSearch] = useState('');

  // Manual entry & budget states
  const [showManualPanel, setShowManualPanel] = useState(false);
  const [mDate, setMDate] = useState(SYSTEM_TODAY);
  const [mKind, setMKind] = useState<'drift' | 'invest'>('drift');
  const [mSek, setMSek] = useState('');
  const [mSupplier, setMSupplier] = useState('');
  const [mText, setMText] = useState('');
  const [mKonto, setMKonto] = useState('');
  const [mObj, setMObj] = useState('');
  const [bDrift, setBDrift] = useState('');
  const [bInvest, setBInvest] = useState('');
  const [bCapital, setBCapital] = useState('');

  const summary = useMemo(() => outcomeSummary(outcomeData), [outcomeData]);

  const filteredRows = useMemo(() => {
    if (!outcomeData?.rows) return [];
    const q = rowSearch.trim().toLowerCase();
    return outcomeData.rows.filter((r) => {
      if (kindFilter !== 'all' && r.kind !== kindFilter) return false;
      if (q) {
        const objName = outcomeData.names?.obj?.[r.obj] || '';
        const text = `${r.verNr} ${r.konto} ${r.obj} ${objName} ${r.supplier} ${r.text} ${r.radtext}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [outcomeData, kindFilter, rowSearch]);

  const handleFileChange = async (file: File) => {
    setImporting(true);
    setStatusMsg(null);
    try {
      const sheets = await readWorkbookFile(file);
      const parsed = parseOutcomeWorkbook(sheets, file.name);
      if (parsed.error || !parsed.data) {
        setStatusMsg({ text: parsed.error || 'Kunde inte tolka utfallsfilen.', err: true });
        return;
      }
      await onImportOutcome(parsed.data);
      setStatusMsg({
        text: `Utfall för ${parsed.data.year} (${parsed.data.period}) inläst med ${parsed.data.rows.length} verifikationer.`,
      });
    } catch (e) {
      setStatusMsg({ text: e instanceof Error ? e.message : 'Fel vid Excel-läsning.', err: true });
    } finally {
      setImporting(false);
    }
  };

  const handleExportRows = () => {
    if (!outcomeData) return;
    const header = ['Typ', 'Datum', 'Ver.nr', 'Konto', 'KSTL', 'Objekt', 'Objektnamn', 'Leverantör', 'Text', 'Belopp (kr)'];
    const rows = filteredRows.map((r) => [
      r.kind === 'invest' ? 'Investering' : 'Drift',
      r.date,
      r.verNr,
      r.konto,
      r.kstl,
      r.obj,
      outcomeData.names?.obj?.[r.obj] || '',
      r.supplier,
      r.text || r.radtext,
      r.sek,
    ]);
    const blob = writeWorkbookBlob([
      {
        name: 'Utfall',
        headers: header,
        rows,
        moneyCols: [9],
      },
    ]);
    triggerBlobDownload(blob, `utfall-${outcomeData.year}-${outcomeData.period || 'export'}.xlsx`);
  };

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddManualRow) return;
    const sek = Number(String(mSek).replace(/\s/g, '').replace(',', '.'));
    if (!mDate || !Number.isFinite(sek)) {
      setStatusMsg({ text: 'Ange giltigt datum och belopp.', err: true });
      return;
    }
    setImporting(true);
    try {
      await onAddManualRow(selectedYear, {
        date: mDate,
        kind: mKind,
        sek,
        supplier: mSupplier.trim(),
        text: mText.trim(),
        konto: mKonto.trim(),
        obj: mObj.trim(),
      });
      setMSek('');
      setMSupplier('');
      setMText('');
      setStatusMsg({ text: `Manuell verifikation (${formatSEK(sek)}) sparad för ${selectedYear}.` });
    } catch (err) {
      setStatusMsg({ text: err instanceof Error ? err.message : 'Kunde inte spara rad.', err: true });
    } finally {
      setImporting(false);
    }
  };

  const handleManualCsv = async (file: File) => {
    if (!onImportManualRows) return;
    setImporting(true);
    setStatusMsg(null);
    try {
      const text = await file.text();
      const parsed = parseOutcomeCsv(text);
      if (parsed.error || !parsed.rows) {
        setStatusMsg({ text: parsed.error || 'Kunde inte tolka CSV-filen.', err: true });
        return;
      }
      const added = await onImportManualRows(selectedYear, parsed.rows);
      setStatusMsg({ text: `CSV inläst: ${added} rader importerade till ${selectedYear}.` });
    } catch (err) {
      setStatusMsg({ text: err instanceof Error ? err.message : 'Fel vid CSV-läsning.', err: true });
    } finally {
      setImporting(false);
    }
  };

  const handleSaveManualBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdateManualBudget) return;
    setImporting(true);
    try {
      await onUpdateManualBudget(selectedYear, {
        ...(bDrift !== '' ? { driftSek: Number(bDrift) || 0, driftTotalSek: Number(bDrift) || 0 } : {}),
        ...(bInvest !== '' ? { investSek: Number(bInvest) || 0 } : {}),
        ...(bCapital !== '' ? { capitalSek: Number(bCapital) || 0 } : {}),
      });
      setStatusMsg({ text: `Budget för ${selectedYear} uppdaterad.` });
    } catch (err) {
      setStatusMsg({ text: err instanceof Error ? err.message : 'Kunde inte spara budget.', err: true });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="ds-card p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-teal-700" />
            <span>Utfall</span>
          </h2>

        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span className="font-medium">År</span>
            <select
              value={selectedYear}
              onChange={(e) => onSelectYear(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-mono border border-slate-200 rounded-lg bg-white"
            >
              {Array.from(new Set([selectedYear, 2025, 2026, 2027, ...availableYears]))
                .sort((a, b) => b - a)
                .map((y) => (
                  <option key={y} value={y}>
                    Utfall {y}
                  </option>
                ))}
            </select>
          </label>
          {outcomeData && (
            <IconActionButton action="export"
              type="button"
              onClick={handleExportRows}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-teal-700" />
              <span>Exportera .xlsx</span>
            </IconActionButton>
          )}
          {canEdit && (
            <>
              <IconActionButton action="edit"
                type="button"
                onClick={() => {
                  setBDrift(String(outcomeData?.budget?.driftTotalSek ?? outcomeData?.budget?.driftSek ?? ''));
                  setBInvest(String(outcomeData?.budget?.investSek ?? ''));
                  setBCapital(String(outcomeData?.budget?.capitalSek ?? ''));
                  setShowManualPanel((v) => !v);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border rounded-lg cursor-pointer ${
                  showManualPanel
                    ? 'bg-teal-50 border-teal-300 text-teal-900'
                    : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                }`}
                title="Mata in utfall manuellt eller via CSV"
                data-tooltip="Mata in utfall manuellt eller via CSV"
              >
                <PenLine className="w-3.5 h-3.5 text-teal-700" />
                <span>Manuell / CSV</span>
              </IconActionButton>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileChange(f);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={importing}
                className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5" />
                <span>{importing ? 'Läser in...' : 'Läs in Excel-utfall'}</span>
              </button>
            </>
          )}
          {canEdit && outcomeData && (
            <PurgeOnly><IconActionButton action="clear"
              type="button"
              onClick={() => onDeleteOutcome(outcomeData.year)}
              title="Rensa inläst utfall för detta år"
              className="p-1.5 border border-slate-200 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </IconActionButton></PurgeOnly>
          )}
        </div>
      </div>

      {canEdit && showManualPanel && (
        <div className="ds-card p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Manuell inmatning &amp; CSV ({selectedYear})
              </h3>
              <p className="text-xs text-slate-500">
                Lägg till enskilda poster, importera semikolon-/komma-CSV (Datum;Typ;Belopp;Leverantör;Text) eller ange årsbudget.
              </p>
            </div>
            <div>
              <input
                ref={csvFileRef}
                type="file"
                accept=".csv,.tsv,.txt"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleManualCsv(f);
                  e.target.value = '';
                }}
              />
              <IconActionButton action="import"
                type="button"
                onClick={() => csvFileRef.current?.click()}
                disabled={importing}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg bg-white hover:bg-slate-50 cursor-pointer"
              >
                <UploadCloud className="w-3.5 h-3.5 text-teal-700" />
                <span>Läs in CSV-rader</span>
              </IconActionButton>
            </div>
          </div>

          <form onSubmit={handleManualAdd} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 items-end text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Datum</label>
              <input
                type="date"
                required
                value={mDate}
                onChange={(e) => setMDate(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Slag</label>
              <select
                value={mKind}
                onChange={(e) => setMKind(e.target.value as 'drift' | 'invest')}
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white cursor-pointer"
              >
                <option value="drift">Drift</option>
                <option value="invest">Investering</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Belopp (kr)</label>
              <input
                type="number"
                step="0.01"
                required
                value={mSek}
                onChange={(e) => setMSek(e.target.value)}
                placeholder="12500"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Leverantör</label>
              <input
                type="text"
                value={mSupplier}
                onChange={(e) => setMSupplier(e.target.value)}
                placeholder="t.ex. Avarn"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Text</label>
              <input
                type="text"
                value={mText}
                onChange={(e) => setMText(e.target.value)}
                placeholder="Vad avser kostnaden"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Konto</label>
                <input
                  type="text"
                  value={mKonto}
                  onChange={(e) => setMKonto(e.target.value)}
                  placeholder="6410"
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">Objekt</label>
                <input
                  type="text"
                  value={mObj}
                  onChange={(e) => setMObj(e.target.value)}
                  placeholder="4001"
                  className="w-full px-2 py-1.5 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={importing}
              aria-label="Lägg till rad"
              title="Lägg till rad"
              className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>

          <form onSubmit={handleSaveManualBudget} className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end pt-3 border-t border-slate-100 text-xs">
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Budget Drift (kr)</label>
              <input
                type="number"
                value={bDrift}
                onChange={(e) => setBDrift(e.target.value)}
                placeholder="t.ex. 1850000"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Budget Investering (kr)</label>
              <input
                type="number"
                value={bInvest}
                onChange={(e) => setBInvest(e.target.value)}
                placeholder="t.ex. 24000000"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-slate-600 mb-1">Avskrivning &amp; ränta (kr)</label>
              <input
                type="number"
                value={bCapital}
                onChange={(e) => setBCapital(e.target.value)}
                placeholder="0"
                className="w-full px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
              />
            </div>
            <button
              type="submit"
              disabled={importing}
              className="ds-btn-primary cursor-pointer"
            >
              Spara
            </button>
          </form>
        </div>
      )}

      {statusMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border flex items-center gap-2 ${
            statusMsg.err
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {statusMsg.err ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {!summary || !outcomeData ? (
        <div className="ds-card p-10 text-center space-y-2">
          <FileSpreadsheet className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-semibold text-slate-800">Inget ekonomiskt utfall inläst ännu</h3>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Klicka på <strong>Läs in Excel-utfall</strong> och välj ekonomens rapportfil med flikarna{' '}
            <span className="font-mono">Sammanställning</span>, <span className="font-mono">Drift</span> och{' '}
            <span className="font-mono">Investering</span>.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {/* KPIs */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {(
              [
                ['Drift', summary.totals.drift, summary.budget.drift, summary.left.drift],
                ['Investering', summary.totals.invest, summary.budget.invest, summary.left.invest],
                ['Avskrivning & ränta', summary.totals.capital, summary.budget.capital, summary.left.capital],
              ] as const
            ).map(([label, spent, bgt, left]) => (
              <div key={label} className="ds-card p-4 space-y-1">
                <p className="text-xs font-medium text-slate-500">
                  {label} ({summary.period || summary.year})
                </p>
                <p className="text-lg font-bold text-slate-900 tabular-nums">{formatSEK(spent)}</p>
                <p className="text-xs text-slate-500 tabular-nums">
                  Budget: {formatSEK(bgt)} · Kvar:{' '}
                  <strong className={left < 0 ? 'text-rose-700' : 'text-emerald-700'}>
                    {formatSEK(left)}
                  </strong>
                </p>
              </div>
            ))}
          </div>

          {/* Checksum verification */}
          <div className="ds-card p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
            <span className="text-slate-600">
              Fil: <strong className="text-slate-900">{summary.fileName}</strong> · Importerad{' '}
              {summary.importedAt} ({outcomeData.rows.length} verifikationer)
            </span>
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <span>
                Avstämning Drift: {formatSEK(summary.check.drift.rows)} vs{' '}
                {summary.check.drift.summary !== null ? formatSEK(summary.check.drift.summary) : '–'}
              </span>
              <span>
                Avstämning Investering: {formatSEK(summary.check.invest.rows)} vs{' '}
                {summary.check.invest.summary !== null ? formatSEK(summary.check.invest.summary) : '–'}
              </span>
            </div>
          </div>

          {/* Periods & Top Objects */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="ds-card overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Utfall per period ({summary.year})
                </h3>
              </div>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/40 text-slate-500">
                    <th className="py-2 px-4">Period</th>
                    <th className="py-2 px-4 text-right">Drift</th>
                    <th className="py-2 px-4 text-right">Investering</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {summary.periods.map((p) => (
                    <tr key={p.month}>
                      <td className="py-2 px-4 font-medium text-slate-800">{p.period}</td>
                      <td className="py-2 px-4 text-right font-mono">
                        {p.drift !== null ? formatSEK(p.drift) : '–'}
                      </td>
                      <td className="py-2 px-4 text-right font-mono text-indigo-800">
                        {p.invest !== null ? formatSEK(p.invest) : '–'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="ds-card overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-200">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                  Topp 10 objekt efter utfall
                </h3>
              </div>
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/40 text-slate-500">
                    <th className="py-2 px-4">Objekt</th>
                    <th className="py-2 px-4 text-right">Rader</th>
                    <th className="py-2 px-4 text-right">Totalt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {summary.byObject.slice(0, 10).map((o) => (
                    <tr key={o.key}>
                      <td className="py-2 px-4 font-medium text-slate-800">
                        <span className="font-mono text-slate-500 mr-1.5">{o.key}</span>
                        {o.name}
                      </td>
                      <td className="py-2 px-4 text-right text-slate-500">{o.rows}</td>
                      <td className="py-2 px-4 text-right font-mono font-semibold text-slate-900">
                        {formatSEK(o.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Verifications filter & table */}
          <div className="ds-card overflow-hidden">
            <div className="p-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <input
                type="text"
                value={rowSearch}
                onChange={(e) => setRowSearch(e.target.value)}
                placeholder="Filtrera verifikation, objekt, leverantör eller konto..."
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg w-full sm:w-80 bg-white"
              />
              <select aria-label="Typ av utfall" value={kindFilter}
                onChange={(e) => setKindFilter(e.target.value as 'all' | 'drift' | 'invest')}
                className="ds-input text-xs py-1.5 w-auto"
              >
                <option value="all">Alla typer</option>
                <option value="drift">Drift</option>
                <option value="invest">Investering</option>
              </select>
            </div>
            <div className="overflow-x-auto max-h-80">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 px-4">Datum</th>
                    <th className="py-2 px-4">Ver.nr</th>
                    <th className="py-2 px-4">Objekt</th>
                    <th className="py-2 px-4">Leverantör / Text</th>
                    <th className="py-2 px-4 text-right">Belopp</th>
                    {canEdit && onDeleteManualRow && <th className="py-2 px-3 text-right"></th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRows.slice(0, 150).map((r, i) => (
                    <tr key={r.id || `${r.verNr}-${i}`} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-mono text-slate-600 whitespace-nowrap">{r.date}</td>
                      <td className="py-2 px-4 font-mono text-slate-700">{r.verNr || '–'}</td>
                      <td className="py-2 px-4 text-slate-700">
                        {r.obj} {outcomeData.names?.obj?.[r.obj] || ''}
                      </td>
                      <td className="py-2 px-4 text-slate-800 max-w-md truncate">
                        {r.supplier ? `${r.supplier} · ` : ''}
                        {r.text || r.radtext}
                      </td>
                      <td className="py-2 px-4 text-right font-mono font-semibold tabular-nums">
                        {formatSEK(r.sek)}
                      </td>
                      {canEdit && onDeleteManualRow && (
                        <td className="py-2 px-3 text-right">
                          <IconActionButton action="delete"
                            type="button"
                            onClick={() => onDeleteManualRow(outcomeData.year, r.id || String(i))}
                            title="Ta bort utfallsrad"
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </IconActionButton>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
