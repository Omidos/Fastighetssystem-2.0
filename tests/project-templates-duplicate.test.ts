import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PASSAGE_PROJECT_TEMPLATE,
  NYTT_PASSAGESYSTEM_STEPS,
  ensureDefaultProjectTemplates,
  instantiateTemplateChecklists,
} from '../src/utils/projectTemplates.ts';
import { storage } from '../server/storage.ts';

describe('Projektmallar med checklistor & duplicering av projekt', () => {
  it('innehåller standardmallen "Nytt passagesystem" med 17 språkgranskade punkter', () => {
    expect(NYTT_PASSAGESYSTEM_STEPS).toHaveLength(17);
    expect(DEFAULT_PASSAGE_PROJECT_TEMPLATE.name).toBe('Nytt passagesystem');
    expect(DEFAULT_PASSAGE_PROJECT_TEMPLATE.checklists?.[0]?.items).toEqual(NYTT_PASSAGESYSTEM_STEPS);
    const list = ensureDefaultProjectTemplates([]);
    expect(list.some((t) => t.id === 'tpl-nytt-passagesystem')).toBe(true);
  });

  it('applicerar mallens checklista på befintligt projekt, sparar som mall och duplicerar projekt med nollställda avbockningar', () => {
    const prop = storage.createProperty({
      name: 'Testboende Passage',
      propertyCode: 'TEST-PASS-1',
      address: 'Testgatan 1',
      municipality: 'Exempelstaden',
      totalAreaM2: 1200,
    });
    const proj = storage.createProject({
      propertyId: prop.id,
      projectNumber: 'PRJ-2026-991',
      name: 'Passagesystem Hus A',
      description: 'Införande av nytt passagesystem',
      projectLeader: 'Fiktiv Samordnare',
      projectLeaderEmail: 'samordnare@example.invalid',
      projectType: 'Lokalanpassning',
      status: 'Genomförande',
      budgetTotalSek: 200000,
      spentTotalSek: 50000,
      startDate: '2026-12-09',
      endDate: '2027-03-01',
      progressPercent: 40,
      milestones: [],
    });

    // Skapa och applicera mallen på ett befintligt projekt
    const createdTpl = storage.createTemplate({
      name: DEFAULT_PASSAGE_PROJECT_TEMPLATE.name,
      description: DEFAULT_PASSAGE_PROJECT_TEMPLATE.description,
      projectType: DEFAULT_PASSAGE_PROJECT_TEMPLATE.projectType,
      estimatedDurationDays: DEFAULT_PASSAGE_PROJECT_TEMPLATE.estimatedDurationDays,
      recommendedBudgetSek: DEFAULT_PASSAGE_PROJECT_TEMPLATE.recommendedBudgetSek,
      phases: DEFAULT_PASSAGE_PROJECT_TEMPLATE.phases,
      tasks: DEFAULT_PASSAGE_PROJECT_TEMPLATE.tasks,
      standardDocuments: DEFAULT_PASSAGE_PROJECT_TEMPLATE.standardDocuments,
      checklists: DEFAULT_PASSAGE_PROJECT_TEMPLATE.checklists,
      createdBy: 'Test',
    });
    const applied = storage.applyTemplateToProject(proj.id, createdTpl.id);
    expect(applied).toBeDefined();
    expect(applied!.project.checklists?.length).toBe(1);
    expect(applied!.project.checklists?.[0].items).toHaveLength(17);

    // Bocka av första punkten
    const ticked = (applied!.project.checklists || []).map((cl) => ({
      ...cl,
      items: cl.items.map((it, idx) => (idx === 0 ? { ...it, done: true, doneBy: 'Fiktiv Samordnare' } : it)),
    }));
    storage.updateProject(proj.id, { checklists: ticked });

    // Spara som ny projektmall (ska bevara checklistan)
    const savedTpl = storage.saveProjectAsTemplate(proj.id, 'Egen passagemall', 'Beskrivning', 'Fiktiv Samordnare');
    expect(savedTpl).toBeDefined();
    expect(savedTpl!.checklists?.[0].items).toHaveLength(17);

    // Duplicera projektet med nytt namn (checklistan ska kopieras men vara nollställd!)
    const dup = storage.duplicateProject(
      proj.id,
      { name: 'Passagesystem Hus B', propertyId: prop.id, copyChecklists: true, copyMilestones: true },
      'Fiktiv Samordnare'
    );
    expect(dup).toBeDefined();
    expect(dup!.project.name).toBe('Passagesystem Hus B');
    expect(dup!.project.status).toBe('Planering');
    expect(dup!.project.spentTotalSek).toBe(0);
    expect(dup!.project.checklists?.[0].items).toHaveLength(17);
    expect(dup!.project.checklists?.[0].items[0].done).toBe(false);

    // Instansiering av mall-checklistor ger unika ID:n
    const inst = instantiateTemplateChecklists(DEFAULT_PASSAGE_PROJECT_TEMPLATE.checklists, 'tpl-nytt-passagesystem');
    expect(inst[0].items.every((i) => i.done === false)).toBe(true);
  });
});
