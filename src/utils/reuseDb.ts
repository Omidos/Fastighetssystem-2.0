/**
 * Lokal IndexedDB-lagring för Återbruk (återbruksmodul).
 * 100 % lokalt i webbläsaren (egen isolerad databas, rör inte huvuddatabasen).
 */

export type ReuseCategory =
  | 'Möbler'
  | 'Vitvaror & Kök'
  | 'IT & Teknik'
  | 'Hjälpmedel & Vård'
  | 'Belysning & Inredning'
  | 'Övrigt';

export type ReuseCondition = 'Nyskick' | 'Bra skick' | 'Bruksskick';

export type ReuseStatus = 'Tillgänglig' | 'Reserverad' | 'Flyttad';

export interface ReuseItem {
  id: string;
  title: string;
  category: ReuseCategory;
  condition: ReuseCondition;
  quantity: number;
  status: ReuseStatus;
  sourcePropertyId: string;
  sourceLocation?: string;
  sourceInstallationId?: string;
  targetPropertyId?: string;
  reservedBy?: string;
  reservedAt?: string;
  movedAt?: string;
  photoDataUrl?: string;
  note?: string;
  createdBy?: string;
  createdAt: string;
  updatedAt: string;
}

export const REUSE_CATEGORIES: ReuseCategory[] = [
  'Möbler',
  'Vitvaror & Kök',
  'IT & Teknik',
  'Hjälpmedel & Vård',
  'Belysning & Inredning',
  'Övrigt',
];

export const REUSE_CONDITIONS: ReuseCondition[] = ['Nyskick', 'Bra skick', 'Bruksskick'];

const DB_NAME = 'omni-fastighet-reuse-db';
const DB_VERSION = 1;
const STORE_NAME = 'items';

function openReuseDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB saknas i webbläsaren.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Kunde inte öppna återbruksdatabasen.'));
  });
}

export async function loadReuseItems(): Promise<ReuseItem[]> {
  try {
    const db = await openReuseDb();
    return await new Promise<ReuseItem[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const list = (req.result as ReuseItem[]) || [];
        list.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function saveReuseItem(item: ReuseItem): Promise<ReuseItem> {
  const db = await openReuseDb();
  return await new Promise<ReuseItem>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve(item);
    tx.onerror = () => reject(tx.error || new Error('Kunde inte spara återbrukspost.'));
  });
}

export async function deleteReuseItem(id: string): Promise<void> {
  const db = await openReuseDb();
  return await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Kunde inte ta bort återbrukspost.'));
  });
}
