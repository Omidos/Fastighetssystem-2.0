import type { AppUser, Property, TodoItem, WorkOrder } from '../types/index.ts';

const FAULT_REPORT_TODO_SOURCES = new Set([
  'kundportal',
  'beställa, felanmäla',
  'guidad felanmälan',
]);

export function isFaultReportTodoSource(source?: string | null): boolean {
  if (!source) return false;
  return FAULT_REPORT_TODO_SOURCES.has(String(source).trim().toLowerCase());
}

/**
 * Returnerar användar-ID för administratörer (aktiva konton, unika).
 * Faller tillbaka på 'usr-admin' om inga matchande användare finns.
 */
export function resolveFaultReportCollaboratorIds(users: AppUser[]): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();

  for (const u of users) {
    if (!u || !u.id || u.active === false) continue;
    const idLower = u.id.toLowerCase();
    const nameLower = String(u.name || '').trim().toLowerCase();
    const userLower = String(u.username || '').trim().toLowerCase();

    const isAdmin =
      idLower === 'usr-admin' ||
      u.role === 'admin' ||
      userLower === 'admin' ||
      nameLower === 'admin';


    if (isAdmin && !seen.has(u.id)) {
      seen.add(u.id);
      ids.push(u.id);
    }
  }

  return ids.length > 0 ? ids : ['usr-admin'];
}

export function buildFaultReportTodoPayload(
  wo: WorkOrder,
  property?: Property
): Omit<TodoItem, 'id' | 'done' | 'createdAt' | 'updatedAt' | 'ownerUserId'> {
  const today = new Date().toISOString().slice(0, 10);
  const title = wo.caseNo ? `[${wo.caseNo}] ${wo.title}` : wo.title;
  const place = [wo.floor ? `Plan ${wo.floor}` : '', wo.room || ''].filter(Boolean).join(', ');
  const reporter = [wo.reporterName || wo.orderedBy || '', wo.reporterContact || '']
    .filter(Boolean)
    .join(' · ');

  const notes = [
    property ? `Fastighet: ${property.name}${property.address ? ` (${property.address})` : ''}` : '',
    wo.occupancyName ? `Verksamhet: ${wo.occupancyName}` : '',
    place ? `Plats: ${place}` : '',
    wo.faultCategory ? `Kategori: ${wo.faultCategory}` : '',
    reporter ? `Anmälare: ${reporter}` : '',
    wo.description ? `\n${wo.description}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  return {
    text: title,
    title,
    notes,
    category: 'drift',
    ...(property?.objectNo ? { objectNo: property.objectNo } : {}),
    dueDate: wo.eventDate || today,
    myDayDate: today,
    important: true,
    createdBy: wo.reporterName || wo.orderedBy || 'Felanmälan',
    updatedBy: wo.reporterName || wo.orderedBy || 'Felanmälan',
  };
}
