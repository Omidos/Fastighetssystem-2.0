import { 
  Property, 
  Project, 
  ProjectTask, 
  ProjectDocument, 
  ProjectMeeting, 
  ProjectMilestone,
  DrawingAnnotation,
  ProjectTemplate,
  DuplicateProjectOptions,
} from '../src/types/index.ts';
import { assertObjectNoAvailable } from '../src/utils/lokalModel.ts';
import { FASTIGHET_SEED_PROPERTIES } from '../src/utils/fastighetSeedData.ts';
import {
  ensureDefaultProjectTemplates,
  extractTemplateChecklistsFromProject,
  instantiateTemplateChecklists,
} from '../src/utils/projectTemplates.ts';

class StorageRepository {
  private properties: Property[] = [];
  private projects: Project[] = [];
  private tasks: ProjectTask[] = [];
  private documents: ProjectDocument[] = [];
  private meetings: ProjectMeeting[] = [];
  private templates: ProjectTemplate[] = [];
  private idSeq = 0;

  private nextId(prefix: string): string {
    this.idSeq += 1;
    return `${prefix}-${Date.now()}-${this.idSeq}-${Math.random().toString(36).slice(2, 6)}`;
  }

  private ensureUniqueIds<T extends { id: string }>(items: T[], prefix: string): T[] {
    const seen = new Set<string>();
    return items.map((item) => {
      if (!item.id || seen.has(item.id)) {
        const freshId = this.nextId(prefix);
        seen.add(freshId);
        return { ...item, id: freshId };
      }
      seen.add(item.id);
      return item;
    });
  }

  constructor() {
    this.seedInitialData();
    this.templates = [];
  }

  private seedInitialData() {
    // Tom start utan förinlagda fastigheter, projekt, uppgifter, dokument eller möten
    this.properties = [];
    this.projects = [];
    this.tasks = [];
    this.documents = [];
    this.meetings = [];
  }

  // --- Properties ---
  getAllProperties(): Property[] {
    return this.properties;
  }

  getPropertyById(id: string): Property | undefined {
    return this.properties.find(p => p.id === id);
  }

  createProperty(prop: Omit<Property, 'id' | 'createdAt' | 'updatedAt'>): Property {
    // Objektnumret är lokalens nyckel och måste vara unikt
    assertObjectNoAvailable(this.properties, prop.objectNo);
    const used = new Set(this.properties.map(p => String(p.objectNo || '').toUpperCase()).filter(Boolean));
    let objNo = String(prop.objectNo || '').trim().toUpperCase();
    let autoFlag = Boolean(prop.objectNoAuto);
    if (!objNo) {
      autoFlag = true;
      if (/stadsfastighet/i.test(String(prop.landlord || ''))) {
        let n = 4000;
        do { n++; } while (used.has(String(n)) && n < 9999);
        objNo = String(n);
      } else {
        let nu = 0;
        do { nu++; objNo = `U0${String(nu).padStart(2, '0')}`; } while (used.has(objNo));
      }
    }
    const now = new Date().toISOString();
    const newProp: Property = {
      ...prop,
      objectNo: objNo,
      objectNoAuto: autoFlag || undefined,
      areaSqm: prop.areaSqm ?? prop.totalAreaM2,
      id: this.nextId('prop'),
      createdAt: now,
      updatedAt: now
    };
    this.properties.push(newProp);
    return newProp;
  }

  updateProperty(id: string, updates: Partial<Property>): Property | undefined {
    const index = this.properties.findIndex(p => p.id === id);
    if (index === -1) return undefined;
    const cleaned: Record<string, unknown> = { ...updates };
    const clearableOptionalKeys = [
      'landlord',
      'propertyManager',
      'propertyManagerEmail',
      'propertyManagerPhone',
      'noticeDeadline',
      'sbaNextCheck',
      'ovkNextCheck',
      'elevatorNextCheck',
      'apartmentsCount',
    ];
    for (const k of clearableOptionalKeys) {
      if (k in cleaned && (cleaned[k] === '' || cleaned[k] === null)) {
        cleaned[k] = undefined;
      }
    }
    if (typeof cleaned.objectNo === 'string' && !cleaned.objectNo.trim()) {
      delete cleaned.objectNo;
    }
    if (cleaned.objectNo !== undefined) {
      assertObjectNoAvailable(this.properties, String(cleaned.objectNo), id);
    }
    const next: Property = {
      ...this.properties[index],
      ...(cleaned as Partial<Property>),
      updatedAt: new Date().toISOString()
    };
    if (updates.totalAreaM2 !== undefined && updates.areaSqm === undefined) {
      next.areaSqm = updates.totalAreaM2;
    } else if (updates.areaSqm !== undefined && updates.totalAreaM2 === undefined) {
      next.totalAreaM2 = updates.areaSqm ?? 0;
    }
    if (cleaned.objectNo && updates.propertyCode === undefined) {
      next.propertyCode = String(cleaned.objectNo);
    }
    if (cleaned.objectNo && !updates.objectNoAuto) {
      delete next.objectNoAuto;
    }
    this.properties[index] = next;
    return next;
  }

  removePropertyById(id: string): boolean {
    const before = this.properties.length;
    this.properties = this.properties.filter((p) => p.id !== id);
    return this.properties.length < before;
  }

  setProperties(props: Property[]): void {
    this.properties = props;
  }

  // --- Projects ---
  getAllProjects(): Project[] {
    return this.projects;
  }

  getProjectById(id: string): Project | undefined {
    return this.projects.find(p => p.id === id);
  }

  createProject(project: Omit<Project, 'id' | 'createdAt' | 'updatedAt' | 'milestones'> & { milestones?: ProjectMilestone[] }): Project {
    const newProject: Project = {
      ...project,
      id: this.nextId('proj'),
      milestones: project.milestones || [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.projects.push(newProject);
    return newProject;
  }

  updateProject(id: string, updates: Partial<Project>): Project | undefined {
    const index = this.projects.findIndex(p => p.id === id);
    if (index === -1) return undefined;
    this.projects[index] = {
      ...this.projects[index],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    return this.projects[index];
  }

  deleteProject(id: string): boolean {
    const initialLen = this.projects.length;
    this.projects = this.projects.filter(p => p.id !== id);
    this.tasks = this.tasks.filter(t => t.projectId !== id);
    this.documents = this.documents.filter(d => d.projectId !== id);
    this.meetings = this.meetings.filter(m => m.projectId !== id);
    return this.projects.length < initialLen;
  }

  // --- Tasks ---
  getAllTasks(projectId?: string): ProjectTask[] {
    if (projectId) {
      return this.tasks.filter(t => t.projectId === projectId);
    }
    return this.tasks;
  }

  createTask(task: Omit<ProjectTask, 'id' | 'createdAt' | 'updatedAt'>): ProjectTask {
    const newTask: ProjectTask = {
      ...task,
      id: this.nextId('task'),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.tasks.push(newTask);
    return newTask;
  }

  updateTask(id: string, updates: Partial<ProjectTask>): ProjectTask | undefined {
    const index = this.tasks.findIndex(t => t.id === id);
    if (index === -1) return undefined;
    this.tasks[index] = {
      ...this.tasks[index],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    return this.tasks[index];
  }

  deleteTask(id: string): boolean {
    const initial = this.tasks.length;
    this.tasks = this.tasks.filter(t => t.id !== id);
    return this.tasks.length < initial;
  }

  // --- Documents ---
  getAllDocuments(projectId?: string): ProjectDocument[] {
    if (projectId) {
      return this.documents.filter(d => d.projectId === projectId);
    }
    return this.documents;
  }

  getDocumentById(id: string): ProjectDocument | undefined {
    return this.documents.find(d => d.id === id);
  }

  updateDocument(id: string, updates: Partial<ProjectDocument>): ProjectDocument | undefined {
    const index = this.documents.findIndex(d => d.id === id);
    if (index === -1) return undefined;
    this.documents[index] = {
      ...this.documents[index],
      ...updates
    };
    return this.documents[index];
  }

  getAnnotations(documentId: string): DrawingAnnotation[] {
    const doc = this.getDocumentById(documentId);
    return Array.isArray(doc?.annotations) ? doc.annotations : [];
  }

  saveAnnotations(documentId: string, annotations: DrawingAnnotation[]): DrawingAnnotation[] | undefined {
    const doc = this.getDocumentById(documentId);
    if (!doc) return undefined;
    doc.annotations = Array.isArray(annotations) ? annotations : [];
    return doc.annotations;
  }

  addAnnotation(documentId: string, ann: Omit<DrawingAnnotation, 'id' | 'createdAt'>): DrawingAnnotation | undefined {
    const doc = this.getDocumentById(documentId);
    if (!doc) return undefined;
    if (!Array.isArray(doc.annotations)) doc.annotations = [];
    const newAnn: DrawingAnnotation = {
      ...ann,
      id: `ann-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      createdAt: new Date().toISOString()
    };
    doc.annotations.push(newAnn);
    return newAnn;
  }

  deleteAnnotation(documentId: string, annotationId: string): boolean {
    const doc = this.getDocumentById(documentId);
    if (!doc || !Array.isArray(doc.annotations)) return false;
    const initialLen = doc.annotations.length;
    doc.annotations = doc.annotations.filter(a => a.id !== annotationId);
    return doc.annotations.length < initialLen;
  }

  createDocument(doc: Omit<ProjectDocument, 'id' | 'uploadedAt'>): ProjectDocument {
    const newDoc: ProjectDocument = {
      ...doc,
      id: this.nextId('doc'),
      uploadedAt: new Date().toISOString()
    };
    this.documents.push(newDoc);
    return newDoc;
  }

  deleteDocument(id: string): boolean {
    const initial = this.documents.length;
    this.documents = this.documents.filter(d => d.id !== id);
    return this.documents.length < initial;
  }

  // --- Meetings ---
  getAllMeetings(projectId?: string): ProjectMeeting[] {
    if (projectId) {
      return this.meetings.filter(m => m.projectId === projectId);
    }
    return this.meetings;
  }

  getMeetingById(id: string): ProjectMeeting | undefined {
    return this.meetings.find(m => m.id === id);
  }

  createMeeting(meeting: Omit<ProjectMeeting, 'id' | 'createdAt' | 'updatedAt'>): ProjectMeeting {
    const newMeeting: ProjectMeeting = {
      ...meeting,
      id: this.nextId('meet'),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    this.meetings.push(newMeeting);
    return newMeeting;
  }

  updateMeeting(id: string, updates: Partial<ProjectMeeting>): ProjectMeeting | undefined {
    const index = this.meetings.findIndex(m => m.id === id);
    if (index === -1) return undefined;
    this.meetings[index] = {
      ...this.meetings[index],
      ...updates,
      updatedAt: new Date().toISOString()
    };
    return this.meetings[index];
  }

  // Convert Meeting Action Item into a Project Task
  convertActionItemToTask(meetingId: string, actionItemId: string, assignedTo?: string, dueDate?: string): ProjectTask | undefined {
    const meeting = this.meetings.find(m => m.id === meetingId);
    if (!meeting) return undefined;

    const actionItem = (meeting.actionItems || []).find(item => item.id === actionItemId);
    if (!actionItem || actionItem.convertedToTaskId) return undefined;

    const meetingDateText = meeting.meetingDate || 'okänt datum';
    const itemTypeText = actionItem.itemType || 'Åtgärd';

    // Create the task
    const newTask = this.createTask({
      projectId: meeting.projectId,
      title: actionItem.description,
      description: `Härstammar från möte "${meeting.title}" (${meetingDateText}).\nTyp: ${itemTypeText}`,
      assignedTo: assignedTo || actionItem.assignedTo || meeting.organizer,
      assignedToEmail: 'ansvarig@example.invalid',
      priority: actionItem.itemType === 'Beslut' ? 'Hög' : 'Medium',
      status: 'Att göra',
      dueDate: dueDate || actionItem.dueDate || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
      sourceMeetingId: meeting.id,
      sourceMeetingItemId: actionItem.id,
      orderIndex: 0
    });

    // Mark action item as converted
    actionItem.convertedToTaskId = newTask.id;
    this.updateMeeting(meeting.id, { actionItems: meeting.actionItems });

    return newTask;
  }

  // --- Project Templates ---
  private seedTemplates() {
    this.templates = [
      {
        id: 'tpl-1',
        name: 'SÄBO & Demensanpassning (Vårdmiljö, Passersystem & Trygghetslarm)',
        description: 'Komplett projektmall för ombyggnad av demensavdelning med taklyftsskenor, dygnsrytmsbelysning (DALI), Mifare DESFire-taggläsare, trygghetslarm och kontrastmarkeringar.',
        projectType: 'Tillgänglighet & Vårdmiljö',
        estimatedDurationDays: 150,
        recommendedBudgetSek: 4200000,
        isSystemTemplate: true,
        createdBy: 'Regionfastigheter Standard',
        createdAt: '2026-01-15T08:00:00Z',
        phases: [
          { id: 'tp-101', title: 'Förstudie, vårdhygien- & tillgänglighetsgranskning klar', dayOffset: 14, isCriticalPath: false },
          { id: 'tp-102', title: 'Bygghandlingar A/EL/Tele & dörrmiljöer godkända', dayOffset: 45, isCriticalPath: true },
          { id: 'tp-103', title: 'Installation passersystem (taggläsare), IT-switch & trygghetslarm', dayOffset: 110, isCriticalPath: true },
          { id: 'tp-104', title: 'Slutbesiktning, OVK/SBA-kontroll & överlämning till vårdpersonal', dayOffset: 150, isCriticalPath: true }
        ],
        tasks: [
          {
            id: 'tt-101',
            title: 'Granska arkitektritning med demenssamordnare & vårdhygien',
            description: 'Kontrollera kontrastmarkeringar i RWC, lågreflekterande golvmattor och avtorkningsbara akustikundertak.',
            priority: 'Hög',
            assignedRole: 'Karin Lindqvist (Lokalsamordnare)',
            dueDayOffset: 14
          },
          {
            id: 'tt-102',
            title: 'Korskopplingsschema & placering av taggläsare/dörrcentraler på planritning',
            description: 'Placera ut TL, DC, porttelefon och PoE-switch i LayerEngine samt verifiera VLAN med IT-enheten.',
            priority: 'Kritisk',
            assignedRole: 'IT- & Säkerhetssamordnare',
            dueDayOffset: 35
          },
          {
            id: 'tt-103',
            title: 'Samordna provbelastning av taklyftsskenor (250 kg) i boenderum',
            description: 'Intyg från montör ska arkiveras under Ritningar & Handlingar före inflyttning.',
            priority: 'Hög',
            assignedRole: 'Johan Ek (Byggledare)',
            dueDayOffset: 95
          },
          {
            id: 'tt-104',
            title: 'Driftsättning av dygnsrytmsbelysning (2700K–5000K) och kallelselarm',
            description: 'Funktionsprovning av sänglarm, RWC-larm och DECT-koppling med avdelningschef.',
            priority: 'Medium',
            assignedRole: 'Mats Ström (El & Tele)',
            dueDayOffset: 130
          }
        ],
        standardDocuments: [
          {
            id: 'td-101',
            title: 'A-40.1 Huvudplanritning & Rumsbeskrivning (LEB)',
            documentType: 'Ritning (A/K/VVS/EL)',
            fileFormat: 'PDF',
            version: 'Mall Rev A',
            notes: 'Grundritning för placering av taggläsare, IT-switchar, porttelefon och rumszoner i LayerEngine.'
          },
          {
            id: 'td-102',
            title: 'EL/TELE-63.1 Passersystem, Porttelefoni & Trygghetslarm',
            documentType: 'Teknisk specifikation',
            fileFormat: 'PDF',
            version: 'Mall 1.0',
            notes: 'Kravspecifikation för DESFire-läsare, dörrcentraler och PoE-switchar.'
          },
          {
            id: 'td-103',
            title: 'Checklista Vårdhygien & Boverkets Tillgänglighetskrav (HIN/ALM)',
            documentType: 'Besiktningsprotokoll',
            fileFormat: 'DOCX',
            version: 'Mall 2026',
            notes: 'Obligatorisk granskningsmall inför slutbesiktning av vårdlokal.'
          }
        ]
      },
      {
        id: 'tpl-2',
        name: 'OVK, Ventilationsuppgradering & Komfortkyla (Vårdcentral / Klinik)',
        description: 'Standardmall för luftbehandlingsprojekt, energioptimering och OVK-åtgärder i pågående primärvårds- eller klinikverksamhet.',
        projectType: 'Underhåll & OVK',
        estimatedDurationDays: 90,
        recommendedBudgetSek: 1950000,
        isSystemTemplate: true,
        createdBy: 'Regionfastigheter Teknik',
        createdAt: '2026-02-01T09:00:00Z',
        phases: [
          { id: 'tp-201', title: 'Kanalinventering, luftflödesmätning & ljudkravsanalys', dayOffset: 15, isCriticalPath: false },
          { id: 'tp-202', title: 'Upphandling VVS-entreprenör & etappindelning med verksamheten', dayOffset: 35, isCriticalPath: true },
          { id: 'tp-203', title: 'Aggregatmontage, injustering & DUC-uppkoppling', dayOffset: 75, isCriticalPath: true },
          { id: 'tp-204', title: 'Godkänd OVK-besiktning & överlämnade relationshandlingar', dayOffset: 90, isCriticalPath: true }
        ],
        tasks: [
          {
            id: 'tt-201',
            title: 'Upprätta etappplan så att mottagningsrum kan hållas öppna',
            description: 'Samordna bullrande håltagning till kvällstid/helg i samråd med verksamhetschef.',
            priority: 'Kritisk',
            assignedRole: 'Magnus Berg (Projektledare)',
            dueDayOffset: 12
          },
          {
            id: 'tt-202',
            title: 'Kontrollera ljudkrav (<30 dBA) i samtals- och undersökningsrum',
            description: 'Verifiera placering av ljuddämpare på till- och frånluftskanaler.',
            priority: 'Hög',
            assignedRole: 'VVS-projektör',
            dueDayOffset: 30
          },
          {
            id: 'tt-203',
            title: 'Injustering av luftflöden och OVK-slutkontroll med certifierad kontrollant',
            description: 'Mätprotokoll per rum ska laddas upp i dokumentarkivet.',
            priority: 'Hög',
            assignedRole: 'OVK-kontrollant',
            dueDayOffset: 85
          }
        ],
        standardDocuments: [
          {
            id: 'td-201',
            title: 'VVS-57.1 Ventilationsritning & Kanaldragning',
            documentType: 'Ritning (A/K/VVS/EL)',
            fileFormat: 'DWG',
            version: 'Mall Rev A',
            notes: 'CAD-underlag med till-/frånluftsdon och brandspjäll.'
          },
          {
            id: 'td-202',
            title: 'OVK-Besiktningsprotokoll & Luftflödestabell',
            documentType: 'OVK & SBA-dokumentation',
            fileFormat: 'XLSX',
            version: 'Mall 1.0',
            notes: 'Mätvärden för projekterat vs uppmätt flöde (l/s) per rum.'
          }
        ]
      },
      {
        id: 'tpl-3',
        name: 'SBA, Brandcellsgränser EI60 & Utrymningssäkerhet (LSS / SÄBO)',
        description: 'Mall för systematiskt brandskyddsarbete, byte av branddörrar med tystgående magneter, adresserbara rökdetektorer och utrymningsvägar.',
        projectType: 'SBA & Brandskydd',
        estimatedDurationDays: 75,
        recommendedBudgetSek: 1350000,
        isSystemTemplate: true,
        createdBy: 'Brandskyddssamordnare',
        createdAt: '2026-02-10T10:00:00Z',
        phases: [
          { id: 'tp-301', title: 'Brandteknisk syn av brandceller och genomföringar', dayOffset: 10, isCriticalPath: false },
          { id: 'tp-302', title: 'Montage EI60-partier, dörrmagneter & rökdetektorer', dayOffset: 50, isCriticalPath: true },
          { id: 'tp-303', title: 'Provning av brandlarm med räddningstjänst & SBA-intyg', dayOffset: 75, isCriticalPath: true }
        ],
        tasks: [
          {
            id: 'tt-301',
            title: 'Markera samtliga rökdetektorer, dörrmagneter och brandposter i LayerEngine',
            description: 'Uppdatera brandskyddslagret på planritningen med adresser och slinga.',
            priority: 'Hög',
            assignedRole: 'Brandskyddskonsult',
            dueDayOffset: 15
          },
          {
            id: 'tt-302',
            title: 'Brandtätning av el- och IT-genomföringar i K-rum och korridor',
            description: 'Dokumentera varje genomföring med ID-märkning och egenkontroll.',
            priority: 'Kritisk',
            assignedRole: 'Brandtätningsentreprenör',
            dueDayOffset: 45
          },
          {
            id: 'tt-303',
            title: 'Utbildning av vårdpersonal i ny brandlarmstablå och utrymningsstrategi',
            description: 'Genomförs på plats i samband med överlämning.',
            priority: 'Medium',
            assignedRole: 'Karin Lindqvist',
            dueDayOffset: 70
          }
        ],
        standardDocuments: [
          {
            id: 'td-301',
            title: 'Brandskyddsritning & Utrymningsplan EI60',
            documentType: 'Ritning (A/K/VVS/EL)',
            fileFormat: 'PDF',
            version: 'Mall Rev A',
            notes: 'Visar brandcellsgränser, rökdetektorer och utrymningsvägar.'
          },
          {
            id: 'td-302',
            title: 'SBA Egenkontroll & Brandtätningsjournal',
            documentType: 'OVK & SBA-dokumentation',
            fileFormat: 'PDF',
            version: 'Mall 1.0',
            notes: 'Signerat intyg för brandtätningar och dörrstängare.'
          }
        ]
      }
    ];
  }

  getAllTemplates(): ProjectTemplate[] {
    return this.templates;
  }

  getTemplateById(id: string): ProjectTemplate | undefined {
    return this.templates.find(t => t.id === id);
  }

  createTemplate(data: Omit<ProjectTemplate, 'id' | 'createdAt'>): ProjectTemplate {
    const newTpl: ProjectTemplate = {
      ...data,
      phases: Array.isArray(data.phases) ? data.phases : [],
      tasks: Array.isArray(data.tasks) ? data.tasks : [],
      standardDocuments: Array.isArray(data.standardDocuments) ? data.standardDocuments : [],
      checklists: Array.isArray(data.checklists) ? data.checklists : [],
      id: this.nextId('tpl'),
      createdAt: new Date().toISOString()
    };
    this.templates.unshift(newTpl);
    return newTpl;
  }

  deleteTemplate(id: string): boolean {
    const initial = this.templates.length;
    this.templates = this.templates.filter(t => t.id !== id);
    return this.templates.length < initial;
  }

  // Save an existing project's structure (milestones/phases, tasks, documents) as a reusable template
  saveProjectAsTemplate(
    projectId: string,
    templateName: string,
    templateDescription: string,
    createdBy: string
  ): ProjectTemplate | undefined {
    const project = this.getProjectById(projectId);
    if (!project) return undefined;

    const projTasks = this.getAllTasks(projectId);
    const projDocs = this.getAllDocuments(projectId);

    const startMs = new Date(project.startDate).getTime();
    const endMs = new Date(project.endDate).getTime();
    const estimatedDurationDays = Math.max(
      14,
      Math.round((endMs - startMs) / 86400000) || 90
    );

    const phases = project.milestones.map((m, idx) => {
      const mMs = new Date(m.targetDate).getTime();
      const offset = Math.max(1, Math.round((mMs - startMs) / 86400000));
      return {
        id: `tp-${Date.now()}-${idx}`,
        title: m.title,
        dayOffset: isNaN(offset) ? (idx + 1) * 30 : offset,
        isCriticalPath: m.isCriticalPath
      };
    });

    const tasks = projTasks.map((t, idx) => {
      const dMs = new Date(t.dueDate).getTime();
      const offset = Math.max(1, Math.round((dMs - startMs) / 86400000));
      return {
        id: `tt-${Date.now()}-${idx}`,
        title: t.title,
        description: t.description,
        priority: t.priority,
        assignedRole: t.assignedTo || project.projectLeader,
        dueDayOffset: isNaN(offset) ? (idx + 1) * 14 : offset
      };
    });

    const standardDocuments = projDocs.map((d, idx) => ({
      id: `td-${Date.now()}-${idx}`,
      title: d.title,
      documentType: d.documentType,
      fileFormat: d.fileFormat,
      version: d.version || 'Mall 1.0',
      notes: d.notes || ''
    }));

    const checklists = extractTemplateChecklistsFromProject(project.checklists);

    return this.createTemplate({
      name: templateName.trim(),
      description: templateDescription.trim() || project.description,
      projectType: project.projectType,
      estimatedDurationDays,
      recommendedBudgetSek: project.budgetTotalSek,
      phases,
      tasks,
      standardDocuments,
      checklists,
      isSystemTemplate: false,
      createdBy: createdBy || project.projectLeader
    });
  }

  // Duplicate an existing project with a new name and reset progress/checklists
  duplicateProject(
    projectId: string,
    options: DuplicateProjectOptions,
    actorName = 'Lokalsamordnare'
  ): { project: Project; createdTasks: ProjectTask[] } | undefined {
    const source = this.getProjectById(projectId);
    if (!source) return undefined;
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const year = now.slice(0, 4);
    const nextNumber = `PRJ-${year}-${Math.floor(100 + Math.random() * 900)}`;

    const copiedChecklists =
      options.copyChecklists !== false
        ? (source.checklists || []).map((cl, cIdx) => ({
            id: this.nextId(`cl-${cIdx}`),
            templateId: cl.templateId || null,
            name: cl.name,
            items: (cl.items || []).map((it, iIdx) => ({
              id: this.nextId(`cli-${cIdx}-${iIdx}`),
              title: it.title,
              done: false,
              doneAt: null,
              doneBy: null,
              supplierId: it.supplierId ?? null,
              supplierName: it.supplierName ?? null,
              note: it.note,
            })),
            createdAt: now,
            updatedAt: now,
          }))
        : [];

    const copiedMilestones =
      options.copyMilestones !== false
        ? (source.milestones || []).map((m, idx) => ({
            id: this.nextId(`ms-${idx}`),
            projectId: '',
            title: m.title,
            targetDate: m.targetDate || today,
            completed: false,
            isCriticalPath: m.isCriticalPath,
          }))
        : [];

    const created = this.createProject({
      propertyId: options.propertyId || source.propertyId,
      projectNumber: nextNumber,
      name: (options.name || `Kopia av ${source.name}`).trim(),
      description: source.description,
      projectLeader: source.projectLeader,
      projectLeaderEmail: source.projectLeaderEmail,
      projectType: source.projectType,
      status: 'Planering',
      budgetTotalSek: source.budgetTotalSek,
      spentTotalSek: 0,
      startDate: today,
      endDate: source.endDate >= today ? source.endDate : today,
      progressPercent: 0,
      contacts: options.copyContacts ? (source.contacts || []).map((c, idx) => ({ ...c, id: this.nextId(`pc-${idx}`) })) : [],
      relocations: [],
      milestones: copiedMilestones,
      checklists: copiedChecklists,
      logs: [
        {
          id: this.nextId('log'),
          at: now,
          by: actorName,
          kind: 'system',
          text: `Projekt duplicerat från ${source.projectNumber} (${source.name}).`,
        },
      ],
    });

    if (created.milestones && created.milestones.length > 0) {
      created.milestones = created.milestones.map((m) => ({ ...m, projectId: created.id }));
    }

    const createdTasks: ProjectTask[] =
      options.copyTasks !== false
        ? this.getAllTasks(source.id).map((t, idx) =>
            this.createTask({
              projectId: created.id,
              title: t.title,
              description: t.description,
              assignedTo: t.assignedTo,
              assignedToEmail: t.assignedToEmail,
              priority: t.priority,
              status: 'Att göra',
              dueDate: t.dueDate,
              orderIndex: idx,
            })
          )
        : [];

    return { project: created, createdTasks };
  }

  // Apply a template's phases, tasks, checklists, and standard documents to a project
  applyTemplateToProject(projectId: string, templateId: string): {
    project: Project;
    createdTasks: ProjectTask[];
    createdDocuments: ProjectDocument[];
  } | undefined {
    const project = this.getProjectById(projectId);
    const template = this.getTemplateById(templateId);
    if (!project || !template) return undefined;

    const baseStartMs = new Date(project.startDate).getTime() || Date.now();
    const addDays = (days: number) => {
      const d = new Date(baseStartMs + days * 86400000);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const dayStr = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${dayStr}`;
    };

    // 1. Add template phases as project milestones + template checklists
    const newMilestones: ProjectMilestone[] = (Array.isArray(template.phases) ? template.phases : []).map((ph, idx) => ({
      id: `ms-${Date.now()}-${idx}`,
      projectId: project.id,
      title: ph.title,
      targetDate: addDays(ph.dayOffset),
      completed: false,
      isCriticalPath: ph.isCriticalPath
    }));

    const newChecklists = instantiateTemplateChecklists(template.checklists, template.id);

    const updatedProject = this.updateProject(project.id, {
      milestones: [...(project.milestones || []), ...newMilestones],
      checklists: [...(project.checklists || []), ...newChecklists],
    })!;

    // 2. Provision template tasks
    const templateTasks = Array.isArray(template.tasks) ? template.tasks : [];
    const createdTasks: ProjectTask[] = templateTasks.map((tt, idx) =>
      this.createTask({
        projectId: project.id,
        title: tt.title,
        description: tt.description,
        assignedTo: tt.assignedRole || project.projectLeader,
        assignedToEmail: project.projectLeaderEmail || 'ansvarig@example.invalid',
        priority: tt.priority,
        status: 'Att göra',
        dueDate: addDays(tt.dueDayOffset),
        orderIndex: idx
      })
    );

    // 3. Provision standard documents
    const templateDocs = Array.isArray(template.standardDocuments) ? template.standardDocuments : [];
    const createdDocuments: ProjectDocument[] = templateDocs.map(td =>
      this.createDocument({
        projectId: project.id,
        title: td.title,
        documentType: td.documentType,
        fileFormat: td.fileFormat,
        version: td.version,
        fileSize: td.fileFormat === 'DWG' ? '8.4 MB' : '2.4 MB',
        fileUrl: `/templates/${encodeURIComponent(td.title)}.${(td.fileFormat || 'pdf').toLowerCase()}`,
        uploadedBy: `Projektmall (${template.name})`,
        notes: td.notes
      })
    );

    return {
      project: updatedProject,
      createdTasks,
      createdDocuments
    };
  }

  exportSnapshot() {
    return {
      properties: this.properties,
      projects: this.projects,
      tasks: this.tasks,
      documents: this.documents,
      meetings: this.meetings,
      templates: this.templates,
    };
  }

  restoreSnapshot(
    data: Partial<{
      properties: Property[];
      projects: Project[];
      tasks: ProjectTask[];
      documents: ProjectDocument[];
      meetings: ProjectMeeting[];
      templates: ProjectTemplate[];
    }>,
    modules: Set<string>
  ) {
    const all = modules.has('all');
    if ((all || modules.has('properties')) && Array.isArray(data.properties)) {
      this.properties = data.properties;
    }
    if (all || modules.has('projects')) {
      if (Array.isArray(data.projects)) this.projects = this.ensureUniqueIds(data.projects, 'proj');
      if (Array.isArray(data.tasks)) this.tasks = this.ensureUniqueIds(data.tasks, 'task');
      if (Array.isArray(data.documents)) this.documents = this.ensureUniqueIds(data.documents, 'doc');
      if (Array.isArray(data.meetings)) this.meetings = this.ensureUniqueIds(data.meetings, 'meet');
      if (Array.isArray(data.templates)) this.templates = this.ensureUniqueIds(data.templates, 'tpl');
    }
  }
}

export const storage = new StorageRepository();

