import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import { TeamsBrandIcon } from '../utils/sideWindowShare.tsx';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Project,
  ProjectContact,
  ProjectMeeting,
  ProjectRelocation,
  ProjectTask,
  Property,
  ProjectStatus,
  WorkOrder,
  WorkOrderLogEntry,
  AppUser,
} from '../types/index.ts';
import { formatSEK, formatDate } from '../utils/formatters.ts';
import { StageTimeline, StageTimelineItem } from './StageTimeline.tsx';
import { EntityFilesPanel } from './EntityFilesPanel.tsx';
import { EntityActivityPanel } from './EntityActivityPanel.tsx';
import { ProjectModulePanel } from './ProjectModulePanel.tsx';
import { ProjectTeamPanel } from './ProjectTeamPanel.tsx';
import { isFeatureVisible } from '../utils/projectTypes.ts';
import {
  Building2,
  Calendar,
  User,
  Mail,
  Phone,
  CheckCircle2,
  Circle,
  BarChart2,
  Save,
  Pencil,
  Play,
  Plus,
  Trash2,
  ArrowRightLeft,
  ArrowRight,
  Flag,
  ListChecks,
  CheckSquare,
  Users,
  FileText,
  Wrench,
  X,
} from 'lucide-react';

type ProjectDetailTabKey =
  | 'overview'
  | 'checklists'
  | 'gantt'
  | 'tasks'
  | 'documents'
  | 'meetings';

interface ProjectOverviewTabProps {
  project: Project;
  property?: Property;
  properties?: Property[];
  tasks?: ProjectTask[];
  workorders?: WorkOrder[];
  meetings?: ProjectMeeting[];
  documentsCount?: number;
  users?: AppUser[];
  canEdit?: boolean;
  activeUserName?: string;
  onUpdateProject: (updates: Partial<Project>) => Promise<void>;
  onUpdateTask?: (taskId: string, updates: Partial<ProjectTask>) => Promise<void>;
  onSelectWorkOrder?: (woId: string) => void;
  onSwitchTab?: (tab: ProjectDetailTabKey) => void;
  onOpenTeamsModal: () => void;
}

function makeProjectLog(by: string, text: string): WorkOrderLogEntry {
  return {
    id: `plog-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString().slice(0, 16),
    by: by || 'Lokalsamordnare',
    text,
  };
}

export const ProjectOverviewTab: React.FC<ProjectOverviewTabProps> = ({
  project,
  property,
  properties = [],
  tasks = [],
  workorders = [],
  meetings = [],
  documentsCount = 0,
  users = [],
  canEdit = true,
  activeUserName = 'Lokalsamordnare',
  onUpdateProject,
  onUpdateTask,
  onSelectWorkOrder,
  onSwitchTab,
  onOpenTeamsModal,
}) => {
  const [progress, setProgress] = useState(project.progressPercent);
  const [status, setStatus] = useState<ProjectStatus>(project.status);
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  // Inline budget editor (add budget later if 0 or edit anytime)
  const [isEditingBudget, setIsEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<string>(
    project.budgetTotalSek > 0 ? String(project.budgetTotalSek) : ''
  );
  const [isSavingBudget, setIsSavingBudget] = useState(false);

  // Project contacts & relocation modals
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [cName, setCName] = useState('');
  const [cRole, setCRole] = useState('');
  const [cOrg, setCOrg] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cEmail, setCEmail] = useState('');

  const [relocModalOpen, setRelocModalOpen] = useState(false);
  const [rFrom, setRFrom] = useState('');
  const [rTo, setRTo] = useState(property?.address || project.name);
  const [rResp, setRResp] = useState('');
  const [rDismantle, setRDismantle] = useState(false);
  const [rNotes, setRNotes] = useState('');

  useEffect(() => {
    setRTo(property?.address || project.name);
  }, [project.id, project.name, property?.address]);

  const handleAddContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) return;
    const nextContact: ProjectContact = {
      id: `pc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cName.trim(),
      role: cRole.trim() || undefined,
      organization: cOrg.trim() || undefined,
      phone: cPhone.trim() || undefined,
      email: cEmail.trim() || undefined,
    };
    await onUpdateProject({ contacts: [...(project.contacts || []), nextContact] });
    setCName('');
    setCRole('');
    setCOrg('');
    setCPhone('');
    setCEmail('');
    setContactModalOpen(false);
  };

  const handleDeleteContact = async (id: string) => {
    await onUpdateProject({
      contacts: (project.contacts || []).filter((c) => c.id !== id),
    });
  };

  const handleAddRelocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rFrom.trim() || !rTo.trim()) return;
    const nextReloc: ProjectRelocation = {
      id: `pr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      fromAddress: rFrom.trim(),
      toAddress: rTo.trim(),
      responsibility: rResp.trim() || undefined,
      dismantle: rDismantle,
      notes: rNotes.trim() || undefined,
    };
    await onUpdateProject({ relocations: [...(project.relocations || []), nextReloc] });
    setRFrom('');
    setRResp('');
    setRDismantle(false);
    setRNotes('');
    setRelocModalOpen(false);
  };

  const handleDeleteRelocation = async (id: string) => {
    await onUpdateProject({
      relocations: (project.relocations || []).filter((r) => r.id !== id),
    });
  };

  // Start project modal (Planning -> active phase -> Beställt in Beställningslista)
  const [startModalOpen, setStartModalOpen] = useState(false);
  const [startPhase, setStartPhase] = useState<ProjectStatus>('Genomförande');
  const [startBudgetDraft, setStartBudgetDraft] = useState<string>(
    project.budgetTotalSek > 0 ? String(project.budgetTotalSek) : ''
  );
  const [isStarting, setIsStarting] = useState(false);

  // Finish project modal (Avslutat + actual costs spentTotalSek -> Klart in Beställningslista)
  const [finishModalOpen, setFinishModalOpen] = useState(false);
  const [finishConfirmed, setFinishConfirmed] = useState(false);
  const [phaseSaving, setPhaseSaving] = useState(false);
  const [phaseError, setPhaseError] = useState('');

  useEffect(() => {
    if (!contactModalOpen && !relocModalOpen && !startModalOpen && !finishModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setContactModalOpen(false);
        setRelocModalOpen(false);
        setStartModalOpen(false);
        setFinishModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [contactModalOpen, relocModalOpen, startModalOpen, finishModalOpen]);
  const [actualCostDraft, setActualCostDraft] = useState('');
  const [finishBudgetDraft, setFinishBudgetDraft] = useState<string>(
    project.budgetTotalSek > 0 ? String(project.budgetTotalSek) : ''
  );
  const [isFinishing, setIsFinishing] = useState(false);

  useEffect(() => {
    setProgress(project.progressPercent);
    setStatus(project.status);
    setBudgetDraft(project.budgetTotalSek > 0 ? String(project.budgetTotalSek) : '');
    setIsEditingBudget(false);
  }, [project.id, project.progressPercent, project.status, project.budgetTotalSek]);

  useEffect(() => { setFinishModalOpen(false); setPhaseError(''); }, [project.id]);

  const showConfirmation = (msg: string) => {
    setSaveMessage(msg);
    setTimeout(() => setSaveMessage(null), 4500);
  };

  const withLog = (text: string): WorkOrderLogEntry[] => [
    makeProjectLog(activeUserName, text),
    ...(project.logs || []),
  ];

  const appendProjectLog = async (text: string) => {
    await onUpdateProject({ logs: withLog(text) });
  };

  const handleSaveProgress = async () => {
    if (!canEdit || isSaving || progress === project.progressPercent) return;
    setIsSaving(true);
    try {
      await onUpdateProject({ progressPercent: Number(progress), logs: withLog('Uppdaterade framdrift till ' + progress + ' %.') });
      showConfirmation('Framdriften har sparats.');
    } finally { setIsSaving(false); }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const nextBudget = Math.max(0, Number(budgetDraft) || 0);
    setIsSavingBudget(true);
    try {
      await onUpdateProject({
        budgetTotalSek: nextBudget,
        logs: withLog(`Uppdaterade projektbudget till ${formatSEK(nextBudget)}.`),
      });
      setIsEditingBudget(false);
      showConfirmation(
        project.status !== 'Planering' && nextBudget > 0
          ? 'Projektbudget sparad och synkad till Beställningslistan (Beställt).'
          : 'Projektbudget sparad.'
      );
    } finally {
      setIsSavingBudget(false);
    }
  };

  const openStartProjectModal = () => {
    setStartPhase('Genomförande');
    setStartBudgetDraft(project.budgetTotalSek > 0 ? String(project.budgetTotalSek) : '');
    setStartModalOpen(true);
  };

  const handleStartProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setIsStarting(true);
    try {
      const nextBudget =
        startBudgetDraft.trim() !== ''
          ? Math.max(0, Number(startBudgetDraft) || 0)
          : project.budgetTotalSek;
      await onUpdateProject({
        status: startPhase,
        budgetTotalSek: nextBudget,
        progressPercent: Math.max(project.progressPercent, 10),
        logs: withLog(
          `Startade projektet i fas ${startPhase}${nextBudget > 0 ? ` med budget ${formatSEK(nextBudget)}` : ''}.`
        ),
      });
      setStartModalOpen(false);
      showConfirmation(
        nextBudget > 0
          ? `Projektet har startats (${startPhase}) och lagts i Beställningslistan med status Beställt.`
          : `Projektet har startats (${startPhase}). Lägg till budget för att synka till Beställningslistan.`
      );
    } finally {
      setIsStarting(false);
    }
  };
  const openFinishProjectModal = () => {
    setFinishConfirmed(false);
    setActualCostDraft(project.spentTotalSek > 0 ? String(project.spentTotalSek) : '');
    setFinishBudgetDraft(project.budgetTotalSek > 0 ? String(project.budgetTotalSek) : '');
    setFinishModalOpen(true);
  };

  const handleFinishProjectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || isFinishing || !finishConfirmed || project.status === 'Avslutat' || !actualCostDraft.trim()) return;
    const actualCost = Number(actualCostDraft);
    if (!Number.isFinite(actualCost) || actualCost < 0) return;
    const updatedBudget =
      project.budgetTotalSek <= 0 && finishBudgetDraft.trim() !== ''
        ? Math.max(0, Number(finishBudgetDraft) || 0)
        : undefined;
    setIsFinishing(true);
    try {
      await onUpdateProject({
        status: 'Avslutat',
        spentTotalSek: actualCost,
        progressPercent: 100,
        ...(updatedBudget !== undefined ? { budgetTotalSek: updatedBudget } : {}),
        logs: withLog(`Avslutade projektet med faktisk kostnad ${formatSEK(actualCost)}.`),
      });
      setFinishModalOpen(false);
      showConfirmation(
        `Projektet är avslutat med faktisk kostnad ${formatSEK(actualCost)} — Beställningslistan visar nu Klart.`
      );
    } finally {
      setIsFinishing(false);
    }
  };

  const handleToggleMilestone = async (milestoneId: string) => {
    if (!canEdit) return;
    const target = project.milestones.find((m) => m.id === milestoneId);
    const updated = project.milestones.map((m) =>
      m.id === milestoneId ? { ...m, completed: !m.completed } : m
    );
    await onUpdateProject({
      milestones: updated,
      ...(target
        ? {
            logs: withLog(
              `${!target.completed ? 'Markerade milstolpe klar' : 'Öppnade milstolpe igen'}: "${target.title}".`
            ),
          }
        : {}),
    });
  };

  const savePhase = async () => {
    if (!canEdit || phaseSaving || status === project.status || status === 'Avslutat') return;
    setPhaseSaving(true);
    setPhaseError('');
    try {
      await onUpdateProject({ status, logs: withLog('Bytte projektfas till ' + status + '.') });
      showConfirmation('Projektfasen har sparats.');
    } catch (error) {
      setPhaseError(error instanceof Error ? error.message : 'Projektfasen kunde inte sparas.');
    } finally { setPhaseSaving(false); }
  };

  const budgetRemaining = project.budgetTotalSek - project.spentTotalSek;
  const burnPercent =
    project.budgetTotalSek > 0
      ? Math.round((project.spentTotalSek / project.budgetTotalSek) * 100)
      : 0;

  const ledgerStatusText =
    project.status === 'Avslutat' && project.spentTotalSek > 0
      ? `Beställningslista: Klart (${formatSEK(project.spentTotalSek)} faktisk kostnad)`
      : project.status !== 'Planering' && project.budgetTotalSek > 0
      ? `Beställningslista: Beställt (${formatSEK(project.budgetTotalSek)} budget)`
      : project.status === 'Planering'
      ? 'Planeringsfas — hamnar i Beställningslistan som Beställt när projektet startar'
      : 'Ingen budget — lägg till budget för att synka till Beställningslistan';

  const completedMilestones = project.milestones.filter((m) => m.completed).length;
  const nextMilestone = [...project.milestones]
    .filter((m) => !m.completed)
    .sort((a, b) => (a.targetDate || '9999-12-31').localeCompare(b.targetDate || '9999-12-31'))[0];

  const allChecklistItems = (project.checklists || []).flatMap((cl) =>
    (cl.items || []).map((item) => ({ checklistId: cl.id, checklistName: cl.name, item }))
  );
  const doneChecklistCount = allChecklistItems.filter((entry) => entry.item.done).length;
  const openChecklistEntries = allChecklistItems.filter((entry) => !entry.item.done).slice(0, 3);

  const priorityRank = (priority: ProjectTask['priority']) =>
    priority === 'Kritisk' ? 0 : priority === 'Hög' ? 1 : priority === 'Medium' ? 2 : 3;
  const openTasks = [...tasks]
    .filter((t) => t.status !== 'Klart')
    .sort((a, b) => {
      const dateCmp = (a.dueDate || '9999-12-31').localeCompare(b.dueDate || '9999-12-31');
      if (dateCmp !== 0) return dateCmp;
      return priorityRank(a.priority) - priorityRank(b.priority);
    });
  const doneTasksCount = tasks.length - openTasks.length;

  const openLinkedWorkOrders = workorders.filter(
    (w) => w.projectId === project.id && w.status !== 'Klart' && w.status !== 'Stängd'
  );

  const latestMeeting = [...meetings].sort((a, b) =>
    (b.meetingDate || '').localeCompare(a.meetingDate || '')
  )[0];
  const openMeetingActions = (latestMeeting?.actionItems || []).filter(
    (a) => !a.convertedToTaskId
  ).length;

  const todayIso = new Date().toISOString().slice(0, 10);

  const handleQuickCompleteTask = async (task: ProjectTask) => {
    if (!canEdit || !onUpdateTask || completingTaskId) return;
    setCompletingTaskId(task.id);
    try {
      await onUpdateTask(task.id, { status: 'Klart' });
      showConfirmation(`Markerade uppgiften "${task.title}" som klar.`);
    } finally {
      setCompletingTaskId(null);
    }
  };

  const handleQuickToggleChecklistItem = async (checklistId: string, itemId: string) => {
    if (!canEdit) return;
    const nowIso = new Date().toISOString();
    const updatedChecklists = (project.checklists || []).map((cl) =>
      cl.id !== checklistId
        ? cl
        : {
            ...cl,
            updatedAt: nowIso,
            items: (cl.items || []).map((it) =>
              it.id !== itemId
                ? it
                : { ...it, done: !it.done, doneAt: !it.done ? nowIso : null, doneBy: !it.done ? activeUserName : null }
            ),
          }
    );
    await onUpdateProject({ checklists: updatedChecklists });
  };

  const projectStages: StageTimelineItem[] = [
    {
      id: 'Planering',
      label: 'Planering',
      description: 'Förstudie, behovsanalys och initial budget.',
      dateLabel: project.startDate || undefined,
      metaRows: [
        { label: 'Projektnummer', value: project.projectNumber },
        { label: 'Projekttyp', value: project.projectType },
        {
          label: 'Totalbudget',
          value: project.budgetTotalSek > 0 ? formatSEK(project.budgetTotalSek) : 'Ej angiven',
        },
      ],
    },
    {
      id: 'Projektering',
      label: 'Projektering',
      description: 'Bygghandlingar, ritningar och verksamhetssamråd.',
      metaRows: property
        ? [
            { label: 'Fastighet', value: property.name },
            { label: 'Lokalarea', value: `${property.totalAreaM2} m²` },
          ]
        : undefined,
    },
    {
      id: 'Upphandling',
      label: 'Upphandling',
      description: 'Avrop, anbud och leverantörsbeställningar.',
      metaRows: [
        {
          label: 'Ekonomisynk',
          value:
            project.status === 'Avslutat'
              ? 'Klart'
              : project.status !== 'Planering' && project.budgetTotalSek > 0
              ? 'Beställt'
              : 'Planering',
        },
      ],
    },
    {
      id: 'Genomförande',
      label: 'Genomförande',
      description: 'Utförande på plats och uppföljning av milstolpar.',
      dateLabel: `${project.progressPercent}%`,
      checkpoints: project.milestones.map((ms) => ({
        id: ms.id,
        text: ms.title,
        done: ms.completed,
        meta: `${formatDate(ms.targetDate)}${ms.isCriticalPath ? ' · Kritisk linje' : ''}`,
        onToggle: () => handleToggleMilestone(ms.id),
      })),
    },
    {
      id: 'Slutbesiktning',
      label: 'Slutbesiktning',
      description: 'Besiktning, vårdhygienisk kontroll och överlämning.',
      dateLabel: project.endDate || undefined,
    },
    {
      id: 'Avslutat',
      label: 'Avslutat',
      description: 'Faktisk kostnad registrerad och projektet stängt.',
      dateLabel:
        project.status === 'Avslutat' && project.spentTotalSek > 0
          ? formatSEK(project.spentTotalSek)
          : undefined,
    },
  ];

  return (
    <div className="space-y-4">
      {saveMessage && (
        <div
          className="px-4 py-2.5 rounded-xl flex items-center justify-between gap-2 text-xs"
          style={{
            backgroundColor: 'var(--ds-surface)',
            border: '1px solid var(--ds-ok)',
            color: 'var(--ds-ok)',
          }}
        >
          <div className="flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{saveMessage}</span>
          </div>
          <IconActionButton action="close"
            type="button"
            onClick={() => setSaveMessage(null)}
            className="ds-no-touch-min p-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </IconActionButton>
        </div>
      )}

      <ProjectTeamPanel project={project} users={users} canEdit={canEdit} onUpdateProject={onUpdateProject} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Kontakter */}
        <div className="ds-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <User className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
              <h3 className="text-xs font-bold leading-snug break-words" style={{ color: 'var(--ds-ink-strong)' }}>
                Projektkontakter ({(project.contacts || []).length})
              </h3>
            </div>
            {canEdit && (
              <IconActionButton action="add"
                type="button"
                onClick={() => setContactModalOpen(true)}
                aria-label="Lägg till projektkontakt"
                title="Lägg till projektkontakt"
                className="ds-btn-secondary ds-icon-btn shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </IconActionButton>
            )}
          </div>

          {project.diaryNumber && (
            <div className="text-xs flex items-center gap-2">
              <span style={{ color: 'var(--ds-muted)' }}>Diarienummer:</span>
              <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
                {project.diaryNumber}
              </span>
            </div>
          )}

          {(project.contacts || []).length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
              Inga projektkontakter inlagda ännu.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
              {(project.contacts || []).map((c) => (
                <div key={c.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                      {c.name}
                      {c.role && (
                        <span className="font-normal ml-1.5" style={{ color: 'var(--ds-muted)' }}>
                          · {c.role}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                      {c.organization && <span>{c.organization}</span>}
                      {c.phone && <span className="font-mono tabular-nums">{c.phone}</span>}
                      {c.email && <span>{c.email}</span>}
                    </div>
                  </div>
                  {canEdit && (
                    <PurgeOnly><IconActionButton action="delete"
                      type="button"
                      onClick={() => handleDeleteContact(c.id)}
                      className="p-1 rounded hover:bg-rose-500/10 cursor-pointer shrink-0"
                      style={{ color: 'var(--ds-muted)' }}
                      aria-label={`Ta bort ${c.name}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconActionButton></PurgeOnly>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Flytt & avveckling — bara när funktionen är aktiv eller data finns */}
        {isFeatureVisible(project, 'relocation') && (<div className="ds-card p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ArrowRightLeft className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
              <h3 className="text-xs font-bold leading-snug break-words" style={{ color: 'var(--ds-ink-strong)' }}>
                Flytt &amp; avveckling ({(project.relocations || []).length})
              </h3>
            </div>
            {canEdit && (
              <IconActionButton action="add"
                type="button"
                onClick={() => setRelocModalOpen(true)}
                aria-label="Lägg till flytt"
                title="Lägg till flytt"
                className="ds-btn-secondary ds-icon-btn shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </IconActionButton>
            )}
          </div>

          {(project.relocations || []).length === 0 ? (
            <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
              Inga flytt- eller avvecklingskopplingar registrerade.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
              {(project.relocations || []).map((r) => (
                <div key={r.id} className="py-2 flex items-start justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                      {r.fromAddress} → {r.toAddress}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                      {r.responsibility && <span>Ansvar: {r.responsibility}</span>}
                      {r.dismantle && (
                        <span
                          className="px-1.5 py-0.5 rounded font-semibold border"
                          style={{
                            borderColor: 'var(--ds-border)',
                            color: 'var(--ds-warn)',
                          }}
                        >
                          Nedmontering
                        </span>
                      )}
                      {r.notes && <span>{r.notes}</span>}
                    </div>
                  </div>
                  {canEdit && (
                    <PurgeOnly><IconActionButton action="delete"
                      type="button"
                      onClick={() => handleDeleteRelocation(r.id)}
                      className="p-1 rounded hover:bg-rose-500/10 cursor-pointer shrink-0"
                      style={{ color: 'var(--ds-muted)' }}
                      aria-label="Ta bort flyttkoppling"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconActionButton></PurgeOnly>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>)}
      </div>

      <ProjectModulePanel
        project={project}
        properties={properties.length ? properties : property ? [property] : []}
        workorders={workorders}
        canEdit={canEdit}
        onUpdateProject={onUpdateProject}
        onSwitchTab={onSwitchTab ? () => onSwitchTab('checklists') : undefined}
      />

      {/* Nästa steg, öppna uppgifter & snabblänkar — allt viktigt samlat direkt på första fliken */}
      <div
        className="p-4 sm:p-5 space-y-3"
        style={{
          backgroundColor: 'var(--ds-surface)',
          border: '1px solid var(--ds-border)',
          borderRadius: 'var(--ds-radius)',
          boxShadow: 'var(--ds-shadow)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
            <h3
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--ds-ink)' }}
            >
              Nästa steg &amp; öppna uppgifter
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            <span>
              Milstolpar: <strong style={{ color: 'var(--ds-ink)' }}>{completedMilestones}/{project.milestones.length}</strong>
            </span>
            <span>
              Checklistor: <strong style={{ color: 'var(--ds-ink)' }}>{doneChecklistCount}/{allChecklistItems.length}</strong>
            </span>
            <span>
              Uppgifter: <strong style={{ color: 'var(--ds-ink)' }}>{doneTasksCount}/{tasks.length}</strong>
            </span>
            {openLinkedWorkOrders.length > 0 && (
              <span>
                Öppna ärenden: <strong style={{ color: 'var(--ds-ink)' }}>{openLinkedWorkOrders.length}</strong>
              </span>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          {/* Kolumn 1: Nästa milstolpe & checklistor */}
          <div
            className="p-3 rounded-lg flex flex-col justify-between gap-2.5 text-xs"
            style={{
              backgroundColor: 'var(--ds-surface-2)',
              border: '1px solid var(--ds-border-soft)',
            }}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--ds-ink)' }}>
                  <ListChecks className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                  <span>Nästa steg &amp; checklistor</span>
                </span>
                {onSwitchTab && (
                  <button
                    type="button"
                    onClick={() => onSwitchTab('checklists')}
                    className="ds-no-touch-min inline-flex items-center gap-0.5 text-[11px] font-medium hover:underline cursor-pointer"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    <span>Checklistor</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>

              {nextMilestone ? (
                <div
                  className="p-2 rounded-md flex items-start justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    border: '1px solid var(--ds-border)',
                  }}
                >
                  <div className="min-w-0">
                    <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                      Nästa milstolpe
                    </p>
                    <p className="font-semibold leading-snug" style={{ color: 'var(--ds-ink)' }}>
                      {nextMilestone.title}
                    </p>
                    <p
                      className="text-[11px] tabular-nums mt-0.5"
                      style={{
                        color:
                          nextMilestone.targetDate && nextMilestone.targetDate < todayIso
                            ? 'var(--ds-warn)'
                            : 'var(--ds-muted)',
                      }}
                    >
                      Måldatum {formatDate(nextMilestone.targetDate)}
                      {nextMilestone.isCriticalPath ? ' · Kritisk linje' : ''}
                    </p>
                  </div>
                  {canEdit && (
                    <IconActionButton
                      type="button"
                      onClick={() => handleToggleMilestone(nextMilestone.id)}
                      title="Markera milstolpe som klar"
                      className="ds-no-touch-min shrink-0 inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border cursor-pointer"
                      style={{
                        backgroundColor: 'var(--ds-surface-2)',
                        borderColor: 'var(--ds-border)',
                        color: 'var(--ds-ink)',
                      }}
                    >
                      <CheckCircle2 className="w-3 h-3" style={{ color: 'var(--ds-ok)' }} />
                      <span>Klar</span>
                    </IconActionButton>
                  )}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                  {project.milestones.length > 0
                    ? 'Alla milstolpar i projektet är avbockade.'
                    : 'Inga milstolpar upplagda ännu.'}
                </p>
              )}

              {openChecklistEntries.length > 0 && (
                <div className="space-y-1">
                  {openChecklistEntries.map(({ checklistId, checklistName, item }) => (
                    <div key={`${checklistId}-${item.id}`} className="flex items-start gap-1.5 text-[11px]">
                      <button
                        type="button"
                        disabled={!canEdit}
                        onClick={() => handleQuickToggleChecklistItem(checklistId, item.id)}
                        aria-label={`Markera ${item.title} klar`}
                        className="ds-no-touch-min mt-0.5 shrink-0 cursor-pointer disabled:opacity-50"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        <Circle className="w-3.5 h-3.5" />
                      </button>
                      <div className="min-w-0 leading-snug">
                        <span style={{ color: 'var(--ds-ink)' }}>{item.title}</span>
                        <span className="ml-1" style={{ color: 'var(--ds-muted)' }}>
                          · {checklistName}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {onSwitchTab && (
              <IconActionButton action="preview"
                type="button"
                onClick={() => onSwitchTab('gantt')}
                className="ds-no-touch-min self-start inline-flex items-center gap-1 text-[11px] font-medium hover:underline cursor-pointer"
                style={{ color: 'var(--ds-muted)' }}
              >
                <span>Visa Gantt &amp; tidslinje</span>
                <ArrowRight className="w-3 h-3" />
              </IconActionButton>
            )}
          </div>

          {/* Kolumn 2: Öppna uppgifter & kopplade ärenden */}
          <div
            className="p-3 rounded-lg flex flex-col justify-between gap-2.5 text-xs"
            style={{
              backgroundColor: 'var(--ds-surface-2)',
              border: '1px solid var(--ds-border-soft)',
            }}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--ds-ink)' }}>
                  <CheckSquare className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                  <span>Öppna uppgifter ({openTasks.length})</span>
                </span>
                {onSwitchTab && (
                  <button
                    type="button"
                    onClick={() => onSwitchTab('tasks')}
                    className="ds-no-touch-min inline-flex items-center gap-0.5 text-[11px] font-medium hover:underline cursor-pointer"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    <span>Kanban ({tasks.length})</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>

              {openTasks.length === 0 ? (
                <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                  {tasks.length > 0
                    ? 'Alla projektuppgifter är klara.'
                    : 'Inga uppgifter skapade ännu.'}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {openTasks.slice(0, 4).map((task) => {
                    const isOverdue = Boolean(task.dueDate && task.dueDate < todayIso);
                    return (
                      <div
                        key={task.id}
                        className="p-2 rounded-md flex items-start justify-between gap-2"
                        style={{
                          backgroundColor: 'var(--ds-surface)',
                          border: '1px solid var(--ds-border)',
                        }}
                      >
                        <div className="min-w-0">
                          <p className="font-medium leading-snug truncate" style={{ color: 'var(--ds-ink)' }}>
                            {task.title}
                          </p>
                          <p className="text-[11px] truncate" style={{ color: isOverdue ? 'var(--ds-warn)' : 'var(--ds-muted)' }}>
                            {task.status}
                            {task.dueDate ? ` · ${formatDate(task.dueDate)}` : ''}
                            {task.assignedTo ? ` · ${task.assignedTo}` : ''}
                          </p>
                        </div>
                        {canEdit && onUpdateTask && (
                          <IconActionButton
                            type="button"
                            disabled={completingTaskId === task.id}
                            onClick={() => handleQuickCompleteTask(task)}
                            title="Markera uppgift som klar"
                            aria-label={`Markera ${task.title} som klar`}
                            className="ds-no-touch-min shrink-0 p-1 rounded border cursor-pointer disabled:opacity-50"
                            style={{
                              backgroundColor: 'var(--ds-surface-2)',
                              borderColor: 'var(--ds-border)',
                              color: 'var(--ds-ok)',
                            }}
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          </IconActionButton>
                        )}
                      </div>
                    );
                  })}
                  {openTasks.length > 4 && (
                    <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                      + {openTasks.length - 4} fler öppna uppgifter i Kanban
                    </p>
                  )}
                </div>
              )}

              {openLinkedWorkOrders.length > 0 && (
                <div className="pt-1.5 space-y-1" style={{ borderTop: '1px solid var(--ds-border-soft)' }}>
                  <p className="text-[10px] font-semibold uppercase tracking-wide flex items-center gap-1" style={{ color: 'var(--ds-muted)' }}>
                    <Wrench className="w-3 h-3" />
                    <span>Kopplade ärenden ({openLinkedWorkOrders.length})</span>
                  </p>
                  {openLinkedWorkOrders.slice(0, 2).map((wo) => (
                    <button
                      key={wo.id}
                      type="button"
                      disabled={!onSelectWorkOrder}
                      onClick={() => onSelectWorkOrder?.(wo.id)}
                      className="w-full text-left px-2 py-1 rounded text-[11px] flex items-center justify-between gap-2 hover:underline cursor-pointer disabled:cursor-default"
                      style={{
                        backgroundColor: 'var(--ds-surface)',
                        border: '1px solid var(--ds-border-soft)',
                        color: 'var(--ds-ink)',
                      }}
                    >
                      <span className="truncate">{wo.title}</span>
                      <span className="shrink-0 text-[10px]" style={{ color: 'var(--ds-muted)' }}>
                        {wo.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Kolumn 3: Senaste möte & handlingar */}
          <div
            className="p-3 rounded-lg flex flex-col justify-between gap-2.5 text-xs"
            style={{
              backgroundColor: 'var(--ds-surface-2)',
              border: '1px solid var(--ds-border-soft)',
            }}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--ds-ink)' }}>
                  <Users className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                  <span>Möten &amp; handlingar</span>
                </span>
                {onSwitchTab && (
                  <button
                    type="button"
                    onClick={() => onSwitchTab('meetings')}
                    className="ds-no-touch-min inline-flex items-center gap-0.5 text-[11px] font-medium hover:underline cursor-pointer"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    <span>Möten ({meetings.length})</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                )}
              </div>

              {latestMeeting ? (
                <div
                  className="p-2 rounded-md space-y-1"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    border: '1px solid var(--ds-border)',
                  }}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                    Senaste möte · {formatDate(latestMeeting.meetingDate)}
                  </p>
                  <p className="font-semibold leading-snug" style={{ color: 'var(--ds-ink)' }}>
                    {latestMeeting.title}
                  </p>
                  {latestMeeting.protocolSummary && (
                    <p className="text-[11px] line-clamp-2" style={{ color: 'var(--ds-muted)' }}>
                      {latestMeeting.protocolSummary}
                    </p>
                  )}
                  {openMeetingActions > 0 && (
                    <p className="text-[11px] font-medium" style={{ color: 'var(--ds-warn)' }}>
                      {openMeetingActions} åtgärdspunkt{openMeetingActions === 1 ? '' : 'er'} ej omvandlad till uppgift
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                  Inga projektmöten eller protokoll registrerade ännu.
                </p>
              )}
            </div>

            {onSwitchTab && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2" style={{ borderTop: '1px solid var(--ds-border-soft)' }}>
                <button
                  type="button"
                  onClick={() => onSwitchTab('documents')}
                  className="ds-no-touch-min inline-flex items-center gap-1.5 text-[11px] font-medium hover:underline cursor-pointer"
                  style={{ color: 'var(--ds-accent)' }}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Ritningar &amp; handlingar ({documentsCount})</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 3-Column Workbench Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Grunduppgifter och ekonomi */}
        <div className="xl:col-span-7 space-y-4">
          {/* Identity + Actions Card */}
          <div
            className="p-4 sm:p-5 space-y-3"
            style={{
              backgroundColor: 'var(--ds-surface)',
              border: '1px solid var(--ds-border)',
              borderRadius: 'var(--ds-radius)',
              boxShadow: 'var(--ds-shadow)',
            }}
          >
            <div className="flex items-center justify-between gap-2 text-xs">
              <span
                className="font-mono font-semibold tabular-nums"
                style={{ color: 'var(--ds-muted)' }}
              >
                {project.projectNumber}
              </span>
              <span className="font-medium" style={{ color: 'var(--ds-accent)' }}>
                {project.projectType}
              </span>
            </div>
            <h2 className="text-lg font-bold leading-snug" style={{ color: 'var(--ds-ink)' }}>
              {project.name}
            </h2>
            {project.description && (
              <p className="text-xs leading-relaxed" style={{ color: 'var(--ds-muted)' }}>
                {project.description}
              </p>
            )}

            {/* Quick Phase + Start / Finish / Teams Controls */}
            <div
              className="pt-3 space-y-2.5"
              style={{ borderTop: '1px solid var(--ds-border-soft)' }}
            >
              <div className="space-y-2">
                <label className="block text-xs font-medium">Projektfas
                  <select value={status} aria-label="Projektfas" disabled={!canEdit || phaseSaving}
                    onChange={(e) => setStatus(e.target.value as ProjectStatus)} className="ds-input mt-1">
                    {(['Planering', 'Projektering', 'Upphandling', 'Genomförande', 'Slutbesiktning'] as ProjectStatus[]).map((phase) => <option key={phase}>{phase}</option>)}
                    {project.status === 'Avslutat' && <option value="Avslutat">Avslutat</option>}
                  </select>
                </label>
                {canEdit && status !== project.status && <button type="button" className="ds-btn-secondary text-xs" disabled={phaseSaving} onClick={savePhase}>{phaseSaving ? 'Sparar…' : 'Spara fas'}</button>}
                {phaseError && <p role="alert" className="text-xs" style={{ color: 'var(--ds-danger)' }}>{phaseError}</p>}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {canEdit && project.status === 'Planering' && (
                  <button
                    type="button"
                    onClick={openStartProjectModal}
                    title="Starta projektet (sätter status Beställt i Beställningslistan om budget finns)"
                    className="ds-btn-primary inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Starta projekt</span>
                  </button>
                )}

                {canEdit && project.status !== 'Avslutat' && (
                  <button type="button" onClick={openFinishProjectModal} className="ds-btn-secondary text-xs">Avsluta projekt…</button>
                )}
                <IconActionButton
                  type="button"
                  onClick={onOpenTeamsModal}
                  className="inline-flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 cursor-pointer"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    color: 'var(--ds-ink)',
                    border: '1px solid var(--ds-border)',
                    borderRadius: 'var(--ds-btn-r)',
                  }}
                  title="Förbered ett Teams-utkast för projektet"
                >
                  <TeamsBrandIcon className="w-4 h-4" />
                  <span>Teams-utkast</span>
                </IconActionButton>
              </div>
            </div>
          </div>

          {/* Financials Card */}
          <div
            className="p-4 sm:p-5 space-y-3.5"
            style={{
              backgroundColor: 'var(--ds-surface)',
              border: '1px solid var(--ds-border)',
              borderRadius: 'var(--ds-radius)',
              boxShadow: 'var(--ds-shadow)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5"
                style={{ color: 'var(--ds-ink)' }}
              >
                <BarChart2 className="w-4 h-4" style={{ color: 'var(--ds-accent)' }} />
                <span>Ekonomi &amp; Framdrift</span>
              </h3>
              <div className="flex items-center gap-2.5">
                {canEdit && project.budgetTotalSek > 0 && !isEditingBudget && (
                  <IconActionButton action="edit"
                    type="button"
                    onClick={() => {
                      setBudgetDraft(String(project.budgetTotalSek));
                      setIsEditingBudget(true);
                    }}
                    className="ds-no-touch-min inline-flex items-center gap-1 text-xs font-medium cursor-pointer hover:underline"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Ändra budget</span>
                  </IconActionButton>
                )}
                <span
                  className="text-xs font-semibold tabular-nums"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  {burnPercent}% upparbetat
                </span>
              </div>
            </div>

            <p
              className="text-[11px] font-medium rounded-lg px-3 py-1.5"
              style={{
                backgroundColor: 'var(--ds-surface-2)',
                border: '1px solid var(--ds-border-soft)',
                color: 'var(--ds-muted)',
              }}
            >
              {ledgerStatusText}
            </p>

            {/* Add / Edit budget inline form */}
            {(project.budgetTotalSek <= 0 || isEditingBudget) && canEdit && (
              <form
                onSubmit={handleSaveBudget}
                className="p-3 rounded-lg space-y-2"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  border: '1px solid var(--ds-warn)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <label
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    Projektbudget (kr)
                  </label>
                  {isEditingBudget && (
                    <IconActionButton action="close"
                      type="button"
                      onClick={() => setIsEditingBudget(false)}
                      aria-label="Stäng"
                      className="ds-no-touch-min p-1 rounded cursor-pointer"
                      style={{ color: 'var(--ds-muted)' }}
                    >
                      <X className="w-3.5 h-3.5" />
                    </IconActionButton>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    required
                    value={budgetDraft}
                    onChange={(e) => setBudgetDraft(e.target.value)}
                    placeholder="T.ex. 450000"
                    className="flex-1 px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg"
                    style={{
                      backgroundColor: 'var(--ds-surface)',
                      color: 'var(--ds-ink)',
                      border: '1px solid var(--ds-border)',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={isSavingBudget}
                    className="ds-btn-primary cursor-pointer disabled:opacity-60"
                  >
                    {isSavingBudget ? 'Sparar...' : 'Spara'}
                  </button>
                </div>
              </form>
            )}

            {/* Budget progress bar */}
            <div className="space-y-1.5">
              <div
                className="w-full rounded-full h-2.5 overflow-hidden"
                style={{ backgroundColor: 'var(--ds-surface-3)' }}
              >
                <div
                  className="h-2.5 rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, burnPercent)}%`,
                    backgroundColor: burnPercent > 90 ? 'var(--ds-warn)' : 'var(--ds-accent)',
                  }}
                />
              </div>
              <div
                className="flex items-center justify-between text-[11px] font-mono tabular-nums"
                style={{ color: 'var(--ds-muted)' }}
              >
                <span>0 kr</span>
                <span className="font-semibold" style={{ color: 'var(--ds-ink)' }}>
                  {project.status === 'Avslutat' ? 'Faktisk: ' : ''}
                  {formatSEK(project.spentTotalSek)}
                </span>
                <span>
                  Budget:{' '}
                  {project.budgetTotalSek > 0 ? formatSEK(project.budgetTotalSek) : 'Ej angiven'}
                </span>
              </div>
            </div>

            <div
              className="grid grid-cols-3 gap-2 pt-2 text-center"
              style={{ borderTop: '1px solid var(--ds-border-soft)' }}
            >
              <div
                className="p-2 rounded-lg"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  border: '1px solid var(--ds-border-soft)',
                }}
              >
                <p className="text-[10px]" style={{ color: 'var(--ds-muted)' }}>
                  Totalbudget
                </p>
                <p
                  className="text-xs font-bold mt-0.5 tabular-nums"
                  style={{ color: 'var(--ds-ink)' }}
                >
                  {project.budgetTotalSek > 0 ? formatSEK(project.budgetTotalSek) : 'Ej angiven'}
                </p>
              </div>
              <div
                className="p-2 rounded-lg"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  border: '1px solid var(--ds-border-soft)',
                }}
              >
                <p className="text-[10px]" style={{ color: 'var(--ds-muted)' }}>
                  {project.status === 'Avslutat' ? 'Faktisk' : 'Upparbetat'}
                </p>
                <p
                  className="text-xs font-bold mt-0.5 tabular-nums"
                  style={{ color: 'var(--ds-accent)' }}
                >
                  {formatSEK(project.spentTotalSek)}
                </p>
              </div>
              <div
                className="p-2 rounded-lg"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  border: '1px solid var(--ds-border-soft)',
                }}
              >
                <p className="text-[10px]" style={{ color: 'var(--ds-muted)' }}>
                  {project.budgetTotalSek <= 0 ? 'Avvikelse' : budgetRemaining < 0 ? 'Över budget' : 'Kvar av budget'}
                </p>
                <p
                  className="text-xs font-bold mt-0.5 tabular-nums"
                  style={{ color: 'var(--ds-ink)' }}
                >
                  {project.budgetTotalSek > 0 ? formatSEK(Math.abs(budgetRemaining)) : '–'}
                </p>
              </div>
            </div>

            {/* Progress Slider Form */}
            <div
              className="pt-3 flex flex-col gap-2"
              style={{ borderTop: '1px solid var(--ds-border-soft)' }}
            >
              <div className="flex justify-between text-xs">
                <span className="font-medium" style={{ color: 'var(--ds-muted)' }}>
                  Fysisk framdrift:
                </span>
                <span
                  className="font-bold tabular-nums"
                  style={{ color: 'var(--ds-accent)' }}
                >
                  {progress}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="100"
                disabled={!canEdit}
                value={progress}
                onChange={(e) => setProgress(Number(e.target.value))}
                className="w-full h-1.5 rounded-lg cursor-pointer disabled:opacity-60"
                style={{ accentColor: 'var(--ds-accent)' }}
              />
              {canEdit && (
                <IconActionButton action="save"
                  type="button"
                  onClick={handleSaveProgress}
                  disabled={isSaving || progress === project.progressPercent}
                  className="ds-btn-secondary self-end cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Sparar…' : 'Spara framdrift'}</span>
                </IconActionButton>
              )}
            </div>
          </div>

          {/* Fastighetsfakta Card */}
          <div
            className="p-4 sm:p-5 space-y-3"
            style={{
              backgroundColor: 'var(--ds-surface)',
              border: '1px solid var(--ds-border)',
              borderRadius: 'var(--ds-radius)',
              boxShadow: 'var(--ds-shadow)',
            }}
          >
            <h3
              className="text-xs font-bold uppercase tracking-wider flex items-center gap-1.5"
              style={{ color: 'var(--ds-ink)' }}
            >
              <Building2 className="w-4 h-4" style={{ color: 'var(--ds-ok)' }} />
              <span>Fastighetsfakta</span>
            </h3>

            {property ? (
              <div className="space-y-3 text-xs">
                <div>
                  <p className="font-bold text-sm" style={{ color: 'var(--ds-ink)' }}>
                    {property.name}
                  </p>
                  <p
                    className="font-mono text-[11px] tabular-nums"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    {property.propertyCode}
                  </p>
                  <p className="mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                    {property.address}
                  </p>
                </div>

                <div
                  className="p-2.5 rounded-lg space-y-1"
                  style={{
                    backgroundColor: 'var(--ds-surface-2)',
                    border: '1px solid var(--ds-border-soft)',
                  }}
                >
                  <div className="flex justify-between">
                    <span className="font-medium" style={{ color: 'var(--ds-muted)' }}>
                      Verksamhetstyp:
                    </span>
                    <span className="font-medium" style={{ color: 'var(--ds-ink)' }}>
                      {property.facilityType}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="font-medium" style={{ color: 'var(--ds-muted)' }}>
                      Lokalarea (LOA):
                    </span>
                    <span
                      className="font-medium tabular-nums"
                      style={{ color: 'var(--ds-ink)' }}
                    >
                      {property.totalAreaM2} m²
                    </span>
                  </div>
                </div>

                <div
                  className="space-y-1.5 pt-2"
                  style={{
                    borderTop: '1px solid var(--ds-border-soft)',
                    color: 'var(--ds-muted)',
                  }}
                >
                  <p
                    className="font-semibold text-[11px] uppercase tracking-wide"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    Kontaktpersoner:
                  </p>
                  <div className="flex items-center gap-2">
                    <User className="w-3.5 h-3.5 shrink-0" />
                    <span>{property.contactPerson}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <a
                      href={`mailto:${property.contactEmail}`}
                      className="hover:underline truncate"
                      style={{ color: 'var(--ds-accent)' }}
                    >
                      {property.contactEmail}
                    </a>
                  </div>
                  <div className="flex items-center gap-2">
                    <Phone className="w-3.5 h-3.5 shrink-0" />
                    <span className="tabular-nums">{property.contactPhone}</span>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                Ingen fastighet kopplad.
              </p>
            )}
          </div>
        </div>

        {/* Tidslinje */}
        <details className="order-3 xl:col-span-12 ds-card p-4">
          <summary className="cursor-pointer text-sm font-semibold">Tidslinje</summary>
          <div className="mt-4 space-y-4">
          <StageTimeline
            stages={projectStages}
            currentStageId={project.status}
            canEdit={false}
            footerSlot={
              <div
                className="flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{ color: 'var(--ds-muted)' }}
              >
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Calendar className="w-3.5 h-3.5" />
                  <span>
                    {formatDate(project.startDate)} → {formatDate(project.endDate)}
                  </span>
                </span>
                <span className="font-mono font-semibold tabular-nums">
                  {completedMilestones}/{project.milestones.length} milstolpar
                </span>
              </div>
            }
          />

          </div>
        </details>

        {/* Filer och logg */}
        <div className="xl:col-span-5 space-y-4">
          <EntityFilesPanel
            scope="project"
            parentId={project.id}
            entityTitle={`${project.projectNumber} ${project.name}`}
            propertyName={property?.name}
            activeUserName={activeUserName}
            canEdit={canEdit}
            onFileEvent={appendProjectLog}
          />

          <EntityActivityPanel
            entries={project.logs || []}
            canEdit={canEdit}
            onAddEntry={appendProjectLog}
          />
        </div>
      </div>

      {/* Modal: Lägg till projektkontakt */}
      {contactModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-contact-modal-title"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setContactModalOpen(false);
            }}
          >
            <form
              onSubmit={handleAddContact}
              className="ds-modal-panel max-w-md"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <h2 id="add-contact-modal-title" className="text-base font-bold truncate">
                  Ny projektkontakt
                </h2>
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setContactModalOpen(false)}
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  aria-label="Stäng"
                >
                  <X className="w-4 h-4" />
                </IconActionButton>
              </div>
              <div className="p-5 space-y-3 overflow-y-auto flex-1">
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Namn *
                  </label>
                  <input
                    type="text"
                    required
                    value={cName}
                    onChange={(e) => setCName(e.target.value)}
                    className="ds-input w-full text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      Roll
                    </label>
                    <input
                      type="text"
                      value={cRole}
                      onChange={(e) => setCRole(e.target.value)}
                      placeholder="T.ex. Projektledare"
                      className="ds-input w-full text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      Organisation / Leverantör
                    </label>
                    <input
                      type="text"
                      value={cOrg}
                      onChange={(e) => setCOrg(e.target.value)}
                      className="ds-input w-full text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      Telefon
                    </label>
                    <input
                      type="text"
                      value={cPhone}
                      onChange={(e) => setCPhone(e.target.value)}
                      className="ds-input w-full text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      E-post
                    </label>
                    <input
                      type="email"
                      value={cEmail}
                      onChange={(e) => setCEmail(e.target.value)}
                      className="ds-input w-full text-xs"
                    />
                  </div>
                </div>
              </div>
              <div
                className="px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <button type="submit" className="ds-btn-primary cursor-pointer">
                  Spara
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Modal: Lägg till flytt / avveckling */}
      {relocModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-reloc-modal-title"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setRelocModalOpen(false);
            }}
          >
            <form
              onSubmit={handleAddRelocation}
              className="ds-modal-panel max-w-md"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <h2 id="add-reloc-modal-title" className="text-base font-bold truncate">
                  Ny flytt- / avvecklingskoppling
                </h2>
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setRelocModalOpen(false)}
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  aria-label="Stäng"
                >
                  <X className="w-4 h-4" />
                </IconActionButton>
              </div>
              <div className="p-5 space-y-3 overflow-y-auto flex-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      Från adress *
                    </label>
                    <input
                      type="text"
                      required
                      value={rFrom}
                      onChange={(e) => setRFrom(e.target.value)}
                      className="ds-input w-full text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                      Till adress *
                    </label>
                    <input
                      type="text"
                      required
                      value={rTo}
                      onChange={(e) => setRTo(e.target.value)}
                      className="ds-input w-full text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Ansvarig part / leverantör
                  </label>
                  <input
                    type="text"
                    value={rResp}
                    onChange={(e) => setRResp(e.target.value)}
                    className="ds-input w-full text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Anteckning (utrustning, återbruk m.m.)
                  </label>
                  <input
                    type="text"
                    value={rNotes}
                    onChange={(e) => setRNotes(e.target.value)}
                    className="ds-input w-full text-xs"
                  />
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rDismantle}
                    onChange={(e) => setRDismantle(e.target.checked)}
                    className="rounded"
                  />
                  <span>Utrustning ska monteras ner</span>
                </label>
              </div>
              <div
                className="px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <button type="submit" className="ds-btn-primary cursor-pointer">
                  Spara
                </button>
              </div>
            </form>
          </div>,
          document.body
        )}

      {/* Modal: Starta projekt */}
      {startModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setStartModalOpen(false)}
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Starta projekt</h3>
                <p className="text-xs text-slate-500 mt-0.5">{project.name}</p>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setStartModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>
            <form onSubmit={handleStartProjectSubmit} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Startfas
                </label>
                <select
                  value={startPhase}
                  onChange={(e) => setStartPhase(e.target.value as ProjectStatus)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white text-slate-900 cursor-pointer"
                >
                  <option value="Genomförande">Genomförande</option>
                  <option value="Projektering">Projektering</option>
                  <option value="Upphandling">Upphandling</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Projektbudget (kr)
                </label>
                <input
                  type="number"
                  min={0}
                  value={startBudgetDraft}
                  onChange={(e) => setStartBudgetDraft(e.target.value)}
                  placeholder="T.ex. 450000"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  När projektet startar och har budget hamnar det i{' '}
                  <strong className="text-slate-700">Ekonomi → Beställningslista</strong> med
                  status <strong className="text-slate-700">Beställt</strong>.
                </p>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="submit"
                  disabled={isStarting}
                  className="ds-btn-primary cursor-pointer disabled:opacity-60"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>{isStarting ? 'Startar...' : 'Starta'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}

      {/* Modal: Avsluta projekt & faktiska kostnader */}
      {finishModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="finish-project-title"
          onClick={() => setFinishModalOpen(false)}
        >
          <div
            className="ds-modal-panel max-w-md w-full"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <h3 id="finish-project-title" className="text-base font-bold">
                  Avsluta projekt &amp; faktiska kostnader
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {project.projectNumber} · {project.name}
                </p>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setFinishModalOpen(false)}
                aria-label="Stäng" className="ds-icon-btn ds-btn-secondary"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>
            <form onSubmit={handleFinishProjectSubmit} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Faktiska kostnader (kr) *
                </label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  required
                  value={actualCostDraft}
                  onChange={(e) => setActualCostDraft(e.target.value)}
                  placeholder="Ange total faktisk kostnad i kr"
                  className="w-full px-3 py-2 text-sm font-mono font-semibold border border-slate-300 rounded-lg bg-white text-slate-900 tabular-nums"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Uppdaterar raden i <strong className="text-slate-700">Beställningslistan</strong>{' '}
                  till status <strong className="text-emerald-700">Klart</strong> med faktiska
                  kostnader.
                </p>
              </div>

              {project.budgetTotalSek <= 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Totalbudget (kr, valfritt)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={finishBudgetDraft}
                    onChange={(e) => setFinishBudgetDraft(e.target.value)}
                    placeholder="Lägg till ursprunglig budget om det saknas"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg bg-white text-slate-900"
                  />
                </div>
              )}

              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={finishConfirmed} onChange={(e) => setFinishConfirmed(e.target.checked)} /> Jag har kontrollerat kostnaden och vill avsluta projektet.
              </label>
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" className="ds-btn-secondary" onClick={() => setFinishModalOpen(false)} disabled={isFinishing}>Avbryt</button>
                <button
                  type="submit"
                  disabled={isFinishing || !finishConfirmed || !actualCostDraft.trim()}
                  className="ds-btn-primary cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{isFinishing ? 'Avslutar…' : 'Bekräfta avslut'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}
    </div>
  );
};
