import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ProjectTemplate,
  ProjectType,
  TaskPriority,
  DocumentType,
  FileFormat,
  TemplatePhaseItem,
  TemplateTaskItem,
  TemplateDocumentItem,
  TemplateChecklistItem,
} from '../types/index.ts';
import { formatSEK } from '../utils/formatters.ts';
import {
  X,
  Plus,
  Trash2,
  Layers,
  CheckSquare,
  FileText,
  Sparkles,
  Copy,
  Flag,
  Clock,
  ArrowRight,
  FolderPlus,
  CheckCircle2,
  BookmarkCheck
} from 'lucide-react';

interface ProjectTemplateManagerProps {
  templates: ProjectTemplate[];
  isOpen: boolean;
  onClose: () => void;
  onSelectTemplateForNewProject: (template: ProjectTemplate) => void;
  onCreateTemplate: (templateData: Partial<ProjectTemplate>) => Promise<void>;
  onDeleteTemplate: (templateId: string) => Promise<void>;
}

export const ProjectTemplateManager: React.FC<ProjectTemplateManagerProps> = ({
  templates,
  isOpen,
  onClose,
  onSelectTemplateForNewProject,
  onCreateTemplate,
  onDeleteTemplate,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || ''
  );
  const [isCreatingNew, setIsCreatingNew] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  // New Template Form State
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [projectType, setProjectType] = useState<ProjectType>('Lokalanpassning');
  const [estimatedDurationDays, setEstimatedDurationDays] = useState<number>(120);
  const [recommendedBudgetSek, setRecommendedBudgetSek] = useState<number>(2800000);

  const [phases, setPhases] = useState<TemplatePhaseItem[]>([
    { id: 'ph-1', title: 'Förstudie & verksamhetsdialog klar', dayOffset: 14, isCriticalPath: false },
    { id: 'ph-2', title: 'Projektering & bygghandlingar godkända', dayOffset: 45, isCriticalPath: true },
    { id: 'ph-3', title: 'Slutbesiktning & överlämning till drift', dayOffset: 120, isCriticalPath: true },
  ]);

  const [tasks, setTasks] = useState<TemplateTaskItem[]>([
    {
      id: 'tk-1',
      title: 'Upprätta rumsfunktionsprogram & ritningsunderlag',
      description: 'Stäm av krav på tillgänglighet, vårdhygien och teknikrum.',
      priority: 'Hög',
      assignedRole: 'Lokalsamordnare',
      dueDayOffset: 14,
    },
    {
      id: 'tk-2',
      title: 'Placera ut taggläsare, switchar och porttelefoner i LayerEngine',
      description: 'Dokumentera koordinater och switchportar på planritningen.',
      priority: 'Kritisk',
      assignedRole: 'IT- & Säkerhetssamordnare',
      dueDayOffset: 40,
    },
  ]);

  const [standardDocuments, setStandardDocuments] = useState<TemplateDocumentItem[]>([
    {
      id: 'dc-1',
      title: 'A-40.1 Huvudplanritning & LayerEngine-underlag',
      documentType: 'Ritning (A/K/VVS/EL)',
      fileFormat: 'PDF',
      version: 'Mall Rev A',
      notes: 'Standardritning för lagerplacering och rumszoner.',
    },
    {
      id: 'dc-2',
      title: 'SBA & Brandskyddskontroll inför inflyttning',
      documentType: 'OVK & SBA-dokumentation',
      fileFormat: 'PDF',
      version: 'Mall 1.0',
      notes: 'Obligatorisk checklista för brandceller och utrymning.',
    },
  ]);

  // Temp inputs for adding items in builder
  const [newPhaseTitle, setNewPhaseTitle] = useState('');
  const [newPhaseOffset, setNewPhaseOffset] = useState<number>(60);
  const [newPhaseCritical, setNewPhaseCritical] = useState<boolean>(true);

  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('Hög');
  const [newTaskRole, setNewTaskRole] = useState('Projektledare');
  const [newTaskOffset, setNewTaskOffset] = useState<number>(30);

  const [newDocTitle, setNewDocTitle] = useState('');
  const [newDocType, setNewDocType] = useState<DocumentType>('Ritning (A/K/VVS/EL)');
  const [newDocFormat, setNewDocFormat] = useState<FileFormat>('PDF');
  const [newDocNotes, setNewDocNotes] = useState('');

  const [checklists, setChecklists] = useState<TemplateChecklistItem[]>([]);
  const [newChecklistName, setNewChecklistName] = useState('');
  const [newChecklistLines, setNewChecklistLines] = useState('');

  const handleAddChecklist = () => {
    const title = newChecklistName.trim();
    const items = newChecklistLines
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean);
    if (!title || items.length === 0) return;
    setChecklists((prev) => [
      ...prev,
      { id: `tc-${Date.now()}`, name: title, items },
    ]);
    setNewChecklistName('');
    setNewChecklistLines('');
  };

  const activeTemplate =
    templates.find((t) => t.id === selectedTemplateId) || templates[0];

  const handleAddPhase = () => {
    if (!newPhaseTitle.trim()) return;
    setPhases((prev) => [
      ...prev,
      {
        id: `ph-${Date.now()}`,
        title: newPhaseTitle.trim(),
        dayOffset: Number(newPhaseOffset) || 30,
        isCriticalPath: newPhaseCritical,
      },
    ]);
    setNewPhaseTitle('');
  };

  const handleAddTask = () => {
    if (!newTaskTitle.trim()) return;
    setTasks((prev) => [
      ...prev,
      {
        id: `tk-${Date.now()}`,
        title: newTaskTitle.trim(),
        description: newTaskDesc.trim() || 'Standarduppgift enligt projektmall.',
        priority: newTaskPriority,
        assignedRole: newTaskRole.trim() || 'Lokalsamordnare',
        dueDayOffset: Number(newTaskOffset) || 21,
      },
    ]);
    setNewTaskTitle('');
    setNewTaskDesc('');
  };

  const handleAddDoc = () => {
    if (!newDocTitle.trim()) return;
    setStandardDocuments((prev) => [
      ...prev,
      {
        id: `dc-${Date.now()}`,
        title: newDocTitle.trim(),
        documentType: newDocType,
        fileFormat: newDocFormat,
        version: 'Mall 1.0',
        notes: newDocNotes.trim() || 'Standardhandling enligt projektmall.',
      },
    ]);
    setNewDocTitle('');
    setNewDocNotes('');
  };

  const handleSaveNewTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;

    const pendingChecklistItems = newChecklistLines
      .split(/\r?\n/)
      .map((l) => l.replace(/^[-*•\d.)\s]+/, '').trim())
      .filter(Boolean);
    const finalChecklists: TemplateChecklistItem[] =
      newChecklistName.trim() && pendingChecklistItems.length > 0
        ? [...checklists, { id: `tc-${Date.now()}`, name: newChecklistName.trim(), items: pendingChecklistItems }]
        : checklists;

    await onCreateTemplate({
      name: name.trim(),
      description: description.trim(),
      projectType,
      estimatedDurationDays: Number(estimatedDurationDays) || 90,
      recommendedBudgetSek: Number(recommendedBudgetSek) || 1500000,
      phases,
      tasks,
      standardDocuments,
      checklists: finalChecklists,
      isSystemTemplate: false,
      createdBy: 'Lokalsamordnare',
    });

    setName('');
    setDescription('');
    setChecklists([]);
    setNewChecklistName('');
    setNewChecklistLines('');
    setIsCreatingNew(false);
  };

  if (!isOpen) return null;

  return typeof document !== 'undefined' ? createPortal(
    <div
      onClick={onClose}
      className="ds-modal-backdrop"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-6xl w-full overflow-hidden flex flex-col max-h-[94vh]"
      >
        {/* Header — X close button pinned top-right, never clipped on mobile */}
        <div className="bg-slate-900 text-white px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-800 shrink-0 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-teal-600/30 border border-teal-500/50 flex items-center justify-center text-teal-300 shrink-0 mt-0.5">
                <BookmarkCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
                    Projektmallar &amp; Standardstrukturer
                  </h3>
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-teal-950 text-teal-300 border border-teal-800 whitespace-nowrap tabular-nums">
                    {templates.length} mallar
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                  Återanvänd kvalitetssäkrade faser/milstolpar, Kanban-uppgifter och standardhandlingar för nya vård- och fastighetsprojekt.
                </p>
              </div>
            </div>

            <IconActionButton action="close"
              type="button"
              onClick={onClose}
              aria-label="Stäng och backa"
              title="Stäng (Esc)"
              className="shrink-0 w-9 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-5 h-5" />
            </IconActionButton>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <IconActionButton action="add"
              type="button"
              onClick={() => setIsCreatingNew(!isCreatingNew)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                isCreatingNew
                  ? 'bg-slate-800 text-slate-200 border border-slate-700 hover:bg-slate-700'
                  : 'bg-teal-500 hover:bg-teal-400 text-slate-950'
              }`}
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{isCreatingNew ? 'Visa sparade mallar' : 'Skapa ny projektmall'}</span>
            </IconActionButton>

            <button
              type="button"
              onClick={onClose}
              className="sm:hidden inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 border border-slate-700 cursor-pointer"
            >
              Tillbaka
            </button>
          </div>
        </div>

        {/* Body */}
        {isCreatingNew ? (
          /* CREATE NEW PROJECT TEMPLATE BUILDER */
          <form
            onSubmit={handleSaveNewTemplate}
            className="flex-1 overflow-y-auto p-6 space-y-6 bg-slate-50"
          >
            <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-4 shadow-2xs">
              <h4 className="text-sm font-bold text-slate-900">
                1. Grundinformation för projektmall
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="sm:col-span-2">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Mallens namn *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="T.ex. Standardmall LSS-boende Nyproduktion & Passersystem"
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Projekttyp
                  </label>
                  <select
                    value={projectType}
                    onChange={(e) => setProjectType(e.target.value as ProjectType)}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  >
                    {['Underhåll','Renovering','Ombyggnad','Nybyggnation','Lokalanpassning','Passage och larm','Tekniska installationer','Verksamhetsflytt','Avveckling','Övrigt'].map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
                <div className="sm:col-span-1">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Uppskattad varaktighet (dagar)
                  </label>
                  <input
                    type="number"
                    value={estimatedDurationDays}
                    onChange={(e) => setEstimatedDurationDays(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Riktvärde Budget (SEK)
                  </label>
                  <input
                    type="number"
                    value={recommendedBudgetSek}
                    onChange={(e) => setRecommendedBudgetSek(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
                <div className="sm:col-span-1">
                  <label className="block font-semibold text-slate-700 mb-1">
                    Beskrivning
                  </label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Kort beskrivning av när mallen används..."
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>
            </div>

            {/* 2. Phases / Milestones Builder */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-3 shadow-2xs">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Flag className="w-4 h-4 text-amber-500" />
                <span>2. Standardfaser & Milstolpar ({phases.length} st)</span>
              </h4>
              <div className="space-y-1.5">
                {phases.map((ph) => (
                  <div
                    key={ph.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-teal-700 bg-teal-50 px-2 py-0.5 rounded border border-teal-200">
                        Dag +{ph.dayOffset}
                      </span>
                      <span className="font-semibold text-slate-900">{ph.title}</span>
                      {ph.isCriticalPath && (
                        <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200">
                          Kritisk linje
                        </span>
                      )}
                    </div>
                    <IconActionButton action="delete"
                      type="button"
                      onClick={() => setPhases((prev) => prev.filter((p) => p.id !== ph.id))}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconActionButton>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <input
                  type="text"
                  placeholder="Ny milstolpe / fas..."
                  value={newPhaseTitle}
                  onChange={(e) => setNewPhaseTitle(e.target.value)}
                  className="flex-1 text-xs px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  placeholder="Dag +"
                  value={newPhaseOffset}
                  onChange={(e) => setNewPhaseOffset(Number(e.target.value))}
                  className="w-24 text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                />
                <label className="flex items-center gap-1 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newPhaseCritical}
                    onChange={(e) => setNewPhaseCritical(e.target.checked)}
                  />
                  <span>Kritisk</span>
                </label>
                <IconActionButton action="add"
                  type="button"
                  onClick={handleAddPhase}
                  className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  + Lägg till fas
                </IconActionButton>
              </div>
            </div>

            {/* 3. Standard Tasks Builder */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-3 shadow-2xs">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-teal-600" />
                <span>3. Standarduppgifter för Kanban ({tasks.length} st)</span>
              </h4>
              <div className="space-y-1.5">
                {tasks.map((tk) => (
                  <div
                    key={tk.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-slate-500">
                          Förfaller Dag +{tk.dueDayOffset}
                        </span>
                        <span className="font-bold text-slate-900">{tk.title}</span>
                        <span
                          className="text-[10px] font-semibold px-1.5 py-0.2 rounded"
                          style={{ backgroundColor: 'var(--ds-surface-3)', color: 'var(--ds-ink)' }}
                        >
                          {tk.priority}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500">
                        Ansvarig roll: {tk.assignedRole} — {tk.description}
                      </p>
                    </div>
                    <IconActionButton action="delete"
                      type="button"
                      onClick={() => setTasks((prev) => prev.filter((t) => t.id !== tk.id))}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconActionButton>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2">
                <input
                  type="text"
                  placeholder="Uppgiftsrubrik..."
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  className="sm:col-span-2 text-xs px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <input
                  type="text"
                  placeholder="Roll (t.ex. Elprojektör)"
                  value={newTaskRole}
                  onChange={(e) => setNewTaskRole(e.target.value)}
                  className="text-xs px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <div className="flex items-center gap-1.5">
                  <select
                    value={newTaskPriority}
                    onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                    className="text-xs px-2 py-1.5 border border-slate-300 rounded-lg"
                  >
                    <option value="Låg">Låg</option>
                    <option value="Medium">Medium</option>
                    <option value="Hög">Hög</option>
                    <option value="Kritisk">Kritisk</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleAddTask}
                    className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer shrink-0"
                  >
                    + Uppgift
                  </button>
                </div>
              </div>
            </div>

            {/* 4. Standard Documents Builder */}
            <div className="bg-white p-5 rounded-xl border border-slate-200 space-y-3 shadow-2xs">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600" />
                <span>4. Standardhandlingar & Ritningsunderlag ({standardDocuments.length} st)</span>
              </h4>
              <div className="space-y-1.5">
                {standardDocuments.map((dc) => (
                  <div
                    key={dc.id}
                    className="flex items-center justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-200">
                        {dc.fileFormat}
                      </span>
                      <span className="font-semibold text-slate-900">{dc.title}</span>
                      <span className="text-[11px] text-slate-500">({dc.documentType})</span>
                    </div>
                    <IconActionButton action="delete"
                      type="button"
                      onClick={() =>
                        setStandardDocuments((prev) => prev.filter((d) => d.id !== dc.id))
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </IconActionButton>
                  </div>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <input
                  type="text"
                  placeholder="Rubrik på standardhandling / ritning..."
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  className="flex-1 text-xs px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <select
                  value={newDocType}
                  onChange={(e) => setNewDocType(e.target.value as DocumentType)}
                  className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg"
                >
                  <option value="Ritning (A/K/VVS/EL)">Ritning (A/K/VVS/EL)</option>
                  <option value="Teknisk specifikation">Teknisk specifikation</option>
                  <option value="OVK & SBA-dokumentation">OVK & SBA-dokumentation</option>
                  <option value="Besiktningsprotokoll">Besiktningsprotokoll</option>
                  <option value="Förfrågningsunderlag">Förfrågningsunderlag</option>
                </select>
                <select
                  value={newDocFormat}
                  onChange={(e) => setNewDocFormat(e.target.value as FileFormat)}
                  className="text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg font-mono"
                >
                  <option value="PDF">PDF</option>
                  <option value="DWG">DWG</option>
                  <option value="DOCX">DOCX</option>
                  <option value="XLSX">XLSX</option>
                </select>
                <button
                  type="button"
                  onClick={handleAddDoc}
                  className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  + Handling
                </button>
              </div>
            </div>

            {/* Builder Section: Checklists */}
            <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
              <div className="flex items-center justify-between">
                <h5 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <CheckSquare className="w-3.5 h-3.5 text-teal-600" />
                  <span>Checklistor ({checklists.length})</span>
                </h5>
              </div>
              {checklists.length > 0 && (
                <div className="space-y-2">
                  {checklists.map((cl) => (
                    <div
                      key={cl.id}
                      className="flex items-start justify-between px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs gap-2"
                    >
                      <div>
                        <span className="font-bold text-slate-900">{cl.name}</span>
                        <span className="text-[11px] text-slate-500 ml-2">({cl.items.length} punkter)</span>
                        <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">
                          {cl.items.join(' · ')}
                        </p>
                      </div>
                      <IconActionButton action="delete"
                        type="button"
                        onClick={() => setChecklists((prev) => prev.filter((c) => c.id !== cl.id))}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </IconActionButton>
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-2 pt-1">
                <input
                  type="text"
                  placeholder="Namn på checklista (t.ex. Nytt passagesystem)..."
                  value={newChecklistName}
                  onChange={(e) => setNewChecklistName(e.target.value)}
                  className="w-full text-xs px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <textarea
                  rows={4}
                  placeholder={'Skriv eller klistra in punkter (en punkt per rad)...\nBehovsanalys\nPlanering\nSlutbesiktning'}
                  value={newChecklistLines}
                  onChange={(e) => setNewChecklistLines(e.target.value)}
                  className="w-full text-xs px-3 py-1.5 border border-slate-300 rounded-lg"
                />
                <IconActionButton action="add"
                  type="button"
                  onClick={handleAddChecklist}
                  className="px-3 py-1.5 bg-slate-800 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  + Lägg till checklista i mall
                </IconActionButton>
              </div>
            </div>

            <div className="flex justify-end pt-2">
              <button
                type="submit"
                className="ds-btn-primary cursor-pointer"
              >
                Spara
              </button>
            </div>
          </form>
        ) : (
          /* BROWSE & INSPECT SAVED TEMPLATES */
          <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
            {/* Left List of Templates */}
            <div className="w-full md:w-88 border-r border-slate-200 bg-slate-50 p-4 overflow-y-auto space-y-2.5 shrink-0">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                Tillgängliga Mallar ({templates.length})
              </span>

              {templates.map((tpl) => {
                const isSelected = activeTemplate?.id === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    onClick={() => setSelectedTemplateId(tpl.id)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer space-y-1.5 ${
                      isSelected
                        ? 'bg-white border-teal-500 shadow-sm ring-1 ring-teal-500'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                        {tpl.projectType}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {tpl.estimatedDurationDays} dagar
                      </span>
                    </div>

                    <h4 className="text-xs font-bold text-slate-900 leading-snug">
                      {tpl.name}
                    </h4>

                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 pt-1">
                      <span>{(tpl.checklists || []).reduce((s, c) => s + (c.items?.length || 0), 0)} punkter</span>
                      <span>•</span>
                      <span>{tpl.phases.length} faser</span>
                      <span>•</span>
                      <span>{tpl.tasks.length} uppgifter</span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right Detail Preview of Selected Template */}
            {activeTemplate && (
              <div className="flex-1 p-6 overflow-y-auto space-y-6 bg-white">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200">
                        {activeTemplate.projectType}
                      </span>
                      {activeTemplate.isSystemTemplate ? (
                        <span className="text-[11px] font-medium text-slate-500">
                          Certifierad Regionmall
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-indigo-600">
                          Egensparad mall ({activeTemplate.createdBy})
                        </span>
                      )}
                    </div>
                    <h3 className="text-lg font-extrabold text-slate-900">
                      {activeTemplate.name}
                    </h3>
                    <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
                      {activeTemplate.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {!activeTemplate.isSystemTemplate && (
                      <PurgeOnly><IconActionButton action="delete"
                        onClick={() => onDeleteTemplate(activeTemplate.id)}
                        className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 border border-slate-200 cursor-pointer"
                        title="Ta bort mall"
                      >
                        <Trash2 className="w-4 h-4" />
                      </IconActionButton></PurgeOnly>
                    )}
                    <IconActionButton action="add"
                      type="button"
                      onClick={() => {
                        onSelectTemplateForNewProject(activeTemplate);
                      }}
                      className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer"
                      title="Använd mall för nytt projekt"
                      data-tooltip="Använd mall för nytt projekt"
                    >
                      <FolderPlus className="w-4 h-4" />
                      <span>Använd mall</span>
                    </IconActionButton>
                  </div>
                </div>

                {/* Key Template Metrics */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      Standardtidplan
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {activeTemplate.estimatedDurationDays} kalenderdagar
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      Rekommenderad Budget
                    </span>
                    <span className="text-sm font-extrabold text-slate-900">
                      {formatSEK(activeTemplate.recommendedBudgetSek)}
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-400 block">
                      Innehåll som genereras
                    </span>
                    <span className="text-sm font-extrabold text-teal-700">
                      {(activeTemplate.checklists || []).length} checklistor • {activeTemplate.phases.length} faser • {activeTemplate.tasks.length} uppgifter
                    </span>
                  </div>
                </div>

                {/* 0. Checklists */}
                {(activeTemplate.checklists || []).length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-600" />
                      <span>
                        Checklistor ({(activeTemplate.checklists || []).length} st ·{' '}
                        {(activeTemplate.checklists || []).reduce((s, c) => s + (c.items?.length || 0), 0)} punkter)
                      </span>
                    </h4>
                    <div className="space-y-3">
                      {(activeTemplate.checklists || []).map((cl) => (
                        <div key={cl.id} className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-2 text-xs">
                          <p className="font-bold text-slate-900">{cl.name}</p>
                          <ol className="list-decimal list-inside space-y-1 text-slate-700">
                            {cl.items.map((item, idx) => (
                              <li key={`${cl.id}-${idx}`} className="leading-relaxed">
                                {item}
                              </li>
                            ))}
                          </ol>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* 1. Phases / Milestones */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Flag className="w-3.5 h-3.5 text-amber-500" />
                    <span>Faser & Milstolpar ({activeTemplate.phases.length})</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeTemplate.phases.map((ph) => (
                      <div
                        key={ph.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-teal-100 text-teal-800">
                              Dag +{ph.dayOffset}
                            </span>
                            {ph.isCriticalPath && (
                              <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 border border-rose-200">
                                Kritisk linje
                              </span>
                            )}
                          </div>
                          <p className="font-semibold text-slate-900">{ph.title}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 2. Tasks */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <CheckSquare className="w-3.5 h-3.5 text-teal-600" />
                    <span>Förkonfigurerade Kanban-uppgifter ({activeTemplate.tasks.length})</span>
                  </h4>
                  <div className="space-y-2">
                    {activeTemplate.tasks.map((tk) => (
                      <div
                        key={tk.id}
                        className="p-3 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                      >
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900">{tk.title}</span>
                            <span className="text-[10px] font-bold px-2 py-0.2 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                              {tk.priority}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500">{tk.description}</p>
                        </div>
                        <div className="text-right shrink-0 text-[11px]">
                          <div className="font-semibold text-slate-700">{tk.assignedRole}</div>
                          <div className="font-mono text-slate-400">Dag +{tk.dueDayOffset}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* 3. Standard Documents */}
                <div className="space-y-2">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Standardritningar & Handlingar ({activeTemplate.standardDocuments.length})</span>
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeTemplate.standardDocuments.map((doc) => (
                      <div
                        key={doc.id}
                        className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-800 border border-indigo-200">
                            {doc.fileFormat} • {doc.version}
                          </span>
                          <span className="text-[10px] text-slate-500">{doc.documentType}</span>
                        </div>
                        <p className="font-bold text-slate-900">{doc.title}</p>
                        <p className="text-[11px] text-slate-500">{doc.notes}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
    , document.body
  ) : null;
};
