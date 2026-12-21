import type { Installation, Project, Property } from '../types/index.ts';

export function indexPropertyStats<T extends Pick<Installation, 'propertyId' | 'status'>>(
  properties: readonly Pick<Property, 'id'>[],
  projects: readonly Pick<Project, 'propertyId' | 'archived'>[],
  installations: readonly T[]
) {
  const stats = new Map<string, { projectCount: number; inst: T[] }>();
  for (const property of properties) stats.set(property.id, { projectCount: 0, inst: [] });
  for (const project of projects) {
    if (project.archived || project.propertyId == null) continue;
    const entry = stats.get(project.propertyId);
    if (entry) entry.projectCount++;
  }
  for (const installation of installations) {
    if (installation.status === 'Utbytt' || installation.status === 'Avvecklad') continue;
    stats.get(installation.propertyId)?.inst.push(installation);
  }
  return stats;
}
