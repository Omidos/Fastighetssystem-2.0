import { DetailDialogPanel } from './DetailDialogPanel.tsx';
import { LinkedReminderButton } from './LinkedReminderButton.tsx';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { 
  Project, 
  Property, 
  ProjectTask, 
  ProjectDocument, 
  ProjectMeeting,
  ProjectTemplate,
  DuplicateProjectOptions,
  WorkOrder,
  AppUser,
} from '../types/index.ts';
import { getStatusBadgeClasses, formatDate } from '../utils/formatters.ts';
import { getRecordLockState } from '../utils/omniIndexedDb.ts';
import { exportProjectReportPdf } from '../utils/pdfExport.ts';
import { ProjectOverviewTab } from './ProjectOverviewTab.tsx';
import { ProjectChecklistsTab } from './ProjectChecklistsTab.tsx';
import { TaskBoard } from './TaskBoard.tsx';
import { DocumentArchive } from './DocumentArchive.tsx';
import { MeetingProtocolManager } from './MeetingProtocolManager.tsx';
import { ProjectGanttInteractive } from './ProjectGanttInteractive.tsx';
import { 
  Layers, 
  CheckSquare, 
  FileText, 
  Users, 
  CalendarClock, 
  Building2, 
  Share2, 
  Archive,
  HardHat,
  BookmarkCheck,
  FolderPlus,
  Flag,
  CheckCircle2,
  Copy,
  ListChecks,
  MoreHorizontal,
  X
} from 'lucide-react';

interface ProjectDetailProps {
  project: Project;
  property?: Property;
  properties?: Property[];
  tasks: ProjectTask[];
  documents: ProjectDocument[];
  meetings: ProjectMeeting[];
  workorders?: WorkOrder[];
  users?: AppUser[];
  templates?: ProjectTemplate[];
  canEdit?: boolean;
  activeUserName?: string;
  onBack: () => void;
  onSetLinkedReminder?: () => void;
  linkedReminderAt?: string | null;
  onUpdateProject: (updates: Partial<Project>) => Promise<void>;
  onDeleteProject: (projectId: string) => Promise<void>;
  onDuplicateProject?: (projectId: string, options: DuplicateProjectOptions) => Promise<void>;
  onUpdateTask: (taskId: string, updates: Partial<ProjectTask>) => Promise<void>;
  onCreateTask: (task: Partial<ProjectTask>) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onCreateDocument: (doc: Partial<ProjectDocument>) => Promise<void>;
  onUpdateDocument: (docId: string, updates: Partial<ProjectDocument>) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onCreateMeeting: (meeting: Partial<ProjectMeeting>) => Promise<void>;
  onConvertActionToTask: (meetingId: string, actionItemId: string, assignedTo?: string, dueDate?: string) => Promise<void>;
  onSyncOutlook: (meetingId: string) => Promise<{ eventId: string; webLink: string }>;
  onOpenTeamsModal: () => void;
  onSaveAsTemplate?: (name: string, description: string) => Promise<void>;
  onApplyTemplate?: (templateId: string) => Promise<void>;
  onUpdateWorkOrder?: (id: string, updates: Partial<WorkOrder>) => Promise<void>;
  onSelectWorkOrder?: (woId: string) => void;
}

export const ProjectDetail: React.FC<ProjectDetailProps> = ({
  project,
  property,
  properties = [],
  tasks,
  documents,
  meetings,
  workorders = [],
  users = [],
  templates = [],
  canEdit = true,
  activeUserName = 'Lokalsamordnare',
  onBack,
  onSetLinkedReminder,
  linkedReminderAt,
  onUpdateProject,
  onDeleteProject,
  onDuplicateProject,
  onUpdateTask,
  onCreateTask,
  onDeleteTask,
  onCreateDocument,
  onUpdateDocument,
  onDeleteDocument,
  onCreateMeeting,
  onConvertActionToTask,
  onSyncOutlook,
  onOpenTeamsModal,
  onSaveAsTemplate,
  onApplyTemplate,
  onUpdateWorkOrder,
  onSelectWorkOrder,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'checklists' | 'gantt' | 'tasks' | 'documents' | 'meetings'>('overview');
  const [isSaveTemplateModalOpen, setIsSaveTemplateModalOpen] = useState(false);
  const [isApplyTemplateModalOpen, setIsApplyTemplateModalOpen] = useState(false);
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);
  const [duplicateName, setDuplicateName] = useState(`Kopia av ${project.name}`);
  const [duplicatePropertyId, setDuplicatePropertyId] = useState<string>(project.propertyId || '');
  const [dupCopyChecklists, setDupCopyChecklists] = useState(true);
  const [dupCopyMilestones, setDupCopyMilestones] = useState(true);
  const [dupCopyTasks, setDupCopyTasks] = useState(true);
  const [dupCopyContacts, setDupCopyContacts] = useState(false);
  const [isDuplicating, setIsDuplicating] = useState(false);
  const [templateName, setTemplateName] = useState(`Mall: ${project.name}`);
  const [templateDesc, setTemplateDesc] = useState(project.description || `Återanvändbar projektmall baserad på ${project.name}.`);
  const [selectedApplyTemplateId, setSelectedApplyTemplateId] = useState<string>(templates[0]?.id || '');
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [templateSavedSuccess, setTemplateSavedSuccess] = useState<string | null>(null);
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [archiveConfirmText, setArchiveConfirmText] = useState('');
  const [archiving, setArchiving] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Markera att aktuell användare jobbar med projektet (och släpp vid stängning)
  useEffect(() => {
    if (!canEdit || !activeUserName) return;
    const lock = getRecordLockState(project, activeUserName);
    if (lock.lockedByOther) return;
    let acquired = false;
    if (!lock.locked) {
      acquired = true;
      void onUpdateProject({
        lockedBy: activeUserName,
        lockedAt: new Date().toISOString(),
      }).catch(() => {});
    }
    return () => {
      if (acquired) {
        void onUpdateProject({ lockedBy: null, lockedAt: null }).catch(() => {});
      }
    };
  }, [project.id, canEdit, activeUserName]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (archiveModalOpen) {
        setArchiveModalOpen(false);
        setArchiveConfirmText('');
      } else if (isDuplicateModalOpen) {
        setIsDuplicateModalOpen(false);
      } else if (isSaveTemplateModalOpen || isApplyTemplateModalOpen) {
        setIsSaveTemplateModalOpen(false);
        setIsApplyTemplateModalOpen(false);
      } else {
        onBack();
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [archiveModalOpen, isDuplicateModalOpen, isSaveTemplateModalOpen, isApplyTemplateModalOpen, onBack]);

  const statusStyle = getStatusBadgeClasses(project.status);

  const handleDelete = async () => {
    await onDeleteProject(project.id);
    onBack();
  };

  const handleSaveAsTemplateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveAsTemplate || !templateName.trim()) return;
    setIsSavingTemplate(true);
    try {
      await onSaveAsTemplate(templateName.trim(), templateDesc.trim());
      setIsSaveTemplateModalOpen(false);
      setTemplateSavedSuccess(`Projektstrukturen har sparats som mallen "${templateName.trim()}"!`);
      setTimeout(() => setTemplateSavedSuccess(null), 5000);
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleApplyTemplateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onApplyTemplate || !selectedApplyTemplateId) return;
    setIsSavingTemplate(true);
    try {
      const tpl = templates.find(t => t.id === selectedApplyTemplateId);
      await onApplyTemplate(selectedApplyTemplateId);
      setIsApplyTemplateModalOpen(false);
      setTemplateSavedSuccess(`Mallen "${tpl?.name || 'Vald mall'}" har applicerats på projektet!`);
      setTimeout(() => setTemplateSavedSuccess(null), 5000);
    } finally {
      setIsSavingTemplate(false);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="ds-modal-backdrop z-[55]"
      role="dialog"
      aria-modal="true"
      aria-label={`${project.projectNumber} ${project.name}`}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onBack();
      }}
    >
      <DetailDialogPanel key={project.id} reserveHelpSpace helpTitle="Projekt" helpText="Projektkontakter och flytt visas först. Sekundära åtgärder finns under Mer; flikarna är ikoner med förklaring vid hovring.">
      <header className="ds-detail-dialog-header px-4 sm:px-5 pt-4 pb-3 space-y-3">
      {/* En ren rad: titel vänster, ikoner + Mer + kryss höger (? har egen plats längst ut) */}
      <div className="flex items-center justify-between gap-2 pb-1">
        <span className="text-sm font-semibold min-w-0 flex-1 truncate" style={{ color: 'var(--ds-ink-strong)' }} title={project.name}>
          {project.name}
          {(() => {
            const lock = getRecordLockState(project, activeUserName);
            return lock.locked && lock.lockedBy ? (
              <span className="inline-flex items-center ml-2 px-2 py-0.5 rounded text-xs font-semibold border align-middle"
                style={{ backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, transparent)', borderColor: 'var(--ds-border)', color: 'var(--ds-warn)' }}>
                Jobbar nu: {lock.lockedBy}
              </span>
            ) : null;
          })()}
        </span>
        <div className="flex items-center gap-1.5 shrink-0">
          <button type="button" onClick={() => exportProjectReportPdf({ project, property, tasks, documents, meetings })}
            className="ds-btn-secondary ds-icon-btn cursor-pointer" title="Exportera projektrapport till PDF"
            aria-label="Exportera projektrapport till PDF" data-tooltip="PDF-rapport" data-tooltip-align="right">
            <FileText className="w-4 h-4" aria-hidden="true" />
          </button>
          <div className="relative" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setMoreOpen(false); }}>
            <button type="button" onClick={() => setMoreOpen((v) => !v)} aria-haspopup="menu" aria-expanded={moreOpen}
              className="ds-btn-secondary inline-flex items-center gap-1 text-xs px-2.5 cursor-pointer" style={{ minHeight: 'var(--ds-ctl-h)' }}
              title="Fler åtgärder" data-tooltip="Mer" data-tooltip-align="right">
              <MoreHorizontal className="w-4 h-4" aria-hidden="true" /><span>Mer</span>
            </button>
            {moreOpen && (
              <div role="menu" aria-label="Fler projektåtgärder" className="absolute right-0 top-full mt-1 z-30 w-56 rounded-xl border p-1.5 shadow-lg"
                style={{ backgroundColor: 'var(--ds-surface-solid, var(--ds-modal-bg))', borderColor: 'var(--ds-border)' }}>
                {onSetLinkedReminder && !project.archived && (
                  <span className="[&_button]:w-full [&_button]:justify-start" onClick={() => setMoreOpen(false)}>
                    <LinkedReminderButton when={linkedReminderAt} onClick={onSetLinkedReminder} />
                  </span>
                )}
                {canEdit && onApplyTemplate && templates.length > 0 && (
                  <button type="button" className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-left cursor-pointer hover:bg-[var(--ds-surface-3)] rounded-lg" role="menuitem" onClick={() => { setMoreOpen(false); setSelectedApplyTemplateId(templates[0]?.id || ''); setIsApplyTemplateModalOpen(true); }}>
                    <FolderPlus className="w-4 h-4" aria-hidden="true" /><span>Applicera mall</span>
                  </button>
                )}
                {canEdit && onDuplicateProject && (
                  <button type="button" className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-left cursor-pointer hover:bg-[var(--ds-surface-3)] rounded-lg" role="menuitem" onClick={() => { setMoreOpen(false); setDuplicateName(`Kopia av ${project.name}`); setDuplicatePropertyId(project.propertyId || properties[0]?.id || ''); setIsDuplicateModalOpen(true); }}>
                    <Copy className="w-4 h-4" aria-hidden="true" /><span>Duplicera</span>
                  </button>
                )}
                {canEdit && onSaveAsTemplate && (
                  <button type="button" className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-left cursor-pointer hover:bg-[var(--ds-surface-3)] rounded-lg" role="menuitem" onClick={() => { setMoreOpen(false); setTemplateName(`Mall: ${project.name}`); setTemplateDesc(project.description || `Återanvändbar projektmall baserad på ${project.name}.`); setIsSaveTemplateModalOpen(true); }}>
                    <BookmarkCheck className="w-4 h-4" aria-hidden="true" /><span>Spara mall</span>
                  </button>
                )}
                {canEdit && (
                  <button type="button" className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-left cursor-pointer hover:bg-[var(--ds-surface-3)] rounded-lg" role="menuitem" onClick={async () => { setMoreOpen(false); if (project.archived) { await onUpdateProject({ archived: false, archivedAt: undefined }); } else { setArchiveConfirmText(''); setArchiveModalOpen(true); } }}>
                    <Archive className="w-4 h-4" style={{ color: 'var(--ds-warn)' }} aria-hidden="true" />
                    <span>{project.archived ? 'Återställ projekt' : 'Arkivera projekt'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
          <button type="button" onClick={onBack} className="ds-btn-secondary ds-icon-btn cursor-pointer"
            title="Stäng projekt" aria-label="Stäng projekt" data-tooltip="Stäng" data-tooltip-align="right">
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Feedback Banner when Template is Saved or Applied */}
      {templateSavedSuccess && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 px-4 py-3 rounded-xl flex items-center justify-between text-xs shadow-2xs">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{templateSavedSuccess}</span>
          </div>
          <button
            onClick={() => setTemplateSavedSuccess(null)}
            className="text-emerald-700 hover:text-emerald-950 p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div className="ds-detail-tabs ds-detail-tabs--compact" role="group" aria-label="Flikar på projektkortet">
        {([
          ['overview', 'Översikt', Layers, 0],
          ['checklists', 'Checklistor', ListChecks, (project.checklists || []).reduce((n, c) => n + (c.items?.length || 0), 0)],
          ['gantt', 'Gantt', CalendarClock, 0],
          ['tasks', 'Uppgifter', CheckSquare, tasks.length],
          ['documents', 'Ritningar', FileText, documents.length],
          ['meetings', 'Möten', Users, meetings.length],
        ] as const).map(([key, label, Icon, count]) => (
          <button key={key} type="button" className="ds-detail-tab" aria-pressed={activeTab === key} aria-label={label} title={label} data-tooltip={label} onClick={() => setActiveTab(key)}>
            <Icon className="w-4 h-4" aria-hidden="true" /><span>{label}</span>
            {count > 0 && <span className="ds-detail-tab-count">{count}</span>}
          </button>
        ))}
      </div>
      </header>
      <div key={activeTab} className="ds-detail-dialog-body p-4 sm:p-5" tabIndex={0} aria-label="Projektinnehåll">
        {activeTab === 'overview' && (
          <ProjectOverviewTab
            users={users}
            project={project}
            property={property}
            properties={properties}
            tasks={tasks}
            workorders={workorders}
            meetings={meetings}
            documentsCount={documents.length}
            canEdit={canEdit}
            activeUserName={activeUserName}
            onUpdateProject={onUpdateProject}
            onUpdateTask={onUpdateTask}
            onSelectWorkOrder={onSelectWorkOrder}
            onSwitchTab={setActiveTab}
            onOpenTeamsModal={onOpenTeamsModal}
          />
        )}

        {activeTab === 'checklists' && (
          <ProjectChecklistsTab
            project={project}
            templates={templates}
            canEdit={canEdit}
            activeUserName={activeUserName}
            onUpdateProject={onUpdateProject}
          />
        )}

        {activeTab === 'gantt' && (
          <ProjectGanttInteractive
            projects={[project]}
            properties={property ? [property] : []}
            tasks={tasks}
            workorders={workorders}
            singleProjectId={project.id}
            canEdit={canEdit}
            onSelectWorkOrder={onSelectWorkOrder}
            onUpdateTask={onUpdateTask}
            onUpdateWorkOrder={onUpdateWorkOrder}
            onToggleMilestone={async (_pid, milestoneId) => {
              if (!canEdit) return;
              const updatedMilestones = project.milestones.map((m) =>
                m.id === milestoneId ? { ...m, completed: !m.completed } : m
              );
              await onUpdateProject({ milestones: updatedMilestones });
            }}
          />
        )}

        {activeTab === 'tasks' && (
          <TaskBoard
            tasks={tasks}
            projectId={project.id}
            workorders={workorders}
            users={users}
            canEdit={canEdit}
            onUpdateTask={onUpdateTask}
            onCreateTask={onCreateTask}
            onDeleteTask={onDeleteTask}
            onSelectWorkOrder={onSelectWorkOrder}
          />
        )}

        {activeTab === 'documents' && (
          <DocumentArchive
            documents={documents}
            projectId={project.id}
            projectName={project.name}
            canEdit={canEdit}
            onCreateDocument={onCreateDocument}
            onUpdateDocument={onUpdateDocument}
            onDeleteDocument={onDeleteDocument}
          />
        )}

        {activeTab === 'meetings' && (
          <MeetingProtocolManager
            meetings={meetings}
            activeUserName={activeUserName}
            projectId={project.id}
            projectName={project.name}
            canEdit={canEdit}
            onCreateMeeting={onCreateMeeting}
            onConvertActionToTask={onConvertActionToTask}
            onSyncOutlook={onSyncOutlook}
          />
        )}
      </div>

      {/* Modal: Save Current Project as Template */}
      {isSaveTemplateModalOpen && typeof document !== 'undefined' && createPortal(
        <div className="ds-modal-backdrop">
          <div className="ds-modal-panel ds-form-dialog max-w-lg w-full overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700">
                  <BookmarkCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Spara projekt som mall</h3>
                  <p className="text-xs text-slate-500">Extrahera faser, uppgifter och dokument till en återanvändbar mall.</p>
                </div>
              </div>
              <button
                onClick={() => setIsSaveTemplateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAsTemplateSubmit} className="space-y-4">
              <div className="grid grid-cols-3 gap-2.5 text-center text-xs bg-slate-50 p-3 rounded-xl border border-slate-200">
                <div>
                  <span className="block text-base font-extrabold text-amber-600">{project.milestones.length}</span>
                  <span className="text-[11px] text-slate-600 font-medium">Faser / Milstolpar</span>
                </div>
                <div>
                  <span className="block text-base font-extrabold text-teal-700">{tasks.length}</span>
                  <span className="text-[11px] text-slate-600 font-medium">Kanban-uppgifter</span>
                </div>
                <div>
                  <span className="block text-base font-extrabold text-indigo-700">{documents.length}</span>
                  <span className="text-[11px] text-slate-600 font-medium">Standarddokument</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Mallens namn *</label>
                <input
                  type="text"
                  required
                  value={templateName}
                  onChange={(e) => setTemplateName(e.target.value)}
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Beskrivning av mallen</label>
                <textarea
                  rows={3}
                  value={templateDesc}
                  onChange={(e) => setTemplateDesc(e.target.value)}
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
                />
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={isSavingTemplate}
                  className="ds-btn-primary cursor-pointer"
                >
                  {isSavingTemplate ? 'Sparar...' : 'Spara'}
                </button>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}

      {/* Modal: Apply Existing Template to Current Project */}
      {isApplyTemplateModalOpen && typeof document !== 'undefined' && createPortal(
        <div className="ds-modal-backdrop">
          <div className="ds-modal-panel ds-form-dialog max-w-lg w-full overflow-y-auto p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center text-teal-700">
                  <FolderPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Applicera projektmall på projekt</h3>
                  <p className="text-xs text-slate-500">Lägger till mallens faser, Kanban-uppgifter och standardritningar i detta projekt.</p>
                </div>
              </div>
              <button
                onClick={() => setIsApplyTemplateModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleApplyTemplateSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Välj projektmall</label>
                <select
                  value={selectedApplyTemplateId}
                  onChange={(e) => setSelectedApplyTemplateId(e.target.value)}
                  className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white font-medium"
                >
                  {templates.map(tpl => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name} ({tpl.phases.length} faser, {tpl.tasks.length} uppgifter, {tpl.standardDocuments.length} dok)
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const tpl = templates.find(t => t.id === selectedApplyTemplateId);
                if (!tpl) return null;
                return (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-xs">
                    <p className="font-bold text-slate-900">{tpl.name}</p>
                    <p className="text-slate-600 text-[11px]">{tpl.description}</p>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] font-semibold text-teal-800 pt-1">
                      <span>+ {(tpl.checklists || []).length} checklistor ({(tpl.checklists || []).reduce((s, c) => s + (c.items?.length || 0), 0)} punkter)</span>
                      <span>•</span>
                      <span>+ {tpl.phases.length} milstolpar</span>
                      <span>•</span>
                      <span>+ {tpl.tasks.length} uppgifter</span>
                      <span>•</span>
                      <span>+ {tpl.standardDocuments.length} dokument</span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={isSavingTemplate}
                  className="ds-btn-primary cursor-pointer"
                >
                  {isSavingTemplate ? 'Applicerar...' : 'Applicera'}
                </button>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}
      {/* Modal: Duplicera projekt med nytt namn eller spara som mall */}
      {isDuplicateModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Duplicera projekt"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !isDuplicating) setIsDuplicateModalOpen(false);
            }}
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!onDuplicateProject || !duplicateName.trim()) return;
                setIsDuplicating(true);
                try {
                  await onDuplicateProject(project.id, {
                    name: duplicateName.trim(),
                    propertyId: duplicatePropertyId || project.propertyId,
                    copyChecklists: dupCopyChecklists,
                    copyMilestones: dupCopyMilestones,
                    copyTasks: dupCopyTasks,
                    copyContacts: dupCopyContacts,
                  });
                  setIsDuplicateModalOpen(false);
                } finally {
                  setIsDuplicating(false);
                }
              }}
              className="ds-modal-panel max-w-lg"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <h2 className="text-base font-bold truncate">Duplicera projekt</h2>
                <button
                  type="button"
                  onClick={() => !isDuplicating && setIsDuplicateModalOpen(false)}
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  aria-label="Stäng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-4 text-xs">
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Nytt projektnamn *
                  </label>
                  <input
                    type="text"
                    required
                    value={duplicateName}
                    onChange={(e) => setDuplicateName(e.target.value)}
                    autoFocus
                    className="ds-input w-full text-xs"
                  />
                </div>

                {properties.length > 0 && (
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      Fastighet / Lokal
                    </label>
                    <select
                      value={duplicatePropertyId}
                      onChange={(e) => setDuplicatePropertyId(e.target.value)}
                      className="ds-input w-full text-xs"
                    >
                      {properties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.objectNo ? `${p.objectNo} · ` : ''}{p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="space-y-2 pt-1">
                  <span className="block text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>
                    Vad ska kopieras? (avbockningar &amp; status nollställs)
                  </span>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dupCopyChecklists}
                      onChange={(e) => setDupCopyChecklists(e.target.checked)}
                    />
                    <span>Checklistor ({(project.checklists || []).length} st)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dupCopyMilestones}
                      onChange={(e) => setDupCopyMilestones(e.target.checked)}
                    />
                    <span>Milstolpar ({project.milestones.length} st)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dupCopyTasks}
                      onChange={(e) => setDupCopyTasks(e.target.checked)}
                    />
                    <span>Kanban-uppgifter ({tasks.length} st)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dupCopyContacts}
                      onChange={(e) => setDupCopyContacts(e.target.checked)}
                    />
                    <span>Projektkontakter ({(project.contacts || []).length} st)</span>
                  </label>
                </div>

                {onSaveAsTemplate && (
                  <div className="pt-2 border-t flex items-center justify-between" style={{ borderColor: 'var(--ds-border-soft)' }}>
                    <span style={{ color: 'var(--ds-muted)' }}>Vill du återanvända strukturen flera gånger?</span>
                    <button
                      type="button"
                      onClick={() => {
                        setIsDuplicateModalOpen(false);
                        setTemplateName(`Mall: ${project.name}`);
                        setTemplateDesc(project.description || `Återanvändbar projektmall baserad på ${project.name}.`);
                        setIsSaveTemplateModalOpen(true);
                      }}
                      className="text-teal-700 hover:text-teal-900 font-semibold underline cursor-pointer"
                    >
                      Spara som mall istället
                    </button>
                  </div>
                )}
              </div>
              <div
                className="px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <button
                  type="submit"
                  disabled={isDuplicating || !duplicateName.trim()}
                  className="ds-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{isDuplicating ? 'Duplicerar...' : 'Duplicera projekt'}</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Modal: Bekräfta arkivering av projekt (kräver att användaren skriver "Arkivera") */}
      {archiveModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Arkivera projekt"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !archiving) setArchiveModalOpen(false);
            }}
          >
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (archiveConfirmText.trim().toLowerCase() !== 'arkivera') return;
                setArchiving(true);
                try {
                  await onUpdateProject({
                    archived: true,
                    archivedAt: new Date().toISOString(),
                    lockedBy: null,
                    lockedAt: null,
                  });
                  setArchiveModalOpen(false);
                  onBack();
                } finally {
                  setArchiving(false);
                }
              }}
              className="ds-modal-panel max-w-md"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <h2 className="text-base font-bold truncate">Arkivera projekt</h2>
                <button
                  type="button"
                  onClick={() => !archiving && setArchiveModalOpen(false)}
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  aria-label="Stäng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-5 space-y-3 text-xs">
                <p style={{ color: 'var(--ds-ink)' }}>
                  Är du säker på att du vill arkivera projektet <strong>{project.name}</strong>? Inget raderas — projektet och alla handlingar sparas i arkivet och kan återställas när som helst.
                </p>
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Skriv <span className="font-mono font-bold">Arkivera</span> för att bekräfta
                  </label>
                  <input
                    type="text"
                    value={archiveConfirmText}
                    onChange={(e) => setArchiveConfirmText(e.target.value)}
                    placeholder="Arkivera"
                    autoFocus
                    className="ds-input w-full text-xs"
                  />
                </div>
              </div>
              <div
                className="px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <button
                  type="submit"
                  disabled={archiving || archiveConfirmText.trim().toLowerCase() !== 'arkivera'}
                  className="ds-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>{archiving ? 'Arkiverar...' : 'Arkivera projekt'}</span>
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}
      </DetailDialogPanel>
    </div>,
    document.body
  );
};





