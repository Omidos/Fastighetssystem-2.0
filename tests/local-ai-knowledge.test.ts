import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AppUser, Project, Property, PropertyDoc, PurchaseItem, Supplier, WorkOrder } from '../src/types/index.ts';
import {
  buildGroundedLlmPrompts,
  buildInstantRagAnswer,
  buildLocalKnowledgeIndex,
  computeLocalInsights,
  searchLocalKnowledge,
} from '../src/utils/localKnowledgeBase.ts';

const ADMIN_USER: AppUser = {
  id: 'usr-test-admin',
  name: 'Test Admin',
  username: 'testadmin',
  initials: 'TA',
  title: 'Administratör',
  email: 'admin@example.invalid',
  role: 'admin',
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const RESTRICTED_USER: AppUser = {
  id: 'usr-test-limited',
  name: 'Test Dispatcher',
  username: 'testdisp',
  initials: 'TD',
  title: 'Dispatcher',
  email: 'dispatcher@example.invalid',
  role: 'dispatcher',
  active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
};

const SYNTHETIC_PROPERTIES: Property[] = [
  {
    id: 'prop-test-1',
    name: 'Testboende Eken',
    propertyCode: 'TEST-EKEN-1:1',
    objectNo: '9001',
    address: 'Testgatan 10',
    municipality: 'Testkommun',
    totalAreaM2: 1200,
    landlord: 'Testfastigheter AB',
    noticeDeadline: '2026-07-01',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
  },
  {
    id: 'prop-test-2',
    name: 'Testlokal Björken',
    propertyCode: 'TEST-BJORK-2:1',
    address: 'Testvägen 22',
    municipality: 'Testkommun',
    totalAreaM2: 450,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-05-01T00:00:00.000Z',
  },
];

const SYNTHETIC_WORKORDERS: WorkOrder[] = [
  {
    id: 'wo-test-1',
    caseNo: 'ÄR-2026-901',
    propertyId: 'prop-test-1',
    title: 'Trasig dörrautomatik entré',
    description: 'Entrédörren öppnar inte med tagg.',
    faultCategory: 'Dörrar & Passage',
    priority: 1,
    type: 'Felanmälan',
    status: 'Pågår',
    costResponsibility: 'fastighet',
    kstl: '12345',
    assignedTo: 'Test Tekniker',
    dueDate: '2026-06-15',
    costSek: 4500,
    checklist: [],
    logs: [],
    orders: [],
    createdAt: '2026-05-10T00:00:00.000Z',
    updatedAt: '2026-05-11T00:00:00.000Z',
  },
  {
    id: 'wo-test-2',
    caseNo: 'ÄR-2026-902',
    propertyId: 'prop-test-1',
    title: 'Trasig dörrautomatik entré',
    description: 'Dubbelanmälan på samma entrédörr.',
    faultCategory: 'Dörrar & Passage',
    priority: 2,
    type: 'Felanmälan',
    status: 'Ny',
    costResponsibility: 'fastighet',
    kstl: '12345',
    assignedTo: '',
    dueDate: '2026-06-16',
    costSek: 0,
    checklist: [],
    logs: [],
    orders: [],
    createdAt: '2026-05-12T00:00:00.000Z',
    updatedAt: '2026-05-12T00:00:00.000Z',
  },
];

const SYNTHETIC_PROJECTS: Project[] = [
  {
    id: 'prj-test-1',
    propertyId: 'prop-test-1',
    projectNumber: 'PRJ-2026-91',
    name: 'Ventilationsombyggnad Eken',
    description: 'Byte av aggregat på plan 2.',
    projectLeader: 'Test Ledare',
    projectLeaderEmail: 'ledare@example.invalid',
    projectType: 'Underhåll & OVK',
    status: 'Genomförande',
    budgetTotalSek: 500000,
    spentTotalSek: 475000,
    startDate: '2026-01-15',
    endDate: '2026-09-30',
    progressPercent: 80,
    milestones: [],
    createdAt: '2026-01-10T00:00:00.000Z',
    updatedAt: '2026-05-10T00:00:00.000Z',
  },
];

const SYNTHETIC_DOCS: PropertyDoc[] = [
  {
    id: 'doc-test-unlinked',
    propertyId: '',
    title: 'Serviceavtal Ventilation 2026',
    kind: 'Serviceavtal',
    level: 'Lokal',
    version: '1.0',
    fileName: 'serviceavtal-vent.pdf',
    validTo: '2026-06-20',
    current: true,
    archived: false,
    createdAt: '2026-01-15T00:00:00.000Z',
    createdBy: 'Test Admin',
    history: [],
  },
];

const SYNTHETIC_SUPPLIERS: Supplier[] = [
  {
    id: 'sup-test-1',
    company: 'TestLås Service AB',
    category: 'Lås & Passage',
    scope: 'Passagesystem och dörrautomatik',
    contactName: 'Test Kontakt',
    email: 'kontakt@example.invalid',
    phone: '040-000000',
    framework: true,
    contractNumber: 'RA-2026-01',
    validTo: '2026-06-25',
  },
];

const SYNTHETIC_PURCHASES: PurchaseItem[] = [
  {
    id: 'pur-test-1',
    date: '2026-05-01',
    year: 2026,
    what: 'Byte kortläsare entré',
    orderedBy: 'Test Beställare',
    verksamhet: 'Testboende Eken',
    propertyId: 'prop-test-1',
    supplier: 'TestLås Service AB',
    amountSek: 18500,
    isNew: false,
    singleInvoice: true,
    category: 'drift',
    status: 'Beställt',
    source: 'manual',
  },
  {
    id: 'pur-test-2',
    date: '2026-05-05',
    year: 2026,
    what: 'Byte kortläsare entré (kopia)',
    orderedBy: 'Test Beställare',
    verksamhet: 'Testboende Eken',
    propertyId: 'prop-test-1',
    supplier: 'TestLås Service AB',
    amountSek: 18500,
    isNew: false,
    singleInvoice: true,
    category: 'drift',
    status: 'Beställt',
    source: 'manual',
  },
];

describe('Regelbaserad registersökning', () => {
  it('enforces user module permissions strictly in the local knowledge index', () => {
    const adminIndex = buildLocalKnowledgeIndex({
      activeUser: ADMIN_USER,
      properties: SYNTHETIC_PROPERTIES,
      workorders: SYNTHETIC_WORKORDERS,
      projects: SYNTHETIC_PROJECTS,
      propDocs: SYNTHETIC_DOCS,
      suppliers: SYNTHETIC_SUPPLIERS,
      purchases: SYNTHETIC_PURCHASES,
    });
    expect(adminIndex.countsByKind.project).toBe(1);
    expect(adminIndex.countsByKind.supplier).toBe(1);
    expect(adminIndex.countsByKind.purchase).toBe(2);

    const restrictedIndex = buildLocalKnowledgeIndex({
      activeUser: RESTRICTED_USER,
      properties: SYNTHETIC_PROPERTIES,
      workorders: SYNTHETIC_WORKORDERS,
      projects: SYNTHETIC_PROJECTS,
      propDocs: SYNTHETIC_DOCS,
      suppliers: SYNTHETIC_SUPPLIERS,
      purchases: SYNTHETIC_PURCHASES,
    });
    expect(restrictedIndex.countsByKind.property).toBe(2);
    expect(restrictedIndex.countsByKind.workorder).toBe(2);
    expect(restrictedIndex.countsByKind.project).toBe(0);
    expect(restrictedIndex.countsByKind.supplier).toBe(0);
    expect(restrictedIndex.countsByKind.purchase).toBe(0);

    const forbiddenHits = searchLocalKnowledge(restrictedIndex, 'TestLås Service AB Ventilationsombyggnad');
    expect(forbiddenHits.some((h) => h.chunk.kind === 'supplier' || h.chunk.kind === 'project')).toBe(false);
  });

  it('retrieves linked records relationally and refuses to guess when data is missing', () => {
    const idx = buildLocalKnowledgeIndex({
      activeUser: ADMIN_USER,
      properties: SYNTHETIC_PROPERTIES,
      workorders: SYNTHETIC_WORKORDERS,
      projects: SYNTHETIC_PROJECTS,
      propDocs: SYNTHETIC_DOCS,
      suppliers: SYNTHETIC_SUPPLIERS,
      purchases: SYNTHETIC_PURCHASES,
    });

    const hits = searchLocalKnowledge(idx, 'Testboende Eken dörrautomatik', 6);
    expect(hits.length).toBeGreaterThanOrEqual(2);
    expect(hits.some((h) => h.chunk.entityId === 'prop-test-1')).toBe(true);
    expect(hits.some((h) => h.chunk.kind === 'workorder')).toBe(true);

    const prompts = buildGroundedLlmPrompts('Vad gäller för dörrautomatiken på Eken?', hits);
    expect(prompts.systemPrompt).toContain('ENDAST fakta');
    expect(prompts.userPrompt).toContain('[Källa 1]');

    const emptyHits = searchLocalKnowledge(idx, 'kvantmekanisk rymdfärja 99999');
    expect(emptyHits).toHaveLength(0);
    const honestReply = buildInstantRagAnswer('kvantmekanisk rymdfärja 99999', emptyHits);
    expect(honestReply.toLowerCase()).toContain('hittar inget underlag');
  });

  it('detects proactive insights (unlinked docs, expiring agreements, duplicates, high project spend)', () => {
    const fixedNow = Date.parse('2026-05-15T00:00:00Z');
    const insights = computeLocalInsights(
      {
        activeUser: ADMIN_USER,
        properties: SYNTHETIC_PROPERTIES,
        workorders: SYNTHETIC_WORKORDERS,
        projects: SYNTHETIC_PROJECTS,
        propDocs: SYNTHETIC_DOCS,
        suppliers: SYNTHETIC_SUPPLIERS,
        purchases: SYNTHETIC_PURCHASES,
      },
      fixedNow
    );

    const categories = new Set(insights.map((i) => i.category));
    expect(categories.has('unlinked_doc')).toBe(true);
    expect(categories.has('expiring_agreement')).toBe(true);
    expect(categories.has('duplicate_risk')).toBe(true);
    expect(categories.has('project_followup')).toBe(true);
    expect(categories.has('missing_property_info')).toBe(true);
  });

});
