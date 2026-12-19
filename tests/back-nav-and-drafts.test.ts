import { describe, expect, it } from 'vitest';
import { isAppHistoryState, navSnapshotKey, resolveBackFallback, type AppNavSnapshot } from '../src/utils/appHistory.ts';
import { clearFormDraft, draftStorageKey, loadFormDraft, saveFormDraft } from '../src/utils/formDrafts.ts';

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

describe('In-app Back navigation helpers', () => {
  const base: AppNavSnapshot = {
    view: 'projects',
    lokalSection: 'list',
    economySection: 'ledger',
    projectSection: 'portfolio',
    settingsSubTab: 'appearance',
    adminToolsTab: 'tables',
    selectedProjectId: 'prj-1',
  };

  it('recognizes valid app history state and deduplicates keys', () => {
    expect(isAppHistoryState({ fastighetNav: base, fastighetIndex: 2 })).toBe(true);
    expect(isAppHistoryState(null)).toBe(false);
    expect(navSnapshotKey(base)).toBe(navSnapshotKey({ ...base }));
    expect(navSnapshotKey(base)).not.toBe(navSnapshotKey({ ...base, selectedProjectId: null }));
  });

  it('falls back safely inside the app when no prior history exists', () => {
    const closeProject = resolveBackFallback(base, 'dashboard');
    expect(closeProject.selectedProjectId).toBeNull();
    expect(closeProject.view).toBe('projects');

    const backToStart = resolveBackFallback(closeProject, 'dashboard');
    expect(backToStart.view).toBe('dashboard');
  });
});

describe('Scoped form draft recovery (without PWA)', () => {
  it('saves, restores, scopes by view and record ID, and clears on save/discard', () => {
    const store = memoryStorage();
    expect(draftStorageKey('workorder-create', 'new')).toBe('fastighet:form-draft:workorder-create:new');

    // Empty drafts are ignored
    expect(saveFormDraft('workorder-create', 'new', { title: '   ', desc: '' }, store)).toBe(false);
    expect(loadFormDraft('workorder-create', 'new', store)).toBeNull();

    // Meaningful draft is persisted and restored
    expect(saveFormDraft('workorder-create', 'new', { title: 'Exempelfel belysning', desc: 'Entré plan 1' }, store)).toBe(true);
    const loaded = loadFormDraft<{ title: string; desc: string }>('workorder-create', 'new', store);
    expect(loaded?.data.title).toBe('Exempelfel belysning');

    // Scoped separately from project drafts
    expect(loadFormDraft('project-create', 'new', store)).toBeNull();

    // Cleared on save or discard
    clearFormDraft('workorder-create', 'new', store);
    expect(loadFormDraft('workorder-create', 'new', store)).toBeNull();
  });
});
