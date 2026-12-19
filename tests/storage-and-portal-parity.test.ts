import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BackupBundle, Property } from '../src/types/index.ts';
import { memoryDriver } from '../src/services/memoryDriver.ts';
import { fastighetStorage } from '../server/fastighetStorage.ts';
import { storage } from '../server/storage.ts';
import { mkOccupancy, mkProperty, mkUser } from './helpers.ts';

function seedBundle(): BackupBundle {
  const legacyProp = {
    ...mkProperty({
      id: 'prop-a',
      name: 'Ängsgården',
      address: 'Ängsvägen 10',
      areaSqm: 800,
      totalAreaM2: 800,
      objectNo: 'OBJ-001',
      autoAssignTo: 'Sara Samordnare',
    }),
    kstl: '4001',
    accessSystem: 'Assa ARX',
  } as Property;

  const propB: Property = mkProperty({
    id: 'prop-b',
    name: 'Solrosen',
    address: 'Solvägen 5',
    areaSqm: 450,
    totalAreaM2: 450,
    facilityType: 'LSS-boende',
    objectNo: 'OBJ-002',
  });

  return {
    version: 3,
    exportedAt: '2026-11-22T00:00:00Z',
    app: 'Test',
    counts: {},
    data: {
      properties: [legacyProp, propB],
      projects: [],
      tasks: [],
      documents: [],
      meetings: [],
      templates: [],
      workorders: [],
      installations: [
        {
          id: 'inst-1',
          propertyId: 'prop-a',
          system: 'Assa ARX Huvudentré',
          kind: 'Passagesystem',
          status: 'Aktiv',
        },
      ],
      equipment: [
        {
          id: 'eq-legacy-1',
          propertyId: 'prop-a',
          name: 'Kaffemaskin Pentry',
          type: 'Vitvara',
          status: 'I drift',
          history: [],
        },
      ],
      boundaries: [],
      keys: [],
      occupancies: [
        mkOccupancy({ id: 'occ-b1', propertyId: 'prop-b', name: 'Solrosen Avd 1', kstl: '5001', endDate: null }),
        mkOccupancy({ id: 'occ-b2', propertyId: 'prop-b', name: 'Solrosen Avd 2', kstl: '5002', endDate: null }),
      ],
      suppliers: [],
      purchases: [],
      budgets: [{ year: 2026, driftBudgetSek: 1000000, investBudgetSek: 5000000 }],
      plannedActions: [],
      propDocs: [],
      attachments: [],
      users: [
        mkUser('admin', { id: 'usr-admin', name: 'Admin Användare', initials: 'AA', title: 'Administratör' }),
        mkUser('coordinator', { id: 'usr-sara', name: 'Sara Samordnare', initials: 'SS', title: 'Lokalsamordnare' }),
      ],
      todos: [],
      news: [],
      absences: [],
      notifications: [],
      propertyLogs: [],
      outcome: {},
      moduleConfig: { modules: {}, labels: {} },
      registers: { maintenances: [], contracts: [], depreciationClasses: [] },
      depreciationMethod: 'linear',
    },
  };
}

describe('Demoläge (memoryDriver – migrering, kärnregler, portal, spårning, vyer)', () => {
  beforeEach(() => {
    memoryDriver.loadBundle(seedBundle());
  });

  it('visar ingen påhittad budget för ett nytt år och bevarar tidigare budget', () => {
    const existing = { year: 2026, driftBudgetSek: 1000000, investBudgetSek: 5000000 };
    expect(memoryDriver.getBudget(2026)).toEqual(existing);
    expect(memoryDriver.getBudget(2099)).toEqual({ year: 2099, driftBudgetSek: 0, investBudgetSek: 0 });
    expect(memoryDriver.updateBudget(2099, { driftBudgetSek: 123 })).toEqual({ year: 2099, driftBudgetSek: 123, investBudgetSek: 0 });
    expect(memoryDriver.getBudget(2026)).toEqual(existing);
  });

  it('migrerar utrustningslista, tilldelar INV-nummer, flyttar kstl till verksamhet och rensar accessSystem', () => {
    const props = memoryDriver.getProperties();
    const propA = props.find((p) => p.id === 'prop-a')!;
    expect('kstl' in propA).toBe(false);
    expect('accessSystem' in propA).toBe(false);

    const occsA = memoryDriver.getOccupancies('prop-a');
    expect(occsA.some((o) => o.kstl === '4001')).toBe(true);

    const insts = memoryDriver.getInstallations('prop-a');
    expect(insts).toHaveLength(2);
    expect(insts.every((i) => /^INV-\d{5}$/.test(i.assetTag || ''))).toBe(true);
    expect(insts.some((i) => i.legacyEquipmentId === 'eq-legacy-1')).toBe(true);
  });

  it('tilldelar ärende automatiskt enligt lokalens autoAssignTo och väljer ensam verksamhets kstl', () => {
    const wo = memoryDriver.createWorkOrder(
      { propertyId: 'prop-a', title: 'Trasig lampa', faultCategory: 'El & belysning' },
      'Anmälare'
    );
    expect(wo.assignedTo).toBe('Sara Samordnare');
    expect(wo.autoAssigned).toBe(true);
    expect(wo.status).toBe('Tilldelad');
    expect(wo.kstl).toBe('4001');
    expect(wo.logs.some((l) => l.by === 'Automatisk tilldelning')).toBe(true);
  });

  it('lämnar verksamhet tom (Vet ej) när lokal har flera verksamheter och ingen valts', () => {
    const wo = memoryDriver.createWorkOrder({ propertyId: 'prop-b', title: 'Dörr kärvar' }, 'Anmälare');
    expect(wo.occupancyId).toBeUndefined();
    expect(wo.kstl).toBe('');
  });

  it('nekar ärende, inventarie, kontroll och avtal på okänd fastighet', () => {
    expect(() => memoryDriver.createWorkOrder({ propertyId: 'okand', title: 'Test' })).toThrow(/befintlig fastighet/);
    expect(() =>
      memoryDriver.createInstallation({ propertyId: 'okand', system: 'Test', kind: 'Larm', status: 'Aktiv' })
    ).toThrow(/befintlig fastighet/);
    expect(() =>
      memoryDriver.createRegisterItem('maintenances', { propertyId: 'okand', name: 'OVK', type: 'OVK' })
    ).toThrow(/befintlig fastighet/);
    expect(() =>
      memoryDriver.createRegisterItem('contracts', { propertyIds: ['okand'], title: 'Avtal', type: 'Serviceavtal' })
    ).toThrow(/befintlig fastighet/);
  });

  it('stöder flytt av alla kopplade poster vid borttagning av fastighet utan föräldralösa poster', () => {
    memoryDriver.createWorkOrder({ propertyId: 'prop-a', title: 'Ärende att flytta' });
    memoryDriver.createRegisterItem('contracts', { propertyIds: ['prop-a'], title: 'Service A', type: 'Serviceavtal' });

    const beforeCounts = memoryDriver.getPropertyLinkCounts('prop-a');
    expect(beforeCounts.installations).toBe(2);
    expect(beforeCounts.workorders).toBe(1);
    expect(beforeCounts.contracts).toBe(1);

    const res = memoryDriver.removeProperty('prop-a', 'move', 'prop-b', 'Admin');
    expect(res.moved).toBeGreaterThanOrEqual(4);
    expect(memoryDriver.getProperties().some((p) => p.id === 'prop-a')).toBe(false);
    expect(memoryDriver.getInstallations('prop-b')).toHaveLength(2);
    expect(memoryDriver.getWorkOrders('prop-b')).toHaveLength(1);
  });

  it('stöder kaskadborttagning av fastighet och allt kopplat utan föräldralösa poster', () => {
    memoryDriver.createWorkOrder({ propertyId: 'prop-a', title: 'Ärende att radera' });
    const res = memoryDriver.removeProperty('prop-a', 'delete', undefined, 'Admin');
    expect(res.deleted).toBeGreaterThanOrEqual(3);
    expect(memoryDriver.getInstallations('prop-a')).toHaveLength(0);
    expect(memoryDriver.getWorkOrders('prop-a')).toHaveLength(0);
    expect(memoryDriver.getOccupancies('prop-a')).toHaveLength(0);
  });

  it('stöder spårningsportal och kundsvar i demoläge', () => {
    const wo = memoryDriver.createWorkOrder(
      { propertyId: 'prop-a', title: 'Läckande kran', reporterName: 'Karin', reporterContact: 'karin@example.invalid', source: 'kundportal' },
      'Karin'
    );
    expect(wo.customerTrackToken).toBeTruthy();

    const tracked = memoryDriver.getCustomerTrackPortal(wo.customerTrackToken!);
    expect(tracked.caseNo).toBe(wo.caseNo);
    expect(tracked.propertyName).toBe('Ängsgården');

    const afterReply = memoryDriver.submitCustomerTrackReply(wo.customerTrackToken!, {
      authorName: 'Karin',
      message: 'Det droppar mer nu, rum 12.',
    });
    expect(afterReply.publicMessages.some((u) => u.text.includes('rum 12'))).toBe(true);
  });

  it('sparar egna sparade vyer i användarprofilen och växlar avskrivningsmetod', () => {
    const updated = memoryDriver.updateUserProfile('usr-sara', {
      woSavedViews: [
        {
          id: 'v1',
          name: 'Mina akuta',
          subTab: 'list',
          scope: 'prio1',
          assignee: 'Sara Samordnare',
          propertyId: 'all',
          search: '',
        },
      ],
    });
    expect(updated.woSavedViews).toHaveLength(1);
    expect(memoryDriver.setDepreciationMethod('diminish')).toBe('diminish');
    expect(memoryDriver.getDepreciationMethod()).toBe('diminish');
  });
});

describe('Serverlager (fastighetStorage – paritet för portal, auto-tilldelning, spårning, verksamheter)', () => {
  let snapshot: BackupBundle;

  beforeEach(() => {
    snapshot = fastighetStorage.exportBackup(false);
    fastighetStorage.restoreBackup(seedBundle(), ['all'], false);
  });

  afterEach(() => {
    fastighetStorage.restoreBackup(snapshot, ['all'], false);
  });

  it('visar ingen påhittad budget för ett nytt år och bevarar tidigare budget', () => {
    const existing = { year: 2026, driftBudgetSek: 1000000, investBudgetSek: 5000000 };
    expect(fastighetStorage.getBudget(2026)).toEqual(existing);
    expect(fastighetStorage.getBudget(2099)).toEqual({ year: 2099, driftBudgetSek: 0, investBudgetSek: 0 });
    expect(fastighetStorage.updateBudget(2099, { driftBudgetSek: 123 })).toEqual({ year: 2099, driftBudgetSek: 123, investBudgetSek: 0 });
    expect(fastighetStorage.getBudget(2026)).toEqual(existing);
  });

  it('tillämpar lokalens autoAssignTo även vid kundportalärende med initiala loggar', () => {
    const wo = fastighetStorage.createWorkOrder(
      {
        propertyId: 'prop-a',
        title: 'Trasigt kodlås via QR',
        source: 'kundportal',
        status: 'Ny',
        reporterName: 'Verksamhet',
        logs: [{ id: 'log-p-1', at: '2026-11-22T09:00:00Z', by: 'Verksamhet', text: 'Inskickad via QR Kundportal.' }],
      },
      'Verksamhet'
    );
    expect(wo.assignedTo).toBe('Sara Samordnare');
    expect(wo.autoAssigned).toBe(true);
    expect(wo.status).toBe('Tilldelad');
    expect(wo.kstl).toBe('4001');
    expect(wo.logs.some((l) => l.by === 'Automatisk tilldelning')).toBe(true);
    expect(wo.logs.some((l) => l.text.includes('QR Kundportal'))).toBe(true);
  });

  it('hanterar kundspårning och kundsvar i fastighetStorage', () => {
    const wo = fastighetStorage.createWorkOrder(
      { propertyId: 'prop-a', title: 'Ventilation låter', reporterName: 'Pelle', reporterContact: 'pelle@example.invalid' },
      'Pelle'
    );
    const tracked = fastighetStorage.getCustomerTrackByToken(wo.customerTrackToken!);
    expect(tracked?.title).toBe('Ventilation låter');

    const replied = fastighetStorage.submitCustomerTrackReply(wo.customerTrackToken!, {
      authorName: 'Pelle',
      message: 'Det låter högst på plan 2.',
    });
    expect(replied?.publicMessages.some((u) => u.text.includes('plan 2'))).toBe(true);
  });

  it('tillåter delat kostnadsställe mellan verksamheter men stoppar dubblett av objektnummer mellan lokaler', () => {
    const shared = fastighetStorage.createOccupancy({
      propertyId: 'prop-b',
      name: 'Delad kstl',
      facilityType: 'LSS-boende',
      kstl: '4001',
      endDate: null,
    });
    expect(shared.kstl).toBe('4001');

    expect(() =>
      storage.createProperty({
        name: 'Krocklokal',
        propertyCode: 'KR-1',
        address: 'Gata 99',
        municipality: 'Exempelstaden',
        totalAreaM2: 100,
        areaSqm: 100,
        facilityType: 'Kontor & Administration',
        objectNo: 'OBJ-001',
        contactPerson: 'Test',
        contactEmail: 't@example.invalid',
        contactPhone: '040-1',
      })
    ).toThrow(/OBJ-001/);
  });

  it('stöder register-CRUD, avskrivningsmetod och säker borttagning av fastighet i serverlagret', () => {
    const mnt = fastighetStorage.createRegisterItem('maintenances', { propertyId: 'prop-a', name: 'SBA Nov', type: 'SBA-rond' }, 'Sara');
    expect(fastighetStorage.getRegister('maintenances').some((m) => m.id === mnt.id)).toBe(true);
    expect(fastighetStorage.setDepreciationMethod('half_1')).toBe('half_1');

    const res = fastighetStorage.removeProperty('prop-a', 'move', 'prop-b', 'Admin');
    expect(res.moved).toBeGreaterThan(0);
    expect(storage.getPropertyById('prop-a')).toBeUndefined();
    expect(fastighetStorage.getRegister('maintenances').find((m) => m.id === mnt.id)?.propertyId).toBe('prop-b');
  });
});
