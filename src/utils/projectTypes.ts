import type { Project, ProjectType } from '../types/index.ts';

/**
 * Central konfiguration för projekttyper och dynamiskt projektinnehåll.
 * En gemensam projektmodul — typen styr vilka funktioner som visas som
 * standard. Dolda funktioner raderar aldrig data: finns det registrerad
 * information visas funktionen alltid, och allt kan aktiveras manuellt.
 */

export const PROJECT_TYPES = [
  'Underhåll',
  'Renovering',
  'Ombyggnad',
  'Nybyggnation',
  'Lokalanpassning',
  'Passage och larm',
  'Tekniska installationer',
  'Verksamhetsflytt',
  'Avveckling',
  'Övrigt',
] as const;

export type FixedProjectType = (typeof PROJECT_TYPES)[number];

export function isFixedProjectType(value?: string | null): value is FixedProjectType {
  return Boolean(value && (PROJECT_TYPES as readonly string[]).includes(value));
}

/** Äldre typvärden som fortfarande kan finnas på befintliga projekt. */
export const LEGACY_PROJECT_TYPES = [
  'Underhåll & OVK',
  'SBA & Brandskydd',
  'Energieffektivisering',
  'Tillgänglighet & Vårdmiljö',
  'Passage & Larm',
  'Dörrautomatik',
  'Komponentbyte',
  'Flytt av verksamhet',
  'Ny verksamhet/fastighet (start)',
] as const;

/**
 * Ent ydigt säkra motsvarigheter för äldre typer. Tvetydiga äldre typer
 * (SBA, energi, tillgänglighet, dörr, komponent) gissas aldrig — de behåller
 * sitt värde tills användaren själv väljer en fast typ.
 */
export const LEGACY_TYPE_SUGGESTION: Partial<Record<string, FixedProjectType>> = {
  'Underhåll & OVK': 'Underhåll',
  'Passage & Larm': 'Passage och larm',
  'Flytt av verksamhet': 'Verksamhetsflytt',
};

export type ProjectFeatureKey =
  | 'relocation'
  | 'needsAnalysis'
  | 'supplierBids'
  | 'warranty'
  | 'changeLog';

export const PROJECT_FEATURES: { key: ProjectFeatureKey; label: string }[] = [
  { key: 'relocation', label: 'Flytt av verksamhet' },
  { key: 'needsAnalysis', label: 'Behovsanalys' },
  { key: 'supplierBids', label: 'Leverantörer & anbud' },
  { key: 'warranty', label: 'Garanti & serviceavtal' },
  { key: 'changeLog', label: 'Ändringslogg' },
];

type FeatureMode = 'on' | 'optional' | 'hidden';

/**
 * Standardläge per typ. 'on' = aktiverad som standard,
 * 'optional'/'hidden' = visas inte förrän användaren aktiverar
 * (eller data redan finns). Flytt-tabellen följer specifikationen exakt.
 */
const FEATURE_DEFAULTS: Record<FixedProjectType, Record<ProjectFeatureKey, FeatureMode>> = {
  Underhåll: { relocation: 'hidden', needsAnalysis: 'optional', supplierBids: 'optional', warranty: 'on', changeLog: 'optional' },
  Renovering: { relocation: 'optional', needsAnalysis: 'on', supplierBids: 'on', warranty: 'on', changeLog: 'on' },
  Ombyggnad: { relocation: 'optional', needsAnalysis: 'on', supplierBids: 'on', warranty: 'on', changeLog: 'on' },
  Nybyggnation: { relocation: 'optional', needsAnalysis: 'on', supplierBids: 'on', warranty: 'on', changeLog: 'on' },
  Lokalanpassning: { relocation: 'optional', needsAnalysis: 'on', supplierBids: 'on', warranty: 'optional', changeLog: 'on' },
  'Passage och larm': { relocation: 'hidden', needsAnalysis: 'on', supplierBids: 'on', warranty: 'on', changeLog: 'optional' },
  'Tekniska installationer': { relocation: 'hidden', needsAnalysis: 'optional', supplierBids: 'on', warranty: 'on', changeLog: 'optional' },
  Verksamhetsflytt: { relocation: 'on', needsAnalysis: 'on', supplierBids: 'optional', warranty: 'optional', changeLog: 'on' },
  Avveckling: { relocation: 'optional', needsAnalysis: 'optional', supplierBids: 'optional', warranty: 'hidden', changeLog: 'on' },
  Övrigt: { relocation: 'optional', needsAnalysis: 'optional', supplierBids: 'optional', warranty: 'optional', changeLog: 'optional' },
};

/** Äldre typer: behåll tidigare beteende (flytt synlig för flytt/start). */
function legacyFeatureMode(type: string, feature: ProjectFeatureKey): FeatureMode {
  if (feature === 'relocation') {
    return type === 'Flytt av verksamhet' || type === 'Ny verksamhet/fastighet (start)' ? 'on' : 'optional';
  }
  return 'on';
}

export function featureDefaultMode(type: ProjectType | string, feature: ProjectFeatureKey): FeatureMode {
  if (isFixedProjectType(type)) return FEATURE_DEFAULTS[type][feature];
  return legacyFeatureMode(type, feature);
}

/** Finns det redan registrerad information i funktionen? Då visas den alltid. */
export function featureHasData(project: Project, feature: ProjectFeatureKey): boolean {
  switch (feature) {
    case 'relocation': return (project.relocations || []).length > 0;
    case 'needsAnalysis': return Boolean(project.needsAnalysis?.trim() || project.needsAnalysisDetail);
    case 'supplierBids': return (project.supplierBids || []).length > 0;
    case 'warranty': return Boolean(project.warrantyEndDate || project.serviceAgreementRef);
    case 'changeLog': return (project.changeLog || []).length > 0;
  }
}

export function isFeatureVisible(project: Project, feature: ProjectFeatureKey): boolean {
  if (featureHasData(project, feature)) return true;
  if ((project.enabledFeatures || []).includes(feature)) return true;
  if ((project.disabledFeatures || []).includes(feature)) return false;
  return featureDefaultMode(project.projectType, feature) === 'on';
}

/** Växla en funktion manuellt. Data rörs aldrig. */
export function toggleFeature(project: Project, feature: ProjectFeatureKey): Partial<Project> {
  const enabled = new Set(project.enabledFeatures || []);
  const disabled = new Set(project.disabledFeatures || []);
  if (isFeatureVisible(project, feature) && !featureHasData(project, feature)) {
    enabled.delete(feature);
    disabled.add(feature);
  } else {
    disabled.delete(feature);
    enabled.add(feature);
  }
  return { enabledFeatures: [...enabled], disabledFeatures: [...disabled] };
}
