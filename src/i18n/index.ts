import { sv, type TranslationDict, type TranslationKey } from './sv.ts';
import { en } from './en.ts';

/**
 * Språkregister — lägg till ett språk genom att skapa en ny fil
 * (t.ex. de.ts) och registrera den här. Saknade nycklar faller
 * tillbaka på engelska, sedan svenska (standardspråk).
 * Sverige (sv*) → svenska, alla andra → engelska tillsvidare.
 */
export interface LanguageDef {
  code: string;
  label: string;
  dict: TranslationDict;
}

export const LANGUAGES: LanguageDef[] = [
  { code: 'sv', label: 'Svenska', dict: sv },
  { code: 'en', label: 'English', dict: en },
];

export const DEFAULT_LANGUAGE = 'sv';
export const LANGUAGE_STORAGE_KEY = 'fastighetssystem-language';

export function isSupportedLanguage(code?: string | null): boolean {
  return Boolean(code && LANGUAGES.some((l) => l.code === code));
}

/** sv* (Sverige) → svenska; allt annat → engelska tillsvidare. */
export function detectLanguage(locale?: string | null): string {
  const raw = (locale || '').trim().toLowerCase();
  if (raw.startsWith('sv')) return 'sv';
  if (raw) return 'en';
  return DEFAULT_LANGUAGE;
}

export function detectBrowserLanguage(
  nav: { language?: string; languages?: readonly string[] } | undefined =
    typeof navigator !== 'undefined' ? navigator : undefined
): string {
  const candidates = [...(nav?.languages || []), nav?.language].filter(Boolean) as string[];
  for (const candidate of candidates) {
    if (candidate.toLowerCase().startsWith('sv')) return 'sv';
  }
  return candidates.length ? 'en' : DEFAULT_LANGUAGE;
}

export function loadStoredLanguage(
  storage: Pick<Storage, 'getItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined
): string | null {
  try {
    const value = storage?.getItem(LANGUAGE_STORAGE_KEY);
    return isSupportedLanguage(value) ? (value as string) : null;
  } catch {
    return null;
  }
}

export function storeLanguage(
  code: string,
  storage: Pick<Storage, 'setItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined
): void {
  if (!isSupportedLanguage(code)) return;
  try {
    storage?.setItem(LANGUAGE_STORAGE_KEY, code);
  } catch {
    // Privat läge etc. — språkvalet gäller bara sessionen.
  }
}

/** Manuellt val vinner, sedan organisationens standard, sedan autodetektering. */
export function resolveLanguage(opts: {
  stored?: string | null;
  orgDefault?: string | null;
  browserLocale?: string | null;
} = {}): string {
  if (isSupportedLanguage(opts.stored)) return opts.stored as string;
  if (isSupportedLanguage(opts.orgDefault)) return opts.orgDefault as string;
  if (opts.browserLocale !== undefined) return detectLanguage(opts.browserLocale);
  return detectBrowserLanguage();
}

export function translate(
  language: string,
  key: TranslationKey,
  params: Record<string, string | number> = {}
): string {
  const dict = LANGUAGES.find((l) => l.code === language)?.dict;
  const template = dict?.[key] ?? en[key] ?? sv[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name) =>
    params[name] !== undefined ? String(params[name]) : `{${name}}`
  );
}

export type { TranslationKey };
