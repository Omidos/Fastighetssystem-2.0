import { IconActionButton } from './IconActionButton';
import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Property, Project, ProjectType, ProjectTemplate, AppUser } from '../types/index.ts';
import { PROJECT_TYPES, isFixedProjectType } from '../utils/projectTypes.ts';
import { Plus, X } from 'lucide-react';
import { clearFormDraft, loadFormDraft, saveFormDraft } from '../utils/formDrafts.ts';
import { buildChecklistForProjectType, isRelocationType } from '../utils/projectModule.ts';

const PROJECT_DRAFT_SCOPE = 'project-create';
const PROJECT_DRAFT_ID = 'new';

interface CreateProjectModalProps {
  properties: Property[];
  users?: AppUser[];
  activeUser?: AppUser;
  templates?: ProjectTemplate[];
  initialTemplate?: ProjectTemplate | null;
  isOpen: boolean;
  onClose: () => void;
  onCreate: (project: Partial<Project> & { templateId?: string }) => Promise<void>;
  onCreateTemplate?: (template: Partial<ProjectTemplate>) => Promise<ProjectTemplate>;
}

export const CreateProjectModal: React.FC<CreateProjectModalProps> = ({
  properties,
  users = [],
  activeUser,
  templates = [],
  initialTemplate = null,
  isOpen,
  onClose,
  onCreate,
  onCreateTemplate,
}) => {
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(initialTemplate?.id || '');
  const [name, setName] = useState('');
  const [propertyId, setPropertyId] = useState('');
  const [projectNumber, setProjectNumber] = useState('');
  const [description, setDescription] = useState('');
  const [projectLeader, setProjectLeader] = useState('');
  const [projectLeaderEmail, setProjectLeaderEmail] = useState('');
  const [projectType, setProjectType] = useState<ProjectType>('Underhåll');
  const [responsibleUserId, setResponsibleUserId] = useState('');
  const [memberUserIds, setMemberUserIds] = useState<string[]>([]);
  const [budgetTotalSek, setBudgetTotalSek] = useState<number>(0);
  const [startDate, setStartDate] = useState(new Date().toISOString().split('T')[0]);
  const [endDate, setEndDate] = useState(new Date(Date.now() + 180 * 86400000).toISOString().split('T')[0]);
  const [extraPropertyIds, setExtraPropertyIds] = useState<string[]>([]);
  const [needsAnalysis, setNeedsAnalysis] = useState('');
  const [verksamhetspaverkan, setVerksamhetspaverkan] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [withChecklist, setWithChecklist] = useState(true);
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [creatingTemplate, setCreatingTemplate] = useState(false);
  const [showMore, setShowMore] = useState(Boolean(initialTemplate));
  const [templateName, setTemplateName] = useState('');
  const [templateLines, setTemplateLines] = useState('');
  const [templateError, setTemplateError] = useState('');
  const [savingTemplate, setSavingTemplate] = useState(false);
  const addTemplateButton = useRef<HTMLButtonElement>(null);
  const templateNameInput = useRef<HTMLInputElement>(null);
  const returnToTemplateButton = useRef(false);

  useEffect(() => {
    if (!isOpen) return;
    if (creatingTemplate) {
      templateNameInput.current?.focus();
    } else if (returnToTemplateButton.current) {
      returnToTemplateButton.current = false;
      addTemplateButton.current?.focus();
    }
  }, [creatingTemplate, isOpen]);

  const closeTemplate = () => {
    if (savingTemplate) return;
    returnToTemplateButton.current = true;
    setCreatingTemplate(false);
  };

  const applyTemplateDefaults = (tpl: ProjectTemplate | undefined, currentStartDate: string) => {
    if (!tpl) return;
    setProjectType(isFixedProjectType(tpl.projectType) ? tpl.projectType : 'Övrigt');
    setBudgetTotalSek(tpl.recommendedBudgetSek);
    if (!description.trim()) {
      setDescription(tpl.description);
    }
    if (!name.trim()) {
      setName(`${tpl.name.replace(/^Standardmall:\s*/i, '')}`);
    }
    const baseTime = currentStartDate ? new Date(currentStartDate).getTime() : Date.now();
    const targetEnd = new Date(baseTime + tpl.estimatedDurationDays * 86400000).toISOString().split('T')[0];
    setEndDate(targetEnd);
  };
  useEffect(() => {
    if (!isOpen) return;
    const saved = !initialTemplate
      ? loadFormDraft<{
          selectedTemplateId?: string;
          name?: string;
          propertyId?: string;
          projectNumber?: string;
          description?: string;
          projectLeader?: string;
          projectLeaderEmail?: string;
          projectType?: ProjectType;
          budgetTotalSek?: number;
          startDate?: string;
          endDate?: string;
        }>(PROJECT_DRAFT_SCOPE, PROJECT_DRAFT_ID)
      : null;
    const today = new Date().toISOString().slice(0, 10);
    setFormError('');
    setCreatingTemplate(false);
    returnToTemplateButton.current = false;
    if (saved) {
      setShowMore(true);
      setPropertyId(saved.data.propertyId || '');
      setSelectedTemplateId(saved.data.selectedTemplateId || '');
      setDescription(saved.data.description || '');
      setName(saved.data.name || '');
      setProjectNumber(saved.data.projectNumber || '');
      setProjectLeader(saved.data.projectLeader || '');
      setProjectLeaderEmail(saved.data.projectLeaderEmail || '');
      setProjectType(saved.data.projectType && isFixedProjectType(saved.data.projectType) ? saved.data.projectType : 'Underhåll');
      setBudgetTotalSek(Number.isFinite(saved.data.budgetTotalSek) ? Number(saved.data.budgetTotalSek) : 0);
      setStartDate(saved.data.startDate || today);
      setEndDate(saved.data.endDate || new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10));
      return;
    }
    setShowMore(Boolean(initialTemplate));
    setPropertyId('');
    setSelectedTemplateId(initialTemplate?.id || '');
    setDescription(initialTemplate?.description || '');
    setName(initialTemplate?.name.replace(/^Standardmall:\s*/i, '') || '');
    setProjectNumber('');
    setProjectLeader('');
    setProjectLeaderEmail('');
    setProjectType(initialTemplate && isFixedProjectType(initialTemplate.projectType) ? initialTemplate.projectType : 'Underhåll');
    setBudgetTotalSek(initialTemplate?.recommendedBudgetSek ?? 0);
    setStartDate(today);
    const durationDays = initialTemplate?.estimatedDurationDays ?? 180;
    setEndDate(new Date(Date.now() + durationDays * 86400000).toISOString().slice(0, 10));
  }, [isOpen, initialTemplate]);

  useEffect(() => {
    if (!isOpen) return;
    if (!name.trim() && !description.trim() && !projectNumber.trim() && !projectLeader.trim()) return;
    saveFormDraft(PROJECT_DRAFT_SCOPE, PROJECT_DRAFT_ID, {
      selectedTemplateId,
      name,
      propertyId,
      projectNumber,
      description,
      projectLeader,
      projectLeaderEmail,
      projectType,
      budgetTotalSek,
      startDate,
      endDate,
    });
  }, [
    isOpen,
    selectedTemplateId,
    name,
    propertyId,
    projectNumber,
    description,
    projectLeader,
    projectLeaderEmail,
    projectType,
    budgetTotalSek,
    startDate,
    endDate,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (creatingTemplate) {
        closeTemplate();
      } else if (!isSubmitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose, creatingTemplate, savingTemplate, isSubmitting]);

  if (!isOpen) return null;

  const handleTemplateChange = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = templates.find(t => t.id === tplId);
    if (tpl) {
      applyTemplateDefaults(tpl, startDate);
    } else {
      setBudgetTotalSek(0);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!name.trim() || !properties.some((p) => p.id === propertyId && !p.archived)) {
      setFormError('Välj en fastighet och skriv vad projektet gäller.');
      return;
    }
    if (!Number.isFinite(budgetTotalSek) || budgetTotalSek < 0 || (startDate && endDate && endDate < startDate)) {
      setFormError('Kontrollera budgeten och att slutdatum inte är före startdatum.');
      return;
    }
    setFormError('');
    setIsSubmitting(true);
    try {
      const year = (startDate || new Date().toISOString()).slice(0, 4);
      await onCreate({
        name: name.trim(), propertyId,
        projectNumber: projectNumber.trim() || ('PRJ-' + year + '-' + crypto.randomUUID().slice(0, 8).toUpperCase()),
        description: description.trim(),
        projectLeader: users.find(u => u.id === responsibleUserId)?.name || projectLeader.trim() || activeUser?.name || '',
        projectLeaderEmail: users.find(u => u.id === responsibleUserId)?.email || projectLeaderEmail.trim() || activeUser?.email || '',
        responsibleUserId: responsibleUserId || activeUser?.id,
        memberUserIds: memberUserIds.filter(id => id !== (responsibleUserId || activeUser?.id)),
        projectType, status: 'Planering', budgetTotalSek, spentTotalSek: 0,
        startDate, endDate, progressPercent: 0, templateId: selectedTemplateId || undefined,
        propertyIds: [...new Set([propertyId, ...extraPropertyIds])],
        needsAnalysis: needsAnalysis.trim() || undefined,
        verksamhetspaverkan: verksamhetspaverkan.trim() || undefined,
        supplierBids: supplierName.trim()
          ? [{ id: crypto.randomUUID(), supplierName: supplierName.trim() }]
          : undefined,
        checklists: withChecklist ? [buildChecklistForProjectType(projectType)] : undefined,
      });
      clearFormDraft(PROJECT_DRAFT_SCOPE, PROJECT_DRAFT_ID);
      onClose();
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Projektet kunde inte sparas.');
    } finally { setIsSubmitting(false); }
  };

  const saveTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateTemplate || savingTemplate) return;
    const trimmedName = templateName.trim();
    if (!trimmedName) {
      setTemplateError('Skriv ett namn på mallen.');
      return;
    }
    const items = templateLines.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    setTemplateError('');
    setSavingTemplate(true);
    try {
      const created = await onCreateTemplate({
        name: trimmedName,
        description: '',
        projectType: 'Lokalanpassning',
        estimatedDurationDays: 180,
        recommendedBudgetSek: 0,
        phases: [],
        tasks: [],
        standardDocuments: [],
        checklists: items.length ? [{ id: crypto.randomUUID(), name: trimmedName, items }] : [],
      });
      setSelectedTemplateId(created.id);
      if (!name.trim()) setName(created.name);
      returnToTemplateButton.current = true;
      setCreatingTemplate(false);
    } catch (error) {
      setTemplateError(error instanceof Error ? error.message : 'Mallen kunde inte sparas.');
    } finally {
      setSavingTemplate(false);
    }
  };

  if (typeof document === 'undefined') return null;

  if (creatingTemplate) return createPortal(
    <div onClick={closeTemplate} role="dialog" aria-modal="true" aria-labelledby="new-project-template-title" className="ds-modal-backdrop">
      <div onClick={(e) => e.stopPropagation()} className="ds-modal-panel ds-form-dialog max-w-md w-full p-5 space-y-4 overflow-y-auto">
        <div className="ds-form-heading flex items-center justify-between gap-3">
          <h3 id="new-project-template-title" className="text-base font-bold">Ny projektmall</h3>
          <IconActionButton action="close" type="button" onClick={closeTemplate} disabled={savingTemplate} title="Stäng" aria-label="Stäng" className="ds-icon-btn ds-btn-secondary"><X className="w-4 h-4" /></IconActionButton>
        </div>
        <form onSubmit={saveTemplate} className="space-y-3">
          <label className="block text-sm font-medium">Mallens namn
            <input ref={templateNameInput} required maxLength={120} value={templateName} onChange={(e) => setTemplateName(e.target.value)} disabled={savingTemplate} placeholder="T.ex. Flytt" className="ds-input mt-1" />
          </label>
          <label className="block text-sm font-medium">Checklistpunkter (en per rad)
            <textarea rows={7} maxLength={15000} value={templateLines} onChange={(e) => setTemplateLines(e.target.value)} disabled={savingTemplate} placeholder={'Avtal\nRitningar\nMöte med verksamheten'} className="ds-input mt-1" />
          </label>
          {templateError && <p className="text-sm text-rose-700" role="alert">{templateError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={closeTemplate} disabled={savingTemplate} className="ds-btn-secondary">Avbryt</button>
            <button type="submit" disabled={savingTemplate || !templateName.trim()} className="ds-btn-primary">{savingTemplate ? 'Sparar…' : 'Spara mall'}</button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );

  return createPortal(
    <div onClick={() => !isSubmitting && onClose()} role="dialog" aria-modal="true" aria-labelledby="new-project-title" className="ds-modal-backdrop">
      <div onClick={(e) => e.stopPropagation()} className="ds-modal-panel ds-form-dialog max-w-xl w-full p-5 space-y-4 overflow-y-auto">
        <div className="ds-form-heading flex items-center justify-between gap-3">
          <h3 id="new-project-title" className="text-base font-bold">Nytt projekt</h3>
          <IconActionButton action="close" type="button" onClick={onClose} disabled={isSubmitting} title="Stäng" aria-label="Stäng" className="ds-icon-btn ds-btn-secondary"><X className="w-4 h-4" /></IconActionButton>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3">
          <label className="block text-sm font-medium">Fastighet
            <select required value={propertyId} onChange={(e) => setPropertyId(e.target.value)} className="ds-input mt-1">
              <option value="">Välj fastighet</option>
              {properties.filter(p => !p.archived).map(p => <option key={p.id} value={p.id}>{p.objectNo ? p.objectNo + ' · ' : ''}{p.name}</option>)}
            </select>
          </label>
          <label className="block text-sm font-medium">Vad gäller projektet?
            <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="T.ex. Byta entrédörr" className="ds-input mt-1" />
          </label>
          <label className="block text-sm font-medium">Budget (kr, valfritt)
            <input type="number" min={0} step="0.01" value={budgetTotalSek || ''} onChange={(e) => setBudgetTotalSek(Number(e.target.value))} placeholder="Kan läggas till senare" className="ds-input mt-1" />
          </label>
          <label className="block text-sm font-medium">Projekttyp
            <select value={projectType} onChange={(e) => setProjectType(e.target.value as ProjectType)} className="ds-input mt-1">
              {PROJECT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          {users.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              <label className="block font-medium">Projektansvarig
                <select value={responsibleUserId} onChange={(e) => setResponsibleUserId(e.target.value)} className="ds-input mt-1">
                  <option value="">{activeUser ? `Jag (${activeUser.name})` : 'Välj användare'}</option>
                  {users.filter(u => u.active !== false).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <fieldset>
                <legend className="font-medium">Medverkande lokalsamordnare</legend>
                <div className="mt-1 grid grid-cols-1 gap-1 max-h-28 overflow-y-auto">
                  {users.filter(u => u.active !== false && u.id !== responsibleUserId && u.id !== activeUser?.id).map(u => (
                    <label key={u.id} className="flex items-center gap-2">
                      <input type="checkbox" checked={memberUserIds.includes(u.id)} onChange={(e) => setMemberUserIds(prev => e.target.checked ? [...prev, u.id] : prev.filter(id => id !== u.id))} />
                      {u.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            </div>
          )}
          <details className="pt-2 text-sm" open={showMore} onToggle={(e) => setShowMore(e.currentTarget.open)}>
            <summary className="cursor-pointer font-medium">Fler uppgifter</summary>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-3">
              {(templates.length > 0 || onCreateTemplate) && <div className="sm:col-span-2">
                <label htmlFor="new-project-template" className="block font-medium">Projektmall</label>
                <div className="mt-1 flex items-center gap-2">
                  <select id="new-project-template" value={selectedTemplateId} onChange={(e) => handleTemplateChange(e.target.value)} className="ds-input min-w-0 flex-1">
                    <option value="">Ingen mall</option>
                    {templates.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                  </select>
                  {onCreateTemplate && <IconActionButton action="add"
                    ref={addTemplateButton}
                    type="button"
                    disabled={isSubmitting}
                    onClick={() => {
                      setTemplateName('');
                      setTemplateLines('');
                      setTemplateError('');
                      setCreatingTemplate(true);
                    }}
                    className="ds-icon-btn ds-btn-secondary shrink-0"
                    aria-label="Ny projektmall"
                    title="Ny projektmall"
                  ><Plus className="h-4 w-4" aria-hidden="true" /></IconActionButton>}
                </div>
              </div>}
              <label className="block">Projektnummer<input value={projectNumber} onChange={(e) => setProjectNumber(e.target.value)} placeholder="Skapas automatiskt" className="ds-input mt-1" /></label>
              <label className="block">Projektledare<input value={projectLeader} onChange={(e) => setProjectLeader(e.target.value)} className="ds-input mt-1" /></label>
              <label className="block">E-post<input type="email" value={projectLeaderEmail} onChange={(e) => setProjectLeaderEmail(e.target.value)} className="ds-input mt-1" /></label>
              <label className="block">Startdatum<input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="ds-input mt-1" /></label>
              <label className="block">Slutdatum<input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="ds-input mt-1" /></label>
              <label className="block sm:col-span-2">Beskrivning<textarea rows={2} value={description} onChange={(e) => setDescription(e.target.value)} className="ds-input mt-1" /></label>
              <fieldset className="sm:col-span-2">
                <legend className="font-medium">Fler fastigheter i projektet (valfritt)</legend>
                <div className="mt-1 grid grid-cols-1 sm:grid-cols-2 gap-1 max-h-36 overflow-y-auto">
                  {properties.filter(p => !p.archived && p.id !== propertyId).map(p => (
                    <label key={p.id} className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={extraPropertyIds.includes(p.id)} onChange={(e) => setExtraPropertyIds(prev => e.target.checked ? [...prev, p.id] : prev.filter(id => id !== p.id))} />
                      {p.name}
                    </label>
                  ))}
                </div>
              </fieldset>
              <label className="block sm:col-span-2">Behovsanalys<textarea rows={2} value={needsAnalysis} onChange={(e) => setNeedsAnalysis(e.target.value)} placeholder="Vad är problemet och hur ofta händer det?" className="ds-input mt-1" /></label>
              <label className="block sm:col-span-2">Verksamhetspåverkan<textarea rows={2} value={verksamhetspaverkan} onChange={(e) => setVerksamhetspaverkan(e.target.value)} placeholder="Vilka verksamheter påverkas och hur?" className="ds-input mt-1" /></label>
              <label className="block sm:col-span-2">Leverantör (valfritt)<input value={supplierName} onChange={(e) => setSupplierName(e.target.value)} placeholder="Kan läggas till senare med anbud och avtal" className="ds-input mt-1" /></label>
              <label className="flex items-center gap-2 sm:col-span-2">
                <input type="checkbox" checked={withChecklist} onChange={(e) => setWithChecklist(e.target.checked)} />
                {isRelocationType(projectType)
                  ? 'Skapa flytt-/startchecklista med beroenden (IT och passage först när bygget är klart)'
                  : 'Skapa färdig projektchecklista (behov till uppföljning)'}
              </label>
            </div>
          </details>
          {formError && <p role="alert" className="text-sm" style={{ color: 'var(--ds-danger)' }}>{formError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            {(name.trim() || description.trim() || projectNumber.trim() || projectLeader.trim() || projectLeaderEmail.trim()) && (
              <IconActionButton action="clear"
                type="button"
                className="ds-btn-secondary mr-auto text-xs"
                onClick={() => {
                  const today = new Date().toISOString().slice(0, 10);
                  clearFormDraft(PROJECT_DRAFT_SCOPE, PROJECT_DRAFT_ID);
                  setName('');
                  setPropertyId('');
                  setSelectedTemplateId('');
                  setProjectNumber('');
                  setDescription('');
                  setProjectLeader('');
                  setProjectLeaderEmail('');
                  setProjectType('Underhåll');
                  setBudgetTotalSek(0);
                  setStartDate(today);
                  setEndDate(new Date(Date.now() + 180 * 86400000).toISOString().slice(0, 10));
                  setFormError('');
                }}
                disabled={isSubmitting}
                title="Rensa sparat utkast för nytt projekt"
              >
                Kasta utkast
              </IconActionButton>
            )}
            <button type="button" className="ds-btn-secondary" onClick={onClose} disabled={isSubmitting}>Avbryt</button>
            <button type="submit" disabled={isSubmitting || !propertyId || !name.trim()} className="ds-btn-primary">{isSubmitting ? 'Skapar…' : 'Skapa projekt'}</button>
          </div>
        </form>
      </div>
    </div>, document.body
  );
};


