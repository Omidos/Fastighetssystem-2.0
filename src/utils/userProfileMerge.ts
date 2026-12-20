import { uniqueRoleContacts } from './publicRoleContacts.ts';
import {
  AppearanceConfig,
  AppTheme,
  DashboardWidgetSize,
  UserProfile,
  UserProfileUpdate,
  UserSavedChart,
  WoSavedView,
  isUserStartView,
} from '../types/index.ts';
import { normalizeThemeKey, sanitizeCustomTheme, VALID_THEMES } from './themeTokens.ts';

const VALID_MODES: ReadonlyArray<AppearanceConfig['mode']> = ['light', 'dark', 'amoled', 'auto'];
const VALID_DENSITIES: ReadonlyArray<AppearanceConfig['density']> = ['kompakt', 'standard', 'luftig', 'falt', 'auto'];
const VALID_WIDGET_SIZES: ReadonlyArray<DashboardWidgetSize> = ['small', 'medium', 'wide', 'tall'];

function sanitizeHiddenThemes(raw?: ReadonlyArray<AppTheme> | null): AppTheme[] {
  if (!Array.isArray(raw)) return [];
  return Array.from(new Set(raw.filter((t): t is AppTheme => VALID_THEMES.includes(t)))).slice(
    0,
    VALID_THEMES.length - 1
  );
}

export function sanitizeProfileAppearance(
  raw?: Partial<AppearanceConfig> | null
): AppearanceConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const hiddenThemes = sanitizeHiddenThemes(raw.hiddenThemes);
  let theme: AppTheme = normalizeThemeKey(raw.theme);
  if (hiddenThemes.includes(theme)) {
    const firstVisible = VALID_THEMES.find((k) => !hiddenThemes.includes(k));
    if (firstVisible) theme = firstVisible;
  }
  const customTheme = sanitizeCustomTheme(raw.customTheme);
  return {
    theme,
    mode: VALID_MODES.includes(raw.mode as AppearanceConfig['mode'])
      ? (raw.mode as AppearanceConfig['mode'])
      : 'light',
    density: VALID_DENSITIES.includes(raw.density as AppearanceConfig['density'])
      ? (raw.density as AppearanceConfig['density'])
      : 'kompakt',
    colorBlind: Boolean(raw.colorBlind),
    dyslexic: Boolean(raw.dyslexic),
    glassEffect: Boolean(raw.glassEffect),
    ...(customTheme ? { customTheme } : {}),
    hiddenThemes,
  };
}

export function applyUserProfileUpdate(
  prev: UserProfile | undefined,
  updates: UserProfileUpdate
): UserProfile {
  const base: UserProfile = { ...(prev || {}) };

  if (updates.focus !== undefined) base.focus = updates.focus;
  if (updates.duties !== undefined) base.duties = String(updates.duties).slice(0, 2000);
  if (updates.photo !== undefined) base.photo = String(updates.photo).slice(0, 120000);
  if (updates.tried) base.tried = true;
  if (updates.acted) base.acted = true;
  if (updates.welcomeOff !== undefined) base.welcomeOff = Boolean(updates.welcomeOff);
  if (updates.preferredStartView === '' || isUserStartView(updates.preferredStartView)) {
    base.preferredStartView = updates.preferredStartView;
  }
  if (updates.tour && !base.tourDone) {
    base.tourDone = new Date().toISOString().slice(0, 10);
  }

  if (updates.appearance !== undefined) {
    const clean = sanitizeProfileAppearance(updates.appearance);
    if (clean) base.appearance = clean;
  }

  if (updates.viewModes !== undefined && updates.viewModes && typeof updates.viewModes === 'object') {
    const nextModes: Record<string, string> = { ...(base.viewModes || {}) };
    for (const [k, v] of Object.entries(updates.viewModes)) {
      const cleanKey = String(k).slice(0, 48);
      if (!cleanKey) continue;
      if (v === null) {
        delete nextModes[cleanKey];
      } else if (typeof v === 'string' && v.trim()) {
        nextModes[cleanKey] = v.trim().slice(0, 32);
      }
    }
    base.viewModes = nextModes;
  }

  if (
    updates.tableColOrders !== undefined &&
    updates.tableColOrders &&
    typeof updates.tableColOrders === 'object'
  ) {
    const nextCols: Record<string, string[]> = { ...(base.tableColOrders || {}) };
    for (const [k, v] of Object.entries(updates.tableColOrders)) {
      const cleanKey = String(k).slice(0, 32);
      if (!cleanKey) continue;
      if (v === null) {
        delete nextCols[cleanKey];
      } else if (Array.isArray(v)) {
        nextCols[cleanKey] = v
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 40);
      }
    }
    base.tableColOrders = nextCols;
  }

  if (
    updates.woVisibleCols !== undefined &&
    updates.woVisibleCols &&
    typeof updates.woVisibleCols === 'object'
  ) {
    const nextWoCols: NonNullable<UserProfile['woVisibleCols']> = {
      ...(base.woVisibleCols || {}),
    };
    for (const key of ['caseNo', 'assigned', 'dueDate', 'cost', 'room'] as const) {
      if (key in updates.woVisibleCols && typeof updates.woVisibleCols[key] === 'boolean') {
        nextWoCols[key] = updates.woVisibleCols[key];
      }
    }
    base.woVisibleCols = nextWoCols;
  }

  if (Array.isArray(updates.propertyListHiddenColumns)) {
    const allowed = new Set([
      'objectNo', 'occupancies', 'address', 'area', 'landlord',
      'propertyDesignation', 'postalAddress', 'municipality', 'costCenters', 'propertyManager', 'projects',
    ]);
    base.propertyListHiddenColumns = [...new Set(
      updates.propertyListHiddenColumns.filter(key => allowed.has(key)),
    )];
  }

  if (Array.isArray(updates.agreementListHiddenColumns)) {
    const allowed = new Set(['number', 'owner', 'designation', 'address', 'area', 'expiry']);
    base.agreementListHiddenColumns = [...new Set(
      updates.agreementListHiddenColumns.filter(key => allowed.has(key)),
    )];
  }

  if (Array.isArray(updates.publicRoleContacts)) {
    base.publicRoleContacts = uniqueRoleContacts(updates.publicRoleContacts);
  }

  if (updates.dashPrefs !== undefined && updates.dashPrefs && typeof updates.dashPrefs === 'object') {
    const order = Array.isArray(updates.dashPrefs.order)
      ? updates.dashPrefs.order
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 30)
      : [];
    const hidden = Array.isArray(updates.dashPrefs.hidden)
      ? updates.dashPrefs.hidden
          .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
          .slice(0, 30)
      : [];
    const cleanSizes: Record<string, DashboardWidgetSize> = {};
    if (updates.dashPrefs.sizes && typeof updates.dashPrefs.sizes === 'object') {
      for (const [k, v] of Object.entries(updates.dashPrefs.sizes)) {
        const cleanKey = String(k).slice(0, 32);
        if (cleanKey && VALID_WIDGET_SIZES.includes(v as DashboardWidgetSize)) {
          cleanSizes[cleanKey] = v as DashboardWidgetSize;
        }
      }
    }
    const quickTiles = Array.isArray(updates.dashPrefs.quickTiles)
      ? Array.from(
          new Set(
            updates.dashPrefs.quickTiles
              .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
              .map((x) => x.trim().slice(0, 32))
          )
        ).slice(0, 20)
      : undefined;
    const version =
      typeof updates.dashPrefs.v === 'number' && Number.isFinite(updates.dashPrefs.v)
        ? updates.dashPrefs.v
        : undefined;
    const columns = Object.fromEntries(
      Object.entries(updates.dashPrefs.columns ?? {})
        .filter(([key, side]) => ['news', 'todo', 'workorders', 'projects'].includes(key) && (side === 'left' || side === 'right'))
    );
    base.dashPrefs = {
      ...(version !== undefined ? { v: version } : {}),
      order,
      hidden,
      ...(Object.keys(columns).length ? { columns } : {}),
      ...(Object.keys(cleanSizes).length > 0 ? { sizes: cleanSizes } : {}),
      ...(quickTiles !== undefined ? { quickTiles } : {}),
    };
  }

  if (updates.savedCharts !== undefined && Array.isArray(updates.savedCharts)) {
    const cleaned: UserSavedChart[] = [];
    for (const item of updates.savedCharts.slice(0, 40)) {
      if (!item || typeof item !== 'object') continue;
      const id = String(item.id || '').slice(0, 64);
      const name = String(item.name || '').slice(0, 120);
      const metric = String(item.metric || '').slice(0, 32);
      const groupBy = String(item.groupBy || '').slice(0, 32);
      const kind = String(item.kind || '').slice(0, 32);
      if (id && name && metric && groupBy && kind) {
        cleaned.push({ id, name, metric, groupBy, kind });
      }
    }
    base.savedCharts = cleaned;
  }

  if (updates.woSavedViews !== undefined && Array.isArray(updates.woSavedViews)) {
    const scopes: WoSavedView['scope'][] = ['all', 'open', 'prio1', 'late', 'landlord', 'fastighet'];
    const cleaned: WoSavedView[] = [];
    for (const v of updates.woSavedViews.slice(0, 30)) {
      if (!v || typeof v !== 'object') continue;
      const id = String(v.id || '').slice(0, 64);
      const name = String(v.name || '').trim().slice(0, 80);
      if (!id || !name) continue;
      cleaned.push({
        id,
        name,
        subTab: v.subTab === 'assignments' ? 'assignments' : 'list',
        scope: scopes.includes(v.scope) ? v.scope : 'open',
        assignee: String(v.assignee || 'all').slice(0, 120),
        propertyId: String(v.propertyId || 'all').slice(0, 64),
        search: String(v.search || '').slice(0, 200),
        ...(typeof v.builtin === 'string' && /^builtin:[a-z]+$/.test(v.builtin) ? { builtin: v.builtin } : {}),
      });
    }
    base.woSavedViews = cleaned;
  }

  return base;
}
