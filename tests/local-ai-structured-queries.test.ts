import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  AppUser,
  BoundaryRule,
  Installation,
  Occupancy,
  PassageAlarmInventoryItem,
  PlannedAction,
  Project,
  Property,
  PropertyOwner,
  PurchaseItem,
  Supplier,
  WorkOrder,
} from '../src/types/index.ts';
import {
  answerStructuredQuestion,
  answerStructuredQuestionBatch,
  splitMultiQuestions,
  type ConversationQueryContext,
  type StructuredQueryLoaders,
} from '../src/utils/localStructuredQuery.ts';
import type { FastighetGlossaryEntry } from '../src/utils/fastighetGlossary.ts';

const ADMIN_USER: AppUser = {
  id: 'usr-admin',
  name: 'Fiktiv Admin',
  initials: 'FA',
  title: 'Administratör',
  email: 'admin@example.invalid',
  role: 'admin',
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const CARE_USER: AppUser = {
  id: 'usr-care',
  name: 'Fiktiv Omsorg',
  initials: 'FO',
  title: 'Undersköterska',
  email: 'omsorg@example.invalid',
  role: 'care_staff',
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const JANITOR_USER: AppUser = {
  id: 'usr-janitor',
  name: 'Fiktiv Vaktmästare',
  initials: 'FV',
  title: 'Vaktmästare',
  email: 'vakt@example.invalid',
  role: 'janitor',
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const OWNERS: PropertyOwner[] = [
  { id: 'own-sef', name: 'Kommunfastigheter (Intern)', ownerType: 'Intern', phone: '040-34 10 00' },
  { id: 'own-mkb', name: 'MKB Fastighets AB', ownerType: 'Extern', phone: '040-31 33 00' },
  { id: 'own-vasa', name: 'Fiktiv Privathyresvärd AB', ownerType: 'Extern', phone: '040-11 22 33' },
];

const PROPERTIES: Property[] = [
  {
    id: 'p1',
    name: 'Annetorpsgården',
    propertyCode: 'GRASET-2',
    propertyDesignation: 'GRÄSET 2',
    objectNo: '1081',
    address: 'Västanvägen 119',
    municipality: 'Exempelstaden',
    facilityType: 'Särskilt boende (SÄBO)',
    totalAreaM2: 1348,
    areaSqm: 1348,
    apartmentsCount: 24,
    ownerId: 'own-sef',
    landlord: 'Kommunfastigheter (Intern)',
    propertyManager: 'Jimmy Voong',
    baseRentYearSek: 2400000,
    noticeDeadline: '2026-09-30',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p2',
    name: 'Solgläntan',
    propertyCode: 'SOL-1',
    propertyDesignation: 'SOLEN 1',
    objectNo: '1082',
    address: 'Solgatan 5',
    municipality: 'Exempelstaden',
    facilityType: 'Särskilt boende (SÄBO)',
    totalAreaM2: 2652,
    areaSqm: 2652,
    apartmentsCount: 40,
    ownerId: 'own-sef',
    landlord: 'Kommunfastigheter (Intern)',
    propertyManager: 'Jimmy Voong',
    sbaResponsible: 'Karin Lind',
    baseRentYearSek: 4100000,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p3',
    name: 'Hemtjänst Norr',
    propertyCode: 'NORR-3',
    objectNo: '2040',
    address: 'Norrgatan 12',
    municipality: 'Exempelstaden',
    facilityType: 'Hemtjänst',
    totalAreaM2: 400,
    areaSqm: 400,
    ownerId: 'own-sef',
    landlord: 'Kommunfastigheter (Intern)',
    propertyManager: 'Anna Berg',
    sbaResponsible: 'Per Holm',
    baseRentYearSek: 600000,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p4',
    name: 'Lindängen Mötesplats',
    propertyCode: 'LIND-4',
    objectNo: '3010',
    address: 'Lindgatan 8',
    municipality: 'Exempelstaden',
    facilityType: 'Mötesplats',
    totalAreaM2: 520,
    areaSqm: 520,
    ownerId: 'own-mkb',
    landlord: 'MKB Fastighets AB',
    propertyManager: 'Erik Ek',
    baseRentYearSek: 780000,
    contractTo: '2026-11-15',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p5',
    name: 'Björken LSS',
    propertyCode: 'BJORK-5',
    objectNo: '3055',
    address: 'Björkgatan 2',
    municipality: 'Lund',
    facilityType: 'LSS-boende',
    totalAreaM2: 680,
    areaSqm: 680,
    apartmentsCount: 6,
    ownerId: 'own-mkb',
    landlord: 'MKB Fastighets AB',
    sbaResponsible: 'Lisa Ström',
    baseRentYearSek: 920000,
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p6',
    name: 'Korttidsboende Eken',
    propertyCode: 'EKEN-6',
    objectNo: '4010',
    address: 'Ekgatan 14',
    municipality: 'Exempelstaden',
    facilityType: 'Rehabilitering & Korttidsboende',
    totalAreaM2: 0,
    ownerId: 'own-vasa',
    landlord: 'Fiktiv Privathyresvärd AB',
    createdAt: '2025-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'p-arch',
    name: 'Avvecklad Lokal Gamla',
    propertyCode: 'OLD-9',
    objectNo: '9999',
    address: 'Gamlavägen 1',
    municipality: 'Exempelstaden',
    totalAreaM2: 900,
    ownerId: 'own-sef',
    landlord: 'Kommunfastigheter (Intern)',
    archived: true,
    createdAt: '2024-01-01T00:00:00Z',
    updatedAt: '2025-01-01T00:00:00Z',
  },
];

const OCCUPANCIES: Occupancy[] = [
  {
    id: 'o1',
    propertyId: 'p1',
    name: 'Annetorpsgården Demens',
    unit: 'VÅRDBO',
    facilityType: 'Särskilt boende (SÄBO)',
    typeText: 'Vård- och omsorgsboende, demenssjukdom',
    kstl: '7222',
    apartmentsCount: 24,
  },
  {
    id: 'o2',
    propertyId: 'p2',
    name: 'Solgläntan SÄBO',
    unit: 'VÅRDBO',
    facilityType: 'Särskilt boende (SÄBO)',
    typeText: 'Särskilt boende',
    kstl: '7230',
    apartmentsCount: 40,
  },
  {
    id: 'o3',
    propertyId: 'p3',
    name: 'Hemtjänst Norr Grupp 1',
    unit: 'ORDBO',
    facilityType: 'Hemtjänst',
    typeText: 'Ordinärt boende',
    kstl: '7101',
  },
  {
    id: 'o4',
    propertyId: 'p3',
    name: 'Hemtjänst Norr Grupp 2',
    unit: 'ORDBO',
    facilityType: 'Hemtjänst',
    typeText: 'Ordinärt boende',
    kstl: '7102',
  },
  {
    id: 'o5',
    propertyId: 'p3',
    name: 'HSL Hemsjukvård Norr',
    unit: 'ORDBO',
    facilityType: 'Hälso- och sjukvård',
    typeText: 'HSL team',
    kstl: '7305',
  },
  {
    id: 'o6',
    propertyId: 'p4',
    name: 'Mötesplats Lindängen',
    unit: 'HoF',
    facilityType: 'Mötesplats',
    typeText: 'Hälsa och förebyggande, träffpunkt',
    kstl: '7401',
  },
  {
    id: 'o7',
    propertyId: 'p5',
    name: 'Björken Gruppbostad',
    unit: 'VÅRDBO',
    facilityType: 'LSS-boende',
    typeText: 'LSS gruppbostad',
    kstl: '7501',
    apartmentsCount: 6,
  },
  {
    id: 'o8',
    propertyId: 'p6',
    name: 'Eken Korttidsboende',
    unit: 'VÅRDBO',
    facilityType: 'Rehabilitering & Korttidsboende',
    typeText: 'Korttidsboende rehab',
    kstl: '7601',
    apartmentsCount: 14,
  },
  {
    id: 'o-arch',
    propertyId: 'p-arch',
    name: 'Arkiverad Hemtjänst',
    unit: 'ORDBO',
    facilityType: 'Hemtjänst',
    archived: true,
  },
];

const PROJECTS: Project[] = [
  {
    id: 'prj1',
    propertyId: 'p1',
    projectNumber: 'PRJ-2026-01',
    name: 'Ventilation & OVK Annetorpsgården',
    description: 'Uppgradering av ventilationsaggregat.',
    projectLeader: 'Test Ledare',
    projectLeaderEmail: 'ledare@example.invalid',
    projectType: 'Underhåll & OVK',
    status: 'Genomförande',
    budgetTotalSek: 1200000,
    spentTotalSek: 600000,
    startDate: '2026-01-10',
    endDate: '2026-10-01',
    progressPercent: 50,
    milestones: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-04-01T00:00:00Z',
  },
  {
    id: 'prj2',
    propertyId: 'p2',
    projectNumber: 'PRJ-2026-02',
    name: 'Brandskydd Solgläntan',
    description: 'Nya branddörrar plan 2.',
    projectLeader: 'Test Ledare',
    projectLeaderEmail: 'ledare@example.invalid',
    projectType: 'SBA & Brandskydd',
    status: 'Planering',
    budgetTotalSek: 450000,
    spentTotalSek: 50000,
    startDate: '2026-03-01',
    endDate: '2026-12-01',
    progressPercent: 10,
    milestones: [],
    createdAt: '2026-02-01T00:00:00Z',
    updatedAt: '2026-04-01T00:00:00Z',
  },
  {
    id: 'prj3',
    propertyId: 'p4',
    projectNumber: 'PRJ-2025-11',
    name: 'Köksanpassning Lindängen',
    description: 'Slutbesiktat.',
    projectLeader: 'Test Ledare',
    projectLeaderEmail: 'ledare@example.invalid',
    projectType: 'Lokalanpassning',
    status: 'Avslutat',
    budgetTotalSek: 350000,
    spentTotalSek: 340000,
    startDate: '2025-02-01',
    endDate: '2025-09-01',
    progressPercent: 100,
    milestones: [],
    createdAt: '2025-01-15T00:00:00Z',
    updatedAt: '2025-09-10T00:00:00Z',
  },
];

const WORKORDERS: WorkOrder[] = [
  {
    id: 'wo1',
    caseNo: 'ÄR-2026-101',
    propertyId: 'p1',
    title: 'Trasig entrédörr',
    description: 'Öppnar ej med tagg',
    faultCategory: 'Passage',
    priority: 1,
    type: 'Felanmälan',
    status: 'Pågår',
    costResponsibility: 'fastighet',
    kstl: '7222',
    assignedTo: 'Fiktiv Tekniker',
    createdByUserId: 'usr-care',
    dueDate: '2026-01-10',
    costSek: 5000,
    checklist: [],
    logs: [],
    orders: [],
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  },
  {
    id: 'wo2',
    caseNo: 'ÄR-2026-102',
    propertyId: 'p2',
    title: 'Lampbyte korridor',
    description: 'Tre armaturer slocknade',
    faultCategory: 'El',
    priority: 2,
    type: 'Felanmälan',
    status: 'Ny',
    costResponsibility: 'landlord',
    kstl: '7230',
    assignedTo: 'Fiktiv Tekniker',
    createdByUserId: 'usr-admin',
    dueDate: '2026-12-30',
    costSek: 0,
    checklist: [],
    logs: [],
    orders: [],
    createdAt: '2026-04-01T00:00:00Z',
    updatedAt: '2026-04-01T00:00:00Z',
  },
  {
    id: 'wo3',
    caseNo: 'ÄR-2026-103',
    propertyId: 'p4',
    title: 'Åtgärdad vattenläcka',
    description: 'Stängd',
    faultCategory: 'VVS',
    priority: 1,
    type: 'Felanmälan',
    status: 'Klart',
    costResponsibility: 'landlord',
    kstl: '7401',
    assignedTo: 'Fiktiv Tekniker',
    createdByUserId: 'usr-admin',
    dueDate: '2026-02-01',
    costSek: 12000,
    checklist: [],
    logs: [],
    orders: [],
    createdAt: '2026-01-20T00:00:00Z',
    updatedAt: '2026-02-01T00:00:00Z',
  },
];

const SUPPLIERS: Supplier[] = [
  {
    id: 'sup1',
    company: 'Nordisk Lås AB',
    category: 'Lås & Passage',
    scope: 'Passagesystem',
    contactName: 'Klara Lås',
    email: 'las@example.invalid',
    phone: '040-100001',
    framework: true,
    validTo: '2027-06-30',
  },
  {
    id: 'sup2',
    company: 'Skåne Ventilation AB',
    category: 'OVK & Ventilation',
    scope: 'Ventilation',
    contactName: 'Sven Luft',
    email: 'luft@example.invalid',
    phone: '040-100002',
    framework: true,
    validTo: '2026-08-31',
  },
  {
    id: 'sup3',
    company: 'Engångsleverantör Bygg',
    category: 'Bygg',
    scope: 'Mindre byggjobb',
    contactName: 'Bo Bygg',
    email: 'bygg@example.invalid',
    phone: '040-100003',
    framework: false,
  },
];

const PURCHASES: PurchaseItem[] = [
  {
    id: 'pur1',
    date: '2026-02-15',
    year: 2026,
    what: 'Byte kortläsare Annetorpsgården',
    orderedBy: 'Fiktiv Admin',
    verksamhet: 'Annetorpsgården Demens',
    propertyId: 'p1',
    kstl: '7222',
    supplier: 'Nordisk Lås AB',
    amountSek: 45000,
    isNew: false,
    singleInvoice: true,
    category: 'drift',
    status: 'Fakturerat',
    source: 'manual',
  },
  {
    id: 'pur2',
    date: '2026-03-10',
    year: 2026,
    what: 'Ny passagecentral Solgläntan',
    orderedBy: 'Fiktiv Admin',
    verksamhet: 'Solgläntan SÄBO',
    propertyId: 'p2',
    kstl: '7230',
    supplier: 'Nordisk Lås AB',
    amountSek: 155000,
    isNew: false,
    singleInvoice: false,
    category: 'invest',
    status: 'Beställt',
    source: 'project',
  },
  {
    id: 'pur3',
    date: '2025-11-20',
    year: 2025,
    what: 'OVK-besiktning',
    orderedBy: 'Fiktiv Admin',
    verksamhet: 'Mötesplats Lindängen',
    propertyId: 'p4',
    kstl: '7401',
    supplier: 'Skåne Ventilation AB',
    amountSek: 28000,
    isNew: false,
    singleInvoice: true,
    category: 'drift',
    status: 'Klart',
    source: 'manual',
  },
];

const BOUNDARIES: BoundaryRule[] = [
  {
    id: 'b1',
    propertyId: 'p1',
    area: 'Ventilation och aggregat',
    responsible: 'Fastighetsägaren',
    section: 'Installationer',
    note: 'Ingår i hyresavtal med Stadsfastigheter',
    updatedAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 'b2',
    propertyId: 'p1',
    area: 'Passagesystem och taggläsare',
    responsible: 'Hyresgästen',
    section: 'Säkerhet',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const PLANNED_ACTIONS: PlannedAction[] = [
  {
    id: 'pa1',
    year: 2026,
    month: 5,
    title: 'SBA-rond vår',
    category: 'Brandskydd',
    propertyId: 'p1',
    responsible: 'Karin Lind',
    status: 'Planerad',
    autoWo: false,
    recurring: true,
  },
  {
    id: 'pa2',
    year: 2026,
    month: 9,
    title: 'OVK-kontroll',
    category: 'Ventilation',
    propertyId: 'p2',
    responsible: 'Per Holm',
    status: 'Klar',
    autoWo: false,
    recurring: true,
  },
];

const INSTALLATIONS: Installation[] = [
  {
    id: 'inst1',
    propertyId: 'p1',
    system: 'RCO Mega',
    kind: 'Passagesystem',
    status: 'Aktiv',
  },
];

const PASSAGE_INVENTORY: PassageAlarmInventoryItem[] = [
  {
    id: 'pass1',
    propertyId: 'p1',
    objectNo: '1081',
    propertyName: 'Annetorpsgården',
    occupancyName: 'Annetorpsgården Demens',
    address: 'Västanvägen 119',
    landlord: 'Kommunfastigheter (Intern)',
    passageSystem: 'RCO',
    status: 'OK',
    tagType: 'Mifare',
    intercom: '',
    centralSwitch: '',
    macAddress: '',
    centralIp: '',
    centralUnit: '',
    switchPort: '',
    visitedDate: '',
    priority: '',
    installDate: '',
    contractNo: '',
    supplier: 'Nordisk Lås AB',
    drawings: '',
    hotelLocks: '',
    staffCount: '',
    serviceContract: '',
    supplierContact: '',
    supplierContactInfo: '',
    tagReader: '',
    ups: '',
    notes: '',
    alarmHwId: '',
    alarmActivity: '',
    alarmActive: '',
    alarmModel: '',
    alarmTechnology: '',
  },
];

const LOADERS: StructuredQueryLoaders = {
  getProperties: async () => PROPERTIES,
  getOccupancies: async () => OCCUPANCIES,
  getPropertyOwners: async () => OWNERS,
  getProjects: async () => PROJECTS,
  getWorkOrders: async () => WORKORDERS,
  getSuppliers: async () => SUPPLIERS,
  getPurchases: async () => PURCHASES,
  getPlannedActions: async () => PLANNED_ACTIONS,
  getInstallations: async () => INSTALLATIONS,
  getBoundaries: async () => BOUNDARIES,
  getPassageInventory: async () => PASSAGE_INVENTORY,
};

describe('Lokal AI — 50+ verkliga FASTIGHETSSYSTEM-verksamhetsfrågor, relationer, samtalsminne och resursskydd', () => {
  it('1–6: besvarar alla 4 användarfrågor om Stadsfastigheter både enskilt och som inklistrad lista', async () => {
    // 1. Aktiva lokaler
    const r1 = await answerStructuredQuestion('Hur många aktiva lokaler har vi?', ADMIN_USER, LOADERS, null);
    expect(r1.handled).toBe(true);
    expect(r1.answer).toBe('Det finns 6 aktiva lokaler.');

    // 2. Lokaler som tillhör Stadsfastigheter
    const r2 = await answerStructuredQuestion(
      'Hur många lokaler tillhör Stadsfastigheter?',
      ADMIN_USER,
      LOADERS,
      r1.nextContext
    );
    expect(r2.handled).toBe(true);
    expect(r2.answer).toContain('3');
    expect(r2.evidence?.ids).toEqual(['p1', 'p2', 'p3']);

    // 3. Lista alla lokaler som tillhör Stadsfastigheter
    const r3 = await answerStructuredQuestion(
      'Lista alla lokaler som tillhör Stadsfastigheter.',
      ADMIN_USER,
      LOADERS,
      r2.nextContext
    );
    expect(r3.handled).toBe(true);
    expect(r3.answer).toContain('Annetorpsgården');
    expect(r3.answer).toContain('Solgläntan');
    expect(r3.answer).toContain('Hemtjänst Norr');
    expect(r3.answer).not.toContain('Lindängen');

    // 4. Följdfråga: deras sammanlagda lokalyta (1348 + 2652 + 400 = 4 400 m²)
    const r4 = await answerStructuredQuestion(
      'Hur stor är deras sammanlagda lokalyta?',
      ADMIN_USER,
      LOADERS,
      r3.nextContext
    );
    expect(r4.handled).toBe(true);
    expect(r4.answer).toContain('4\u00a0400 m²');

    // 5. Alla fyra frågor inklistrade i en enda prompt med streckpunkter
    const pastedBullets =
      '- Hur många aktiva lokaler har vi? - Hur många lokaler tillhör Stadsfastigheter? - Lista alla lokaler som tillhör Stadsfastigheter. - Hur stor är deras sammanlagda lokalyta?';
    expect(splitMultiQuestions(pastedBullets)).toHaveLength(4);
    const batch1 = await answerStructuredQuestionBatch(pastedBullets, ADMIN_USER, LOADERS, null);
    expect(batch1.allHandled).toBe(true);
    expect(batch1.combinedAnswer).toContain('6 aktiva lokaler');
    expect(batch1.combinedAnswer).toContain('Annetorpsgården');
    expect(batch1.combinedAnswer).toContain('4\u00a0400 m²');

    // 6. Alla fyra frågor radbrytningsseparerade
    const pastedLines = [
      'Hur många aktiva lokaler har vi?',
      'Hur många lokaler tillhör Stadsfastigheter?',
      'Lista alla lokaler som tillhör Stadsfastigheter.',
      'Hur stor är deras sammanlagda lokalyta?',
    ].join('\n');
    const batch2 = await answerStructuredQuestionBatch(pastedLines, ADMIN_USER, LOADERS, null);
    expect(batch2.allHandled).toBe(true);
    expect(batch2.combinedAnswer).toContain('4\u00a0400 m²');
  });

  it('7–10: förstår verksamhetsföljdfrågor med ORDBO, SÄBO och Lista dem utan att blanda ihop delmängder', async () => {
    // 7. Hur många verksamheter har vi
    const q7 = await answerStructuredQuestion('Hur många verksamheter har vi', ADMIN_USER, LOADERS, null);
    expect(q7.handled).toBe(true);
    expect(q7.answer).toBe('Det finns 8 aktiva verksamheter.');

    // 8. Hur många av de är ordbo (o3, o4, o5 har unit ORDBO)
    const q8 = await answerStructuredQuestion('Hur många av de är ordbo', ADMIN_USER, LOADERS, q7.nextContext);
    expect(q8.handled).toBe(true);
    expect(q8.answer).toContain('3');
    expect(q8.answer).toContain('ORDBO');

    // 9. Hur många av de är säbo (syskonföljdfråga på de 8 verksamheterna -> o1, o2 = 2!)
    const q9 = await answerStructuredQuestion('Hur många av de är säbo', ADMIN_USER, LOADERS, q8.nextContext);
    expect(q9.handled).toBe(true);
    expect(q9.answer).toContain('Av 8');
    expect(q9.answer).toContain('är 2 SÄBO');

    // 10. Lista dem (listar de 2 SÄBO-verksamheterna)
    const q10 = await answerStructuredQuestion('Lista dem', ADMIN_USER, LOADERS, q9.nextContext);
    expect(q10.handled).toBe(true);
    expect(q10.answer).toContain('Annetorpsgården Demens');
    expect(q10.answer).toContain('Solgläntan SÄBO');
    expect(q10.answer).not.toContain('Hemtjänst Norr');
  });

  it('11–18: hanterar fastighetsägare, synonymer (SEF), interna/externa, okänd ägare och fördelning', async () => {
    const q11 = await answerStructuredQuestion('Hur många lokaler tillhör SEF?', ADMIN_USER, LOADERS);
    expect(q11.answer).toContain('3');

    const q12 = await answerStructuredQuestion('Hur många interna lokaler har vi?', ADMIN_USER, LOADERS);
    expect(q12.answer).toContain('3');

    const q13 = await answerStructuredQuestion('Hur många externa lokaler har vi?', ADMIN_USER, LOADERS);
    expect(q13.answer).toContain('3');

    const q14 = await answerStructuredQuestion('Lista alla lokaler som tillhör MKB Fastighets AB', ADMIN_USER, LOADERS);
    expect(q14.answer).toContain('Lindängen Mötesplats');
    expect(q14.answer).toContain('Björken LSS');
    expect(q14.evidence?.ids).toHaveLength(2);

    // Anti-hallucination: okänd fastighetsägare får ALDRIG returnera alla lokaler
    const q15 = await answerStructuredQuestion('Hur många lokaler tillhör OkändÄgareAB?', ADMIN_USER, LOADERS);
    expect(q15.handled).toBe(true);
    expect(q15.answer).toContain('0');
    expect(q15.evidence?.ids).toHaveLength(0);

    const q16 = await answerStructuredQuestion('Hur många fastighetsägare har vi?', ADMIN_USER, LOADERS);
    expect(q16.answer).toContain('3');

    const q17 = await answerStructuredQuestion('Lista alla fastighetsägare', ADMIN_USER, LOADERS);
    expect(q17.answer).toContain('Kommunfastigheter (Intern)');
    expect(q17.answer).toContain('MKB Fastighets AB');

    const q18 = await answerStructuredQuestion('Antal lokaler per fastighetsägare', ADMIN_USER, LOADERS);
    expect(q18.answer).toContain('Kommunfastigheter (Intern): 3 lokaler');
    expect(q18.answer).toContain('MKB Fastighets AB: 2 lokaler');
  });

  it('19–26: beräknar ytor, snittyta, störst/minst/topp-N, lägenheter och årshyra med transparens vid saknade värden', async () => {
    // 19. Total yta (1348 + 2652 + 400 + 520 + 680 = 5 600 m², 1 lokal saknar yta)
    const q19 = await answerStructuredQuestion('Total lokalyta för alla lokaler', ADMIN_USER, LOADERS);
    expect(q19.answer).toContain('5\u00a0600 m²');
    expect(q19.answer).toContain('1 saknar yta');

    // 20. Snittyta för Stadsfastigheter (4400 / 3 = 1467 m²)
    const q20 = await answerStructuredQuestion('Genomsnittlig yta för Stadsfastigheter', ADMIN_USER, LOADERS);
    expect(q20.answer).toContain('1\u00a0467 m²');

    // 21. Största lokalen
    const q21 = await answerStructuredQuestion('Vilken lokal är störst?', ADMIN_USER, LOADERS);
    expect(q21.answer).toContain('Solgläntan');
    expect(q21.answer).toContain('2\u00a0652 m²');

    // 22. Minsta lokalen
    const q22 = await answerStructuredQuestion('Vilken lokal är minst?', ADMIN_USER, LOADERS);
    expect(q22.answer).toContain('Hemtjänst Norr');
    expect(q22.answer).toContain('400 m²');

    // 23. Topp 3 största lokaler
    const q23 = await answerStructuredQuestion('Topp 3 största lokaler', ADMIN_USER, LOADERS);
    expect(q23.answer).toContain('1. Solgläntan');
    expect(q23.answer).toContain('2. Annetorpsgården');
    expect(q23.answer).toContain('3. Björken LSS');

    // 24. Totalt antal lägenheter (24 + 40 + 6 + 14 via o8 = 84)
    const q24 = await answerStructuredQuestion('Hur många lägenheter har vi totalt?', ADMIN_USER, LOADERS);
    expect(q24.answer).toContain('84');

    // 25. Lägenheter i SÄBO (24 + 40 = 64)
    const q25 = await answerStructuredQuestion('Hur många lägenheter har SÄBO?', ADMIN_USER, LOADERS);
    expect(q25.answer).toContain('64');

    // 26. Total årshyra (2.4M + 4.1M + 0.6M + 0.78M + 0.92M = 8 800 000 kr)
    const q26 = await answerStructuredQuestion('Vad är den totala årshyran?', ADMIN_USER, LOADERS);
    expect(q26.answer).toContain('8\u00a0800\u00a0000 kr');
  });

  it('27–33: hanterar FASTIGHETSSYSTEM-förkortningar (ORDBO, VÅRDBO, HSL, HoF, LSS, KSTL) samt egen lokal ordlista', async () => {
    const q27 = await answerStructuredQuestion('Hur många ORDBO-verksamheter har vi?', ADMIN_USER, LOADERS);
    expect(q27.answer).toContain('3');

    const q28 = await answerStructuredQuestion('Hur många VÅRDBO-verksamheter har vi?', ADMIN_USER, LOADERS);
    expect(q28.answer).toContain('4');

    const q29 = await answerStructuredQuestion('Hur många HSL-verksamheter finns?', ADMIN_USER, LOADERS);
    expect(q29.answer).toContain('1');

    const q30 = await answerStructuredQuestion('Hur många HoF-verksamheter har vi?', ADMIN_USER, LOADERS);
    expect(q30.answer).toContain('1');

    const q31 = await answerStructuredQuestion('Hur många LSS-verksamheter har vi?', ADMIN_USER, LOADERS);
    expect(q31.answer).toContain('1');

    const q32 = await answerStructuredQuestion('Vilka verksamheter har KSTL 7222?', ADMIN_USER, LOADERS);
    expect(q32.answer).toContain('Annetorpsgården Demens');

    // 33. Egen användardefinierad förkortning i verksamhetsordlistan
    const customGlossary: FastighetGlossaryEntry[] = [
      {
        id: 'custom-ktb',
        term: 'KTB',
        expansion: 'Korttidsboende',
        category: 'verksamhet',
        synonyms: ['ktb', 'korttidsboende'],
      },
    ];
    const q33 = await answerStructuredQuestion(
      'Hur många KTB-verksamheter har vi?',
      ADMIN_USER,
      LOADERS,
      null,
      customGlossary
    );
    expect(q33.handled).toBe(true);
    expect(q33.answer).toContain('1');
    expect(q33.answer).toContain('KTB');
  });

  it('34–44: besvarar relationella frågor, uppslag per lokal, gränsdragning, saknade fält, kommun och utgående avtal', async () => {
    const q34 = await answerStructuredQuestion('Vem äger Annetorpsgården?', ADMIN_USER, LOADERS);
    expect(q34.answer).toContain('Kommunfastigheter (Intern)');

    const q35 = await answerStructuredQuestion('Vem är förvaltare för Annetorpsgården?', ADMIN_USER, LOADERS);
    expect(q35.answer).toContain('Jimmy Voong');

    const q36 = await answerStructuredQuestion('Vem är SBA-ansvarig för Solgläntan?', ADMIN_USER, LOADERS);
    expect(q36.answer).toContain('Karin Lind');

    const q37 = await answerStructuredQuestion('Vad är KSTL för Annetorpsgården?', ADMIN_USER, LOADERS);
    expect(q37.answer).toContain('7222');

    const q38 = await answerStructuredQuestion('Vad är objektnr för Annetorpsgården?', ADMIN_USER, LOADERS);
    expect(q38.answer).toContain('1081');

    const q39 = await answerStructuredQuestion('Vem ansvarar för ventilation på Annetorpsgården?', ADMIN_USER, LOADERS);
    expect(q39.answer).toContain('Fastighetsägaren');

    const q40 = await answerStructuredQuestion('Vilka verksamheter finns på Annetorpsgården?', ADMIN_USER, LOADERS);
    expect(q40.answer).toContain('Annetorpsgården Demens');

    const q41 = await answerStructuredQuestion('Vilka lokaler har förvaltare Jimmy Voong?', ADMIN_USER, LOADERS);
    expect(q41.answer).toContain('Annetorpsgården');
    expect(q41.answer).toContain('Solgläntan');
    expect(q41.evidence?.ids).toHaveLength(2);

    const q42 = await answerStructuredQuestion('Hur många lokaler saknar SBA-ansvarig?', ADMIN_USER, LOADERS);
    expect(q42.answer).toContain('3');

    const q43 = await answerStructuredQuestion('Vilka lokaler i Lund har vi?', ADMIN_USER, LOADERS);
    expect(q43.answer).toContain('Björken LSS');
    expect(q43.evidence?.ids).toEqual(['p5']);

    const q44 = await answerStructuredQuestion('Vilka hyresavtal går ut 2026?', ADMIN_USER, LOADERS);
    expect(q44.answer).toContain('Annetorpsgården');
    expect(q44.answer).toContain('Lindängen Mötesplats');
  });

  it('45–54: besvarar frågor om projekt, ärenden, leverantörer, inköp, årshjul, inventarier och passage', async () => {
    const q45 = await answerStructuredQuestion('Hur många öppna projekt har vi?', ADMIN_USER, LOADERS);
    expect(q45.answer).toContain('2');

    const q46 = await answerStructuredQuestion('Total projektbudget', ADMIN_USER, LOADERS);
    expect(q46.answer).toContain('2\u00a0000\u00a0000 kr');

    const q47 = await answerStructuredQuestion('Vilket projekt har störst budget?', ADMIN_USER, LOADERS);
    expect(q47.answer).toContain('Ventilation & OVK Annetorpsgården');

    const q48 = await answerStructuredQuestion('Vilka projekt finns på Annetorpsgården?', ADMIN_USER, LOADERS);
    expect(q48.answer).toContain('Ventilation & OVK Annetorpsgården');
    expect(q48.evidence?.ids).toEqual(['prj1']);

    const q49 = await answerStructuredQuestion('Hur många öppna ärenden har vi?', ADMIN_USER, LOADERS);
    expect(q49.answer).toContain('2');

    const q50 = await answerStructuredQuestion('Vilka öppna ärenden har prio 1?', ADMIN_USER, LOADERS);
    expect(q50.answer).toContain('ÄR-2026-101');
    expect(q50.answer).not.toContain('ÄR-2026-103');

    const q51 = await answerStructuredQuestion('Hur många ramavtalsleverantörer har vi?', ADMIN_USER, LOADERS);
    expect(q51.answer).toContain('2');

    const q52 = await answerStructuredQuestion('Hur mycket har vi beställt 2026?', ADMIN_USER, LOADERS);
    expect(q52.answer).toContain('200\u00a0000 kr');

    const q53 = await answerStructuredQuestion('Hur mycket har vi beställt hos Nordisk Lås AB?', ADMIN_USER, LOADERS);
    expect(q53.answer).toContain('200\u00a0000 kr');

    const q54 = await answerStructuredQuestion('Hur många planerade åtgärder finns 2026?', ADMIN_USER, LOADERS);
    expect(q54.answer).toContain('2');
  });

  it('upprätthåller strikt behörighetskontroll, skickar dokumentfrågor till steg 2', async () => {
    // care_staff får inte läsa ekonomi/inköp och ser bara sina egna ärenden
    const deniedEconomy = await answerStructuredQuestion('Hur mycket har vi beställt 2026?', CARE_USER, LOADERS);
    expect(deniedEconomy.handled).toBe(true);
    expect(deniedEconomy.answer).toContain('inte behörighet');

    const careOwnWo = await answerStructuredQuestion('Hur många öppna ärenden har vi?', CARE_USER, LOADERS);
    expect(careOwnWo.handled).toBe(true);
    expect(careOwnWo.evidence?.ids).toEqual(['wo1']);

    // janitor får inte läsa projekt
    const deniedProjects = await answerStructuredQuestion('Hur många projekt har vi?', JANITOR_USER, LOADERS);
    expect(deniedProjects.handled).toBe(true);
    expect(deniedProjects.answer).toContain('inte behörighet');

    // Dokumentfråga ska INTE besvaras av steg 1 utan gå vidare till steg 2 (kunskapsbank/dokument)
    const docQ = await answerStructuredQuestion(
      'Vad står i evakueringsplanen för Heleneholm?',
      ADMIN_USER,
      LOADERS
    );
    expect(docQ.handled).toBe(false);

  });
});
