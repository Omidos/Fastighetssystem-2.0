import { afterEach, describe, expect, it } from 'vitest';
import { api, clearMemoryApiSession, startVaultApiSession } from '../src/services/api.ts';
import { memoryDriver } from '../src/services/memoryDriver.ts';
import { buildInitialBundle } from '../src/utils/fastighetDomain.ts';
import { canPurge, dropsStoredRecords } from '../src/utils/permissions.ts';
import { mkOccupancy, mkProperty, mkUser } from './helpers.ts';

function session(role: 'admin' | 'coordinator' = 'coordinator', active = true) {
  const bundle = buildInitialBundle({ includeBaseData: false });
  const user = mkUser(role, { active, perms: { properties: 'edit', users: 'edit' } });
  bundle.data.users = [user];
  bundle.data.properties = [mkProperty()];
  bundle.data.occupancies = [mkOccupancy()];
  startVaultApiSession(bundle, user.id);
}

afterEach(clearMemoryApiSession);

describe('only active admin can purge records', () => {
  it('does not infer purge access from an elevated editor or a missing user', () => {
    expect(canPurge(undefined)).toBe(false);
    expect(canPurge(mkUser('coordinator', { perms: { users: 'edit' } }))).toBe(false);
    expect(canPurge(mkUser('admin', { active: false }))).toBe(false);
    expect(canPurge(mkUser('admin'))).toBe(true);
  });

  it('lets an editor archive and restore an occupancy without removing it', async () => {
    session();
    const archived = await api.updateOccupancy('occ-1', { archived: true });
    expect(archived.archived).toBe(true);
    await expect(api.deleteOccupancy('occ-1')).rejects.toThrow(/Endast administratör/);
    await expect(api.removeProperty('prop-1', 'delete')).rejects.toThrow(/Endast administratör/);
    const restored = await api.updateOccupancy('occ-1', { archived: false });
    expect(restored.archived).toBe(false);
    expect(memoryDriver.getOccupancies().some((o) => o.id === 'occ-1')).toBe(true);
  });

  it('allows active admin to remove a fictional occupancy and blocks inactive admin', async () => {
    session('admin', false);
    await expect(api.deleteOccupancy('occ-1')).rejects.toThrow(/Endast administratör/);
    session('admin');
    await api.deleteOccupancy('occ-1');
    expect(memoryDriver.getOccupancies().some((o) => o.id === 'occ-1')).toBe(false);
  });

  it('detects records removed by full-list saves, not ordinary edits', () => {
    const current = [{ id: 'one' }, { id: 'two' }];
    expect(dropsStoredRecords(current, [{ id: 'two' }])).toBe(true);
    expect(dropsStoredRecords(current, [{ id: 'two' }, { id: 'one' }])).toBe(false);
  });
});
