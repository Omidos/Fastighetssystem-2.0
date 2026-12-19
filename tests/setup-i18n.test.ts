import { describe, expect, it } from 'vitest';
import {
  applyFirstRunSetup,
  coordinatorPasswordlessEnabled,
  isModuleVisibleForRole,
  permissionModuleAllowedForRole,
  validateFirstRunSetup,
  visibleModulesForRole,
  COORDINATOR_START_PRESET,
} from '../src/utils/setupConfig.ts';
import {
  detectBrowserLanguage,
  detectLanguage,
  loadStoredLanguage,
  resolveLanguage,
  storeLanguage,
  translate,
} from '../src/i18n/index.ts';
import { canAccessView } from '../src/components/Navbar.tsx';
import type { AppUser, ModuleConfig } from '../src/types/index.ts';

const base: ModuleConfig = { modules: {}, labels: {} };

describe('första-gången-inställningar', () => {
  it('exempelstart: lokalsamordnare ser bara översikt + fastigheter/verksamheter', () => {
    const config = applyFirstRunSetup(base, {
      orgName: 'Exempelförvaltningen',
      orgCity: 'Exempelstad',
      coordinatorPasswordless: true,
      coordinatorVisibleModules: [...COORDINATOR_START_PRESET],
    });
    expect(config.orgName).toBe('Exempelförvaltningen');
    expect(config.orgCity).toBe('Exempelstad');
    expect(coordinatorPasswordlessEnabled(config)).toBe(true);
    expect(isModuleVisibleForRole('properties', config, 'coordinator')).toBe(true);
    expect(isModuleVisibleForRole('projects', config, 'coordinator')).toBe(false);
    expect(isModuleVisibleForRole('economy', config, 'coordinator')).toBe(false);
    // Admin ser alltid alla moduler.
    expect(visibleModulesForRole(config, 'admin').length).toBeGreaterThan(
      visibleModulesForRole(config, 'coordinator').length
    );
    expect(isModuleVisibleForRole('projects', config, 'admin')).toBe(true);
  });

  it('avstängda moduler döljs för alla utom admin, data kvar', () => {
    const config = applyFirstRunSetup(base, {
      coordinatorVisibleModules: ['dashboard', 'properties', 'projects'],
      disabledModules: ['projects', 'economy'],
    });
    expect(config.modules.projects).toBe(false);
    expect(isModuleVisibleForRole('projects', config, 'coordinator')).toBe(false);
    expect(isModuleVisibleForRole('projects', config, 'admin')).toBe(true);
    expect(permissionModuleAllowedForRole('projects', config, 'coordinator')).toBe(false);
    expect(permissionModuleAllowedForRole('projects', config, 'admin')).toBe(true);
    expect(permissionModuleAllowedForRole('properties', config, 'coordinator')).toBe(true);
    expect(permissionModuleAllowedForRole('economy', config, 'coordinator')).toBe(false);
  });

  it('admin öppnar moduler efter hand; äldre installation utan setup oförändrad', () => {
    expect(isModuleVisibleForRole('projects', base, 'coordinator')).toBe(true);
    const config = applyFirstRunSetup(base, { coordinatorVisibleModules: ['dashboard', 'properties'] });
    const opened: ModuleConfig = {
      ...config,
      modules: { ...config.modules, projects: true },
      setup: {
        ...config.setup,
        coordinatorVisibleModules: ['dashboard', 'properties', 'projects'],
      },
    };
    expect(isModuleVisibleForRole('projects', opened, 'coordinator')).toBe(true);
    const coordinator = { id: 'c1', role: 'coordinator', active: true } as AppUser;
    const admin = { id: 'a1', role: 'admin', active: true } as AppUser;
    expect(canAccessView(coordinator, 'projects', config)).toBe(false);
    expect(canAccessView(coordinator, 'properties', config)).toBe(true);
    // Admin ser modulen i registret/inställningarna och kan öppna den;
    // i menyn syns den när den är aktiverad igen.
    expect(isModuleVisibleForRole('projects', config, 'admin')).toBe(true);
    expect(canAccessView(admin, 'projects', opened)).toBe(true);
  });

  it('validerar setup och lösenordsval som standard av', () => {
    expect(validateFirstRunSetup({ contactEmail: 'inte-epost' })).toContain('e-posten');
    expect(validateFirstRunSetup({ coordinatorVisibleModules: [] })).toContain('minst en modul');
    expect(validateFirstRunSetup({ orgName: 'X' })).toBeNull();
    const config = applyFirstRunSetup(base, {});
    expect(coordinatorPasswordlessEnabled(config)).toBe(false);
    expect(config.setup?.language).toBe('sv');
  });
});

describe('i18n sv/en', () => {
  it('autodetekterar: Sverige svenska, alla andra engelska', () => {
    expect(detectLanguage('sv-SE')).toBe('sv');
    expect(detectLanguage('sv')).toBe('sv');
    expect(detectLanguage('en-US')).toBe('en');
    expect(detectLanguage('de-DE')).toBe('en');
    expect(detectLanguage('')).toBe('sv');
    expect(detectBrowserLanguage({ languages: ['sv-SE', 'en'] })).toBe('sv');
    expect(detectBrowserLanguage({ languages: ['de-DE'] })).toBe('en');
    expect(detectBrowserLanguage({})).toBe('sv');
  });

  it('manuellt val sparas och vinner över autodetektering', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    storeLanguage('en', storage);
    expect(loadStoredLanguage(storage)).toBe('en');
    expect(resolveLanguage({ stored: 'en', browserLocale: 'sv-SE' })).toBe('en');
    expect(resolveLanguage({ stored: null, orgDefault: 'en', browserLocale: 'sv-SE' })).toBe('en');
    expect(resolveLanguage({ stored: null, browserLocale: 'de-DE' })).toBe('en');
    storeLanguage('xx', storage);
    expect(loadStoredLanguage(storage)).toBe('en');
  });

  it('översätter med fallback och parametrar', () => {
    expect(translate('sv', 'nav.dashboard')).toBe('Översikt');
    expect(translate('en', 'nav.dashboard')).toBe('Overview');
    expect(translate('de', 'nav.dashboard')).toBe('Overview');
    expect(translate('en', 'project.waitingFor', { phase: 'Bygg/ombyggnad' })).toContain('Waiting for');
    expect(translate('sv', 'demo.read')).toBe('1 · LÄS');
    expect(translate('en', 'demo.read')).toBe('1 · READ');
  });
});
