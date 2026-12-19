// Inbyggd offentlig grunddata för FASTIGHETSSYSTEM-fastigheter och verksamheter i Exempelstaden.
// Sammanställd från öppna källor: Exempelkommunens Stadsatlas (fastighet.qgs), exempel.se,
// Exempelfastigheter AB (exempelfastigheter.se) samt Exempelbolaget AB (hemso.se).
// All lokal ändring och komplettering sparas 100 % lokalt i webbläsarens IndexedDB.
import type {
  AnnualBudget,
  BoundaryRule,
  GuideItem,
  Installation,
  ModuleConfig,
  Occupancy,
  ProjectChecklistTemplate,
  Property,
  PropertyManager,
  PropertyOwner,
  PurchaseItem,
  Supplier,
} from '../types/index.ts';

export const FASTIGHET_SEED_VERSION = 'fastighet-public-stadsatlas-v2';

export const FASTIGHET_SEED_PROPERTIES: Property[] = [];

export const FASTIGHET_SEED_OCCUPANCIES: Occupancy[] = [];

export const FASTIGHET_SEED_INSTALLATIONS: Installation[] = [];
export const FASTIGHET_SEED_BOUNDARIES: BoundaryRule[] = [];
export const FASTIGHET_SEED_SUPPLIERS: Supplier[] = [];
export const FASTIGHET_SEED_PURCHASES: PurchaseItem[] = [];
export const FASTIGHET_SEED_BUDGETS: AnnualBudget[] = [];

/** Offentliga fastighetsägare kopplade till FASTIGHETSSYSTEM-fastigheter i Exempelstaden. */
export const FASTIGHET_SEED_PROPERTY_OWNERS: PropertyOwner[] = [];

/** Offentliga standardförvaltare kopplade till respektive fastighetsägare och fastigheter. */
export const FASTIGHET_SEED_PROPERTY_MANAGERS: PropertyManager[] = [];

/** Standardmallar för projektchecklistor (kan redigeras och utökas lokalt i IndexedDB). */
export const DEFAULT_CHECKLIST_TEMPLATES: ProjectChecklistTemplate[] = [
  {
    id: 'tpl-nytt-passagesystem',
    name: 'Nytt passagesystem',
    category: 'Passage & Larm',
    isDefault: true,
    steps: [
      { id: 'step-1', title: 'Planering med verksamhet' },
      { id: 'step-2', title: 'Behovsanalys: antal taggläsare och behov av larm' },
      { id: 'step-3', title: 'Ritningar (dörrar, placering, kablage)' },
      { id: 'step-4', title: 'Möte på plats med leverantör' },
      { id: 'step-5', title: 'Anbud och beställning (inkl. beställa taggar)' },
      { id: 'step-6', title: 'Beställa konfiguration av switch och fast IP' },
      { id: 'step-7', title: 'Beställa SIM-kort och abonnemang (vid porttelefon)' },
      { id: 'step-8', title: 'Utbildning och uppdatera Teams / dokumentation' },
      { id: 'step-9', title: 'Behörigheter och uppdatera inventering' },
      { id: 'step-10', title: 'Bifoga avtal och serviceavtal i inventering' },
    ],
  },
];

export const FASTIGHET_SEED_GUIDES_VERSION = 'fastighet-guides-rco-larm-sba-v1';

/** Inbyggda lathundar, larmrutiner, passersystem-manualer och brandskyddsdokument. */
export const FASTIGHET_SEED_GUIDES: GuideItem[] = [];

/** Säkerställer att inbyggda lathundar läggs in en gång utan att skriva över egna ändringar. */
export function ensureSeedGuides(cfg?: ModuleConfig): ModuleConfig {
  const base: ModuleConfig = cfg ? { ...cfg, modules: cfg.modules || {}, labels: cfg.labels || {} } : { modules: {}, labels: {} };
  if (base.guidesSeedVersion === FASTIGHET_SEED_GUIDES_VERSION) {
    return base;
  }
  const existing = Array.isArray(base.guides) ? base.guides : [];
  const existingIds = new Set(existing.map((g) => g.id));
  const missing = FASTIGHET_SEED_GUIDES.filter((g) => !existingIds.has(g.id)).map((g) => ({
    ...g,
    rows: g.rows ? g.rows.map((r) => ({ ...r })) : undefined,
    attachments: g.attachments ? g.attachments.map((a) => ({ ...a })) : undefined,
  }));
  return {
    ...base,
    guides: [...existing, ...missing],
    guidesSeedVersion: FASTIGHET_SEED_GUIDES_VERSION,
  };
}

