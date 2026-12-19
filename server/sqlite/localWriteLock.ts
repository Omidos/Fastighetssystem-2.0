import { existsSync, lstatSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';

export interface SessionLockStatus {
  readOnly: boolean;
  readOnlyReason: string | null;
  lockHolder: { host: string; pid: number; since: string; heartbeat: string } | null;
  ownedByCurrentSession: boolean;
}

const UNLOCKED_STATUS: SessionLockStatus = {
  readOnly: false,
  readOnlyReason: null,
  lockHolder: null,
  ownedByCurrentSession: false,
};

/**
 * Removes any leftover legacy `fastighet.lock` file from earlier versions.
 * Fastighetssystem now relies strictly on SQLite's native transaction locking (`BEGIN IMMEDIATE`,
 * `PRAGMA journal_mode = TRUNCATE`, `PRAGMA synchronous = FULL`, `PRAGMA busy_timeout = 5000`)
 * so idle servers or open browser tabs can never leave `fastighet.db` locked or read-only.
 */
export function cleanupLegacyLockFile(directory: string): boolean {
  const lockPath = join(resolve(directory), 'fastighet.lock');
  try {
    if (existsSync(lockPath) && lstatSync(lockPath).isFile()) {
      unlinkSync(lockPath);
      return true;
    }
  } catch {
    // Best-effort cleanup of legacy lock file.
  }
  return false;
}

export function acquireSessionLock(directory: string): SessionLockStatus {
  cleanupLegacyLockFile(directory);
  return { ...UNLOCKED_STATUS };
}

export function acquireEditLease(directory: string): SessionLockStatus {
  cleanupLegacyLockFile(directory);
  return { ...UNLOCKED_STATUS };
}

export function releaseEditLease(directory: string): boolean {
  return cleanupLegacyLockFile(directory);
}

export function getSessionLockStatus(directory: string): SessionLockStatus {
  cleanupLegacyLockFile(directory);
  return { ...UNLOCKED_STATUS };
}

export function releaseSessionLock(directory: string): void {
  cleanupLegacyLockFile(directory);
}

/**
 * Lock-free write runner: cleans up any leftover legacy `fastighet.lock` without creating
 * any lock files and delegates concurrency directly to SQLite's native transaction lock
 * (`BEGIN IMMEDIATE` + `PRAGMA busy_timeout = 5000` in `TRUNCATE` mode).
 */
export function withLocalWriteLock<T>(directory: string, operation: () => T): T {
  cleanupLegacyLockFile(directory);
  return operation();
}
