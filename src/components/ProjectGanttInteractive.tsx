import { IconActionButton } from './IconActionButton';
import React, { useMemo, useState } from 'react';
import {
  Project,
  ProjectMilestone,
  ProjectTask,
  Property,
  WorkOrder,
} from '../types/index.ts';
import { formatDate, getStatusBadgeClasses, getWorkOrderStatusStyle, SYSTEM_TODAY } from '../utils/formatters.ts';
import { addDaysIso, woDueDate } from '../utils/fastighetDomain.ts';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Flag,
  FolderKanban,
  GripVertical,
  Wrench,
} from 'lucide-react';

interface ProjectGanttInteractiveProps {
  projects: Project[];
  properties: Property[];
  tasks: ProjectTask[];
  workorders: WorkOrder[];
  singleProjectId?: string;
  canEdit?: boolean;
  onSelectProject?: (projectId: string) => void;
  onSelectWorkOrder?: (woId: string) => void;
  onUpdateTask: (taskId: string, updates: Partial<ProjectTask>) => Promise<void>;
  onUpdateWorkOrder?: (id: string, updates: Partial<WorkOrder>) => Promise<void>;
  onToggleMilestone?: (projectId: string, milestoneId: string) => Promise<void>;
}

type ZoomLevel = 'week' | 'month' | 'quarter';

interface TimeColumn {
  key: string;
  label: string;
  subLabel: string;
  startIso: string;
  endIso: string;
}

function buildColumns(anchorIso: string, zoom: ZoomLevel): TimeColumn[] {
  const cols: TimeColumn[] = [];
  const base = new Date(`${anchorIso}T00:00:00`);
  if (zoom === 'week') {
    // 14 daily columns starting from Monday of anchor week
    const day = base.getDay();
    const monOffset = day === 0 ? -6 : 1 - day;
    const start = new Date(base.getTime() + monOffset * 86400000);
    const dayNames = ['Sön', 'Mån', 'Tis', 'Ons', 'Tor', 'Fre', 'Lör'];
    for (let i = 0; i < 14; i++) {
      const d = new Date(start.getTime() + i * 86400000);
      const iso = d.toISOString().slice(0, 10);
      cols.push({
        key: iso,
        label: `${dayNames[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`,
        subLabel: iso === SYSTEM_TODAY ? 'Idag' : '',
        startIso: iso,
        endIso: iso,
      });
    }
  } else if (zoom === 'month') {
    // 8 weekly columns
    const day = base.getDay();
    const monOffset = day === 0 ? -6 : 1 - day;
    const start = new Date(base.getTime() + monOffset * 86400000);
    for (let i = 0; i < 8; i++) {
      const s = new Date(start.getTime() + i * 7 * 86400000);
      const e = new Date(s.getTime() + 6 * 86400000);
      const sIso = s.toISOString().slice(0, 10);
      const eIso = e.toISOString().slice(0, 10);
      cols.push({
        key: sIso,
        label: `${s.getDate()}/${s.getMonth() + 1}`,
        subLabel: `– ${e.getDate()}/${e.getMonth() + 1}`,
        startIso: sIso,
        endIso: eIso,
      });
    }
  } else {
    // 6 monthly columns
    const y = base.getFullYear();
    const m = base.getMonth();
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dec'];
    for (let i = 0; i < 6; i++) {
      const cur = new Date(y, m + i, 1);
      const last = new Date(cur.getFullYear(), cur.getMonth() + 1, 0);
      const sIso = `${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-01`;
      const eIso = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
      cols.push({
        key: sIso,
        label: `${months[cur.getMonth()]} ${cur.getFullYear()}`,
        subLabel: '',
        startIso: sIso,
        endIso: eIso,
      });
    }
  }
  return cols;
}

export const ProjectGanttInteractive: React.FC<ProjectGanttInteractiveProps> = ({
  projects,
  properties,
  tasks,
  workorders,
  singleProjectId,
  canEdit = true,
  onSelectProject,
  onSelectWorkOrder,
  onUpdateTask,
  onUpdateWorkOrder,
  onToggleMilestone,
}) => {
  const [zoom, setZoom] = useState<ZoomLevel>('month');
  const [anchorIso, setAnchorIso] = useState<string>(() => {
    if (singleProjectId) {
      const sp = projects.find((p) => p.id === singleProjectId);
      if (sp?.startDate) return sp.startDate;
    }
    return SYSTEM_TODAY.slice(0, 8) + '01';
  });
  const [filterProp, setFilterProp] = useState<string>('all');
  const [dragItem, setDragItem] = useState<{ kind: 'task' | 'wo'; id: string } | null>(null);
  const [dropColKey, setDropColKey] = useState<string | null>(null);
  const [resizePreview, setResizePreview] = useState<{
    taskId: string;
    startDate: string;
    dueDate: string;
  } | null>(null);

  const propMap = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);
  const woMap = useMemo(() => new Map(workorders.map((w) => [w.id, w])), [workorders]);
  const cols = useMemo(() => buildColumns(anchorIso, zoom), [anchorIso, zoom]);

  const winStart = cols[0]?.startIso || SYSTEM_TODAY;
  const winEnd = cols[cols.length - 1]?.endIso || SYSTEM_TODAY;
  const winSpanMs = Math.max(86400000, new Date(winEnd).getTime() - new Date(winStart).getTime() + 86400000);

  const visibleProjects = useMemo(() => {
    let list = singleProjectId ? projects.filter((p) => p.id === singleProjectId) : projects;
    if (!singleProjectId && filterProp !== 'all') {
      list = list.filter((p) => p.propertyId === filterProp);
    }
    return list;
  }, [projects, singleProjectId, filterProp]);

  const pctForDate = (iso: string) => {
    const t = new Date((iso || SYSTEM_TODAY).slice(0, 10)).getTime();
    const s = new Date(winStart).getTime();
    return Math.max(0, Math.min(100, ((t - s) / winSpanMs) * 100));
  };

  const shiftAnchor = (dir: -1 | 1) => {
    const deltaDays = zoom === 'week' ? 7 : zoom === 'month' ? 28 : 90;
    setAnchorIso(addDaysIso(anchorIso, dir * deltaDays));
  };

  const handleDropOnColumn = async (targetIso: string) => {
    if (!canEdit || !dragItem) return;
    if (dragItem.kind === 'task') {
      const t = tasks.find((x) => x.id === dragItem.id);
      if (t) {
        const curDue = (t.dueDate || SYSTEM_TODAY).slice(0, 10);
        const curStart = (t.startDate || addDaysIso(curDue, -7)).slice(0, 10);
        const spanDays = Math.max(
          1,
          Math.round((new Date(curDue).getTime() - new Date(curStart).getTime()) / 86400000)
        );
        await onUpdateTask(t.id, {
          startDate: targetIso,
          dueDate: addDaysIso(targetIso, spanDays),
        });
      } else {
        await onUpdateTask(dragItem.id, { dueDate: targetIso });
      }
    } else if (dragItem.kind === 'wo' && onUpdateWorkOrder) {
      await onUpdateWorkOrder(dragItem.id, { plannedDate: targetIso, dueDate: targetIso });
    }
    setDragItem(null);
    setDropColKey(null);
  };

  const handleShiftTask = async (task: ProjectTask, days: number) => {
    if (!canEdit) return;
    const dueBase = (task.dueDate || SYSTEM_TODAY).slice(0, 10);
    const startBase = (task.startDate || addDaysIso(dueBase, -7)).slice(0, 10);
    await onUpdateTask(task.id, {
      startDate: addDaysIso(startBase, days),
      dueDate: addDaysIso(dueBase, days),
    });
  };

  const startEdgeResize = (
    e: React.PointerEvent<HTMLSpanElement>,
    task: ProjectTask,
    edge: 'start' | 'end',
    curStart: string,
    curDue: string
  ) => {
    if (!canEdit) return;
    e.stopPropagation();
    e.preventDefault();
    const trackEl = e.currentTarget.closest('[data-gantt-track="1"]') as HTMLElement | null;
    if (!trackEl) return;
    const rect = trackEl.getBoundingClientRect();
    const winStartMs = new Date(winStart).getTime();

    const calcIsoFromClientX = (clientX: number) => {
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const offsetDays = Math.round((ratio * winSpanMs) / 86400000);
      return addDaysIso(winStart, offsetDays);
    };

    let latestStart = curStart;
    let latestDue = curDue;
    setResizePreview({ taskId: task.id, startDate: latestStart, dueDate: latestDue });

    const onMove = (ev: PointerEvent) => {
      const hoveredIso = calcIsoFromClientX(ev.clientX);
      if (edge === 'start') {
        latestStart = hoveredIso <= curDue ? hoveredIso : curDue;
      } else {
        latestDue = hoveredIso >= curStart ? hoveredIso : curStart;
      }
      setResizePreview({ taskId: task.id, startDate: latestStart, dueDate: latestDue });
    };

    const onUp = async () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setResizePreview(null);
      if (latestStart !== curStart || latestDue !== curDue) {
        await onUpdateTask(task.id, { startDate: latestStart, dueDate: latestDue });
      }
      void winStartMs;
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp, { once: true });
  };

  const handleShiftWo = async (wo: WorkOrder, days: number) => {
    if (!canEdit || !onUpdateWorkOrder) return;
    const base = (wo.plannedDate || woDueDate(wo)).slice(0, 10);
    const next = addDaysIso(base, days);
    await onUpdateWorkOrder(wo.id, { plannedDate: next, dueDate: next });
  };

  const todayPct = pctForDate(SYSTEM_TODAY);
  const showToday = SYSTEM_TODAY >= winStart && SYSTEM_TODAY <= winEnd;

  return (
    <div className="ds-card overflow-hidden">
      {/* Toolbar */}
      <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
        <div>
          <h3 className="text-sm font-bold text-slate-900">
            Interaktiv Gantt-tidslinje (Milstolpar, Uppgifter &amp; Arbetsorder)
          </h3>
          <p className="text-xs text-slate-500">
            Dra och släpp uppgifter eller arbetsorder till en ny tidsperiod för att justera tidslinjen.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!singleProjectId && (
            <select
              value={filterProp}
              onChange={(e) => setFilterProp(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-700 cursor-pointer"
            >
              <option value="all">Alla lokaler</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span className="font-medium text-slate-500">Vy</span>
            <select
              value={zoom}
              onChange={(e) => setZoom(e.target.value as ZoomLevel)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs font-medium bg-white text-slate-800 cursor-pointer"
            >
              <option value="week">Vecka (2v)</option>
              <option value="month">Månad (8v)</option>
              <option value="quarter">Kvartal (6m)</option>
            </select>
          </label>

          <div className="flex items-center gap-1">
            <IconActionButton
              type="button"
              onClick={() => shiftAnchor(-1)}
              className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
              title="Tidigare period"
            >
              <ChevronLeft className="w-4 h-4" />
            </IconActionButton>
            <button
              type="button"
              onClick={() => setAnchorIso(SYSTEM_TODAY)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium cursor-pointer flex items-center gap-1"
            >
              <Calendar className="w-3.5 h-3.5 text-teal-700" />
              <span>Idag</span>
            </button>
            <IconActionButton
              type="button"
              onClick={() => shiftAnchor(1)}
              className="p-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 cursor-pointer"
              title="Senare period"
            >
              <ChevronRight className="w-4 h-4" />
            </IconActionButton>
          </div>
        </div>
      </div>

      {/* Gantt Matrix */}
      <div className="overflow-x-auto">
        <div className="min-w-[820px]">
          {/* Header Row */}
          <div className="grid grid-cols-[260px_1fr] border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
            <div className="py-2.5 px-3 border-r border-slate-200">
              Projekt / Uppgift / Arbetsorder
            </div>
            <div
              className="grid"
              style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}
            >
              {cols.map((c) => (
                <div
                  key={c.key}
                  className={`py-2 px-1.5 text-center border-r border-slate-200/70 last:border-r-0 ${
                    c.subLabel === 'Idag' ? 'bg-teal-50 text-teal-800' : ''
                  }`}
                >
                  <div className="truncate">{c.label}</div>
                  {c.subLabel && (
                    <div className="text-[10px] font-normal text-slate-400">{c.subLabel}</div>
                  )}
                </div>
              ))}
            </div>
          </div>

          {visibleProjects.length === 0 ? (
            <div className="p-10 text-center text-xs text-slate-500">
              Inga projekt att visa i tidslinjen.
            </div>
          ) : (
            visibleProjects.map((project) => {
              const prop = propMap.get(project.propertyId);
              const projTasks = tasks.filter((t) => t.projectId === project.id);
              const projWos = workorders.filter((w) => w.projectId === project.id);
              const statusStyle = getStatusBadgeClasses(project.status);

              const pStart = pctForDate(project.startDate);
              const pEnd = pctForDate(project.endDate);
              const pWidth = Math.max(3, pEnd - pStart);
              const projVisible = project.endDate >= winStart && project.startDate <= winEnd;

              return (
                <div key={project.id} className="border-b border-slate-200 last:border-b-0">
                  {/* Project Bar Row + Milestones */}
                  <div className="grid grid-cols-[260px_1fr] bg-slate-50/40 hover:bg-slate-50">
                    <div
                      onClick={() => onSelectProject?.(project.id)}
                      className={`py-2.5 px-3 border-r border-slate-200 flex items-center justify-between gap-2 ${
                        onSelectProject ? 'cursor-pointer' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate flex items-center gap-1.5">
                          <FolderKanban className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                          <span className="truncate">{project.name}</span>
                        </p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {prop?.name || '–'} · {formatDate(project.startDate)} – {formatDate(project.endDate)}
                        </p>
                      </div>
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded border shrink-0 ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}
                      >
                        {project.progressPercent}%
                      </span>
                    </div>

                    <div className="relative py-2.5">
                      {/* Grid columns backdrop */}
                      <div
                        className="absolute inset-0 grid pointer-events-none"
                        style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}
                      >
                        {cols.map((c) => (
                          <div key={c.key} className="border-r border-slate-100 last:border-r-0" />
                        ))}
                      </div>

                      {showToday && (
                        <div
                          className="absolute top-0 bottom-0 w-px bg-red-500/70 z-10 pointer-events-none"
                          style={{ left: `${todayPct}%` }}
                        />
                      )}

                      {projVisible && (
                        <div
                          className="relative h-6 rounded-md bg-teal-700/20 border border-teal-600/40 flex items-center overflow-hidden"
                          style={{ marginLeft: `${pStart}%`, width: `${pWidth}%` }}
                          title={`${project.name} (${formatDate(project.startDate)} – ${formatDate(project.endDate)})`}
                        >
                          <div
                            className="h-full bg-teal-600/80"
                            style={{ width: `${project.progressPercent}%` }}
                          />
                        </div>
                      )}

                      {/* Milestones diamonds */}
                      {project.milestones.map((ms: ProjectMilestone) => {
                        if (ms.targetDate < winStart || ms.targetDate > winEnd) return null;
                        const mPct = pctForDate(ms.targetDate);
                        return (
                          <button
                            key={ms.id}
                            type="button"
                            disabled={!canEdit}
                            onClick={() => canEdit && onToggleMilestone?.(project.id, ms.id)}
                            title={`Milstolpe: ${ms.title} (${formatDate(ms.targetDate)}) – ${
                              ms.completed ? 'Klar' : 'Pågående'
                            }`}
                            className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 z-20 group cursor-pointer disabled:cursor-default"
                            style={{ left: `${mPct}%` }}
                          >
                            <span
                              className={`w-3.5 h-3.5 rotate-45 inline-flex items-center justify-center border-2 border-white shadow ${
                                ms.completed
                                  ? 'bg-emerald-600'
                                  : ms.isCriticalPath
                                  ? 'bg-amber-500'
                                  : 'bg-slate-600'
                              }`}
                            />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Tasks Rows (Draggable across columns + edge resize + keyboard shift) */}
                  {projTasks.map((task) => {
                    const preview = resizePreview?.taskId === task.id ? resizePreview : null;
                    const rawDue = (preview?.dueDate || task.dueDate || project.endDate || SYSTEM_TODAY).slice(0, 10);
                    const rawStart = (preview?.startDate || task.startDate || addDaysIso(rawDue, -7)).slice(0, 10);
                    const startIso = rawStart <= rawDue ? rawStart : rawDue;
                    const due = rawDue;
                    const tStart = pctForDate(startIso);
                    const tEnd = pctForDate(due);
                    const tWidth = Math.max(4, tEnd - tStart);
                    const inWin = due >= winStart && startIso <= winEnd;
                    const linkedWo = task.workorderId ? woMap.get(task.workorderId) : undefined;

                    return (
                      <div
                        key={task.id}
                        className="grid grid-cols-[260px_1fr] border-t border-slate-100 hover:bg-teal-50/30"
                      >
                        <div className="py-1.5 px-3 pl-7 border-r border-slate-200 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-medium text-slate-800 truncate">{task.title}</p>
                            <p className="text-[10px] text-slate-500 truncate tabular-nums">
                              {task.assignedTo || 'Ej tilldelad'} · {formatDate(startIso)} – {formatDate(due)}
                            </p>
                            {linkedWo && (
                              <button
                                type="button"
                                onClick={() => onSelectWorkOrder?.(linkedWo.id)}
                                className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-800 hover:underline cursor-pointer mt-0.5"
                              >
                                <Wrench className="w-2.5 h-2.5 shrink-0" />
                                <span className="truncate">{linkedWo.caseNo}</span>
                              </button>
                            )}
                          </div>
                          {canEdit && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <IconActionButton action="move"
                                type="button"
                                onClick={() => handleShiftTask(task, -7)}
                                title="Flytta -7 dagar"
                                className="px-1 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-mono text-slate-700 cursor-pointer"
                              >
                                -7d
                              </IconActionButton>
                              <IconActionButton action="move"
                                type="button"
                                onClick={() => handleShiftTask(task, 7)}
                                title="Flytta +7 dagar"
                                className="px-1 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-mono text-slate-700 cursor-pointer"
                              >
                                +7d
                              </IconActionButton>
                            </div>
                          )}
                        </div>

                        <div data-gantt-track="1" className="relative py-1.5">
                          <div
                            className="absolute inset-0 grid"
                            style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}
                          >
                            {cols.map((c) => (
                              <div
                                key={c.key}
                                onDragOver={(e) => {
                                  if (!canEdit) return;
                                  e.preventDefault();
                                  setDropColKey(`${task.id}-${c.key}`);
                                }}
                                onDragLeave={() => setDropColKey(null)}
                                onDrop={() => handleDropOnColumn(c.startIso)}
                                className={`border-r border-slate-100 last:border-r-0 transition-colors ${
                                  dropColKey === `${task.id}-${c.key}` ? 'bg-teal-100/70' : ''
                                }`}
                              />
                            ))}
                          </div>

                          {inWin && (
                            <div
                              tabIndex={canEdit ? 0 : undefined}
                              aria-label={`${task.title}, ${formatDate(startIso)} till ${formatDate(due)}. Piltangenter flyttar datum.`}
                              onKeyDown={(e) => {
                                if (!canEdit) return;
                                const step = e.shiftKey ? 7 : 1;
                                if (e.key === 'ArrowLeft') {
                                  e.preventDefault();
                                  handleShiftTask(task, -step);
                                } else if (e.key === 'ArrowRight') {
                                  e.preventDefault();
                                  handleShiftTask(task, step);
                                }
                              }}
                              draggable={canEdit && !resizePreview}
                              onDragStart={() => setDragItem({ kind: 'task', id: task.id })}
                              onDragEnd={() => {
                                setDragItem(null);
                                setDropColKey(null);
                              }}
                              title={`Dra för att flytta, dra i kanterna för att ändra start/slut, eller använd piltangenter (${formatDate(startIso)} → ${formatDate(due)})`}
                              className={`relative z-10 h-5 rounded px-1.5 flex items-center gap-1 text-[10px] font-semibold text-white truncate shadow-2xs group/bar focus:outline-none focus:ring-2 focus:ring-teal-400 ${
                                canEdit ? 'cursor-grab active:cursor-grabbing' : ''
                              } ${
                                task.status === 'Klart'
                                  ? 'bg-emerald-600'
                                  : task.status === 'Pågående'
                                  ? 'bg-sky-600'
                                  : task.status === 'Granskning'
                                  ? 'bg-amber-600'
                                  : 'bg-slate-600'
                              }`}
                              style={{ marginLeft: `${tStart}%`, width: `${tWidth}%` }}
                            >
                              {canEdit && (
                                <span
                                  onPointerDown={(e) => startEdgeResize(e, task, 'start', startIso, due)}
                                  title="Dra vänsterkant för att ändra startdatum"
                                  className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-l"
                                />
                              )}
                              {canEdit && <GripVertical className="w-3 h-3 opacity-75 shrink-0" />}
                              <span className="truncate">{task.title}</span>
                              {canEdit && (
                                <span
                                  onPointerDown={(e) => startEdgeResize(e, task, 'end', startIso, due)}
                                  title="Dra högerkant för att ändra slutdatum"
                                  className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* Linked WorkOrders Rows */}
                  {projWos.map((wo) => {
                    const targetDate = (wo.plannedDate || woDueDate(wo)).slice(0, 10);
                    const startApprox = (wo.createdAt || targetDate).slice(0, 10);
                    const wStart = pctForDate(startApprox);
                    const wEnd = pctForDate(targetDate);
                    const wWidth = Math.max(4, wEnd - wStart);
                    const inWin = targetDate >= winStart && startApprox <= winEnd;
                    const st = getWorkOrderStatusStyle(wo.status);

                    return (
                      <div
                        key={wo.id}
                        className="grid grid-cols-[260px_1fr] border-t border-slate-100 hover:bg-amber-50/30"
                      >
                        <div className="py-1.5 px-3 pl-7 border-r border-slate-200 flex items-center justify-between gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => onSelectWorkOrder?.(wo.id)}
                            className="min-w-0 text-left hover:text-teal-700 cursor-pointer"
                          >
                            <p className="font-medium text-slate-800 truncate flex items-center gap-1">
                              <Wrench className="w-3 h-3 text-amber-600 shrink-0" />
                              <span className="truncate">
                                {wo.caseNo}: {wo.title}
                              </span>
                            </p>
                            <p className="text-[10px] text-slate-500 truncate">
                              {wo.status} · Planerad {formatDate(targetDate)}
                            </p>
                          </button>
                          {canEdit && onUpdateWorkOrder && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <IconActionButton action="move"
                                type="button"
                                onClick={() => handleShiftWo(wo, -3)}
                                title="Flytta -3 dagar"
                                className="px-1 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-mono text-slate-700 cursor-pointer"
                              >
                                -3d
                              </IconActionButton>
                              <IconActionButton action="move"
                                type="button"
                                onClick={() => handleShiftWo(wo, 3)}
                                title="Flytta +3 dagar"
                                className="px-1 py-0.5 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-mono text-slate-700 cursor-pointer"
                              >
                                +3d
                              </IconActionButton>
                            </div>
                          )}
                        </div>

                        <div className="relative py-1.5">
                          <div
                            className="absolute inset-0 grid"
                            style={{ gridTemplateColumns: `repeat(${cols.length}, minmax(0, 1fr))` }}
                          >
                            {cols.map((c) => (
                              <div
                                key={c.key}
                                onDragOver={(e) => {
                                  if (!canEdit || !onUpdateWorkOrder) return;
                                  e.preventDefault();
                                  setDropColKey(`${wo.id}-${c.key}`);
                                }}
                                onDragLeave={() => setDropColKey(null)}
                                onDrop={() => handleDropOnColumn(c.startIso)}
                                className={`border-r border-slate-100 last:border-r-0 ${
                                  dropColKey === `${wo.id}-${c.key}` ? 'bg-amber-100/70' : ''
                                }`}
                              />
                            ))}
                          </div>

                          {inWin && (
                            <div
                              draggable={canEdit && !!onUpdateWorkOrder}
                              onDragStart={() => setDragItem({ kind: 'wo', id: wo.id })}
                              onDragEnd={() => {
                                setDragItem(null);
                                setDropColKey(null);
                              }}
                              onClick={() => onSelectWorkOrder?.(wo.id)}
                              title={`Arbetsorder ${wo.caseNo} (${formatDate(startApprox)} → ${formatDate(targetDate)})`}
                              className={`relative z-10 h-5 rounded px-1.5 flex items-center gap-1 text-[10px] font-semibold border truncate cursor-pointer ${st}`}
                              style={{ marginLeft: `${wStart}%`, width: `${wWidth}%` }}
                            >
                              <Wrench className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">{wo.caseNo}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Legend */}
      <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50/50 flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2 rounded-xs bg-teal-600 inline-block" /> Projektspann
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Flag className="w-3 h-3 text-amber-600" /> Milstolpe (klicka för att växla status)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2 rounded-xs bg-sky-600 inline-block" /> Projektuppgift (dra-och-släpp)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Wrench className="w-3 h-3 text-amber-600" /> Kopplad arbetsorder
        </span>
      </div>
    </div>
  );
};
