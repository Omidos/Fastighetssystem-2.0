import type { Property } from './src/types/index';
import crypto from 'node:crypto';
import { validateAdminCell } from './src/utils/adminTableFields.ts';
import { bundleCollections, bundleToCsvFiles, bundleToSql, validateImportBundle, type PortableSqlDialect } from './src/utils/portability.ts';
import { checkedScannedBoundaries } from './src/utils/scannedBoundaries.ts';
import {
  buildActionReminderSource, buildProjectReminderSource, buildPropertyReminderSource, buildWorkOrderReminderSource,
  normalizeReminderSchedule, parseLinkedReminder, planReminderTodoSync, readTodoReminderRef,
  type LinkedReminderRef, type ReminderTodoSource,
} from './src/utils/reminderTodoSync.ts';
import fs from 'node:fs';
import http from 'node:http';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { importSefReference, readSefReference, withSefReference } from './server/sefReference.ts';
import { storage } from './server/storage.ts';
import { fastighetStorage } from './server/fastighetStorage.ts';
import { checkExternalLocalDbUpdate, detachLocalDb, getLocalDbDir, getLocalDbPath, getLocalDbStatus, isLocalDbDetached, loadLocalDb, reattachLocalDb, saveLocalDb } from './server/localDb.ts';
import { validatePropertyDesignation } from './src/utils/propertyDesignation';
import { retireLegacyWorker } from './server/retireLegacyWorker.ts';
import { sqliteLocalMode, localCoordinatorReady, localCoordinatorRouter, setLocalCoordinatorPersistHook } from './server/sqliteLocalCoordinator.ts';
import { localPath, initLocalSqliteSession, readSqliteMigrationReport, releaseEditLease, shutdownLocalSqliteSession, sqliteRoot, startDailySqliteBackups } from './server/sqlite/localRuntime.ts';
import {
  isDeletableRecordTable,
  LocalRecordStore,
  RecordStoreError,
  resolveRecordTable,
} from './server/sqlite/localRecordStore.ts';
import { OneDriveEventSyncManager } from './server/sqlite/oneDriveEventSync.ts';
import { diffLegacyBundleToSyncEvents } from './server/sqlite/legacySyncDiff.ts';
import {
  applyTsvImport,
  getRelationalSchema,
  patchRelationalRow,
  previewTsvImport,
  queryRelationalTable,
} from './server/sqlite/tableInspector.ts';
import {
  browseLocalFolders,
  createAttachmentFolder,
  deleteAttachmentFolder,
  deleteAttachmentOrphan,
  detectAttachmentOrphans,
  linkExternalFile,
  listAttachmentFolders,
  listAttachmentRecords,
  moveAttachmentFile,
  readAttachmentBinary,
  knowledgeAttachmentVersion,
  readExternalPreviewFile,
  reassignAttachmentRecord,
  registerUnindexedDiskFile,
  renameAttachmentFolder,
  scanLocalFolderForDocuments,
  storeAttachmentFile,
  unlinkAttachmentRecord,
} from './server/sqlite/attachmentRegistry.ts';
import { LocalKnowledge, knowledgeDirectory, hashContent, importFileVersion, ignoredImportRule } from './server/sqlite/localKnowledge.ts';
import { pickNativeFolder } from './server/sqlite/nativeFolderPicker.ts';
import { indexNewFileRules, proposeDocumentMetadata, proposeDocumentContext, documentParent } from './src/utils/documentKnowledge.ts';
import { DOCUMENT_CATEGORIES, matchDocumentToPropertyAndCategory } from './src/utils/documentMatcher.ts';
import {
  checkForSelfUpdate,
  checkForSelfUpdatePublic,
  launchDetachedSelfUpdate,
  readInstalledVersion,
  readUpdateStatus,
  resolvePortableRoot,
  startGhWebLogin,
} from './server/selfUpdate.ts';
import { MockGraphService } from './server/graphService.ts';
import {
  canAccess,
  canBulkMergeWorkOrders,
  canDeleteWorkOrder,
  canManageAbsences,
  canManageNews,
  canPurge,
  dropsStoredRecords,
  isOwnWorkOrder,
  requiresManagerApproval,
} from './src/utils/permissions.ts';
import { buildInitialBundle, findDuplicateWorkOrders } from './src/utils/fastighetDomain.ts';
import { AppUser, BackupBundle, PermissionLevel, PermissionModuleKey, RoleKey, WorkspaceAttachmentScope } from './src/types/index.ts';
import { ATTACHMENT_MAX_BYTES } from './src/utils/attachmentUtils.ts';
import { canAccessRegister, isRegisterKind, REGISTER_LABELS } from './src/utils/registerStore.ts';
import { permissionModuleAllowedForRole, validateFirstRunSetup } from './src/utils/setupConfig.ts';
import { evaluateMaintenance, maintenanceAllowsRole } from './src/utils/maintenance.ts';

const serverStartedAt = new Date();
import { validateComponentInput } from './src/utils/componentPlan.ts';
import { occupancyCostCenters, passageSystemsOf } from './src/utils/lokalModel.ts';
import { describePropertyChanges } from './src/utils/propertyCore.ts';

const __filename = typeof import.meta?.url === 'string' ? fileURLToPath(import.meta.url) : path.join(process.cwd(), 'server.bundle.cjs');
const __dirname = path.dirname(__filename);

const SESSION_COOKIE_NAME = 'omni_session';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const SESSION_TTL_SECONDS = Math.floor(SESSION_TTL_MS / 1000);
interface ServerSession {
  userId: string;
  role: RoleKey;
  expiresAt: number;
}
const activeSessions = new Map<string, ServerSession>();

function issueSessionToken(user: AppUser): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, {
    userId: user.id,
    role: user.role,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

function parseSessionCookies(req: Request): string[] {
  const raw = req.headers.cookie;
  if (!raw) return [];
  const tokens: string[] = [];
  const parts = raw.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const val = part.slice(idx + 1).trim();
      if (/^[a-f0-9]{64}$/i.test(val)) tokens.push(val);
    }
  }
  return tokens;
}

// Forwarded-headers litas bara på när servern uttryckligen körs bakom en
// betrodd reverse proxy (TRUST_PROXY=true). Annars kan en klient spoofa dem
// och påverka cookie-flaggor, CSRF-origin och rate-limit-IP.
export function trustProxyEnabled(): boolean {
  return process.env.TRUST_PROXY === 'true';
}

export function effectiveHost(): string {
  // Local-first: lyssna bara på den egna datorn som standard. Sätt
  // HOST=0.0.0.0 uttryckligen för att exponera på LAN (kräver medvetet val).
  return (process.env.HOST || '127.0.0.1').trim();
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  if (!trustProxyEnabled()) return false;
  const proto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return proto === 'https';
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const attrs = isHttpsRequest(req)
    ? `HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=${SESSION_TTL_SECONDS}`
    : `HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}`;
  res.setHeader('Set-Cookie', `${SESSION_COOKIE_NAME}=${token}; ${attrs}`);
}

function clearSessionCookie(_req: Request, res: Response): void {
  res.setHeader('Set-Cookie', [
    `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`,
    `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=None; Partitioned; Path=/; Max-Age=0`,
  ]);
}

function extractAuthSource(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = (req.headers.authorization || '').trim();
  const bearerTok = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  if (bearerTok && lookupSession(bearerTok)) {
    return { token: bearerTok, viaCookie: false };
  }
  const cookieTokens = parseSessionCookies(req);
  for (const cookieTok of cookieTokens) {
    if (lookupSession(cookieTok)) {
      return { token: cookieTok, viaCookie: true };
    }
  }
  if (bearerTok) return { token: bearerTok, viaCookie: false };
  if (cookieTokens.length > 0) return { token: cookieTokens[0], viaCookie: true };
  return { token: null, viaCookie: false };
}

function extractBearerToken(req: Request): string | null {
  return extractAuthSource(req).token;
}

function isValidCookieMutationRequest(req: Request): boolean {
  const requestedWith = String(req.headers['x-requested-with'] || '').trim();
  if (requestedWith.length > 0) return true;
  const originHeader = String(req.headers.origin || '').trim();
  if (!originHeader) return false;
  try {
    const originHost = new URL(originHeader).host.toLowerCase();
    const expectedHost = String(
      (trustProxyEnabled() ? req.headers['x-forwarded-host'] : undefined) || req.headers.host || ''
    )
      .split(',')[0]
      .trim()
      .toLowerCase();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

function lookupSession(token: string | null): ServerSession | null {
  if (!token) return null;
  const sess = activeSessions.get(token);
  if (!sess) return null;
  if (Date.now() > sess.expiresAt) {
    activeSessions.delete(token);
    return null;
  }
  return sess;
}

const graphService = new MockGraphService();

const LOGIN_RATE_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = 10;
const loginFailures = new Map<string, { count: number; resetAt: number }>();

const PUBLIC_WRITE_WINDOW_MS = 15 * 60 * 1000;
const PUBLIC_WRITE_MAX_REQUESTS = 40;
const publicRateLimits = new Map<string, { count: number; resetAt: number }>();

function revokeUserSessions(userId: string, keepToken?: string | null): void {
  for (const [tok, sess] of activeSessions.entries()) {
    if (sess.userId === userId && tok !== keepToken) {
      activeSessions.delete(tok);
    }
  }
}

function checkPublicRateLimit(req: Request, res: Response, bucket: string): boolean {
  const key = `${bucket}:${getClientIp(req)}`;
  const now = Date.now();
  const entry = publicRateLimits.get(key);
  if (!entry || now > entry.resetAt) {
    publicRateLimits.set(key, { count: 1, resetAt: now + PUBLIC_WRITE_WINDOW_MS });
    return true;
  }
  if (entry.count >= PUBLIC_WRITE_MAX_REQUESTS) {
    res.status(429).json({
      error: 'För många förfrågningar på kort tid. Vänta en stund och försök igen.',
    });
    return false;
  }
  entry.count += 1;
  return true;
}

// Periodisk städning av utgångna sessioner och rate-limit-poster för att förhindra minnesläcka
const sessionCleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [tok, sess] of activeSessions.entries()) {
    if (now > sess.expiresAt) activeSessions.delete(tok);
  }
  for (const [ip, entry] of loginFailures.entries()) {
    if (now > entry.resetAt) loginFailures.delete(ip);
  }
  for (const [key, entry] of publicRateLimits.entries()) {
    if (now > entry.resetAt) publicRateLimits.delete(key);
  }
}, 15 * 60 * 1000);
sessionCleanupTimer.unref();

function getClientIp(req: Request): string {
  if (trustProxyEnabled()) {
    const fwd = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

function parseValidYear(raw: unknown): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 2000 || n > 2100) return null;
  return n;
}

function isValidIsoDateString(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const s = val.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const VALID_WO_STATUSES = new Set([
  'Ny',
  'Tilldelad',
  'Pågår',
  'Pågående',
  'Hos leverantör',
  'Beställd',
  'Väntar',
  'Väntar på åtgärd',
  'Åtgärdad',
  'Klar',
  'Klart',
  'Stängd',
  'Avslutad',
  'Avvisad',
  'Arkiverad',
]);

function isAllowedPublicAttachmentMime(mimeType: unknown, fileName?: unknown): boolean {
  const mime = String(mimeType || '').trim().toLowerCase();
  const ext = path.extname(String(fileName || '')).toLowerCase();
  const blockedExts = new Set(['.html', '.htm', '.svg', '.xhtml', '.xml', '.js', '.mjs', '.cjs', '.exe', '.bat', '.sh']);
  if (ext && blockedExts.has(ext)) return false;
  if (!mime) return true;
  if (mime === 'image/svg+xml' || mime.includes('html') || mime.includes('javascript') || mime.includes('xml')) {
    return false;
  }
  return (
    mime.startsWith('image/') ||
    mime === 'application/pdf' ||
    mime === 'text/plain' ||
    mime === 'text/csv' ||
    mime === 'application/msword' ||
    mime === 'application/vnd.ms-excel' ||
    mime.startsWith('application/vnd.openxmlformats-officedocument.')
  );
}

function isLoginRateLimited(ip: string): boolean {
  const entry = loginFailures.get(ip);
  if (!entry) return false;
  if (Date.now() > entry.resetAt) {
    loginFailures.delete(ip);
    return false;
  }
  return entry.count >= LOGIN_MAX_FAILURES;
}

function recordLoginFailure(ip: string): void {
  const now = Date.now();
  const entry = loginFailures.get(ip);
  if (!entry || now > entry.resetAt) {
    loginFailures.set(ip, { count: 1, resetAt: now + LOGIN_RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearLoginFailures(ip: string): void {
  loginFailures.delete(ip);
}

function resolveRequestUser(
  req: Request,
  res: Response
): { ok: boolean; user?: AppUser; session?: ServerSession } {
  const bearer = extractBearerToken(req);
  if (!bearer) {
    res.status(401).json({
      error: 'Inloggning krävs.',
    });
    return { ok: false };
  }
  const session = lookupSession(bearer);
  if (!session) {
    res.status(401).json({
      error: 'Sessionen har löpt ut eller är ogiltig. Logga in igen.',
    });
    return { ok: false };
  }
  const user = fastighetStorage.getUserById(session.userId);
  if (!user || !user.active) {
    activeSessions.delete(bearer);
    res.status(401).json({ error: 'Användaren är inte längre aktiv.' });
    return { ok: false };
  }
  return { ok: true, user, session };
}

function getRequestUser(req: Request): AppUser | undefined {
  const bearer = extractBearerToken(req);
  if (!bearer) return undefined;
  const session = lookupSession(bearer);
  if (!session) return undefined;
  return fastighetStorage.getUserById(session.userId);
}

/** Strikt serverkontroll för administratörsåtgärder (Import, Moduler, Backup, Användare). */
function requireAdmin(req: Request, res: Response): AppUser | null {
  const bearer = extractBearerToken(req);
  if (!bearer) {
    res.status(401).json({ error: 'Administratörsinloggning krävs.' });
    return null;
  }
  const session = lookupSession(bearer);
  if (!session) {
    res.status(401).json({ error: 'Administratörssessionen har löpt ut. Logga in igen.' });
    return null;
  }
  const user = fastighetStorage.getUserById(session.userId);
  if (!user || !canPurge(user) || session.role !== 'admin') {
    res.status(403).json({ error: 'Endast administratör har behörighet till denna åtgärd.' });
    return null;
  }
  return user;
}

function requirePerm(
  req: Request,
  res: Response,
  module: PermissionModuleKey,
  level: PermissionLevel = 'read'
): boolean {
  const auth = resolveRequestUser(req, res);
  if (!auth.ok || !auth.user) return false;
  const user = auth.user;
  if (!canAccess(user, module, level)) {
    res.status(403).json({
      error: `Behörighet saknas (${module}: ${level}) för rollen ${user.role}.`,
    });
    return false;
  }
  // Modulspärr från första-gången-inställningarna: admin alltid,
  // lokalsamordnare bara öppnade moduler, avstängt spärras för övriga.
  if (!permissionModuleAllowedForRole(module, fastighetStorage.getModuleConfig(), user.role)) {
    res.status(403).json({
      error: `Modulen (${module}) är inte öppen för rollen ${user.role}. Admin kan öppna den under Inställningar → Moduler.`,
    });
    return false;
  }
  return true;
}

/** Allt hör till en fastighet: avvisar poster utan en befintlig fastighet. */
function requireKnownProperty(res: Response, propertyId: unknown, what: string): boolean {
  const id = typeof propertyId === 'string' ? propertyId : '';
  if (!id || !storage.getPropertyById(id)) {
    res.status(400).json({ error: `${what} måste höra till en befintlig fastighet.` });
    return false;
  }
  return true;
}

const fastigheterPilot = process.env.FASTIGHET_FASTIGHETER_PILOT === '1';
const sqliteMode = Boolean(process.env.FASTIGHET_SQLITE_ROOT?.trim());

function isLocalPilotRequest(req: Request): boolean {
  const localAddress = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '');
  const localHost = /^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(req.get('Host') || '');
  return localAddress && localHost &&
    !['Forwarded', 'X-Forwarded-For', 'X-Forwarded-Host', 'X-Forwarded-Proto', 'X-Real-IP'].some(h => req.get(h)) &&
    !['cross-site', 'same-site'].includes(req.get('Sec-Fetch-Site') || '');
}

// Only explicit local requests may set up the first administrator or database.
function localFirstRunAllowed(req: Request): boolean {
  return ['127.0.0.1', '::1'].includes(effectiveHost()) && isLocalPilotRequest(req);
}

function isFirstRunBackup(input: unknown): input is BackupBundle {
  if (!input || typeof input !== 'object') return false;
  const bundle = input as BackupBundle;
  if (!['Fastighetssystem', 'Lokalsamordning Vård & Omsorg', 'Lokalportal', 'lokalsamordning-fastighet'].includes(bundle.app) || !Number.isInteger(bundle.version) ||
      !bundle.data || typeof bundle.data !== 'object' || Array.isArray(bundle.data) ||
      !Array.isArray(bundle.data.properties)) return false;
  const arrays = ['properties', 'users', 'projects', 'workorders', 'occupancies', 'attachments'];
  const data = bundle.data as unknown as Record<string, unknown>;
  return arrays.every((key) => data[key] === undefined || (Array.isArray(data[key]) &&
    (data[key] as unknown[]).every((item) => item && typeof item === 'object' && !Array.isArray(item))));
}

function designationForWrite(body: Record<string, unknown>, prop?: Property) {
  if (!sqliteMode || !Object.hasOwn(body, 'propertyDesignation')) return null;
  if (typeof body.propertyDesignation !== 'string') return 'Fastighetsbeteckningen måste vara text.';
  const result = validatePropertyDesignation(body.propertyDesignation, {
    address: typeof body.address === 'string' ? body.address : prop?.address,
    objectNo: typeof body.objectNo === 'string' ? body.objectNo : prop?.objectNo,
    occupancyNames: prop ? fastighetStorage.getOccupancies(prop.id).map(o => o.name) : [],
  });
  if (result.issue) return 'Ange bara fastighetsbeteckningen, utan adress, objektnummer eller verksamhet. Lämna fältet tomt om beteckningen är okänd.';
  body.propertyDesignation = result.designation;
  return null;
}

function firstRunStoredBundle(source?: BackupBundle) {
  const snapshot = fastighetStorage.exportBackup();
  if (!sqliteMode || !source) return snapshot;
  // Preserve source modules and extension fields during the first SQLite import.
  // Never preserve obsolete password hashes in place of the newly activated Admin.
  return { ...snapshot, data: { ...snapshot.data, ...source.data, users: snapshot.data.users } };
}

function refreshAfterSqliteSetup() {
  if (!sqliteMode) return;
  const persisted = loadLocalDb();
  if (persisted) fastighetStorage.restoreBackup(persisted, ['all'], false);
}

async function startServer() {
  if ((fastigheterPilot || sqliteLocalMode) && !['127.0.0.1', '::1'].includes(effectiveHost())) {
    throw new Error('Lokalt läge kräver att servern bara lyssnar på 127.0.0.1 eller ::1.');
  }
  const savedDb = loadLocalDb();
  const isLegacyDemoDb = Boolean(
    savedDb &&
      Array.isArray(savedDb.data?.properties) &&
      savedDb.data.properties.length > 0 &&
      savedDb.data.properties.every((p) => String(p.id || '').startsWith('prop-gh-')) &&
      (savedDb.data.purchases?.length || 0) === 0
  );
  if (savedDb && !isLegacyDemoDb) {
    fastighetStorage.restoreBackup(savedDb, ['all']);
    fastighetStorage.ensureRequiredAccounts();
  } else {
    if (isLegacyDemoDb && savedDb) {
      fastighetStorage.restoreBackup(savedDb, ['users', 'moduleConfig']);
    }
    fastighetStorage.ensureRequiredAccounts();
    fastighetStorage.checkExpiryNotifications();
  }

  const app = express();
  app.disable('x-powered-by');
  app.use((req: Request, res: Response, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const previewHost = effectiveHost().toLowerCase();
    const isLocalHost = ['127.0.0.1', '::1', 'localhost'].includes(previewHost);
    if (process.env.NODE_ENV === 'production' || isLocalHost) {
      res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    } else {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://aistudio.google.com;");
    }
    if (sqliteMode && !req.path.startsWith('/api/')) {
      res.setHeader('Content-Security-Policy', [
        "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'",
        "connect-src 'self' blob: data:",
        "script-src 'self' blob: 'wasm-unsafe-eval' 'unsafe-inline'",
        "img-src 'self' blob: data: https://tile.openstreetmap.org https://*.tile.openstreetmap.org https://server.arcgisonline.com https://stadsatlas.exempel.se",
        "media-src 'self' blob: data:", "font-src 'self' data:", "style-src 'self' 'unsafe-inline'",
        "frame-src 'self' blob: data:", "worker-src 'self' blob:"
      ].join('; '));
    }
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=(self)');
    if (isHttpsRequest(req)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });
  // Generös JSON-gräns bara där stora nyttolaster är legitima (bilagor som
  // base64, databasanslutning/import). Övriga API-rutter får en snävare gräns.
  const largeJson = express.json({ limit: '25mb' });
  const standardJson = express.json({ limit: '5mb' });
  const LARGE_JSON_PATHS = [
    /^\/api\/attachments(\/|$)/,
    /^\/api\/documents(\/|$)/,
    /^\/api\/database\/connect$/,
    /^\/api\/auth\/(connect-db|bootstrap)$/,
    /^\/api\/admin\/sqlite\/tables\/[^/]+\/import-tsv$/,
    /^\/api\/(backup|import)(\/|$)/,
  ];
  app.use((req: Request, res: Response, next) => {
    const parser = LARGE_JSON_PATHS.some((re) => re.test(req.path)) ? largeJson : standardJson;
    return parser(req, res, next);
  });
  app.use((err: unknown, _req: Request, res: Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in (err as unknown as Record<string, unknown>)) {
      return res.status(400).json({ error: 'Ogiltig JSON i förfrågan.' });
    }
    return next(err);
  });

  if (sqliteLocalMode) app.use('/api/local-coordinator', localCoordinatorRouter);

  // Strikt inloggningskontroll på alla skyddade API-vägar
  const PUBLIC_API_EXACT = new Set([
    '/health',
    '/auth/status',
    '/auth/me',
    '/auth/login',
    '/auth/logout',
    '/auth/bootstrap',
    '/auth/coordinator-login',
    '/auth/connect-db',
    '/database/disconnect',
    '/database/connect',
  ]);
  const PUBLIC_API_PREFIXES = ['/portal/', '/supplier/', '/track/', '/receipt/'];
  app.use('/api', (req: Request, res: Response, next) => {
    if (fastigheterPilot || sqliteLocalMode) {
      res.setHeader('Cache-Control', 'no-store');
      if (!isLocalPilotRequest(req)) return res.status(403).json({ error: 'Läget är endast tillgängligt lokalt.' });
      if (fastigheterPilot && !sqliteLocalMode && req.path === '/pilot/fastigheter' && (req.method === 'GET' || req.method === 'HEAD')) return next();
    }
    if (PUBLIC_API_EXACT.has(req.path)) {
      return next();
    }
    // Underhållsläge: icke-admin (även portal) får vänlig 503, admin
    // arbetar vidare. Auth/hälsa ovan är publika så admin alltid kan
    // logga in och stänga av underhållet.
    const maintenanceStatus = evaluateMaintenance(fastighetStorage.getModuleConfig().maintenance);
    if (maintenanceStatus.active) {
      const gateUser = getRequestUser(req);
      if (!maintenanceAllowsRole(maintenanceStatus, gateUser?.role)) {
        return res.status(503).json({
          error: maintenanceStatus.message,
          maintenance: maintenanceStatus,
        });
      }
    }
    if (!fastigheterPilot && !sqliteLocalMode && PUBLIC_API_PREFIXES.some((prefix) => req.path.startsWith(prefix))) {
      return next();
    }
    const authSource = extractAuthSource(req);
    const isMutation =
      req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
    if (authSource.viaCookie && isMutation && !isValidCookieMutationRequest(req)) {
      return res.status(403).json({ error: 'Ogiltig förfrågan.' });
    }
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    if (fastigheterPilot && (auth.user?.role !== 'admin' || auth.session?.role !== 'admin')) {
      return res.status(403).json({ error: 'Endast administratörer får logga in i fastighetspiloten.' });
    }
    if (auth.user?.mustChangePassword && !(req.method === 'POST' && req.path === '/auth/change-password')) {
      return res.status(403).json({ error: 'Byt lösenord innan du fortsätter.' });
    }
    next();
  });

  // Only the property-document DELETE route is an intentional soft archive.
  // All other DELETE routes are fail-closed, including newly added routes.
  app.use('/api', (req: Request, res: Response, next) => {
    const softArchive = /^\/propdocs\/[^/]+\/?$/i.test(req.path);
    if (req.method === 'DELETE' && !softArchive && !requireAdmin(req, res)) return;
    next();
  });

  // Auto-save persistent local shared-folder database on actual state-mutating requests
  const READONLY_POST_PATHS = new Set([
    '/system/update/auth', '/system/update/apply',
    '/maps/geocode',
    '/auth/login',
    '/auth/enter-fastigheter',
    '/auth/logout',
    '/auth/bootstrap',
    '/auth/coordinator-login',
    '/auth/connect-db',
    '/database/disconnect',
    '/database/connect',
    '/sync/config',
    '/sync/now',
    '/sync/compact',
    '/sync/clear-conflicts',
    '/sync/simulate',
    '/admin/document-import/pick-folder',
    '/admin/document-import/scan',
    '/admin/knowledge/index',
    '/admin/knowledge/propose',
    '/admin/knowledge/forget-folder',
    '/admin/knowledge/import-ignore',
  ]);
  app.use('/api', (req: Request, res: Response, next) => {
    const isMutation =
      req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
    const isDryRun = req.method === 'POST' && Boolean(req.body?.dryRun);
    if (isMutation && !READONLY_POST_PATHS.has(req.path) && !isDryRun && isLocalDbDetached()) {
      return res.status(409).json({
        error: 'Ingen databas är ansluten (tomt läge). Koppla databasen innan ändringar kan sparas.',
        code: 'DB_DISCONNECTED',
      });
    }
    const isScannedContract = req.method === 'POST' && /^\/properties\/[^/]+\/docs\/?$/.test(req.path) &&
      req.body?.reviewedBoundaries !== undefined;
    const isDirectRecordOrSync = req.path.startsWith('/records/') || req.path.startsWith('/sync/');
    if (isMutation && !READONLY_POST_PATHS.has(req.path) && !isDryRun && !isScannedContract && !isDirectRecordOrSync && req.path !== '/admin/table-cell' &&
        req.path !== '/admin/archived-property-documents' && req.path !== '/admin/archive/action' && !req.path.startsWith('/admin/sqlite/tables/') &&
        !/^\/propdocs\/[^/]+\/permanent\/?$/i.test(req.path)) {
      if (sqliteMode) {
        const send = res.send.bind(res);
        let handled = false;
        res.send = function (body?: unknown) {
          if (!handled && res.statusCode >= 200 && res.statusCode < 300) {
            handled = true;
            if (!saveLocalDb(fastighetStorage.exportBackup())) {
              try {
                const persisted = loadLocalDb();
                if (persisted) fastighetStorage.restoreBackup(persisted, ['all'], false);
              } catch (error) { console.error('[sqlite] Den senaste databasen kunde inte läsas om.', error); }
              res.status(409).removeHeader('Content-Length');
              res.removeHeader('ETag');
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              return send(JSON.stringify({ error: 'Ändringen sparades inte. Ladda om senaste uppgifter och försök igen.' }));
            }
            if (fs.existsSync(localRecordStore.dbPath)) {
              try { syncLegacyChanges(getRequestUser(req)?.name); } catch (error) { console.error('[sync] Lokal ändring sparad men synk misslyckades:', error); }
            }
          }
          return send(body);
        };
      } else {
        res.on('finish', () => {
          if (res.statusCode >= 200 && res.statusCode < 400) {
            saveLocalDb(fastighetStorage.exportBackup());
            if (fs.existsSync(localRecordStore.dbPath)) {
              try { syncLegacyChanges(getRequestUser(req)?.name); } catch (error) { console.error('[sync] Lokal ändring sparad men synk misslyckades:', error); }
            }
          }
        });
      }
    }
    next();
  });

  // --- Local SQLite Record Store + OneDrive Append-Only Event-Sync ---
  const localSyncStateDir = getLocalDbDir();
  const localWorkDbPath = path.join(localSyncStateDir, sqliteMode ? 'fastighet-local.db' : 'fastighet.db');
  const localRecordStore = new LocalRecordStore(localWorkDbPath);

  const ensureLocalRecordStoreReady = () => {
    if (!fs.existsSync(localRecordStore.dbPath)) {
      localRecordStore.ensureInitialized(fastighetStorage.exportBackup());
    }
  };

  const syncFastighetStorageFromLocalStore = () => {
    try {
      const { bundle } = localRecordStore.readFullBundle();
      fastighetStorage.restoreBackup(bundle, ['all'], false);
      if (!isLocalDbDetached()) {
        saveLocalDb(bundle);
      }
    } catch (error) {
      console.error('[sync] Kunde inte uppdatera arbetsminnet från lokal SQLite:', error);
    }
  };

  const oneDriveSync = new OneDriveEventSyncManager({
    localStateDir: localSyncStateDir,
    store: localRecordStore,
    defaultUserName: 'Användare',
    onExternalApplied: () => {
      syncFastighetStorageFromLocalStore();
    },
  });

  // Legacy register screens use the same event transport as /records.
  // Compare before updating the mirror; emit creates, changed fields, AND deletes across all non-user business tables.
  const syncLegacyChanges = (actor?: string) => {
    ensureLocalRecordStoreReady();
    const bundle = fastighetStorage.exportBackup();
    if (!oneDriveSync.getConfig().syncDir) {
      localRecordStore.syncFromBundle(bundle);
      return;
    }
    const before = localRecordStore.readFullBundle().bundle.data as unknown as Record<string, unknown>;
    const after = bundle.data as unknown as Record<string, unknown>;
    const events = diffLegacyBundleToSyncEvents(
      before,
      after,
      (table, recordId) => localRecordStore.getRecord(table, recordId)?.version || 1,
      actor
    );
    localRecordStore.syncFromBundle(bundle);
    if (oneDriveSync.getConfig().syncDir) {
      for (const event of events) oneDriveSync.emitLocalEvent(event);
    }
  };
  setLocalCoordinatorPersistHook(() => syncLegacyChanges('Lokalsamordnare'));

  // Detect local database updates outside this process.
  let lastExternalSqliteReloadAt: string | null = null;
  const pollExternalSqliteChanges = (): boolean => {
    if (!sqliteMode || isLocalDbDetached()) return false;
    try {
      const check = checkExternalLocalDbUpdate();
      if (!check.updated || !check.bundle) return false;
      fastighetStorage.restoreBackup(check.bundle, ['all'], false);
      ensureLocalRecordStoreReady();
      localRecordStore.syncFromBundle(check.bundle);
      lastExternalSqliteReloadAt = new Date().toISOString();
      oneDriveSync.broadcastSse('sync', {
        count: 1,
        authors: ['Lokal databas'],
        tables: ['properties'],
        conflictCount: 0,
        events: [],
        lastSyncAt: lastExternalSqliteReloadAt,
      });
      return true;
    } catch (error) {
      console.error('[sync] Kunde inte läsa in extern uppdatering av fastighet.db:', error);
      return false;
    }
  };

  if (!sqliteMode || fs.existsSync(getLocalDbPath())) {
    ensureLocalRecordStoreReady();
    if (process.env.FASTIGHET_TEAM_DATA) {
      await oneDriveSync.start();
      const status = oneDriveSync.getStatus();
      if(status.lastError && oneDriveSync.getConfig().enabled) throw Error(status.lastError);
    } else void oneDriveSync.start();
  }
  if (sqliteMode) {
    const diskWatchTimer = setInterval(() => {
      pollExternalSqliteChanges();
    }, 5_000);
    diskWatchTimer.unref();
  }

  const recordTablePermissionModule = (table: string): PermissionModuleKey => {
    if (table === 'workorders') return 'workorders';
    if (
      table === 'projects' ||
      table === 'project_tasks' ||
      table === 'project_documents' ||
      table === 'project_meetings' ||
      table === 'project_templates' ||
      table === 'checklist_templates'
    ) {
      return 'projects';
    }
    if (
      table === 'installations' ||
      table === 'passage_inventory' ||
      table === 'equipment' ||
      table === 'keys'
    ) {
      return 'passage';
    }
    if (table === 'suppliers' || table === 'purchases' || table === 'budgets') return 'economy';
    if (table === 'planned_actions') return 'annual';
    if (
      table === 'users' ||
      table === 'todos' ||
      table === 'news' ||
      table === 'absences' ||
      table === 'notifications'
    ) {
      return 'users';
    }
    return 'properties';
  };

  const handleRecordStoreError = (res: Response, error: unknown) => {
    if (error instanceof RecordStoreError) {
      return res.status(error.status).json({ error: error.message, code: error.code });
    }
    const msg = error instanceof Error ? error.message : 'Internt databasfel.';
    return res.status(500).json({ error: msg });
  };

  const runningAppVersion = readInstalledVersion(resolvePortableRoot()).version;

  app.get('/api/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      pid: process.pid,
      version: runningAppVersion,
      startedAt: serverStartedAt.toISOString(),
      uptimeSec: Math.floor((Date.now() - serverStartedAt.getTime()) / 1000),
      maintenance: evaluateMaintenance(fastighetStorage.getModuleConfig().maintenance),
      dbConnected: !isLocalDbDetached(),
      properties: isLocalDbDetached() ? 0 : storage.getAllProperties().filter(p => !fastigheterPilot || !p.archived).length,
      ...((fastigheterPilot || sqliteLocalMode) ? {} : {
        occupancies: isLocalDbDetached() ? 0 : fastighetStorage.getOccupancies().length,
        installations: isLocalDbDetached() ? 0 : fastighetStorage.getInstallations().length,
      }),
    });
  });

  // --- Local SQLite Bootstrap, Record CRUD, OneDrive Append-Only Event-Sync & Atomic Export ---
  app.get('/api/bootstrap', async (req: Request, res: Response) => {
    if (!requireAdmin(req,res)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      if (oneDriveSync.getConfig().enabled) {
        await oneDriveSync.scanOnce();
      }
      const bootstrap = localRecordStore.getBootstrapData();
      return res.json({
        ok: true,
        ...bootstrap,
        sync: oneDriveSync.getStatus(),
      });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.get('/api/property/:id/docs', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      const result = localRecordStore.getPropertyDocs(req.params.id);
      return res.json({ ok: true, ...result });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.post('/api/records/:table', (req: Request, res: Response) => {
    const resolved = resolveRecordTable(req.params.table);
    if (!resolved) {
      return res.status(400).json({ error: `Okänd tabell: ${req.params.table}` });
    }
    if (resolved.table === 'users') {
      if (!requireAdmin(req, res)) return;
    } else if (!requirePerm(req, res, recordTablePermissionModule(resolved.table), 'edit')) {
      return;
    }
    const user = getRequestUser(req);
    const actor = oneDriveSync.getConfig().userName || user?.name || 'Användare';
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      const payload = (req.body && typeof req.body === 'object' && !Array.isArray(req.body))
        ? (req.body as Record<string, unknown>)
        : null;
      if (!payload) {
        return res.status(400).json({ error: 'Förfrågan måste innehålla ett JSON-objekt.' });
      }
      const result = localRecordStore.createRecord(resolved.table, payload, actor);
      syncFastighetStorageFromLocalStore();
      const emitted = oneDriveSync.emitLocalEvent({
        op: 'create',
        table: resolved.table,
        recordId: result.recordId,
        baseVersion: 0,
        payload: result.record || payload,
        by: actor,
        ts: result.updatedAt,
      });
      return res.status(201).json({
        ok: true,
        ...result,
        syncEvent: emitted.event,
        writtenToSyncDir: emitted.writtenToSyncDir,
        queuedOffline: emitted.queuedOffline,
      });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.patch('/api/records/:table/:id', (req: Request, res: Response) => {
    const resolved = resolveRecordTable(req.params.table);
    if (!resolved) {
      return res.status(400).json({ error: `Okänd tabell: ${req.params.table}` });
    }
    if (resolved.table === 'users') {
      if (!requireAdmin(req, res)) return;
    } else if (!requirePerm(req, res, recordTablePermissionModule(resolved.table), 'edit')) {
      return;
    }
    const user = getRequestUser(req);
    const actor = oneDriveSync.getConfig().userName || user?.name || 'Användare';
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      const patchBody = (req.body && typeof req.body === 'object' && !Array.isArray(req.body))
        ? (req.body as Record<string, unknown>)
        : null;
      if (!patchBody) {
        return res.status(400).json({ error: 'Ändringsdata måste vara ett JSON-objekt.' });
      }
      const result = localRecordStore.patchRecord(resolved.table, req.params.id, patchBody, actor);
      syncFastighetStorageFromLocalStore();
      const emitted = oneDriveSync.emitLocalEvent({
        op: 'patch',
        table: resolved.table,
        recordId: result.recordId,
        baseVersion: result.previousVersion,
        payload: patchBody,
        by: actor,
        ts: result.updatedAt,
      });
      return res.json({
        ok: true,
        ...result,
        syncEvent: emitted.event,
        writtenToSyncDir: emitted.writtenToSyncDir,
        queuedOffline: emitted.queuedOffline,
      });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.delete('/api/records/:table/:id', (req: Request, res: Response) => {
    const resolved = resolveRecordTable(req.params.table);
    if (!resolved) {
      return res.status(400).json({ error: `Okänd tabell: ${req.params.table}` });
    }
    if (!isDeletableRecordTable(resolved.table)) {
      return res.status(403).json({ error: `Radering är inte tillåten för ${resolved.table}.` });
    }
    const user = getRequestUser(req);
    const actor = oneDriveSync.getConfig().userName || user?.name || 'Användare';
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      const result = localRecordStore.deleteRecord(resolved.table, req.params.id, actor);
      syncFastighetStorageFromLocalStore();
      const emitted = oneDriveSync.emitLocalEvent({
        op: 'delete',
        table: resolved.table,
        recordId: result.recordId,
        baseVersion: result.previousVersion,
        payload: {},
        by: actor,
        ts: result.updatedAt,
      });
      return res.json({
        ok: true,
        ...result,
        syncEvent: emitted.event,
        writtenToSyncDir: emitted.writtenToSyncDir,
        queuedOffline: emitted.queuedOffline,
      });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.get('/api/sync/status', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      return res.json({ ok: true, ...oneDriveSync.getStatus() });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.post('/api/sync/config', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      const { userName, enabled } = req.body || {};
      let { syncDir } = req.body || {};
      const current = oneDriveSync.getConfig();
      if (process.env.FASTIGHET_TEAM_DATA && syncDir !== undefined && syncDir !== process.env.FASTIGHET_SYNC_DIR)
        return res.status(409).json({error:'Mappen bestäms av startfilen.'});
      if (enabled === true && syncDir === undefined && !current.syncDir) {
        const root = process.env.FASTIGHET_START_ROOT || process.cwd();
        syncDir = path.join(root, 'data', 'sync');
        if (fs.existsSync(path.join(syncDir,'base','snapshot-meta.json')))
          return res.status(409).json({error:'Starta om från den gemensamma mappen.'});
      }
      const status = await oneDriveSync.updateConfig({
        ...(syncDir !== undefined ? { syncDir: String(syncDir) } : {}),
        ...(userName !== undefined ? { userName: String(userName) } : {}),
        ...(enabled !== undefined ? { enabled: Boolean(enabled) } : {}),
      });
      return res.json({ ok: true, status });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.get('/api/sync/revision', (req, res) => {
    if (!resolveRequestUser(req, res).ok) return;
    res.setHeader('Cache-Control', 'no-store');
    pollExternalSqliteChanges();
    if (req.query.only === 'generation') {
      return res.json({ generation: localRecordStore.getGeneration() });
    }
    const syncCfg = oneDriveSync.getConfig();
    const syncStatus = syncCfg.enabled ? oneDriveSync.getStatus() : null;
    const dbInfo = getLocalDbStatus();
    const allProps = isLocalDbDetached() ? [] : storage.getAllProperties();
    const activeProperties = allProps.filter((p) => !p.archived).length;
    return res.json({
      generation: fs.existsSync(localRecordStore.dbPath) ? localRecordStore.getGeneration() : 0,
      activeProperties,
      totalProperties: allProps.length,
      syncMode: syncStatus?.active ? 'event-sync' : sqliteMode ? 'direct-sqlite' : 'json',
      syncActive: Boolean(syncStatus?.active),
      lastSyncAt: syncStatus?.lastSyncAt ?? lastExternalSqliteReloadAt ?? dbInfo.lastSavedAt ?? null,
      lastSavedAt: dbInfo.lastSavedAt ?? null,
      pendingCount: syncStatus?.pendingCount ?? 0,
      outboxCount: syncStatus?.outboxCount ?? 0,
      conflictCount: syncStatus?.conflictCount ?? 0,
      behindPeerCount: syncStatus?.behindPeerCount ?? 0,
      peerCount: syncStatus?.peers?.length ?? 0,
      lastError: syncStatus?.lastError ?? null,
    });
  });
  // Explicit recovery for archive updates made by older versions.
  app.post('/api/sync/republish-archives', (req,res) => {
    if (!requireAdmin(req,res)) return;
    if (!oneDriveSync.getConfig().enabled || !oneDriveSync.getConfig().syncDir) return res.status(409).json({error:'Aktivera synk och välj delad mapp först.'});
    try {
      ensureLocalRecordStoreReady();
      const bundle = fastighetStorage.exportBackup().data;
      let sent = 0, queued = 0;
      for (const table of ['properties','occupancies'] as const) {
        for (const row of bundle[table] || []) {
          if (!row.archived) continue;
          const previous = localRecordStore.getRecord(table, row.id);
          if (!previous) continue;
          const result = oneDriveSync.emitLocalEvent({op:'patch',table,recordId:row.id,baseVersion:Math.max(1,previous.version-1),
            payload:{archived:true,archivedAt:row.archivedAt || null},by:oneDriveSync.getConfig().userName});
          if (result.writtenToSyncDir) sent++;
          if (result.queuedOffline) queued++;
        }
      }
      return res.json({sent,queued});
    } catch (error) {return handleRecordStoreError(res,error);}
  });

  app.post('/api/sync/now', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      await oneDriveSync.start();
      const scan = await oneDriveSync.scanOnce();
      return res.json({ ok: true, scan, status: oneDriveSync.getStatus() });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.post('/api/sync/compact', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      const compact = await oneDriveSync.compactSnapshot();
      return res.json({ ok: true, compact, status: oneDriveSync.getStatus() });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.post('/api/sync/clear-conflicts', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    const conflictId = typeof req.body?.conflictId === 'string' ? req.body.conflictId : undefined;
    const status = oneDriveSync.clearConflicts(conflictId);
    return res.json({ ok: true, status });
  });

  app.post('/api/sync/simulate', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    try {
      ensureLocalRecordStoreReady();
      await oneDriveSync.start();
      const body = (req.body && typeof req.body === 'object') ? req.body : {};
      const simulated = await oneDriveSync.simulateColleagueEvent({
        colleagueName: typeof body.colleagueName === 'string' ? body.colleagueName : undefined,
        table: typeof body.table === 'string' ? body.table : undefined,
        recordId: typeof body.recordId === 'string' ? body.recordId : undefined,
        payload: (body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload))
          ? (body.payload as Record<string, unknown>)
          : undefined,
        forceConflict: Boolean(body.forceConflict),
      });
      return res.status(201).json({
        ok: true,
        simulated,
        status: oneDriveSync.getStatus(),
      });
    } catch (error) {
      return handleRecordStoreError(res, error);
    }
  });

  app.get('/api/sync/stream', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    ensureLocalRecordStoreReady();
    void oneDriveSync.start();
    const detach = oneDriveSync.attachSseClient(res);
    res.on('close', detach);
  });

  app.get('/api/export/db', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    const exportTmp = path.join(
      localSyncStateDir,
      `.fastighet-download-${process.pid}-${crypto.randomBytes(4).toString('hex')}.db`
    );
    try {
      ensureLocalRecordStoreReady();
      await localRecordStore.exportAtomicBackup(exportTmp);
      const bytes = fs.readFileSync(exportTmp);
      res.setHeader('Content-Type', 'application/vnd.sqlite3');
      res.setHeader('Content-Disposition', 'attachment; filename="fastighet.db"');
      res.setHeader('Content-Length', String(bytes.length));
      return res.send(bytes);
    } catch (error) {
      return handleRecordStoreError(res, error);
    } finally {
      try {
        if (fs.existsSync(exportTmp)) fs.unlinkSync(exportTmp);
      } catch {
        // ignore cleanup failure
      }
    }
  });

  // --- Admin Self-Update (Snipe-IT style, portable relative paths via fastighet-start.cjs) ---
  app.get('/api/system/update/status', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    const rootDir = resolvePortableRoot();
    const installed = readInstalledVersion(rootDir);
    return res.json({
      currentVersion: installed.version,
      currentTag: installed.tag,
      status: readUpdateStatus(rootDir, installed.version),
    });
  });

  if(process.env.FASTIGHET_TEAM_DATA) app.all(['/api/system/update/check','/api/system/update/auth','/api/system/update/apply'],(_req,res)=>{
    res.status(409).json({error:'OneDrive-versionen uppdateras av teamägaren när alla sparat och stängt appen. Se README.md i teammappen.'});
  });
  app.get('/api/system/update/check', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    // Publikt repo först: inget användarnamn/lösenord/token behövs.
    const publicResult = await checkForSelfUpdatePublic({ rootDir: resolvePortableRoot() });
    return res.json(publicResult || checkForSelfUpdate({ rootDir: resolvePortableRoot() }));
  });

  app.post('/api/system/update/auth', async (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    const result = await startGhWebLogin(resolvePortableRoot());
    return res.status(result.ok ? 200 : 500).json(result);
  });

  app.post('/api/system/update/apply', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    const targetTag = typeof req.body?.targetTag === 'string' ? req.body.targetTag.trim() : null;
    const launched = launchDetachedSelfUpdate({ rootDir: resolvePortableRoot(), targetTag });
    if (!launched.ok) {
      return res.status(409).json({ ok: false, error: launched.error });
    }
    return res.status(202).json({
      ok: true,
      started: true,
      status: launched.status,
    });
  });

  function canManageDbConnection(req: Request): boolean {
    const authSource = extractAuthSource(req);
    if (authSource.token) {
      const session = lookupSession(authSource.token);
      if (session) {
        const user = fastighetStorage.getUserById(session.userId);
        if (user && user.active && user.role === 'admin') return true;
      }
    }
    return localFirstRunAllowed(req) && req.get('X-Requested-With') === 'OmniFASTIGHET';
  }

  app.post('/api/database/disconnect', (req: Request, res: Response) => {
    if (!canManageDbConnection(req)) {
      return res.status(403).json({ error: 'Endast administratörer (eller lokal startsession) kan koppla bort databasen.' });
    }
    detachLocalDb();
    const empty = buildInitialBundle({ includeBaseData: false });
    fastighetStorage.restoreBackup(empty, ['all'], false);
    const status = getLocalDbStatus();
    res.setHeader('Cache-Control', 'no-store');
    return res.json({
      ok: true,
      ...status,
      propertyCount: 0,
    });
  });

  app.post('/api/database/connect', (req: Request, res: Response) => {
    if (!canManageDbConnection(req)) {
      return res.status(403).json({ error: 'Endast administratörer (eller lokal startsession) kan koppla databasen.' });
    }
    const { bundle } = req.body || {};
    if (bundle) {
      if (!isFirstRunBackup(bundle)) {
        return res.status(400).json({ error: 'Välj en komplett FASTIGHETSSYSTEM-databasfil.' });
      }
      if (fs.existsSync(getLocalDbPath()) && !isLocalDbDetached()) {
        return res.status(409).json({ error: 'En befintlig databas skrivs inte över. Koppla bort först eller ladda fastighet.db direkt.' });
      }
      const before = structuredClone(fastighetStorage.exportBackup());
      try {
        reattachLocalDb();
        const result = fastighetStorage.connectDatabaseBundle(bundle);
        if ('error' in result) {
          fastighetStorage.restoreBackup(before, ['all'], false);
          return res.status(400).json(result);
        }
        if (!fs.existsSync(getLocalDbPath()) && !saveLocalDb(firstRunStoredBundle(bundle), false, true)) {
          throw new Error('Databasen kunde inte sparas säkert.');
        }
        refreshAfterSqliteSetup();
        const status = getLocalDbStatus();
        res.setHeader('Cache-Control', 'no-store');
        return res.json({
          ok: true,
          ...status,
          propertyCount: storage.getAllProperties().length,
        });
      } catch {
        fastighetStorage.restoreBackup(before, ['all'], false);
        return res.status(409).json({ error: 'Databasen kunde inte anslutas säkert.' });
      }
    }

    try {
      const loaded = reattachLocalDb();
      if (!loaded) {
        const empty = buildInitialBundle({ includeBaseData: false });
        fastighetStorage.restoreBackup(empty, ['all'], false);
        const status = getLocalDbStatus();
        return res.status(404).json({
          error: `Hittade ingen ${status.fileName || 'fastighet.db'} i startmappen.`,
          ...status,
        });
      }
      fastighetStorage.restoreBackup(loaded, ['all'], false);
      refreshAfterSqliteSetup();
      const status = getLocalDbStatus();
      res.setHeader('Cache-Control', 'no-store');
      return res.json({
        ok: true,
        ...status,
        propertyCount: storage.getAllProperties().length,
      });
    } catch (error) {
      return res.status(409).json({
        error: error instanceof Error ? error.message : 'Kunde inte läsa databasen.',
      });
    }
  });

  app.get('/api/admin/sqlite/migration-report', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const root = sqliteRoot();
    if (!root || !fs.existsSync(getLocalDbPath()) || isLocalDbDetached()) {
      return res.status(404).json({ error: 'Ingen lokal SQLite-databas är ansluten.' });
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ notices: readSqliteMigrationReport(root) });
  });

  // --- Admin Relational SQLite Table Inspector / Editor ---
  app.get('/api/admin/sqlite/schema', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    const status = getLocalDbStatus();
    if (isLocalDbDetached()) {
      return res.json({ dbConnected: false, detached: true, engine: status.engine || 'sqlite', fileName: status.fileName, tables: [] });
    }
    const tables = getRelationalSchema(fastighetStorage.exportBackup());
    return res.json({
      dbConnected: status.dbConnected,
      detached: false,
      engine: status.engine || (sqliteMode ? 'sqlite' : 'json'),
      fileName: status.fileName,
      tables,
    });
  });

  app.get('/api/admin/sqlite/tables/:table', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    if (isLocalDbDetached()) {
      return res.status(409).json({ error: 'Ingen databas är ansluten (tomt läge).' });
    }
    const result = queryRelationalTable(fastighetStorage.exportBackup(), req.params.table, {
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      filterField: typeof req.query.filterField === 'string' ? req.query.filterField : undefined,
      filterValue: typeof req.query.filterValue === 'string' ? req.query.filterValue : undefined,
      page: Number(req.query.page) || 1,
      pageSize: Number(req.query.pageSize) || 50,
    });
    if (!result) return res.status(404).json({ error: 'Tabellen hittades inte.' });
    return res.json(result);
  });

  app.patch('/api/admin/sqlite/tables/:table/:id', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (isLocalDbDetached()) {
      return res.status(409).json({ error: 'Ingen databas är ansluten (tomt läge).' });
    }
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    const { updates, expectedVersion } = req.body || {};
    const before = structuredClone(fastighetStorage.exportBackup());
    const patched = patchRelationalRow(before, req.params.table, req.params.id, updates, expectedVersion, actor);
    if (!patched.ok) {
      return res.status(patched.status).json({ error: patched.error });
    }
    fastighetStorage.restoreBackup(patched.bundle, ['all'], false);
    if (!saveLocalDb(fastighetStorage.exportBackup())) {
      fastighetStorage.restoreBackup(before, ['all'], false);
      return res.status(409).json({ error: 'Ändringen sparades inte. Ladda om tabellen och försök igen.' });
    }
    return res.json({ ok: true, row: patched.row });
  });

  app.post('/api/admin/sqlite/tables/:table/import-tsv', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (isLocalDbDetached()) {
      return res.status(409).json({ error: 'Ingen databas är ansluten (tomt läge).' });
    }
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    const { tsv, dryRun } = req.body || {};
    if (typeof tsv !== 'string' || !tsv.trim()) {
      return res.status(400).json({ error: 'Klistra in tabbseparerad text från Excel (med rubrikrad).' });
    }
    const before = structuredClone(fastighetStorage.exportBackup());
    if (dryRun !== false) {
      const preview = previewTsvImport(before, req.params.table, tsv);
      if (!preview) return res.status(404).json({ error: 'Tabellen hittades inte.' });
      return res.json({ ok: true, dryRun: true, preview });
    }
    const applied = applyTsvImport(before, req.params.table, tsv, actor);
    if (!applied.ok) {
      return res.status(applied.status).json({ error: applied.error, preview: applied.preview });
    }
    fastighetStorage.restoreBackup(applied.bundle, ['all'], false);
    if (!saveLocalDb(fastighetStorage.exportBackup())) {
      fastighetStorage.restoreBackup(before, ['all'], false);
      return res.status(409).json({ error: 'Importen sparades inte. Ladda om tabellen och försök igen.' });
    }
    return res.json({ ok: true, dryRun: false, preview: applied.preview });
  });

  // --- Disk-backed Attachment Storage, Admin Folders & Orphan Tracking ---
  app.get('/api/attachments/files/:fileId', (req: Request, res: Response) => {
    if (isLocalDbDetached()) {
      return res.status(409).json({ error: 'Ingen databas är ansluten (tomt läge).' });
    }
    const record = listAttachmentRecords().find(r=>r.fileId===req.params.fileId);
    if (!record) return res.sendStatus(404);
    if (!requirePerm(req,res,scopeToModule(record.entityType),'read')) return;
    if (!canCareStaffAccessWoAttachment(getRequestUser(req),record.entityType,record.entityId)) return res.sendStatus(403);
    const found = readAttachmentBinary(req.params.fileId);
    if (!found) return res.status(404).json({ error: 'Bilagan hittades inte på disk.' });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', found.record.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${found.record.fileName.replace(/"/g, '')}"`);
    return res.send(found.buffer);
  });

  app.post('/api/attachments/store', (req: Request, res: Response) => {
    if (isLocalDbDetached()) {
      return res.status(409).json({ error: 'Ingen databas är ansluten (tomt läge).' });
    }
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    const { fileId, folder, fileName, mimeType, base64, entityType, entityId } = req.body || {};
    const previous = fileId && listAttachmentRecords().find(r=>r.fileId===fileId);
    if (!requirePerm(req,res,scopeToModule(entityType),'edit')) return;
    if (!canCareStaffAccessWoAttachment(auth.user,entityType,entityId)) return res.sendStatus(403);
    if (previous && (!canAccess(auth.user,scopeToModule(previous.entityType),'edit') || !canCareStaffAccessWoAttachment(auth.user,previous.entityType,previous.entityId))) return res.sendStatus(403);
    if (typeof fileName !== 'string' || !fileName.trim() || typeof base64 !== 'string' || !base64.trim()) {
      return res.status(400).json({ error: 'Ange filnamn och filinnehåll.' });
    }
    try {
      const cleanB64 = base64.replace(/^data:[^;]+;base64,/i, '');
      const buffer = Buffer.from(cleanB64, 'base64');
      const record = storeAttachmentFile({
        fileId: typeof fileId === 'string' ? fileId : undefined,
        folder: typeof folder === 'string' ? folder : 'ovrigt',
        fileName,
        mimeType: typeof mimeType === 'string' ? mimeType : undefined,
        buffer,
        entityType: typeof entityType === 'string' ? entityType : '',
        entityId: typeof entityId === 'string' ? entityId : '',
        actor,
      });
      return res.status(201).json({ ok: true, record, url: `/api/attachments/files/${encodeURIComponent(record.fileId)}` });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte spara bilagan.' });
    }
  });

  app.get('/api/admin/attachments/overview', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    if (isLocalDbDetached()) {
      return res.json({ dbConnected: false, folders: [], records: [], orphans: [] });
    }
    const bundle = fastighetStorage.exportBackup();
    return res.json({
      dbConnected: true,
      folders: listAttachmentFolders(),
      records: listAttachmentRecords(),
      orphans: detectAttachmentOrphans(bundle),
    });
  });

  app.post('/api/admin/attachments/folders', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    try {
      const folder = createAttachmentFolder(String(req.body?.name || ''));
      return res.status(201).json({ ok: true, folder });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte skapa mapp.' });
    }
  });

  app.patch('/api/admin/attachments/folders/:name', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    try {
      const result = renameAttachmentFolder(req.params.name, String(req.body?.newName || ''), actor);
      return res.json({ ok: true, ...result });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte byta namn på mappen.' });
    }
  });

  app.delete('/api/admin/attachments/folders/:name', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    try {
      const moveToFolder = typeof req.body?.moveToFolder === 'string' && req.body.moveToFolder.trim()
        ? req.body.moveToFolder.trim()
        : typeof req.query.moveToFolder === 'string' && req.query.moveToFolder.trim()
          ? req.query.moveToFolder.trim()
          : undefined;
      const result = deleteAttachmentFolder(req.params.name, moveToFolder, actor);
      return res.json({ ok: true, ...result });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte radera mappen.' });
    }
  });

  app.post('/api/admin/attachments/move', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    try {
      const record = moveAttachmentFile(String(req.body?.fileId || ''), String(req.body?.targetFolder || ''), actor);
      return res.json({ ok: true, record });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte flytta bilagan.' });
    }
  });

  app.post('/api/admin/attachments/register-unindexed', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    try {
      const record = registerUnindexedDiskFile(
        String(req.body?.relativePath || ''),
        String(req.body?.entityType || ''),
        String(req.body?.entityId || ''),
        actor
      );
      return res.status(201).json({ ok: true, record });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte registrera filen.' });
    }
  });

  app.post('/api/admin/attachments/delete-orphan', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    try {
      const result = deleteAttachmentOrphan({
        fileId: typeof req.body?.fileId === 'string' ? req.body.fileId : undefined,
        relativePath: typeof req.body?.relativePath === 'string' ? req.body.relativePath : undefined,
        deleteFileOnDisk: Boolean(req.body?.deleteFileOnDisk),
      });
      return res.json({ ok: true, ...result });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte ta bort orphan-posten.' });
    }
  });

  app.post('/api/admin/attachments/reassign', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId.trim() : '';
    const attachmentId = typeof req.body?.attachmentId === 'string' ? req.body.attachmentId.trim() : '';
    const targetFolder = typeof req.body?.targetFolder === 'string' ? req.body.targetFolder.trim() : undefined;
    const entityType = typeof req.body?.entityType === 'string' ? req.body.entityType.trim() : 'property';
    const entityId = typeof req.body?.entityId === 'string' ? req.body.entityId.trim() : undefined;

    try {
      let updatedRecord = null;
      if (fileId) {
        updatedRecord = reassignAttachmentRecord({
          fileId,
          targetFolder,
          entityType,
          entityId,
          actor,
        });
      }
      // Keep matching WorkspaceAttachment record(s) synchronized
      const allAtts = fastighetStorage.getAttachments();
      const matchedAtts = allAtts.filter(
        (a) =>
          (attachmentId && a.id === attachmentId) ||
          (fileId && (a.registryFileId === fileId || (a.url && a.url.includes(`/api/attachments/files/${encodeURIComponent(fileId)}`))))
      );
      let updatedAttachment = null;
      for (const att of matchedAtts) {
        const nextFolder = updatedRecord?.folder || targetFolder || att.categoryFolder || 'ovrigt';
        const nextParentId = entityId !== undefined ? entityId : att.parentId;
        updatedAttachment = fastighetStorage.updateAttachment(att.id, {
          parentId: nextParentId,
          projectId: att.projectId && storage.getAllProjects().some(p=>p.id===att.projectId && p.propertyId===nextParentId)?att.projectId:undefined,
          categoryFolder: nextFolder,
          folderPath: `/${nextFolder}`,
          ...(updatedRecord ? { relativePath: updatedRecord.relativePath } : {}),
        });
      }
      if (matchedAtts.length === 0 && updatedRecord && updatedRecord.entityType === 'property' && updatedRecord.entityId) {
        updatedAttachment = fastighetStorage.createAttachment(
          {
            scope: 'property',
            parentId: updatedRecord.entityId,
            folderPath: `/${updatedRecord.folder}`,
            isFolder: false,
            title: updatedRecord.fileName,
            fileName: updatedRecord.fileName,
            mimeType: updatedRecord.mimeType,
            fileSizeBytes: updatedRecord.sizeBytes,
            type: 'link',
            linkMode: updatedRecord.linkMode,
            registryFileId: updatedRecord.fileId,
            categoryFolder: updatedRecord.folder,
            relativePath: updatedRecord.relativePath,
            url: `/api/attachments/files/${encodeURIComponent(updatedRecord.fileId)}`,
          },
          actor
        );
      }
      if (matchedAtts.length > 0 || updatedAttachment) {
        saveLocalDb(fastighetStorage.exportBackup());
      }
      return res.json({ ok: true, record: updatedRecord, attachment: updatedAttachment });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte ändra kopplingen.' });
    }
  });

  app.post('/api/admin/attachments/unlink', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId.trim() : '';
    const attachmentId = typeof req.body?.attachmentId === 'string' ? req.body.attachmentId.trim() : '';
    try {
      let removedRecord = false;
      if (fileId) {
        // Safe unlink: never deletes or modifies the user's source file on disk.
        removedRecord = unlinkAttachmentRecord(fileId).removedRecord;
      }
      const allAtts = fastighetStorage.getAttachments();
      let removedAttachments = 0;
      for (const att of allAtts) {
        if (
          (attachmentId && att.id === attachmentId) ||
          (fileId && (att.registryFileId === fileId || (att.url && att.url.includes(`/api/attachments/files/${encodeURIComponent(fileId)}`))))
        ) {
          if (fastighetStorage.deleteAttachment(att.id)) removedAttachments += 1;
        }
      }
      if (removedAttachments > 0) saveLocalDb(fastighetStorage.exportBackup());
      return res.json({ ok: true, removedRecord, removedAttachments });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte ta bort kopplingen.' });
    }
  });

  // --- Local Folder Document Linker & Smart OCR Import ---
  // The index is derived, per-user and outside the synchronized database. The live
  // document register, not the index, is always the authority for access and links.
  const readableKnowledgeRecords = () => {
    const archivedFiles = new Set(fastighetStorage.getPropDocs().filter(d => d.archived || d.current === false).map(d => d.fileId).filter(Boolean));
    return listAttachmentRecords().filter(r => r.entityType === 'property' && !archivedFiles.has(r.fileId) &&
      Boolean(storage.getPropertyById(r.entityId)) && !storage.getPropertyById(r.entityId)?.archived);
  };
  const openKnowledge = (req: Request, res: Response): LocalKnowledge | null => {
    if (!requirePerm(req, res, 'properties', 'read')) return null;
    const user = getRequestUser(req);
    const root = sqliteRoot();
    if (!user || !root || !localFirstRunAllowed(req) || isLocalDbDetached()) {
      res.status(403).json({ error: 'Kunskapsbanken kräver inloggad, ansluten lokal SQLite.' }); return null;
    }
    res.setHeader('Cache-Control', 'no-store');
    return new LocalKnowledge(path.join(knowledgeDirectory(root, user.id), 'knowledge.sqlite'));
  };

  app.get('/api/admin/knowledge/pending', (req: Request, res: Response) => {
    let index: LocalKnowledge | null = null;
    try {
      index = openKnowledge(req, res);
      if (!index) return;
      const records = readableKnowledgeRecords();
      const versions = index.versions();
      const valid = new Set<string>();
      const pending = [];
      let current = 0;
      for (const record of records) {
        const versionKey = knowledgeAttachmentVersion(record);
        if (!versionKey) continue;
        valid.add(record.fileId);
        if (versions.get(record.fileId)?.versionKey === versionKey) { current++; continue; }
        if (pending.length < 50) pending.push({fileId: record.fileId, relativePath: record.relativePath,
          fileName: record.fileName, mimeType: record.mimeType, versionKey});
      }
      index.prune(valid);
      return res.json({pending, current, total: valid.size});
    } catch { return res.status(400).json({error: 'Indexstatus kunde inte läsas.'}); }
    finally { index?.close(); }
  });

  app.get('/api/admin/knowledge/file/:fileId', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    if (!localFirstRunAllowed(req) || !sqliteMode || isLocalDbDetached()) return res.sendStatus(403);
    const record = readableKnowledgeRecords().find(r => r.fileId === req.params.fileId);
    const versionKey = record && knowledgeAttachmentVersion(record);
    if (!record || !versionKey) return res.sendStatus(404);
    const found = readAttachmentBinary(record.fileId);
    if (!found) return res.sendStatus(404);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/octet-stream');
    return res.send(found.buffer);
  });

  app.post('/api/admin/knowledge/index', (req: Request, res: Response) => {
    let index: LocalKnowledge | null = null;
    try {
      index = openKnowledge(req, res);
      if (!index) return;
      const { relativePath, fileId, hash, text } = req.body || {};
      if ((typeof relativePath !== 'string' && typeof fileId !== 'string') || typeof hash !== 'string' ||
          typeof text !== 'string' || text.length > 2000000 || !text.trim()) {
        return res.status(400).json({ error: 'Ogiltigt indexunderlag.' });
      }
      const record = readableKnowledgeRecords().find(r => fileId ? r.fileId === fileId : r.relativePath === relativePath);
      if (!record) return res.status(400).json({ error: 'Dokumentet måste vara kopplat till en aktiv fastighet.' });
      const versionKey = knowledgeAttachmentVersion(record);
      const current = versionKey && readAttachmentBinary(record.fileId);
      if (!current || hashContent(current.buffer) !== hash || knowledgeAttachmentVersion(record) !== versionKey) {
        return res.status(409).json({ error: 'Originalet har ändrats. Analysera på nytt.' });
      }
      index.put({fileId: record.fileId, hash, name: record.fileName, propertyId: record.entityId,
        category: record.folder, text, versionKey: versionKey!});
      return res.json({ok: true});
    } catch { return res.status(400).json({error: 'Det lokala indexet kunde inte uppdateras.'}); }
    finally { index?.close(); }
  });

  app.get('/api/admin/knowledge/search', (req: Request, res: Response) => {
    let index: LocalKnowledge | null = null;
    try {
      index = openKnowledge(req, res);
      if (!index) return;
      const records = new Map(readableKnowledgeRecords().map(r => [r.fileId, r]));
      index.prune(new Set(records.keys()));
      const hits = [];
      const question = typeof req.query.q === 'string' ? req.query.q.slice(0, 500) : '';
      for (const hit of index.search(question)) {
        const record = records.get(hit.fileId);
        if (!record || record.entityId !== hit.propertyId || record.folder !== hit.category || !knowledgeAttachmentVersion(record)) continue;
        const current = readAttachmentBinary(record.fileId);
        if (!current || hashContent(current.buffer) !== hit.hash) { index.remove(hit.fileId); continue; }
        hits.push({...hit, relativePath: record.relativePath});
        if (hits.length >= 10) break;
      }
      return res.json({hits, registerHits: []});
    } catch { return res.status(400).json({error: 'Det lokala indexet kunde inte läsas.'}); }
    finally { index?.close(); }
  });

  // Unlinked file previews are only authorized after the same authenticated user
  // enumerated that file in the import flow. Arbitrary paths are not accepted.
  const importPreviewPaths = new Map<string, Set<string>>();
  const importScanFolders = new Map<string, string>();
  const importVersions = new Map<string, Map<string,string>>();
  const importProperties = () => {
    const aliases = new Map<string,string[]>();
    for(const o of fastighetStorage.getOccupancies()) if(!o.archived) aliases.set(o.propertyId,[...(aliases.get(o.propertyId)||[]),o.name]);
    return storage.getAllProperties().filter(p=>!p.archived).map(p=>({...p,aliases:aliases.get(p.id)||[]}));
  };
  app.get('/api/admin/knowledge/watched-folders', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    let index: LocalKnowledge | null = null;
    try { index = openKnowledge(req,res); if (!index) return; return res.json(index.watchedFolders()); }
    catch {return res.status(400).json({error:'Kunde inte läsa bevakningar.'});}
    finally {index?.close();}
  });
  app.post('/api/admin/knowledge/forget-folder', (req: Request, res: Response) => {
    if (!requirePerm(req,res,'properties','edit')) return;
    let index: LocalKnowledge | null = null;
    try {index=openKnowledge(req,res);if(!index)return; index.forgetFolder(String(req.body?.path || '')); return res.json({ok:true});}
    catch {return res.status(400).json({error:'Bevakning kunde inte tas bort.'});}
    finally {index?.close();}
  });
  // Restrict background scans to folders explicitly selected in the import flow.
  app.get('/api/admin/knowledge/watch-status', (req: Request,res: Response) => {
    if (!requirePerm(req,res,'properties','edit')) return;
    let index: LocalKnowledge | null = null;
    try {
      index=openKnowledge(req,res);if(!index)return;
      const status = index.watchedFolders().map(folder=>{
        try {
          const result = scanLocalFolderForDocuments({folderPath:folder.path,includeSubfolders:Boolean(folder.recursive),maxFiles:5000});
          return {path:folder.path,newCount:result.files.filter(f=>!f.alreadyLinked && !ignoredImportRule(f.relativePath,index!.ignoredImports())).length,truncated:result.truncated};
        } catch {return {path:folder.path,newCount:0,unavailable:true};}
      });
      return res.json(status);
    } catch {return res.status(400).json({error:'Bevakning kunde inte läsas.'});}
    finally {index?.close();}
  });

  app.post('/api/admin/knowledge/import-ignore', (req,res)=>{
    if(!requirePerm(req,res,'properties','edit')) return;
    const actor=getRequestUser(req);
    const {relativePath,folder,ignored}=req.body||{};
    if(!actor || typeof relativePath!=='string' || typeof ignored!=='boolean' || !importPreviewPaths.get(actor.id)?.has(relativePath)) return res.sendStatus(400);
    const key=folder===true?documentParent(relativePath):relativePath;
    if(!key) return res.status(400).json({error:'Ingen undermapp att ignorera.'});
    let index:LocalKnowledge|null=null;
    try{index=openKnowledge(req,res);if(!index)return;index.setImportIgnored(key,folder===true,ignored);return res.json({ok:true,rules:index.ignoredImports()});}
    finally{index?.close();}
  });

  app.post('/api/admin/knowledge/propose', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (!localFirstRunAllowed(req)) return res.sendStatus(403);
    const user = getRequestUser(req);
    const {fileName, relativePath, extractedText, propertyId, category, hash, textSource, mimeType} = req.body || {};
    if (!user || typeof fileName !== 'string' || typeof extractedText !== 'string' ||
      extractedText.length > 2000000 || !importPreviewPaths.get(user.id)?.has(relativePath)) return res.sendStatus(400);
    const property = storage.getPropertyById(String(propertyId || ''));
    const version=importVersions.get(user.id)?.get(relativePath);
    if(version && typeof hash==='string' && /^[a-f0-9]{64}$/.test(hash) && extractedText.trim()) {
      let index:LocalKnowledge|null=null;
      try{index=openKnowledge(req,res);if(!index)return;index.saveImportCache(relativePath,version,hash,extractedText,textSource==='ocr'?'ocr':'pdf_text');}
      finally{index?.close();}
    }
    const match = matchDocumentToPropertyAndCategory({fileName,relativePath,mimeType:String(mimeType||''),extractedText,textSource:textSource==='ocr'?'ocr':'pdf_text',properties:importProperties()});
    const context=proposeDocumentContext({fileName,relativePath,extractedText,propertyId:match.propertyId || String(propertyId||''),projects:canAccess(user,'projects','read')?storage.getAllProjects().filter(p=>!p.archived):[]});
    return res.json({...proposeDocumentMetadata({
      fileName, extractedText, property: property?.name, owner: property?.landlord, category: String(category || 'ovrigt'),
      occupancies: fastighetStorage.getOccupancies().filter(o => !o.archived && o.propertyId === propertyId).map(o => o.name),
      projects: canAccess(user,'projects','read') ? storage.getAllProjects().filter(p => !p.archived).map(p=>p.name) : [],
      suppliers: canAccess(user,'economy','read') ? fastighetStorage.getSuppliers().filter(s=>!s.archived).map(s=>s.company) : [],
    }),match,...context});
  });

  app.post('/api/admin/document-import/pick-folder', async (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (!localFirstRunAllowed(req)) return res.status(403).json({ error: 'Mappväljaren kräver att Fastighetssystem körs lokalt.' });
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    res.setHeader('Cache-Control', 'no-store');
    const controller = new AbortController();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.once('close', onClose);
    try {
      const folderPath = await pickNativeFolder(controller.signal);
      if (!res.destroyed) return res.json({ ok: true, folderPath });
    } catch {
      if (!res.destroyed) return res.status(400).json({ error: 'Systemets mappväljare kunde inte öppnas. Använd Välj mapp i Fastighetssystem.' });
    } finally { res.off('close', onClose); }
  });

  app.get('/api/admin/document-import/browse-folders', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (!localFirstRunAllowed(req)) return res.status(403).json({error: 'Mappbläddraren kräver lokal FASTIGHETSSYSTEM-drift.'});
    res.setHeader('Cache-Control', 'no-store');
    try {
      const requestedPath = typeof req.query.path === 'string' ? req.query.path : undefined;
      return res.json({ ok: true, ...browseLocalFolders(requestedPath) });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte läsa mappen.' });
    }
  });

  app.post('/api/admin/document-import/scan', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    try {
      const actor = getRequestUser(req);
      if (!actor || !localFirstRunAllowed(req)) return res.sendStatus(403);
      const folderPath = typeof req.body?.folderPath === 'string' ? req.body.folderPath : '.';
      const offset = Number.isSafeInteger(req.body?.offset) && req.body.offset >= 0 ? req.body.offset : 0;
      if (offset > 0 && importScanFolders.get(actor.id) !== folderPath) return res.sendStatus(409);
      const includeSubfolders = req.body?.includeSubfolders !== false;
      const scanResult = scanLocalFolderForDocuments({ folderPath, includeSubfolders, offset });
      if (offset === 0) {
        importScanFolders.set(actor.id, folderPath);
        importPreviewPaths.set(actor.id, new Set());
        importVersions.set(actor.id,new Map());
        if (sqliteMode) {
          const localIndex = openKnowledge(req,res);
          if (!localIndex) return;
          try { localIndex.watchFolder(scanResult.scannedDir, includeSubfolders); } finally { localIndex.close(); }
        }
      }
      const paths = importPreviewPaths.get(actor.id)!;
      for (const file of scanResult.files) { paths.add(file.relativePath); importVersions.get(actor.id)?.set(file.relativePath,importFileVersion(file));}
      const properties = importProperties();
      const availableProjects=canAccess(actor,'projects','read') ? storage.getAllProjects().filter(p=>!p.archived) : [];
      const scannedAttachments=fastighetStorage.getAttachments('property');
      let scanIndex:LocalKnowledge|null=null;
      const ignoredRules = sqliteMode ? (()=>{scanIndex=openKnowledge(req,res);return scanIndex?.ignoredImports()||[];})() : [];
      if (sqliteMode && !scanIndex) return;
      const previousLinks = new Map(listAttachmentRecords().filter(r => r.linkMode === 'linked' && r.entityType === 'property').map(r => [r.relativePath, r]));
      const folderRules = indexNewFileRules(previousLinks.values());
      const propertyById = new Map(properties.map(p => [p.id, p]));
      const attachmentByFile = new Map<string, typeof scannedAttachments[number]>();
      for (const attachment of scannedAttachments) {
        const id = attachment.registryFileId;
        if (id && !attachmentByFile.has(id)) attachmentByFile.set(id, attachment);
      }
      const matchedFiles = scanResult.files.map((file) => {
        const ruleIgnored=ignoredImportRule(file.relativePath,ignoredRules);
        const cached=(scanIndex as LocalKnowledge|null)?.importCache(file.relativePath,importFileVersion(file));
        const match = matchDocumentToPropertyAndCategory({
          relativePath: file.relativePath,
          fileName: file.fileName,
          mimeType: file.mimeType,
          extractedText:cached?.text,textSource:cached?.source,
          properties,
        });
        const approved = previousLinks.get(file.relativePath);
        const property = approved && propertyById.get(approved.entityId);
        if (approved && property) {
          const suggestedId=match.propertyId;
          const conflict=Boolean(suggestedId && suggestedId!==property.id);
          match.classification=conflict?'review':'exact';
          match.propertyId = property.id;
          match.propertyName = property.name;
          match.propertyReason = conflict ? 'Befintlig koppling skiljer sig från nytt förslag – granska.' : 'Befintlig godkänd dokumentkoppling.';
          match.propertyConfidence = 'high';
          if ((DOCUMENT_CATEGORIES as readonly string[]).includes(approved.folder)) {
            match.category = approved.folder as typeof match.category;
            match.categoryReason = 'Befintlig godkänd klassificering.';
            match.categoryConfidence = 'high';
          }
        }
        if (!approved && match.classification !== 'exact') {
          const rule = folderRules.get(documentParent(file.relativePath));
          const learnedProperty = rule && propertyById.get(rule.propertyId);
          if (rule && learnedProperty && (!match.propertyId || match.propertyId === rule.propertyId)) {
            match.propertyId = learnedProperty.id;
            match.propertyName = learnedProperty.name;
            if (rule.category && match.category === 'ovrigt') match.category = rule.category;
            match.propertyReason = `Godkänt mappmönster: ${rule.count} tidigare länkar (${rule.evidence.join(', ')}).`;
            if (rule.category && match.category === rule.category) match.categoryReason = 'Samma kategori i tidigare godkända dokument.';
            match.classification = 'review';
          }
        }
        const attached=file.existingFileId ? attachmentByFile.get(file.existingFileId) : undefined;
        const context=proposeDocumentContext({...file,extractedText:cached?.text,propertyId:match.propertyId,projects:availableProjects});
        return { ...file, match, ignored: Boolean(ruleIgnored), ignoredFolder: Boolean(ruleIgnored?.folder), cached: Boolean(cached),
          projectId: attached?.projectId || context.projectId, projectReason: context.projectReason, technicalArea: attached?.technicalArea || context.technicalArea };
      });
      (scanIndex as LocalKnowledge|null)?.close();
      return res.json({
        ok: true,
        baseRoot: scanResult.baseRoot,
        scannedDir: scanResult.scannedDir,
        truncated: scanResult.truncated,
        nextOffset: scanResult.nextOffset,
        files: matchedFiles, projects: availableProjects.map(({id,name,propertyId,projectNumber})=>({id,name,propertyId,projectNumber})),
      });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte skanna mappen.' });
    }
  });

  app.get('/api/admin/document-import/preview-file', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    const rawPath = typeof req.query.relativePath === 'string' ? req.query.relativePath : '';
    const user = getRequestUser(req);
    if (!user || !localFirstRunAllowed(req)) return res.sendStatus(403);
    const approved = readableKnowledgeRecords().some(r => r.relativePath === rawPath);
    if (!approved && !(canAccess(user, 'properties', 'edit') && importPreviewPaths.get(user.id)?.has(rawPath))) return res.sendStatus(403);
    const found = readExternalPreviewFile(rawPath);
    if (!found) return res.status(404).json({ error: 'Filen hittades inte eller kan inte förhandsgranskas.' });
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', found.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${found.fileName.replace(/"/g, '')}"`);
    return res.send(found.buffer);
  });

  app.post('/api/admin/document-import/link', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (isLocalDbDetached()) return res.status(409).json({ error: 'Ingen databas är ansluten.' });
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const actor = auth.user?.name || auth.user?.email || 'Admin';
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      return res.status(400).json({ error: 'Välj minst en fil att länka.' });
    }
    try {
      // Validate the entire batch before performing the first write.
      for (const item of items) {
        if (!item || typeof item.relativePath !== 'string' || typeof item.propertyId !== 'string' ||
            !auth.user || !importPreviewPaths.get(auth.user.id)?.has(item.relativePath) ||
            !storage.getPropertyById(item.propertyId) || storage.getPropertyById(item.propertyId)?.archived ||
            !(DOCUMENT_CATEGORIES as readonly string[]).includes(item.category) ||
            (item.projectId && (!canAccess(auth.user,'projects','edit') || !storage.getAllProjects().some(p=>p.id===item.projectId && p.propertyId===item.propertyId && !p.archived)))) {
          return res.status(400).json({error: 'En fil saknar godkänd skanning eller aktiv fastighet.'});
        }
      }
      const records = [];
      const existingAtts = fastighetStorage.getAttachments();
      for (const item of items) {
        const relativePath = typeof item?.relativePath === 'string' ? item.relativePath.trim() : '';
        const propertyId = typeof item?.propertyId === 'string' ? item.propertyId.trim() : '';
        const category = typeof item?.category === 'string' && item.category.trim() ? item.category.trim() : 'ovrigt';
        if (!relativePath || !propertyId) continue;
        if (!requireKnownProperty(res, propertyId, 'Dokumentet')) return;
        if (!auth.user || !importPreviewPaths.get(auth.user.id)?.has(relativePath)) return res.status(403).json({error: 'Skanna mappen innan dokument länkas.'});

        const record = linkExternalFile({
          filePath: relativePath,
          folder: category,
          entityType: 'property',
          entityId: propertyId,
          actor,
        });
        records.push(record);

        const url = `/api/attachments/files/${encodeURIComponent(record.fileId)}`;
        const existingAtt = existingAtts.find(
          (a) => a.scope==='property' && (a.registryFileId === record.fileId || (a.linkMode === 'linked' && a.relativePath === record.relativePath))
        );
        if (existingAtt) {
          fastighetStorage.updateAttachment(existingAtt.id, {
            parentId: propertyId,
            projectId: item.projectId || undefined,
            technicalArea: typeof item.technicalArea==='string'?item.technicalArea.slice(0,120):undefined,
            folderPath: `/${record.folder}`,
            categoryFolder: record.folder,
            relativePath: record.relativePath,
            linkMode: 'linked',
            registryFileId: record.fileId,
            url,
            fileName: record.fileName,
            title: typeof item?.title === 'string' && item.title.trim() ? item.title.trim() : record.fileName,
            mimeType: record.mimeType,
            fileSizeBytes: record.sizeBytes,
          });
        } else {
          const created = fastighetStorage.createAttachment(
            {
              scope: 'property',
              parentId: propertyId,
              projectId: item.projectId || undefined,
              technicalArea: typeof item.technicalArea==='string'?item.technicalArea.slice(0,120):undefined,
              folderPath: `/${record.folder}`,
              isFolder: false,
              title: typeof item?.title === 'string' && item.title.trim() ? item.title.trim() : record.fileName,
              fileName: record.fileName,
              mimeType: record.mimeType,
              fileSizeBytes: record.sizeBytes,
              type: 'link',
              linkMode: 'linked',
              registryFileId: record.fileId,
              categoryFolder: record.folder,
              relativePath: record.relativePath,
              url,
            },
            actor
          );
          existingAtts.unshift(created);
        }
      }
      let indexedCount=0;
      if(sqliteMode && auth.user) {
        let index:LocalKnowledge|null=null;
        try {
          index=openKnowledge(req,res);
          if(index) for(const record of records) {
            const cache=index.importCache(record.relativePath,importVersions.get(auth.user.id)?.get(record.relativePath)||'');
            if(!cache) continue;
            const version=knowledgeAttachmentVersion(record);
            const bytes=version && readAttachmentBinary(record.fileId);
            if(bytes && hashContent(bytes.buffer)===cache.hash && knowledgeAttachmentVersion(record)===version) {
              index.put({fileId:record.fileId,hash:cache.hash,name:record.fileName,propertyId:record.entityId,category:record.folder,text:cache.text,versionKey:version!});indexedCount++;
            }
          }
        } catch { /* linked file remains available; background indexing retries */ }
        finally {index?.close();}
      }
      if (records.length > 0) saveLocalDb(fastighetStorage.exportBackup());
      return res.status(201).json({ ok: true, linkedCount: records.length, indexedCount, records });
    } catch (error) {
      return res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte länka filerna.' });
    }
  });

  app.get('/api/db-status', (_req: Request, res: Response) => {
    const status = getLocalDbStatus();
    res.json({
      ...status,
      propertyCount: isLocalDbDetached() ? 0 : storage.getAllProperties().length,
    });
  });

  // --- Properties API ---
  app.get('/api/properties', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    res.json(storage.getAllProperties());
  });

  app.get('/api/properties/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    const prop = storage.getPropertyById(req.params.id);
    if (!prop) {
      return res.status(404).json({ error: 'Fastighet hittades inte' });
    }
    res.json(prop);
  });

  app.post('/api/properties', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return res.status(400).json({ error: 'Fastighetsnamn krävs.' });
    }
    if (name.length > 500 || (typeof body.address === 'string' && body.address.length > 2000)) {
      return res.status(400).json({ error: 'Namn eller adress överskrider tillåten längd.' });
    }
    if (body.areaSqm !== undefined && (!Number.isFinite(Number(body.areaSqm)) || Number(body.areaSqm) < 0)) {
      return res.status(400).json({ error: 'Yta (kvm) får inte vara negativ eller ogiltig.' });
    }
    if (body.annualRent !== undefined && (!Number.isFinite(Number(body.annualRent)) || Number(body.annualRent) < 0)) {
      return res.status(400).json({ error: 'Årshyra får inte vara negativ eller ogiltig.' });
    }
    try {
      const designationError = designationForWrite(body);
      if (designationError) return res.status(422).json({ error: designationError });
      const newProp = storage.createProperty({ ...body, name });
      const actor = getRequestUser(req)?.name || 'Öppen användare (ej inloggad)';
      fastighetStorage.appendPropertyLog(
        newProp.id,
        actor,
        `Lokal tillagd: ${newProp.objectNo ? `${newProp.objectNo} · ` : ''}${newProp.name}${newProp.address ? ` (${newProp.address})` : ''}`
      );
      fastighetStorage.checkExpiryNotifications();
      res.status(201).json(newProp);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Kunde inte skapa lokalen.' });
    }
  });

  // Vad som hör till fastigheten (förhandsvisning inför borttagning)
  app.get('/api/properties/:id/links', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    if (!storage.getPropertyById(req.params.id)) return res.status(404).json({ error: 'Fastighet hittades inte' });
    res.json(fastighetStorage.getPropertyLinkCounts(req.params.id));
  });

  // Fastigheten är kärnan: allt kopplat flyttas till en annan fastighet eller tas bort med den (sparas alltid i historiken)
  app.delete('/api/properties/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const user = getRequestUser(req);
    const mode = req.body?.mode;
    if (mode !== 'move' && mode !== 'delete') {
      return res.status(400).json({ error: 'Ange om kopplade poster ska flyttas eller tas bort.' });
    }
    try {
      const result = fastighetStorage.removeProperty(
        req.params.id,
        mode,
        req.body?.targetId,
        user?.name || 'Öppen användare (ej inloggad)'
      );
      res.json({ success: true, ...result });
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Kunde inte ta bort fastigheten.' });
    }
  });

  app.put('/api/properties/:id', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    const body = req.body || {};
    const bodyKeys = Object.keys(body).filter(
      (k) => k !== 'expectedUpdatedAt' && k !== 'forceOverwrite'
    );
    const sbaOnlyKeys = new Set([
      'sbaResponsible',
      'sbaContact',
      'sbaLastCheck',
      'sbaNextCheck',
      'sbaNote',
    ]);
    const isSbaOnlyUpdate =
      bodyKeys.length > 0 && bodyKeys.every((key) => sbaOnlyKeys.has(key));
    if (user) {
      const canEditProps = canAccess(user, 'properties', 'edit');
      const canEditSba = isSbaOnlyUpdate && canAccess(user, 'passage', 'edit');
      if (!canEditProps && !canEditSba) {
        return res.status(403).json({
          error: `Behörighet saknas (properties: edit) för rollen ${user.role}.`,
        });
      }
    }
    if (body.areaSqm !== undefined && (!Number.isFinite(Number(body.areaSqm)) || Number(body.areaSqm) < 0)) {
      return res.status(400).json({ error: 'Yta (kvm) får inte vara negativ eller ogiltig.' });
    }
    if (body.annualRent !== undefined && (!Number.isFinite(Number(body.annualRent)) || Number(body.annualRent) < 0)) {
      return res.status(400).json({ error: 'Årshyra får inte vara negativ eller ogiltig.' });
    }
    try {
      const before = storage.getPropertyById(req.params.id);
      if (!before) {
        return res.status(404).json({ error: 'Fastighet hittades inte' });
      }
      const expectedUpdatedAt = body.expectedUpdatedAt;
      const forceOverwrite = Boolean(body.forceOverwrite);
      const currentUpdatedAt = before.updatedAt ?? before.createdAt ?? '';
      if ((expectedUpdatedAt !== undefined && expectedUpdatedAt !== currentUpdatedAt) &&
          (sqliteMode || !forceOverwrite)) {
        return res.status(409).json({
          error: 'Fastigheten har ändrats av en annan användare sedan du öppnade den.',
          conflict: true,
          latest: before,
        });
      }
      const cleanUpdates = { ...body };
      delete cleanUpdates.expectedUpdatedAt;
      delete cleanUpdates.forceOverwrite;
      const designationError = designationForWrite(cleanUpdates, before);
      if (designationError) return res.status(422).json({ error: designationError });
      cleanUpdates.updatedBy = getRequestUser(req)?.name || 'Admin';
      cleanUpdates.updatedAt = new Date(Math.max(Date.now(), Number.isFinite(Date.parse(currentUpdatedAt || '')) ? Date.parse(currentUpdatedAt || '') + 1 : 0)).toISOString();
      const beforeSnapshot = { ...before };
      const updated = storage.updateProperty(req.params.id, cleanUpdates);
      if (!updated) {
        return res.status(404).json({ error: 'Fastighet hittades inte' });
      }
      if (beforeSnapshot) {
        const changes = describePropertyChanges(beforeSnapshot, updated);
        if (changes.length > 0) {
          const actor = getRequestUser(req)?.name || 'Öppen användare (ej inloggad)';
          fastighetStorage.appendPropertyLog(updated.id, actor, changes.join(' · '));
        }
      }
      fastighetStorage.checkExpiryNotifications();
      res.json(updated);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Kunde inte spara lokalen.' });
    }
  });

  // --- Lokaldokument (Property Docs API) ---
  app.get('/api/properties/:id/docs', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    res.json(fastighetStorage.getPropDocs(req.params.id));
  });

  app.get('/api/propdocs', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    const propertyId = req.query.propertyId as string | undefined;
    res.json(fastighetStorage.getPropDocs(propertyId));
  });

  app.post('/api/properties/:id/docs', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (!requireKnownProperty(res, req.params.id, 'Dokumentet')) return;
    const docTitle = String(req.body?.title || req.body?.fileName || '').trim();
    if (!docTitle) {
      return res.status(400).json({ error: 'Dokumenttitel eller filnamn krävs.' });
    }
    const actor = getRequestUser(req)?.name || req.body?.createdBy || 'Lokalsamordnare';
    try {
      const {reviewedBoundaries,...data} = req.body ?? {};
      const reviewed = checkedScannedBoundaries(reviewedBoundaries,req.params.id,fastighetStorage.getBoundaries(req.params.id));
      if (reviewed.length && ((data.kind !== 'Hyresavtal' && data.kind !== 'Gränsdragningslista') || !data.fileId)) {
        return res.status(400).json({error:'Välj ett skannat avtal eller en gränsdragningslista för ansvarspunkterna.'});
      }
      const props = { ...data, title: docTitle };
      if (reviewedBoundaries !== undefined) {
        const created = fastighetStorage.saveScannedContract(req.params.id, props, reviewed, actor,
          () => saveLocalDb(fastighetStorage.exportBackup(),false,true));
        if (!created) return res.status(409).json({error:'Avtalet sparades inte. Databasfilen har ändrats eller är inte skrivbar. Läs in databasen på nytt och försök igen.'});
        return res.status(201).json(created);
      }
      res.status(201).json(fastighetStorage.createPropDoc(req.params.id, props, actor));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte spara dokumentet.' });
    }
  });

  app.patch('/api/propdocs/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const actor = getRequestUser(req)?.name || 'Lokalsamordnare';
    try {
      const updated = fastighetStorage.updatePropDoc(req.params.id, req.body, actor);
      if (!updated) return res.status(404).json({ error: 'Dokument hittades inte' });
      res.json(updated);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte spara dokumentet.' });
    }
  });

  app.delete('/api/propdocs/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const actor = getRequestUser(req)?.name || 'Lokalsamordnare';
    const archived = fastighetStorage.archivePropDoc(req.params.id, actor);
    if (!archived) return res.status(404).json({ error: 'Dokument hittades inte' });
    res.json(archived);
  });

  function purgeArchivedDocuments(propertyId: string, ids: string[], res: Response) {
    try {
      if (!fastighetStorage.purgeArchivedPropDocs(propertyId, ids, () => saveLocalDb(fastighetStorage.exportBackup(), true))) {
        return res.status(409).json({ error: 'Inget raderades. Databasfilen har ändrats, eller så gick det inte att ta en säkerhetskopia och spara. Ladda om innan du försöker igen.' });
      }
      return res.json({ success: true, removedIds: ids });
    } catch (error) {
      return res.status(409).json({ error: (error as Error).message });
    }
  }

  app.get('/api/admin/archive', (req,res) => {
    if (!requireAdmin(req,res)) return;
    const properties=storage.getAllProperties();
    const syncEnabled = oneDriveSync.getConfig().enabled;
    const syncStatus = syncEnabled ? oneDriveSync.getStatus() : null;
    const syncConflictCount = syncStatus?.conflictCount ?? 0;
    let syncBlockReason: string | null = null;
    if (syncEnabled) {
      if (!syncStatus?.syncDirReady || !oneDriveSync.getConfig().syncDir) {
        syncBlockReason = 'OneDrive-synkmappen är inte tillgänglig just nu. Återanslut synkmappen innan permanent rensning.';
      } else if (syncConflictCount > 0) {
        syncBlockReason = `Det finns ${syncConflictCount} olöst${syncConflictCount === 1 ? '' : 'a'} synkkonflikt${syncConflictCount === 1 ? '' : 'er'}. Lös dem under Databas & Synk innan permanent rensning.`;
      }
    }
    return res.json({
      properties:properties.filter(p=>p.archived).map(p=>({id:p.id,name:p.name,objectNo:p.objectNo,address:p.address,archivedAt:p.archivedAt})),
      occupancies:fastighetStorage.getOccupancies().filter(o=>o.archived).map(o=>({id:o.id,name:o.name,propertyId:o.propertyId,address:properties.find(p=>p.id===o.propertyId)?.address||'',archivedAt:o.archivedAt})),
      syncEnabled,
      syncReady: !syncEnabled || !syncBlockReason,
      syncConflictCount,
      syncBlockReason,
    });
  });
  app.post('/api/admin/archive/action', async (req,res) => {
    const actor=requireAdmin(req,res);
    if (!actor) return;
    const {action,propertyIds=[],occupancyIds=[],confirmation}=req.body||{};
    const valid=(ids:unknown):ids is string[]=>Array.isArray(ids)&&ids.length<=5000&&ids.every(id=>typeof id==='string'&&id.length>0&&id.length<=200)&&new Set(ids).size===ids.length;
    if (!['restore','purge'].includes(action)||!valid(propertyIds)||!valid(occupancyIds)||!propertyIds.length&&!occupancyIds.length || confirmation!==(action==='purge'?'RENSA':'ÅTERSTÄLL')) return res.status(400).json({error:'Ogiltigt urval eller bekräftelse.'});

    const syncEnabled = oneDriveSync.getConfig().enabled;
    if (action === 'purge' && !syncEnabled && oneDriveSync.getConfig().syncDir)
      return res.status(409).json({error:'Koppla upp innan du rensar arkivet.'});
    if (action === 'purge' && syncEnabled) {
      const preStatus = oneDriveSync.getStatus();
      if (!preStatus.syncDirReady || !oneDriveSync.getConfig().syncDir) {
        return res.status(409).json({ error: 'Synkmappen är inte tillgänglig just nu. Vänta tills OneDrive är ansluten innan du rensar permanent.' });
      }
      try {
        ensureLocalRecordStoreReady();
        const preScan = await oneDriveSync.scanOnce();
        if (preScan.error) {
          return res.status(409).json({ error: `Kunde inte synka in senaste kollegaändringar före rensning: ${preScan.error}` });
        }
        if (preScan.appliedCount > 0) {
          syncFastighetStorageFromLocalStore();
        }
        const postPreStatus = oneDriveSync.getStatus();
        if (postPreStatus.conflictCount > 0) {
          return res.status(409).json({ error: `Det finns ${postPreStatus.conflictCount} olöst${postPreStatus.conflictCount === 1 ? '' : 'a'} synkkonflikt${postPreStatus.conflictCount === 1 ? '' : 'er'}. Lös dem under Databas & Synk innan permanent rensning.` });
        }
      } catch (error) {
        return res.status(409).json({ error: error instanceof Error ? error.message : 'Kunde inte försynka med Team-Synk före rensning.' });
      }
    }

    const props=storage.getAllProperties(), occs=fastighetStorage.getOccupancies();
    if(propertyIds.some((id:string)=>!props.find(p=>p.id===id&&p.archived)) || occupancyIds.some((id:string)=>!occs.find(o=>o.id===id&&o.archived))) return res.status(409).json({error:'Urvalet har ändrats eller innehåller aktiva poster. Uppdatera arkivet.'});
    if(action==='restore'&&occupancyIds.some((id:string)=>{const o=occs.find(x=>x.id===id)!;return props.find(p=>p.id===o.propertyId)?.archived&&!propertyIds.includes(o.propertyId);})) return res.status(409).json({error:'Välj även den arkiverade fastigheten innan verksamheten återställs.'});
    if(action==='purge'&&occs.some(o=>propertyIds.includes(o.propertyId)&&!o.archived)) return res.status(409).json({error:'Minst en fastighet har en aktiv verksamhet. Flytta eller arkivera den före rensning.'});
    const before=structuredClone(fastighetStorage.exportBackup());
    try {
      if(action==='restore') {
        for(const id of propertyIds) storage.updateProperty(id,{archived:false,archivedAt:undefined,updatedBy:actor.name});
        for(const id of occupancyIds) fastighetStorage.updateOccupancy(id,{archived:false,archivedAt:undefined},actor.name);
      }else {
        for(const id of occupancyIds) fastighetStorage.deleteOccupancy(id,actor.name);
        for(const id of propertyIds) fastighetStorage.removeProperty(id,'delete',undefined,actor.name);
      }
      if(!saveLocalDb(fastighetStorage.exportBackup(),action==='purge',true)) throw new Error('Kunde inte spara databasen säkert.');
    }catch(error){fastighetStorage.restoreBackup(before,['all'],false);return res.status(409).json({error:error instanceof Error?error.message:'Ändringen misslyckades.'});}

    const totalCount = propertyIds.length + occupancyIds.length;
    let syncedToTeam = false;
    let snapshotId: string | undefined;
    try {
      syncLegacyChanges(actor.name);
      if (action === 'purge' && syncEnabled) {
        const compact = await oneDriveSync.compactSnapshot({
          reason: 'archive-purge',
          summary: `Samordnad arkivrensning (${totalCount} ${totalCount === 1 ? 'post' : 'poster'})`,
          skipPreScan: true,
        });
        syncedToTeam = true;
        snapshotId = compact.snapshotId;
      } else if (syncEnabled) {
        syncedToTeam = true;
      }
    } catch (error) {
      console.error('[sync] Arkivåtgärd sparad men synk misslyckades:', error);
      if (action === 'purge' && syncEnabled) {
        return res.json({
          ok: true,
          count: totalCount,
          syncedToTeam: false,
          warning: 'Rensningen sparades lokalt men kunde inte publiceras direkt till OneDrive. Använd "Publicera nuläge till kollegor" under Databas & Synk.',
        });
      }
    }
    return res.json({ ok: true, count: totalCount, syncedToTeam, snapshotId });
  });

  app.post('/api/admin/archived-property-documents', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const { propertyId, ids, confirmation } = req.body ?? {};
    if (confirmation !== 'RENSA' || typeof propertyId !== 'string' || !propertyId ||
        !Array.isArray(ids) || !ids.length || ids.length > 200 ||
        ids.some(id => typeof id !== 'string' || !id || id.length > 200) || new Set(ids).size !== ids.length) {
      return res.status(400).json({ error: 'Ogiltigt urval eller bekräftelse. Högst 200 dokument per rensning.' });
    }
    return purgeArchivedDocuments(propertyId, ids, res);
  });

  // Old clients cannot bypass the new archive and confirmation requirements.
  app.delete('/api/propdocs/:id/permanent', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.status(409).json({ error: 'Uppdatera Fastighetssystem och använd Rensa arkiverade i dokumentvyn.' });
  });

  // --- Projects API ---
  app.get('/api/projects', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    let projects = storage.getAllProjects();
    const { propertyId, status, projectType } = req.query;
    if (propertyId) {
      projects = projects.filter(p => p.propertyId === propertyId);
    }
    if (status) {
      projects = projects.filter(p => p.status === status);
    }
    if (projectType) {
      projects = projects.filter(p => p.projectType === projectType);
    }
    res.json(projects);
  });

  app.get('/api/projects/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    const project = storage.getProjectById(req.params.id);
    if (!project) {
      return res.status(404).json({ error: 'Projekt hittades inte' });
    }
    res.json(project);
  });

  app.post('/api/projects', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const { templateId, ...projectBody } = req.body || {};
    const projName = typeof projectBody.name === 'string' ? projectBody.name.trim() : '';
    if (!projName) {
      return res.status(400).json({ error: 'Projektnamn krävs.' });
    }
    if (projectBody.propertyId && !storage.getPropertyById(String(projectBody.propertyId))) {
      return res.status(400).json({ error: 'Angiven fastighet finns inte.' });
    }
    if (
      projectBody.startDate &&
      projectBody.endDate &&
      String(projectBody.endDate) < String(projectBody.startDate)
    ) {
      return res.status(400).json({ error: 'Slutdatum kan inte vara före startdatum.' });
    }
    if (templateId) {
      projectBody.milestones = [];
    }
    const project = storage.createProject({ ...projectBody, name: projName });
    if (templateId) {
      const applied = storage.applyTemplateToProject(project.id, templateId);
      if (applied) {
        return res.status(201).json(applied.project);
      }
    }
    res.status(201).json(project);
  });

  app.post('/api/projects/:id/save-as-template', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const { description, createdBy } = req.body || {};
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      return res.status(400).json({ error: 'Mallnamn krävs' });
    }
    const actor = getRequestUser(req)?.name || createdBy || 'Lokalsamordnare';
    const createdTemplate = storage.saveProjectAsTemplate(
      req.params.id,
      name,
      description || '',
      actor
    );
    if (!createdTemplate) {
      return res.status(404).json({ error: 'Projekt hittades inte' });
    }
    res.status(201).json(createdTemplate);
  });

  app.post('/api/projects/:id/apply-template', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const { templateId } = req.body;
    const result = storage.applyTemplateToProject(req.params.id, templateId);
    if (!result) {
      return res.status(404).json({ error: 'Projekt eller mall hittades inte' });
    }
    res.json(result);
  });

  app.post('/api/projects/:id/duplicate', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const name = String(req.body?.name || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Nytt projektnamn krävs.' });
    }
    const actor = getRequestUser(req)?.name || 'Lokalsamordnare';
    const result = storage.duplicateProject(
      req.params.id,
      {
        name,
        propertyId: req.body?.propertyId ? String(req.body.propertyId) : undefined,
        copyChecklists: req.body?.copyChecklists !== false,
        copyMilestones: req.body?.copyMilestones !== false,
        copyTasks: req.body?.copyTasks !== false,
        copyContacts: Boolean(req.body?.copyContacts),
      },
      actor
    );
    if (!result) {
      return res.status(404).json({ error: 'Projekt hittades inte' });
    }
    res.status(201).json(result);
  });

  // --- Project Templates API ---
  app.get('/api/templates', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    res.json(storage.getAllTemplates());
  });

  app.post('/api/templates', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const created = storage.createTemplate(req.body);
    res.status(201).json(created);
  });

  app.delete('/api/templates/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const deleted = storage.deleteTemplate(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Mall hittades inte' });
    }
    res.json({ success: true });
  });

  app.put('/api/projects/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const existing = storage.getProjectById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Projekt hittades inte' });
    }
    const expectedUpdatedAt = req.body?.expectedUpdatedAt;
    const forceOverwrite = Boolean(req.body?.forceOverwrite);
    if (expectedUpdatedAt && existing.updatedAt && expectedUpdatedAt !== existing.updatedAt && !forceOverwrite) {
      return res.status(409).json({
        error: 'Projektet har ändrats av en annan användare sedan du öppnade det.',
        conflict: true,
        latest: existing,
      });
    }
    const cleanUpdates = { ...(req.body || {}) };
    delete cleanUpdates.expectedUpdatedAt;
    delete cleanUpdates.forceOverwrite;

    const nextStart = cleanUpdates.startDate !== undefined ? String(cleanUpdates.startDate) : existing.startDate;
    const nextEnd = cleanUpdates.endDate !== undefined ? String(cleanUpdates.endDate) : existing.endDate;
    if (nextStart && nextEnd && nextEnd < nextStart) {
      return res.status(400).json({ error: 'Slutdatum kan inte vara före startdatum.' });
    }

    const nextBudget = cleanUpdates.budgetTotalSek !== undefined ? Number(cleanUpdates.budgetTotalSek) || 0 : existing.budgetTotalSek;
    const nextSpent = cleanUpdates.spentTotalSek !== undefined ? Number(cleanUpdates.spentTotalSek) || 0 : existing.spentTotalSek;
    if (nextBudget > 0 && nextSpent > nextBudget) {
      cleanUpdates.managerApprovalRequired = true;
    }

    const updated = storage.updateProject(req.params.id, cleanUpdates);
    if (!updated) {
      return res.status(404).json({ error: 'Projekt hittades inte' });
    }
    const actor = getRequestUser(req)?.name || 'Kollega';
    const summaryParts: string[] = [];
    if (cleanUpdates.status && cleanUpdates.status !== existing.status) {
      summaryParts.push(`Status ändrad till ${cleanUpdates.status}`);
    }
    if (cleanUpdates.budgetTotalSek !== undefined && cleanUpdates.budgetTotalSek !== existing.budgetTotalSek) {
      summaryParts.push(`Budget ändrad till ${Number(cleanUpdates.budgetTotalSek).toLocaleString('sv-SE')} kr`);
    }
    if (cleanUpdates.spentTotalSek !== undefined && cleanUpdates.spentTotalSek !== existing.spentTotalSek) {
      summaryParts.push(`Upparbetat ändrat till ${Number(cleanUpdates.spentTotalSek).toLocaleString('sv-SE')} kr`);
    }
    fastighetStorage.notifyProjectLeaderOnChange(
      req.params.id,
      actor,
      summaryParts.length ? summaryParts.join(', ') : 'Projektuppgifter uppdaterades.'
    );
    res.json(updated);
  });

  app.post('/api/projects/:id/orders', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    const allowed =
      !user ||
      canAccess(user, 'projects', 'edit') ||
      (canAccess(user, 'projects', 'read') && canAccess(user, 'orders', 'edit'));
    if (!allowed) {
      return res.status(403).json({
        error: `Behörighet saknas för projektbeställning (${user?.role}).`,
      });
    }
    const amt = Number(req.body?.amountSek);
    if (!Number.isFinite(amt) || amt <= 0) {
      return res.status(400).json({ error: 'Beställningsbelopp (amountSek) måste vara större än 0.' });
    }
    const actor = user?.name || 'Lokalsamordnare';
    const result = fastighetStorage.createProjectOrder(req.params.id, req.body || {}, actor, user?.role);
    if ('error' in result) {
      return res.status(400).json({ error: result.error });
    }
    res.status(201).json(result);
  });

  app.delete('/api/projects/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const deleted = storage.deleteProject(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Projekt hittades inte' });
    }
    fastighetStorage.detachWorkOrdersFromProject(req.params.id);
    res.json({ success: true });
  });

  // --- Tasks API ---
  app.get('/api/tasks', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    const projectId = req.query.projectId as string | undefined;
    res.json(storage.getAllTasks(projectId));
  });

  app.post('/api/tasks', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title) {
      return res.status(400).json({ error: 'Uppgiftstitel krävs.' });
    }
    const task = storage.createTask({ ...req.body, title });
    const actor = getRequestUser(req)?.name || 'Kollega';
    if (task.projectId) {
      fastighetStorage.notifyProjectLeaderOnChange(task.projectId, actor, `Ny uppgift skapad: "${task.title}"`);
    }
    res.status(201).json(task);
  });

  app.patch('/api/tasks/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const updated = storage.updateTask(req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ error: 'Uppgift hittades inte' });
    }
    const actor = getRequestUser(req)?.name || 'Kollega';
    if (updated.projectId) {
      fastighetStorage.notifyProjectLeaderOnChange(
        updated.projectId,
        actor,
        `Uppgift "${updated.title}" uppdaterad (${updated.status})`
      );
    }
    res.json(updated);
  });

  app.delete('/api/tasks/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const deleted = storage.deleteTask(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Uppgift hittades inte' });
    }
    res.json({ success: true });
  });

  // --- Documents API ---
  app.get('/api/documents', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    const projectId = req.query.projectId as string | undefined;
    res.json(storage.getAllDocuments(projectId));
  });

  app.get('/api/documents/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    const doc = storage.getDocumentById(req.params.id);
    if (!doc) {
      return res.status(404).json({ error: 'Dokument hittades inte' });
    }
    res.json(doc);
  });

  app.put('/api/documents/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const updated = storage.updateDocument(req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ error: 'Dokument hittades inte' });
    }
    res.json(updated);
  });

  app.get('/api/documents/:id/annotations', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    const annotations = storage.getAnnotations(req.params.id);
    res.json(annotations);
  });

  app.put('/api/documents/:id/annotations', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    if (!Array.isArray(req.body)) {
      return res.status(400).json({ error: 'Markeringar måste skickas som en lista (array).' });
    }
    const saved = storage.saveAnnotations(req.params.id, req.body);
    if (saved === undefined) {
      return res.status(404).json({ error: 'Dokument hittades inte' });
    }
    res.json(saved);
  });

  app.post('/api/documents/:id/annotations', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const created = storage.addAnnotation(req.params.id, req.body);
    if (!created) {
      return res.status(404).json({ error: 'Dokument hittades inte' });
    }
    res.status(201).json(created);
  });

  app.delete('/api/documents/:id/annotations/:annotationId', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const deleted = storage.deleteAnnotation(req.params.id, req.params.annotationId);
    if (!deleted) {
      return res.status(404).json({ error: 'Markering hittades inte' });
    }
    res.json({ success: true });
  });

  app.post('/api/documents', async (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const docTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!docTitle) {
      return res.status(400).json({ error: 'Dokumenttitel krävs.' });
    }
    try {
      const doc = storage.createDocument({ ...req.body, title: docTitle });
      const actor = getRequestUser(req)?.name || 'Kollega';
      // Optionally trigger simulated SharePoint sync in background
      const project = storage.getProjectById(doc.projectId);
      if (project) {
        fastighetStorage.notifyProjectLeaderOnChange(
          project.id,
          actor,
          `Nytt dokument/ritning "${doc.title}" tillagd.`
        );
        try {
          const sp = await graphService.syncDocumentMetadata(doc, project.name);
          storage.updateDocument(doc.id, {
            sharePointUrl: sp.sharePointItemUrl,
          });
        } catch (err) {
          console.error('SharePoint sync error:', err);
        }
      }
      res.status(201).json(doc);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Kunde inte skapa dokument.' });
    }
  });

  app.delete('/api/documents/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const deleted = storage.deleteDocument(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Dokument hittades inte' });
    }
    res.json({ success: true });
  });

  // --- Meetings API ---
  app.get('/api/meetings', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    const projectId = req.query.projectId as string | undefined;
    res.json(storage.getAllMeetings(projectId));
  });

  app.get('/api/meetings/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'read')) return;
    const meeting = storage.getMeetingById(req.params.id);
    if (!meeting) {
      return res.status(404).json({ error: 'Möte hittades inte' });
    }
    res.json(meeting);
  });

  app.post('/api/meetings', async (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    try {
      const meeting = storage.createMeeting(req.body);
      res.status(201).json(meeting);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Kunde inte skapa möte.' });
    }
  });

  app.put('/api/meetings/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const updated = storage.updateMeeting(req.params.id, req.body);
    if (!updated) {
      return res.status(404).json({ error: 'Möte hittades inte' });
    }
    res.json(updated);
  });

  // Convert Meeting Action Item to Task
  app.post('/api/meetings/:id/convert-action', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const { actionItemId, assignedTo, dueDate } = req.body || {};
    const meeting = storage.getMeetingById(req.params.id);
    if (!meeting) {
      return res.status(404).json({ error: 'Möte hittades inte' });
    }
    const existingItem = (meeting.actionItems || []).find((i) => i.id === actionItemId);
    if (!existingItem) {
      return res.status(404).json({ error: 'Mötespunkt hittades inte' });
    }
    if (existingItem.convertedToTaskId) {
      return res.status(409).json({
        error: 'Mötespunkten har redan konverterats till en uppgift.',
        taskId: existingItem.convertedToTaskId,
      });
    }
    const task = storage.convertActionItemToTask(req.params.id, actionItemId, assignedTo, dueDate);
    if (!task) {
      return res.status(400).json({ error: 'Kunde inte konvertera mötespunkt till uppgift' });
    }
    res.status(201).json({ task });
  });

  // --- Microsoft Graph API Abstraction Endpoints ---
  app.get('/api/graph/status', async (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'm365', 'read')) return;
    try {
      const status = await graphService.getConnectionStatus();
      res.json(status);
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Microsoft Graph är inte tillgängligt.' });
    }
  });

  app.get('/api/graph/logs', async (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'm365', 'read')) return;
    try {
      const logs = await graphService.getAuditLogs();
      res.json(logs);
    } catch (err) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Kunde inte hämta Graph-loggar.' });
    }
  });

  app.post('/api/graph/sync-meeting', async (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'projects', 'edit')) return;
    const { meetingId } = req.body || {};
    const meeting = storage.getMeetingById(meetingId);
    if (!meeting) {
      return res.status(404).json({ error: 'Möte saknas' });
    }
    const project = storage.getProjectById(meeting.projectId);
    try {
      const result = await graphService.syncMeetingToOutlook(meeting, project?.name || 'Projekt');
      storage.updateMeeting(meeting.id, { outlookEventId: result.eventId });
      res.json(result);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Microsoft 365 / Outlook-synk är inte konfigurerad.',
      });
    }
  });

  app.post('/api/graph/notify-teams', async (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canAccess(user, 'm365', 'edit') && !canAccess(user, 'projects', 'edit')) {
      return res.status(403).json({
        error: `Behörighet saknas (m365/projects: edit) för rollen ${user.role}.`,
      });
    }
    const { projectId, title, body, urgent } = req.body || {};
    const project = storage.getProjectById(projectId);
    const channelName = project?.teamsChannelName || project?.name || 'Vårdprojekt';
    try {
      const result = await graphService.notifyTeamsChannel(project?.name || 'Vårdprojekt', channelName, { title, body, urgent });
      res.json(result);
    } catch (err) {
      res.status(503).json({
        error: err instanceof Error ? err.message : 'Teams-avisering är inte konfigurerad.',
      });
    }
  });

  // --- Fastighetssystem WorkOrders (Ärenden) ---
  app.get('/api/workorders', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'workorders', 'read')) return;
    const propertyId = req.query.propertyId as string | undefined;
    const user = getRequestUser(req);
    const list = fastighetStorage.getWorkOrders(propertyId);
    if (user?.role === 'care_staff') {
      return res.json(list.filter((w) => isOwnWorkOrder(user, w)));
    }
    res.json(list);
  });

  app.post('/api/workorders', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'workorders', 'edit')) return;
    const user = getRequestUser(req);
    const actor = user?.name || 'Lokalsamordnare';
    if (req.body?.status !== undefined && !VALID_WO_STATUSES.has(String(req.body.status))) {
      return res.status(400).json({ error: `Ogiltig ärendestatus: ${req.body.status}` });
    }
    if (req.body?.priority !== undefined) {
      const p = Number(req.body.priority);
      if (!Number.isInteger(p) || p < 1 || p > 3) {
        return res.status(400).json({ error: 'Prioritet måste vara 1, 2 eller 3.' });
      }
    }
    if (req.body?.costSek !== undefined && (!Number.isFinite(Number(req.body.costSek)) || Number(req.body.costSek) < 0)) {
      return res.status(400).json({ error: 'Kostnad (costSek) får inte vara negativ eller ogiltig.' });
    }
    const costSek = Number(req.body?.costSek) || 0;
    if (!requireKnownProperty(res, req.body?.propertyId, 'Ärendet')) return;
    const property = storage.getPropertyById(req.body.propertyId);
    if (property?.archived) return res.status(400).json({ error: 'Lokalen är arkiverad. Välj en aktiv lokal.' });
    const kstl = typeof req.body?.kstl === 'string' ? req.body.kstl.trim() : '';
    const customKstl = typeof req.body?.customKstlReason === 'string' && Boolean(req.body.customKstlReason.trim());
    const today = new Date().toISOString().slice(0, 10);
    const linkedOccupancy = req.body?.occupancyId ? fastighetStorage.getOccupancies(req.body.propertyId).find(
      (o) => o.id === req.body.occupancyId && o.propertyId === req.body.propertyId && !o.archived && (!o.endDate || o.endDate > today)
    ) : undefined;
    if (req.body?.occupancyId && !linkedOccupancy) {
      return res.status(400).json({ error: 'Verksamheten är inte aktiv på vald lokal. Välj igen.' });
    }
    if (customKstl && (!kstl || kstl.length > 40)) {
      return res.status(400).json({ error: 'Ange ett kostnadsställe på högst 40 tecken.' });
    }
    const registeredKstl = Boolean(linkedOccupancy && kstl && occupancyCostCenters(linkedOccupancy).some((cc) => cc.code === kstl));
    if (linkedOccupancy && kstl && !registeredKstl && !customKstl) {
      return res.status(400).json({ error: 'Kostnadsstället tillhör inte vald verksamhet. Välj igen eller ange annat kostnadsställe.' });
    }
    const touchesCostFields = costSek > 0 || customKstl || (Boolean(kstl) && !registeredKstl);
    if (
      user &&
      touchesCostFields &&
      !canAccess(user, 'orders', 'edit') &&
      !canAccess(user, 'economy', 'edit')
    ) {
      return res.status(403).json({
        error: `Behörighet saknas (orders/economy: edit) för att ange kostnad eller KSTL (${user.role}).`,
      });
    }
    const payload = {
      ...(req.body || {}),
      locked: false,
      createdByUserId: user?.id || req.body?.createdByUserId,
      orderedBy: req.body?.orderedBy || actor,
      ...(requiresManagerApproval(user?.role, costSek) ? { managerApprovalRequired: true } : {}),
    };
    const created = fastighetStorage.createWorkOrder(payload, actor);
    res.status(201).json(created);
  });

  app.patch('/api/workorders/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'workorders', 'edit')) return;
    const user = getRequestUser(req);
    const existing = fastighetStorage.getWorkOrderById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Ärende hittades inte' });
    if (existing.locked) {
      return res.status(403).json({
        error: 'Ärendet är låst. En administratör måste låsa upp ärendet innan det kan ändras.',
      });
    }
    if (user?.role === 'care_staff' && !isOwnWorkOrder(user, existing)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara ändra sina egna ärenden.' });
    }
    if (req.body?.status !== undefined && !VALID_WO_STATUSES.has(String(req.body.status))) {
      return res.status(400).json({ error: `Ogiltig ärendestatus: ${req.body.status}` });
    }
    if (req.body?.priority !== undefined) {
      const p = Number(req.body.priority);
      if (!Number.isInteger(p) || p < 1 || p > 3) {
        return res.status(400).json({ error: 'Prioritet måste vara 1, 2 eller 3.' });
      }
    }
    if (req.body?.costSek !== undefined && (!Number.isFinite(Number(req.body.costSek)) || Number(req.body.costSek) < 0)) {
      return res.status(400).json({ error: 'Kostnad (costSek) får inte vara negativ eller ogiltig.' });
    }
    const touchesCostFields =
      (req.body?.costSek !== undefined && Number(req.body.costSek) !== Number(existing.costSek || 0)) ||
      (req.body?.kstl !== undefined && String(req.body.kstl || '') !== String(existing.kstl || '')) ||
      (req.body?.costResponsibility !== undefined &&
        req.body.costResponsibility !== existing.costResponsibility);
    if (
      user &&
      touchesCostFields &&
      !canAccess(user, 'orders', 'edit') &&
      !canAccess(user, 'economy', 'edit')
    ) {
      return res.status(403).json({
        error: `Behörighet saknas (orders/economy: edit) för att ändra kostnad eller KSTL (${user.role}).`,
      });
    }
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length === 0) {
      return res.status(400).json({ error: 'Ärendeändringen saknar giltiga JSON-uppgifter.' });
    }
    const expectedUpdatedAt = req.body?.expectedUpdatedAt;
    const forceOverwrite = Boolean(req.body?.forceOverwrite);
    if (expectedUpdatedAt && existing.updatedAt && expectedUpdatedAt !== existing.updatedAt && !forceOverwrite) {
      return res.status(409).json({
        error: 'Ärendet har ändrats av en annan användare sedan du öppnade det.',
        conflict: true,
        latest: existing,
      });
    }
    const nextCost = req.body?.costSek !== undefined ? Number(req.body.costSek) || 0 : existing.costSek;
    const updates: Record<string, unknown> = {
      ...(req.body || {}),
    };
    const lockOnly = Object.keys(updates).length > 0 && Object.keys(updates).every(key => key === 'lockedAt' || key === 'lockedBy');
    if (!lockOnly && requiresManagerApproval(user?.role, nextCost)) {
      updates.managerApprovalRequired = true;
    }
    if (user && user.role !== 'admin') {
      delete updates.locked;
    }
    const actor = user?.name || 'Lokalsamordnare';
    if (req.body?.propertyId !== undefined && !requireKnownProperty(res, req.body.propertyId, 'Ärendet')) return;
    const updated = fastighetStorage.updateWorkOrder(req.params.id, updates, actor);
    if (!updated) return res.status(404).json({ error: 'Ärende hittades inte' });
    res.json(updated);
  });

  app.post('/api/workorders/:id/log', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'workorders', 'edit')) return;
    const user = getRequestUser(req);
    const existing = fastighetStorage.getWorkOrderById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Ärende hittades inte' });
    if (existing.locked) {
      return res.status(403).json({
        error: 'Ärendet är låst. En administratör måste låsa upp ärendet innan nya loggar kan läggas till.',
      });
    }
    if (user?.role === 'care_staff' && !isOwnWorkOrder(user, existing)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara logga i sina egna ärenden.' });
    }
    const { by, text, visibility, setWaiting } = req.body;
    if (!text) return res.status(400).json({ error: 'Loggtext krävs' });
    const actor = user?.name || by || 'Lokalsamordnare';
    const vis = visibility === 'customer' ? 'customer' : 'internal';
    const updated = fastighetStorage.addWorkOrderLog(req.params.id, actor, text, {
      visibility: vis,
      setWaiting: Boolean(setWaiting),
    });
    if (!updated) return res.status(404).json({ error: 'Ärende hittades inte' });
    res.json(updated);
  });

  app.post('/api/workorders/:id/order', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'orders', 'edit')) return;
    const user = getRequestUser(req);
    const existing = fastighetStorage.getWorkOrderById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Ärende hittades inte' });
    if (existing.locked) {
      return res.status(403).json({ error: 'Ärendet är låst och kan inte beställas på förrän administratör låser upp det.' });
    }
    if (user?.role === 'care_staff' && !isOwnWorkOrder(user, existing)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara beställa på sina egna ärenden.' });
    }
    const estCost = Number(req.body?.estimatedCostSek) || 0;
    if (requiresManagerApproval(user?.role, estCost) && !String(req.body?.budgetDeviationComment || '').trim()) {
      return res.status(400).json({
        error: 'Avvikelsekommentar krävs när uppskattat beställningsbelopp överstiger din attestgräns.',
      });
    }
    const actor = user?.name || 'Lokalsamordnare';
    const updated = fastighetStorage.recordWorkOrderSupplierOrder(req.params.id, req.body, actor, user?.role);
    if (!updated) return res.status(404).json({ error: 'Ärende hittades inte' });
    res.json(updated);
  });

  app.post('/api/workorders/batch', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'workorders', 'edit')) return;
    const user = getRequestUser(req);
    const actor = user?.name || 'Lokalsamordnare';
    const { action, ids, value, targetId } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Välj minst ett ärende' });
    }
    if (action === 'status' && (!value || !VALID_WO_STATUSES.has(String(value)))) {
      return res.status(400).json({ error: `Ogiltig ärendestatus: ${value}` });
    }
    if (action === 'merge' && user && !canBulkMergeWorkOrders(user)) {
      return res.status(403).json({ error: 'Behörighet saknas för att slå ihop ärenden.' });
    }
    if (user?.role === 'care_staff') {
      const hasForeign = ids.some((id: string) => {
        const w = fastighetStorage.getWorkOrderById(id);
        return w && !isOwnWorkOrder(user, w);
      });
      if (hasForeign) {
        return res.status(403).json({ error: 'Vårdpersonal kan bara massuppdatera sina egna ärenden.' });
      }
    }
    res.json(fastighetStorage.batchWorkOrders({ action, ids, value, targetId, actorName: actor }));
  });

  app.post('/api/workorders/:id/clone', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'workorders', 'edit')) return;
    const user = getRequestUser(req);
    const existing = fastighetStorage.getWorkOrderById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Ärende hittades inte' });
    if (user?.role === 'care_staff' && !isOwnWorkOrder(user, existing)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara kopiera sina egna ärenden.' });
    }
    const actor = user?.name || 'Lokalsamordnare';
    const copy = fastighetStorage.cloneWorkOrder(req.params.id, actor);
    if (!copy) return res.status(404).json({ error: 'Ärende hittades inte' });
    res.status(201).json(copy);
  });

  app.post('/api/workorders/:id/unlock', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && user.role !== 'admin') {
      return res.status(403).json({ error: 'Bara administratör kan låsa upp ett ärende' });
    }
    const reason = String(req.body?.reason || '').trim();
    if (!reason) return res.status(400).json({ error: 'Anledning krävs' });
    const updated = fastighetStorage.unlockWorkOrder(req.params.id, reason, user?.name || 'Administratör');
    if (!updated) return res.status(404).json({ error: 'Ärende hittades inte' });
    res.json(updated);
  });

  app.delete('/api/workorders/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'workorders', 'edit')) return;
    const user = getRequestUser(req);
    if (user && !canDeleteWorkOrder(user)) {
      return res.status(403).json({
        error: 'Endast administratör får radera ärenden permanent.',
      });
    }
    const existing = fastighetStorage.getWorkOrderById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Ärende hittades inte' });
    if (existing.locked) {
      return res.status(403).json({
        error: 'Ärendet är låst och kan inte raderas förrän en administratör låser upp det.',
      });
    }
    const ok = fastighetStorage.deleteWorkOrder(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Ärende hittades inte' });
    res.json({ success: true });
  });

  // --- Public Supplier Report Portal (?supplier=token) ---
  app.get('/api/supplier/:token', (req: Request, res: Response) => {
    const data = fastighetStorage.getSupplierPortalByToken(req.params.token);
    if (!data) return res.status(404).json({ error: 'Leverantörslänken är ogiltig eller utgången.' });
    res.json(data);
  });

  app.post('/api/supplier/:token/report', (req: Request, res: Response) => {
    if (!checkPublicRateLimit(req, res, 'supplier-report')) return;
    const action = req.body?.action === 'Klart' ? 'Klart' : 'Påbörjat';
    const note = String(req.body?.note || '').trim();
    const updated = fastighetStorage.submitSupplierReport(req.params.token, { action, note });
    if (!updated) return res.status(404).json({ error: 'Leverantörslänken är ogiltig.' });
    res.json(updated);
  });

  // --- Public Customer Tracking & Reply Portal (?track=token) ---
  app.get('/api/track/:token', (req: Request, res: Response) => {
    const data = fastighetStorage.getCustomerTrackByToken(req.params.token);
    if (!data) return res.status(404).json({ error: 'Spårningslänken är ogiltig eller ärendet hittades inte.' });
    res.json(data);
  });

  app.post('/api/track/:token/reply', (req: Request, res: Response) => {
    if (!checkPublicRateLimit(req, res, 'track-reply')) return;
    const message = String(req.body?.message || '').trim();
    if (!message) return res.status(400).json({ error: 'Meddelande krävs.' });
    const authorName = String(req.body?.authorName || '').trim();
    const updated = fastighetStorage.submitCustomerTrackReply(req.params.token, { authorName, message });
    if (!updated) return res.status(404).json({ error: 'Spårningslänken är ogiltig.' });
    res.json(updated);
  });

  // --- Public Customer Portal (QR Felanmälan) ---
  // Dataminimering (GDPR & informationssäkerhet): skicka enbart de publika fält som QR-portalen behöver.
  app.get('/api/portal/context', (req: Request, res: Response) => {
    const propertyId = req.query.propertyId as string | undefined;
    const allProperties = storage.getAllProperties();
    const properties = allProperties.map((p) => ({
      id: p.id,
      name: p.name,
      address: p.address,
      objectNo: p.objectNo,
      municipality: p.municipality,
      facilityType: p.facilityType,
      lat: p.lat,
      lng: p.lng,
      archived: p.archived,
    }));
    const occupancies = fastighetStorage.getOccupancies().map((o) => ({
      id: o.id,
      propertyId: o.propertyId,
      name: o.name,
      kstl: o.kstl,
      unit: o.unit,
      facilityType: o.facilityType,
      endDate: o.endDate,
      archived: o.archived,
    }));
    const property = propertyId ? properties.find((p) => p.id === propertyId) || null : null;
    // Passage är inventarier i lokalen. Listan härleds ur inventarierna (inget fält på lokalen).
    const installations = fastighetStorage.getInstallations();
    const passageSystems: Record<string, string[]> = {};
    for (const p of allProperties) passageSystems[p.id] = passageSystemsOf(installations, p.id);
    res.json({ properties, occupancies, property, passageSystems });
  });

  app.get('/api/portal/boundaries', (req: Request, res: Response) => {
    const propertyId = String(req.query.propertyId || '').trim();
    if (!propertyId) return res.json([]);
    const rules = fastighetStorage.getBoundaries(propertyId).map((b) => ({
      id: b.id,
      propertyId: b.propertyId,
      area: b.area,
      responsible: b.responsible,
      note: b.note,
    }));
    res.json(rules);
  });

  app.get('/api/portal/duplicates', (req: Request, res: Response) => {
    const propertyId = String(req.query.propertyId || '').trim();
    if (!propertyId) return res.json([]);
    const matches = findDuplicateWorkOrders({
      workorders: fastighetStorage.getWorkOrders(propertyId),
      propertyId,
      floor: String(req.query.floor || ''),
      faultCategory: String(req.query.faultCategory || ''),
      title: String(req.query.title || ''),
      description: String(req.query.description || ''),
    });
    res.json(matches);
  });

  app.post('/api/portal/workorders', (req: Request, res: Response) => {
    if (!checkPublicRateLimit(req, res, 'portal-wo')) return;
    const {
      propertyId,
      address,
      verksamhet,
      title,
      description,
      faultCategory,
      room,
      floor,
      intakeMode,
      triageAnswers,
      firstLineChecklist,
      orderSpec,
      kstl,
      customKstlReason,
      costResponsibility,
      costSek,
      reporterName,
      reporterContact,
      attachments,
    } = req.body || {};
    if (!title || !String(title).trim()) {
      return res.status(400).json({ error: 'Rubrik på ärendet krävs' });
    }
    const normStr = (v: unknown) =>
      String(v || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ');
    let prop = propertyId ? storage.getPropertyById(String(propertyId)) : undefined;
    if (!prop && (address || verksamhet)) {
      const addrNorm = normStr(address);
      const verkNorm = normStr(verksamhet);
      prop = storage.getAllProperties().find(
        (p) =>
          (addrNorm && (normStr(p.address) === addrNorm || normStr(p.name) === addrNorm)) ||
          (verkNorm && normStr(p.name) === verkNorm)
      );
    }
    if (!prop && !String(address || '').trim()) {
      return res.status(400).json({ error: 'Fastigheten finns inte. Kontrollera QR-koden eller länken.' });
    }
    const reporter = String(reporterName || '').trim() || 'Verksamhet (QR Kundportal)';
    const contact = String(reporterContact || '').trim();
    const now = new Date().toISOString();
    const fullDesc = [
      String(description || '').trim(),
      contact ? `Kontaktuppgift anmälare: ${contact}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const created = fastighetStorage.createWorkOrder({
      propertyId: prop?.id || '',
      ...(req.body?.installationId ? { installationId: String(req.body.installationId) } : {}),
      ...(verksamhet ? { occupancyName: String(verksamhet).trim() } : {}),
      title: String(title).trim(),
      description: fullDesc,
      faultCategory: faultCategory || 'Övrigt',
      room: String(room || '').trim(),
      floor: String(floor || '').trim(),
      // Prioritet sätts internt av personal — kundens eventuella värde ignoreras.
      priority: 2,
      internallyPrioritized: false,
      type: intakeMode === 'bestallning' ? 'Anpassning' : 'Felanmälan',
      intakeMode: intakeMode || 'felanmalan',
      triageAnswers: triageAnswers && typeof triageAnswers === 'object' ? triageAnswers : undefined,
      firstLineChecklist:
        firstLineChecklist && typeof firstLineChecklist === 'object' && typeof firstLineChecklist.templateId === 'string'
          ? firstLineChecklist
          : undefined,
      orderSpec: orderSpec && typeof orderSpec === 'object' ? orderSpec : undefined,
      costResponsibility,
      costSek: Number(costSek) || 0,
      status: 'Ny',
      orderedBy: reporter,
      reporterName: reporter,
      reporterContact: contact,
      subscribers: contact || reporterName?.trim() ? [{ name: reporter, contact: contact || reporter }] : [],
      kstl: String(kstl || '').trim() || undefined,
      occupancyId: req.body?.occupancyId ? String(req.body.occupancyId) : undefined,
      customKstlReason: customKstlReason ? String(customKstlReason).trim() : undefined,
      source: 'kundportal',
      logs: [
        {
          id: `log-portal-${Date.now()}`,
          at: now,
          by: reporter,
          text: `${intakeMode === 'bestallning' ? 'Beställning' : intakeMode === 'fraga' ? 'Fråga' : 'Felanmälan'} inskickad via QR Kundportal${contact ? ` (${contact})` : ''}.`,
        },
      ],
    }, reporter);

    if (Array.isArray(attachments)) {
      for (const att of attachments.slice(0, 10)) {
        if (!att?.dataUrl || typeof att.dataUrl !== 'string') continue;
        if (!isAllowedPublicAttachmentMime(att.mimeType, att.fileName)) {
          return res.status(400).json({
            error: `Filtypen "${String(att.mimeType || att.fileName || '')}" tillåts inte i publik felanmälan.`,
          });
        }
      }
      for (const att of attachments.slice(0, 10)) {
        if (!att?.dataUrl || typeof att.dataUrl !== 'string') continue;
        const sizeBytes = Number(att.fileSizeBytes) || att.dataUrl.length;
        if (sizeBytes > ATTACHMENT_MAX_BYTES) continue;
        fastighetStorage.createAttachment(
          {
            scope: 'workorder',
            parentId: created.id,
            title: String(att.fileName || 'Foto från QR-portal').slice(0, 160),
            fileName: String(att.fileName || 'foto.jpg').slice(0, 160),
            mimeType: String(att.mimeType || 'image/jpeg').slice(0, 80),
            fileSizeBytes: Number(att.fileSizeBytes) || 0,
            dataUrl: att.dataUrl,
          },
          reporter
        );
      }
    }

    res.status(201).json(created);
  });

  app.post('/api/portal/workorders/:id/append', (req: Request, res: Response) => {
    if (!checkPublicRateLimit(req, res, 'portal-append')) return;
    const rawAtts = req.body?.attachments;
    if (Array.isArray(rawAtts)) {
      for (const att of rawAtts.slice(0, 10)) {
        if (att && !isAllowedPublicAttachmentMime(att.mimeType, att.fileName)) {
          return res.status(400).json({
            error: `Filtypen "${String(att.mimeType || att.fileName || '')}" tillåts inte i publik felanmälan.`,
          });
        }
      }
    }
    const updated = fastighetStorage.appendPortalWorkOrder(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: 'Ärende hittades inte' });
    // Dataminimering: läck aldrig interna loggar, kostnader, KSTL, beställningar, prenumeranter eller spårningstoken.
    res.json({
      id: updated.id,
      caseNo: updated.caseNo,
      propertyId: updated.propertyId,
      title: updated.title,
      status: updated.status,
      updatedAt: updated.updatedAt,
    });
  });

  // --- Fastighetssystem Installations (Passage & Teknik / Inventarier) & Equipment ---
  const requirePassageAccess = (
    req: Request,
    res: Response,
    level: 'read' | 'edit'
  ): { ok: true; user: AppUser | undefined } | { ok: false } => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return { ok: false };
    const user = auth.user;
    const passageEnabled = fastighetStorage.getModuleConfig().modules?.passage === true;
    if (!user || user.role !== 'admin') {
      if (!passageEnabled) {
        res.status(403).json({
          error: 'Inventarier är avaktiverad — endast administratör kan visa eller aktivera modulen.',
        });
        return { ok: false };
      }
      if (user) {
        const allowed =
          level === 'read'
            ? canAccess(user, 'passage', 'read')
            : canAccess(user, 'passage', 'edit') || canAccess(user, 'properties', 'edit');
        if (!allowed) {
          res.status(403).json({ error: `Behörighet saknas (passage: ${level}) för rollen ${user.role}.` });
          return { ok: false };
        }
      }
    }
    return { ok: true, user };
  };

  app.get('/api/passage-inventory', (req: Request, res: Response) => {
    if (!requirePassageAccess(req, res, 'read').ok) return;
    res.json(fastighetStorage.getPassageInventory());
  });

  app.put('/api/passage-inventory', (req: Request, res: Response) => {
    const access = requirePassageAccess(req, res, 'edit');
    if (!access.ok) return;
    if (!access.user || !canAccess(access.user, 'passage', 'edit')) {
      return res.status(403).json({ error: 'Behörighet att redigera inventeringen saknas.' });
    }
    const items = Array.isArray(req.body?.items) ? req.body.items : Array.isArray(req.body) ? req.body : [];
    if (dropsStoredRecords(fastighetStorage.getPassageInventory(), items) && !requireAdmin(req, res)) return;
    res.json(fastighetStorage.setPassageInventory(items));
  });

  app.get('/api/installations', (req: Request, res: Response) => {
    const access = requirePassageAccess(req, res, 'read');
    if (!access.ok) return;
    const propertyId = req.query.propertyId as string | undefined;
    res.json(fastighetStorage.getInstallations(propertyId));
  });

  app.post('/api/installations', (req: Request, res: Response) => {
    const access = requirePassageAccess(req, res, 'edit');
    if (!access.ok) return;
    const actor = access.user?.name || 'Öppen användare (ej inloggad)';
    if (!requireKnownProperty(res, req.body?.propertyId, 'Inventarien')) return;
    res.status(201).json(fastighetStorage.createInstallation(req.body, actor));
  });

  app.post('/api/properties/:id/installations', (req: Request, res: Response) => {
    const access = requirePassageAccess(req, res, 'edit');
    if (!access.ok) return;
    const actor = access.user?.name || 'Öppen användare (ej inloggad)';
    if (!requireKnownProperty(res, req.params.id, 'Inventarien')) return;
    res.status(201).json(fastighetStorage.createInstallation({ ...req.body, propertyId: req.params.id }, actor));
  });

  app.patch('/api/installations/:id', (req: Request, res: Response) => {
    const access = requirePassageAccess(req, res, 'edit');
    if (!access.ok) return;
    const actor = access.user?.name || 'Öppen användare (ej inloggad)';
    if (req.body?.propertyId !== undefined && !requireKnownProperty(res, req.body.propertyId, 'Inventarien')) return;
    const updated = fastighetStorage.updateInstallation(req.params.id, req.body, actor);
    if (!updated) return res.status(404).json({ error: 'Installation hittades inte' });
    res.json(updated);
  });

  app.post('/api/installations/:id/replace', (req: Request, res: Response) => {
    const access = requirePassageAccess(req, res, 'edit');
    if (!access.ok) return;
    const actor = access.user?.name || 'Öppen användare (ej inloggad)';
    const result = fastighetStorage.replaceInstallation(req.params.id, req.body, actor);
    if (!result) return res.status(404).json({ error: 'Installation hittades inte' });
    res.status(201).json(result);
  });

  app.delete('/api/installations/:id', (req: Request, res: Response) => {
    const access = requirePassageAccess(req, res, 'edit');
    if (!access.ok) return;
    const ok = fastighetStorage.deleteInstallation(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Installation hittades inte' });
    res.json({ success: true });
  });

  app.get('/api/equipment', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canAccess(user, 'passage', 'read') && !canAccess(user, 'properties', 'read')) {
      return res.status(403).json({ error: `Behörighet saknas (passage/properties: read) för rollen ${user.role}.` });
    }
    const propertyId = req.query.propertyId as string | undefined;
    res.json(fastighetStorage.getEquipment(propertyId));
  });

  app.post('/api/equipment', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canAccess(user, 'passage', 'edit') && !canAccess(user, 'properties', 'edit')) {
      return res.status(403).json({ error: `Behörighet saknas (passage/properties: edit) för rollen ${user.role}.` });
    }
    if (!requireKnownProperty(res, req.body?.propertyId, 'Utrustningen')) return;
    const actor = user?.name || 'Lokalsamordnare';
    res.status(201).json(fastighetStorage.createEquipment(req.body, actor));
  });

  app.patch('/api/equipment/:id', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canAccess(user, 'passage', 'edit') && !canAccess(user, 'properties', 'edit')) {
      return res.status(403).json({ error: `Behörighet saknas (passage/properties: edit) för rollen ${user.role}.` });
    }
    if (req.body?.propertyId !== undefined && !requireKnownProperty(res, req.body.propertyId, 'Utrustningen')) return;
    const actor = user?.name || 'Lokalsamordnare';
    const updated = fastighetStorage.updateEquipment(req.params.id, req.body, actor);
    if (!updated) return res.status(404).json({ error: 'Utrustning hittades inte' });
    res.json(updated);
  });

  // --- Fastighetssystem Boundaries (Gränsdragning) ---
  app.get('/api/boundaries', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    const propertyId = req.query.propertyId as string | undefined;
    res.json(!propertyId || propertyId === 'global-sef'
      ? withSefReference(getLocalDbDir(), fastighetStorage.getBoundaries(propertyId))
      : fastighetStorage.getBoundaries(propertyId));
  });

  app.post('/api/boundaries/sef-reference', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    try {
      res.json(importSefReference(getLocalDbDir(), req.body));
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Kunde inte läsa SEF-underlaget.' });
    }
  });

  app.get('/api/boundaries/sef-reference/pdf', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    const ref = readSefReference(getLocalDbDir());
    if (!ref) return res.status(404).json({ error: 'Inget SEF-underlag är importerat.' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(ref.title).replace(/'/g, '%27')}`);
    res.send(Buffer.from(ref.pdf, 'base64'));
  });

  app.put('/api/boundaries', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (!requireKnownProperty(res, req.body?.propertyId, 'Gränsdragningen')) return;
    const actor = getRequestUser(req)?.name || 'Lokalsamordnare';
    res.json(fastighetStorage.upsertBoundary(req.body, actor));
  });

  // --- Fastighetssystem Keys & Occupancies & Receipts ---
  app.get('/api/keys', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    const propertyId = req.query.propertyId as string | undefined;
    res.json(fastighetStorage.getKeys(propertyId));
  });

  app.post('/api/keys', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (!requireKnownProperty(res, req.body?.propertyId, 'Nyckelposten')) return;
    const actor = getRequestUser(req)?.name || 'Lokalsamordnare';
    res.status(201).json(fastighetStorage.createKey(req.body, actor));
  });

  app.patch('/api/keys/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    if (req.body?.propertyId !== undefined && !requireKnownProperty(res, req.body.propertyId, 'Nyckelposten')) return;
    const actor = getRequestUser(req)?.name || 'Lokalsamordnare';
    const updated = fastighetStorage.updateKey(req.params.id, req.body, actor);
    if (!updated) return res.status(404).json({ error: 'Nyckelpost hittades inte' });
    res.json(updated);
  });

  app.post('/api/keys/:id/receipt', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const method = req.body?.method === 'screen' ? 'screen' : req.body?.method === 'mail' ? 'mail' : 'link';
    const rawSig = typeof req.body?.signatureDataUrl === 'string' ? req.body.signatureDataUrl.trim() : '';
    const signatureDataUrl = /^data:image\/(png|jpeg|webp);base64,/i.test(rawSig) && rawSig.length < 500_000 ? rawSig : undefined;
    const photoReceipt = req.body?.photoReceipt && typeof req.body.photoReceipt === 'object' ? req.body.photoReceipt : undefined;
    const updated = fastighetStorage.issueKeyReceipt(req.params.id, method, req.body?.signedName, signatureDataUrl, photoReceipt);
    if (!updated) return res.status(404).json({ error: 'Nyckelpost hittades inte' });
    res.json(updated);
  });

  app.get('/api/receipt/:token', (req: Request, res: Response) => {
    const info = fastighetStorage.getReceiptByToken(req.params.token);
    if (!info) return res.status(404).json({ error: 'Kvittenslänken är ogiltig.' });
    res.json(info);
  });

  app.post('/api/receipt/:token/sign', (req: Request, res: Response) => {
    if (!checkPublicRateLimit(req, res, 'receipt-sign')) return;
    const signedName = String(req.body?.signedName || '').trim();
    if (!signedName) return res.status(400).json({ error: 'Namnunderskrift krävs' });
    const rawSig = typeof req.body?.signatureDataUrl === 'string' ? req.body.signatureDataUrl.trim() : '';
    const signatureDataUrl = /^data:image\/(png|jpeg|webp);base64,/i.test(rawSig) && rawSig.length < 500_000 ? rawSig : undefined;
    const photoReceipt = req.body?.photoReceipt && typeof req.body.photoReceipt === 'object' ? req.body.photoReceipt : undefined;
    try {
      const info = fastighetStorage.signReceiptByToken(req.params.token, signedName, signatureDataUrl, photoReceipt);
      if (!info) return res.status(404).json({ error: 'Kvittenslänken är ogiltig.' });
      res.json(info);
    } catch (err) {
      if (err instanceof Error && err.message === 'ALREADY_SIGNED') {
        return res.status(409).json({ error: 'Kvittensen är redan signerad och kan inte skrivas över.' });
      }
      return res.status(400).json({ error: 'Kunde inte signera kvittensen.' });
    }
  });

  // --- Mappar & Versionshanterade Bilagor (WorkspaceAttachments) ---
  const scopeToModule = (scope?: string): PermissionModuleKey => {
    if (scope === 'workorder') return 'workorders';
    if (scope === 'project') return 'projects';
    return 'properties';
  };

  const canCareStaffAccessWoAttachment = (
    user: AppUser | undefined,
    scope: string | undefined,
    parentId: string | undefined
  ): boolean => {
    if (!user || user.role !== 'care_staff' || scope !== 'workorder') return true;
    const wo = parentId ? fastighetStorage.getWorkOrderById(parentId) : undefined;
    return Boolean(wo && isOwnWorkOrder(user, wo));
  };
  app.get('/api/attachments', (req: Request, res: Response) => {
    const scope = req.query.scope as WorkspaceAttachmentScope | undefined;
    const parentId = req.query.parentId as string | undefined;
    const auth = resolveRequestUser(req, res);
    if (!auth.ok || !auth.user) return;
    const user = auth.user;
    if (scope && !canAccess(user, scopeToModule(scope), 'read')) {
      return res.status(403).json({ error: 'Du saknar behörighet till dessa bilagor.' });
    }
    if (scope === 'workorder' && parentId && !canCareStaffAccessWoAttachment(user, scope, parentId)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara se bilagor för sina egna ärenden.' });
    }
    const items = fastighetStorage.getAttachments(scope, parentId);
    res.json(items.filter((att) => canAccess(user, scopeToModule(att.scope), 'read') &&
      canCareStaffAccessWoAttachment(user, att.scope, att.parentId)));
  });

  app.post('/api/attachments', (req: Request, res: Response) => {
    const scope = req.body?.scope as WorkspaceAttachmentScope | undefined;
    if (!requirePerm(req, res, scopeToModule(scope), 'edit')) return;
    const user = getRequestUser(req);
    if (!canCareStaffAccessWoAttachment(user, scope, req.body?.parentId)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara ladda upp bilagor i sina egna ärenden.' });
    }
    const size = Number(req.body?.fileSizeBytes) || 0;
    if (!req.body?.isFolder && size > ATTACHMENT_MAX_BYTES) {
      return res.status(400).json({ error: 'Filen överskrider maxgränsen på 2,5 MB.' });
    }
    const actor = user?.name || req.body?.uploadedBy || 'Lokalsamordnare';
    const created = fastighetStorage.createAttachment(req.body || {}, actor);
    if (created.scope === 'project' && created.parentId && !created.isFolder) {
      fastighetStorage.notifyProjectLeaderOnChange(
        created.parentId,
        actor,
        `Ny projektbilaga "${created.title}" uppladdad.`
      );
    }
    res.status(201).json(created);
  });

  app.patch('/api/attachments/:id', (req: Request, res: Response) => {
    const existing = fastighetStorage.getAttachmentById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Fil eller mapp hittades inte' });
    if (!requirePerm(req, res, scopeToModule(existing.scope), 'edit')) return;
    const user = getRequestUser(req);
    if (!canCareStaffAccessWoAttachment(user, existing.scope, existing.parentId)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara ändra bilagor i sina egna ärenden.' });
    }
    const updated = fastighetStorage.updateAttachment(req.params.id, req.body || {});
    res.json(updated);
  });

  app.post('/api/attachments/:id/version', (req: Request, res: Response) => {
    const existing = fastighetStorage.getAttachmentById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Fil hittades inte' });
    if (!requirePerm(req, res, scopeToModule(existing.scope), 'edit')) return;
    const user = getRequestUser(req);
    if (!canCareStaffAccessWoAttachment(user, existing.scope, existing.parentId)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara lägga till versioner i sina egna ärenden.' });
    }
    const size = Number(req.body?.fileSizeBytes) || 0;
    if (size > ATTACHMENT_MAX_BYTES) {
      return res.status(400).json({ error: 'Filen överskrider maxgränsen på 2,5 MB.' });
    }
    const actor = user?.name || 'Lokalsamordnare';
    const updated = fastighetStorage.addAttachmentVersion(req.params.id, req.body || {}, actor);
    res.json(updated);
  });

  app.delete('/api/attachments/:id', (req: Request, res: Response) => {
    const existing = fastighetStorage.getAttachmentById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Fil eller mapp hittades inte' });
    if (!requirePerm(req, res, scopeToModule(existing.scope), 'edit')) return;
    const user = getRequestUser(req);
    if (!canCareStaffAccessWoAttachment(user, existing.scope, existing.parentId)) {
      return res.status(403).json({ error: 'Vårdpersonal kan bara ta bort bilagor i sina egna ärenden.' });
    }
    const ok = fastighetStorage.deleteAttachment(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Fil eller mapp hittades inte' });
    res.json({ success: true });
  });

  // --- Property History Logs ---
  app.get('/api/property-logs', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    const propertyId = req.query.propertyId as string | undefined;
    res.json(fastighetStorage.getPropertyLogs(propertyId));
  });

  app.get('/api/occupancies', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    const propertyId = req.query.propertyId as string | undefined;
    res.json(fastighetStorage.getOccupancies(propertyId));
  });

  app.post('/api/occupancies', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    try {
      const actor = getRequestUser(req)?.name || 'Öppen användare (ej inloggad)';
      res.status(201).json(fastighetStorage.createOccupancy(req.body, actor));
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Kunde inte skapa verksamheten.' });
    }
  });

  app.patch('/api/occupancies/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    try {
      const actor = getRequestUser(req)?.name || 'Öppen användare (ej inloggad)';
      const updated = fastighetStorage.updateOccupancy(req.params.id, req.body || {}, actor);
      if (!updated) return res.status(404).json({ error: 'Verksamheten hittades inte' });
      res.json(updated);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Kunde inte uppdatera verksamheten.' });
    }
  });

  app.delete('/api/occupancies/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const actor = getRequestUser(req)?.name || 'Öppen användare (ej inloggad)';
    const ok = fastighetStorage.deleteOccupancy(req.params.id, actor);
    if (!ok) return res.status(404).json({ error: 'Verksamheten hittades inte' });
    res.json({ success: true });
  });

  // --- Fastighetssystem Suppliers ---
  app.get('/api/suppliers', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (
      user &&
      !canAccess(user, 'economy', 'read') &&
      !canAccess(user, 'orders', 'read') &&
      !canAccess(user, 'passage', 'read') &&
      !canAccess(user, 'properties', 'read')
    ) {
      return res.status(403).json({
        error: `Behörighet saknas för att läsa leverantörer (${user.role}).`,
      });
    }
    res.json(fastighetStorage.getSuppliers());
  });

  app.post('/api/suppliers', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      return res.status(400).json({ error: 'Leverantörsnamn krävs.' });
    }
    res.status(201).json(fastighetStorage.createSupplier({ ...req.body, name }));
  });

  app.patch('/api/suppliers/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const updated = fastighetStorage.updateSupplier(req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Leverantör hittades inte' });
    res.json(updated);
  });

  app.delete('/api/suppliers/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const ok = fastighetStorage.deleteSupplier(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Leverantör hittades inte' });
    res.json({ success: true });
  });

  // --- Fastighetssystem Property Owners (Fastighetsägare) ---
  app.get('/api/property-owners', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'read')) return;
    res.json(fastighetStorage.getPropertyOwners());
  });

  app.post('/api/property-owners', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    if (!name) {
      return res.status(400).json({ error: 'Namn på fastighetsägare krävs.' });
    }
    res.status(201).json(fastighetStorage.createPropertyOwner({ ...req.body, name }));
  });

  app.patch('/api/property-owners/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const updated = fastighetStorage.updatePropertyOwner(req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Fastighetsägare hittades inte' });
    res.json(updated);
  });

  app.delete('/api/property-owners/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'properties', 'edit')) return;
    const ok = fastighetStorage.deletePropertyOwner(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Fastighetsägare hittades inte' });
    res.json({ deleted: true });
  });

  // --- Fastighetssystem Purchases & Annual Budget ---
  app.get('/api/purchases', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'read')) return;
    const year = req.query.year ? Number(req.query.year) : undefined;
    res.json(fastighetStorage.getAllPurchases(year));
  });

  app.post('/api/purchases', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const body = req.body || {};
    if (body.amountSek !== undefined) {
      const amt = Number(body.amountSek);
      if (!Number.isFinite(amt) || amt < 0 || amt > 1e12) {
        return res.status(400).json({ error: 'Belopp (amountSek) måste vara ett giltigt tal mellan 0 och 1 000 000 000 000.' });
      }
    }
    if (body.year !== undefined) {
      const validYear = parseValidYear(body.year);
      if (validYear === null) {
        return res.status(400).json({ error: 'Ogiltigt år (måste vara ett heltal mellan 2000 och 2100).' });
      }
      body.year = validYear;
    }
    res.status(201).json(fastighetStorage.createPurchase(body));
  });

  app.patch('/api/purchases/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const body = req.body || {};
    if (body.amountSek !== undefined) {
      const amt = Number(body.amountSek);
      if (!Number.isFinite(amt) || amt < 0 || amt > 1e12) {
        return res.status(400).json({ error: 'Belopp (amountSek) måste vara ett giltigt tal mellan 0 och 1 000 000 000 000.' });
      }
    }
    if (body.year !== undefined) {
      const validYear = parseValidYear(body.year);
      if (validYear === null) {
        return res.status(400).json({ error: 'Ogiltigt år (måste vara ett heltal mellan 2000 och 2100).' });
      }
      body.year = validYear;
    }
    const updated = fastighetStorage.updatePurchase(req.params.id, body);
    if (!updated) return res.status(404).json({ error: 'Beställningsrad hittades inte' });
    res.json(updated);
  });

  app.delete('/api/purchases/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const ok = fastighetStorage.deletePurchase(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Beställningsrad hittades inte' });
    res.json({ success: true });
  });

  app.get('/api/budget/:year', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'read')) return;
    const validYear = parseValidYear(req.params.year);
    if (validYear === null) {
      return res.status(400).json({ error: 'Ogiltigt budgetår (måste vara ett heltal mellan 2000 och 2100).' });
    }
    res.json(fastighetStorage.getBudget(validYear));
  });

  app.put('/api/budget/:year', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const validYear = parseValidYear(req.params.year);
    if (validYear === null) {
      return res.status(400).json({ error: 'Ogiltigt budgetår (måste vara ett heltal mellan 2000 och 2100).' });
    }
    const body = req.body || {};
    if (body.driftBudgetSek !== undefined) {
      const d = Number(body.driftBudgetSek);
      if (!Number.isFinite(d) || d < 0 || d > 1e12) {
        return res.status(400).json({ error: 'Driftbudget måste vara ett giltigt icke-negativt belopp.' });
      }
    }
    if (body.investBudgetSek !== undefined) {
      const inv = Number(body.investBudgetSek);
      if (!Number.isFinite(inv) || inv < 0 || inv > 1e12) {
        return res.status(400).json({ error: 'Investeringsbudget måste vara ett giltigt icke-negativt belopp.' });
      }
    }
    res.json(fastighetStorage.updateBudget(validYear, body));
  });

  // --- Register: kontroller/underhåll, avtal & garantier, avskrivningsklasser ---
  const registerGuard = (req: Request, res: Response, level: 'read' | 'edit') => {
    const kind = req.params.kind;
    if (!isRegisterKind(kind)) {
      res.status(404).json({ error: 'Okänt register' });
      return null;
    }
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return null;
    if (auth.user && !canAccessRegister(auth.user, kind, level)) {
      res.status(403).json({ error: `Behörighet saknas (${REGISTER_LABELS[kind]}: ${level}) för rollen ${auth.user.role}.` });
      return null;
    }
    return { kind, actor: auth.user?.name || 'Lokalsamordnare' };
  };

  app.get('/api/registers/:kind', (req: Request, res: Response) => {
    const g = registerGuard(req, res, 'read');
    if (!g) return;
    res.json(fastighetStorage.getRegister(g.kind));
  });

  app.post('/api/registers/:kind', (req: Request, res: Response) => {
    const g = registerGuard(req, res, 'edit');
    if (!g) return;
    const body = req.body || {};
    if (g.kind === 'maintenances' && !requireKnownProperty(res, body.propertyId, 'Kontrollen')) return;
    if (g.kind === 'components') {
      if (!requireKnownProperty(res, body.propertyId, 'Komponenten')) return;
      const errors = validateComponentInput(body);
      if (errors.length) return res.status(400).json({ error: errors.join(' ') });
    }
    if (g.kind === 'contracts') {
      const ids: unknown[] = Array.isArray(body.propertyIds) ? body.propertyIds : [];
      if (ids.length === 0 || !ids.every((id) => typeof id === 'string' && storage.getPropertyById(id))) {
        return res.status(400).json({ error: 'Avtalet måste höra till minst en befintlig fastighet.' });
      }
      if (body.annualCost !== undefined && (!Number.isFinite(Number(body.annualCost)) || Number(body.annualCost) < 0)) {
        return res.status(400).json({ error: 'Årskostnad (annualCost) får inte vara negativ eller ogiltig.' });
      }
    }
    if (g.kind === 'depreciationClasses') {
      if (body.years !== undefined && (!Number.isFinite(Number(body.years)) || Number(body.years) <= 0)) {
        return res.status(400).json({ error: 'Avskrivningstid (years) måste vara större än 0.' });
      }
      if (body.rate !== undefined && (!Number.isFinite(Number(body.rate)) || Number(body.rate) < 0 || Number(body.rate) > 100)) {
        return res.status(400).json({ error: 'Avskrivningssats (rate) måste vara ett giltigt tal mellan 0 och 100.' });
      }
    }
    res.status(201).json(fastighetStorage.createRegisterItem(g.kind, body, g.actor));
  });

  app.patch('/api/registers/:kind/:id', (req: Request, res: Response) => {
    const g = registerGuard(req, res, 'edit');
    if (!g) return;
    const body = req.body || {};
    if (g.kind === 'maintenances' && body.propertyId !== undefined && !requireKnownProperty(res, body.propertyId, 'Kontrollen')) return;
    if (g.kind === 'components') {
      if (body.propertyId !== undefined && !requireKnownProperty(res, body.propertyId, 'Komponenten')) return;
      const errors = validateComponentInput(body, { partial: true });
      if (errors.length) return res.status(400).json({ error: errors.join(' ') });
      const current = fastighetStorage.getRegister('components').find((c) => c.id === req.params.id);
      if (!current) return res.status(404).json({ error: 'Posten hittades inte' });
      if (
        typeof body.expectedUpdatedAt === 'string' &&
        body.expectedUpdatedAt &&
        current.updatedAt &&
        body.expectedUpdatedAt !== current.updatedAt
      ) {
        return res.status(409).json({
          error: 'Komponenten har ändrats av någon annan sedan den öppnades. Ladda om och försök igen.',
          latest: current,
        });
      }
      delete body.expectedUpdatedAt;
      body.updatedBy = g.actor;
    }
    if (g.kind === 'contracts') {
      if (body.propertyIds !== undefined) {
        const ids: unknown[] = Array.isArray(body.propertyIds) ? body.propertyIds : [];
        if (ids.length === 0 || !ids.every((id) => typeof id === 'string' && storage.getPropertyById(id))) {
          return res.status(400).json({ error: 'Avtalet måste höra till minst en befintlig fastighet.' });
        }
      }
      if (body.annualCost !== undefined && (!Number.isFinite(Number(body.annualCost)) || Number(body.annualCost) < 0)) {
        return res.status(400).json({ error: 'Årskostnad (annualCost) får inte vara negativ eller ogiltig.' });
      }
    }
    if (g.kind === 'depreciationClasses') {
      if (body.years !== undefined && (!Number.isFinite(Number(body.years)) || Number(body.years) <= 0)) {
        return res.status(400).json({ error: 'Avskrivningstid (years) måste vara större än 0.' });
      }
      if (body.rate !== undefined && (!Number.isFinite(Number(body.rate)) || Number(body.rate) < 0 || Number(body.rate) > 100)) {
        return res.status(400).json({ error: 'Avskrivningssats (rate) måste vara ett giltigt tal mellan 0 och 100.' });
      }
    }
    const updated = fastighetStorage.updateRegisterItem(g.kind, req.params.id, body);
    if (!updated) return res.status(404).json({ error: 'Posten hittades inte' });
    res.json(updated);
  });

  app.delete('/api/registers/:kind/:id', (req: Request, res: Response) => {
    const g = registerGuard(req, res, 'edit');
    if (!g) return;
    if (!fastighetStorage.deleteRegisterItem(g.kind, req.params.id)) {
      return res.status(404).json({ error: 'Posten hittades inte' });
    }
    res.json({ success: true });
  });

  app.get('/api/depreciation-method', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'read')) return;
    res.json({ method: fastighetStorage.getDepreciationMethod() });
  });

  app.put('/api/depreciation-method', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const m = req.body?.method;
    if (!['linear', 'half_1', 'half_2', 'diminish'].includes(m)) {
      return res.status(400).json({ error: 'Okänd avskrivningsmetod' });
    }
    res.json({ method: fastighetStorage.setDepreciationMethod(m) });
  });

  app.get('/api/pilot/fastigheter', (_req: Request, res: Response) => {
    if (!fastigheterPilot) return res.sendStatus(404);
    res.json(storage.getAllProperties().filter(p => !p.archived).map(p => ({
      objectNo: p.objectNo || '',
      name: p.name || '',
      address: p.address || '',
      municipality: p.municipality || '',
      areaSqm: typeof p.areaSqm === 'number' && p.areaSqm > 0
        ? p.areaSqm : typeof p.totalAreaM2 === 'number' && p.totalAreaM2 > 0 ? p.totalAreaM2 : null,
    })));
  });

  // --- Fastighetssystem Årshjul (Planned Actions) ---
  app.get('/api/planned', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'annual', 'read')) return;
    const year = req.query.year ? Number(req.query.year) : undefined;
    res.json(fastighetStorage.getPlannedActions(year));
  });

  app.post('/api/planned', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'annual', 'edit')) return;
    const body = req.body || {};
    if (body.month !== undefined) {
      const m = Number(body.month);
      if (!Number.isInteger(m) || m < 1 || m > 12) {
        return res.status(400).json({ error: 'Månad (month) måste vara ett heltal mellan 1 och 12.' });
      }
    }
    if (body.year !== undefined && parseValidYear(body.year) === null) {
      return res.status(400).json({ error: 'Ogiltigt år (måste vara ett heltal mellan 2000 och 2100).' });
    }
    res.status(201).json(fastighetStorage.createPlannedAction(body));
  });

  app.patch('/api/planned/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'annual', 'edit')) return;
    const body = req.body || {};
    if (body.month !== undefined) {
      const m = Number(body.month);
      if (!Number.isInteger(m) || m < 1 || m > 12) {
        return res.status(400).json({ error: 'Månad (month) måste vara ett heltal mellan 1 och 12.' });
      }
    }
    const updated = fastighetStorage.updatePlannedAction(req.params.id, body);
    if (!updated) return res.status(404).json({ error: 'Planerad åtgärd hittades inte' });
    res.json(updated);
  });

  app.delete('/api/planned/:id', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'annual', 'edit')) return;
    const ok = fastighetStorage.deletePlannedAction(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Planerad åtgärd hittades inte' });
    res.json({ success: true });
  });

  app.post('/api/planned/:id/create-wo', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'annual', 'edit')) return;
    if (!requirePerm(req, res, 'workorders', 'edit')) return;
    const action = fastighetStorage.getPlannedActions().find(item => item.id === req.params.id);
    if (!action) return res.status(404).json({ error: 'Kontrollen finns inte längre.' });
    if (action.woId) return res.status(409).json({ error: 'Kontrollen har redan ett ärende.' });
    const property = action.propertyId ? storage.getPropertyById(action.propertyId) : undefined;
    if (!property || property.archived) {
      return res.status(400).json({ error: 'Kontrollen måste vara kopplad till en aktiv lokal innan ett ärende kan skapas.' });
    }
    const result = fastighetStorage.createWorkOrderFromPlannedAction(req.params.id);
    if (!result) return res.status(404).json({ error: 'Kunde inte skapa ärende från årshjulet' });
    res.status(201).json(result);
  });

  // --- Användare, Inloggning, Roller & Behörigheter ---
  app.get('/api/auth/status', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const status = fastighetStorage.getAuthStatus();
    const dbStatus = getLocalDbStatus();
    const dbMeta = {
      dbEngine: dbStatus.engine || (sqliteMode ? 'sqlite' : 'json'),
      dbConnected: Boolean(dbStatus.dbConnected && !dbStatus.detached),
      dbDetached: Boolean(dbStatus.detached),
      dbFileName: dbStatus.fileName || path.basename(getLocalDbPath()),
      dbFileExists: Boolean(dbStatus.fileExists),
      propertyCount: dbStatus.detached ? 0 : storage.getAllProperties().length,
    };
    const localSetupAllowed = localFirstRunAllowed(req) && !status.expressInitialized;
    const moduleConfig = fastighetStorage.getModuleConfig();
    const setup = {
      ...(localSetupAllowed
        ? { localSetupAllowed, serverFileExists: fs.existsSync(getLocalDbPath()) }
        : {}),
      setupCompleted: Boolean(moduleConfig.setup?.completedAt),
      coordinatorPasswordless: fastighetStorage.coordinatorPasswordlessEnabled(),
      orgName: moduleConfig.orgName || undefined,
      orgCity: moduleConfig.orgCity || undefined,
      maintenance: evaluateMaintenance(moduleConfig.maintenance),
    };
    if (sqliteLocalMode) return res.json({
      sqliteLocalCoordinator: true, localCoordinatorReady: localCoordinatorReady(),
      expressInitialized: status.expressInitialized, envAdminConfigured: status.envAdminConfigured, ...dbMeta, ...setup,
    });
    res.json(fastigheterPilot ? { fastigheterPilot: true, ...dbMeta, ...setup } : { ...status, ...dbMeta, ...setup });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const authSource = extractAuthSource(req);
    const token = authSource.token;
    const session = lookupSession(token);
    if (!token || !session) {
      return res.json({ authenticated: false });
    }
    const user = fastighetStorage.getUserById(session.userId);
    if (!user || !user.active || (fastigheterPilot && (user.role !== 'admin' || session.role !== 'admin'))) {
      activeSessions.delete(token);
      clearSessionCookie(req, res);
      return res.json({ authenticated: false });
    }
    return res.json({
      authenticated: true,
      user,
      ...(authSource.viaCookie ? {} : { token }),
      mustChangePassword: Boolean(user.mustChangePassword),
    });
  });

  app.post('/api/auth/enter-fastigheter', (_req: Request, res: Response) => {
    return res.status(403).json({ error: 'Inloggning med användarnamn och lösenord krävs.' });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const authSource = extractAuthSource(req);
    if (authSource.viaCookie && !isValidCookieMutationRequest(req)) {
      return res.status(403).json({ error: 'Ogiltig förfrågan.' });
    }
    if (authSource.token) {
      activeSessions.delete(authSource.token);
    }
    const localSqlite = sqliteRoot();
    if (localSqlite) {
      releaseEditLease(localSqlite);
    }
    clearSessionCookie(req, res);
    res.json({ success: true });
  });

  app.post('/api/database/lease/release', (_req: Request, res: Response) => {
    const localSqlite = sqliteRoot();
    if (!localSqlite) return res.json({ ok: true, released: false });
    const released = releaseEditLease(localSqlite);
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ ok: true, released });
  });

  app.post('/api/auth/bootstrap', (req: Request, res: Response) => {
    if (!localFirstRunAllowed(req) || req.get('X-Requested-With') !== 'OmniFASTIGHET') {
      return res.status(403).json({ error: 'Databas och första Admin-konto kan bara sättas upp lokalt.' });
    }
    const ip = getClientIp(req);
    if (isLoginRateLimited(ip)) {
      return res.status(429).json({
        error: 'För många försök. Vänta 15 minuter och försök igen.',
      });
    }
    const status = fastighetStorage.getAuthStatus();
    if (status.expressInitialized || status.envAdminConfigured) {
      recordLoginFailure(ip);
      return res.status(403).json({
        error: 'Administratörskontot är redan aktiverat. Logga in med befintliga uppgifter.',
      });
    }
    const { password, migrateBundle, setup: setupInput } = req.body || {};
    const cleanPassword = String(password || '');
    if (setupInput !== undefined) {
      const setupError = validateFirstRunSetup(setupInput || {});
      if (setupError) return res.status(400).json({ error: setupError });
    }
    if (cleanPassword.length < 8) {
      recordLoginFailure(ip);
      return res.status(400).json({ error: 'Lösenordet måste vara minst 8 tecken.' });
    }
    if (migrateBundle && (!isFirstRunBackup(migrateBundle) || fs.existsSync(getLocalDbPath()))) {
      return res.status(409).json({ error: 'Ingen fil lästes in. En befintlig databas skrivs inte över.' });
    }
    const before = structuredClone(fastighetStorage.exportBackup());
    let result: ReturnType<typeof fastighetStorage.bootstrapExpressAdmin>;
    try {
      if (migrateBundle) fastighetStorage.restoreBackup(migrateBundle, ['all'], false);
      result = fastighetStorage.bootstrapExpressAdmin(cleanPassword, false);
      if (!('error' in result) && setupInput) {
        fastighetStorage.applyFirstRunSetup(setupInput);
      }
      if ('error' in result || result.user.role !== 'admin' || !saveLocalDb(firstRunStoredBundle(migrateBundle), false, true)) {
        throw new Error('Databasen kunde inte sparas säkert.');
      }
    } catch {
      fastighetStorage.restoreBackup(before, ['all'], false);
      return res.status(409).json({ error: 'Databasen kunde inte aktiveras säkert. Ingen fil ersattes.' });
    }
    refreshAfterSqliteSetup();
    if (sqliteMode && oneDriveSync.getConfig().enabled) {
      ensureLocalRecordStoreReady();
      void oneDriveSync.start();
    }
    clearLoginFailures(ip);
    const token = issueSessionToken(result.user);
    setSessionCookie(req, res, token);
    res.status(201).json({ ...result, token });
  });

  // Lösenordsfri lokalsamordnare — bara om admin aktiverat det i
  // första-gången-inställningarna. Endast för betrott lokalt nätverk.
  app.post('/api/auth/coordinator-login', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (req.get('X-Requested-With') !== 'OmniFASTIGHET') {
      return res.status(403).json({ error: 'Ogiltig förfrågan.' });
    }
    const ip = getClientIp(req);
    if (isLoginRateLimited(ip)) {
      return res.status(429).json({ error: 'För många försök. Vänta 15 minuter och försök igen.' });
    }
    const user = fastighetStorage.getCoordinatorUser();
    if (!user) {
      recordLoginFailure(ip);
      return res.status(403).json({
        error: 'Lösenordsfri inloggning för lokalsamordnare är inte aktiverad. Admin aktiverar den under Inställningar → Moduler.',
      });
    }
    clearLoginFailures(ip);
    const token = issueSessionToken(user);
    setSessionCookie(req, res, token);
    res.json({ user, token, mustChangePassword: false });
  });

  app.post('/api/auth/connect-db', (req: Request, res: Response) => {
    if (!localFirstRunAllowed(req) || req.get('X-Requested-With') !== 'OmniFASTIGHET') {
      return res.status(403).json({ error: 'Databas och första Admin-konto kan bara sättas upp lokalt.' });
    }
    const ip = getClientIp(req);
    if (isLoginRateLimited(ip)) {
      return res.status(429).json({
        error: 'För många försök. Vänta 15 minuter och försök igen.',
      });
    }
    const status = fastighetStorage.getAuthStatus();
    if (status.expressInitialized || status.envAdminConfigured) {
      recordLoginFailure(ip);
      return res.status(403).json({
        error: 'Databasen är redan kopplad och aktiverad. Logga in med befintliga uppgifter.',
      });
    }
    const { bundle } = req.body || {};
    if (!isFirstRunBackup(bundle)) {
      recordLoginFailure(ip);
      return res.status(400).json({ error: 'Välj en komplett FASTIGHETSSYSTEM-databasfil.' });
    }
    if (fs.existsSync(getLocalDbPath())) {
      return res.status(409).json({ error: 'En befintlig databas skrivs inte över.' });
    }
    const before = structuredClone(fastighetStorage.exportBackup());
    let result: ReturnType<typeof fastighetStorage.connectDatabaseBundle>;
    try {
      result = fastighetStorage.connectDatabaseBundle(bundle);
      if ('error' in result) {
        fastighetStorage.restoreBackup(before, ['all'], false);
        recordLoginFailure(ip);
        return res.status(400).json(result);
      }
      if (!saveLocalDb(firstRunStoredBundle(bundle), false, true)) throw new Error('Databasen kunde inte sparas säkert.');
    } catch {
      fastighetStorage.restoreBackup(before, ['all'], false);
      return res.status(409).json({ error: 'Databasen kunde inte anslutas säkert. Ingen fil ersattes.' });
    }
    refreshAfterSqliteSetup();
    if (sqliteMode && oneDriveSync.getConfig().enabled) {
      ensureLocalRecordStoreReady();
      void oneDriveSync.start();
    }
    clearLoginFailures(ip);
    res.json(result);
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const ip = getClientIp(req);
    if (isLoginRateLimited(ip)) {
      return res.status(429).json({
        error: 'För många misslyckade inloggningsförsök. Vänta 15 minuter och försök igen.',
      });
    }
    const { username, password } = req.body || {};
    const result = fastighetStorage.authenticateUser(String(username || ''), String(password || ''));
    if ('error' in result) {
      recordLoginFailure(ip);
      return res.status(401).json({ error: result.error });
    }
    if (!result.user?.id) {
      return res.status(500).json({ error: 'Användarkontot saknar giltigt ID.' });
    }
    if (fastigheterPilot && result.user.role !== 'admin') {
      return res.status(403).json({ error: 'Endast administratörer får logga in.' });
    }
    clearLoginFailures(ip);
    const token = issueSessionToken(result.user);
    setSessionCookie(req, res, token);
    res.json({ ...result, token });
  });

  app.post('/api/auth/change-password', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const current = auth.user;
    if (!current || !auth.session) {
      return res.status(401).json({ error: 'Ingen inloggad användare angiven.' });
    }
    const { currentPassword, newPassword } = req.body || {};
    if (!current.mustChangePassword) {
      if (!currentPassword || !fastighetStorage.verifyUserPassword(current.id, String(currentPassword))) {
        return res.status(400).json({ error: 'Nuvarande lösenord krävs och måste vara korrekt.' });
      }
    }
    const result = fastighetStorage.setUserPassword(current.id, String(newPassword || ''), false);
    if ('error' in result) {
      return res.status(400).json({ error: result.error });
    }
    const currentToken = extractBearerToken(req);
    revokeUserSessions(current.id, currentToken);
    res.json(result);
  });

  app.post('/api/auth/set-password', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const { userId, password, mustChangePassword } = req.body || {};
    if (!userId) {
      return res.status(400).json({ error: 'userId krävs.' });
    }
    const result = fastighetStorage.setUserPassword(
      String(userId),
      String(password || ''),
      mustChangePassword !== false
    );
    if ('error' in result) {
      return res.status(400).json({ error: result.error });
    }
    revokeUserSessions(String(userId));
    res.json(result);
  });

  app.post('/api/admin/grunddata', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.json(fastighetStorage.ensurePublicGrunddata());
  });

  app.get('/api/auth/users', (req: Request, res: Response) => {
    const user = getRequestUser(req);
    if (user && user.role !== 'admin') {
      return res.json([user]);
    }
    res.json(fastighetStorage.getUsers());
  });

  app.get('/api/users', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.json(fastighetStorage.getUsers());
  });

  app.patch('/api/admin/table-cell', (req: Request, res: Response) => {
    const actor = requireAdmin(req, res);
    if (!actor) return;
    const { table, id, field, expected, value } = req.body ?? {};
    if (typeof table !== 'string' || typeof id !== 'string' || !id || typeof field !== 'string' ||
        (typeof expected !== 'string' && expected !== null)) return res.status(400).json({ error: 'Ogiltig celländring.' });
    let text: string;
    try { text = validateAdminCell(table, field, value); }
    catch (error) { return res.status(400).json({ error: (error as Error).message }); }
    const before = table === 'users' ? fastighetStorage.getUserById(id) :
      table === 'properties' ? storage.getPropertyById(id) :
      table === 'occupancies' ? fastighetStorage.getOccupancies().find(row => row.id === id) :
      table === 'projects' ? storage.getProjectById(id) : undefined;
    if (!before) return res.status(404).json({ error: 'Raden finns inte längre.' });
    const current = Reflect.get(before, field);
    if ((current ?? null) !== expected) return res.status(409).json({ error: 'Fältet har ändrats. Ladda om databasen och försök igen.' });
    if (current === text) return res.json({ value: text });
    const update = { [field]: text };
    try {
      if (table === 'users') fastighetStorage.updateUser(id, update);
      if (table === 'properties') {
        storage.updateProperty(id, { ...update, updatedAt: new Date().toISOString(), updatedBy: actor.name });
        fastighetStorage.appendPropertyLog(id, actor.name, `Ändrade ${field} i tabellvyn`);
      }
      if (table === 'occupancies') fastighetStorage.updateOccupancy(id, update, actor.name);
      if (table === 'projects') storage.updateProject(id, { ...update, updatedBy: actor.name });
    } catch (error) { return res.status(400).json({ error: (error as Error).message }); }
    if (!saveLocalDb(fastighetStorage.exportBackup())) {
      return res.status(503).json({ error: 'Databasfilen kunde inte sparas. Ändringen kan finnas i den körande servern, men är inte bekräftad på disk.' });
    }
    try {
      const disk = JSON.parse(fs.readFileSync(getLocalDbPath(), 'utf8'));
      const written = disk?.data?.[table]?.find((row: { id: string }) => row.id === id);
      if (written?.[field] !== text) {
        return res.status(409).json({ error: 'Databasfilen ändrades samtidigt. Läs in databasen igen innan du redigerar vidare.' });
      }
    } catch {
      return res.status(503).json({ error: 'Kunde inte bekräfta cellen i databasfilen.' });
    }
    res.json({ value: text });
  });

  app.post('/api/users', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const body = req.body || {};
    const name = typeof body.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return res.status(400).json({ error: 'Användarens namn krävs.' });
    }
    if (body.password !== undefined && String(body.password).length > 0 && String(body.password).length < 8) {
      return res.status(400).json({ error: 'Lösenordet måste vara minst 8 tecken.' });
    }
    const candidateUsername = String(body.username || body.email?.split('@')?.[0] || name.split(/\s+/)[0] || '')
      .trim()
      .toLowerCase();
    if (candidateUsername && fastighetStorage.hasUsername(candidateUsername)) {
      return res.status(409).json({ error: `Användarnamnet "${candidateUsername}" används redan.` });
    }
    const created = fastighetStorage.createUser({ ...body, name });
    res.status(201).json(created);
  });

  app.patch('/api/users/:id', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const updated = fastighetStorage.updateUser(req.params.id, req.body);
    if (!updated) return res.status(404).json({ error: 'Användare hittades inte' });
    if (updated.active === false) {
      revokeUserSessions(updated.id);
    }
    res.json(updated);
  });

  app.put('/api/users/:id/profile', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const current = auth.user;
    if (current && current.id !== req.params.id && current.role !== 'admin') {
      return res.status(403).json({ error: 'Du kan bara ändra din egen profil' });
    }
    const profile = fastighetStorage.updateUserProfile(req.params.id, req.body || {});
    if (!profile) return res.status(404).json({ error: 'Användare hittades inte' });
    res.json(profile);
  });

  // --- Nyheter (News Feed) ---
  app.get('/api/news', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'dashboard', 'read')) return;
    const user = getRequestUser(req);
    const includeExpired = req.query.all === '1';
    res.json(fastighetStorage.getNews(user?.role, includeExpired));
  });

  app.post('/api/news', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canManageNews(user)) {
      return res.status(403).json({
        error: 'Behörighet saknas — endast Administratör, Dispatcher eller användare med nyhetsbehörighet får publicera nyheter.',
      });
    }
    const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    if (!title) {
      return res.status(400).json({ error: 'Nyhetsrubrik (title) krävs.' });
    }
    const created = fastighetStorage.createNews({ ...(req.body || {}), title }, user?.name || 'Administratör');
    res.status(201).json(created);
  });

  app.patch('/api/news/:id', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canManageNews(user)) {
      return res.status(403).json({
        error: 'Behörighet saknas — endast Administratör, Dispatcher eller användare med nyhetsbehörighet får redigera nyheter.',
      });
    }
    const updated = fastighetStorage.updateNews(req.params.id, req.body || {});
    if (!updated) return res.status(404).json({ error: 'Nyhet hittades inte' });
    res.json(updated);
  });

  app.delete('/api/news/:id', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canManageNews(user)) {
      return res.status(403).json({
        error: 'Behörighet saknas — endast Administratör, Dispatcher eller användare med nyhetsbehörighet får ta bort nyheter.',
      });
    }
    const ok = fastighetStorage.deleteNews(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Nyhet hittades inte' });
    res.json({ success: true });
  });

  // --- Frånvaro & Omfördelning ---
  app.get('/api/absences', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'workorders', 'read')) return;
    res.json(fastighetStorage.getAbsences(req.query.from as string | undefined, req.query.to as string | undefined));
  });

  app.post('/api/absences', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canManageAbsences(user)) {
      return res.status(403).json({ error: 'Behörighet saknas för att registrera frånvaro.' });
    }
    const fromStr = String(req.body?.from || '').trim();
    const toStr = String(req.body?.to || '').trim();
    if (fromStr && toStr && toStr < fromStr) {
      return res.status(400).json({ error: 'Slutdatum kan inte vara före startdatum.' });
    }
    try {
      const actor = user?.name || 'Lokalsamordnare';
      const created = fastighetStorage.createAbsence(req.body || {}, actor);
      res.status(201).json(created);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Ogiltig ledighetsregistrering.' });
    }
  });

  app.patch('/api/absences/:id', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canManageAbsences(user)) {
      return res.status(403).json({ error: 'Behörighet saknas för att uppdatera frånvaro.' });
    }
    const fromStr = String(req.body?.from || '').trim();
    const toStr = String(req.body?.to || '').trim();
    if (fromStr && toStr && toStr < fromStr) {
      return res.status(400).json({ error: 'Slutdatum kan inte vara före startdatum.' });
    }
    try {
      const updated = fastighetStorage.updateAbsence(req.params.id, req.body || {});
      if (!updated) return res.status(404).json({ error: 'Frånvaro hittades inte' });
      res.json(updated);
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Ogiltig uppdatering av ledighet.' });
    }
  });

  app.delete('/api/absences/:id', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canManageAbsences(user)) {
      return res.status(403).json({ error: 'Behörighet saknas för att ta bort frånvaro.' });
    }
    const ok = fastighetStorage.deleteAbsence(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Frånvaro hittades inte' });
    res.json({ success: true });
  });

  app.post('/api/absences/:id/reassign', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (user && !canManageAbsences(user)) {
      return res.status(403).json({ error: 'Behörighet saknas för att omfördela ärenden.' });
    }
    const exists = fastighetStorage.getAbsences().some((a) => a.id === req.params.id);
    if (!exists) {
      return res.status(404).json({ error: 'Frånvaro hittades inte' });
    }
    const moves = Array.isArray(req.body?.moves) ? req.body.moves : [];
    const actor = user?.name || 'Lokalsamordnare';
    res.json(fastighetStorage.reassignWorkOrdersForAbsence(req.params.id, moves, actor));
  });

  // --- Notiser ---
  app.get('/api/notifications', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'dashboard', 'read')) return;
    const user = getRequestUser(req);
    const requested = req.query.user as string | undefined;
    const userName = user && user.role !== 'admin' ? user.name : requested || user?.name;
    res.json(fastighetStorage.getNotifications(userName));
  });

  app.post('/api/notifications/:id/read', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'dashboard', 'read')) return;
    const user = getRequestUser(req);
    const existing = fastighetStorage.getNotificationById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Notis hittades inte' });
    if (user && user.role !== 'admin' && existing.to && existing.to !== user.name) {
      return res.status(403).json({ error: 'Du kan bara markera dina egna notiser som lästa.' });
    }
    const updated = fastighetStorage.markNotificationRead(req.params.id);
    if (!updated) return res.status(404).json({ error: 'Notis hittades inte' });
    res.json(updated);
  });

  app.post('/api/notifications/read-all', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'dashboard', 'read')) return;
    const user = getRequestUser(req);
    const requested = req.body?.user as string | undefined;
    const userName = user && user.role !== 'admin' ? user.name : requested || user?.name;
    res.json(fastighetStorage.markAllNotificationsRead(userName));
  });

  app.post('/api/notifications/check-expiry', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'dashboard', 'read')) return;
    const created = fastighetStorage.checkExpiryNotifications();
    res.json({ created });
  });

  // --- Ekonomi → Utfall Excel & Manuell Inmatning (Outcome) ---
  app.get('/api/outcome', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'read')) return;
    const year = req.query.year ? Number(req.query.year) : undefined;
    res.json(fastighetStorage.getOutcome(year));
  });

  app.post('/api/outcome/import', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const actor = getRequestUser(req)?.name || 'Ekonom';
    const validYear = parseValidYear(req.body?.year);
    if (validYear === null || !Array.isArray(req.body?.periods)) {
      return res.status(400).json({ error: 'Ogiltig utfallsdata (giltigt år 2000–2100 och periods-lista krävs).' });
    }
    const validPeriods = req.body.periods.every(
      (p: unknown) => p !== null && typeof p === 'object' && !Array.isArray(p)
    );
    if (!validPeriods) {
      return res.status(400).json({ error: 'Ogiltigt format i periods-listan.' });
    }
    try {
      res.status(201).json(fastighetStorage.importOutcome({ ...req.body, year: validYear }, actor));
    } catch (e) {
      res.status(400).json({ error: e instanceof Error ? e.message : 'Ogiltig utfallsdata' });
    }
  });

  app.post('/api/outcome/manual', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const actor = getRequestUser(req)?.name || 'Ekonom';
    const { year, date, kind, sek, supplier, text, konto, obj } = req.body || {};
    const validYear = parseValidYear(year);
    if (validYear === null) {
      return res.status(400).json({ error: 'Ogiltigt år (måste vara ett heltal mellan 2000 och 2100).' });
    }
    if (!isValidIsoDateString(date)) {
      return res.status(400).json({ error: 'Ogiltigt datumformat (YYYY-MM-DD krävs).' });
    }
    const sekNum = Number(sek);
    if (!Number.isFinite(sekNum) || sekNum < 0 || sekNum > 1e12) {
      return res.status(400).json({ error: 'Belopp (sek) måste vara ett giltigt icke-negativt tal.' });
    }
    res.status(201).json(
      fastighetStorage.addManualOutcomeRow(
        validYear,
        { date: String(date).slice(0, 10), kind: kind === 'invest' ? 'invest' : 'drift', sek: sekNum, supplier, text, konto, obj },
        actor
      )
    );
  });

  app.post('/api/outcome/manual/import', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const actor = getRequestUser(req)?.name || 'Ekonom';
    const { year, rows } = req.body || {};
    const validYear = parseValidYear(year);
    if (validYear === null || !Array.isArray(rows)) {
      return res.status(400).json({ error: 'Giltigt år (2000–2100) och rader krävs' });
    }
    res.status(201).json(fastighetStorage.importManualOutcomeRows(validYear, rows, actor));
  });

  app.put('/api/outcome/manual/:year/budget', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const validYear = parseValidYear(req.params.year);
    if (validYear === null) {
      return res.status(400).json({ error: 'Ogiltigt år (måste vara ett heltal mellan 2000 och 2100).' });
    }
    const actor = getRequestUser(req)?.name || 'Ekonom';
    res.json(fastighetStorage.updateManualOutcomeBudget(validYear, req.body || {}, actor));
  });

  app.delete('/api/outcome/manual/:year/rows/:rid', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const validYear = parseValidYear(req.params.year);
    if (validYear === null) {
      return res.status(400).json({ error: 'Ogiltigt år.' });
    }
    const updated = fastighetStorage.deleteManualOutcomeRow(validYear, req.params.rid);
    if (!updated) return res.status(404).json({ error: 'Utfallsår hittades inte' });
    res.json(updated);
  });

  app.delete('/api/outcome/:year', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'economy', 'edit')) return;
    const validYear = parseValidYear(req.params.year);
    if (validYear === null) {
      return res.status(400).json({ error: 'Ogiltigt år.' });
    }
    const ok = fastighetStorage.deleteOutcome(validYear);
    if (!ok) return res.status(404).json({ error: 'Inget utfall för detta år' });
    res.json({ success: true });
  });

  function getAuthorizedReminderSource(user: AppUser, ref: LinkedReminderRef): ReminderTodoSource | null {
    const mods = fastighetStorage.getModuleConfig().modules;
    const readableProperty=(id?:string)=>canAccess(user,'properties','read') && id ? storage.getPropertyById(id) : undefined;
    if (ref.sourceType === 'workorder') {
      if (mods?.workorders === false || !canAccess(user,'workorders','read')) return null;
      const item = fastighetStorage.getWorkOrderById(ref.sourceId);
      if (!item || item.archived || (user.role==='care_staff' && !isOwnWorkOrder(user,item))) return null;
      const property = readableProperty(item.propertyId);
      return buildWorkOrderReminderSource(item,property?[property]:[]);
    }
    if (ref.sourceType === 'project') {
      if (mods?.projects === false || !canAccess(user,'projects','read')) return null;
      const item = storage.getProjectById(ref.sourceId);
      if (!item || item.archived) return null;
      const property = readableProperty(item.propertyId);
      return buildProjectReminderSource(item,property?[property]:[]);
    }
    if (ref.sourceType === 'property') {
      if (!canAccess(user,'properties','read')) return null;
      const item=storage.getPropertyById(ref.sourceId);
      return item && !item.archived ? buildPropertyReminderSource(item) : null;
    }
    if (mods?.annual === false || !canAccess(user,'annual','read')) return null;
    const item=fastighetStorage.getPlannedActions().find(a=>a.id===ref.sourceId);
    if (!item) return null;
    const property=readableProperty(item.propertyId);
    return buildActionReminderSource(item,property?[property]:[]);
  }

  app.post('/api/todos/linked-reminder', (req:Request,res:Response) => {
    if (!requirePerm(req,res,'dashboard','read')) return;
    const user=getRequestUser(req);
    if (!user) return res.status(401).json({error:'Inloggning krävs.'});
    const ref=parseLinkedReminder(req.body?.sourceKey);
    if (!ref) return res.status(400).json({error:'Ogiltig källa för påminnelsen.'});
    const source=getAuthorizedReminderSource(user,ref);
    if (!source) return res.status(404).json({error:'Källan finns inte eller är inte tillgänglig.'});
    const when=req.body?.reminderAt;
    if(when!==null && (typeof when!=='string' || when.length>40 || !normalizeReminderSchedule(when))){
      return res.status(400).json({error:'Ange datum och tid för påminnelsen.'});
    }
    // Compute and persist synchronously so repeat or concurrent clicks reuse the same personal row.
    const plan=planReminderTodoSync({source:{...source,notes:undefined,remindAt:when||''},ownerUserId:user.id,
      existingTodos:fastighetStorage.getTodos()});
    const todo=plan.action==='create'&&plan.payload?.text
      ? fastighetStorage.createTodo({...plan.payload,text:plan.payload.text,ownerUserId:user.id,createdBy:user.name})
      : plan.existingTodoId && plan.payload ? fastighetStorage.updateTodo(plan.existingTodoId,plan.payload) : null;
    res.json(todo??null);
  });

  // --- Todos (Personliga uppgifter & App-admin Todo-lista) ---
  app.get('/api/todos', (req: Request, res: Response) => {
    if (!requirePerm(req, res, 'dashboard', 'read')) return;
    const user = getRequestUser(req);
    const allTodos = fastighetStorage.getTodos();
    if (!user) {
      return res.json(allTodos);
    }
    const visible = allTodos.filter((t) => {
      if (t.ownerUserId) {
        if (t.ownerUserId !== user.id) return false;
        const ref=readTodoReminderRef(t);
        return !ref || Boolean(getAuthorizedReminderSource(user,ref));
      }
      if (!canAccess(user, 'users', 'read')) {
        return t.category !== 'github' && t.category !== 'behörighet';
      }
      return true;
    });
    res.json(visible);
  });

  app.post('/api/todos', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    if (!req.body?.text || !String(req.body.text).trim()) {
      return res.status(400).json({ error: 'Text krävs' });
    }
    const sanitizeTodoImages = (raw: unknown) => {
      if (!Array.isArray(raw)) return undefined;
      return raw
        .slice(0, 6)
        .filter(
          (img): img is { id?: string; name?: string; dataUrl: string; addedAt?: string } =>
            Boolean(
              img &&
                typeof img === 'object' &&
                typeof (img as { dataUrl?: unknown }).dataUrl === 'string' &&
                /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test((img as { dataUrl: string }).dataUrl) &&
                (img as { dataUrl: string }).dataUrl.length <= 2_000_000
            )
        )
        .map((img, idx) => ({
          id: String(img.id || `timg-${Date.now()}-${idx}`),
          name: String(img.name || 'bild.jpg').slice(0, 120),
          dataUrl: img.dataUrl,
          addedAt: img.addedAt || new Date().toISOString(),
        }));
    };

    const wantsPersonal = Boolean(req.body?.ownerUserId);
    if (wantsPersonal) {
      const ownerId = user ? user.id : String(req.body.ownerUserId);
      const actorName = user?.name || 'Administratör';
      const created = fastighetStorage.createTodo({
        text: req.body.title || req.body.text,
        title: req.body.title || req.body.text,
        notes: req.body.notes !== undefined ? String(req.body.notes) : undefined,
        dueDate: req.body.dueDate !== undefined ? String(req.body.dueDate) : undefined,
        dueTime: req.body.dueTime !== undefined ? String(req.body.dueTime) : undefined,
        objectNo: req.body.objectNo !== undefined ? String(req.body.objectNo) : undefined,
        category: req.body.category ? String(req.body.category) : 'allmänt',
        important: req.body.important !== undefined ? Boolean(req.body.important) : undefined,
        myDayDate: req.body.myDayDate !== undefined ? req.body.myDayDate : undefined,
        repeat: req.body.repeat !== undefined ? req.body.repeat : undefined,
        subtasks: Array.isArray(req.body.subtasks) ? req.body.subtasks : undefined,
        images: sanitizeTodoImages(req.body.images),
        reminderAt: req.body.reminderAt !== undefined ? req.body.reminderAt : undefined,
        createdBy: actorName,
        updatedBy: actorName,
        ownerUserId: ownerId,
      });
      return res.status(201).json(created);
    }
    const cat = req.body?.category || 'github';
    const isAdminOnly = cat === 'github' || cat === 'behörighet';
    const canEditTodo =
      !user ||
      canAccess(user, 'users', 'edit') ||
      (!isAdminOnly &&
        (canAccess(user, 'projects', 'edit') || canAccess(user, 'workorders', 'edit')));
    if (!canEditTodo) {
      return res.status(403).json({ error: 'Behörighet saknas för att ändra App-admin / GitHub Todo' });
    }
    const created = fastighetStorage.createTodo({
      text: req.body.text,
      category: cat,
      images: sanitizeTodoImages(req.body.images),
      createdBy: user?.name || 'Administratör',
    });
    res.status(201).json(created);
  });

  app.patch('/api/todos/:id', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    const existing = fastighetStorage.getTodos().find((t) => t.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Uppgift hittades inte' });
    const sanitizeTodoImages = (raw: unknown) => {
      if (!Array.isArray(raw)) return undefined;
      return raw
        .slice(0, 6)
        .filter(
          (img): img is { id?: string; name?: string; dataUrl: string; addedAt?: string } =>
            Boolean(
              img &&
                typeof img === 'object' &&
                typeof (img as { dataUrl?: unknown }).dataUrl === 'string' &&
                /^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test((img as { dataUrl: string }).dataUrl) &&
                (img as { dataUrl: string }).dataUrl.length <= 2_000_000
            )
        )
        .map((img, idx) => ({
          id: String(img.id || `timg-${Date.now()}-${idx}`),
          name: String(img.name || 'bild.jpg').slice(0, 120),
          dataUrl: img.dataUrl,
          addedAt: img.addedAt || new Date().toISOString(),
        }));
    };
    if (existing.ownerUserId) {
      if (user && existing.ownerUserId !== user.id) {
        return res.status(403).json({ error: 'Du kan bara ändra dina egna uppgifter' });
      }
      const sourceRef=readTodoReminderRef(existing);
      if(sourceRef && (!user || !getAuthorizedReminderSource(user,sourceRef))) {
        return res.status(404).json({error:'Källan finns inte eller är inte tillgänglig.'});
      }
      const nextText =
        req.body?.title !== undefined
          ? String(req.body.title).trim()
          : req.body?.text !== undefined
          ? String(req.body.text).trim()
          : undefined;
      const updated = fastighetStorage.updateTodo(req.params.id, {
        ...(req.body?.done !== undefined ? { done: Boolean(req.body.done) } : {}),
        ...(nextText !== undefined ? { text: nextText, title: nextText } : {}),
        ...(req.body?.notes !== undefined ? { notes: String(req.body.notes) } : {}),
        ...(req.body?.dueDate !== undefined ? { dueDate: String(req.body.dueDate) } : {}),
        ...(req.body?.dueTime !== undefined ? { dueTime: String(req.body.dueTime) } : {}),
        ...(req.body?.objectNo !== undefined ? { objectNo: String(req.body.objectNo) } : {}),
        ...(req.body?.category !== undefined ? { category: String(req.body.category) } : {}),
        ...(req.body?.important !== undefined ? { important: Boolean(req.body.important) } : {}),
        ...(req.body?.myDayDate !== undefined ? { myDayDate: req.body.myDayDate } : {}),
        ...(req.body?.repeat !== undefined ? { repeat: req.body.repeat } : {}),
        ...(Array.isArray(req.body?.subtasks) ? { subtasks: req.body.subtasks } : {}),
        ...(Array.isArray(req.body?.images) ? { images: sanitizeTodoImages(req.body.images) } : {}),
        ...(req.body?.reminderAt !== undefined ? { reminderAt: req.body.reminderAt } : {}),
        ...(req.body?.reminderDismissedAt !== undefined
          ? { reminderDismissedAt: req.body.reminderDismissedAt }
          : {}),
        updatedAt: new Date().toISOString(),
        updatedBy: user?.name || req.body?.updatedBy || existing.updatedBy,
      });
      return res.json(updated);
    }
    const targetCategory =
      req.body?.category !== undefined ? String(req.body.category) : existing.category;
    const isAdminOnly =
      existing.category === 'github' ||
      existing.category === 'behörighet' ||
      targetCategory === 'github' ||
      targetCategory === 'behörighet';
    const canEditTodo =
      !user ||
      canAccess(user, 'users', 'edit') ||
      (!isAdminOnly &&
        (canAccess(user, 'projects', 'edit') || canAccess(user, 'workorders', 'edit')));
    if (!canEditTodo) {
      return res.status(403).json({ error: 'Behörighet saknas för att uppdatera App-admin / GitHub Todo' });
    }
    if (req.body?.ownerUserId !== undefined) {
      return res.status(403).json({ error: 'Ägarskap (ownerUserId) kan inte ändras på delade uppgifter.' });
    }
    const nextSharedText =
      req.body?.title !== undefined
        ? String(req.body.title).trim()
        : req.body?.text !== undefined
        ? String(req.body.text).trim()
        : undefined;
    const updated = fastighetStorage.updateTodo(req.params.id, {
      ...(req.body?.done !== undefined ? { done: Boolean(req.body.done) } : {}),
      ...(nextSharedText !== undefined ? { text: nextSharedText, title: nextSharedText } : {}),
      ...(req.body?.notes !== undefined ? { notes: String(req.body.notes) } : {}),
      ...(req.body?.dueDate !== undefined ? { dueDate: String(req.body.dueDate) } : {}),
      ...(req.body?.dueTime !== undefined ? { dueTime: String(req.body.dueTime) } : {}),
      ...(req.body?.objectNo !== undefined ? { objectNo: String(req.body.objectNo) } : {}),
      ...(req.body?.category !== undefined ? { category: targetCategory } : {}),
      ...(req.body?.important !== undefined ? { important: Boolean(req.body.important) } : {}),
      ...(Array.isArray(req.body?.subtasks) ? { subtasks: req.body.subtasks } : {}),
      ...(Array.isArray(req.body?.images) ? { images: sanitizeTodoImages(req.body.images) } : {}),
      updatedAt: new Date().toISOString(),
      updatedBy: user?.name || existing.updatedBy,
    });
    if (!updated) return res.status(404).json({ error: 'Uppgift hittades inte' });
    res.json(updated);
  });

  app.delete('/api/todos/:id', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const user = auth.user;
    const existing = fastighetStorage.getTodos().find((t) => t.id === req.params.id);
    if (!existing) return res.status(404).json({ error: 'Uppgift hittades inte' });
    if (existing.ownerUserId) {
      if (user && existing.ownerUserId !== user.id) {
        return res.status(403).json({ error: 'Du kan bara ta bort dina egna uppgifter' });
      }
      const ok = fastighetStorage.deleteTodo(req.params.id);
      if (!ok) return res.status(404).json({ error: 'Uppgift hittades inte' });
      return res.json({ success: true });
    }
    const isAdminOnly = existing.category === 'github' || existing.category === 'behörighet';
    const canEditTodo =
      !user ||
      canAccess(user, 'users', 'edit') ||
      (!isAdminOnly &&
        (canAccess(user, 'projects', 'edit') || canAccess(user, 'workorders', 'edit')));
    if (!canEditTodo) {
      return res.status(403).json({ error: 'Behörighet saknas för att ta bort i App-admin / GitHub Todo' });
    }
    const ok = fastighetStorage.deleteTodo(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Uppgift hittades inte' });
    res.json({ success: true });
  });

  // --- Module Config (Av/På & Egna Etiketter) — Endast Admin får ändra ---
  app.get('/api/settings/modules', (_req: Request, res: Response) => {
    res.json(fastighetStorage.getModuleConfig());
  });

  app.put('/api/settings/modules', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.json(fastighetStorage.updateModuleConfig(req.body));
  });

  // --- Systemhälsa & omstart (admin): självläkning utan support ---
  app.get('/api/admin/system-health', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.setHeader('Cache-Control', 'no-store');
    const rootDir = resolvePortableRoot();
    const readJsonSafe = (file: string) => {
      try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
    };
    const watchdog = readJsonSafe(path.join(rootDir, 'data', 'watchdog-status.json'))
      || readJsonSafe(path.join(process.cwd(), 'data', 'watchdog-status.json'));
    const scrubLog = (text: string) => text
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[e-post]')
      .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '[ip]')
      .replace(/\b\d{6}[-+]\d{4}\b/g, '[personnummer]');
    let logTail = '';
    for (const candidate of [
      path.join(rootDir, 'data', 'launcher-last-error.txt'),
      path.join(process.cwd(), 'data', 'launcher-last-error.txt'),
    ]) {
      try {
        const raw = fs.readFileSync(candidate, 'utf8');
        logTail = scrubLog(raw.slice(-4000));
        break;
      } catch { /* ingen logg ännu */ }
    }
    res.json({
      ok: true,
      version: runningAppVersion,
      pid: process.pid,
      startedAt: serverStartedAt.toISOString(),
      uptimeSec: Math.floor((Date.now() - serverStartedAt.getTime()) / 1000),
      port: Number(process.env.PORT) || 3000,
      host: process.env.HOST || '127.0.0.1',
      watchdogManaged: process.env.FASTIGHET_WATCHDOG === '1',
      watchdog,
      maintenance: evaluateMaintenance(fastighetStorage.getModuleConfig().maintenance),
      update: readUpdateStatus(rootDir, runningAppVersion),
      logTail,
    });
  });

  app.post('/api/admin/restart', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    if (process.env.FASTIGHET_WATCHDOG !== '1') {
      return res.status(409).json({
        error: 'Omstart från systemet kräver watchdog-start (startfilen). Dubbelklicka på Starta-Fastighetssystem för att starta om.',
      });
    }
    res.json({ ok: true, message: 'Systemet startar om. Vänta en stund och ladda om sidan.' });
    // Exitkod 75 = admin-omstart; watchdog startar direkt igen.
    setTimeout(() => process.exit(75), 300).unref();
  });

  // --- Sparade importfiler (Snipe-IT-stil, Endast Admin) ---
  app.get('/api/imports/files', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    res.json(fastighetStorage.getImportFiles());
  });

  app.post('/api/imports/files', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { fileName, format, fileSizeBytes, headers, rows, rowCount, jsonKind, jsonPayload } = req.body || {};
    if (!fileName || typeof fileName !== 'string') {
      return res.status(400).json({ error: 'Filnamn krävs.' });
    }
    if (Number(fileSizeBytes) > 10 * 1024 * 1024) {
      return res.status(400).json({ error: 'Filen är för stor (max 10 MB).' });
    }
    if (Array.isArray(rows) && rows.length > 5000) {
      return res.status(400).json({ error: 'Filen innehåller för många rader (max 5 000 rader).' });
    }
    const created = fastighetStorage.addImportFile(
      {
        fileName,
        format: format === 'xlsx' || format === 'json' ? format : 'csv',
        fileSizeBytes: Number(fileSizeBytes) || 0,
        headers: Array.isArray(headers) ? headers : [],
        rows: Array.isArray(rows) ? rows : [],
        rowCount: Number(rowCount) || (Array.isArray(rows) ? rows.length : 0),
        jsonKind,
        jsonPayload,
      },
      admin.name
    );
    res.status(201).json(created);
  });

  app.delete('/api/imports/files/:id', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const ok = fastighetStorage.deleteImportFile(req.params.id);
    if (!ok) return res.status(404).json({ error: 'Importfil hittades inte.' });
    res.json({ success: true });
  });

  app.post('/api/imports/files/bulk-delete', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    const deleted = fastighetStorage.deleteImportFiles(ids);
    res.json({ deleted });
  });

  app.post('/api/imports/files/:id/mark-imported', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const importType = String(req.body?.importType || '');
    const updated = fastighetStorage.markImportFileImported(req.params.id, importType);
    if (!updated) return res.status(404).json({ error: 'Importfil hittades inte.' });
    res.json(updated);
  });

  // --- Backup, Restore & Import (Endast Admin) ---
  app.get('/api/backup', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const plain = req.query.plain === '1';
    res.json(fastighetStorage.exportBackup(plain));
  });

  app.post('/api/restore', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const { bundle, modules, keepAuth } = req.body;
    if (!bundle || !bundle.data) {
      return res.status(400).json({ error: 'Ogiltig säkerhetskopia' });
    }
    const result = fastighetStorage.restoreBackup(
      bundle,
      Array.isArray(modules) && modules.length > 0 ? modules : ['all'],
      keepAuth !== false
    );
    res.json(result);
  });

  app.post('/api/import/premises', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const { rows, dryRun, updateExisting } = req.body;
    if (!Array.isArray(rows)) {
      return res.status(400).json({ error: 'Rader för import saknas' });
    }
    res.json(fastighetStorage.importPremisesRows(rows, Boolean(dryRun), updateExisting !== false));
  });

  app.post('/api/import/relational', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { rows, dryRun } = req.body || {};
    if (!Array.isArray(rows) || rows.length > 5000) {
      return res.status(400).json({ error: 'Skicka en JSON-array med högst 5 000 poster.' });
    }
    res.json(fastighetStorage.importRelationalJson(rows, Boolean(dryRun), admin.name));
  });

  app.post('/api/import/master-excel', (req: Request, res: Response) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const { headers, rows, dryRun } = req.body || {};
    if (!Array.isArray(headers) || !Array.isArray(rows) || rows.length > 10000) {
      return res.status(400).json({ error: 'Skicka kolumnrubriker och rader från Master-Excelfilen.' });
    }
    res.json(fastighetStorage.importMasterExcel(headers, rows, Boolean(dryRun), admin.name));
  });

  app.get('/api/export/offline-json', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const bundle = fastighetStorage.exportBackup(true);
    const payload = {
      format: 'omni-databas',
      version: 2,
      krypterad: false,
      sparad: new Date().toISOString(),
      data: bundle,
    };
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fastighet-databas-offline-${dateStr}.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  // --- Databasportabilitet: öppna exportformat för integration/migrering (endast Admin) ---
  app.get('/api/export/portability.json', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const bundle = fastighetStorage.exportBackup(true);
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fastighet-export-${dateStr}.json"`);
    res.send(JSON.stringify(bundle, null, 2));
  });

  app.get('/api/export/csv/:collection', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const files = bundleToCsvFiles(fastighetStorage.exportBackup(true));
    const name = `${String(req.params.collection).replace(/[^A-Za-z0-9_]/g, '')}.csv`;
    if (!files[name]) {
      return res.status(404).json({ error: 'Samlingen finns inte.', collections: Object.keys(bundleCollections(fastighetStorage.exportBackup(true))) });
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
    res.send(files[name]);
  });

  app.get('/api/export/sql', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const dialect = (['sqlite', 'postgres', 'mysql'].includes(String(req.query.dialect))
      ? String(req.query.dialect)
      : 'sqlite') as PortableSqlDialect;
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/sql; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fastighet-migration-${dialect}-${dateStr}.sql"`);
    res.send(bundleToSql(fastighetStorage.exportBackup(true), dialect));
  });

  app.post('/api/import/validate-bundle', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const result = validateImportBundle(req.body?.bundle ?? req.body);
    res.status(result.ok ? 200 : 400).json({ ok: result.ok, errors: result.errors, version: result.bundle?.version });
  });

  // Direkt nedladdning av fristående en-fils HTML och aktuell JSON-databas (endast Admin)
  app.get('/api/standalone/html', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const htmlPath = path.resolve(process.cwd(), 'dist-standalone', 'omni-fastighetssystem.html');
    if (!fs.existsSync(htmlPath)) {
      return res.status(404).json({ error: 'Fristående HTML-fil saknas. Kör npm run build:standalone.' });
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="omni-fastighetssystem.html"');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Omni-Standalone', '1');
    res.sendFile(htmlPath);
  });

  app.get('/api/standalone/json', (req: Request, res: Response) => {
    if (!requireAdmin(req, res)) return;
    const bundle = fastighetStorage.exportBackup(true);
    const dateStr = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="fastighet-databas-${dateStr}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(bundle, null, 2));
  });

  app.post('/api/maps/geocode', (_req, res) => {
    res.status(403).json({ error: 'Extern automatisk adressökning är avstängd. Använd lokala koordinater.' });
  });

  app.get('/local-docs/*', (req: Request, res: Response) => {
    const auth = resolveRequestUser(req, res);
    if (!auth.ok) return;
    const dataRoot = fs.realpathSync(getLocalDbDir());
    let relPath = '';
    try {
      relPath = decodeURIComponent((req.params as Record<string, string>)[0] || '').replace(/^\/+/, '');
    } catch {
      return res.status(400).json({ error: 'Ogiltig filsökväg.' });
    }
    if (!relPath || relPath.includes('\0')) {
      return res.status(400).json({ error: 'Ogiltig filsökväg.' });
    }

    // Ren mappning av de 8 standardmapparna under data/ (inkl. bakåtkompatibla gamla prefix)
    const parts = relPath.split('/');
    const head = (parts[0] || '').toLowerCase();
    const rest = parts.slice(1).join('/');
    const candidates: string[] = [];
    if (head === 'gransdragning' || head === 'gränsdragningar') {
      candidates.push(path.resolve(dataRoot, 'Gränsdragningar', rest));
    } else if (head === 'inventering' || head === 'inventeringar') {
      candidates.push(path.resolve(dataRoot, 'Inventeringar', rest));
    } else if (head === 'projekt') {
      candidates.push(path.resolve(dataRoot, 'Projekt', rest));
      candidates.push(path.resolve(dataRoot, 'Lathundar', rest));
    } else if (head === 'lathundar') {
      candidates.push(path.resolve(dataRoot, 'Lathundar', rest));
    } else if (head === 'avtal') {
      candidates.push(path.resolve(dataRoot, 'Avtal', rest));
    } else if (head === 'ritningar') {
      candidates.push(path.resolve(dataRoot, 'Ritningar', rest));
    } else if (head === 'dokument') {
      candidates.push(path.resolve(dataRoot, 'Dokument', rest));
    } else if (head === 'import') {
      candidates.push(path.resolve(dataRoot, 'Avtal', rest));
      candidates.push(path.resolve(dataRoot, 'Inventeringar', rest));
      candidates.push(path.resolve(dataRoot, 'Dokument', rest));
    } else {
      candidates.push(path.resolve(dataRoot, 'Dokument', relPath));
      candidates.push(path.resolve(dataRoot, relPath));
    }

    const targetPath = candidates.find(
      (c) => (c.startsWith(dataRoot + path.sep)) && fs.existsSync(c) && fs.statSync(c).isFile()
    );
    if (!targetPath) {
      return res.status(404).json({ error: 'Dokumentet hittades inte i lokal dokumentmapp.' });
    }
    // Symlänk-säkerhet: säkerställ att verklig målfil ligger inom data-katalogen och aldrig är databas/backup
    let realTarget = '';
    try {
      realTarget = fs.realpathSync(targetPath);
    } catch {
      return res.status(404).json({ error: 'Dokumentet kunde inte läsas.' });
    }
    const dbRealPath = fs.existsSync(getLocalDbPath()) ? fs.realpathSync(getLocalDbPath()) : path.resolve(getLocalDbPath());
    const backupDir1 = path.join(dataRoot, 'Backup');
    const backupDir2 = path.join(dataRoot, 'backups');
    if (
      !realTarget.startsWith(dataRoot + path.sep) ||
      realTarget === dbRealPath ||
      realTarget.startsWith(backupDir1 + path.sep) ||
      realTarget.startsWith(backupDir2 + path.sep)
    ) {
      return res.status(403).json({ error: 'Otillåten målfil.' });
    }

    // Bedöm behörighet på den verkliga målmappen, även för äldre sökvägar.
    if (auth.user?.mustChangePassword) return res.status(403).json({ error: 'Byt lösenord innan du fortsätter.' });
    const folder = path.relative(dataRoot, realTarget).split(path.sep)[0].toLowerCase();
    const documentModules = new Map<string, PermissionModuleKey>([
      ['gränsdragningar', 'properties'], ['gransdragning', 'properties'],
      ['avtal', 'properties'], ['ritningar', 'properties'], ['dokument', 'properties'],
      ['projekt', 'projects'], ['lathundar', 'dashboard'], ['inventeringar', 'passage'],
    ]);
    const module = documentModules.get(folder);
    const user = auth.user;
    if (!user || (user.role !== 'admin' && (!module || !canAccess(user, module, 'read') ||
      (module === 'passage' && fastighetStorage.getModuleConfig().modules?.passage !== true)))) {
      return res.status(403).json({ error: 'Du saknar behörighet till dokumentet.' });
    }
    const fileName = path.basename(realTarget);
    if (fileName.startsWith('.fastighet-sef-')) return res.status(403).json({ error: 'Otillåten målfil.' });
    const ext = path.extname(fileName).toLowerCase();
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    // Isolera aktiva webbformat (HTML/SVG/XML/JS) med CSP-sandbox för att förhindra XSS i appens origin
    if (['.html', '.htm', '.svg', '.xml', '.xhtml', '.js', '.mjs'].includes(ext)) {
      res.setHeader('Content-Security-Policy', 'sandbox');
    }
    if (req.query.download === '1') {
      return res.download(targetPath, fileName);
    }
    if (ext === '.pdf') {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
    }
    return res.sendFile(targetPath);
  });

  app.get('/FASTIGHET_Fastighetssystem_Granskningsrapport.pdf', (req: Request, res: Response) => {
    const pdfPath = path.resolve(__dirname, 'public', 'FASTIGHET_Fastighetssystem_Granskningsrapport.pdf');
    if (req.query.download === '1') {
      return res.download(pdfPath, 'FASTIGHET_Fastighetssystem_Granskningsrapport.pdf');
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="FASTIGHET_Fastighetssystem_Granskningsrapport.pdf"');
    return res.sendFile(pdfPath);
  });

  app.get('/FASTIGHET_Fastighetssystem_Verifieringsrapport_v2.pdf', (req: Request, res: Response) => {
    const pdfPath = path.resolve(__dirname, 'public', 'FASTIGHET_Fastighetssystem_Verifieringsrapport_v2.pdf');
    if (req.query.download === '1') {
      return res.download(pdfPath, 'FASTIGHET_Fastighetssystem_Verifieringsrapport_v2.pdf');
    }
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="FASTIGHET_Fastighetssystem_Verifieringsrapport_v2.pdf"');
    return res.sendFile(pdfPath);
  });

  if (process.env.NODE_ENV !== 'production' && !sqliteMode) {
    app.get('/fastighet-databas.json', (req: Request, res: Response) => {
      if (!requireAdmin(req, res)) return;
      const dbPath = getLocalDbPath();
      if (!fs.existsSync(dbPath)) {
        return res.status(404).json({ error: 'fastighet-databas.json finns inte lokalt.' });
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="fastighet-databas.json"');
      res.setHeader('Cache-Control', 'no-store');
      return res.sendFile(dbPath);
    });
  }

  // Return JSON 404 for unknown /api routes instead of falling through to SPA HTML
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API-slutpunkten hittades inte.' });
  });

  // Old browsers can still have the generated worker installed and never see
  // the fresh index. Let only the worker on the current loopback origin retire.
  app.get(['/sw.js', '/dev-sw.js'], (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const remote = req.socket.remoteAddress || '';
    const localPeer = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(remote);
    const localOrigin = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(req.hostname.toLowerCase());
    if (!localPeer || !localOrigin || req.headers.forwarded || req.headers['x-forwarded-host'] ||
        req.headers['x-forwarded-for'] || req.headers['x-forwarded-proto']) return res.sendStatus(404);
    return res.type('application/javascript').send(retireLegacyWorker);
  });
  app.get(['/manifest.json', '/manifest.webmanifest', '/registerSW.js'], (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.sendStatus(404);
  });

  // --- Vite Dev Server Middleware or Static Build ---
  const httpServer = http.createServer(app);
  const isProduction = process.env.NODE_ENV === 'production';
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('index.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req: Request, res: Response) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const portArgIdx = process.argv.indexOf('--port');
  const argPort = portArgIdx >= 0 ? parseInt(process.argv[portArgIdx + 1] || '', 10) : NaN;
  const port = !Number.isNaN(argPort)
    ? argPort
    : isProduction && process.env.PORT
    ? parseInt(process.env.PORT, 10)
    : 3000;
  const host = (process.env.HOST || '127.0.0.1').trim();
  if (!['127.0.0.1', '::1', 'localhost'].includes(host.toLowerCase())) {
    console.warn(
      `[säkerhet] Servern lyssnar på ${host} och nås från nätverket. ` +
        'Använd bara bakom betrodd reverse proxy med TLS, eller sätt HOST=127.0.0.1.'
    );
  }
  // Private IPC for the local Windows launcher; no HTTP endpoint controls the process.
  if (process.env.FASTIGHET_MANAGED_SHUTDOWN === '1' && process.send &&
      (host === '127.0.0.1' || host === '::1')) {
    let stopping = false;
    const stop = () => {
      if (stopping) return;
      stopping = true;
      httpServer.close(error => process.exit(error ? 1 : 0));
      httpServer.closeIdleConnections();
      // SSE connections never become idle. Give active requests time to finish,
      // then disconnect remaining HTTP clients so managed restart can complete.
      setTimeout(() => httpServer.closeAllConnections(), 2000).unref();
    };
    process.on('message', (message: unknown) => {
      if (message && typeof message === 'object' && 'method' in message &&
          message.method === 'stop-local-fastighet') stop();
    });
    process.once('disconnect', stop);
  }
  const localSqlite = sqliteRoot();
  const stopBackgroundServices = () => {
    oneDriveSync.stop();
  };
  process.once('exit', stopBackgroundServices);
  if (localSqlite) {
    const lockStatus = initLocalSqliteSession(localSqlite);
    if (lockStatus.readOnly) {
      console.warn(`[sqlite] ${lockStatus.readOnlyReason}`);
    }
    const releaseLock = () => {
      stopBackgroundServices();
      shutdownLocalSqliteSession(localSqlite);
    };
    process.once('exit', releaseLock);
    process.once('SIGINT', () => { releaseLock(); process.exit(0); });
    process.once('SIGTERM', () => { releaseLock(); process.exit(0); });
  } else {
    process.once('SIGINT', () => { stopBackgroundServices(); process.exit(0); });
    process.once('SIGTERM', () => { stopBackgroundServices(); process.exit(0); });
  }
  httpServer.listen(port, host, () => {
    if (localSqlite) startDailySqliteBackups(localSqlite);
    console.log(`Server running at http://${host}:${port}`);
  });
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
