import { describe, expect, it } from 'vitest';
import type { AppUser, PermissionModuleKey, RoleKey, WorkOrder } from '../src/types/index.ts';
import {
  canAccess,
  canBulkMergeWorkOrders,
  canDeleteWorkOrder,
  canManageAbsences,
  canManageNews,
  dashboardForUser,
  effectivePerms,
  isOwnWorkOrder,
  PERMISSION_MODULES,
  PERMISSION_ROLES,
  requiresManagerApproval,
  ROLE_SPENDING_LIMITS_SEK,
  roleSpendingLimitSek,
} from '../src/utils/permissions.ts';
import { canAccessRegister } from '../src/utils/registerStore.ts';
import {
  dayDiff,
  formatDate,
  formatMkr,
  formatSEK,
  formatSignedSEK,
} from '../src/utils/formatters.ts';
import { memoryDriver } from '../src/services/memoryDriver.ts';
import { mkProperty } from './helpers.ts';

function makeUser(role: RoleKey, overrides: Partial<AppUser> = {}): AppUser {
  return {
    id: `u-${role}`,
    username: `user_${role}`,
    name: `Test ${role}`,
    initials: role.slice(0, 2).toUpperCase(),
    title: 'Testroll',
    email: `${role}@example.invalid`,
    role,
    active: true,
    createdAt: '2026-11-14',
    ...overrides,
  };
}

const ALL_ROLES: RoleKey[] = PERMISSION_ROLES.map((r) => r.key);
const ALL_MODULES: PermissionModuleKey[] = PERMISSION_MODULES.map((m) => m.key);

describe('Roll- och behörighetsmatris (alla 10 roller × 13 moduler)', () => {
  it('täcker exakt alla 10 definierade roller och 13 moduler', () => {
    expect(ALL_ROLES).toEqual([
      'admin',
      'coordinator',
      'pm',
      'finance',
      'field',
      'janitor',
      'care_staff',
      'manager',
      'dispatcher',
      'viewer',
    ]);
    expect(ALL_MODULES).toHaveLength(13);
  });

  it('admin har edit-åtkomst till samtliga moduler', () => {
    const admin = makeUser('admin');
    for (const mod of ALL_MODULES) {
      expect(canAccess(admin, mod, 'read')).toBe(true);
      expect(canAccess(admin, mod, 'edit')).toBe(true);
    }
  });

  it('inaktiva användare blockeras överallt oavsett roll (även admin)', () => {
    for (const role of ALL_ROLES) {
      const inactive = makeUser(role, { active: false });
      for (const mod of ALL_MODULES) {
        expect(canAccess(inactive, mod, 'read')).toBe(false);
        expect(canAccess(inactive, mod, 'edit')).toBe(false);
      }
      expect(canManageNews(inactive)).toBe(false);
      expect(canDeleteWorkOrder(inactive)).toBe(false);
      expect(canBulkMergeWorkOrders(inactive)).toBe(false);
      expect(canManageAbsences(inactive)).toBe(false);
      expect(canAccessRegister(inactive, 'contracts', 'read')).toBe(false);
      expect(canAccessRegister(inactive, 'maintenances', 'read')).toBe(false);
      expect(canAccessRegister(inactive, 'depreciationClasses', 'read')).toBe(false);
    }
  });

  it('viewer får aldrig ändra i någon modul och nekas orders/users/m365/importExport', () => {
    const viewer = makeUser('viewer');
    for (const mod of ALL_MODULES) {
      expect(canAccess(viewer, mod, 'edit')).toBe(false);
    }
    expect(canAccess(viewer, 'properties', 'read')).toBe(true);
    expect(canAccess(viewer, 'workorders', 'read')).toBe(true);
    expect(canAccess(viewer, 'economy', 'read')).toBe(true);
    expect(canAccess(viewer, 'orders', 'read')).toBe(false);
    expect(canAccess(viewer, 'users', 'read')).toBe(false);
    expect(canAccess(viewer, 'm365', 'read')).toBe(false);
    expect(canAccess(viewer, 'importExport', 'read')).toBe(false);
  });

  it('field (Fälttekniker) kan ändra ärenden och läsa lokaler/passage/karta, men inte orders/ekonomi', () => {
    const field = makeUser('field');
    expect(canAccess(field, 'workorders', 'edit')).toBe(true);
    expect(canAccess(field, 'properties', 'read')).toBe(true);
    expect(canAccess(field, 'passage', 'read')).toBe(true);
    expect(canAccess(field, 'map', 'read')).toBe(true);
    expect(canAccess(field, 'orders', 'read')).toBe(false);
    expect(canAccess(field, 'orders', 'edit')).toBe(false);
    expect(canAccess(field, 'economy', 'read')).toBe(false);
    expect(canAccess(field, 'properties', 'edit')).toBe(false);
    expect(canAccess(field, 'passage', 'edit')).toBe(false);
  });

  it('personliga behörighetsundantag (user.perms) både höjer och sänker rollens standard', () => {
    const fieldWithOrders = makeUser('field', { perms: { orders: 'edit', passage: 'none' } });
    expect(canAccess(fieldWithOrders, 'orders', 'edit')).toBe(true);
    expect(canAccess(fieldWithOrders, 'passage', 'read')).toBe(false);

    const restrictedCoord = makeUser('coordinator', { perms: { economy: 'read', news: 'edit' } });
    expect(effectivePerms(restrictedCoord).economy).toBe('read');
    expect(canAccess(restrictedCoord, 'economy', 'edit')).toBe(false);
    expect(canManageNews(restrictedCoord)).toBe(true);
  });

  it('rollspecifika hjälpfunktioner (nyheter, radera ärende, slå ihop, frånvaro) matchar rollerna', () => {
    const newsEditors = ALL_ROLES.filter((r) => canManageNews(makeUser(r)));
    expect(newsEditors).toEqual(['admin', 'dispatcher']);

    const woDeleters = ALL_ROLES.filter((r) => canDeleteWorkOrder(makeUser(r)));
    expect(woDeleters).toEqual(['admin']);

    const woMergers = ALL_ROLES.filter((r) => canBulkMergeWorkOrders(makeUser(r)));
    expect(woMergers).toEqual(['admin', 'coordinator', 'dispatcher']);

    const absenceManagers = ALL_ROLES.filter((r) => canManageAbsences(makeUser(r)));
    expect(absenceManagers).toEqual(['admin', 'coordinator', 'manager', 'dispatcher']);

    // Användare med extra users:edit får även radera/slå ihop/hantera frånvaro
    const elevatedPm = makeUser('pm', { perms: { users: 'edit' } });
    expect(canDeleteWorkOrder(elevatedPm)).toBe(false);
    expect(canBulkMergeWorkOrders(elevatedPm)).toBe(true);
    expect(canManageAbsences(elevatedPm)).toBe(true);
  });

  it('dashboardForUser returnerar rätt standardprofil och respekterar personligt val', () => {
    expect(dashboardForUser(makeUser('field'))).toBe('field');
    expect(dashboardForUser(makeUser('janitor'))).toBe('field');
    expect(dashboardForUser(makeUser('care_staff'))).toBe('field');
    expect(dashboardForUser(makeUser('dispatcher'))).toBe('dispatcher');
    expect(dashboardForUser(makeUser('manager'))).toBe('manager');
    expect(dashboardForUser(makeUser('finance'))).toBe('manager');
    expect(dashboardForUser(makeUser('coordinator'))).toBe('coordinator');
    expect(dashboardForUser(makeUser('field', { dashboard: 'dispatcher' }))).toBe('dispatcher');
    expect(dashboardForUser(null)).toBe('coordinator');
  });
});

describe('Attestgränser och beloppsvalidering per roll', () => {
  it('kontrollerar gränsvärden exakt vid, under och över attestgräns för alla roller', () => {
    expect(ROLE_SPENDING_LIMITS_SEK).toEqual({
      janitor: 5000,
      care_staff: 10000,
      coordinator: 25000,
    });

    for (const [role, limit] of [
      ['janitor', 5000],
      ['care_staff', 10000],
      ['coordinator', 25000],
    ] as Array<[RoleKey, number]>) {
      expect(roleSpendingLimitSek(role)).toBe(limit);
      expect(requiresManagerApproval(role, -100)).toBe(false);
      expect(requiresManagerApproval(role, 0)).toBe(false);
      expect(requiresManagerApproval(role, Number.NaN)).toBe(false);
      expect(requiresManagerApproval(role, limit)).toBe(false);
      expect(requiresManagerApproval(role, limit + 1)).toBe(true);
    }

    for (const unlimitedRole of ['admin', 'pm', 'finance', 'field', 'manager', 'dispatcher', 'viewer'] as RoleKey[]) {
      expect(roleSpendingLimitSek(unlimitedRole)).toBe(Infinity);
      expect(requiresManagerApproval(unlimitedRole, 9_999_999)).toBe(false);
    }

    expect(roleSpendingLimitSek(null)).toBe(Infinity);
    expect(requiresManagerApproval(undefined, 500_000)).toBe(false);
  });
});

describe('Ägarisolering för vårdpersonal (isOwnWorkOrder)', () => {
  const careUser = makeUser('care_staff', {
    id: 'u-care-1',
    username: 'sara.vard',
    name: 'Sara Andersson',
    email: 'sara.andersson@example.invalid',
  });

  const baseWo: Pick<WorkOrder, 'createdByUserId' | 'orderedBy' | 'reporterName' | 'assignedTo' | 'involved'> = {
    createdByUserId: 'u-other',
    orderedBy: 'Annan Beställare',
    reporterName: 'Annan Anmälare',
    assignedTo: 'Tekniker',
    involved: [],
  };

  it('nekar främmande ärenden men tillåter träff på id, namn, användarnamn, e-post eller involved (skiftlägesokänsligt)', () => {
    expect(isOwnWorkOrder(careUser, baseWo)).toBe(false);
    expect(isOwnWorkOrder(careUser, { ...baseWo, createdByUserId: 'u-care-1' })).toBe(true);
    expect(isOwnWorkOrder(careUser, { ...baseWo, orderedBy: '  sara andersson  ' })).toBe(true);
    expect(isOwnWorkOrder(careUser, { ...baseWo, reporterName: 'SARA.ANDERSSON@example.invalid' })).toBe(true);
    expect(isOwnWorkOrder(careUser, { ...baseWo, assignedTo: 'sara.vard' })).toBe(true);
    expect(isOwnWorkOrder(careUser, { ...baseWo, involved: ['Någon Annan', 'Sara Andersson'] })).toBe(true);
  });

  it('alla övriga 9 roller ser samtliga ärenden via isOwnWorkOrder', () => {
    for (const role of ALL_ROLES.filter((r) => r !== 'care_staff')) {
      expect(isOwnWorkOrder(makeUser(role), baseWo)).toBe(true);
    }
  });
});

describe('MemoryDriver-paritet: låsta ärenden, portal-komplettering och nyhetsmålgrupp', () => {
  it('hindrar redigering och portal-komplettering av låsta ärenden tills admin låser upp', () => {
    const existingProps = memoryDriver.getProperties();
    const { id: _id, createdAt: _ca, updatedAt: _ua, ...propPayload } = mkProperty({
      name: 'Testfastighet Låsning',
      objectNo: 'TST-LOCK',
    });
    const prop = existingProps[0] || memoryDriver.createProperty(propPayload);

    const created = memoryDriver.createWorkOrder({
      propertyId: prop.id,
      title: 'Testärende låsning',
      description: 'Ursprunglig beskrivning',
      priority: 2,
    });

    // Stängning blockerar portal-komplettering, och låsning blockerar redigering
    const closed = memoryDriver.updateWorkOrder(created.id, { status: 'Stängd' });
    expect(closed.status).toBe('Stängd');
    expect(() =>
      memoryDriver.appendPortalWorkOrder(created.id, {
        comment: 'Komplettering på stängt ärende',
        reporterName: 'Kund',
      })
    ).toThrow(/låst|stängt/i);

    const locked = memoryDriver.updateWorkOrder(created.id, { locked: true });
    expect(locked.locked).toBe(true);

    // Direkt uppdatering ska blockeras när ärendet är låst
    expect(() => memoryDriver.updateWorkOrder(created.id, { title: 'Försök ändra låst' })).toThrow(/låst/i);

    // Upplåsning öppnar för ändring igen
    const unlocked = memoryDriver.unlockWorkOrder(created.id, 'Admin Test');
    expect(unlocked.locked).toBe(false);
    const updated = memoryDriver.updateWorkOrder(created.id, { status: 'Pågår', title: 'Öppnat igen' });
    expect(updated.title).toBe('Öppnat igen');

    // Portal-komplettering ignorerar för stora bilagor men sparar kommentar och normala bilagor
    const appended = memoryDriver.appendPortalWorkOrder(created.id, {
      comment: 'Ny info från kund',
      reporterName: 'Verksamhet',
      attachments: [
        {
          fileName: 'huge.bin',
          mimeType: 'application/octet-stream',
          fileSizeBytes: 99 * 1024 * 1024,
          dataUrl: 'data:application/octet-stream;base64,AA==',
        },
        {
          fileName: 'ok.jpg',
          mimeType: 'image/jpeg',
          fileSizeBytes: 120,
          dataUrl: 'data:image/jpeg;base64,AA==',
        },
      ],
    });
    expect(appended.logs.some((entry) => entry.text.includes('Ny info från kund'))).toBe(true);
    const woAtts = memoryDriver.getAttachments('workorder', created.id);
    expect(woAtts.some((a) => a.fileName === 'huge.bin')).toBe(false);
    expect(woAtts.some((a) => a.fileName === 'ok.jpg')).toBe(true);

    memoryDriver.deleteWorkOrder(created.id);
  });

  it('filtrerar nyheter efter rollmålgrupp och sorterar fastnålade först', () => {
    const nField = memoryDriver.createNews({
      title: 'Endast fälttekniker',
      text: 'Teknisk driftinfo',
      audience: ['field'],
      pinned: false,
    });
    const nPinned = memoryDriver.createNews({
      title: 'Fastnålad för alla',
      text: 'Viktigt meddelande',
      audience: [],
      pinned: true,
    });

    const fieldNews = memoryDriver.getNews('field');
    const viewerNews = memoryDriver.getNews('viewer');

    expect(fieldNews.some((n) => n.id === nField.id)).toBe(true);
    expect(viewerNews.some((n) => n.id === nField.id)).toBe(false);
    expect(viewerNews[0]?.id).toBe(nPinned.id);

    memoryDriver.deleteNews(nField.id);
    memoryDriver.deleteNews(nPinned.id);
  });
});

describe('Formaterare och datumhjälpare (kantfall)', () => {
  it('hanterar NaN, Infinity, noll, negativa belopp och miljonbelopp säkert', () => {
    expect(formatSEK(Number.NaN)).toMatch(/0\s*kr/);
    expect(formatSEK(Infinity)).toMatch(/0\s*kr/);
    expect(formatSEK(12500)).toMatch(/12\s*500\s*kr/);

    expect(formatMkr(Number.NaN)).toMatch(/0\s*kr/);
    expect(formatMkr(2_500_000)).toBe('2,50 Mkr');
    expect(formatMkr(-1_250_000)).toBe('-1,25 Mkr');
    expect(formatMkr(999_999)).toMatch(/999\s*999\s*kr/);

    expect(formatSignedSEK(500)).toMatch(/^\+500\s*kr$/);
    expect(formatSignedSEK(0)).toMatch(/^0\s*kr$/);
    expect(formatSignedSEK(-500)).toMatch(/500\s*kr$/);
    expect(formatSignedSEK(Number.NaN)).toMatch(/^0\s*kr$/);
  });

  it('hanterar tomma, null och ogiltiga datum utan att returnera NaN', () => {
    expect(formatDate(undefined)).toBe('–');
    expect(formatDate(null)).toBe('–');
    expect(formatDate('')).toBe('–');
    expect(formatDate('inte-ett-datum')).toBe('inte-ett-datum');
    expect(formatDate('2026-11-14')).toMatch(/2026/);

    expect(dayDiff('2026-11-10', '2026-11-14')).toBe(4);
    expect(dayDiff('2026-11-14', '2026-11-10')).toBe(-4);
    expect(dayDiff('', '2026-11-14')).toBe(0);
    expect(dayDiff('ogiltigt', '2026-11-14')).toBe(0);
  });
});
