import { describe, expect, it } from 'vitest';
import type { Installation, Property } from '../src/types/index.ts';
import {
  assertKstlAvailable,
  assertObjectNoAvailable,
  attachKstlToProperty,
  findKstlOwner,
  migrateLokalModel,
  occupancyCostCenters,
  passageSystemsOf,
  propertyCostCenters,
  resolveOccupancyAndKstl,
} from '../src/utils/lokalModel.ts';
import { mkOccupancy as mkOcc, mkProperty as mkProp } from './helpers.ts';

const mkInst = (overrides: Partial<Installation> = {}): Installation => ({
  id: 'inst-1',
  propertyId: 'prop-1',
  system: 'Assa ARX',
  kind: 'Passagesystem',
  status: 'Aktiv',
  ...overrides,
});

describe('Lokalmodellen (objektnummer, kostnadsställen, verksamheter, passage)', () => {
  it('returnerar verksamhetens kostnadsställen med primärt först utan dubbletter', () => {
    const occ = mkOcc({
      kstl: '4101',
      costCenters: [
        { code: '4101', name: 'Huvudverksamhet' },
        { code: '4102', name: 'Dagverksamhet' },
        { code: '4102', name: 'Dubblett' },
      ],
    });
    expect(occupancyCostCenters(occ)).toEqual([
      { code: '4101', name: 'Huvudverksamhet' },
      { code: '4102', name: 'Dagverksamhet' },
    ]);
  });

  it('samlar alla aktiva kostnadsställen i en lokal genom dess verksamheter och filtrerar bort avslutade', () => {
    const occs = [
      mkOcc({ id: 'occ-1', kstl: '4101', costCenters: [{ code: '4101', name: 'Avd A' }, { code: '4102', name: 'Avd B' }] }),
      mkOcc({ id: 'occ-2', name: 'Avslutad', kstl: '4199', endDate: '2025-12-31' }),
      mkOcc({ id: 'occ-3', propertyId: 'prop-2', name: 'Annan lokal', kstl: '4200' }),
    ];
    const result = propertyCostCenters(occs, 'prop-1');
    expect(result.map((r) => r.code)).toEqual(['4101', '4102']);
    expect(result.every((r) => r.occupancyId === 'occ-1')).toBe(true);
  });

  it('hittar vilken verksamhet som äger ett kostnadsställe skiftlägesokänsligt', () => {
    const occs = [mkOcc({ id: 'occ-1', kstl: 'K-4101' })];
    expect(findKstlOwner(occs, 'k-4101')?.id).toBe('occ-1');
    expect(findKstlOwner(occs, 'k-4101', 'occ-1')).toBeUndefined();
    expect(findKstlOwner(occs, '9999')).toBeUndefined();
  });

  it('tillåter delat kostnadsställe mellan två FASTIGHETSSYSTEM-verksamheter', () => {
    const occs = [mkOcc({ id: 'occ-1', name: 'Hemtjänst Nord', kstl: '5501' })];
    expect(() =>
      assertKstlAvailable(occs, { name: 'Hemtjänst Syd', kstl: '5501' })
    ).not.toThrow();
  });

  it('tillåter flera kostnadsställen på samma verksamhet och uppdatering av egen verksamhet', () => {
    const occs = [mkOcc({ id: 'occ-1', kstl: '5501', costCenters: [{ code: '5501', name: 'A' }, { code: '5502', name: 'B' }] })];
    expect(() =>
      assertKstlAvailable(occs, { name: 'Uppdaterad', kstl: '5501', costCenters: [{ code: '5501', name: 'A' }, { code: '5503', name: 'C' }] }, 'occ-1')
    ).not.toThrow();
  });

  it('kräver unikt objektnummer per lokal men ignorerar tomt eller egen lokal', () => {
    const props = [mkProp({ id: 'p1', objectNo: 'OBJ-100', name: 'Solrosen' })];
    expect(() => assertObjectNoAvailable(props, 'obj-100')).toThrow(/OBJ-100|obj-100/i);
    expect(() => assertObjectNoAvailable(props, 'OBJ-100', 'p1')).not.toThrow();
    expect(() => assertObjectNoAvailable(props, '')).not.toThrow();
    expect(() => assertObjectNoAvailable(props, 'OBJ-200')).not.toThrow();
  });

  it('väljer verksamhet automatiskt om lokalen har exakt en aktiv verksamhet', () => {
    const occs = [mkOcc({ id: 'occ-only', propertyId: 'p1', kstl: '3001' })];
    expect(resolveOccupancyAndKstl(occs, 'p1')).toEqual({ occupancyId: 'occ-only', kstl: '3001' });
  });

  it('lämnar verksamhet tom (Vet ej) när lokalen har flera aktiva verksamheter och inget valts', () => {
    const occs = [
      mkOcc({ id: 'occ-1', propertyId: 'p1', kstl: '3001' }),
      mkOcc({ id: 'occ-2', propertyId: 'p1', name: 'Avd B', kstl: '3002' }),
    ];
    expect(resolveOccupancyAndKstl(occs, 'p1')).toEqual({ kstl: '' });
  });

  it('kopplar ärende via vald verksamhet och använder primärt kstl om angivet inte hör till verksamheten', () => {
    const occs = [
      mkOcc({ id: 'occ-1', propertyId: 'p1', kstl: '3001', costCenters: [{ code: '3001', name: 'A' }, { code: '3005', name: 'B' }] }),
      mkOcc({ id: 'occ-2', propertyId: 'p1', name: 'Annan', kstl: '3002' }),
    ];
    expect(resolveOccupancyAndKstl(occs, 'p1', 'occ-1', '3005')).toEqual({ occupancyId: 'occ-1', kstl: '3005' });
    expect(resolveOccupancyAndKstl(occs, 'p1', 'occ-1', '9999')).toEqual({ occupancyId: 'occ-1', kstl: '3001' });
    expect(resolveOccupancyAndKstl(occs, 'p1', undefined, '3002')).toEqual({ occupancyId: 'occ-2', kstl: '3002' });
  });

  it('härleder passagesystem enbart ur aktiva/planerade passage-, porttelefon- och kodlåsinventarier', () => {
    const list: Installation[] = [
      mkInst({ id: 'i1', system: 'Assa ARX', kind: 'Passagesystem', status: 'Aktiv' }),
      mkInst({ id: 'i2', system: 'Aptus Porttelefon', kind: 'Porttelefon', status: 'Planerad' }),
      mkInst({ id: 'i3', system: 'Kodlås K2', kind: 'Kodlås', status: 'Pågående installation' }),
      mkInst({ id: 'i4', system: 'Gammalt ARX', kind: 'Passagesystem', status: 'Avvecklad' }),
      mkInst({ id: 'i5', system: 'Brandlarm', kind: 'Brandskydd', status: 'Aktiv' }),
      mkInst({ id: 'i6', propertyId: 'prop-2', system: 'Annan lokal', kind: 'Passagesystem', status: 'Aktiv' }),
    ];
    expect(passageSystemsOf(list, 'prop-1')).toEqual(['Assa ARX', 'Aptus Porttelefon', 'Kodlås K2']);
  });

  it('migrerar kostnadsställen på lokalen till verksamheter, tar bort accessSystem och är idempotent', () => {
    const legacyProp = {
      ...mkProp({ id: 'p-leg', name: 'Tallbacken' }),
      kstl: '7100',
      costCenters: [
        { code: '7100', name: 'Tallbacken Äldreboende' },
        { code: '7101', name: 'Tallbacken Dagverksamhet' },
      ],
      accessSystem: 'Assa ARX',
    } as Property;

    const first = migrateLokalModel([legacyProp], []);
    expect(first.createdOccupancies).toBe(2);
    expect(first.skipped).toHaveLength(0);
    expect('kstl' in first.properties[0]).toBe(false);
    expect('costCenters' in first.properties[0]).toBe(false);
    expect('accessSystem' in first.properties[0]).toBe(false);
    expect(first.occupancies.map((o) => o.kstl)).toEqual(['7100', '7101']);

    const second = migrateLokalModel(first.properties, first.occupancies);
    expect(second.createdOccupancies).toBe(0);
    expect(second.occupancies).toHaveLength(2);
  });

  it('hoppar över krockande kostnadsställen vid migrering och rapporterar dem', () => {
    const existingOcc = mkOcc({ id: 'occ-exist', propertyId: 'p-other', name: 'Befintlig', kstl: '8800' });
    const legacyProp = { ...mkProp({ id: 'p-new', name: 'Ny lokal' }), kstl: '8800' } as Property;
    const res = migrateLokalModel([legacyProp], [existingOcc]);
    expect(res.createdOccupancies).toBe(0);
    expect(res.skipped).toEqual([{ propertyId: 'p-new', code: '8800', owner: 'Befintlig' }]);
  });

  it('attachKstlToProperty lägger till kstl på ensam verksamhet eller skapar ny vid import', () => {
    const p = mkProp({ id: 'p1', name: 'Eken' });
    const r0 = attachKstlToProperty([], p, '6001', 'occ-imp-1');
    expect(r0.created).toBe(true);
    expect(r0.occupancies).toHaveLength(1);
    expect(r0.occupancies[0].kstl).toBe('6001');

    // Lägg till ett andra kstl på samma ensamma verksamhet
    const r1 = attachKstlToProperty(r0.occupancies, p, '6002', 'occ-imp-2');
    expect(r1.created).toBe(false);
    expect(occupancyCostCenters(r1.occupancies[0]).map((c) => c.code)).toEqual(['6001', '6002']);

    // Kstl från annan lokal ger varning
    const otherP = mkProp({ id: 'p2', name: 'Björken' });
    const rConflict = attachKstlToProperty(r1.occupancies, otherP, '6001', 'occ-imp-3');
    expect(rConflict.warning).toMatch(/6001/);
  });
});
