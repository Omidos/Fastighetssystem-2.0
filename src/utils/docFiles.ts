// Lokal filhantering i webbläsaren (IndexedDB) för bifogade lokaldokument
// (PDF, Excel, Word, PNG, JPG, WEBP, GIF).
// Själva binärfilen sparas lokalt i webbläsaren medan metadata + historik sparas i databasen.

const DB_NAME = 'lokalsamordning-files';
const STORE_NAME = 'files';

function openFileDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE_NAME)) {
        req.result.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function runTx<T>(
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>
): Promise<T> {
  const db = await openFileDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, mode);
    const req = fn(tx.objectStore(STORE_NAME));
    tx.oncomplete = () => resolve(req.result);
    tx.onerror = () => reject(tx.error);
  });
}

export function canStoreFiles(): boolean {
  return typeof indexedDB !== 'undefined';
}

export async function saveDocFile(file: File): Promise<string> {
  const id = `fil-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  await runTx('readwrite', (store) => store.put(file, id));
  return id;
}

export async function loadDocFile(id: string): Promise<Blob | undefined> {
  return runTx('readonly', (store) => store.get(id));
}

export async function removeDocFile(id: string): Promise<undefined> {
  return runTx('readwrite', (store) => store.delete(id));
}

export const ALLOWED_DOC_MIME_TYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'text/plain',
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

export const DOC_FILE_ACCEPT =
  '.pdf,.xlsx,.xls,.csv,.docx,.txt,.png,.jpg,.jpeg,.webp,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg,image/webp';

export const DRAWING_FILE_ACCEPT = `${DOC_FILE_ACCEPT},.dwg,.dxf,.ifc`;

export function originalDrawingFormat(fileName = ''): 'DWG' | 'DXF' | 'IFC' | undefined {
  const match = /\.(dwg|dxf|ifc)$/i.exec(fileName);
  return match?.[1].toUpperCase() as 'DWG' | 'DXF' | 'IFC' | undefined;
}

export function detectDocMimeType(file: File, allowDrawing = false): string {
  if (originalDrawingFormat(file.name)) return allowDrawing ? 'application/octet-stream' : '';
  if (file.type && ALLOWED_DOC_MIME_TYPES.includes(file.type)) return file.type;
  const name = file.name || '';
  if (/\.pdf$/i.test(name)) return 'application/pdf';
  if (/\.xlsx$/i.test(name)) {
    return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  }
  if (/\.xls$/i.test(name)) return 'application/vnd.ms-excel';
  if (/\.csv$/i.test(name)) return 'text/csv';
  if (/\.docx$/i.test(name)) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }
  if (/\.txt$/i.test(name)) return 'text/plain';
  if (/\.png$/i.test(name)) return 'image/png';
  if (/\.jpe?g$/i.test(name)) return 'image/jpeg';
  if (/\.webp$/i.test(name)) return 'image/webp';
  if (/\.gif$/i.test(name)) return 'image/gif';
  return '';
}

export function previewKind(
  type = '',
  name = ''
): 'pdf' | 'image' | 'excel' | 'word' | 'text' | '' {
  if (originalDrawingFormat(name)) return '';
  if (/pdf/i.test(type) || /\.pdf$/i.test(name)) return 'pdf';
  if (/^image\/(png|jpe?g|webp|gif|svg)/i.test(type) || /\.(png|jpe?g|webp|gif)$/i.test(name)) {
    return 'image';
  }
  if (
    /spreadsheet|ms-excel|excel/i.test(type) ||
    /\.(xlsx|xls|csv)$/i.test(name)
  ) {
    return 'excel';
  }
  if (/wordprocessingml|msword/i.test(type) || /\.docx$/i.test(name)) {
    return 'word';
  }
  if (/^text\/plain/i.test(type) || /\.(txt|md|log|json)$/i.test(name)) {
    return 'text';
  }
  return '';
}

export async function listAllDocFiles(): Promise<Array<{ fileId: string; blob: Blob }>> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openFileDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const items: Array<{ fileId: string; blob: Blob }> = [];
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        if (cursor.value instanceof Blob) {
          items.push({ fileId: String(cursor.key), blob: cursor.value });
        }
        cursor.continue();
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve(items);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = typeof reader.result === 'string' ? reader.result : '';
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(reader.error || new Error('Kunde inte läsa filen.'));
    reader.readAsDataURL(blob);
  });
}

export function formatBytes(bytes = 0): string {
  if (!bytes) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
