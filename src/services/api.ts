import { PropertyEditConflict, type VersionedPropertyUpdate } from '../utils/propertyEditConflict';
import { buildReminderSourceKey, planReminderTodoSync, type ReminderTodoSource } from '../utils/reminderTodoSync.ts';
import {
  AbsenceRecord,
  AnnualBudget,
  AppNotification,
  AppUser,
  AuthMode,
  BackupBundle,
  BoundaryRule,
  DrawingAnnotation,
  EquipmentItem,
  Installation,
  KeyRecord,
  M365LogEntry,
  MasterExcelImportReport,
  ModuleConfig,
  NewsItem,
  Occupancy,
  OutcomeData,
  PassageAlarmInventoryItem,
  PlannedAction,
  Project,
  ProjectDocument,
  ProjectMeeting,
  ProjectTask,
  ProjectTemplate,
  Property,
  PropertyDoc,
  PropertyLogEntry,
  PropertyOwner,
  PurchaseItem,
  RelationalImportReport,
  SavedImportFile,
  Supplier,
  TodoItem,
  UserProfile,
  UserProfileUpdate,
  WorkOrder,
  WorkOrderLogVisibility,
  WorkOrderSentOrder,
  CustomerTrackPortalData,
  WorkspaceAttachment,
  WorkspaceAttachmentScope,
} from '../types/index.ts';
import type { DepreciationMethod, RegisterCollections, RegisterKind } from '../types/index.ts';
import { checkedScannedBoundaries, sourceForScannedBoundary } from '../utils/scannedBoundaries.ts';
import type { ReviewedBoundary } from '../utils/scannedBoundaries.ts';
import type { PropertyLinkCounts, PropertyRemovalMode } from '../utils/propertyCore.ts';
import { passageSystemsOf } from '../utils/lokalModel.ts';
import { buildInitialBundle } from '../utils/fastighetDomain.ts';
import { localFileDb } from '../utils/localFileDb.ts';
import { memoryDriver } from './memoryDriver.ts';
import { ConflictError } from '../utils/conflictError.ts';
import { canAccess, canPurge, dropsStoredRecords, isOwnWorkOrder } from '../utils/permissions.ts';
import { configureLegacyDrafts, legacyDraftSessionChanged } from '../utils/legacyOfflineDrafts.ts';
import {
  deriveUsername,
  hashPasswordPbkdf2,
  omniVault,
  scrubPlainBundle,
} from '../utils/vault.ts';
import {
  authenticateStandaloneDefaultUser,
  createStandaloneOpenUser,
  hashStandalonePassword,
  STANDALONE_OPEN_USER_ID,
  verifyStandalonePassword,
} from '../utils/standaloneMode.ts';
import { deleteSingleRecord, putSingleRecord } from '../utils/omniIndexedDb.ts';

let ramImportActive = false;

function mirrorRecordToIndexedDb(moduleKey: string, record: unknown): void {
  // RAM-import (endast demo): importerade data får aldrig persisteras.
  if (ramImportActive) return;
  if (!record || typeof record !== 'object') return;
  void putSingleRecord(moduleKey, record as Record<string, unknown>).catch(() => {});
}

export { ConflictError };

const API_BASE = '/api';
const EXPRESS_TOKEN_STORAGE_KEY = 'omni_express_auth_token';

function readStoredExpressToken(): string {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return '';
    return window.localStorage.getItem(EXPRESS_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeStoredExpressToken(token: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    if (token) {
      window.localStorage.setItem(EXPRESS_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(EXPRESS_TOKEN_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

let currentUserId = '';
let verifiedLegacyDraftUserId = '';
let verifiedLegacyDraftToken = '';
function rememberLegacyDraftIdentity(userId: string, token: string) {
  verifiedLegacyDraftUserId = userId;
  verifiedLegacyDraftToken = token;
  legacyDraftSessionChanged();
}
let authToken = readStoredExpressToken();
let sessionMode: AuthMode = 'express';
let memoryImportFiles: SavedImportFile[] = [];

export function setApiUserId(userId: string): void {
  currentUserId = userId || '';
  legacyDraftSessionChanged();
}

export function getApiAuthToken(): string {
  return authToken;
}

export function setApiAuthToken(token: string): void {
  authToken = token || '';
  writeStoredExpressToken(authToken);
  legacyDraftSessionChanged();
}

localFileDb.setAuthTokenGetter(() => authToken);

configureLegacyDrafts(
  () => sessionMode === 'express' && currentUserId && authToken
    ? { userId: currentUserId, token: authToken, validated:
        verifiedLegacyDraftUserId === currentUserId && verifiedLegacyDraftToken === authToken }
    : null,
);

function getMemoryCurrentUser(): AppUser | undefined {
  if (!currentUserId) return undefined;
  return memoryDriver.getUsers().find((u) => u.id === currentUserId);
}

function getMemoryActorName(): string {
  return getMemoryCurrentUser()?.name || 'Lokalsamordnare';
}

export function setApiSessionMode(mode: AuthMode): void {
  sessionMode = mode;
  legacyDraftSessionChanged();
}

export function startDemoApiSession(preferredUserIdOrRole?: string): AppUser {
  ramImportActive = false;
  sessionMode = 'demo';
  reqsArchiveLoaded = false;
  const bundle = buildInitialBundle({ includeBaseData: true, demoAdmin: true });
  memoryDriver.loadBundle(bundle);
  omniVault.startDemoMode();
  const demoUsers = memoryDriver.getUsers();
  const target = preferredUserIdOrRole
    ? demoUsers.find(
        (u) =>
          u.id === preferredUserIdOrRole ||
          u.role === preferredUserIdOrRole ||
          u.username === preferredUserIdOrRole
      )
    : undefined;
  const demoUser = target || demoUsers[0];
  currentUserId = demoUser?.id || 'usr-demo-admin';
  authToken = '';
  return demoUser;
}

/** Spärr: när true persisteras ingenting (tillfällig demo-import i RAM). */
export function setRamImportActive(active: boolean): void {
  ramImportActive = active;
}

export function startVaultApiSession(bundle: BackupBundle, userId: string): void {
  sessionMode = 'vault';
  memoryDriver.loadBundle(bundle);
  currentUserId = userId || '';
  authToken = '';
}

let reqsArchiveLoaded = false;

export async function ensureLocalReqsArchiveLoaded(): Promise<number> {
  reqsArchiveLoaded = true;
  return 0;
}

export function startStandaloneApiSession(bundle: BackupBundle, userId?: string): AppUser {
  sessionMode = 'standalone';
  reqsArchiveLoaded = false;
  memoryDriver.loadBundle(bundle);
  authToken = '';
  const targetId = userId || STANDALONE_OPEN_USER_ID;
  if (targetId === STANDALONE_OPEN_USER_ID) {
    currentUserId = STANDALONE_OPEN_USER_ID;
    return createStandaloneOpenUser();
  }
  const found = memoryDriver.getUsers().find((u) => u.id === targetId);
  if (found) {
    currentUserId = found.id;
    return found;
  }
  currentUserId = STANDALONE_OPEN_USER_ID;
  return createStandaloneOpenUser();
}

export function hasStandaloneAdminPassword(): boolean {
  const rawUsers = memoryDriver.getRawUsers();
  return rawUsers.some(
    (u) =>
      u.active !== false &&
      (u.id === 'usr-admin' || u.role === 'admin' || deriveUsername(u) === 'admin') &&
      Boolean(u.passwordHash && u.passwordSalt)
  );
}

export async function bootstrapStandaloneAdmin(password: string): Promise<AppUser> {
  if (password.length < 8) {
    throw new Error('Lösenordet måste vara minst 8 tecken.');
  }
  const { salt, hash } = await hashStandalonePassword(password);
  const rawUsers = memoryDriver.getRawUsers();
  const existingAdmin = rawUsers.find(
    (u) => u.id === 'usr-admin' || u.role === 'admin' || deriveUsername(u) === 'admin'
  );
  let adminUser: AppUser;
  if (existingAdmin) {
    adminUser = memoryDriver.updateUser(existingAdmin.id, {
      username: 'admin',
      role: 'admin',
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      hasCredential: true,
      mustChangePassword: false,
    });
  } else {
    adminUser = memoryDriver.createUser({
      name: 'Admin',
      username: 'admin',
      initials: 'AD',
      title: 'Systemadministratör',
      email: 'admin@example.invalid',
      role: 'admin',
      dashboard: 'coordinator',
      active: true,
      passwordSalt: salt,
      passwordHash: hash,
      hasCredential: true,
      mustChangePassword: false,
    });
  }
  currentUserId = adminUser.id;
  notifyMemoryMutation(true);
  return adminUser;
}

export async function loginStandaloneUser(username: string, password: string): Promise<AppUser> {
  const clean = String(username || '').trim().toLowerCase();
  if (!clean || !password) {
    throw new Error('Ange användarnamn och lösenord.');
  }
  const rawUsers = memoryDriver.getRawUsers();
  const candidates = rawUsers.filter(
    (u) =>
      u.active !== false &&
      deriveUsername(u) === clean &&
      Boolean(u.passwordHash && u.passwordSalt)
  );
  for (const candidate of candidates) {
    const ok = await verifyStandalonePassword(
      password,
      candidate.passwordSalt!,
      candidate.passwordHash!
    );
    if (ok) {
      currentUserId = candidate.id;
      const sanitized = memoryDriver.getUsers().find((u) => u.id === candidate.id);
      if (sanitized) return sanitized;
    }
  }
  const defaultUser = await authenticateStandaloneDefaultUser(clean, password);
  if (defaultUser) {
    const existing = memoryDriver.getUsers().find(
      (u) => u.id === defaultUser.id || deriveUsername(u) === defaultUser.username
    );
    if (existing) {
      currentUserId = existing.id;
      return existing;
    }
    const created = memoryDriver.createUser({ ...defaultUser });
    currentUserId = created.id;
    return created;
  }
  throw new Error('Fel användarnamn eller lösenord.');
}

export async function loginStandaloneAdmin(password: string): Promise<AppUser> {
  if (!password) {
    throw new Error('Ange Admin-lösenord.');
  }
  const rawUsers = memoryDriver.getRawUsers();
  const candidates = rawUsers.filter(
    (u) =>
      u.active !== false &&
      (u.id === 'usr-admin' || u.role === 'admin' || deriveUsername(u) === 'admin') &&
      Boolean(u.passwordHash && u.passwordSalt)
  );
  for (const candidate of candidates) {
    const ok = await verifyStandalonePassword(
      password,
      candidate.passwordSalt!,
      candidate.passwordHash!
    );
    if (ok) {
      currentUserId = candidate.id;
      const sanitized = memoryDriver.getUsers().find((u) => u.id === candidate.id);
      if (sanitized) return sanitized;
    }
  }
  const defaultAdmin = await authenticateStandaloneDefaultUser('admin', password);
  if (defaultAdmin) {
    const existing = memoryDriver.getUsers().find(
      (u) => u.id === 'usr-admin' || u.role === 'admin' || deriveUsername(u) === 'admin'
    );
    if (existing) {
      currentUserId = existing.id;
      return existing;
    }
    const created = memoryDriver.createUser({ ...defaultAdmin });
    currentUserId = created.id;
    return created;
  }
  throw new Error('Fel Admin-lösenord.');
}

export function clearMemoryApiSession(): void {
  ramImportActive = false;
  memoryDriver.clear();
  sessionMode = 'express';
  currentUserId = '';
  authToken = '';
  memoryImportFiles = [];
}

function isLocalMemoryMode(): boolean {
  return sessionMode === 'demo' || sessionMode === 'vault' || sessionMode === 'standalone';
}

function notifyMemoryMutation(shouldWrite = true): void {
  if (sessionMode === 'vault' && shouldWrite) {
    omniVault.scheduleWrite();
  } else if (sessionMode === 'standalone' && shouldWrite) {
    void localFileDb.saveLocalCache(memoryDriver.exportVaultBundle());
    localFileDb.scheduleAutoSave();
  }
}

let localSqlite = false;

async function autoGeocodeIfMissing<T extends { address?: string; lat?: number; lng?: number }>(
  payload: T
): Promise<T> {
  if (
    localSqlite || sessionMode !== 'express' ||
    !payload.address?.trim() ||
    (typeof payload.lat === 'number' && typeof payload.lng === 'number')
  ) {
    return payload;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 2500) : null;
  try {
    const res = await fetch(`${API_BASE}/maps/geocode`, {
      method: 'POST',
      credentials: 'same-origin',
      signal: controller?.signal,
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'OmniFASTIGHET',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        ...(currentUserId ? { 'x-user-id': currentUserId } : {}),
      },
      body: JSON.stringify({ address: payload.address.trim() }),
    });
    if (res.ok) {
      const coords = (await res.json()) as { lat?: number; lng?: number };
      if (typeof coords.lat === 'number' && typeof coords.lng === 'number') {
        return { ...payload, lat: coords.lat, lng: coords.lng };
      }
    }
  } catch {
    // Non-blocking geocode fallback
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
  return payload;
}

async function apiFetch(path: string, init: RequestInit = {}, options?: { requireOnline?: boolean }): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set('X-Requested-With', 'OmniFASTIGHET');
  if (authToken) {
    headers.set('Authorization', `Bearer ${authToken}`);
  }
  if (currentUserId) {
    headers.set('x-user-id', currentUserId);
  }
  const method = (init.method || 'GET').toUpperCase();
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, credentials: 'same-origin', headers });
  } catch (error) {
    if (options?.requireOnline || sessionMode === 'express') {
      throw new Error('Kunde inte nå FASTIGHETSSYSTEM-servern. Ingen sparning bekräftades. Kontrollera anslutningen innan du försöker igen.');
    }
    throw error;
  }
  if (method !== 'GET' && method !== 'HEAD') {
    // De gamla versionerna svarade syntetiskt med 202 när en ändring bara köats.
    if (res.status === 202 && !(method === 'POST' && path === '/system/update/apply')) throw new Error('FASTIGHETSSYSTEM-servern har inte bekräftat sparningen.');
    const mirrorFile = sessionMode === 'express' && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) &&
      (method !== 'DELETE' || /^\/propdocs\/[^/?]+$/.test(path)) &&
      !['/admin/document-import/pick-folder', '/admin/knowledge/', '/imports/files/bulk-delete', '/boundaries/sef-reference', '/restore', '/todos/linked-reminder', '/maps/', '/auth/', '/system/update/']
        .some((prefix) => path.startsWith(prefix)) && !/^\/users(?:\/|$)/.test(path);
    if (mirrorFile && res.ok) localFileDb.scheduleAutoSave();
  }
  return res;
}

function assertLocalPurgePermission(): void {
  if (!canPurge(getMemoryCurrentUser())) {
    throw new Error('Endast administratör får radera permanent. Använd Arkivera där det finns.');
  }
}

export const api = {
  // --- Auth & Bootstrap ---
  async getAuthStatus(): Promise<{
    expressInitialized: boolean;
    fastigheterPilot?: boolean;
    sqliteLocalCoordinator?: boolean;
    localCoordinatorReady?: boolean;
    envAdminConfigured?: boolean;
    localSetupAllowed?: boolean;
    serverFileExists?: boolean;
    setupCompleted?: boolean;
    coordinatorPasswordless?: boolean;
    orgName?: string;
    orgCity?: string;
    dbEngine?: 'sqlite' | 'json';
    dbConnected?: boolean;
    dbDetached?: boolean;
    dbFileName?: string;
    dbFileExists?: boolean;
    propertyCount?: number;
    hasData: boolean;
    counts: { properties: number; workorders: number; users: number };
  }> {
    const res = await fetch(`${API_BASE}/auth/status`, {
      cache: 'no-store',
      credentials: 'same-origin',
    });
    if (!res.ok) throw new Error('Kunde inte kontrollera serverns inloggningsstatus');
    const status = await res.json();
    localSqlite = status.sqliteLocalCoordinator === true;
    return status;
  },

  async getCurrentSession(): Promise<{
    authenticated: boolean;
    user?: AppUser;
    token?: string;
    mustChangePassword?: boolean;
  }> {
    const token = authToken || readStoredExpressToken();
    if (token && !authToken) authToken = token;
    const res = await fetch(`${API_BASE}/auth/me`, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    });
    if (!res.ok) return { authenticated: false };
    const data = (await res.json().catch(() => ({ authenticated: false }))) as {
      authenticated?: boolean;
      user?: AppUser;
      token?: string;
      mustChangePassword?: boolean;
    };
    if (data?.authenticated && data.user?.id) {
      if (data.token) setApiAuthToken(data.token);
      rememberLegacyDraftIdentity(data.user.id, data.token || token);
      return {
        authenticated: true,
        user: data.user,
        token: data.token,
        mustChangePassword: data.mustChangePassword,
      };
    } else if (token) {
      setApiAuthToken('');
    }
    return { authenticated: false };
  },

  async enterFastigheterExpress(): Promise<{ user: AppUser; token: string }> {
    const res = await fetch(`${API_BASE}/auth/enter-fastigheter`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte öppna Fastigheter');
    if (!data?.user?.id) {
      throw new Error(data?.error || 'Ogiltigt svar från servern. Ladda om sidan och försök igen.');
    }
    if (data.token) {
      setApiAuthToken(data.token);
      rememberLegacyDraftIdentity(data.user.id, data.token);
    }
    return data;
  },

  async logoutExpress(options?: { requireSuccess?: boolean }): Promise<void> {
    const tok = authToken || readStoredExpressToken();
    if (!options?.requireSuccess) setApiAuthToken('');
    const headers: Record<string, string> = { 'X-Requested-With': 'OmniFASTIGHET' };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    const res = await fetch(`${API_BASE}/auth/logout`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      ...(options?.requireSuccess ? { signal: AbortSignal.timeout(6000) } : {}),
    }).catch(() => null);
    if (options?.requireSuccess && !res?.ok) throw new Error('Det gick inte att koppla från databasen.');
    setApiAuthToken('');
  },

  async bootstrapExpress(payload: {
    password: string;
    includeBaseData: boolean;
    migrateBundle?: BackupBundle | null;
    setup?: import('../utils/setupConfig.ts').FirstRunSetupInput;
  }): Promise<{ user: AppUser; token?: string }> {
    const res = await fetch(`${API_BASE}/auth/bootstrap`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte aktivera Express-databasen');
    if (!data?.user?.id) {
      throw new Error(data?.error || 'Ogiltigt svar från servern vid aktivering. Ladda om sidan och försök igen.');
    }
    if (data.token) {
      setApiAuthToken(data.token);
      rememberLegacyDraftIdentity(data.user.id, data.token);
    }
    return data;
  },

  async connectDbExpress(bundle: BackupBundle): Promise<{
    connected: true;
    expressInitialized: boolean;
    counts: { properties: number; workorders: number; users: number };
  }> {
    const res = await fetch(`${API_BASE}/auth/connect-db`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' },
      body: JSON.stringify({ bundle }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Kunde inte koppla databasfilen.') as Error & {
        needsAdminPassword?: boolean;
      };
      if (data.needsAdminPassword) err.needsAdminPassword = true;
      throw err;
    }
    return data;
  },

  async disconnectDatabaseExpress(): Promise<{
    ok: boolean;
    dbConnected: boolean;
    detached?: boolean;
    engine?: 'sqlite' | 'json';
    fileName?: string;
    propertyCount: number;
  }> {
    const tok = authToken || readStoredExpressToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    const res = await fetch(`${API_BASE}/database/disconnect`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte koppla bort databasen.');
    return data;
  },

  async connectDatabaseExpress(bundle?: BackupBundle): Promise<{
    ok: boolean;
    dbConnected: boolean;
    detached?: boolean;
    engine?: 'sqlite' | 'json';
    fileName?: string;
    propertyCount: number;
  }> {
    const tok = authToken || readStoredExpressToken();
    const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' };
    if (tok) headers.Authorization = `Bearer ${tok}`;
    const res = await fetch(`${API_BASE}/database/connect`, {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify(bundle ? { bundle } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte koppla databasen.');
    return data;
  },

  async getSqliteSchema(): Promise<{
    dbConnected: boolean;
    detached: boolean;
    engine: 'sqlite' | 'json';
    fileName?: string;
    tables: Array<{
      table: string;
      collectionKey: string;
      label: string;
      rowCount: number;
      columns: string[];
      foreignKeys: Array<{
        field: string;
        column: string;
        targetTable: string;
        targetCollectionKey: string;
        targetLabel: string;
      }>;
    }>;
  }> {
    const res = await apiFetch('/admin/sqlite/schema', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte läsa databasschemat.');
    return data;
  },

  async getSqliteTableRows(
    table: string,
    opts?: { search?: string; filterField?: string; filterValue?: string; page?: number; pageSize?: number }
  ): Promise<{
    table: string;
    collectionKey: string;
    label: string;
    columns: string[];
    foreignKeys: Array<{
      field: string;
      column: string;
      targetTable: string;
      targetCollectionKey: string;
      targetLabel: string;
    }>;
    total: number;
    page: number;
    pageSize: number;
    rows: Array<{
      recordId: string;
      rowVersion: string;
      updatedAt: string;
      updatedBy: string;
      data: Record<string, unknown>;
      relations: Record<string, { targetTable: string; targetId: string; label: string }>;
    }>;
  }> {
    const params = new URLSearchParams();
    if (opts?.search) params.set('search', opts.search);
    if (opts?.filterField) params.set('filterField', opts.filterField);
    if (opts?.filterValue) params.set('filterValue', opts.filterValue);
    if (opts?.page) params.set('page', String(opts.page));
    if (opts?.pageSize) params.set('pageSize', String(opts.pageSize));
    const qs = params.toString();
    const res = await apiFetch(`/admin/sqlite/tables/${encodeURIComponent(table)}${qs ? `?${qs}` : ''}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte läsa tabellen.');
    return data;
  },

  async patchSqliteTableRow(
    table: string,
    id: string,
    updates: Record<string, unknown>,
    expectedVersion?: string
  ): Promise<{
    ok: boolean;
    row: {
      recordId: string;
      rowVersion: string;
      updatedAt: string;
      updatedBy: string;
      data: Record<string, unknown>;
      relations: Record<string, { targetTable: string; targetId: string; label: string }>;
    };
  }> {
    const res = await apiFetch(`/admin/sqlite/tables/${encodeURIComponent(table)}/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ updates, expectedVersion }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte uppdatera raden.');
    return data;
  },

  async importSqliteTableTsv(
    table: string,
    tsv: string,
    dryRun: boolean
  ): Promise<{
    ok: boolean;
    dryRun: boolean;
    preview: {
      table: string;
      headers: string[];
      recognizedHeaders: string[];
      unknownHeaders: string[];
      rows: Array<{
        lineNumber: number;
        action: 'insert' | 'update' | 'error';
        recordId: string;
        changes: Record<string, unknown>;
        errors: string[];
      }>;
      summary: { total: number; inserts: number; updates: number; errors: number };
      valid: boolean;
    };
  }> {
    const res = await apiFetch(`/admin/sqlite/tables/${encodeURIComponent(table)}/import-tsv`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tsv, dryRun }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'Kunde inte validera eller importera Excel-rader.') as Error & { preview?: unknown };
      if (data.preview) err.preview = data.preview;
      throw err;
    }
    return data;
  },

  async storeAttachmentOnDisk(payload: {
    fileId?: string;
    folder?: string;
    fileName: string;
    mimeType?: string;
    base64: string;
    entityType?: string;
    entityId?: string;
  }): Promise<{
    ok: boolean;
    url: string;
    record: {
      fileId: string;
      relativePath: string;
      folder: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      entityType: string;
      entityId: string;
      createdAt: string;
      updatedAt: string;
      updatedBy: string;
    };
  }> {
    const res = await apiFetch('/attachments/store', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte spara bilagan på disk.');
    return data;
  },

  async getAttachmentsOverview(): Promise<{
    dbConnected: boolean;
    folders: Array<{
      name: string;
      relativePath: string;
      fileCount: number;
      diskFileCount: number;
      isDefault: boolean;
    }>;
    records: Array<{
      fileId: string;
      relativePath: string;
      folder: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      entityType: string;
      entityId: string;
      linkMode?: 'managed' | 'linked';
      createdAt: string;
      updatedAt: string;
      updatedBy: string;
    }>;
    orphans: Array<{
      kind: 'unlinked' | 'missing_on_disk' | 'unindexed_on_disk';
      fileId?: string;
      folder: string;
      relativePath: string;
      fileName: string;
      sizeBytes: number;
      entityType?: string;
      entityId?: string;
      linkMode?: 'managed' | 'linked';
      reason: string;
    }>;
  }> {
    const res = await apiFetch('/admin/attachments/overview', { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte läsa bilageregistret.');
    return data;
  },

  async createAttachmentFolder(name: string): Promise<{ ok: boolean }> {
    const res = await apiFetch('/admin/attachments/folders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte skapa mappen.');
    return data;
  },

  async renameAttachmentFolder(oldName: string, newName: string): Promise<{ ok: boolean; updatedRecords: number }> {
    const res = await apiFetch(`/admin/attachments/folders/${encodeURIComponent(oldName)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newName }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte byta namn på mappen.');
    return data;
  },

  async deleteAttachmentFolder(name: string, moveToFolder?: string): Promise<{ ok: boolean; movedFiles: number }> {
    const qs = moveToFolder ? `?moveToFolder=${encodeURIComponent(moveToFolder)}` : '';
    const res = await apiFetch(`/admin/attachments/folders/${encodeURIComponent(name)}${qs}`, {
      method: 'DELETE',
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte radera mappen.');
    return data;
  },

  async moveAttachmentFolder(fileId: string, targetFolder: string): Promise<{ ok: boolean }> {
    const res = await apiFetch('/admin/attachments/move', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileId, targetFolder }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte flytta bilagan.');
    return data;
  },

  async reassignAttachment(payload: {
    fileId?: string;
    attachmentId?: string;
    targetFolder?: string;
    entityType?: string;
    entityId?: string;
  }): Promise<{ ok: boolean }> {
    const res = await apiFetch('/admin/attachments/reassign', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte ändra kopplingen.');
    return data;
  },

  async unlinkAttachment(payload: { fileId?: string; attachmentId?: string }): Promise<{ ok: boolean }> {
    const res = await apiFetch('/admin/attachments/unlink', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte ta bort kopplingen.');
    return data;
  },

  async indexKnowledgeDocument(relativePath: string, hash: string, text: string, fileId?: string): Promise<void> {
    const res = await apiFetch('/admin/knowledge/index', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relativePath, hash, text, fileId }) });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Indexeringen misslyckades.');
  },

  async proposeKnowledgeMetadata(input: {fileName: string; relativePath: string; extractedText: string; propertyId: string; category: string; hash?:string; textSource?:string; mimeType?:string}): Promise<import('../utils/documentKnowledge.ts').DocumentMetadataProposal & {match: ReturnType<typeof import('../utils/documentMatcher.ts').matchDocumentToPropertyAndCategory>; projectId:string; projectReason:string;technicalArea:string}> {
    const res = await apiFetch('/admin/knowledge/propose', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(input)});
    if (!res.ok) throw new Error('Metadataförslag saknas.');
    return res.json();
  },
  async watchedKnowledgeFolders(): Promise<Array<{path:string; recursive:number}>> {
    const res=await apiFetch('/admin/knowledge/watched-folders'); if(!res.ok) return []; return res.json();
  },
  async knowledgeWatchStatus(): Promise<Array<{path:string; newCount:number; truncated?:boolean; unavailable?:boolean}>> {
    const res=await apiFetch('/admin/knowledge/watch-status'); if(!res.ok) return []; return res.json();
  },
  async forgetKnowledgeFolder(path:string) {
    const res=await apiFetch('/admin/knowledge/forget-folder',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({path})});
    if(!res.ok) throw new Error('Kunde inte ta bort bevakningen.');
  },
  async pendingKnowledge(): Promise<{pending: Array<{fileId: string; relativePath: string; fileName: string; mimeType: string; versionKey: string}>; current: number; total: number}> {
    const res = await apiFetch('/admin/knowledge/pending', {cache: 'no-store'});
    if (!res.ok) throw new Error('Lokal dokumentindexering är inte tillgänglig.');
    return res.json();
  },
  async readKnowledgeFile(fileId: string, signal: AbortSignal): Promise<ArrayBuffer> {
    const res = await apiFetch('/admin/knowledge/file/' + encodeURIComponent(fileId), {signal, cache: 'no-store'});
    if (!res.ok) throw new Error('Dokumentet kunde inte läsas.');
    return res.arrayBuffer();
  },

  async searchKnowledge(q: string): Promise<{ hits: Array<{ fileId: string; hash: string; name: string; propertyId: string; category: string; excerpt: string; relativePath: string }>; registerHits: Array<{ source: string; id: string; title: string; excerpt: string }> }> {
    const res = await apiFetch('/admin/knowledge/search?q=' + encodeURIComponent(q), { cache: 'no-store' });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Sökningen misslyckades.');
    return res.json();
  },

  async pickDocumentFolder(signal?: AbortSignal): Promise<{ ok: boolean; folderPath: string | null }> {
    const res = await apiFetch('/admin/document-import/pick-folder', { method: 'POST', signal });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte öppna mappväljaren.');
    return data;
  },

  async browseDocumentFolders(path?: string): Promise<{
    ok: boolean;
    baseRoot: string;
    currentPath: string;
    relativePath: string;
    parentPath: string | null;
    folders: Array<{ name: string; fullPath: string; relativePath: string }>;
  }> {
    const qs = path ? `?path=${encodeURIComponent(path)}` : '';
    const res = await apiFetch(`/admin/document-import/browse-folders${qs}`, { cache: 'no-store' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte läsa mappen.');
    return data;
  },

  async ignoreImport(relativePath:string,folder:boolean,ignored:boolean): Promise<{rules:Array<{path:string;folder:number}>}> {
    const res=await apiFetch('/admin/knowledge/import-ignore',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({relativePath,folder,ignored})});
    if(!res.ok) throw new Error('Kunde inte ändra importregeln.');
    return res.json();
  },
  async scanDocumentFolder(folderPath: string, includeSubfolders = true): Promise<{
    ok: boolean;
    baseRoot: string;
    scannedDir: string;
    truncated: boolean;
    projects: Array<{id:string;name:string;propertyId:string;projectNumber?:string}>;
    files: Array<{
      ignored:boolean;ignoredFolder:boolean;cached:boolean;projectId:string;projectReason:string;technicalArea:string;
      relativePath: string;
      fileName: string;
      mimeType: string;
      sizeBytes: number;
      modifiedAt: string;
      alreadyLinked: boolean;
      existingFileId?: string;
      match: {
        category: import('../utils/documentMatcher.ts').DocumentCategory;
        categoryConfidence: 'high' | 'medium' | 'low';
        categoryReason: string;
        propertyId: string;
        propertyName: string;
        propertyConfidence: 'high' | 'medium' | 'none';
        propertyReason: string;
        classification: 'exact' | 'review' | 'none';
        matchSource: 'path' | 'pdf_text' | 'ocr' | 'none';
        candidates: Array<{ propertyId: string; propertyName: string; score: number; reason: string }>;
      };
    }>;
  }> {
    let offset = 0;
    let combined: any = null;
    do {
      const res = await apiFetch('/admin/document-import/scan', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({folderPath,includeSubfolders,offset})});
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Kunde inte skanna mappen.');
      if (!combined) combined = data;
      else {combined.files.push(...data.files); combined.truncated = data.truncated;}
      if (!Number.isSafeInteger(data.nextOffset) || data.nextOffset <= offset) break;
      offset=data.nextOffset;
    } while (true);
    return combined;
  },

  async linkScannedDocuments(
    items: Array<{ relativePath: string; propertyId: string; category: string; title?: string; projectId?:string;technicalArea?:string }>
  ): Promise<{ ok: boolean; linkedCount: number;indexedCount:number }> {
    const res = await apiFetch('/admin/document-import/link', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte länka filerna.');
    return data;
  },

  async registerUnindexedAttachment(relativePath: string, entityType = '', entityId = ''): Promise<{ ok: boolean }> {
    const res = await apiFetch('/admin/attachments/register-unindexed', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relativePath, entityType, entityId }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte registrera filen.');
    return data;
  },

  async deleteAttachmentOrphan(payload: {
    fileId?: string;
    relativePath?: string;
    deleteFileOnDisk?: boolean;
  }): Promise<{ ok: boolean; removedRecord: boolean; removedFile: boolean }> {
    const res = await apiFetch('/admin/attachments/delete-orphan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte ta bort orphan-posten.');
    return data;
  },

  async loginExpress(
    username: string,
    password: string
  ): Promise<{ user: AppUser; mustChangePassword: boolean; token?: string }> {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Fel användarnamn eller lösenord.');
    if (!data?.user?.id) {
      throw new Error(data?.error || 'Ogiltigt inloggningssvar från servern. Ladda om sidan och försök igen.');
    }
    if (data.token) {
      setApiAuthToken(data.token);
      rememberLegacyDraftIdentity(data.user.id, data.token);
    }
    return data;
  },

  /** Lösenordsfri lokalsamordnare (bara om admin aktiverat det). */
  async coordinatorLoginExpress(): Promise<{ user: AppUser; token?: string }> {
    const res = await fetch(`${API_BASE}/auth/coordinator-login`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' },
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Lösenordsfri inloggning är inte aktiverad.');
    if (!data?.user?.id) throw new Error('Ogiltigt inloggningssvar från servern.');
    if (data.token) {
      setApiAuthToken(data.token);
      rememberLegacyDraftIdentity(data.user.id, data.token);
    }
    return data;
  },

  async changeOwnPassword(userId: string, newPassword: string): Promise<{ user: AppUser }> {
    if (sessionMode === 'demo') {
      throw new Error('Lösenordsbyte används inte i demoläge.');
    }
    if (sessionMode === 'vault') {
      if (newPassword.length < 8) throw new Error('Lösenordet måste vara minst 8 tecken.');
      const user = memoryDriver.getUsers().find((u) => u.id === userId);
      if (!user) throw new Error('Användare hittades inte.');
      const uname = deriveUsername(user);
      const { salt, hash } = await hashPasswordPbkdf2(newPassword);
      await omniVault.setCredential(uname, newPassword);
      const updated = memoryDriver.updateUser(userId, {
        username: uname,
        passwordSalt: salt,
        passwordHash: hash,
        hasCredential: true,
        mustChangePassword: false,
      });
      await omniVault.writeNow();
      return { user: updated };
    }
    if (sessionMode === 'standalone') {
      if (newPassword.length < 8) throw new Error('Lösenordet måste vara minst 8 tecken.');
      const user = memoryDriver.getUsers().find((u) => u.id === userId);
      if (!user) throw new Error('Användare hittades inte.');
      const uname = deriveUsername(user);
      const { salt, hash } = await hashStandalonePassword(newPassword);
      const updated = memoryDriver.updateUser(userId, {
        username: uname,
        passwordSalt: salt,
        passwordHash: hash,
        hasCredential: true,
        mustChangePassword: false,
      });
      notifyMemoryMutation(true);
      return { user: updated };
    }

    const res = await apiFetch('/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newPassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte ändra lösenord');
    return data;
  },

  async setUserPassword(
    userId: string,
    password: string,
    mustChangePassword = true
  ): Promise<{ user: AppUser }> {
    if (sessionMode === 'demo') {
      throw new Error('Lösenord hanteras inte i demoläge.');
    }
    if (sessionMode === 'vault') {
      if (password.length < 8) throw new Error('Lösenordet måste vara minst 8 tecken.');
      const target = memoryDriver.getUsers().find((u) => u.id === userId);
      if (!target) throw new Error('Användare hittades inte.');
      const uname = deriveUsername(target);
      const { salt, hash } = await hashPasswordPbkdf2(password);
      await omniVault.setCredential(uname, password);
      const updated = memoryDriver.updateUser(userId, {
        username: uname,
        passwordSalt: salt,
        passwordHash: hash,
        hasCredential: true,
        mustChangePassword,
      });
      await omniVault.writeNow();
      return { user: updated };
    }
    if (sessionMode === 'standalone') {
      if (password.length < 8) throw new Error('Lösenordet måste vara minst 8 tecken.');
      const target = memoryDriver.getUsers().find((u) => u.id === userId);
      if (!target) throw new Error('Användare hittades inte.');
      const uname = deriveUsername(target);
      const { salt, hash } = await hashStandalonePassword(password);
      const updated = memoryDriver.updateUser(userId, {
        username: uname,
        passwordSalt: salt,
        passwordHash: hash,
        hasCredential: true,
        mustChangePassword,
      });
      notifyMemoryMutation(true);
      return { user: updated };
    }

    const res = await apiFetch('/auth/set-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, password, mustChangePassword }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte sätta lösenord');
    return data;
  },

  async seedPublicGrunddata(): Promise<{ addedProperties: number; addedSuppliers: number }> {
    if (isLocalMemoryMode()) {
      const res = memoryDriver.seedPublicGrunddata();
      notifyMemoryMutation();
      return res;
    }
    const res = await apiFetch('/admin/grunddata', { method: 'POST' });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Kunde inte lägga in offentlig grunddata');
    }
    return res.json();
  },

  // Properties
  async getProperties(): Promise<Property[]> {
    if (isLocalMemoryMode()) return memoryDriver.getProperties();
    const res = await apiFetch(`/properties`);
    if (!res.ok) throw new Error('Kunde inte hämta fastigheter');
    return res.json();
  },

  async getProperty(id: string): Promise<Property> {
    if (isLocalMemoryMode()) {
      const p = memoryDriver.getProperty(id);
      if (!p) throw new Error('Fastighet hittades inte');
      return p;
    }
    const res = await apiFetch(`/properties/${id}`);
    if (!res.ok) throw new Error('Kunde inte hämta fastighet');
    return res.json();
  },

  async createProperty(data: Omit<Property, 'id' | 'createdAt' | 'updatedAt'>): Promise<Property> {
    if (isLocalMemoryMode()) {
      const p = memoryDriver.createProperty(data);
      if (sessionMode === 'standalone') {
        await localFileDb.saveLocalCache(memoryDriver.exportVaultBundle());
        localFileDb.scheduleAutoSave();
      } else {
        notifyMemoryMutation();
      }
      return p;
    }
    const enriched = await autoGeocodeIfMissing(data);
    const res = await apiFetch(`/properties`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(enriched),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Kunde inte skapa fastighet');
    }
    return res.json();
  },

  async updateProperty(id: string, updates: VersionedPropertyUpdate): Promise<Property> {
    if (isLocalMemoryMode()) {
      const { expectedUpdatedAt: _, ...record } = updates;
      const p = memoryDriver.updateProperty(id, record, getMemoryActorName());
      mirrorRecordToIndexedDb('properties', p);
      if (sessionMode === 'standalone') {
        await localFileDb.saveLocalCache(memoryDriver.exportVaultBundle());
        localFileDb.scheduleAutoSave();
      } else {
        notifyMemoryMutation();
      }
      return p;
    }
    const enriched = await autoGeocodeIfMissing(updates);
    const res = await apiFetch(`/properties/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(enriched),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      if (res.status === 409 && body.conflict === true && body.latest?.id === id) throw new PropertyEditConflict(body.latest);
      throw new Error(body.error || 'Kunde inte uppdatera fastighet');
    }
    const updated = (await res.json()) as Property;
    mirrorRecordToIndexedDb('properties', updated);
    return updated;
  },

  // Projects
  async getProjects(filter?: {
    propertyId?: string;
    status?: string;
    projectType?: string;
  }): Promise<Project[]> {
    if (isLocalMemoryMode()) return memoryDriver.getProjects(filter);
    const params = new URLSearchParams();
    if (filter?.propertyId) params.append('propertyId', filter.propertyId);
    if (filter?.status) params.append('status', filter.status);
    if (filter?.projectType) params.append('projectType', filter.projectType);

    const res = await apiFetch(`/projects?${params.toString()}`);
    if (!res.ok) throw new Error('Kunde inte hämta projekt');
    return res.json();
  },

  async getProject(id: string): Promise<Project> {
    if (isLocalMemoryMode()) {
      const p = memoryDriver.getProject(id);
      if (!p) throw new Error('Projekt hittades inte');
      return p;
    }
    const res = await apiFetch(`/projects/${id}`);
    if (!res.ok) throw new Error('Kunde inte hämta projekt');
    return res.json();
  },

  async createProject(data: Partial<Project> & { templateId?: string }): Promise<Project> {
    if (isLocalMemoryMode()) {
      const p = memoryDriver.createProject(data);
      mirrorRecordToIndexedDb('projects', p);
      notifyMemoryMutation();
      return p;
    }
    const res = await apiFetch(`/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa projekt');
    const created = (await res.json()) as Project;
    mirrorRecordToIndexedDb('projects', created);
    return created;
  },

  async updateProject(
    id: string,
    updates: Partial<Project> & { expectedUpdatedAt?: string; forceOverwrite?: boolean },
    options?: { requireOnline?: boolean }
  ): Promise<Project> {
    if (isLocalMemoryMode()) {
      const p = memoryDriver.updateProject(id, updates, getMemoryActorName());
      mirrorRecordToIndexedDb('projects', p);
      notifyMemoryMutation();
      return p;
    }
    const res = await apiFetch(`/projects/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    }, options);
    if (res.status === 409) {
      const body = await res.json().catch(() => ({}));
      throw new ConflictError(
        body.error || 'Projektet har ändrats av en annan användare sedan du öppnade det.',
        body.latest as Project
      );
    }
    if (!res.ok) throw new Error('Kunde inte uppdatera projekt');
    return res.json();
  },

  async createProjectOrder(
    projectId: string,
    payload: {
      title: string;
      description?: string;
      faultCategory?: string;
      supplierId?: string | null;
      supplierName?: string;
      amountSek: number;
      kstl?: string;
      costResponsibility?: WorkOrder['costResponsibility'];
      budgetDeviationComment?: string;
    }
  ): Promise<{ workOrder: WorkOrder; project: Project }> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createProjectOrder(
        projectId,
        payload,
        getMemoryActorName(),
        getMemoryCurrentUser()?.role
      );
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/projects/${projectId}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Kunde inte registrera projektbeställning');
    }
    return res.json();
  },

  async deleteProject(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteProject(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/projects/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte ta bort projekt');
  },

  // Tasks
  async getTasks(projectId?: string): Promise<ProjectTask[]> {
    if (isLocalMemoryMode()) return memoryDriver.getTasks(projectId);
    const path = projectId ? `/tasks?projectId=${encodeURIComponent(projectId)}` : `/tasks`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta uppgifter');
    return res.json();
  },

  async createTask(data: Partial<ProjectTask>): Promise<ProjectTask> {
    if (isLocalMemoryMode()) {
      const t = memoryDriver.createTask(data, getMemoryActorName());
      notifyMemoryMutation();
      return t;
    }
    const res = await apiFetch(`/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa uppgift');
    return res.json();
  },

  async updateTask(id: string, updates: Partial<ProjectTask>): Promise<ProjectTask> {
    if (isLocalMemoryMode()) {
      const t = memoryDriver.updateTask(id, updates, getMemoryActorName());
      notifyMemoryMutation();
      return t;
    }
    const res = await apiFetch(`/tasks/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera uppgift');
    return res.json();
  },

  async deleteTask(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteTask(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/tasks/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte ta bort uppgift');
  },

  // Documents
  async getDocuments(projectId?: string): Promise<ProjectDocument[]> {
    if (isLocalMemoryMode()) return memoryDriver.getDocuments(projectId);
    const path = projectId ? `/documents?projectId=${encodeURIComponent(projectId)}` : `/documents`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta dokument');
    return res.json();
  },

  async getDocument(id: string): Promise<ProjectDocument> {
    if (isLocalMemoryMode()) {
      const doc = memoryDriver.getDocument(id);
      if (!doc) throw new Error('Dokument hittades inte');
      return doc;
    }
    const res = await apiFetch(`/documents/${id}`);
    if (!res.ok) throw new Error('Kunde inte hämta dokument');
    return res.json();
  },

  async updateDocument(id: string, updates: Partial<ProjectDocument>): Promise<ProjectDocument> {
    if (isLocalMemoryMode()) {
      const d = memoryDriver.updateDocument(id, updates);
      notifyMemoryMutation();
      return d;
    }
    const res = await apiFetch(`/documents/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera dokument');
    return res.json();
  },

  async getAnnotations(documentId: string): Promise<DrawingAnnotation[]> {
    if (isLocalMemoryMode()) return memoryDriver.getAnnotations(documentId);
    const res = await apiFetch(`/documents/${documentId}/annotations`);
    if (!res.ok) throw new Error('Kunde inte hämta markeringar');
    return res.json();
  },

  async saveAnnotations(
    documentId: string,
    annotations: DrawingAnnotation[]
  ): Promise<DrawingAnnotation[]> {
    if (isLocalMemoryMode()) {
      const saved = memoryDriver.saveAnnotations(documentId, annotations);
      notifyMemoryMutation();
      return saved;
    }
    const res = await apiFetch(`/documents/${documentId}/annotations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(annotations),
    });
    if (!res.ok) throw new Error('Kunde inte spara markeringar');
    return res.json();
  },

  async addAnnotation(
    documentId: string,
    annotation: Partial<DrawingAnnotation>
  ): Promise<DrawingAnnotation> {
    if (isLocalMemoryMode()) {
      const added = memoryDriver.addAnnotation(documentId, annotation);
      notifyMemoryMutation();
      return added;
    }
    const res = await apiFetch(`/documents/${documentId}/annotations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(annotation),
    });
    if (!res.ok) throw new Error('Kunde inte lägga till markering');
    return res.json();
  },

  async deleteAnnotation(documentId: string, annotationId: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteAnnotation(documentId, annotationId);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/documents/${documentId}/annotations/${annotationId}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error('Kunde inte ta bort markering');
  },

  async createDocument(data: Partial<ProjectDocument>): Promise<ProjectDocument> {
    if (isLocalMemoryMode()) {
      const d = memoryDriver.createDocument(data, getMemoryActorName());
      notifyMemoryMutation();
      return d;
    }
    const res = await apiFetch(`/documents`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte registrera dokument');
    return res.json();
  },

  async deleteDocument(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteDocument(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/documents/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte ta bort dokument');
  },

  // Meetings
  async getMeetings(projectId?: string): Promise<ProjectMeeting[]> {
    if (isLocalMemoryMode()) return memoryDriver.getMeetings(projectId);
    const path = projectId ? `/meetings?projectId=${encodeURIComponent(projectId)}` : `/meetings`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta möten');
    return res.json();
  },

  async createMeeting(data: Partial<ProjectMeeting>): Promise<ProjectMeeting> {
    if (isLocalMemoryMode()) {
      const m = memoryDriver.createMeeting(data);
      notifyMemoryMutation();
      return m;
    }
    const res = await apiFetch(`/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa möte');
    return res.json();
  },

  async updateMeeting(id: string, updates: Partial<ProjectMeeting>): Promise<ProjectMeeting> {
    if (isLocalMemoryMode()) {
      const m = memoryDriver.updateMeeting(id, updates);
      notifyMemoryMutation();
      return m;
    }
    const res = await apiFetch(`/meetings/${id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera möte');
    return res.json();
  },

  async convertActionToTask(
    meetingId: string,
    actionItemId: string,
    assignedTo?: string,
    dueDate?: string
  ): Promise<ProjectTask> {
    if (isLocalMemoryMode()) {
      const t = memoryDriver.convertActionToTask(meetingId, actionItemId, assignedTo, dueDate);
      notifyMemoryMutation();
      return t;
    }
    const res = await apiFetch(`/meetings/${meetingId}/convert-action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ actionItemId, assignedTo, dueDate }),
    });
    if (!res.ok) throw new Error('Kunde inte konvertera åtgärd till uppgift');
    const result = await res.json();
    return result.task;
  },

  // Microsoft Graph Abstraction
  async getGraphStatus(): Promise<{
    connected: boolean;
    tenantName: string;
    simulated: boolean;
    authenticatedUser: string;
  }> {
    if (isLocalMemoryMode()) return memoryDriver.getGraphStatus();
    const res = await apiFetch(`/graph/status`);
    if (!res.ok) throw new Error('Kunde inte hämta Graph-status');
    return res.json();
  },

  async getGraphLogs(): Promise<M365LogEntry[]> {
    if (isLocalMemoryMode()) return memoryDriver.getGraphLogs();
    const res = await apiFetch(`/graph/logs`);
    if (!res.ok) throw new Error('Kunde inte hämta Graph-loggar');
    return res.json();
  },

  async syncMeetingToOutlook(meetingId: string): Promise<{ eventId: string; webLink: string }> {
    if (isLocalMemoryMode()) {
      const res = memoryDriver.syncMeetingToOutlook(meetingId);
      notifyMemoryMutation();
      return res;
    }
    const res = await apiFetch(`/graph/sync-meeting`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ meetingId }),
    });
    if (!res.ok) throw new Error('Kunde inte synkronisera med Outlook');
    return res.json();
  },

  async notifyTeams(
    projectId: string,
    title: string,
    body: string,
    urgent?: boolean
  ): Promise<{ messageId: string; timestamp: string }> {
    if (isLocalMemoryMode()) {
      return memoryDriver.notifyTeams(projectId, title, body);
    }
    const res = await apiFetch(`/graph/notify-teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId, title, body, urgent }),
    });
    if (!res.ok) throw new Error('Kunde inte skicka avisering till Teams');
    return res.json();
  },

  // Project Templates
  async getTemplates(): Promise<ProjectTemplate[]> {
    if (isLocalMemoryMode()) return memoryDriver.getTemplates();
    const res = await apiFetch(`/templates`);
    if (!res.ok) throw new Error('Kunde inte hämta projektmallar');
    return res.json();
  },

  async createTemplate(data: Partial<ProjectTemplate>): Promise<ProjectTemplate> {
    if (isLocalMemoryMode()) {
      const t = memoryDriver.createTemplate(data);
      notifyMemoryMutation();
      return t;
    }
    const res = await apiFetch(`/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa projektmall');
    return res.json();
  },

  async deleteTemplate(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteTemplate(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/templates/${id}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error('Kunde inte ta bort projektmall');
  },

  async saveProjectAsTemplate(
    projectId: string,
    data: { name: string; description: string; createdBy?: string }
  ): Promise<ProjectTemplate> {
    if (isLocalMemoryMode()) {
      const t = memoryDriver.saveProjectAsTemplate(projectId, data);
      notifyMemoryMutation();
      return t;
    }
    const res = await apiFetch(`/projects/${projectId}/save-as-template`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte spara projektet som mall');
    return res.json();
  },

  async applyTemplateToProject(
    projectId: string,
    templateId: string
  ): Promise<{ project: Project; createdTasks: ProjectTask[]; createdDocuments: ProjectDocument[] }> {
    if (isLocalMemoryMode()) {
      const res = memoryDriver.applyTemplateToProject(projectId, templateId);
      notifyMemoryMutation();
      return res;
    }
    const res = await apiFetch(`/projects/${projectId}/apply-template`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId }),
    });
    if (!res.ok) throw new Error('Kunde inte applicera projektmall');
    return res.json();
  },

  async duplicateProject(
    projectId: string,
    options: {
      name: string;
      propertyId?: string;
      copyChecklists?: boolean;
      copyMilestones?: boolean;
      copyTasks?: boolean;
      copyContacts?: boolean;
    }
  ): Promise<{ project: Project; createdTasks: ProjectTask[] }> {
    if (isLocalMemoryMode()) {
      const res = memoryDriver.duplicateProject(projectId, options, getMemoryActorName());
      notifyMemoryMutation();
      return res;
    }
    const res = await apiFetch(`/projects/${projectId}/duplicate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte duplicera projektet');
    }
    return res.json();
  },

  // --- Fastighetssystem WorkOrders (Ärenden) ---
  async getWorkOrders(propertyId?: string): Promise<WorkOrder[]> {
    if (isLocalMemoryMode()) {
      const list = memoryDriver.getWorkOrders(propertyId);
      const user = getMemoryCurrentUser();
      if (user?.role === 'care_staff') {
        return list.filter((w) => isOwnWorkOrder(user, w));
      }
      return list;
    }
    const path = propertyId ? `/workorders?propertyId=${encodeURIComponent(propertyId)}` : `/workorders`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta ärenden');
    return res.json();
  },

  async createWorkOrder(data: Partial<WorkOrder>): Promise<WorkOrder> {
    if (isLocalMemoryMode()) {
      const actor = getMemoryCurrentUser();
      const w = memoryDriver.createWorkOrder(
        {
          ...data,
          createdByUserId: data.createdByUserId || actor?.id,
        },
        getMemoryActorName()
      );
      notifyMemoryMutation();
      return w;
    }
    const res = await apiFetch(`/workorders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa ärende');
    return res.json();
  },

  async updateWorkOrder(
    id: string,
    updates: Partial<WorkOrder> & { expectedUpdatedAt?: string; forceOverwrite?: boolean },
    options?: { requireOnline?: boolean }
  ): Promise<WorkOrder> {
    if (isLocalMemoryMode()) {
      const w = memoryDriver.updateWorkOrder(id, updates, getMemoryActorName());
      mirrorRecordToIndexedDb('workorders', w);
      notifyMemoryMutation();
      return w;
    }
    const res = await apiFetch(`/workorders/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    }, options);
    if (res.status === 409) {
      const body = await res.json().catch(() => ({}));
      throw new ConflictError(
        body.error || 'Ärendet har ändrats av en annan användare sedan du öppnade det.',
        body.latest as WorkOrder
      );
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Kunde inte uppdatera ärende');
    }
    return res.json();
  },

  async addWorkOrderLog(
    id: string,
    by: string,
    text: string,
    options?: { visibility?: WorkOrderLogVisibility; setWaiting?: boolean }
  ): Promise<WorkOrder> {
    if (isLocalMemoryMode()) {
      const w = memoryDriver.addWorkOrderLog(id, by, text, options);
      notifyMemoryMutation();
      return w;
    }
    const res = await apiFetch(`/workorders/${id}/log`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        by,
        text,
        visibility: options?.visibility || 'internal',
        setWaiting: Boolean(options?.setWaiting),
      }),
    });
    if (!res.ok) throw new Error('Kunde inte lägga till loggpost');
    return res.json();
  },

  async sendWorkOrderSupplierOrder(
    id: string,
    order: Omit<WorkOrderSentOrder, 'id' | 'sentAt'>
  ): Promise<WorkOrder> {
    if (isLocalMemoryMode()) {
      const w = memoryDriver.sendWorkOrderSupplierOrder(
        id,
        order,
        getMemoryActorName(),
        getMemoryCurrentUser()?.role
      );
      notifyMemoryMutation();
      return w;
    }
    const res = await apiFetch(`/workorders/${id}/order`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(order),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Kunde inte registrera leverantörsbeställning');
    }
    return res.json();
  },

  async deleteWorkOrder(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteWorkOrder(id, getMemoryCurrentUser());
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/workorders/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte radera ärende');
  },

  async getPortalContext(propertyId?: string): Promise<{
    properties: Property[];
    occupancies: Occupancy[];
    property: Property | null;
    /** Passagesystem per lokal, härledda ur inventarierna. */
    passageSystems?: Record<string, string[]>;
  }> {
    if (isLocalMemoryMode()) {
      const properties = memoryDriver.getProperties();
      const occupancies = memoryDriver.getOccupancies();
      const property = propertyId ? properties.find((p) => p.id === propertyId) || null : null;
      const installations = memoryDriver.getInstallations();
      const passageSystems: Record<string, string[]> = {};
      for (const p of properties) passageSystems[p.id] = passageSystemsOf(installations, p.id);
      return { properties, occupancies, property, passageSystems };
    }
    const qs = propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : '';
    const res = await fetch(`${API_BASE}/portal/context${qs}`);
    if (!res.ok) throw new Error('Kunde inte ladda kundportalen');
    return res.json();
  },

  async findPortalDuplicates(params: {
    propertyId: string;
    floor?: string;
    faultCategory?: string;
    title?: string;
    description?: string;
  }): Promise<WorkOrder[]> {
    if (!params.propertyId) return [];
    if (isLocalMemoryMode()) {
      return memoryDriver.findPortalDuplicates(params);
    }
    const qs = new URLSearchParams();
    qs.set('propertyId', params.propertyId);
    if (params.floor) qs.set('floor', params.floor);
    if (params.faultCategory) qs.set('faultCategory', params.faultCategory);
    if (params.title) qs.set('title', params.title);
    if (params.description) qs.set('description', params.description);
    const res = await fetch(`${API_BASE}/portal/duplicates?${qs.toString()}`);
    if (!res.ok) return [];
    return res.json();
  },

  async appendPortalWorkOrder(
    targetId: string,
    payload: {
      comment?: string;
      reporterName?: string;
      reporterContact?: string;
      attachments?: Array<{ fileName: string; mimeType: string; fileSizeBytes: number; dataUrl: string }>;
    }
  ): Promise<WorkOrder> {
    if (isLocalMemoryMode()) {
      const updated = memoryDriver.appendPortalWorkOrder(targetId, payload);
      notifyMemoryMutation();
      return updated;
    }
    const res = await fetch(`${API_BASE}/portal/workorders/${encodeURIComponent(targetId)}/append`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error('Kunde inte komplettera ärendet');
    return res.json();
  },

  async submitPortalWorkOrder(data: {
    propertyId?: string;
    address?: string;
    verksamhet?: string;
    installationId?: string;
    title: string;
    description?: string;
    faultCategory?: string;
    room?: string;
    floor?: string;
    // Prioritet ingår medvetet inte: den sätts internt av personal.
    intakeMode?: WorkOrder['intakeMode'];
    triageAnswers?: Record<string, 'yes' | 'no'>;
    firstLineChecklist?: WorkOrder['firstLineChecklist'];
    orderSpec?: WorkOrder['orderSpec'];
    kstl?: string;
    occupancyId?: string;
    customKstlReason?: string;
    costResponsibility?: WorkOrder['costResponsibility'];
    costSek?: number;
    reporterName?: string;
    reporterContact?: string;
    attachments?: Array<{ fileName: string; mimeType: string; fileSizeBytes: number; dataUrl: string }>;
  }): Promise<WorkOrder> {
    if (isLocalMemoryMode()) {
      const reporter = (data.reporterName || '').trim() || 'Verksamhet (QR Kundportal)';
      const contact = (data.reporterContact || '').trim();
      const { attachments, address: _address, verksamhet, ...rest } = data as typeof data & Record<string, unknown>;
      // Lita aldrig på kundskickad prioritet/kostnad — prioritet sätts internt.
      const { priority: _ignoredPriority, costSek: _ignoredCost, costResponsibility: _ignoredCostResp, ...woFields } = rest;
      const w = memoryDriver.createWorkOrder(
        {
          ...woFields,
          propertyId: woFields.propertyId || '',
          ...(verksamhet ? { occupancyName: verksamhet } : {}),
          type: data.intakeMode === 'bestallning' ? 'Anpassning' : 'Felanmälan',
          priority: 2,
          internallyPrioritized: false,
          subscribers:
            contact || data.reporterName?.trim()
              ? [{ name: reporter, contact: contact || reporter }]
              : [],
          source: 'kundportal',
        },
        reporter
      );
      if (Array.isArray(attachments)) {
        for (const att of attachments) {
          if (!att?.dataUrl) continue;
          memoryDriver.createAttachment(
            {
              scope: 'workorder',
              parentId: w.id,
              title: att.fileName || 'Foto från QR-portal',
              fileName: att.fileName || 'foto.jpg',
              mimeType: att.mimeType || 'image/jpeg',
              fileSizeBytes: Number(att.fileSizeBytes) || 0,
              dataUrl: att.dataUrl,
            },
            reporter
          );
        }
      }
      notifyMemoryMutation();
      return w;
    }
    const res = await fetch(`${API_BASE}/portal/workorders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skicka felanmälan');
    return res.json();
  },

  // --- Fastighetssystem Installations, Boundaries, Keys, Occupancies ---
  async getPassageInventory(): Promise<PassageAlarmInventoryItem[]> {
    if (isLocalMemoryMode()) return memoryDriver.getPassageInventory();
    const res = await apiFetch('/passage-inventory');
    if (!res.ok) throw new Error('Kunde inte hämta passage- och larminventering');
    return res.json();
  },

  async savePassageInventory(items: PassageAlarmInventoryItem[]): Promise<PassageAlarmInventoryItem[]> {
    if (isLocalMemoryMode()) {
      if (dropsStoredRecords(memoryDriver.getPassageInventory(), items)) assertLocalPurgePermission();
      const saved = memoryDriver.setPassageInventory(items);
      notifyMemoryMutation();
      return saved;
    }
    const res = await apiFetch('/passage-inventory', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    if (!res.ok) throw new Error('Kunde inte spara passage- och larminventering');
    return res.json();
  },

  async getInstallations(propertyId?: string): Promise<Installation[]> {
    if (isLocalMemoryMode()) return memoryDriver.getInstallations(propertyId);
    const path = propertyId ? `/installations?propertyId=${encodeURIComponent(propertyId)}` : `/installations`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta passagesystem');
    return res.json();
  },

  async createInstallation(data: Omit<Installation, 'id'>): Promise<Installation> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createInstallation(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/installations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte registrera passagesystem');
    return res.json();
  },

  async updateInstallation(id: string, updates: Partial<Installation>): Promise<Installation> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateInstallation(id, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/installations/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera passagesystem');
    return res.json();
  },

  async replaceInstallation(
    id: string,
    newData: Omit<Installation, 'id'>
  ): Promise<{ previous: Installation; replacement: Installation }> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.replaceInstallation(id, newData);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/installations/${id}/replace`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newData),
    });
    if (!res.ok) throw new Error('Kunde inte byta passagesystem');
    return res.json();
  },

  async getEquipment(propertyId?: string): Promise<EquipmentItem[]> {
    if (isLocalMemoryMode()) return memoryDriver.getEquipment(propertyId);
    const path = propertyId ? `/equipment?propertyId=${encodeURIComponent(propertyId)}` : '/equipment';
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta utrustning');
    return res.json();
  },

  async createEquipment(data: Omit<EquipmentItem, 'id' | 'history'>): Promise<EquipmentItem> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createEquipment(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/equipment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte registrera utrustning');
    return res.json();
  },

  async updateEquipment(id: string, updates: Partial<EquipmentItem>): Promise<EquipmentItem> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateEquipment(id, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/equipment/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera utrustning');
    return res.json();
  },

  async getBoundaries(propertyId?: string): Promise<BoundaryRule[]> {
    if (isLocalMemoryMode()) return memoryDriver.getBoundaries(propertyId);
    const path = propertyId ? `/boundaries?propertyId=${encodeURIComponent(propertyId)}` : `/boundaries`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta gränsdragning');
    return res.json();
  },

  async importSefReference(file: File): Promise<{ count: number; alreadyImported: boolean }> {
    if (isLocalMemoryMode()) throw new Error('Starta Fastighetssystem via Start Dev för att importera till datamappen.');
    if (!file.size || file.size > 8 * 1024 * 1024) throw new Error('Välj en SEF-underlagsfil på högst 8 MB.');
    const res = await apiFetch('/boundaries/sef-reference', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: await file.text(),
    }, { requireOnline: true });
    const data = await res.json().catch(() => undefined);
    if (!res.ok) throw new Error(data?.error || 'SEF-underlaget kunde inte importeras.');
    return data;
  },

  async getPortalBoundaries(propertyId: string): Promise<BoundaryRule[]> {
    if (isLocalMemoryMode()) return memoryDriver.getBoundaries(propertyId);
    const res = await fetch(`${API_BASE}/portal/boundaries?propertyId=${encodeURIComponent(propertyId)}`);
    if (!res.ok) return [];
    return res.json();
  },

  async upsertBoundary(data: {
    propertyId: string;
    area: string;
    responsible: BoundaryRule['responsible'];
    note?: string;
  }): Promise<BoundaryRule> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.upsertBoundary(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/boundaries`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte spara gränsdragning');
    return res.json();
  },

  async getKeys(propertyId?: string): Promise<KeyRecord[]> {
    if (isLocalMemoryMode()) return memoryDriver.getKeys(propertyId);
    const path = propertyId ? `/keys?propertyId=${encodeURIComponent(propertyId)}` : `/keys`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta nyckelregister');
    return res.json();
  },

  async createKey(data: Omit<KeyRecord, 'id'>): Promise<KeyRecord> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createKey(data, getMemoryActorName());
      void putSingleRecord('keys', r as unknown as Record<string, unknown>).catch(() => {});
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte registrera nyckel/tagg');
    const created = (await res.json()) as KeyRecord;
    void putSingleRecord('keys', created as unknown as Record<string, unknown>).catch(() => {});
    return created;
  },

  async updateKey(id: string, updates: Partial<KeyRecord>): Promise<KeyRecord> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateKey(id, updates, getMemoryActorName());
      void putSingleRecord('keys', r as unknown as Record<string, unknown>).catch(() => {});
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/keys/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera nyckel/tagg');
    const updated = (await res.json()) as KeyRecord;
    void putSingleRecord('keys', updated as unknown as Record<string, unknown>).catch(() => {});
    return updated;
  },

  async getOccupancies(propertyId?: string): Promise<Occupancy[]> {
    if (isLocalMemoryMode()) return memoryDriver.getOccupancies(propertyId);
    const path = propertyId ? `/occupancies?propertyId=${encodeURIComponent(propertyId)}` : `/occupancies`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta verksamheter');
    return res.json();
  },

  async createOccupancy(data: Omit<Occupancy, 'id'>): Promise<Occupancy> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createOccupancy(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/occupancies`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Kunde inte lägga till verksamhet');
    return body;
  },

  async updateOccupancy(id: string, updates: Partial<Occupancy>): Promise<Occupancy> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateOccupancy(id, updates, getMemoryActorName());
      mirrorRecordToIndexedDb('occupancies', r);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/occupancies/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Kunde inte uppdatera verksamheten');
    mirrorRecordToIndexedDb('occupancies', body);
    return body;
  },

  async deleteOccupancy(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteOccupancy(id);
      void deleteSingleRecord('occupancies', id).catch(() => {});
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/occupancies/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Kunde inte ta bort verksamheten');
    }
    void deleteSingleRecord('occupancies', id).catch(() => {});
  },

  // --- Suppliers ---
  async getSuppliers(): Promise<Supplier[]> {
    if (isLocalMemoryMode()) return memoryDriver.getSuppliers();
    const res = await apiFetch(`/suppliers`);
    if (!res.ok) throw new Error('Kunde inte hämta leverantörer');
    return res.json();
  },

  async createSupplier(data: Omit<Supplier, 'id'>): Promise<Supplier> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createSupplier(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/suppliers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa leverantör');
    return res.json();
  },

  async updateSupplier(id: string, updates: Partial<Supplier>): Promise<Supplier> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateSupplier(id, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/suppliers/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera leverantör');
    return res.json();
  },

  // --- Property Owners (Fastighetsägare) ---
  async getPropertyOwners(): Promise<PropertyOwner[]> {
    if (isLocalMemoryMode()) return memoryDriver.getPropertyOwners();
    const res = await apiFetch(`/property-owners`);
    if (!res.ok) throw new Error('Kunde inte hämta fastighetsägare');
    return res.json();
  },

  async createPropertyOwner(data: Omit<PropertyOwner, 'id'>): Promise<PropertyOwner> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createPropertyOwner(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/property-owners`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa fastighetsägare');
    return res.json();
  },

  async updatePropertyOwner(id: string, updates: Partial<PropertyOwner>): Promise<PropertyOwner> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updatePropertyOwner(id, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/property-owners/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera fastighetsägare');
    return res.json();
  },

  async deletePropertyOwner(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deletePropertyOwner(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/property-owners/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte ta bort fastighetsägare');
  },

  // --- Economy / Purchases / Budget ---
  async getPurchases(year?: number): Promise<PurchaseItem[]> {
    if (isLocalMemoryMode()) return memoryDriver.getPurchases(year);
    const path = year ? `/purchases?year=${year}` : `/purchases`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta beställningslista');
    return res.json();
  },

  async createPurchase(data: Partial<PurchaseItem>): Promise<PurchaseItem> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createPurchase(data);
      mirrorRecordToIndexedDb('purchases', r);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/purchases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte lägga till beställningsrad');
    const created = (await res.json()) as PurchaseItem;
    mirrorRecordToIndexedDb('purchases', created);
    return created;
  },

  async updatePurchase(id: string, updates: Partial<PurchaseItem>): Promise<PurchaseItem> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updatePurchase(id, updates, getMemoryActorName());
      mirrorRecordToIndexedDb('purchases', r);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/purchases/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera beställningsrad');
    const updated = (await res.json()) as PurchaseItem;
    mirrorRecordToIndexedDb('purchases', updated);
    return updated;
  },

  async deletePurchase(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deletePurchase(id);
      void deleteSingleRecord('purchases', id).catch(() => {});
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/purchases/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte radera beställningsrad');
    void deleteSingleRecord('purchases', id).catch(() => {});
  },

  async getBudget(year: number): Promise<AnnualBudget> {
    if (isLocalMemoryMode()) return memoryDriver.getBudget(year);
    const res = await apiFetch(`/budget/${year}`);
    if (!res.ok) throw new Error('Kunde inte hämta årsbudget');
    return res.json();
  },

  async updateBudget(year: number, updates: Partial<AnnualBudget>): Promise<AnnualBudget> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateBudget(year, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/budget/${year}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte spara årsbudget');
    return res.json();
  },

  // --- Årshjul (Planned Actions) ---
  async getPlannedActions(year?: number): Promise<PlannedAction[]> {
    if (isLocalMemoryMode()) return memoryDriver.getPlannedActions(year);
    const path = year ? `/planned?year=${year}` : `/planned`;
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta årshjul');
    return res.json();
  },

  async createPlannedAction(data: Omit<PlannedAction, 'id'>): Promise<PlannedAction> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createPlannedAction(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/planned`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa planerad åtgärd');
    return res.json();
  },

  async updatePlannedAction(id: string, updates: Partial<PlannedAction>): Promise<PlannedAction> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updatePlannedAction(id, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/planned/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera åtgärd');
    return res.json();
  },

  async deletePlannedAction(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deletePlannedAction(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/planned/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte radera åtgärd');
  },

  async createWorkOrderFromPlannedAction(
    id: string
  ): Promise<{ action: PlannedAction; workOrder: WorkOrder }> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createWorkOrderFromPlannedAction(id);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/planned/${id}/create-wo`, { method: 'POST' });
    if (!res.ok) {
      const problem = await res.json().catch(() => null);
      throw new Error(typeof problem?.error === 'string' ? problem.error : 'Kunde inte skapa ärende från årshjulet.');
    }
    return res.json();
  },

  // --- Fastigheten är kärnan ---
  async getPropertyLinkCounts(id: string): Promise<PropertyLinkCounts> {
    if (isLocalMemoryMode()) return memoryDriver.getPropertyLinkCounts(id);
    const res = await apiFetch(`/properties/${id}/links`);
    if (!res.ok) throw new Error('Kunde inte hämta vad som hör till fastigheten');
    return res.json();
  },

  async removeProperty(
    id: string,
    mode: PropertyRemovalMode,
    targetId?: string
  ): Promise<{ counts: PropertyLinkCounts; moved: number; deleted: number }> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      const r = memoryDriver.removeProperty(id, mode, targetId, getMemoryActorName());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/properties/${id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode, targetId }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || 'Kunde inte ta bort fastigheten');
    return body;
  },

  // --- Register: kontroller/underhåll, avtal & garantier, avskrivningsklasser ---
  async getRegister<K extends RegisterKind>(kind: K): Promise<RegisterCollections[K]> {
    if (isLocalMemoryMode()) return memoryDriver.getRegister(kind);
    const res = await apiFetch(`/registers/${kind}`);
    if (!res.ok) throw new Error('Kunde inte hämta registret');
    return res.json();
  },

  async createRegisterItem<K extends RegisterKind>(
    kind: K,
    data: Omit<RegisterCollections[K][number], 'id' | 'createdAt'> & { createdAt?: string }
  ): Promise<RegisterCollections[K][number]> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createRegisterItem(kind, data as Record<string, unknown>, getMemoryActorName());
      if (kind === 'contracts') {
        void putSingleRecord('contracts', r as unknown as Record<string, unknown>).catch(() => {});
      }
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/registers/${kind}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const problem = await res.json().catch(() => null);
      throw new Error(typeof problem?.error === 'string' ? problem.error : 'Kunde inte spara posten');
    }
    const created = (await res.json()) as RegisterCollections[K][number];
    if (kind === 'contracts') {
      void putSingleRecord('contracts', created as unknown as Record<string, unknown>).catch(() => {});
    }
    return created;
  },

  async updateRegisterItem<K extends RegisterKind>(
    kind: K,
    id: string,
    updates: Partial<RegisterCollections[K][number]> & { expectedUpdatedAt?: string }
  ): Promise<RegisterCollections[K][number]> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateRegisterItem(kind, id, updates as Record<string, unknown>);
      if (kind === 'contracts') {
        void putSingleRecord('contracts', r as unknown as Record<string, unknown>).catch(() => {});
      }
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/registers/${kind}/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) {
      const problem = await res.json().catch(() => null);
      throw new Error(typeof problem?.error === 'string' ? problem.error : 'Kunde inte uppdatera posten');
    }
    const updated = (await res.json()) as RegisterCollections[K][number];
    if (kind === 'contracts') {
      void putSingleRecord('contracts', updated as unknown as Record<string, unknown>).catch(() => {});
    }
    return updated;
  },

  async deleteRegisterItem(kind: RegisterKind, id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteRegisterItem(kind, id);
      if (kind === 'contracts') {
        void deleteSingleRecord('contracts', id).catch(() => {});
      }
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/registers/${kind}/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte ta bort posten');
    if (kind === 'contracts') {
      void deleteSingleRecord('contracts', id).catch(() => {});
    }
  },

  async getDepreciationMethod(): Promise<DepreciationMethod> {
    if (isLocalMemoryMode()) return memoryDriver.getDepreciationMethod();
    const res = await apiFetch('/depreciation-method');
    if (!res.ok) return 'linear';
    return ((await res.json()) as { method: DepreciationMethod }).method || 'linear';
  },

  async setDepreciationMethod(method: DepreciationMethod): Promise<DepreciationMethod> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.setDepreciationMethod(method);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/depreciation-method', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method }),
    });
    if (!res.ok) throw new Error('Kunde inte spara avskrivningsmetod');
    return ((await res.json()) as { method: DepreciationMethod }).method;
  },

  // --- Module Config ---
  async getModuleConfig(): Promise<ModuleConfig> {
    if (isLocalMemoryMode()) return memoryDriver.getModuleConfig();
    const res = await apiFetch(`/settings/modules`);
    if (!res.ok) throw new Error('Kunde inte hämta modulinställningar');
    return res.json();
  },

  async updateModuleConfig(updates: Partial<ModuleConfig>): Promise<ModuleConfig> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateModuleConfig(updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/settings/modules`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte spara modulinställningar');
    return res.json();
  },

  // --- Backup, Restore & Excel Premises Import ---
  async updateAdminTableCell(table: string, id: string, field: string, expected: string | null, value: string): Promise<string> {
    if (sessionMode !== 'express') throw new Error('Administratörsinloggning i lokal server krävs.');
    const res = await apiFetch('/admin/table-cell', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ table, id, field, expected, value }),
    }, { requireOnline: true });
    const data = await res.json().catch(() => null);
    if (!res.ok || typeof data?.value !== 'string') throw new Error(data?.error || 'Servern bekräftade inte ändringen.');
    return data.value;
  },
  async getBackup(): Promise<BackupBundle> {
    if (isLocalMemoryMode()) return memoryDriver.exportVaultBundle();
    const res = await apiFetch(`/backup`);
    if (!res.ok) throw new Error('Kunde inte skapa säkerhetskopia');
    return res.json();
  },

  async getPlainBackup(): Promise<BackupBundle> {
    if (isLocalMemoryMode()) return memoryDriver.exportPlainBundle();
    const res = await apiFetch(`/backup?plain=1`);
    if (!res.ok) throw new Error('Kunde inte hämta o-krypterad säkerhetskopia');
    const raw = (await res.json()) as BackupBundle;
    return scrubPlainBundle(raw);
  },

  async restoreBackup(
    bundle: BackupBundle,
    modules: string[],
    keepAuth = true
  ): Promise<{ restoredModules: string[]; counts: Record<string, number> }> {
    if (isLocalMemoryMode()) assertLocalPurgePermission();
    if (sessionMode === 'vault') {
      await omniVault.recordEncryptedBackup(
        memoryDriver.exportVaultBundle(),
        'Före återställning'
      );
      const result = memoryDriver.restoreBackup(bundle, modules, keepAuth);
      await omniVault.writeNow();
      return result;
    }
    if (sessionMode === 'demo') {
      return memoryDriver.restoreBackup(bundle, modules, keepAuth);
    }
    if (sessionMode === 'standalone') {
      const result = memoryDriver.restoreBackup(bundle, modules, keepAuth);
      await localFileDb.saveLocalCache(memoryDriver.exportVaultBundle());
      localFileDb.scheduleAutoSave();
      return result;
    }
    const res = await apiFetch(`/restore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bundle, modules, keepAuth }),
    });
    if (!res.ok) throw new Error('Kunde inte återställa säkerhetskopia');
    return res.json();
  },

  async getImportFiles(): Promise<SavedImportFile[]> {
    if (isLocalMemoryMode()) return [...memoryImportFiles];
    const res = await apiFetch('/imports/files');
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte hämta importfiler');
    }
    return res.json();
  },

  async saveImportFile(
    payload: Omit<SavedImportFile, 'id' | 'createdAt' | 'createdBy'>
  ): Promise<SavedImportFile> {
    if (isLocalMemoryMode()) {
      const item: SavedImportFile = {
        ...payload,
        id: `impfile-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        createdAt: new Date().toISOString(),
        createdBy: getMemoryActorName(),
        lastImportedAt: null,
        lastImportType: null,
      };
      memoryImportFiles = [item, ...memoryImportFiles];
      return item;
    }
    const res = await apiFetch('/imports/files', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte spara importfil');
    }
    return res.json();
  },

  async deleteImportFile(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryImportFiles = memoryImportFiles.filter((f) => f.id !== id);
      return;
    }
    const res = await apiFetch(`/imports/files/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte ta bort importfil');
    }
  },

  async deleteImportFiles(ids: string[]): Promise<{ deleted: number }> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      const set = new Set(ids);
      const before = memoryImportFiles.length;
      memoryImportFiles = memoryImportFiles.filter((f) => !set.has(f.id));
      return { deleted: before - memoryImportFiles.length };
    }
    const res = await apiFetch('/imports/files/bulk-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte ta bort markerade importfiler');
    }
    return res.json();
  },

  async markImportFileImported(id: string, importType: string): Promise<SavedImportFile | null> {
    if (isLocalMemoryMode()) {
      const idx = memoryImportFiles.findIndex((f) => f.id === id);
      if (idx === -1) return null;
      memoryImportFiles[idx] = {
        ...memoryImportFiles[idx],
        lastImportedAt: new Date().toISOString(),
        lastImportType: importType,
      };
      return memoryImportFiles[idx];
    }
    const res = await apiFetch(`/imports/files/${encodeURIComponent(id)}/mark-imported`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ importType }),
    });
    if (!res.ok) return null;
    return res.json();
  },

  async importPremises(
    rows: Array<Record<string, string>>,
    dryRun: boolean,
    updateExisting = true
  ): Promise<{
    rows: number;
    createdPremises: number;
    updatedPremises: number;
    createdOccupancies?: number;
    updatedOccupancies?: number;
    skipped: Array<{ row: number; reason: string }>;
    conflicts: Array<{ row: number; objectNo: string; address: string; existing: string }>;
    actions: Array<{ row: number; text: string }>;
  }> {
    if (isLocalMemoryMode()) {
      if (!dryRun && sessionMode === 'vault') {
        await omniVault.recordEncryptedBackup(
          memoryDriver.exportVaultBundle(),
          'Före lokalimport (Excel/CSV)'
        );
      }
      const r = memoryDriver.importPremises(rows, dryRun, updateExisting);
      if (!dryRun) notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/import/premises`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows, dryRun, updateExisting }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte importera lokaler');
    }
    return res.json();
  },

  async importRelationalJson(
    rows: Array<Record<string, unknown>>,
    dryRun: boolean
  ): Promise<RelationalImportReport> {
    if (isLocalMemoryMode()) {
      if (!dryRun && sessionMode === 'vault') {
        await omniVault.recordEncryptedBackup(
          memoryDriver.exportVaultBundle(),
          'Före JSON-import'
        );
      }
      const r = memoryDriver.importRelationalJson(rows, dryRun);
      if (!dryRun) notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/import/relational`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rows, dryRun }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte importera relations-JSON');
    }
    return res.json();
  },

  async importMasterExcel(
    headers: string[],
    rows: string[][],
    dryRun: boolean
  ): Promise<MasterExcelImportReport> {
    if (isLocalMemoryMode()) {
      if (!dryRun && sessionMode === 'vault') {
        await omniVault.recordEncryptedBackup(
          memoryDriver.exportVaultBundle(),
          'Före Master-Excel-import'
        );
      }
      const r = memoryDriver.importMasterExcel(headers, rows, dryRun);
      if (!dryRun) notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/import/master-excel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ headers, rows, dryRun }),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte importera Master-Excelfilen');
    }
    return res.json();
  },

  // --- Property Docs (Lokaldokument) ---
  async getPropertyDocs(propertyId?: string): Promise<PropertyDoc[]> {
    if (isLocalMemoryMode()) return memoryDriver.getPropertyDocs(propertyId);
    const path = propertyId ? `/properties/${propertyId}/docs` : '/propdocs';
    const res = await apiFetch(path);
    if (!res.ok) throw new Error('Kunde inte hämta lokaldokument');
    return res.json();
  },

  async createPropertyDoc(propertyId: string, data: Partial<PropertyDoc>, reviewedBoundaries?: ReviewedBoundary[]): Promise<PropertyDoc> {
    if (isLocalMemoryMode()) {
      const reviewed = checkedScannedBoundaries(reviewedBoundaries,propertyId,memoryDriver.getBoundaries(propertyId));
      if (reviewed.length && ((data.kind !== 'Hyresavtal' && data.kind !== 'Gränsdragningslista') || !data.fileId)) throw new Error('Välj ett skannat avtal eller en gränsdragningslista för ansvarspunkterna.');
      const r = memoryDriver.createPropertyDoc(propertyId, data);
      for (const row of reviewed) {
        memoryDriver.upsertBoundary({propertyId,area:row.area,responsible:row.responsible,...sourceForScannedBoundary(r,row.page)});
      }
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/properties/${encodeURIComponent(propertyId)}/docs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...data, reviewedBoundaries }),
    }, reviewedBoundaries ? {requireOnline:true} : undefined);
    if (!res.ok) {
      const result = await res.json().catch(() => ({}));
      throw new Error(result.error || 'Kunde inte spara lokaldokument');
    }
    return res.json();
  },

  async updatePropertyDoc(id: string, updates: Partial<PropertyDoc>): Promise<PropertyDoc> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updatePropertyDoc(id, updates, getMemoryActorName());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/propdocs/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera lokaldokument');
    return res.json();
  },

  async archivePropertyDoc(id: string): Promise<PropertyDoc> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.archivePropertyDoc(id, getMemoryActorName());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/propdocs/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte arkivera lokaldokument');
    return res.json();
  },

  async purgeArchivedPropertyDocuments(propertyId: string, ids: string[]): Promise<string[]> {
    if (isLocalMemoryMode()) throw new Error('Rensning kräver en ansluten serverdatabas.');
    const res = await apiFetch('/admin/archived-property-documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ propertyId, ids, confirmation: 'RENSA' }),
    }, { requireOnline: true });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.removedIds)) throw new Error(data.error || 'Kunde inte rensa dokumenten.');
    return data.removedIds;
  },

  // --- Users & RBAC ---
  async getSwitchableUsers(): Promise<AppUser[]> {
    if (isLocalMemoryMode()) return memoryDriver.getUsers();
    const res = await apiFetch('/auth/users');
    if (!res.ok) throw new Error('Kunde inte hämta användare');
    return res.json();
  },

  async getUsers(): Promise<AppUser[]> {
    if (sessionMode === 'standalone') {
      const stored = memoryDriver.getUsers();
      if (currentUserId === STANDALONE_OPEN_USER_ID && !stored.some((u) => u.id === STANDALONE_OPEN_USER_ID)) {
        return [createStandaloneOpenUser(), ...stored];
      }
      return stored;
    }
    if (isLocalMemoryMode()) return memoryDriver.getUsers();
    const res = await apiFetch('/users');
    if (!res.ok) throw new Error('Behörighet saknas för användarlista');
    return res.json();
  },

  async createUser(data: Partial<AppUser> & { password?: string }): Promise<AppUser> {
    if (sessionMode === 'vault') {
      const username = deriveUsername(data);
      const pw = data.password;
      let pwData: Partial<AppUser> = { username };
      if (pw && pw.length >= 8) {
        const { salt, hash } = await hashPasswordPbkdf2(pw);
        await omniVault.setCredential(username, pw);
        pwData = {
          username,
          passwordSalt: salt,
          passwordHash: hash,
          hasCredential: true,
          mustChangePassword: data.mustChangePassword !== false,
        };
      }
      const created = memoryDriver.createUser({ ...data, ...pwData });
      notifyMemoryMutation();
      return created;
    }
    if (sessionMode === 'standalone') {
      const username = deriveUsername(data);
      const pw = data.password;
      let pwData: Partial<AppUser> = { username };
      if (pw && pw.length >= 8) {
        const { salt, hash } = await hashStandalonePassword(pw);
        pwData = {
          username,
          passwordSalt: salt,
          passwordHash: hash,
          hasCredential: true,
          mustChangePassword: data.mustChangePassword !== false,
        };
      }
      const created = memoryDriver.createUser({ ...data, ...pwData });
      notifyMemoryMutation(true);
      return created;
    }
    if (sessionMode === 'demo') {
      return memoryDriver.createUser(data);
    }
    const res = await apiFetch('/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte skapa användare');
    return res.json();
  },

  async updateUser(id: string, updates: Partial<AppUser>): Promise<AppUser> {
    if (sessionMode === 'vault') {
      const prev = memoryDriver.getUsers().find((u) => u.id === id);
      const updated = memoryDriver.updateUser(id, updates);
      const prevUn = prev ? deriveUsername(prev) : '';
      const nextUn = deriveUsername(updated);
      if (prevUn && prevUn !== nextUn) {
        await omniVault.renameCredential(prevUn, nextUn);
      } else if (updates.active === false && prevUn) {
        await omniVault.removeCredential(prevUn);
      }
      notifyMemoryMutation();
      return updated;
    }
    if (sessionMode === 'demo') {
      return memoryDriver.updateUser(id, updates);
    }
    const res = await apiFetch(`/users/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera användare');
    return res.json();
  },

  // --- Todos (Att göra-lista) ---
  async setLinkedReminder(source: ReminderTodoSource, reminderAt: string | null): Promise<TodoItem | null> {
    if (isLocalMemoryMode()) {
      const user=getMemoryCurrentUser();
      if (!user || !canAccess(user,'dashboard','read')) throw new Error('Behörighet saknas till Mina uppgifter.');
      const plan=planReminderTodoSync({source:{...source,notes:undefined,remindAt:reminderAt||''},
        ownerUserId:user.id,existingTodos:memoryDriver.getTodos()});
      const result=plan.action==='create' && plan.payload?.text
        ? memoryDriver.createTodo({...plan.payload,text:plan.payload.text,ownerUserId:user.id})
        : plan.existingTodoId && plan.payload ? memoryDriver.updateTodo(plan.existingTodoId,plan.payload) : null;
      if(result) notifyMemoryMutation();
      return result;
    }
    const response=await apiFetch('/todos/linked-reminder',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({sourceKey:buildReminderSourceKey(source.sourceType,source.sourceId),reminderAt}),
    },{requireOnline:true});
    const result=await response.json().catch(()=>null);
    if(!response.ok)throw new Error(result?.error||'Påminnelsen kunde inte sparas.');
    return result;
  },

  async getTodos(): Promise<TodoItem[]> {
    if (isLocalMemoryMode()) {
      const allTodos = memoryDriver.getTodos();
      const user = getMemoryCurrentUser();
      if (!user) return allTodos;
      return allTodos.filter((t) => {
        if (t.ownerUserId) return t.ownerUserId === user.id;
        if (!canAccess(user, 'users', 'read')) {
          return t.category !== 'github' && t.category !== 'behörighet';
        }
        return true;
      });
    }
    const res = await apiFetch('/todos');
    if (!res.ok) throw new Error('Kunde inte hämta att göra-lista');
    return res.json();
  },

  async createTodo(
    data: Partial<TodoItem> & {
      text: string;
      category?: TodoItem['category'];
      ownerUserId?: string;
    },
    options?: { requireOnline?: boolean }
  ): Promise<TodoItem> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createTodo(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/todos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }, options);
    if (!res.ok) throw new Error('Kunde inte lägga till uppgift');
    const json = await res.json();
    return json;
  },

  async updateTodo(id: string, updates: Partial<TodoItem>): Promise<TodoItem> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateTodo(id, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/todos/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera uppgift');
    const json = await res.json();
    return json;
  },

  async deleteTodo(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteTodo(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/todos/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte ta bort uppgift');
  },

  // --- Maps Config & Geocode (OpenLayers / OSM Nominatim) ---
  async getMapsConfig(): Promise<{ apiKey: string }> {
    return { apiKey: '' };
  },

  async geocodeAddress(address: string): Promise<{ lat: number; lng: number }> {
    const clean = String(address || '').trim();
    if (!clean) throw new Error('Adress saknas');
    if (isLocalMemoryMode()) throw new Error('Extern adressökning är avstängd.');
    const res = await apiFetch('/maps/geocode', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: clean }),
    });
    if (!res.ok) throw new Error('Kunde inte geokoda adress');
    return res.json();
  },

  // --- Nyheter ---
  async getNews(all = false): Promise<NewsItem[]> {
    if (isLocalMemoryMode()) return memoryDriver.getNews(getMemoryCurrentUser()?.role, all);
    const res = await apiFetch(`/news${all ? '?all=1' : ''}`);
    if (!res.ok) throw new Error('Kunde inte hämta nyheter');
    return res.json();
  },

  async createNews(data: Partial<NewsItem>): Promise<NewsItem> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createNews(data, getMemoryCurrentUser());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/news', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte publicera nyhet');
    }
    return res.json();
  },

  async updateNews(id: string, updates: Partial<NewsItem>): Promise<NewsItem> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateNews(id, updates, getMemoryCurrentUser());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/news/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte uppdatera nyhet');
    }
    return res.json();
  },

  async deleteNews(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteNews(id, getMemoryCurrentUser());
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/news/${id}`, { method: 'DELETE' });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte ta bort nyhet');
    }
  },

  // --- Frånvaro & Omfördelning ---
  async getAbsences(): Promise<AbsenceRecord[]> {
    if (isLocalMemoryMode()) return memoryDriver.getAbsences();
    const res = await apiFetch('/absences');
    if (!res.ok) throw new Error('Kunde inte hämta frånvaro');
    return res.json();
  },

  async createAbsence(
    data: Partial<AbsenceRecord>
  ): Promise<AbsenceRecord & { alert?: { text: string; urgent: number; canWait: number } }> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createAbsence(data, getMemoryCurrentUser());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/absences', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte registrera frånvaro');
    }
    return res.json();
  },

  async updateAbsence(
    id: string,
    updates: Partial<AbsenceRecord> & { backToday?: boolean }
  ): Promise<AbsenceRecord> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateAbsence(id, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/absences/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera frånvaro');
    return res.json();
  },

  async deleteAbsence(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteAbsence(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/absences/${id}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte ta bort frånvaro');
  },

  async reassignAbsence(
    absenceId: string,
    moves: Array<{ id: string; to: string }>
  ): Promise<{ moved: number; absence?: AbsenceRecord }> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.reassignAbsence(absenceId, moves, getMemoryActorName());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/absences/${absenceId}/reassign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ moves }),
    });
    if (!res.ok) throw new Error('Kunde inte omfördela ärenden');
    return res.json();
  },

  // --- Notiser ---
  async getNotifications(userName?: string): Promise<AppNotification[]> {
    if (isLocalMemoryMode()) {
      const user = getMemoryCurrentUser();
      const scopedUser = user && user.role !== 'admin' ? user.name : userName || user?.name;
      return memoryDriver.getNotifications(scopedUser);
    }
    const q = userName ? `?user=${encodeURIComponent(userName)}` : '';
    const res = await apiFetch(`/notifications${q}`);
    if (!res.ok) throw new Error('Kunde inte hämta notiser');
    return res.json();
  },

  async markNotificationRead(id: string): Promise<AppNotification> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.markNotificationRead(id);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/notifications/${id}/read`, { method: 'POST' });
    if (!res.ok) throw new Error('Kunde inte markera notis som läst');
    return res.json();
  },

  async markAllNotificationsRead(userName?: string): Promise<void> {
    if (isLocalMemoryMode()) {
      memoryDriver.markAllNotificationsRead(userName);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch('/notifications/read-all', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ user: userName }),
    });
    if (!res.ok) throw new Error('Kunde inte markera notiser');
  },

  async checkExpiryNotifications(): Promise<{ created: number }> {
    if (isLocalMemoryMode()) {
      const created = memoryDriver.checkExpiryNotifications();
      if (created > 0) notifyMemoryMutation();
      return { created };
    }
    const res = await apiFetch('/notifications/check-expiry', { method: 'POST' });
    if (!res.ok) return { created: 0 };
    return res.json();
  },

  // --- Ärendeverktyg ---
  async batchWorkOrders(params: {
    action: 'status' | 'assign' | 'close' | 'merge' | 'archive' | 'unarchive';
    ids: string[];
    value?: string;
    targetId?: string;
  }): Promise<{ updated: number; mergedTarget?: WorkOrder }> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.batchWorkOrders(params, getMemoryActorName());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/workorders/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!res.ok) throw new Error('Massåtgärd misslyckades');
    return res.json();
  },

  async cloneWorkOrder(id: string): Promise<WorkOrder> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.cloneWorkOrder(id, getMemoryActorName());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/workorders/${id}/clone`, { method: 'POST' });
    if (!res.ok) throw new Error('Kunde inte klona ärende');
    return res.json();
  },

  async unlockWorkOrder(id: string, reason: string): Promise<WorkOrder> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.unlockWorkOrder(id, reason, getMemoryActorName());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/workorders/${id}/unlock`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    if (!res.ok) throw new Error('Kunde inte låsa upp ärende');
    return res.json();
  },

  // --- Leverantör & Nyckelkvittens-länkar ---
  async getSupplierPortal(token: string): Promise<{
    token: string;
    caseNo: string;
    title: string;
    description: string;
    room: string;
    floor: string;
    propertyName: string;
    propertyAddress: string;
    contactPerson: string;
    contactPhone: string;
    supplierName: string;
    status: string;
    action: string | null;
    supplierNote: string;
    supplierReportedAt: string | null;
  }> {
    const res = await fetch(`${API_BASE}/supplier/${encodeURIComponent(token)}`);
    if (!res.ok) throw new Error('Ogiltig leverantörslänk');
    return res.json();
  },

  async submitSupplierPortal(token: string, action: 'Påbörjat' | 'Klart', note?: string) {
    const res = await fetch(`${API_BASE}/supplier/${encodeURIComponent(token)}/report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, note }),
    });
    if (!res.ok) throw new Error('Kunde inte skicka återrapportering');
    return res.json();
  },

  async getCustomerTrackPortal(token: string): Promise<CustomerTrackPortalData> {
    if (isLocalMemoryMode()) {
      return memoryDriver.getCustomerTrackPortal(token);
    }
    const res = await fetch(`${API_BASE}/track/${encodeURIComponent(token)}`);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Spårningslänken är ogiltig eller ärendet hittades inte.');
    }
    return res.json();
  },

  async submitCustomerTrackReply(
    token: string,
    payload: { authorName?: string; message: string }
  ): Promise<CustomerTrackPortalData> {
    if (isLocalMemoryMode()) {
      const updated = memoryDriver.submitCustomerTrackReply(token, payload);
      notifyMemoryMutation();
      return updated;
    }
    const res = await fetch(`${API_BASE}/track/${encodeURIComponent(token)}/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      throw new Error(body.error || 'Kunde inte skicka svar');
    }
    return res.json();
  },

  async issueKeyReceipt(
    keyId: string,
    method: 'link' | 'screen' | 'mail' = 'link',
    signedName?: string,
    signatureDataUrl?: string,
    photoReceipt?: {
      type?: 'link' | 'embedded';
      url?: string;
      blobId?: string;
      name?: string;
    }
  ): Promise<KeyRecord> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.issueKeyReceipt(
        keyId,
        method,
        signedName,
        signatureDataUrl,
        photoReceipt,
        getMemoryActorName()
      );
      void putSingleRecord('keys', r as unknown as Record<string, unknown>).catch(() => {});
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/keys/${keyId}/receipt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ method, signedName, signatureDataUrl, photoReceipt }),
    });
    if (!res.ok) throw new Error('Kunde inte skapa kvittenslänk');
    const updated = (await res.json()) as KeyRecord;
    void putSingleRecord('keys', updated as unknown as Record<string, unknown>).catch(() => {});
    return updated;
  },

  async getReceiptByToken(token: string): Promise<{
    keyId: string;
    token: string;
    kind: string;
    keyNumber: string;
    accessGroup: string;
    holderName: string;
    propertyName: string;
    propertyAddress: string;
    issuedDate: string;
    issuedAt?: string;
    returnDueAt?: string;
    method?: string;
    signedAt: string | null;
    signedName: string;
    signatureDataUrl?: string;
    photoReceiptType?: 'link' | 'embedded';
    photoReceiptUrl?: string;
    photoReceiptBlobId?: string;
    photoReceiptName?: string;
  }> {
    if (isLocalMemoryMode()) {
      return memoryDriver.getReceiptByToken(token);
    }
    const res = await fetch(`${API_BASE}/receipt/${encodeURIComponent(token)}`);
    if (!res.ok) throw new Error('Ogiltig kvittenslänk');
    return res.json();
  },

  async signReceiptByToken(
    token: string,
    signedName: string,
    signatureDataUrl?: string,
    photoReceipt?: {
      type?: 'link' | 'embedded';
      url?: string;
      blobId?: string;
      name?: string;
    }
  ) {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.signReceiptByToken(token, signedName, signatureDataUrl, photoReceipt);
      notifyMemoryMutation();
      return r;
    }
    const res = await fetch(`${API_BASE}/receipt/${encodeURIComponent(token)}/sign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signedName, signatureDataUrl, photoReceipt }),
    });
    if (!res.ok) throw new Error('Kunde inte signera kvittens');
    return res.json();
  },

  // --- Mappar & Versionshanterade Bilagor ---
  async getAttachments(
    scope?: WorkspaceAttachmentScope,
    parentId?: string
  ): Promise<WorkspaceAttachment[]> {
    if (isLocalMemoryMode()) {
      const items = memoryDriver.getAttachments(scope, parentId);
      const user = getMemoryCurrentUser();
      if (user?.role === 'care_staff') {
        const wos = memoryDriver.getWorkOrders();
        const ownIds = new Set(wos.filter((w) => isOwnWorkOrder(user, w)).map((w) => w.id));
        return items.filter((a) => a.scope !== 'workorder' || ownIds.has(a.parentId));
      }
      return items;
    }
    const qs = new URLSearchParams();
    if (scope) qs.set('scope', scope);
    if (parentId) qs.set('parentId', parentId);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await apiFetch(`/attachments${suffix}`);
    if (!res.ok) throw new Error('Kunde inte hämta filer och mappar');
    return res.json();
  },

  async createAttachment(
    data: Partial<WorkspaceAttachment>
  ): Promise<WorkspaceAttachment> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.createAttachment(data, data.uploadedBy || getMemoryActorName());
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/attachments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte spara fil eller mapp');
    }
    return res.json();
  },

  async updateAttachment(
    id: string,
    updates: Partial<WorkspaceAttachment>
  ): Promise<WorkspaceAttachment> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateAttachment(id, updates);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/attachments/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates),
    });
    if (!res.ok) throw new Error('Kunde inte uppdatera fil eller mapp');
    return res.json();
  },

  async addAttachmentVersion(
    id: string,
    payload: {
      fileName?: string;
      mimeType?: string;
      fileSizeBytes?: number;
      type?: 'link' | 'embedded';
      url?: string;
      blobId?: string;
      dataUrl?: string;
      notes?: string;
      uploadedBy?: string;
    }
  ): Promise<WorkspaceAttachment> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.addAttachmentVersion(id, payload, payload.uploadedBy);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/attachments/${encodeURIComponent(id)}/version`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Kunde inte ladda upp ny version');
    }
    return res.json();
  },

  async deleteAttachment(id: string): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteAttachment(id);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/attachments/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error('Kunde inte radera fil eller mapp');
  },

  // --- Lokalhistorik & Utfall Excel & Profil ---
  async getPropertyLogs(propertyId?: string): Promise<PropertyLogEntry[]> {
    if (isLocalMemoryMode()) return memoryDriver.getPropertyLogs(propertyId);
    const q = propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : '';
    const res = await apiFetch(`/property-logs${q}`);
    if (!res.ok) throw new Error('Kunde inte hämta lokalhistorik');
    return res.json();
  },

  async getOutcome(
    year?: number
  ): Promise<{ years: number[]; year: number; data: OutcomeData | null }> {
    if (isLocalMemoryMode()) return memoryDriver.getOutcome(year);
    const q = year ? `?year=${year}` : '';
    const res = await apiFetch(`/outcome${q}`);
    if (!res.ok) throw new Error('Kunde inte hämta ekonomiskt utfall');
    return res.json();
  },

  async importOutcome(data: OutcomeData): Promise<OutcomeData> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.importOutcome(data);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/outcome/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    if (!res.ok) throw new Error('Kunde inte spara ekonomiskt utfall');
    return res.json();
  },

  async addManualOutcomeRow(
    year: number,
    payload: {
      date: string;
      kind: 'drift' | 'invest';
      sek: number;
      supplier?: string;
      text?: string;
      konto?: string;
      obj?: string;
    }
  ): Promise<OutcomeData> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.addManualOutcomeRow(year, payload);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/outcome/manual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ year, ...payload }),
    });
    if (!res.ok) throw new Error('Kunde inte lägga till manuell utfallsrad');
    return res.json();
  },

  async importManualOutcomeRows(
    year: number,
    rows: Array<{
      kind: 'drift' | 'invest';
      date: string;
      sek: number;
      supplier?: string;
      text?: string;
      konto?: string;
      obj?: string;
    }>
  ): Promise<{ data: OutcomeData; added: number }> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.importManualOutcomeRows(year, rows);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch('/outcome/manual/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ year, rows }),
    });
    if (!res.ok) throw new Error('Kunde inte importera manuell CSV');
    return res.json();
  },

  async updateManualOutcomeBudget(
    year: number,
    budget: {
      driftSek?: number;
      driftTotalSek?: number;
      investSek?: number;
      capitalSek?: number;
    }
  ): Promise<OutcomeData> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateManualOutcomeBudget(year, budget);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/outcome/manual/${year}/budget`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(budget),
    });
    if (!res.ok) throw new Error('Kunde inte spara manuell budget');
    return res.json();
  },

  async deleteManualOutcomeRow(year: number, rowId: string): Promise<OutcomeData> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      const r = memoryDriver.deleteManualOutcomeRow(year, rowId);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/outcome/manual/${year}/rows/${encodeURIComponent(rowId)}`, {
      method: 'DELETE',
    });
    if (!res.ok) throw new Error('Kunde inte radera utfallsrad');
    return res.json();
  },

  async deleteOutcome(year: number): Promise<void> {
    if (isLocalMemoryMode()) {
      assertLocalPurgePermission();
      memoryDriver.deleteOutcome(year);
      notifyMemoryMutation();
      return;
    }
    const res = await apiFetch(`/outcome/${year}`, { method: 'DELETE' });
    if (!res.ok) throw new Error('Kunde inte ta bort utfall');
  },

  async updateUserProfile(
    userId: string,
    profile: UserProfileUpdate
  ): Promise<UserProfile & { title?: string; phone?: string }> {
    if (isLocalMemoryMode()) {
      const r = memoryDriver.updateUserProfile(userId, profile);
      notifyMemoryMutation();
      return r;
    }
    const res = await apiFetch(`/users/${userId}/profile`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(profile),
    });
    if (!res.ok) throw new Error('Kunde inte spara profil');
    return res.json();
  },

  async getDbStatus(): Promise<{
    dbConnected: boolean;
    lastSavedAt: string | null;
    filePath?: string | null;
    directoryPath?: string | null;
    readOnly?: boolean;
    readOnlyReason?: string | null;
    lockHolder?: { host: string; pid: number; since: string; heartbeat: string } | null;
  }> {
    if (sessionMode === 'demo') {
      return { dbConnected: false, lastSavedAt: null, filePath: null, directoryPath: null };
    }
    if (sessionMode === 'vault') {
      const snap = omniVault.getSnapshot();
      return {
        dbConnected: snap.connected,
        lastSavedAt: snap.lastSavedAt,
        filePath: snap.fileName || null,
        directoryPath: null,
      };
    }
    if (sessionMode === 'standalone') {
      const snap = localFileDb.getSnapshot();
      const linked = snap.status === 'connected' || snap.status === 'syncing';
      return {
        dbConnected: linked,
        lastSavedAt: snap.lastSyncedAt || snap.localCacheSavedAt || null,
        filePath: snap.pathNote || snap.fileName || null,
        directoryPath: null,
      };
    }
    const probe = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const res = await fetch(`${API_BASE}/db-status`, {
          cache: 'no-store',
          credentials: 'same-origin',
          headers: authToken ? { Authorization: `Bearer ${authToken}` } : undefined,
          signal: controller.signal,
        });
        if (!res.ok) return { dbConnected: false, lastSavedAt: null, filePath: null, directoryPath: null };
        return res.json();
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      return await probe();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 600));
      return probe();
    }
  },

  async getSelfUpdateStatus(): Promise<{
    currentVersion: string;
    currentTag: string;
    status: {
      state: string;
      step: number;
      totalSteps: number;
      message: string;
      currentVersion: string | null;
      targetVersion: string | null;
      error: string | null;
      updatedAt: string | null;
    };
  }> {
    const res = await apiFetch('/system/update/status', {signal: AbortSignal.timeout(4000), cache: 'no-store'});
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte läsa uppdateringsstatus.');
    return data;
  },

  async checkSelfUpdate(): Promise<{
    currentVersion: string;
    currentTag: string;
    latestVersion: string | null;
    latestTag: string | null;
    updateAvailable: boolean;
    releaseName: string | null;
    releaseNotes: string | null;
    publishedAt: string | null;
    releaseUrl: string | null;
    assetName: string;
    hasMatchingAsset: boolean;
    ghAvailable: boolean;
    ghAuthenticated: boolean;
    launcherFound: boolean;
    canAutoUpdate: boolean;
    platform: string;
    arch: string;
    status: {
      state: string;
      step: number;
      totalSteps: number;
      message: string;
      currentVersion: string | null;
      targetVersion: string | null;
      error: string | null;
      updatedAt: string | null;
    };
    error?: string;
  }> {
    const res = await apiFetch('/system/update/check');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte söka efter uppdateringar.');
    return data;
  },

  async startSelfUpdateGhAuth(): Promise<{
    ok: boolean;
    started: boolean;
    verificationUrl?: string;
    userCode?: string;
    message: string;
  }> {
    const res = await apiFetch('/system/update/auth', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.message || data.error || 'Kunde inte starta GitHub-inloggning.');
    return data;
  },

  async applySelfUpdate(targetTag?: string | null): Promise<{
    ok: boolean;
    started?: boolean;
    status?: {
      state: string;
      step: number;
      totalSteps: number;
      message: string;
      currentVersion: string | null;
      targetVersion: string | null;
      error: string | null;
      updatedAt: string | null;
    };
    error?: string;
  }> {
    const res = await apiFetch('/system/update/apply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetTag: targetTag || null }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok !== true || data.started !== true) throw new Error(data.error || 'Kunde inte bekräfta att uppdateringen startade.');
    return data;
  },

  async probeHealth(): Promise<{ ok: boolean; version?: string; dbConnected?: boolean }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const res = await fetch(`${API_BASE}/health`, {
        cache: 'no-store',
        credentials: 'same-origin',
        signal: controller.signal,
      });
      if (!res.ok) return { ok: false };
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  },

  async getAdminArchive():Promise<{
    properties:Array<{id:string;name:string;objectNo?:string;address:string;archivedAt?:string}>;
    occupancies:Array<{id:string;name:string;propertyId:string;address:string;archivedAt?:string}>;
    syncEnabled:boolean;
    syncReady?:boolean;
    syncConflictCount?:number;
    syncBlockReason?:string | null;
  }> {
    if (isLocalMemoryMode()) {
      const allProps = memoryDriver.getProperties();
      const propById = new Map(allProps.map((p) => [p.id, p]));
      const properties = allProps
        .filter((p) => p.archived)
        .map((p) => ({
          id: p.id,
          name: p.name,
          objectNo: p.objectNo,
          address: p.address,
          archivedAt: p.archivedAt || p.updatedAt,
        }));
      const occupancies = memoryDriver
        .getOccupancies()
        .filter((o) => o.archived)
        .map((o) => ({
          id: o.id,
          name: o.name,
          propertyId: o.propertyId,
          address: propById.get(o.propertyId)?.address || '',
          archivedAt: o.archivedAt,
        }));
      return { properties, occupancies, syncEnabled: false };
    }
    const res=await apiFetch('/admin/archive');
    if(!res.ok) throw new Error('Kunde inte läsa arkivet.');
    return res.json();
  },
  async adminArchiveAction(action:'restore'|'purge',propertyIds:string[],occupancyIds:string[]):Promise<{
    ok:boolean;
    count:number;
    syncedToTeam?:boolean;
    snapshotId?:string;
    warning?:string;
  }> {
    if (isLocalMemoryMode()) {
      let count = 0;
      if (action === 'restore') {
        for (const id of propertyIds) {
          memoryDriver.updateProperty(id, { archived: false, archivedAt: undefined }, getMemoryActorName());
          count++;
        }
        for (const id of occupancyIds) {
          memoryDriver.updateOccupancy(id, { archived: false, archivedAt: undefined }, getMemoryActorName());
          count++;
        }
      } else {
        assertLocalPurgePermission();
        for (const id of occupancyIds) {
          memoryDriver.deleteOccupancy(id);
          count++;
        }
        for (const id of propertyIds) {
          memoryDriver.removeProperty(id, 'delete', undefined, getMemoryActorName());
          count++;
        }
      }
      notifyMemoryMutation();
      return { ok: true, count };
    }
    const res=await apiFetch('/admin/archive/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,propertyIds,occupancyIds,confirmation:action==='purge'?'RENSA':'ÅTERSTÄLL'})});
    const result=await res.json();
    if(!res.ok) throw new Error(result.error||'Arkivåtgärden misslyckades.');
    return result;
  },
  async getSyncRevision(): Promise<number> {
    const res = await apiFetch('/sync/revision?only=generation');
    if (!res.ok) throw new Error('Kunde inte läsa lokal synkversion.');
    return (await res.json()).generation;
  },
  async getSyncSummary(): Promise<SyncRevisionSummary> {
    const res = await apiFetch('/sync/revision');
    if (!res.ok) throw new Error('Kunde inte läsa lokal synkstatus.');
    return res.json();
  },
  async republishArchivedRecords(): Promise<{sent:number;queued:number}> {
    const res = await apiFetch('/sync/republish-archives',{method:'POST'});
    const result = await res.json();
    if (!res.ok) throw new Error(result.error || 'Kunde inte skicka arkiveringar.');
    return result;
  },
  async getSyncStatus(): Promise<OneDriveSyncStatus> {
    const res = await apiFetch('/sync/status');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte läsa OneDrive-synkstatus.');
    return data as OneDriveSyncStatus;
  },

  async updateSyncConfig(input: {
    syncDir?: string;
    userName?: string;
    enabled?: boolean;
  }): Promise<{ ok: boolean; status: OneDriveSyncStatus }> {
    const res = await apiFetch('/sync/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte spara synkinställningar.');
    return data;
  },

  async triggerSyncNow(): Promise<{
    ok: boolean;
    scan: OneDriveSyncScanResult;
    status: OneDriveSyncStatus;
  }> {
    const res = await apiFetch('/sync/now', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte synka just nu.');
    return data;
  },

  async compactSyncSnapshot(): Promise<{
    ok: boolean;
    compact: {
      ok: boolean;
      baseDbPath: string;
      archiveDir: string;
      archivedCount: number;
      compactedAt: string;
    };
    status: OneDriveSyncStatus;
  }> {
    const res = await apiFetch('/sync/compact', { method: 'POST' });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte komprimera snapshot.');
    return data;
  },

  async clearSyncConflicts(conflictId?: string): Promise<{ ok: boolean; status: OneDriveSyncStatus }> {
    const res = await apiFetch('/sync/clear-conflicts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(conflictId ? { conflictId } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte kvittera konflikter.');
    return data;
  },

  async simulateColleagueSync(input?: {
    colleagueName?: string;
    table?: string;
    recordId?: string;
    forceConflict?: boolean;
  }): Promise<{
    ok: boolean;
    simulated: { fileName: string; event: { eventId: string; by: string; table: string; recordId: string; op: string } };
    status: OneDriveSyncStatus;
  }> {
    const res = await apiFetch('/sync/simulate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte simulera kollega-händelse.');
    return data;
  },

  async exportSqliteDbFile(): Promise<Blob> {
    const res = await apiFetch('/export/db');
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Kunde inte exportera fastighet.db.');
    }
    return res.blob();
  },

  async getLazyPropertyDocs(propertyId: string): Promise<{
    ok: boolean;
    propertyId: string;
    docs: PropertyDoc[];
    attachments: WorkspaceAttachment[];
  }> {
    const res = await apiFetch(`/property/${encodeURIComponent(propertyId)}/docs`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Kunde inte hämta fastighetsdokument.');
    return data;
  },

};

export interface OneDriveSyncConfig {
  syncDir: string;
  userName: string;
  clientId: string;
  enabled: boolean;
}

export interface OneDriveSyncConflict {
  id: string;
  eventId: string;
  ts: string;
  detectedAt: string;
  table: string;
  recordId: string;
  fields: string[];
  incomingBy: string;
  localBy: string;
  baseVersion: number;
  localVersion: number;
  summary: string;
  localValues?: Record<string, unknown>;
  incomingValues?: Record<string, unknown>;
}

export interface OneDriveSyncRecentEvent {
  eventId: string;
  ts: string;
  by: string;
  clientId: string;
  isSelf: boolean;
  op: 'create' | 'patch' | 'delete';
  table: string;
  recordId: string;
  fields: string[];
  conflict?: boolean;
}

export interface OneDriveSyncScanResult {
  appliedCount: number;
  skippedCount: number;
  flushedOutboxCount: number;
  conflictCount: number;
  authors: string[];
  tables: string[];
  events: OneDriveSyncRecentEvent[];
  lastSyncAt: string | null;
  error?: string;
}

export interface OneDriveSyncPeerStatus {
  clientId: string;
  userName: string;
  lastSeenAt: string;
  lastSyncAt: string | null;
  activeProperties: number;
  archivedProperties: number;
  generation: number;
  lastBaseSnapshotId: string | null;
  pendingCount: number;
  outboxCount: number;
  conflictCount: number;
  isSelf?: boolean;
  inSyncWithLatestSnapshot?: boolean;
  matchesActiveCount?: boolean;
}

export interface SyncRevisionSummary {
  generation: number;
  activeProperties?: number;
  totalProperties?: number;
  syncMode?: 'event-sync' | 'direct-sqlite' | 'json';
  syncActive?: boolean;
  lastSyncAt?: string | null;
  lastSavedAt?: string | null;
  pendingCount?: number;
  outboxCount?: number;
  conflictCount?: number;
  behindPeerCount?: number;
  peerCount?: number;
  lastError?: string | null;
}

export interface OneDriveSyncStatus {
  config: OneDriveSyncConfig;
  defaultTestSyncDir: string;
  active: boolean;
  syncDirReady: boolean;
  baseDbExists: boolean;
  pendingCount: number;
  appliedCount: number;
  outboxCount: number;
  conflictCount: number;
  conflicts: OneDriveSyncConflict[];
  recentEvents: OneDriveSyncRecentEvent[];
  lastSyncAt: string | null;
  lastBaseSnapshotId?: string | null;
  lastBaseSnapshotAt?: string | null;
  latestBaseSnapshotId?: string | null;
  latestBaseSnapshotAt?: string | null;
  latestBaseSnapshotBy?: string | null;
  latestBaseSnapshotSummary?: string | null;
  activePropertiesCount?: number;
  archivedPropertiesCount?: number;
  peers?: OneDriveSyncPeerStatus[];
  behindPeerCount?: number;
  lastError: string | null;
  dbPath: string;
  generation: number;
  sseClients: number;
}



// Field status updates require a confirmed response instead of queuing offline.