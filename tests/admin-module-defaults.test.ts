import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fastighetStorage } from '../server/fastighetStorage.ts';
import { commitBundleDb, createBundleDb, loadBundleDb } from '../server/sqlite/bundleStore.ts';
import { canAccessView } from '../src/components/Navbar.tsx';
import { OPTIONAL_MODULE_LIST } from '../src/utils/fastighetDomain.ts';
import { isOptionalModuleEnabled } from '../src/utils/moduleDefaults.ts';
import type { ModuleConfig } from '../src/types/index.ts';
import { mkUser } from './helpers.ts';

const defaults: ModuleConfig = { modules: {}, labels: {} };

describe('Administratörens standardmoduler', () => {
  it('aktiverar samtliga valfria moduler utan att ändra behörigheter för andra roller', () => {
    for (const { key } of OPTIONAL_MODULE_LIST) {
      expect(isOptionalModuleEnabled(key, defaults, 'admin'), key).toBe(true);
    }
    const admin = mkUser('admin');
    const coordinator = mkUser('coordinator');
    const janitor = mkUser('janitor');
    expect(canAccessView(admin, 'passageInventory', defaults)).toBe(true);
    expect(canAccessView(coordinator, 'passageInventory', defaults)).toBe(false);
    expect(canAccessView(janitor, 'projects', defaults)).toBe(false);
    for (const key of ['passage', 'fireSafety', 'inspection'] as const) {
      expect(isOptionalModuleEnabled(key, defaults, 'coordinator')).toBe(false);
      expect(isOptionalModuleEnabled(key, { ...defaults, modules: { [key]: true } }, 'coordinator')).toBe(true);
    }
    expect(canAccessView(admin, 'passageInventory', { ...defaults, modules: { passage: false } })).toBe(false);
  });

  it('bevarar sparade avstängningar och återläser tomma standardflaggor från SQLite', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fastighet-module-defaults-'));
    const file = join(dir, 'fastighet.db');
    const before = fastighetStorage.exportBackup();
    try {
      const fixture = { ...before, data: { ...before.data, moduleConfig: {
        ...defaults, orgName: 'Fiktiv organisation', modules: { passage: false, projects: false },
      } } };
      createBundleDb(file, fixture, false);
      const initial = loadBundleDb(file);
      fastighetStorage.restoreBackup(initial.bundle, ['moduleConfig']);
      expect(fastighetStorage.getModuleConfig().modules).toEqual({ passage: false, projects: false });
      expect(isOptionalModuleEnabled('passage', fastighetStorage.getModuleConfig(), 'admin')).toBe(false);

      fastighetStorage.updateModuleConfig({ modules: {} });
      commitBundleDb(file, fastighetStorage.exportBackup(), initial.generation);
      // Emulate stale in-memory configuration before reloading the saved database.
      fastighetStorage.updateModuleConfig({ modules: { passage: false, projects: false } });
      fastighetStorage.restoreBackup(loadBundleDb(file).bundle, ['all']);
      expect(fastighetStorage.getModuleConfig().modules).toEqual({});
      expect(fastighetStorage.getModuleConfig().orgName).toBe('Fiktiv organisation');
      expect(isOptionalModuleEnabled('passage', fastighetStorage.getModuleConfig(), 'admin')).toBe(true);
    } finally {
      fastighetStorage.restoreBackup(before, ['all']);
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
