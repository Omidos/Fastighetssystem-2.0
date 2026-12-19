/**
 * Automatisk tilldelning per lokal: ett nytt ärende som skapas utan ansvarig går till
 * personen som angetts på lokalen, om personen finns och är aktiv.
 * Ett manuellt valt ansvarig skrivs aldrig över.
 */
import type { AppUser, Property } from '../types/index.ts';

export function resolveAutoAssignee(
  requestedAssignee: string | undefined,
  property: Pick<Property, 'autoAssignTo'> | undefined,
  users: Array<Pick<AppUser, 'name' | 'active'>>
): string | null {
  if (requestedAssignee && requestedAssignee.trim()) return null;
  const to = property?.autoAssignTo?.trim();
  if (!to) return null;
  const user = users.find((u) => u.name === to && u.active !== false);
  return user ? user.name : null;
}
