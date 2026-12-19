import { describe, expect, it } from 'vitest';
import {
  assertPropertyExists,
  countPropertyLinks,
  PropertyLinked,
  removePropertyLinks,
  totalLinks,
} from '../src/utils/propertyCore.ts';

import { mkOccupancy } from './helpers.ts';

function sampleLinks(): PropertyLinked {
  return {
    occupancies: [
      mkOccupancy({ id: 'occ-1', propertyId: 'p1', name: 'Verksamhet 1', kstl: '1001', endDate: null }),
      mkOccupancy({ id: 'occ-2', propertyId: 'p2', name: 'Verksamhet 2', kstl: '2001', endDate: null }),
    ],
    installations: [
      { id: 'inst-1', propertyId: 'p1', system: 'ARX', kind: 'Passagesystem', status: 'Aktiv' },
    ],
    boundaries: [
      { id: 'bnd-1', propertyId: 'p1', area: 'El', responsible: 'Fastighetsägaren', updatedAt: '2026-01-01' },
    ],
    keys: [
      { id: 'key-1', propertyId: 'p1', keyNumber: 'N-1', kind: 'Nyckel', holderName: 'Anna', status: 'Utlämnad', issuedDate: '2026-01-01' },
    ],
    workorders: [
      {
        id: 'wo-1',
        caseNo: 'ÄR-1',
        propertyId: 'p1',
        title: 'Trasig dörr',
        description: '',
        faultCategory: 'Lås & passage',
        priority: 2,
        type: 'Felanmälan',
        status: 'Ny',
        costResponsibility: 'fastighet',
        kstl: '1001',
        assignedTo: 'Anna',
        orderedBy: 'Kalle',
        dueDate: '2026-12-01',
        costSek: 0,
        checklist: [],
        logs: [],
        orders: [],
        createdAt: '2026-11-01',
        updatedAt: '2026-11-01',
      },
    ],
    purchases: [
      {
        id: 'pur-1',
        date: '2026-11-01',
        what: 'Lås',
        verksamhet: 'Ängsgården',
        orderedBy: 'Anna',
        propertyId: 'p1',
        supplier: 'Assa',
        amountSek: 5000,
        isNew: false,
        singleInvoice: true,
        source: 'manual',
        category: 'drift',
        status: 'Beställt',
        year: 2026,
      },
    ],
    plannedActions: [
      {
        id: 'plan-1',
        year: 2026,
        month: 5,
        propertyId: 'p1',
        category: 'Säkerhet & SBA',
        title: 'SBA',
        responsible: 'Anna',
        status: 'Planerad',
        autoWo: false,
        recurring: true,
      },
    ],
    propDocs: [
      {
        id: 'pdoc-1',
        propertyId: 'p1',
        title: 'Ritning',
        kind: 'Ritning',
        level: 'Lokal',
        version: '1.0',
        current: true,
        archived: false,
        history: [],
        createdAt: '2026-01-01',
        createdBy: 'Anna',
      },
    ],
    propertyLogs: [
      { id: 'plog-1', propertyId: 'p1', date: '2026-01-01', time: '09:00', by: 'Anna', text: 'Skapad' },
    ],
    maintenances: [
      { id: 'mnt-1', propertyId: 'p1', name: 'OVK', type: 'OVK', startDate: '2026-05-01', createdAt: '2026-01-01' },
    ],
    contracts: [
      { id: 'avt-only', propertyIds: ['p1'], title: 'Hyresavtal P1', type: 'Hyresavtal', createdAt: '2026-01-01' },
      { id: 'avt-shared', propertyIds: ['p1', 'p2'], title: 'Ramavtal P1+P2', type: 'Serviceavtal', createdAt: '2026-01-01' },
    ],
    projects: [
      {
        id: 'proj-1',
        projectNumber: 'PR-1',
        propertyId: 'p1',
        name: 'Ombyggnad',
        projectType: 'Lokalanpassning',
        status: 'Projektering',
        budgetTotalSek: 100000,
        spentTotalSek: 0,
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        projectLeader: 'Anna',
        projectLeaderEmail: 'anna@example.invalid',
        progressPercent: 25,
        milestones: [],
        description: '',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ],
    tasks: [
      {
        id: 't-1',
        projectId: 'proj-1',
        title: 'Uppgift 1',
        description: '',
        status: 'Att göra',
        priority: 'Medium',
        assignedTo: 'Anna',
        assignedToEmail: 'anna@example.invalid',
        dueDate: '2026-06-01',
        orderIndex: 0,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
      {
        id: 't-2',
        projectId: 'proj-other',
        title: 'Annat projekt',
        description: '',
        status: 'Att göra',
        priority: 'Medium',
        assignedTo: 'Anna',
        assignedToEmail: 'anna@example.invalid',
        dueDate: '2026-06-01',
        orderIndex: 0,
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ],
    documents: [
      {
        id: 'doc-1',
        projectId: 'proj-1',
        title: 'Projektritning',
        documentType: 'Ritning (A/K/VVS/EL)',
        fileFormat: 'PDF',
        version: '1.0',
        fileSize: '1 MB',
        uploadedBy: 'Anna',
        uploadedAt: '2026-01-01',
        fileUrl: '',
      },
    ],
    meetings: [
      {
        id: 'meet-1',
        projectId: 'proj-1',
        title: 'Byggmöte',
        meetingDate: '2026-03-01',
        startTime: '09:00',
        endTime: '10:00',
        location: 'Teams',
        organizer: 'Anna',
        attendees: [],
        agenda: '',
        protocolSummary: '',
        status: 'Planerat',
        actionItems: [],
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ],
    attachments: [
      { id: 'att-prop', scope: 'property', parentId: 'p1', folderPath: '/', isFolder: false, title: 'Foto', fileName: 'a.jpg', mimeType: 'image/jpeg', fileSizeBytes: 100, version: '1.0', versions: [], uploadedBy: 'Anna', uploadedAt: '2026-01-01' },
      { id: 'att-pdoc', scope: 'property', parentId: 'pdoc-1', folderPath: '/', isFolder: false, title: 'PDF', fileName: 'b.pdf', mimeType: 'application/pdf', fileSizeBytes: 100, version: '1.0', versions: [], uploadedBy: 'Anna', uploadedAt: '2026-01-01' },
      { id: 'att-wo', scope: 'workorder', parentId: 'wo-1', folderPath: '/', isFolder: false, title: 'Skada', fileName: 'c.jpg', mimeType: 'image/jpeg', fileSizeBytes: 100, version: '1.0', versions: [], uploadedBy: 'Anna', uploadedAt: '2026-01-01' },
      { id: 'att-proj', scope: 'project', parentId: 'proj-1', folderPath: '/', isFolder: false, title: 'Plan', fileName: 'd.pdf', mimeType: 'application/pdf', fileSizeBytes: 100, version: '1.0', versions: [], uploadedBy: 'Anna', uploadedAt: '2026-01-01' },
      { id: 'att-keep', scope: 'property', parentId: 'p2', folderPath: '/', isFolder: false, title: 'Behålls', fileName: 'e.jpg', mimeType: 'image/jpeg', fileSizeBytes: 100, version: '1.0', versions: [], uploadedBy: 'Anna', uploadedAt: '2026-01-01' },
    ],
  };
}

describe('Fastighetskärnan (propertyCore – inga föräldralösa poster)', () => {
  it('räknar alla kopplingar till en fastighet inklusive delade avtal', () => {
    const counts = countPropertyLinks(sampleLinks(), 'p1');
    expect(counts.occupancies).toBe(1);
    expect(counts.installations).toBe(1);
    expect(counts.contracts).toBe(2);
    expect(counts.projects).toBe(1);
    expect(totalLinks(counts)).toBe(12);
  });

  it('kräver en annan målfastighet vid flytt-läge', () => {
    const links = sampleLinks();
    expect(() => removePropertyLinks(links, 'p1', 'move')).toThrow(/flytta/);
    expect(() => removePropertyLinks(links, 'p1', 'move', 'p1')).toThrow(/flytta/);
  });

  it('flyttar alla kopplade poster till målfastigheten och deduplicerar delade avtal', () => {
    const res = removePropertyLinks(sampleLinks(), 'p1', 'move', 'p2');
    expect(res.moved).toBe(12);
    expect(res.deleted).toBe(0);
    expect(totalLinks(countPropertyLinks(res.links, 'p1'))).toBe(0);
    expect(res.links.installations[0].propertyId).toBe('p2');
    expect(res.links.workorders[0].propertyId).toBe('p2');
    expect(res.links.maintenances[0].propertyId).toBe('p2');
    expect(res.links.contracts.find((c) => c.id === 'avt-only')?.propertyIds).toEqual(['p2']);
    expect(res.links.contracts.find((c) => c.id === 'avt-shared')?.propertyIds).toEqual(['p2']);
  });

  it('tar bort allt kopplat vid delete-läge inklusive projektuppgifter, möten och bilagor men sparar delade avtal för kvarvarande fastigheter', () => {
    const res = removePropertyLinks(sampleLinks(), 'p1', 'delete');
    expect(res.deleted).toBe(12);
    expect(res.moved).toBe(0);
    expect(totalLinks(countPropertyLinks(res.links, 'p1'))).toBe(0);
    expect(res.links.occupancies.map((o) => o.id)).toEqual(['occ-2']);
    expect(res.links.contracts.map((c) => ({ id: c.id, ids: c.propertyIds }))).toEqual([
      { id: 'avt-shared', ids: ['p2'] },
    ]);
    expect(res.links.tasks.map((t) => t.id)).toEqual(['t-2']);
    expect(res.links.documents).toHaveLength(0);
    expect(res.links.meetings).toHaveLength(0);
    expect(res.links.attachments.map((a) => a.id)).toEqual(['att-keep']);
  });

  it('assertPropertyExists tillåter befintlig fastighet och nekar okänd eller tom', () => {
    expect(() => assertPropertyExists('p1', ['p1', 'p2'], 'Ärendet')).not.toThrow();
    expect(() => assertPropertyExists('p-missing', ['p1', 'p2'], 'Ärendet')).toThrow(/Ärendet måste höra till en befintlig fastighet/);
    expect(() => assertPropertyExists(undefined, ['p1'], 'Inventarien')).toThrow(/Inventarien måste höra till en befintlig fastighet/);
  });
});
