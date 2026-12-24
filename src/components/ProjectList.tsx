import { IconActionButton } from './IconActionButton';
import { isMyProject } from '../utils/projectScope.ts';
import { PROJECT_TYPES } from '../utils/projectTypes.ts';
import React, { useState, useMemo } from 'react';
import { getRecordLockState } from '../utils/omniIndexedDb.ts';
import {
  AppUser,
  PlannedAction,
  Project,
  ProjectMeeting,
  ProjectTask,
  Property,
  ProjectStatus,
  ProjectType,
  WorkOrder,
} from '../types/index.ts';
import { formatSEK, formatDate, getStatusBadgeClasses } from '../utils/formatters.ts';
import { ProjectPicker } from './ProjectPicker.tsx';
import { ProjectBoard } from './ProjectBoard.tsx';
import { ProjectSection } from './Navbar.tsx';
import { MasterTimeline } from './MasterTimeline.tsx';
import { ProjectGanttInteractive } from './ProjectGanttInteractive.tsx';
import { AnnualWheel } from './AnnualWheel.tsx';
import { useViewMode, ViewModeToggle } from './ViewModeToggle.tsx';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';
import {
  ResetColumnOrderButton,
  SortableHeaderContent,
  TableColumnDef,
  useTablePrefs,
} from '../utils/tablePrefs.tsx';
import {
  Search,
  Plus,
  Layers,
  CalendarClock,
  CalendarDays,
  FileText,
  FolderKanban,
} from 'lucide-react';

interface ProjectListProps {
  activeUser: AppUser;
  projects: Project[];
  properties: Property[];
  meetings?: ProjectMeeting[];
  tasks?: ProjectTask[];
  workorders?: WorkOrder[];
  plannedActions?: PlannedAction[];
  annualYear?: number;
  onAnnualYearChange?: (year: number) => void;
  canViewAnnual?: boolean;
  canEditAnnual?: boolean;
  canCreateWorkOrder?: boolean;
  onCreatePlannedAction?: (data: Omit<PlannedAction, 'id'>) => Promise<void>;
  onUpdatePlannedAction?: (id: string, updates: Partial<PlannedAction>) => Promise<void>;
  onCreateWorkOrderFromPlannedAction?: (id: string) => Promise<void>;
  onSetActionReminder?: (action:PlannedAction)=>void;
  actionReminderOf?: (id:string)=>string|null|undefined;
  annualReminderFocus?: {id:string; stamp:number};
  subView?: ProjectSection;
  onSubViewChange?: (subView: ProjectSection) => void;
  canEdit?: boolean;
  onMoveProject?: (project: Project, status: ProjectStatus) => Promise<void>;
  onSelectProject: (projectId: string) => void;
  onSelectWorkOrder?: (woId: string) => void;
  onUpdateTask?: (taskId: string, updates: Partial<ProjectTask>) => Promise<void>;
  onUpdateWorkOrder?: (id: string, updates: Partial<WorkOrder>) => Promise<void>;
  onNewProject: () => void;
  onExportAnnualReport?: (year: number) => void | Promise<void>;
}

export const ProjectList: React.FC<ProjectListProps> = ({
  activeUser,
  projects,
  properties,
  meetings = [],
  tasks = [],
  workorders = [],
  plannedActions = [],
  annualYear = new Date().getFullYear(),
  onAnnualYearChange,
  canViewAnnual = false,
  canEditAnnual = false,
  canCreateWorkOrder = false,
  onCreatePlannedAction,
  onUpdatePlannedAction,
  onCreateWorkOrderFromPlannedAction,
  onSetActionReminder,actionReminderOf,annualReminderFocus,
  subView = 'portfolio',
  onSubViewChange,
  canEdit = true,
  onSelectProject,
  onMoveProject,
  onSelectWorkOrder,
  onUpdateTask,
  onUpdateWorkOrder,
  onNewProject,
  onExportAnnualReport,
}) => {
  const [viewMode, setViewMode] = useViewMode('projects', 'list');
  const { profile, updateProfilePrefs } = useUserPrefs();
  const board = profile?.viewModes?.['projects-board'] === 'on';
  const savedTimelineStyle = profile?.viewModes?.['project-timeline-style'];
  const timelineStyle: 'interactive' | 'master' =
    savedTimelineStyle === 'master' ? 'master' : 'interactive';
  const setTimelineStyle = (next: 'interactive' | 'master') => {
    updateProfilePrefs({ viewModes: { 'project-timeline-style': next } });
  };
  const mineSelection = useState<string[]>([]);
  const teamSelection = useState<string[]>([]);
  const [calendarIds, setCalendarIds] = useState<string[]>([]);
  const calendarSelection = { ids: calendarIds, setIds: setCalendarIds };
  const calendarProjects = useMemo(() => projects.filter(p => calendarIds.includes(p.id)), [projects, calendarIds]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('active');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [localSubView, setLocalSubView] = useState<ProjectSection>(subView);
  const activeSubView = onSubViewChange ? subView : localSubView;
  const [listIds, setListIds] = activeSubView === 'portfolio' ? mineSelection : teamSelection;
  const setSubView = (next: ProjectSection) => {
    if (onSubViewChange) onSubViewChange(next);
    else setLocalSubView(next);
  };

  const propertyMap = useMemo(() => {
    return new Map(properties.map(p => [p.id, p]));
  }, [properties]);

  const matchingProjects = useMemo(() => {
    return projects.filter(p => {
      if (activeSubView === 'portfolio' && !isMyProject(p, activeUser)) return false;
      if (selectedPropertyId !== 'all' && p.propertyId !== selectedPropertyId) return false;
      if (selectedStatus === 'archived') {
        if (!p.archived) return false;
      } else if (selectedStatus === 'active') {
        if (p.archived || p.status === 'Avslutat') return false;
      } else if (selectedStatus !== 'all') {
        if (p.archived || p.status !== selectedStatus) return false;
      }
      if (selectedType !== 'all' && p.projectType !== selectedType) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const prop = propertyMap.get(p.propertyId);
        const matchName = p.name.toLowerCase().includes(q);
        const matchNum = p.projectNumber.toLowerCase().includes(q);
        const matchProp = prop?.name.toLowerCase().includes(q) || false;
        const matchLeader = p.projectLeader.toLowerCase().includes(q);
        if (!matchName && !matchNum && !matchProp && !matchLeader) return false;
      }
      return true;
    });
  }, [projects, activeSubView, activeUser, selectedPropertyId, selectedStatus, selectedType, searchQuery, propertyMap]);

  const filteredProjects = useMemo(() => listIds.length
    ? matchingProjects.filter(p => listIds.includes(p.id)) : matchingProjects, [matchingProjects, listIds]);

  const prjColumns = useMemo<TableColumnDef<Project>[]>(
    () => [
      {
        key: 'name',
        label: 'Projekt',
        sortValue: (p) => p.name,
        tdClassName: 'min-w-[10rem] max-w-[16rem]',
        render: (project) => {
          const property = propertyMap.get(project.propertyId);
          const lock = getRecordLockState(project);
          return (
            <>
              <div className="flex items-center gap-1.5 min-w-0">
                <p className="font-bold text-slate-900 group-hover:text-teal-700 break-words leading-snug" title={project.name}>
                  {project.name}
                </p>
                {lock.locked && lock.lockedBy && (
                  <span
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 whitespace-nowrap"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, transparent)',
                      borderColor: 'var(--ds-border)',
                      color: 'var(--ds-warn)',
                    }}
                    title={`Redigeras just nu av ${lock.lockedBy}`}
                  >
                    Jobbar nu: {lock.lockedBy}
                  </span>
                )}
              </div>
              <p className="font-mono text-[11px] text-slate-500 truncate">
                {project.projectNumber}
                <span className="sm:hidden font-sans">
                  {' '}· {property?.name || 'Okänd lokal'} · {project.status}
                </span>
              </p>
            </>
          );
        },
      },
      {
        key: 'property',
        label: 'Lokal & Typ',
        sortValue: (p) => propertyMap.get(p.propertyId)?.name || '',
        thClassName: 'hidden lg:table-cell',
        tdClassName: 'max-w-[10rem] hidden lg:table-cell',
        render: (project) => {
          const property = propertyMap.get(project.propertyId);
          return (
            <>
              <p className="font-semibold text-teal-800 truncate">{property?.name || 'Okänd lokal'}</p>
              <p className="text-[11px] text-slate-500">{project.projectType}</p>
            </>
          );
        },
      },
      {
        key: 'status',
        label: 'Status',
        sortValue: (p) => p.status,
        thClassName: 'hidden sm:table-cell',
        tdClassName: 'hidden sm:table-cell',
        render: (project) => {
          const statusStyle = getStatusBadgeClasses(project.status);
          return (
            <span className={`text-[11px] font-medium px-2 py-0.5 rounded border whitespace-nowrap ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}>
              {project.status}
            </span>
          );
        },
      },
      {
        key: 'progressPercent',
        label: 'Framsteg',
        sortValue: (p) => p.progressPercent || 0,
        thClassName: 'hidden xl:table-cell',
        tdClassName: 'hidden xl:table-cell',
        render: (project) => (
          <div className="flex items-center gap-2">
            <div className="w-12 bg-slate-100 rounded-full h-1.5 overflow-hidden">
              <div className="bg-teal-600 h-1.5 rounded-full" style={{ width: `${project.progressPercent}%` }} />
            </div>
            <span className="font-mono text-[11px] text-slate-600 tabular-nums">{project.progressPercent}%</span>
          </div>
        ),
      },
      {
        key: 'budgetTotalSek',
        label: 'Budget',
        align: 'right',
        sortValue: (p) => p.budgetTotalSek || 0,
        tdClassName: 'text-right font-mono tabular-nums whitespace-nowrap',
        render: (p) => p.budgetTotalSek > 0 ? formatSEK(p.budgetTotalSek) : '–',
      },
      {
        key: 'spentTotalSek',
        label: 'Utfall',
        align: 'right',
        sortValue: (p) => p.spentTotalSek || 0,
        tdClassName: 'text-right font-mono tabular-nums whitespace-nowrap',
        render: (p) => <span className={p.budgetTotalSek > 0 && p.spentTotalSek > p.budgetTotalSek ? 'text-rose-700 font-semibold' : undefined}>{formatSEK(p.spentTotalSek || 0)}</span>,
      },
      {
        key: 'endDate',
        label: 'Slutdatum',
        align: 'right',
        sortValue: (p) => p.endDate || '',
        thClassName: 'hidden sm:table-cell',
        tdClassName: 'text-right font-mono tabular-nums text-slate-500 hidden sm:table-cell whitespace-nowrap',
        render: (project) => formatDate(project.endDate),
      },
    ],
    [propertyMap]
  );

  const prjTable = useTablePrefs('prj', prjColumns, filteredProjects, { key: 'endDate', dir: 1 });

  const statusOptions: ProjectStatus[] = [
    'Planering',
    'Projektering',
    'Upphandling',
    'Genomförande',
    'Slutbesiktning',
    'Avslutat'
  ];

  const typeOptions: string[] = [...new Set([...PROJECT_TYPES, ...projects.map(p => p.projectType)])];

  return (
    <div className="space-y-6">
      {/* Top Header & Switcher + Actions */}
      <div className="ds-page-header">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Projekt</h1>

          <div className="ds-segmented ds-segmented-wrap" role="tablist" aria-label="Flikar i projekt">
            <button
              type="button"
              role="tab"
              aria-selected={activeSubView === 'portfolio'}
              data-active={activeSubView === 'portfolio' ? 'true' : 'false'}
              onClick={() => setSubView('portfolio')}
              title="Visa projekt där du är projektledare"
              className="ds-segmented-btn cursor-pointer"
            >
              <FolderKanban className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
              <span>Mina projekt</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubView === 'all'}
              data-active={activeSubView === 'all' ? 'true' : 'false'}
              onClick={() => setSubView('all')}
              title="Visa hela teamets projekt"
              className="ds-segmented-btn cursor-pointer"
            >
              <FolderKanban className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
              <span>Alla projekt</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubView === 'timeline'}
              data-active={activeSubView === 'timeline' ? 'true' : 'false'}
              onClick={() => setSubView('timeline')}
              title="Visa projektkalendern, tidslinje och milstolpar"
              className="ds-segmented-btn cursor-pointer"
            >
              <CalendarClock className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
              <span>Kalender</span>
            </button>
            {canViewAnnual && (
              <button
                type="button"
                role="tab"
                aria-selected={activeSubView === 'annual'}
                data-active={activeSubView === 'annual' ? 'true' : 'false'}
                onClick={() => setSubView('annual')}
                title="Visa årshjul kopplat till projekt"
                className="ds-segmented-btn cursor-pointer"
              >
                <CalendarDays className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                <span>Årshjul ({plannedActions.length})</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start md:self-auto">
          {onExportAnnualReport && activeSubView !== 'annual' && (
            <IconActionButton action="export"
              type="button"
              onClick={() => void onExportAnnualReport(annualYear)}
              title={`Exportera sammanställd årsrapport för ${annualYear} (projekt, årshjul och ekonomi) till PDF`}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-teal-700" />
              <span>Årsrapport PDF</span>
            </IconActionButton>
          )}
          {canEdit && (
            <IconActionButton action="add"
              onClick={onNewProject}
              title="Starta ett nytt fastighets- eller anpassningsprojekt"
              aria-label="Nytt projekt"
              className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </IconActionButton>
          )}
        </div>
      </div>

      {activeSubView === 'annual' && canViewAnnual ? (
        <AnnualWheel
          year={annualYear}
          onYearChange={onAnnualYearChange || (() => {})}
          actions={plannedActions}
          properties={properties}
          projects={projects}
          onSelectProject={onSelectProject}
          canEdit={canEditAnnual}
          canCreateWorkOrder={canCreateWorkOrder}
          onCreateAction={onCreatePlannedAction || (async () => {})}
          onUpdateAction={onUpdatePlannedAction || (async () => {})}
          onCreateWorkOrderFromAction={onCreateWorkOrderFromPlannedAction || (async () => {})}
          onSetActionReminder={onSetActionReminder}
          actionReminderOf={actionReminderOf}
          reminderFocus={annualReminderFocus}
          onExportAnnualReport={onExportAnnualReport}
        />
      ) : activeSubView === 'timeline' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="ds-segmented ds-segmented-wrap">
              <button
                type="button"
                onClick={() => setTimelineStyle('interactive')}
                title="Interaktiv Gantt (Uppgifter & Arbetsorder)"
                data-tooltip="Interaktiv Gantt (Uppgifter & Arbetsorder)"
                data-active={timelineStyle === 'interactive' ? 'true' : 'false'}
                className="ds-segmented-btn cursor-pointer"
              >
                Gantt
              </button>
              <button
                type="button"
                onClick={() => setTimelineStyle('master')}
                title="Årskalender & Månadsvy"
                data-tooltip="Årskalender & Månadsvy"
                data-active={timelineStyle === 'master' ? 'true' : 'false'}
                className="ds-segmented-btn cursor-pointer"
              >
                Års- &amp; månadsvy
              </button>
            </div>
          </div>

          {timelineStyle === 'interactive' && onUpdateTask ? (
            <>
            <ProjectPicker projects={projects} selection={calendarSelection} />
            <ProjectGanttInteractive
              projects={calendarProjects}
              properties={properties}
              tasks={tasks}
              workorders={workorders}
              canEdit={canEdit}
              onSelectProject={onSelectProject}
              onSelectWorkOrder={onSelectWorkOrder}
              onUpdateTask={onUpdateTask}
              onUpdateWorkOrder={onUpdateWorkOrder}
            />
            </>
          ) : (
            <MasterTimeline
              selection={calendarSelection}
              projects={projects}
              properties={properties}
              meetings={meetings}
              onSelectProject={onSelectProject}
            />
          )}
        </div>
      ) : (
        <>
      {/* Filter and Search Bar */}
      <div className="ds-card p-3.5">
        <div className="flex flex-col md:flex-row md:flex-wrap gap-3 items-stretch md:items-center justify-between">
          {/* Search Box */}
          <div className="relative flex-auto min-w-[11rem]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Sök projekt eller lokal…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-1.5 border border-slate-300 rounded-lg text-xs focus:outline-none focus:ring-2 focus:ring-teal-500 bg-white"
            />
          </div>

          {/* Quick Filters */}
          <div className="flex flex-wrap gap-2 items-center">
            {board && <button type="button" className="md:hidden ds-btn-secondary text-xs"
              aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
              Filter{[selectedPropertyId !== 'all', selectedType !== 'all', selectedStatus !== 'active', listIds.length > 0].filter(Boolean).length ? ' •' : ''}
            </button>}
            <div className={board && !filtersOpen ? 'hidden md:contents' : 'contents'}>
            <select
              value={selectedPropertyId}
              onChange={(e) => setSelectedPropertyId(e.target.value)}
              className="max-w-[9.5rem] truncate px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-700 cursor-pointer"
            >
              <option value="all">Alla lokaler ({properties.length})</option>
              {properties.map(p => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>

            <select
              value={selectedType}
              onChange={(e) => setSelectedType(e.target.value)}
              className="max-w-[9.5rem] truncate px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-700 cursor-pointer"
            >
              <option value="all">Alla typer</option>
              {typeOptions.map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>

            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="max-w-[9.5rem] truncate px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-700 cursor-pointer"
            >
              <option value="active">Aktiva projekt</option>
              <option value="Avslutat">Avslutade projekt</option>
              <option value="archived">Arkiverade projekt</option>
              <option value="all">Alla (inkl. avslutade &amp; arkiverade)</option>
              {statusOptions
                .filter((s) => s !== 'Avslutat')
                .map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
            </select>

            <ProjectPicker projects={matchingProjects} selection={{ ids: listIds, setIds: setListIds }} portfolio />
            {(listIds.length > 0 || selectedPropertyId !== 'all' || selectedStatus !== 'active' || selectedType !== 'all' || searchQuery) && (
              <IconActionButton action="reset"
                onClick={() => {
                  setListIds([]);
                  setSelectedPropertyId('all');
                  setSelectedStatus('active');
                  setSelectedType('all');
                  setSearchQuery('');
                }}
                title="Rensa aktiva filter"
                className="text-xs text-teal-700 hover:text-teal-900 font-medium px-2 py-1.5 cursor-pointer"
              >
                Återställ
              </IconActionButton>
            )}

            </div>
            <ResetColumnOrderButton
              visible={!board && viewMode === 'list' && prjTable.isReordered}
              onReset={prjTable.resetColOrder}
            />
            <span className="shrink-0"><ViewModeToggle mode={board ? 'board' : viewMode}
              onBoard={() => updateProfilePrefs({viewModes: {'projects-board':'on'}})}
              onChange={mode => {
                if (board) updateProfilePrefs({viewModes: {'projects-board':null}});
                setViewMode(mode);
              }} /></span>
          </div>
        </div>
      </div>

      {/* Projects List or Grid */}
      {filteredProjects.length === 0 ? (
        <div className="ds-empty-state">
          <span className="ds-empty-icon" aria-hidden="true">
            <Layers className="w-5 h-5" />
          </span>
          <h3 className="text-base font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
            Inga projekt matchar dina filter
          </h3>
          <p className="text-sm max-w-sm mx-auto" style={{ color: 'var(--ds-muted)' }}>
            Testa att rensa sökningen eller ändra fastighet/status för att se fler projekt.
          </p>
        </div>
      ) : board ? (
        <ProjectBoard projects={filteredProjects} properties={propertyMap} statuses={statusOptions}
          filter={selectedStatus} onOpen={onSelectProject} onMove={canEdit ? onMoveProject : undefined} />
      ) : viewMode === 'list' ? (
        <div className="ds-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                  {prjTable.orderedCols.map((col) => {
                    const hp = prjTable.getHeaderProps(col);
                    return (
                      <th
                        key={col.key}
                        draggable={hp.draggable}
                        title={hp.title}
                        aria-sort={hp['aria-sort']}
                        onClick={hp.onClick}
                        onDragStart={hp.onDragStart}
                        onDragOver={hp.onDragOver}
                        onDragLeave={hp.onDragLeave}
                        onDrop={hp.onDrop}
                        onDragEnd={hp.onDragEnd}
                        className={`py-2 px-2 group select-none ${
                          hp.canSort || hp.canDrag ? 'cursor-pointer hover:text-slate-800' : ''
                        } ${col.align === 'right' ? 'text-right' : ''} ${
                          hp.isDragOver ? 'bg-teal-50 border-l-2 border-teal-500' : ''
                        } ${col.thClassName || ''}`}
                      >
                        <SortableHeaderContent
                          label={col.label}
                          isSorted={hp.isSorted}
                          sortDir={hp.sortDir}
                          canSort={hp.canSort}
                          canDrag={hp.canDrag}
                        />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {prjTable.sortedRows.map((project) => (
                  <tr
                    key={project.id}
                    onClick={() => onSelectProject(project.id)}
                    title={`${project.projectNumber} · Projektledare: ${project.projectLeader}`}
                    className="hover:bg-slate-50/80 cursor-pointer group"
                  >
                    {prjTable.orderedCols.map((col) => (
                      <td key={col.key} className={`py-2 px-2 ${col.tdClassName || ''}`}>
                        {col.render(project)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 sm:gap-5">
          {filteredProjects.map(project => {
            const property = propertyMap.get(project.propertyId);
            const statusStyle = getStatusBadgeClasses(project.status);
            const budgetPercent = project.budgetTotalSek > 0 
              ? Math.min(100, Math.round((project.spentTotalSek / project.budgetTotalSek) * 100))
              : 0;

            const end = new Date(project.endDate).getTime();
            const now = Date.now();
            const remainingDays = Math.max(0, Math.round((end - now) / (1000 * 60 * 60 * 24)));

            return (
              <div
                key={project.id}
                onClick={() => onSelectProject(project.id)}
                title={`${project.projectNumber} · Projektledare: ${project.projectLeader} · ${formatDate(project.startDate)} – ${formatDate(project.endDate)}`}
                className="ds-card hover:border-[var(--ds-accent)] transition-colors p-3.5 sm:p-4 flex flex-col justify-between gap-2.5 cursor-pointer group"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-bold text-slate-900 group-hover:text-teal-700 transition-colors line-clamp-1">
                        {project.name}
                      </h3>
                      {(() => {
                        const lock = getRecordLockState(project);
                        return lock.locked && lock.lockedBy ? (
                          <span
                            className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 whitespace-nowrap"
                            style={{
                              backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, transparent)',
                              borderColor: 'var(--ds-border)',
                              color: 'var(--ds-warn)',
                            }}
                          >
                            Jobbar nu: {lock.lockedBy}
                          </span>
                        ) : null;
                      })()}
                    </div>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded border shrink-0 ${statusStyle.bg} ${statusStyle.text} ${statusStyle.border}`}>
                      {project.status}
                    </span>
                  </div>

                  <p className="text-xs font-medium text-teal-800 truncate">
                    {property?.name || 'Okänd lokal'} · {project.projectType}
                  </p>

                  {project.description && (
                    <p className="text-xs text-slate-500 line-clamp-2 leading-relaxed">
                      {project.description}
                    </p>
                  )}
                </div>

                <div className="space-y-2 pt-2.5 border-t border-slate-100">
                  <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                    <div
                      className="bg-teal-600 h-1.5 rounded-full transition-all duration-500"
                      style={{ width: `${project.progressPercent}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 tabular-nums">
                    <span>
                      {project.progressPercent}% · {remainingDays} d kvar
                    </span>
                    <span className="font-mono text-slate-700">
                      {formatSEK(project.spentTotalSek)} / {formatSEK(project.budgetTotalSek)}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
    </div>
  );
};
