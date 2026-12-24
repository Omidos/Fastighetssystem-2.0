import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ProjectTask,
  TaskStatus,
  TaskPriority,
  WorkOrder,
  AppUser,
} from '../types/index.ts';
import { getTaskPriorityBadge, formatDate } from '../utils/formatters.ts';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';
import { PersonPicker } from './PersonPicker.tsx';
import {
  Plus,
  FileText,
  User,
  Calendar,
  ArrowRight,
  Trash2,
  LayoutGrid,
  ListFilter,
  Wrench,
  X,
} from 'lucide-react';

interface TaskBoardProps {
  tasks: ProjectTask[];
  projectId: string;
  workorders?: WorkOrder[];
  users?: AppUser[];
  canEdit?: boolean;
  onUpdateTask: (taskId: string, updates: Partial<ProjectTask>) => Promise<void>;
  onCreateTask: (task: Partial<ProjectTask>) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onSelectWorkOrder?: (woId: string) => void;
}

export const TaskBoard: React.FC<TaskBoardProps> = ({
  tasks,
  projectId,
  workorders = [],
  users = [],
  canEdit = true,
  onUpdateTask,
  onCreateTask,
  onDeleteTask,
  onSelectWorkOrder,
}) => {
  const { userId, profile, updateProfilePrefs } = useUserPrefs();
  const savedTaskMode = profile?.viewModes?.['project-tasks'];
  const resolvedTaskMode: 'kanban' | 'list' =
    savedTaskMode === 'kanban' || savedTaskMode === 'list' ? savedTaskMode : 'list';
  const [viewMode, setViewModeState] = useState<'kanban' | 'list'>(resolvedTaskMode);

  useEffect(() => {
    setViewModeState(resolvedTaskMode);
  }, [userId, resolvedTaskMode]);

  const setViewMode = (next: 'kanban' | 'list') => {
    setViewModeState(next);
    updateProfilePrefs({ viewModes: { 'project-tasks': next } });
  };
  const [filterPriority, setFilterPriority] = useState<string>('all');
  const [filterAssignee, setFilterAssignee] = useState<string>('all');
  const [isCreatingTask, setIsCreatingTask] = useState<boolean>(false);
  const [newTitle, setNewTitle] = useState('');
  const [newAssignedTo, setNewAssignedTo] = useState('Karin Lindqvist');
  const [newPriority, setNewPriority] = useState<TaskPriority>('Medium');
  const [newStartDate, setNewStartDate] = useState('');
  const [newDueDate, setNewDueDate] = useState('');
  const [newWorkorderId, setNewWorkorderId] = useState('');
  const [newDescription, setNewDescription] = useState('');

  useEffect(() => {
    if (!isCreatingTask) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCreatingTask(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isCreatingTask]);

  const woMap = useMemo(() => new Map(workorders.map((w) => [w.id, w])), [workorders]);
  const sortedWorkorders = useMemo(
    () =>
      [...workorders].sort((a, b) => {
        const aProj = a.projectId === projectId ? 0 : 1;
        const bProj = b.projectId === projectId ? 0 : 1;
        return aProj - bProj || a.caseNo.localeCompare(b.caseNo, 'sv');
      }),
    [workorders, projectId]
  );

  const columns: { status: TaskStatus; title: string; color: string; badgeBg: string }[] = [
    { status: 'Att göra', title: 'Att göra', color: 'border-slate-300', badgeBg: 'bg-slate-100 text-slate-700' },
    { status: 'Pågående', title: 'Pågående', color: 'border-blue-400', badgeBg: 'bg-blue-100 text-blue-800' },
    { status: 'Granskning', title: 'Granskning / Kontroll', color: 'border-amber-400', badgeBg: 'bg-amber-100 text-amber-800' },
    { status: 'Klart', title: 'Klart & Verifierat', color: 'border-emerald-400', badgeBg: 'bg-emerald-100 text-emerald-800' },
  ];

  const assignees = Array.from(new Set(tasks.map(t => t.assignedTo).filter(Boolean)));

  const filteredTasks = tasks.filter(t => {
    if (filterPriority !== 'all' && t.priority !== filterPriority) return false;
    if (filterAssignee !== 'all' && t.assignedTo !== filterAssignee) return false;
    return true;
  });

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    await onCreateTask({
      projectId,
      title: newTitle.trim(),
      description: newDescription.trim(),
      assignedTo: newAssignedTo,
      assignedToEmail: 'kontakt@example.invalid',
      priority: newPriority,
      status: 'Att göra',
      startDate: newStartDate || undefined,
      dueDate: newDueDate || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
      workorderId: newWorkorderId || undefined,
      orderIndex: tasks.length
    });

    setNewTitle('');
    setNewDescription('');
    setNewStartDate('');
    setNewDueDate('');
    setNewWorkorderId('');
    setIsCreatingTask(false);
  };

  const advanceTaskStatus = async (task: ProjectTask) => {
    const nextMap: Record<TaskStatus, TaskStatus> = {
      'Att göra': 'Pågående',
      'Pågående': 'Granskning',
      'Granskning': 'Klart',
      'Klart': 'Att göra',
    };
    await onUpdateTask(task.id, { status: nextMap[task.status] });
  };

  return (
    <div className="space-y-4">
      {/* Task Controls Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3 rounded-xl border border-slate-200">
        <div className="flex items-center gap-2">
          {/* View mode toggle */}
          <div className="inline-flex rounded-lg border border-slate-200 p-0.5 bg-slate-50">
            <button
              onClick={() => setViewMode('list')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                viewMode === 'list' ? 'bg-white text-teal-700 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ListFilter className="w-3.5 h-3.5" />
              <span>Listvy</span>
            </button>
            <button
              onClick={() => setViewMode('kanban')}
              className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                viewMode === 'kanban' ? 'bg-white text-teal-700 shadow-xs font-semibold' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>Kanban-tavla</span>
            </button>
          </div>

          {/* Priority filter */}
          <select
            value={filterPriority}
            onChange={(e) => setFilterPriority(e.target.value)}
            className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-teal-500"
          >
            <option value="all">Alla prioriteringar</option>
            <option value="Kritisk">Kritisk</option>
            <option value="Hög">Hög</option>
            <option value="Medium">Medium</option>
            <option value="Låg">Låg</option>
          </select>

          {/* Assignee filter */}
          {assignees.length > 0 && (
            <select
              value={filterAssignee}
              onChange={(e) => setFilterAssignee(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs bg-white text-slate-700 focus:outline-none focus:ring-1 focus:ring-teal-500"
            >
              <option value="all">Alla ansvariga ({assignees.length})</option>
              {assignees.map(a => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          )}
        </div>

        {canEdit && (
          <IconActionButton action="add"
            onClick={() => setIsCreatingTask(!isCreatingTask)}
            aria-label="Ny uppgift"
            title="Ny uppgift"
            className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </IconActionButton>
        )}
      </div>

      {/* Create Task Modal */}
      {canEdit && isCreatingTask && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setIsCreatingTask(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateSubmit}
            className="ds-card w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h4 className="text-sm font-bold text-slate-900">Ny uppgift</h4>
              <IconActionButton action="close"
                type="button"
                onClick={() => setIsCreatingTask(false)}
                aria-label="Stäng formulär"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Uppgiftstitel *</label>
              <input
                type="text"
                required
                placeholder="T.ex. OVK-justering av tilluftsdon rum 204"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Ansvarig</label>
              <PersonPicker
                users={users}
                workorders={workorders}
                value={newAssignedTo}
                onChange={setNewAssignedTo}
                placeholder="Välj ansvarig..."
                allowCustom
                ariaLabel="Välj ansvarig för uppgift"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Prioritet</label>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              >
                <option value="Låg">Låg</option>
                <option value="Medium">Medium</option>
                <option value="Hög">Hög</option>
                <option value="Kritisk">Kritisk</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Beskrivning / Anteckningar</label>
              <input
                type="text"
                placeholder="Detaljerad instruktion, krav från vårdpersonal etc."
                value={newDescription}
                onChange={(e) => setNewDescription(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Startdatum</label>
              <input
                type="date"
                value={newStartDate}
                onChange={(e) => setNewStartDate(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Deadline</label>
              <input
                type="date"
                value={newDueDate}
                onChange={(e) => setNewDueDate(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>
          </div>

          {sortedWorkorders.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kopplat ärende (valfritt)</label>
                <select
                  value={newWorkorderId}
                  onChange={(e) => setNewWorkorderId(e.target.value)}
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
                >
                  <option value="">Inget kopplat ärende</option>
                  {sortedWorkorders.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.caseNo}: {w.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="submit"
                className="ds-btn-primary cursor-pointer"
              >
                Spara
              </button>
            </div>
          </form>
        </div>
        , document.body
      )}

      {/* KANBAN VIEW */}
      {viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {columns.map(col => {
            const columnTasks = filteredTasks.filter(t => t.status === col.status);

            return (
              <div
                key={col.status}
                className="bg-slate-50/70 rounded-xl border border-slate-200 flex flex-col min-h-[500px]"
              >
                {/* Column header */}
                <div className="p-3 border-b border-slate-200 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-xs text-slate-800">{col.title}</span>
                    <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded-full ${col.badgeBg}`}>
                      {columnTasks.length}
                    </span>
                  </div>
                </div>

                {/* Task Cards Container */}
                <div className="p-2.5 space-y-2.5 flex-1 overflow-y-auto">
                  {columnTasks.length === 0 ? (
                    <div className="h-28 flex items-center justify-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-lg">
                      Inga uppgifter i denna fas
                    </div>
                  ) : (
                    columnTasks.map(task => {
                      const prio = getTaskPriorityBadge(task.priority);
                      return (
                        <div
                          key={task.id}
                          className="bg-white rounded-lg border border-slate-200 p-3 shadow-xs hover:border-teal-400 transition-all space-y-2.5 group relative"
                        >
                          {/* Priority and Source badge */}
                          <div className="flex items-center justify-between gap-1">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${prio.bg}`}>
                              {prio.label}
                            </span>

                            {task.sourceMeetingId && (
                              <span className="text-[10px] font-medium text-purple-700 bg-purple-50 border border-purple-200 px-1.5 py-0.5 rounded flex items-center gap-1" title="Härstammar från mötesprotokoll">
                                <FileText className="w-3 h-3" />
                                <span>Från möte</span>
                              </span>
                            )}
                          </div>

                          {/* Task title */}
                          <p className="text-xs font-semibold text-slate-900 leading-snug">
                            {task.title}
                          </p>

                          {task.description && (
                            <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                              {task.description}
                            </p>
                          )}

                          {task.workorderId && woMap.get(task.workorderId) && (
                            <button
                              type="button"
                              onClick={() => onSelectWorkOrder?.(task.workorderId!)}
                              className="inline-flex items-center gap-1 text-[10px] font-medium text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 px-1.5 py-0.5 rounded cursor-pointer max-w-full"
                              title="Öppna kopplat ärende"
                            >
                              <Wrench className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate">
                                {woMap.get(task.workorderId)!.caseNo}: {woMap.get(task.workorderId)!.title}
                              </span>
                            </button>
                          )}

                          {/* Assignee & Dates */}
                          <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100">
                            <div className="flex items-center gap-1 truncate mr-2" title={task.assignedTo}>
                              <User className="w-3 h-3 text-slate-400 shrink-0" />
                              <span className="truncate">{task.assignedTo}</span>
                            </div>

                            <div className="flex items-center gap-1 shrink-0 text-slate-600 font-medium tabular-nums">
                              <Calendar className="w-3 h-3 text-slate-400" />
                              <span>
                                {task.startDate
                                  ? `${formatDate(task.startDate)} → ${formatDate(task.dueDate)}`
                                  : formatDate(task.dueDate)}
                              </span>
                            </div>
                          </div>

                          {/* Action Toolbar on hover */}
                          {canEdit && (
                            <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                              <IconActionButton action="move"
                                onClick={() => advanceTaskStatus(task)}
                                className="text-[11px] font-medium text-teal-700 hover:text-teal-900 flex items-center gap-1 cursor-pointer bg-teal-50 px-2 py-0.5 rounded hover:bg-teal-100"
                              >
                                <span>Flytta till nästa steg</span>
                                <ArrowRight className="w-3 h-3" />
                              </IconActionButton>

                              <PurgeOnly><IconActionButton action="delete"
                                onClick={() => onDeleteTask(task.id)}
                                className="text-slate-400 hover:text-red-600 p-1 transition-colors cursor-pointer"
                                title="Ta bort uppgift"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </IconActionButton></PurgeOnly>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* LIST VIEW */
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-semibold">
                <tr>
                  <th className="px-4 py-3">Uppgift</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Prioritet</th>
                  <th className="px-4 py-3">Ansvarig</th>
                  <th className="px-4 py-3">Deadline</th>
                  <th className="px-4 py-3">Källa</th>
                  <th className="px-4 py-3 text-right">Åtgärd</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTasks.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      Inga uppgifter matchar filtret.
                    </td>
                  </tr>
                ) : (
                  filteredTasks.map(task => {
                    const prio = getTaskPriorityBadge(task.priority);
                    return (
                      <tr key={task.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <div>
                            <p className="font-semibold">{task.title}</p>
                            {task.description && (
                              <p className="text-[11px] text-slate-500 line-clamp-1">{task.description}</p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {canEdit ? (
                            <select
                              value={task.status}
                              onChange={(e) => onUpdateTask(task.id, { status: e.target.value as TaskStatus })}
                              className="text-xs px-2 py-1 border border-slate-200 rounded bg-white text-slate-700 cursor-pointer"
                            >
                              <option value="Att göra">Att göra</option>
                              <option value="Pågående">Pågående</option>
                              <option value="Granskning">Granskning</option>
                              <option value="Klart">Klart</option>
                            </select>
                          ) : (
                            <span className="text-xs text-slate-700 font-medium">{task.status}</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${prio.bg}`}>
                            {prio.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-700">
                          {task.assignedTo}
                        </td>
                        <td className="px-4 py-3 text-slate-600 font-medium tabular-nums whitespace-nowrap">
                          {task.startDate
                            ? `${formatDate(task.startDate)} → ${formatDate(task.dueDate)}`
                            : formatDate(task.dueDate)}
                        </td>
                        <td className="px-4 py-3">
                          {task.workorderId && woMap.get(task.workorderId) ? (
                            <button
                              type="button"
                              onClick={() => onSelectWorkOrder?.(task.workorderId!)}
                              className="inline-flex items-center gap-1 text-[10px] bg-amber-50 hover:bg-amber-100 text-amber-800 px-2 py-0.5 rounded border border-amber-200 cursor-pointer"
                            >
                              <Wrench className="w-2.5 h-2.5" />
                              <span>{woMap.get(task.workorderId)!.caseNo}</span>
                            </button>
                          ) : task.sourceMeetingId ? (
                            <span className="text-[10px] bg-purple-50 text-purple-700 px-2 py-0.5 rounded border border-purple-200">
                              Mötesprotokoll
                            </span>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {canEdit && (
                            <PurgeOnly><IconActionButton action="delete"
                              onClick={() => onDeleteTask(task.id)}
                              className="text-slate-400 hover:text-red-600 p-1 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </IconActionButton></PurgeOnly>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
