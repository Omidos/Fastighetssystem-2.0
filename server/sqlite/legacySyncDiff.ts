import { collections, isObject, makeRowId, str, type Row } from './model.ts';
import { isDeletableRecordTable, stripSecretFields } from './localRecordStore.ts';
import type { SyncOperation } from './oneDriveEventSync.ts';

export interface DiffSyncEventInput {
  op: SyncOperation;
  table: string;
  recordId: string;
  baseVersion: number;
  payload: Row;
  by?: string;
}

/** Collections that should never be emitted over OneDrive event sync (auth/credentials or transient binary logs). */
const EXCLUDED_SYNC_COLLECTIONS = new Set<string>(['users', 'importFiles']);

const IGNORED_DIFF_FIELDS = new Set<string>(['id', 'updatedAt', 'updatedBy']);

function getRows(container: Record<string, unknown>, key: string): Row[] {
  const raw = container[key];
  if (!Array.isArray(raw)) return [];
  return raw.filter(isObject);
}

/**
 * Compute atomic create / patch / delete OneDrive sync events between two BackupBundle data snapshots.
 * Covers all non-secret Fastighetssystem business tables (properties, occupancies, projects, workorders, etc.)
 * and emits explicit `delete` events whenever records are removed or cleaned up.
 */
export function diffLegacyBundleToSyncEvents(
  beforeData: Record<string, unknown>,
  afterData: Record<string, unknown>,
  getBaseVersion: (table: string, recordId: string) => number,
  actor?: string
): DiffSyncEventInput[] {
  const events: DiffSyncEventInput[] = [];

  for (const [collectionKey, table] of collections) {
    if (EXCLUDED_SYNC_COLLECTIONS.has(collectionKey)) continue;

    const beforeRows = getRows(beforeData, collectionKey);
    const afterRows = getRows(afterData, collectionKey);

    const beforeMap = new Map<string, Row>();
    beforeRows.forEach((row, index) => {
      const id = makeRowId(row, collectionKey, index);
      if (id) beforeMap.set(id, row);
    });

    const afterMap = new Map<string, Row>();
    afterRows.forEach((row, index) => {
      const id = makeRowId(row, collectionKey, index);
      if (id) afterMap.set(id, row);
    });

    // 1. Created & updated records
    for (const [id, row] of afterMap.entries()) {
      const previous = beforeMap.get(id);
      if (!previous) {
        events.push({
          op: 'create',
          table,
          recordId: id,
          baseVersion: 0,
          payload: stripSecretFields(row),
          by: actor,
        });
        continue;
      }

      const payload: Row = {};
      for (const key of new Set([...Object.keys(previous), ...Object.keys(row)])) {
        if (IGNORED_DIFF_FIELDS.has(key)) continue;
        if (JSON.stringify(previous[key]) !== JSON.stringify(row[key])) {
          payload[key] = row[key] === undefined ? null : row[key];
        }
      }
      const cleanPayload = stripSecretFields(payload);
      if (Object.keys(cleanPayload).length > 0) {
        events.push({
          op: 'patch',
          table,
          recordId: id,
          baseVersion: Math.max(1, getBaseVersion(table, id) || 1),
          payload: cleanPayload,
          by: actor,
        });
      }
    }

    // 2. Deleted records (previously missing — caused colleague databases to keep stale rows!)
    if (isDeletableRecordTable(table)) {
      for (const [id] of beforeMap.entries()) {
        if (!afterMap.has(id)) {
          const cleanId = str(id).trim();
          if (!cleanId) continue;
          events.push({
            op: 'delete',
            table,
            recordId: cleanId,
            baseVersion: Math.max(1, getBaseVersion(table, cleanId) || 1),
            payload: {},
            by: actor,
          });
        }
      }
    }
  }

  return events;
}
