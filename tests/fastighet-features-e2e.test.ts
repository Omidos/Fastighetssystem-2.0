import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { buildMasterExcelSheet, importMasterExcelIntoState } from '../src/utils/masterExcel.ts';
import { fastighetStorage } from '../server/fastighetStorage.ts';
import { storage } from '../server/storage.ts';
import type { Installation, Occupancy, Property } from '../src/types/index.ts';

describe('Fastighetssystem kärnfunktioner (ändringshistorik, Master-Excel & dataintegritet)', () => {
  it('bevarar ändringshistorik vid skapande, redigering och borttagning av lokal och verksamhet', () => {
    const snapshot = fastighetStorage.exportBackup();
    try {
      const created = storage.createProperty({
        name: 'Testlokal Historik',
        propertyCode: 'TH-1',
        objectNo: 'UTEST999',
        address: 'Testgatan 12',
        municipality: 'Exempelstaden',
        totalAreaM2: 150,
        areaSqm: 150,
        facilityType: 'Hemtjänst',
        contactPerson: '',
        contactEmail: '',
        contactPhone: '',
      });
      fastighetStorage.appendPropertyLog(created.id, 'Öppen användare (ej inloggad)', 'Lokal tillagd: UTEST999');

      const occ = fastighetStorage.createOccupancy(
        {
          propertyId: created.id,
          name: 'Testverksamhet Hemtjänst',
          facilityType: 'Hemtjänst',
          kstl: '9998',
          endDate: null,
        },
        'Öppen användare (ej inloggad)'
      );
      fastighetStorage.updateOccupancy(occ.id, { name: 'Testverksamhet Uppdaterad' }, 'Öppen användare (ej inloggad)');
      fastighetStorage.deleteOccupancy(occ.id, 'Öppen användare (ej inloggad)');
      fastighetStorage.removeProperty(created.id, 'delete', undefined, 'Öppen användare (ej inloggad)');

      const logs = fastighetStorage.getPropertyLogs(created.id);
      expect(logs.some((l) => l.text.includes('Lokal tillagd'))).toBe(true);
      expect(logs.some((l) => l.text.includes('Verksamhet tillagd'))).toBe(true);
      expect(logs.some((l) => l.text.includes('Verksamhet uppdaterad'))).toBe(true);
      expect(logs.some((l) => l.text.includes('Verksamhet borttagen'))).toBe(true);
      expect(logs.some((l) => l.text.includes('Lokal borttagen'))).toBe(true);
    } finally {
      fastighetStorage.restoreBackup(snapshot, ['all']);
    }
  });

  it('Master-Excel export och återimport är idempotent (0 nya dubbletter)', () => {
    const props: Property[] = [
      {
        id: 'p-1',
        name: 'Kastanjegården',
        propertyCode: 'U0100',
        objectNo: 'U0100',
        address: 'Kastanjegatan 1',
        municipality: 'Exempelstaden',
        totalAreaM2: 1200,
        areaSqm: 1200,
        facilityType: 'Särskilt boende (SÄBO)',
        landlord: 'Stadsfastigheter',
        contactPerson: 'Anna',
        contactEmail: 'anna@example.invalid',
        contactPhone: '040-123',
        createdAt: '2026-01-01',
        updatedAt: '2026-01-01',
      },
    ];
    const occs: Occupancy[] = [
      {
        id: 'o-1',
        propertyId: 'p-1',
        name: 'Kastanjegården Vårdboende',
        facilityType: 'Särskilt boende (SÄBO)',
        kstl: '6101',
        costCenters: [{ code: '6101', name: 'Kastanjegården Vårdboende' }],
        endDate: null,
        history: [],
      },
    ];
    const insts: Installation[] = [
      {
        id: 'i-1',
        propertyId: 'p-1',
        occupancyId: 'o-1',
        kind: 'Passagesystem',
        system: 'ASSA ARX',
        status: 'Aktiv',
        assetTag: 'INV-0001',
      },
    ];

    const sheet = buildMasterExcelSheet({ properties: props, occupancies: occs, installations: insts });
    expect(sheet.rows.length).toBeGreaterThanOrEqual(1);

    const stringRows = sheet.rows.map((r) => r.map((v) => String(v ?? '')));
    const result = importMasterExcelIntoState({
      headers: sheet.headers,
      rows: stringRows,
      existing: {
        properties: props,
        occupancies: occs,
        installations: insts,
        boundaries: [],
        suppliers: [],
      },
      dryRun: false,
    });
    expect(result.report.propertiesCreated).toBe(0);
    expect(result.report.occupanciesCreated).toBe(0);
    expect(result.report.installationsCreated).toBe(0);
    expect(result.properties.length).toBe(1);
    expect(result.occupancies.length).toBe(1);
    expect(result.installations.length).toBe(1);
  });

  it('verifierar lokal FASTIGHETSSYSTEM-databas (unika objektnummer, inga föräldralösa relationer)', () => {
    const dbPath = path.resolve(process.cwd(), 'shared-data', 'fastighet-db.json');
    if (!fs.existsSync(dbPath)) return;
    const raw = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
    const properties: Property[] = raw.data?.properties || [];
    const occupancies: Occupancy[] = raw.data?.occupancies || [];
    const installations: Installation[] = raw.data?.installations || [];

    expect(properties.length).toBeGreaterThan(0);
    const propIds = new Set(properties.map((p) => p.id));
    const objectNos = properties.map((p) => (p.objectNo || '').trim().toUpperCase()).filter(Boolean);
    expect(new Set(objectNos).size).toBe(objectNos.length);

    const orphanOccs = occupancies.filter((o) => !propIds.has(o.propertyId));
    expect(orphanOccs).toEqual([]);

    const orphanInsts = installations.filter((i) => !propIds.has(i.propertyId));
    expect(orphanInsts).toEqual([]);
  });

  it('slår ihop dubblettärenden med loggar, beskrivningar, checklista och hänvisning', () => {
    const snapshot = fastighetStorage.exportBackup();
    try {
      const prop = storage.getAllProperties()[0];
      expect(prop).toBeTruthy();

      const primary = fastighetStorage.createWorkOrder(
        {
          propertyId: prop.id,
          title: 'Dörrautomatik entré ur funktion',
          description: 'Entrédörren öppnar inte med armbågskontakt.',
          faultCategory: 'Dörr / Automatisk öppnare',
          status: 'Pågår',
          priority: 2,
          costSek: 1200,
          estHours: 2,
          checklist: [{ id: 'chk-1', text: 'Kontrollera säkring', done: true }],
        },
        'TestAdmin'
      );

      const dup = fastighetStorage.createWorkOrder(
        {
          propertyId: prop.id,
          title: 'Entrédörr fungerar inte',
          description: 'Felanmäld även av kvällspersonalen.',
          internalNotes: 'Beställ reservdel från Assa.',
          faultCategory: 'Dörr / Automatisk öppnare',
          room: 'Entré plan 1',
          floor: 'Plan 1',
          status: 'Ny',
          priority: 1,
          costSek: 800,
          estHours: 1.5,
          checklist: [
            { id: 'chk-2', text: 'Kontrollera säkring', done: false },
            { id: 'chk-3', text: 'Byt motorstyrning', done: false },
          ],
        },
        'TestAdmin'
      );
      fastighetStorage.updateWorkOrder(dup.id, { internalNotes: 'Beställ reservdel från Assa.' }, 'TestAdmin');
      fastighetStorage.addWorkOrderLog(dup.id, 'Tekniker', 'Felsökt på plats, motor svarar ej.', {
        visibility: 'internal',
      });

      const result = fastighetStorage.batchWorkOrders({
        action: 'merge',
        ids: [primary.id, dup.id],
        targetId: primary.id,
        actorName: 'TestAdmin',
      });
      expect(result.updated).toBe(1);
      expect(result.mergedTarget?.id).toBe(primary.id);

      const allWos = fastighetStorage.getWorkOrders();
      const mergedPrimary = allWos.find((w) => w.id === primary.id)!;
      const closedDup = allWos.find((w) => w.id === dup.id)!;

      expect(closedDup.status).toBe('Stängd');
      expect(closedDup.mergedInto).toBe(primary.id);
      expect(mergedPrimary.priority).toBe(1);
      expect(mergedPrimary.room).toBe('Entré plan 1');
      expect(mergedPrimary.floor).toBe('Plan 1');
      expect(mergedPrimary.costSek).toBe(2000);
      expect(mergedPrimary.estHours).toBe(3.5);
      expect(mergedPrimary.description).toContain('Entrédörren öppnar inte');
      expect(mergedPrimary.description).toContain('Felanmäld även av kvällspersonalen');
      expect(mergedPrimary.internalNotes).toContain('Beställ reservdel från Assa.');
      expect(mergedPrimary.checklist.map((c) => c.text)).toEqual([
        'Kontrollera säkring',
        'Byt motorstyrning',
      ]);
      expect(mergedPrimary.logs.some((l) => l.text.includes('Felsökt på plats'))).toBe(true);
    } finally {
      fastighetStorage.restoreBackup(snapshot, ['all']);
    }
  });

  it('hanterar CRUD för fastighetsägare i fastighetStorage', () => {
    const snapshot = fastighetStorage.exportBackup();
    try {
      const before = fastighetStorage.getPropertyOwners().length;
      const created = fastighetStorage.createPropertyOwner({
        name: 'Test Fastighetsbolag AB',
        ownerType: 'Extern',
        orgNo: '556999-0001',
        phone: '040-123456',
        email: 'kontakt@example.invalid',
        faultReportEmail: 'fel@example.invalid',
      });
      expect(created.id).toBeTruthy();
      expect(fastighetStorage.getPropertyOwners().length).toBe(before + 1);

      const updated = fastighetStorage.updatePropertyOwner(created.id, { phone: '040-654321' });
      expect(updated?.phone).toBe('040-654321');

      const deleted = fastighetStorage.deletePropertyOwner(created.id);
      expect(deleted).toBe(true);
      expect(fastighetStorage.getPropertyOwners().length).toBe(before);
    } finally {
      fastighetStorage.restoreBackup(snapshot, ['all']);
    }
  });
});
