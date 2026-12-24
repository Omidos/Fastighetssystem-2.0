import { IconActionButton } from './IconActionButton';
import { Building2, Lock, Search } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

interface FastighetRow {
  objectNo: string;
  name: string;
  address: string;
  municipality: string;
  areaSqm: number | null;
}

const area = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 1 });
const order = new Intl.Collator('sv-SE', { numeric: true });

export function FastigheterPilot({ onAdmin }: { onAdmin: () => void }) {
  const [rows, setRows] = useState<FastighetRow[] | null>(null);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/pilot/fastigheter', { cache: 'no-store', credentials: 'omit', signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error('Fastigheter kunde inte hämtas.');
        const data = await res.json();
        if (!Array.isArray(data)) throw new Error('Fel format.');
        if (!controller.signal.aborted) setRows(data);
      })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [retry]);
  const filtered = useMemo(() => {
    const words = query.trim().toLocaleLowerCase('sv-SE').split(/\s+/).filter(Boolean);
    return (rows ?? []).filter(r => {
      const match = [r.objectNo, r.name, r.address, r.municipality].join(' ').toLocaleLowerCase('sv-SE');
      return words.every(w => match.includes(w));
    }).sort((a,b) => order.compare(a.objectNo,b.objectNo) || order.compare(a.name,b.name));
  }, [query, rows]);

  return <div className="ds-shell min-h-dvh" data-testid="fastigheter-pilot">
    <header className="ds-topbar px-4 flex items-center justify-between gap-3">
      <span className="flex items-center gap-2 min-w-0 text-sm font-semibold">
        <Building2 className="w-5 h-5 shrink-0 text-[var(--ds-accent)]" aria-hidden="true" />
        <span className="truncate">Fastighetssystem</span>
      </span>
      <button type="button" className="ds-btn-secondary shrink-0" onClick={onAdmin}>
        <Lock className="w-4 h-4" aria-hidden="true" /> Admin
      </button>
    </header>
    <main className="ds-main-container mx-auto w-full p-4 sm:p-6 space-y-4">
      <h1 className="text-xl font-semibold text-[var(--ds-ink-strong)]">Fastigheter</h1>
      {error ? <div className="ds-card p-4 space-y-2" role="status">
        <p>Fastigheter kunde inte hämtas. Kontrollera att Fastighetssystem är igång.</p>
        <IconActionButton action="refresh" type="button" className="ds-btn-secondary" onClick={() => { setError(false); setRetry(n => n + 1); }}>Försök igen</IconActionButton>
      </div> : rows === null ? <p role="status">Hämtar fastigheter…</p> : <>
        <div className="ds-card p-3 flex flex-wrap items-center gap-3 justify-between">
          <label className="flex items-center gap-2 flex-1 min-w-0 max-w-lg">
            <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
            <input className="ds-input min-w-0 w-full" type="search" value={query} onChange={e => setQuery(e.target.value)}
                aria-label="Sök fastigheter" placeholder="Sök namn, adress eller obj.nr" />
          </label>
          <span className="text-xs shrink-0" aria-live="polite">{filtered.length} fastigheter</span>
        </div>
        {filtered.length === 0 ? <p className="ds-card p-4">{rows.length ? 'Inga träffar.' : 'Inga fastigheter att visa.'}</p> :
          <div className="ds-card overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs">
                <tr className="border-b border-[var(--ds-border)]">
                  <th scope="col" className="px-3 py-3 whitespace-nowrap">Obj.nr</th>
                  <th scope="col" className="px-3 py-3">Benämning</th>
                  <th scope="col" className="px-3 py-3">Adress</th>
                  <th scope="col" className="hidden sm:table-cell px-3 py-3 text-right">Yta</th>
                </tr>
              </thead>
              <tbody>{filtered.map((row,i) => <tr key={i} className="border-b last:border-b-0 border-[var(--ds-border)]">
                <td className="px-3 py-3 tabular-nums">{row.objectNo || '–'}</td>
                <td className="px-3 py-3 font-medium break-words">{row.name || '–'}</td>
                <td className="px-3 py-3 break-words">{row.address || '–'}</td>
                <td className="hidden sm:table-cell px-3 py-3 text-right whitespace-nowrap tabular-nums">{row.areaSqm === null ? '–' : area.format(row.areaSqm) + ' m²'}</td>
              </tr>)}</tbody>
            </table>
          </div>}
      </>}
    </main>
  </div>;
}
