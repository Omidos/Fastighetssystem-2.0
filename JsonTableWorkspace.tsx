import { IconActionButton } from './src/components/IconActionButton';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Table2 } from 'lucide-react';
import { adminEditableFields, adminFieldLimit } from './src/utils/adminTableFields.ts';

type J = null | boolean | number | string | J[] | { [key: string]: J };
type Part = string | number;
type Row = { index: number; key: string; path: Part[]; value: J };
export type JsonTableWorkspaceProps = {
  rawText: string;
  onRawTextChange: (text: string, from?: string) => void;
  sourceLabel: string;
  readOnly: boolean;
  saveActiveCell?: (table: string, id: string, field: string, expected: string | null, value: string) => Promise<string>;
  onOpenFile: () => void;
  onLoadExample: () => void;
};

const PAGE = 25;
const own = (o: object, key: Part) => Object.prototype.hasOwnProperty.call(o, key);
const record = (v: J | undefined): v is Record<string, J> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
const nested = (v: J) => Array.isArray(v) || record(v);
const kind = (v: J) => v === null ? 'null' : Array.isArray(v) ? 'Lista' : record(v) ? 'Objekt' :
  typeof v === 'number' ? 'Tal' : typeof v === 'boolean' ? 'Sant/falskt' : 'Text';
const show = (v: J) => Array.isArray(v) ? `Lista (${v.length})` : record(v) ?
  `Objekt (${Object.keys(v).length})` : v === null ? 'null' :
  typeof v === 'boolean' ? (v ? 'Sant' : 'Falskt') : v === '' ? 'Tom text' : String(v);

const tableLabels = new Map([
  ['properties', 'Lokaler'], ['lokaler', 'Lokaler'], ['occupancies', 'Verksamheter'],
  ['organizations', 'Organisationer'], ['workorders', 'Ärenden'], ['projects', 'Projekt'],
  ['purchases', 'Inköp'], ['keys', 'Nycklar'], ['guides', 'Lathundar'], ['users', 'Användare'],
  ['installations', 'Installationer'], ['documents', 'Dokument'],
]);
const tableOrder = [...tableLabels.keys()];
type JsonTable = { path: Part[]; label: string; rowCount: number };
const pathKey = (path: Part[]) => JSON.stringify(path);

export function findJsonTables(root: J | undefined): JsonTable[] {
  if (Array.isArray(root)) return [{ path: [], label: 'Poster', rowCount: root.length }];
  if (!record(root)) return [];
  const tables: JsonTable[] = [];
  function addArrays(container: Record<string, J>, parent: Part[]) {
    for (const [key, value] of Object.entries(container)) {
      if (Array.isArray(value)) tables.push({
        path: [...parent, key], label: tableLabels.get(key) ?? (key || '(tom nyckel)'), rowCount: value.length,
      });
    }
  }
  const data = findJsonValue(root, ['data']);
  if (record(data)) addArrays(data, ['data']);
  addArrays(root, []);
  const guidesPath = record(data) ? ['data', 'moduleConfig', 'guides'] : ['moduleConfig', 'guides'];
  const guides = findJsonValue(root, guidesPath);
  if (Array.isArray(guides)) tables.push({ path: guidesPath, label: 'Lathundar', rowCount: guides.length });
  const rank = (t: JsonTable) => {
    const index = tableOrder.indexOf(String(t.path[t.path.length - 1]));
    return index === -1 ? tableOrder.length : index;
  };
  return tables.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label, 'sv'));
}

export function findJsonValue(root: J, path: Part[]): J | undefined {
  let value: J | undefined = root;
  for (const key of path) {
    if (value === null || typeof value !== 'object' || !own(value, key)) return undefined;
    value = Array.isArray(value) ? value[Number(key)] : value[String(key)];
  }
  return value;
}

export function replaceJsonValue(root: J, path: Part[], value: J): J {
  if (path.length === 0) return value;
  const [key, ...rest] = path;
  if (root === null || typeof root !== 'object' || !own(root, key)) throw new Error('Fältet finns inte längre.');
  if (Array.isArray(root)) {
    if (typeof key !== 'number' || !Number.isSafeInteger(key) || key < 0 || key >= root.length)
      throw new Error('Raden finns inte längre.');
    const copy = root.slice();
    copy[key] = replaceJsonValue(root[key], rest, value);
    return copy;
  }
  return { ...root, [key]: replaceJsonValue(root[key], rest, value) };
}

const decimal = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
// Detect decimals that would round to a different value when serialized.
function decimalIdentity(text: string) {
  const [mantissa, exponent = '0'] = text.toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.replace(/^-/, '').split('.');
  const coeff = (whole + fraction).replace(/^0+/, '');
  const digits = coeff.replace(/0+$/, '');
  if (!digits) return '0';
  return `${mantissa.startsWith('-') ? '-' : ''}${digits}e${Number(exponent) - fraction.length + coeff.length - digits.length}`;
}
function safeNumber(text: string) {
  const num = Number(text);
  if (!decimal.test(text) || !Number.isFinite(num) || Object.is(num, -0) ||
      (Number.isInteger(num) && !Number.isSafeInteger(num)) ||
      decimalIdentity(text) !== decimalIdentity(JSON.stringify(num)))
    throw new Error('Ange ett giltigt tal som kan sparas utan att ändras, till exempel 12.5.');
  return num;
}

export function parseJsonScalar(input: string, previous: J): J {
  if (typeof previous === 'string') return input;
  if (typeof previous === 'number') return safeNumber(input.trim());
  if (typeof previous === 'boolean' && (input === 'true' || input === 'false')) return input === 'true';
  if (previous === null && input === 'null') return null;
  throw new Error('Värdet är inte giltigt för den här datatypen.');
}

const compare = (a: J | undefined, b: J | undefined) =>
  typeof a === 'number' && typeof b === 'number' ? a - b :
    (a === undefined ? '' : show(a)).localeCompare(b === undefined ? '' : show(b), 'sv', { numeric: true });

export function JsonTableWorkspace({ rawText, onRawTextChange, sourceLabel, readOnly, saveActiveCell, onOpenFile, onLoadExample }: JsonTableWorkspaceProps) {
  const [path, setPath] = useState<Part[] | null>(null);
  const [filter, setFilter] = useState('');
  const [sort, setSort] = useState<{ col: string | null; desc: boolean } | null>(null);
  const [page, setPage] = useState(0);
  const [edit, setEdit] = useState<{ path: Part[]; value: J; input: string; raw: string } | null>(null);
  const [savingCell, setSavingCell] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(rawText);
  const [history, setHistory] = useState<string[]>([]);
  const selfChange = useRef<string | null>(null);
  useEffect(() => {
    setPath(null); setFilter(''); setSort(null); setPage(0); setEdit(null);
    setSaved(rawText); setHistory([]); setError(''); setNotice('');
  }, [sourceLabel, readOnly]);
  useEffect(() => {
    if (selfChange.current === rawText) { selfChange.current = null; return; }
    setEdit(null); setSaved(rawText); setHistory([]); setError(''); setNotice('');
  }, [rawText]);

  const parsed = useMemo((): { root?: J; bad?: boolean; risky?: 'number' | 'duplicate' } => {
    if (!rawText.trim()) return {};
    try {
      const root = JSON.parse(rawText) as J;
      let risky: 'number' | 'duplicate' | undefined;
      // Refuse to rewrite inputs when parsing would drop or round original data.
      const scopes: Array<Set<string> | null> = [];
      const tokens = /"(?:[^"\\]|\\[\s\S])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\]]/g;
      for (const match of rawText.matchAll(tokens)) {
        const token = match[0];
        if (token === '{') scopes.push(new Set());
        else if (token === '[') scopes.push(null);
        else if (token === '}' || token === ']') scopes.pop();
        else if (token[0] !== '"') {
          try { safeNumber(token); } catch { risky = 'number'; break; }
        } else {
          const keys = scopes[scopes.length - 1];
          if (keys && match.index !== undefined) {
            let at = match.index + token.length;
            while (/\s/.test(rawText[at] ?? '')) at++;
            if (rawText[at] === ':') {
              const key = JSON.parse(token) as string;
              if (keys.has(key)) { risky = 'duplicate'; break; }
              keys.add(key);
            }
          }
        }
      }
      return { root, risky };
    } catch { return { bad: true }; }
  }, [rawText]);

  const root = parsed.root;
  const tables = useMemo(() => findJsonTables(root), [root]);
  const defaultTable = tables.find((t) => t.rowCount > 0) ?? tables[0];
  const wantedPath = path ?? defaultTable?.path ?? [];
  const current = root === undefined ? undefined : findJsonValue(root, wantedPath);
  const actualPath = current === undefined ? (defaultTable?.path ?? []) : wantedPath;
  const value = current === undefined ? (root === undefined ? undefined : findJsonValue(root, actualPath)) : current;
  const selectedTable = tables.find((t) => t.path.every((part, i) => actualPath[i] === part) && actualPath.length >= t.path.length);
  const tableName = selectedTable?.label ?? 'Innehåll';
  const subtreePath = actualPath.slice(selectedTable?.path.length ?? 0);
  const isTableRoot = selectedTable && subtreePath.length === 0;
  const fields = useMemo(() => {
    if (!Array.isArray(value) || !value.length || !value.every(record)) return null;
    const table = isTableRoot && selectedTable?.path.at(-1);
    const keys = new Set<string>(saveActiveCell && typeof table === 'string' ? adminEditableFields(table) : []);
    for (const row of value) for (const k of Object.keys(row)) keys.add(k);
    return keys.size ? Array.from(keys) : null;
  }, [value, isTableRoot, selectedTable, saveActiveCell]);

  const rows = useMemo(() => {
    if (value === undefined) return [];
    const entries: [Part, J][] = Array.isArray(value) ? value.map((v, i) => [i, v]) :
      record(value) ? Object.entries(value) : [];
    const list: Row[] = !nested(value) ? [{ index: 0, key: 'Värde', path: actualPath, value }] :
      entries.map(([k, v], i) => ({ index: i, key: Array.isArray(value) ? String(i + 1) : String(k), path: [...actualPath, k], value: v }));
    const needle = filter.trim().toLocaleLowerCase('sv');
    const result = needle ? list.filter(r => [r.key, kind(r.value), show(r.value),
      ...(record(r.value) ? Object.entries(r.value).flatMap(([k, v]) => [k, show(v)]) : [])]
      .some(x => x.toLocaleLowerCase('sv').includes(needle))) : list;
    if (sort) {
      const { col, desc } = sort;
      result.sort((a, b) => {
        const diff = col === null ? compare(a.key, b.key) : compare(
          fields && record(a.value) ? findJsonValue(a.value, [col]) : a.value,
          fields && record(b.value) ? findJsonValue(b.value, [col]) : b.value);
        return (desc ? -diff : diff) || (a.index - b.index);
      });
    }
    return result;
  }, [value, actualPath, fields, filter, sort]);

  const totalRows = Array.isArray(value) ? value.length : record(value) ? Object.keys(value).length : value === undefined ? 0 : 1;
  const maxPage = Math.max(0, Math.ceil(rows.length / PAGE) - 1);
  const visiblePage = Math.min(page, maxPage);
  const locked = readOnly || !!parsed.risky;
  const button = 'px-3 py-1.5 rounded-lg border font-medium text-sm disabled:opacity-50';
  const neutral = { borderColor: 'var(--ds-border, #dce5ef)', background: 'var(--ds-surface, #fff)' };
  const accent = { borderColor: 'transparent', background: 'var(--ds-accent, #365a7a)', color: 'var(--ds-accent-ink, #fff)' };
  function navigate(next: Part[]) { setPath(next); setFilter(''); setSort(null); setPage(0); setEdit(null); setError(''); }
  function change(text: string, from?: string) { selfChange.current = text; onRawTextChange(text, from); }
  function liveCell(target: Part[], v: J | undefined) {
    if (!saveActiveCell || !readOnly || parsed.risky || root === undefined ||
        (v != null && typeof v !== 'string')) return undefined;
    const offset = target[0] === 'data' ? 1 : 0;
    const [table, index, field] = target.slice(offset);
    if (target.length !== offset + 3 || typeof table !== 'string' || typeof index !== 'number' ||
        typeof field !== 'string' || !adminFieldLimit(table, field)) return undefined;
    const row = findJsonValue(root, target.slice(0, -1));
    return record(row) && typeof row.id === 'string' ? { table, id: row.id, field } : undefined;
  }
  async function confirmEdit() {
    if (!edit || root === undefined || edit.raw !== rawText || savingCell) return;
    const live = liveCell(edit.path, edit.value);
    if (locked && !live) return;
    try {
      if (live && saveActiveCell) {
        setSavingCell(true);
        const value = await saveActiveCell(live.table, live.id, live.field, typeof edit.value === 'string' ? edit.value : null, edit.input);
        const rowPath = edit.path.slice(0, -1);
        const row = findJsonValue(root, rowPath);
        if (!record(row)) throw new Error('Raden behöver läsas in igen.');
        change(JSON.stringify(replaceJsonValue(root, rowPath, { ...row, [live.field]: value }), null, 2), edit.raw);
        setNotice('Sparat i den aktiva databasen.');
      } else {
        const updated = parseJsonScalar(edit.input, edit.value);
        if (Object.is(updated, edit.value)) { setEdit(null); return; }
        const text = JSON.stringify(replaceJsonValue(root, edit.path, updated), null, 2);
        setHistory(stack => [...stack.slice(-19), rawText]); change(text);
        setNotice('Cellen ändrades i arbetskopian.');
      }
      setEdit(null); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Kontrollera värdet.'); }
    finally { setSavingCell(false); }
  }
  function undo() {
    if (locked || history.length === 0 || edit) return;
    change(history[history.length - 1]); setHistory(history.slice(0, -1)); setError(''); setNotice('Senaste ändringen ångrades.');
  }
  function save() {
    if (locked || root === undefined || edit) return;
    const file = (sourceLabel.replace(/\.json$/i, '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'json');
    const url = URL.createObjectURL(new Blob([rawText], { type: 'application/json;charset=utf-8' }));
    const a = document.createElement('a'); a.href = url; a.download = `${file}-kopia.json`;
    document.body.appendChild(a); a.click(); a.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSaved(rawText); setNotice('En ny JSON-kopia laddades ner. Originalet är orört.');
  }
  function cell(v: J | undefined, target: Part[], label = '') {
    const live = liveCell(target, v);
    if (live) return <button type="button" disabled={savingCell} className="block max-w-full truncate text-left underline decoration-dotted underline-offset-4"
      title={v == null ? 'Tomt fält' : show(v)} aria-label={`Redigera ${label || live.field}`} onClick={() => {
        setEdit({ path: target, value: v ?? null, input: v == null ? '' : String(v), raw: rawText }); setError(''); setNotice('');
      }}>{v == null || v === '' ? '–' : show(v)}</button>;
    if (v === undefined) return <span aria-label="Fält saknas">–</span>;
    if (nested(v)) return <button type="button" className="text-sm font-semibold underline underline-offset-2"
      style={{ color: 'var(--ds-accent)' }} onClick={() => navigate(target)} aria-label={`Öppna ${label || show(v)}`}>{show(v)} ›</button>;
    if (locked || v === null) return <span title={show(v)} className="block truncate">{show(v)}</span>;
    return <button type="button" className="block max-w-full truncate text-left underline decoration-dotted underline-offset-4"
      title={show(v)} aria-label={`Redigera ${label || 'värde'}: ${show(v)}`} onClick={() => {
        setEdit({ path: target, value: v, input: String(v), raw: rawText }); setError(''); setNotice('');
      }}>{show(v)}</button>;
  }
  const header = (label: string, col: string | null) => <th scope="col" className="sticky top-0 z-10 whitespace-nowrap px-3 py-2 text-left border-b" style={{ background: 'var(--ds-table-head-bg, #edf3f8)', borderColor: 'var(--ds-border)' }}
    aria-sort={sort?.col === col ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
    <button type="button" className="font-semibold" onClick={() => { setSort({ col, desc: sort?.col === col ? !sort.desc : false }); setPage(0); }}>
      {label}{sort?.col === col ? (sort.desc ? ' ↓' : ' ↑') : ''}
    </button></th>;
  return <section className="ds-card p-4 space-y-4 min-w-0" aria-label="JSON-tabell">
    <div className="space-y-2">
      <div className="flex items-center flex-wrap gap-2">
        <IconActionButton action="open" type="button" className={button} style={neutral} onClick={onOpenFile}>Öppna JSON-fil</IconActionButton>
        <button type="button" className={button} style={neutral} onClick={onLoadExample}>Prova med exempel</button>
        {root !== undefined && !locked && <>
          <button type="button" className={button} style={accent} onClick={save} disabled={!!edit}>Spara som ny JSON</button>
          <button type="button" className={button} style={neutral} onClick={undo} disabled={!history.length || !!edit}>Ångra</button>
        </>}
        {readOnly && <span className="text-sm font-semibold">{saveActiveCell ? 'Aktiv databas · Admin' : 'Skrivskyddad'}</span>}
        {!locked && rawText !== saved && <span className="text-sm font-semibold">Osparade ändringar</span>}
      </div>
      {parsed.risky && <p className="text-sm" role="status">{parsed.risky === 'duplicate' ? 'Filen innehåller dubbla nycklar i samma objekt.' : 'Filen innehåller ett tal som inte kan sparas säkert här.'} Visningen är skrivskyddad.</p>}
      {parsed.bad && <p className="text-sm" role="alert">Det här är inte giltig JSON. Öppna en annan fil eller rätta innehållet i råvyn.</p>}
    </div>
    {root !== undefined && <div className="grid items-start gap-4 md:grid-cols-[minmax(10rem,13rem)_minmax(0,1fr)]">
      <nav aria-label="Tabeller" className="rounded-lg border p-2 min-w-0" style={{ borderColor: 'var(--ds-border)' }}>
        <h2 className="px-2 py-1 text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>Tabeller</h2>
        <div className="grid gap-1">
          {tables.map(t => {
            const active = selectedTable === t;
            return <button key={pathKey(t.path)} type="button" aria-current={active ? 'true' : undefined}
              aria-label={t.label} title={t.path.join('.') || 'JSON-lista'} disabled={savingCell}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--ds-surface-2)]"
              style={active ? { background: 'var(--ds-accent-soft)', color: 'var(--ds-ink-strong)', fontWeight: 600 } : undefined}
              onClick={() => navigate(t.path)}>
              <Table2 aria-hidden="true" size={15} className="shrink-0" />
              <span className="flex-1 truncate">{t.label}</span>
              <span className="tabular-nums text-xs">{t.rowCount.toLocaleString('sv-SE')}</span>
            </button>;
          })}
          {record(root) && <button type="button" className="rounded-md px-2 py-1.5 text-left text-sm hover:bg-[var(--ds-surface-2)]"
            aria-current={actualPath.length === 0 ? 'true' : undefined} onClick={() => navigate([])}>
            {tables.length ? 'Hela JSON-filen' : 'Innehåll'}
          </button>}
        </div>
      </nav>
      <div className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-baseline gap-2">
            <h2 className="text-lg font-semibold">{tableName}</h2>
            <span className="text-xs tabular-nums" style={{ color: 'var(--ds-muted)' }}>
              {filter.trim() ? `${rows.length} av ${totalRows}` : totalRows} {totalRows === 1 ? 'rad' : 'rader'}
            </span>
          </div>
          <input type="search" aria-label="Filtrera rader" className="ds-input w-full sm:max-w-64 px-3 py-1.5 rounded-lg border text-sm" style={neutral}
            value={filter} onChange={(e) => { setFilter(e.target.value); setPage(0); }} placeholder="Filtrera rader…" />
        </div>
        {actualPath.length > 0 && !isTableRoot && <nav aria-label="Plats i JSON" className="flex flex-wrap gap-2 text-sm">
          <button type="button" className="underline" onClick={() => navigate(selectedTable?.path ?? [])}>{tableName}</button>
          {subtreePath.map((key, index) => <React.Fragment key={index}><span aria-hidden="true">/</span>
            <button type="button" className="underline break-all" onClick={() => navigate(actualPath.slice(0, (selectedTable?.path.length ?? 0) + index + 1))}>
              {typeof key === 'number' ? `Rad ${key + 1}` : key || '(tom nyckel)'}
            </button></React.Fragment>)}
        </nav>}
      {edit && (!locked || liveCell(edit.path, edit.value)) && <form className="ds-card p-3 flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); void confirmEdit(); }}>
        <label className="text-sm font-medium">{liveCell(edit.path, edit.value) ? 'Nytt värde' : `Nytt värde (${kind(edit.value)})`}
          {typeof edit.value === 'boolean' ? <select autoFocus className="ds-input block mt-1 px-2 py-1 rounded-lg border" style={neutral}
            value={edit.input} onChange={e => setEdit({ ...edit, input: e.target.value })}><option value="true">Sant</option><option value="false">Falskt</option></select> :
          <input autoFocus className="ds-input block mt-1 px-2 py-1 rounded-lg border" style={neutral}
            value={edit.input} onChange={e => setEdit({ ...edit, input: e.target.value })} />}
        </label>
        <button type="submit" className={button} style={accent} disabled={savingCell}>{savingCell ? 'Sparar…' : liveCell(edit.path, edit.value) ? 'Spara i databasen' : 'Spara cell'}</button>
        <button type="button" className={button} style={neutral} disabled={savingCell} onClick={() => { setEdit(null); setError(''); }}>Avbryt</button>
        {error && <span className="text-sm" role="alert">{error}</span>}
      </form>}
      <div className="ds-table-wrap overflow-auto max-w-full max-h-[60vh]">
        <table aria-label={tableName} className="w-full border-separate border-spacing-0 text-sm">
          <thead style={{ background: 'var(--ds-accent-soft, #e7eff7)' }}><tr>
            {header(fields || Array.isArray(value) ? 'Rad' : 'Nyckel', null)}
            {fields ? fields.map(c => <React.Fragment key={c}>{header(c || '(tom nyckel)', c)}</React.Fragment>) :
              <>{header('Värde', '')}<th scope="col" className="sticky top-0 z-10 px-3 py-2 text-left" style={{ background: 'var(--ds-table-head-bg, #edf3f8)' }}>Typ</th></>}
          </tr></thead>
          <tbody>{rows.slice(visiblePage * PAGE, (visiblePage + 1) * PAGE).map((r, i) =>
            <tr key={r.index} style={{ background: i % 2 ? 'var(--ds-surface-2)' : 'var(--ds-surface)' }}>
              <th scope="row" className="px-3 py-1.5 text-left font-medium border-b" style={{ borderColor: 'var(--ds-border)' }}>
                {fields ? cell(r.value, r.path, `rad ${r.key}`) : r.key || '(tom nyckel)'}
              </th>
              {fields && record(r.value) ? fields.map(c => <td key={c} className="px-3 py-1.5 border-b min-w-32 max-w-72" style={{ borderColor: 'var(--ds-border)' }}>
                {cell(findJsonValue(r.value, [c]), [...r.path, c], `${c}, rad ${r.key}`)}
              </td>) : <><td className="px-3 py-1.5 border-b max-w-72" style={{ borderColor: 'var(--ds-border)' }}>{cell(r.value, r.path, r.key)}</td>
                <td className="px-3 py-1.5 border-b" style={{ borderColor: 'var(--ds-border)' }}>{kind(r.value)}</td></>}
            </tr>)}
          </tbody>
        </table>
      </div>
      {!rows.length && <p className="text-sm">{filter ? 'Inga träffar.' : 'Tabellen är tom.'}</p>}
      {rows.length > PAGE && <div className="flex items-center flex-wrap gap-2">
        <button type="button" className={button} style={neutral} disabled={visiblePage === 0} onClick={() => setPage(visiblePage - 1)}>Föregående</button>
        <span className="text-sm">Sida {visiblePage + 1} av {maxPage + 1} · {rows.length} rader</span>
        <button type="button" className={button} style={neutral} disabled={visiblePage === maxPage} onClick={() => setPage(visiblePage + 1)}>Nästa</button>
      </div>}
      </div>
    </div>}
    {notice && <p className="text-sm" role="status">{notice}</p>}
  </section>;
}
