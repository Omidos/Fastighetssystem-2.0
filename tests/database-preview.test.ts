import { describe, expect, it } from 'vitest';
import { readDatabasePreview } from '../src/utils/databasePreview.ts';

describe('Frånkopplad testvisning', () => {
  it('visar bara valda lokalfält, inte konton eller övriga register', () => {
    const result = readDatabasePreview(JSON.stringify({data: {properties: [
      {objectNo: 9001, name: 'Exempellokal', address: 'Exempelgatan 1', secret: 'INGÅR EJ'},
      {name: 'Arkiv', archived: true},
    ], users: [{passwordHash: 'INGÅR EJ'}]}}));
    expect(result).toEqual({count: 1, rows: [{objectNo: '9001', name: 'Exempellokal', address: 'Exempelgatan 1'}]});
  });
  it('accepterar tom FASTIGHETSSYSTEM-data och avvisar andra filer', () => {
    expect(readDatabasePreview('\uFEFF{"data":{"properties":[]}}')).toEqual({count: 0, rows: []});
    expect(() => readDatabasePreview('{"data":{"properties":{}}}')).toThrow();
    expect(() => readDatabasePreview('inte json')).toThrow();
  });
  it('begränsar antalet synliga poster utan att tappa antalet', () => {
    expect(readDatabasePreview(JSON.stringify({data: {properties: Array.from({length: 35}, () => ({name: 'Test'}))}}))).toMatchObject({count: 35, rows: expect.any(Array)});
    expect(readDatabasePreview(JSON.stringify({data: {properties: Array.from({length: 35}, () => ({name: 'Test'}))}})).rows).toHaveLength(30);
  });
});
