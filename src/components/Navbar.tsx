import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CircleDollarSign,
  ClipboardList,
  Bell,
  Building2,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  CircleDot,
  ClipboardCheck,
  Building,
  Cloud,
  CloudOff,
  Columns2,
  Compass,
  Cpu,
  Sparkles,
  Database,
  Download,
  FileJson,
  FolderOpen,
  FolderSync,
  HardDrive,
  HelpCircle,
  Home,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Nfc,
  Moon,
  Plus,
  Recycle,
  RefreshCw,
  Save,
  Search,
  Settings,
  Shield,
  BookOpen,
  ShieldCheck,
  Sun,
  Truck,
  Upload,
  UserPlus,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { api, type OneDriveSyncStatus } from '../services/api.ts';
import { OneDriveSyncControl } from './OneDriveSyncControl.tsx';
import { isSplitPaneChild, SPLIT_VIEW_STATE_EVENT, toggleSplitWorkspace } from './SplitWorkspaceShell.tsx';

const SplitViewTopbarButton: React.FC = () => {
  const [active, setActive] = useState(false);
  useEffect(() => {
    const onState = (event: Event) => {
      const detail = (event as CustomEvent<{ open: boolean }>).detail;
      if (detail && typeof detail.open === 'boolean') setActive(detail.open);
    };
    window.addEventListener(SPLIT_VIEW_STATE_EVENT, onState);
    return () => window.removeEventListener(SPLIT_VIEW_STATE_EVENT, onState);
  }, []);
  return (
    <button
      type="button"
      onClick={toggleSplitWorkspace}
      title={active ? 'Stäng delad vy (2 fönster)' : 'Delad vy – öppna 2 fönster bredvid varandra'}
      aria-label={active ? 'Stäng delad vy' : 'Öppna 2 fönster bredvid varandra'}
      aria-pressed={active}
      className={`hidden xl:inline-flex items-center justify-center w-9 px-0 py-1.5 cursor-pointer ${
        active ? 'ds-btn-primary' : 'ds-topbar-btn'
      }`}
    >
      <Columns2 className="w-4 h-4" aria-hidden="true" />
    </button>
  );
};
import { localFileDb, LocalFileDbSnapshot } from '../utils/localFileDb.ts';
import { legacyOfflineDrafts, type LegacyOfflineDraft } from '../utils/legacyOfflineDrafts.ts';
import { omniVault, VaultSnapshotState } from '../utils/vault.ts';
import {
  AppNotification,
  AppUser,
  AppearanceConfig,
  AuthMode,
  ModuleConfig,
  ModuleKey,
  OptionalModuleKey,
  RoleKey,
  PermissionModuleKey,
  type UserStartView,
  isUserStartView,
} from '../types/index.ts';
import { isOptionalModuleEnabled } from '../utils/moduleDefaults.ts';
import { isModuleVisibleForRole } from '../utils/setupConfig.ts';
import { canAccess, canPurge, ROLE_BY_KEY } from '../utils/permissions.ts';
import { resolveOrgShortName } from '../utils/fastighetDomain.ts';

export type AppView =
  | 'dashboard'
  | 'properties'
  | 'components'
  | 'workorders'
  | 'projects'
  | 'lbp'
  | 'economy'
  | 'reuse'
  | 'passageInventory'
  | 'privacyScrub'
  | 'guidedFault'
  | 'jsonGraph'
  | 'guides'
  | 'presentation'
  | 'settings';

export type DeepNavTarget =
  | AppView
  | 'map'
  | 'compare'
  | 'passage'
  | 'boundaries'
  | 'drawings'
  | 'annual'
  | 'timeline'
  | 'm365'
  | 'importExport'
  | 'users'
  | 'planning'
  | 'absence'
  | 'reports'
  | 'assignments';

export type LokalSection = 'list' | 'map' | 'compare' | 'passage' | 'boundaries' | 'drawings';
export type EconomySubTab = 'ledger' | 'annual' | 'budget' | 'investments' | 'suppliers' | 'outcome';
export type ProjectSection = 'portfolio' | 'all' | 'timeline' | 'annual';
export type SettingsSubTab =
  | 'appearance'
  | 'modules'
  | 'users'
  | 'm365'
  | 'data'
  | 'dbSync'
  | 'maintenance'
  | 'update';

export type CreateActionKey =
  | 'workorder'
  | 'project'
  | 'property'
  | 'passage'
  | 'purchase'
  | 'supplier'
  | 'annual'
  | 'user';

export interface NavItemDef {
  id: AppView;
  moduleKey: ModuleKey;
  permModule: PermissionModuleKey;
  label: string;
  pageTitle?: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'main' | 'system';
}

export const NAV_ITEMS: NavItemDef[] = [
  { id: 'dashboard', moduleKey: 'dashboard', permModule: 'dashboard', label: 'Översikt', icon: LayoutDashboard, group: 'main' },
  { id: 'properties', moduleKey: 'properties', permModule: 'properties', label: 'Lokaler', icon: Building2, group: 'main' },
  { id: 'workorders', moduleKey: 'workorders', permModule: 'workorders', label: 'Ärenden', icon: ClipboardList, group: 'main' },
  { id: 'projects', moduleKey: 'projects', permModule: 'projects', label: 'Projekt', icon: FolderOpen, group: 'main' },
  { id: 'lbp', moduleKey: 'properties', permModule: 'properties', label: 'Lokalbehovsplan', icon: CalendarDays, group: 'main' },
  { id: 'economy', moduleKey: 'economy', permModule: 'economy', label: 'Ekonomi', icon: CircleDollarSign, group: 'main' },
  { id: 'reuse', moduleKey: 'reuse', permModule: 'properties', label: 'Återbruk', icon: Recycle, group: 'main' },
  { id: 'passageInventory', moduleKey: 'passage', permModule: 'passage', label: 'Passageinventering', pageTitle: 'Inventering passage & Larm', icon: Nfc, group: 'main' },
  { id: 'components', moduleKey: 'components', permModule: 'properties', label: 'Underhållsplan', pageTitle: 'Komponentregister & underhållsplan', icon: Building, group: 'main' },
  { id: 'privacyScrub', moduleKey: 'privacyScrub', permModule: 'dashboard', label: 'Texttvätt (GDPR)', icon: ShieldCheck, group: 'main' },
  { id: 'guidedFault', moduleKey: 'guidedFault', permModule: 'workorders', label: 'Guidad felanmälan', icon: ClipboardCheck, group: 'main' },
  { id: 'jsonGraph', moduleKey: 'jsonGraph', permModule: 'dashboard', label: 'Verktyg', icon: Database, group: 'main' },
  { id: 'presentation', moduleKey: 'presentation', permModule: 'dashboard', label: 'Presentation', icon: BookOpen, group: 'main' },
  { id: 'guides', moduleKey: 'guides', permModule: 'dashboard', label: 'Lathundar', icon: BookOpen, group: 'main' },
  { id: 'settings', moduleKey: 'settings', permModule: 'dashboard', label: 'Inställningar', icon: Settings, group: 'system' },
];


export function isModuleKeyEnabled(moduleKey: ModuleKey | 'users', config: ModuleConfig, role?: RoleKey): boolean {
  if (
    moduleKey === 'dashboard' ||
    moduleKey === 'properties' ||
    moduleKey === 'settings' ||
    moduleKey === 'users'
  ) {
    return true;
  }
  return isOptionalModuleEnabled(moduleKey as OptionalModuleKey, config, role);
}

export function isViewEnabled(view: AppView, config: ModuleConfig, role?: RoleKey): boolean {
  if (view === 'economy') {
    return isModuleKeyEnabled('economy', config) || isModuleKeyEnabled('annual', config);
  }
  if (view === 'passageInventory') {
    return isModuleKeyEnabled('passage', config, role);
  }
  const item = NAV_ITEMS.find((n) => n.id === view);
  if (!item) return true;
  return isModuleKeyEnabled(item.moduleKey, config, role);
}

export function requiredPermissionForView(view: AppView): PermissionModuleKey {
  const item = NAV_ITEMS.find((n) => n.id === view);
  return item ? item.permModule : 'dashboard';
}

export function canAccessView(user: AppUser, view: AppView, config: ModuleConfig): boolean {
  // Admin ser alltid alla moduler; lokalsamordnare bara de admin öppnat;
  // avstängda moduler döljs för övriga (data ligger kvar).
  const navItem = NAV_ITEMS.find((n) => n.id === view);
  if (
    navItem &&
    config.setup &&
    !isModuleVisibleForRole(navItem.moduleKey, config, user.role) &&
    !(view === 'economy' && isModuleVisibleForRole('annual', config, user.role))
  ) {
    return false;
  }
  if (!isViewEnabled(view, config, user.role)) return false;
  if (view === 'jsonGraph') return canPurge(user);
  if (view === 'economy') {
    return (
      (isModuleKeyEnabled('economy', config) && canAccess(user, 'economy', 'read')) ||
      (isModuleKeyEnabled('annual', config) && canAccess(user, 'annual', 'read'))
    );
  }
  return canAccess(user, requiredPermissionForView(view), 'read');
}

// Keep each route and module independent; merge only their sidebar entry.
export function getSidebarItems(user: AppUser, config: ModuleConfig, group: 'main' | 'system'): NavItemDef[] {
  const hasGuides = canAccessView(user, 'guides', config);
  const hasTools = canAccessView(user, 'jsonGraph', config) || canAccessView(user, 'privacyScrub', config);
  return NAV_ITEMS.filter((item) => {
    if (item.group !== group || item.id === 'dashboard' || item.id === 'guidedFault') return false;
    if (item.id === 'privacyScrub') return false;
    if (item.id === 'jsonGraph') return hasTools;
    if (item.id === 'presentation' && hasGuides) return false;
    return canAccessView(user, item.id, config);
  });
}

export interface StartViewOption {
  id: UserStartView;
  label: string;
}

export function getStartViewOptions(user: AppUser, config: ModuleConfig): StartViewOption[] {
  return NAV_ITEMS.flatMap(item => isUserStartView(item.id) && canAccessView(user, item.id, config)
    ? [{ id: item.id, label: getItemLabel(item, config) }]
    : []);
}

export function resolveStartView(user: AppUser, config: ModuleConfig): AppView {
  const personal = user.profile?.preferredStartView;
  const selectable = NAV_ITEMS.filter((item) => item.id !== 'guidedFault' && canAccessView(user, item.id, config));
  if (isUserStartView(personal) && selectable.some(item => item.id === personal)) return personal;
  return selectable.find((item) => item.id === user.startView)?.id || selectable[0]?.id || 'dashboard';
}

function getItemLabel(item: NavItemDef, config: ModuleConfig): string {
  const custom = config.labels[item.moduleKey];
  return custom && custom.trim() ? custom.trim() : item.label;
}

interface NavbarProps {
  currentView: AppView;
  lokalSection?: LokalSection;
  economySection?: EconomySubTab;
  projectSection?: ProjectSection;
  settingsSubTab?: SettingsSubTab;
  onViewChange: (view: DeepNavTarget) => void;
  onCreateAction: (action: CreateActionKey) => void;
  onOpenSearch: () => void;
  onOpenHelp: () => void;
  onOpenAppearance: () => void;
  onOpenDbSync?: () => void;
  onOpenUpdate?: () => void;
  updateAvailableInfo?: { updateAvailable: boolean; latestTag: string | null } | null;
  onToggleColorMode: () => void;
  activeUser: AppUser;
  users: AppUser[];
  onSwitchUser: (userId: string) => void;
  moduleConfig: ModuleConfig;
  appearance: AppearanceConfig;
  breadcrumbTitle?: string;
  onToggleMobile: () => void;
  notifications?: AppNotification[];
  onMarkNotificationRead?: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onClickNotificationRef?: (ref?: AppNotification['ref'] | string) => void;
  onOpenProfile?: () => void;
  onDataReloaded?: () => Promise<void>;
  authMode?: AuthMode;
  vaultState?: VaultSnapshotState;
  onLogout?: () => void;
  onDisconnectDatabase?: (mode: 'empty' | 'test') => Promise<string | null>;
  onOpenChangePassword?: () => void;
}

export type AdminToolTab = 'tables' | 'database' | 'attachments' | 'import' | 'rco' | 'archive';
export type SidebarToolId = AdminToolTab | 'privacyScrub' | 'fastighetshjalpen' | 'ramImport';
declare const __FASTIGHET_DEMO_BUILD__: boolean;

export interface SidebarToolItem {
  id: SidebarToolId;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

export const ADMIN_TOOL_ITEMS: SidebarToolItem[] = [
  {
    id: 'fastighetshjalpen',
    label: 'Fastighetshjälpen',
    description: 'Insikter & ignorera — aldrig på översikten',
    icon: Sparkles,
    adminOnly: true,
  },
  ...(typeof __FASTIGHET_DEMO_BUILD__ !== 'undefined' && __FASTIGHET_DEMO_BUILD__ ? [{
    id: 'ramImport' as const,
    label: 'Testa med egen data',
    description: 'Demo: db/Excel/JSON bara i RAM',
    icon: Database,
    adminOnly: true,
  }] : []),
  {
    id: 'import',
    label: 'Fil- & dokumentimport',
    description: 'Skanna mapp, OCR & länka på plats',
    icon: Upload,
    adminOnly: true,
  },
  {
    id: 'attachments',
    label: 'Bilagor & mappar',
    description: 'Mappar, register & orphan-granskning',
    icon: FolderOpen,
    adminOnly: true,
  },
  {
    id: 'rco',
    label: 'RCO-analys',
    description: 'Lokal logganalys & GDPR-tvätt',
    icon: ShieldCheck,
    adminOnly: true,
  },
  {
    id: 'privacyScrub',
    label: 'Texttvätt (GDPR)',
    description: 'Anonymisera avtal & text lokalt i RAM',
    icon: ShieldCheck,
    adminOnly: false,
  },
];

export function getVerktygItems(user: AppUser, config: ModuleConfig): SidebarToolItem[] {
  const canAdminTools = canAccessView(user, 'jsonGraph', config);
  const canPrivacyScrub = canAccessView(user, 'privacyScrub', config);
  return ADMIN_TOOL_ITEMS.filter((tool) =>
    tool.id === 'privacyScrub' ? canPrivacyScrub : canAdminTools
  ).map((tool) => {
    if (tool.id === 'privacyScrub') {
      const customLabel = config.labels.privacyScrub?.trim();
      return customLabel ? { ...tool, label: customLabel } : tool;
    }
    return tool;
  });
}

const NAV_DESCRIPTIONS: Record<AppView, string> = {
  dashboard: 'Anpassningsbar översikt, nyheter & dagens prioriteringar',
  properties: 'Lokaler, verksamheter, karta & jämför boenden',
  components: 'Komponentregister med livslängd, skick & 10-årig underhållsprognos',
  workorders: 'Öppna felanmälningar, tilldelning & arbetsorder',
  projects: 'Pågående projekt, tidslinje & portfölj',
  lbp: 'Lokalbehovsplan, bestånd & behovsprognos',
  economy: 'Beställningslista, årshjul, budget & utfall',
  reuse: 'Internt återbruk av möbler & utrustning',
  passageInventory: 'Inventering av passagesystem, dörrar, centraler & larm',
  privacyScrub: 'Anonymisera avtal & text lokalt i RAM',
  guides: 'Lathundar, rutiner och snabbreferenser',
  presentation: 'Visning av systemet med fiktiva uppgifter',
  guidedFault: 'Stegvis felanmälan, beställning & fråga',
  jsonGraph: 'Fastighetshjälpen, egen data (demo), filimport, RCO-analys & Texttvätt (GDPR)',
  settings: 'Systemdrift, databas & synk, tabeller, arkiv, användare, moduler & teman',
};

export const WorkspaceSidebar: React.FC<{
  currentView: AppView;
  onViewChange: (view: AppView) => void;
  activeProjectsCount: number;
  openWorkOrdersCount: number;
  pendingActionsCount?: number;
  moduleConfig: ModuleConfig;
  activeUser: AppUser;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  activeAdminTool?: SidebarToolId;
  onOpenAdminTool?: (tab: SidebarToolId) => void;
}> = ({
  currentView,
  onViewChange,
  activeProjectsCount,
  openWorkOrdersCount,
  pendingActionsCount = 0,
  moduleConfig,
  activeUser,
  mobileOpen,
  onCloseMobile,
  activeAdminTool = 'tables',
  onOpenAdminTool,
}) => {
  const isToolsRoute = currentView === 'jsonGraph' || currentView === 'privacyScrub';
  const verktygItems = getVerktygItems(activeUser, moduleConfig);
  const [tooltipView, setTooltipView] = useState<AppView | null>(null);
  const [toolsFlyoutOpen, setToolsFlyoutOpen] = useState(false);
  const [mobileToolsExpanded, setMobileToolsExpanded] = useState(isToolsRoute);
  const hoverTimerRef = useRef<number | null>(null);
  const toolsFlyoutRef = useRef<HTMLDivElement>(null);

  const clearHoverTimer = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearHoverTimer();
  }, []);

  useEffect(() => {
    if (isToolsRoute) {
      setMobileToolsExpanded(true);
    }
    setToolsFlyoutOpen(false);
  }, [isToolsRoute, currentView, activeAdminTool]);

  useEffect(() => {
    if (!toolsFlyoutOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (toolsFlyoutRef.current && !toolsFlyoutRef.current.contains(e.target as Node)) {
        setToolsFlyoutOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsFlyoutOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [toolsFlyoutOpen]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileOpen, onCloseMobile]);

  const badgeForItem = (id: AppView): number | null => {
    if (id === 'workorders') return openWorkOrdersCount > 0 ? openWorkOrdersCount : null;
    if (id === 'projects') return activeProjectsCount > 0 ? activeProjectsCount : null;
    if (id === 'dashboard') return pendingActionsCount > 0 ? pendingActionsCount : null;
    return null;
  };

  const handleMouseEnterItem = (id: AppView) => {
    clearHoverTimer();
    hoverTimerRef.current = window.setTimeout(() => {
      setTooltipView(id);
    }, 500);
  };

  const handleMouseLeaveItem = () => {
    clearHoverTimer();
    setTooltipView(null);
  };

  const handleSelectTool = (toolId: SidebarToolId) => {
    setToolsFlyoutOpen(false);
    clearHoverTimer();
    setTooltipView(null);
    if (toolId === 'privacyScrub') {
      onViewChange('privacyScrub');
    } else if (onOpenAdminTool) {
      onOpenAdminTool(toolId);
    } else {
      onViewChange('jsonGraph');
    }
    onCloseMobile();
  };

  const isToolActive = (toolId: SidebarToolId): boolean =>
    toolId === 'privacyScrub'
      ? currentView === 'privacyScrub'
      : currentView === 'jsonGraph' && activeAdminTool === toolId;

  const toolsTooltipDescription = canAccessView(activeUser, 'jsonGraph', moduleConfig)
    ? NAV_DESCRIPTIONS.jsonGraph
    : NAV_DESCRIPTIONS.privacyScrub;

  const renderRailGroup = (group: 'main' | 'system') => {
    const items = getSidebarItems(activeUser, moduleConfig, group);
    if (items.length === 0) return null;

    return (
      <div className="flex flex-col items-center gap-3.5 w-full">
        {items.map((item) => {
          const isToolsItem = item.id === 'jsonGraph';
          const Icon = isToolsItem ? Wrench : item.icon;
          const isActive =
            (isToolsItem && isToolsRoute) ||
            currentView === item.id ||
            (item.id === 'guides' && currentView === 'presentation');
          const label = getItemLabel(item, moduleConfig);
          const badge = badgeForItem(item.id);
          const showTooltip = tooltipView === item.id && !(isToolsItem && toolsFlyoutOpen);

          return (
            <div
              key={item.id}
              ref={isToolsItem ? toolsFlyoutRef : undefined}
              className="relative flex items-center justify-center w-full"
              onMouseEnter={() => handleMouseEnterItem(item.id)}
              onMouseLeave={handleMouseLeaveItem}
            >
              <button
                type="button"
                onClick={() => {
                  clearHoverTimer();
                  setTooltipView(null);
                  if (isToolsItem) {
                    setToolsFlyoutOpen((v) => !v);
                    return;
                  }
                  onViewChange(item.id);
                  onCloseMobile();
                }}
                onFocus={() => setTooltipView(item.id)}
                onBlur={() => setTooltipView((prev) => (prev === item.id ? null : prev))}
                aria-label={badge !== null ? `${label} (${badge} aktiva)` : label}
                aria-current={isActive ? 'page' : undefined}
                aria-haspopup={isToolsItem ? 'menu' : undefined}
                aria-expanded={isToolsItem ? toolsFlyoutOpen : undefined}
                className={`ds-nav-capsule ds-no-touch-min cursor-pointer shrink-0 ${
                  isActive || (isToolsItem && toolsFlyoutOpen) ? 'ds-nav-capsule-active' : ''
                }`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                {badge !== null && (
                  <span className="ds-nav-badge" aria-hidden="true">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>

              {isToolsItem && toolsFlyoutOpen && (
                <div
                  role="menu"
                  aria-label="Verktyg"
                  className="ds-dropdown-panel hidden lg:block absolute left-[calc(100%+10px)] bottom-0 z-50 w-80 max-w-[calc(100vw-96px)] max-h-[calc(100vh-76px)] overflow-y-auto p-2 space-y-1 text-left"
                >
                  <div className="px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--ds-muted)]">
                    Verktyg
                  </div>
                  {verktygItems.map((tool) => {
                    const ToolIcon = tool.icon;
                    const toolActive = isToolActive(tool.id);
                    return (
                      <button
                        key={tool.id}
                        type="button"
                        role="menuitem"
                        aria-current={toolActive ? 'page' : undefined}
                        onClick={() => handleSelectTool(tool.id)}
                        className={`w-full text-left px-3 py-2 rounded-lg text-xs border flex items-start gap-2.5 cursor-pointer transition-colors ${
                          toolActive
                            ? 'border-[var(--ds-accent)] shadow-[inset_3px_0_0_var(--ds-accent)]'
                            : 'border-transparent hover:bg-[var(--ds-surface-hover)] hover:border-[var(--ds-border-soft)]'
                        }`}
                        style={toolActive ? { backgroundColor: 'var(--ds-accent-soft)' } : undefined}
                      >
                        <ToolIcon
                          className="w-4 h-4 shrink-0 mt-0.5 text-[var(--ds-accent)]"
                          aria-hidden="true"
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className="font-semibold leading-tight"
                            style={{ color: toolActive ? 'var(--ds-ink-strong)' : 'var(--ds-ink)' }}
                          >
                            {tool.label}
                          </div>
                          <div className="text-[11px] text-[var(--ds-muted)] leading-snug mt-0.5">
                            {tool.description}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {showTooltip && (
                <div
                  role="tooltip"
                  className="ds-nav-tooltip hidden lg:block absolute left-[calc(100%+10px)] top-1/2 -translate-y-1/2 z-50 w-52 px-3 py-2 pointer-events-none text-left"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold leading-tight">{label}</span>
                    {badge !== null && (
                      <span
                        className="text-[11px] font-bold tabular-nums px-1.5 py-0.5 rounded"
                        style={{
                          backgroundColor: 'var(--ds-accent)',
                          color: 'var(--ds-accent-ink)',
                        }}
                      >
                        {badge}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] opacity-90 mt-0.5 leading-snug">
                    {isToolsItem ? toolsTooltipDescription : NAV_DESCRIPTIONS[item.id]}
                  </p>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const renderDrawerGroup = (group: 'main' | 'system') => {
    const items = getSidebarItems(activeUser, moduleConfig, group);
    if (items.length === 0) return null;

    return (
      <div className="flex flex-col gap-2.5 w-full">
        {items.map((item) => {
          const isToolsItem = item.id === 'jsonGraph';
          const Icon = isToolsItem ? Wrench : item.icon;
          const isActive =
            (isToolsItem && isToolsRoute) ||
            currentView === item.id ||
            (item.id === 'guides' && currentView === 'presentation');
          const label = getItemLabel(item, moduleConfig);
          const badge = badgeForItem(item.id);

          if (isToolsItem) {
            return (
              <div key={item.id} className="w-full space-y-1.5">
                <button
                  type="button"
                  onClick={() => setMobileToolsExpanded((v) => !v)}
                  aria-expanded={mobileToolsExpanded}
                  aria-current={isActive ? 'page' : undefined}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
                    isActive
                      ? 'border-[var(--ds-accent)] shadow-[inset_3px_0_0_var(--ds-accent)]'
                      : 'border-transparent hover:bg-[var(--ds-surface-hover)]'
                  }`}
                  style={isActive ? { backgroundColor: 'var(--ds-accent-soft)' } : undefined}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <span className={`ds-nav-capsule shrink-0 ${isActive ? 'ds-nav-capsule-active' : ''}`}>
                      <Icon className="w-5 h-5 shrink-0" />
                    </span>
                    <span
                      className="text-sm font-bold truncate"
                      style={{ color: isActive ? 'var(--ds-ink-strong)' : 'var(--ds-sidebar-ink)' }}
                    >
                      {label}
                    </span>
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${mobileToolsExpanded ? 'rotate-180' : ''}`}
                    style={{ color: 'var(--ds-sidebar-ink)' }}
                    aria-hidden="true"
                  />
                </button>
                {mobileToolsExpanded && (
                  <div className="pl-4 pr-1 space-y-1.5" role="menu" aria-label="Verktyg">
                    {verktygItems.map((tool) => {
                      const ToolIcon = tool.icon;
                      const toolActive = isToolActive(tool.id);
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          role="menuitem"
                          aria-current={toolActive ? 'page' : undefined}
                          onClick={() => handleSelectTool(tool.id)}
                          className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg border text-left text-xs cursor-pointer transition-colors ${
                            toolActive
                              ? 'border-[var(--ds-accent)] shadow-[inset_3px_0_0_var(--ds-accent)]'
                              : 'border-transparent hover:bg-[var(--ds-surface-hover)] hover:border-[var(--ds-border-soft)]'
                          }`}
                          style={toolActive ? { backgroundColor: 'var(--ds-accent-soft)' } : undefined}
                        >
                          <ToolIcon className="w-4 h-4 shrink-0 text-[var(--ds-accent)]" aria-hidden="true" />
                          <span
                            className="font-semibold truncate"
                            style={{ color: toolActive ? 'var(--ds-ink-strong)' : 'var(--ds-sidebar-ink)' }}
                          >
                            {tool.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          }

          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onViewChange(item.id);
                onCloseMobile();
              }}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
                isActive
                  ? 'border-[var(--ds-accent)] shadow-[inset_3px_0_0_var(--ds-accent)]'
                  : 'border-transparent hover:bg-[var(--ds-surface-hover)]'
              }`}
              style={isActive ? { backgroundColor: 'var(--ds-accent-soft)' } : undefined}
            >
              <span
                className={`ds-nav-capsule shrink-0 ${isActive ? 'ds-nav-capsule-active' : ''}`}
              >
                <Icon className="w-5 h-5 shrink-0" />
                {badge !== null && (
                  <span className="ds-nav-badge" aria-hidden="true">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </span>
              <span
                className="text-sm font-bold truncate"
                style={{ color: isActive ? 'var(--ds-ink-strong)' : 'var(--ds-sidebar-ink)' }}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  const desktopRail = (
    <div className="ds-sidebar flex flex-col items-center h-full border-r w-[72px]">
      {/* Home / Översikt Icon Capsule (exact 40x40 aligned with nav rail) */}
      <div className="h-14 w-full border-b border-inherit flex items-center justify-center shrink-0">
        <button
          type="button"
          onClick={() => {
            onViewChange('dashboard');
            onCloseMobile();
          }}
          title="Hem — Översikt"
          aria-label="Hem — Översikt"
          aria-current={currentView === 'dashboard' ? 'page' : undefined}
          className={`ds-nav-capsule ds-no-touch-min cursor-pointer ${
            currentView === 'dashboard' ? 'ds-nav-capsule-active' : ''
          }`}
          style={
            currentView === 'dashboard'
              ? undefined
              : {
                  backgroundColor: 'var(--ds-accent-soft)',
                  color: 'var(--ds-accent)',
                  borderColor: 'var(--ds-accent-border)',
                }
          }
        >
          <Home className="w-5 h-5 shrink-0" />
        </button>
      </div>

      {/* Minimalist Vertical Icon Rail */}
      <nav
        aria-label="Huvudmeny"
        className="flex-1 w-full py-4 px-2 flex flex-col items-center justify-start gap-4"
      >
        {renderRailGroup('main')}
      </nav>

    </div>
  );

  const mobileDrawer = (
    <div className="ds-sidebar flex flex-col h-full border-r w-64">
      <div className="h-14 px-4 border-b border-inherit flex items-center justify-between gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            onViewChange('dashboard');
            onCloseMobile();
          }}
          className="flex items-center gap-3 min-w-0 cursor-pointer"
        >
          <span
            className={`ds-nav-capsule shrink-0 ${
              currentView === 'dashboard' ? 'ds-nav-capsule-active' : ''
            }`}
            style={
              currentView === 'dashboard'
                ? undefined
                : {
                    backgroundColor: 'var(--ds-accent-soft)',
                    color: 'var(--ds-accent)',
                    borderColor: 'var(--ds-accent-border)',
                  }
            }
          >
            <Home className="w-5 h-5 shrink-0" />
          </span>
          <span className="font-display font-bold text-sm tracking-tight whitespace-nowrap truncate">
            Lokalsamordning
          </span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          className="p-1.5 rounded-lg shrink-0 cursor-pointer"
          style={{ color: 'var(--ds-sidebar-ink)' }}
          title="Stäng meny" aria-label="Stäng meny"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto p-3 flex flex-col justify-between gap-4">
        {renderDrawerGroup('main')}
        <div className="pt-3 border-t border-inherit space-y-2">
          {renderDrawerGroup('system')}
        </div>
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop Fixed Vertical Icon Rail */}
      <aside className="hidden lg:block shrink-0 sticky top-0 h-screen z-40">
        {desktopRail}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-900/45 flex"
          onClick={onCloseMobile}
        >
          <div className="relative h-full" onClick={(e) => e.stopPropagation()}>
            {mobileDrawer}
          </div>
        </div>
      )}
    </>
  );
};

export const Navbar: React.FC<NavbarProps> = ({
  currentView,
  lokalSection = 'list',
  economySection = 'ledger',
  projectSection = 'portfolio',
  settingsSubTab = 'appearance',
  onViewChange,
  onCreateAction,
  onOpenSearch,
  onOpenHelp,
  onOpenAppearance,
  onOpenDbSync,
  onOpenUpdate,
  updateAvailableInfo,
  onToggleColorMode,
  activeUser,
  users,
  onSwitchUser,
  moduleConfig,
  appearance,
  breadcrumbTitle,
  onToggleMobile,
  notifications = [],
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onClickNotificationRef,
  onOpenProfile,
  onDataReloaded,
  authMode = 'express',
  vaultState,
  onLogout,
  onOpenChangePassword,
}) => {
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [dbStatus, setDbStatus] = useState<'connected' | 'offline' | 'checking'>('checking');
  const [offlineDrafts, setOfflineDrafts] = useState<LegacyOfflineDraft[]>([]);
  const ownOfflineDrafts = authMode === 'express'
    ? offlineDrafts.filter((item) => item.userId === activeUser.id)
    : [];
  const [syncStatus, setSyncStatus] = useState<OneDriveSyncStatus | null>(null);
  const [bgUpdateInfo, setBgUpdateInfo] = useState<{ updateAvailable: boolean; latestTag: string | null }>({
    updateAvailable: false,
    latestTag: null,
  });
  const bgUpdateCheckedRef = useRef(false);
  const consecutiveDbFailuresRef = useRef(0);

  const createRef = useRef<HTMLDivElement>(null);
  const userRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);

  // Silent one-time background update check per session for admins
  useEffect(() => {
    if (activeUser.role !== 'admin' || authMode !== 'express') return;
    if (bgUpdateCheckedRef.current) return;
    bgUpdateCheckedRef.current = true;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api
        .checkSelfUpdate()
        .then((res) => {
          if (cancelled) return;
          setBgUpdateInfo({
            updateAvailable: Boolean(res.updateAvailable),
            latestTag: res.latestTag || null,
          });
        })
        .catch(() => {
          // Non-fatal in offline/dev environments
        });
    }, 1500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeUser.role, authMode]);

  const effectiveUpdateAvailable =
    activeUser.role === 'admin' &&
    Boolean(updateAvailableInfo ? updateAvailableInfo.updateAvailable : bgUpdateInfo.updateAvailable);
  const effectiveLatestTag =
    (updateAvailableInfo ? updateAvailableInfo.latestTag : bgUpdateInfo.latestTag) || null;

  const syncActive = authMode === 'express' && Boolean(syncStatus?.active);
  const syncConflictCount = authMode === 'express' ? (syncStatus?.conflictCount ?? 0) : 0;
  const adminDbNeedsAttention =
    activeUser.role === 'admin' &&
    (effectiveUpdateAvailable ||
      syncConflictCount > 0 ||
      ownOfflineDrafts.length > 0 ||
      (authMode === 'express' && dbStatus === 'offline'));
  const adminDbBadgeLabel =
    effectiveUpdateAvailable
      ? 'Ny uppdatering'
      : syncConflictCount > 0
      ? `${syncConflictCount} konflikt`
      : ownOfflineDrafts.length > 0
      ? `${ownOfflineDrafts.length} utkast`
      : dbStatus === 'offline'
      ? 'Offline'
      : syncActive
      ? 'Allt OK'
      : 'Ansluten';

  const checkDbConnection = async (explicit = false) => {
    if (authMode === 'demo') {
      setDbStatus('connected');
      consecutiveDbFailuresRef.current = 0;
      return;
    }
    if (authMode === 'vault') {
      const snap = vaultState || omniVault.getSnapshot();
      setDbStatus(snap.connected ? 'connected' : 'offline');
      return;
    }
    if (authMode === 'standalone') {
      const snap = localFileDb.getSnapshot();
      const linked = snap.status === 'connected' || snap.status === 'syncing';
      consecutiveDbFailuresRef.current = 0;
      setDbStatus(linked ? 'connected' : 'offline');
      return;
    }
    try {
      const res = await api.getDbStatus();
      if (res.dbConnected) {
        consecutiveDbFailuresRef.current = 0;
        setDbStatus('connected');
        return true;
      } else {
        consecutiveDbFailuresRef.current += 1;
        setDbStatus((prev) =>
          !explicit && prev === 'connected' && consecutiveDbFailuresRef.current < 2 ? prev : 'offline'
        );
      }
    } catch {
      consecutiveDbFailuresRef.current += 1;
      setDbStatus((prev) =>
        !explicit && prev === 'connected' && consecutiveDbFailuresRef.current < 2 ? prev : 'offline'
      );
    }
    return false;
  };

  useEffect(() => {
    const unsub = localFileDb.subscribe((nextSnap) => {
      if (authMode === 'standalone') {
        const linked = nextSnap.status === 'connected' || nextSnap.status === 'syncing';
        setDbStatus(linked ? 'connected' : 'offline');
      }
    });
    const unsubDrafts = legacyOfflineDrafts.subscribe(setOfflineDrafts);
    checkDbConnection();
    const onOnline = () => {
      checkDbConnection();
    };
    const onOffline = () => {
      if (authMode === 'express') void checkDbConnection();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const interval = window.setInterval(checkDbConnection, 25000);
    return () => {
      unsub();
      unsubDrafts();
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.clearInterval(interval);
    };
  }, [authMode, vaultState?.lastSavedAt, vaultState?.connected]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (createMenuOpen && createRef.current && !createRef.current.contains(target)) {
        setCreateMenuOpen(false);
      }
      if (userMenuOpen && userRef.current && !userRef.current.contains(target)) {
        setUserMenuOpen(false);
      }
      if (notifOpen && notifRef.current && !notifRef.current.contains(target)) {
        setNotifOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCreateMenuOpen(false);
        setUserMenuOpen(false);
        setNotifOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [createMenuOpen, userMenuOpen, notifOpen]);

  // Close menus whenever view switches
  useEffect(() => {
    setCreateMenuOpen(false);
    setUserMenuOpen(false);
    setNotifOpen(false);
  }, [currentView]);

  const unreadNotifs = notifications.filter((n) => !n.read).length;

  const activeItem = NAV_ITEMS.find((n) => n.id === currentView);
  const currentLabel = activeItem
    ? (moduleConfig.labels[activeItem.moduleKey]?.trim() || activeItem.pageTitle || activeItem.label)
    : 'Översikt';
  const isDark = appearance.mode === 'dark' || appearance.mode === 'amoled';

  // Permitted "+ Ny" creation items for the first-page (dashboard) dropdown
  const allCreateOptions: Array<{
    key: CreateActionKey;
    label: string;
    hint: string;
    icon: React.ReactNode;
    allowed: boolean;
  }> = [
    {
      key: 'workorder',
      label: 'Nytt ärende',
      hint: 'Felanmälan eller arbetsorder',
      icon: <ClipboardList className="w-4 h-4 text-amber-600" />,
      allowed:
        isModuleKeyEnabled('workorders', moduleConfig) && canAccess(activeUser, 'workorders', 'edit'),
    },
    {
      key: 'project',
      label: 'Nytt projekt',
      hint: 'Lokalanpassning, teknik, OVK eller säkerhet',
      icon: <FolderOpen className="w-4 h-4 text-teal-700" />,
      allowed:
        isModuleKeyEnabled('projects', moduleConfig) && canAccess(activeUser, 'projects', 'edit'),
    },
    {
      key: 'property',
      label: 'Ny lokal',
      hint: 'Lägg till fastighet eller lokal',
      icon: <Building2 className="w-4 h-4 text-emerald-700" />,
      allowed:
        isModuleKeyEnabled('properties', moduleConfig) && canAccess(activeUser, 'properties', 'edit'),
    },
    {
      key: 'passage',
      label: 'Ny inventarie / teknik',
      hint: 'IT, fiber, kameror, passage eller larm',
      icon: <Cpu className="w-4 h-4 text-sky-700" />,
      allowed:
        isModuleKeyEnabled('passage', moduleConfig, activeUser.role) && canAccess(activeUser, 'passage', 'edit'),
    },
    {
      key: 'purchase',
      label: 'Ny beställning',
      hint: 'Rad i drift-/investeringslistan',
      icon: <CircleDollarSign className="w-4 h-4 text-indigo-700" />,
      allowed:
        isModuleKeyEnabled('economy', moduleConfig) && canAccess(activeUser, 'economy', 'edit'),
    },
    {
      key: 'supplier',
      label: 'Ny leverantör',
      hint: 'Ramavtals- eller serviceleverantör',
      icon: <Truck className="w-4 h-4 text-slate-700" />,
      allowed:
        isModuleKeyEnabled('economy', moduleConfig) && canAccess(activeUser, 'economy', 'edit'),
    },
    {
      key: 'annual',
      label: 'Ny åtgärd i årshjulet',
      hint: 'Planerad månadskontroll',
      icon: <CircleDot className="w-4 h-4 text-emerald-600" />,
      allowed:
        isModuleKeyEnabled('annual', moduleConfig) && canAccess(activeUser, 'annual', 'edit'),
    },
    {
      key: 'user',
      label: 'Ny användare',
      hint: 'Konto, roll & modulbehörighet',
      icon: <UserPlus className="w-4 h-4 text-teal-800" />,
      allowed: activeUser?.role === 'admin',
    },
  ];

  const permittedCreateOptions = allCreateOptions.filter((o) => o.allowed);

  // Determine page-specific single "+ Ny ..." action on sub-pages
  const contextActionForPage = (): { key: CreateActionKey; label: string } | null => {
    switch (currentView) {
      case 'guidedFault':
      case 'workorders':
        return canAccess(activeUser, 'workorders', 'edit')
          ? { key: 'workorder', label: 'Nytt ärende' }
          : null;
      case 'projects':
        return canAccess(activeUser, 'projects', 'edit')
          ? { key: 'project', label: 'Nytt projekt' }
          : null;
      case 'properties':
        if (lokalSection === 'passage') {
          return canAccess(activeUser, 'passage', 'edit')
            ? { key: 'passage', label: 'Ny inventarie' }
            : null;
        }
        return canAccess(activeUser, 'properties', 'edit')
          ? { key: 'property', label: 'Ny lokal' }
          : null;
      case 'economy':
        if (economySection === 'annual') {
          return canAccess(activeUser, 'annual', 'edit')
            ? { key: 'annual', label: 'Ny åtgärd' }
            : null;
        }
        if (economySection === 'suppliers') {
          return canAccess(activeUser, 'economy', 'edit')
            ? { key: 'supplier', label: 'Ny leverantör' }
            : null;
        }
        return canAccess(activeUser, 'economy', 'edit')
          ? { key: 'purchase', label: 'Ny beställning' }
          : null;
      case 'settings':
        if (settingsSubTab === 'users') {
          return canAccess(activeUser, 'users', 'edit')
            ? { key: 'user', label: 'Ny användare' }
            : null;
        }
        return null;
      default:
        return null;
    }
  };

  const sectionHintBreadcrumb =
    breadcrumbTitle ||
    (currentView === 'properties' && lokalSection === 'map'
      ? 'Karta'
      : currentView === 'properties' && lokalSection === 'compare'
      ? 'Jämför boenden'
      : currentView === 'properties' && lokalSection === 'passage'
      ? 'Inventarier & teknik'
      : currentView === 'economy' && economySection === 'annual'
      ? 'Årshjul'
      : currentView === 'economy' && economySection === 'budget'
      ? 'Årsbudget & Prognos'
      : currentView === 'economy' && economySection === 'investments'
      ? 'Investeringsunderlag'
      : currentView === 'economy' && economySection === 'suppliers'
      ? 'Leverantörer'
      : currentView === 'economy' && economySection === 'ledger'
      ? 'Beställningslista'
      : currentView === 'projects' && projectSection === 'timeline'
      ? 'Kalender'
      : currentView === 'settings' && settingsSubTab === 'users'
      ? 'Användare'
      : currentView === 'settings' && settingsSubTab === 'm365'
      ? 'Office 365'
      : currentView === 'settings' && settingsSubTab === 'data'
      ? 'Import & Export'
      : currentView === 'settings' && settingsSubTab === 'dbSync'
      ? 'Databas & Synk'
      : currentView === 'settings' && settingsSubTab === 'maintenance'
      ? 'Tabeller & Arkiv'
      : currentView === 'settings' && settingsSubTab === 'update'
      ? 'Uppdatering'
      : undefined);

  // Pages with a local creation action keep that single entry point.
  const pageOwnsCreate = currentView === 'workorders' || currentView === 'projects' ||
    (currentView === 'properties' && lokalSection === 'list') ||
    (currentView === 'economy' && economySection === 'ledger');
  const contextAction = pageOwnsCreate ? null : contextActionForPage();
  const activeUsersList = users.filter((u) => u.active);
  const roleLabel = ROLE_BY_KEY[activeUser.role]?.label || activeUser.role;

  return (
    <header className="ds-topbar h-14 border-b sticky top-0 z-30 px-3 sm:px-6 flex items-center justify-between gap-2">
      {/* Left: Mobile menu toggle + High-contrast Breadcrumb */}
      <div className="flex items-center gap-2.5 flex-1 min-w-0">
        <button
          type="button"
          onClick={onToggleMobile}
          title="Öppna meny" aria-label="Öppna meny"
          data-tooltip="Meny"
          data-tooltip-align="left"
          className="lg:hidden ds-topbar-btn relative z-10 w-10 h-10 flex items-center justify-center shrink-0 cursor-pointer"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className="hidden min-[480px]:flex items-center gap-2 text-sm min-w-0">
          <span className="font-semibold hidden sm:inline whitespace-nowrap" style={{ color: 'var(--ds-topbar-muted)' }}>
            {resolveOrgShortName(moduleConfig)}
          </span>
          <span className="hidden sm:inline" style={{ color: 'var(--ds-topbar-muted)' }}>
            /
          </span>
          <span className="font-bold whitespace-nowrap truncate">{currentLabel}</span>
          {sectionHintBreadcrumb && (
            <>
              <span className="hidden sm:inline" style={{ color: 'var(--ds-topbar-muted)' }}>/</span>
              <span className="hidden sm:inline font-semibold truncate max-w-xs" style={{ color: 'var(--ds-topbar-muted)' }}>
                {sectionHintBreadcrumb}
              </span>
            </>
          )}
        </div>
      </div>

      {/* Right: DB/Offline Status, Search, Skärmstorlek, Hjälp (?), Theme/Density, Context + Ny, Notifications, User Switcher (pinned far right) */}
      <div className="flex items-center gap-1 sm:gap-1.5 ml-auto shrink-0">
        {/* Demo Badge OR Vault Fallback Save OR DB Status */}
        {authMode === 'demo' && (
          <span
            title="Demoläge i RAM-minnet – ändringar sparas inte"
            className="pointer-events-none hidden sm:inline-flex items-center px-2 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap shrink-0"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, var(--ds-surface))',
              borderColor: 'color-mix(in srgb, var(--ds-warn) 35%, transparent)',
              color: 'var(--ds-ink-strong)',
            }}
          >
            <span>Demo – sparas inte</span>
          </span>
        )}

        {authMode === 'vault' && vaultState?.fallbackMode && (
          <button
            type="button"
            onClick={() => void omniVault.downloadEncryptedCopy()}
            title="Webbläsaren kan inte skriva direkt till vald fil – klicka för att ladda ner krypterad kopia"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border whitespace-nowrap shrink-0 cursor-pointer transition-opacity hover:opacity-90"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, var(--ds-surface))',
              borderColor: 'color-mix(in srgb, var(--ds-warn) 38%, transparent)',
              color: 'var(--ds-ink-strong)',
            }}
          >
            <Save className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-warn)' }} />
            <span>Spara databasen</span>
          </button>
        )}

        {/* Headless OneDrive Team-Synk SSE listener & live toast notifications */}
        {activeUser.role === 'admin' && <OneDriveSyncControl
          authMode={authMode}
          activeUserName={activeUser.name}
          onDataReloaded={onDataReloaded}
          hideTrigger
          onStatusChange={setSyncStatus}
        />}

        {/* Universal Search */}
        <button
          type="button"
          onClick={onOpenSearch}
          title="Sök överallt i ärenden, lokaler, projekt och årshjul (Ctrl+K)"
          aria-label="Sök överallt"
          className="ds-topbar-btn inline-flex items-center gap-2 px-2.5 py-1.5 text-xs whitespace-nowrap cursor-pointer"
        >
          <Search className="w-4 h-4 opacity-80 shrink-0" />
          <kbd className="hidden lg:inline font-mono text-[10px] px-1 py-0.5 rounded opacity-65 border border-current/20">
            ⌘K
          </kbd>
        </button>


        {/* Contextual Help (?) Button on ALL pages */}
        <button
          type="button"
          onClick={onOpenHelp}
          title="Sidhjälp – vad sidan är till för och snabbguide"
          aria-label="Hjälp om sidan"
          className="ds-topbar-btn inline-flex items-center justify-center w-9 px-0 py-1.5 cursor-pointer"
        >
          <HelpCircle className="w-4 h-4" />
        </button>

        {/* Delad vy: öppna 2 fönster bredvid varandra på bred/ultrawide skärm */}
        {!isSplitPaneChild() && (
          <SplitViewTopbarButton />
        )}

        {/* Color Mode Toggle */}
        <button
          type="button"
          onClick={onToggleColorMode}
          title={isDark ? 'Växla till ljust läge' : 'Växla till mörkt läge'}
          aria-label="Växla ljust / mörkt läge"
          className="ds-topbar-btn hidden sm:inline-flex items-center justify-center w-9 px-0 py-1.5 cursor-pointer"
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {/* Context-Sensitive + Ny Button (placed left of Notifications/Profile so Profile stays anchored far right) */}
        {currentView === 'dashboard' ? (
          permittedCreateOptions.length > 0 && (
            <div ref={createRef} className="relative">
              <button
                type="button"
                onClick={() => setCreateMenuOpen((v) => !v)}
                aria-expanded={createMenuOpen}
                title="Skapa nytt (ärende, projekt, lokal …)" aria-label="Skapa nytt"
                className="ds-btn-primary inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <ChevronDown className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
              </button>

              {createMenuOpen && (
                <div className="ds-create-menu fixed sm:absolute right-2 sm:right-0 top-14 sm:top-auto sm:mt-1.5 w-[min(16.5rem,calc(100vw-1rem))] py-1 z-50 max-h-[80vh] overflow-y-auto">
                  <div
                    className="px-3 py-1.5 border-b text-[11px] font-semibold uppercase tracking-wider"
                    style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}
                  >
                    Skapa nytt
                  </div>
                  {permittedCreateOptions.map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      title={opt.hint}
                      onClick={() => {
                        setCreateMenuOpen(false);
                        onCreateAction(opt.key);
                      }}
                      className="w-full px-3 py-2 flex items-center gap-2.5 text-left hover:bg-[var(--ds-surface-2)] transition-colors cursor-pointer"
                    >
                      <span
                        className="w-6 h-6 rounded-md border flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: 'var(--ds-surface-2)',
                          borderColor: 'var(--ds-border-soft)',
                        }}
                      >
                        {opt.icon}
                      </span>
                      <span
                        className="text-xs font-medium truncate"
                        style={{ color: 'var(--ds-ink-strong)' }}
                      >
                        {opt.label}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )
        ) : (
          contextAction && (
            <button
              type="button"
              title={`Skapa ${contextAction.label.toLowerCase()}`} aria-label={`Skapa ${contextAction.label.toLowerCase()}`}
              onClick={() => onCreateAction(contextAction.key)}
              className="ds-btn-primary inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          )
        )}

        {/* Notifications Bell */}
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            title="Notiser & aviseringar"
            aria-label="Notiser"
            className="ds-topbar-btn relative inline-flex items-center justify-center w-9 px-0 py-1.5 cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadNotifs > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotifs > 9 ? '9+' : unreadNotifs}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="ds-create-menu fixed sm:absolute right-2 sm:right-0 top-14 sm:top-auto sm:mt-1.5 w-[min(20rem,calc(100vw-1rem))] py-1 z-50 max-h-[75vh] overflow-y-auto">
              <div
                className="px-3 py-2 border-b flex items-center justify-between"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <span
                  className="text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Notiser ({unreadNotifs} olästa)
                </span>
                {unreadNotifs > 0 && onMarkAllNotificationsRead && (
                  <button
                    type="button"
                    onClick={onMarkAllNotificationsRead}
                    className="inline-flex items-center gap-1 text-[11px] font-medium hover:underline cursor-pointer"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    <CheckCheck className="w-3 h-3" />
                    <span>Markera alla</span>
                  </button>
                )}
              </div>
              {notifications.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
                  Inga notiser ännu.
                </p>
              ) : (
                <div>
                  {notifications.slice(0, 20).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        if (!n.read) onMarkNotificationRead?.(n.id);
                        setNotifOpen(false);
                        onClickNotificationRef?.(n.ref);
                      }}
                      className={`w-full px-3 py-2.5 text-left border-b last:border-b-0 transition-colors cursor-pointer flex items-start gap-2 ${
                        !n.read
                          ? 'bg-[var(--ds-accent-soft)] hover:opacity-90'
                          : 'hover:bg-[var(--ds-surface-2)]'
                      }`}
                      style={{ borderColor: 'var(--ds-border-soft)' }}
                    >
                      <span
                        className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                        style={{
                          backgroundColor: !n.read ? 'var(--ds-accent)' : 'transparent',
                        }}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-xs font-medium leading-snug"
                          style={{ color: 'var(--ds-ink-strong)' }}
                        >
                          {n.text}
                        </p>
                        <p
                          className="text-[10px] mt-0.5 font-mono tabular-nums"
                          style={{ color: 'var(--ds-muted)' }}
                        >
                          {(n.date || '').slice(0, 16).replace('T', ' ')}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* User Switcher (Always pinned farthest right) */}
        <div ref={userRef} className="relative">
          <button
            type="button"
            onClick={() => setUserMenuOpen((v) => !v)}
            title={`${activeUser.name} (${roleLabel}) – klicka för meny`}
            aria-label={`Aktiv användare: ${activeUser.name}`}
            className="ds-topbar-btn relative inline-flex items-center gap-2 px-2 py-1 text-xs whitespace-nowrap cursor-pointer"
          >
            {activeUser.profile?.photo ? (
              <img
                src={activeUser.profile.photo}
                alt={activeUser.name}
                className="w-6 h-6 rounded-md object-cover shrink-0"
              />
            ) : (
              <span
                className="w-6 h-6 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0"
                style={{ backgroundColor: 'var(--ds-accent)', color: 'var(--ds-accent-ink)' }}
              >
                {activeUser.initials}
              </span>
            )}
            <span className="hidden md:inline font-medium truncate max-w-[120px]">
              {activeUser.name}
            </span>
            <ChevronDown className="w-3.5 h-3.5 opacity-60 hidden sm:block" />
            {adminDbNeedsAttention && (
              <span
                aria-hidden="true"
                className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[var(--ds-surface)]"
                style={{ backgroundColor: 'var(--ds-warn)' }}
              />
            )}
          </button>

          {userMenuOpen && (
            <div className="ds-create-menu fixed sm:absolute right-2 sm:right-0 top-14 sm:top-auto sm:mt-1.5 w-[min(17.5rem,calc(100vw-1rem))] py-1 z-50 max-h-[75vh] overflow-y-auto">
              <div
                className="px-3 py-2 border-b flex items-center justify-between gap-2"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                    {activeUser.name}
                  </p>
                  <p className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                    {roleLabel}
                  </p>
                </div>
                <Shield className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
              </div>

              {authMode === 'demo' && activeUsersList.length > 1 && (
                <>
                  <div
                    className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Byt testroll (Demo)
                  </div>
                  {activeUsersList.map((u) => {
                    const isCur = u.id === activeUser.id;
                    const uRoleLabel = ROLE_BY_KEY[u.role]?.label || u.role;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        title={`${u.name} · ${u.title} (${u.email})`}
                        onClick={() => {
                          onSwitchUser(u.id);
                          setUserMenuOpen(false);
                        }}
                        className={`w-full px-3 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors cursor-pointer ${
                          isCur
                            ? 'bg-[var(--ds-accent-soft)]'
                            : 'hover:bg-[var(--ds-surface-2)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="w-7 h-7 rounded-md text-[11px] font-bold flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: 'var(--ds-surface-2)',
                              color: 'var(--ds-ink-strong)',
                              border: '1px solid var(--ds-border)',
                            }}
                          >
                            {u.initials}
                          </span>
                          <span className="min-w-0">
                            <span
                              className="block font-semibold truncate"
                              style={{ color: 'var(--ds-ink-strong)' }}
                            >
                              {u.name}
                            </span>
                            <span
                              className="block text-[11px] truncate"
                              style={{ color: 'var(--ds-muted)' }}
                            >
                              {uRoleLabel}
                            </span>
                          </span>
                        </span>
                        {isCur && (
                          <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                        )}
                      </button>
                    );
                  })}
                </>
              )}

              <div className="mt-1 pt-1 px-1.5 space-y-1">
                {activeUser.role === 'admin' && effectiveUpdateAvailable && (
                  <button
                    type="button"
                    onClick={() => {
                      (onOpenUpdate || onOpenDbSync)?.();
                      window.dispatchEvent(new Event('fastighet:open-update'));
                      setUserMenuOpen(false);
                    }}
                    className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
                    style={{
                      backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, var(--ds-surface))',
                      borderColor: 'color-mix(in srgb, var(--ds-warn) 45%, transparent)',
                      color: 'var(--ds-ink-strong)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <ArrowUpCircle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-warn)' }} />
                      <span className="truncate">
                        Ny uppdatering{effectiveLatestTag ? `: ${effectiveLatestTag}` : ''}
                      </span>
                    </span>
                    <span className="text-[10px] font-bold shrink-0" style={{ color: 'var(--ds-warn)' }}>
                      Uppdatera
                    </span>
                  </button>
                )}

                {activeUser.role === 'admin' &&
                  (syncConflictCount > 0 || (authMode === 'express' && dbStatus === 'offline')) &&
                  onOpenDbSync && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenDbSync();
                        setUserMenuOpen(false);
                      }}
                      className="w-full px-2.5 py-2 text-xs font-semibold rounded-lg border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer"
                      style={{
                        backgroundColor: 'color-mix(in srgb, var(--ds-danger) 10%, var(--ds-surface))',
                        borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                        color: 'var(--ds-ink-strong)',
                      }}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-danger)' }} />
                        <span className="truncate">
                          {syncConflictCount > 0 ? `${syncConflictCount} synkkonflikt` : 'Databas frånkopplad'}
                        </span>
                      </span>
                      <span className="text-[10px] font-bold shrink-0" style={{ color: 'var(--ds-danger)' }}>
                        Granska
                      </span>
                    </button>
                  )}

                {onOpenProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenProfile();
                      setUserMenuOpen(false);
                    }}
                    className="w-full px-2.5 py-2 text-xs font-medium hover:bg-[var(--ds-accent-soft)] rounded-lg text-left flex items-center gap-2 transition-colors cursor-pointer"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    <Compass className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                    <span>Min profil &amp; Snabbguide</span>
                  </button>
                )}

                {authMode !== 'demo' && onOpenChangePassword && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChangePassword();
                      setUserMenuOpen(false);
                    }}
                    className="w-full px-2.5 py-2 text-xs font-medium hover:bg-[var(--ds-accent-soft)] rounded-lg text-left flex items-center gap-2 transition-colors cursor-pointer"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    <KeyRound className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                    <span>Byt lösenord</span>
                  </button>
                )}

                {activeUser.role === 'admin' && onOpenDbSync ? (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenDbSync();
                      setUserMenuOpen(false);
                    }}
                    aria-current={currentView === 'settings' ? 'page' : undefined}
                    className={`w-full px-2.5 py-2 text-xs rounded-lg border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      currentView === 'settings'
                        ? 'font-semibold border-[var(--ds-accent)] bg-[var(--ds-accent-soft)] shadow-[inset_3px_0_0_var(--ds-accent)]'
                        : 'font-medium border-transparent hover:bg-[var(--ds-accent-soft)]'
                    }`}
                    style={{
                      color: currentView === 'settings' ? 'var(--ds-ink-strong)' : 'var(--ds-ink)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      <Settings className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                      <span className="truncate">Admin &amp; Inställningar</span>
                    </span>
                    <span
                      className="text-[10px] font-semibold shrink-0"
                      style={{
                        color: adminDbNeedsAttention
                          ? 'var(--ds-warn)'
                          : syncActive || dbStatus === 'connected'
                          ? 'var(--ds-ok)'
                          : 'var(--ds-muted)',
                      }}
                    >
                      {adminDbBadgeLabel}
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenAppearance();
                      setUserMenuOpen(false);
                    }}
                    aria-current={currentView === 'settings' ? 'page' : undefined}
                    className={`w-full px-2.5 py-2 text-xs rounded-lg border text-left flex items-center gap-2 transition-colors cursor-pointer ${
                      currentView === 'settings'
                        ? 'font-semibold border-[var(--ds-accent)] bg-[var(--ds-accent-soft)] shadow-[inset_3px_0_0_var(--ds-accent)]'
                        : 'font-medium border-transparent hover:bg-[var(--ds-accent-soft)]'
                    }`}
                    style={{ color: currentView === 'settings' ? 'var(--ds-ink-strong)' : 'var(--ds-ink)' }}
                  >
                    <Settings className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                    <span>Inställningar</span>
                  </button>
                )}
              </div>

              {onLogout && (
                <div
                  className="border-t mt-1.5 pt-1.5 px-1.5"
                  style={{ borderColor: 'var(--ds-border-soft)' }}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setUserMenuOpen(false);
                      onLogout();
                    }}
                    className="w-full px-2.5 py-2 text-xs font-semibold hover:bg-[color-mix(in_srgb,var(--ds-danger)_14%,transparent)] rounded-lg text-left flex items-center gap-2 transition-colors cursor-pointer"
                    style={{ color: 'var(--ds-danger)' }}
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span>{authMode === 'demo' ? 'Avsluta demoläge' : 'Logga ut'}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};




// Guidad felanmälan är en äldre intern ingång, inte en separat sidomenypost.



// Presentation and landing pages use the same permission gate as navigation.