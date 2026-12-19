import { describe, expect, it } from 'vitest';
import { adminFieldLimit, validateAdminCell } from './adminTableFields.ts';
import { findJsonTables } from '../../JsonTableWorkspace.tsx';

describe('JSON data grid', () => {
  it('finds Fastighetssystem tables in backup envelopes without editing the envelope', () => {
    const source = { version: 4, data: { users: [{ id: 'user1' }], properties: [{ id: 'p' }], projects: [], moduleConfig: { guides: [] } } };
    expect(findJsonTables(source).map(t => [t.path.join('.'), t.rowCount])).toEqual([
      ['data.properties', 1], ['data.projects', 0], ['data.moduleConfig.guides', 0], ['data.users', 1],
    ]);
    expect(findJsonTables([{ key: 1 }])).toEqual([{ path: [], label: 'Poster', rowCount: 1 }]);
  });
  it('permits ordinary values but not credentials, roles or structural keys', () => {
    expect(validateAdminCell('users', 'name', ' Testanvändare ')).toBe('Testanvändare');
    for (const field of ['role', 'passwordHash', 'active', 'id', 'constructor', '__proto__']) {
      expect(adminFieldLimit('users', field)).toBeUndefined();
      expect(() => validateAdminCell('users', field, 'test')).toThrow();
    }
    expect(() => validateAdminCell('constructor', 'name', 'Test')).toThrow();
    expect(() => validateAdminCell('users', 'email', 'felaktig-adress')).toThrow();
  });
});
