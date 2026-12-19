import { describe, expect, it } from 'vitest';
import { storage } from '../server/storage.ts';
import { fastighetStorage } from '../server/fastighetStorage.ts';

describe('QA Swarm Regression Tests — Storage & Domain Hardening', () => {
  const ensureTestProperty = () =>
    storage.getAllProperties()[0] ||
    storage.createProperty({
      name: 'QA Testfastighet',
      propertyCode: 'QA-TEST-1',
      address: 'Testgatan 1',
      municipality: 'Teststad',
      totalAreaM2: 500,
    });

  it('H10: applyTemplateToProject kraschar inte på minimal mall utan tasks/standardDocuments', () => {
    const prop = ensureTestProperty();
    expect(prop).toBeTruthy();
    const project = storage.createProject({
      propertyId: prop.id,
      projectNumber: 'PRJ-QA-H10',
      name: 'Malltest',
      description: '',
      projectLeader: 'Test',
      projectLeaderEmail: 'test@example.invalid',
      projectType: 'Nybyggnation',
      status: 'Planering',
      budgetTotalSek: 100000,
      spentTotalSek: 0,
      startDate: '2026-06-01',
      endDate: '2026-09-01',
      progressPercent: 0,
      contacts: [],
      relocations: [],
      milestones: [],
    });
    const minimalTpl = storage.createTemplate({
      name: 'Minimal Mall',
      description: '',
      projectType: 'Nybyggnation',
      estimatedDurationDays: 30,
      recommendedBudgetSek: 0,
      createdBy: 'QA',
    } as unknown as Parameters<typeof storage.createTemplate>[0]);

    const applied = storage.applyTemplateToProject(project.id, minimalTpl.id);
    expect(applied).toBeTruthy();
    expect(applied!.createdTasks).toEqual([]);
    expect(applied!.createdDocuments).toEqual([]);

    storage.deleteTemplate(minimalTpl.id);
    storage.deleteProject(project.id);
  });

  it('H11: saveAnnotations returnerar undefined för okänt dokument och hanterar icke-array säkert', () => {
    expect(storage.saveAnnotations('nonexistent-doc-id', [])).toBeUndefined();
    const prop = ensureTestProperty();
    const proj = storage.createProject({
      propertyId: prop.id,
      projectNumber: 'PRJ-QA-H11',
      name: 'Annoteringstest',
      description: '',
      projectLeader: 'Test',
      projectLeaderEmail: 'test@example.invalid',
      projectType: 'Nybyggnation',
      status: 'Planering',
      budgetTotalSek: 0,
      spentTotalSek: 0,
      startDate: '2026-06-01',
      endDate: '2026-07-01',
      progressPercent: 0,
      contacts: [],
      relocations: [],
      milestones: [],
    });
    const doc = storage.createDocument({
      projectId: proj.id,
      title: 'Ritning A',
      documentType: 'Ritning (A/K/VVS/EL)',
      fileFormat: 'PDF',
      version: '1.0',
      fileSize: '1 MB',
      fileUrl: '/test.pdf',
      uploadedBy: 'QA',
    });
    const saved = storage.saveAnnotations(doc.id, { bad: 1 } as unknown as []);
    expect(Array.isArray(saved)).toBe(true);
    expect(storage.deleteAnnotation(doc.id, 'missing')).toBe(false);

    storage.deleteDocument(doc.id);
    storage.deleteProject(proj.id);
  });

  it('M10: convertActionItemToTask förhindrar dubblettkonvertering och undefined-strängar', () => {
    const prop = ensureTestProperty();
    const proj = storage.createProject({
      propertyId: prop.id,
      projectNumber: 'PRJ-QA-M10',
      name: 'Mötestest',
      description: '',
      projectLeader: 'Test',
      projectLeaderEmail: 'test@example.invalid',
      projectType: 'Nybyggnation',
      status: 'Planering',
      budgetTotalSek: 0,
      spentTotalSek: 0,
      startDate: '2026-06-01',
      endDate: '2026-07-01',
      progressPercent: 0,
      contacts: [],
      relocations: [],
      milestones: [],
    });
    const meeting = storage.createMeeting({
      projectId: proj.id,
      title: 'Byggmöte 1',
      meetingDate: '',
      startTime: '09:00',
      endTime: '10:00',
      location: 'Teams',
      organizer: 'QA',
      attendees: [],
      agenda: '',
      protocolSummary: '',
      status: 'Genomfört',
      actionItems: [
        {
          id: 'ai-qa-1',
          meetingId: 'm-1',
          projectId: proj.id,
          description: 'Beställ ritning',
          itemType: undefined as unknown as 'Åtgärd',
          assignedTo: 'QA',
          dueDate: '2026-07-01',
        },
      ],
    });
    const first = storage.convertActionItemToTask(meeting.id, 'ai-qa-1');
    expect(first).toBeTruthy();
    expect(first!.description).not.toContain('undefined');
    const second = storage.convertActionItemToTask(meeting.id, 'ai-qa-1');
    expect(second).toBeUndefined();

    storage.deleteProject(proj.id);
  });

  it('L3: duplicateProject sätter rätt projectId på kopierade milstolpar', () => {
    const prop = ensureTestProperty();
    const src = storage.createProject({
      propertyId: prop.id,
      projectNumber: 'PRJ-QA-L3',
      name: 'Originalprojekt',
      description: '',
      projectLeader: 'Test',
      projectLeaderEmail: 'test@example.invalid',
      projectType: 'Nybyggnation',
      status: 'Planering',
      budgetTotalSek: 50000,
      spentTotalSek: 0,
      startDate: '2026-06-01',
      endDate: '2026-10-01',
      progressPercent: 0,
      contacts: [],
      relocations: [],
      milestones: [
        {
          id: 'ms-src-1',
          projectId: 'src',
          title: 'Besiktning',
          targetDate: '2026-08-01',
          completed: false,
          isCriticalPath: true,
        },
      ],
    });
    const dup = storage.duplicateProject(src.id, { name: 'Kopia L3', copyMilestones: true }, 'QA');
    expect(dup).toBeTruthy();
    expect(dup!.project.milestones.length).toBe(1);
    expect(dup!.project.milestones[0].projectId).toBe(dup!.project.id);

    storage.deleteProject(dup!.project.id);
    storage.deleteProject(src.id);
  });

  it('H9 & H3 & M4: cloneWorkOrder ger unik customerTrackToken, låsta ärenden kan ej mergas, och projektradering frikopplar WOs', () => {
    const prop = ensureTestProperty();
    const wo1 = fastighetStorage.createWorkOrder(
      { propertyId: prop.id, title: 'Original WO', projectId: 'proj-detach-test' },
      'QA'
    );
    const clone = fastighetStorage.cloneWorkOrder(wo1.id, 'QA');
    expect(clone).toBeTruthy();
    expect(clone!.customerTrackToken).toBeTruthy();
    expect(clone!.customerTrackToken).not.toBe(wo1.customerTrackToken);

    // Lås wo1 och kontrollera att batch merge hoppar över den
    wo1.locked = true;
    const mergeRes = fastighetStorage.batchWorkOrders({
      action: 'merge',
      ids: [wo1.id, clone!.id],
      targetId: wo1.id,
      actorName: 'QA',
    });
    expect(mergeRes.updated).toBe(0);

    // Frikoppla från raderat projekt
    const detached = fastighetStorage.detachWorkOrdersFromProject('proj-detach-test');
    expect(detached).toBeGreaterThanOrEqual(1);
    expect(fastighetStorage.getWorkOrderById(wo1.id)?.projectId).toBeUndefined();

    fastighetStorage.deleteWorkOrder(wo1.id);
    fastighetStorage.deleteWorkOrder(clone!.id);
  });

  it('H8: signReceiptByToken nekar omsignering av redan signerad nyckelkvittens', () => {
    const prop = ensureTestProperty();
    const key = fastighetStorage.createKey(
      {
        propertyId: prop.id,
        kind: 'Nyckel',
        keyNumber: 'QA-K-1',
        holderName: 'Mottagare 1',
        status: 'Utlämnad',
        issuedDate: '2026-06-01',
      },
      'QA'
    );
    const issued = fastighetStorage.issueKeyReceipt(key.id, 'link', 'QA');
    expect(issued?.receipt?.token).toBeTruthy();
    const tok = issued!.receipt!.token!;

    const signed = fastighetStorage.signReceiptByToken(tok, 'Mottagare 1');
    expect(signed?.signedName).toBe('Mottagare 1');

    expect(() => fastighetStorage.signReceiptByToken(tok, 'Förfalskad')).toThrow('ALREADY_SIGNED');
  });

  it('H12 & H13: importOutcome avvisar ogiltigt år och getBudget muterar inte state', () => {
    expect(() =>
      fastighetStorage.importOutcome(
        { year: 'abc' as unknown as number, periods: [] } as unknown as Parameters<typeof fastighetStorage.importOutcome>[0],
        'QA'
      )
    ).toThrow();

    const beforeCount = (fastighetStorage.exportBackup(true).data.budgets || []).length;
    const b = fastighetStorage.getBudget(2099);
    expect(b.year).toBe(2099);
    const afterCount = (fastighetStorage.exportBackup(true).data.budgets || []).length;
    expect(afterCount).toBe(beforeCount);
  });

  it('H14 & M8 & L5: ensureRequiredAccounts skapar ej dubbla ID, updateEquipment fungerar efter migrering, deleteSupplier fungerar', () => {
    fastighetStorage.ensureRequiredAccounts();
    const ids = fastighetStorage.getUsers().map((u) => u.id);
    expect(new Set(ids).size).toBe(ids.length);

    const prop = ensureTestProperty();
    const eq = fastighetStorage.createEquipment(
      { propertyId: prop.id, name: 'QA Utrustning', type: 'Övrigt', status: 'I drift' },
      'QA'
    );
    const updatedEq = fastighetStorage.updateEquipment(eq.id, { note: 'Uppdaterad' }, 'QA');
    expect(updatedEq).toBeTruthy();
    expect(updatedEq!.note).toBe('Uppdaterad');

    const sup = fastighetStorage.createSupplier({
      company: 'QA Leverantör AB',
      category: 'El',
      scope: 'Elinstallationer',
      contactName: 'Test Kontakt',
      framework: true,
      phone: '',
      email: '',
    });
    expect(fastighetStorage.deleteSupplier(sup.id)).toBe(true);
    expect(fastighetStorage.deleteSupplier(sup.id)).toBe(false);
  });
});
