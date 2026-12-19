import { describe, expect, it } from 'vitest';
import type { Property, WorkOrder } from '../src/types/index.ts';
import {
  addDaysIso,
  calculateTenYearRentProjection,
  classifyPurchase,
  findDuplicateWorkOrders,
  formatDistanceSv,
  generateCustomerTrackToken,
  haversineMeters,
  INVEST_LIMIT_SEK,
  rankNearestProperties,
  suggestCostResponsibility,
  woDueDate,
} from '../src/utils/fastighetDomain.ts';
import {
  canAccess,
  canDeleteWorkOrder,
  canManageAbsences,
  canManageNews,
  requiresManagerApproval,
} from '../src/utils/permissions.ts';
import { applyUserProfileUpdate } from '../src/utils/userProfileMerge.ts';
import { nextAttachmentVersion, normalizeFolderPath } from '../src/utils/attachmentUtils.ts';
import { mkProperty, mkUser } from './helpers.ts';

describe('FASTIGHETSSYSTEM-domänregler (ekonomi, SLA, dubbletter, karta, behörigheter, profil)', () => {
  it('klassificerar inköp enligt 25 000 kr-regeln (drift vs invest)', () => {
    expect(INVEST_LIMIT_SEK).toBe(25000);
    expect(classifyPurchase({ source: 'manual', isNew: true, singleInvoice: true, amountSek: 10000 })).toBe('drift');
    expect(classifyPurchase({ source: 'manual', isNew: false, singleInvoice: true, amountSek: 30000 })).toBe('drift');
    expect(classifyPurchase({ source: 'manual', isNew: true, singleInvoice: false, amountSek: 30000 })).toBe('drift');
    expect(classifyPurchase({ source: 'manual', isNew: true, singleInvoice: true, amountSek: 30000 })).toBe('invest');
    expect(classifyPurchase({ source: 'project', isNew: false, singleInvoice: false, amountSek: 5000 })).toBe('invest');
    expect(classifyPurchase({ source: 'manual', isNew: true, singleInvoice: true, amountSek: 30000, categoryManual: 'drift' })).toBe('drift');
  });

  it('beräknar 10-årig hyresprognos med indexuppräkning för fastighet', () => {
    const prop: Property = mkProperty({
      id: 'p-rent',
      name: 'Hyresfastighet',
      address: 'Gata 1',
      areaSqm: 500,
      totalAreaM2: 500,
      baseRentYearSek: 1_000_000,
      indexClausePercent: 100,
    });
    const projection = calculateTenYearRentProjection(prop, [2, 3], 2026);
    expect(projection.rows).toHaveLength(11); // år 0..10
    expect(projection.rows[0].calendarYear).toBe(2026);
    expect(projection.rows[0].totalsByRate[2].annualSek).toBe(1_000_000);
    expect(projection.rows[1].totalsByRate[2].annualSek).toBe(1_020_000);
    expect(projection.rows[10].calendarYear).toBe(2036);
    expect(projection.tenYearDiffByRate[3]).toBeGreaterThan(projection.tenYearDiffByRate[2]);
  });

  it('beräknar SLA-förfallodatum efter prioritet och lägger till dagar korrekt', () => {
    expect(addDaysIso('2026-11-20', 7)).toBe('2026-11-27');
    expect(woDueDate({ priority: 1, createdAt: '2026-11-20', dueDate: '' })).toBe('2026-11-22');
    expect(woDueDate({ priority: 2, createdAt: '2026-11-20', dueDate: '' })).toBe('2026-11-27');
    expect(woDueDate({ priority: 3, createdAt: '2026-11-20', dueDate: '' })).toBe('2026-12-04');
    expect(woDueDate({ priority: 1, createdAt: '2026-11-20', dueDate: '2026-12-15' })).toBe('2026-12-15');
  });

  it('föreslår kostnadsansvar utifrån felkategori', () => {
    expect(suggestCostResponsibility('VVS')).toBe('landlord');
    expect(suggestCostResponsibility('Ventilation (OVK)')).toBe('landlord');
    expect(suggestCostResponsibility('IT & Datorer')).toBe('fastighet');
    expect(suggestCostResponsibility('Vitvaror & Kök')).toBe('fastighet');
  });

  it('hittar sannolika dubblettärenden på samma fastighet och kategori/plan', () => {
    const openWo: WorkOrder = {
      id: 'wo-1',
      caseNo: 'ÄR-2026-101',
      propertyId: 'p1',
      title: 'Dörrautomatik huvudentré öppnar inte',
      description: 'Huvudentrén fastnar',
      faultCategory: 'Dörrautomatik',
      floor: 'Plan 1',
      priority: 1,
      type: 'Felanmälan',
      status: 'Pågår',
      costResponsibility: 'landlord',
      kstl: '4001',
      assignedTo: 'Sara',
      orderedBy: 'Kalle',
      dueDate: '2026-11-25',
      costSek: 0,
      checklist: [],
      logs: [],
      orders: [],
      createdAt: '2026-11-20',
      updatedAt: '2026-11-20',
    };
    const closedWo: WorkOrder = { ...openWo, id: 'wo-2', status: 'Klart' };

    const matches = findDuplicateWorkOrders({
      workorders: [openWo, closedWo],
      propertyId: 'p1',
      floor: 'Plan 1',
      faultCategory: 'Dörrautomatik',
      title: 'Huvudentré dörrautomatik trasig',
      nowMs: Date.parse('2026-11-21T12:00:00Z'),
    });
    expect(matches.map((m) => m.id)).toEqual(['wo-1']);
  });

  it('beräknar geografiskt avstånd och rangordnar närmaste fastigheter', () => {
    const props: Property[] = [
      mkProperty({ id: 'p-far', name: 'Långt bort', address: 'A', facilityType: 'Kontor & Administration', lat: 55.65, lng: 13.05 }),
      mkProperty({ id: 'p-near', name: 'Nära', address: 'B', facilityType: 'Kontor & Administration', lat: 55.605, lng: 13.003 }),
      mkProperty({ id: 'p-none', name: 'Saknar koordinater', address: 'C', facilityType: 'Kontor & Administration' }),
    ];
    expect(haversineMeters(55.605, 13.003, 55.605, 13.003)).toBe(0);
    expect(formatDistanceSv(420)).toBe('420 m');
    expect(formatDistanceSv(1700)).toBe('1,7 km');

    const ranked = rankNearestProperties(55.604, 13.002, props);
    expect(ranked.map((r) => r.property.id)).toEqual(['p-near', 'p-far']);
  });

  it('genererar unika spårningstokens utifrån ärendenummer', () => {
    const t1 = generateCustomerTrackToken('ÄR-2026-101');
    const t2 = generateCustomerTrackToken('ÄR-2026-101');
    expect(t1).toBeTruthy();
    expect(t1.length).toBeGreaterThanOrEqual(8);
    expect(t1).not.toBe(t2);
  });

  it('kontrollerar rollbehörigheter för radering av ärenden, nyheter, frånvaro och chefsattest', () => {
    const admin = mkUser('admin');
    const coord = mkUser('coordinator');
    const field = mkUser('field');
    const care = mkUser('care_staff');

    expect(canDeleteWorkOrder(admin)).toBe(true);
    expect(canDeleteWorkOrder(coord)).toBe(false);
    expect(canDeleteWorkOrder(field)).toBe(false);
    expect(canDeleteWorkOrder(care)).toBe(false);

    expect(canManageNews(admin)).toBe(true);
    expect(canManageNews(care)).toBe(false);

    expect(canManageAbsences(admin)).toBe(true);
    expect(canManageAbsences(coord)).toBe(true);
    expect(canManageAbsences(care)).toBe(false);

    expect(requiresManagerApproval('janitor', 6000)).toBe(true);
    expect(requiresManagerApproval('janitor', 4000)).toBe(false);
    expect(requiresManagerApproval('coordinator', 30000)).toBe(true);
    expect(requiresManagerApproval('admin', 30000)).toBe(false);
    expect(canAccess(admin, 'properties', 'edit')).toBe(true);
    expect(canAccess(care, 'economy', 'read')).toBe(false);
  });

  it('slår ihop användarprofiluppdateringar utan att tappa befintliga inställningar och sparade vyer', () => {
    const base = {
      focus: 'Drift',
      viewModes: { workorders: 'list', properties: 'cards' },
      woSavedViews: [
        { id: 'v1', name: 'Mina', subTab: 'list' as const, scope: 'open' as const, assignee: 'Anna', propertyId: 'all', search: '' },
      ],
    };
    const merged = applyUserProfileUpdate(base, {
      viewModes: { properties: null, economy: 'list' },
      duties: 'Passage och SBA',
    });
    expect(merged.focus).toBe('Drift');
    expect(merged.duties).toBe('Passage och SBA');
    expect(merged.viewModes).toEqual({ workorders: 'list', economy: 'list' });
    expect(merged.woSavedViews).toHaveLength(1);
  });

  it('normaliserar mappsökvägar och beräknar nästa bilageversion', () => {
    expect(normalizeFolderPath('/Ritningar//Plan 1/')).toBe('/Ritningar/Plan 1');
    expect(normalizeFolderPath('')).toBe('/');
    expect(nextAttachmentVersion(undefined)).toBe('2.0');
    expect(nextAttachmentVersion('2.0')).toBe('3.0');
  });

  it('rensar ogiltiga teman, migrerar äldre temanamn och bevarar glassEffect samt customTheme', () => {
    const ok = applyUserProfileUpdate(
      {},
      {
        appearance: {
          theme: 'excel',
          mode: 'light',
          density: 'kompakt',
          colorBlind: false,
          dyslexic: false,
          glassEffect: true,
          customTheme: {
            accent: '#005B82',
            topbarBg: '#005b82',
            sidebarBg: '#ffffff',
            pageBg: 'not-a-hex',
            radius: 'soft',
            glassStrength: 140,
          },
        },
      }
    );
    expect(ok.appearance?.theme).toBe('excel');
    expect(ok.appearance?.glassEffect).toBe(true);
    expect(ok.appearance?.density).toBe('kompakt');
    expect(ok.appearance?.customTheme).toEqual({
      accent: '#005b82',
      topbarBg: '#005b82',
      sidebarBg: '#ffffff',
      radius: 'soft',
      glassStrength: 100,
    });

    const migrated = applyUserProfileUpdate(
      {},
      { appearance: { theme: 'plommon', mode: 'light', density: 'kompakt', colorBlind: false, dyslexic: false } }
    );
    expect(migrated.appearance?.theme).toBe('intranet');

    const bad = applyUserProfileUpdate(
      {},
      { appearance: { theme: 'okant' as never, mode: 'light', density: 'auto' as never, colorBlind: false, dyslexic: false } }
    );
    expect(bad.appearance?.theme).toBe('intranet');
    expect(bad.appearance?.density).toBe('kompakt');
  });

  it('begränsar sparade vyer i profilen till giltiga scope-värden', () => {
    const merged = applyUserProfileUpdate({}, {
      woSavedViews: [
        { id: 'v-bad', name: 'Test', subTab: 'list', scope: 'invalid' as never, assignee: 'all', propertyId: 'all', search: '', builtin: 'builtin:new' },
      ],
    });
    expect(merged.woSavedViews?.[0].scope).toBe('open');
    expect(merged.woSavedViews?.[0].builtin).toBe('builtin:new');
  });

  it('hanterar kolumnordningar och borttagning med null i profilen', () => {
    const res = applyUserProfileUpdate(
      { tableColOrders: { workorders: ['caseNo', 'title'], properties: ['name'] } },
      { tableColOrders: { properties: null, economy: ['date', 'amount'] } }
    );
    expect(res.tableColOrders).toEqual({ workorders: ['caseNo', 'title'], economy: ['date', 'amount'] });
  });

  it('saniterar dashPrefs och tar bort ogiltiga widgetstorlekar', () => {
    const res = applyUserProfileUpdate({}, {
      dashPrefs: {
        v: 2,
        order: ['kpi', 'wo'],
        hidden: ['news'],
        sizes: { kpi: 'wide', wo: 'giant' as never },
        quickTiles: ['nytt', 'nytt', 'fastigheter'],
      },
    });
    expect(res.dashPrefs?.sizes).toEqual({ kpi: 'wide' });
    expect(res.dashPrefs?.quickTiles).toEqual(['nytt', 'fastigheter']);
  });

  it('sätter tourDone endast första gången rundturen slutförs', () => {
    const first = applyUserProfileUpdate({}, { tour: true });
    expect(first.tourDone).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const second = applyUserProfileUpdate({ tourDone: '2026-01-01' }, { tour: true });
    expect(second.tourDone).toBe('2026-01-01');
  });

  it('begränsar sparade diagram i profilen och filtrerar bort ofullständiga poster', () => {
    const res = applyUserProfileUpdate({}, {
      savedCharts: [
        { id: 'c1', name: 'Ärenden per lokal', metric: 'count', groupBy: 'property', kind: 'bar' },
        { id: '', name: 'Ogiltig', metric: 'count', groupBy: 'property', kind: 'bar' },
      ],
    });
    expect(res.savedCharts).toHaveLength(1);
    expect(res.savedCharts?.[0].id).toBe('c1');
  });

  it('tillåter inaktiv användare ingen redigering i canDeleteWorkOrder och canManageAbsences', () => {
    const inactiveAdmin = mkUser('admin', { active: false });
    expect(canDeleteWorkOrder(inactiveAdmin)).toBe(false);
    expect(canManageAbsences(inactiveAdmin)).toBe(false);
  });
});
