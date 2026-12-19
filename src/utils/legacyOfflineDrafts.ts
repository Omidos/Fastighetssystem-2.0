/** Recovery only: no new offline writes and no automatic replay. */
export interface LegacyOfflineDraft {
  id: string;
  body?: string;
  createdAt: string;
  summary: string;
  userId: string;
  rejectedStatus?: number;
}

const DB_NAME = 'fastighet-offline-db';
const STORE_NAME = 'mutations';
type Session = { userId: string; token: string; validated: boolean };
type Listener = (items: LegacyOfflineDraft[]) => void;
let currentSession: () => Session | null = () => null;
const listeners = new Set<Listener>();
let generation = 0;

export function configureLegacyDrafts(current: () => Session | null) {
  currentSession = current;
}

function sameSession(previous: Session) {
  const active = currentSession();
  return active?.validated && active.userId === previous.userId && active.token === previous.token;
}

async function openExistingDrafts(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      // No version request: older stores remain readable without a migration.
      const request = indexedDB.open(DB_NAME);
      let blocked = false;
      request.onupgradeneeded = () => request.transaction?.abort();
      request.onblocked = () => { blocked = true; resolve(null); };
      request.onerror = () => resolve(null);
      request.onsuccess = () => {
        const db = request.result;
        if (blocked || !db.objectStoreNames.contains(STORE_NAME)) {
          db.close();
          resolve(null);
          return;
        }
        db.onversionchange = () => db.close();
        resolve(db);
      };
    } catch { resolve(null); }
  });
}

async function readDrafts(): Promise<LegacyOfflineDraft[]> {
  const session = currentSession();
  if (!session?.validated) return [];
  const db = await openExistingDrafts();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      tx.oncomplete = () => {
        db.close();
        if (!sameSession(session)) return resolve([]);
        const drafts = (Array.isArray(req.result) ? req.result : []).filter((row) =>
          row && row.userId === session.userId && typeof row.id === 'string',
        ).map((row): LegacyOfflineDraft => ({
          id: row.id,
          userId: row.userId,
          body: typeof row.body === 'string' ? row.body : undefined,
          createdAt: typeof row.createdAt === 'string' ? row.createdAt : '',
          summary: typeof row.summary === 'string' ? row.summary : 'Tidigare ändring',
          rejectedStatus: Number.isInteger(row.rejectedStatus) ? row.rejectedStatus : undefined,
        }));
        resolve(drafts.sort((a, b) => a.createdAt.localeCompare(b.createdAt)));
      };
      tx.onabort = tx.onerror = () => { db.close(); resolve([]); };
    } catch { db.close(); resolve([]); }
  });
}

function notify(items: LegacyOfflineDraft[]) {
  for (const listener of listeners) {
    try { listener(items); } catch { /* a failed render is not a storage operation */ }
  }
}

export function legacyDraftSessionChanged() {
  const currentGeneration = ++generation;
  notify([]);
  void readDrafts().then((items) => {
    if (generation === currentGeneration) notify(items);
  });
}

async function removeDraft(id: string) {
  const session = currentSession();
  if (!session?.validated) return;
  const db = await openExistingDrafts();
  if (!db) throw new Error('Utkastet är inte tillgängligt.');
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(id);
      // Check owner and active authenticated session in the same transaction.
      req.onsuccess = () => {
        if (sameSession(session) && req.result?.userId === session.userId) store.delete(id);
        else tx.abort();
      };
      tx.oncomplete = () => resolve();
      tx.onabort = tx.onerror = () => reject(new Error('Utkastet kunde inte tas bort.'));
    });
  } finally { db.close(); }
  legacyDraftSessionChanged();
}

export const legacyOfflineDrafts = {
  subscribe(listener: Listener) {
    listeners.add(listener);
    legacyDraftSessionChanged();
    return () => { listeners.delete(listener); };
  },
  remove: removeDraft,
};
