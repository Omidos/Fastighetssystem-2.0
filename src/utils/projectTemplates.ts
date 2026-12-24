import {
  ProjectChecklist,
  ProjectChecklistTemplate,
  ProjectTemplate,
  TemplateChecklistItem,
} from '../types/index.ts';

/**
 * Språkgranskade, korta och handlingsinriktade checklistepunkter för "Nytt passagesystem".
 */
export const NYTT_PASSAGESYSTEM_STEPS: string[] = [
  'Behovsanalys',
  'Planering',
  'Utred behov av larmsystem',
  'Kontrollera flyttplaner och pågående projekt i fastigheten',
  'Ta fram ritningar',
  'Platsbesök med leverantör och chef',
  'Inventera dörrar och antal taggläsare',
  'Kravställ anbud: material, arbete, taggar, bordsläsare, adminutbildning samt larmutbildning med lathund',
  'Granska inkommet anbud',
  'Besluta och svara på anbud',
  'Startmöte med verksamhet, fastighetsägare och eventuella grannverksamheter',
  'Planera projektstart, avstämningar och uppföljning',
  'Mittmöte för lägesavstämning och fortsatt plan (vid större projekt)',
  'Planera behörigheter och larmtider',
  'Utbildning och stöd kring tagghantering',
  'Slutbesiktning',
  'Uppföljning',
];

export const DEFAULT_PASSAGE_PROJECT_TEMPLATE: ProjectTemplate = {
  id: 'tpl-nytt-passagesystem',
  name: 'Nytt passagesystem',
  description:
    'Komplett projektmall med checklista och nyckelfaser för införande eller byte av passagesystem och eventuellt larmsystem.',
  projectType: 'Passage och larm',
  estimatedDurationDays: 90,
  recommendedBudgetSek: 250000,
  phases: [
    { id: 'ph-pass-1', title: 'Behovsanalys, ritningar & platsbesök', dayOffset: 14, isCriticalPath: false },
    { id: 'ph-pass-2', title: 'Anbud granskat & beslutat', dayOffset: 35, isCriticalPath: true },
    { id: 'ph-pass-3', title: 'Startmöte, installation & behörigheter', dayOffset: 65, isCriticalPath: true },
    { id: 'ph-pass-4', title: 'Slutbesiktning & uppföljning', dayOffset: 90, isCriticalPath: true },
  ],
  tasks: [],
  standardDocuments: [],
  checklists: [
    {
      id: 'tpl-cl-nytt-passagesystem',
      name: 'Nytt passagesystem',
      items: [...NYTT_PASSAGESYSTEM_STEPS],
    },
  ],
  isSystemTemplate: true,
  createdBy: 'System',
  createdAt: '2026-12-09T00:00:00.000Z',
};

export const DEFAULT_PASSAGE_CHECKLIST_TEMPLATE: ProjectChecklistTemplate = {
  id: 'tpl-nytt-passagesystem',
  name: 'Nytt passagesystem',
  category: 'Passage & Larm',
  isDefault: true,
  steps: NYTT_PASSAGESYSTEM_STEPS.map((title, idx) => ({
    id: `step-${idx + 1}`,
    title,
  })),
  updatedAt: '2026-12-09T00:00:00.000Z',
  updatedBy: 'System',
};

/** Bygger färdiga ProjectChecklist-objekt (nollställda) från mallens checklistor. */
export function instantiateTemplateChecklists(
  templateChecklists: TemplateChecklistItem[] | undefined,
  templateId?: string
): ProjectChecklist[] {
  if (!Array.isArray(templateChecklists) || templateChecklists.length === 0) return [];
  const now = new Date().toISOString();
  const stamp = Date.now();
  return templateChecklists
    .filter((cl) => cl && (cl.name?.trim() || (cl.items && cl.items.length > 0)))
    .map((cl, cIdx) => ({
      id: `cl-${stamp}-${cIdx}-${Math.random().toString(36).slice(2, 5)}`,
      templateId: templateId || cl.id || null,
      name: (cl.name || 'Checklista').trim(),
      items: (cl.items || [])
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .map((title, iIdx) => ({
          id: `cli-${stamp}-${cIdx}-${iIdx}-${Math.random().toString(36).slice(2, 5)}`,
          title,
          done: false,
          doneAt: null,
          doneBy: null,
        })),
      createdAt: now,
      updatedAt: now,
    }));
}

/** Konverterar ett projekts befintliga checklistor till återanvändbara mall-checklistor. */
export function extractTemplateChecklistsFromProject(
  projectChecklists: ProjectChecklist[] | undefined
): TemplateChecklistItem[] {
  if (!Array.isArray(projectChecklists) || projectChecklists.length === 0) return [];
  const stamp = Date.now();
  return projectChecklists
    .filter((cl) => cl && Array.isArray(cl.items) && cl.items.length > 0)
    .map((cl, idx) => ({
      id: `tc-${stamp}-${idx}`,
      name: (cl.name || 'Checklista').trim(),
      items: cl.items.map((it) => String(it.title || '').trim()).filter(Boolean),
    }));
}

/** Säkerställer att standardmallen "Nytt passagesystem" alltid finns tillgänglig bland projektmallarna. */
export function ensureDefaultProjectTemplates(templates: ProjectTemplate[]): ProjectTemplate[] {
  const list = Array.isArray(templates) ? [...templates] : [];
  const exists = list.some(
    (t) =>
      t.id === DEFAULT_PASSAGE_PROJECT_TEMPLATE.id ||
      t.name.trim().toLowerCase() === 'nytt passagesystem'
  );
  if (!exists) {
    list.unshift({
      ...DEFAULT_PASSAGE_PROJECT_TEMPLATE,
      phases: DEFAULT_PASSAGE_PROJECT_TEMPLATE.phases.map((p) => ({ ...p })),
      checklists: (DEFAULT_PASSAGE_PROJECT_TEMPLATE.checklists || []).map((c) => ({
        ...c,
        items: [...c.items],
      })),
    });
  }
  return list;
}
