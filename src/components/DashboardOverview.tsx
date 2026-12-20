import type { LinkedReminderRef } from '../utils/reminderTodoSync.ts';
import React, { useMemo, useRef, useState } from 'react';
import {
  AnnualBudget,
  AppUser,
  Installation,
  ModuleConfig,
  NewsItem,
  PlannedAction,
  Project,
  ProjectMeeting,
  Property,
  PurchaseItem,
  TodoItem,
  WorkOrder,
  UserDashPrefs,
} from '../types/index.ts';
import { formatDate, SYSTEM_TODAY } from '../utils/formatters.ts';
import { DeepNavTarget } from './Navbar.tsx';
import { NewsFeedCard } from './NewsFeedCard.tsx';
import { OutlookTodoPanel } from './OutlookTodoPanel.tsx';
import { ClipboardList, Database, EyeOff, FolderKanban, GripVertical, Pencil, Sparkles } from 'lucide-react';
import { canAccess } from '../utils/permissions.ts';
import { dropOverview, moveOverview, normalizeOverview, OVERVIEW_LABELS, OVERVIEW_SIZES, overviewCards } from '../utils/overviewLayout.ts';
import type { OverviewCard, OverviewColumn, OverviewDropTarget } from '../utils/overviewLayout.ts';

interface DashboardOverviewProps {
  activeUser: AppUser;
  onSaveOverview: (prefs: UserDashPrefs) => Promise<void>;
  users: AppUser[];
  moduleConfig: ModuleConfig;
  projects: Project[];
  properties: Property[];
  meetings: ProjectMeeting[];
  workorders: WorkOrder[];
  installations: Installation[];
  purchases: PurchaseItem[];
  budget: AnnualBudget;
  plannedActions: PlannedAction[];
  todos: TodoItem[];
  news?: NewsItem[];
  onNavigate: (view: DeepNavTarget) => void;
  onSelectProject: (projectId: string) => void;
  onOpenWorkOrder: (woId: string) => void;
  onNewWorkOrder: () => void;
  onQuickAssignWorkOrder: (woId: string, assignedTo: string) => Promise<void>;
  onToggleTodo: (id: string, done: boolean) => Promise<void>;
  onCreateTodo: (
    data: string | (Partial<TodoItem> & { text: string; ownerUserId?: string })
  ) => Promise<void>;
  onUpdateTodo?: (id: string, updates: Partial<TodoItem>) => Promise<void>;
  onDeleteTodo?: (id: string) => Promise<void>;
  onOpenReminderSource?: (ref:LinkedReminderRef)=>void;
  onCreateNews?: (data: Partial<NewsItem>) => Promise<void>;
  onUpdateNews?: (id: string, updates: Partial<NewsItem>) => Promise<void>;
  onDeleteNews?: (id: string) => Promise<void>;
  fastighetshjalpenNode?: React.ReactNode;
  ramImportNode?: React.ReactNode;
}

function greetingText(): string {
  const h = new Date().getHours();
  if (h < 10) return 'God morgon';
  if (h < 18) return 'Hej';
  return 'God kväll';
}

function formatTodaySwedish(): string {
  try {
    const raw = new Intl.DateTimeFormat('sv-SE', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    }).format(new Date());
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  } catch {
    return formatDate(SYSTEM_TODAY);
  }
}

function isUserMatch(candidate: string | undefined, user: AppUser): boolean {
  if (!candidate) return false;
  const c = candidate.trim().toLowerCase();
  const full = (user.name || '').trim().toLowerCase();
  const first = full.split(/\s+/)[0] || '';
  const uname = (user.username || '').trim().toLowerCase();
  return c === full || (first.length > 2 && c.includes(first)) || (uname.length > 1 && c === uname);
}

export const DashboardOverview: React.FC<DashboardOverviewProps> = ({
  activeUser,
  onSaveOverview,
  projects,
  properties,
  workorders,
  todos,
  news = [],
  onSelectProject,
  onOpenWorkOrder,
  onNavigate,
  onToggleTodo,
  onCreateTodo,
  onUpdateTodo,
  onDeleteTodo,
  onOpenReminderSource,
  onCreateNews,
  onUpdateNews,
  onDeleteNews,
  fastighetshjalpenNode,
  ramImportNode,
}) => {
  const [woScope, setWoScope] = useState<'mine' | 'all'>('mine');
  const [projScope, setProjScope] = useState<'mine' | 'all'>('mine');

  const propById = useMemo(() => {
    const map = new Map<string, Property>();
    for (const p of properties) map.set(p.id, p);
    return map;
  }, [properties]);

  const openWorkorders = useMemo(
    () =>
      workorders
        .filter((w) => w.status !== 'Klart' && w.status !== 'Stängd')
        .sort((a, b) => {
          if (a.priority !== b.priority) return a.priority - b.priority;
          return (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
        }),
    [workorders]
  );

  const myWorkorders = useMemo(
    () => openWorkorders.filter((w) => isUserMatch(w.assignedTo, activeUser)),
    [openWorkorders, activeUser]
  );

  const visibleWorkorders = useMemo(() => {
    const list = woScope === 'mine' ? myWorkorders : openWorkorders;
    return list.slice(0, 8);
  }, [woScope, myWorkorders, openWorkorders]);

  const activeProjects = useMemo(
    () =>
      projects
        .filter((p) => p.status !== 'Avslutat')
        .sort((a, b) => (a.endDate || '9999-12-31').localeCompare(b.endDate || '9999-12-31')),
    [projects]
  );

  const myProjects = useMemo(
    () =>
      activeProjects.filter(
        (p) =>
          isUserMatch(p.projectLeader, activeUser) ||
          (activeUser.email &&
            p.projectLeaderEmail &&
            p.projectLeaderEmail.toLowerCase() === activeUser.email.toLowerCase())
      ),
    [activeProjects, activeUser]
  );

  const visibleProjects = useMemo(() => {
    const list = projScope === 'mine' ? myProjects : activeProjects;
    return list.slice(0, 8);
  }, [projScope, myProjects, activeProjects]);

  const firstName = (activeUser.name || 'Användare').split(/\s+/)[0];
  const todayIso = new Date().toISOString().slice(0, 10);

  const handleCreateTodoUnified = async (
    data: Partial<TodoItem> & { text: string; ownerUserId?: string }
  ) => {
    await onCreateTodo(data);
  };

  const handleUpdateTodoUnified = async (id: string, updates: Partial<TodoItem>) => {
    if (onUpdateTodo) {
      await onUpdateTodo(id, updates);
    } else if (updates.done !== undefined) {
      await onToggleTodo(id, updates.done);
    }
  };

  const handleDeleteTodoUnified = async (id: string) => {
    if (onDeleteTodo) await onDeleteTodo(id);
  };

  const savedLayout = normalizeOverview(activeUser.profile?.dashPrefs);
  const [draft, setDraft] = useState<ReturnType<typeof normalizeOverview> | null>(null);
  const [savingLayout, setSavingLayout] = useState(false);
  const [layoutError, setLayoutError] = useState('');
  const [layoutStatus, setLayoutStatus] = useState('');
  const dragHandles = useRef<Partial<Record<OverviewCard, HTMLButtonElement | null>>>({});
  const draggingCard = useRef<OverviewCard | null>(null);
  const [dropTarget, setDropTarget] = useState<OverviewDropTarget | null>(null);
  const currentLayout = draft ?? savedLayout;
  const permitted = (card: OverviewCard) =>
    (card !== 'workorders' || canAccess(activeUser, 'workorders', 'read')) &&
    (card !== 'projects' || canAccess(activeUser, 'projects', 'read')) &&
    (card !== 'fastighetshjalpen' || Boolean(fastighetshjalpenNode)) &&
    (card !== 'ramImport' || Boolean(ramImportNode));
  const sides: OverviewColumn[] = ['left', 'right'];

  function finishDrag() {
    draggingCard.current = null;
    setDropTarget(null);
  }

  function allowDrop(event: React.DragEvent, target: OverviewDropTarget) {
    if (!draft || savingLayout || !draggingCard.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    setDropTarget(target);
  }

  function dropCard(event: React.DragEvent, target: OverviewDropTarget) {
    const card = draggingCard.current;
    if (!draft || savingLayout || !card) return;
    event.preventDefault();
    event.stopPropagation();
    setDraft((old) => old && dropOverview(old, card, target));
    finishDrag();
  }

  function cardDropTarget(event: React.DragEvent, column: OverviewColumn, anchor: OverviewCard): OverviewDropTarget {
    const rect = event.currentTarget.getBoundingClientRect();
    return { column, anchor, after: event.clientY > rect.top + rect.height / 2 };
  }

  async function saveLayout() {
    if (!draft || savingLayout) return;
    setSavingLayout(true);
    setLayoutError('');
    try {
      await onSaveOverview({
        ...activeUser.profile?.dashPrefs,
        ...draft,
        sizes: { ...activeUser.profile?.dashPrefs?.sizes, ...draft.sizes },
      });
      setDraft(null);
    } catch {
      setLayoutError('Kunde inte spara översikten. Försök igen.');
    } finally {
      setSavingLayout(false);
    }
  }

  const panels: Record<OverviewCard, React.ReactNode> = {
    // Varje widget är EN ds-workspace-panel med samma design/funktion:
    // visa/dölj, flytta, storlek. Inget får klistras fast i en annan widget.
    // Fastighetshjälpen/DB-import: frivilliga widgets, av som standard, inga banners.
    news: (
<NewsFeedCard
          news={news}
          currentUser={activeUser}
          onCreateNews={onCreateNews || (async () => {})}
          onUpdateNews={onUpdateNews || (async () => {})}
          onDeleteNews={onDeleteNews || (async () => {})}
          onNavigate={onNavigate}
        />
    ),
    todo: (
<OutlookTodoPanel
          todos={todos}
          properties={properties}
          activeUserId={activeUser.id}
          onCreateTodo={handleCreateTodoUnified}
          onUpdateTodo={handleUpdateTodoUnified}
          onDeleteTodo={handleDeleteTodoUnified}
          onOpenReminderSource={onOpenReminderSource}
        />
    ),
    workorders: (
<section className="ds-workspace-panel" aria-label="Mina ärenden">
          <div className="ds-workspace-header flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-7 h-7 rounded-[9px] inline-flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' }}
              >
                <ClipboardList className="w-4 h-4" />
              </span>
              <h2 className="text-sm font-bold tracking-tight">Mina ärenden</h2>
            </div>

            <div className="ds-segmented">
              <button
                type="button"
                onClick={() => setWoScope('mine')}
                className="ds-segmented-btn cursor-pointer"
                data-active={woScope === 'mine' ? 'true' : 'false'}
              >
                <span>Mina</span>
                <span className="text-[11px] font-semibold tabular-nums">{myWorkorders.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setWoScope('all')}
                className="ds-segmented-btn cursor-pointer"
                data-active={woScope === 'all' ? 'true' : 'false'}
              >
                <span>Alla öppna</span>
                <span className="text-[11px] font-semibold tabular-nums">{openWorkorders.length}</span>
              </button>
            </div>
          </div>

          <div className="ds-overview-card-body">
            {visibleWorkorders.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
                {woScope === 'mine'
                  ? 'Du har inga tilldelade öppna ärenden.'
                  : 'Inga öppna ärenden just nu.'}
              </div>
            ) : (
              <div className="ds-workspace-list">
                {visibleWorkorders.map((wo) => {
                const prop = wo.propertyId ? propById.get(wo.propertyId) : undefined;
                const overdue = Boolean(wo.dueDate && wo.dueDate < todayIso);
                const urgent = wo.priority === 1;
                const metaParts: React.ReactNode[] = [];
                if (wo.caseNo) {
                  metaParts.push(
                    <span key="case" className="font-mono tabular-nums">
                      {wo.caseNo}
                    </span>
                  );
                }
                if (prop?.name) {
                  metaParts.push(
                    <span key="prop" className="truncate">
                      {prop.name}
                    </span>
                  );
                }
                if (wo.priority !== undefined && wo.priority !== null) {
                  metaParts.push(
                    <span
                      key="prio"
                      style={
                        urgent
                          ? { color: 'var(--ds-danger)', fontWeight: 600 }
                          : undefined
                      }
                    >
                      Prio {wo.priority}
                    </span>
                  );
                }
                if (wo.status) {
                  metaParts.push(<span key="status">{wo.status}</span>);
                }
                if (wo.dueDate) {
                  metaParts.push(
                    <span
                      key="due"
                      className="tabular-nums"
                      style={
                        overdue
                          ? { color: 'var(--ds-danger)', fontWeight: 600 }
                          : undefined
                      }
                    >
                      {formatDate(wo.dueDate)}
                    </span>
                  );
                }
                return (
                  <button
                    key={wo.id}
                    type="button"
                    onClick={() => onOpenWorkOrder(wo.id)}
                    className="ds-workspace-row w-full text-left cursor-pointer"
                  >
                    <div className="flex-1 min-w-0">
                      <p
                        className="text-[13px] font-semibold leading-snug truncate"
                        style={{ color: 'var(--ds-ink-strong)' }}
                      >
                        {wo.title}
                      </p>
                      {metaParts.length > 0 && (
                        <div
                          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px]"
                          style={{ color: 'var(--ds-muted)' }}
                        >
                          {metaParts.map((part, idx) => (
                            <React.Fragment key={idx}>
                              {idx > 0 && <span aria-hidden="true">·</span>}
                              {part}
                            </React.Fragment>
                          ))}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
              </div>
            )}
          </div>
        </section>
    ),
    projects: (
<section className="ds-workspace-panel" aria-label="Mina projekt">
          <div className="ds-workspace-header flex-wrap">
            <div className="flex items-center gap-2.5 min-w-0">
              <span
                className="w-7 h-7 rounded-[9px] inline-flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' }}
              >
                <FolderKanban className="w-4 h-4" />
              </span>
              <h2 className="text-sm font-bold tracking-tight">Mina projekt</h2>
            </div>

            <div className="ds-segmented">
              <button
                type="button"
                onClick={() => setProjScope('mine')}
                className="ds-segmented-btn cursor-pointer"
                data-active={projScope === 'mine' ? 'true' : 'false'}
              >
                <span>Mina</span>
                <span className="text-[11px] font-semibold tabular-nums">{myProjects.length}</span>
              </button>
              <button
                type="button"
                onClick={() => setProjScope('all')}
                className="ds-segmented-btn cursor-pointer"
                data-active={projScope === 'all' ? 'true' : 'false'}
              >
                <span>Alla aktiva</span>
                <span className="text-[11px] font-semibold tabular-nums">{activeProjects.length}</span>
              </button>
            </div>
          </div>

          <div className="ds-overview-card-body">
            {visibleProjects.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
                {projScope === 'mine'
                  ? 'Du har inga egna aktiva projekt.'
                  : 'Inga pågående projekt just nu.'}
              </div>
            ) : (
              <div className="ds-workspace-list">
                {visibleProjects.map((prj) => {
                const prop = prj.propertyId ? propById.get(prj.propertyId) : undefined;
                const pct = Math.max(0, Math.min(100, Math.round(prj.progressPercent || 0)));
                const isRisk = Boolean(prj.endDate && prj.endDate < todayIso && prj.status !== 'Avslutat');
                const metaParts: React.ReactNode[] = [];
                if (prj.projectNumber) {
                  metaParts.push(
                    <span key="num" className="font-mono tabular-nums">
                      {prj.projectNumber}
                    </span>
                  );
                }
                if (prop?.name) {
                  metaParts.push(
                    <span key="prop" className="truncate">
                      {prop.name}
                    </span>
                  );
                }
                if (prj.status) {
                  metaParts.push(
                    <span
                      key="status"
                      style={
                        isRisk
                          ? { color: 'var(--ds-danger)', fontWeight: 600 }
                          : undefined
                      }
                    >
                      {prj.status}
                    </span>
                  );
                }
                if (prj.endDate) {
                  metaParts.push(
                    <span key="end" className="tabular-nums">
                      Klart {formatDate(prj.endDate)}
                    </span>
                  );
                }
                return (
                  <button
                    key={prj.id}
                    type="button"
                    onClick={() => onSelectProject(prj.id)}
                    className="ds-workspace-row w-full text-left cursor-pointer flex-col gap-2"
                  >
                    <div className="w-full flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-[13px] font-semibold leading-snug truncate"
                          style={{ color: 'var(--ds-ink-strong)' }}
                        >
                          {prj.name}
                        </p>
                        {metaParts.length > 0 && (
                          <div
                            className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px]"
                            style={{ color: 'var(--ds-muted)' }}
                          >
                            {metaParts.map((part, idx) => (
                              <React.Fragment key={idx}>
                                {idx > 0 && <span aria-hidden="true">·</span>}
                                {part}
                              </React.Fragment>
                            ))}
                          </div>
                        )}
                      </div>

                      <span
                        className="text-xs font-semibold tabular-nums shrink-0"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        {pct}%
                      </span>
                    </div>

                    <div
                      className="w-full h-1.5 rounded-full overflow-hidden"
                      style={{ backgroundColor: 'var(--ds-surface-3)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: isRisk ? 'var(--ds-danger)' : 'var(--ds-accent)',
                        }}
                      />
                    </div>
                  </button>
                );
              })}
              </div>
            )}
          </div>
        </section>
    ),
    fastighetshjalpen: (
      <section className="ds-workspace-panel" aria-label="Fastighetshjälpen">
        <div className="ds-workspace-header">
          <span className="w-7 h-7 rounded-[9px] inline-flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' }}>
            <Sparkles className="w-4 h-4" />
          </span>
          <h2 className="text-sm font-bold tracking-tight">Fastighetshjälpen</h2>
        </div>
        <div className="ds-overview-card-body">{fastighetshjalpenNode}</div>
      </section>
    ),
    ramImport: (
      <section className="ds-workspace-panel" aria-label="Egen data (demo)">
        <div className="ds-workspace-header">
          <span className="w-7 h-7 rounded-[9px] inline-flex items-center justify-center shrink-0" style={{ backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' }}>
            <Database className="w-4 h-4" />
          </span>
          <h2 className="text-sm font-bold tracking-tight">Egen data (demo)</h2>
        </div>
        <div className="ds-overview-card-body">{ramImportNode}</div>
      </section>
    ),
  };

  return (
    <div className="space-y-4">
      {/* Clean personal greeting header — zero clutter */}
      <header className="flex flex-wrap items-center gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium" style={{ color: 'var(--ds-muted)' }}>
            {formatTodaySwedish()}
          </p>
          <h1
            className="text-lg font-bold tracking-tight truncate"
            style={{ color: 'var(--ds-ink-strong)' }}
          >
            {greetingText()}, {firstName}
          </h1>
        </div>
        {!draft && (
          <button
            type="button"
            title="Anpassa översikten" aria-label="Anpassa översikten"
            className="group relative ml-auto inline-flex size-10 shrink-0 items-center justify-center rounded-full border-0 hover:bg-[var(--ds-surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2"
            style={{ color: 'var(--ds-accent)', outlineColor: 'var(--ds-accent)' }}
            onClick={() => { setLayoutError(''); setDraft(savedLayout); }}
          >
            <Pencil size={18} aria-hidden="true" />
            <span aria-hidden="true"
              className="pointer-events-none absolute right-0 top-full z-20 mt-1 hidden whitespace-nowrap rounded-md border px-2 py-1 text-xs shadow-sm group-hover:block group-focus-visible:block"
              style={{ backgroundColor: 'var(--ds-surface)', borderColor: 'var(--ds-border)', color: 'var(--ds-ink-strong)' }}
            >
              Anpassa översikten
            </span>
          </button>
        )}
        {draft && (
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {draft.hidden.some(permitted) && <select className="ds-input w-auto text-xs" aria-label="Visa dold ruta"
              value="" disabled={savingLayout} onChange={(event) => {
                const card = event.currentTarget.value as OverviewCard;
                setDraft((old) => old && ({ ...old, hidden: old.hidden.filter((id) => id !== card) }));
              }}>
              <option value="" disabled>Visa dold ruta</option>
              {draft.hidden.filter(permitted).map((card) => <option key={card} value={card}>{OVERVIEW_LABELS[card]}</option>)}
            </select>}
            <button type="button" className="ds-btn-secondary px-3 py-1.5 text-xs" disabled={savingLayout} onClick={() => { finishDrag(); setDraft(normalizeOverview()); }}>Återställ</button>
            <button type="button" className="ds-btn-secondary px-3 py-1.5 text-xs" disabled={savingLayout} onClick={() => { finishDrag(); setDraft(null); }}>Avbryt</button>
            <button type="button" className="ds-btn-primary px-3 py-1.5 text-xs" disabled={savingLayout} onClick={() => void saveLayout()}>{savingLayout ? 'Sparar…' : 'Spara'}</button>
          </div>
        )}
      </header>

      {layoutError && draft && <p role="alert" className="text-sm" style={{ color: 'var(--ds-danger)' }}>{layoutError}</p>}
      <span className="sr-only" role="status">{layoutStatus}</span>
      {sides.every((side) => !overviewCards(currentLayout, side).some(permitted)) && (
        <p className="text-sm" style={{ color: 'var(--ds-muted)' }}>Inga rutor visas. Tryck på pennan för att visa dem igen.</p>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 items-start gap-6" onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) setDropTarget(null);
      }}>
        {sides.map((side) => {
          const cards = overviewCards(currentLayout, side).filter(permitted);
          const opposite = overviewCards(currentLayout, side === 'left' ? 'right' : 'left').some(permitted);
          const columnTarget = dropTarget?.column === side && !dropTarget.anchor;
          return cards.length || draft ? (
            <div key={side}
              className={draft ? 'flex min-h-20 min-w-0 flex-col gap-6 rounded-xl' : `contents lg:flex lg:flex-col lg:gap-6 ${!opposite ? 'lg:col-span-2' : ''}`}
              onDragOver={(event) => allowDrop(event, { column: side })}
              onDrop={(event) => dropCard(event, { column: side })}>
              {cards.map((card) => {
                const marker = dropTarget?.anchor === card && draggingCard.current !== card ? dropTarget : null;
                return <div key={card}
                  className={`relative min-w-0 ds-overview-card ds-overview-card--${currentLayout.sizes[card]}`}
                  onDragOver={(event) => allowDrop(event, cardDropTarget(event, side, card))}
                  onDrop={(event) => dropCard(event, cardDropTarget(event, side, card))}>
                  {draft && <div className="flex flex-wrap items-center gap-1 pb-1 text-xs" style={{ color: 'var(--ds-muted)' }}>
                    <button type="button" draggable={!savingLayout} disabled={savingLayout}
                      className="ds-btn-secondary ds-no-touch-min inline-flex cursor-grab items-center gap-1 px-2 py-1 active:cursor-grabbing"
                      aria-label={`Flytta ${OVERVIEW_LABELS[card]} med piltangenterna`}
                      title="Dra eller använd piltangenterna"
                      onDragStart={(event) => {
                        draggingCard.current = card;
                        event.dataTransfer.setData('text/plain', OVERVIEW_LABELS[card]);
                        event.dataTransfer.effectAllowed = 'move';
                      }}
                      onDragEnd={finishDrag}
                      onKeyDown={(event) => {
                        const key = event.key;
                        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(key)) return;
                        event.preventDefault();
                        if (key === 'ArrowUp' || key === 'ArrowDown') {
                          const next = moveOverview(draft, card, key === 'ArrowUp' ? -1 : 1,
                            (id) => permitted(id) && !draft.hidden.includes(id));
                          if (next !== draft) {
                            setDraft(next);
                            setLayoutStatus(`${OVERVIEW_LABELS[card]} flyttades ${key === 'ArrowUp' ? 'upp' : 'ned'}.`);
                          }
                        } else {
                          const column = key === 'ArrowLeft' ? 'left' : 'right';
                          if (side === column) return;
                          setDraft(dropOverview(draft, card, { column }));
                          setLayoutStatus(`${OVERVIEW_LABELS[card]} flyttades till ${column === 'left' ? 'vänster' : 'höger'}.`);
                          requestAnimationFrame(() => dragHandles.current[card]?.focus());
                        }
                      }}
                      ref={(node) => { dragHandles.current[card] = node; }}>
                      <GripVertical size={16} aria-hidden="true" />
                    </button>
                    <fieldset className="ml-auto inline-flex shrink-0 gap-0.5" aria-label={`Storlek för ${OVERVIEW_LABELS[card]}`}>
                      {OVERVIEW_SIZES.map((size, sizeIndex) => (
                        <button key={size} type="button" className="ds-btn-secondary ds-no-touch-min min-w-7 px-1.5 py-1 text-xs"
                          title={`${['Liten', 'Mellan', 'Stor'][sizeIndex]} storlek för ${OVERVIEW_LABELS[card]}`} aria-label={`${['Liten', 'Mellan', 'Stor'][sizeIndex]} storlek för ${OVERVIEW_LABELS[card]}`}
                          aria-pressed={draft.sizes[card] === size} disabled={savingLayout}
                          style={draft.sizes[card] === size ? { background: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' } : undefined}
                          onClick={() => setDraft((old) => old && ({ ...old, sizes: { ...old.sizes, [card]: size } }))}>
                          {['S', 'M', 'L'][sizeIndex]}
                        </button>
                      ))}
                    </fieldset>
                    <button type="button" className="ds-btn-secondary ds-no-touch-min px-2 py-1" disabled={savingLayout}
                      aria-label={`Dölj ${OVERVIEW_LABELS[card]}`} title={`Dölj ${OVERVIEW_LABELS[card]}`}
                      onClick={() => setDraft((old) => old && ({ ...old, hidden: [...old.hidden, card] }))}>
                      <EyeOff size={15} aria-hidden="true" />
                    </button>
                  </div>}
                  {marker && <span aria-hidden="true"
                    className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded ${marker.after ? '-bottom-2' : '-top-2'}`}
                    style={{ backgroundColor: 'var(--ds-accent)' }} />}
                  {panels[card]}
                </div>;
              })}
              {draft && <div className={`${cards.length ? 'min-h-7' : 'min-h-20'} rounded-lg border border-dashed px-3 py-1 text-center text-xs`}
                style={{ borderColor: columnTarget ? 'var(--ds-accent)' : 'var(--ds-border)', color: 'var(--ds-muted)' }}>
                {side === 'left' ? 'Vänster' : 'Höger'}{cards.length ? ' · släpp sist' : ' · släpp en ruta här'}
              </div>}
            </div>
          ) : null;
        })}
      </div>
    </div>
  );
};
