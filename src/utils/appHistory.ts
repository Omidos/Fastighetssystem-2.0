import type { AppView, EconomySubTab, LokalSection, ProjectSection, SettingsSubTab } from '../components/Navbar.tsx';
import type { AdminToolsTab } from '../components/DatabaseTableToolView.tsx';

export interface AppNavSnapshot {
  view: AppView;
  lokalSection: LokalSection;
  economySection: EconomySubTab;
  projectSection: ProjectSection;
  settingsSubTab: SettingsSubTab;
  adminToolsTab: AdminToolsTab;
  selectedProjectId: string | null;
}

export interface AppHistoryState {
  fastighetNav: AppNavSnapshot;
  fastighetIndex: number;
}

export function navSnapshotKey(s: AppNavSnapshot): string {
  return [
    s.view,
    s.lokalSection,
    s.economySection,
    s.projectSection,
    s.settingsSubTab,
    s.adminToolsTab,
    s.selectedProjectId ?? '',
  ].join('|');
}

export function isAppHistoryState(state: unknown): state is AppHistoryState {
  if (!state || typeof state !== 'object') return false;
  const candidate = state as Partial<AppHistoryState>;
  return (
    typeof candidate.fastighetIndex === 'number' &&
    Boolean(candidate.fastighetNav) &&
    typeof candidate.fastighetNav === 'object' &&
    typeof candidate.fastighetNav.view === 'string'
  );
}

export function resolveBackFallback(current: AppNavSnapshot, startView: AppView): AppNavSnapshot {
  if (current.selectedProjectId) {
    return { ...current, selectedProjectId: null };
  }
  if (current.view !== startView) {
    return {
      view: startView,
      lokalSection: 'list',
      economySection: 'ledger',
      projectSection: 'portfolio',
      settingsSubTab: 'appearance',
      adminToolsTab: 'tables',
      selectedProjectId: null,
    };
  }
  return {
    view: startView,
    lokalSection: 'list',
    economySection: 'ledger',
    projectSection: 'portfolio',
    settingsSubTab: 'appearance',
    adminToolsTab: 'tables',
    selectedProjectId: null,
  };
}
