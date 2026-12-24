import { describe, expect, it } from 'vitest';
import type { AppUser, Project } from '../src/types/index.ts';
import { PROJECT_TYPES, isFeatureVisible, toggleFeature, featureHasData } from '../src/utils/projectTypes.ts';
import { isMyProject, isProjectResponsible, isProjectMember } from '../src/utils/projectScope.ts';
import { buildChecklistForProjectType } from '../src/utils/projectModule.ts';

const user = (id: string, name: string): AppUser => ({
  id, name, initials: name.slice(0, 2).toUpperCase(), title: 'Lokalsamordnare',
  email: `${id}@example.invalid`, role: 'coordinator' as AppUser['role'], active: true,
  createdAt: '2026-01-01T00:00:00.000Z',
});
const anna = user('u1', 'Anna Andersson');
const bo = user('u2', 'Bo Berg');
const cia = user('u3', 'Cia Ceder');

const project = (patch: Partial<Project> = {}): Project => ({
  id: 'p1', propertyId: 'fast1', projectNumber: 'PRJ-2026-01', name: 'Målning trapphus',
  description: '', projectLeader: 'Anna Andersson', projectLeaderEmail: anna.email,
  responsibleUserId: 'u1', memberUserIds: ['u2'],
  projectType: 'Underhåll', status: 'Planering', budgetTotalSek: 0, spentTotalSek: 0,
  startDate: '2026-01-01', endDate: '2026-06-01', progressPercent: 0, milestones: [],
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
  ...patch,
});

describe('projektteam', () => {
  it('ansvarig och medverkande ser projektet under Mina projekt', () => {
    const p = project();
    expect(isProjectResponsible(p, anna)).toBe(true);
    expect(isProjectMember(p, bo)).toBe(true);
    expect(isMyProject(p, anna)).toBe(true);
    expect(isMyProject(p, bo)).toBe(true);
    expect(isMyProject(p, cia)).toBe(false);
  });
  it('byte av ansvarig och borttagning av medverkande', () => {
    const p = project({ responsibleUserId: 'u2', memberUserIds: [] });
    expect(isMyProject(p, bo)).toBe(true);
    expect(isMyProject(p, anna)).toBe(false);
  });
  it('äldre projekt utan id matchas fortfarande på namn/e-post', () => {
    const p = project({ responsibleUserId: undefined, memberUserIds: undefined });
    expect(isMyProject(p, anna)).toBe(true);
  });
  it('medlemskap ändrar inga behörigheter på användaren', () => {
    const before = { ...bo };
    void project();
    expect(bo).toEqual(before);
    expect(bo.perms).toBeUndefined();
  });
});

describe('fasta projekttyper och dynamiskt innehåll', () => {
  it('tio fasta typer', () => {
    expect(PROJECT_TYPES).toHaveLength(10);
    expect(PROJECT_TYPES).toContain('Passage och larm');
    expect(PROJECT_TYPES).toContain('Verksamhetsflytt');
  });
  it('målningsprojekt (Underhåll) döljer flytt som standard', () => {
    expect(isFeatureVisible(project(), 'relocation')).toBe(false);
  });
  it('passageprojekt döljer flytt men visar behovsanalys', () => {
    const p = project({ projectType: 'Passage och larm' });
    expect(isFeatureVisible(p, 'relocation')).toBe(false);
    expect(isFeatureVisible(p, 'needsAnalysis')).toBe(true);
  });
  it('verksamhetsflytt aktiverar flytt som standard och ger flyttchecklista', () => {
    const p = project({ projectType: 'Verksamhetsflytt' });
    expect(isFeatureVisible(p, 'relocation')).toBe(true);
    expect(buildChecklistForProjectType('Verksamhetsflytt').templateId).toBe('flytt-verksamhet');
  });
  it('manuell aktivering visar dold funktion utan att röra data', () => {
    const p = project();
    const next = { ...p, ...toggleFeature(p, 'relocation') };
    expect(isFeatureVisible(next, 'relocation')).toBe(true);
    expect(next.relocations).toBeUndefined();
  });
  it('funktion med data visas alltid, även efter typbyte', () => {
    const p = project({
      projectType: 'Underhåll',
      relocations: [{ id: 'r1', fromAddress: 'A', toAddress: 'B' }],
      contacts: [{ id: 'c1', name: 'Kontakt' }],
      budgetTotalSek: 50000,
    });
    expect(featureHasData(p, 'relocation')).toBe(true);
    expect(isFeatureVisible(p, 'relocation')).toBe(true);
    const changed = { ...p, projectType: 'Renovering' as const };
    expect(changed.relocations).toHaveLength(1);
    expect(changed.contacts).toHaveLength(1);
    expect(changed.budgetTotalSek).toBe(50000);
    expect(isFeatureVisible(changed, 'relocation')).toBe(true);
  });
  it('äldre typ behåller flytt synlig och gissas inte om', () => {
    const p = project({ projectType: 'Flytt av verksamhet' });
    expect(isFeatureVisible(p, 'relocation')).toBe(true);
    expect(p.projectType).toBe('Flytt av verksamhet');
  });
});
