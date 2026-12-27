export interface StoredFormDraft<T> {
  data: T;
  savedAt: string;
}

const DRAFT_PREFIX = 'fastighet:form-draft:';

export function draftStorageKey(scope: string, recordId = 'new'): string {
  const safeScope = scope.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-');
  const safeId = (recordId || 'new').trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  return `${DRAFT_PREFIX}${safeScope}:${safeId}`;
}

export function hasMeaningfulDraft(data: Record<string, unknown>): boolean {
  return Object.values(data).some((val) => {
    if (typeof val === 'string') return val.trim().length > 0;
    if (Array.isArray(val)) return val.length > 0;
    return false;
  });
}

export function saveFormDraft<T extends Record<string, unknown>>(
  scope: string,
  recordId: string,
  data: T,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null = typeof window !== 'undefined' ? window.localStorage : null
): boolean {
  if (!storage) return false;
  const key = draftStorageKey(scope, recordId);
  if (!hasMeaningfulDraft(data)) {
    try {
      storage.removeItem(key);
    } catch {
      // ignore storage quota/privacy errors
    }
    return false;
  }
  try {
    const payload: StoredFormDraft<T> = { data, savedAt: new Date().toISOString() };
    storage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadFormDraft<T>(
  scope: string,
  recordId: string,
  storage: Pick<Storage, 'getItem'> | null = typeof window !== 'undefined' ? window.localStorage : null
): StoredFormDraft<T> | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(draftStorageKey(scope, recordId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredFormDraft<T>>;
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.savedAt !== 'string') {
      return null;
    }
    return { data: parsed.data, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function clearFormDraft(
  scope: string,
  recordId: string,
  storage: Pick<Storage, 'removeItem'> | null = typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    storage.removeItem(draftStorageKey(scope, recordId));
  } catch {
    // ignore storage errors
  }
}

export function clearAllFormDrafts(
  storage: Storage | null = typeof window !== 'undefined' ? window.localStorage : null
): void {
  if (!storage) return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(DRAFT_PREFIX)) toRemove.push(k);
    }
    for (const k of toRemove) storage.removeItem(k);
  } catch {
    // ignore storage errors
  }
}

