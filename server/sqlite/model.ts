import { readPropertyDesignation, validatePropertyDesignation, type DesignationIssue } from '../../src/utils/propertyDesignation';

export type Row = Record<string, unknown>;
export const isObject = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value);
export const str = (value: unknown) => typeof value === 'string' ? value : '';

/** Constant identifiers; never derive SQL table names or columns from uploaded data. */
export const collections = [
  ['propertyOwners', 'property_owners'],
  ['properties', 'properties'],
  ['occupancies', 'occupancies'],
  ['propertyManagers', 'property_managers'],
  ['workorders', 'workorders'],
  ['projects', 'projects'],
  ['tasks', 'project_tasks'],
  ['documents', 'project_documents'],
  ['meetings', 'project_meetings'],
  ['templates', 'project_templates'],
  ['checklistTemplates', 'checklist_templates'],
  ['installations', 'installations'],
  ['passageInventory', 'passage_inventory'],
  ['equipment', 'equipment'],
  ['keys', 'keys'],
  ['boundaries', 'boundaries'],
  ['propDocs', 'property_docs'],
  ['propertyLogs', 'property_logs'],
  ['suppliers', 'suppliers'],
  ['purchases', 'purchases'],
  ['budgets', 'budgets'],
  ['plannedActions', 'planned_actions'],
  ['attachments', 'attachments'],
  ['users', 'users'],
  ['todos', 'todos'],
  ['news', 'news'],
  ['absences', 'absences'],
  ['notifications', 'notifications'],
  ['importFiles', 'import_files'],
] as const;

export const childCollections = [
  ['contacts', 'project_contacts'],
  ['relocations', 'project_relocations'],
] as const;

export const knownCollections = new Set<string>(collections.map(([key]) => key));

export function makeRowId(item: Row, key: string, position: number): string {
  const id = str(item.id).trim();
  if (id) return id;
  if (key === 'budgets' && typeof item.year === 'number' && Number.isInteger(item.year)) return 'year:' + item.year;
  // Older exports have occasional embedded entries without IDs. The row still
  // round-trips unmodified; never treat its synthetic key as a Fastighetssystem object number.
  return 'legacy-position:' + position;
}

export type MigrationNotice = { propertyId: string; issue: DesignationIssue | 'normalized' };
export function cleanDesignationValues(data: Row): MigrationNotice[] {
  const byProperty = new Map<string, string[]>();
  if (Array.isArray(data.occupancies)) for (const o of data.occupancies) {
    if (!isObject(o)) continue;
    const id = str(o.propertyId);
    if (!id) continue;
    const group = byProperty.get(id);
    if (group) group.push(str(o.name)); else byProperty.set(id, [str(o.name)]);
  }
  const changed: MigrationNotice[] = [];
  if (Array.isArray(data.properties)) for (const p of data.properties) {
    if (!isObject(p)) continue;
    const value = typeof p.propertyDesignation === 'string'
      ? p.propertyDesignation : readPropertyDesignation({ propertyCode: str(p.propertyCode), objectNo: str(p.objectNo) });
    const checked = validatePropertyDesignation(value, {
      objectNo: str(p.objectNo), address: str(p.address), occupancyNames: byProperty.get(str(p.id)),
    });
    if (checked.issue || value !== checked.designation || (typeof p.propertyDesignation !== 'string' && value)) {
      changed.push({ propertyId: str(p.id), issue: checked.issue ?? 'normalized' });
    }
    p.propertyDesignation = checked.designation;
  }
  return changed;
}

export function projectData(row: Row, key: string) {
  const projected = { ...row };
  if (key === 'projects') for (const [nestedKey] of childCollections) {
    if (Array.isArray(projected[nestedKey])) delete projected[nestedKey];
  }
  return projected;
}
