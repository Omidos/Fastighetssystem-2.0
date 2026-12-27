import { AppearanceConfig, AppTheme, CustomThemeConfig, CustomThemeRadius } from '../types/index.ts';

const STORAGE_KEY = 'fastighet.appearance.v1';

export interface ThemeOptionMeta {
  key: AppTheme;
  name: string;
  tag: string;
  note: string;
  topbarStyle: 'colored' | 'clean' | 'glass';
  swatches: string[];
}

export const THEME_OPTIONS: ThemeOptionMeta[] = [
  {
    key: 'fastighet',
    name: 'Fastighetssystem Grön',
    tag: 'Standard',
    note: 'Vit toppmeny och vita kort på en nästan vit, svagt grön bakgrund med dämpade gröna accenter.',
    topbarStyle: 'clean',
    swatches: ['#FFFFFF', '#F7FAF8', '#E9F1EB', '#456653'],
  },
  {
    key: 'intranet',
    name: 'Intranät',
    tag: '',
    note: 'Ren vit meny, toppbar och kort på sval ljus sidbakgrund (#F7F9FD) med dimblå accenter.',
    topbarStyle: 'clean',
    swatches: ['#FFFFFF', '#F7F9FD', '#E7EFF7', '#365A7A'],
  },
  {
    key: 'glas',
    name: 'macOS Glas',
    tag: 'Frostad glas',
    note: 'Frostad akryl-genomskinlighet, vit sidomeny, ljusare innerkort och systemblå accent.',
    topbarStyle: 'glass',
    swatches: ['#0071E3', '#FFFFFF', '#E9EFF7', '#CBD5E1'],
  },
  {
    key: 'excel',
    name: 'Excel Rutnät',
    tag: 'Kalkylblad',
    note: 'Helt vit bakgrund och sidomeny med krispiga 1px cellinjer i alla tabeller.',
    topbarStyle: 'clean',
    swatches: ['#107C41', '#FFFFFF', '#FAFAFA', '#D0D7DE'],
  },
  {
    key: 'excel-blue',
    name: 'Excel Blå',
    tag: 'Rutnät · Runda hörn',
    note: 'Tydliga 1px Excel-cellinjer i alla tabeller kombinerat med mjuka runda hörn och Intranäts blå färgpalett.',
    topbarStyle: 'clean',
    swatches: ['#365A7A', '#FFFFFF', '#F7F9FD', '#CFDBE8'],
  },
];

export const DEFAULT_APPEARANCE: AppearanceConfig = {
  theme: 'fastighet',
  mode: 'light',
  density: 'kompakt',
  colorBlind: false,
  dyslexic: false,
  glassEffect: false,
};

export const VALID_THEMES: ReadonlyArray<AppTheme> = [
  'intranet',
  'fastighet',
  'glas',
  'excel',
  'excel-blue',
];

const LEGACY_THEME_MIGRATION: Record<string, AppTheme> = {
  skiffer: 'intranet',
  indigo: 'intranet',
  terrakotta: 'intranet',
  plommon: 'intranet',
  klassisk: 'intranet',
  modern: 'intranet',
  ios: 'glas',
  android: 'intranet',
  krystal: 'intranet',
  cutefish: 'glas',
  'pro-datadense': 'excel',
  'pro-swiss': 'intranet',
  'pro-bento': 'intranet',
  'pro-softui': 'glas',
  'impeccable-nordic': 'intranet',
  'impeccable-blueprint': 'intranet',
  'impeccable-terracotta': 'intranet',
};

const VALID_MODES: ReadonlyArray<AppearanceConfig['mode']> = ['light', 'dark', 'amoled', 'auto'];
const VALID_DENSITIES: ReadonlyArray<AppearanceConfig['density']> = ['kompakt', 'standard', 'luftig', 'falt', 'auto'];
const VALID_RADII: ReadonlyArray<CustomThemeRadius> = ['sharp', 'rounded', 'soft'];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function sanitizeHex(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed.toLowerCase() : undefined;
}

export function sanitizeCustomTheme(raw?: Partial<CustomThemeConfig> | null): CustomThemeConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const accent = sanitizeHex(raw.accent);
  const topbarBg = sanitizeHex(raw.topbarBg);
  const sidebarBg = sanitizeHex(raw.sidebarBg);
  const pageBg = sanitizeHex(raw.pageBg);
  const cardBg = sanitizeHex(raw.cardBg);
  const radius = VALID_RADII.includes(raw.radius as CustomThemeRadius)
    ? (raw.radius as CustomThemeRadius)
    : undefined;
  const glassStrength =
    typeof raw.glassStrength === 'number' && Number.isFinite(raw.glassStrength)
      ? Math.max(20, Math.min(100, Math.round(raw.glassStrength)))
      : undefined;

  if (!accent && !topbarBg && !sidebarBg && !pageBg && !cardBg && !radius && glassStrength === undefined) {
    return undefined;
  }

  return {
    ...(accent ? { accent } : {}),
    ...(topbarBg ? { topbarBg } : {}),
    ...(sidebarBg ? { sidebarBg } : {}),
    ...(pageBg ? { pageBg } : {}),
    ...(cardBg ? { cardBg } : {}),
    ...(radius ? { radius } : {}),
    ...(glassStrength !== undefined ? { glassStrength } : {}),
  };
}

export function customThemeEquals(a?: CustomThemeConfig, b?: CustomThemeConfig): boolean {
  const sa = sanitizeCustomTheme(a);
  const sb = sanitizeCustomTheme(b);
  if (!sa && !sb) return true;
  if (!sa || !sb) return false;
  return (
    sa.accent === sb.accent &&
    sa.topbarBg === sb.topbarBg &&
    sa.sidebarBg === sb.sidebarBg &&
    sa.pageBg === sb.pageBg &&
    sa.cardBg === sb.cardBg &&
    sa.radius === sb.radius &&
    sa.glassStrength === sb.glassStrength
  );
}

export function normalizeThemeKey(raw?: unknown): AppTheme {
  if (typeof raw === 'string') {
    if ((VALID_THEMES as readonly string[]).includes(raw)) {
      return raw as AppTheme;
    }
    if (raw in LEGACY_THEME_MIGRATION) {
      return LEGACY_THEME_MIGRATION[raw];
    }
  }
  return DEFAULT_APPEARANCE.theme;
}

export function normalizeAppearance(raw?: Partial<AppearanceConfig> | null): AppearanceConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_APPEARANCE;
  const customTheme = sanitizeCustomTheme(raw.customTheme);
  return {
    theme: normalizeThemeKey(raw.theme),
    mode: VALID_MODES.includes(raw.mode as AppearanceConfig['mode'])
      ? (raw.mode as AppearanceConfig['mode'])
      : DEFAULT_APPEARANCE.mode,
    density: VALID_DENSITIES.includes(raw.density as AppearanceConfig['density'])
      ? (raw.density as AppearanceConfig['density'])
      : DEFAULT_APPEARANCE.density,
    colorBlind: Boolean(raw.colorBlind),
    dyslexic: Boolean(raw.dyslexic),
    glassEffect: Boolean(raw.glassEffect),
    ...(customTheme ? { customTheme } : {}),
  };
}

export function loadAppearance(): AppearanceConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    return normalizeAppearance(JSON.parse(raw));
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function saveAppearance(cfg: AppearanceConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // Ignore storage errors
  }
}

/* --- Färgkontrast & dynamiska CSS-variabler för "Anpassa tema" --- */

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [r, g, b];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function isDarkColor(hex: string): boolean {
  return relativeLuminance(hex) < 0.38;
}

function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function mixHex(hexA: string, hexB: string, weightA: number): string {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightA));
  const r = Math.round(r1 * w + r2 * (1 - w));
  const g = Math.round(g1 * w + g2 * (1 - w));
  const b = Math.round(b1 * w + b2 * (1 - w));
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

const MANAGED_CUSTOM_VARS = [
  '--ds-accent',
  '--ds-accent-hover',
  '--ds-accent-ink',
  '--ds-accent-soft',
  '--ds-accent-border',
  '--ds-capsule-active-bg',
  '--ds-capsule-active-ink',
  '--ds-capsule-active-border',
  '--ds-capsule-active-ring',
  '--ds-seg-active-bg',
  '--ds-seg-active-ink',
  '--ds-seg-active-border',
  '--ds-topbar-bg',
  '--ds-topbar-bg-solid',
  '--ds-topbar-ink',
  '--ds-topbar-muted',
  '--ds-topbar-border',
  '--ds-topbar-btn-bg',
  '--ds-topbar-btn-border',
  '--ds-topbar-btn-hover',
  '--ds-topbar-btn-ink',
  '--ds-topbar-cta-bg',
  '--ds-topbar-cta-hover',
  '--ds-topbar-cta-ink',
  '--ds-topbar-cta-border',
  '--ds-sidebar-bg',
  '--ds-sidebar-bg-solid',
  '--ds-sidebar-ink',
  '--ds-sidebar-border',
  '--ds-capsule-bg',
  '--ds-capsule-border',
  '--ds-capsule-ink',
  '--ds-surface-2',
  '--ds-surface',
  '--ds-surface-solid',
  '--ds-modal-bg',
  '--ds-radius',
  '--ds-btn-r',
  '--ds-capsule-r',
  '--ds-seg-r',
  '--ds-blur',
  '--ds-glass-tint-a',
  '--ds-glass-tint-b',
] as const;

function clearManagedCustomVars(el: HTMLElement): void {
  for (const name of MANAGED_CUSTOM_VARS) {
    el.style.removeProperty(name);
  }
}

export function applyAppearance(cfg: AppearanceConfig): void {
  const safeCfg = normalizeAppearance(cfg);
  const el = document.documentElement;
  el.dataset.theme = safeCfg.theme;

  const prefersDark =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  let resolvedDark = false;
  if (safeCfg.mode === 'auto') {
    resolvedDark = prefersDark;
    el.dataset.mode = prefersDark ? 'dark' : 'light';
    delete el.dataset.amoled;
  } else if (safeCfg.mode === 'amoled') {
    resolvedDark = true;
    el.dataset.mode = 'dark';
    el.dataset.amoled = '1';
  } else {
    resolvedDark = safeCfg.mode === 'dark';
    el.dataset.mode = safeCfg.mode;
    delete el.dataset.amoled;
  }

  const glassOn = safeCfg.theme === 'glas' || Boolean(safeCfg.glassEffect);
  if (glassOn) {
    el.dataset.glass = '1';
  } else {
    delete el.dataset.glass;
  }

  const coarsePointer =
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(pointer: coarse)').matches;

  const resolvedDensity =
    safeCfg.density === 'auto' ? (coarsePointer ? 'falt' : 'kompakt') : safeCfg.density;
  el.dataset.density = resolvedDensity;

  if (safeCfg.colorBlind) el.dataset.cb = '1';
  else delete el.dataset.cb;

  if (safeCfg.dyslexic) el.dataset.dys = '1';
  else delete el.dataset.dys;

  // Rensa tidigare inline-variabler och applicera eventuella egna anpassningar
  clearManagedCustomVars(el);
  const custom = safeCfg.customTheme;
  if (!custom) return;

  const setVar = (name: (typeof MANAGED_CUSTOM_VARS)[number], value: string) => {
    el.style.setProperty(name, value);
  };

  // 1. Hörnrundning (gäller i både ljust & mörkt läge)
  if (custom.radius === 'sharp') {
    setVar('--ds-radius', '4px');
    setVar('--ds-btn-r', '4px');
    setVar('--ds-capsule-r', '6px');
    setVar('--ds-seg-r', '4px');
  } else if (custom.radius === 'rounded') {
    setVar('--ds-radius', '14px');
    setVar('--ds-btn-r', '10px');
    setVar('--ds-capsule-r', '12px');
    setVar('--ds-seg-r', '9999px');
  } else if (custom.radius === 'soft') {
    setVar('--ds-radius', '20px');
    setVar('--ds-btn-r', '13px');
    setVar('--ds-capsule-r', '14px');
    setVar('--ds-seg-r', '9999px');
  }

  // 2. Accentfärg (gäller i både ljust & mörkt läge med WCAG-kontrast)
  if (custom.accent) {
    const accentInk = isDarkColor(custom.accent) ? '#ffffff' : '#0f172a';
    const accentHover = isDarkColor(custom.accent)
      ? mixHex(custom.accent, '#000000', 0.84)
      : mixHex(custom.accent, '#ffffff', 0.82);
    setVar('--ds-accent', custom.accent);
    setVar('--ds-accent-hover', accentHover);
    setVar('--ds-accent-ink', accentInk);
    setVar('--ds-accent-soft', rgba(custom.accent, resolvedDark ? 0.18 : 0.11));
    setVar('--ds-accent-border', rgba(custom.accent, resolvedDark ? 0.4 : 0.34));
    setVar('--ds-capsule-active-bg', custom.accent);
    setVar('--ds-capsule-active-ink', accentInk);
    setVar('--ds-capsule-active-border', custom.accent);
    setVar('--ds-capsule-active-ring', rgba(custom.accent, 0.25));
    setVar('--ds-seg-active-bg', rgba(custom.accent, resolvedDark ? 0.22 : 0.14));
    setVar('--ds-seg-active-ink', resolvedDark ? '#ffffff' : '#1b2430');
    setVar('--ds-seg-active-border', rgba(custom.accent, resolvedDark ? 0.5 : 0.42));
    setVar('--ds-glass-tint-a', rgba(custom.accent, 0.14));
    setVar('--ds-glass-tint-b', rgba(custom.accent, 0.08));
  }

  // 3. Glasstyrka (när Glaseffekt är påslagen)
  const strength = custom.glassStrength ?? 65;
  const cardAlpha = glassOn ? Math.max(0.42, Math.min(0.92, 0.96 - (strength / 100) * 0.44)) : 1;
  const sidebarAlpha = glassOn ? Math.max(0.62, Math.min(0.95, 0.98 - (strength / 100) * 0.28)) : 1;
  const topbarAlpha = glassOn ? Math.max(0.72, Math.min(0.96, 0.98 - (strength / 100) * 0.22)) : 1;

  if (glassOn && custom.glassStrength !== undefined) {
    const blurPx = Math.round(10 + (strength / 100) * 26);
    const satPct = Math.round(135 + (strength / 100) * 60);
    setVar('--ds-blur', `blur(${blurPx}px) saturate(${satPct}%)`);
    if (!custom.cardBg) {
      setVar(
        '--ds-surface',
        `color-mix(in srgb, var(--ds-surface-solid) ${Math.round(cardAlpha * 100)}%, transparent)`
      );
    }
    if (!custom.sidebarBg) {
      setVar(
        '--ds-sidebar-bg',
        `color-mix(in srgb, var(--ds-sidebar-bg-solid) ${Math.round(sidebarAlpha * 100)}%, transparent)`
      );
    }
  }

  // 4. Yt- och menyfärger appliceras i ljust läge så mörkt/AMOLED alltid förblir läsbart
  if (!resolvedDark) {
    if (custom.topbarBg) {
      const darkTop = isDarkColor(custom.topbarBg);
      const effectiveAccent = custom.accent || '#365a7a';
      setVar('--ds-topbar-bg-solid', custom.topbarBg);
      setVar('--ds-topbar-bg', glassOn ? rgba(custom.topbarBg, topbarAlpha) : custom.topbarBg);
      if (darkTop) {
        setVar('--ds-topbar-ink', '#ffffff');
        setVar('--ds-topbar-muted', 'rgba(255, 255, 255, 0.78)');
        setVar('--ds-topbar-border', mixHex(custom.topbarBg, '#000000', 0.8));
        setVar('--ds-topbar-btn-bg', 'rgba(255, 255, 255, 0.12)');
        setVar('--ds-topbar-btn-border', 'rgba(255, 255, 255, 0.22)');
        setVar('--ds-topbar-btn-hover', 'rgba(255, 255, 255, 0.22)');
        setVar('--ds-topbar-btn-ink', '#ffffff');
        setVar('--ds-topbar-cta-bg', '#ffffff');
        setVar('--ds-topbar-cta-hover', '#f8fafc');
        setVar('--ds-topbar-cta-ink', custom.topbarBg);
        setVar('--ds-topbar-cta-border', '#ffffff');
      } else {
        setVar('--ds-topbar-ink', '#1e242d');
        setVar('--ds-topbar-muted', '#475262');
        setVar('--ds-topbar-border', '#e5eaf2');
        setVar('--ds-topbar-btn-bg', '#ffffff');
        setVar('--ds-topbar-btn-border', '#dce3ee');
        setVar('--ds-topbar-btn-hover', '#f2f6fb');
        setVar('--ds-topbar-btn-ink', '#252b35');
        setVar('--ds-topbar-cta-bg', effectiveAccent);
        setVar('--ds-topbar-cta-hover', mixHex(effectiveAccent, '#000000', 0.85));
        setVar('--ds-topbar-cta-ink', isDarkColor(effectiveAccent) ? '#ffffff' : '#252b35');
        setVar('--ds-topbar-cta-border', effectiveAccent);
      }
    }

    if (custom.sidebarBg) {
      const darkSide = isDarkColor(custom.sidebarBg);
      setVar('--ds-sidebar-bg-solid', custom.sidebarBg);
      setVar('--ds-sidebar-bg', glassOn ? rgba(custom.sidebarBg, sidebarAlpha) : custom.sidebarBg);
      if (darkSide) {
        setVar('--ds-sidebar-ink', '#f8fafc');
        setVar('--ds-sidebar-border', 'rgba(255, 255, 255, 0.12)');
        setVar('--ds-capsule-bg', 'rgba(255, 255, 255, 0.09)');
        setVar('--ds-capsule-border', 'rgba(255, 255, 255, 0.16)');
        setVar('--ds-capsule-ink', '#f8fafc');
      } else {
        setVar('--ds-sidebar-ink', '#0f172a');
        setVar('--ds-sidebar-border', '#e2e8f0');
        setVar('--ds-capsule-bg', '#ffffff');
        setVar('--ds-capsule-border', '#e2e8f0');
        setVar('--ds-capsule-ink', '#334155');
      }
    }

    if (custom.pageBg) {
      setVar('--ds-surface-2', custom.pageBg);
    }

    if (custom.cardBg) {
      setVar('--ds-surface-solid', custom.cardBg);
      setVar('--ds-surface', glassOn ? rgba(custom.cardBg, cardAlpha) : custom.cardBg);
      setVar('--ds-modal-bg', glassOn ? rgba(custom.cardBg, 0.92) : custom.cardBg);
    }
  }
}



// Fastighetssystem Grön är standard (Omids val 2026-12-20).