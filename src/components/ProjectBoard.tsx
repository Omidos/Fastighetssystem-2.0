import React, { useState } from 'react';
import { Building2, CalendarDays, CheckCircle2, CircleDashed, CircleDot, ClipboardCheck,
  FileText, FolderKanban, Hammer, KeyRound, Lock, PencilRuler, ShieldCheck, Wrench, Zap } from 'lucide-react';
import type { Project, ProjectStatus, Property } from '../types/index.ts';
import { getRecordLockState } from '../utils/omniIndexedDb.ts';
import { formatDate } from '../utils/formatters.ts';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';
import './ProjectBoard.css';

const phases = {
  Planering: [CircleDashed, 'var(--ds-muted)'],
  Projektering: [PencilRuler, '#8671c8'],
  Upphandling: [FileText, '#c68019'],
  Genomförande: [CircleDot, 'var(--ds-accent)'],
  Slutbesiktning: [ClipboardCheck, '#3983c3'],
  Avslutat: [CheckCircle2, '#37966d'],
} as const;
const icons = { Projekt: FolderKanban, Byggnad: Building2, Passage: KeyRound, Underhåll: Wrench,
  Säkerhet: ShieldCheck, El: Zap, Bygge: Hammer, Ritning: PencilRuler };
const emoji = ['🏠','🔑','🔔','🚪','🛠️','🌱','💡','📦'];
const dragType = 'application/x-fastighet-project';

interface Props {
  projects: Project[];
  properties: Map<string, Property>;
  statuses: ProjectStatus[];
  filter: string;
  onOpen: (id: string) => void;
  onMove?: (project: Project, status: ProjectStatus) => Promise<void>;
}

export function ProjectBoard({ projects, properties, statuses, filter, onOpen, onMove }: Props) {
  const { profile, updateProfilePrefs } = useUserPrefs();
  const boardRef = React.useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState('');
  const [drag, setDrag] = useState('');
  const [over, setOver] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const lanes = statuses.filter(s => filter === 'active' ? s !== 'Avslutat'
    : filter === 'archived' || filter === 'all' || filter === s);
  const canMove = (p: Project) => !!onMove && !busy && !p.archived &&
    p.status !== 'Avslutat' && !getRecordLockState(p).locked;
  const clearDrag = () => { setDrag(''); setOver(''); };
  const move = async (p: Project, next: ProjectStatus) => {
    clearDrag();
    if (!onMove || !canMove(p) || next === p.status || next === 'Avslutat' || !statuses.includes(next)) return;
    setBusy(p.id);
    setError('');
    setNotice('Sparar projektfas…');
    try {
      await onMove(p, next);
      setNotice(p.projectNumber + ' flyttades till ' + next + '.');
      requestAnimationFrame(() => {
        const card = Array.from(boardRef.current?.querySelectorAll<HTMLElement>('[data-project-id]') || [])
          .find(el => el.dataset.projectId === p.id);
        card?.scrollIntoView({block:'nearest', inline:'nearest'});
      });
    } catch (e) {
      setNotice('');
      setError(e instanceof Error ? e.message : 'Kunde inte spara projektfasen.');
    } finally { setBusy(''); }
  };

  return <section aria-label="Projekttavla" className="min-w-0">
    <div className="mb-2 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--ds-muted)' }}>
      <strong style={{ color: 'var(--ds-ink-strong)' }}>{projects.length} projekt</strong>
      <span role="status">{notice || (onMove && projects.some(canMove)
        ? <><span className="hidden md:inline">Dra kort eller välj fas på kortet. Öppna projektet för att avsluta.</span><span className="md:hidden">Svep mellan faser. Byt fas på kortet.</span></>
        : 'Öppna ett kort för att se projektet.')}</span>
    </div>
    {error && <p role="alert" className="mb-2 text-sm text-red-600">{error}</p>}
    <div className="pr-board" ref={boardRef} onDragEnd={clearDrag}>
      {lanes.map(status => {
        const [Symbol, color] = phases[status];
        const items = projects.filter(p => p.status === status);
        const accepts = drag && status !== 'Avslutat' && projects.some(p => p.id === drag && p.status !== status && canMove(p));
        return <section key={status} aria-label={status} className="pr-lane" data-over={over === status}
          onDragOver={e => {
            if (!accepts) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setOver(status);
          }}
          onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(''); }}
          onDrop={e => {
            e.preventDefault();
            const p = projects.find(item => item.id === drag && item.id === e.dataTransfer.getData(dragType));
            clearDrag();
            if (accepts && p) void move(p, status);
          }}>
          <h3 className="flex items-center gap-2 px-1 py-2 text-sm font-semibold">
            <Symbol size={16} color={color} aria-hidden />{status}
            <span className="ml-auto rounded-full px-2 text-xs tabular-nums" style={{ background: 'var(--ds-surface)' }}>{items.length}</span>
          </h3>
          {!items.length && <div className="pr-empty">{accepts ? 'Släpp här' : 'Inga projekt'}</div>}
          {items.map(p => {
            const iconKey = 'pb:' + p.id;
            const choice = profile?.viewModes?.[iconKey] || 'Projekt';
            const Icon = icons[choice as keyof typeof icons] || FolderKanban;
            const selectIcon = (value: string) => {
              updateProfilePrefs({viewModes: { [iconKey]: value }});
              setPicker('');
            };
            const locked = getRecordLockState(p).locked;
            const editable = canMove(p);
            return <article key={p.id} data-project-id={p.id} className="pr-project ds-card" draggable={editable}
              data-moving={drag === p.id} aria-busy={busy === p.id}
              onDragStart={e => {
                if (!editable) { e.preventDefault(); return; }
                e.dataTransfer.setData(dragType, p.id);
                e.dataTransfer.effectAllowed = 'move';
                setDrag(p.id); setPicker('');
              }}>
              <div className="flex items-center gap-1 text-xs">
                <button type="button" className="pr-icon" title="Välj personlig ikon" aria-label={'Välj ikon för ' + p.name}
                  aria-expanded={picker === p.id} onClick={() => setPicker(picker === p.id ? '' : p.id)}>
                  {emoji.includes(choice) ? choice : <Icon size={16}/>}
                </button>
                <span className="truncate">{p.projectNumber}</span>
                {locked && <Lock size={13} aria-label="Låst"/>}
                {p.archived && <span>Arkiverat</span>}
              </div>
              {picker === p.id && <div className="grid grid-cols-4 gap-1 py-2" role="group" aria-label="Personlig projektikon"
                onKeyDown={e => { if (e.key === 'Escape') setPicker(''); }}>
                {Object.entries(icons).map(([name, Glyph]) => <button key={name} type="button" className="pr-icon"
                  aria-label={name} aria-pressed={choice === name} title={name} onClick={() => selectIcon(name)}><Glyph size={16}/></button>)}
                {emoji.map(value => <button key={value} type="button" className="pr-icon" aria-pressed={value === choice}
                  onClick={() => selectIcon(value)}>{value}</button>)}
              </div>}
              <button type="button" onClick={() => onOpen(p.id)} className="pr-open" title="Öppna projekt">
                <strong className="text-sm leading-snug">{p.name}</strong>
                <span>{properties.get(p.propertyId)?.name || 'Ingen angiven fastighet'}</span>
                <span className="flex items-center justify-between gap-1">
                  <span className="truncate">{p.projectLeader}</span>
                  <span className="font-semibold tabular-nums">{p.progressPercent}%</span>
                </span>
                <span className="pr-track"><span style={{width: Math.min(100, Math.max(0, p.progressPercent))+'%', background:color}}/></span>
                {p.endDate && <span className="flex items-center gap-1"><CalendarDays size={13}/>{formatDate(p.endDate)}</span>}
              </button>
              {onMove && !p.archived && p.status !== 'Avslutat' &&
                <select className="pr-phase" aria-label={'Byt fas för ' + p.name} disabled={!editable} value={p.status}
                  onChange={e => void move(p, e.target.value as ProjectStatus)}>
                  {statuses.filter(s => s !== 'Avslutat').map(s => <option key={s}>{s}</option>)}
                </select>}
            </article>;
          })}
        </section>;
      })}
    </div>
  </section>;
}
