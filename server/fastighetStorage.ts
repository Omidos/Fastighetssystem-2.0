import { sourceForScannedBoundary } from '../src/utils/scannedBoundaries.ts';
import type { ReviewedBoundary } from '../src/utils/scannedBoundaries.ts';
import { approvedContractOccupancy } from '../src/utils/approvedContract.ts';
import { sanitizePresentationConfig } from '../src/types/index.ts';
import { sanitizeAiState } from '../src/utils/aiMotor.ts';
import { sanitizeMaintenanceConfig } from '../src/utils/maintenance.ts';
import {
  applyFirstRunSetup,
  coordinatorPasswordlessEnabled,
  type FirstRunSetupInput,
} from '../src/utils/setupConfig.ts';
import crypto from 'node:crypto';
import {
  AbsenceRecord,
  AnnualBudget,
  AppNotification,
  AppUser,
  BackupBundle,
  BoundaryRule,
  CustomerTrackPortalData,
  EquipmentItem,
  FacilityType,
  Installation,
  InstallationStatus,
  KeyRecord,
  MasterExcelImportReport,
  ModuleConfig,
  NewsItem,
  Occupancy,
  OutcomeData,
  OutcomeRow,
  PassageAlarmInventoryItem,
  PlannedAction,
  ProjectChecklistTemplate,
  Property,
  PropertyDoc,
  PropertyDocKind,
  PropertyLogEntry,
  PropertyManager,
  PropertyOwner,
  PurchaseItem,
  RelationalImportReport,
  RoleKey,
  SavedImportFile,
  Supplier,
  TodoItem,
  UserProfile,
  UserProfileUpdate,
  WorkOrder,
  WorkOrderLogVisibility,
  WorkOrderSentOrder,
  WorkOrderSubscriber,
  WorkspaceAttachment,
  WorkspaceAttachmentScope,
} from '../src/types/index.ts';
import { applyUserProfileUpdate } from '../src/utils/userProfileMerge.ts';
import {
  buildFaultReportTodoPayload,
  isFaultReportTodoSource,
  resolveFaultReportCollaboratorIds,
} from '../src/utils/faultReportTodo.ts';
import {
  ATTACHMENT_MAX_BYTES,
  nextAttachmentVersion,
  normalizeFolderPath,
} from '../src/utils/attachmentUtils.ts';
import {
  affectedWorkorders,
  approxPosition,
  buildCustomerTrackView,
  buildWorkOrderChangeLogs,
  checklistForTitle,
  classifyPurchase,
  cleanOccName,
  cleanPropertyName,
  collectExpiryNotifications,
  resolveKeyLifecycleStatus,
  DEFAULT_KSTL,
  deriveAllPurchases,
  DOC_KIND_RENAMED,
  FORBIDDEN_ABSENCE_REASON_RE,
  generateCustomerTrackToken,
  hasOccSuffix,
  installStatus,
  mapFacilityType,
  normalizeAddress,
  OCC_SUFFIX_TYPE,
  PROP_DOC_KINDS,
  pruneReturnedAbsences,
  rebuildManualOutcome,
  sameHouseLetter,
  sanitizePlannedAbsenceType,
  suggestCostResponsibility,
} from '../src/utils/fastighetDomain.ts';
import { requiresManagerApproval } from '../src/utils/permissions.ts';
import { migrateLegacyInventory, nextAssetTag } from '../src/utils/assetRegister.ts';
import { resolveAutoAssignee } from '../src/utils/autoAssign.ts';
import {
  assertKstlAvailable,
  migrateLokalModel,
  occupancyCostCenters,
  resolveOccupancyAndKstl,
} from '../src/utils/lokalModel.ts';
import {
  countPropertyLinks,
  PropertyLinkCounts,
  PropertyLinked,
  PropertyRemovalMode,
  removePropertyLinks,
} from '../src/utils/propertyCore.ts';
import {
  createInRegister,
  deleteFromRegister,
  emptyRegisters,
  normalizeRegisters,
  updateInRegister,
} from '../src/utils/registerStore.ts';
import type { DepreciationMethod, RegisterCollections, RegisterKind } from '../src/types/index.ts';
import { storage } from './storage.ts';
import { importMasterExcelIntoState } from '../src/utils/masterExcel.ts';
import {
  ensureSeedGuides,
  FASTIGHET_SEED_BOUNDARIES,
  FASTIGHET_SEED_BUDGETS,
  FASTIGHET_SEED_INSTALLATIONS,
  FASTIGHET_SEED_OCCUPANCIES,
  FASTIGHET_SEED_PROPERTIES,
  FASTIGHET_SEED_PROPERTY_OWNERS,
  FASTIGHET_SEED_PURCHASES,
  FASTIGHET_SEED_SUPPLIERS,
} from '../src/utils/fastighetSeedData.ts';

const SERVER_KDF_ITER = 310000;
const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 } as const;

// Pilot: endast konfigurerade eller importerade konton har lösenord.
function getDefaultAdminCred(): { salt: string; hash: string } | undefined {
  const envPw = (process.env.ADMIN_PASSWORD || '').trim();
  if (envPw.length >= 8) return hashPasswordNode(envPw);
  return undefined;
}

function getDefaultStandardCred(): { salt: string; hash: string } | undefined {
  const envPw = (process.env.STANDARD_PASSWORD || '').trim();
  if (envPw.length >= 8) return hashPasswordNode(envPw);
  return undefined;
}

function uniqueId(prefix: string): string {
  return `${prefix}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
}

function deriveUsernameServer(u: Partial<AppUser>): string {
  if (u.username && u.username.trim()) return u.username.trim().toLowerCase();
  if (u.id === 'usr-admin' || u.role === 'admin') {
    if (u.name === 'SystemAdmin' || u.name === 'Admin') return 'admin';
  }
  if (u.email && u.email.includes('@')) {
    return u.email.split('@')[0].trim().toLowerCase();
  }
  const first = String(u.name || 'user').trim().split(/\s+/)[0] || 'user';
  return first
    .toLowerCase()
    .replace(/[åä]/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/[^a-z0-9._-]/g, '');
}

function hashPasswordNode(password: string, saltB64?: string): { salt: string; hash: string } {
  const saltBytes = saltB64 ? Buffer.from(saltB64, 'base64') : crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, saltBytes, 64, SCRYPT_PARAMS);
  return {
    salt: saltBytes.toString('base64'),
    hash: `scrypt:${derived.toString('base64')}`,
  };
}

function verifyPasswordNode(password: string, saltB64: string, hashB64: string): boolean {
  try {
    const saltBytes = Buffer.from(saltB64, 'base64');
    if (hashB64.startsWith('scrypt:')) {
      const expected = Buffer.from(hashB64.slice('scrypt:'.length), 'base64');
      const actual = crypto.scryptSync(password, saltBytes, expected.length, SCRYPT_PARAMS);
      return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
    }
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.pbkdf2Sync(password, saltBytes, SERVER_KDF_ITER, 32, 'sha256');
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function sanitizeUserForClient(u: AppUser): AppUser {
  const rec = { ...u } as AppUser & { losenHash?: string };
  const hasCred = Boolean(rec.passwordHash && rec.passwordSalt);
  delete rec.passwordHash;
  delete rec.passwordSalt;
  delete rec.losenHash;
  return {
    ...rec,
    username: deriveUsernameServer(rec),
    hasCredential: hasCred,
  };
}

const randomToken = () =>
  Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);

class FastighetStorageRepository {
  private workorders: WorkOrder[] = [];
  private installations: Installation[] = [];
  private passageInventory: PassageAlarmInventoryItem[] = [];
  private equipment: EquipmentItem[] = [];
  private registers: RegisterCollections = emptyRegisters();
  private depreciationMethod: DepreciationMethod = 'linear';
  private boundaries: BoundaryRule[] = [];
  private keys: KeyRecord[] = [];
  private occupancies: Occupancy[] = [];
  private suppliers: Supplier[] = [];
  private propertyOwners: PropertyOwner[] = [];
  private propertyManagers: PropertyManager[] = [];
  private checklistTemplates: ProjectChecklistTemplate[] = [];
  private purchases: PurchaseItem[] = [];
  private budgets: AnnualBudget[] = [];
  private plannedActions: PlannedAction[] = [];
  private propDocs: PropertyDoc[] = [];
  private attachments: WorkspaceAttachment[] = [];
  private users: AppUser[] = [];
  private todos: TodoItem[] = [];
  private news: NewsItem[] = [];
  private absences: AbsenceRecord[] = [];
  private notifications: AppNotification[] = [];
  private propertyLogs: PropertyLogEntry[] = [];
  private importFiles: SavedImportFile[] = [];
  private outcomeByYear: Record<number, OutcomeData> = {};
  private moduleConfig: ModuleConfig = {
    modules: {},
    labels: {},
    updatedAt: '2026-11-14T08:00:00Z',
  };

  constructor() {
    this.seed();
  }

  private seed() {
    // Tom start utan förladdad grunddata eller exempelposter — användaren laddar sin lokala databas-JSON
    this.suppliers = [];
    this.occupancies = [];
    this.installations = [];
    this.boundaries = [];
    this.purchases = [];
    this.passageInventory = [];
    this.propertyOwners = [];
    this.propertyManagers = [];
    this.checklistTemplates = [];
    this.moduleConfig = {
      modules: {},
      labels: {},
      guides: [],
      updatedAt: '2026-11-14T08:00:00Z',
    };
    this.equipment = [];
    this.keys = [];
    this.workorders = [];
    this.plannedActions = [];
    this.propDocs = [];
    this.attachments = [];
    this.news = [];
    this.absences = [];
    this.notifications = [];
    this.propertyLogs = [];
    this.importFiles = [];
    this.registers = emptyRegisters();
    this.depreciationMethod = 'linear';
    this.budgets = [];

    // 9. Standardkonton (endast krypterade lösenordshashar, ingen persondata)
    const defaultAdminCred = getDefaultAdminCred();
    const defaultStandardCred = getDefaultStandardCred();
    this.users = [
      {
        id: 'usr-admin',
        name: 'Admin',
        username: 'admin',
        initials: 'AD',
        title: 'Systemadministratör',
        email: 'admin@example.invalid',
        role: 'admin',
        dashboard: 'coordinator',
        active: true,
        passwordSalt: defaultAdminCred?.salt,
        passwordHash: defaultAdminCred?.hash,
        hasCredential: Boolean(defaultAdminCred),
        mustChangePassword: false,
        createdAt: '2025-01-10T08:00:00Z',
      },
      {
        id: 'usr-lokalsamordnare',
        name: 'Lokalsamordnare',
        username: 'lokalsamordnare',
        initials: 'LS',
        title: 'Lokalsamordnare',
        email: 'lokalsamordnare@example.invalid',
        role: 'coordinator',
        dashboard: 'coordinator',
        active: true,
        passwordSalt: defaultStandardCred?.salt,
        passwordHash: defaultStandardCred?.hash,
        hasCredential: Boolean(defaultStandardCred),
        mustChangePassword: false,
        createdAt: '2025-01-15T08:00:00Z',
      },
    ];

    // 9b. Tom att-göra-lista (endast tomt skal vid publicering)
    this.todos = [];

    this.normalizeOccupanciesV139();
  }

  // --- WorkOrders ---
  private ensureTrackToken(wo: WorkOrder): WorkOrder {
    if (!wo.customerTrackToken) {
      wo.customerTrackToken = generateCustomerTrackToken(wo.caseNo || wo.id);
    }
    return wo;
  }

  getWorkOrders(propertyId?: string): WorkOrder[] {
    this.workorders.forEach((w) => this.ensureTrackToken(w));
    if (propertyId) return this.workorders.filter((w) => w.propertyId === propertyId);
    return this.workorders;
  }

  getWorkOrderById(id: string): WorkOrder | undefined {
    const wo = this.workorders.find((w) => w.id === id);
    return wo ? this.ensureTrackToken(wo) : undefined;
  }

  createWorkOrder(data: Partial<WorkOrder>, actorName = 'Lokalsamordnare'): WorkOrder {
    const seq = 101 + this.workorders.length;
    const caseNo = data.caseNo || `ÄR-2026-${seq}`;
    const title = data.title || 'Nytt ärende';
    const faultCategory = data.faultCategory || 'Övrigt';
    const checklistStrings = checklistForTitle(title, faultCategory);
    const now = new Date().toISOString();
    const woOcc = resolveOccupancyAndKstl(
      this.occupancies,
      data.propertyId || storage.getAllProperties()[0]?.id || '',
      data.occupancyId,
      data.kstl
    );
    const autoProp = storage.getAllProperties().find((p) => p.id === data.propertyId);
    const autoTo = resolveAutoAssignee(data.assignedTo, autoProp, this.users);
    const assigned = autoTo ?? (data.assignedTo !== undefined ? data.assignedTo : 'Passagesamordnare');
    const creator = actorName.trim() || assigned || 'Lokalsamordnare';
    const autoAssignLog = autoTo
      ? [
          {
            id: `log-asn-${Date.now()}`,
            at: now,
            by: 'Automatisk tilldelning',
            kind: 'assign' as const,
            fromValue: 'Ej tilldelad',
            toValue: assigned,
            text: `Tilldelat ${assigned} automatiskt (regel för ${autoProp?.name || 'lokalen'}).`,
          },
        ]
      : [];
    const initialLogs: WorkOrder['logs'] =
      data.logs && data.logs.length > 0
        ? [...autoAssignLog, ...data.logs]
        : [
            ...(assigned
              ? [
                  {
                    id: `log-asn-${Date.now()}`,
                    at: now,
                    by: autoTo ? 'Automatisk tilldelning' : creator,
                    kind: 'assign' as const,
                    fromValue: 'Ej tilldelad',
                    toValue: assigned,
                    text: autoTo
                      ? `Tilldelat ${assigned} automatiskt (regel för ${autoProp?.name || 'lokalen'}).`
                      : `Tilldelad till ${assigned} vid skapande.`,
                  },
                ]
              : []),
            {
              id: uniqueId('log'),
              at: now,
              by: creator,
              kind: 'system' as const,
              text: `Ärendet skapades (${data.status || 'Ny'}).`,
            },
          ];

    const initialSubscribers: WorkOrderSubscriber[] = Array.isArray(data.subscribers)
      ? [...data.subscribers]
      : data.reporterContact
      ? [{ name: data.reporterName || data.orderedBy || '', contact: data.reporterContact }]
      : [];

    const wo: WorkOrder = {
      id: `wo-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      caseNo,
      propertyId: data.propertyId || storage.getAllProperties()[0]?.id || '',
      ...(data.installationId ? { installationId: data.installationId } : {}),
      projectId: data.projectId || null,
      title,
      description: data.description || '',
      faultCategory,
      room: data.room || '',
      priority: data.source === 'kundportal' ? 2 : data.priority || 2,
      internallyPrioritized: data.source === 'kundportal' ? false : data.internallyPrioritized ?? true,
      type: data.type || 'Felanmälan',
      ...(data.intakeMode ? { intakeMode: data.intakeMode } : {}),
      ...(data.triageAnswers ? { triageAnswers: data.triageAnswers } : {}),
      ...(data.firstLineChecklist ? { firstLineChecklist: data.firstLineChecklist } : {}),
      ...(data.orderSpec ? { orderSpec: data.orderSpec } : {}),
      status: autoTo && (!data.status || data.status === 'Ny') ? 'Tilldelad' : data.status || 'Ny',
      ...(autoTo || data.autoAssigned ? { autoAssigned: true } : {}),
      costResponsibility: data.costResponsibility || suggestCostResponsibility(faultCategory),
      ...((data.occupancyId || (data.kstl === '' ? undefined : woOcc.occupancyId)) ? { occupancyId: data.occupancyId || woOcc.occupancyId } : {}),
      kstl: data.kstl === '' ? '' : data.customKstlReason ? data.kstl || DEFAULT_KSTL : woOcc.kstl || data.kstl || DEFAULT_KSTL,
      ...(data.customKstlReason ? { customKstlReason: data.customKstlReason } : {}),
      assignedTo: assigned,
      ...(Array.isArray(data.involved) && data.involved.length > 0 ? { involved: data.involved } : {}),
      orderedBy: data.orderedBy || '',
      ...(data.reporterName ? { reporterName: data.reporterName } : {}),
      ...(data.reporterContact ? { reporterContact: data.reporterContact } : {}),
      customerTrackToken: data.customerTrackToken || generateCustomerTrackToken(caseNo),
      ...(data.createdByUserId ? { createdByUserId: data.createdByUserId } : {}),
      ...(initialSubscribers.length > 0 ? { subscribers: initialSubscribers } : {}),
      supplierId: data.supplierId || null,
      supplierName: data.supplierName || '',
      dueDate: data.dueDate || new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0],
      plannedDate: data.plannedDate || '',
      costSek: Number(data.costSek) || 0,
      ...(data.budgetDeviationComment ? { budgetDeviationComment: data.budgetDeviationComment } : {}),
      ...(data.managerApprovalRequired ? { managerApprovalRequired: true } : {}),
      ...(data.managerApprovedBy ? { managerApprovedBy: data.managerApprovedBy } : {}),
      checklist:
        data.checklist && data.checklist.length > 0
          ? data.checklist
          : checklistStrings.map((text, idx) => ({ id: `chk-${Date.now()}-${idx}`, text, done: false })),
      floor: data.floor || '',
      involved: Array.isArray(data.involved) ? data.involved : [],
      eventDate: data.eventDate || now.slice(0, 10),
      remindAt: data.remindAt || '',
      estHours: data.estHours !== undefined ? Number(data.estHours) : 2,
      ...(Array.isArray(data.timeLogs) && data.timeLogs.length > 0 ? { timeLogs: data.timeLogs } : {}),
      ...(data.activeTimer ? { activeTimer: data.activeTimer } : {}),
      ...(Array.isArray(data.partsUsed) && data.partsUsed.length > 0 ? { partsUsed: data.partsUsed } : {}),
      logs: initialLogs,
      orders: [],
      source: data.source,
      createdAt: now,
      updatedAt: now,
    };

    this.workorders.unshift(wo);
    if (wo.assignedTo) {
      this.pushNotification([wo.assignedTo], `Nytt ärende tilldelat: ${wo.caseNo} ${wo.title}`, { type: 'workorder', id: wo.id }, 'workorder', 'Systemet');
    }
    if (wo.projectId && wo.costSek > 0 && wo.costResponsibility !== 'landlord') {
      this.applyProjectCostDelta(wo.projectId, wo.costSek, creator, wo.budgetDeviationComment);
      this.notifyProjectLeaderOnChange(
        wo.projectId,
        creator,
        `Ärende ${wo.caseNo} (${wo.costSek.toLocaleString('sv-SE')} kr) kopplat till projektet.`
      );
    }
    if (isFaultReportTodoSource(wo.source)) {
      const targetUserIds = resolveFaultReportCollaboratorIds(this.users);
      const linkedProp = wo.propertyId ? storage.getPropertyById(wo.propertyId) : undefined;
      const todoPayload = buildFaultReportTodoPayload(wo, linkedProp);
      for (const ownerUserId of targetUserIds) {
        this.createTodo({
          ...todoPayload,
          ownerUserId,
        });
      }
    }
    return wo;
  }

  private notifySubscribersOnKlart(wo: WorkOrder, actorName = 'Systemet'): void {
    const subs = wo.subscribers || [];
    if (subs.length === 0) return;
    const pending = subs.filter((s) => !s.notifiedAt);
    if (pending.length === 0) return;
    const now = new Date().toISOString();
    wo.subscribers = subs.map((s) => (s.notifiedAt ? s : { ...s, notifiedAt: now }));
    const labels = pending.map((s) => (s.name ? `${s.name} (${s.contact})` : s.contact)).join(', ');
    wo.logs.unshift({
      id: `log-sub-${Date.now()}`,
      at: now,
      by: actorName,
      kind: 'system',
      text: `Automatisk statusavisering skickad till ${pending.length} följare (${labels}) när ärendet markerades Klart.`,
    });
    const recipients = pending.map((s) => (s.name || s.contact || '').trim()).filter(Boolean);
    if (recipients.length > 0) {
      this.pushNotification(
        recipients,
        `Ditt ärende ${wo.caseNo} (${wo.title}) är nu åtgärdat och markerat som Klart.`,
        { type: 'workorder', id: wo.id },
        'subscriber',
        actorName
      );
    }
  }

  private applyProjectCostDelta(
    projectId: string,
    deltaSek: number,
    actorName = 'Lokalsamordnare',
    deviationComment?: string
  ): void {
    if (!projectId || deltaSek === 0) return;
    const project = storage.getProjectById(projectId);
    if (!project) return;
    const nextSpent = Math.max(0, (Number(project.spentTotalSek) || 0) + deltaSek);
    const overBudget = project.budgetTotalSek > 0 && nextSpent > project.budgetTotalSek;
    storage.updateProject(projectId, {
      spentTotalSek: nextSpent,
      ...(overBudget ? { managerApprovalRequired: true } : {}),
      ...(deviationComment?.trim() ? { budgetDeviationComment: deviationComment.trim() } : {}),
      logs: [
        {
          id: uniqueId('plog'),
          at: new Date().toISOString(),
          by: actorName,
          kind: 'order',
          text: `Projektkostnad uppdaterad (${deltaSek >= 0 ? '+' : ''}${deltaSek.toLocaleString('sv-SE')} kr) → upparbetat ${nextSpent.toLocaleString('sv-SE')} kr${deviationComment?.trim() ? ` · Avvikelse: ${deviationComment.trim()}` : ''}`,
        },
        ...(project.logs || []),
      ],
    });
  }

  notifyProjectLeaderOnChange(projectId: string, actorName: string, summary: string): void {
    const project = storage.getProjectById(projectId);
    if (!project?.projectLeader) return;
    const leader = project.projectLeader.trim();
    const actor = (actorName || '').trim();
    if (!leader || (actor && leader.toLowerCase() === actor.toLowerCase())) return;
    this.pushNotification(
      [leader],
      `Projekt ${project.projectNumber} (${project.name}): ${summary}`,
      { type: 'project', id: project.id },
      'project',
      actor || 'Kollega'
    );
  }

  updateWorkOrder(
    id: string,
    updates: Partial<WorkOrder> & { expectedUpdatedAt?: string; forceOverwrite?: boolean },
    actorName = 'Lokalsamordnare'
  ): WorkOrder | undefined {
    const idx = this.workorders.findIndex((w) => w.id === id);
    if (idx === -1) return undefined;
    const prev = this.workorders[idx];
    const cleanUpdates = { ...updates };
    delete cleanUpdates.expectedUpdatedAt;
    delete cleanUpdates.forceOverwrite;
    // Intern personal som sätter prioritet avslutar triage.
    if (cleanUpdates.priority !== undefined && cleanUpdates.internallyPrioritized === undefined) {
      cleanUpdates.internallyPrioritized = true;
    }

    const priorTime = Date.parse(prev.updatedAt || '');
    const now = new Date(Math.max(Date.now(), Number.isFinite(priorTime) ? priorTime + 1 : 0)).toISOString();
    const advisoryLockOnly = Object.keys(cleanUpdates).every((key) => key === 'lockedAt' || key === 'lockedBy');
    const nextLogs = buildWorkOrderChangeLogs(prev, cleanUpdates, actorName, now);
    const next: WorkOrder = {
      ...prev,
      ...cleanUpdates,
      logs: nextLogs,
      updatedAt: advisoryLockOnly ? prev.updatedAt : now,
    };
    if ((next.status === 'Klart' || next.status === 'Stängd') && !prev.closedAt) {
      next.closedAt = now.slice(0, 10);
    } else if (cleanUpdates.status && next.status !== 'Klart' && next.status !== 'Stängd') {
      next.closedAt = null;
    }
    if (next.status === 'Klart' && prev.status !== 'Klart') {
      this.notifySubscribersOnKlart(next, actorName);
    }
    this.workorders[idx] = next;

    const prevProjCost = prev.projectId && prev.costResponsibility !== 'landlord' ? Number(prev.costSek) || 0 : 0;
    const nextProjCost = next.projectId && next.costResponsibility !== 'landlord' ? Number(next.costSek) || 0 : 0;
    if (prev.projectId && prev.projectId === next.projectId) {
      const delta = nextProjCost - prevProjCost;
      if (delta !== 0) {
        this.applyProjectCostDelta(next.projectId, delta, actorName, next.budgetDeviationComment);
        this.notifyProjectLeaderOnChange(
          next.projectId,
          actorName,
          `Kostnad på ${next.caseNo} ändrad (${nextProjCost.toLocaleString('sv-SE')} kr).`
        );
      }
    } else {
      if (prev.projectId && prevProjCost > 0) {
        this.applyProjectCostDelta(prev.projectId, -prevProjCost, actorName);
      }
      if (next.projectId && nextProjCost > 0) {
        this.applyProjectCostDelta(next.projectId, nextProjCost, actorName, next.budgetDeviationComment);
        this.notifyProjectLeaderOnChange(
          next.projectId,
          actorName,
          `Ärende ${next.caseNo} (${nextProjCost.toLocaleString('sv-SE')} kr) kopplat till projektet.`
        );
      }
    }

    if (cleanUpdates.assignedTo && cleanUpdates.assignedTo !== prev.assignedTo) {
      this.pushNotification(
        [cleanUpdates.assignedTo],
        `Ärende tilldelat dig: ${next.caseNo} ${next.title}`,
        { type: 'workorder', id: next.id },
        'workorder',
        actorName || 'Lokalsamordning'
      );
    }
    if (Array.isArray(cleanUpdates.involved)) {
      const prevInvolved = new Set((prev.involved || []).map((s) => s.trim().toLowerCase()));
      const addedInvolved = cleanUpdates.involved
        .map((s) => s.trim())
        .filter((s) => s && !prevInvolved.has(s.toLowerCase()));
      if (addedInvolved.length > 0) {
        this.pushNotification(
          addedInvolved,
          `Du är tillagd som medansvarig på ${next.caseNo}: ${next.title}`,
          { type: 'workorder', id: next.id },
          'workorder',
          actorName || 'Lokalsamordning'
        );
      }
    }
    return this.ensureTrackToken(next);
  }

  addWorkOrderLog(
    id: string,
    by: string,
    text: string,
    options?: { visibility?: WorkOrderLogVisibility; setWaiting?: boolean }
  ): WorkOrder | undefined {
    const wo = this.getWorkOrderById(id);
    if (!wo) return undefined;
    const now = new Date().toISOString();
    const isCustomer = options?.visibility === 'customer';
    wo.logs.unshift({
      id: uniqueId('log'),
      at: now,
      by: by || 'Lokalsamordnare',
      kind: isCustomer ? 'customer_message' : 'comment',
      visibility: isCustomer ? 'customer' : 'internal',
      text,
    });
    if (options?.setWaiting && wo.status !== 'Väntar' && wo.status !== 'Klart' && wo.status !== 'Stängd') {
      const prevStatus = wo.status;
      wo.status = 'Väntar';
      wo.logs.unshift({
        id: `log-st-${Date.now() + 1}`,
        at: now,
        by: by || 'Lokalsamordnare',
        kind: 'status',
        fromValue: prevStatus,
        toValue: 'Väntar',
        text: `Status ändrad: ${prevStatus} → Väntar (inväntar svar från beställare)`,
      });
    }
    wo.updatedAt = now;
    return this.ensureTrackToken(wo);
  }

  recordWorkOrderSupplierOrder(
    id: string,
    order: Omit<WorkOrderSentOrder, 'id' | 'sentAt'>,
    by?: string,
    actorRole?: RoleKey
  ): WorkOrder | undefined {
    const wo = this.getWorkOrderById(id);
    if (!wo) return undefined;
    const now = new Date().toISOString();
    const actor = by || 'Lokalsamordnare';
    const prevCost = wo.costResponsibility !== 'landlord' ? Number(wo.costSek) || 0 : 0;
    const estCost = Number(order.estimatedCostSek) || 0;
    const newOrder: WorkOrderSentOrder = {
      ...order,
      id: uniqueId('ord'),
      sentAt: now,
      supToken: order.supToken || randomToken(),
    };
    wo.orders.unshift(newOrder);
    wo.supplierId = order.supplierId;
    wo.supplierName = order.supplierName;
    wo.waitingForVendor = true;
    if (estCost > 0) {
      wo.costSek = estCost;
    }
    if (order.kstl && order.kstl.trim()) {
      wo.kstl = order.kstl.trim();
    }
    const effectiveCost = estCost > 0 ? estCost : Number(wo.costSek) || 0;
    if (requiresManagerApproval(actorRole, effectiveCost)) {
      wo.managerApprovalRequired = true;
      if (order.budgetDeviationComment?.trim()) {
        wo.budgetDeviationComment = order.budgetDeviationComment.trim();
      }
    }
    if (!wo.orderedBy) {
      wo.orderedBy = by || wo.assignedTo || 'Lokalsamordnare';
    }
    if (wo.status !== 'Klart' && wo.status !== 'Stängd' && wo.status !== 'Hos leverantör') {
      const prevStatus = wo.status;
      wo.status = 'Hos leverantör';
      wo.logs.unshift({
        id: `log-st-${Date.now()}`,
        at: now,
        by: actor,
        kind: 'status',
        fromValue: prevStatus,
        toValue: 'Hos leverantör',
        text: `Status ändrad: ${prevStatus} → Hos leverantör`,
      });
    }
    const extraParts: string[] = [];
    if (estCost > 0) extraParts.push(`uppskattat belopp ${estCost.toLocaleString('sv-SE')} kr`);
    if (order.kstl?.trim()) extraParts.push(`KSTL ${order.kstl.trim()}`);
    wo.logs.unshift({
      id: `log-${Date.now() + 1}`,
      at: now,
      by: actor,
      kind: 'order',
      text: `Beställd av ${order.supplierName}${order.supplierEmail ? ` (${order.supplierEmail})` : ''}${extraParts.length ? ` · ${extraParts.join(', ')}` : ''}.`,
    });
    wo.updatedAt = now;

    if (wo.projectId) {
      const nextProjCost = wo.costResponsibility !== 'landlord' ? Number(wo.costSek) || 0 : 0;
      const delta = nextProjCost - prevCost;
      if (delta !== 0) {
        this.applyProjectCostDelta(wo.projectId, delta, actor, order.budgetDeviationComment);
      }
      this.notifyProjectLeaderOnChange(
        wo.projectId,
        actor,
        `Leverantörsbeställning till ${order.supplierName} (${effectiveCost.toLocaleString('sv-SE')} kr) på ${wo.caseNo}.`
      );
    }
    return wo;
  }

  createProjectOrder(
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
    },
    actorName = 'Lokalsamordnare',
    actorRole?: RoleKey
  ): { workOrder: WorkOrder; project: ReturnType<typeof storage.getProjectById> } | { error: string } {
    const project = storage.getProjectById(projectId);
    if (!project) return { error: 'Projekt hittades inte' };
    const prop = storage.getPropertyById(project.propertyId);
    const amountSek = Math.max(0, Number(payload.amountSek) || 0);
    const projectedSpent = (Number(project.spentTotalSek) || 0) + amountSek;
    const exceedsBudget = project.budgetTotalSek > 0 && projectedSpent > project.budgetTotalSek;
    const exceedsRoleLimit = requiresManagerApproval(actorRole, amountSek);
    const comment = String(payload.budgetDeviationComment || '').trim();
    if ((exceedsBudget || exceedsRoleLimit) && !comment) {
      return {
        error: 'Avvikelsekommentar krävs när beställningen överskrider projektets budget eller din attestgräns.',
      };
    }
    const wo = this.createWorkOrder(
      {
        propertyId: project.propertyId,
        projectId: project.id,
        title: String(payload.title || '').trim() || `Projektbeställning: ${project.name}`,
        description: String(payload.description || '').trim(),
        faultCategory: payload.faultCategory || 'Byggnad & ytskikt',
        type: 'Anpassning',
        intakeMode: 'bestallning',
        costResponsibility: payload.costResponsibility || 'fastighet',
        kstl: payload.kstl?.trim() || resolveOccupancyAndKstl(this.occupancies, prop?.id || '', undefined, payload.kstl).kstl || DEFAULT_KSTL,
        supplierId: payload.supplierId || null,
        supplierName: payload.supplierName || '',
        costSek: amountSek,
        orderedBy: actorName,
        assignedTo: project.projectLeader || actorName,
        managerApprovalRequired: exceedsBudget || exceedsRoleLimit,
        budgetDeviationComment: comment || undefined,
        status: payload.supplierName ? 'Pågår' : 'Ny',
      },
      actorName
    );
    if (payload.supplierName) {
      const sup = payload.supplierId ? this.suppliers.find((s) => s.id === payload.supplierId) : undefined;
      wo.orders.unshift({
        id: uniqueId('ord'),
        sentAt: new Date().toISOString(),
        supplierId: payload.supplierId || '',
        supplierName: payload.supplierName,
        supplierEmail: sup?.email || '',
        subject: `Projektbeställning ${project.projectNumber}: ${wo.title}`,
        body: wo.description || wo.title,
        estimatedCostSek: amountSek,
        kstl: wo.kstl,
        budgetDeviationComment: comment || undefined,
        supToken: randomToken(),
      });
    }
    return { workOrder: wo, project: storage.getProjectById(projectId) };
  }

  appendPortalWorkOrder(
    targetId: string,
    payload: {
      comment?: string;
      reporterName?: string;
      reporterContact?: string;
      attachments?: Array<{ fileName: string; mimeType: string; fileSizeBytes: number; dataUrl: string }>;
    }
  ): WorkOrder | undefined {
    const wo = this.getWorkOrderById(targetId);
    if (!wo || wo.locked || wo.status === 'Stängd') return undefined;
    const now = new Date().toISOString();
    const reporter = (payload.reporterName || '').trim().slice(0, 120) || 'Verksamhet (QR Kundportal)';
    const contact = (payload.reporterContact || '').trim().slice(0, 160);
    const comment = (payload.comment || '').trim().slice(0, 2000);
    wo.logs.unshift({
      id: `log-append-${Date.now()}`,
      at: now,
      by: reporter,
      kind: 'comment',
      text: `Komplettering via QR-portal${contact ? ` (${contact})` : ''}: ${comment || 'Bifogade kompletterande foto/uppgifter.'}`,
    });
    if (contact || payload.reporterName?.trim()) {
      const subs = [...(wo.subscribers || [])];
      const key = (contact || reporter).toLowerCase();
      if (!subs.some((s) => (s.contact || s.name || '').toLowerCase() === key)) {
        subs.push({ name: reporter, contact: contact || reporter });
      }
      wo.subscribers = subs;
    }
    if (Array.isArray(payload.attachments)) {
      for (const att of payload.attachments.slice(0, 10)) {
        if (!att?.dataUrl || typeof att.dataUrl !== 'string') continue;
        const sizeBytes = Number(att.fileSizeBytes) || att.dataUrl.length;
        if (sizeBytes > ATTACHMENT_MAX_BYTES) continue;
        this.createAttachment(
          {
            scope: 'workorder',
            parentId: wo.id,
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
    wo.updatedAt = now;
    if (wo.assignedTo) {
      this.pushNotification(
        [wo.assignedTo],
        `Komplettering mottagen på ${wo.caseNo}: ${wo.title}`,
        { type: 'workorder', id: wo.id },
        'workorder',
        reporter
      );
    }
    return wo;
  }

  checkExpiryNotifications(todayIso?: string): number {
    const recipients = this.users
      .filter((u) => u.active && ['admin', 'coordinator', 'manager'].includes(u.role))
      .map((u) => u.name);
    const alerts = collectExpiryNotifications({
      properties: storage.getAllProperties(),
      existingNotifications: this.notifications,
      recipients,
      todayIso,
      installations: this.installations,
      contracts: this.registers.contracts,
      keys: this.keys,
      workorders: this.workorders,
    });
    for (const a of alerts) {
      this.pushNotification(
        a.recipients,
        a.text,
        { type: a.refType || 'expiry', id: a.refId },
        a.kind,
        'Systembevakning',
        a.dedupeKey
      );
    }
    return alerts.length;
  }

  deleteWorkOrder(id: string): boolean {
    const existing = this.workorders.find((w) => w.id === id);
    if (!existing) return false;
    this.workorders = this.workorders.filter((w) => w.id !== id);
    if (existing.projectId && existing.costResponsibility !== 'landlord' && Number(existing.costSek) > 0) {
      this.applyProjectCostDelta(existing.projectId, -Number(existing.costSek), 'Systemet');
    }
    return true;
  }

  // --- Installations & Passage ---
  getPassageInventory(): PassageAlarmInventoryItem[] {
    return this.passageInventory;
  }

  setPassageInventory(items: PassageAlarmInventoryItem[]): PassageAlarmInventoryItem[] {
    this.passageInventory = Array.isArray(items) ? items : [];
    return this.passageInventory;
  }

  getInstallations(propertyId?: string): Installation[] {
    if (propertyId) return this.installations.filter((i) => i.propertyId === propertyId);
    return this.installations;
  }

  createInstallation(data: Omit<Installation, 'id'>, actorName = 'Lokalsamordnare'): Installation {
    const today = new Date().toISOString().slice(0, 10);
    const created: Installation = {
      ...data,
      assetTag: data.assetTag?.trim() || nextAssetTag(this.installations),
      id: `ins-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      history: data.history && data.history.length > 0
        ? data.history
        : [{ date: today, text: `Registrerad som ${data.status} av ${actorName}.` }],
    };
    this.installations.unshift(created);
    this.appendPropertyLog(
      created.propertyId,
      actorName,
      `Inventarie tillagd: ${created.system} (${created.kind}, ${created.status})`
    );
    return created;
  }

  updateInstallation(
    id: string,
    updates: Partial<Installation>,
    actorName = 'Lokalsamordnare'
  ): Installation | undefined {
    const idx = this.installations.findIndex((i) => i.id === id);
    if (idx === -1) return undefined;
    const prev = this.installations[idx];
    const today = new Date().toISOString().slice(0, 10);
    const statusChanged = updates.status && updates.status !== prev.status;
    const nextHistory = [...(prev.history || [])];
    if (statusChanged) {
      nextHistory.unshift({ date: today, text: `Status ändrad: ${prev.status} → ${updates.status} (${actorName}).` });
    } else {
      nextHistory.unshift({ date: today, text: `Uppdaterad av ${actorName}.` });
    }
    const autoEndDate =
      (updates.status === 'Utbytt' || updates.status === 'Avvecklad') && !updates.endDate && !prev.endDate
        ? today
        : updates.endDate;

    this.installations[idx] = {
      ...prev,
      ...updates,
      ...(autoEndDate !== undefined ? { endDate: autoEndDate } : {}),
      history: nextHistory,
    };
    this.appendPropertyLog(
      prev.propertyId,
      actorName,
      statusChanged
        ? `Inventarie "${prev.system}": status ändrad till ${updates.status}`
        : `Inventarie "${prev.system}" uppdaterad`
    );
    return this.installations[idx];
  }

  replaceInstallation(
    id: string,
    newData: Omit<Installation, 'id'>,
    actorName = 'Lokalsamordnare'
  ): { previous: Installation; replacement: Installation } | undefined {
    const idx = this.installations.findIndex((i) => i.id === id);
    if (idx === -1) return undefined;
    const prev = this.installations[idx];
    const today = new Date().toISOString().slice(0, 10);
    const repId = `ins-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;

    const updatedPrev: Installation = {
      ...prev,
      status: 'Utbytt',
      endDate: prev.endDate || today,
      replacedById: repId,
      history: [
        { date: today, text: `Ersatt av ${newData.system || 'nytt system'} (${actorName}).` },
        ...(prev.history || []),
      ],
    };
    this.installations[idx] = updatedPrev;

    const replacement: Installation = {
      ...newData,
      id: repId,
      propertyId: newData.propertyId || prev.propertyId,
      replacesId: prev.id,
      history: [
        { date: today, text: `Registrerad som ersättare för ${prev.system} (${actorName}).` },
      ],
    };
    this.installations.unshift(replacement);
    this.appendPropertyLog(
      prev.propertyId,
      actorName,
      `Systembyte: ${prev.system} ersattes av ${replacement.system}`
    );
    return { previous: updatedPrev, replacement };
  }

  deleteInstallation(id: string): boolean {
    const len = this.installations.length;
    this.installations = this.installations.filter((i) => i.id !== id);
    return this.installations.length < len;
  }

  // --- Utrustning per lokal (EquipmentItems) ---
  getEquipment(propertyId?: string): EquipmentItem[] {
    if (propertyId) return this.equipment.filter((e) => e.propertyId === propertyId);
    return this.equipment;
  }

  createEquipment(data: Omit<EquipmentItem, 'id' | 'history'>, actorName = 'Lokalsamordnare'): EquipmentItem {
    const today = new Date().toISOString().slice(0, 10);
    const item: EquipmentItem = {
      ...data,
      id: uniqueId('eq'),
      status: data.status || 'I drift',
      history: [{ date: today, text: `Registrerad av ${actorName}.` }],
    };
    const prevInstIds = new Set(this.installations.map((i) => i.id));
    this.equipment.unshift(item);
    this.appendPropertyLog(item.propertyId, actorName, `Utrustning tillagd: ${item.name} (${item.type})`);
    // Utrustning lagras i inventarieregistret (äldre API behålls för bakåtkompatibilitet).
    this.migrateInventoryRegister();
    const migrated = this.installations.find((i) => !prevInstIds.has(i.id));
    return migrated ? { ...item, id: migrated.id } : item;
  }

  updateEquipment(
    id: string,
    updates: Partial<EquipmentItem>,
    actorName = 'Lokalsamordnare'
  ): EquipmentItem | undefined {
    const idx = this.equipment.findIndex((e) => e.id === id);
    if (idx === -1) {
      const inst = this.installations.find((i) => i.id === id);
      if (!inst) return undefined;
      const updatedInst = this.updateInstallation(
        id,
        {
          ...(updates.name !== undefined ? { system: updates.name } : {}),
          ...(updates.note !== undefined ? { note: updates.note } : {}),
          ...(updates.serial !== undefined ? { serial: updates.serial } : {}),
        },
        actorName
      );
      if (!updatedInst) return undefined;
      return {
        id: updatedInst.id,
        propertyId: updatedInst.propertyId,
        name: updatedInst.system || inst.system || '',
        type: updates.type || 'Övrigt',
        status: updates.status || 'I drift',
        location: updates.location,
        brand: updates.brand,
        serial: updatedInst.serial,
        aNumber: updates.aNumber,
        note: updatedInst.note,
        history: [{ date: new Date().toISOString().slice(0, 10), text: `Uppdaterad av ${actorName}.` }],
      };
    }
    const prev = this.equipment[idx];
    const today = new Date().toISOString().slice(0, 10);
    const updated: EquipmentItem = {
      ...prev,
      ...updates,
      history: [
        {
          date: today,
          text:
            updates.status && updates.status !== prev.status
              ? `Status ändrad: ${prev.status} → ${updates.status} (${actorName}).`
              : `Uppdaterad av ${actorName}.`,
        },
        ...prev.history,
      ],
    };
    this.equipment[idx] = updated;
    this.appendPropertyLog(prev.propertyId, actorName, `Utrustning "${updated.name}" uppdaterad (${updated.status})`);
    return updated;
  }

  // --- Boundaries (Gränsdragning) ---
  getBoundaries(propertyId?: string): BoundaryRule[] {
    if (propertyId) return this.boundaries.filter((b) => b.propertyId === propertyId);
    return this.boundaries;
  }

  upsertBoundary(data: {
    propertyId: string;
    area: string;
    responsible: BoundaryRule['responsible'];
    note?: string;
    sourceDocumentId?: string;
    sourcePage?: number;
  }, actorName = 'Lokalsamordnare'): BoundaryRule {
    const existing = this.boundaries.find(
      (b) => b.propertyId === data.propertyId && b.area === data.area
    );
    const today = new Date().toISOString().split('T')[0];
    this.appendPropertyLog(data.propertyId, actorName, `Gränsdragning ändrad (${data.area} → ${data.responsible})`);
    if (existing) {
      existing.responsible = data.responsible;
      if (data.note !== undefined) existing.note = data.note;
      existing.updatedAt = today;
      return existing;
    }
    const created: BoundaryRule = {
      id: uniqueId('bnd'),
      propertyId: data.propertyId,
      area: data.area,
      responsible: data.responsible,
      note: data.note || '',
      sourceDocumentId: data.sourceDocumentId,
      sourcePage: data.sourcePage,
      updatedAt: today,
    };
    this.boundaries.push(created);
    return created;
  }

  // --- Keys & Tags ---
  getKeys(propertyId?: string): KeyRecord[] {
    if (propertyId) return this.keys.filter((k) => k.propertyId === propertyId);
    return this.keys;
  }

  createKey(data: Omit<KeyRecord, 'id'>, actorName = 'Lokalsamordnare'): KeyRecord {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const holderName = data.holderName || data.issuedTo || '';
    const created: KeyRecord = {
      ...data,
      id: uniqueId('key'),
      holderName,
      issuedTo: data.issuedTo || holderName,
      issuedDate: data.issuedDate || today,
      issuedAt: data.issuedAt || now,
      updatedAt: now,
      updatedBy: data.updatedBy || actorName,
      receipt: data.receipt || { token: randomToken() },
    };
    created.lifecycleStatus = resolveKeyLifecycleStatus(created, today);
    this.keys.unshift(created);
    this.appendPropertyLog(data.propertyId, actorName, `Nyckel/tagg tillagd: ${created.keyNumber} (${created.holderName})`);
    this.checkExpiryNotifications();
    return created;
  }

  updateKey(id: string, updates: Partial<KeyRecord>, actorName = 'Lokalsamordnare'): KeyRecord | undefined {
    const idx = this.keys.findIndex((k) => k.id === id);
    if (idx === -1) return undefined;
    const now = new Date().toISOString();
    const merged: KeyRecord = {
      ...this.keys[idx],
      ...updates,
      issuedTo: updates.issuedTo ?? updates.holderName ?? this.keys[idx].issuedTo ?? this.keys[idx].holderName,
      updatedAt: now,
      updatedBy: updates.updatedBy || actorName,
    };
    merged.lifecycleStatus = resolveKeyLifecycleStatus(merged, now.slice(0, 10));
    this.keys[idx] = merged;
    this.appendPropertyLog(this.keys[idx].propertyId, actorName, `Nyckel/tagg ${this.keys[idx].keyNumber} uppdaterad (${this.keys[idx].status})`);
    this.checkExpiryNotifications();
    return this.keys[idx];
  }

  // --- Occupancies ---
  getOccupancies(propertyId?: string): Occupancy[] {
    if (propertyId) return this.occupancies.filter((o) => o.propertyId === propertyId);
    return this.occupancies;
  }

  createOccupancy(data: Omit<Occupancy, 'id'>, actorName = 'Öppen användare (ej inloggad)'): Occupancy {
    const rawName = String(data.name || '').trim();
    const cleaned = hasOccSuffix(rawName) ? cleanOccName(rawName) : rawName;
    if (!storage.getPropertyById(data.propertyId)) throw new Error('Verksamheten måste höra till en befintlig lokal.');
    if (!cleaned) throw new Error('Verksamheten behöver ett namn.');
    assertKstlAvailable(this.occupancies, { ...data, name: cleaned });
    const created: Occupancy = {
      ...data,
      kstl: occupancyCostCenters({ ...data, name: cleaned })[0]?.code || undefined,
      costCenters: occupancyCostCenters({ ...data, name: cleaned }),
      name: cleaned,
      typeText: data.typeText || (hasOccSuffix(rawName) ? OCC_SUFFIX_TYPE : ''),
      id: `occ-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    };
    this.occupancies.push(created);
    this.deriveAllV140();
    this.appendPropertyLog(
      created.propertyId,
      actorName,
      `Verksamhet tillagd: "${created.name}"${created.kstl ? ` (KSTL ${created.kstl})` : ''}${created.businessBranch ? ` · ${created.businessBranch}` : ''}`
    );
    return created;
  }

  updateOccupancy(
    id: string,
    updates: Partial<Occupancy>,
    actorName = 'Öppen användare (ej inloggad)'
  ): Occupancy | undefined {
    const idx = this.occupancies.findIndex((o) => o.id === id);
    if (idx === -1) return undefined;
    const prev = this.occupancies[idx];
    const { id: _id, propertyId: _pid, ...rest } = updates;
    const name = rest.name !== undefined ? String(rest.name).trim() : prev.name;
    if (!name) throw new Error('Verksamheten behöver ett namn.');
    const merged: Occupancy = { ...prev, ...rest, name };
    if (rest.kstl !== undefined || rest.costCenters !== undefined) {
      assertKstlAvailable(this.occupancies, merged, id);
      const ccs = occupancyCostCenters(merged);
      merged.costCenters = ccs;
      merged.kstl = ccs[0]?.code || undefined;
    }
    const today = new Date().toISOString().slice(0, 10);
    merged.history = [
      { date: today, text: rest.endDate && !prev.endDate ? 'Verksamheten avslutades' : 'Verksamheten uppdaterades' },
      ...(prev.history || []),
    ];
    this.occupancies[idx] = merged;
    this.deriveAllV140();

    const diffs: string[] = [];
    if (prev.name !== merged.name) diffs.push(`namn "${prev.name}" → "${merged.name}"`);
    if ((prev.kstl || '') !== (merged.kstl || '')) diffs.push(`KSTL "${prev.kstl || '–'}" → "${merged.kstl || '–'}"`);
    if ((prev.businessBranch || '') !== (merged.businessBranch || '')) {
      diffs.push(`verksamhetsgren "${prev.businessBranch || '–'}" → "${merged.businessBranch || '–'}"`);
    }
    if ((prev.facilityType || '') !== (merged.facilityType || '')) {
      diffs.push(`lokaltyp "${prev.facilityType || '–'}" → "${merged.facilityType || '–'}"`);
    }
    if ((prev.contactName || '') !== (merged.contactName || '')) {
      diffs.push(`kontakt "${prev.contactName || '–'}" → "${merged.contactName || '–'}"`);
    }
    if ((prev.sectionManager || '') !== (merged.sectionManager || '')) {
      diffs.push(`sektionschef "${prev.sectionManager || '–'}" → "${merged.sectionManager || '–'}"`);
    }
    if ((prev.contactPhone || '') !== (merged.contactPhone || '')) {
      diffs.push(`telefon "${prev.contactPhone || '–'}" → "${merged.contactPhone || '–'}"`);
    }
    if (rest.endDate && !prev.endDate) diffs.push(`avslutad ${rest.endDate}`);
    this.appendPropertyLog(
      merged.propertyId,
      actorName,
      `Verksamhet uppdaterad (${merged.name}): ${diffs.length > 0 ? diffs.join(' · ') : 'uppgifter ändrade'}`
    );
    return merged;
  }

  deleteOccupancy(id: string, actorName = 'Öppen användare (ej inloggad)'): boolean {
    const idx = this.occupancies.findIndex((o) => o.id === id);
    if (idx === -1) return false;
    const removed = this.occupancies[idx];
    this.occupancies.splice(idx, 1);
    this.deriveAllV140();
    this.appendPropertyLog(
      removed.propertyId,
      actorName,
      `Verksamhet borttagen: "${removed.name}"${removed.kstl ? ` (KSTL ${removed.kstl})` : ''}`
    );
    return true;
  }

  // --- Suppliers ---
  getSuppliers(): Supplier[] {
    return this.suppliers;
  }

  createSupplier(data: Omit<Supplier, 'id'>): Supplier {
    const created: Supplier = { ...data, id: uniqueId('sup'), archived: false };
    this.suppliers.unshift(created);
    return created;
  }

  updateSupplier(id: string, updates: Partial<Supplier>): Supplier | undefined {
    const idx = this.suppliers.findIndex((s) => s.id === id);
    if (idx === -1) return undefined;
    this.suppliers[idx] = { ...this.suppliers[idx], ...updates };
    return this.suppliers[idx];
  }

  deleteSupplier(id: string): boolean {
    const before = this.suppliers.length;
    this.suppliers = this.suppliers.filter((s) => s.id !== id);
    return this.suppliers.length < before;
  }

  // --- Property Owners (Fastighetsägare) ---
  getPropertyOwners(): PropertyOwner[] {
    return this.propertyOwners;
  }

  createPropertyOwner(data: Omit<PropertyOwner, 'id'>): PropertyOwner {
    const created: PropertyOwner = {
      ...data,
      id: `owner-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: new Date().toISOString(),
    };
    this.propertyOwners.unshift(created);
    return created;
  }

  updatePropertyOwner(id: string, updates: Partial<PropertyOwner>): PropertyOwner | undefined {
    const idx = this.propertyOwners.findIndex((o) => o.id === id);
    if (idx === -1) return undefined;
    this.propertyOwners[idx] = {
      ...this.propertyOwners[idx],
      ...updates,
      updatedAt: new Date().toISOString(),
    };
    return this.propertyOwners[idx];
  }

  deletePropertyOwner(id: string): boolean {
    const before = this.propertyOwners.length;
    this.propertyOwners = this.propertyOwners.filter((o) => o.id !== id);
    return this.propertyOwners.length < before;
  }

  // --- Purchases & Budgets (Ekonomi & Investeringsunderlag) ---
  getAllPurchases(year?: number): PurchaseItem[] {
    return deriveAllPurchases({
      year,
      projects: storage.getAllProjects(),
      workorders: this.workorders,
      properties: storage.getAllProperties(),
      manualPurchases: this.purchases,
    });
  }

  createPurchase(data: Partial<PurchaseItem>): PurchaseItem {
    const amountSek = Number(data.amountSek) || 0;
    const isNew = Boolean(data.isNew);
    const singleInvoice = data.singleInvoice !== false;
    const categoryManual =
      data.category === 'drift' || data.category === 'invest' ? data.category : '';
    const category = classifyPurchase({
      source: 'manual',
      isNew,
      singleInvoice,
      amountSek,
      categoryManual,
    });
    const date = data.date || new Date().toISOString().split('T')[0];

    const item: PurchaseItem = {
      id: uniqueId('pur'),
      date,
      year: data.year || Number(date.slice(0, 4)) || 2026,
      what: data.what || 'Ny beställning',
      orderedBy: data.orderedBy || 'Lokalsamordnare',
      verksamhet: data.verksamhet || '',
      propertyId: data.propertyId,
      occupancyId: data.occupancyId,
      kstl: data.kstl,
      supplier: data.supplier || '',
      amountSek,
      isNew,
      singleInvoice,
      category,
      categoryManual: Boolean(categoryManual),
      status: data.status || 'Beställt',
      source: 'manual',
      caseNo: data.caseNo,
      diaryNo: data.diaryNo,
      deliveryDate: data.deliveryDate,
      comment: data.comment,
    };
    this.purchases.unshift(item);
    return item;
  }

  updatePurchase(id: string, updates: Partial<PurchaseItem>): PurchaseItem | undefined {
    const idx = this.purchases.findIndex((p) => p.id === id);
    if (idx === -1) return undefined;
    const merged: PurchaseItem = { ...this.purchases[idx], ...updates };
    if (updates.date) {
      const parsedYear = Number(String(updates.date).slice(0, 4));
      if (parsedYear) merged.year = parsedYear;
    }
    if (updates.category === 'drift' || updates.category === 'invest') {
      merged.category = updates.category;
      merged.categoryManual = updates.categoryManual !== false;
    } else if (updates.categoryManual === false) {
      merged.categoryManual = false;
      merged.category = classifyPurchase({
        source: merged.source,
        isNew: merged.isNew,
        singleInvoice: merged.singleInvoice,
        amountSek: merged.amountSek,
      });
    } else if (
      updates.amountSek !== undefined ||
      updates.isNew !== undefined ||
      updates.singleInvoice !== undefined
    ) {
      merged.category = classifyPurchase({
        source: merged.source,
        isNew: merged.isNew,
        singleInvoice: merged.singleInvoice,
        amountSek: merged.amountSek,
        categoryManual: merged.categoryManual ? merged.category : '',
      });
    }
    this.purchases[idx] = merged;
    return merged;
  }

  deletePurchase(id: string): boolean {
    const len = this.purchases.length;
    this.purchases = this.purchases.filter((p) => p.id !== id);
    return this.purchases.length < len;
  }

  getBudget(year: number): AnnualBudget {
    const existing = this.budgets.find((b) => b.year === year);
    if (existing) return existing;
    return { year, driftBudgetSek: 0, investBudgetSek: 0 };
  }

  updateBudget(year: number, updates: Partial<AnnualBudget>): AnnualBudget {
    let b = this.budgets.find((item) => item.year === year);
    if (!b) {
      b = { year, driftBudgetSek: 0, investBudgetSek: 0 };
      this.budgets.push(b);
    }
    if (updates.driftBudgetSek !== undefined) b.driftBudgetSek = Number(updates.driftBudgetSek) || 0;
    if (updates.investBudgetSek !== undefined) b.investBudgetSek = Number(updates.investBudgetSek) || 0;
    return b;
  }

  // --- Årshjul (PlannedActions) ---
  getPlannedActions(year?: number): PlannedAction[] {
    if (year) return this.plannedActions.filter((a) => a.year === year);
    return this.plannedActions;
  }

  createPlannedAction(data: Omit<PlannedAction, 'id'>): PlannedAction {
    const created: PlannedAction = { ...data, id: uniqueId('pa') };
    this.plannedActions.push(created);
    return created;
  }

  updatePlannedAction(id: string, updates: Partial<PlannedAction>): PlannedAction | undefined {
    const idx = this.plannedActions.findIndex((a) => a.id === id);
    if (idx === -1) return undefined;
    this.plannedActions[idx] = { ...this.plannedActions[idx], ...updates };
    return this.plannedActions[idx];
  }

  deletePlannedAction(id: string): boolean {
    const len = this.plannedActions.length;
    this.plannedActions = this.plannedActions.filter((a) => a.id !== id);
    return this.plannedActions.length < len;
  }

  createWorkOrderFromPlannedAction(id: string): { action: PlannedAction; workOrder: WorkOrder } | undefined {
    const action = this.plannedActions.find((a) => a.id === id);
    if (!action?.propertyId || action.woId) return undefined;
    const property = storage.getPropertyById(action.propertyId);
    if (!property || property.archived) return undefined;
    const category = typeof action.category === 'string' ? action.category : 'Övrigt';
    const monthStr = String(action.month).padStart(2, '0');
    const faultCategory =
      category.includes('Brand') || /sba|brand/i.test(action.title)
        ? 'Brandskydd (SBA)'
        : category.includes('Passage') || category.includes('Inventering')
        ? 'Lås & passage'
        : category.includes('Ventilation')
        ? 'Ventilation (OVK)'
        : 'Hiss & dörrautomatik';
    const wo = this.createWorkOrder({
      propertyId: property.id,
      projectId: action.projectId ?? null,
      title: action.title,
      description: action.note || `Skapad automatiskt från Årshjul (${category}).`,
      faultCategory,
      priority: category.includes('Inventering') ? 3 : 2,
      type: 'Planerat underhåll',
      assignedTo: action.responsible,
      dueDate: `${action.year}-${monthStr}-28`,
      source: 'årshjul',
    });
    action.woId = wo.id;
    if (action.status === 'Planerad') action.status = 'Pågår';
    return { action, workOrder: wo };
  }

  // --- Lokaldokument (PropertyDocs) ---
  getPropDocs(propertyId?: string): PropertyDoc[] {
    const list = propertyId
      ? this.propDocs.filter((d) => d.propertyId === propertyId)
      : this.propDocs;
    return [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  getPropDocById(id: string): PropertyDoc | undefined {
    return this.propDocs.find((d) => d.id === id);
  }

  createPropDoc(
    propertyId: string,
    data: Partial<PropertyDoc>,
    actorName = 'Lokalsamordnare'
  ): PropertyDoc {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const title = (data.title || 'Dokument').trim();
    const kind = data.kind || 'Övrigt';
    if (data.batchSourceDigest !== undefined) {
      if (typeof data.batchSourceDigest !== 'string' || !/^[a-f0-9]{64}$/.test(data.batchSourceDigest)) {
        throw new Error('Ogiltigt filfingeravtryck.');
      }
      if ((this.propDocs).some(doc => doc.batchSourceDigest === data.batchSourceDigest)) {
        throw new Error('PDF-filen finns redan i Fastighetssystem.');
      }
    }
    const occupancyId = approvedContractOccupancy(propertyId, data.occupancyId, this.occupancies);
    const isCurrent = data.current !== false;

    if (isCurrent) {
      this.propDocs.forEach((d) => {
        if (
          d.propertyId === propertyId &&
          d.occupancyId === occupancyId &&
          !d.archived &&
          d.current &&
          d.title.toLowerCase() === title.toLowerCase() &&
          d.kind === kind
        ) {
          d.current = false;
          d.history.unshift({ date: today, text: `Ersatt som gällande av ny version (${data.version || 'ny'}).` });
        }
      });
    }

    const doc: PropertyDoc = {
      id: `pdoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      propertyId,
      occupancyId,
      title,
      kind,
      level: data.level || 'Lokal',
      version: data.version || '1.0',
      link: data.link || undefined,
      fileId: data.fileId || undefined,
      fileName: data.fileName || undefined,
      fileType: data.fileType || undefined,
      batchSourceDigest: data.batchSourceDigest,
      fileSize: data.fileSize || undefined,
      validFrom: data.validFrom || undefined,
      validTo: data.validTo || undefined,
      note: data.note || undefined,
      current: isCurrent,
      archived: false,
      to3d: Boolean(data.to3d),
      createdAt: now,
      createdBy: actorName,
      history: [
        {
          date: today,
          text: data.fileName
            ? `Bifogad fil "${data.fileName}" av ${actorName}.`
            : `Skapad av ${actorName}.`,
        },
      ],
    };

    this.propDocs.unshift(doc);
    this.appendPropertyLog(propertyId, actorName, `Dokument tillagt: ${doc.title}`);
    return doc;
  }

  saveScannedContract(
    propertyId: string, data: Partial<PropertyDoc>, rows: ReviewedBoundary[], actor: string, persist: () => boolean
  ): PropertyDoc | undefined {
    const beforeDocs = structuredClone(this.propDocs);
    const beforeBoundaries = [...this.boundaries];
    const beforeLogs = [...this.propertyLogs];
    let saved = false;
    try {
      const doc = this.createPropDoc(propertyId, data, actor);
      for (const row of rows) {
        this.upsertBoundary({ propertyId, area: row.area, responsible: row.responsible, ...sourceForScannedBoundary(doc,row.page) }, actor);
      }
      saved = persist();
      return saved ? doc : undefined;
    } finally {
      if (!saved) {
        this.propDocs = beforeDocs;
        this.boundaries = beforeBoundaries;
        this.propertyLogs = beforeLogs;
      }
    }
  }

  updatePropDoc(
    id: string,
    updates: Partial<PropertyDoc>,
    actorName = 'Lokalsamordnare'
  ): PropertyDoc | undefined {
    const idx = this.propDocs.findIndex((d) => d.id === id);
    if (idx === -1) return undefined;
    const today = new Date().toISOString().slice(0, 10);
    const prev = this.propDocs[idx];

    if (updates.propertyId !== undefined && updates.propertyId !== prev.propertyId) {
      throw new Error('Byt inte dokumentets fastighet när du uppdaterar metadata.');
    }
    const occupancyId = updates.occupancyId === undefined
      ? prev.occupancyId
      : approvedContractOccupancy(prev.propertyId, updates.occupancyId, this.occupancies);

    if (updates.current === true) {
      const targetTitle = (updates.title || prev.title).toLowerCase();
      const targetKind = updates.kind || prev.kind;
      this.propDocs.forEach((d) => {
        if (
          d.id !== id &&
          d.propertyId === prev.propertyId &&
          d.occupancyId === occupancyId &&
          !d.archived &&
          d.current &&
          d.title.toLowerCase() === targetTitle &&
          d.kind === targetKind
        ) {
          d.current = false;
          d.history.unshift({ date: today, text: `Ersatt som gällande av ${actorName}.` });
        }
      });
    }

    const histText =
      updates.archived === false && prev.archived
        ? `Återställd från arkiv av ${actorName}.`
        : updates.to3d !== undefined && updates.to3d !== Boolean(prev.to3d)
        ? updates.to3d
          ? `Markerad: ska göras om till 3D (${actorName})`
          : `3D-markering borttagen (${actorName})`
        : updates.current === true && !prev.current
        ? `Markerad som gällande version av ${actorName}.`
        : `Uppdaterad av ${actorName}.`;

    const updated: PropertyDoc = {
      ...prev,
      ...updates,
      batchSourceDigest: prev.batchSourceDigest,
      occupancyId,
      history: [{ date: today, text: histText }, ...prev.history],
    };
    this.propDocs[idx] = updated;
    this.appendPropertyLog(prev.propertyId, actorName, `Dokument "${updated.title}": ${histText}`);
    return updated;
  }

  archivePropDoc(id: string, actorName = 'Lokalsamordnare'): PropertyDoc | undefined {
    const idx = this.propDocs.findIndex((d) => d.id === id);
    if (idx === -1) return undefined;
    const today = new Date().toISOString().slice(0, 10);
    this.propDocs[idx] = {
      ...this.propDocs[idx],
      archived: true,
      current: false,
      history: [{ date: today, text: `Arkiverad av ${actorName}.` }, ...this.propDocs[idx].history],
    };
    this.appendPropertyLog(this.propDocs[idx].propertyId, actorName, `Dokument arkiverat: ${this.propDocs[idx].title}`);
    return this.propDocs[idx];
  }

  purgeArchivedPropDocs(propertyId: string, ids: string[], persist: () => boolean): boolean {
    const selected = new Set(ids);
    const before = this.propDocs;
    const matches = before.filter((d) => selected.has(d.id));
    if (matches.length !== selected.size || matches.some(d => d.propertyId !== propertyId || d.archived !== true)) {
      throw new Error('Urvalet har ändrats. Ladda om och välj bara arkiverade dokument från samma fastighet.');
    }
    this.propDocs = before.filter(d => !selected.has(d.id));
    let saved = false;
    try {
      saved = persist();
      return saved;
    } finally {
      if (!saved) this.propDocs = before;
    }
  }

  // --- Användare, Roller & Autentisering (Users, RBAC & PBKDF2 Auth) ---
  getUsers(): AppUser[] {
    return this.users.map(sanitizeUserForClient);
  }

  getUserById(id: string): AppUser | undefined {
    const found = this.users.find((u) => u.id === id);
    return found ? sanitizeUserForClient(found) : undefined;
  }

  getAuthStatus(): {
    expressInitialized: boolean;
    envAdminConfigured: boolean;
    hasData: boolean;
    counts: { properties: number; workorders: number; users: number };
  } {
    const envAdminConfigured = Boolean((process.env.ADMIN_PASSWORD || '').trim().length >= 8);
    const admin = this.users.find((u) => deriveUsernameServer(u) === 'admin' || u.role === 'admin');
    return {
      expressInitialized: Boolean((admin?.passwordHash && admin?.passwordSalt) || envAdminConfigured),
      envAdminConfigured,
      hasData: storage.getAllProperties().length > 0 || this.workorders.length > 0,
      counts: {
        properties: storage.getAllProperties().length,
        workorders: this.workorders.length,
        users: this.users.length,
      },
    };
  }

  connectDatabaseBundle(
    bundle: BackupBundle
  ):
    | {
        connected: true;
        expressInitialized: boolean;
        counts: { properties: number; workorders: number; users: number };
      }
    | { error: string; needsAdminPassword?: boolean } {
    if (!bundle || typeof bundle !== 'object' || !bundle.data || typeof bundle.data !== 'object') {
      return { error: 'Ogiltig databasfil. Kontrollera att filen är en giltig FASTIGHETSSYSTEM-JSON.' };
    }
    const users = Array.isArray(bundle.data.users) ? bundle.data.users : [];
    const hasAdminCredential = users.some(
      (u) =>
        u &&
        typeof u === 'object' &&
        u.active !== false &&
        (u.role === 'admin' || u.id === 'usr-admin' || deriveUsernameServer(u) === 'admin') &&
        typeof u.passwordHash === 'string' &&
        u.passwordHash.trim().length > 0 &&
        typeof u.passwordSalt === 'string' &&
        u.passwordSalt.trim().length > 0
    );
    if (!hasAdminCredential) {
      return {
        error: 'Databasfilen saknar aktiverat Admin-lösenord. Välj ett nytt Admin-lösenord för att aktivera filen.',
        needsAdminPassword: true,
      };
    }

    this.restoreBackup(bundle, ['all'], false);
    const status = this.getAuthStatus();
    if (!status.expressInitialized) {
      return {
        error: 'Kunde inte aktivera konton från databasfilen.',
        needsAdminPassword: true,
      };
    }
    return {
      connected: true,
      expressInitialized: status.expressInitialized,
      counts: status.counts,
    };
  }

  getOrEnsureFastigheterUser(): AppUser {
    const mods = this.moduleConfig.modules || {};
    const dynamicPerms: NonNullable<AppUser['perms']> = {
      dashboard: 'read',
      news: 'none',
      properties: 'edit',
      passage: mods.passage === true ? 'read' : 'none',
      map: 'read',
      workorders: mods.workorders === true ? 'read' : 'none',
      orders: 'none',
      projects: mods.projects === true ? 'read' : 'none',
      annual: mods.annual === true ? 'read' : 'none',
      economy: mods.economy === true ? 'read' : 'none',
      m365: 'none',
      importExport: 'none',
      users: 'none',
    };
    const existing = this.users.find((u) => u.id === 'usr-fastigheter-public');
    if (existing) {
      existing.name = 'Öppen användare (ej inloggad)';
      existing.title = 'Öppet läge · Fastigheter (alla ändringar loggas)';
      existing.perms = dynamicPerms;
      existing.role = 'viewer';
      existing.active = true;
      return sanitizeUserForClient(existing);
    }
    const created: AppUser = {
      id: 'usr-fastigheter-public',
      name: 'Öppen användare (ej inloggad)',
      username: 'fastigheter',
      initials: 'ÖA',
      title: 'Öppet läge · Fastigheter (alla ändringar loggas)',
      email: 'fastigheter@example.invalid',
      role: 'viewer',
      dashboard: 'manager',
      perms: dynamicPerms,
      active: true,
      hasCredential: false,
      createdAt: new Date().toISOString(),
    };
    this.users.push(created);
    return sanitizeUserForClient(created);
  }

  bootstrapExpressAdmin(
    password: string,
    includeBaseData = false
  ): { user: AppUser } | { error: string } {
    if (!password || password.length < 8) {
      return { error: 'Lösenordet måste vara minst 8 tecken.' };
    }
    const adminIdx = this.users.findIndex(
      (u) => deriveUsernameServer(u) === 'admin' || u.role === 'admin'
    );
    const { salt, hash } = hashPasswordNode(password);
    if (adminIdx >= 0) {
      this.users[adminIdx] = {
        ...this.users[adminIdx],
        username: 'admin',
        passwordSalt: salt,
        passwordHash: hash,
        hasCredential: true,
        mustChangePassword: false,
      };
    } else {
      this.users.unshift({
        id: 'usr-admin',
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
        createdAt: new Date().toISOString(),
      });
    }
    if (includeBaseData) {
      this.ensurePublicGrunddata();
    }
    const admin = this.users[adminIdx >= 0 ? adminIdx : 0];
    return { user: sanitizeUserForClient(admin) };
  }

  ensureRequiredAccounts(): void {
    const defaultAdminCred = getDefaultAdminCred();
    const defaultStandardCred = getDefaultStandardCred();
    const admin = this.users.find(
      (u) => u.id === 'usr-admin' || deriveUsernameServer(u) === 'admin' || u.role === 'admin'
    );
    if (!admin) {
      this.users.unshift({
        id: 'usr-admin',
        name: 'Admin',
        username: 'admin',
        initials: 'AD',
        title: 'Systemadministratör',
        email: 'admin@example.invalid',
        role: 'admin',
        dashboard: 'coordinator',
        active: true,
        passwordSalt: defaultAdminCred?.salt,
        passwordHash: defaultAdminCred?.hash,
        hasCredential: Boolean(defaultAdminCred),
        mustChangePassword: false,
        createdAt: new Date().toISOString(),
      });
    } else if (!admin.passwordHash || !admin.passwordSalt) {
      admin.username = 'admin';
      admin.passwordSalt = defaultAdminCred?.salt;
      admin.passwordHash = defaultAdminCred?.hash;
      admin.hasCredential = Boolean(defaultAdminCred);
      admin.mustChangePassword = false;
    }

    const std = this.users.find(
      (u) => u.id === 'usr-lokalsamordnare' || deriveUsernameServer(u) === 'lokalsamordnare'
    );
    if (!std) {
      this.users.push({
        id: 'usr-lokalsamordnare',
        name: 'Lokalsamordnare',
        username: 'lokalsamordnare',
        initials: 'LS',
        title: 'Lokalsamordnare',
        email: 'lokalsamordnare@example.invalid',
        role: 'coordinator',
        dashboard: 'coordinator',
        active: true,
        passwordSalt: defaultStandardCred?.salt,
        passwordHash: defaultStandardCred?.hash,
        hasCredential: Boolean(defaultStandardCred),
        mustChangePassword: false,
        createdAt: new Date().toISOString(),
      });
    } else if (!std.passwordHash || !std.passwordSalt) {
      std.passwordSalt = defaultStandardCred?.salt;
      std.passwordHash = defaultStandardCred?.hash;
      std.hasCredential = Boolean(defaultStandardCred);
      std.mustChangePassword = false;
    }
  }

  authenticateUser(
    username: string,
    password: string
  ): { user: AppUser; mustChangePassword: boolean } | { error: string } {
    this.ensureRequiredAccounts();
    const clean = String(username || '').trim().toLowerCase();
    if (!clean || !password) {
      return { error: 'Fel användarnamn eller lösenord.' };
    }

    const envAdminPw = (process.env.ADMIN_PASSWORD || '').trim();
    if (clean === 'admin' && envAdminPw.length >= 8) {
      const providedDigest = crypto.createHash('sha256').update(password).digest();
      const expectedDigest = crypto.createHash('sha256').update(envAdminPw).digest();
      if (crypto.timingSafeEqual(providedDigest, expectedDigest)) {
        const admin = this.users.find(
          (u) => (deriveUsernameServer(u) === 'admin' || u.role === 'admin') && u.active !== false
        );
        if (admin) {
          return {
            user: sanitizeUserForClient(admin),
            mustChangePassword: false,
          };
        }
      }
      return { error: 'Fel användarnamn eller lösenord.' };
    }

    const matches = this.users.filter(u => u.active !== false && (deriveUsernameServer(u) === clean || (u.email || '').trim().toLowerCase() === clean));
    const found = matches.length === 1 ? matches[0] : undefined;

    if (found && found.passwordHash && found.passwordSalt) {
      if (verifyPasswordNode(password, found.passwordSalt, found.passwordHash)) {
        return {
          user: sanitizeUserForClient(found),
          mustChangePassword: Boolean(found.mustChangePassword),
        };
      }
    }

    return { error: 'Fel användarnamn eller lösenord.' };
  }

  verifyUserPassword(userId: string, password: string): boolean {
    const found = this.users.find((u) => u.id === userId);
    if (!found || !found.passwordHash || !found.passwordSalt || !password) return false;
    return verifyPasswordNode(password, found.passwordSalt, found.passwordHash);
  }

  hasUsername(username: string, excludeUserId?: string): boolean {
    const clean = String(username || '').trim().toLowerCase();
    if (!clean) return false;
    return this.users.some(
      (u) => u.id !== excludeUserId && deriveUsernameServer(u) === clean
    );
  }

  setUserPassword(
    userId: string,
    password: string,
    mustChangePassword = false
  ): { user: AppUser } | { error: string } {
    if (!password || password.length < 8) {
      return { error: 'Lösenordet måste vara minst 8 tecken.' };
    }
    const idx = this.users.findIndex((u) => u.id === userId);
    if (idx === -1) return { error: 'Användare hittades inte.' };
    const { salt, hash } = hashPasswordNode(password);
    this.users[idx] = {
      ...this.users[idx],
      username: deriveUsernameServer(this.users[idx]),
      passwordSalt: salt,
      passwordHash: hash,
      hasCredential: true,
      mustChangePassword,
    };
    return { user: sanitizeUserForClient(this.users[idx]) };
  }

  ensurePublicGrunddata(): { addedProperties: number; addedSuppliers: number } {
    const existingProps = storage.getAllProperties();
    const existingObjNos = new Set(existingProps.map((p) => String(p.objectNo || '').trim().toUpperCase()));
    const existingIds = new Set(existingProps.map((p) => p.id));
    const seedIdToRealId = new Map<string, string>();
    for (const p of existingProps) {
      seedIdToRealId.set(p.id, p.id);
    }
    let addedProperties = 0;

    for (const item of FASTIGHET_SEED_PROPERTIES) {
      const objKey = String(item.objectNo || '').trim().toUpperCase();
      if (existingIds.has(item.id) || (objKey && existingObjNos.has(objKey))) {
        const match = existingProps.find(
          (p) => p.id === item.id || (objKey && String(p.objectNo || '').trim().toUpperCase() === objKey)
        );
        if (match) seedIdToRealId.set(item.id, match.id);
        continue;
      }
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = item;
      const created = storage.createProperty(rest);
      seedIdToRealId.set(item.id, created.id);
      existingIds.add(created.id);
      if (objKey) existingObjNos.add(objKey);
      addedProperties++;
    }

    const existingOccIds = new Set(this.occupancies.map((o) => o.id));
    const existingOccKey = new Set(
      this.occupancies.map((o) => `${o.propertyId}::${String(o.name || '').trim().toLowerCase()}`)
    );
    for (const occ of FASTIGHET_SEED_OCCUPANCIES) {
      const mappedPropId = seedIdToRealId.get(occ.propertyId);
      if (!mappedPropId) continue;
      const key = `${mappedPropId}::${String(occ.name || '').trim().toLowerCase()}`;
      if (existingOccIds.has(occ.id) || existingOccKey.has(key)) continue;
      this.occupancies.push({
        ...occ,
        propertyId: mappedPropId,
        costCenters: occ.costCenters ? occ.costCenters.map((cc) => ({ ...cc })) : undefined,
      });
      existingOccIds.add(occ.id);
      existingOccKey.add(key);
    }

    const existingSupNames = new Set(this.suppliers.map((s) => s.company.toLowerCase()));
    let addedSuppliers = 0;
    for (const s of FASTIGHET_SEED_SUPPLIERS) {
      if (existingSupNames.has(s.company.toLowerCase())) continue;
      this.suppliers.push({ ...s });
      addedSuppliers++;
    }
    this.normalizeOccupanciesV139();
    return { addedProperties, addedSuppliers };
  }

  createUser(data: Partial<AppUser> & { password?: string }): AppUser {
    const name = (data.name || 'Ny användare').trim();
    const parts = name.split(/\s+/).filter(Boolean);
    const autoInitials =
      parts.length >= 2
        ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
        : name.slice(0, 2).toUpperCase();
    const username = deriveUsernameServer({ ...data, name });
    const hasPw = typeof data.password === 'string' && data.password.length >= 8;
    const creds = hasPw ? hashPasswordNode(data.password as string) : null;
    const created: AppUser = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      username,
      initials: (data.initials || autoInitials).toUpperCase().slice(0, 4),
      title: (data.title || '').trim(),
      email: (data.email || '').trim(),
      phone: (data.phone || '').trim() || undefined,
      role: data.role || 'viewer',
      dashboard: data.dashboard || '',
      startView: data.startView || '',
      perms: data.perms || undefined,
      profile: data.profile || {},
      active: data.active !== false,
      mustChangePassword: Boolean(hasPw && data.mustChangePassword !== false),
      hasCredential: Boolean(hasPw || data.hasCredential),
      ...(creds ? { passwordSalt: creds.salt, passwordHash: creds.hash } : {}),
      createdAt: new Date().toISOString(),
    };
    this.users.push(created);
    return sanitizeUserForClient(created);
  }

  updateUser(id: string, updates: Partial<AppUser>): AppUser | undefined {
    const idx = this.users.findIndex((u) => u.id === id);
    if (idx === -1) return undefined;
    const existing = this.users[idx];
    const nextUser: AppUser = {
      ...existing,
      ...updates,
      // Keep stored hashes safe unless explicitly passed
      passwordSalt: updates.passwordSalt ?? existing.passwordSalt,
      passwordHash: updates.passwordHash ?? existing.passwordHash,
    };
    if ('perms' in updates) {
      nextUser.perms =
        updates.perms && Object.keys(updates.perms).length > 0 ? updates.perms : undefined;
    }
    nextUser.username = deriveUsernameServer(nextUser);
    this.users[idx] = nextUser;
    return sanitizeUserForClient(this.users[idx]);
  }

  updateUserProfile(
    id: string,
    profileUpdates: UserProfileUpdate
  ): (UserProfile & { title?: string; phone?: string }) | undefined {
    const idx = this.users.findIndex((u) => u.id === id);
    if (idx === -1) return undefined;
    const next = applyUserProfileUpdate(this.users[idx].profile, profileUpdates);
    const nextTitle =
      profileUpdates.title !== undefined ? String(profileUpdates.title).trim().slice(0, 120) : this.users[idx].title;
    const nextPhone =
      profileUpdates.phone !== undefined ? String(profileUpdates.phone).trim().slice(0, 40) : this.users[idx].phone;
    this.users[idx] = {
      ...this.users[idx],
      title: nextTitle,
      phone: nextPhone,
      profile: next,
    };
    return { ...next, title: nextTitle, phone: nextPhone };
  }

  // --- Nyheter (News) ---
  getNews(role?: string, includeExpired = false): NewsItem[] {
    const today = new Date().toISOString().slice(0, 10);
    return [...this.news]
      .filter((n) => (includeExpired || !n.until || n.until >= today))
      .filter((n) => !n.audience?.length || !role || ['admin', 'manager'].includes(role) || n.audience.includes(role as NewsItem['audience'][number]))
      .sort((a, b) => ((b.pinned ? 1 : 0) - (a.pinned ? 1 : 0)) || b.date.localeCompare(a.date));
  }

  createNews(data: Partial<NewsItem>, author = 'Administratör'): NewsItem {
    const created: NewsItem = {
      id: `nw-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      title: (data.title || '').trim() || 'Nyhet',
      text: (data.text || '').trim(),
      pinned: Boolean(data.pinned),
      until: data.until || undefined,
      audience: Array.isArray(data.audience) ? data.audience : [],
      date: new Date().toISOString().slice(0, 10),
      author: data.author || author,
      ...(data.linkTarget ? { linkTarget: data.linkTarget } : {}),
      ...(data.linkLabel ? { linkLabel: data.linkLabel } : {}),
    };
    this.news.unshift(created);
    return created;
  }

  updateNews(id: string, updates: Partial<NewsItem>): NewsItem | undefined {
    const idx = this.news.findIndex((n) => n.id === id);
    if (idx === -1) return undefined;
    this.news[idx] = {
      ...this.news[idx],
      ...updates,
      edited: new Date().toISOString().slice(0, 10),
    };
    return this.news[idx];
  }

  deleteNews(id: string): boolean {
    const len = this.news.length;
    this.news = this.news.filter((n) => n.id !== id);
    return this.news.length < len;
  }

  // --- Notiser (Notifications) ---
  pushNotification(
    recipients: string[],
    text: string,
    ref?: { type: string; id: string },
    kind = 'info',
    by = 'Systemet',
    dedupeKey?: string
  ) {
    const date = new Date().toISOString().slice(0, 10);
    const unique = [...new Set(recipients.map((r) => r.trim()).filter(Boolean))];
    for (const to of unique) {
      this.notifications.unshift({
        id: `not-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        to,
        text,
        kind,
        by,
        date,
        read: false,
        ref,
        ...(dedupeKey ? { dedupeKey } : {}),
      });
    }
    if (this.notifications.length > 200) {
      this.notifications.length = 200;
    }
  }

  getNotifications(userName?: string): AppNotification[] {
    if (!userName) return this.notifications;
    return this.notifications.filter((n) => !n.to || n.to === userName);
  }

  getNotificationById(id: string): AppNotification | undefined {
    return this.notifications.find((n) => n.id === id);
  }

  markNotificationRead(id: string): AppNotification | undefined {
    const found = this.notifications.find((n) => n.id === id);
    if (!found) return undefined;
    found.read = true;
    return found;
  }

  markAllNotificationsRead(userName?: string): { ok: boolean } {
    this.notifications.forEach((n) => {
      if (!userName || n.to === userName || !n.to) n.read = true;
    });
    return { ok: true };
  }

  // --- Planerad ledighet & Omfördelning (endast planeringssyfte — raderas efter återkomst, ingen sjukdom/efterkontroll) ---
  private pruneAbsences(todayIso = new Date().toISOString().slice(0, 10)): void {
    this.absences = pruneReturnedAbsences(this.absences, todayIso).map((a) => ({
      ...a,
      type: sanitizePlannedAbsenceType(a.type) || 'Semester',
      history: [],
    }));
  }

  getAbsences(from?: string, to?: string): AbsenceRecord[] {
    const today = new Date().toISOString().slice(0, 10);
    this.pruneAbsences(today);
    const minFrom = from && from > today ? from : today;
    return this.absences
      .filter((a) => a.to >= minFrom && (!to || a.from <= to))
      .sort((a, b) => a.from.localeCompare(b.from));
  }

  createAbsence(data: Partial<AbsenceRecord>, actorName = 'Lokalsamordnare'): AbsenceRecord & {
    alert?: { text: string; urgent: number; canWait: number };
  } {
    const today = new Date().toISOString().slice(0, 10);
    this.pruneAbsences(today);
    const safeType = sanitizePlannedAbsenceType(data.type);
    if (!safeType) {
      throw new Error(
        'Sjukfrånvaro eller medicinska orsaker får inte registreras (GDPR Art. 9). Endast Semester, Tjänstledig eller Längre frånvaro i planeringssyfte är tillåtet.'
      );
    }
    const cleanNote = String(data.note || '').trim();
    if (cleanNote && FORBIDDEN_ABSENCE_REASON_RE.test(cleanNote)) {
      throw new Error(
        'Anteckningen får inte innehålla sjukdomsorsaker eller medicinska uppgifter (GDPR Art. 9).'
      );
    }
    const fromDate = String(data.from || today).slice(0, 10);
    const toDate = String(data.to || fromDate).slice(0, 10);
    if (toDate < today) {
      throw new Error(
        'Historisk frånvaro får inte registreras. Systemet stöder endast pågående eller kommande planerad ledighet och raderar uppgifter efter återkomst.'
      );
    }
    const created: AbsenceRecord = {
      id: `abs-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      user: (data.user || actorName).trim(),
      type: safeType,
      from: fromDate,
      to: toDate,
      note: cleanNote,
      partDay: Boolean(data.partDay),
      createdBy: actorName,
      createdAt: today,
      history: [],
    };
    this.absences.push(created);

    const aff = affectedWorkorders(this.workorders, created, today);
    let alert: { text: string; urgent: number; canWait: number } | undefined;
    if (aff.urgent.length > 0) {
      const dispatchers = this.users
        .filter((u) => u.active && (u.role === 'admin' || u.role === 'dispatcher' || u.role === 'coordinator'))
        .map((u) => u.name)
        .filter((n) => n !== created.user);
      const msg = `${created.user} (${created.type} ${created.from}–${created.to}) har ${aff.urgent.length} akuta och ${aff.canWait.length} mindre brådskande ärenden som behöver omfördelas.`;
      this.pushNotification(dispatchers, msg, { type: 'absence', id: created.id }, 'absence', actorName);
      alert = { text: msg, urgent: aff.urgent.length, canWait: aff.canWait.length };
    }
    return { ...created, alert };
  }

  updateAbsence(id: string, updates: Partial<AbsenceRecord> & { backToday?: boolean }): AbsenceRecord | undefined {
    const today = new Date().toISOString().slice(0, 10);
    this.pruneAbsences(today);
    const idx = this.absences.findIndex((a) => a.id === id);
    if (idx === -1) return undefined;
    const prev = this.absences[idx];

    // Vid återkomst raderas posten omedelbart så ingen historik sparas för efterkontroll
    if (updates.backToday) {
      this.absences.splice(idx, 1);
      return { ...prev, to: today, history: [] };
    }
    if (updates.type !== undefined) {
      const safeType = sanitizePlannedAbsenceType(updates.type);
      if (!safeType) {
        throw new Error(
          'Sjukfrånvaro eller medicinska orsaker får inte registreras (GDPR Art. 9). Endast Semester, Tjänstledig eller Längre frånvaro är tillåtet.'
        );
      }
      updates.type = safeType;
    }
    if (updates.note !== undefined && FORBIDDEN_ABSENCE_REASON_RE.test(String(updates.note))) {
      throw new Error(
        'Anteckningen får inte innehålla sjukdomsorsaker eller medicinska uppgifter (GDPR Art. 9).'
      );
    }
    const nextTo = String(updates.to ?? prev.to).slice(0, 10);
    if (nextTo < today) {
      this.absences.splice(idx, 1);
      return { ...prev, to: nextTo, history: [] };
    }
    const next: AbsenceRecord = {
      ...prev,
      ...updates,
      to: nextTo,
      history: [],
    };
    this.absences[idx] = next;
    return next;
  }

  deleteAbsence(id: string): boolean {
    const len = this.absences.length;
    this.absences = this.absences.filter((a) => a.id !== id);
    return this.absences.length < len;
  }

  reassignWorkOrdersForAbsence(
    absenceId: string,
    moves: Array<{ id: string; to: string }>,
    actorName = 'Lokalsamordnare'
  ): { moved: number; absence?: AbsenceRecord } {
    const abs = this.absences.find((a) => a.id === absenceId);
    const today = new Date().toISOString().slice(0, 10);
    let moved = 0;
    const recipients = new Set<string>();
    for (const m of moves) {
      const wo = this.getWorkOrderById(m.id);
      if (!wo || wo.status === 'Stängd' || !m.to?.trim()) continue;
      const prevOwner = wo.assignedTo || 'Ej tilldelad';
      const now = new Date().toISOString();
      const nextOwner = m.to.trim();
      wo.assignedTo = nextOwner;
      if (wo.status === 'Ny') {
        wo.status = 'Tilldelad';
        wo.logs.unshift({
          id: `log-st-${Date.now()}-${moved}`,
          at: now,
          by: actorName,
          kind: 'status',
          fromValue: 'Ny',
          toValue: 'Tilldelad',
          text: 'Status ändrad: Ny → Tilldelad',
        });
      }
      wo.logs.unshift({
        id: `log-${Date.now()}-${moved}`,
        at: now,
        by: actorName,
        kind: 'assign',
        fromValue: prevOwner,
        toValue: nextOwner,
        text: `Omfördelad vid frånvaro (${prevOwner} → ${nextOwner}).`,
      });
      wo.updatedAt = now;
      recipients.add(wo.assignedTo);
      moved++;
    }
    if (recipients.size > 0) {
      this.pushNotification(
        [...recipients],
        `${moved} ärende(n) omfördelades till dig p.g.a. kollegas frånvaro.`,
        { type: 'absence', id: absenceId },
        'absence',
        actorName
      );
    }
    if (abs && moved > 0) {
      abs.history.push({ date: today, text: `${moved} ärende(n) omfördelade av ${actorName}.` });
    }
    return { moved, absence: abs };
  }

  // --- Batch, Clone, Unlock for WorkOrders ---
  batchWorkOrders(params: {
    action: 'status' | 'assign' | 'close' | 'merge' | 'archive' | 'unarchive';
    ids: string[];
    value?: string;
    targetId?: string;
    actorName?: string;
  }): { updated: number; mergedTarget?: WorkOrder } {
    const { action, ids, value, targetId, actorName = 'Lokalsamordnare' } = params;
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    let updated = 0;

    if (action === 'merge') {
      const target = this.getWorkOrderById(targetId || ids[0]);
      if (!target || target.locked) return { updated: 0 };
      const subs: WorkOrderSubscriber[] = [...(target.subscribers || [])];
      if (target.reporterContact || target.reporterName || target.orderedBy) {
        const tContact = (target.reporterContact || target.reporterName || target.orderedBy || '').trim();
        if (tContact && !subs.some((x) => x.contact.toLowerCase() === tContact.toLowerCase())) {
          subs.push({ name: target.reporterName || target.orderedBy || '', contact: tContact });
        }
      }

      const sources = ids
        .filter((id) => id !== target.id)
        .map((id) => this.getWorkOrderById(id))
        .filter((w): w is WorkOrder => Boolean(w && !w.mergedInto && !w.locked));

      const existingLogIds = new Set((target.logs || []).map((l) => l.id));
      const existingChecklistIds = new Set((target.checklist || []).map((c) => c.id));
      const existingChecklistByText = new Map(
        (target.checklist || []).map((c) => [c.text.trim().toLowerCase(), c])
      );
      const existingOrderIds = new Set((target.orders || []).map((o) => o.id));
      const existingTimeLogIds = new Set((target.timeLogs || []).map((t) => t.id));
      const existingPartIds = new Set((target.partsUsed || []).map((p) => p.id));

      for (const s of sources) {
        // Merge description if distinct
        const sDesc = (s.description || '').trim();
        const tDesc = (target.description || '').trim();
        if (sDesc && !tDesc.includes(sDesc)) {
          const header = `--- Sammanslaget från ${s.caseNo}${s.title ? `: ${s.title}` : ''} ---`;
          target.description = tDesc ? `${tDesc}\n\n${header}\n${sDesc}` : `${header}\n${sDesc}`;
        } else if (!sDesc && s.title && s.title.trim() !== (target.title || '').trim()) {
          const noteLine = `Sammanslaget dubblettärende ${s.caseNo}: ${s.title}`;
          if (!tDesc.includes(noteLine)) {
            target.description = tDesc ? `${tDesc}\n\n${noteLine}` : noteLine;
          }
        }

        // Merge internal notes
        const sNotes = (s.internalNotes || '').trim();
        const tNotes = (target.internalNotes || '').trim();
        if (sNotes && !tNotes.includes(sNotes)) {
          target.internalNotes = tNotes ? `${tNotes}\n[${s.caseNo}] ${sNotes}` : `[${s.caseNo}] ${sNotes}`;
        }

        // Fill missing metadata fields on target from source
        if (!target.room && s.room) target.room = s.room;
        if (!target.floor && s.floor) target.floor = s.floor;
        if (!target.kstl && s.kstl) target.kstl = s.kstl;
        if (!target.occupancyId && s.occupancyId) target.occupancyId = s.occupancyId;
        if (!target.occupancyName && s.occupancyName) target.occupancyName = s.occupancyName;
        if (!target.buildingNo && s.buildingNo) target.buildingNo = s.buildingNo;
        if (!target.address && s.address) target.address = s.address;
        if (!target.installationId && s.installationId) target.installationId = s.installationId;
        if (!target.projectId && s.projectId) target.projectId = s.projectId;
        if (!target.supplierId && s.supplierId) target.supplierId = s.supplierId;
        if (!target.supplierName && s.supplierName) target.supplierName = s.supplierName;
        if (!target.orderedBy && s.orderedBy) target.orderedBy = s.orderedBy;
        if (!target.reporterName && s.reporterName) target.reporterName = s.reporterName;
        if (!target.reporterContact && s.reporterContact) target.reporterContact = s.reporterContact;
        if (!target.waitingFor && s.waitingFor) target.waitingFor = s.waitingFor;
        if (!target.dueDate && s.dueDate) target.dueDate = s.dueDate;
        if (!target.plannedDate && s.plannedDate) target.plannedDate = s.plannedDate;
        if (s.hasLinkedFile) target.hasLinkedFile = true;
        if (Number(s.costSek) > 0) target.costSek = Number(target.costSek || 0) + Number(s.costSek);
        if (Number(s.estHours) > 0) target.estHours = Number(target.estHours || 0) + Number(s.estHours);

        // Merge source logs into target with source caseNo attribution
        for (const srcLog of s.logs || []) {
          const mergedLogId = `log-mg-${s.id}-${srcLog.id}`;
          if (existingLogIds.has(srcLog.id) || existingLogIds.has(mergedLogId)) continue;
          existingLogIds.add(mergedLogId);
          const prefix = `[${s.caseNo}] `;
          const text = srcLog.text.startsWith(prefix) ? srcLog.text : `${prefix}${srcLog.text}`;
          target.logs.push({
            ...srcLog,
            id: mergedLogId,
            text,
          });
        }

        // Add summary merge entry on target
        const summaryLogId = `log-m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        existingLogIds.add(summaryLogId);
        target.logs.push({
          id: summaryLogId,
          at: now,
          by: actorName,
          kind: 'comment',
          text: `Sammanslaget med ${s.caseNo}: ${s.title}${sDesc ? ` — ${sDesc}` : ''}`,
        });

        // Deduplicated checklist, orders, timeLogs, partsUsed
        for (const c of s.checklist || []) {
          const textKey = (c.text || '').trim().toLowerCase();
          const existingByText = textKey ? existingChecklistByText.get(textKey) : undefined;
          if (existingByText) {
            if (c.done) existingByText.done = true;
            continue;
          }
          if (!existingChecklistIds.has(c.id)) {
            existingChecklistIds.add(c.id);
            const copy = { ...c };
            target.checklist.push(copy);
            if (textKey) existingChecklistByText.set(textKey, copy);
          }
        }
        for (const o of s.orders || []) {
          if (!existingOrderIds.has(o.id)) {
            existingOrderIds.add(o.id);
            target.orders.push({ ...o });
          }
        }
        if (s.timeLogs && s.timeLogs.length > 0) {
          target.timeLogs = target.timeLogs || [];
          for (const tl of s.timeLogs) {
            if (!existingTimeLogIds.has(tl.id)) {
              existingTimeLogIds.add(tl.id);
              target.timeLogs.push({ ...tl });
            }
          }
        }
        if (s.partsUsed && s.partsUsed.length > 0) {
          target.partsUsed = target.partsUsed || [];
          for (const pu of s.partsUsed) {
            if (!existingPartIds.has(pu.id)) {
              existingPartIds.add(pu.id);
              target.partsUsed.push({ ...pu });
            }
          }
        }

        target.involved = [
          ...new Set(
            [...(target.involved || []), ...(s.involved || []), s.assignedTo].filter(
              (n) => n && n !== target.assignedTo
            )
          ),
        ];
        target.priority = Math.min(target.priority, s.priority) as 1 | 2 | 3;

        // Migrate attachments (photos/files) from merged source workorder to target workorder
        this.attachments.forEach((att) => {
          if (att.scope === 'workorder' && att.parentId === s.id) {
            att.parentId = target.id;
          }
        });

        // Preserve reporters / subscribers for automatic Klart notification
        for (const sub of s.subscribers || []) {
          if (sub.contact && !subs.some((x) => x.contact.toLowerCase() === sub.contact.toLowerCase())) {
            subs.push({ ...sub });
          }
        }
        const sContact = (s.reporterContact || s.reporterName || s.orderedBy || '').trim();
        if (sContact && !subs.some((x) => x.contact.toLowerCase() === sContact.toLowerCase())) {
          subs.push({ name: s.reporterName || s.orderedBy || '', contact: sContact });
        }

        s.mergedInto = target.id;
        s.status = 'Stängd';
        s.closedAt = today;
        s.logs.unshift({
          id: `log-ms-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          at: now,
          by: actorName,
          kind: 'status',
          toValue: 'Stängd',
          text: `Sammanslaget in i ${target.caseNo} (${target.title}).`,
        });
        s.updatedAt = now;
        updated++;
      }

      // Sort merged logs chronologically (newest first)
      target.logs.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
      target.subscribers = subs;
      target.updatedAt = now;
      return { updated, mergedTarget: target };
    }

    const idSet = new Set(ids);
    for (const wo of this.workorders) {
      if (!idSet.has(wo.id)) continue;
      if (action === 'archive') {
        if (wo.archived) continue;
        wo.archived = true;
        wo.archivedAt = now;
        wo.lockedBy = null;
        wo.lockedAt = null;
        wo.logs.unshift({
          id: `log-b-${Date.now()}-${updated}`,
          at: now,
          by: actorName,
          kind: 'status',
          text: 'Arkiverad via massåtgärd',
        });
        wo.updatedAt = now;
        updated++;
        continue;
      }
      if (action === 'unarchive') {
        if (!wo.archived) continue;
        wo.archived = false;
        wo.archivedAt = undefined;
        wo.logs.unshift({
          id: `log-b-${Date.now()}-${updated}`,
          at: now,
          by: actorName,
          kind: 'status',
          text: 'Återställd från arkiv via massåtgärd',
        });
        wo.updatedAt = now;
        updated++;
        continue;
      }
      if (wo.locked) continue;
      if (action === 'status' && value) {
        const prevStatus = wo.status;
        if (prevStatus !== value) {
          wo.status = value as WorkOrder['status'];
          if (wo.status === 'Klart' || wo.status === 'Stängd') wo.closedAt = today;
          else wo.closedAt = null;
          wo.logs.unshift({
            id: `log-b-${Date.now()}-${updated}`,
            at: now,
            by: actorName,
            kind: 'status',
            fromValue: prevStatus,
            toValue: value,
            text: `Massuppdaterad status: ${prevStatus} → ${value}`,
          });
          if (wo.status === 'Klart') {
            this.notifySubscribersOnKlart(wo, actorName);
          }
          wo.updatedAt = now;
          updated++;
        }
      } else if (action === 'assign' && value) {
        const prevAssignee = wo.assignedTo || 'Ej tilldelad';
        if (wo.status === 'Ny') {
          wo.status = 'Tilldelad';
          wo.logs.unshift({
            id: `log-bst-${Date.now()}-${updated}`,
            at: now,
            by: actorName,
            kind: 'status',
            fromValue: 'Ny',
            toValue: 'Tilldelad',
            text: 'Status ändrad: Ny → Tilldelad',
          });
        }
        wo.assignedTo = value;
        wo.logs.unshift({
          id: `log-b-${Date.now()}-${updated}`,
          at: now,
          by: actorName,
          kind: 'assign',
          fromValue: prevAssignee,
          toValue: value,
          text: `Tilldelad (massåtgärd): ${prevAssignee} → ${value}`,
        });
        wo.updatedAt = now;
        updated++;
      } else if (action === 'close') {
        const prevStatus = wo.status;
        wo.status = 'Stängd';
        wo.closedAt = today;
        wo.logs.unshift({
          id: `log-b-${Date.now()}-${updated}`,
          at: now,
          by: actorName,
          kind: 'status',
          fromValue: prevStatus,
          toValue: 'Stängd',
          text: `Stängd via massåtgärd (${prevStatus} → Stängd)`,
        });
        wo.updatedAt = now;
        updated++;
      }
    }
    return { updated };
  }

  cloneWorkOrder(id: string, actorName = 'Lokalsamordnare'): WorkOrder | undefined {
    const src = this.getWorkOrderById(id);
    if (!src) return undefined;
    const seq = 101 + this.workorders.length;
    const caseNo = `ÄR-2026-${seq}`;
    const now = new Date().toISOString();
    const copy: WorkOrder = {
      ...structuredClone(src),
      id: uniqueId('wo'),
      caseNo,
      customerTrackToken: generateCustomerTrackToken(caseNo),
      status: 'Ny',
      locked: false,
      closedAt: null,
      plannedDate: '',
      remindAt: '',
      reminded: '',
      rating: undefined,
      costSek: 0,
      orders: [],
      checklist: src.checklist.map((c, idx) => ({ ...c, id: `chk-${Date.now()}-${idx}`, done: false })),
      logs: [{ id: uniqueId('log'), at: now, by: actorName, kind: 'system', text: `Klonat från ${src.caseNo}.` }],
      createdAt: now,
      updatedAt: now,
    };
    this.workorders.unshift(copy);
    return copy;
  }

  detachWorkOrdersFromProject(projectId: string): number {
    let detached = 0;
    const now = new Date().toISOString();
    for (const wo of this.workorders) {
      if (wo.projectId === projectId) {
        delete wo.projectId;
        wo.updatedAt = now;
        detached += 1;
      }
    }
    return detached;
  }

  unlockWorkOrder(id: string, reason: string, actorName = 'Administratör'): WorkOrder | undefined {
    const wo = this.getWorkOrderById(id);
    if (!wo) return undefined;
    const prevStatus = wo.status;
    const now = new Date().toISOString();
    wo.locked = false;
    if (wo.status === 'Stängd') {
      wo.status = 'Pågår';
      wo.logs.unshift({
        id: `log-ust-${Date.now()}`,
        at: now,
        by: actorName,
        kind: 'status',
        fromValue: prevStatus,
        toValue: 'Pågår',
        text: `Status ändrad: ${prevStatus} → Pågår`,
      });
    }
    wo.closedAt = null;
    wo.logs.unshift({
      id: `log-u-${Date.now() + 1}`,
      at: now,
      by: actorName,
      kind: 'system',
      text: `Upplåst av ${actorName}: ${reason}`,
    });
    wo.updatedAt = now;
    return wo;
  }

  // --- Leverantörslänk (Supplier Report Portal) ---
  getSupplierPortalByToken(token: string) {
    for (const w of this.workorders) {
      const ord = w.orders.find((o) => o.supToken === token);
      if (ord) {
        const prop = storage.getPropertyById(w.propertyId);
        return {
          token,
          caseNo: w.caseNo,
          title: w.title,
          description: w.description,
          room: w.room || '',
          floor: w.floor || '',
          propertyName: prop?.name || 'Vårdboende',
          propertyAddress: prop?.address || '',
          contactPerson: prop?.contactPerson || '',
          contactPhone: prop?.contactPhone || '',
          supplierName: ord.supplierName,
          status: w.status,
          action: ord.supplierAction || null,
          supplierNote: ord.supplierNote || '',
          supplierReportedAt: ord.supplierReportedAt || null,
        };
      }
    }
    return undefined;
  }

  submitSupplierReport(token: string, payload: { action: 'Påbörjat' | 'Klart'; note?: string }) {
    for (const w of this.workorders) {
      const ord = w.orders.find((o) => o.supToken === token);
      if (!ord) continue;
      const now = new Date().toISOString();
      ord.supplierAction = payload.action;
      ord.supplierDone = payload.action === 'Klart';
      ord.supplierNote = payload.note || '';
      ord.supplierReportedAt = now;
      if (payload.action === 'Påbörjat' && (w.status === 'Ny' || w.status === 'Tilldelad')) {
        w.status = 'Pågår';
      } else if (payload.action === 'Klart' && w.status !== 'Stängd') {
        w.status = 'Klart';
      }
      w.logs.unshift({
        id: `log-sup-${Date.now()}`,
        at: now,
        by: ord.supplierName,
        text: `Återkoppling från leverantör (${payload.action})${payload.note ? `: ${payload.note}` : ''}`,
      });
      if (w.status === 'Klart') {
        this.notifySubscribersOnKlart(w, ord.supplierName);
      }
      w.updatedAt = now;
      const notifyTargets = Array.from(
        new Set([w.assignedTo, ...(w.involved || [])].map((s) => (s || '').trim()).filter(Boolean))
      );
      if (notifyTargets.length > 0) {
        this.pushNotification(
          notifyTargets,
          `${ord.supplierName} rapporterade "${payload.action}" på ${w.caseNo}`,
          { type: 'workorder', id: w.id },
          'supplier',
          ord.supplierName
        );
      }
      return this.getSupplierPortalByToken(token);
    }
    return undefined;
  }

  // --- Publik kundlänk för beställare (?track=token) ---
  getCustomerTrackByToken(token: string): CustomerTrackPortalData | undefined {
    const cleanToken = String(token || '').trim();
    if (!cleanToken) return undefined;
    this.workorders.forEach((w) => this.ensureTrackToken(w));
    const wo = this.workorders.find((w) => w.customerTrackToken === cleanToken);
    if (!wo) return undefined;
    const prop = storage.getPropertyById(wo.propertyId);
    return buildCustomerTrackView(wo, prop);
  }

  submitCustomerTrackReply(
    token: string,
    payload: { authorName?: string; message: string }
  ): CustomerTrackPortalData | undefined {
    const cleanToken = String(token || '').trim();
    const message = String(payload?.message || '').trim();
    if (!cleanToken || !message) return undefined;
    this.workorders.forEach((w) => this.ensureTrackToken(w));
    const wo = this.workorders.find((w) => w.customerTrackToken === cleanToken);
    if (!wo) return undefined;

    const now = new Date().toISOString();
    const author = String(payload?.authorName || '').trim() || wo.reporterName || wo.orderedBy || 'Beställare';
    const wasCompleted = wo.status === 'Klart' || wo.status === 'Stängd';
    const wasWaiting = wo.status === 'Väntar';

    wo.logs.unshift({
      id: `log-creply-${Date.now()}`,
      at: now,
      by: author,
      kind: 'customer_reply',
      visibility: 'customer',
      text: message,
    });

    if (wasCompleted) {
      const prevStatus = wo.status;
      wo.status = 'Pågår';
      wo.closedAt = null;
      if (Array.isArray(wo.subscribers)) {
        wo.subscribers = wo.subscribers.map((s) => ({ ...s, notifiedAt: undefined }));
      }
      wo.logs.unshift({
        id: `log-reopen-${Date.now() + 1}`,
        at: now,
        by: author,
        kind: 'status',
        visibility: 'customer',
        fromValue: prevStatus,
        toValue: 'Pågår',
        text: `Ärendet återöppnades av beställare (${prevStatus} → Pågår).`,
      });
    } else if (wasWaiting) {
      wo.status = 'Pågår';
      wo.logs.unshift({
        id: `log-wake-${Date.now() + 1}`,
        at: now,
        by: author,
        kind: 'status',
        fromValue: 'Väntar',
        toValue: 'Pågår',
        text: 'Status ändrad: Väntar → Pågår (beställaren har svarat).',
      });
    }

    wo.updatedAt = now;

    const notifyTargets = Array.from(
      new Set([wo.assignedTo, ...(wo.involved || [])].map((s) => (s || '').trim()).filter(Boolean))
    );
    if (notifyTargets.length > 0) {
      const notifMsg = wasCompleted
        ? `Beställaren återöppnade ${wo.caseNo} (${wo.title}): "${message.slice(0, 90)}"`
        : `Nytt svar från beställare på ${wo.caseNo} (${wo.title}): "${message.slice(0, 90)}"`;
      this.pushNotification(
        notifyTargets,
        notifMsg,
        { type: 'workorder', id: wo.id },
        'workorder',
        author
      );
    }

    const prop = storage.getPropertyById(wo.propertyId);
    return buildCustomerTrackView(wo, prop);
  }

  // --- Nyckelkvittens-länk ---
  issueKeyReceipt(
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
  ) {
    const key = this.keys.find((k) => k.id === keyId);
    if (!key) return undefined;
    const token = key.receipt?.token || randomToken();
    const now = new Date().toISOString();
    const hasPhoto = Boolean(photoReceipt?.url || photoReceipt?.blobId);
    key.receipt = {
      token,
      method,
      signedAt: method === 'screen' || hasPhoto ? now : key.receipt?.signedAt || null,
      signedName:
        method === 'screen' || hasPhoto
          ? signedName || key.holderName
          : key.receipt?.signedName || '',
      signatureDataUrl:
        method === 'screen'
          ? signatureDataUrl || key.receipt?.signatureDataUrl
          : key.receipt?.signatureDataUrl,
      photoReceiptType: photoReceipt?.type || key.receipt?.photoReceiptType,
      photoReceiptUrl: photoReceipt?.url ?? key.receipt?.photoReceiptUrl,
      photoReceiptBlobId: photoReceipt?.blobId ?? key.receipt?.photoReceiptBlobId,
      photoReceiptName: photoReceipt?.name ?? key.receipt?.photoReceiptName,
    };
    key.updatedAt = now;
    if (method === 'screen' || hasPhoto) {
      this.appendPropertyLog(key.propertyId, key.receipt.signedName || key.holderName, `Nyckelkvittens registrerad för ${key.keyNumber}`);
    }
    return key;
  }

  getReceiptByToken(token: string) {
    const key = this.keys.find((k) => k.receipt?.token === token);
    if (!key) return undefined;
    const prop = storage.getPropertyById(key.propertyId);
    return {
      keyId: key.id,
      token,
      kind: key.kind,
      keyNumber: key.keyNumber,
      accessGroup: key.accessGroup || '',
      holderName: key.holderName,
      propertyName: prop?.name || 'Lokal',
      propertyAddress: prop?.address || '',
      issuedDate: key.issuedDate,
      issuedAt: key.issuedAt || key.issuedDate,
      returnDueAt: key.returnDueAt || '',
      method: key.receipt?.method || 'link',
      signedAt: key.receipt?.signedAt || null,
      signedName: key.receipt?.signedName || '',
      signatureDataUrl: key.receipt?.signatureDataUrl || '',
      photoReceiptType: key.receipt?.photoReceiptType,
      photoReceiptUrl: key.receipt?.photoReceiptUrl || '',
      photoReceiptBlobId: key.receipt?.photoReceiptBlobId || '',
      photoReceiptName: key.receipt?.photoReceiptName || '',
    };
  }

  signReceiptByToken(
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
    const key = this.keys.find((k) => k.receipt?.token === token);
    if (!key) return undefined;
    if (key.receipt?.signedAt) {
      throw new Error('ALREADY_SIGNED');
    }
    const now = new Date().toISOString();
    key.receipt = {
      token,
      method: key.receipt?.method === 'screen' ? 'screen' : 'link',
      signedAt: now,
      signedName: signedName.trim() || key.holderName,
      signatureDataUrl: signatureDataUrl || key.receipt?.signatureDataUrl,
      photoReceiptType: photoReceipt?.type || key.receipt?.photoReceiptType,
      photoReceiptUrl: photoReceipt?.url ?? key.receipt?.photoReceiptUrl,
      photoReceiptBlobId: photoReceipt?.blobId ?? key.receipt?.photoReceiptBlobId,
      photoReceiptName: photoReceipt?.name ?? key.receipt?.photoReceiptName,
    };
    key.updatedAt = now;
    key.updatedBy = key.receipt.signedName || key.holderName;
    this.appendPropertyLog(key.propertyId, key.receipt.signedName || key.holderName, `Nyckelkvittens signerad digitalt för ${key.keyNumber}`);
    return this.getReceiptByToken(token);
  }

  // --- Mappar & Versionshanterade Bilagor (WorkspaceAttachments) ---
  getAttachments(scope?: WorkspaceAttachmentScope, parentId?: string): WorkspaceAttachment[] {
    return this.attachments.filter((a) => {
      if (scope==='project' && a.scope==='property' && a.projectId) return !parentId || a.projectId===parentId;
      if (scope && a.scope !== scope) return false;
      if (parentId && a.parentId !== parentId) return false;
      return true;
    });
  }

  getAttachmentById(id: string): WorkspaceAttachment | undefined {
    return this.attachments.find((a) => a.id === id);
  }

  createAttachment(
    data: Partial<WorkspaceAttachment>,
    actorName = 'Lokalsamordnare'
  ): WorkspaceAttachment {
    const now = new Date().toISOString();
    const isFolder = Boolean(data.isFolder);
    const folderPath = normalizeFolderPath(data.folderPath);
    const title = String(data.title || data.fileName || (isFolder ? 'Ny mapp' : 'Dokument')).trim();
    const fileName = String(data.fileName || title).trim();
    const version = isFolder ? '1.0' : String(data.version || '1.0');
    const fileSizeBytes = isFolder ? 0 : Number(data.fileSizeBytes) || 0;
    const mimeType = isFolder ? 'inode/directory' : String(data.mimeType || 'application/octet-stream');
    const uploadedBy = String(data.uploadedBy || actorName || 'Lokalsamordnare');

    const storageType = isFolder
      ? undefined
      : data.type || (data.url && !data.blobId && !data.dataUrl ? 'link' : 'embedded');

    const created: WorkspaceAttachment = {
      id: data.id || `att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      scope: data.scope || 'workorder',
      parentId: String(data.parentId || ''),
      projectId: data.projectId,
      technicalArea: data.technicalArea,
      folderPath,
      isFolder,
      title,
      fileName,
      mimeType,
      fileSizeBytes,
      version,
      type: storageType,
      linkMode: data.linkMode,
      registryFileId: data.registryFileId,
      categoryFolder: data.categoryFolder,
      relativePath: data.relativePath,
      url: isFolder ? undefined : data.url,
      blobId: isFolder ? undefined : data.blobId,
      versions: isFolder
        ? []
        : data.versions && data.versions.length > 0
        ? data.versions
        : [
            {
              version,
              fileName,
              mimeType,
              fileSizeBytes,
              uploadedAt: now,
              uploadedBy,
              type: storageType,
              url: data.url,
              blobId: data.blobId,
              dataUrl: data.dataUrl,
              notes: data.notes,
            },
          ],
      dataUrl: isFolder ? undefined : data.dataUrl,
      templateType: data.templateType,
      uploadedBy,
      uploadedAt: now,
      notes: data.notes,
    };
    this.attachments.unshift(created);
    return created;
  }

  updateAttachment(
    id: string,
    updates: Partial<WorkspaceAttachment>
  ): WorkspaceAttachment | undefined {
    const idx = this.attachments.findIndex((a) => a.id === id);
    if (idx === -1) return undefined;
    const prev = this.attachments[idx];
    const next: WorkspaceAttachment = {
      ...prev,
      ...updates,
      folderPath: updates.folderPath !== undefined ? normalizeFolderPath(updates.folderPath) : prev.folderPath,
    };
    this.attachments[idx] = next;
    return next;
  }

  addAttachmentVersion(
    id: string,
    payload: {
      fileName?: string;
      mimeType?: string;
      fileSizeBytes?: number;
      dataUrl?: string;
      notes?: string;
    },
    actorName = 'Lokalsamordnare'
  ): WorkspaceAttachment | undefined {
    const idx = this.attachments.findIndex((a) => a.id === id);
    if (idx === -1) return undefined;
    const prev = this.attachments[idx];
    if (prev.isFolder) return prev;
    const now = new Date().toISOString();
    const existingVersions =
      prev.versions && prev.versions.length > 0
        ? [...prev.versions]
        : [
            {
              version: prev.version || '1.0',
              fileName: prev.fileName,
              mimeType: prev.mimeType,
              fileSizeBytes: prev.fileSizeBytes,
              uploadedAt: prev.uploadedAt,
              uploadedBy: prev.uploadedBy,
              dataUrl: prev.dataUrl,
              notes: prev.notes,
            },
          ];
    const nextVer = nextAttachmentVersion(prev.version);
    const nextFileName = String(payload.fileName || prev.fileName).trim();
    const nextMime = String(payload.mimeType || prev.mimeType || 'application/octet-stream');
    const nextSize = payload.fileSizeBytes !== undefined ? Number(payload.fileSizeBytes) || 0 : prev.fileSizeBytes;
    const nextUrl = payload.dataUrl !== undefined ? payload.dataUrl : prev.dataUrl;

    const updated: WorkspaceAttachment = {
      ...prev,
      fileName: nextFileName,
      title: prev.title || nextFileName,
      mimeType: nextMime,
      fileSizeBytes: nextSize,
      version: nextVer,
      dataUrl: nextUrl,
      uploadedAt: now,
      uploadedBy: actorName || prev.uploadedBy,
      notes: payload.notes !== undefined ? payload.notes : prev.notes,
      versions: [
        {
          version: nextVer,
          fileName: nextFileName,
          mimeType: nextMime,
          fileSizeBytes: nextSize,
          uploadedAt: now,
          uploadedBy: actorName || prev.uploadedBy,
          dataUrl: nextUrl,
          notes: payload.notes,
        },
        ...existingVersions,
      ],
    };
    this.attachments[idx] = updated;
    return updated;
  }

  deleteAttachment(id: string): boolean {
    const target = this.attachments.find((a) => a.id === id);
    if (!target) return false;
    if (target.isFolder) {
      const folderFullPath =
        target.folderPath === '/'
          ? `/${target.title}`
          : `${target.folderPath}/${target.title}`;
      this.attachments = this.attachments.filter((a) => {
        if (a.id === id) return false;
        if (a.scope === target.scope && a.parentId === target.parentId) {
          if (a.folderPath === folderFullPath || a.folderPath.startsWith(`${folderFullPath}/`)) {
            return false;
          }
        }
        return true;
      });
      return true;
    }
    this.attachments = this.attachments.filter((a) => a.id !== id);
    return true;
  }

  // --- Lokalhistorik (PropertyLogs) ---
  getPropertyLogs(propertyId?: string): PropertyLogEntry[] {
    if (propertyId) return this.propertyLogs.filter((l) => l.propertyId === propertyId);
    return this.propertyLogs;
  }

  appendPropertyLog(propertyId: string, by: string, text: string): PropertyLogEntry {
    const now = new Date();
    const entry: PropertyLogEntry = {
      id: `plog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      propertyId,
      date: now.toISOString().slice(0, 10),
      time: now.toTimeString().slice(0, 5),
      by: by || 'Lokalsamordnare',
      text,
    };
    this.propertyLogs.unshift(entry);
    return entry;
  }

  // --- Ekonomi → Utfall Excel (Outcome) ---
  getOutcome(year?: number): { years: number[]; year: number; data: OutcomeData | null } {
    const years = Object.keys(this.outcomeByYear)
      .map(Number)
      .sort((a, b) => b - a);
    const targetYear = year && this.outcomeByYear[year] ? year : years[0] || 2026;
    return {
      years,
      year: targetYear,
      data: this.outcomeByYear[targetYear] || null,
    };
  }

  importOutcome(data: OutcomeData, actorName = 'Lokalsamordnare'): OutcomeData {
    const yearNum = Number(data?.year);
    if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
      throw new Error('Ogiltigt år (måste vara ett heltal mellan 2000 och 2100).');
    }
    if (!Array.isArray(data?.periods)) {
      throw new Error('Ogiltig utfallsdata: periods måste vara en lista.');
    }
    const saved: OutcomeData = {
      ...data,
      year: yearNum,
      source: data.source || 'excel',
      importedAt: new Date().toISOString().slice(0, 10),
      importedBy: actorName,
    };
    this.outcomeByYear[yearNum] = saved;
    return saved;
  }

  private ensureManualOutcomeYear(year: number, actorName: string): OutcomeData {
    const existing = this.outcomeByYear[year];
    if (existing) return existing;
    const created: OutcomeData = {
      year,
      source: 'manual',
      period: 'Jan-jan',
      month: 1,
      importedAt: new Date().toISOString().slice(0, 10),
      importedBy: actorName,
      fileName: `Manuellt utfall ${year}`,
      detail: { drift: `Drift jan-jan`, invest: `Investering jan-jan` },
      budget: {},
      periods: [],
      previous: [],
      names: { konto: {}, vht: {}, obj: {} },
      rows: [],
    };
    this.outcomeByYear[year] = created;
    return created;
  }

  addManualOutcomeRow(
    year: number,
    payload: {
      date: string;
      kind: 'drift' | 'invest';
      sek: number;
      supplier?: string;
      text?: string;
      konto?: string;
      obj?: string;
    },
    actorName = 'Ekonom'
  ): OutcomeData {
    const targetYear = Number(year) || new Date().getFullYear();
    const o = this.ensureManualOutcomeYear(targetYear, actorName);
    const row: OutcomeRow = {
      id: `or-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      kind: payload.kind === 'invest' ? 'invest' : 'drift',
      konto: String(payload.konto || '').trim(),
      kstl: DEFAULT_KSTL,
      vht: '',
      obj: String(payload.obj || '').trim(),
      proj: '',
      verNr: '',
      date: String(payload.date || `${targetYear}-01-15`).slice(0, 10),
      sek: Math.round((Number(payload.sek) || 0) * 100) / 100,
      supplier: String(payload.supplier || '').trim(),
      text: String(payload.text || '').trim(),
      radtext: '',
    };
    o.rows.push(row);
    o.importedAt = new Date().toISOString().slice(0, 10);
    o.importedBy = actorName;
    if (!o.source) o.source = 'manual';
    return rebuildManualOutcome(o);
  }

  importManualOutcomeRows(
    year: number,
    rows: Array<{
      kind: 'drift' | 'invest';
      date: string;
      sek: number;
      supplier?: string;
      text?: string;
      konto?: string;
      obj?: string;
    }>,
    actorName = 'Ekonom'
  ): { data: OutcomeData; added: number } {
    const targetYear = Number(year) || new Date().getFullYear();
    const o = this.ensureManualOutcomeYear(targetYear, actorName);
    let added = 0;
    for (const r of rows) {
      const sek = Number(r.sek);
      if (!r.date || !Number.isFinite(sek)) continue;
      o.rows.push({
        id: `or-${Date.now()}-${added}-${Math.random().toString(36).slice(2, 5)}`,
        kind: r.kind === 'invest' ? 'invest' : 'drift',
        konto: String(r.konto || '').trim(),
        kstl: DEFAULT_KSTL,
        vht: '',
        obj: String(r.obj || '').trim(),
        proj: '',
        verNr: '',
        date: String(r.date).slice(0, 10),
        sek: Math.round(sek * 100) / 100,
        supplier: String(r.supplier || '').trim(),
        text: String(r.text || '').trim(),
        radtext: '',
      });
      added++;
    }
    o.importedAt = new Date().toISOString().slice(0, 10);
    o.importedBy = actorName;
    rebuildManualOutcome(o);
    return { data: o, added };
  }

  updateManualOutcomeBudget(
    year: number,
    budgetUpdates: { driftSek?: number; driftTotalSek?: number; investSek?: number; capitalSek?: number },
    actorName = 'Ekonom'
  ): OutcomeData {
    const targetYear = Number(year) || new Date().getFullYear();
    const o = this.ensureManualOutcomeYear(targetYear, actorName);
    o.budget = {
      ...o.budget,
      ...(budgetUpdates.driftSek !== undefined ? { driftSek: Number(budgetUpdates.driftSek) || 0 } : {}),
      ...(budgetUpdates.driftTotalSek !== undefined ? { driftTotalSek: Number(budgetUpdates.driftTotalSek) || 0 } : {}),
      ...(budgetUpdates.investSek !== undefined ? { investSek: Number(budgetUpdates.investSek) || 0 } : {}),
      ...(budgetUpdates.capitalSek !== undefined ? { capitalSek: Number(budgetUpdates.capitalSek) || 0 } : {}),
    };
    o.importedAt = new Date().toISOString().slice(0, 10);
    return o;
  }

  deleteManualOutcomeRow(year: number, rowId: string): OutcomeData | undefined {
    const o = this.outcomeByYear[year];
    if (!o) return undefined;
    const before = o.rows.length;
    o.rows = o.rows.filter((r, idx) => (r.id || String(idx)) !== rowId);
    if (o.rows.length === before) return o;
    return rebuildManualOutcome(o);
  }

  deleteOutcome(year: number): boolean {
    if (!this.outcomeByYear[year]) return false;
    delete this.outcomeByYear[year];
    return true;
  }

  // --- Todos (Att göra-lista) ---
  getTodos(): TodoItem[] {
    return this.todos;
  }

  createTodo(
    data: Partial<TodoItem> & {
      text: string;
      category?: TodoItem['category'];
      createdBy?: string;
      ownerUserId?: string;
    }
  ): TodoItem {
    const nowIso = new Date().toISOString();
    const cleanText = (data.title || data.text || '').trim();
    const actor = data.updatedBy || data.createdBy || 'Administratör';
    const created: TodoItem = {
      id: `todo-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: cleanText,
      title: cleanText,
      done: Boolean(data.done),
      ...(data.done ? { doneAt: data.doneAt || nowIso } : {}),
      category: data.category || 'allmänt',
      ...(data.notes !== undefined ? { notes: data.notes } : {}),
      ...(data.dueDate !== undefined ? { dueDate: data.dueDate } : {}),
      ...(data.dueTime !== undefined ? { dueTime: data.dueTime } : {}),
      ...(data.objectNo !== undefined ? { objectNo: data.objectNo } : {}),
      ...(data.important !== undefined ? { important: Boolean(data.important) } : {}),
      ...(data.myDayDate !== undefined ? { myDayDate: data.myDayDate } : {}),
      ...(data.repeat !== undefined ? { repeat: data.repeat } : {}),
      ...(Array.isArray(data.subtasks) ? { subtasks: data.subtasks } : {}),
      ...(Array.isArray(data.images) ? { images: data.images } : {}),
      ...(data.reminderAt !== undefined ? { reminderAt: data.reminderAt } : {}),
      ...(data.reminderDismissedAt !== undefined
        ? { reminderDismissedAt: data.reminderDismissedAt }
        : {}),
      ...(data.reminderSourceKey ? { reminderSourceKey: data.reminderSourceKey } : {}),
      createdAt: nowIso,
      createdBy: actor,
      updatedAt: data.updatedAt || nowIso,
      updatedBy: actor,
      ...(data.ownerUserId ? { ownerUserId: data.ownerUserId } : {}),
    };
    this.todos.unshift(created);
    return created;
  }

  updateTodo(id: string, updates: Partial<TodoItem>): TodoItem | undefined {
    const idx = this.todos.findIndex((t) => t.id === id);
    if (idx === -1) return undefined;
    const nowIso = new Date().toISOString();
    const existing = this.todos[idx];
    const nextText =
      updates.title !== undefined
        ? updates.title.trim()
        : updates.text !== undefined
        ? updates.text.trim()
        : existing.text;
    const nextDone = updates.done !== undefined ? updates.done : existing.done;
    const nextDoneAt =
      updates.done !== undefined
        ? nextDone
          ? updates.doneAt || nowIso
          : null
        : updates.doneAt !== undefined
        ? updates.doneAt
        : existing.doneAt;
    this.todos[idx] = {
      ...existing,
      ...updates,
      text: nextText,
      title: nextText,
      done: nextDone,
      doneAt: nextDoneAt,
      updatedAt: updates.updatedAt || nowIso,
    };
    return this.todos[idx];
  }

  deleteTodo(id: string): boolean {
    const idx = this.todos.findIndex((t) => t.id === id);
    if (idx === -1) return false;
    this.todos.splice(idx, 1);
    return true;
  }

  // --- Module Config (Modulbaserad av/på & etiketter) ---
  getModuleConfig(): ModuleConfig {
    return this.moduleConfig;
  }

  updateModuleConfig(updates: Partial<ModuleConfig>): ModuleConfig {
    const sanitizeList = (arr: unknown): string[] | undefined => {
      if (!Array.isArray(arr)) return undefined;
      const seen = new Set<string>();
      const out: string[] = [];
      for (const item of arr) {
        const s = String(item ?? '').trim().slice(0, 120);
        if (!s) continue;
        const k = s.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push(s);
      }
      return out.slice(0, 200);
    };
    const nextCustomLists =
      updates.customLists !== undefined
        ? {
            ...(this.moduleConfig.customLists || {}),
            ...(updates.customLists.facilityTypes !== undefined
              ? { facilityTypes: sanitizeList(updates.customLists.facilityTypes) }
              : {}),
            ...(updates.customLists.units !== undefined
              ? { units: sanitizeList(updates.customLists.units) }
              : {}),
            ...(updates.customLists.kitchenTypes !== undefined
              ? { kitchenTypes: sanitizeList(updates.customLists.kitchenTypes) }
              : {}),
            ...(updates.customLists.allocationPrinciples !== undefined
              ? { allocationPrinciples: sanitizeList(updates.customLists.allocationPrinciples) }
              : {}),
          }
        : this.moduleConfig.customLists;

    this.moduleConfig = {
      ...this.moduleConfig,
      modules: updates.modules !== undefined ? updates.modules : this.moduleConfig.modules,
      labels: updates.labels !== undefined ? updates.labels : this.moduleConfig.labels,
      ...(updates.orgName !== undefined ? { orgName: String(updates.orgName) } : {}),
      ...(updates.orgShortName !== undefined ? { orgShortName: String(updates.orgShortName) } : {}),
      ...(updates.orgCity !== undefined ? { orgCity: String(updates.orgCity) } : {}),
      ...(updates.orgWebsite !== undefined ? { orgWebsite: String(updates.orgWebsite) } : {}),
      ...(updates.orgDefaultKstl !== undefined ? { orgDefaultKstl: String(updates.orgDefaultKstl) } : {}),
      ...(nextCustomLists !== undefined ? { customLists: nextCustomLists } : {}),
      ...(updates.guides !== undefined ? { guides: updates.guides } : {}),
      ...(updates.presentation !== undefined ? { presentation: sanitizePresentationConfig(updates.presentation) } : {}),
      ...(updates.aiState !== undefined ? { aiState: sanitizeAiState(updates.aiState) } : {}),
      ...(updates.setup !== undefined ? { setup: updates.setup } : {}),
      ...(updates.bugReports !== undefined ? { bugReports: updates.bugReports } : {}),
      ...(updates.bugReportSettings !== undefined ? { bugReportSettings: updates.bugReportSettings } : {}),
      ...(updates.maintenance !== undefined ? { maintenance: sanitizeMaintenanceConfig(updates.maintenance) } : {}),
      updatedAt: new Date().toISOString(),
    };
    if (this.users.some((u) => u.id === 'usr-fastigheter-public')) {
      this.getOrEnsureFastigheterUser();
    }
    return this.moduleConfig;
  }

  /** Första gången: förvaltning, stad, aktiva/synliga moduler, lösenordsval. */
  applyFirstRunSetup(input: FirstRunSetupInput): ModuleConfig {
    this.moduleConfig = applyFirstRunSetup(this.moduleConfig, input);
    this.ensureRequiredAccounts();
    return this.moduleConfig;
  }

  coordinatorPasswordlessEnabled(): boolean {
    return coordinatorPasswordlessEnabled(this.moduleConfig);
  }

  /** Lokalsamordnare-kontot för lösenordsfri inloggning (om admin aktiverat). */
  getCoordinatorUser(): AppUser | null {
    if (!this.coordinatorPasswordlessEnabled()) return null;
    this.ensureRequiredAccounts();
    const user = this.users.find(
      (u) => u.id === 'usr-lokalsamordnare' || deriveUsernameServer(u) === 'lokalsamordnare'
    );
    if (!user || user.active === false) return null;
    return sanitizeUserForClient(user);
  }

  // --- Backup & Restore ---
  exportBackup(stripAuthSecrets = false): BackupBundle {
    const core = storage.exportSnapshot();
    const exportedUsers = stripAuthSecrets
      ? this.users.map(sanitizeUserForClient)
      : this.users;
    const data = {
      ...core,
      workorders: this.workorders,
      installations: this.installations,
      passageInventory: this.passageInventory,
      equipment: this.equipment,
      boundaries: this.boundaries,
      keys: this.keys,
      occupancies: this.occupancies,
      suppliers: this.suppliers,
      propertyOwners: this.propertyOwners,
      propertyManagers: this.propertyManagers,
      checklistTemplates: this.checklistTemplates,
      purchases: this.purchases,
      budgets: this.budgets,
      plannedActions: this.plannedActions,
      propDocs: this.propDocs,
      attachments: this.attachments,
      users: exportedUsers,
      todos: this.todos,
      news: this.news,
      absences: pruneReturnedAbsences(this.absences).map((a) => ({ ...a, history: [] })),
      notifications: this.notifications,
      propertyLogs: this.propertyLogs,
      outcome: this.outcomeByYear,
      moduleConfig: this.moduleConfig,
      registers: this.registers,
      depreciationMethod: this.depreciationMethod,
      importFiles: this.importFiles,
    };
    return {
      version: 3,
      exportedAt: new Date().toISOString(),
      app: 'Lokalsamordning Vård & Omsorg',
      counts: {
        properties: core.properties.length,
        projects: core.projects.length,
        workorders: this.workorders.length,
        installations: this.installations.length,
        passageInventory: this.passageInventory.length,
        equipment: this.equipment.length,
        boundaries: this.boundaries.length,
        suppliers: this.suppliers.length,
        propertyOwners: this.propertyOwners.length,
        propertyManagers: this.propertyManagers.length,
        purchases: this.purchases.length,
        plannedActions: this.plannedActions.length,
        keys: this.keys.length,
        propDocs: this.propDocs.length,
        attachments: this.attachments.length,
        users: exportedUsers.length,
        todos: this.todos.length,
        news: this.news.length,
        absences: pruneReturnedAbsences(this.absences).length,
        maintenances: this.registers.maintenances.length,
        contracts: this.registers.contracts.length,
        depreciationClasses: this.registers.depreciationClasses.length,
        spareParts: this.registers.spareParts.length,
        components: this.registers.components.length,
      },
      data,
    };
  }

  restoreBackup(
    bundle: BackupBundle,
    selectedModules: string[],
    keepAuth = false
  ): { restoredModules: string[]; counts: Record<string, number> } {
    const data = bundle?.data || {};
    const mods = new Set(selectedModules.length ? selectedModules : ['all']);
    const all = mods.has('all');

    storage.restoreSnapshot(data, mods);

    if ((all || mods.has('workorders')) && Array.isArray(data.workorders)) {
      this.workorders = data.workorders;
    }
    if ((all || mods.has('properties')) && Array.isArray(data.boundaries)) {
      this.boundaries = data.boundaries;
    }
    if ((all || mods.has('properties') || mods.has('occupancies')) && Array.isArray(data.occupancies)) {
      this.occupancies = data.occupancies;
    }
    if ((all || mods.has('properties')) && Array.isArray(data.propDocs)) {
      this.propDocs = data.propDocs;
    }
    if ((all || mods.has('properties')) && Array.isArray(data.propertyLogs)) {
      this.propertyLogs = data.propertyLogs;
    }
    if ((all || mods.has('properties')) && Array.isArray(data.propertyOwners)) {
      this.propertyOwners = data.propertyOwners;
    }
    if ((all || mods.has('properties')) && Array.isArray(data.propertyManagers)) {
      this.propertyManagers = data.propertyManagers;
    }
    if ((all || mods.has('projects')) && Array.isArray(data.checklistTemplates)) {
      this.checklistTemplates = data.checklistTemplates;
    }
    if ((all || mods.has('passage')) && Array.isArray(data.installations)) {
      this.installations = data.installations;
    }
    if ((all || mods.has('passage') || mods.has('passageInventory')) && Array.isArray(data.passageInventory)) {
      this.passageInventory = data.passageInventory;
    }
    if ((all || mods.has('properties') || mods.has('passage')) && Array.isArray(data.equipment)) {
      this.equipment = data.equipment;
    }
    if ((all || mods.has('properties') || mods.has('passage')) && Array.isArray(data.keys)) {
      this.keys = data.keys;
    }
    if ((all || mods.has('economy')) && Array.isArray(data.suppliers)) {
      this.suppliers = data.suppliers;
    }
    if ((all || mods.has('economy') || mods.has('purchases')) && Array.isArray(data.purchases)) {
      this.purchases = data.purchases;
    }
    if ((all || mods.has('economy')) && Array.isArray(data.budgets)) {
      this.budgets = data.budgets;
    }
    if ((all || mods.has('economy')) && data.outcome) {
      this.outcomeByYear = data.outcome;
    }
    if ((all || mods.has('annual')) && Array.isArray(data.plannedActions)) {
      this.plannedActions = data.plannedActions;
    }
    if (all && Array.isArray(data.news)) {
      this.news = data.news;
    }
    if (all && Array.isArray(data.absences)) {
      this.absences = data.absences;
      this.pruneAbsences();
    }
    if (all && Array.isArray(data.notifications)) {
      this.notifications = data.notifications;
    }
    if (all && Array.isArray(data.users) && !keepAuth) {
      this.users = data.users;
    }
    if (all && Array.isArray(data.todos)) {
      this.todos = data.todos;
    }
    if ((all || mods.has('moduleConfig')) && data.moduleConfig) {
      this.moduleConfig = {
        ...this.moduleConfig,
        ...data.moduleConfig,
        // An empty saved map means defaults, not the previous session's flags.
        modules: { ...(data.moduleConfig.modules || {}) },
        labels: {
          ...(this.moduleConfig?.labels || {}),
          ...(data.moduleConfig.labels || {}),
        },
      };
    }
    if (Array.isArray(data.attachments)) {
      if (all) {
        this.attachments = data.attachments;
      } else {
        const scopesToReplace = new Set<WorkspaceAttachmentScope>();
        if (mods.has('workorders')) scopesToReplace.add('workorder');
        if (mods.has('projects')) scopesToReplace.add('project');
        if (mods.has('properties')) scopesToReplace.add('property');
        if (scopesToReplace.size > 0) {
          this.attachments = [
            ...this.attachments.filter((a) => !scopesToReplace.has(a.scope)),
            ...data.attachments.filter((a) => scopesToReplace.has(a.scope)),
          ];
        }
      }
    }

    if ((all || mods.has('registers') || mods.has('passage') || mods.has('properties') || mods.has('economy')) && data.registers) {
      this.registers = normalizeRegisters(data.registers);
    }
    if ((all || mods.has('economy')) && data.depreciationMethod) {
      this.depreciationMethod = data.depreciationMethod;
    }
    if (all && Array.isArray(data.importFiles)) {
      this.importFiles = data.importFiles;
    }
    if (all) {
      this.ensureRequiredAccounts();
    }
    this.normalizeOccupanciesV139();
    this.migrateInventoryRegister();
    this.migrateLokalModelData();
    this.checkExpiryNotifications();
    const snap = this.exportBackup(true);
    return {
      restoredModules: [...mods],
      counts: snap.counts,
    };
  }

  // --- Fastigheten är kärnan: flytta eller ta bort allt som hör till en fastighet ---
  private collectPropertyLinks(): PropertyLinked {
    const snap = storage.exportSnapshot();
    return {
      occupancies: this.occupancies,
      installations: this.installations,
      boundaries: this.boundaries,
      keys: this.keys,
      workorders: this.workorders,
      purchases: this.purchases,
      plannedActions: this.plannedActions,
      propDocs: this.propDocs,
      propertyLogs: this.propertyLogs,
      maintenances: this.registers.maintenances,
      components: this.registers.components,
      contracts: this.registers.contracts,
      projects: snap.projects,
      tasks: snap.tasks,
      documents: snap.documents,
      meetings: snap.meetings,
      attachments: this.attachments,
    };
  }

  getPropertyLinkCounts(propertyId: string): PropertyLinkCounts {
    return countPropertyLinks(this.collectPropertyLinks(), propertyId);
  }

  /** Tar bort en fastighet. Allt kopplat flyttas till targetId eller tas bort med fastigheten. */
  removeProperty(
    propertyId: string,
    mode: PropertyRemovalMode,
    targetId: string | undefined,
    actorName = 'Lokalsamordnare'
  ): { counts: PropertyLinkCounts; moved: number; deleted: number } {
    const prop = storage.getPropertyById(propertyId);
    if (!prop) throw new Error('Fastigheten hittades inte.');
    if (mode === 'move' && !storage.getPropertyById(targetId || '')) {
      throw new Error('Fastigheten att flytta till hittades inte.');
    }
    const counts = this.getPropertyLinkCounts(propertyId);
    const res = removePropertyLinks(this.collectPropertyLinks(), propertyId, mode, targetId);
    const l = res.links;
    this.occupancies = l.occupancies;
    this.installations = l.installations;
    this.boundaries = l.boundaries;
    this.keys = l.keys;
    this.workorders = l.workorders;
    this.purchases = l.purchases;
    this.plannedActions = l.plannedActions;
    this.propDocs = l.propDocs;
    this.propertyLogs = l.propertyLogs;
    this.registers = { ...this.registers, maintenances: l.maintenances, components: l.components || [], contracts: l.contracts };
    this.attachments = l.attachments;
    storage.restoreSnapshot(
      { projects: l.projects, tasks: l.tasks, documents: l.documents, meetings: l.meetings },
      new Set(['projects'])
    );
    storage.removePropertyById(propertyId);
    const label = `${prop.objectNo ? `${prop.objectNo} · ` : ''}${prop.name}${prop.address ? ` (${prop.address})` : ''}`;
    if (mode === 'move' && targetId) {
      this.appendPropertyLog(
        targetId,
        actorName,
        `Lokal borttagen: ${label} — ${res.moved} kopplade poster flyttades hit`
      );
    } else {
      this.appendPropertyLog(
        propertyId,
        actorName,
        `Lokal borttagen: ${label}${res.deleted > 0 ? ` (inkl. ${res.deleted} kopplade poster)` : ''}`
      );
    }
    return { counts, moved: res.moved, deleted: res.deleted };
  }

  // --- Register: kontroller/underhåll, avtal & garantier, avskrivningsklasser ---
  getRegister<K extends RegisterKind>(kind: K): RegisterCollections[K] {
    return this.registers[kind];
  }

  createRegisterItem<K extends RegisterKind>(kind: K, data: Record<string, unknown>, actorName?: string) {
    return createInRegister(this.registers, kind, data, actorName);
  }

  updateRegisterItem<K extends RegisterKind>(kind: K, id: string, updates: Record<string, unknown>) {
    return updateInRegister(this.registers, kind, id, updates);
  }

  deleteRegisterItem(kind: RegisterKind, id: string): boolean {
    return deleteFromRegister(this.registers, kind, id);
  }

  getDepreciationMethod(): DepreciationMethod {
    return this.depreciationMethod;
  }

  setDepreciationMethod(method: DepreciationMethod): DepreciationMethod {
    this.depreciationMethod = method;
    return this.depreciationMethod;
  }

  /** Lokalmodellen: kostnadsställen på lokalen blir verksamheter, passage på lokalen tas bort. */
  private migrateLokalModelData() {
    const res = migrateLokalModel(storage.getAllProperties(), this.occupancies);
    storage.setProperties(res.properties);
    this.occupancies = res.occupancies;
  }

  /** Inventarieregister: flytta utrustningslistan in bland inventarierna och ge alla ett inventarienummer. */
  private migrateInventoryRegister() {
    const res = migrateLegacyInventory(this.installations, this.equipment);
    this.installations = res.installations;
    this.equipment = res.equipment;
  }

  // --- v139 & v140: Normalisera verksamhetsnamn (ta bort förvaltningssuffix) & härled lokalfält ---
  normalizeOccupanciesV139(today = new Date().toISOString().slice(0, 10)): void {
    for (const o of this.occupancies) {
      if (hasOccSuffix(o.name)) {
        const before = o.name;
        const nextName = cleanOccName(before);
        if (!o.typeText) o.typeText = OCC_SUFFIX_TYPE;
        if (!o.facilityType || o.facilityType === 'Administrativ enhet') {
          o.facilityType = mapFacilityType(before);
        }
        o.name = nextName;
        o.history = [
          ...(o.history || []),
          { date: today, text: `Namnet förkortat från "${before}" till "${nextName}" (förvaltningens benämning borttagen)` },
        ];
      }
    }
    this.deriveAllV140();
  }

  deriveAllV140(targetProps?: Property[], targetOccs?: Occupancy[], targetInstalls?: Installation[]): void {
    const props = targetProps || storage.getAllProperties();
    const occs = targetOccs || this.occupancies;
    const installs = targetInstalls || this.installations;
    const used = new Set(props.map((p) => String(p.objectNo || '').toUpperCase()).filter(Boolean));
    let n4 = 4000;
    let nu = 0;
    for (const p of props) {
      if (!String(p.objectNo || '').trim()) {
        let no = '';
        if (/stadsfastighet/i.test(String(p.landlord || ''))) {
          do { n4++; no = String(n4); } while (used.has(no) && n4 < 9999);
        } else {
          do { nu++; no = `U0${String(nu).padStart(2, '0')}`; } while (used.has(no));
        }
        if (no && !used.has(no)) {
          p.objectNo = no;
          p.objectNoAuto = true;
          used.add(no);
        }
      }
      const pOcc = occs.filter((o) => o.propertyId === p.id && !o.endDate);
      const pIns = installs.filter(
        (i) => i.propertyId === p.id && !i.endDate && ['Aktiv', 'Pågående installation', 'Planerad'].includes(i.status)
      );
      if (pOcc.length > 0) {
        if (!String(p.name || '').trim()) {
          p.name = cleanPropertyName(
            pOcc.map((o) => cleanOccName(o.name)).join(' / '),
            p.address
          );
        } else if (hasOccSuffix(p.name)) {
          p.name = cleanOccName(p.name);
        }
      } else if (hasOccSuffix(p.name)) {
        p.name = cleanOccName(p.name);
      }
      delete p.facilityType;
      p.propertyCode = p.objectNo || p.propertyCode || '';
      if (p.totalAreaM2 == null && p.areaSqm != null && p.areaSqm > 0) p.totalAreaM2 = p.areaSqm;
      else if (p.areaSqm == null && p.totalAreaM2 != null) p.areaSqm = p.totalAreaM2;
      const oc = pOcc.find((o) => o.contactName);
      if (oc?.contactName) {
        p.contactPerson = oc.contactName;
        if (oc.contactPhone) p.contactPhone = oc.contactPhone;
        if (oc.contactEmail) p.contactEmail = oc.contactEmail;
      }
      p.activeOccupancies = pOcc.length;
      p.activeInstallations = pIns.length;
    }
  }

  // --- Relationsimport via JSON (v137): upsert per fält med senast_andrad & OSL-rensning ---
  importRelationalJson(
    rows: Array<Record<string, unknown>>,
    dryRun: boolean,
    actorName = 'Administratör'
  ): RelationalImportReport {
    const today = new Date().toISOString().slice(0, 10);
    const EPOCH = '1970-01-01T00:00:00.000Z';
    const OBJNR_RE = /^(\d{4}|U0\d{2,})$/;
    const SECRET_KEY = /((^|_)(kod|koder|code|pin|losen|losenord|password)(_|$))|(^(port|larm|dorr|dörr|tagg|passer|access)kod(er)?$)/i;
    const isEmpty = (v: unknown) =>
      v == null || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && !v.length);
    const cleanStr = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v);
    const keyNorm = (s: unknown) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const toIso = (v: unknown) => {
      if (isEmpty(v)) return '';
      const d = new Date(String(v));
      return Number.isNaN(d.getTime()) ? '' : d.toISOString();
    };

    const workProps: Property[] = dryRun ? structuredClone(storage.getAllProperties()) : storage.getAllProperties();
    const workOccs: Occupancy[] = dryRun ? structuredClone(this.occupancies) : this.occupancies;
    const workIns: Installation[] = dryRun ? structuredClone(this.installations) : this.installations;
    const workSups: Supplier[] = dryRun ? structuredClone(this.suppliers) : this.suppliers;
    const workDocs: PropertyDoc[] = dryRun ? structuredClone(this.propDocs) : this.propDocs;
    const workWos: WorkOrder[] = dryRun ? structuredClone(this.workorders) : this.workorders;

    let seqP = workProps.length + 100;
    let seqO = workOccs.length + 100;
    let seqI = workIns.length + 100;
    let seqS = workSups.length + 100;
    let seqD = workDocs.length + 100;
    let seqW = workWos.length + 100;

    const rep: RelationalImportReport = {
      dryRun,
      rows: rows.length,
      created: { lokaler: 0, passagesystem: 0, larm_och_sakerhet: 0, dokument: 0, arenden: 0, leverantorer: 0 },
      updated: { lokaler: 0, passagesystem: 0, larm_och_sakerhet: 0, dokument: 0, arenden: 0, leverantorer: 0 },
      emptyKept: 0,
      older: [],
      dropped: [],
      tempIds: [],
      warnings: [],
      skipped: [],
      actions: [],
    };
    type TableKey = keyof RelationalImportReport['created'];
    const touched: Record<TableKey, Set<string>> = {
      lokaler: new Set(),
      passagesystem: new Set(),
      larm_och_sakerhet: new Set(),
      dokument: new Set(),
      arenden: new Set(),
      leverantorer: new Set(),
    };
    const fresh = new Set<string>();
    const mark = (tbl: TableKey, id: string, created = false) => {
      if (created) {
        rep.created[tbl]++;
        fresh.add(id);
      } else if (!fresh.has(id)) {
        touched[tbl].add(id);
      }
    };
    const act = (t: string) => {
      if (rep.actions.length < 400) rep.actions.push(t);
    };
    const setField = (
      rec: Record<string, unknown> & { fieldTs?: Record<string, string> },
      field: string,
      value: unknown,
      ts: string,
      label: string
    ): 'set' | 'same' | 'older' | 'empty' => {
      const v = cleanStr(value);
      if (isEmpty(v)) {
        if (!isEmpty(rec[field])) rep.emptyKept++;
        return 'empty';
      }
      rec.fieldTs ||= {};
      const cur = rec[field];
      const curTs = rec.fieldTs[field] || EPOCH;
      if (isEmpty(cur) || ts >= curTs) {
        if (ts > curTs) rec.fieldTs[field] = ts;
        if (cur === v) return 'same';
        rec[field] = v;
        return 'set';
      }
      if (cur !== v) {
        rep.older.push(`${label}: ${field} behåller värdet från ${curTs.slice(0, 16).replace('T', ' ')}`);
      }
      return 'older';
    };

    const byAddress = (addr: unknown, list = workProps) => {
      const a = normalizeAddress(addr);
      return a ? list.find((p) => normalizeAddress(p.address) === a && sameHouseLetter(p.address, addr)) || null : null;
    };
    const occsOf = (p: Property) => workOccs.filter((o) => o.propertyId === p.id && !o.endDate);
    const byName = (name: unknown, list = workProps): Property | 'ambiguous' | null => {
      const n = keyNorm(name);
      if (!n) return null;
      const hits = list.filter((p) => keyNorm(p.name) === n || occsOf(p).some((o) => keyNorm(o.name) === n));
      if (hits.length > 1) return 'ambiguous';
      return hits[0] || null;
    };
    const findSupplier = (name: unknown) => {
      const n = keyNorm(name);
      if (!n) return null;
      return (
        workSups.find((s) => keyNorm(s.company) === n) ||
        workSups.find((s) => {
          const c = keyNorm(s.company);
          return c.startsWith(`${n} `) || n.startsWith(`${c} `);
        }) ||
        null
      );
    };
    const resolveDocKind = (k: unknown): PropertyDocKind => {
      const s = String(cleanStr(k) || 'Övrigt');
      const mapped = DOC_KIND_RENAMED[s] || s;
      return (PROP_DOC_KINDS.find((x) => keyNorm(x) === keyNorm(mapped)) || 'Övrigt') as PropertyDocKind;
    };
    const resolveWoStatus = (s: unknown): WorkOrder['status'] => {
      const str = String(s || '');
      const exact = (['Ny', 'Tilldelad', 'Pågår', 'Väntar', 'Klart', 'Stängd'] as const).find(
        (x) => keyNorm(x) === keyNorm(str)
      );
      if (exact) return exact;
      if (/klar|stäng|avslut/i.test(str)) return 'Stängd';
      if (/pågå/i.test(str)) return 'Pågår';
      if (/vänt/i.test(str)) return 'Väntar';
      if (/tilldel/i.test(str)) return 'Tilldelad';
      return 'Ny';
    };

    rows.forEach((raw, i) => {
      const n = i + 1;
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        rep.skipped.push(`Rad ${n}: är inte ett objekt`);
        return;
      }

      // 0. Koder sparas aldrig (OSL). Fältet hoppas över helt.
      const r: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (SECRET_KEY.test(k)) {
          if (!isEmpty(v)) rep.dropped.push(`Rad ${n}: ${k}`);
          continue;
        }
        r[k] = Array.isArray(v) ? v : cleanStr(v);
      }

      const ts = toIso(r.senast_andrad) || EPOCH;
      if (ts === EPOCH) rep.warnings.push(`Rad ${n}: senast_andrad saknas – raden fyller bara tomma fält`);
      const label = String(r.benamning || r.adress || r.objektnummer || `rad ${n}`);

      // 1. Lokalen
      const objNo = String(r.objektnummer || '').trim().toUpperCase();
      if (objNo && !OBJNR_RE.test(objNo)) {
        rep.warnings.push(`Rad ${n}: objektnummer ${objNo} har oväntat format (fyra siffror eller U0 + siffror)`);
      }
      let p: Property | null = null;
      let createdProp = false;
      if (objNo) {
        p = workProps.find((x) => String(x.objectNo || '').toUpperCase() === objNo) || null;
        if (!p) {
          const temps = workProps.filter((x) => x.objectNoAuto);
          const t = byAddress(r.adress, temps) || (r.benamning ? byName(r.benamning, temps) : null);
          if (t && t !== 'ambiguous') {
            act(`${label}: objektnummer ${objNo} ersätter det temporära ${t.objectNo}`);
            t.history = [
              ...(t.history || []),
              { date: today, text: `Objektnummer ${objNo} ersätter det temporära ${t.objectNo} (import)` },
            ];
            t.objectNo = objNo;
            delete t.objectNoAuto;
            p = t;
            mark('lokaler', p.id);
          }
        }
      } else {
        p = byAddress(r.adress);
        if (!p && r.benamning) {
          const h = byName(r.benamning);
          if (h === 'ambiguous') rep.warnings.push(`Rad ${n}: flera lokaler heter ${String(r.benamning)} – ny lokal skapas`);
          else p = h;
        }
        if (p) {
          act(`${label}: objektnummer saknas – hittad via ${byAddress(r.adress) === p ? 'adress' : 'namn'} (${p.objectNo})`);
        }
      }

      if (!p) {
        if (isEmpty(r.adress) && isEmpty(r.benamning)) {
          rep.skipped.push(`Rad ${n}: saknar objektnummer, adress och benämning`);
          return;
        }
        const pos = approxPosition(r.adress || r.benamning, workProps.length);
        p = {
          id: `prop-imp-${++seqP}`,
          name: cleanPropertyName(r.benamning || r.adress || objNo, String(r.adress || '')),
          propertyCode: objNo || '',
          objectNo: objNo || '',
          address: String(r.adress || ''),
          municipality: 'Exempelkommunen / Hälsa-, vård- och omsorgsförvaltningen',
          totalAreaM2: 0,
          areaSqm: null,
          landlord: '',
          faultReportEmail: '',
          contractTerm: 'Tillsvidare',
          noticePeriod: '9 månader',
          sbaResponsible: 'Fastighetssystem',
          contactPerson: 'Enhetschef på plats',
          contactEmail: 'lokalsamordning@example.invalid',
          contactPhone: '',
          lat: pos.lat,
          lng: pos.lng,
          geoApprox: true,
          fieldTs: {},
          history: [{ date: today, text: 'Lokalen skapades vid JSON-import' }],
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        workProps.push(p);
        createdProp = true;
        mark('lokaler', p.id, true);
        if (objNo) act(`Ny lokal ${objNo} – ${label}`);
      }

      let ch = false;
      const pRec = p as unknown as Record<string, unknown> & { fieldTs?: Record<string, string> };
      for (const [f, v] of [
        ['address', r.adress],
        ['landlord', r.fastighetsagare],
        ['propertyDesignation', r.fastighetsbeteckning],
      ] as const) {
        if (setField(pRec, f, v, ts, label) === 'set') ch = true;
      }
      if (!isEmpty(r.area)) {
        const a = Number(String(r.area).replace(/\s/g, '').replace(',', '.'));
        if (a > 0 && setField(pRec, 'areaSqm', a, ts, label) === 'set') {
          p.totalAreaM2 = a;
          ch = true;
        }
      }
      if (ch && !createdProp) mark('lokaler', p.id);

      if (!p.objectNo) {
        this.deriveAllV140([p], workOccs, workIns);
        if (p.objectNo) {
          rep.tempIds.push(`${label} → ${p.objectNo}`);
          act(`${label}: objektnummer saknas – temporärt ${p.objectNo}`);
        }
      }
      const pl = label === p.objectNo ? label : `${p.objectNo} ${label}`;

      // 2. Verksamheten (v139 suffix stripping)
      let occNameRaw = r.benamning;
      let occTypeRaw = r.verksamhet;
      if (!isEmpty(occNameRaw) || !isEmpty(occTypeRaw)) {
        if (!isEmpty(occNameRaw) && hasOccSuffix(occNameRaw)) {
          if (isEmpty(occTypeRaw)) occTypeRaw = OCC_SUFFIX_TYPE;
          occNameRaw = cleanOccName(occNameRaw);
        }
        const occ = occsOf(p);
        let o =
          (occNameRaw ? occ.find((x) => keyNorm(cleanOccName(x.name)) === keyNorm(occNameRaw)) : undefined) ||
          (occ.length === 1 && (occ[0].fieldTs || !occNameRaw) ? occ[0] : undefined);
        let oc = false;
        if (!o) {
          o = {
            id: `occ-imp-${++seqO}`,
            propertyId: p.id,
            name: String(occNameRaw || occTypeRaw),
            typeText: '',
            facilityType: mapFacilityType(occTypeRaw || occNameRaw),
            unit: '',
            note: '',
            contactName: '',
            contactPhone: '',
            contactEmail: '',
            kstl: DEFAULT_KSTL,
            startDate: today,
            endDate: null,
            fieldTs: {},
            history: [{ date: today, text: 'Verksamheten registrerades vid import' }],
          };
          workOccs.push(o);
          oc = true;
        }
        const oRec = o as unknown as Record<string, unknown> & { fieldTs?: Record<string, string> };
        if (setField(oRec, 'name', occNameRaw, ts, pl) === 'set') oc = true;
        if (setField(oRec, 'typeText', occTypeRaw, ts, pl) === 'set') {
          o.facilityType = mapFacilityType(o.typeText);
          oc = true;
        }
        if (isEmpty(r.leverantor) && setField(oRec, 'contactName', r.kontaktperson, ts, pl) === 'set') oc = true;
        if (oc && !createdProp) mark('lokaler', p.id);
      }

      // 3. Leverantörer
      const ensureSupplier = (name: unknown, contact?: unknown, phone?: unknown): Supplier | null => {
        if (isEmpty(name)) return null;
        let s = findSupplier(name);
        let sc = false;
        if (!s) {
          s = {
            id: `sup-imp-${++seqS}`,
            company: String(cleanStr(name)),
            contactName: '',
            email: '',
            phone: '',
            scope: '',
            framework: false,
            archived: false,
            fieldTs: {},
          };
          workSups.push(s);
          mark('leverantorer', s.id, true);
          act(`Ny leverantör ${s.company}`);
        }
        const sRec = s as unknown as Record<string, unknown> & { fieldTs?: Record<string, string> };
        for (const [f, v] of [
          ['contactName', contact],
          ['phone', phone],
        ] as const) {
          if (setField(sRec, f, v, ts, s.company) === 'set') sc = true;
        }
        if (sc) mark('leverantorer', s.id);
        return s;
      };
      const sPass = ensureSupplier(r.leverantor, r.kontaktperson, r.leverantor_tel);
      const sLarm = ensureSupplier(r.larm_leverantor);

      // 4. Passagesystem & Larm
      const ensureInstall = (
        tbl: 'passagesystem' | 'larm_och_sakerhet',
        kind: 'Passagesystem' | 'Larm',
        fields: Record<string, unknown>,
        sup: Supplier | null
      ) => {
        if (Object.values(fields).every(isEmpty) && !sup) return;
        const activeIns = workIns.filter((x) => x.propertyId === p!.id && x.kind === kind && !x.endDate);
        let ins =
          activeIns.find((x) => x.importKind === kind) ||
          activeIns.find((x) => keyNorm(x.system) === keyNorm(fields.system)) ||
          activeIns[0] ||
          null;
        let ic = false;
        let made = false;
        if (!ins) {
          ins = {
            id: `ins-imp-${++seqI}`,
            propertyId: p!.id,
            kind,
            system: '',
            status: 'Aktiv',
            note: '',
            startDate: today,
            endDate: null,
            importKind: kind,
            fieldTs: {},
            history: [{ date: today, text: 'Registrerad vid JSON-import' }],
          };
          workIns.push(ins);
          made = true;
        }
        if (isEmpty(ins.system) && isEmpty(fields.system)) ins.system = kind;
        const iRec = ins as unknown as Record<string, unknown> & { fieldTs?: Record<string, string> };
        for (const [f, v] of Object.entries(fields)) {
          const res = setField(iRec, f, v, ts, `${pl} ${kind.toLowerCase()}`);
          if (res === 'set') {
            ic = true;
            if (f === 'statusText') {
              const st: InstallationStatus = installStatus(v);
              if (st !== ins.status) {
                ins.history = [...(ins.history || []), { date: today, text: `Status: ${ins.status} → ${st} (import)` }];
                ins.status = st;
              }
            }
          }
        }
        if (sup && setField(iRec, 'supplierId', sup.id, ts, `${pl} ${kind.toLowerCase()}`) === 'set') {
          ins.supplier = sup.company;
          ic = true;
        }
        if (made) mark(tbl, ins.id, true);
        else if (ic) mark(tbl, ins.id);
      };
      ensureInstall(
        'passagesystem',
        'Passagesystem',
        {
          system: r.passagesystem_typ,
          statusText: r.passagesystem_status,
          intercomNo: r.porttelefon,
          ip: r.natverk_ip,
          mac: r.mac_adress,
        },
        sPass
      );
      ensureInstall(
        'larm_och_sakerhet',
        'Larm',
        {
          system: r.larm_typ,
          statusText: r.larm_status,
          ip: r.larm_ip,
          mac: r.larm_mac,
        },
        sLarm
      );

      // 5. Dokument
      for (const d of Array.isArray(r.dokument) ? (r.dokument as Array<Record<string, unknown>>) : []) {
        if (!d || isEmpty(d.titel)) {
          rep.skipped.push(`Rad ${n}: dokument utan titel`);
          continue;
        }
        const dts = toIso(d.senast_andrad) || ts;
        const kind = resolveDocKind(d.kategori);
        const link = String(cleanStr(d.lank || '') || '');
        if (link && !/^https?:\/\/[^\s"'<>]+$/.test(link)) {
          rep.skipped.push(`Rad ${n}: länken till ${String(d.titel)} måste börja med http:// eller https://`);
          continue;
        }
        let doc = workDocs.find(
          (x) => x.propertyId === p!.id && x.kind === kind && keyNorm(x.title) === keyNorm(d.titel) && !x.archived
        );
        let dc = false;
        if (!doc) {
          doc = {
            id: `pdoc-imp-${++seqD}`,
            propertyId: p!.id,
            kind,
            level: 'Lokal',
            title: String(cleanStr(d.titel)),
            version: '1.0',
            link: '',
            validFrom: '',
            validTo: '',
            note: '',
            current: true,
            archived: false,
            createdAt: new Date().toISOString(),
            createdBy: actorName || 'Import',
            fieldTs: {},
            history: [{ date: today, text: 'Lades till vid JSON-import' }],
          };
          workDocs.push(doc);
          mark('dokument', doc.id, true);
          act(`${pl}: dokument ${kind} – ${doc.title}`);
        }
        const dRec = doc as unknown as Record<string, unknown> & { fieldTs?: Record<string, string> };
        for (const [f, v] of [
          ['version', d.version],
          ['link', link],
          ['validFrom', d.giltig_fran],
          ['validTo', d.giltig_till],
          ['note', d.anteckning],
        ] as const) {
          if (setField(dRec, f, v, dts, `${pl} ${doc.title}`) === 'set') dc = true;
        }
        if (dc) mark('dokument', doc.id);
      }

      // 6. Ärenden
      for (const a of Array.isArray(r.arenden) ? (r.arenden as Array<Record<string, unknown>>) : []) {
        if (!a || (isEmpty(a.rubrik) && isEmpty(a.arendenummer))) {
          rep.skipped.push(`Rad ${n}: ärende utan rubrik och nummer`);
          continue;
        }
        const ats = toIso(a.senast_andrad) || ts;
        const caseNo = String(cleanStr(a.arendenummer || '') || '');
        let w = caseNo ? workWos.find((x) => x.caseNo === caseNo) : undefined;
        let wc = false;
        if (w && w.propertyId !== p.id) {
          rep.warnings.push(`Rad ${n}: ärende ${caseNo} hör till en annan lokal – hoppas över`);
          continue;
        }
        if (!w) {
          const dStr = (ats !== EPOCH ? ats : today).slice(0, 10);
          const title = String(cleanStr(a.rubrik || caseNo));
          const seq = 101 + workWos.length;
          const no = caseNo || `ÄR-${dStr.slice(0, 4)}-${seq}`;
          const prio = [1, 2, 3].includes(Number(a.prioritet)) ? (Number(a.prioritet) as 1 | 2 | 3) : 2;
          const catText = `${title} ${String(a.beskrivning || '')}`.toLowerCase();
          const faultCategory = /larm/.test(catText)
            ? 'Larm'
            : /tagg|kod|lås|passage/.test(catText)
            ? 'Lås & passage'
            : /brand|sba/.test(catText)
            ? 'Brandskydd (SBA)'
            : /dörrautomatik|hiss/.test(catText)
            ? 'Hiss & dörrautomatik'
            : 'Övrigt';
          w = {
            id: `wo-imp-${++seqW}`,
            caseNo: no,
            propertyId: p.id,
            projectId: null,
            title,
            description: String(cleanStr(a.beskrivning || '') || ''),
            faultCategory,
            priority: prio,
            type: 'Felanmälan',
            status: 'Ny',
            costResponsibility: suggestCostResponsibility(faultCategory),
            kstl: resolveOccupancyAndKstl(this.occupancies, p.id).kstl || DEFAULT_KSTL,
            assignedTo: '',
            dueDate: dStr,
            eventDate: dStr,
            costSek: 0,
            checklist: [],
            logs: [{ id: `log-imp-${Date.now()}-${seqW}`, at: new Date().toISOString(), by: actorName || 'Import', text: 'Importerat ärende (JSON).' }],
            orders: [],
            source: 'json-import',
            fieldTs: {},
            createdAt: dStr,
            updatedAt: new Date().toISOString(),
          };
          workWos.unshift(w);
          mark('arenden', w.id, true);
          act(`${pl}: ärende ${w.caseNo} – ${w.title}`);
        }
        const wRec = w as unknown as Record<string, unknown> & { fieldTs?: Record<string, string> };
        for (const [f, v] of [
          ['title', a.rubrik],
          ['description', a.beskrivning],
        ] as const) {
          if (setField(wRec, f, v, ats, w.caseNo) === 'set') wc = true;
        }
        if (!isEmpty(a.status)) {
          const st = resolveWoStatus(a.status);
          if (setField(wRec, 'status', st, ats, w.caseNo) === 'set') {
            w.logs.unshift({ id: `log-imp-${Date.now()}`, at: new Date().toISOString(), by: actorName || 'Import', text: `Status: ${st} (import)` });
            w.closedAt = st === 'Stängd' || st === 'Klart' ? today : null;
            wc = true;
          }
        }
        if ([1, 2, 3].includes(Number(a.prioritet)) && setField(wRec, 'priority', Number(a.prioritet), ats, w.caseNo) === 'set') {
          wc = true;
        }
        if (wc) {
          w.updatedAt = new Date().toISOString();
          mark('arenden', w.id);
        }
      }
    });

    for (const [t, s] of Object.entries(touched) as Array<[TableKey, Set<string>]>) {
      rep.updated[t] = s.size;
    }
    this.deriveAllV140(workProps, workOccs, workIns);
    if (!dryRun) {
      storage.setProperties(workProps);
      this.normalizeOccupanciesV139(today);
    }
    return rep;
  }

  // --- Sparade importfiler (Snipe-IT-stil filhistorik) ---
  getImportFiles(): SavedImportFile[] {
    return [...this.importFiles].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }

  addImportFile(
    payload: Omit<SavedImportFile, 'id' | 'createdAt' | 'createdBy'>,
    actorName: string
  ): SavedImportFile {
    const item: SavedImportFile = {
      id: `impfile-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      fileName: String(payload.fileName || 'import.csv').slice(0, 200),
      format: payload.format === 'xlsx' || payload.format === 'json' ? payload.format : 'csv',
      fileSizeBytes: Math.max(0, Number(payload.fileSizeBytes) || 0),
      createdAt: new Date().toISOString(),
      createdBy: actorName || 'Admin',
      headers: Array.isArray(payload.headers) ? payload.headers.map((h) => String(h ?? '')) : [],
      rows: Array.isArray(payload.rows)
        ? payload.rows.slice(0, 5000).map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : []))
        : [],
      rowCount: Math.max(0, Number(payload.rowCount) || 0),
      jsonKind: payload.jsonKind,
      jsonPayload: payload.jsonPayload,
      lastImportedAt: null,
      lastImportType: null,
    };
    this.importFiles = [item, ...this.importFiles].slice(0, 100);
    return item;
  }

  deleteImportFile(id: string): boolean {
    const before = this.importFiles.length;
    this.importFiles = this.importFiles.filter((f) => f.id !== id);
    return this.importFiles.length < before;
  }

  deleteImportFiles(ids: string[]): number {
    const set = new Set(ids);
    const before = this.importFiles.length;
    this.importFiles = this.importFiles.filter((f) => !set.has(f.id));
    return before - this.importFiles.length;
  }

  markImportFileImported(id: string, importType: string): SavedImportFile | undefined {
    const idx = this.importFiles.findIndex((f) => f.id === id);
    if (idx === -1) return undefined;
    this.importFiles[idx] = {
      ...this.importFiles[idx],
      lastImportedAt: new Date().toISOString(),
      lastImportType: importType,
    };
    return this.importFiles[idx];
  }

  importPremisesRows(
    rows: Array<Record<string, string>>,
    dryRun: boolean,
    updateExisting = true
  ): {
    rows: number;
    createdPremises: number;
    updatedPremises: number;
    createdOccupancies: number;
    updatedOccupancies: number;
    skipped: Array<{ row: number; reason: string }>;
    conflicts: Array<{ row: number; objectNo: string; address: string; existing: string }>;
    actions: Array<{ row: number; text: string }>;
  } {
    const cleanCell = (v?: string): string => {
      const s = String(v ?? '').trim();
      if (!s || s === '-' || s === '–' || s === '—') return '';
      return s;
    };

    const parseIsoDate = (v: string): string | null => {
      const s = v.trim();
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
      if (/^\d{5}(\.\d+)?$/.test(s)) {
        const n = Number(s);
        if (n > 20000 && n < 80000) {
          return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86_400_000).toISOString().slice(0, 10);
        }
      }
      const m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
      if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
      return null;
    };

    const parseAreaCell = (rawArea: string): { num?: number; note?: string } => {
      const s = cleanCell(rawArea);
      if (!s) return {};
      const stripped = s.replace(/\s|kvm|m²|m2|\u00a0/gi, '').replace(',', '.');
      if (/^\d+(\.\d+)?$/.test(stripped)) {
        const n = Math.round(Number(stripped));
        if (n > 0) return { num: n };
      }
      return { note: s };
    };

    const parsePositiveInt = (rawNum: string): number | undefined => {
      const s = cleanCell(rawNum).replace(/\s|st|\u00a0/gi, '');
      if (!s || !/^\d+$/.test(s)) return undefined;
      const n = Number(s);
      return Number.isFinite(n) && n >= 0 ? n : undefined;
    };

    const mapFacilityTypeLocal = (rawType: string): FacilityType => {
      const s = rawType.trim().toLowerCase();
      const validTypes: FacilityType[] = [
        'Särskilt boende (SÄBO)',
        'Vårdcentral',
        'LSS-boende',
        'Hospice',
        'Psykiatri & Mottagning',
        'Hemtjänst',
        'Mötesplats',
        'Hemvårdshubb',
        'Dagverksamhet',
        'Rehabilitering & Korttidsboende',
        'Administrativ enhet',
      ];
      if (!s) return 'Särskilt boende (SÄBO)';
      const exact = validTypes.find((t) => t.toLowerCase() === s || t.toLowerCase().includes(s));
      if (exact) return exact;
      if (/korttid|växelvård|rehab/.test(s)) return 'Rehabilitering & Korttidsboende';
      if (/mötesplats/.test(s)) return 'Mötesplats';
      if (/dagverksamhet/.test(s)) return 'Dagverksamhet';
      if (/hemtjänst|hemsjukvård/.test(s)) return 'Hemtjänst';
      if (/lss|grupp/.test(s)) return 'LSS-boende';
      if (/verksamhetslokal|kontor|admin/.test(s)) return 'Administrativ enhet';
      if (/säbo|äldre|boende/.test(s)) return 'Särskilt boende (SÄBO)';
      return 'Särskilt boende (SÄBO)';
    };

    const existingProps = storage.getAllProperties();
    const byObjNo = new Map<string, Property>();
    const byAddr = new Map<string, Property>();
    const byName = new Map<string, Property>();
    for (const p of existingProps) {
      if (p.objectNo) byObjNo.set(p.objectNo.trim().toLowerCase(), p);
      if (p.address) byAddr.set(p.address.trim().toLowerCase(), p);
      if (p.name) byName.set(p.name.trim().toLowerCase(), p);
    }

    const createdInBatchPropIds = new Set<string>();
    const updatedPropIds = new Set<string>();

    let createdPremises = 0;
    let updatedPremises = 0;
    let createdOccupancies = 0;
    let updatedOccupancies = 0;
    const skipped: Array<{ row: number; reason: string }> = [];
    const conflicts: Array<{ row: number; objectNo: string; address: string; existing: string }> = [];
    const actions: Array<{ row: number; text: string }> = [];

    const findOccForRow = (propertyId: string, kstl: string, occName: string): Occupancy | undefined => {
      const kNorm = kstl.trim().toUpperCase();
      if (kNorm) {
        return this.occupancies.find(
          (o) =>
            o.propertyId === propertyId &&
            !o.endDate &&
            occupancyCostCenters(o).some((c) => c.code.toUpperCase() === kNorm)
        );
      }
      const nNorm = occName.trim().toLowerCase();
      if (!nNorm) return undefined;
      return this.occupancies.find(
        (o) => o.propertyId === propertyId && !o.endDate && o.name.trim().toLowerCase() === nNorm
      );
    };

    rows.forEach((raw, idx) => {
      const rowNum = idx + 1;
      const objNo = cleanCell(raw.objectNo);
      const addr = cleanCell(raw.address);
      const name = cleanCell(raw.name);
      const kstl = cleanCell(raw.kstl);
      const unit = cleanCell(raw.unit);
      const rawFacilityType = cleanCell(raw.facilityType);
      const occComment = cleanCell(raw.occupancyComment);
      const allocationPrinciple = cleanCell(raw.allocationPrinciple);
      const propertyDesignation = cleanCell(raw.propertyDesignation);
      const rawLandlord = cleanCell(raw.landlord);
      const rawLandlordType = cleanCell(raw.landlordType);
      // Fallback: om en fil bara hade kolumnen "Fastighetsägare" med namn (ej Intern/Extern/Avtal via Skånes kommuner)
      const isKnownLandlordType = /^(intern|extern)$/i.test(rawLandlordType) || /skånes\s*kommuner|skanes\s*kommuner/i.test(rawLandlordType);
      const landlord = rawLandlord || (!isKnownLandlordType ? rawLandlordType : '');
      const landlordType = isKnownLandlordType ? rawLandlordType : '';
      const landlordOrgNo = cleanCell(raw.landlordOrgNo);
      const facilityCategoryLeb = cleanCell(raw.facilityCategoryLeb);
      const areaParsed = parseAreaCell(raw.totalAreaM2 || '');
      const apartmentsCount = parsePositiveInt(raw.apartmentsCount || '');
      const contractNumber = cleanCell(raw.contractNumber);
      const rawNoticeDeadline = cleanCell(raw.noticeDeadline);
      const parsedNoticeDate = rawNoticeDeadline ? parseIsoDate(rawNoticeDeadline) : null;
      const noticeDeadlineNote = rawNoticeDeadline && !parsedNoticeDate ? rawNoticeDeadline : '';
      const contractFromRaw = cleanCell(raw.contractFrom);
      const contractFrom = (contractFromRaw && parseIsoDate(contractFromRaw)) || contractFromRaw;
      const contractToRaw = cleanCell(raw.contractTo);
      const contractTo = (contractToRaw && parseIsoDate(contractToRaw)) || contractToRaw;
      const contractEndYear = cleanCell(raw.contractEndYear);
      const contractLink = cleanCell(raw.contractLink);
      const inventoryCompleted = cleanCell(raw.inventoryCompleted);
      const uhpLink = cleanCell(raw.uhpLink);
      const fireInventoryPriority = cleanCell(raw.fireInventoryPriority);
      const sbaNote = cleanCell(raw.sbaNote);
      const kitchenType = cleanCell(raw.kitchenType);
      const projectName = cleanCell(raw.projectName);
      const projectType = cleanCell(raw.projectType);
      const projectDecision = cleanCell(raw.projectDecision);
      const projectStage = cleanCell(raw.projectStage);
      const projectComment = cleanCell(raw.projectComment);
      const responsibleDol = cleanCell(raw.responsibleDol);
      const procurementCaseNo = cleanCell(raw.procurementCaseNo);
      const contractTermDerived =
        cleanCell(raw.contractTerm) ||
        (contractFrom && contractTo
          ? `${contractFrom} – ${contractTo}`
          : contractTo || contractFrom || '');

      if (!objNo && !addr && !name) {
        skipped.push({ row: rowNum, reason: 'Tom rad (saknar objektnummer, adress och namn)' });
        return;
      }

      const matchByObj = objNo ? byObjNo.get(objNo.toLowerCase()) : undefined;
      const matchByAddr = addr ? byAddr.get(addr.toLowerCase()) : undefined;
      const matchByName = !objNo && !addr && name ? byName.get(name.toLowerCase()) : undefined;

      if (matchByObj && addr && matchByObj.address && matchByObj.address.toLowerCase() !== addr.toLowerCase()) {
        conflicts.push({
          row: rowNum,
          objectNo: objNo,
          address: addr,
          existing: matchByObj.address,
        });
      }

      let target = matchByObj || matchByAddr || matchByName;
      const mappedType = mapFacilityTypeLocal(rawFacilityType);

      const extendedPropFields: Partial<Property> = {
        ...(propertyDesignation ? { propertyDesignation } : {}),
        ...(allocationPrinciple ? { allocationPrinciple } : {}),
        ...(landlord ? { landlord } : {}),
        ...(landlordOrgNo ? { landlordOrgNo } : {}),
        ...(landlordType ? { landlordType } : {}),
        ...(facilityCategoryLeb ? { facilityCategoryLeb } : {}),
        ...(areaParsed.num ? { totalAreaM2: areaParsed.num, areaSqm: areaParsed.num } : {}),
        ...(areaParsed.note ? { areaNote: areaParsed.note } : {}),
        ...(apartmentsCount !== undefined ? { apartmentsCount } : {}),
        ...(contractNumber ? { contractNumber } : {}),
        ...(parsedNoticeDate ? { noticeDeadline: parsedNoticeDate } : {}),
        ...(noticeDeadlineNote ? { noticeDeadlineNote } : {}),
        ...(contractFrom ? { contractFrom } : {}),
        ...(contractTo ? { contractTo } : {}),
        ...(contractEndYear ? { contractEndYear } : {}),
        ...(contractLink ? { contractLink } : {}),
        ...(contractTermDerived ? { contractTerm: contractTermDerived } : {}),
        ...(inventoryCompleted ? { inventoryCompleted } : {}),
        ...(uhpLink ? { uhpLink } : {}),
        ...(fireInventoryPriority ? { fireInventoryPriority } : {}),
        ...(sbaNote ? { sbaNote } : {}),
        ...(kitchenType ? { kitchenType } : {}),
        ...(projectName ? { projectName } : {}),
        ...(projectType ? { projectType } : {}),
        ...(projectDecision ? { projectDecision } : {}),
        ...(projectStage ? { projectStage } : {}),
        ...(projectComment ? { projectComment } : {}),
        ...(responsibleDol ? { responsibleDol } : {}),
        ...(procurementCaseNo ? { procurementCaseNo } : {}),
        ...(cleanCell(raw.propertyCode) ? { propertyCode: cleanCell(raw.propertyCode) } : {}),
        ...(cleanCell(raw.municipality) ? { municipality: cleanCell(raw.municipality) } : {}),
        ...(cleanCell(raw.landlordPhone) ? { landlordPhone: cleanCell(raw.landlordPhone) } : {}),
        ...(cleanCell(raw.faultReportEmail) ? { faultReportEmail: cleanCell(raw.faultReportEmail) } : {}),
        ...(cleanCell(raw.noticePeriod) ? { noticePeriod: cleanCell(raw.noticePeriod) } : {}),
        ...(cleanCell(raw.sbaResponsible) ? { sbaResponsible: cleanCell(raw.sbaResponsible) } : {}),
        ...(cleanCell(raw.contactPerson)
          ? { contactPerson: cleanCell(raw.contactPerson) }
          : responsibleDol && responsibleDol !== '?'
          ? { contactPerson: responsibleDol }
          : {}),
        ...(cleanCell(raw.contactEmail) ? { contactEmail: cleanCell(raw.contactEmail) } : {}),
        ...(cleanCell(raw.contactPhone) ? { contactPhone: cleanCell(raw.contactPhone) } : {}),
      };

      const isSubRowOnSameBatchProp = target ? createdInBatchPropIds.has(target.id) : false;

      if (!target) {
        createdPremises++;
        const displayName = cleanPropertyName(name, addr) || addr || `Lokal ${objNo}`;
        actions.push({
          row: rowNum,
          text: `Skapar ny fastighet "${displayName}" (${objNo || 'auto-nr'})${kstl ? ` + KSTL ${kstl}` : ''}`,
        });
        if (!dryRun) {
          const created = storage.createProperty({
            name: displayName,
            propertyCode:
              cleanCell(raw.propertyCode) ||
              (objNo ? `FASTIGHETSSYSTEM-${objNo}` : `FASTIGHETSSYSTEM-${Date.now().toString().slice(-4)}`),
            objectNo: objNo || undefined,
            address: addr || 'Exempelstaden',
            municipality: cleanCell(raw.municipality) || 'Exempelkommunen / Hälsa-, vård- och omsorgsförvaltningen',
            totalAreaM2: areaParsed.num ?? 0,
            landlord: landlord || 'Stadsfastigheter',
            landlordPhone: cleanCell(raw.landlordPhone) || '',
            faultReportEmail: cleanCell(raw.faultReportEmail) || '',
            contractTerm: contractTermDerived || 'Tillsvidare',
            noticePeriod: cleanCell(raw.noticePeriod) || '9 månader',
            sbaResponsible: cleanCell(raw.sbaResponsible) || 'Fastighetssystem',
            contactPerson:
              cleanCell(raw.contactPerson) ||
              (responsibleDol && responsibleDol !== '?' ? responsibleDol : 'Enhetschef på plats'),
            contactEmail: cleanCell(raw.contactEmail) || 'lokalsamordning@example.invalid',
            contactPhone: cleanCell(raw.contactPhone) || '',
            ...extendedPropFields,
          });
          target = created;
          createdInBatchPropIds.add(created.id);
          if (created.objectNo) byObjNo.set(created.objectNo.toLowerCase(), created);
          if (created.address) byAddr.set(created.address.toLowerCase(), created);
          if (created.name) byName.set(created.name.toLowerCase(), created);
        }
      } else if (isSubRowOnSameBatchProp) {
        // Samma ny-skapade fastighet i denna fil — fyll i kompletterande fastighetsfält (t.ex. lägenheter) utan att skriva över namnet
        if (!dryRun) {
          const fillOnly: Partial<Property> = {};
          for (const [k, val] of Object.entries(extendedPropFields)) {
            const cur = (target as unknown as Record<string, unknown>)[k];
            if (cur === undefined || cur === null || cur === '' || cur === 0) {
              (fillOnly as Record<string, unknown>)[k] = val;
            }
          }
          if (Object.keys(fillOnly).length > 0) {
            target = storage.updateProperty(target.id, fillOnly) || target;
          }
        }
      } else if (updateExisting) {
        if (!updatedPropIds.has(target.id)) {
          updatedPremises++;
          updatedPropIds.add(target.id);
        }
        actions.push({
          row: rowNum,
          text: `Uppdaterar "${target.name}" (${target.objectNo || target.propertyCode})${kstl ? ` · KSTL ${kstl}` : ''}`,
        });
        if (!dryRun) {
          // Skriv inte över fastighetens huvudnamn om raden är en specifik verksamhet (har KSTL eller annan verksamhet)
          const shouldUpdatePropName = !kstl && !unit && Boolean(name);
          target =
            storage.updateProperty(target.id, {
              ...(shouldUpdatePropName ? { name } : {}),
              ...(addr ? { address: addr } : {}),
              ...(rawFacilityType && !kstl ? { facilityType: mappedType } : {}),
              ...extendedPropFields,
            }) || target;
        }
      }

      // Skapa eller uppdatera verksamhet (Occupancy) med sammansatt nyckel: Objektnummer + Kostnadsställe
      const hasOccupancyIdentity = Boolean(kstl || unit || name);
      if (target && hasOccupancyIdentity) {
        const occName = name || target.name;
        const existingOcc = findOccForRow(target.id, kstl, occName);

        // Kontrollera om KSTL tillhör en ANNAN fastighet
        const kNorm = kstl.toUpperCase();
        const kstlOwnerOther = kNorm
          ? this.occupancies.find(
              (o) =>
                o.propertyId !== target!.id &&
                !o.endDate &&
                occupancyCostCenters(o).some((c) => c.code.toUpperCase() === kNorm)
            )
          : undefined;

        if (kstlOwnerOther) {
          skipped.push({
            row: rowNum,
            reason: `Kostnadsställe ${kstl} används redan på en annan fastighet (${kstlOwnerOther.name})`,
          });
          return;
        }

        const occFields: Partial<Occupancy> = {
          name: occName,
          facilityType: rawFacilityType || mappedType,
          ...(unit ? { unit } : {}),
          ...(occComment ? { note: occComment } : {}),
          ...(allocationPrinciple ? { allocationPrinciple } : {}),
          ...(cleanCell(raw.totalAreaM2) ? { areaText: cleanCell(raw.totalAreaM2) } : {}),
          ...(apartmentsCount !== undefined ? { apartmentsCount } : {}),
          ...(contractNumber ? { contractNumber } : {}),
          ...(kitchenType ? { kitchenType } : {}),
          ...(projectName ? { projectName } : {}),
          ...(projectType ? { projectType } : {}),
          ...(projectDecision ? { projectDecision } : {}),
          ...(projectStage ? { projectStage } : {}),
          ...(projectComment ? { projectComment } : {}),
          ...(responsibleDol ? { responsibleDol } : {}),
          ...(procurementCaseNo ? { procurementCaseNo } : {}),
          ...(kstl
            ? {
                kstl,
                costCenters: [{ code: kstl, name: occName }],
              }
            : {}),
        };

        if (existingOcc) {
          if (!updateExisting && !isSubRowOnSameBatchProp) {
            skipped.push({
              row: rowNum,
              reason: `Finns redan (${target.objectNo || target.name}${kstl ? ` + KSTL ${kstl}` : ''}) – hoppades över`,
            });
            return;
          }
          updatedOccupancies++;
          if (!dryRun) {
            const idxOcc = this.occupancies.findIndex((o) => o.id === existingOcc.id);
            if (idxOcc !== -1) {
              const mergedCostCenters = kstl
                ? [
                    ...occupancyCostCenters(existingOcc).filter((c) => c.code.toUpperCase() !== kNorm),
                    { code: kstl, name: occName },
                  ]
                : existingOcc.costCenters;
              this.occupancies[idxOcc] = {
                ...existingOcc,
                ...occFields,
                ...(mergedCostCenters ? { costCenters: mergedCostCenters, kstl: mergedCostCenters[0]?.code } : {}),
              };
            }
          }
        } else {
          createdOccupancies++;
          if (target && !isSubRowOnSameBatchProp) {
            actions.push({
              row: rowNum,
              text: `Lägger till verksamhet "${occName}"${kstl ? ` (KSTL ${kstl})` : ''} på ${target.objectNo || target.name}`,
            });
          }
          if (!dryRun) {
            const newOcc: Occupancy = {
              id: `occ-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
              propertyId: target.id,
              name: occName,
              facilityType: rawFacilityType || mappedType,
              ...(unit ? { unit } : {}),
              ...(occComment ? { note: occComment } : {}),
              ...(allocationPrinciple ? { allocationPrinciple } : {}),
              ...(cleanCell(raw.totalAreaM2) ? { areaText: cleanCell(raw.totalAreaM2) } : {}),
              ...(apartmentsCount !== undefined ? { apartmentsCount } : {}),
              ...(contractNumber ? { contractNumber } : {}),
              ...(kitchenType ? { kitchenType } : {}),
              ...(projectName ? { projectName } : {}),
              ...(projectType ? { projectType } : {}),
              ...(projectDecision ? { projectDecision } : {}),
              ...(projectStage ? { projectStage } : {}),
              ...(projectComment ? { projectComment } : {}),
              ...(responsibleDol ? { responsibleDol } : {}),
              ...(procurementCaseNo ? { procurementCaseNo } : {}),
              ...(kstl
                ? {
                    kstl,
                    costCenters: [{ code: kstl, name: occName }],
                  }
                : {}),
            };
            this.occupancies.push(newOcc);
          }
        }
      } else if (target && !updateExisting && !isSubRowOnSameBatchProp) {
        skipped.push({
          row: rowNum,
          reason: `Finns redan ("${target.name}") – hoppades över (uppdatering ej markerad)`,
        });
      }
    });

    if (!dryRun) {
      this.deriveAllV140();
    }

    return {
      rows: rows.length,
      createdPremises,
      updatedPremises,
      createdOccupancies,
      updatedOccupancies,
      skipped,
      conflicts,
      actions,
    };
  }

  importMasterExcel(
    headers: string[],
    rows: string[][],
    dryRun = false,
    actorName = 'Admin'
  ): MasterExcelImportReport {
    const result = importMasterExcelIntoState({
      headers,
      rows,
      existing: {
        properties: storage.getAllProperties(),
        occupancies: this.occupancies,
        installations: this.installations,
        boundaries: this.boundaries,
        suppliers: this.suppliers,
      },
      dryRun,
      actorName,
    });

    if (!dryRun) {
      for (const prop of result.properties) {
        prop.activeOccupancies = result.occupancies.filter((o) => o.propertyId === prop.id).length;
        prop.activeInstallations = result.installations.filter((i) => i.propertyId === prop.id).length;
      }
      storage.setProperties(result.properties);
      this.occupancies = result.occupancies;
      this.installations = result.installations;
      this.boundaries = result.boundaries;
      this.suppliers = result.suppliers;
      this.checkExpiryNotifications();
    }

    return result.report;
  }
}

export const fastighetStorage = new FastighetStorageRepository();



// Presentation settings are backed up with other module settings.