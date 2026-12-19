import { describe, expect, it } from 'vitest';
import type { PlannedAction, Project } from '../types/index.ts';
import { importedWheelYear, mapLiveProjectsToWheelItems, summarizeWheelSchedule, transformExcelRowsToWheelItems } from './annualWheelPortfolio.ts';

const row = (id: string, startDate: string, endDate: string, more: Partial<Project> = {}) => ({
  id, name: id, projectNumber: id, startDate, endDate, milestones: [], createdAt: '2026-01-01', ...more,
}) as Project;
const action = (id: string, year: number, month: number, status: PlannedAction['status'] = 'Planerad') =>
  ({ id, year, month, status }) as PlannedAction;

describe('Årshjul', () => {
  it('shows only projects in the right year, while retaining undated current projects outside the schedule', () => {
    const projects = [
      row('last-year', '2025-01-02', '2025-02-14'),
      row('spans', '2026-12-01', '2027-01-15'),
      row('unscheduled', '', ''),
      row('archived', '2026-05-01', '2026-06-01', { archived: true }),
    ];
    expect(mapLiveProjectsToWheelItems(projects, [], 2025).map(p => [p.id, p.months])).toEqual([['last-year', ['Januari', 'Februari']]]);
    expect(mapLiveProjectsToWheelItems(projects, [], 2026).map(p => [p.id, p.months])).toEqual([['spans', ['December']], ['unscheduled', []]]);
    expect(mapLiveProjectsToWheelItems(projects, [], 2027).map(p => [p.id, p.months])).toEqual([['spans', ['Januari']]]);
  });

  it('keeps schedule totals, months and quarters consistent without counting a project twice within a quarter', () => {
    const projects = mapLiveProjectsToWheelItems([
      row('across-quarters', '2026-03-01', '2026-05-05'), row('no-dates', '', ''),
    ], [], 2026);
    const data = summarizeWheelSchedule(projects, [
      action('q2', 2026, 4, 'Klar'), action('q4', 2026, 11),
      action('wrong-year', 2025, 1), action('bad-month', 2026, 13),
    ], 2026);
    expect(data.total).toBe(3);
    expect(data.quarters).toEqual([1, 2, 0, 1]);
    expect(data.months[0]).toEqual({projects: 0, actions: 0, done: 0});
    expect(data.months[3]).toEqual({projects: 1, actions: 1, done: 1});
  });

  it('counts recurring months in each relevant month, but only once per quarter and year', () => {
    const repeated = { ...action('repeat', 2026, 1), months: [1, 2, 2, 9, 18] };
    const data = summarizeWheelSchedule([], [repeated], 2026);
    expect(data.total).toBe(1);
    expect(data.quarters).toEqual([1, 0, 1, 0]);
    expect(data.months.map(m => m.actions)).toEqual([1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]);
  });

  it('preserves imported legacy rows with the original 2026 workbook and uses the selected budget year for new rows', () => {
    expect(importedWheelYear({})).toBe(2026);
    const [item] = transformExcelRowsToWheelItems([{
      'Vad ska göras': 'Fiktiv kontroll', 'Budget 2026 (tkr)': 100, 'Budget 2027 (tkr)': 175,
    }], 2027);
    expect(item.budget_tkr).toBe(175);
    expect(importedWheelYear(item)).toBe(2027);
    expect(transformExcelRowsToWheelItems([{
      'Vad ska göras': 'Fiktiv kontroll', 'Budget 2026 (tkr)': 100,
    }], 2027)[0].budget_tkr).toBe(0);
  });
});
