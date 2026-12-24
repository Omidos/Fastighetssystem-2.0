import { describe, expect, it } from 'vitest';
import { dropOverview, moveOverview, normalizeOverview, overviewCards, OVERVIEW_CARDS, OVERVIEW_LABELS } from './overviewLayout.ts';
import { applyUserProfileUpdate } from './userProfileMerge.ts';

describe('overview layout', () => {
  it('starts in two independent stacks', () => {
    const start = normalizeOverview();
    expect(overviewCards(start, 'left')).toEqual(['news', 'workorders']);
    expect(overviewCards(start, 'right')).toEqual(['todo', 'projects']);
  });
  it('normalizes known older keys without losing new cards', () => {
    const old = normalizeOverview({ order: ['myProjects', 'custom', 'myProjects'], hidden: ['workorders'] });
    expect(overviewCards(old, 'right')).toEqual(['projects', 'todo']);
    expect(overviewCards(old, 'left')).toEqual(['news']);
  });
  it('moves cards within their own column and leaves the other column intact', () => {
    const moved = moveOverview(normalizeOverview(), 'workorders', -1);
    expect(overviewCards(moved, 'left')).toEqual(['workorders', 'news']);
    expect(overviewCards(moved, 'right')).toEqual(['todo', 'projects']);
  });
  it('saves placement and visibility through the same normalizer used on the server', () => {
    const prefs = { ...normalizeOverview(), columns: { todo: 'left', rogue: 'right' } as const, hidden: ['news'] as const };
    const merged = applyUserProfileUpdate({ focus: 'Test' }, { dashPrefs: { ...prefs, hidden: [...prefs.hidden] } });
    expect(merged.focus).toBe('Test');
    expect(merged.dashPrefs?.columns).toEqual({ todo: 'left' });
    expect(overviewCards(normalizeOverview(merged.dashPrefs), 'left')).toEqual(['todo', 'workorders']);
  });
  it('drags after an anchor, between columns, and appends to an empty column', () => {
    const start = normalizeOverview();
    const right = dropOverview(start, 'workorders', { column: 'right', anchor: 'todo', after: true });
    expect(overviewCards(right, 'left')).toEqual(['news']);
    expect(overviewCards(right, 'right')).toEqual(['todo', 'workorders', 'projects']);
    const reordered = dropOverview(right, 'projects', { column: 'right', anchor: 'todo' });
    expect(overviewCards(reordered, 'right')).toEqual(['projects', 'todo', 'workorders']);
    const empty = dropOverview(reordered, 'news', { column: 'right' });
    expect(overviewCards(empty, 'left')).toEqual([]);
    const refilled = dropOverview(empty, 'todo', { column: 'left' });
    expect(overviewCards(refilled, 'left')).toEqual(['todo']);
  });
  it('round-trips valid card sizes without losing other preferences or legacy values', () => {
    const old = { order: [], hidden: [], sizes: { tasks: 'small' as const, projects: 'wide' as const } };
    expect(normalizeOverview(old).sizes).toMatchObject({ news: 'medium', todo: 'small', workorders: 'medium', projects: 'medium' });
    const merged = applyUserProfileUpdate({ dashPrefs: old }, {
      dashPrefs: { ...old, ...normalizeOverview(old), quickTiles: ['example'], sizes: { ...old.sizes, todo: 'tall', news: 'small' } },
    });
    expect(normalizeOverview(merged.dashPrefs).sizes).toMatchObject({ news: 'small', todo: 'tall', workorders: 'medium', projects: 'medium' });
    expect(merged.dashPrefs?.quickTiles).toEqual(['example']);
  });
  it('honors explicit medium for every card, including the optional demo card', () => {
    const sizes = Object.fromEntries(OVERVIEW_CARDS.map(card => [card, 'medium' as const]));
    const prefs = { order: [...OVERVIEW_CARDS], hidden: [], sizes };
    const merged = applyUserProfileUpdate({}, { dashPrefs: prefs });
    expect(normalizeOverview(merged.dashPrefs).sizes).toEqual(sizes);
    expect(normalizeOverview().sizes.ramImport).toBe('small');
  });
  it('registry is the whole overview: every card labelled, unknown/future cards ignored', () => {
    expect(OVERVIEW_CARDS).toEqual(Object.keys(OVERVIEW_LABELS));
    // Fastighetshjälpen är borttagen från översikten — sparade gamla val ignoreras
    const layout = normalizeOverview({ order: ['fastighetshjalpen', 'ramImport', 'news'], hidden: ['ramImport'] });
    expect(layout.order).toEqual(['ramImport', 'news', 'todo', 'workorders', 'projects']);
    expect(layout.hidden).toEqual(['ramImport']);
    // Frivillig widget avstängd som standard, inga banners
    expect(normalizeOverview().hidden).toEqual(['ramImport']);
    expect(overviewCards(normalizeOverview(), 'right')).toEqual(['todo', 'projects']);
  });
  it('cannot move into an unavailable card', () => {
    const initial = normalizeOverview();
    expect(moveOverview(initial, 'news', 1, (card) => card !== 'workorders')).toBe(initial);
  });
});
