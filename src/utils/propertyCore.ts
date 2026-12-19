/**
 * Fastigheten är kärnan. Allt annat (verksamheter, inventarier, nycklar, ärenden, projekt,
 * dokument, avtal, kontroller, beställningar, årshjul, bilagor) hör till en fastighet.
 *
 * Tas en fastighet bort måste allt som hör till den antingen FLYTTAS till en annan
 * fastighet eller TAS BORT med den. Inget får bli kvar utan fastighet.
 * Samma regler används av servern och demoläget.
 */
import type {
  BoundaryRule,
  ContractRecord,
  Installation,
  KeyRecord,
  MaintenanceRecord,
  Occupancy,
  PlannedAction,
  Project,
  ProjectDocument,
  ProjectMeeting,
  ProjectTask,
  Property,
  PropertyDoc,
  PropertyComponent,
  PropertyLogEntry,
  PurchaseItem,
  WorkOrder,
  WorkspaceAttachment,
} from '../types/index.ts';

/** Alla samlingar som kan peka på en fastighet. */
export interface PropertyLinked {
  occupancies: Occupancy[];
  installations: Installation[];
  boundaries: BoundaryRule[];
  keys: KeyRecord[];
  workorders: WorkOrder[];
  purchases: PurchaseItem[];
  plannedActions: PlannedAction[];
  propDocs: PropertyDoc[];
  propertyLogs: PropertyLogEntry[];
  maintenances: MaintenanceRecord[];
  /** Valfri för bakåtkompatibilitet med äldre data utan komponentregister. */
  components?: PropertyComponent[];
  contracts: ContractRecord[];
  projects: Project[];
  tasks: ProjectTask[];
  documents: ProjectDocument[];
  meetings: ProjectMeeting[];
  attachments: WorkspaceAttachment[];
}

export type PropertyLinkCounts = Record<
  'occupancies' | 'installations' | 'keys' | 'workorders' | 'projects' | 'propDocs' | 'contracts' | 'maintenances' | 'components' | 'plannedActions' | 'purchases' | 'boundaries',
  number
>;

export const PROPERTY_LINK_LABELS: Record<keyof PropertyLinkCounts, string> = {
  occupancies: 'verksamheter',
  installations: 'inventarier',
  keys: 'nycklar och taggar',
  workorders: 'ärenden',
  projects: 'projekt',
  propDocs: 'dokument',
  contracts: 'avtal och garantier',
  maintenances: 'kontroller och protokoll',
  components: 'komponenter i underhållsplanen',
  plannedActions: 'årshjulsåtgärder',
  purchases: 'beställningar',
  boundaries: 'gränsdragningar',
};

/** Hur mycket som hör till fastigheten. Avtal räknas om de gäller fastigheten. */
export function countPropertyLinks(links: Partial<PropertyLinked>, propertyId: string): PropertyLinkCounts {
  const n = <T extends { propertyId?: string }>(list?: T[]) => (list || []).filter((x) => x.propertyId === propertyId).length;
  return {
    occupancies: n(links.occupancies),
    installations: n(links.installations),
    keys: n(links.keys),
    workorders: n(links.workorders),
    projects: n(links.projects),
    propDocs: n(links.propDocs),
    contracts: (links.contracts || []).filter((c) => (c.propertyIds || []).includes(propertyId)).length,
    maintenances: n(links.maintenances),
    components: n(links.components),
    plannedActions: n(links.plannedActions),
    purchases: n(links.purchases),
    boundaries: n(links.boundaries),
  };
}

export function totalLinks(counts: PropertyLinkCounts): number {
  return Object.values(counts).reduce((a, b) => a + b, 0);
}

export type PropertyRemovalMode = 'move' | 'delete';

export interface PropertyRemovalResult {
  links: PropertyLinked;
  moved: number;
  deleted: number;
}

/**
 * Tillämpar borttagning av en fastighet på alla kopplade samlingar och returnerar nya samlingar.
 * - move: allt som hör till fastigheten flyttas till `targetId`.
 * - delete: allt som hör till fastigheten tas bort, inklusive projektens uppgifter, dokument,
 *   möten samt bilagor som hör till borttagna ärenden, projekt och dokument.
 */
export function removePropertyLinks(
  links: PropertyLinked,
  propertyId: string,
  mode: PropertyRemovalMode,
  targetId?: string
): PropertyRemovalResult {
  if (mode === 'move' && (!targetId || targetId === propertyId)) {
    throw new Error('Välj en annan fastighet att flytta till.');
  }
  const before = totalLinks(countPropertyLinks(links, propertyId));

  if (mode === 'move') {
    const to = targetId as string;
    const remap = <T extends { propertyId?: string }>(list: T[]): T[] =>
      list.map((x) => (x.propertyId === propertyId ? { ...x, propertyId: to } : x));
    const contracts = links.contracts.map((c) => {
      if (!(c.propertyIds || []).includes(propertyId)) return c;
      const ids = Array.from(new Set(c.propertyIds.map((id) => (id === propertyId ? to : id))));
      return { ...c, propertyIds: ids };
    });
    return {
      links: {
        ...links,
        occupancies: remap(links.occupancies),
        installations: remap(links.installations),
        boundaries: remap(links.boundaries),
        keys: remap(links.keys),
        workorders: remap(links.workorders),
        purchases: remap(links.purchases),
        plannedActions: remap(links.plannedActions),
        propDocs: remap(links.propDocs),
        propertyLogs: remap(links.propertyLogs),
        maintenances: remap(links.maintenances),
        components: remap(links.components || []),
        contracts,
        projects: remap(links.projects),
      },
      moved: before,
      deleted: 0,
    };
  }

  const keep = <T extends { propertyId?: string }>(list: T[]): T[] => list.filter((x) => x.propertyId !== propertyId);
  const removedWo = new Set(links.workorders.filter((w) => w.propertyId === propertyId).map((w) => w.id));
  const removedProj = new Set(links.projects.filter((p) => p.propertyId === propertyId).map((p) => p.id));
  const removedDocs = new Set(links.propDocs.filter((d) => d.propertyId === propertyId).map((d) => d.id));
  const removedProjDocs = new Set(links.documents.filter((d) => removedProj.has(d.projectId)).map((d) => d.id));

  // Avtal som bara gäller den här fastigheten tas bort; delade avtal behåller övriga fastigheter.
  const contracts = links.contracts
    .map((c) =>
      (c.propertyIds || []).includes(propertyId)
        ? { ...c, propertyIds: c.propertyIds.filter((id) => id !== propertyId) }
        : c
    )
    .filter((c) => (c.propertyIds || []).length > 0);

  const attachments = links.attachments.filter((a) => {
    if (a.scope === 'property') return a.parentId !== propertyId && !removedDocs.has(a.parentId);
    if (a.scope === 'workorder') return !removedWo.has(a.parentId);
    if (a.scope === 'project') return !removedProj.has(a.parentId) && !removedProjDocs.has(a.parentId);
    return true;
  });

  return {
    links: {
      ...links,
      occupancies: keep(links.occupancies),
      installations: keep(links.installations),
      boundaries: keep(links.boundaries),
      keys: keep(links.keys),
      workorders: keep(links.workorders),
      purchases: keep(links.purchases),
      plannedActions: keep(links.plannedActions),
      propDocs: keep(links.propDocs),
      // Bevara historikloggar även när en fastighet tas bort så att alla ändringar alltid är spårbara
      propertyLogs: links.propertyLogs,
      maintenances: keep(links.maintenances),
      components: keep(links.components || []),
      contracts,
      projects: keep(links.projects),
      tasks: links.tasks.filter((t) => !removedProj.has(t.projectId)),
      documents: links.documents.filter((d) => !removedProj.has(d.projectId)),
      meetings: links.meetings.filter((m) => !removedProj.has(m.projectId)),
      attachments,
    },
    moved: 0,
    deleted: before,
  };
}

/** Ett ärende, en inventarie eller ett avtal måste alltid höra till en befintlig fastighet. */
export function assertPropertyExists(propertyId: string | undefined, knownIds: string[], what: string): void {
  if (!propertyId || !knownIds.includes(propertyId)) {
    throw new Error(`${what} måste höra till en befintlig fastighet.`);
  }
}

/** Sammanfattar spårbara ändringar på en fastighet för historikloggen. */
export function describePropertyChanges(before: Property, after: Property): string[] {
  const changes: string[] = [];
  const norm = (v: unknown) => String(v ?? '').trim();
  const fieldDefs: Array<{ key: keyof Property; label: string; quote?: boolean; unit?: string }> = [
    { key: 'name', label: 'Bytte namn på fastigheten', quote: true },
    { key: 'objectNo', label: 'Ändrade objektnummer', quote: true },
    { key: 'propertyCode', label: 'Ändrade lokalkod', quote: true },
    { key: 'address', label: 'Ändrade adress', quote: true },
    { key: 'postalAddress', label: 'Ändrade postadress', quote: true },
    { key: 'municipality', label: 'Ändrade kommun/stadsdel', quote: true },
    { key: 'propertyDesignation', label: 'Ändrade fastighetsbeteckning', quote: true },
    { key: 'landlord', label: 'Ändrade fastighetsägare', quote: true },
    { key: 'propertyManager', label: 'Ändrade förvaltare', quote: true },
    { key: 'facilityType', label: 'Ändrade lokaltyp', quote: true },
    { key: 'apartmentsCount', label: 'Ändrade antal lägenheter', unit: ' st' },
    { key: 'totalAreaM2', label: 'Ändrade yta', unit: ' m²' },
    { key: 'noticeDeadline', label: 'Ändrade uppsägningsdatum' },
    { key: 'sbaNextCheck', label: 'Ändrade nästa SBA-kontroll' },
    { key: 'ovkNextCheck', label: 'Ändrade nästa OVK-besiktning' },
    { key: 'elevatorNextCheck', label: 'Ändrade nästa hissbesiktning' },
    { key: 'contactPerson', label: 'Ändrade kontakt på plats', quote: true },
    { key: 'contactEmail', label: 'Ändrade e-post', quote: true },
    { key: 'contactPhone', label: 'Ändrade telefon', quote: true },
    { key: 'faultReportEmail', label: 'Ändrade felanmälan e-post', quote: true },
    { key: 'autoAssignTo', label: 'Ändrade automatisk tilldelning', quote: true },
    { key: 'contractFrom', label: 'Ändrade avtalsstart' },
    { key: 'contractTo', label: 'Ändrade avtalsslut' },
    { key: 'contractNumber', label: 'Ändrade avtalsnummer', quote: true },
    { key: 'noticePeriod', label: 'Ändrade uppsägningstid', quote: true },
    { key: 'note', label: 'Uppdaterade anteckning', quote: true },
  ];

  for (const def of fieldDefs) {
    const prev = norm(before[def.key]);
    const next = norm(after[def.key]);
    if (prev !== next) {
      const fmt = (val: string) => {
        if (!val) return '–';
        if (def.quote) return `"${val}"`;
        return def.unit ? `${val}${def.unit}` : val;
      };
      changes.push(`${def.label}: ${fmt(prev)} → ${fmt(next)}`);
    }
  }

  if (changes.length === 0) {
    const ignored = new Set(['updatedAt', 'createdAt', 'lat', 'lng', 'areaSqm', 'objectNoAuto']);
    const allKeys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const k of allKeys) {
      if (ignored.has(k)) continue;
      if (JSON.stringify((before as unknown as Record<string, unknown>)[k]) !== JSON.stringify((after as unknown as Record<string, unknown>)[k])) {
        changes.push('Uppdaterade fastighetsuppgifter');
        break;
      }
    }
  }

  return changes;
}
