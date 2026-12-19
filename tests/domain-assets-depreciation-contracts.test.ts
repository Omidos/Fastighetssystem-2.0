import { describe, expect, it } from 'vitest';
import type {
  EquipmentItem,
  Installation,
  Property,
} from '../src/types/index.ts';
import {
  daysUntil,
  ensureAssetTags,
  equipmentToInstallation,
  isArchivedStatus,
  migrateLegacyInventory,
  nextAssetTag,
  statusTypeOf,
  warrantyEndOf,
} from '../src/utils/assetRegister.ts';
import { resolveAutoAssignee } from '../src/utils/autoAssign.ts';
import { mkProperty } from './helpers.ts';

describe('Inventarieregister (assetRegister)', () => {
  it('mappar status till statustyp och känner igen arkiverade poster', () => {
    expect(statusTypeOf('Aktiv')).toBe('Driftsatt');
    expect(statusTypeOf('Planerad')).toBe('Väntande');
    expect(statusTypeOf('Pågående installation')).toBe('Väntande');
    expect(statusTypeOf('Ur drift')).toBe('Ur drift');
    expect(statusTypeOf('Utbytt')).toBe('Arkiverad');
    expect(statusTypeOf('Avvecklad')).toBe('Arkiverad');
    expect(isArchivedStatus('Aktiv')).toBe(false);
    expect(isArchivedStatus('Utbytt')).toBe(true);
    expect(isArchivedStatus('Avvecklad')).toBe(true);
  });

  it('beräknar garantislut från uttryckligt datum eller inköpsdatum + månader (inkl. månadsslut)', () => {
    expect(warrantyEndOf({ warrantyEnd: '2028-06-01', purchaseDate: '2025-01-01', warrantyMonths: 12 })).toBe('2028-06-01');
    expect(warrantyEndOf({ purchaseDate: '2025-01-31', warrantyMonths: 1 })).toBe('2025-02-28');
    expect(warrantyEndOf({ purchaseDate: '2024-01-31', warrantyMonths: 1 })).toBe('2024-02-29');
    expect(warrantyEndOf({})).toBe('');
  });

  it('räknar ut nästa inventarienummer i serien INV-00001… och ändrar inte befintliga', () => {
    expect(nextAssetTag([])).toBe('INV-00001');
    expect(nextAssetTag([{ assetTag: 'INV-00007' }, { assetTag: 'INV-00002' }])).toBe('INV-00008');

    const list: Installation[] = [
      { id: 'newest', propertyId: 'p1', system: 'Nyast', kind: 'IT & Datorer', status: 'Aktiv' },
      { id: 'mid', propertyId: 'p1', system: 'Mitten', kind: 'Larm', status: 'Aktiv', assetTag: 'INV-00005' },
      { id: 'oldest', propertyId: 'p1', system: 'Äldst', kind: 'Passagesystem', status: 'Aktiv' },
    ];
    const tagged = ensureAssetTags(list);
    expect(tagged.find((i) => i.id === 'mid')?.assetTag).toBe('INV-00005');
    expect(tagged.find((i) => i.id === 'oldest')?.assetTag).toBe('INV-00006');
    expect(tagged.find((i) => i.id === 'newest')?.assetTag).toBe('INV-00007');
  });

  it('migrerar utrustningslistan till inventarier utan dataförlust och är idempotent', () => {
    const eq: EquipmentItem = {
      id: 'eq-1',
      propertyId: 'p1',
      name: 'Kortläsare Entré',
      type: 'Kortläsare',
      brand: 'Assa',
      serial: 'SN-123',
      aNumber: 'A-99',
      location: 'Entré plan 1',
      installed: '2024-05-01',
      status: 'I drift',
      note: 'Huvudentré',
      history: [],
    };
    const converted = equipmentToInstallation(eq);
    expect(converted.kind).toBe('Passagesystem');
    expect(converted.status).toBe('Aktiv');
    expect(converted.customFields?.['A-nummer']).toBe('A-99');
    expect(converted.legacyEquipmentId).toBe('eq-1');

    const first = migrateLegacyInventory([], [eq]);
    expect(first.moved).toBe(1);
    expect(first.equipment).toHaveLength(0);
    expect(first.installations[0].assetTag).toBe('INV-00001');

    const second = migrateLegacyInventory(first.installations, [eq]);
    expect(second.moved).toBe(0);
    expect(second.installations).toHaveLength(1);
  });

  it('daysUntil räknar positiva, noll och negativa dagar korrekt', () => {
    expect(daysUntil('2026-11-30', '2026-11-20')).toBe(10);
    expect(daysUntil('2026-11-20', '2026-11-20')).toBe(0);
    expect(daysUntil('2026-11-10', '2026-11-20')).toBe(-10);
    expect(daysUntil('', '2026-11-20')).toBeNull();
  });
});

describe('Automatisk tilldelning', () => {
  const prop: Property = mkProperty({
    id: 'p1',
    name: 'Björkgården',
    address: 'Björkvägen 5',
    areaSqm: 400,
    totalAreaM2: 400,
    landlord: 'Kommunfastigheter',
    autoAssignTo: 'Sara Samordnare',
  });

  it('resolveAutoAssignee tilldelar aktiv ansvarig på lokalen men skriver aldrig över manuellt val', () => {
    const users = [
      { name: 'Sara Samordnare', active: true },
      { name: 'Inaktiv Person', active: false },
    ];
    expect(resolveAutoAssignee(undefined, prop, users)).toBe('Sara Samordnare');
    expect(resolveAutoAssignee('', prop, users)).toBe('Sara Samordnare');
    expect(resolveAutoAssignee('Manuell Handläggare', prop, users)).toBeNull();
    expect(resolveAutoAssignee(undefined, { autoAssignTo: 'Inaktiv Person' }, users)).toBeNull();
    expect(resolveAutoAssignee(undefined, { autoAssignTo: 'Finns Ej' }, users)).toBeNull();
  });
});
