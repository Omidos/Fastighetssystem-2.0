import { describe, expect, it } from 'vitest';
import {
  bundleFromOwnDbTables,
  guessCollection,
  tablesFromJson,
  tablesToBundle,
  type RamTable,
} from './ramImport.ts';
import type { BackupBundle } from '../types/index.ts';

const base = {
  version: 1, exportedAt: '', app: 'demo', counts: {},
  data: { properties: [{ id: 'demo-1', name: 'Demo' }], users: [{ id: 'usr-admin' }] },
} as unknown as BackupBundle;

describe('ramImport', () => {
  it('gissar samling från svenska tabellnamn', () => {
    expect(guessCollection('Fastigheter')).toBe('properties');
    expect(guessCollection('ärenden')).toBe('workorders');
    expect(guessCollection('Komponenter')).toBe('components');
    expect(guessCollection('okand_tabell')).toBe('ignore');
  });

  it('mappar generiska tabeller och kopplar ärenden till fastighet på namn', () => {
    const tables: RamTable[] = [
      { name: 'Fastigheter', columns: ['Namn', 'Adress', 'Kommun'],
        rows: [{ Namn: 'Eken', Adress: 'Ekvägen 1', Kommun: 'Exempelstad' }] },
      { name: 'Ärenden', columns: ['Titel', 'Fastighet', 'Prioritet'],
        rows: [{ Titel: 'Dörr trasig', Fastighet: 'Eken', Prioritet: 1 }] },
      { name: 'Komponenter', columns: ['Namn', 'Fastighet', 'Installationsår', 'Livslängd'],
        rows: [{ Namn: 'Hiss', Fastighet: 'Eken', 'Installationsår': 2010, 'Livslängd': 25 }] },
    ];
    const { bundle, counts } = tablesToBundle(tables, {
      Fastigheter: 'properties', 'Ärenden': 'workorders', Komponenter: 'components',
    }, base);
    expect(counts).toEqual({ properties: 1, workorders: 1, components: 1 });
    const prop = bundle.data.properties?.[0];
    expect(prop?.name).toBe('Eken');
    expect(bundle.data.workorders?.[0]?.propertyId).toBe(prop?.id);
    expect(bundle.data.workorders?.[0]?.priority).toBe(1);
    expect(bundle.data.registers?.components?.[0]?.installationYear).toBe(2010);
    // Demo-användare behålls, importen ersätter bara valda samlingar.
    expect(bundle.data.users?.[0]?.id).toBe('usr-admin');
  });

  it('rekonstruerar Fastighetssystems egen SQLite-databas', () => {
    const tables: RamTable[] = [
      { name: 'fastighet_meta', columns: ['export_json', 'misc_json', 'arrays_json'],
        rows: [{
          export_json: JSON.stringify({ version: 1, exportedAt: 'x', app: 'fastighet', counts: {} }),
          misc_json: JSON.stringify({ moduleConfig: { a: 1 } }),
          arrays_json: JSON.stringify({ keys: ['properties'], nestedArrays: [] }),
        }] },
      { name: 'properties', columns: ['record_id', 'position', 'raw_json'],
        rows: [{ record_id: 'p1', position: 0, raw_json: JSON.stringify({ id: 'p1', name: 'Eken' }) }] },
    ];
    const bundle = bundleFromOwnDbTables(tables);
    expect(bundle?.data.properties?.[0]?.name).toBe('Eken');
    expect(bundleFromOwnDbTables([{ name: 'annat', columns: [], rows: [] }])).toBeNull();
  });

  it('läser JSON-export och tabell-JSON', () => {
    expect(tablesFromJson({ data: { properties: [] } }).bundle).not.toBeNull();
    const { tables } = tablesFromJson({ Fastigheter: [{ Namn: 'Eken' }] });
    expect(tables[0]?.name).toBe('Fastigheter');
  });
});
