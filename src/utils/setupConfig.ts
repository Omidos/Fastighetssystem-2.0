import type {
  ModuleConfig,
  ModuleKey,
  OptionalModuleKey,
  PermissionModuleKey,
  RoleKey,
  SetupConfig,
} from '../types/index.ts';
import { isOptionalModuleEnabled } from './moduleDefaults.ts';

/**
 * Första-gången-inställningar och modulregister.
 * Admin ser alltid alla moduler. Lokalsamordnare ser bara de moduler
 * admin öppnat. Avstängda moduler döljs för alla utom admin, data kvar.
 */

export interface ModuleRegistryEntry {
  key: ModuleKey;
  label: string;
  description: string;
  core?: boolean;
  permModule: PermissionModuleKey;
}

export const MODULE_REGISTRY: ModuleRegistryEntry[] = [
  { key: 'dashboard', label: 'Översikt', description: 'Startsida med nyheter, insikter och snabbvy', core: true, permModule: 'dashboard' },
  { key: 'properties', label: 'Fastigheter & verksamheter', description: 'Sök fastigheter och verksamheter, ändra, arkivera och lägg till', core: true, permModule: 'properties' },
  { key: 'workorders', label: 'Ärenden & felanmälan', description: 'Felanmälan, triage, checklistor och leverantörsbeställning', permModule: 'workorders' },
  { key: 'guidedFault', label: 'Guidad felanmälan', description: 'Stegvis felanmälan med första-linjen-checklistor', permModule: 'workorders' },
  { key: 'components', label: 'Komponenter & underhållsplan', description: 'Komponentregister, felrisk och 10-årig underhållsprognos', permModule: 'properties' },
  { key: 'projects', label: 'Projekt', description: 'Projektchecklistor, flytt/start med beroenden och ändringslogg', permModule: 'projects' },
  { key: 'map', label: 'Fastighetskarta', description: 'Karta med filter och tryckbara områden', permModule: 'map' },
  { key: 'passage', label: 'Passage & larm (inventering)', description: 'Passagesystem, dörrar, centraler, larm och nycklar', permModule: 'passage' },
  { key: 'inspection', label: 'Kontroller & besiktning', description: 'OVK, hissbesiktning och protokoll', permModule: 'properties' },
  { key: 'fireSafety', label: 'Brandskydd (SBA)', description: 'Systematiskt brandskyddsarbete och ronder', permModule: 'properties' },
  { key: 'economy', label: 'Ekonomi', description: 'Beställningar, budget, leverantörer och utfall', permModule: 'economy' },
  { key: 'annual', label: 'Årshjul', description: 'Planerade kontroller per månad', permModule: 'annual' },
  { key: 'drawings', label: 'Ritningar', description: 'Ritningsöversikt med förhandsgranskning', permModule: 'properties' },
  { key: 'guides', label: 'Lathundar', description: 'Rutiner och mallar för yrkesgrupperna', permModule: 'dashboard' },
  { key: 'reuse', label: 'Återbruk', description: 'Återbruk av möbler och utrustning mellan lokaler', permModule: 'properties' },
  { key: 'compare', label: 'Jämför boenden', description: 'Jämför yta, lägenheter och verksamheter', permModule: 'properties' },
  { key: 'privacyScrub', label: 'Texttvätt (GDPR)', description: 'Anonymisering i RAM av personuppgifter', permModule: 'dashboard' },
  { key: 'lbp', label: 'Lokalbehovsplan', description: 'Nyckeltal och lokalbestånd över tid', permModule: 'properties' },
  { key: 'importExport', label: 'Import & export', description: 'Excel-import, backup och databasmigrering', permModule: 'importExport' },
  { key: 'm365', label: 'Microsoft 365', description: 'Teams-aviseringar och Outlook-synk', permModule: 'm365' },
  { key: 'jsonGraph', label: 'Verktyg', description: 'Adminverktyg och datagraf', permModule: 'users' },
  { key: 'presentation', label: 'Presentation', description: 'Visa systemet steg för steg med påhittade data', permModule: 'dashboard' },
  { key: 'settings', label: 'Inställningar', description: 'Moduler, användare, organisation och databas', core: true, permModule: 'users' },
];

export const ALL_MODULE_KEYS: ModuleKey[] = MODULE_REGISTRY.map((m) => m.key);

/** Exempelstart: lokalsamordnaren börjar med sökning på fastigheter/verksamheter. */
export const COORDINATOR_START_PRESET: ModuleKey[] = ['dashboard' as ModuleKey, 'properties' as ModuleKey];

export interface FirstRunSetupInput {
  orgName?: string;
  orgCity?: string;
  contactName?: string;
  contactEmail?: string;
  coordinatorPasswordless?: boolean;
  coordinatorVisibleModules?: string[];
  disabledModules?: string[];
  enabledModules?: string[];
  language?: string;
}

const cleanKeys = (keys?: string[]): ModuleKey[] =>
  [...new Set((keys || []).filter((k): k is ModuleKey => ALL_MODULE_KEYS.includes(k as ModuleKey)))];

export function validateFirstRunSetup(input: FirstRunSetupInput): string | null {
  if (input.contactEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(input.contactEmail.trim())) {
    return 'Kontakt-e-posten ser inte giltig ut.';
  }
  const visible = cleanKeys(input.coordinatorVisibleModules);
  if (input.coordinatorVisibleModules && visible.length === 0) {
    return 'Välj minst en modul som lokalsamordnaren ska se.';
  }
  return null;
}

/** Tillämpa första-gången-val på modulkonfigurationen (ren funktion). */
export function applyFirstRunSetup(
  config: ModuleConfig,
  input: FirstRunSetupInput,
  now = new Date()
): ModuleConfig {
  const visible: ModuleKey[] = input.coordinatorVisibleModules
    ? cleanKeys(input.coordinatorVisibleModules)
    : [...COORDINATOR_START_PRESET];
  if (!visible.includes('dashboard')) visible.unshift('dashboard');
  const disabled: ModuleKey[] = cleanKeys(input.disabledModules).filter((k) => k !== 'settings');
  const modules: Partial<Record<OptionalModuleKey, boolean>> = { ...(config.modules || {}) };
  for (const entry of MODULE_REGISTRY) {
    if (entry.core) continue;
    const key = entry.key as OptionalModuleKey;
    if (disabled.includes(entry.key)) modules[key] = false;
    else if (input.enabledModules) modules[key] = cleanKeys(input.enabledModules).includes(entry.key);
    else if (visible.includes(entry.key)) modules[key] = true;
  }
  const setup: SetupConfig = {
    completedAt: now.toISOString(),
    contactName: input.contactName?.trim() || undefined,
    contactEmail: input.contactEmail?.trim() || undefined,
    coordinatorPasswordless: input.coordinatorPasswordless === true,
    coordinatorVisibleModules: visible,
    disabledModules: disabled,
    language: input.language === 'en' ? 'en' : 'sv',
  };
  return {
    ...config,
    orgName: input.orgName?.trim() || config.orgName,
    orgCity: input.orgCity?.trim() || config.orgCity,
    modules,
    setup,
    updatedAt: now.toISOString(),
  };
}

export function isModuleDisabled(key: ModuleKey, config?: ModuleConfig): boolean {
  return Boolean(config?.setup?.disabledModules?.includes(key));
}

/**
 * Synlighet per roll: admin ser alltid alla moduler.
 * Lokalsamordnare ser bara öppnade moduler. Avstängt döljs för övriga.
 * Äldre installation utan setup: som förut (allt synligt enligt modulflagga).
 */
export function isModuleVisibleForRole(
  key: ModuleKey,
  config: ModuleConfig | undefined,
  role?: RoleKey
): boolean {
  if (role === 'admin') return true;
  if (isModuleDisabled(key, config)) return false;
  const entry = MODULE_REGISTRY.find((m) => m.key === key);
  if (entry && !entry.core && !isOptionalModuleEnabled(key as OptionalModuleKey, config, role)) {
    return false;
  }
  if (role === 'coordinator' && config?.setup?.coordinatorVisibleModules) {
    return config.setup.coordinatorVisibleModules.includes(key);
  }
  return true;
}

export function visibleModulesForRole(
  config: ModuleConfig | undefined,
  role?: RoleKey
): ModuleRegistryEntry[] {
  return MODULE_REGISTRY.filter((m) => isModuleVisibleForRole(m.key, config, role));
}

/**
 * Server-spärr: får rollen använda behörighetsmodulen enligt setup?
 * Admin alltid. Lokalsamordnare bara om någon synlig modul mappar dit.
 */
export function permissionModuleAllowedForRole(
  permModule: PermissionModuleKey,
  config: ModuleConfig | undefined,
  role?: RoleKey
): boolean {
  if (role === 'admin') return true;
  if (!config?.setup) return true;
  if (role !== 'coordinator') {
    // Avstängda moduler spärras även för övriga roller.
    const mapped = MODULE_REGISTRY.filter((m) => m.permModule === permModule);
    return mapped.length === 0 || mapped.some((m) => !isModuleDisabled(m.key, config));
  }
  if (permModule === 'users' || permModule === 'importExport' || permModule === 'm365') {
    return MODULE_REGISTRY.some(
      (m) => m.permModule === permModule && isModuleVisibleForRole(m.key, config, role)
    );
  }
  return MODULE_REGISTRY.some(
    (m) => m.permModule === permModule && isModuleVisibleForRole(m.key, config, role)
  );
}

export function coordinatorPasswordlessEnabled(config?: ModuleConfig): boolean {
  return config?.setup?.coordinatorPasswordless === true;
}
