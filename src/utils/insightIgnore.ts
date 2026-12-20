/** Ignorerade Fastighetshjälpen-insikter på översikten — valet ihågkommes lokalt.
 *  Fingeravtryck = id + titel: ändras insikten (t.ex. nytt antal) visas den igen. */
export const INSIGHT_IGNORE_STORAGE_KEY = 'fastighetssystem-ignored-insights';

export function insightFingerprint(insight: { id: string; title: string }): string {
  return `${insight.id}|${insight.title}`;
}

export function loadIgnoredInsights(
  storage: Pick<Storage, 'getItem'> | null | undefined
): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(INSIGHT_IGNORE_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function saveIgnoredInsights(
  storage: Pick<Storage, 'setItem'> | null | undefined,
  fingerprints: string[]
): void {
  try {
    storage?.setItem(INSIGHT_IGNORE_STORAGE_KEY, JSON.stringify([...new Set(fingerprints)].slice(-100)));
  } catch {
    // Privat läge/blockerad lagring: ignoreringen gäller bara sessionen.
  }
}

export function visibleInsights<T extends { id: string; title: string }>(
  insights: T[],
  ignored: string[]
): T[] {
  const set = new Set(ignored);
  return insights.filter((i) => !set.has(insightFingerprint(i)));
}
