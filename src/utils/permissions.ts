import {
  AppUser,
  DashboardProfile,
  PermissionLevel,
  PermissionModuleKey,
  RoleKey,
  WorkOrder,
} from '../types/index.ts';

export const PERMISSION_LEVELS: Array<{ key: PermissionLevel; label: string }> = [
  { key: 'none', label: 'Ingen åtkomst' },
  { key: 'read', label: 'Läsa' },
  { key: 'edit', label: 'Ändra' },
];

const RANK: Record<PermissionLevel, number> = {
  none: 0,
  read: 1,
  edit: 2,
};

export const PERMISSION_MODULES: Array<{
  key: PermissionModuleKey;
  label: string;
  group: string;
  hint?: string;
}> = [
  { key: 'dashboard', label: 'Översikt', group: 'Start' },
  { key: 'news', label: 'Nyheter (publicera & redigera)', group: 'Start', hint: 'Skapa, redigera och ta bort nyheter på översikten (standard: Admin & Dispatcher)' },
  { key: 'workorders', label: 'Ärenden', group: 'Drift', hint: 'Se, ta och uppdatera ärenden, checklistor och loggbok' },
  { key: 'orders', label: 'Ärenden – kostnad & beställning', group: 'Drift', hint: 'Kostnad, kostnadsansvar (KSTL) och leverantörsbeställning' },
  { key: 'properties', label: 'Lokaler & lokaldokument', group: 'Drift', hint: 'Lokalregister, avtal, dokument och nycklar' },
  { key: 'passage', label: 'Inventering passage & Larm', group: 'Drift', hint: 'Inventering av passagesystem, dörrar, centraler och larm kopplat till lokaler' },
  { key: 'map', label: 'Fastighetskarta', group: 'Drift', hint: 'Interaktiv OpenLayers-karta och närhetssökning' },
  { key: 'projects', label: 'Projekt & tidslinje', group: 'Planering', hint: 'Projekt, Kanban, möten, ritningar och Gantt' },
  { key: 'annual', label: 'Årshjul', group: 'Planering', hint: 'Årliga kontroller och ärendegenerering' },
  { key: 'economy', label: 'Ekonomi & leverantörer', group: 'Ekonomi', hint: 'Beställningslista, 25 000 kr-regel, budget och ramavtal' },
  { key: 'm365', label: 'Microsoft 365', group: 'System', hint: 'Teams-aviseringar, Outlook-synk och Graph-logg' },
  { key: 'importExport', label: 'Import, Fältkoll & Export', group: 'Administration', hint: 'Excel-import, fältkoll och säkerhetskopior' },
  { key: 'users', label: 'Användare, roller & moduler', group: 'Administration', hint: 'Skapa användare, sätta behörighet och slå på/av moduler' },
];

const allLevels = (lvl: PermissionLevel): Record<PermissionModuleKey, PermissionLevel> =>
  Object.fromEntries(PERMISSION_MODULES.map((m) => [m.key, lvl])) as Record<
    PermissionModuleKey,
    PermissionLevel
  >;

export const PERMISSION_ROLES: Array<{
  key: RoleKey;
  label: string;
  desc: string;
  perms: Record<PermissionModuleKey, PermissionLevel>;
}> = [
  {
    key: 'admin',
    label: 'Administratör',
    desc: 'Full åtkomst, inklusive användare, behörigheter, moduler och import/export',
    perms: allLevels('edit'),
  },
  {
    key: 'coordinator',
    label: 'Lokalsamordnare',
    desc: 'Allt i den dagliga driften och projekt, utom användaradministration och nyhetspublicering',
    perms: { ...allLevels('edit'), news: 'read', users: 'none', importExport: 'none' },
  },
  {
    key: 'pm',
    label: 'Projektledare',
    desc: 'Projekt, tidslinje, årshjul samt läsåtkomst till ekonomi, beställningar, lokaler & karta',
    perms: {
      ...allLevels('none'),
      dashboard: 'read',
      news: 'read',
      workorders: 'read',
      orders: 'read',
      economy: 'read',
      properties: 'read',
      map: 'read',
      projects: 'edit',
      annual: 'edit',
    },
  },
  {
    key: 'finance',
    label: 'Ekonomi',
    desc: 'Ekonomi, attest, beställningsansvar och leverantörer',
    perms: {
      ...allLevels('none'),
      dashboard: 'read',
      news: 'read',
      workorders: 'read',
      orders: 'edit',
      properties: 'read',
      economy: 'edit',
      projects: 'read',
    },
  },
  {
    key: 'field',
    label: 'Fälttekniker',
    desc: 'Egen översikt, ändra ärenden samt läsa lokaler, karta och inventarier',
    perms: {
      ...allLevels('none'),
      dashboard: 'read',
      news: 'read',
      workorders: 'edit',
      properties: 'read',
      passage: 'read',
      map: 'read',
    },
  },
  {
    key: 'janitor',
    label: 'Vaktmästare',
    desc: 'Egen översikt, ändra ärenden, lägga arbetsorderbeställningar och läsa lokaler',
    perms: {
      ...allLevels('none'),
      dashboard: 'read',
      news: 'read',
      workorders: 'edit',
      orders: 'edit',
      economy: 'none',
      properties: 'read',
      map: 'read',
    },
  },
  {
    key: 'care_staff',
    label: 'Vårdpersonal / Beställare',
    desc: 'Felanmäla, beställa taggar/utrustning och följa sina egna ärenden i verksamheten',
    perms: {
      ...allLevels('none'),
      dashboard: 'read',
      news: 'read',
      workorders: 'edit',
      orders: 'edit',
      properties: 'read',
      map: 'read',
    },
  },
  {
    key: 'manager',
    label: 'Chef',
    desc: 'Överblick över projekt, ärenden och ekonomi, ingen systemadmin',
    perms: {
      ...allLevels('read'),
      passage: 'none',
      economy: 'edit',
      users: 'none',
      m365: 'none',
      importExport: 'none',
    },
  },
  {
    key: 'dispatcher',
    label: 'Dispatcher',
    desc: 'Tar emot, prioriterar och fördelar ärenden till tekniker och leverantörer samt publicerar nyheter',
    perms: {
      ...allLevels('none'),
      dashboard: 'read',
      news: 'edit',
      workorders: 'edit',
      orders: 'edit',
      properties: 'read',
      map: 'read',
    },
  },
  {
    key: 'viewer',
    label: 'Läsbehörighet',
    desc: 'Kan se drift, projekt och ekonomi i läsläge men inte göra ändringar',
    perms: {
      ...allLevels('read'),
      passage: 'none',
      users: 'none',
      m365: 'none',
      importExport: 'none',
      orders: 'none',
    },
  },
];

export const ROLE_BY_KEY: Record<RoleKey, (typeof PERMISSION_ROLES)[number]> = Object.fromEntries(
  PERMISSION_ROLES.map((r) => [r.key, r])
) as Record<RoleKey, (typeof PERMISSION_ROLES)[number]>;

export const DASHBOARD_PROFILES: Array<{ key: DashboardProfile; label: string }> = [
  { key: 'field', label: 'Mitt arbete – mina ärenden och kontroller' },
  { key: 'coordinator', label: 'Samordnare – projekt, ärenden och möten' },
  { key: 'manager', label: 'Chef – portfölj, ärenden per status och ekonomi' },
  { key: 'dispatcher', label: 'Dispatcher – nya, försenade och ej tilldelade ärenden' },
];

const ROLE_DEFAULT_DASHBOARD: Record<RoleKey, DashboardProfile> = {
  admin: 'coordinator',
  coordinator: 'coordinator',
  pm: 'coordinator',
  finance: 'manager',
  manager: 'manager',
  dispatcher: 'dispatcher',
  field: 'field',
  janitor: 'field',
  care_staff: 'field',
  viewer: 'manager',
};

export function dashboardForUser(user?: AppUser | null): DashboardProfile {
  if (user?.dashboard) return user.dashboard;
  if (user?.role && ROLE_DEFAULT_DASHBOARD[user.role]) return ROLE_DEFAULT_DASHBOARD[user.role];
  return 'coordinator';
}

export function effectivePerms(user?: AppUser | null): Record<PermissionModuleKey, PermissionLevel> {
  if (!user) return allLevels('edit');
  const base = ROLE_BY_KEY[user.role]?.perms || allLevels('none');
  return { ...base, ...(user.perms || {}) };
}

export function canAccess(
  user: AppUser | null | undefined,
  module: PermissionModuleKey,
  level: PermissionLevel = 'read'
): boolean {
  if (!user) return true;
  if (!user.active) return false;
  const eff = effectivePerms(user);
  return RANK[eff[module] || 'none'] >= RANK[level];
}

export const ROLE_SPENDING_LIMITS_SEK: Partial<Record<RoleKey, number>> = {
  janitor: 5000,
  care_staff: 10000,
  coordinator: 25000,
};

export function roleSpendingLimitSek(role?: RoleKey | null): number {
  if (!role) return Infinity;
  const limit = ROLE_SPENDING_LIMITS_SEK[role];
  return typeof limit === 'number' ? limit : Infinity;
}

export function requiresManagerApproval(role: RoleKey | undefined | null, amountSek: number): boolean {
  const limit = roleSpendingLimitSek(role);
  return Number.isFinite(limit) && Number(amountSek || 0) > limit;
}

export function isOwnWorkOrder(
  user: AppUser | null | undefined,
  wo: Pick<WorkOrder, 'createdByUserId' | 'orderedBy' | 'reporterName' | 'assignedTo' | 'involved'>,
): boolean {
  if (!user) return true;
  if (user.role !== 'care_staff') return true;
  if (wo.createdByUserId && wo.createdByUserId === user.id) return true;
  const names = [user.name, user.username, user.email].filter(Boolean).map((s) => String(s).trim().toLowerCase());
  const candidates = [wo.orderedBy, wo.reporterName, wo.assignedTo, ...(wo.involved || [])]
    .filter(Boolean)
    .map((s) => String(s).trim().toLowerCase());
  return candidates.some((c) => names.includes(c));
}

export function canManageNews(user?: AppUser | null): boolean {
  if (!user) return false;
  return canAccess(user, 'news', 'edit');
}

export function canPurge(user?: Pick<AppUser, 'role' | 'active'> | null): boolean {
  return user?.role === 'admin' && user.active === true;
}

/** Full-list updates may edit a record, but may not silently omit it. */
export function dropsStoredRecords(
  current: readonly { id: string }[],
  next: readonly { id?: unknown }[]
): boolean {
  const submitted = new Set(next.map((record) => record?.id));
  return current.some(({ id }) => !submitted.has(id));
}

export function canDeleteWorkOrder(user?: AppUser | null): boolean {
  return canPurge(user);
}

export function canBulkMergeWorkOrders(user?: AppUser | null): boolean {
  if (!user) return true;
  if (!user.active) return false;
  return (
    user.role === 'admin' ||
    user.role === 'coordinator' ||
    user.role === 'dispatcher' ||
    canAccess(user, 'users', 'edit')
  );
}

export function canManageAbsences(user?: AppUser | null): boolean {
  if (!user) return true;
  if (!user.active) return false;
  return (
    user.role === 'admin' ||
    user.role === 'coordinator' ||
    user.role === 'dispatcher' ||
    user.role === 'manager' ||
    canAccess(user, 'users', 'edit')
  );
}

