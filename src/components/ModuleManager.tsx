import React, { useEffect, useState } from 'react';
import {
  Check,
  Database,
  DatabaseBackup,
  Eye,
  Layers,
  Lock,
  Palette,
  RotateCcw,
  Share2,
  Sliders,
  Table2,
  Users,
} from 'lucide-react';
import {
  AppUser,
  AppearanceConfig,
  AuthMode,
  CustomThemeConfig,
  CustomThemeRadius,
  Installation,
  KeyRecord,
  ModuleConfig,
  ModuleKey,
  OptionalModuleKey,
  PlannedAction,
  Project,
  Property,
  PurchaseItem,
  Supplier,
  TodoItem,
  WorkOrder,
} from '../types/index.ts';
import {
  CORE_MODULE_LIST,
  OPTIONAL_MODULE_LIST,
} from '../utils/fastighetDomain.ts';

import { isOptionalModuleEnabled } from '../utils/moduleDefaults.ts';
import { COORDINATOR_START_PRESET, MODULE_REGISTRY } from '../utils/setupConfig.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { DEFAULT_APPEARANCE, THEME_OPTIONS } from '../utils/themeTokens.ts';
import { VaultSnapshotState } from '../utils/vault.ts';
import { SettingsSubTab } from './Navbar.tsx';
import { ImportExportHub } from './ImportExportHub.tsx';
import { UserPermissionsManager } from './UserPermissionsManager.tsx';
import { M365IntegrationsPanel } from './M365IntegrationsPanel.tsx';
import { DatabaseSyncPanel } from './DatabaseSyncPanel.tsx';
import { DatabaseTableToolView, type AdminToolsTab } from './DatabaseTableToolView.tsx';
import { AdminHealthStrip, type AdminUpdateSummary } from './AdminHealthStrip.tsx';
import { MaintenancePanel } from './MaintenancePanel.tsx';

const ALL_OPTIONAL_LIST = OPTIONAL_MODULE_LIST;
const MAINTENANCE_VISIBLE_TABS: AdminToolsTab[] = ['tables', 'archive'];

interface ModuleManagerProps {
  moduleConfig: ModuleConfig;
  onSaveModuleConfig: (next: ModuleConfig) => Promise<void>;
  appearance: AppearanceConfig;
  onChangeAppearance: (next: AppearanceConfig) => void;
  initialSubTab?: SettingsSubTab;
  onSubTabChange?: (tab: SettingsSubTab) => void;
  canEditModules?: boolean;
  canViewUsers?: boolean;
  canEditUsers?: boolean;
  canEditTodos?: boolean;
  canViewM365?: boolean;
  canViewImportExport?: boolean;
  activeUser?: AppUser;
  users?: AppUser[];
  todos?: TodoItem[];
  openCreateUserInitially?: boolean;
  onConsumeUserCreateFlag?: () => void;
  onCreateUser?: (data: Partial<AppUser> & { password?: string }) => Promise<AppUser>;
  onUpdateUser?: (id: string, updates: Partial<AppUser>) => Promise<void>;
  onSetUserPassword?: (userId: string, password: string, mustChangePassword: boolean) => Promise<void>;
  onSwitchUser?: (userId: string) => void;
  onCreateTodo?: (data: { text: string; category?: TodoItem['category'] }) => Promise<void>;
  onUpdateTodo?: (id: string, updates: Partial<TodoItem>) => Promise<void>;
  onDeleteTodo?: (id: string) => Promise<void>;
  authMode?: AuthMode;
  vaultState?: VaultSnapshotState;
  properties: Property[];
  workorders: WorkOrder[];
  projects: Project[];
  installations: Installation[];
  purchases: PurchaseItem[];
  suppliers: Supplier[];
  plannedActions: PlannedAction[];
  keys: KeyRecord[];
  onDataChanged: () => Promise<void>;
  onDisconnectDatabase?: (mode: 'empty' | 'test') => Promise<string | null>;
  initialMaintenanceTab?: 'tables' | 'archive';
  onUpdateSummaryChange?: (summary: AdminUpdateSummary) => void;
}

export const ModuleManager: React.FC<ModuleManagerProps> = ({
  moduleConfig,
  onSaveModuleConfig,
  appearance,
  onChangeAppearance,
  initialSubTab = 'appearance',
  onSubTabChange,
  canEditModules = true,
  canViewUsers = true,
  canEditUsers = false,
  canEditTodos = false,
  canViewM365 = true,
  canViewImportExport = true,
  activeUser,
  users = [],
  todos = [],
  openCreateUserInitially = false,
  onConsumeUserCreateFlag,
  onCreateUser,
  onUpdateUser,
  onSetUserPassword,
  onSwitchUser,
  onCreateTodo,
  onUpdateTodo,
  onDeleteTodo,
  authMode,
  vaultState,
  properties,
  workorders,
  projects,
  installations,
  purchases,
  suppliers,
  plannedActions,
  keys,
  onDataChanged,
  onDisconnectDatabase,
  initialMaintenanceTab = 'tables',
  onUpdateSummaryChange,
}) => {
  const isAdmin = activeUser?.role === 'admin';
  const normalizeTab = (tab: SettingsSubTab): SettingsSubTab => {
    if (isAdmin && (tab === 'update' || tab === 'data' || tab === 'm365')) return 'dbSync';
    return tab;
  };
  const [subTab, setSubTab] = useState<SettingsSubTab>(() => normalizeTab(initialSubTab));
  const [expandUpdateDrawer, setExpandUpdateDrawer] = useState(initialSubTab === 'update');
  const [draftConfig, setDraftConfig] = useState<ModuleConfig>(moduleConfig);
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setSubTab(normalizeTab(initialSubTab));
    if (initialSubTab === 'update') {
      setExpandUpdateDrawer(true);
    }
  }, [initialSubTab, isAdmin]);

  useEffect(() => {
    setDraftConfig(moduleConfig);
  }, [moduleConfig]);

  const handleSelectSubTab = (tab: SettingsSubTab) => {
    setSubTab(tab);
    onSubTabChange?.(tab);
  };

  const isModuleEnabled = (key: OptionalModuleKey) =>
    isOptionalModuleEnabled(key, draftConfig, activeUser?.role);

  const toggleModule = (key: OptionalModuleKey) => {
    const currentlyOn = isModuleEnabled(key);
    setDraftConfig((prev) => ({
      ...prev,
      modules: {
        ...prev.modules,
        [key]: !currentlyOn,
      },
    }));
    setSavedNotice(false);
  };

  const setCustomLabel = (key: ModuleKey, value: string) => {
    setDraftConfig((prev) => ({
      ...prev,
      labels: {
        ...prev.labels,
        [key]: value,
      },
    }));
    setSavedNotice(false);
  };

  const setOrgField = (
    field: 'orgName' | 'orgShortName' | 'orgCity' | 'orgWebsite' | 'orgDefaultKstl',
    value: string
  ) => {
    setDraftConfig((prev) => ({
      ...prev,
      [field]: value,
    }));
    setSavedNotice(false);
  };

  const handleSaveModules = async () => {
    setIsSaving(true);
    try {
      await onSaveModuleConfig(draftConfig);
      setSavedNotice(true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetModules = async () => {
    const clean: ModuleConfig = {
      ...moduleConfig,
      modules: {},
    };
    setDraftConfig(clean);
    setIsSaving(true);
    try {
      await onSaveModuleConfig(clean);
      setSavedNotice(true);
    } finally {
      setIsSaving(false);
    }
  };

  const activeOptionalCount = OPTIONAL_MODULE_LIST.filter((m) => isModuleEnabled(m.key)).length;

  const tabs: Array<{
    id: SettingsSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    hint: string;
    visible: boolean;
  }> = [
    {
      id: 'dbSync',
      label: 'Databas & Synk',
      icon: Database,
      hint: 'Databasanslutning, OneDrive Team-synk, säkerhetskopia och import/export',
      visible: isAdmin,
    },
    {
      id: 'maintenance',
      label: 'Tabeller & Arkiv',
      icon: Table2,
      hint: 'SQLite-tabeller, relationer samt återställning och rensning i arkiv',
      visible: isAdmin,
    },
    {
      id: 'users',
      label: 'Användare',
      icon: Users,
      hint: 'Hantera användare, roller och behörigheter',
      visible: canViewUsers && Boolean(activeUser && onCreateUser && onUpdateUser && onSwitchUser),
    },
    {
      id: 'modules',
      label: 'Moduler',
      icon: Sliders,
      hint: 'Slå på och av moduler utan att radera data',
      visible: canEditModules,
    },
    {
      id: 'appearance',
      label: 'Tema & CSS',
      icon: Palette,
      hint: 'Byt mellan Glasdesign, Nordisk Arkitekt, Ljus/Mörk/AMOLED och Fältläge',
      visible: true,
    },
    {
      id: 'data',
      label: 'Import & Export',
      icon: DatabaseBackup,
      hint: 'Lokalimport, Excel-export och säkerhetskopia',
      visible: !isAdmin && canViewImportExport,
    },
  ];

  const visibleTabs = tabs.filter((t) => t.visible);

  useEffect(() => {
    if (!visibleTabs.some((t) => t.id === subTab)) {
      setSubTab(isAdmin ? 'dbSync' : 'appearance');
    }
  }, [subTab, canEditModules, canViewUsers, canViewM365, canViewImportExport, isAdmin]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <h1 className="text-2xl font-display font-bold tracking-tight">
          {isAdmin ? 'Admin & Inställningar' : 'Inställningar'}
        </h1>

        <div className="flex flex-wrap items-center gap-1.5">
          {visibleTabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                title={t.hint}
                onClick={() => handleSelectSubTab(t.id)}
                className={`ds-btn-control inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ${
                  active
                    ? 'ds-btn-primary border-transparent'
                    : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact 1-row Systemstatus strip always visible to Admins */}
      {isAdmin && (
        <AdminHealthStrip
          authMode={authMode}
          expandUpdateInitially={expandUpdateDrawer}
          onOpenDbSyncTab={() => handleSelectSubTab('dbSync')}
          onDataReloaded={onDataChanged}
          onUpdateSummaryChange={onUpdateSummaryChange}
        />
      )}

      {/* SUBTAB 1: MODULER AV/PÅ */}
      {subTab === 'modules' && (
        <div className="space-y-5">
          {isAdmin && (
            <MaintenancePanel moduleConfig={moduleConfig} onSaveModuleConfig={onSaveModuleConfig} authMode={authMode} />
          )}
          {/* Organisation & Ort */}
          <div className="ds-card p-5 space-y-3">
            <div>
              <h2 className="text-sm font-bold">Organisation &amp; ort</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Visas i toppmenyn, utskrifter, portaler och som standardvärde när nya lokaler skapas.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Företag / Förvaltning
                </label>
                <input
                  type="text"
                  value={draftConfig.orgName || ''}
                  onChange={(e) => setOrgField('orgName', e.target.value)}
                  placeholder="T.ex. Företag AB"
                  className="ds-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Kortnamn (toppmeny &amp; ansvar)
                </label>
                <input
                  type="text"
                  value={draftConfig.orgShortName || ''}
                  onChange={(e) => setOrgField('orgShortName', e.target.value)}
                  placeholder="T.ex. Verksamhet"
                  className="ds-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Ort / Kommun
                </label>
                <input
                  type="text"
                  value={draftConfig.orgCity || ''}
                  onChange={(e) => setOrgField('orgCity', e.target.value)}
                  placeholder="Valfri ort"
                  className="ds-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Hemsida (förvaltning)
                </label>
                <input
                  type="url"
                  value={draftConfig.orgWebsite || ''}
                  onChange={(e) => setOrgField('orgWebsite', e.target.value)}
                  placeholder="https://exempel.se/..."
                  className="ds-input"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Standard kostnadsställe
                </label>
                <input
                  type="text"
                  value={draftConfig.orgDefaultKstl || ''}
                  onChange={(e) => setOrgField('orgDefaultKstl', e.target.value)}
                  placeholder="Valfritt"
                  className="ds-input font-mono"
                />
              </div>
            </div>
          </div>

          {/* Lokalsamordnare: synliga moduler, lösenordsval, språk */}
          <div className="ds-card p-5 space-y-3">
            <div>
              <h2 className="text-sm font-bold">Lokalsamordnare &amp; språk</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Admin ser alltid alla moduler. Öppna nya moduler för lokalsamordnare efter hand,
                när allt är på plats. Avstängda moduler nedan döljs för alla utom admin — data ligger kvar.
              </p>
            </div>
            <label className="flex items-start gap-2 text-sm">
              <input
                type="checkbox"
                className="mt-1"
                checked={draftConfig.setup?.coordinatorPasswordless === true}
                onChange={(e) => {
                  setDraftConfig((prev) => ({
                    ...prev,
                    setup: { ...(prev.setup || {}), coordinatorPasswordless: e.target.checked },
                  }));
                  setSavedNotice(false);
                }}
              />
              <span>
                <strong>Lokalsamordnare loggar in utan lösenord</strong>
                <span className="block text-xs text-slate-500">
                  Endast på betrott lokalt nätverk. Exponera aldrig servern mot internet med detta påslaget.
                </span>
              </span>
            </label>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 text-xs">
                Organisationens standardspråk
                <select
                  value={draftConfig.setup?.language || 'sv'}
                  onChange={(e) => {
                    setDraftConfig((prev) => ({
                      ...prev,
                      setup: { ...(prev.setup || {}), language: e.target.value },
                    }));
                    setSavedNotice(false);
                  }}
                  className="ds-input"
                >
                  <option value="sv">Svenska</option>
                  <option value="en">English</option>
                </select>
              </label>
              <LanguageSwitcher orgDefault={draftConfig.setup?.language} />
              <span className="text-xs text-slate-500">
                Autodetektering: svenska i Sverige, engelska för alla andra tillsvidare.
              </span>
            </div>
            <fieldset>
              <legend className="text-xs font-bold">Moduler synliga för lokalsamordnare</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mt-2">
                {MODULE_REGISTRY.filter((m) => m.key !== 'settings').map((mod) => {
                  const visible = (draftConfig.setup?.coordinatorVisibleModules || COORDINATOR_START_PRESET).includes(mod.key);
                  return (
                    <label key={mod.key} className="flex items-center gap-2 text-xs border rounded-lg px-2 py-1.5">
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={(e) => {
                          setDraftConfig((prev) => {
                            const current = prev.setup?.coordinatorVisibleModules || [...COORDINATOR_START_PRESET];
                            return {
                              ...prev,
                              setup: {
                                ...(prev.setup || {}),
                                coordinatorVisibleModules: e.target.checked
                                  ? [...new Set([...current, mod.key])]
                                  : current.filter((k) => k !== mod.key),
                              },
                            };
                          });
                          setSavedNotice(false);
                        }}
                      />
                      {mod.label}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>

          {/* Core locked modules */}
          <div className="ds-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold flex items-center gap-2">
                <Lock className="w-4 h-4 text-slate-500" />
                <span>Kärnmoduler (alltid aktiva)</span>
              </h2>
              <span className="text-xs text-slate-500 tabular-nums">
                {activeOptionalCount} av {OPTIONAL_MODULE_LIST.length} valfria moduler aktiva
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {CORE_MODULE_LIST.map((m) => (
                <div
                  key={m.key}
                  className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{m.label}</span>
                    <span className="text-[11px] font-medium text-teal-700">Kärna</span>
                  </div>
                  <p className="text-[11px] text-slate-500">{m.description}</p>
                  <input
                    type="text"
                    value={draftConfig.labels[m.key] || ''}
                    onChange={(e) => setCustomLabel(m.key, e.target.value)}
                    placeholder={`Eget menynamn (standard: ${m.label})`}
                    className="w-full text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Optional Toggleable Modules */}
          <div className="ds-card p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold">Valfria moduler</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Additiv princip: när du stänger av en modul döljs den i sidomenyn och översikten,
                men all underliggande data ligger tryggt kvar.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {ALL_OPTIONAL_LIST.map((mod) => {
                const enabled = isModuleEnabled(mod.key);
                return (
                  <div
                    key={mod.key}
                    className={`p-4 rounded-xl border transition-colors space-y-3 ${
                      enabled
                        ? 'bg-white border-slate-200'
                        : 'bg-slate-50/70 border-slate-200 opacity-75'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-sm font-bold text-slate-900">{mod.label}</p>
                        <p className="text-xs text-slate-500 mt-0.5">{mod.description}</p>
                      </div>

                      <button
                        type="button"
                        role="switch"
                        aria-checked={enabled}
                        onClick={() => toggleModule(mod.key)}
                        className={`relative inline-flex items-center h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
                          enabled ? 'bg-teal-700' : 'bg-slate-300'
                        }`}
                      >
                        <span
                          className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                            enabled ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>

                    {enabled && (
                      <input
                        type="text"
                        value={draftConfig.labels[mod.key] || ''}
                        onChange={(e) => setCustomLabel(mod.key, e.target.value)}
                        placeholder={`Eget menynamn (standard: ${mod.label})`}
                        className="w-full text-xs px-2.5 py-1.5 border border-slate-300 rounded-lg bg-slate-50"
                      />
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={handleResetModules}
                disabled={isSaving}
                className="inline-flex items-center gap-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Återställ</span>
              </button>

              <div className="flex items-center gap-3">
                {savedNotice && (
                  <span className="text-xs font-medium text-emerald-700 flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    Sparat
                  </span>
                )}
                <button
                  type="button"
                  onClick={handleSaveModules}
                  disabled={isSaving}
                  className="ds-btn-primary cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'Sparar...' : 'Spara'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 2: HÅRT CSS-STYRT DESIGN- & TEMASYSTEM + ANPASSA TEMA */}
      {subTab === 'appearance' && (() => {
        const custom = appearance.customTheme || {};
        const hasCustom = Boolean(
          custom.accent ||
          custom.topbarBg ||
          custom.sidebarBg ||
          custom.pageBg ||
          custom.cardBg ||
          custom.radius ||
          custom.glassStrength !== undefined
        );
        const glassActive = appearance.theme === 'glas' || Boolean(appearance.glassEffect);
        const activeRadius: CustomThemeRadius =
          custom.radius ||
          (appearance.theme === 'excel' ? 'sharp' : glassActive ? 'soft' : 'rounded');
        const activeGlassStrength = custom.glassStrength ?? 65;

        const updateCustom = (patch: Partial<CustomThemeConfig>) => {
          const nextCustom: CustomThemeConfig = {
            ...(appearance.customTheme || {}),
            ...patch,
          };
          onChangeAppearance({
            ...appearance,
            customTheme: nextCustom,
          });
        };

        const colorControls: Array<{
          key: 'topbarBg' | 'sidebarBg' | 'accent' | 'pageBg' | 'cardBg';
          label: string;
          hint: string;
          fallback: string;
          swatches: Array<{ hex: string; name: string }>;
        }> = [
          {
            key: 'topbarBg',
            label: 'Toppmeny (övre meny)',
            hint: 'Text och knappar får automatisk kontrast',
            fallback: '#ffffff',
            swatches: [
              { hex: '#ffffff', name: 'Ren vit' },
              { hex: '#f7f9fd', name: 'Sval vit' },
              { hex: '#365a7a', name: 'Dämpad blå' },
              { hex: '#005b82', name: 'Exempelstaden Petrol' },
              { hex: '#14532d', name: 'Fastighetssystem Grön' },
              { hex: '#1e293b', name: 'Skiffer' },
            ],
          },
          {
            key: 'sidebarBg',
            label: 'Sidomeny (vänster meny)',
            hint: 'Välj ren vit, ljus ton eller mörk meny',
            fallback: '#ffffff',
            swatches: [
              { hex: '#ffffff', name: 'Ren vit' },
              { hex: '#f7f9fd', name: 'Sval vit' },
              { hex: '#f8fafc', name: 'Ljus snö' },
              { hex: '#365a7a', name: 'Dämpad blå' },
              { hex: '#14532d', name: 'Fastighetssystem Grön' },
              { hex: '#111827', name: 'Mörk' },
            ],
          },
          {
            key: 'accent',
            label: 'Accentfärg (knappar & länkar)',
            hint: 'Styr primärknappar, aktiv ikon och fokusring',
            fallback: appearance.theme === 'fastighet' ? '#456653' : appearance.theme === 'glas' ? '#0071e3' : appearance.theme === 'excel' ? '#107c41' : '#365a7a',
            swatches: [
              { hex: '#365a7a', name: 'Dämpad blå' },
              { hex: '#005b82', name: 'Exempelstaden Petrol' },
              { hex: '#0071e3', name: 'Apple Blå' },
              { hex: '#456653', name: 'Fastighetssystem Grön' },
              { hex: '#0f766e', name: 'Teal' },
              { hex: '#334155', name: 'Skiffer' },
            ],
          },
          {
            key: 'pageBg',
            label: 'Sidbakgrund (arbetsyta)',
            hint: 'Håll bakgrunden ljus och lugn så korten syns tydligt',
            fallback: appearance.theme === 'excel' ? '#fafafa' : appearance.theme === 'glas' ? '#e9eff7' : appearance.theme === 'fastighet' ? '#f7faf8' : '#f7f9fd',
            swatches: [
              { hex: '#f7f9fd', name: 'Sval ljus' },
              { hex: '#ffffff', name: 'Helt vit' },
              { hex: '#f8fafc', name: 'Ljus neutral' },
              { hex: '#f1f5f9', name: 'Ljus skiffer' },
              { hex: '#eef3f8', name: 'Isblå' },
              { hex: '#e7eff7', name: 'Dimblå' },
            ],
          },
          {
            key: 'cardBg',
            label: 'Kortbakgrund',
            hint: 'Bakgrund i paneler, listkort och tabeller',
            fallback: '#ffffff',
            swatches: [
              { hex: '#ffffff', name: 'Ren vit' },
              { hex: '#f7f9fd', name: 'Sval vit' },
              { hex: '#fcfcfd', name: 'Mjuk vit' },
              { hex: '#f8fafc', name: 'Ljus pärla' },
            ],
          },
        ];

        return (
        <div className="space-y-5">
          {/* 1. Grundtema (4 rena teman) */}
          <div className="ds-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Grundtema</h2>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                  Rena, ljusa teman med vit vänstermeny och lugna bakgrunder. Sparas på{' '}
                  {activeUser?.name || 'din profil'}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChangeAppearance(DEFAULT_APPEARANCE)}
                className="text-xs font-semibold underline cursor-pointer shrink-0 whitespace-nowrap"
                style={{ color: 'var(--ds-accent)' }}
              >
                Återställ Intranät
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {THEME_OPTIONS.map((t) => {
                const selected = appearance.theme === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() =>
                      onChangeAppearance({
                        ...appearance,
                        theme: t.key,
                        customTheme: undefined,
                      })
                    }
                    className="p-4 text-left transition-all cursor-pointer"
                    style={{
                      backgroundColor: selected ? 'var(--ds-accent-soft)' : 'var(--ds-surface-2)',
                      border: selected ? '2px solid var(--ds-accent)' : '1px solid var(--ds-border)',
                      boxShadow: selected ? '0 0 0 3px var(--ds-capsule-active-ring)' : undefined,
                      borderRadius: 'var(--ds-radius)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-1.5">
                        {t.swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="w-4 h-4 rounded-full border border-black/15 inline-block"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      {selected ? (
                        <Check className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                      ) : (
                        <span className="text-[11px] font-semibold" style={{ color: 'var(--ds-muted)' }}>
                          {t.tag}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>{t.name}</p>
                    <p className="text-xs mt-1 leading-snug" style={{ color: 'var(--ds-muted)' }}>
                      {t.note}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          <section className="ds-card p-5 space-y-3" aria-label="Stilprover">
            <div>
              <h3 className="text-sm font-bold">Tre lugna stilprover</h3>
              <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>Jämför här. Inget ändras förrän du väljer Använd.</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                { name: 'Dimblå', page: '#F7F9FD', soft: '#E7EFF7', accent: '#365A7A', note: 'Sval och nära nuvarande stil' },
                { name: 'Salvia', page: '#F6FAF8', soft: '#E6F1EA', accent: '#416653', note: 'Diskret grön, vit topp och meny' },
                { name: 'Puder', page: '#FAF8FC', soft: '#F0E7F5', accent: '#694F78', note: 'Mjuk lila accent, utan färgstark topp' },
              ].map((p) => (
                <div key={p.name} className="rounded-xl overflow-hidden border" style={{ borderColor: 'var(--ds-border)' }}>
                  <div className="flex h-20" style={{ backgroundColor: p.page, color: '#252B35' }} aria-hidden="true">
                    <div className="w-9 p-2 bg-white border-r border-slate-100"><span className="block h-4 rounded-md" style={{ backgroundColor: p.soft }} /></div>
                    <div className="flex-1 min-w-0">
                      <div className="h-5 bg-white border-b border-slate-100 px-2 text-[10px]">Översikt</div>
                      <div className="m-2 p-1.5 rounded-lg bg-white flex gap-1 items-center justify-between">
                        <span className="rounded-full px-1.5 text-[10px]" style={{ backgroundColor: p.soft }}>Aktiv</span>
                        <span className="rounded-md px-1.5 text-[10px]" style={{ backgroundColor: p.accent, color: '#FFFFFF' }}>Ny</span>
                      </div>
                    </div>
                  </div>
                  <div className="p-3 space-y-1">
                    <p className="text-sm font-semibold">{p.name}</p>
                    <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>{p.note}</p>
                    <button className="ds-btn-secondary text-xs" type="button" title={'Använd stilprovet ' + p.name} aria-label={'Använd stilprovet ' + p.name} onClick={() => onChangeAppearance({
                      ...appearance, theme: 'intranet', customTheme: {
                        ...appearance.customTheme, accent: p.accent, pageBg: p.page,
                        sidebarBg: '#FFFFFF', topbarBg: '#FFFFFF', cardBg: '#FFFFFF', radius: 'rounded',
                      },
                    })}>Använd</button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 2. Anpassa tema — välj egna färger på menyer, bakgrund, kort, rundning & glas */}
          <div className="ds-card p-5 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Palette className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                  <span>Anpassa tema</span>
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                  Välj egna färger på toppmeny, vänstermeny, bakgrund, kort, hörnrundning och glaseffekt — ändras direkt.
                </p>
              </div>
              {hasCustom && (
                <button
                  type="button"
                  onClick={() =>
                    onChangeAppearance({
                      ...appearance,
                      customTheme: undefined,
                    })
                  }
                  className="ds-btn-secondary ds-no-touch-min inline-flex items-center gap-1.5 px-3 py-1.5 text-xs cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Återställ egna val</span>
                </button>
              )}
            </div>

            {/* Live mini-förhandsvisning av aktuell layout */}
            <div
              className="overflow-hidden border"
              style={{
                borderColor: 'var(--ds-border)',
                borderRadius: 'var(--ds-radius)',
                backgroundColor: 'var(--ds-surface-2)',
              }}
            >
              <div
                className="h-8 px-3 flex items-center justify-between border-b text-[11px] font-semibold"
                style={{
                  backgroundColor: 'var(--ds-topbar-bg)',
                  color: 'var(--ds-topbar-ink)',
                  borderColor: 'var(--ds-topbar-border)',
                }}
              >
                <span>Toppmeny · Förhandsvisning</span>
                <span
                  className="px-2 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--ds-topbar-cta-bg)',
                    color: 'var(--ds-topbar-cta-ink)',
                    borderRadius: 'var(--ds-btn-r)',
                  }}
                >
                  + Ny
                </span>
              </div>
              <div className="flex h-20">
                <div
                  className="w-12 border-r flex flex-col items-center justify-center gap-1.5 shrink-0"
                  style={{
                    backgroundColor: 'var(--ds-sidebar-bg)',
                    borderColor: 'var(--ds-sidebar-border)',
                  }}
                >
                  <span
                    className="w-6 h-6 rounded-md border inline-block"
                    style={{
                      backgroundColor: 'var(--ds-capsule-active-bg)',
                      borderColor: 'var(--ds-capsule-active-border, var(--ds-capsule-active-bg))',
                    }}
                  />
                  <span
                    className="w-6 h-6 rounded-md border inline-block"
                    style={{
                      backgroundColor: 'var(--ds-capsule-bg)',
                      borderColor: 'var(--ds-capsule-border)',
                    }}
                  />
                </div>
                <div className="flex-1 p-3 flex items-center gap-3">
                  <div
                    className="flex-1 h-full border px-3 py-2 flex items-center justify-between"
                    style={{
                      backgroundColor: 'var(--ds-surface)',
                      borderColor: 'var(--ds-border)',
                      borderRadius: 'var(--ds-radius)',
                      boxShadow: 'var(--ds-shadow)',
                    }}
                  >
                    <div className="space-y-1">
                      <div className="h-2.5 w-24 rounded-full" style={{ backgroundColor: 'var(--ds-ink)', opacity: 0.22 }} />
                      <div className="h-2 w-16 rounded-full" style={{ backgroundColor: 'var(--ds-muted)', opacity: 0.28 }} />
                    </div>
                    <span
                      className="px-2.5 py-1 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--ds-accent)',
                        color: 'var(--ds-accent-ink)',
                        borderRadius: 'var(--ds-btn-r)',
                      }}
                    >
                      Knapp
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {appearance.mode !== 'light' && (
              <p className="text-xs px-3 py-2 rounded-lg border" style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface-2)', color: 'var(--ds-muted)' }}>
                Mörkt / AMOLED-läge är aktivt: accentfärg, hörnrundning och glasstyrka gäller direkt, medan bakgrunds- och menyfärger syns i ljust läge för att bevara läsbarheten.
              </p>
            )}

            {/* Färgväljare för menyer, accent, bakgrund och kort */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {colorControls.map((ctrl) => {
                const currentHex = custom[ctrl.key] || ctrl.fallback;
                const isOverridden = Boolean(custom[ctrl.key]);
                return (
                  <div
                    key={ctrl.key}
                    className="p-3.5 border space-y-2.5"
                    style={{
                      borderColor: 'var(--ds-border-soft)',
                      backgroundColor: 'var(--ds-surface-2)',
                      borderRadius: 'calc(var(--ds-radius) - 2px)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold">{ctrl.label}</p>
                        <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                          {ctrl.hint}
                        </p>
                      </div>
                      <span
                        className="font-mono text-[11px] uppercase px-1.5 py-0.5 rounded border"
                        style={{
                          borderColor: 'var(--ds-border)',
                          backgroundColor: 'var(--ds-surface-solid)',
                          color: isOverridden ? 'var(--ds-accent)' : 'var(--ds-muted)',
                        }}
                      >
                        {currentHex}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {ctrl.swatches.map((sw) => {
                        const active = currentHex.toLowerCase() === sw.hex.toLowerCase();
                        return (
                          <button
                            key={sw.hex}
                            type="button"
                            onClick={() => updateCustom({ [ctrl.key]: sw.hex })}
                            title={`${sw.name} (${sw.hex})`}
                            aria-label={`${ctrl.label}: ${sw.name}`}
                            className="ds-no-touch-min w-7 h-7 rounded-full border cursor-pointer transition-transform hover:scale-105 flex items-center justify-center"
                            style={{
                              backgroundColor: sw.hex,
                              borderColor: active ? 'var(--ds-accent)' : 'rgba(15, 23, 42, 0.18)',
                              boxShadow: active ? '0 0 0 2px var(--ds-surface-solid), 0 0 0 4px var(--ds-accent)' : undefined,
                            }}
                          >
                            {active && (
                              <Check
                                className="w-3.5 h-3.5"
                                style={{
                                  color: ['#ffffff', '#f8fafc', '#f9fafb', '#fafaf9', '#f1f5f9', '#fcfcfd', '#eef3f8'].includes(sw.hex)
                                    ? '#0f172a'
                                    : '#ffffff',
                                }}
                              />
                            )}
                          </button>
                        );
                      })}

                      <label
                        className="ds-no-touch-min inline-flex items-center gap-1.5 px-2.5 h-7 rounded-full border text-[11px] font-medium cursor-pointer ml-auto"
                        style={{
                          borderColor: 'var(--ds-border)',
                          backgroundColor: 'var(--ds-surface-solid)',
                          color: 'var(--ds-ink)',
                        }}
                        title="Välj valfri egen färg"
                      >
                        <input
                          type="color"
                          value={currentHex}
                          onChange={(e) => updateCustom({ [ctrl.key]: e.target.value })}
                          className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                          aria-label={`Valfri färg för ${ctrl.label}`}
                        />
                        <span>Valfri</span>
                      </label>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Täthet, Hörnrundning & Glaseffekt */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
              <div
                className="p-3.5 border flex flex-col justify-between gap-2.5"
                style={{
                  borderColor: 'var(--ds-border-soft)',
                  backgroundColor: 'var(--ds-surface-2)',
                  borderRadius: 'calc(var(--ds-radius) - 2px)',
                }}
              >
                <div>
                  <p className="text-xs font-bold">Täthet</p>
                  <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                    Styr avstånd och höjd i tabeller, knappar och kort.
                  </p>
                </div>
                <div className="ds-segmented w-fit" role="group" aria-label="Välj täthet">
                  {(
                    [
                      ['kompakt', 'Kompakt'],
                      ['standard', 'Standard'],
                      ['luftig', 'Luftig'],
                    ] as const
                  ).map(([dKey, dLabel]) => {
                    const currentDensity =
                      appearance.density === 'standard' || appearance.density === 'luftig'
                        ? appearance.density
                        : 'kompakt';
                    return (
                      <button
                        key={dKey}
                        type="button"
                        onClick={() =>
                          onChangeAppearance({
                            ...appearance,
                            density: dKey,
                          })
                        }
                        className="ds-segmented-btn cursor-pointer"
                        data-active={currentDensity === dKey ? 'true' : 'false'}
                      >
                        {dLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="p-3.5 border flex flex-col justify-between gap-2.5"
                style={{
                  borderColor: 'var(--ds-border-soft)',
                  backgroundColor: 'var(--ds-surface-2)',
                  borderRadius: 'calc(var(--ds-radius) - 2px)',
                }}
              >
                <div>
                  <p className="text-xs font-bold">Hörnrundning</p>
                  <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                    Bestämmer hur rundade kort, knappar och flikar ska vara.
                  </p>
                </div>
                <div className="ds-segmented w-fit">
                  {(
                    [
                      ['sharp', 'Skarp'],
                      ['rounded', 'Rundad'],
                      ['soft', 'Extra mjuk'],
                    ] as const
                  ).map(([rKey, rLabel]) => (
                    <button
                      key={rKey}
                      type="button"
                      onClick={() => updateCustom({ radius: rKey })}
                      className="ds-segmented-btn cursor-pointer"
                      data-active={activeRadius === rKey ? 'true' : 'false'}
                    >
                      {rLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div
                className="p-3.5 border space-y-3"
                style={{
                  borderColor: 'var(--ds-border-soft)',
                  backgroundColor: 'var(--ds-surface-2)',
                  borderRadius: 'calc(var(--ds-radius) - 2px)',
                }}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                      <span>macOS Glas-effekt</span>
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                      {appearance.theme === 'glas'
                        ? 'Alltid aktiv i macOS Glas — justera styrkan nedan.'
                        : 'Frostad genomskinlighet på kort, menyer och innerkort.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    title="Växla macOS Glas-effekt" aria-label="Växla macOS Glas-effekt"
                    aria-checked={glassActive}
                    disabled={appearance.theme === 'glas'}
                    onClick={() =>
                      onChangeAppearance({
                        ...appearance,
                        glassEffect: !appearance.glassEffect,
                      })
                    }
                    className={`relative inline-flex shrink-0 rounded-full p-0.5 transition-colors ${
                      appearance.theme === 'glas' ? 'opacity-70 cursor-default' : 'cursor-pointer'
                    }`}
                    style={{
                      backgroundColor: glassActive ? 'var(--ds-accent)' : 'var(--ds-border)',
                    }}
                  >
                    <span
                      className="inline-block w-5 h-5 rounded-full bg-white shadow-xs transition-transform"
                      style={{
                        transform: glassActive ? 'translateX(20px)' : 'translateX(0px)',
                      }}
                    />
                  </button>
                </div>

                {glassActive && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span style={{ color: 'var(--ds-muted)' }}>Glasstyrka &amp; genomskinlighet</span>
                      <span className="font-mono font-semibold tabular-nums" style={{ color: 'var(--ds-accent)' }}>
                        {activeGlassStrength}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={20}
                      max={100}
                      step={5}
                      value={activeGlassStrength}
                      onChange={(e) => updateCustom({ glassStrength: Number(e.target.value) })}
                      aria-label="Glasstyrka"
                      className="w-full accent-[var(--ds-accent)] cursor-pointer"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* 3. Color Mode */}
          <div className="ds-card p-5 space-y-3">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <Eye className="w-4 h-4" style={{ color: 'var(--ds-accent)' }} />
              <span>Ljus / Mörk / AMOLED / Auto</span>
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  ['light', 'Ljus', 'Hög kontrast i dagsljus'],
                  ['dark', 'Mörk', 'Skonsam för kvällsarbete'],
                  ['amoled', 'AMOLED', 'Helsvart bakgrund för OLED'],
                  ['auto', 'Auto', 'Följer enhetens tema'],
                ] as const
              ).map(([key, label, desc]) => {
                const activeMode = appearance.mode === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => onChangeAppearance({ ...appearance, mode: key })}
                    className="p-3 text-left cursor-pointer transition-colors"
                    style={{
                      backgroundColor: activeMode ? 'var(--ds-accent-soft)' : 'var(--ds-surface-2)',
                      border: activeMode ? '2px solid var(--ds-accent)' : '1px solid var(--ds-border)',
                      borderRadius: 'var(--ds-btn-r)',
                    }}
                  >
                    <p className="text-xs font-bold">{label}</p>
                    <p className="text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                      {desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        );
      })()}

      {/* SUBTAB 3: ANVÄNDARE */}
      {subTab === 'users' && canViewUsers && activeUser && onCreateUser && onUpdateUser && onSwitchUser && (
        <UserPermissionsManager
          moduleConfig={moduleConfig}
          users={users}
          activeUser={activeUser}
          canEditUsers={canEditUsers}
          authMode={authMode}
          openCreateInitially={openCreateUserInitially}
          onConsumeCreateFlag={onConsumeUserCreateFlag}
          onCreateUser={onCreateUser}
          onUpdateUser={onUpdateUser}
          onSetUserPassword={onSetUserPassword}
          onSwitchUser={onSwitchUser}
        />
      )}

      {/* SUBTAB 4: IMPORT & EXPORT (inkl. Migrering & Office 365) */}
      {/* SUBTAB: IMPORT & EXPORT (ICKE-ADMIN MED BEHÖRIGHET) */}
      {!isAdmin && (subTab === 'data' || subTab === 'm365') && (canViewImportExport || canViewM365) && (
        <ImportExportHub
          properties={properties}
          workorders={workorders}
          projects={projects}
          installations={installations}
          purchases={purchases}
          suppliers={suppliers}
          plannedActions={plannedActions}
          keys={keys}
          onDataChanged={onDataChanged}
          authMode={authMode}
          vaultState={vaultState}
          canViewM365={canViewM365}
          initialMigrationTab={subTab === 'm365' ? 'm365' : undefined}
        />
      )}

      {/* SUBTAB: DATABAS, SYNK & BACKUP (ENDAST ADMIN) */}
      {subTab === 'dbSync' && isAdmin && activeUser && (
        <div className="space-y-6">
          <DatabaseSyncPanel
            activeUser={activeUser}
            authMode={authMode}
            vaultState={vaultState}
            onDataReloaded={onDataChanged}
            onDisconnectDatabase={onDisconnectDatabase}
          />
          {(canViewImportExport || canViewM365) && (
            <div className="pt-2 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
              <ImportExportHub
                properties={properties}
                workorders={workorders}
                projects={projects}
                installations={installations}
                purchases={purchases}
                suppliers={suppliers}
                plannedActions={plannedActions}
                keys={keys}
                onDataChanged={onDataChanged}
                authMode={authMode}
                vaultState={vaultState}
                canViewM365={canViewM365}
                initialMigrationTab={initialSubTab === 'm365' ? 'm365' : undefined}
              />
            </div>
          )}
        </div>
      )}

      {/* SUBTAB: TABELLER & ARKIV (ENDAST ADMIN) */}
      {subTab === 'maintenance' && isAdmin && (
        <DatabaseTableToolView
          properties={properties}
          initialTab={initialMaintenanceTab}
          visibleTabs={MAINTENANCE_VISIBLE_TABS}
          onDataChanged={() => void onDataChanged()}
        />
      )}
    </div>
  );
};



// The user settings use the active module configuration for available start pages.