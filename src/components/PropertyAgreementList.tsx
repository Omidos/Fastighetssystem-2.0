import { IconActionButton } from './IconActionButton';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronRight, Columns3, FileSpreadsheet, Filter, Search } from 'lucide-react';
import type { Property, PropertyDoc } from '../types/index.ts';
import { formatDate } from '../utils/formatters.ts';
import { readPropertyDesignation } from '../utils/propertyDesignation.ts';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';
import { triggerBlobDownload, writeWorkbookBlob } from '../utils/xlsxHelper.ts';

const swedish = new Intl.Collator('sv-SE', { numeric: true, sensitivity: 'base' });
const areaFormat = new Intl.NumberFormat('sv-SE', { maximumFractionDigits: 2 });
const normalise = (value: string) => value.toLocaleLowerCase('sv-SE').trim();
const columns = [
  { key: 'property', label: 'Lokal / objektnr' },
  { key: 'number', label: 'Avtalsnummer' },
  { key: 'owner', label: 'Fastighetsägare' },
  { key: 'designation', label: 'Fastighetsbeteckning' },
  { key: 'address', label: 'Adress' },
  { key: 'area', label: 'Lokalyta' },
  { key: 'expiry', label: 'Gäller till' },
] as const;
type Column = typeof columns[number]['key'];
const EMPTY_HIDDEN_COLUMNS: string[] = [];

export function PropertyAgreementList({ properties, documents, ownerName, onOpen }: {
  properties: Property[];
  documents: PropertyDoc[];
  ownerName: (property: Property) => string;
  onOpen: (propertyId: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [owner, setOwner] = useState('');
  const [exportError, setExportError] = useState('');
  const { userId, profile, updateProfilePrefs } = useUserPrefs();
  const savedHidden = profile?.agreementListHiddenColumns;
  const [hidden, setHidden] = useState<string[]>(savedHidden ?? EMPTY_HIDDEN_COLUMNS);
  const [sort, setSort] = useState<{ key: Column; dir: 1 | -1 }>({ key: 'property', dir: 1 });
  useEffect(() => { setHidden(savedHidden ?? EMPTY_HIDDEN_COLUMNS); }, [userId, savedHidden]);
  const visibleColumns = columns.filter(col => col.key === 'property' || !hidden.includes(col.key));
  const saveColumns = (next: string[]) => {
    setHidden(next);
    if (next.includes(sort.key)) setSort({ key: 'property', dir: 1 });
    updateProfilePrefs({ agreementListHiddenColumns: next });
  };

  const rows = useMemo(() => {
    const linked = new Set(documents.filter(d => d.kind === 'Hyresavtal' && !d.archived).map(d => d.propertyId));
    return properties
      .filter(p => !p.archived && (linked.has(p.id) || [
        p.contractNumber, p.contractFrom, p.contractTo, p.contractTerm, p.contractEndYear, p.contractLink,
      ].some(value => value?.trim())))
      .map(property => ({
        property,
        owner: ownerName(property),
        designation: readPropertyDesignation(property),
        area: property.areaSqm ?? property.totalAreaM2,
      }));
  }, [properties, documents, ownerName]);

  const owners = [...new Set(rows.map(row => row.owner).filter(Boolean))].sort(swedish.compare);
  const words = normalise(query).split(/\s+/).filter(Boolean);
  const visible = rows.filter(row => {
    if (owner && row.owner !== owner) return false;
    const { property: p } = row;
    const haystack = normalise([p.name, p.objectNo, p.contractNumber, p.address, row.designation, row.owner].filter(Boolean).join(' '));
    return words.every(word => haystack.includes(word));
  }).sort((a, b) => {
    const value = (row: typeof a) => {
      const p = row.property;
      switch (sort.key) {
        case 'property': return p.name;
        case 'number': return p.contractNumber;
        case 'owner': return row.owner;
        case 'designation': return row.designation;
        case 'address': return p.address;
        case 'area': return Number.isFinite(row.area) && row.area > 0 ? row.area : undefined;
        case 'expiry': return p.contractTo || p.contractEndYear;
      }
    };
    const x = value(a);
    const y = value(b);
    const emptyOrder = Number(x == null || x === '') - Number(y == null || y === '');
    if (emptyOrder) return emptyOrder;
    const cmp = typeof x === 'number' && typeof y === 'number' ? x - y : swedish.compare(String(x ?? ''), String(y ?? ''));
    return cmp * sort.dir || swedish.compare(a.property.name, b.property.name);
  });
  const total = visible.reduce((n, row) => n + (Number.isFinite(row.area) && row.area > 0 ? row.area : 0), 0);

  const exportExcel = () => {
    setExportError('');
    try {
      const excelRows = visible.map(({ property, owner: rowOwner, designation, area }) => {
        const values: Record<Column, string | number> = {
          property: [property.name, property.objectNo].filter(Boolean).join(' · '),
          number: property.contractNumber || '',
          owner: rowOwner,
          designation,
          address: property.address || '',
          area: Number.isFinite(area) && area > 0 ? area : '',
          expiry: property.contractTo || property.contractEndYear || '',
        };
        return visibleColumns.map(col => values[col.key]);
      });
      const blob = writeWorkbookBlob([{
        name: 'Hyresavtal',
        headers: visibleColumns.map(col => col.key === 'area' ? 'Lokalyta (m²)' : col.label),
        rows: excelRows,
      }]);
      if (!triggerBlobDownload(blob, 'FASTIGHETSSYSTEM-hyresavtal.xlsx')) throw new Error('Nedladdningen startade inte.');
    } catch {
      setExportError('Excel-filen kunde inte laddas ned. Försök igen.');
    }
  };

  return (
    <section className="ds-card p-4 sm:p-5 space-y-4" aria-labelledby="property-agreement-list">
      <h2 className="text-sm font-semibold text-[var(--ds-ink-strong)]" id="property-agreement-list">Hyresavtal per lokal</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 basis-60 text-xs font-medium">
          Sök avtal
          <div className="relative mt-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--ds-muted)]" aria-hidden="true" />
            <input type="search" className="ds-input pl-9" value={query} onChange={e => setQuery(e.target.value)}
              placeholder="Avtalsnummer, lokal eller adress" />
          </div>
        </label>
        <div className="ml-auto flex items-center gap-2">
          <IconActionButton action="export" type="button" className="ds-icon-btn ds-btn-secondary" title="Exportera till Excel"
            aria-label="Exportera till Excel" disabled={!visible.length} onClick={exportExcel}>
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
          </IconActionButton>
          <details className="relative" onKeyDown={e => {
            if (e.key !== 'Escape' || !e.currentTarget.open) return;
            e.preventDefault();
            e.stopPropagation();
            e.currentTarget.open = false;
            e.currentTarget.querySelector('summary')?.focus();
          }}>
            <summary className="ds-icon-btn ds-btn-secondary relative list-none cursor-pointer"
              title="Filtrera avtal" aria-label={owner ? 'Filtrera avtal (1 aktivt filter)' : 'Filtrera avtal'}>
              <Filter className="h-4 w-4" aria-hidden="true" />
              {owner && <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-[var(--ds-accent)]" />}
            </summary>
            <div className="absolute right-0 z-10 mt-2 w-52 space-y-2 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-solid)] p-3 shadow-lg">
              <label className="block text-xs font-medium">
                Fastighetsägare
                <select className="ds-input mt-1" value={owner} onChange={e => setOwner(e.target.value)}>
                  <option value="">Alla fastighetsägare</option>
                  {owners.map(name => <option key={name}>{name}</option>)}
                </select>
              </label>
              {owner && <IconActionButton action="clear" type="button" onClick={() => setOwner('')} className="text-xs text-[var(--ds-accent)] hover:underline">Rensa filter</IconActionButton>}
            </div>
          </details>
        </div>
        <details className="relative">
          <summary className="ds-btn-secondary inline-flex list-none cursor-pointer items-center gap-1.5">
            <Columns3 className="h-4 w-4" aria-hidden="true" /> Kolumner
          </summary>
          <div className="absolute right-0 z-10 mt-2 min-w-48 space-y-2 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-solid)] p-3 shadow-lg">
            {columns.filter(col => col.key !== 'property').map(col => (
              <label key={col.key} className="flex items-center gap-2 whitespace-nowrap text-xs">
                <input type="checkbox" checked={!hidden.includes(col.key)} onChange={(e) => saveColumns(e.target.checked
                  ? hidden.filter(key => key !== col.key)
                  : [...hidden, col.key])} />
                {col.label}
              </label>
            ))}
            {hidden.length > 0 && <button type="button" className="text-xs text-[var(--ds-accent)] hover:underline" onClick={() => saveColumns([])}>Visa alla kolumner</button>}
          </div>
        </details>
      </div>
      {exportError && <p role="alert" className="text-xs text-[var(--ds-warn)]">{exportError}</p>}
      <div className="overflow-x-auto rounded-lg border border-[var(--ds-border)]">
        <table className="w-full text-left border-collapse" aria-label="Hyresavtal per lokal">
          <thead>
            <tr className="border-b border-[var(--ds-border)] text-xs font-medium text-[var(--ds-muted)] bg-[var(--ds-surface-2)]">
              {visibleColumns.map(col => {
                const Icon = sort.key !== col.key ? ArrowDownUp : sort.dir === 1 ? ArrowUp : ArrowDown;
                return (
                  <th scope="col" key={col.key} aria-sort={sort.key === col.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                    className={`whitespace-nowrap py-2 px-2.5 sm:px-4 font-medium select-none ${col.key === 'area' ? 'text-right' : ''}`}>
                    <button type="button" className="inline-flex items-center gap-1.5 hover:text-[var(--ds-accent)]"
                      onClick={() => setSort(prev => ({ key: col.key, dir: prev.key === col.key && prev.dir === 1 ? -1 : 1 }))}>
                      {col.label}<Icon aria-hidden="true" className="h-3 w-3" />
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--ds-border-soft)] text-xs">
            {visible.map(({ property: p, owner: rowOwner, designation, area }) => {
              const values: Record<Exclude<Column, 'property'>, ReactNode> = {
                number: p.contractNumber || '–',
                owner: rowOwner || '–',
                designation: designation || '–',
                address: p.address || '–',
                area: Number.isFinite(area) && area > 0 ? `${areaFormat.format(area)} m²` : '–',
                expiry: p.contractTo ? formatDate(p.contractTo) : p.contractEndYear || '–',
              };
              return (
                <tr key={p.id} onClick={() => onOpen(p.id)} className="cursor-pointer hover:bg-[var(--ds-surface-2)]">
                  <th scope="row" className="py-2 px-2.5 sm:px-4 font-normal">
                    <button type="button" className="inline-flex items-center gap-1 text-left font-semibold text-[var(--ds-accent)] hover:underline"
                      title={`Öppna hyresavtal för ${p.name}`} aria-label={`Öppna hyresavtal för ${p.name}`}
                      onClick={(event) => { event.stopPropagation(); onOpen(p.id); }}>
                      {p.name}<ChevronRight aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    </button>
                    {p.objectNo && <div className="mt-0.5 text-[var(--ds-muted)]">{p.objectNo}</div>}
                  </th>
                  {visibleColumns.map(col => col.key !== 'property' && <td key={col.key} className={`py-2 px-2.5 sm:px-4 ${col.key === 'area' ? 'text-right tabular-nums' : ''}${col.key === 'expiry' ? ' whitespace-nowrap' : ''}`}>{values[col.key]}</td>)}
                </tr>
              );
            })}
            {!visible.length && <tr><td colSpan={visibleColumns.length} className="p-5 text-center text-[var(--ds-muted)]">
              {rows.length ? 'Inga hyresavtal matchar sökningen.' : 'Inga uppgifter om hyresavtal registrerade.'}
            </td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-[var(--ds-muted)]" aria-live="polite">
        {visible.length} {visible.length === 1 ? 'lokal' : 'lokaler'}{total > 0 ? ` · Registrerad lokalyta: ${areaFormat.format(total)} m²` : ''}
      </p>
    </section>
  );
}
