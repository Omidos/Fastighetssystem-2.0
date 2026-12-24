import { IconActionButton } from './IconActionButton';
import React, { useState } from 'react';
import type { Project } from '../types/index.ts';

export interface ProjectSelection {
  ids: string[];
  setIds: React.Dispatch<React.SetStateAction<string[]>>;
}

export function ProjectPicker({ projects, selection: { ids, setIds }, portfolio = false }: {
  projects: Project[];
  selection: ProjectSelection;
  portfolio?: boolean;
}) {
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const options = projects.filter(p => !q || [p.name, p.projectNumber, p.projectLeader].some(v => v?.toLowerCase().includes(q)));
  const selected = new Set(ids);
  const count = portfolio ? ids.length : projects.filter(p => selected.has(p.id)).length;
  return (
    <details className="text-xs min-w-0">
      <summary className="cursor-pointer rounded-lg border px-2.5 py-1.5 font-medium" style={{borderColor:'var(--ds-border)', color:'var(--ds-ink-strong)'}}>
        Välj projekt{count ? ' (' + count + ')' : ''}
      </summary>
      <div className="mt-2 space-y-2">
        <input type="search" aria-label="Sök i projekturvalet" placeholder="Namn, nummer eller projektledare"
          className="ds-input w-full text-xs" value={query} onChange={e => setQuery(e.target.value)} />
        <div className="flex items-center flex-wrap gap-3">
          {!portfolio && <button type="button" className="ds-btn-secondary text-xs" onClick={() => setIds(projects.map(p => p.id))}>Visa alla</button>}
          <IconActionButton action="clear" type="button" className="ds-btn-secondary text-xs" onClick={() => setIds([])}>Rensa val</IconActionButton>
          {portfolio && count === 0 && <span>Tomt urval visar hela listan med övriga filter.</span>}
        </div>
        <div className="max-h-56 overflow-y-auto">
          {options.map(p => (
            <label key={p.id} className="flex items-center gap-2 py-2 cursor-pointer">
              <input type="checkbox" checked={selected.has(p.id)} onChange={() => setIds(prev =>
                prev.includes(p.id) ? prev.filter(id => id !== p.id) : [...prev, p.id])} />
              <span className="break-words min-w-0">{p.projectNumber} · {p.name}</span>
            </label>
          ))}
          {!options.length && <span>Inga projekt matchar sökningen.</span>}
        </div>
      </div>
    </details>
  );
}
