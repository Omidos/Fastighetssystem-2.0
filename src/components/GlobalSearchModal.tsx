import { IconActionButton } from './IconActionButton';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AppUser,
  BoundaryRule,
  ModuleConfig,
  PlannedAction,
  Project,
  ProjectTask,
  Property,
  Occupancy,
  PropertyDoc,
  Supplier,
  WorkOrder,
} from '../types/index.ts';
import { canAccess } from '../utils/permissions.ts';
import { DeepNavTarget } from './Navbar.tsx';
import {
  Building2,
  Calendar,
  CheckSquare,
  FolderKanban,
  Search,
  Scale,
  Truck,
  ClipboardList,
  X,
} from 'lucide-react';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeUser?: AppUser;
  moduleConfig?: ModuleConfig;
  projects: Project[];
  properties: Property[];
  occupancies?: Occupancy[];
  propDocs?: PropertyDoc[];
  boundaries?: BoundaryRule[];
  onSelectBoundary?: (rule: BoundaryRule) => void;
  workorders: WorkOrder[];
  tasks: ProjectTask[];
  suppliers: Supplier[];
  plannedActions: PlannedAction[];
  onSelectProject: (id: string) => void;
  onSelectWorkOrder: (id: string) => void;
  onSelectProperty: (id: string) => void;
  onNavigate: (view: DeepNavTarget) => void;
}

interface SearchHit {
  id: string;
  group: string;
  title: string;
  subtitle: string;
  score: number;
  icon: React.ReactNode;
  onSelect: () => void;
}

// Exakta nummer före ordträffar; skrivfel tillåts endast för vanliga ord.
const foldSearch = (value: string | null | undefined) => (value || '')
  .normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const wordDistance = (a: string, b: string) => {
  const rows = [Array.from({ length: b.length + 1 }, (_, j) => j)];
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, rows[i - 1][j] + 1, rows[i - 1][j - 1] + Number(a[i - 1] !== b[j - 1]));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], rows[i - 2][j - 2] + 1);
      }
    }
    rows.push(row);
  }
  return rows[a.length][b.length];
};

const searchScore = (q: string, fields: Array<string | null | undefined>, identifiers: Array<string | null | undefined> = [], body?: string) => {
  if (!q) return 1;
  const ids = identifiers.map(foldSearch).filter(Boolean);
  const values = fields.map(foldSearch).filter(Boolean);
  if (ids.includes(q)) return 400;
  if (values[0] === q) return 300;
  if (values.includes(q)) return 260;
  if (!/^\d+$/.test(q) && values[0]?.startsWith(q)) return 230;
  const tokens = q.split(' ');
  const words = [...new Set([...ids, ...values].flatMap((value) => value.split(' ')))];
  let score = 0;
  let fuzzy = false;
  for (const token of tokens) {
    if (words.includes(token)) { score += 12; continue; }
    if (!/^\d+$/.test(token) && words.some((word) => word.startsWith(token))) { score += 8; continue; }
    if (!/\d/.test(token) && token.length >= 3 && words.some((word) => !/\d/.test(word) && word.includes(token))) { score += 6; continue; }
    const edits = token.length >= 9 ? 2 : 1;
    if (token.length >= 4 && token.length <= 48 && !/\d/.test(token) && words.some((word) =>
      !/\d/.test(word) && Math.abs(word.length - token.length) <= edits && wordDistance(token, word) <= edits
    )) { fuzzy = true; score += 2; continue; }
    return body && foldSearch(body).includes(q) ? 70 : 0;
  }
  return (fuzzy ? 20 : 100) + score / tokens.length;
};

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  activeUser,
  moduleConfig,
  projects,
  properties,
  occupancies = [],
  propDocs = [],
  boundaries = [],
  onSelectBoundary,
  workorders,
  tasks,
  suppliers,
  plannedActions,
  onSelectProject,
  onSelectWorkOrder,
  onSelectProperty,
  onNavigate,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setSelectedIdx(0);
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onEsc);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onEsc);
    };
  }, [isOpen]);

  const propById = useMemo(() => new Map(isOpen ? properties.map(p => [p.id, p] as const) : []), [isOpen, properties]);
  const projectIds = useMemo(() => new Set(isOpen ? projects.map(p => p.id) : []), [isOpen, projects]);
  const hits = useMemo<SearchHit[]>(() => {
    if (!isOpen) return [];
    const q = foldSearch(query.slice(0, 120));
    const result: SearchHit[] = [];
    const mods = moduleConfig?.modules || {};
    const woOn = mods.workorders !== false && canAccess(activeUser, 'workorders', 'read');
    const prjOn = mods.projects !== false && canAccess(activeUser, 'projects', 'read');
    const propOn = canAccess(activeUser, 'properties', 'read');
    const ecoOn = mods.economy !== false && canAccess(activeUser, 'economy', 'read');
    const annOn = mods.annual !== false && canAccess(activeUser, 'annual', 'read');

    const joinMeta = (...parts: Array<string | number | undefined | null>) =>
      parts
        .map((part) => (part === undefined || part === null ? '' : String(part).trim()))
        .filter(Boolean)
        .join(' · ');

    const ranked = <T,>(items: T[], scoreItem: (row: T) => number, limit: number) => items
      .map((item) => ({ item, score: scoreItem(item) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);

    if (woOn) {
      ranked(workorders, (w) => searchScore(q, [w.title, w.faultCategory, w.assignedTo, w.room], [w.caseNo]), 5)
        .forEach(({ item: w, score }) =>
          result.push({
            score,
            id: `wo-${w.id}`,
            group: 'Ärenden',
            title: joinMeta(w.caseNo, w.title) || 'Ärende',
            subtitle: joinMeta(w.status, w.faultCategory, w.assignedTo),
            icon: <ClipboardList className="w-4 h-4 text-amber-600" />,
            onSelect: () => {
              onSelectWorkOrder(w.id);
              onClose();
            },
          })
        );
    }

    if (prjOn) {
      ranked(projects, (p) => searchScore(q, [p.name, p.projectLeader, p.projectType], [p.projectNumber]), 5)
        .forEach(({ item: p, score }) =>
          result.push({
            score,
            id: `prj-${p.id}`,
            group: 'Projekt',
            title: joinMeta(p.projectNumber, p.name) || 'Projekt',
            subtitle: joinMeta(p.status, p.projectLeader),
            icon: <FolderKanban className="w-4 h-4 text-teal-600" />,
            onSelect: () => {
              onSelectProject(p.id);
              onClose();
            },
          })
        );
    }

    if (propOn) {
      if (q && onSelectBoundary) {
        ranked(boundaries.filter(rule => rule.propertyId === 'global-sef'),
          rule => searchScore(q, [rule.area, rule.section, rule.responsible, rule.takeoverSchedule, 'SEF ansvarsfördelning gränsdragning internhyra'], [], rule.note), 8)
          .forEach(({item: rule, score}) => result.push({
            score,
            id: `boundary-${rule.id}`,
            group: 'Gränsdragning',
            title: rule.area,
            subtitle: joinMeta('SEF-standard', rule.responsible, rule.sourcePage ? `s. ${rule.sourcePage}` : ''),
            icon: <Scale className="w-4 h-4 text-slate-600"/>,
            onSelect: () => { onSelectBoundary(rule); onClose(); },
          }));
      }
      ranked(properties.filter(p=>!p.archived), (p) => searchScore(q, [p.name, p.address, p.landlord, p.propertyCode, p.propertyDesignation], [p.objectNo, p.propertyCode, p.propertyDesignation]), 5)
        .forEach(({ item: p, score }) =>
          result.push({
            score,
            id: `prop-${p.id}`,
            group: 'Fastigheter',
            title: joinMeta(p.objectNo, p.name) || 'Lokal',
            subtitle: joinMeta(p.address, p.landlord || p.municipality),
            icon: <Building2 className="w-4 h-4 text-emerald-600" />,
            onSelect: () => {
              onSelectProperty(p.id);
              onClose();
            },
          })
        );
      ranked(occupancies.filter(o=>!o.archived && propById.has(o.propertyId) && !propById.get(o.propertyId)?.archived), o=>searchScore(q,[o.name,o.typeText,o.businessBranch,o.facilityType,o.unit,propById.get(o.propertyId)?.name,propById.get(o.propertyId)?.address],[o.kstl,propById.get(o.propertyId)?.objectNo]),8)
        .forEach(({item:o,score})=>result.push({score,id:'occ-'+o.id,group:'Verksamheter',title:o.name,subtitle:joinMeta(propById.get(o.propertyId)?.name,propById.get(o.propertyId)?.address,o.kstl),icon:<Building2 className="w-4 h-4 text-blue-600"/>,onSelect:()=>{onSelectProperty(o.propertyId);onClose();}}));
      ranked(propDocs.filter((d) => !d.archived && propById.has(d.propertyId)), (d) => searchScore(q, [d.title, d.kind, propById.get(d.propertyId)?.name], [], [d.note, d.extractedText].filter(Boolean).join(" ")), 5)
        .forEach(({ item: d, score }) => {
          const prop = propById.get(d.propertyId);
          result.push({
            score,
            id: `doc-${d.id}`,
            group: 'Dokument & Avtal',
            title: d.title || 'Dokument',
            subtitle: joinMeta(d.kind, prop?.name || prop?.address),
            icon: <Building2 className="w-4 h-4 text-teal-600" />,
            onSelect: () => {
              onSelectProperty(d.propertyId);
              onClose();
            },
          });
        });
    }

    if (q) {
      if (prjOn) {
        ranked(tasks.filter((t) => projectIds.has(t.projectId)), (t) => searchScore(q, [t.title, t.assignedTo]), 3)
        .forEach(({ item: t, score }) =>
            result.push({
              score,
              id: `task-${t.id}`,
              group: 'Projektuppgifter',
              title: t.title || 'Uppgift',
              subtitle: joinMeta(t.status, t.assignedTo),
              icon: <CheckSquare className="w-4 h-4 text-sky-600" />,
              onSelect: () => {
                onSelectProject(t.projectId);
                onClose();
              },
            })
          );
      }

      if (ecoOn) {
        ranked(suppliers, (s) => searchScore(q, [s.company, s.scope, s.contactName]), 3)
        .forEach(({ item: s, score }) =>
            result.push({
              score,
              id: `sup-${s.id}`,
              group: 'Leverantörer',
              title: s.company || 'Leverantör',
              subtitle: joinMeta(s.scope, s.contactName),
              icon: <Truck className="w-4 h-4 text-slate-600" />,
              onSelect: () => {
                onNavigate('economy');
                onClose();
              },
            })
          );
      }

      if (annOn) {
        ranked(plannedActions, (a) => searchScore(q, [a.title, a.category]), 3)
        .forEach(({ item: a, score }) =>
            result.push({
              score,
              id: `pa-${a.id}`,
              group: 'Årshjul',
              title: a.title || 'Åtgärd',
              subtitle: joinMeta(a.month ? `Månad ${a.month}` : '', a.category),
              icon: <Calendar className="w-4 h-4 text-indigo-600" />,
              onSelect: () => {
                onNavigate('annual');
                onClose();
              },
            })
          );
      }
    }

    return result.sort((a, b) => b.score - a.score);
  }, [
    isOpen,
    propById,
    projectIds,
    query,
    activeUser,
    moduleConfig,
    workorders,
    projects,
    properties,
    occupancies,
    propDocs,
    boundaries,
    onSelectBoundary,
    tasks,
    suppliers,
    plannedActions,
    onSelectWorkOrder,
    onSelectProject,
    onSelectProperty,
    onNavigate,
    onClose,
  ]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, Math.min(hits.length - 1, i + 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && hits[selectedIdx]) {
      e.preventDefault();
      hits[selectedIdx].onSelect();
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="ds-modal-backdrop !items-start pt-16 sm:pt-20"
      role="dialog"
      aria-modal="true"
      aria-label="Universell sökning"
      onClick={onClose}
    >
      <div
        className="ds-modal-panel max-w-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div
          className="flex items-center gap-3 px-4 py-3 border-b shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <Search className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-muted)' }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Sök överallt"
            placeholder="Namn, adress eller nummer"
            className="flex-1 text-sm focus:outline-none border-0"
            style={{ backgroundColor: 'transparent', color: 'var(--ds-ink-strong)' }}
          />
          <IconActionButton action="close"
            type="button"
            onClick={onClose}
            className="ds-icon-btn ds-btn-secondary shrink-0 cursor-pointer"
            title="Stäng sök" aria-label="Stäng sök"
            data-tooltip="Stäng"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>

        <div className="max-h-96 overflow-y-auto">
          {hits.length === 0 ? (
            <div className="p-8 text-center text-sm" style={{ color: 'var(--ds-muted)' }}>
              {query.trim() ? `Inga träffar för ”${query}”` : 'Sök på till exempel namn, adress eller objektnummer.'}
            </div>
          ) : (
            hits.map((hit, idx) => (
              <button
                key={hit.id}
                type="button"
                onClick={hit.onSelect}
                onMouseEnter={() => setSelectedIdx(idx)}
                className={`w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left transition-colors border-b last:border-b-0 cursor-pointer ${
                  idx === selectedIdx
                    ? 'bg-[var(--ds-accent-soft)]'
                    : 'hover:bg-[var(--ds-surface-2)]'
                }`}
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="shrink-0">{hit.icon}</div>
                  <div className="min-w-0">
                    <p
                      className="text-sm font-medium truncate"
                      style={{ color: 'var(--ds-ink-strong)' }}
                    >
                      {hit.title}
                    </p>
                    {hit.subtitle && (
                      <p className="text-xs truncate" style={{ color: 'var(--ds-muted)' }}>
                        {hit.subtitle}
                      </p>
                    )}
                  </div>
                </div>
                <span
                  className="text-xs whitespace-nowrap shrink-0"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  {hit.group}
                </span>
              </button>
            ))
          )}
        </div>

        <div
          className="px-4 py-2 border-t flex items-center justify-between text-xs shrink-0"
          style={{
            backgroundColor: 'var(--ds-surface-2)',
            borderColor: 'var(--ds-border-soft)',
            color: 'var(--ds-muted)',
          }}
        >
          <span>Piltangenter för att välja · Enter för att öppna</span>
          <span className="font-mono">Esc</span>
        </div>
      </div>
    </div>,
    document.body
  );
};
