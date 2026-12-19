import { describe, expect, it } from 'vitest';
import {
  buildAnnualReportSummary,
  exportAnnualReportPdf,
} from '../src/utils/pdfExport.ts';
import type {
  AnnualBudget,
  OutcomeData,
  PlannedAction,
  Project,
  Property,
  PurchaseItem,
} from '../src/types/index.ts';

const properties: Property[] = [
  {
    id: 'prop-1',
    name: 'Björkhagen Äldreboende',
    propertyCode: 'BJORK-1:1',
    address: 'Björkvägen 1',
    municipality: 'Helsingborg',
    totalAreaM2: 2400,
    areaSqm: 2400,
    facilityType: 'Särskilt boende (SÄBO)',
    landlord: 'Kommunfastigheter',
    objectNo: '101',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
  {
    id: 'prop-2',
    name: 'Solbacken Gruppboende',
    propertyCode: 'SOL-2:1',
    address: 'Solvägen 4',
    municipality: 'Helsingborg',
    totalAreaM2: 850,
    areaSqm: 850,
    facilityType: 'LSS-boende',
    landlord: 'Kommunfastigheter',
    objectNo: '102',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
  },
];

const projects: Project[] = [
  {
    id: 'prj-1',
    projectNumber: 'PRJ-2026-01',
    propertyId: 'prop-1',
    name: 'Byte passagesystem',
    projectType: 'Lokalanpassning',
    status: 'Genomförande',
    startDate: '2026-02-01',
    endDate: '2026-10-30',
    projectLeader: 'Karin Lindqvist',
    projectLeaderEmail: 'karin@example.invalid',
    budgetTotalSek: 500000,
    spentTotalSek: 220000,
    progressPercent: 60,
    description: 'Uppgradering av passagesystem',
    milestones: [],
    createdAt: '2026-01-15',
    updatedAt: '2026-06-01',
  },
  {
    id: 'prj-2',
    projectNumber: 'PRJ-2026-02',
    propertyId: 'prop-2',
    name: 'OVK och ventilation',
    projectType: 'Underhåll & OVK',
    status: 'Avslutat',
    startDate: '2025-11-01',
    endDate: '2026-04-15',
    projectLeader: 'Passagesamordnare',
    projectLeaderEmail: 'samordnare@example.invalid',
    budgetTotalSek: 200000,
    spentTotalSek: 180000,
    progressPercent: 100,
    description: 'Avslutat OVK-projekt',
    milestones: [],
    createdAt: '2025-10-15',
    updatedAt: '2026-04-16',
  },
  {
    id: 'prj-archived',
    projectNumber: 'PRJ-2026-99',
    propertyId: 'prop-1',
    name: 'Arkiverat projekt',
    projectType: 'Lokalanpassning',
    status: 'Avslutat',
    startDate: '2026-01-01',
    endDate: '2026-02-01',
    projectLeader: 'Karin Lindqvist',
    projectLeaderEmail: 'karin@example.invalid',
    budgetTotalSek: 999999,
    spentTotalSek: 999999,
    progressPercent: 100,
    description: '',
    milestones: [],
    createdAt: '2026-01-01',
    updatedAt: '2026-02-01',
    archived: true,
  },
  {
    id: 'prj-other-year',
    projectNumber: 'PRJ-2027-01',
    propertyId: 'prop-1',
    name: 'Framtida projekt',
    projectType: 'Nybyggnation',
    status: 'Planering',
    startDate: '2027-03-01',
    endDate: '2027-12-01',
    projectLeader: 'Karin Lindqvist',
    projectLeaderEmail: 'karin@example.invalid',
    budgetTotalSek: 400000,
    spentTotalSek: 0,
    progressPercent: 0,
    description: '',
    milestones: [],
    createdAt: '2026-11-01',
    updatedAt: '2026-11-01',
  },
];

const plannedActions: PlannedAction[] = [
  {
    id: 'act-2',
    year: 2026,
    month: 10,
    title: 'Slutbesiktning passagesystem',
    category: 'Projekt',
    propertyId: 'prop-1',
    projectId: 'prj-1',
    responsible: 'Karin Lindqvist',
    status: 'Planerad',
    autoWo: false,
    recurring: false,
  },
  {
    id: 'act-1',
    year: 2026,
    month: 2,
    title: 'SBA-rond Q1',
    category: 'SBA & Brandskydd',
    propertyId: 'prop-1',
    responsible: 'Passagesamordnare',
    status: 'Klar',
    autoWo: true,
    recurring: true,
  },
  {
    id: 'act-3',
    year: 2026,
    month: 5,
    title: 'OVK-uppföljning',
    category: 'Underhåll',
    propertyId: 'prop-2',
    responsible: 'Passagesamordnare',
    status: 'Pågår',
    autoWo: false,
    recurring: false,
  },
  {
    id: 'act-2027',
    year: 2027,
    month: 1,
    title: 'Nästa års rond',
    category: 'SBA & Brandskydd',
    propertyId: 'prop-1',
    responsible: 'Passagesamordnare',
    status: 'Planerad',
    autoWo: false,
    recurring: true,
  },
];

const purchases: PurchaseItem[] = [
  {
    id: 'pur-1',
    date: '2026-03-10',
    year: 2026,
    what: 'Passageläsare entré',
    orderedBy: 'Karin Lindqvist',
    verksamhet: 'Björkhagen Äldreboende',
    propertyId: 'prop-1',
    supplier: 'Lås & Säkerhet AB',
    amountSek: 45000,
    isNew: true,
    singleInvoice: true,
    category: 'invest',
    status: 'Fakturerat',
    source: 'manual',
  },
  {
    id: 'pur-2',
    date: '2026-04-02',
    year: 2026,
    what: 'Service dörrautomatik',
    orderedBy: 'Passagesamordnare',
    verksamhet: 'Solbacken Gruppboende',
    propertyId: 'prop-2',
    supplier: 'Dörrservice AB',
    amountSek: 12000,
    isNew: false,
    singleInvoice: true,
    category: 'drift',
    status: 'Klart',
    source: 'workorder',
  },
  {
    id: 'pur-archived',
    date: '2026-05-01',
    year: 2026,
    what: 'Makulerad order',
    orderedBy: 'Passagesamordnare',
    verksamhet: 'Solbacken Gruppboende',
    propertyId: 'prop-2',
    supplier: 'Dörrservice AB',
    amountSek: 80000,
    isNew: true,
    singleInvoice: true,
    category: 'invest',
    status: 'Planerat',
    source: 'manual',
    archived: true,
  },
  {
    id: 'pur-2027',
    date: '2027-01-12',
    year: 2027,
    what: 'Order 2027',
    orderedBy: 'Karin Lindqvist',
    verksamhet: 'Björkhagen Äldreboende',
    propertyId: 'prop-1',
    supplier: 'Lås & Säkerhet AB',
    amountSek: 30000,
    isNew: true,
    singleInvoice: true,
    category: 'invest',
    status: 'Beställt',
    source: 'manual',
  },
];

const budget: AnnualBudget = {
  year: 2026,
  driftBudgetSek: 100000,
  investBudgetSek: 200000,
};

const outcome: OutcomeData = {
  year: 2026,
  source: 'excel',
  period: '2026-09',
  month: 9,
  importedAt: '2026-10-01',
  importedBy: 'Karin Lindqvist',
  fileName: 'utfall-2026.xlsx',
  detail: { drift: '', invest: '' },
  budget: { driftTotalSek: 100000, investSek: 200000 },
  periods: [
    { period: '2026-01', month: 1, kind: 'drift', sek: 15000 },
    { period: '2026-02', month: 2, kind: 'invest', sek: 45000 },
    { period: '2026-02', month: 2, kind: 'capital', sek: 8000 },
  ],
  previous: [],
  names: { konto: {}, vht: {}, obj: {} },
  rows: [],
};

describe('Annual report PDF export', () => {
  it('aggregates projects, annual wheel, and economy accurately for the selected year', () => {
    const summary = buildAnnualReportSummary({
      year: 2026,
      projects,
      properties,
      plannedActions,
      purchases,
      budget,
      outcome,
      save: false,
    });

    // Economy
    expect(summary.economy.purchaseCount).toBe(2);
    expect(summary.economy.driftSpent).toBe(12000);
    expect(summary.economy.investSpent).toBe(45000);
    expect(summary.economy.totalSpent).toBe(57000);
    expect(summary.economy.driftRemaining).toBe(88000);
    expect(summary.economy.investRemaining).toBe(155000);
    expect(summary.economy.outcomeSummary).toEqual({
      period: '2026-09',
      driftSek: 15000,
      investSek: 45000,
      capitalSek: 8000,
    });

    // Projects (excludes archived & 2027-only)
    expect(summary.projects.total).toBe(2);
    expect(summary.projects.active).toBe(1);
    expect(summary.projects.completed).toBe(1);
    expect(summary.projects.avgProgress).toBe(80);
    expect(summary.projects.budgetTotal).toBe(700000);
    expect(summary.projects.spentTotal).toBe(400000);

    // Annual wheel (only 2026, sorted by month ascending)
    expect(summary.wheel.total).toBe(3);
    expect(summary.wheel.done).toBe(1);
    expect(summary.wheel.inProgress).toBe(1);
    expect(summary.wheel.planned).toBe(1);
    expect(summary.wheel.items.map((a) => a.month)).toEqual([2, 5, 10]);
    expect(summary.wheel.quarters.map((q) => `${q.label}:${q.done}/${q.total}`)).toEqual([
      'Q1:1/1',
      'Q2:0/1',
      'Q3:0/0',
      'Q4:0/1',
    ]);
  });

  it('generates a valid PDF document with all three sections and handles multi-page output', () => {
    const manyActions: PlannedAction[] = Array.from({ length: 45 }, (_, idx) => ({
      id: `bulk-${idx}`,
      year: 2026,
      month: (idx % 12) + 1,
      title: `Åtgärd ${idx + 1}`,
      category: 'SBA & Brandskydd',
      propertyId: 'prop-1',
      responsible: 'Passagesamordnare',
      status: idx % 2 === 0 ? 'Klar' : 'Planerad',
      autoWo: false,
      recurring: true,
    }));

    const doc = exportAnnualReportPdf({
      year: 2026,
      projects,
      properties,
      plannedActions: manyActions,
      purchases,
      budget,
      outcome,
      save: false,
    });

    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    const pdfOutput = doc.output('datauristring');
    expect(pdfOutput.startsWith('data:application/pdf;')).toBe(true);
  });

  it('handles empty datasets cleanly without throwing', () => {
    const doc = exportAnnualReportPdf({
      year: 2026,
      projects: [],
      properties: [],
      plannedActions: [],
      purchases: [],
      budget: { year: 2026, driftBudgetSek: 0, investBudgetSek: 0 },
      outcome: null,
      save: false,
    });

    expect(doc.getNumberOfPages()).toBe(1);
  });
});
