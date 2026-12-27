import { IconActionButton } from './components/IconActionButton';
import { PageSkeleton } from './components/SkeletonLoader.tsx';
import { lazy, startTransition, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AnnualBudget,
  AppNotification,
  AppUser,
  AppearanceConfig,
  AuthMode,
  BoundaryParty,
  BoundaryRule,
  EquipmentItem,
  Installation,
  KeyRecord,
  ModuleConfig,
  NewsItem,
  Occupancy,
  OutcomeData,
  PassageAlarmInventoryItem,
  PlannedAction,
  Project,
  ProjectDocument,
  ProjectMeeting,
  ProjectTask,
  ProjectTemplate,
  Property,
  PropertyDoc,
  PropertyLogEntry,
  PropertyOwner,
  PurchaseItem,
  Supplier,
  TodoItem,
  UserProfileUpdate,
  WorkOrder,
} from './types/index.ts';
import { exportAnnualReportPdf } from './utils/pdfExport.ts';
import {
  api,
  clearMemoryApiSession,
  ensureLocalReqsArchiveLoaded,
  setApiAuthToken,
  setApiSessionMode,
  setApiUserId,
} from './services/api.ts';
import { memoryDriver } from './services/memoryDriver.ts';
import { localFileDb } from './utils/localFileDb.ts';
import { ensureAutomaticDailyBackup } from './utils/omniIndexedDb.ts';
import { omniVault, VaultSnapshotState } from './utils/vault.ts';
import { DisconnectedDatabaseView } from './components/DisconnectedDatabaseView.tsx';
import { CustomerTrackPortal } from './components/CustomerTrackPortal.tsx';
import { LinkedReminderModal } from './components/LinkedReminderModal.tsx';
import { TaskReminderToast } from './components/TaskReminderToast.tsx';
import { TaskEditModal } from './components/TaskEditModal.tsx';
import {
  computeSnoozeIso,
  isTodoReminderDismissed,
  fireBrowserTaskReminder,
  isTodoReminderDue,
} from './utils/taskReminders.ts';
import {
  buildWorkOrderReminderSource, buildProjectReminderSource, buildPropertyReminderSource, buildActionReminderSource,
  buildReminderSourceKey, normalizeReminderSchedule, readTodoReminderRef, type LinkedReminderRef, type ReminderTodoSource,
} from './utils/reminderTodoSync.ts';
import {
  clearStandaloneSession,
  LoginGate,
  LoginGateAuthResult,
  PasswordChangeModal,
  saveStandaloneSession,
} from './components/LoginGate.tsx';
import {
  AppView,
  CreateActionKey,
  DeepNavTarget,
  EconomySubTab,
  LokalSection,
  Navbar,
  NAV_ITEMS,
  ProjectSection,
  SettingsSubTab,
  WorkspaceSidebar,
  canAccessView,
  getStartViewOptions,
  resolveStartView,
  isModuleKeyEnabled,
  isViewEnabled,
} from './components/Navbar.tsx';
import { DashboardOverview } from './components/DashboardOverview.tsx';
import { isDemoRuntime } from './utils/standaloneMode.ts';
import type { WorkorderSubTab } from './components/WorkorderManager.tsx';
import { CustomerPortal } from './components/CustomerPortal.tsx';
import { SupplierReportPortal } from './components/SupplierReportPortal.tsx';
import { KeyReceiptPortal } from './components/KeyReceiptPortal.tsx';
import { ProfileModal } from './components/ProfileModal.tsx';
import { GuidedTour } from './components/GuidedTour.tsx';
import { TOUR_CHAPTERS } from './utils/guidedTour.ts';
import { CreateProjectModal } from './components/CreateProjectModal.tsx';
import { ProjectTemplateManager } from './components/ProjectTemplateManager.tsx';
import { TeamsNotifyModal } from './components/TeamsNotifyModal.tsx';
import { GlobalSearchModal } from './components/GlobalSearchModal.tsx';



import { usePdfBatch } from './utils/usePdfBatch.ts';
import { approvedEmailsForOwner } from './utils/publicRoleContacts.ts';
import { DbConnectionGuardModal } from './components/DbConnectionGuardModal.tsx';
import { LocalFileDbSnapshot } from './utils/localFileDb.ts';
import type { AdminToolsTab } from './components/DatabaseTableToolView.tsx';
import {
  type AppNavSnapshot,
  isAppHistoryState,
  navSnapshotKey,
  resolveBackFallback,
} from './utils/appHistory.ts';
import { PageHelpModal } from './components/PageHelpModal.tsx';
import { HelpHintChip } from './components/HelpHintChip.tsx';
import { BugReportButton } from './components/BugReportButton.tsx';
import { loadStoredLanguage, resolveLanguage } from './i18n/index.ts';
import {
  applyAppearance,
  customThemeEquals,
  DEFAULT_APPEARANCE,
  loadAppearance,
  normalizeAppearance,
  saveAppearance,
} from './utils/themeTokens.ts';
import { applyUserProfileUpdate } from './utils/userProfileMerge.ts';
import { UserPrefsProvider } from './utils/userPrefsContext.tsx';
import { canAccess, canPurge } from './utils/permissions.ts';
import { PurgeAccess } from './components/PurgeAccess.tsx';
import { AlertTriangle, Loader2, Lock, RefreshCw, X } from 'lucide-react';
import { evaluateMaintenance } from './utils/maintenance.ts';

const WorkorderManager = lazy(() => import('./components/WorkorderManager.tsx').then(module => ({ default: module.WorkorderManager })));
const ProjectList = lazy(() => import('./components/ProjectList.tsx').then(module => ({ default: module.ProjectList })));
const ProjectDetail = lazy(() => import('./components/ProjectDetail.tsx').then(module => ({ default: module.ProjectDetail })));
const PropertyRegister = lazy(() => import('./components/PropertyRegister.tsx').then(module => ({ default: module.PropertyRegister })));
const EconomyDashboard = lazy(() => import('./components/EconomyDashboard.tsx').then(module => ({ default: module.EconomyDashboard })));
const PassageAlarmInventoryView = lazy(() => import('./components/PassageAlarmInventoryView.tsx').then(module => ({ default: module.PassageAlarmInventoryView })));
const ComponentRegisterView = lazy(() => import('./components/ComponentRegisterView.tsx').then(module => ({ default: module.ComponentRegisterView })));
const PrivacyScrubberView = lazy(() => import('./components/PrivacyScrubberView.tsx').then(module => ({ default: module.PrivacyScrubberView })));
const ModuleManager = lazy(() => import('./components/ModuleManager.tsx').then(module => ({ default: module.ModuleManager })));
const LbpView = lazy(() => import('./components/views/LbpView.tsx').then(module => ({ default: module.LbpView })));
const ReuseView = lazy(() => import('./components/ReuseView.tsx').then(module => ({ default: module.ReuseView })));
const GuidesView = lazy(() => import('./components/GuidesView.tsx').then(module => ({ default: module.GuidesView })));
const PresentationStudio = lazy(() => import('./components/PresentationStudio.tsx').then(module => ({ default: module.PresentationStudio })));
const DatabaseTableToolView = lazy(() => import('./components/DatabaseTableToolView.tsx').then(module => ({ default: module.DatabaseTableToolView })));

// Tillfällig RAM-import finns ENDAST i demo-bygget. I releasebygget är
// __FASTIGHET_DEMO_BUILD__ false och hela komponenten (inkl. SQLite-läsaren)
// tree-shakas bort ur artefakten.
declare const __FASTIGHET_DEMO_BUILD__: boolean;
const FastighetshjalpenInsightsPanel = lazy(() => import('./components/FastighetshjalpenPanels.tsx').then(module => ({ default: module.FastighetshjalpenInsightsPanel })));
const RamImportPanel = __FASTIGHET_DEMO_BUILD__
  ? lazy(() => import('./components/RamImportPanel.tsx').then(module => ({ default: module.RamImportPanel })))
  : null;

declare const __FASTIGHET_BUILD__: {
  version: string;
  revision: string;
  channel: string;
  changedAt: string;
};

// Point to the installed release, not to the moving Latest alias.
const buildReleaseTag = /^\d{4}\.\d{2}\.\d{2}-\d{4}$/.test(__FASTIGHET_BUILD__.version) &&
  __FASTIGHET_BUILD__.channel === `v${__FASTIGHET_BUILD__.version}`
  ? __FASTIGHET_BUILD__.channel : '';
const buildReleaseUrl = buildReleaseTag
  ? `https://github.com/Omidos/Fastighetssystem-2.0/releases/tag/${buildReleaseTag}` : '';

const buildChangedAt = __FASTIGHET_BUILD__.changedAt;
const buildChangedLabel = buildChangedAt
  ? new Intl.DateTimeFormat('sv-SE', {
      dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Stockholm',
    }).format(new Date(buildChangedAt))
  : 'okänt';


const FALLBACK_USER: AppUser = {
  id: 'usr-admin',
  name: 'Admin',
  username: 'admin',
  initials: 'AD',
  title: 'Systemadministratör',
  email: 'admin@example.invalid',
  role: 'admin',
  active: true,
  createdAt: '2025-01-01T00:00:00Z',
};

const emptyBudget = (year: number): AnnualBudget => ({ year, driftBudgetSek: 0, investBudgetSek: 0 });

const EMPTY_GUIDES: NonNullable<ModuleConfig['guides']> = [];
const EMPTY_PASSAGE_INVENTORY: PassageAlarmInventoryItem[] = [];
const VERKTYG_VISIBLE_TABS: AdminToolsTab[] = ['import', 'attachments', 'rco'];

function readInitialPortalState(): {
  active: boolean;
  propertyId: string;
  supplierToken: string;
  receiptToken: string;
  trackToken: string;
} {
  if (typeof window === 'undefined') {
    return { active: false, propertyId: '', supplierToken: '', receiptToken: '', trackToken: '' };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    return {
      active: params.get('portal') === 'felanmalan',
      propertyId: params.get('propertyId') || params.get('prop') || '',
      supplierToken: params.get('supplier') || '',
      receiptToken: params.get('receipt') || '',
      trackToken: params.get('track') || '',
    };
  } catch {
    // ignore URL parse errors
  }
  return { active: false, propertyId: '', supplierToken: '', receiptToken: '', trackToken: '' };
}

const NAV_STATE_STORAGE_KEY = 'omni_nav_state';
const VALID_APP_VIEWS: ReadonlySet<AppView> = new Set<AppView>([
  'dashboard',
  'properties',
  'components',
  'workorders',
  'projects',
  'lbp',
  'economy',
  'reuse',
  'passageInventory',
  'privacyScrub',
  'guides',
  'presentation',
  'guidedFault',
  'jsonGraph',
  'settings',
]);

interface SavedNavState {
  currentView?: AppView;
  workorderSubTab?: WorkorderSubTab;
  lokalSection?: LokalSection;
  economySection?: EconomySubTab;
  projectSection?: ProjectSection;
  settingsSubTab?: SettingsSubTab;
  economyPropertyFilter?: string;
  selectedProjectId?: string | null;
  selectedWorkOrderId?: string | null;
  selectedPropertyId?: string | null;
  economyYear?: number;
  annualYear?: number;
}

function loadSavedNavState(): SavedNavState {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return {};
    const raw = window.sessionStorage.getItem(NAV_STATE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as SavedNavState;
    if (!parsed || typeof parsed !== 'object') return {};
    if (parsed.currentView && !VALID_APP_VIEWS.has(parsed.currentView)) {
      delete parsed.currentView;
    }
    return parsed;
  } catch {
    return {};
  }
}

function saveNavState(state: SavedNavState): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.setItem(NAV_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

function clearSavedNavState(): void {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.removeItem(NAV_STATE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export default function App() {
  const initialPortal = useMemo(() => readInitialPortalState(), []);
  const initialNav = useMemo(() => loadSavedNavState(), []);
  const [isUrlPortalMode, setIsUrlPortalMode] = useState<boolean>(initialPortal.active);
  const [urlPortalPropertyId] = useState<string>(initialPortal.propertyId);
  const [urlSupplierToken, setUrlSupplierToken] = useState<string>(initialPortal.supplierToken);
  const [urlReceiptToken, setUrlReceiptToken] = useState<string>(initialPortal.receiptToken);
  const [urlTrackToken, setUrlTrackToken] = useState<string>(initialPortal.trackToken);
  const [inAppPortalPropertyId, setInAppPortalPropertyId] = useState<string | null>(null);

  const [currentView, setCurrentView] = useState<AppView>(initialNav.currentView || 'dashboard');
  const [workorderSubTab, setWorkorderSubTab] = useState<WorkorderSubTab>(
    initialNav.workorderSubTab || (isDemoRuntime() ? 'list' : 'assignments')
  );
  const [lokalSection, setLokalSection] = useState<LokalSection>(initialNav.lokalSection || 'list');
  const [economySection, setEconomySection] = useState<EconomySubTab>(
    initialNav.economySection || 'ledger'
  );
  const [projectSection, setProjectSection] = useState<ProjectSection>(
    initialNav.projectSection || 'portfolio'
  );
  const [settingsSubTab, setSettingsSubTab] = useState<SettingsSubTab>(
    initialNav.settingsSubTab || 'appearance'
  );
  const [economyPropertyFilter, setEconomyPropertyFilter] = useState<string>(
    initialNav.economyPropertyFilter || 'all'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Auth, Session Mode & Active User
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authMode, setAuthMode] = useState<AuthMode>('express');
  const [mustChangePassword, setMustChangePassword] = useState<boolean>(false);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState<boolean>(false);
  const [vaultState, setVaultState] = useState<VaultSnapshotState>(() => omniVault.getSnapshot());
  const [gateMissingWarning, setGateMissingWarning] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const [users, setUsers] = useState<AppUser[]>([FALLBACK_USER]);
  const [activeUserId, setActiveUserId] = useState<string>('usr-admin');
  const activeUserIdRef = useRef<string>('usr-admin');

  // CSS-driven appearance & modular toggles
  const [appearance, setAppearance] = useState<AppearanceConfig>(() => loadAppearance());
  const appearanceRef = useRef<AppearanceConfig>(appearance);
  appearanceRef.current = appearance;
  const isAuthenticatedRef = useRef<boolean>(false);
  const profileSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const profileSaveSeqRef = useRef<number>(0);
  const [moduleConfig, setModuleConfig] = useState<ModuleConfig>({ modules: {}, labels: {} });
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  // Contextual help & profile/tour
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [isTourOpen, setIsTourOpen] = useState(false);

  // Selected entity & create-trigger flags
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    initialNav.selectedProjectId ?? null
  );
  const [selectedWorkOrderId, setSelectedWorkOrderId] = useState<string | null>(
    initialNav.selectedWorkOrderId ?? null
  );
  const [preselectWoPropId, setPreselectWoPropId] = useState<string | null>(null);
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    initialNav.selectedPropertyId ?? null
  );
  // Ett Ny-val på Översikt visar bara modulens befintliga portalformulär.
  const [dashboardCreateHost, setDashboardCreateHost] = useState<CreateActionKey | null>(null);
  useEffect(() => { if (currentView !== 'dashboard') setDashboardCreateHost(null); }, [currentView]);
  const quickCreate = currentView === 'dashboard' ? dashboardCreateHost : null;
  const [openCreateWorkOrderOnNav, setOpenCreateWorkOrderOnNav] = useState(false);
  const [workOrderCreateHost, setWorkOrderCreateHost] = useState<AppView | null>(null);
  useEffect(() => {
    if (workOrderCreateHost !== null && workOrderCreateHost !== currentView) {
      setWorkOrderCreateHost(null);
      setOpenCreateWorkOrderOnNav(false);
      setPreselectWoPropId(null);
    }
  }, [currentView, workOrderCreateHost]);
  const [openCreatePropertyOnNav, setOpenCreatePropertyOnNav] = useState(false);
  const [openCreatePassageOnNav, setOpenCreatePassageOnNav] = useState(false);
  const [openCreateEconomyMode, setOpenCreateEconomyMode] = useState<'purchase' | 'supplier' | 'annual' | null>(null);
  const [openCreateUserOnNav, setOpenCreateUserOnNav] = useState(false);

  // Core data states
  const [properties, setProperties] = useState<Property[]>([]);
  const [propDocs, setPropDocs] = useState<PropertyDoc[]>([]);
  const [propertyLogs, setPropertyLogs] = useState<PropertyLogEntry[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [tasks, setTasks] = useState<ProjectTask[]>([]);
  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  const [meetings, setMeetings] = useState<ProjectMeeting[]>([]);
  const [templates, setTemplates] = useState<ProjectTemplate[]>([]);

  // Fastighetssystem extended states
  const [workorders, setWorkorders] = useState<WorkOrder[]>([]);
  const [installations, setInstallations] = useState<Installation[]>([]);
  const [equipment, setEquipment] = useState<EquipmentItem[]>([]);
  const [keys, setKeys] = useState<KeyRecord[]>([]);
  const [occupancies, setOccupancies] = useState<Occupancy[]>([]);
  const [propertyOwners, setPropertyOwners] = useState<PropertyOwner[]>([]);
  const [boundaries, setBoundaries] = useState<BoundaryRule[]>([]);
  const [boundaryFocus, setBoundaryFocus] = useState<{id:string; area:string} | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [economyYear, setEconomyYear] = useState<number>(initialNav.economyYear || 2026);
  const [purchases, setPurchases] = useState<PurchaseItem[]>([]);
  const [budget, setBudget] = useState<AnnualBudget>(() => emptyBudget(economyYear));
  const [outcomeData, setOutcomeData] = useState<OutcomeData | null>(null);
  const [outcomeYears, setOutcomeYears] = useState<number[]>([]);
  const [annualYear, setAnnualYear] = useState<number>(initialNav.annualYear || new Date().getFullYear());
  const [plannedActions, setPlannedActions] = useState<PlannedAction[]>([]);
  const currentYearActions = useMemo(() => plannedActions.filter(action => action.year === annualYear), [plannedActions, annualYear]);
  const [todos, setTodos] = useState<TodoItem[]>([]);
  const [news, setNews] = useState<NewsItem[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [hasLoadedData, setHasLoadedData] = useState<boolean>(false);

  // Consume PWA app shortcuts (?shortcut=...)
  const pwaIntentConsumedRef = useRef(false);
  useEffect(() => {
    if (!isAuthenticated || pwaIntentConsumedRef.current || typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      const shortcut = url.searchParams.get('shortcut');
      const snapView = url.searchParams.get('snapView');

      let consumed = false;
      if (shortcut === 'new-workorder') {
        setPreselectWoPropId(null);
        setOpenCreateWorkOrderOnNav(true);
        setWorkorderSubTab('list');
        setCurrentView('workorders');
        url.searchParams.delete('shortcut');
        consumed = true;
      } else if (shortcut === 'properties') {
        setCurrentView('properties');
        url.searchParams.delete('shortcut');
        consumed = true;
      } else if (shortcut === 'projects') {
        setCurrentView('projects');
        url.searchParams.delete('shortcut');
        consumed = true;
      } else if (
        snapView &&
        ['dashboard', 'properties', 'projects', 'workorders', 'passageInventory', 'economy', 'guides', 'settings'].includes(snapView)
      ) {
        setCurrentView(snapView as AppView);
        url.searchParams.delete('snapView');
        consumed = true;
      }

      if (consumed) {
        pwaIntentConsumedRef.current = true;
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // ignore malformed URL
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.currentView = currentView;
    }
  }, [currentView]);
  const hasUnsavedInputRef = useRef<boolean>(false);
  const wasLoadingRef = useRef<boolean>(false);
  const [mainFadeIn, setMainFadeIn] = useState<boolean>(false);

  useLayoutEffect(() => {
    if (wasLoadingRef.current && !isLoading) {
      setMainFadeIn(true);
      const timer = window.setTimeout(() => setMainFadeIn(false), 360);
      wasLoadingRef.current = isLoading;
      return () => window.clearTimeout(timer);
    }
    wasLoadingRef.current = isLoading;
  }, [isLoading]);

  // Global Modals
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isCreateProjectOpen, setIsCreateProjectOpen] = useState(false);
  const [isTemplateManagerOpen, setIsTemplateManagerOpen] = useState(false);
  const [preselectedTemplateForNewProject, setPreselectedTemplateForNewProject] =
    useState<ProjectTemplate | null>(null);
  const [teamsNotifyProject, setTeamsNotifyProject] = useState<Project | null>(null);

  const activeUser = useMemo(
    () => users.find((u) => u.id === activeUserId) || users[0] || FALLBACK_USER,
    [users, activeUserId]
  );

  // Never use the UI's display fallback (which can be an admin) for authorization.
  const allowPurge = isAuthenticated && canPurge(users.find((u) => u.id === activeUserId));

  const [reminderEditTodo, setReminderEditTodo] = useState<TodoItem | null>(null);
  const [linkedReminderSource, setLinkedReminderSource] = useState<ReminderTodoSource | null>(null);
  const [annualReminderFocus, setAnnualReminderFocus] = useState<{id:string; stamp:number} | undefined>();
  const canMakeReminder=isAuthenticated && canAccess(users.find(u=>u.id===activeUserId),'dashboard','read');
  const personalSourceReminders=useMemo(()=>{
    const entries=new Map<string,TodoItem>();
    for(const todo of todos){
      if(todo.ownerUserId!==activeUser.id)continue;
      const ref=readTodoReminderRef(todo);
      if(!ref)continue;
      const key=buildReminderSourceKey(ref.sourceType,ref.sourceId);
      if(!entries.has(key))entries.set(key,todo);
    }
    return entries;
  },[activeUser.id,todos]);
  const reminderItem=(type:ReminderTodoSource['sourceType'],id:string)=>personalSourceReminders.get(buildReminderSourceKey(type,id));
  const reminderTime=(type:ReminderTodoSource['sourceType'],id:string)=>{
    const todo=reminderItem(type,id);
    return todo&&!todo.done ? todo.reminderAt : null;
  };

  const [reminderNowMs, setReminderNowMs] = useState<number>(() => Date.now());
  const firedReminderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = window.setInterval(() => setReminderNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated]);

  const dueReminders = useMemo(() => {
    if (!isAuthenticated) return [];
    return todos.filter(
      (t) =>
        (!t.ownerUserId || t.ownerUserId === activeUser.id) &&
        isTodoReminderDue(t, new Date(reminderNowMs)) && !isTodoReminderDismissed(t)
    );
  }, [todos, isAuthenticated, activeUser.id, reminderNowMs]);

  useEffect(() => {
    for (const todo of dueReminders) {
      const key = `${todo.id}:${todo.reminderAt}`;
      if (!firedReminderIdsRef.current.has(key)) {
        firedReminderIdsRef.current.add(key);
        fireBrowserTaskReminder(todo);
      }
    }
  }, [dueReminders]);

  const [localDbSnap, setLocalDbSnap] = useState<LocalFileDbSnapshot>(() => localFileDb.getSnapshot());
  const [dbBackendConnected, setDbBackendConnected] = useState<boolean | null>(null);
  const [serverDbFilePath, setServerDbFilePath] = useState<string | null>(null);
  const [dbChecking, setDbChecking] = useState<boolean>(false);
  const [databaseView, setDatabaseView] = useState<'empty' | 'test' | null>(null);
  const [adminToolsTab, setAdminToolsTab] = useState<AdminToolsTab>('import');
  const [verktygSection, setVerktygSection] = useState<'fastighetshjalpen' | 'ramImport' | null>(null);
  const [maintenanceSubTab, setMaintenanceSubTab] = useState<'tables' | 'archive'>('tables');
  const [adminUpdateSummary, setAdminUpdateSummary] = useState<{
    updateAvailable: boolean;
    latestTag: string | null;
  } | null>(null);
  const handleAdminUpdateSummaryChange = useCallback(
    (summary: { updateAvailable: boolean; latestTag: string | null }) => {
      setAdminUpdateSummary((prev) =>
        prev &&
        prev.updateAvailable === summary.updateAvailable &&
        prev.latestTag === summary.latestTag
          ? prev
          : {
              updateAvailable: summary.updateAvailable,
              latestTag: summary.latestTag,
            }
      );
    },
    []
  );
  const navHistoryInitRef = useRef<boolean>(false);
  const navFromPopstateRef = useRef<boolean>(false);
  const lastNavKeyRef = useRef<string>('');
  const navIndexRef = useRef<number>(0);

  // Sync in-app view changes to browser history so desktop & mobile Back buttons navigate inside Fastighetssystem
  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return;
    const snapshot: AppNavSnapshot = {
      view: currentView,
      lokalSection,
      economySection,
      projectSection,
      settingsSubTab,
      adminToolsTab,
      selectedProjectId,
    };
    const key = navSnapshotKey(snapshot);
    if (!navHistoryInitRef.current) {
      navHistoryInitRef.current = true;
      lastNavKeyRef.current = key;
      navIndexRef.current = 0;
      window.history.replaceState({ fastighetNav: snapshot, fastighetIndex: 0 }, '', window.location.href);
      return;
    }
    if (navFromPopstateRef.current) {
      navFromPopstateRef.current = false;
      lastNavKeyRef.current = key;
      return;
    }
    if (key !== lastNavKeyRef.current) {
      lastNavKeyRef.current = key;
      navIndexRef.current += 1;
      window.history.pushState({ fastighetNav: snapshot, fastighetIndex: navIndexRef.current }, '', window.location.href);
    }
  }, [
    isAuthenticated,
    currentView,
    lokalSection,
    economySection,
    projectSection,
    settingsSubTab,
    adminToolsTab,
    selectedProjectId,
  ]);

  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return;
    const applySnapshot = (snap: AppNavSnapshot) => {
      navFromPopstateRef.current = true;
      const targetView = canAccessView(activeUser, snap.view, moduleConfig)
        ? snap.view
        : resolveStartView(activeUser, moduleConfig);
      setCurrentView(targetView);
      setLokalSection(snap.lokalSection);
      setEconomySection(snap.economySection);
      setProjectSection(snap.projectSection);
      setSettingsSubTab(snap.settingsSubTab);
      setAdminToolsTab(snap.adminToolsTab);
      setSelectedProjectId(snap.selectedProjectId);
    };
    const onPopState = (event: PopStateEvent) => {
      if (isAppHistoryState(event.state)) {
        navIndexRef.current = event.state.fastighetIndex;
        applySnapshot(event.state.fastighetNav);
        return;
      }
      // Safe fallback when no prior in-app history entry exists: stay in app on start view
      const startView = resolveStartView(activeUser, moduleConfig);
      const fallback = resolveBackFallback(
        {
          view: currentView,
          lokalSection,
          economySection,
          projectSection,
          settingsSubTab,
          adminToolsTab,
          selectedProjectId,
        },
        startView
      );
      applySnapshot(fallback);
      window.history.replaceState({ fastighetNav: fallback, fastighetIndex: 0 }, '', window.location.href);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [
    isAuthenticated,
    activeUser,
    moduleConfig,
    currentView,
    lokalSection,
    economySection,
    projectSection,
    settingsSubTab,
    adminToolsTab,
    selectedProjectId,
  ]);
  const [autoConflictFailed, setAutoConflictFailed] = useState<boolean>(false);
  const autoMergingRef = useRef<boolean>(false);


  useEffect(() => {
    return localFileDb.subscribe((snap) => setLocalDbSnap(snap));
  }, []);

  // Synka och 3-vägs-merga tyst i bakgrunden vid OneDrive-/filändringar utan att skrämma användaren
  useEffect(() => {
    if (!isAuthenticated || authMode === 'demo') return;
    if (localDbSnap.status !== 'conflict' && !localDbSnap.externalUpdateAvailable) {
      setAutoConflictFailed(false);
      return;
    }
    // Om Express-backend redan hanterar databasen direkt, låt serverns 3-vägs merge sköta disken
    if (dbBackendConnected) {
      setAutoConflictFailed(false);
      return;
    }
    if (autoMergingRef.current) return;
    autoMergingRef.current = true;
    const timer = window.setTimeout(async () => {
      try {
        const ok = await localFileDb.syncNow({ merge: true });
        if (ok) {
          setAutoConflictFailed(false);
          await loadAllData(activeUserIdRef.current, { silent: true }).catch(() => {});
        } else {
          // Ett extra tyst försök efter kort paus (OneDrive kan hålla fillås kortvarigt)
          await new Promise((r) => setTimeout(r, 1500));
          const retryOk = await localFileDb.syncNow({ merge: true });
          if (retryOk) {
            setAutoConflictFailed(false);
            await loadAllData(activeUserIdRef.current, { silent: true }).catch(() => {});
          } else {
            setAutoConflictFailed(true);
          }
        }
      } catch {
        setAutoConflictFailed(true);
      } finally {
        autoMergingRef.current = false;
      }
    }, 800);
    return () => {
      window.clearTimeout(timer);
      autoMergingRef.current = false;
    };
  }, [isAuthenticated, authMode, dbBackendConnected, localDbSnap.status, localDbSnap.externalUpdateAvailable]);

  const verifyDbConnection = async () => {
    setDbChecking(true);
    try {
      const [statusRes] = await Promise.all([
        api
          .getDbStatus()
          .catch(() => ({ dbConnected: false, lastSavedAt: null, filePath: null })),
        localFileDb.init().catch(() => {}),
      ]);
      const snap = localFileDb.getSnapshot();
      setLocalDbSnap(snap);
      if (statusRes.filePath) {
        setServerDbFilePath(statusRes.filePath);
      }
      const isFileLinked = snap.status === 'connected' || snap.status === 'syncing';
      const isConnectedNow = Boolean(statusRes.dbConnected) || isFileLinked;
      setDbBackendConnected(Boolean(statusRes.dbConnected));
      if (isConnectedNow) {
        if (snap.status === 'connected' && snap.pendingSync) {
          await localFileDb.syncNow({ merge: true }).catch(() => {});
        }
        await loadAllData(activeUserIdRef.current, { silent: true }).catch(() => {});
      }
    } finally {
      setDbChecking(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated || authMode === 'demo') return;
    void verifyDbConnection();
    const onOnline = () => {
      void verifyDbConnection();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [isAuthenticated, authMode]);


  useEffect(() => {
    if (!isAuthenticated || authMode !== 'express') return;
    let previous: number | undefined, busy = false, disposed = false;
    const poll = async () => {
      if (busy) return;
      busy = true;
      try {
        const current = await api.getSyncRevision();
        if (!disposed && previous !== undefined && current !== previous) await loadAllData(activeUserIdRef.current, {silent:true});
        previous = current;
      } catch { /* offline: retry */ } finally {busy = false;}
    };
    void poll();
    const timer = window.setInterval(poll, 8000);
    return () => {disposed = true; window.clearInterval(timer);};
  }, [isAuthenticated, authMode]);

  // Apply CSS design tokens whenever appearance changes (+ respond to OS theme in 'auto')
  useEffect(() => {
    applyAppearance(appearance);
    saveAppearance(appearance);

    if (appearance.mode === 'auto' && typeof window !== 'undefined' && window.matchMedia) {
      const mql = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => applyAppearance(appearance);
      mql.addEventListener('change', onChange);
      return () => mql.removeEventListener('change', onChange);
    }
  }, [appearance]);

  // Google Maps Demo Key quota exceeded listener
  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  // Keep refs synced for async callbacks & vault reloads
  useEffect(() => {
    activeUserIdRef.current = activeUserId;
  }, [activeUserId]);

  useEffect(() => {
    isAuthenticatedRef.current = isAuthenticated;
  }, [isAuthenticated]);

  // Sync appearance from activeUser's saved profile whenever switching user or loading profile
  useEffect(() => {
    if (!isAuthenticated || isLoading) return;
    const next = activeUser.profile?.appearance
      ? normalizeAppearance(activeUser.profile.appearance)
      : DEFAULT_APPEARANCE;
    setAppearance((prev) =>
      prev.theme === next.theme &&
      prev.mode === next.mode &&
      prev.density === next.density &&
      prev.colorBlind === next.colorBlind &&
      prev.dyslexic === next.dyslexic &&
      Boolean(prev.glassEffect) === Boolean(next.glassEffect) &&
      customThemeEquals(prev.customTheme, next.customTheme)
        ? prev
        : next
    );
  }, [isAuthenticated, isLoading, activeUser.id, activeUser.profile?.appearance]);

  // Ctrl+K / Cmd+K shortcut (only when authenticated)
  useEffect(() => {
    if (!isAuthenticated) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAuthenticated]);

  // Persist active view, sub-tabs & selected items per browser tab so refresh keeps current page
  useEffect(() => {
    if (!isAuthenticated) return;
    saveNavState({
      currentView,
      workorderSubTab,
      lokalSection,
      economySection,
      projectSection,
      settingsSubTab,
      economyPropertyFilter,
      selectedProjectId,
      selectedWorkOrderId,
      selectedPropertyId,
      economyYear,
      annualYear,
    });
  }, [
    isAuthenticated,
    currentView,
    workorderSubTab,
    lokalSection,
    economySection,
    projectSection,
    settingsSubTab,
    economyPropertyFilter,
    selectedProjectId,
    selectedWorkOrderId,
    selectedPropertyId,
    economyYear,
    annualYear,
  ]);

  // Warn before accidental refresh/close while the user has unsaved typed input
  useEffect(() => {
    hasUnsavedInputRef.current = false;
  }, [currentView, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return;
    const isSearchOrFilterControl = (el: HTMLElement): boolean => {
      if (el.closest('[role="search"]')) return true;
      const placeholder = (el.getAttribute('placeholder') || '').toLowerCase();
      const ariaLabel = (el.getAttribute('aria-label') || '').toLowerCase();
      if (/sök|filtrer/.test(placeholder) || /sök|filtrer/.test(ariaLabel)) return true;
      return false;
    };
    const onInput = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (isSearchOrFilterControl(target)) return;
      if (target instanceof HTMLTextAreaElement) {
        if (target.value.trim().length > 0) hasUnsavedInputRef.current = true;
        return;
      }
      if (target instanceof HTMLInputElement) {
        const t = (target.type || 'text').toLowerCase();
        if (
          t === 'search' ||
          t === 'checkbox' ||
          t === 'radio' ||
          t === 'file' ||
          t === 'range' ||
          t === 'color' ||
          t === 'hidden'
        ) {
          return;
        }
        if (target.value.trim().length > 0) hasUnsavedInputRef.current = true;
        return;
      }
      if (target.isContentEditable && (target.textContent || '').trim().length > 0) {
        hasUnsavedInputRef.current = true;
      }
    };
    const onSubmit = () => {
      hasUnsavedInputRef.current = false;
    };
    const onClick = (e: MouseEvent) => {
      const btn = (e.target instanceof HTMLElement ? e.target.closest('button') : null) as
        | HTMLButtonElement
        | null;
      if (!btn) return;
      const txt = (btn.textContent || '').trim();
      if (/^(Spara|Skapa|Skicka|Lägg till|Avbryt|Stäng|Uppdatera)/i.test(txt)) {
        hasUnsavedInputRef.current = false;
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasUnsavedInputRef.current) return;
      e.preventDefault();
      e.returnValue = '';
    };
    const onPageHide = () => {
      if (authMode === 'express' && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        try {
          navigator.sendBeacon('/api/database/lease/release', new Blob(['{}'], { type: 'application/json' }));
        } catch {
          // Best-effort lease cleanup on tab close.
        }
      }
    };
    document.addEventListener('input', onInput, true);
    document.addEventListener('submit', onSubmit, true);
    document.addEventListener('click', onClick, true);
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('submit', onSubmit, true);
      document.removeEventListener('click', onClick, true);
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [isAuthenticated, authMode]);

  // Fall back to an allowed view if the current module becomes unavailable.
  useEffect(() => {
    if (isLoading || !isAuthenticated || !hasLoadedData) return;
    if (!canAccessView(activeUser, currentView, moduleConfig)) {
      const fallback = resolveStartView(activeUser, moduleConfig);
      if (fallback !== currentView) setCurrentView(fallback);
    }
  }, [currentView, moduleConfig, activeUser, isLoading, isAuthenticated, hasLoadedData]);

  // Permission-aware initial / user-switch data loader
  const loadAllData = async (overrideUserId?: string, options?: { silent?: boolean; applyStartView?: boolean }) => {
    const silent = Boolean(options?.silent);
    if (!silent) setIsLoading(true);
    try {
      const uid = overrideUserId || activeUserIdRef.current;
      setApiUserId(uid);

      const [switchableUsers, modRes] = await Promise.all([
        api.getSwitchableUsers(),
        api.getModuleConfig(),
      ]);

      const resolvedUsers = switchableUsers.length > 0 ? switchableUsers : [FALLBACK_USER];
      setUsers(resolvedUsers);
      setModuleConfig(modRes);

      const resolvedUser =
        resolvedUsers.find((u) => u.id === uid && u.active) ||
        resolvedUsers.find((u) => u.active) ||
        resolvedUsers[0] ||
        FALLBACK_USER;
      if (resolvedUser.id !== uid) {
        setActiveUserId(resolvedUser.id);
        activeUserIdRef.current = resolvedUser.id;
        setApiUserId(resolvedUser.id);
      }
      setAppearance(
        resolvedUser.profile?.appearance
          ? normalizeAppearance(resolvedUser.profile.appearance)
          : DEFAULT_APPEARANCE
      );

      if (options?.applyStartView) setCurrentView(resolveStartView(resolvedUser, modRes));
      const canProps = canAccess(resolvedUser, 'properties', 'read');
      const canProj = canAccess(resolvedUser, 'projects', 'read');
      const canWo = canAccess(resolvedUser, 'workorders', 'read');
      const passageEnabled = isModuleKeyEnabled('passage', modRes, resolvedUser.role);
      const canPassage =
        passageEnabled && canAccess(resolvedUser, 'passage', 'read');
      const canEco = canAccess(resolvedUser, 'economy', 'read');
      const canSup = canEco || canAccess(resolvedUser, 'orders', 'read') || canPassage || canProps;
      const canAnnual = canAccess(resolvedUser, 'annual', 'read');
      const canDash = canAccess(resolvedUser, 'dashboard', 'read');

      if (canWo) {
        await ensureLocalReqsArchiveLoaded().catch(() => 0);
      }

      const [
        propsRes,
        propDocsRes,
        propLogsRes,
        projRes,
        taskRes,
        docRes,
        meetRes,
        tplRes,
        woRes,
        insRes,
        eqRes,
        keyRes,
        occRes,
        ownersRes,
        boundariesRes,
        supRes,
        purRes,
        budRes,
        outRes,
        paRes,
        todoRes,
        newsRes,
        notifRes,
      ] = await Promise.all([
        canProps ? api.getProperties().catch(() => []) : Promise.resolve([]),
        canProps ? api.getPropertyDocs().catch(() => []) : Promise.resolve([]),
        canProps ? api.getPropertyLogs().catch(() => []) : Promise.resolve([]),
        canProj ? api.getProjects().catch(() => []) : Promise.resolve([]),
        canProj ? api.getTasks().catch(() => []) : Promise.resolve([]),
        canProj ? api.getDocuments().catch(() => []) : Promise.resolve([]),
        canProj ? api.getMeetings().catch(() => []) : Promise.resolve([]),
        canProj ? api.getTemplates().catch(() => []) : Promise.resolve([]),
        canWo ? api.getWorkOrders().catch(() => []) : Promise.resolve([]),
        canPassage ? api.getInstallations().catch(() => []) : Promise.resolve([]),
        canPassage ? api.getEquipment().catch(() => []) : Promise.resolve([]),
        canProps ? api.getKeys().catch(() => []) : Promise.resolve([]),
        canProps ? api.getOccupancies().catch(() => []) : Promise.resolve([]),
        canProps ? api.getPropertyOwners().catch(() => []) : Promise.resolve([]),
        canProps ? api.getBoundaries().catch(() => []) : Promise.resolve([]),
        canSup ? api.getSuppliers().catch(() => []) : Promise.resolve([]),
        canEco ? api.getPurchases(economyYear).catch(() => []) : Promise.resolve([]),
        canEco ? api.getBudget(economyYear).catch(() => emptyBudget(economyYear)) : Promise.resolve(emptyBudget(economyYear)),
        canEco ? api.getOutcome(economyYear).catch(() => ({ years: [], year: economyYear, data: null })) : Promise.resolve({ years: [], year: economyYear, data: null }),
        canAnnual ? api.getPlannedActions().catch(() => []) : Promise.resolve([]),
        canDash ? api.getTodos().catch(() => []) : Promise.resolve([]),
        api.getNews().catch(() => []),
        api.getNotifications(resolvedUser.name).catch(() => []),
      ]);

      setProperties(propsRes);
      setPropDocs(propDocsRes);
      setPropertyLogs(propLogsRes);
      setProjects(projRes);
      setTasks(taskRes);
      setDocuments(docRes);
      setMeetings(meetRes);
      setTemplates(tplRes);
      setWorkorders(woRes);
      setInstallations(insRes);
      setEquipment(eqRes);
      setKeys(keyRes);
      setOccupancies(occRes);
      setPropertyOwners(ownersRes);
      setBoundaries(boundariesRes);
      setSuppliers(supRes);
      setPurchases(purRes);
      setBudget(budRes);
      setOutcomeData(outRes.data);
      setOutcomeYears(outRes.years);
      setPlannedActions(paRes);
      setTodos(todoRes);
      setNews(newsRes);
      setNotifications(notifRes);
    } catch (err) {
      console.error('Failed to load application data:', err);
    } finally {
      setHasLoadedData(true);
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    const unsubVault = omniVault.subscribe(setVaultState);
    omniVault.configureCallbacks({
      fetchBundle: async () => memoryDriver.exportVaultBundle(),
      onExternalReload: async (bundle, notice) => {
        memoryDriver.loadBundle(bundle);
        await loadAllData(activeUserIdRef.current, { silent: true });
        setBannerNotice(notice);
      },
      onFileLost: (msg) => {
        clearMemoryApiSession();
        setIsAuthenticated(false);
        setMustChangePassword(false);
        setIsChangePasswordOpen(false);
        setBannerNotice(null);
        setGateMissingWarning(msg);
      },
    });

    localFileDb.configure(
      () => api.getBackup(),
      async (bundle) => {
        await api.restoreBackup(bundle, ['all'], true);
        await loadAllData(activeUserIdRef.current, { silent: true });
      }
    );

    return () => {
      unsubVault();
    };
  }, []);

  // Reload economy & outcome when year changes
  useEffect(() => {
    if (!isAuthenticated || isLoading || !canAccess(activeUser, 'economy', 'read')) return;
    Promise.all([
      api.getPurchases(economyYear),
      api.getBudget(economyYear),
      api.getOutcome(economyYear).catch(() => ({ years: [], year: economyYear, data: null })),
    ])
      .then(([purRes, budRes, outRes]) => {
        setPurchases(purRes);
        setBudget(budRes);
        setOutcomeData(outRes.data);
        setOutcomeYears(outRes.years);
      })
      .catch(console.error);
  }, [economyYear, isAuthenticated]);

  const refreshEconomy = async () => {
    if (!canAccess(activeUser, 'economy', 'read')) return;
    const [purRes, budRes] = await Promise.all([
      api.getPurchases(economyYear),
      api.getBudget(economyYear),
    ]);
    setPurchases(purRes);
    setBudget(budRes);
  };

  const refreshNotifications = async () => {
    try {
      const list = await api.getNotifications(activeUser.name);
      setNotifications(list);
    } catch {
      // ignore transient notification reload failure
    }
  };

  // --- Auth Gate, User Switcher & RBAC Handlers ---
  const pilotAdminSession = useRef(false);
  const handleLoginAuthenticated = async (result: LoginGateAuthResult) => {
    if (!result?.user?.id) {
      throw new Error('Inloggningen gav inget giltigt användarkonto. Försök igen.');
    }
    pilotAdminSession.current = Boolean(result.fastigheterPilot);
    setApiSessionMode(result.mode);
    if (result.mode === 'express') {
      if (result.token) setApiAuthToken(result.token);
    } else {
      setApiAuthToken('');
    }
    setApiUserId(result.user.id);
    activeUserIdRef.current = result.user.id;
    setActiveUserId(result.user.id);
    setAuthMode(result.mode);
    setMustChangePassword(result.mustChangePassword);
    setIsChangePasswordOpen(false);
    setGateMissingWarning(null);
    setBannerNotice(null);
    setAppearance(
      result.user.profile?.appearance
        ? normalizeAppearance(result.user.profile.appearance)
        : DEFAULT_APPEARANCE
    );
    if (!result.restored) {
      clearSavedNavState();
      setCurrentView('dashboard');
      setSelectedProjectId(null);
      setSelectedWorkOrderId(null);
      setSelectedPropertyId(null);
    }
    isAuthenticatedRef.current = true;
    setIsAuthenticated(true);
    await loadAllData(result.user.id, {
      applyStartView: (!result.restored || !initialNav.currentView) && !new URLSearchParams(window.location.search).has('shortcut'),
    });
    void ensureAutomaticDailyBackup().catch(() => {});
    if (result.mode === 'express' || result.mode === 'standalone') {
      void localFileDb.init();
    }
  };

  const handleLogout = async (beforeLocalReset?: () => Promise<void>) => {
    if (beforeLocalReset) await beforeLocalReset();
    if (authMode === 'express' && !beforeLocalReset) {
      try {
        await api.logoutExpress({ requireSuccess: pilotAdminSession.current });
      } catch {
        setBannerNotice('Kunde inte logga ut. Kontrollera anslutningen och försök igen.');
        return;
      }
    }
    pilotAdminSession.current = false;
    clearStandaloneSession();
    clearSavedNavState();
    hasUnsavedInputRef.current = false;
    setHasLoadedData(false);
    await omniVault.flushAndLogout();
    setApiAuthToken('');
    clearMemoryApiSession();
    isAuthenticatedRef.current = false;
    setIsAuthenticated(false);
    setMustChangePassword(false);
    setIsChangePasswordOpen(false);
    setBannerNotice(null);
    setGateMissingWarning(null);
    setAuthMode('express');
    setActiveUserId('usr-admin');
    activeUserIdRef.current = 'usr-admin';
    setSelectedProjectId(null);
    setSelectedWorkOrderId(null);
    setSelectedPropertyId(null);
    setCurrentView('dashboard');
    setProperties([]);
    setPropDocs([]);
    setPropertyLogs([]);
    setProjects([]);
    setTasks([]);
    setDocuments([]);
    setMeetings([]);
    setTemplates([]);
    setWorkorders([]);
    setInstallations([]);
    setEquipment([]);
    setKeys([]);
    setOccupancies([]);
    setSuppliers([]);
    setPurchases([]);
    setPlannedActions([]);
    setTodos([]);
    setNews([]);
    setNotifications([]);
    setOutcomeData(null);
    setOutcomeYears([]);
    setUsers([FALLBACK_USER]);
    setAppearance(loadAppearance());
  };

  const handleDisconnectDatabase = async (mode: 'empty' | 'test'): Promise<string | null> => {
    if (authMode !== 'express' || activeUser.role !== 'admin') return 'Åtgärden kräver administratör.';
    if (hasUnsavedInputRef.current) return 'Spara eller stäng dina osparade ändringar först.';
    await api.disconnectDatabaseExpress();
    await handleLogout(() => api.logoutExpress({ requireSuccess: true }));
    setDatabaseView(mode);
    return null;
  };

  const handleSwitchUser = async (userId: string) => {
    setApiUserId(userId);
    activeUserIdRef.current = userId;
    setActiveUserId(userId);
    const nextUser = users.find((u) => u.id === userId);
    if (nextUser) {
      if (authMode === 'standalone') {
        saveStandaloneSession(nextUser);
      }
      setAppearance(
        nextUser.profile?.appearance
          ? normalizeAppearance(nextUser.profile.appearance)
          : DEFAULT_APPEARANCE
      );
      setCurrentView(resolveStartView(nextUser, moduleConfig));
    }
    setSelectedProjectId(null);
    setSelectedWorkOrderId(null);
    setSelectedPropertyId(null);
    await loadAllData(userId, { applyStartView: true });
  };

  const handleCreateUser = async (
    data: Partial<AppUser> & { password?: string }
  ): Promise<AppUser> => {
    const created = await api.createUser(data);
    setUsers((prev) => [created, ...prev]);
    return created;
  };

  const handleUpdateUser = async (id: string, updates: Partial<AppUser>) => {
    const updated = await api.updateUser(id, updates);
    setUsers((prev) => prev.map((u) => (u.id === id ? updated : u)));
  };

  const handleSetUserPassword = async (
    userId: string,
    password: string,
    mustChangeFlag: boolean
  ) => {
    const res = await api.setUserPassword(userId, password, mustChangeFlag);
    setUsers((prev) => prev.map((u) => (u.id === userId ? res.user : u)));
  };

  // --- Unified Deep Navigation Dispatcher ---
  const navigateTo = (target: DeepNavTarget) => {
    startTransition(() => {
    setSelectedProjectId(null);
    if (target !== 'workorders') {
      setSelectedWorkOrderId(null);
    }
    switch (target) {
      case 'map':
        setSelectedPropertyId(null);
        setLokalSection('map');
        setCurrentView('properties');
        break;
      case 'compare':
        setSelectedPropertyId(null);
        setLokalSection('compare');
        setCurrentView('properties');
        break;
      case 'passage':
        setSelectedPropertyId(null);
        setLokalSection('passage');
        setCurrentView('properties');
        break;
      case 'boundaries':
        setSelectedPropertyId(null);
        setLokalSection('boundaries');
        setCurrentView('properties');
        break;
      case 'drawings':
        setSelectedPropertyId(null);
        setLokalSection('drawings');
        setCurrentView('properties');
        break;
      case 'passageInventory':
        if (canAccess(activeUser, 'passage', 'read')) {
          setCurrentView('passageInventory');
        } else {
          setCurrentView('dashboard');
        }
        break;
      case 'economy':
        setSelectedPropertyId(null);
        setEconomyPropertyFilter('all');
        setEconomySection(canAccess(activeUser, 'economy', 'read') ? 'ledger' : 'annual');
        setCurrentView('economy');
        break;
      case 'annual':
        setSelectedPropertyId(null);
        setEconomySection('annual');
        setCurrentView('economy');
        break;
      case 'timeline':
        setProjectSection('timeline');
        setCurrentView('projects');
        break;
      case 'users':
        setSettingsSubTab('users');
        setCurrentView('settings');
        break;
      case 'm365':
        setSettingsSubTab('m365');
        setCurrentView('settings');
        break;
      case 'importExport':
        setSettingsSubTab('data');
        setCurrentView('settings');
        break;
      case 'properties':
        setLokalSection('list');
        setCurrentView('properties');
        break;
      case 'projects':
        setProjectSection('portfolio');
        setCurrentView('projects');
        break;
      case 'planning':
      case 'absence':
      case 'reports':
        setWorkorderSubTab('list');
        setCurrentView('workorders');
        break;
      case 'assignments':
        setWorkorderSubTab('assignments');
        setCurrentView('workorders');
        break;
      case 'workorders':
        setWorkorderSubTab(isDemoRuntime() && activeUser.role !== 'coordinator' ? 'list' : 'assignments');
        setCurrentView('workorders');
        break;
      default:
        setCurrentView(target);
        break;
    }
    });
  };

  const openWorkOrderCreate = (propertyId: string | null = null) => {
    if (!isViewEnabled('workorders', moduleConfig) || !canAccess(activeUser, 'workorders', 'edit')) return;
    setWorkOrderCreateHost(currentView);
    setPreselectWoPropId(propertyId);
    setOpenCreateWorkOrderOnNav(true);
  };

  // --- Context-sensitive "+ Ny" Action Dispatcher ---
  const handleCreateAction = (action: CreateActionKey) => {
    const fromDashboard = currentView === 'dashboard';
    if (action === 'user' && activeUser.role !== 'admin') return;
    if (fromDashboard && action !== 'workorder') setDashboardCreateHost(action);
    switch (action) {
      case 'workorder':
        openWorkOrderCreate();
        break;
      case 'project':
        setPreselectedTemplateForNewProject(null);
        setIsCreateProjectOpen(true);
        break;
      case 'property':
        setSelectedPropertyId(null);
        if (!fromDashboard) setLokalSection('list');
        setOpenCreatePropertyOnNav(true);
        if (!fromDashboard) setCurrentView('properties');
        break;
      case 'passage':
        setSelectedPropertyId(null);
        setOpenCreatePassageOnNav(true);
        if (!fromDashboard) setCurrentView('passageInventory');
        break;
      case 'purchase':
        if (!fromDashboard) setEconomySection('ledger');
        setOpenCreateEconomyMode('purchase');
        if (!fromDashboard) setCurrentView('economy');
        break;
      case 'supplier':
        if (!fromDashboard) setEconomySection('suppliers');
        setOpenCreateEconomyMode('supplier');
        if (!fromDashboard) setCurrentView('economy');
        break;
      case 'annual':
        if (!fromDashboard) setEconomySection('annual');
        setOpenCreateEconomyMode('annual');
        if (!fromDashboard) setCurrentView('economy');
        break;
      case 'user':
        setOpenCreateUserOnNav(true);
        if (!fromDashboard) setSettingsSubTab('users');
        if (!fromDashboard) setCurrentView('settings');
        break;
    }
  };

  // --- Handlers for Module Config ---
  const handleSaveModuleConfig = async (next: ModuleConfig) => {
    const saved = await api.updateModuleConfig(next);
    setModuleConfig(saved);
  };

  // --- Handlers for Projects ---
  const handleCreateProject = async (projectData: Partial<Project> & { templateId?: string }) => {
    const created = await api.createProject(projectData);
    setProjects((prev) => [created, ...prev]);
    if (projectData.templateId) {
      const [taskRes, docRes] = await Promise.all([api.getTasks(), api.getDocuments()]);
      setTasks(taskRes);
      setDocuments(docRes);
    }
    await refreshEconomy();
    setPreselectedTemplateForNewProject(null);
    if (currentView !== 'dashboard') {
      setSelectedProjectId(created.id);
      setCurrentView('projects');
    }
  };

  const handleUpdateProject = async (updates: Partial<Project> & { expectedUpdatedAt?: string }, id = selectedProjectId) => {
    if (!id) return;
    const updated = await api.updateProject(id, updates);
    setProjects((prev) => prev.map((p) => (p.id === id ? updated : p)));
    await refreshEconomy();
  };

  const handleDeleteProject = async (projectId: string) => {
    await api.deleteProject(projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    setTasks((prev) => prev.filter((t) => t.projectId !== projectId));
    setDocuments((prev) => prev.filter((d) => d.projectId !== projectId));
    setMeetings((prev) => prev.filter((m) => m.projectId !== projectId));
    if (selectedProjectId === projectId) {
      setSelectedProjectId(null);
    }
    await refreshEconomy();
  };

  // --- Handlers for Project Templates ---
  const handleCreateTemplate = async (templateData: Partial<ProjectTemplate>) => {
    const created = await api.createTemplate(templateData);
    setTemplates((prev) => [created, ...prev]);
    return created;
  };

  const handleDeleteTemplate = async (templateId: string) => {
    await api.deleteTemplate(templateId);
    setTemplates((prev) => prev.filter((t) => t.id !== templateId));
  };

  const handleSaveProjectAsTemplate = async (name: string, description: string) => {
    if (!selectedProjectId) return;
    const created = await api.saveProjectAsTemplate(selectedProjectId, {
      name,
      description,
      createdBy: activeUser.name,
    });
    setTemplates((prev) => [created, ...prev]);
  };

  const handleApplyTemplateToProject = async (templateId: string) => {
    if (!selectedProjectId) return;
    const res = await api.applyTemplateToProject(selectedProjectId, templateId);
    setProjects((prev) => prev.map((p) => (p.id === selectedProjectId ? res.project : p)));
    const [taskRes, docRes] = await Promise.all([api.getTasks(), api.getDocuments()]);
    setTasks(taskRes);
    setDocuments(docRes);
  };

  const handleDuplicateProject = async (
    projectId: string,
    options: {
      name: string;
      propertyId?: string;
      copyChecklists?: boolean;
      copyMilestones?: boolean;
      copyTasks?: boolean;
      copyContacts?: boolean;
    }
  ) => {
    const res = await api.duplicateProject(projectId, options);
    setProjects((prev) => [res.project, ...prev]);
    if (res.createdTasks?.length) {
      setTasks((prev) => [...res.createdTasks, ...prev]);
    }
    setSelectedProjectId(res.project.id);
  };

  // --- Handlers for Tasks, Docs, Meetings ---
  const handleCreateTask = async (taskData: Partial<ProjectTask>) => {
    const created = await api.createTask(taskData);
    setTasks((prev) => [created, ...prev]);
  };

  const handleUpdateTask = async (taskId: string, updates: Partial<ProjectTask>) => {
    const updated = await api.updateTask(taskId, updates);
    setTasks((prev) => prev.map((t) => (t.id === taskId ? updated : t)));
  };

  const handleDeleteTask = async (taskId: string) => {
    await api.deleteTask(taskId);
    setTasks((prev) => prev.filter((t) => t.id !== taskId));
  };

  const handleCreateDocument = async (docData: Partial<ProjectDocument>) => {
    const created = await api.createDocument(docData);
    setDocuments((prev) => [created, ...prev]);
  };

  const handleUpdateDocument = async (docId: string, updates: Partial<ProjectDocument>) => {
    const saved = await api.updateDocument(docId, updates);
    setDocuments((prev) => prev.map((doc) => doc.id === saved.id ? saved : doc));
  };

  const handleDeleteDocument = async (docId: string) => {
    await api.deleteDocument(docId);
    setDocuments((prev) => prev.filter((d) => d.id !== docId));
  };

  const handleCreateMeeting = async (meetingData: Partial<ProjectMeeting>) => {
    const created = await api.createMeeting(meetingData);
    setMeetings((prev) => [created, ...prev]);
  };

  const handleConvertActionToTask = async (
    meetingId: string,
    actionItemId: string,
    assignedTo?: string,
    dueDate?: string
  ) => {
    const newTask = await api.convertActionToTask(meetingId, actionItemId, assignedTo, dueDate);
    setTasks((prev) => [newTask, ...prev]);
    const updatedMeetings = await api.getMeetings();
    setMeetings(updatedMeetings);
  };

  const handleSyncOutlook = async (meetingId: string) => {
    const res = await api.syncMeetingToOutlook(meetingId);
    setMeetings((prev) =>
      prev.map((m) => (m.id === meetingId ? { ...m, outlookEventId: res.eventId } : m))
    );
    return res;
  };

  const handleSendTeams = async (
    projectId: string,
    title: string,
    body: string,
    urgent: boolean
  ) => {
    await api.notifyTeams(projectId, title, body, urgent);
  };

  // --- Handlers for Properties, PropertyDocs, Boundaries, Keys ---
  const handleCreateProperty = async (
    propData: Omit<Property, 'id' | 'createdAt' | 'updatedAt'>
  ) => {
    const created = await api.createProperty(propData);
    setProperties((prev) => [...prev, created]);
  };

  const handleUpdateProperty = async (id: string, updates: Partial<Property>) => {
    const updated = await api.updateProperty(id, updates);
    setProperties((prev) => prev.map((p) => (p.id === id ? updated : p)));
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  const handleRemoveProperty = async (
    id: string,
    mode: 'move' | 'delete',
    targetId?: string
  ) => {
    await api.removeProperty(id, mode, targetId);
    setProperties((prev) => prev.filter((p) => p.id !== id));
    if (selectedPropertyId === id) setSelectedPropertyId(null);
    await loadAllData(undefined, { silent: true });
  };

  const handleCreateOccupancy = async (data: Omit<Occupancy, 'id'>) => {
    const created = await api.createOccupancy(data);
    setOccupancies((prev) => [...prev, created]);
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  const handleUpdateOccupancy = async (id: string, updates: Partial<Occupancy>) => {
    const updated = await api.updateOccupancy(id, updates);
    setOccupancies((prev) => prev.map((o) => (o.id === id ? updated : o)));
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  const handleDeleteOccupancy = async (id: string) => {
    await api.deleteOccupancy(id);
    setOccupancies((prev) => prev.filter((o) => o.id !== id));
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  const handleCreatePropDoc = async (propertyId: string, data: Partial<PropertyDoc>, reviewed?: import('./utils/scannedBoundaries.ts').ReviewedBoundary[]) => {
    const created = await api.createPropertyDoc(propertyId, {
      ...data,
      createdBy: activeUser.name,
    }, reviewed);
    setPropDocs((prev) => [created, ...prev]);
    if (reviewed?.length) {
      // The write already succeeded; a refresh failure must not turn it into a second save attempt.
      void api.getBoundaries().then(setBoundaries).catch(() => {});
    }
  };

  const pdfBatch = usePdfBatch(
    isAuthenticated && users.some(user => user.id === activeUserId) &&
      isModuleKeyEnabled('privacyScrub', moduleConfig) && canAccess(activeUser, 'properties', 'edit')
      ? activeUserId : '',
    {
      properties, occupancies, documents: propDocs,
      approvedEmails: propertyId => {
        const ownerId = properties.find(p => p.id === propertyId)?.ownerId;
        const owner = ownerId ? propertyOwners.find(item => item.id === ownerId) : undefined;
        return approvedEmailsForOwner(activeUser.profile?.publicRoleContacts ?? [], owner);
      },
      createDoc: handleCreatePropDoc,
    },
  );

  const handleUpdatePropDoc = async (id: string, updates: Partial<PropertyDoc>) => {
    const updated = await api.updatePropertyDoc(id, updates);
    setPropDocs((prev) => prev.map((d) => (d.id === id ? updated : d)));
  };

  const handleArchivePropDoc = async (id: string) => {
    const updated = await api.archivePropertyDoc(id);
    setPropDocs((prev) => prev.map((d) => (d.id === id ? updated : d)));
  };

  const handlePurgeArchivedPropDocs = async (propertyId: string, ids: string[]) => {
    const removed = new Set(await api.purgeArchivedPropertyDocuments(propertyId, ids));
    setPropDocs((prev) => prev.filter((d) => !removed.has(d.id)));
  };

  const handleCreateKey = async (data: Omit<KeyRecord, 'id'>) => {
    const created = await api.createKey(data);
    setKeys((prev) => [created, ...prev]);
  };

  const handleUpdateKey = async (id: string, updates: Partial<KeyRecord>) => {
    const updated = await api.updateKey(id, updates);
    setKeys((prev) => prev.map((k) => (k.id === id ? updated : k)));
  };

  const saveLinkedReminder = async (source:ReminderTodoSource, when:string|null) => {
    const saved=await api.setLinkedReminder(source,when);
    if(saved)setTodos(prev=>[saved,...prev.filter(t=>t.id!==saved.id)]);
  };
  const syncReminderToPersonalTodo = async (source: ReminderTodoSource) => {
    if (!activeUserIdRef.current) return;
    await saveLinkedReminder(source,source.remindAt || null);
  };
  const openReminderSource = async (ref:LinkedReminderRef) => {
    if(ref.sourceType==='workorder' && canAccessView(activeUser,'workorders',moduleConfig) && workorders.some(w=>w.id===ref.sourceId&&!w.archived)){
      setWorkorderSubTab('list');setSelectedWorkOrderId(ref.sourceId);setCurrentView('workorders');return;
    }
    if(ref.sourceType==='project' && canAccessView(activeUser,'projects',moduleConfig) && projects.some(p=>p.id===ref.sourceId&&!p.archived)){
      setProjectSection('portfolio');setSelectedProjectId(ref.sourceId);setCurrentView('projects');return;
    }
    if(ref.sourceType==='property' && canAccessView(activeUser,'properties',moduleConfig) && properties.some(p=>p.id===ref.sourceId&&!p.archived)){
      setLokalSection('list');setSelectedPropertyId(ref.sourceId);setCurrentView('properties');return;
    }
    if(ref.sourceType==='action' && moduleConfig.modules.annual!==false && canAccess(activeUser,'annual','read')){
      try{
        const list=plannedActions.some(a=>a.id===ref.sourceId)?plannedActions:await api.getPlannedActions();
        const item=list.find(a=>a.id===ref.sourceId);
        if(item){setAnnualYear(item.year);setAnnualReminderFocus({id:item.id,stamp:Date.now()});setEconomySection('annual');setCurrentView('economy');return;}
      }catch{ /* show the same readable error */ }
    }
    setBannerNotice('Källan finns inte längre eller är inte tillgänglig.');
  };

  // --- Handlers for WorkOrders ---
  const handleCreateWorkOrder = async (data: Partial<WorkOrder>) => {
    const created = await api.createWorkOrder(data);
    setWorkorders((prev) => [created, ...prev]);
    if (created.remindAt) {
      await syncReminderToPersonalTodo(buildWorkOrderReminderSource(created, properties)).catch(
        () => {}
      );
    }
    await Promise.all([
      refreshEconomy(),
      refreshNotifications(),
      api.getTodos().then(setTodos).catch(() => {}),
    ]);
    return created;
  };

  const handleUpdateWorkOrder = async (
    id: string, updates: Partial<WorkOrder> & { expectedUpdatedAt?: string },
  ) => {
    const advisoryLockOnly = Object.keys(updates).every((key) => key === 'lockedAt' || key === 'lockedBy');
    const observed = workorders.find((workorder) => workorder.id === id);
    const expectedUpdatedAt = updates.expectedUpdatedAt || observed?.updatedAt;
    const updated = await api.updateWorkOrder(id,
      advisoryLockOnly ? updates : { ...updates, expectedUpdatedAt },
      advisoryLockOnly ? { requireOnline: true } : undefined,
    );
    setWorkorders((prev) => prev.map((w) => w.id === id ? updated : w));
    if ('remindAt' in updates) {
      await syncReminderToPersonalTodo(buildWorkOrderReminderSource(updated, properties)).catch(
        () => {}
      );
    }
    await Promise.all([refreshEconomy(), refreshNotifications()]);
  };

  const handleQuickAssignWorkOrder = async (woId: string, assignedTo: string) => {
    await handleUpdateWorkOrder(woId, { assignedTo });
  };

  const handleAddWorkOrderLog = async (id: string, by: string, text: string) => {
    const updated = await api.addWorkOrderLog(id, by || activeUser.name, text);
    setWorkorders((prev) => prev.map((w) => (w.id === id ? updated : w)));
  };

  const handleSendWorkOrderOrder = async (
    id: string,
    order: {
      supplierId: string;
      supplierName: string;
      supplierEmail: string;
      subject: string;
      body: string;
    }
  ) => {
    const updated = await api.sendWorkOrderSupplierOrder(id, order);
    setWorkorders((prev) => prev.map((w) => (w.id === id ? updated : w)));
    await refreshNotifications();
  };

  const handleDeleteWorkOrder = async (id: string) => {
    await api.deleteWorkOrder(id);
    setWorkorders((prev) => prev.filter((w) => w.id !== id));
    await refreshEconomy();
  };

  // --- Handlers for Installations & Equipment ---
  const handleCreateInstallation = async (data: Omit<Installation, 'id'>) => {
    const created = await api.createInstallation(data);
    setInstallations((prev) => [created, ...prev]);
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  const handleUpdateInstallation = async (id: string, updates: Partial<Installation>) => {
    const updated = await api.updateInstallation(id, updates);
    setInstallations((prev) => prev.map((i) => (i.id === id ? updated : i)));
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  const handleReplaceInstallation = async (id: string, newData: Omit<Installation, 'id'>) => {
    const res = await api.replaceInstallation(id, newData);
    setInstallations((prev) => [
      res.replacement,
      ...prev.map((i) => (i.id === id ? res.previous : i)),
    ]);
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  const handleCreateEquipment = async (data: Omit<EquipmentItem, 'id' | 'history'>) => {
    const created = await api.createEquipment(data);
    setEquipment((prev) => [created, ...prev]);
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  const handleUpdateEquipment = async (id: string, updates: Partial<EquipmentItem>) => {
    const updated = await api.updateEquipment(id, updates);
    setEquipment((prev) => prev.map((e) => (e.id === id ? updated : e)));
    api.getPropertyLogs().then(setPropertyLogs).catch(() => {});
  };

  // --- Handlers for Economy & Suppliers ---
  const getPurchaseOrigin = (row: PurchaseItem): { view: 'projects' | 'workorders'; id: string } | null => {
    if (row.source === 'workorder' && row.refId && isViewEnabled('workorders', moduleConfig) &&
      canAccess(activeUser, 'workorders', 'read') && workorders.some((item) => item.id === row.refId)) {
      return { view: 'workorders', id: row.refId };
    }
    if (row.source === 'project' && isViewEnabled('projects', moduleConfig) && canAccess(activeUser, 'projects', 'read')) {
      const id = row.refId || row.projectId;
      if (id && projects.some((item) => item.id === id)) return { view: 'projects', id };
    }
    return null;
  };

  const handleOpenPurchaseSource = (row: PurchaseItem) => {
    const origin = getPurchaseOrigin(row);
    if (!origin) return;
    if (origin.view === 'workorders') {
      setSelectedProjectId(null);
      setWorkorderSubTab('list');
      setSelectedWorkOrderId(origin.id);
    } else {
      setSelectedWorkOrderId(null);
      setSelectedProjectId(origin.id);
    }
    setCurrentView(origin.view);
  };

  const handleCreatePurchase = async (data: Partial<PurchaseItem>) => {
    await api.createPurchase(data);
    await refreshEconomy();
  };

  const handleUpdatePurchase = async (id: string, updates: Partial<PurchaseItem>) => {
    await api.updatePurchase(id, updates);
    await refreshEconomy();
  };

  const handleDeletePurchase = async (id: string) => {
    await api.deletePurchase(id);
    await refreshEconomy();
  };

  const handleUpdateBudget = async (year: number, updates: Partial<AnnualBudget>) => {
    const updated = await api.updateBudget(year, updates);
    setBudget(updated);
  };

  const handleCreateSupplier = async (data: Omit<Supplier, 'id'>): Promise<Supplier> => {
    const created = await api.createSupplier(data);
    setSuppliers((prev) => [created, ...prev]);
    return created;
  };

  const handleUpdateSupplier = async (id: string, updates: Partial<Supplier>) => {
    const updated = await api.updateSupplier(id, updates);
    setSuppliers((prev) => prev.map((s) => (s.id === id ? updated : s)));
  };

  const handleCreatePropertyOwner = async (data: Omit<PropertyOwner, 'id'>) => {
    const created = await api.createPropertyOwner(data);
    setPropertyOwners((prev) => [created, ...prev]);
  };

  const handleUpdatePropertyOwner = async (id: string, updates: Partial<PropertyOwner>) => {
    const updated = await api.updatePropertyOwner(id, updates);
    setPropertyOwners((prev) => prev.map((o) => (o.id === id ? updated : o)));
  };

  const handleDeletePropertyOwner = async (id: string) => {
    await api.deletePropertyOwner(id);
    setPropertyOwners((prev) => prev.filter((o) => o.id !== id));
  };

  // --- Handlers for Årshjul ---
  const handleCreatePlannedAction = async (data: Omit<PlannedAction, 'id'>) => {
    const created = await api.createPlannedAction(data);
    setPlannedActions((prev) => [...prev, created]);
  };

  const handleUpdatePlannedAction = async (id: string, updates: Partial<PlannedAction>) => {
    const updated = await api.updatePlannedAction(id, updates);
    setPlannedActions((prev) => prev.map((a) => (a.id === id ? updated : a)));
  };

  const handleCreateWorkOrderFromPlannedAction = async (id: string) => {
    const res = await api.createWorkOrderFromPlannedAction(id);
    setPlannedActions((prev) => prev.map((a) => (a.id === id ? res.action : a)));
    setWorkorders((prev) => [res.workOrder, ...prev]);
    await Promise.all([refreshEconomy(), refreshNotifications()]);
    setSelectedWorkOrderId(res.workOrder.id);
    setCurrentView('workorders');
  };

  // --- Handlers for Todos ---
  const handleCreateTodo = async (
    data: Partial<TodoItem> & {
      text: string;
      category?: TodoItem['category'];
      ownerUserId?: string;
    }
  ) => {
    const created = await api.createTodo(data);
    setTodos((prev) => [created, ...prev]);
  };

  const handleUpdateTodo = async (id: string, updates: Partial<TodoItem>) => {
    const updated = await api.updateTodo(id, updates);
    setTodos((prev) => prev.map((t) => (t.id === id ? updated : t)));
  };

  const handleDeleteTodo = async (id: string) => {
    await api.deleteTodo(id);
    setTodos((prev) => prev.filter((t) => t.id !== id));
  };

  // --- Handlers for News, Notifications, Absences, WorkOrder Extra, Keys, Outcome & Profile ---
  const handleCreateNews = async (data: Partial<NewsItem>) => {
    const created = await api.createNews({ ...data, author: activeUser.name });
    setNews((prev) => [created, ...prev]);
    api.getNotifications(activeUser.name).then(setNotifications).catch(() => {});
  };

  const handleUpdateNews = async (id: string, updates: Partial<NewsItem>) => {
    const updated = await api.updateNews(id, updates);
    setNews((prev) => prev.map((n) => (n.id === id ? updated : n)));
  };

  const handleDeleteNews = async (id: string) => {
    await api.deleteNews(id);
    setNews((prev) => prev.filter((n) => n.id !== id));
  };

  const handleMarkNotificationRead = async (id: string) => {
    const updated = await api.markNotificationRead(id);
    setNotifications((prev) => prev.map((n) => (n.id === id ? updated : n)));
  };

  const handleMarkAllNotificationsRead = async () => {
    await api.markAllNotificationsRead(activeUser.name);
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleClickNotificationRef = (ref?: AppNotification['ref'] | string) => {
    if (!ref) return;
    if (typeof ref === 'string') {
      if (ref.startsWith('wo:')) {
        const woId = ref.slice(3);
        setWorkorderSubTab('list');
        setSelectedWorkOrderId(woId);
        setCurrentView('workorders');
      } else if (ref === 'absence') {
        setWorkorderSubTab('list');
        setCurrentView('workorders');
      } else if (ref === 'news') {
        setCurrentView('dashboard');
      }
      return;
    }
    if (ref.type === 'workorder' && ref.id) {
      setWorkorderSubTab('list');
      setSelectedWorkOrderId(ref.id);
      setCurrentView('workorders');
    } else if (ref.type === 'absence') {
      setWorkorderSubTab('list');
      setCurrentView('workorders');
    } else if (ref.type === 'news') {
      setCurrentView('dashboard');
    }
  };

  const handleBatchWorkOrders = async (params: {
    action: 'status' | 'assign' | 'close' | 'merge' | 'archive' | 'unarchive';
    ids: string[];
    value?: string;
    targetId?: string;
  }) => {
    await api.batchWorkOrders(params);
    const woRes = await api.getWorkOrders();
    setWorkorders(woRes);
    await refreshEconomy();
  };

  const handleCloneWorkOrder = async (id: string) => {
    const cloned = await api.cloneWorkOrder(id);
    setWorkorders((prev) => [cloned, ...prev]);
    return cloned;
  };

  const handleUnlockWorkOrder = async (id: string, reason: string) => {
    const unlocked = await api.unlockWorkOrder(id, reason);
    setWorkorders((prev) => prev.map((w) => (w.id === id ? unlocked : w)));
  };

  const handleIssueKeyReceipt = async (keyId: string) => {
    const updated = await api.issueKeyReceipt(keyId, 'link');
    setKeys((prev) => prev.map((k) => (k.id === keyId ? updated : k)));
    return updated;
  };

  const loadOutcomeYear = async (y: number) => {
    const res = await api.getOutcome(y);
    setOutcomeData(res.data);
    setOutcomeYears(res.years);
  };

  const handleImportOutcome = async (data: OutcomeData) => {
    const saved = await api.importOutcome(data);
    setOutcomeData(saved);
    const res = await api.getOutcome(saved.year);
    setOutcomeYears(res.years);
  };

  const handleDeleteOutcome = async (yearToDelete: number) => {
    await api.deleteOutcome(yearToDelete);
    const res = await api.getOutcome(economyYear);
    setOutcomeData(res.data);
    setOutcomeYears(res.years);
  };

  const handleAddManualOutcomeRow = async (
    targetYear: number,
    payload: {
      date: string;
      kind: 'drift' | 'invest';
      sek: number;
      supplier?: string;
      text?: string;
      konto?: string;
      obj?: string;
    }
  ) => {
    const saved = await api.addManualOutcomeRow(targetYear, payload);
    setOutcomeData(saved);
    setOutcomeYears((prev) => Array.from(new Set([...prev, saved.year])).sort((a, b) => b - a));
  };

  const handleImportManualOutcomeRows = async (
    targetYear: number,
    rows: Array<{
      kind: 'drift' | 'invest';
      date: string;
      sek: number;
      supplier?: string;
      text?: string;
      konto?: string;
      obj?: string;
    }>
  ): Promise<number> => {
    const res = await api.importManualOutcomeRows(targetYear, rows);
    setOutcomeData(res.data);
    setOutcomeYears((prev) => Array.from(new Set([...prev, res.data.year])).sort((a, b) => b - a));
    return res.added;
  };

  const handleUpdateManualOutcomeBudget = async (
    targetYear: number,
    nextBudget: { driftSek?: number; driftTotalSek?: number; investSek?: number; capitalSek?: number }
  ) => {
    const saved = await api.updateManualOutcomeBudget(targetYear, nextBudget);
    setOutcomeData(saved);
    setOutcomeYears((prev) => Array.from(new Set([...prev, saved.year])).sort((a, b) => b - a));
  };

  const handleDeleteManualOutcomeRow = async (targetYear: number, rowId: string) => {
    const saved = await api.deleteManualOutcomeRow(targetYear, rowId);
    setOutcomeData(saved);
    const res = await api.getOutcome(targetYear);
    setOutcomeYears(res.years);
  };

  const handleExportAnnualReport = async (reportYear: number) => {
    const canEco =
      moduleConfig.modules.economy !== false && canAccess(activeUser, 'economy', 'read');
    const canAnnual =
      moduleConfig.modules.annual !== false && canAccess(activeUser, 'annual', 'read');

    const [reportPurchases, reportBudget, reportOutcome, reportActions] = await Promise.all([
      !canEco
        ? Promise.resolve<PurchaseItem[]>([])
        : reportYear === economyYear
          ? Promise.resolve(purchases)
          : api.getPurchases(reportYear).catch(() => []),
      !canEco
        ? Promise.resolve<AnnualBudget>({ year: reportYear, driftBudgetSek: 0, investBudgetSek: 0 })
        : reportYear === economyYear
          ? Promise.resolve(budget)
          : api
              .getBudget(reportYear)
              .catch(() => ({ year: reportYear, driftBudgetSek: 0, investBudgetSek: 0 })),
      !canEco
        ? Promise.resolve<OutcomeData | null>(null)
        : reportYear === economyYear
          ? Promise.resolve(outcomeData)
          : api
              .getOutcome(reportYear)
              .then((res) => res.data)
              .catch(() => null),
      !canAnnual
        ? Promise.resolve<PlannedAction[]>([])
        : Promise.resolve(plannedActions.filter(action => action.year === reportYear)),
    ]);

    exportAnnualReportPdf({
      year: reportYear,
      projects,
      properties,
      plannedActions: reportActions,
      purchases: reportPurchases,
      budget: reportBudget,
      outcome: reportOutcome,
    });
  };

  const handleSaveUserProfile = useCallback(async (updates: UserProfileUpdate) => {
    const targetUserId = activeUserIdRef.current;
    if (!targetUserId) return;

    const seq = ++profileSaveSeqRef.current;
    // Wait for confirmation before applying privacy exceptions or a saved landing preference.
    if (updates.publicRoleContacts === undefined && updates.preferredStartView === undefined) setUsers((prev) =>
      prev.map((u) => {
        if (u.id !== targetUserId) return u;
        const nextProfile = applyUserProfileUpdate(u.profile, updates);
        return {
          ...u,
          ...(updates.title !== undefined ? { title: updates.title } : {}),
          ...(updates.phone !== undefined ? { phone: updates.phone } : {}),
          profile: nextProfile,
        };
      })
    );

    const task = profileSaveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        const savedProfile = await api.updateUserProfile(targetUserId, updates);
        if (profileSaveSeqRef.current === seq) {
          const { title, phone, ...restProfile } = savedProfile;
          setUsers((prev) =>
            prev.map((u) =>
              u.id === targetUserId
                ? {
                    ...u,
                    ...(title !== undefined ? { title } : {}),
                    ...(phone !== undefined ? { phone } : {}),
                    profile: restProfile,
                  }
                : u
            )
          );
        }
      });
    profileSaveQueueRef.current = task;
    await task;
  }, []);

  const handleChangeAppearance = useCallback(
    (nextOrUpdater: AppearanceConfig | ((prev: AppearanceConfig) => AppearanceConfig)) => {
      const resolved =
        typeof nextOrUpdater === 'function'
          ? nextOrUpdater(appearanceRef.current)
          : nextOrUpdater;
      const next = normalizeAppearance(resolved);
      appearanceRef.current = next;
      setAppearance(next);
      if (isAuthenticatedRef.current) {
        void handleSaveUserProfile({ appearance: next });
      }
    },
    [handleSaveUserProfile]
  );

  // Leverantörsportal via URL (?supplier=<token>)
  if (urlSupplierToken) {
    return (
      <SupplierReportPortal
        token={urlSupplierToken}
        onUpdated={() => {
          if (isAuthenticated) void loadAllData();
        }}
        onExit={() => {
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('supplier');
            window.history.replaceState({}, '', url.pathname + url.search);
          }
          setUrlSupplierToken('');
        }}
      />
    );
  }

  // Nyckelkvittens via URL (?receipt=<token>)
  if (urlReceiptToken) {
    return (
      <KeyReceiptPortal
        token={urlReceiptToken}
        onSigned={() => {
          if (isAuthenticated) void loadAllData();
        }}
        onExit={() => {
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('receipt');
            window.history.replaceState({}, '', url.pathname + url.search);
          }
          setUrlReceiptToken('');
        }}
      />
    );
  }

  // Ärendespårning via URL (?track=<token>)
  if (urlTrackToken) {
    return (
      <CustomerTrackPortal
        token={urlTrackToken}
        onUpdated={() => {
          if (isAuthenticated) void loadAllData();
        }}
        onExit={() => {
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('track');
            window.history.replaceState({}, '', url.pathname + url.search);
          }
          setUrlTrackToken('');
        }}
      />
    );
  }

  // QR Kundportal (via URL ?portal=felanmalan or in-app preview)
  if (isUrlPortalMode) {
    return (
      <CustomerPortal
        initialPropertyId={urlPortalPropertyId}
        onOpenTrackPortal={(token) => setUrlTrackToken(token)}
        onWorkOrderCreated={(wo) => {
          if (isAuthenticated) {
            setWorkorders((prev) => [wo, ...prev]);
            void api.getTodos().then(setTodos).catch(() => {});
          }
        }}
        onExitPortal={() => {
          if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            url.searchParams.delete('portal');
            url.searchParams.delete('propertyId');
            window.history.replaceState({}, '', url.pathname + url.search);
          }
          setIsUrlPortalMode(false);
        }}
      />
    );
  }

  if (inAppPortalPropertyId !== null) {
    return (
      <CustomerPortal
        initialPropertyId={inAppPortalPropertyId}
        initialProperties={properties}
        initialOccupancies={occupancies}
        isEmbeddedPreview
        onOpenTrackPortal={(token) => {
          setInAppPortalPropertyId(null);
          setUrlTrackToken(token);
        }}
        onExitPortal={() => setInAppPortalPropertyId(null)}
        onWorkOrderCreated={async (wo) => {
          if (isAuthenticated) {
            setWorkorders((prev) => [wo, ...prev]);
            await Promise.all([
              refreshEconomy(),
              api.getTodos().then(setTodos).catch(() => {}),
            ]);
          }
        }}
      />
    );
  }

  // Encrypted Start Gate & Login Gate
  if (!isAuthenticated && databaseView) {
    return (
      <DisconnectedDatabaseView
        mode={databaseView}
        onReconnect={() => {
          void api.connectDatabaseExpress().catch(() => {}).finally(() => setDatabaseView(null));
        }}
      />
    );
  }
  if (!isAuthenticated) {
    return (
      <LoginGate
        initialMissingWarning={gateMissingWarning}
        onAuthenticated={handleLoginAuthenticated}
        onOpenFaultPortal={() => setInAppPortalPropertyId('')}
      />
    );
  }

  // Active project selection
  const selectedProject = projects.find((p) => p.id === selectedProjectId);
  const selectedProperty = selectedProject
    ? properties.find((prop) => prop.id === selectedProject.propertyId)
    : undefined;
  const projectTasks = selectedProjectId
    ? tasks.filter((t) => t.projectId === selectedProjectId)
    : [];
  const projectDocuments = selectedProjectId
    ? documents.filter((d) => d.projectId === selectedProjectId)
    : [];
  const projectMeetings = selectedProjectId
    ? meetings.filter((m) => m.projectId === selectedProjectId)
    : [];

  const activeProjectsCount = projects.filter((p) => p.status !== 'Avslutat').length;
  const openWorkOrdersCount = workorders.filter(
    (w) => w.status !== 'Klart' && w.status !== 'Stängd'
  ).length;
  const todayIso = new Date().toISOString().slice(0, 10);
  const pendingActionsCount =
    todos.filter((t) => !t.done).length +
    workorders.filter(
      (w) =>
        w.status !== 'Klart' &&
        w.status !== 'Stängd' &&
        (w.priority === 1 || (w.dueDate && w.dueDate < todayIso))
    ).length;

  const breadcrumbTitle =
    currentView === 'projects' && selectedProject ? selectedProject.projectNumber : undefined;

  const hasViewAccess = canAccessView(activeUser, currentView, moduleConfig);
  const tourViews = [...new Set(TOUR_CHAPTERS.map((c) => c.view))].filter((view) => canAccessView(activeUser, view as never, moduleConfig));
  const canEditTodos = canAccess(activeUser, 'users', 'edit');

  return (
    <PurgeAccess.Provider value={allowPurge}>
    <UserPrefsProvider
      userId={activeUser.id}
      profile={activeUser.profile}
      onSaveProfile={handleSaveUserProfile}
    >
      <div className="ds-shell min-h-screen flex flex-col font-sans antialiased selection:bg-[var(--ds-accent)] selection:text-[var(--ds-accent-ink)]">
      <a href="#main-content" className="ds-skip-link">
        Hoppa till innehållet
      </a>
      {/* Google Maps Demo Key Quota Warning Banner */}
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 w-full bg-amber-50 border-b border-amber-300 px-4 py-2.5 text-xs text-amber-950 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Google Maps Platform quota reached. To unlock higher limits, set up your own Google
              Cloud project with a Maps API key:{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-900 hover:text-amber-700"
              >
                Quota exceeded troubleshooting &amp; setup guide
              </a>
              .
            </span>
          </div>
          <IconActionButton action="close"
            onClick={() => setGmpQuotaExceeded(false)}
            className="p-1 text-amber-800 hover:text-amber-950 rounded cursor-pointer shrink-0"
            aria-label="Stäng varning"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>
      )}

      <div className="flex-1 flex min-h-0">
        {/* Left Workspace Sidebar */}
        <WorkspaceSidebar
          currentView={currentView}
          onViewChange={(view) => {
            setCurrentView(view);
            setSelectedProjectId(null);
            if (view === 'workorders') {
              setSelectedWorkOrderId(null);
              if (isDemoRuntime()) setWorkorderSubTab(activeUser.role === 'coordinator' ? 'assignments' : 'list');
            }
            if (view !== 'properties') {
              setSelectedPropertyId(null);
            } else {
              setSelectedPropertyId(null);
              setLokalSection('list');
            }
            if (view === 'economy') {
              setEconomyPropertyFilter('all');
              setEconomySection(canAccess(activeUser, 'economy', 'read') ? 'ledger' : 'annual');
            }
            if (view === 'projects') {
              setProjectSection('portfolio');
            }
          }}
          activeProjectsCount={activeProjectsCount}
          openWorkOrdersCount={openWorkOrdersCount}
          pendingActionsCount={pendingActionsCount}
          moduleConfig={moduleConfig}
          activeUser={activeUser}
          mobileOpen={mobileMenuOpen}
          onCloseMobile={() => setMobileMenuOpen(false)}
          activeAdminTool={verktygSection ?? adminToolsTab}
          onOpenAdminTool={(tab) => {
            if (tab === 'fastighetshjalpen' || tab === 'ramImport') {
              setVerktygSection(tab);
              setCurrentView('jsonGraph');
              window.setTimeout(() => document.getElementById(`verktyg-${tab}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
              return;
            }
            setVerktygSection(null);
            if (tab === 'privacyScrub') { setCurrentView('privacyScrub'); return; }
            if (tab === 'tables' || tab === 'archive') {
              setMaintenanceSubTab(tab);
              setSettingsSubTab('maintenance');
              setCurrentView('settings');
              return;
            }
            if (tab === 'database') {
              setSettingsSubTab('dbSync');
              setCurrentView('settings');
              return;
            }
            setAdminToolsTab(tab);
            setCurrentView('jsonGraph');
          }}
        />

        {/* Right Shell: Top Bar + Main Content */}
        <div className="flex-1 flex flex-col min-w-0">
          <Navbar
            currentView={currentView}
            lokalSection={lokalSection}
            economySection={economySection}
            projectSection={projectSection}
            settingsSubTab={settingsSubTab}
            onViewChange={navigateTo}
            onCreateAction={handleCreateAction}
            onOpenSearch={() => setIsSearchOpen(true)}
            onOpenHelp={() => setIsHelpOpen(true)}
            onOpenAppearance={() => {
              setSettingsSubTab('appearance');
              setCurrentView('settings');
            }}
            onOpenDbSync={
              activeUser.role === 'admin'
                ? () => {
                    setSettingsSubTab('dbSync');
                    setCurrentView('settings');
                  }
                : undefined
            }
            onOpenUpdate={
              activeUser.role === 'admin'
                ? () => {
                    setSettingsSubTab('update');
                    setCurrentView('settings');
                  }
                : undefined
            }
            updateAvailableInfo={adminUpdateSummary}
            onToggleColorMode={() =>
              handleChangeAppearance((prev) => ({
                ...prev,
                mode: prev.mode === 'dark' || prev.mode === 'amoled' ? 'light' : 'dark',
              }))
            }
            activeUser={activeUser}
            users={users}
            onSwitchUser={handleSwitchUser}
            moduleConfig={moduleConfig}
            appearance={appearance}
            breadcrumbTitle={breadcrumbTitle}
            onToggleMobile={() => setMobileMenuOpen((v) => !v)}
            notifications={notifications}
            onMarkNotificationRead={handleMarkNotificationRead}
            onMarkAllNotificationsRead={handleMarkAllNotificationsRead}
            onClickNotificationRef={handleClickNotificationRef}
            onOpenProfile={() => setIsProfileOpen(true)}
            onDataReloaded={() => loadAllData(undefined, { silent: true })}
            authMode={authMode}
            vaultState={vaultState}
            onLogout={() => void handleLogout()}
            onDisconnectDatabase={authMode === 'express' && typeof window !== 'undefined' &&
              ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
              ? handleDisconnectDatabase : undefined}
            onOpenChangePassword={() => setIsChangePasswordOpen(true)}
          />


          {bannerNotice && (
            <div
              role="status"
              className="w-full bg-teal-50 border-b border-teal-200 px-4 py-2 text-xs text-teal-950 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2 min-w-0">
                <RefreshCw className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                <span>{bannerNotice}</span>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setBannerNotice(null)}
                className="p-1 text-teal-800 hover:text-teal-950 rounded cursor-pointer shrink-0"
                aria-label="Stäng meddelande"
              >
                <X className="w-3.5 h-3.5" />
              </IconActionButton>
            </div>
          )}

          {(() => {
            const maintenance = evaluateMaintenance(moduleConfig.maintenance);
            if (maintenance.active && activeUser.role !== 'admin') {
              return (
                <main id="main-content" tabIndex={-1} className="ds-main-container flex-1 w-full mx-auto px-4 py-16 focus:outline-none">
                  <div role="status" className="max-w-lg mx-auto bg-white border border-amber-300 rounded-2xl p-8 text-center space-y-3">
                    <div className="text-4xl" aria-hidden="true">🛠️</div>
                    <h1 className="text-xl font-bold">Underhåll pågår</h1>
                    <p className="text-sm text-slate-600">{maintenance.message}</p>
                    {maintenance.expectedBackAt && (
                      <p className="text-sm font-medium">Beräknas tillbaka: {new Date(maintenance.expectedBackAt).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' })}</p>
                    )}
                    <p className="text-xs text-slate-500">Du behöver inte göra något. Ladda om sidan om en stund.</p>
                    <IconActionButton action="refresh" type="button" onClick={() => window.location.reload()} className="ds-btn-primary px-4 py-2 text-xs font-medium cursor-pointer">Ladda om</IconActionButton>
                  </div>
                </main>
              );
            }
            return null;
          })()}
          {(() => {
            const maintenance = evaluateMaintenance(moduleConfig.maintenance);
            if (maintenance.active && activeUser.role !== 'admin') return null;
            if (!maintenance.scheduled && !(maintenance.active && activeUser.role === 'admin')) return null;
            return (
              <div role="status" className="w-full bg-amber-50 border-b border-amber-300 px-4 py-2 text-xs text-amber-950 text-center">
                {maintenance.active
                  ? '🛠️ Underhåll pågår för kollegorna. Du som admin kan arbeta vidare — stäng av under Inställningar → Moduler.'
                  : `🛠️ Kommande underhåll ${maintenance.scheduledStartAt ? new Date(maintenance.scheduledStartAt).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' }) : ''}${maintenance.scheduledEndAt ? `–${new Date(maintenance.scheduledEndAt).toLocaleString('sv-SE', { timeStyle: 'short' })}` : ''}. ${maintenance.message}`}
              </div>
            );
          })()}

          <main
            id="main-content"
            tabIndex={-1}
            className={`${evaluateMaintenance(moduleConfig.maintenance).active && activeUser.role !== 'admin' ? 'hidden ' : ''}ds-main-container flex-1 w-full min-w-0 overflow-x-hidden mx-auto px-4 sm:px-6 lg:px-8 py-6 pb-24 lg:pb-6 focus:outline-none${
              mainFadeIn ? ' ds-main-fade-in' : ''
            }`}
          >
            <Suspense fallback={<PageSkeleton label="Laddar sidan…" />}>
            {isLoading ? (
              <PageSkeleton label="Laddar lokaler, ärenden, projekt och ekonomi…" />
            ) : !hasViewAccess ? (
              <div className="max-w-lg mx-auto my-12 bg-white border border-slate-200 rounded-xl p-6 text-center space-y-3">
                <div className="w-10 h-10 rounded-full bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
                  <Lock className="w-5 h-5" />
                </div>
                <h2 className="text-base font-bold text-slate-900">Behörighet saknas</h2>
                <p className="text-xs text-slate-600">
                  Inloggad användare <span className="font-semibold">{activeUser.name}</span> har
                  inte åtkomst till den här sidan enligt sin roll/behörighet.
                </p>
                <button
                  type="button"
                  onClick={() => setCurrentView('dashboard')}
                  className="ds-btn-primary px-4 py-2 text-xs font-medium cursor-pointer"
                >
                  Tillbaka till Översikt
                </button>
              </div>
            ) : (
              <div key={currentView} className="ds-view-enter">
                {currentView === 'dashboard' && (
                  <DashboardOverview
                    key={activeUser.id}
                    activeUser={activeUser}
                    onSaveOverview={(dashPrefs) => handleSaveUserProfile({ dashPrefs })}
                    users={users}
                    moduleConfig={moduleConfig}
                    projects={projects}
                    properties={properties}
                    meetings={meetings}
                    workorders={workorders}
                    installations={installations}
                    purchases={purchases}
                    budget={budget}
                    plannedActions={currentYearActions}
                    todos={todos}
                    news={news}
                    onNavigate={navigateTo}
                    onSelectProject={(id) => {
                      setSelectedProjectId(id);
                      setCurrentView('projects');
                    }}
                    onOpenWorkOrder={(id) => {
                      setWorkorderSubTab('list');
                      setSelectedWorkOrderId(id);
                      setCurrentView('workorders');
                    }}
                    onNewWorkOrder={() => handleCreateAction('workorder')}
                    onQuickAssignWorkOrder={handleQuickAssignWorkOrder}
                    onToggleTodo={(id, done) => handleUpdateTodo(id, { done })}
                    onCreateTodo={(payload) =>
                      typeof payload === 'string'
                        ? handleCreateTodo({
                            text: payload,
                            category: 'allmänt',
                            ownerUserId: activeUser.id,
                          })
                        : handleCreateTodo({
                            ...payload,
                            ownerUserId: payload.ownerUserId || activeUser.id,
                          })
                    }
                    onUpdateTodo={handleUpdateTodo}
                    onOpenReminderSource={(ref)=>void openReminderSource(ref)}
                    onDeleteTodo={handleDeleteTodo}
                    onCreateNews={handleCreateNews}
                    onUpdateNews={handleUpdateNews}
                    onDeleteNews={handleDeleteNews}
                    ramImportNode={RamImportPanel ? (
                      <Suspense fallback={null}>
                        <RamImportPanel
                          onApplied={(user) => { setActiveUserId(user.id); activeUserIdRef.current = user.id; void loadAllData(user.id, { silent: true }); }}
                          onCleared={(user) => { setActiveUserId(user.id); activeUserIdRef.current = user.id; void loadAllData(user.id, { silent: true }); }}
                        />
                      </Suspense>
                    ) : undefined}
                  />
                )}

                {(currentView === 'workorders' || workOrderCreateHost === currentView) && (
                  <div className={currentView !== 'workorders' ? 'hidden' : 'contents'}><WorkorderManager
                    workorders={workorders}
                    properties={properties}
                    occupancies={occupancies}
                    projects={projects}
                    suppliers={suppliers}
                    users={users}
                    moduleConfig={moduleConfig}
                    subTab={workorderSubTab}
                    onSubTabChange={setWorkorderSubTab}
                    initialSelectedId={currentView === 'workorders' ? selectedWorkOrderId : null}
                    onSelectedIdChange={currentView === 'workorders' ? setSelectedWorkOrderId : undefined}
                    initialCreatePropertyId={preselectWoPropId}
                    openCreateInitially={openCreateWorkOrderOnNav}
                    stayOnPageAfterCreate={currentView !== 'workorders'}
                    canEdit={canAccess(activeUser, 'workorders', 'edit')}
                    canOrder={canAccess(activeUser, 'orders', 'edit')}
                    canEditCreateCosts={canAccess(activeUser, 'orders', 'edit') || canAccess(activeUser, 'economy', 'edit')}
                    activeUserId={activeUser.id}
                    activeUserName={activeUser.name}
                    onClearSelection={() => setSelectedWorkOrderId(null)}
                    onConsumeCreateFlag={() => {
                      setOpenCreateWorkOrderOnNav(false);
                      setPreselectWoPropId(null);
                    }}
                    onCreateWorkOrder={handleCreateWorkOrder}
                    onSetLinkedReminder={canMakeReminder ? w=>setLinkedReminderSource(buildWorkOrderReminderSource(w,properties)) : undefined}
                    linkedReminderOf={id=>reminderTime('workorder',id)}
                    onUpdateWorkOrder={handleUpdateWorkOrder}
                    onAddLog={handleAddWorkOrderLog}
                    onSendOrder={handleSendWorkOrderOrder}
                    onDeleteWorkOrder={handleDeleteWorkOrder}
                    onCreateSupplier={
                      canAccess(activeUser, 'economy', 'edit') ||
                      canAccess(activeUser, 'orders', 'edit')
                        ? handleCreateSupplier
                        : undefined
                    }
                    onBatchWorkOrders={handleBatchWorkOrders}
                    onCloneWorkOrder={handleCloneWorkOrder}
                    onUnlockWorkOrder={activeUser.role === 'admin' ? handleUnlockWorkOrder : undefined}
                    onRefreshData={() => loadAllData(undefined, { silent: true })}
                    onAiLearnedState={async (aiState) => {
                      const saved = await api.updateModuleConfig({ aiState });
                      setModuleConfig(saved);
                    }}
                  /></div>
                )}

                {currentView === 'projects' && (
                  <>
                    <ProjectList
                      key={activeUser.id}
                      activeUser={activeUser}
                      onMoveProject={async (project, status) => {
                        if (!canAccess(activeUser, 'projects', 'edit') || project.archived || project.status === 'Avslutat' || status === 'Avslutat')
                          throw new Error('Öppna projektet för att kontrollera behörighet och status.');
                        const log = { id: `plog-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: new Date().toISOString().slice(0, 16),
                          by: activeUser.name, text: 'Bytte projektfas från ' + project.status + ' till ' + status + '.' };
                        await handleUpdateProject({ status, expectedUpdatedAt: project.updatedAt, logs: [log, ...(project.logs || [])] }, project.id);
                      }}
                      projects={projects}
                      properties={properties}
                      meetings={meetings}
                      tasks={tasks}
                      workorders={workorders}
                      plannedActions={currentYearActions}
                      annualYear={annualYear}
                      onAnnualYearChange={setAnnualYear}
                      canViewAnnual={
                        moduleConfig.modules.annual !== false &&
                        canAccess(activeUser, 'annual', 'read')
                      }
                      canEditAnnual={canAccess(activeUser, 'annual', 'edit')}
                      canCreateWorkOrder={canAccess(activeUser, 'workorders', 'edit')}
                      onCreatePlannedAction={handleCreatePlannedAction}
                      onUpdatePlannedAction={handleUpdatePlannedAction}
                      onCreateWorkOrderFromPlannedAction={handleCreateWorkOrderFromPlannedAction}
                    onSetActionReminder={canMakeReminder ? a=>setLinkedReminderSource(buildActionReminderSource(a,properties)) : undefined}
                    actionReminderOf={id=>reminderTime('action',id)}
                    annualReminderFocus={annualReminderFocus}
                      onExportAnnualReport={handleExportAnnualReport}
                      subView={projectSection}
                      onSubViewChange={setProjectSection}
                      canEdit={canAccess(activeUser, 'projects', 'edit')}
                      onSelectProject={(id) => setSelectedProjectId(id)}
                      onSelectWorkOrder={(id) => {
                        setWorkorderSubTab('list');
                        setSelectedWorkOrderId(id);
                        setCurrentView('workorders');
                      }}
                      onUpdateTask={handleUpdateTask}
                      onUpdateWorkOrder={handleUpdateWorkOrder}
                      onNewProject={() => {
                        setPreselectedTemplateForNewProject(null);
                        setIsCreateProjectOpen(true);
                      }}
                    />
                    {selectedProject && (
                      <ProjectDetail
                        project={selectedProject}
                        property={selectedProperty}
                        properties={properties}
                        tasks={projectTasks}
                        documents={projectDocuments}
                        meetings={projectMeetings}
                        workorders={workorders}
                        users={users}
                        templates={templates}
                        canEdit={canAccess(activeUser, 'projects', 'edit')}
                        activeUserName={activeUser.name}
                        onBack={() => setSelectedProjectId(null)}
                        onSetLinkedReminder={canMakeReminder ? ()=>setLinkedReminderSource(buildProjectReminderSource(selectedProject,properties)) : undefined}
                        linkedReminderAt={reminderTime('project',selectedProject.id)}
                        onUpdateProject={handleUpdateProject}
                        onDeleteProject={handleDeleteProject}
                        onDuplicateProject={handleDuplicateProject}
                        onUpdateTask={handleUpdateTask}
                        onCreateTask={handleCreateTask}
                        onDeleteTask={handleDeleteTask}
                        onCreateDocument={handleCreateDocument}
                        onUpdateDocument={handleUpdateDocument}
                        onDeleteDocument={handleDeleteDocument}
                        onCreateMeeting={handleCreateMeeting}
                        onConvertActionToTask={handleConvertActionToTask}
                        onSyncOutlook={handleSyncOutlook}
                        onOpenTeamsModal={() => setTeamsNotifyProject(selectedProject)}
                        onSaveAsTemplate={handleSaveProjectAsTemplate}
                        onApplyTemplate={handleApplyTemplateToProject}
                        onUpdateWorkOrder={handleUpdateWorkOrder}
                        onSelectWorkOrder={(id) => {
                          setWorkorderSubTab('list');
                          setSelectedWorkOrderId(id);
                          setCurrentView('workorders');
                        }}
                      />
                    )}
                  </>
                )}

                {(currentView === 'properties' || quickCreate === 'property') && (
                  <div className={currentView === 'dashboard' ? 'hidden' : 'contents'}><PropertyRegister
                    properties={properties}
                    projects={projects}
                    workorders={workorders}
                    installations={installations}
                    equipment={equipment}
                    keys={keys}
                    occupancies={occupancies}
                    propertyOwners={propertyOwners}
                    boundaries={boundaries}
                    propDocs={propDocs}
                    propertyLogs={propertyLogs}
                    suppliers={suppliers}
                    purchases={purchases}
                    economyYear={economyYear}
                    moduleConfig={moduleConfig}
                    activeUserRole={activeUser.role}
                    subView={quickCreate === 'property' ? 'list' : lokalSection}
                    onSubViewChange={quickCreate ? undefined : setLokalSection}
                    canViewMap={
                      moduleConfig.modules.map !== false &&
                      canAccess(activeUser, 'map', 'read')
                    }
                    canViewCompare={isModuleKeyEnabled('compare', moduleConfig)}
                    canViewPassage={
                      isModuleKeyEnabled('passage', moduleConfig, activeUser.role) &&
                      canAccess(activeUser, 'passage', 'read')
                    }
                    canViewEconomy={
                      moduleConfig.modules.economy !== false &&
                      canAccess(activeUser, 'economy', 'read')
                    }
                    canEditPassage={canAccess(activeUser, 'passage', 'edit')}
                    initialSelectedPropertyId={quickCreate ? null : selectedPropertyId}
                    onSelectedPropertyIdChange={quickCreate ? undefined : setSelectedPropertyId}
                    openCreateInitially={openCreatePropertyOnNav}
                    onConsumeCreateFlag={() => setOpenCreatePropertyOnNav(false)}
                    canEdit={canAccess(activeUser, 'properties', 'edit')}
                    isAdmin={canAccess(activeUser, 'users', 'edit')}
                    canVerifyPublicProperty={activeUser.role === 'admin'}
                    activeUserId={activeUser.id}
                    activeUserName={activeUser.name}
                    onSelectProject={(id) => {
                      setSelectedProjectId(id);
                      setCurrentView('projects');
                    }}
                    onSelectWorkOrder={(id) => {
                      setWorkorderSubTab('list');
                      setSelectedWorkOrderId(id);
                      setCurrentView('workorders');
                    }}
                    onCreateWorkOrderForProperty={
                      canAccess(activeUser, 'workorders', 'edit') &&
                      isViewEnabled('workorders', moduleConfig)
                        ? openWorkOrderCreate
                        : undefined
                    }
                    onOpenEconomyForProperty={(propertyId) => {
                      setEconomyPropertyFilter(propertyId);
                      setEconomySection('ledger');
                      setCurrentView('economy');
                    }}
                    onOpenCustomerPortal={(propertyId) => setInAppPortalPropertyId(propertyId)}
                    onCreateProperty={handleCreateProperty}
                    onUpdateProperty={handleUpdateProperty}
                    onRemoveProperty={allowPurge ? handleRemoveProperty : undefined}
                    onCreateOccupancy={handleCreateOccupancy}
                    onUpdateOccupancy={handleUpdateOccupancy}
                    onDeleteOccupancy={allowPurge ? handleDeleteOccupancy : undefined}
                    onCreatePropertyOwner={handleCreatePropertyOwner}
                    onUpdatePropertyOwner={handleUpdatePropertyOwner}
                    onDeletePropertyOwner={allowPurge ? handleDeletePropertyOwner : undefined}
                    boundaryFocus={boundaryFocus}
                    onImportSefReference={!quickCreate && activeUser.role === 'admin' ? async file => {
                      const result = await api.importSefReference(file);
                      setBoundaries(await api.getBoundaries());
                      return result;
                    } : undefined}
                    onSaveBoundary={async (data: {
                      propertyId: string;
                      area: string;
                      responsible: BoundaryParty;
                      note?: string;
                    }) => {
                      const saved = await api.upsertBoundary(data);
                      setBoundaries((prev) => {
                        const idx = prev.findIndex((b) => b.id === saved.id);
                        if (idx >= 0) {
                          const next = [...prev];
                          next[idx] = saved;
                          return next;
                        }
                        return [...prev, saved];
                      });
                    }}
                    onSetLinkedReminder={canMakeReminder ? p=>setLinkedReminderSource(buildPropertyReminderSource(p)) : undefined}
                    linkedReminderOf={id=>reminderTime('property',id)}
                    onCreateKey={handleCreateKey}
                    onUpdateKey={handleUpdateKey}
                    onCreatePropDoc={handleCreatePropDoc}
                    onUpdatePropDoc={handleUpdatePropDoc}
                    onArchivePropDoc={handleArchivePropDoc}
                    onPurgeArchivedPropDocs={allowPurge ? handlePurgeArchivedPropDocs : undefined}
                    onCreateInstallation={handleCreateInstallation}
                    onUpdateInstallation={handleUpdateInstallation}
                    onReplaceInstallation={handleReplaceInstallation}
                    onCreateEquipment={handleCreateEquipment}
                    onUpdateEquipment={handleUpdateEquipment}
                    onIssueKeyReceipt={handleIssueKeyReceipt}
                    onRefreshData={() => loadAllData(undefined, { silent: true })}
                  /></div>
                )}

                {currentView === 'lbp' && (
                  <LbpView
                    properties={properties}
                    occupancies={occupancies}
                    onOpenProperty={(id) => { setSelectedPropertyId(id); setLokalSection('list'); setCurrentView('properties'); }}
                    canEdit={canAccess(activeUser, 'properties', 'edit')}
                  />
                )}

                {(currentView === 'economy' || quickCreate === 'purchase' || quickCreate === 'supplier' || quickCreate === 'annual') && (
                  <div className={currentView === 'dashboard' ? 'hidden' : 'contents'}><EconomyDashboard
                    year={economyYear}
                    onYearChange={setEconomyYear}
                    purchases={purchases}
                    budget={budget}
                    projects={projects}
                    properties={properties}
                    occupancies={occupancies}
                    suppliers={suppliers}
                    annualYear={annualYear}
                    onAnnualYearChange={setAnnualYear}
                    plannedActions={currentYearActions}
                    activeSubTab={quickCreate === 'annual' ? 'annual' : quickCreate === 'supplier' ? 'suppliers' : quickCreate === 'purchase' ? 'ledger' : economySection}
                    onSubTabChange={quickCreate ? undefined : setEconomySection}
                    canViewEconomy={
                      moduleConfig.modules.economy !== false &&
                      canAccess(activeUser, 'economy', 'read')
                    }
                    canViewAnnual={
                      moduleConfig.modules.annual !== false &&
                      canAccess(activeUser, 'annual', 'read')
                    }
                    canEdit={canAccess(activeUser, 'economy', 'edit')}
                    canEditAnnual={canAccess(activeUser, 'annual', 'edit')}
                    canCreateWorkOrder={canAccess(activeUser, 'workorders', 'edit')}
                    initialPropertyId={economyPropertyFilter}
                    openCreateMode={openCreateEconomyMode}
                    onConsumeCreateFlag={() => setOpenCreateEconomyMode(null)}
                    onCreatePurchase={handleCreatePurchase}
                    onUpdatePurchase={handleUpdatePurchase}
                    onDeletePurchase={handleDeletePurchase}
                    canOpenPurchaseSource={(row) => Boolean(getPurchaseOrigin(row))}
                    onOpenPurchaseSource={handleOpenPurchaseSource}
                    purchaseOrdererName={activeUser.name}
                    onUpdateBudget={handleUpdateBudget}
                    onCreateSupplier={handleCreateSupplier}
                    onUpdateSupplier={handleUpdateSupplier}
                    onCreatePlannedAction={handleCreatePlannedAction}
                    onUpdatePlannedAction={handleUpdatePlannedAction}
                    onCreateWorkOrderFromPlannedAction={handleCreateWorkOrderFromPlannedAction}
                    onSetActionReminder={canMakeReminder ? a=>setLinkedReminderSource(buildActionReminderSource(a,properties)) : undefined}
                    actionReminderOf={id=>reminderTime('action',id)}
                    annualReminderFocus={annualReminderFocus}
                    outcome={outcomeData}
                    outcomeYears={outcomeYears}
                    onOutcomeYearChange={loadOutcomeYear}
                    onImportOutcome={handleImportOutcome}
                    onDeleteOutcome={handleDeleteOutcome}
                    onAddManualRow={handleAddManualOutcomeRow}
                    onImportManualRows={handleImportManualOutcomeRows}
                    onUpdateManualBudget={handleUpdateManualOutcomeBudget}
                    onDeleteManualRow={allowPurge ? handleDeleteManualOutcomeRow : undefined}
                    onExportAnnualReport={handleExportAnnualReport}
                  /></div>
                )}

                {currentView === 'components' && isModuleKeyEnabled('components', moduleConfig) && (
                  <ComponentRegisterView
                    properties={properties}
                    occupancies={occupancies}
                    canEdit={canAccess(activeUser, 'properties', 'edit') || canAccess(activeUser, 'annual', 'edit')}
                    canCreateWorkOrder={isViewEnabled('workorders', moduleConfig) && canAccess(activeUser, 'workorders', 'edit')}
                    onCreateWorkOrder={handleCreateWorkOrder}
                    actorName={activeUser.name}
                  />
                )}

                {currentView === 'reuse' && isModuleKeyEnabled('reuse', moduleConfig) && (
                  <ReuseView
                    properties={properties}
                    installations={installations}
                    canEdit={canAccess(activeUser, 'properties', 'edit')}
                    activeUserName={activeUser.name}
                  />
                )}

                {(currentView === 'passageInventory' || quickCreate === 'passage') &&
                  isModuleKeyEnabled('passage', moduleConfig, activeUser.role) &&
                  canAccess(activeUser, 'passage', 'read') && (
                    <div className={currentView === 'dashboard' ? 'hidden' : 'contents'}><PassageAlarmInventoryView
                      openCreateInitially={openCreatePassageOnNav}
                      onConsumeCreateFlag={() => setOpenCreatePassageOnNav(false)}
                      properties={properties}
                      occupancies={occupancies}
                      canEdit={canAccess(activeUser, 'passage', 'edit')}
                      activeUserName={activeUser.name}
                      onOpenProperty={(id) => {
                        setSelectedPropertyId(id);
                        setLokalSection('list');
                        setCurrentView('properties');
                      }}
                    /></div>
                  )}

                {currentView === 'privacyScrub' &&
                  isModuleKeyEnabled('privacyScrub', moduleConfig) && (
                    <PrivacyScrubberView key={activeUser.id} properties={properties} propertyOwners={propertyOwners}
                      occupancies={occupancies} boundaries={boundaries} userId={activeUser.id}
                      pdfBatch={canAccess(activeUser, 'properties', 'edit') ? pdfBatch : undefined}
                      publicRoleContacts={activeUser.profile?.publicRoleContacts}
                      onSavePublicRoleContacts={(publicRoleContacts) => handleSaveUserProfile({ publicRoleContacts })}
                    />
                  )}

                {(currentView === 'guides' || currentView === 'presentation') &&
                  canAccessView(activeUser, 'guides', moduleConfig) &&
                  canAccessView(activeUser, 'presentation', moduleConfig) && (
                    <nav aria-label="Lathundar och presentation" className="mb-4 flex flex-wrap gap-2">
                      {(['guides', 'presentation'] as const).map((view) => (
                        <button key={view} type="button" onClick={() => navigateTo(view)}
                          aria-current={currentView === view ? 'page' : undefined}
                          className={`${currentView === view ? 'ds-btn-primary' : 'ds-btn-secondary'} px-3 py-2 text-sm`}>
                          {view === 'guides' ? 'Lathundar' : 'Presentation'}
                        </button>
                      ))}
                    </nav>
                  )}

                {currentView === 'presentation' && isModuleKeyEnabled('presentation', moduleConfig) && (
                  <PresentationStudio config={moduleConfig.presentation} canAdmin={activeUser.role === 'admin'}
                    canGuide={canAccessView(activeUser, 'guides', moduleConfig)} onGuides={() => navigateTo('guides')}
                    onSave={async (presentation) => {
                      if (activeUser.role !== 'admin') throw new Error('Bara admin får ändra presentationen.');
                      const next = await api.updateModuleConfig({ presentation });
                      if (!next?.presentation) throw new Error('Servern bekräftade inte att presentationen sparades.');
                      setModuleConfig(next);
                    }} />
                )}

                {currentView === 'guides' &&
                  isModuleKeyEnabled('guides', moduleConfig) && (
                    <GuidesView
                      guides={moduleConfig.guides || EMPTY_GUIDES}
                      canEdit={!activeUser || activeUser.role === 'admin'}
                      activeUserName={activeUser?.name || 'Administratör'}
                      onSaveGuides={async (nextGuides) => {
                        const updated = await api.updateModuleConfig({ guides: nextGuides });
                        setModuleConfig(updated);
                      }}
                    />
                  )}

                {currentView === 'guidedFault' && isViewEnabled('workorders', moduleConfig) && (
                  <section className="ds-card p-5 sm:p-6 max-w-2xl">
                    <h1 className="text-xl font-semibold">Felanmälan</h1>
                    {canAccess(activeUser, 'workorders', 'edit') && (
                      <IconActionButton action="add" type="button" className="ds-btn-primary mt-4" onClick={() => openWorkOrderCreate()}>Nytt ärende</IconActionButton>
                    )}
                  </section>
                )}

                {currentView === 'jsonGraph' &&
                  canAccessView(activeUser, 'jsonGraph', moduleConfig) && (
                    <div className="space-y-4">
                      {/* Verktyg: Fastighetshjälpens hem (tillsammans med ?-hjälpen). Aldrig på översikten eller i synfältet. */}
                      <section id="verktyg-fastighetshjalpen" aria-label="Fastighetshjälpen" className="scroll-mt-24">
                        <h2 className="sr-only">Fastighetshjälpen</h2>
                        <Suspense fallback={null}>
                          <FastighetshjalpenInsightsPanel workorders={workorders} properties={properties} />
                        </Suspense>
                      </section>
                      {RamImportPanel && (
                        <section id="verktyg-ramImport" aria-label="Testa med egen data" className="scroll-mt-24">
                        <h2 className="sr-only">Testa med egen data</h2>
                        <Suspense fallback={null}>
                          <RamImportPanel
                            onApplied={(user) => {
                              setActiveUserId(user.id);
                              activeUserIdRef.current = user.id;
                              void loadAllData(user.id, { silent: true });
                            }}
                            onCleared={(user) => {
                              setActiveUserId(user.id);
                              activeUserIdRef.current = user.id;
                              void loadAllData(user.id, { silent: true });
                            }}
                          />
                        </Suspense>
                        </section>
                      )}
                    <DatabaseTableToolView
                      properties={properties}
                      initialTab={adminToolsTab}
                      visibleTabs={VERKTYG_VISIBLE_TABS}
                      onDataChanged={() => void loadAllData(undefined, { silent: true })}
                    />
                    </div>
                  )}

                {(currentView === 'settings' || quickCreate === 'user' && activeUser.role === 'admin') && (
                  <div className={currentView === 'dashboard' ? 'hidden' : 'contents'}><ModuleManager
                    moduleConfig={moduleConfig}
                    onSaveModuleConfig={handleSaveModuleConfig}
                    appearance={appearance}
                    onChangeAppearance={handleChangeAppearance}
                    initialSubTab={quickCreate === 'user' ? 'users' : settingsSubTab}
                    onSubTabChange={quickCreate ? undefined : setSettingsSubTab}
                    canEditModules={activeUser.role === 'admin'}
                    canViewUsers={activeUser.role === 'admin'}
                    canEditUsers={activeUser.role === 'admin'}
                    canEditTodos={canEditTodos}
                    canViewM365={
                      moduleConfig.modules.m365 !== false &&
                      canAccess(activeUser, 'm365', 'read')
                    }
                    canViewImportExport={
                      moduleConfig.modules.importExport !== false &&
                      canAccess(activeUser, 'importExport', 'read')
                    }
                    activeUser={activeUser}
                    users={users}
                    todos={todos}
                    openCreateUserInitially={openCreateUserOnNav}
                    onConsumeUserCreateFlag={() => setOpenCreateUserOnNav(false)}
                    onCreateUser={handleCreateUser}
                    onUpdateUser={handleUpdateUser}
                    onSetUserPassword={handleSetUserPassword}
                    onSwitchUser={handleSwitchUser}
                    onCreateTodo={handleCreateTodo}
                    onUpdateTodo={handleUpdateTodo}
                    onDeleteTodo={handleDeleteTodo}
                    authMode={authMode}
                    vaultState={vaultState}
                    properties={properties}
                    workorders={workorders}
                    projects={projects}
                    installations={installations}
                    purchases={purchases}
                    suppliers={suppliers}
                    plannedActions={plannedActions}
                    keys={keys}
                    onDataChanged={() => loadAllData(undefined, { silent: true })}
                    onDisconnectDatabase={
                      authMode === 'express' &&
                      typeof window !== 'undefined' &&
                      ['127.0.0.1', 'localhost', '[::1]'].includes(window.location.hostname)
                        ? handleDisconnectDatabase
                        : undefined
                    }
                    initialMaintenanceTab={maintenanceSubTab}
                    onUpdateSummaryChange={handleAdminUpdateSummaryChange}
                  /></div>
                )}
              </div>
            )}
            </Suspense>
          </main>

          <footer className="border-t border-[var(--ds-border)] bg-[var(--ds-surface-solid)] px-3 py-1.5 text-xs text-[var(--ds-muted)] sm:px-6">
            <div className="ds-main-container mx-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1">
              {authMode === 'demo' && (
                <span className="mr-auto shrink-0" title="Demo — påhittade data, ändringar sparas inte" aria-label="Demo med påhittade data">
                  Demo<span className="hidden sm:inline"> — påhittade data</span>
                </span>
              )}
              <BugReportButton
                moduleConfig={moduleConfig}
                currentModule={currentView}
                appVersion={__FASTIGHET_BUILD__.version}
                language={resolveLanguage({ stored: loadStoredLanguage(), orgDefault: moduleConfig.setup?.language })}
                isAdmin={activeUser.role === 'admin'}
                onSaveConfig={async (updates) => { const saved = await api.updateModuleConfig(updates); setModuleConfig(saved); }}
              />
              <p className="min-w-0 tabular-nums break-words" aria-label="Programversion">
                <span className="sr-only sm:not-sr-only">Version </span>{__FASTIGHET_BUILD__.version}
                {(__FASTIGHET_BUILD__.channel && !buildReleaseTag) || __FASTIGHET_BUILD__.revision
                  ? ` · ${[buildReleaseTag ? '' : __FASTIGHET_BUILD__.channel, __FASTIGHET_BUILD__.revision].filter(Boolean).join(' ')}`
                  : ''}
                {' · '}<span className="sr-only sm:not-sr-only">Senast ändrad </span>{buildChangedAt
                  ? <time dateTime={buildChangedAt}>{buildChangedLabel}</time>
                  : buildChangedLabel}
              </p>
              {buildReleaseUrl && (
                <a href={buildReleaseUrl} target="_blank" rel="noopener noreferrer"
                  className="shrink-0 underline underline-offset-2 hover:text-[var(--ds-ink-strong)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                  aria-label={`Öppna GitHub-release ${buildReleaseTag} i ny flik`}>
                  Release {buildReleaseTag} ↗
                </a>
              )}
            </div>
          </footer>
        </div>
      </div>

      {/* Global Modals */}
      <GlobalSearchModal
        occupancies={occupancies}
        isOpen={isSearchOpen}
        onClose={() => setIsSearchOpen(false)}
        activeUser={activeUser}
        moduleConfig={moduleConfig}
        projects={projects}
        properties={properties}
        propDocs={propDocs}
        boundaries={boundaries}
        onSelectBoundary={(rule) => {
          setSelectedPropertyId(null);
          setBoundaryFocus({id: rule.id, area: rule.area});
          setLokalSection('boundaries');
          setCurrentView('properties');
        }}
        workorders={workorders}
        tasks={tasks}
        suppliers={suppliers}
        plannedActions={plannedActions}
        onSelectProject={(id) => {
          setSelectedProjectId(id);
          setCurrentView('projects');
        }}
        onSelectWorkOrder={(id) => {
          setSelectedWorkOrderId(id);
          setCurrentView('workorders');
        }}
        onSelectProperty={(id) => {
          setSelectedPropertyId(id);
          setLokalSection('list');
          setCurrentView('properties');
        }}
        onNavigate={navigateTo}
      />


      <HelpHintChip onOpenHelp={() => setIsHelpOpen(true)} />
      <PageHelpModal
        isOpen={isHelpOpen}
        pageKey={
          currentView === 'properties' && lokalSection !== 'list'
            ? lokalSection
            : currentView === 'economy' && economySection === 'annual'
            ? 'annual'
            : currentView === 'projects' && projectSection === 'timeline'
            ? 'timeline'
            : currentView === 'settings' && settingsSubTab === 'users'
            ? 'users'
            : currentView === 'settings' && settingsSubTab === 'm365'
            ? 'm365'
            : currentView === 'settings' && settingsSubTab === 'data'
            ? 'importExport'
            : currentView
        }
        onClose={() => setIsHelpOpen(false)}
        onStartTour={() => setIsTourOpen(true)}
      />

      <CreateProjectModal
        properties={properties}
        users={users}
        activeUser={activeUser}
        templates={templates}
        initialTemplate={preselectedTemplateForNewProject}
        isOpen={isCreateProjectOpen}
        onClose={() => {
          setIsCreateProjectOpen(false);
          setPreselectedTemplateForNewProject(null);
        }}
        onCreate={handleCreateProject}
        onCreateTemplate={canAccess(activeUser, 'projects', 'edit')
          ? (template) => handleCreateTemplate({ ...template, createdBy: activeUser.name })
          : undefined}
      />

      <ProjectTemplateManager
        templates={templates}
        isOpen={isTemplateManagerOpen}
        onClose={() => setIsTemplateManagerOpen(false)}
        onSelectTemplateForNewProject={(tpl) => {
          setIsTemplateManagerOpen(false);
          setPreselectedTemplateForNewProject(tpl);
          setIsCreateProjectOpen(true);
        }}
        onCreateTemplate={async (template) => { await handleCreateTemplate(template); }}
        onDeleteTemplate={handleDeleteTemplate}
      />

      {teamsNotifyProject && (
        <TeamsNotifyModal
          project={teamsNotifyProject}
          isOpen={!!teamsNotifyProject}
          onClose={() => setTeamsNotifyProject(null)}
          onSend={handleSendTeams}
        />
      )}

      <ProfileModal
        isOpen={isProfileOpen}
        onClose={() => setIsProfileOpen(false)}
        activeUser={activeUser}
        startViewOptions={getStartViewOptions(activeUser, moduleConfig)}
        onSaveProfile={handleSaveUserProfile}
        onOpenAppearance={() => {
          setSettingsSubTab('appearance');
          setCurrentView('settings');
        }}
        onStartTour={() => setIsTourOpen(true)}
      />

      <GuidedTour
        isOpen={isTourOpen}
        allowedViews={tourViews}
        role={activeUser.role}
        onClose={() => setIsTourOpen(false)}
        onNavigateView={(view) => navigateTo(view as never)}
      />

      <PasswordChangeModal
        isOpen={mustChangePassword || isChangePasswordOpen}
        forced={mustChangePassword}
        userName={activeUser.name}
        onClose={() => setIsChangePasswordOpen(false)}
        onSavePassword={async (newPassword) => {
          const res = await api.changeOwnPassword(activeUser.id, newPassword);
          setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
          setMustChangePassword(false);
          setIsChangePasswordOpen(false);
        }}
      />
      {linkedReminderSource && <LinkedReminderModal
        key={buildReminderSourceKey(linkedReminderSource.sourceType,linkedReminderSource.sourceId)}
        source={linkedReminderSource}
        current={reminderTime(linkedReminderSource.sourceType,linkedReminderSource.sourceId)}
        initialValue={reminderItem(linkedReminderSource.sourceType,linkedReminderSource.sourceId) ? undefined
          : normalizeReminderSchedule(linkedReminderSource.remindAt)?.reminderAt}
        onCancel={()=>setLinkedReminderSource(null)}
        onSave={async (when)=>{
          await saveLinkedReminder(linkedReminderSource,when);
          setLinkedReminderSource(null);
          setBannerNotice(when?'Påminnelsen finns i Mina uppgifter.':'Påminnelsen är borttagen från Mina uppgifter.');
        }} />}
      <TaskReminderToast
        reminders={dueReminders}
        onSnooze={(todo, minutes) => {
          void handleUpdateTodo(todo.id, {
            reminderAt: computeSnoozeIso(minutes),
            reminderDismissedAt: null,
          });
        }}
        onComplete={(todo) => {
          void handleUpdateTodo(todo.id, { done: true });
        }}
        onDismiss={(todo) => {
          void handleUpdateTodo(todo.id, {
            reminderDismissedAt: new Date().toISOString(),
          });
        }}
        onEdit={(todo) => setReminderEditTodo(todo)}
      />

      <TaskEditModal
        task={reminderEditTodo}
        isOpen={Boolean(reminderEditTodo)}
        properties={properties}
        onClose={() => setReminderEditTodo(null)}
        onSave={async (data) => {
          if (!reminderEditTodo) return;
          await handleUpdateTodo(reminderEditTodo.id, {
            text: data.title,
            title: data.title,
            notes: data.notes,
            dueDate: data.dueDate,
            dueTime: data.dueTime,
            objectNo: data.objectNo,
            category: data.category,
            important: data.important,
            myDayDate: data.myDayDate,
            repeat: data.repeat,
            subtasks: data.subtasks,
            images: data.images,
            reminderAt: data.reminderAt,
          });
        }}
        onDelete={allowPurge ? handleDeleteTodo : undefined}
      />

      {isAuthenticated && authMode !== 'demo' && (
        <>
          <DbConnectionGuardModal
            isOpen={
              autoConflictFailed && localDbSnap.status === 'conflict' && !dbBackendConnected
            }
            mode={autoConflictFailed && localDbSnap.status === 'conflict' ? 'conflict' : 'offline'}
            localSnap={localDbSnap}
            serverFilePath={serverDbFilePath}
            checking={dbChecking}
            onRetryConnect={verifyDbConnection}
            onLinkFile={async () => {
              const ok = await localFileDb.linkExistingFile();
              if (ok) {
                await loadAllData(activeUserIdRef.current, { silent: true });
              }
            }}
            onReconnectSavedFile={async () => {
              const ok = await localFileDb.reconnectSavedFile();
              if (ok) {
                await loadAllData(activeUserIdRef.current, { silent: true });
              }
            }}
            onMergeConflict={async () => {
              const ok = await localFileDb.syncNow({ merge: true });
              if (ok) {
                setAutoConflictFailed(false);
              }
              await loadAllData(activeUserIdRef.current, { silent: true });
            }}
            onReloadFromDisk={async () => {
              await localFileDb.reloadFromFile();
              await loadAllData(activeUserIdRef.current, { silent: true });
            }}
            onDownloadBackup={async () => {
              await localFileDb.downloadManualJson();
            }}
          />
        </>
      )}
      </div>
    </UserPrefsProvider>
    </PurgeAccess.Provider>
  );
}





// Keep the field view on the same permission checks and record store as the full app.

