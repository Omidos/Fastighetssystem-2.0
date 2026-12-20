import { approvedContractOccupancy } from '../utils/approvedContract.ts';
import { sanitizePresentationConfig } from '../types/index.ts';
import { sanitizeAiState } from '../utils/aiMotor.ts';
import { sanitizeMaintenanceConfig } from '../utils/maintenance.ts';
import {
  AbsenceRecord,
  AnnualBudget,
  AppNotification,
  AppUser,
  BackupBundle,
  BoundaryRule,
  CustomerTrackPortalData,
  DrawingAnnotation,
  EquipmentItem,
  FacilityType,
  Installation,
  KeyRecord,
  M365LogEntry,
  MasterExcelImportReport,
  ModuleConfig,
  NewsItem,
  Occupancy,
  OutcomeData,
  OutcomeRow,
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
  RoleKey,
  Supplier,
  TodoItem,
  UserProfileUpdate,
  WorkOrder,
  WorkOrderLogVisibility,
  WorkOrderSentOrder,
  WorkOrderSubscriber,
  WorkspaceAttachment,
  WorkspaceAttachmentScope,
} from '../types/index.ts';
import { migrateLegacyInventory, nextAssetTag } from '../utils/assetRegister.ts';
import { importMasterExcelIntoState } from '../utils/masterExcel.ts';
import { resolveAutoAssignee } from '../utils/autoAssign.ts';
import {
  buildFaultReportTodoPayload,
  isFaultReportTodoSource,
  resolveFaultReportCollaboratorIds,
} from '../utils/faultReportTodo.ts';
import {
  assertKstlAvailable,
  assertObjectNoAvailable,
  migrateLokalModel,
  occupancyCostCenters,
  resolveOccupancyAndKstl,
} from '../utils/lokalModel.ts';
import {
  assertPropertyExists,
  countPropertyLinks,
  describePropertyChanges,
  PropertyLinkCounts,
  PropertyLinked,
  PropertyRemovalMode,
  removePropertyLinks,
} from '../utils/propertyCore.ts';
import {
  createInRegister,
  deleteFromRegister,
  normalizeRegisters,
  updateInRegister,
} from '../utils/registerStore.ts';
import type { DepreciationMethod, RegisterCollections, RegisterKind } from '../types/index.ts';
import { validateComponentInput } from '../utils/componentPlan.ts';
import { applyUserProfileUpdate } from '../utils/userProfileMerge.ts';
import {
  ATTACHMENT_MAX_BYTES,
  nextAttachmentVersion,
  normalizeFolderPath,
} from '../utils/attachmentUtils.ts';
import {
  assertRecordNotLockedByOther,
  mergeOccupanciesWithDefaults,
  mergePropertiesWithDefaults,
} from '../utils/omniIndexedDb.ts';

function isPureLockPatch(updates: Record<string, unknown>): boolean {
  const keys = Object.keys(updates).filter((k) => updates[k] !== undefined);
  return keys.length > 0 && keys.every((k) => k === 'lockedBy' || k === 'lockedAt');
}
import {
  DEFAULT_KSTL,
  FORBIDDEN_ABSENCE_REASON_RE,
  buildCustomerTrackView,
  buildWorkOrderChangeLogs,
  collectExpiryNotifications,
  deriveAllPurchases,
  findDuplicateWorkOrders,
  generateCustomerTrackToken,
  pruneReturnedAbsences,
  resolveKeyLifecycleStatus,
  sanitizePlannedAbsenceType,
  suggestCostResponsibility,
} from '../utils/fastighetDomain.ts';
import {
  ensureSeedGuides,
  FASTIGHET_SEED_BUDGETS,
  FASTIGHET_SEED_OCCUPANCIES,
  FASTIGHET_SEED_PROPERTIES,
  FASTIGHET_SEED_PROPERTY_OWNERS,
  FASTIGHET_SEED_SUPPLIERS,
} from '../utils/fastighetSeedData.ts';
import {
  canDeleteWorkOrder,
  canManageAbsences,
  canManageNews,
  requiresManagerApproval,
} from '../utils/permissions.ts';
import { ConflictError } from '../utils/conflictError.ts';
import { deriveUsername, scrubPlainBundle } from '../utils/vault.ts';
import {
  ensureDefaultProjectTemplates,
  extractTemplateChecklistsFromProject,
  instantiateTemplateChecklists,
} from '../utils/projectTemplates.ts';

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function emptyBundle(): BackupBundle {
  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    app: 'Lokalsamordning Vård & Omsorg',
    counts: {},
    data: {
      properties: [],
      projects: [],
      tasks: [],
      documents: [],
      meetings: [],
      templates: [],
      workorders: [],
      installations: [],
      passageInventory: [],
      equipment: [],
      boundaries: [],
      keys: [],
      occupancies: [],
      suppliers: [],
      propertyOwners: [],
      propertyManagers: [],
      checklistTemplates: [],
      purchases: [],
      budgets: [],
      plannedActions: [],
      propDocs: [],
      attachments: [],
      users: [],
      todos: [],
      news: [],
      absences: [],
      notifications: [],
      propertyLogs: [],
      outcome: {},
      moduleConfig: { modules: {}, labels: {}, guides: [] },
    },
  };
}

function sanitizeUserClient(user: AppUser): AppUser {
  const copy = { ...user } as AppUser & { losenHash?: string };
  delete copy.passwordHash;
  delete copy.passwordSalt;
  delete copy.losenHash;
  copy.username = deriveUsername(copy);
  copy.hasCredential = Boolean(user.hasCredential || (user.passwordHash && user.passwordSalt));
  return copy;
}

function rebuildManualOutcome(o: OutcomeData): OutcomeData {
  const rows = o.rows || [];
  const monthNames = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
  const monthSums = new Map<string, number>();
  let maxMonth = o.month || 1;
  for (const r of rows) {
    const m = Number((r.date || '').slice(5, 7)) || 1;
    if (m > maxMonth) maxMonth = m;
    const key = `${r.kind}:${m}`;
    monthSums.set(key, (monthSums.get(key) || 0) + (Number(r.sek) || 0));
  }
  const periods = [];
  for (let m = 1; m <= 12; m++) {
    const d = monthSums.get(`drift:${m}`) || 0;
    const iv = monthSums.get(`invest:${m}`) || 0;
    if (d !== 0) periods.push({ period: `${o.year}-${String(m).padStart(2, '0')}`, month: m, kind: 'drift' as const, sek: d });
    if (iv !== 0) periods.push({ period: `${o.year}-${String(m).padStart(2, '0')}`, month: m, kind: 'invest' as const, sek: iv });
  }
  const periodLabel = `Jan-${monthNames[Math.max(0, Math.min(11, maxMonth - 1))]}`;
  return {
    ...o,
    month: maxMonth,
    period: periodLabel,
    periods,
  };
}

class MemoryBundleDriver {
  private bundle: BackupBundle = emptyBundle();
  private graphLogs: M365LogEntry[] = [];

  loadBundle(bundle: BackupBundle): void {
    const b = cloneData(bundle);
    const d = b.data || {};
    this.bundle = {
      version: b.version || 3,
      exportedAt: b.exportedAt || new Date().toISOString(),
      app: b.app || 'Lokalsamordning Vård & Omsorg',
      counts: b.counts || {},
      data: {
        properties: d.properties || [],
        projects: d.projects || [],
        tasks: d.tasks || [],
        documents: d.documents || [],
        meetings: d.meetings || [],
        templates: d.templates || [],
        workorders: d.workorders || [],
        ...(() => {
          const inv = migrateLegacyInventory(d.installations || [], d.equipment || []);
          return { installations: inv.installations, equipment: inv.equipment };
        })(),
        passageInventory: d.passageInventory || [],
        boundaries: d.boundaries || [],
        keys: d.keys || [],
        occupancies: d.occupancies || [],
        suppliers: d.suppliers || [],
        propertyOwners: d.propertyOwners || [],
        propertyManagers: d.propertyManagers || [],
        checklistTemplates: d.checklistTemplates || [],
        purchases: d.purchases || [],
        budgets: d.budgets || [],
        plannedActions: d.plannedActions || [],
        propDocs: d.propDocs || [],
        attachments: d.attachments || [],
        users: d.users || [],
        todos: d.todos || [],
        news: d.news || [],
        absences: d.absences || [],
        notifications: d.notifications || [],
        propertyLogs: d.propertyLogs || [],
        outcome: d.outcome || {},
        moduleConfig: d.moduleConfig || { modules: {}, labels: {}, guides: [] },
        registers: normalizeRegisters(d.registers),
        depreciationMethod: d.depreciationMethod || 'linear',
      },
    };
    // Lokalmodellen: kostnadsställen på lokalen blir verksamheter, passage på lokalen tas bort
    const lokal = migrateLokalModel(this.bundle.data.properties || [], this.bundle.data.occupancies || []);
    this.bundle.data.properties = lokal.properties;
    this.bundle.data.occupancies = lokal.occupancies;
  }

  // --- Fastigheten är kärnan: flytta eller ta bort allt som hör till en fastighet ---
  private collectPropertyLinks(): PropertyLinked {
    const d = this.d();
    const r = this.regs();
    return {
      occupancies: d.occupancies || [],
      installations: d.installations || [],
      boundaries: d.boundaries || [],
      keys: d.keys || [],
      workorders: d.workorders || [],
      purchases: d.purchases || [],
      plannedActions: d.plannedActions || [],
      propDocs: d.propDocs || [],
      propertyLogs: d.propertyLogs || [],
      maintenances: r.maintenances,
      components: r.components,
      contracts: r.contracts,
      projects: d.projects || [],
      tasks: d.tasks || [],
      documents: d.documents || [],
      meetings: d.meetings || [],
      attachments: d.attachments || [],
    };
  }
  getPropertyLinkCounts(propertyId: string): PropertyLinkCounts {
    return countPropertyLinks(this.collectPropertyLinks(), propertyId);
  }
  removeProperty(propertyId: string, mode: PropertyRemovalMode, targetId: string | undefined, actor: string) {
    const d = this.d();
    const props = d.properties || [];
    const prop = props.find((p) => p.id === propertyId);
    if (!prop) throw new Error('Fastigheten hittades inte.');
    if (mode === 'move' && !props.some((p) => p.id === targetId)) throw new Error('Fastigheten att flytta till hittades inte.');
    const counts = this.getPropertyLinkCounts(propertyId);
    const res = removePropertyLinks(this.collectPropertyLinks(), propertyId, mode, targetId);
    const l = res.links;
    d.occupancies = l.occupancies;
    d.installations = l.installations;
    d.boundaries = l.boundaries;
    d.keys = l.keys;
    d.workorders = l.workorders;
    d.purchases = l.purchases;
    d.plannedActions = l.plannedActions;
    d.propDocs = l.propDocs;
    d.propertyLogs = l.propertyLogs;
    d.registers = { ...this.regs(), maintenances: l.maintenances, components: l.components || [], contracts: l.contracts };
    d.projects = l.projects;
    d.tasks = l.tasks;
    d.documents = l.documents;
    d.meetings = l.meetings;
    d.attachments = l.attachments;
    d.properties = props.filter((p) => p.id !== propertyId);
    if (mode === 'move' && targetId && res.moved > 0) {
      this.appendPropertyLog(targetId, actor, `${res.moved} poster flyttades hit från ${prop.name} när fastigheten togs bort`);
    }
    return { counts, moved: res.moved, deleted: res.deleted };
  }

  // --- Register: kontroller/underhåll, avtal & garantier, avskrivningsklasser ---
  private regs(): RegisterCollections {
    const d = this.d();
    if (!d.registers) d.registers = normalizeRegisters(undefined);
    d.registers = normalizeRegisters(d.registers);
    return d.registers as RegisterCollections;
  }
  getRegister<K extends RegisterKind>(kind: K): RegisterCollections[K] {
    return cloneData(this.regs()[kind]);
  }
  createRegisterItem<K extends RegisterKind>(kind: K, data: Record<string, unknown>, actor?: string) {
    const known = (this.d().properties || []).map((p) => p.id);
    if (kind === 'maintenances') assertPropertyExists(data.propertyId as string, known, 'Kontrollen');
    if (kind === 'components') {
      assertPropertyExists(data.propertyId as string, known, 'Komponenten');
      const errors = validateComponentInput(data);
      if (errors.length) throw new Error(errors.join(' '));
    }
    if (kind === 'contracts') {
      const ids = Array.isArray(data.propertyIds) ? (data.propertyIds as string[]) : [];
      if (ids.length === 0 || !ids.every((id) => known.includes(id))) {
        throw new Error('Avtalet måste höra till minst en befintlig fastighet.');
      }
    }
    const created = createInRegister(this.regs(), kind, data, actor);
    if (kind === 'contracts') this.checkExpiryNotifications();
    return cloneData(created);
  }
  updateRegisterItem<K extends RegisterKind>(kind: K, id: string, updates: Record<string, unknown>) {
    if (kind === 'components') {
      const known = (this.d().properties || []).map((p) => p.id);
      if (updates.propertyId !== undefined) {
        assertPropertyExists(updates.propertyId as string, known, 'Komponenten');
      }
      const errors = validateComponentInput(updates, { partial: true });
      if (errors.length) throw new Error(errors.join(' '));
      const current = this.regs().components.find((c) => c.id === id);
      if (!current) throw new Error('Posten hittades inte');
      if (
        typeof updates.expectedUpdatedAt === 'string' &&
        updates.expectedUpdatedAt &&
        current.updatedAt &&
        updates.expectedUpdatedAt !== current.updatedAt
      ) {
        throw new Error('Komponenten har ändrats av någon annan sedan den öppnades. Ladda om och försök igen.');
      }
      const { expectedUpdatedAt: _expected, ...rest } = updates;
      updates = rest;
    }
    const r = updateInRegister(this.regs(), kind, id, updates);
    if (!r) throw new Error('Posten hittades inte');
    if (kind === 'contracts') this.checkExpiryNotifications();
    return cloneData(r);
  }
  deleteRegisterItem(kind: RegisterKind, id: string): void {
    deleteFromRegister(this.regs(), kind, id);
  }
  getDepreciationMethod(): DepreciationMethod {
    return this.d().depreciationMethod || 'linear';
  }
  setDepreciationMethod(method: DepreciationMethod): DepreciationMethod {
    this.d().depreciationMethod = method;
    return method;
  }

  clear(): void {
    this.bundle = emptyBundle();
    this.graphLogs = [];
  }

  private d() {
    return this.bundle.data;
  }

  exportVaultBundle(): BackupBundle {
    const data = this.d();
    const out: BackupBundle = {
      version: 3,
      exportedAt: new Date().toISOString(),
      app: 'Lokalsamordning Vård & Omsorg',
      counts: {
        properties: (data.properties || []).length,
        projects: (data.projects || []).length,
        workorders: (data.workorders || []).length,
        installations: (data.installations || []).length,
        passageInventory: (data.passageInventory || []).length,
        equipment: (data.equipment || []).length,
        suppliers: (data.suppliers || []).length,
        propertyOwners: (data.propertyOwners || []).length,
        propertyManagers: (data.propertyManagers || []).length,
        boundaries: (data.boundaries || []).length,
        purchases: (data.purchases || []).length,
        plannedActions: (data.plannedActions || []).length,
        keys: (data.keys || []).length,
        propDocs: (data.propDocs || []).length,
        attachments: (data.attachments || []).length,
        users: (data.users || []).length,
        todos: (data.todos || []).length,
        news: (data.news || []).length,
        absences: (data.absences || []).length,
        contracts: (data.registers?.contracts || []).length,
        components: (data.registers?.components || []).length,
      },
      data: cloneData(data),
    };
    return out;
  }

  exportPlainBundle(): BackupBundle {
    return scrubPlainBundle(this.exportVaultBundle());
  }

  private appendPropertyLog(propertyId: string, by: string, text: string): void {
    const now = new Date();
    this.d().propertyLogs!.unshift({
      id: `plog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      propertyId,
      date: now.toISOString().slice(0, 10),
      time: now.toTimeString().slice(0, 5),
      by: by || 'Lokalsamordnare',
      text,
    });
  }

  private pushNotification(
    recipients: string[],
    text: string,
    ref?: { type: string; id: string },
    kind = 'info',
    by = 'Systemet',
    dedupeKey?: string,
  ): void {
    this.d().notifications ||= [];
    const date = new Date().toISOString().slice(0, 10);
    const unique = [...new Set(recipients.map((r) => r.trim()).filter(Boolean))];
    for (const to of unique) {
      this.d().notifications!.unshift({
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
    if (this.d().notifications!.length > 200) {
      this.d().notifications!.length = 200;
    }
  }

  private notifySubscribersOnKlart(wo: WorkOrder, actorName = 'Systemet'): void {
    const subs = wo.subscribers || [];
    if (!subs.length) return;
    const now = new Date().toISOString();
    const unnotified = subs.filter((s) => !s.notifiedAt);
    if (!unnotified.length) return;
    const summaryList = unnotified
      .map((s) => (s.name ? `${s.name} (${s.contact})` : s.contact))
      .join(', ');
    wo.subscribers = subs.map((s) => (s.notifiedAt ? s : { ...s, notifiedAt: now }));
    wo.logs.unshift({
      id: `log-sub-${Date.now()}`,
      at: now,
      by: actorName,
      kind: 'system',
      text: `Automatisk Klart-avisering skickad till ${unnotified.length} prenumerant(er): ${summaryList}.`,
    });
    const internalRecipients = unnotified.map((s) => s.name || s.contact).filter(Boolean);
    if (internalRecipients.length > 0) {
      this.pushNotification(
        internalRecipients,
        `Ärende ${wo.caseNo} (${wo.title}) är nu markerat som Klart.`,
        { type: 'workorder', id: wo.id },
        'workorder',
        actorName,
      );
    }
  }

  private applyProjectCostDelta(
    projectId: string,
    deltaSek: number,
    actorName = 'Lokalsamordnare',
    deviationComment?: string,
  ): void {
    const list = this.d().projects || [];
    const idx = list.findIndex((p) => p.id === projectId);
    if (idx === -1) return;
    const project = list[idx];
    const nextSpent = Math.max(0, (Number(project.spentTotalSek) || 0) + deltaSek);
    const overBudget = project.budgetTotalSek > 0 && nextSpent > project.budgetTotalSek;
    list[idx] = {
      ...project,
      spentTotalSek: nextSpent,
      ...(overBudget ? { managerApprovalRequired: true } : {}),
      ...(deviationComment?.trim() ? { budgetDeviationComment: deviationComment.trim() } : {}),
      logs: [
        {
          id: `plog-${Date.now()}`,
          at: new Date().toISOString(),
          by: actorName,
          kind: 'order',
          text: `Projektkostnad uppdaterad (${deltaSek >= 0 ? '+' : ''}${deltaSek.toLocaleString('sv-SE')} kr) → upparbetat ${nextSpent.toLocaleString('sv-SE')} kr${deviationComment?.trim() ? ` · Avvikelse: ${deviationComment.trim()}` : ''}`,
        },
        ...(project.logs || []),
      ],
      updatedAt: new Date().toISOString(),
    };
  }

  private notifyProjectLeaderOnChange(projectId: string, actorName: string, summary: string): void {
    const project = (this.d().projects || []).find((p) => p.id === projectId);
    if (!project?.projectLeader) return;
    const leader = project.projectLeader.trim();
    const actor = (actorName || '').trim();
    if (!leader || (actor && leader.toLowerCase() === actor.toLowerCase())) return;
    this.pushNotification(
      [leader],
      `Projekt ${project.projectNumber} (${project.name}): ${summary}`,
      { type: 'project', id: project.id },
      'project',
      actor || 'Kollega',
    );
  }

  checkExpiryNotifications(todayIso?: string): number {
    const recipients = (this.d().users || [])
      .filter((u) => u.active && ['admin', 'coordinator', 'manager'].includes(u.role))
      .map((u) => u.name);
    const alerts = collectExpiryNotifications({
      properties: this.d().properties || [],
      existingNotifications: this.d().notifications || [],
      recipients,
      todayIso,
      installations: this.d().installations || [],
      contracts: this.d().registers?.contracts || [],
      keys: this.d().keys || [],
      workorders: this.d().workorders || [],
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

  // Properties
  getProperties(): Property[] {
    return cloneData(this.d().properties || []);
  }
  getProperty(id: string): Property | undefined {
    const found = (this.d().properties || []).find((p) => p.id === id);
    return found ? cloneData(found) : undefined;
  }
  createProperty(data: Omit<Property, 'id' | 'createdAt' | 'updatedAt'>): Property {
    assertObjectNoAvailable(this.d().properties || [], data.objectNo);
    const now = new Date().toISOString();
    const created: Property = {
      ...data,
      id: `prop-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      createdAt: now,
      updatedAt: now,
    };
    this.d().properties!.push(created);
    this.checkExpiryNotifications();
    return cloneData(created);
  }
  updateProperty(id: string, updates: Partial<Property>, actor = 'Lokalsamordnare'): Property {
    const list = this.d().properties!;
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Fastighet hittades inte');
    const before = { ...list[idx] };
    const pureLock = isPureLockPatch(updates as Record<string, unknown>);
    const isUnlock = pureLock && updates.lockedBy === null;
    if (!isUnlock) {
      assertRecordNotLockedByOther(before, actor);
    }
    if (pureLock) {
      list[idx] = {
        ...before,
        lockedBy: updates.lockedBy ?? null,
        lockedAt: updates.lockedBy ? updates.lockedAt || new Date().toISOString() : null,
      };
      return cloneData(list[idx]);
    }

    const cleaned: Record<string, unknown> = { ...updates };
    const clearableOptionalKeys = [
      'landlord',
      'propertyManager',
      'propertyManagerEmail',
      'propertyManagerPhone',
      'noticeDeadline',
      'sbaNextCheck',
      'ovkNextCheck',
      'elevatorNextCheck',
      'apartmentsCount',
    ];
    for (const k of clearableOptionalKeys) {
      if (k in cleaned && (cleaned[k] === '' || cleaned[k] === null)) {
        cleaned[k] = undefined;
      }
    }
    if (typeof cleaned.objectNo === 'string' && !cleaned.objectNo.trim()) {
      delete cleaned.objectNo;
    }
    if (cleaned.objectNo !== undefined) {
      assertObjectNoAvailable(list, String(cleaned.objectNo), id);
    }
    const next: Property = {
      ...list[idx],
      ...(cleaned as Partial<Property>),
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
      lockedBy: null,
      lockedAt: null,
    };
    if (updates.totalAreaM2 !== undefined && updates.areaSqm === undefined) {
      next.areaSqm = updates.totalAreaM2;
    } else if (updates.areaSqm !== undefined && updates.totalAreaM2 === undefined) {
      next.totalAreaM2 = updates.areaSqm ?? 0;
    }
    if (cleaned.objectNo && updates.propertyCode === undefined) {
      next.propertyCode = String(cleaned.objectNo);
    }
    if (cleaned.objectNo && !updates.objectNoAuto) {
      delete next.objectNoAuto;
    }
    list[idx] = next;
    const changes = describePropertyChanges(before, list[idx]);
    if (changes.length > 0) {
      this.appendPropertyLog(id, actor, changes.join(' · '));
    }
    this.checkExpiryNotifications();
    return cloneData(list[idx]);
  }

  // Projects
  getProjects(filter?: { propertyId?: string; status?: string; projectType?: string }): Project[] {
    return cloneData(
      (this.d().projects || []).filter((p) => {
        if (filter?.propertyId && p.propertyId !== filter.propertyId) return false;
        if (filter?.status && p.status !== filter.status) return false;
        if (filter?.projectType && p.projectType !== filter.projectType) return false;
        return true;
      })
    );
  }
  getProject(id: string): Project | undefined {
    const found = (this.d().projects || []).find((p) => p.id === id);
    return found ? cloneData(found) : undefined;
  }
  createProject(data: Partial<Project> & { templateId?: string }): Project {
    const now = new Date().toISOString();
    const num = `PRJ-2026-${String((this.d().projects || []).length + 1).padStart(3, '0')}`;
    const created: Project = {
      id: `proj-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      propertyId: data.propertyId || '',
      projectNumber: data.projectNumber || num,
      name: data.name || 'Nytt projekt',
      description: data.description || '',
      projectType: data.projectType || 'Lokalanpassning',
      status: data.status || 'Planering',
      budgetTotalSek: data.budgetTotalSek || 0,
      spentTotalSek: data.spentTotalSek || 0,
      startDate: data.startDate || now.slice(0, 10),
      endDate: data.endDate || now.slice(0, 10),
      projectLeader: data.projectLeader || 'Lokalsamordnare',
      projectLeaderEmail: data.projectLeaderEmail || '',
      progressPercent: data.progressPercent ?? 0,
      milestones: data.milestones || [],
      propertyIds: data.propertyIds,
      needsAnalysis: data.needsAnalysis,
      verksamhetspaverkan: data.verksamhetspaverkan,
      supplierBids: data.supplierBids,
      acuteVisitSek: data.acuteVisitSek,
      acuteHourSek: data.acuteHourSek,
      warrantyEndDate: data.warrantyEndDate,
      serviceAgreementRef: data.serviceAgreementRef,
      followUp: data.followUp,
      needsAnalysisDetail: data.needsAnalysisDetail,
      changeLog: data.changeLog,
      checklists: data.checklists,
      createdAt: now,
      updatedAt: now,
    };
    this.d().projects!.unshift(created);
    if (data.templateId) {
      this.applyTemplateToProject(created.id, data.templateId);
    }
    return cloneData(created);
  }
  updateProject(
    id: string,
    updates: Partial<Project> & { expectedUpdatedAt?: string; forceOverwrite?: boolean },
    actorName = 'Lokalsamordnare',
  ): Project {
    const list = this.d().projects!;
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Projekt hittades inte');
    const prev = list[idx];
    const cleanUpdates = { ...updates };
    delete cleanUpdates.expectedUpdatedAt;
    delete cleanUpdates.forceOverwrite;
    const pureLock = isPureLockPatch(cleanUpdates as Record<string, unknown>);
    const isUnlock = pureLock && cleanUpdates.lockedBy === null;
    if (!isUnlock && !updates.forceOverwrite) {
      assertRecordNotLockedByOther(prev, actorName);
    }
    if (pureLock) {
      list[idx] = {
        ...prev,
        lockedBy: cleanUpdates.lockedBy ?? null,
        lockedAt: cleanUpdates.lockedBy ? cleanUpdates.lockedAt || new Date().toISOString() : null,
      };
      return cloneData(list[idx]);
    }
    if (
      updates.expectedUpdatedAt &&
      prev.updatedAt &&
      updates.expectedUpdatedAt !== prev.updatedAt &&
      !updates.forceOverwrite
    ) {
      throw new ConflictError('Projektet har ändrats av en annan användare sedan du öppnade det.', cloneData(prev));
    }

    const nextBudget = cleanUpdates.budgetTotalSek !== undefined ? Number(cleanUpdates.budgetTotalSek) || 0 : prev.budgetTotalSek;
    const nextSpent = cleanUpdates.spentTotalSek !== undefined ? Number(cleanUpdates.spentTotalSek) || 0 : prev.spentTotalSek;
    if (nextBudget > 0 && nextSpent > nextBudget) {
      cleanUpdates.managerApprovalRequired = true;
    }

    list[idx] = {
      ...prev,
      ...cleanUpdates,
      updatedAt: new Date().toISOString(),
      updatedBy: actorName,
      lockedBy: null,
      lockedAt: null,
    };
    const summaryParts: string[] = [];
    if (cleanUpdates.status && cleanUpdates.status !== prev.status) {
      summaryParts.push(`Status ändrad till ${cleanUpdates.status}`);
    }
    if (cleanUpdates.budgetTotalSek !== undefined && cleanUpdates.budgetTotalSek !== prev.budgetTotalSek) {
      summaryParts.push(`Budget ändrad till ${Number(cleanUpdates.budgetTotalSek).toLocaleString('sv-SE')} kr`);
    }
    if (cleanUpdates.spentTotalSek !== undefined && cleanUpdates.spentTotalSek !== prev.spentTotalSek) {
      summaryParts.push(`Upparbetat ändrat till ${Number(cleanUpdates.spentTotalSek).toLocaleString('sv-SE')} kr`);
    }
    this.notifyProjectLeaderOnChange(
      id,
      actorName,
      summaryParts.length ? summaryParts.join(', ') : 'Projektuppgifter uppdaterades.',
    );
    return cloneData(list[idx]);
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
    actorRole?: RoleKey,
  ): { workOrder: WorkOrder; project: Project } {
    const project = (this.d().projects || []).find((p) => p.id === projectId);
    if (!project) throw new Error('Projekt hittades inte');
    const prop = (this.d().properties || []).find((p) => p.id === project.propertyId);
    const amountSek = Math.max(0, Number(payload.amountSek) || 0);
    const projectedSpent = (Number(project.spentTotalSek) || 0) + amountSek;
    const exceedsBudget = project.budgetTotalSek > 0 && projectedSpent > project.budgetTotalSek;
    const exceedsRoleLimit = requiresManagerApproval(actorRole, amountSek);
    const comment = String(payload.budgetDeviationComment || '').trim();
    if ((exceedsBudget || exceedsRoleLimit) && !comment) {
      throw new Error('Avvikelsekommentar krävs när beställningen överskrider projektets budget eller din attestgräns.');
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
        kstl: payload.kstl?.trim() || resolveOccupancyAndKstl(this.d().occupancies || [], prop?.id || '', undefined, payload.kstl).kstl || DEFAULT_KSTL,
        supplierId: payload.supplierId || null,
        supplierName: payload.supplierName || '',
        costSek: amountSek,
        orderedBy: actorName,
        assignedTo: project.projectLeader || actorName,
        managerApprovalRequired: exceedsBudget || exceedsRoleLimit,
        budgetDeviationComment: comment || undefined,
        status: payload.supplierName ? 'Pågår' : 'Ny',
      },
      actorName,
    );
    if (payload.supplierName) {
      const realWo = (this.d().workorders || []).find((w) => w.id === wo.id);
      const sup = payload.supplierId ? (this.d().suppliers || []).find((s) => s.id === payload.supplierId) : undefined;
      if (realWo) {
        realWo.orders.unshift({
          id: `ord-${Date.now()}`,
          sentAt: new Date().toISOString(),
          supplierId: payload.supplierId || '',
          supplierName: payload.supplierName,
          supplierEmail: sup?.email || '',
          subject: `Projektbeställning ${project.projectNumber}: ${wo.title}`,
          body: wo.description || wo.title,
          estimatedCostSek: amountSek,
          kstl: wo.kstl,
          budgetDeviationComment: comment || undefined,
          supToken: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        });
      }
    }
    return { workOrder: this.getWorkOrders().find((w) => w.id === wo.id) || wo, project: this.getProject(projectId)! };
  }
  deleteProject(id: string): void {
    this.d().projects = (this.d().projects || []).filter((p) => p.id !== id);
    this.d().tasks = (this.d().tasks || []).filter((t) => t.projectId !== id);
    this.d().documents = (this.d().documents || []).filter((d) => d.projectId !== id);
    this.d().meetings = (this.d().meetings || []).filter((m) => m.projectId !== id);
  }

  // Tasks
  getTasks(projectId?: string): ProjectTask[] {
    const raw = this.d().tasks || [];
    const seen = new Set<string>();
    let mutated = false;
    const list = raw.map((t, idx) => {
      if (!t.id || seen.has(t.id)) {
        mutated = true;
        const nextId = `task-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
        seen.add(nextId);
        return { ...t, id: nextId };
      }
      seen.add(t.id);
      return t;
    });
    if (mutated) this.d().tasks = list;
    return cloneData(projectId ? list.filter((t) => t.projectId === projectId) : list);
  }
  createTask(data: Partial<ProjectTask>, actorName = 'Lokalsamordnare'): ProjectTask {
    const now = new Date().toISOString();
    const created: ProjectTask = {
      id: `task-${Date.now()}-${(this.d().tasks || []).length}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: data.projectId || '',
      title: data.title || 'Uppgift',
      description: data.description || '',
      status: data.status || 'Att göra',
      priority: data.priority || 'Medium',
      assignedTo: data.assignedTo || '',
      assignedToEmail: data.assignedToEmail || '',
      dueDate: data.dueDate || now.slice(0, 10),
      workorderId: data.workorderId ?? null,
      orderIndex: data.orderIndex ?? (this.d().tasks || []).length,
      createdAt: now,
      updatedAt: now,
    };
    this.d().tasks!.unshift(created);
    if (created.projectId) {
      this.notifyProjectLeaderOnChange(created.projectId, actorName, `Ny uppgift skapad: "${created.title}"`);
    }
    return cloneData(created);
  }
  updateTask(id: string, updates: Partial<ProjectTask>, actorName = 'Lokalsamordnare'): ProjectTask {
    const list = this.d().tasks!;
    const idx = list.findIndex((t) => t.id === id);
    if (idx === -1) throw new Error('Uppgift hittades inte');
    list[idx] = { ...list[idx], ...updates, updatedAt: new Date().toISOString() };
    if (list[idx].projectId) {
      this.notifyProjectLeaderOnChange(
        list[idx].projectId,
        actorName,
        `Uppgift "${list[idx].title}" uppdaterad (${list[idx].status})`,
      );
    }
    return cloneData(list[idx]);
  }
  deleteTask(id: string): void {
    this.d().tasks = (this.d().tasks || []).filter((t) => t.id !== id);
  }

  // Documents & Annotations
  getDocuments(projectId?: string): ProjectDocument[] {
    const raw = this.d().documents || [];
    const seen = new Set<string>();
    let mutated = false;
    const list = raw.map((d, idx) => {
      if (!d.id || seen.has(d.id)) {
        mutated = true;
        const nextId = `doc-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
        seen.add(nextId);
        return { ...d, id: nextId };
      }
      seen.add(d.id);
      return d;
    });
    if (mutated) this.d().documents = list;
    return cloneData(projectId ? list.filter((d) => d.projectId === projectId) : list);
  }
  getDocument(id: string): ProjectDocument | undefined {
    const f = (this.d().documents || []).find((d) => d.id === id);
    return f ? cloneData(f) : undefined;
  }
  createDocument(data: Partial<ProjectDocument>, actorName = 'Lokalsamordnare'): ProjectDocument {
    const created: ProjectDocument = {
      id: `doc-${Date.now()}-${(this.d().documents || []).length}-${Math.random().toString(36).slice(2, 6)}`,
      projectId: data.projectId || '',
      title: data.title || 'Dokument',
      documentType: data.documentType || 'Ritning (A/K/VVS/EL)',
      fileFormat: data.fileFormat || 'PDF',
      version: data.version || '1.0',
      fileSize: data.fileSize || '1,2 MB',
      fileUrl: data.fileUrl || '#',
      blueprintImageUrl: data.blueprintImageUrl,
      uploadedBy: data.uploadedBy || actorName || 'Lokalsamordnare',
      uploadedAt: new Date().toISOString(),
      notes: data.notes,
      annotations: data.annotations || [],
    };
    this.d().documents!.unshift(created);
    if (created.projectId) {
      this.notifyProjectLeaderOnChange(
        created.projectId,
        actorName || created.uploadedBy,
        `Nytt dokument/ritning "${created.title}" tillagd.`,
      );
    }
    return cloneData(created);
  }
  updateDocument(id: string, updates: Partial<ProjectDocument>): ProjectDocument {
    const list = this.d().documents!;
    const idx = list.findIndex((d) => d.id === id);
    if (idx === -1) throw new Error('Dokument hittades inte');
    list[idx] = { ...list[idx], ...updates };
    return cloneData(list[idx]);
  }
  deleteDocument(id: string): void {
    this.d().documents = (this.d().documents || []).filter((d) => d.id !== id);
  }
  getAnnotations(documentId: string): DrawingAnnotation[] {
    return cloneData(this.getDocument(documentId)?.annotations || []);
  }
  saveAnnotations(documentId: string, annotations: DrawingAnnotation[]): DrawingAnnotation[] {
    const list = this.d().documents!;
    const idx = list.findIndex((d) => d.id === documentId);
    if (idx === -1) throw new Error('Dokument hittades inte');
    list[idx].annotations = cloneData(annotations);
    return cloneData(annotations);
  }
  addAnnotation(documentId: string, annotation: Partial<DrawingAnnotation>): DrawingAnnotation {
    const doc = (this.d().documents || []).find((d) => d.id === documentId);
    if (!doc) throw new Error('Dokument hittades inte');
    const created: DrawingAnnotation = {
      ...(annotation as DrawingAnnotation),
      id: annotation.id || `ann-${Date.now()}`,
      documentId,
      createdAt: annotation.createdAt || new Date().toISOString(),
    };
    doc.annotations = [...(doc.annotations || []), created];
    return cloneData(created);
  }
  deleteAnnotation(documentId: string, annotationId: string): void {
    const doc = (this.d().documents || []).find((d) => d.id === documentId);
    if (!doc) return;
    doc.annotations = (doc.annotations || []).filter((a) => a.id !== annotationId);
  }

  // Meetings
  getMeetings(projectId?: string): ProjectMeeting[] {
    const list = this.d().meetings || [];
    return cloneData(projectId ? list.filter((m) => m.projectId === projectId) : list);
  }
  createMeeting(data: Partial<ProjectMeeting>): ProjectMeeting {
    const now = new Date().toISOString();
    const created: ProjectMeeting = {
      id: `meet-${Date.now()}`,
      projectId: data.projectId || '',
      title: data.title || 'Projektmöte',
      meetingDate: data.meetingDate || now.slice(0, 10),
      startTime: data.startTime || '09:00',
      endTime: data.endTime || '10:00',
      location: data.location || 'Teams',
      organizer: data.organizer || 'Lokalsamordnare',
      attendees: data.attendees || [],
      agenda: data.agenda || '',
      protocolSummary: data.protocolSummary || '',
      status: data.status || 'Planerat',
      actionItems: data.actionItems || [],
      createdAt: now,
      updatedAt: now,
    };
    this.d().meetings!.unshift(created);
    return cloneData(created);
  }
  updateMeeting(id: string, updates: Partial<ProjectMeeting>): ProjectMeeting {
    const list = this.d().meetings!;
    const idx = list.findIndex((m) => m.id === id);
    if (idx === -1) throw new Error('Möte hittades inte');
    list[idx] = { ...list[idx], ...updates, updatedAt: new Date().toISOString() };
    return cloneData(list[idx]);
  }
  convertActionToTask(meetingId: string, actionItemId: string, assignedTo?: string, dueDate?: string): ProjectTask {
    const meet = (this.d().meetings || []).find((m) => m.id === meetingId);
    if (!meet) throw new Error('Möte hittades inte');
    const item = meet.actionItems.find((a) => a.id === actionItemId);
    if (!item) throw new Error('Åtgärdspunkt hittades inte');
    const task = this.createTask({
      projectId: meet.projectId,
      title: item.description,
      assignedTo: assignedTo || item.assignedTo || '',
      dueDate: dueDate || item.dueDate || new Date().toISOString().slice(0, 10),
    });
    item.convertedToTaskId = task.id;
    return task;
  }

  // Graph stubs
  getGraphStatus() {
    const org = this.d().moduleConfig?.orgName || 'Lokalt läge';
    return { connected: false, tenantName: org, simulated: true, authenticatedUser: 'lokal' };
  }
  getGraphLogs(): M365LogEntry[] {
    return cloneData(this.graphLogs);
  }
  syncMeetingToOutlook(meetingId: string) {
    const meet = (this.d().meetings || []).find((m) => m.id === meetingId);
    const eventId = `evt-${Date.now()}`;
    if (meet) meet.outlookEventId = eventId;
    return { eventId, webLink: '#' };
  }
  notifyTeams(projectId: string, title: string, body: string) {
    const messageId = `msg-${Date.now()}`;
    this.graphLogs.unshift({
      id: messageId,
      timestamp: new Date().toISOString(),
      type: 'TEAMS_CHANNEL',
      action: title,
      target: projectId,
      status: 'SIMULATED',
      details: body,
    });
    return { messageId, timestamp: new Date().toISOString() };
  }

  // Templates
  getTemplates(): ProjectTemplate[] {
    return cloneData(this.d().templates || []);
  }
  createTemplate(data: Partial<ProjectTemplate>): ProjectTemplate {
    if (!this.d().templates) this.d().templates = [];
    const created: ProjectTemplate = {
      id: `tpl-${Date.now()}`,
      name: data.name || 'Ny mall',
      description: data.description || '',
      projectType: data.projectType || 'Lokalanpassning',
      estimatedDurationDays: data.estimatedDurationDays || 60,
      recommendedBudgetSek: data.recommendedBudgetSek || 0,
      phases: data.phases || [],
      tasks: data.tasks || [],
      standardDocuments: data.standardDocuments || [],
      checklists: data.checklists || [],
      createdBy: data.createdBy || 'Lokalsamordnare',
      createdAt: new Date().toISOString(),
    };
    this.d().templates!.unshift(created);
    return cloneData(created);
  }
  deleteTemplate(id: string): void {
    this.d().templates = (this.d().templates || []).filter((t) => t.id !== id);
  }
  saveProjectAsTemplate(projectId: string, data: { name: string; description: string; createdBy?: string }): ProjectTemplate {
    const p = this.getProject(projectId);
    const projTasks = this.getTasks(projectId);
    const startMs = p?.startDate ? new Date(p.startDate).getTime() : Date.now();
    const phases = (p?.milestones || []).map((m, idx) => ({
      id: `tp-${Date.now()}-${idx}`,
      title: m.title,
      dayOffset: Math.max(1, Math.round(((new Date(m.targetDate).getTime() || startMs) - startMs) / 86400000)) || (idx + 1) * 30,
      isCriticalPath: m.isCriticalPath,
    }));
    const tasks = projTasks.map((t, idx) => ({
      id: `tt-${Date.now()}-${idx}`,
      title: t.title,
      description: t.description,
      priority: t.priority,
      assignedRole: t.assignedTo || p?.projectLeader || 'Lokalsamordnare',
      dueDayOffset: (idx + 1) * 14,
    }));
    const checklists = extractTemplateChecklistsFromProject(p?.checklists);
    return this.createTemplate({
      name: data.name,
      description: data.description,
      projectType: p?.projectType || 'Lokalanpassning',
      recommendedBudgetSek: p?.budgetTotalSek || 0,
      phases,
      tasks,
      checklists,
      createdBy: data.createdBy,
    });
  }
  duplicateProject(
    projectId: string,
    options: {
      name: string;
      propertyId?: string;
      copyChecklists?: boolean;
      copyMilestones?: boolean;
      copyTasks?: boolean;
      copyContacts?: boolean;
    },
    actorName = 'Lokalsamordnare'
  ) {
    const source = (this.d().projects || []).find((p) => p.id === projectId);
    if (!source) throw new Error('Projekt hittades inte');
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const copiedChecklists =
      options.copyChecklists !== false
        ? (source.checklists || []).map((cl, cIdx) => ({
            id: `cl-${Date.now()}-${cIdx}-${Math.random().toString(36).slice(2, 5)}`,
            templateId: cl.templateId || null,
            name: cl.name,
            items: (cl.items || []).map((it, iIdx) => ({
              id: `cli-${Date.now()}-${cIdx}-${iIdx}-${Math.random().toString(36).slice(2, 5)}`,
              title: it.title,
              done: false,
              doneAt: null,
              doneBy: null,
              supplierId: it.supplierId ?? null,
              supplierName: it.supplierName ?? null,
              note: it.note,
            })),
            createdAt: now,
            updatedAt: now,
          }))
        : [];
    const copiedMilestones =
      options.copyMilestones !== false
        ? (source.milestones || []).map((m, idx) => ({
            id: `ms-${Date.now()}-${idx}`,
            projectId: '',
            title: m.title,
            targetDate: m.targetDate || today,
            completed: false,
            isCriticalPath: m.isCriticalPath,
          }))
        : [];
    const created = this.createProject({
      propertyId: options.propertyId || source.propertyId,
      name: options.name.trim(),
      description: source.description,
      projectLeader: source.projectLeader,
      projectLeaderEmail: source.projectLeaderEmail,
      projectType: source.projectType,
      status: 'Planering',
      budgetTotalSek: source.budgetTotalSek,
      spentTotalSek: 0,
      startDate: today,
      endDate: source.endDate >= today ? source.endDate : today,
      progressPercent: 0,
      contacts: options.copyContacts ? (source.contacts || []).map((c, idx) => ({ ...c, id: `pc-${Date.now()}-${idx}` })) : [],
      relocations: [],
      milestones: copiedMilestones,
      checklists: copiedChecklists,
      logs: [
        {
          id: `log-dup-${Date.now()}`,
          at: now,
          by: actorName,
          kind: 'system',
          text: `Projekt duplicerat från ${source.projectNumber} (${source.name}).`,
        },
      ],
    });
    const createdTasks =
      options.copyTasks !== false
        ? this.getTasks(source.id).map((t, idx) =>
            this.createTask({
              projectId: created.id,
              title: t.title,
              description: t.description,
              assignedTo: t.assignedTo,
              assignedToEmail: t.assignedToEmail,
              priority: t.priority,
              status: 'Att göra',
              dueDate: t.dueDate,
              orderIndex: idx,
            })
          )
        : [];
    return { project: cloneData(created), createdTasks };
  }
  applyTemplateToProject(projectId: string, templateId: string) {
    const proj = (this.d().projects || []).find((p) => p.id === projectId);
    const tpl = (this.d().templates || []).find((t) => t.id === templateId);
    if (!proj || !tpl) throw new Error('Projekt eller mall hittades inte');
    const baseStartMs = new Date(proj.startDate).getTime() || Date.now();
    const newMilestones = (tpl.phases || []).map((ph, idx) => ({
      id: `ms-${Date.now()}-${idx}`,
      projectId: proj.id,
      title: ph.title,
      targetDate: new Date(baseStartMs + ph.dayOffset * 86400000).toISOString().slice(0, 10),
      completed: false,
      isCriticalPath: ph.isCriticalPath,
    }));
    const newChecklists = instantiateTemplateChecklists(tpl.checklists, tpl.id);
    proj.milestones = [...(proj.milestones || []), ...newMilestones];
    proj.checklists = [...(proj.checklists || []), ...newChecklists];
    proj.updatedAt = new Date().toISOString();
    const createdTasks = (tpl.tasks || []).map((tt) =>
      this.createTask({ projectId, title: tt.title, description: tt.description, priority: tt.priority })
    );
    const createdDocuments = (tpl.standardDocuments || []).map((td) =>
      this.createDocument({ projectId, title: td.title, documentType: td.documentType })
    );
    return { project: cloneData(proj), createdTasks, createdDocuments };
  }

  // WorkOrders
  private ensureTrackToken(wo: WorkOrder): WorkOrder {
    if (!wo.customerTrackToken) {
      wo.customerTrackToken = generateCustomerTrackToken(wo.caseNo || wo.id);
    }
    return wo;
  }
  getWorkOrders(propertyId?: string): WorkOrder[] {
    const list = this.d().workorders || [];
    list.forEach((w) => this.ensureTrackToken(w));
    return cloneData(propertyId ? list.filter((w) => w.propertyId === propertyId) : list);
  }
  mergeArchivedWorkOrders(incoming: WorkOrder[]): number {
    if (!Array.isArray(incoming) || incoming.length === 0) return 0;
    const list = this.d().workorders || [];
    const idxByCase = new Map<string, number>();
    const idxById = new Map<string, number>();
    list.forEach((w, idx) => {
      if (w.caseNo) idxByCase.set(w.caseNo.trim().toLowerCase(), idx);
      if (w.id) idxById.set(w.id, idx);
    });
    let changed = 0;
    for (const item of incoming) {
      if (!item || typeof item !== 'object') continue;
      const caseKey = (item.caseNo || '').trim().toLowerCase();
      const existingIdx =
        (caseKey && idxByCase.has(caseKey) ? idxByCase.get(caseKey) : undefined) ??
        (item.id && idxById.has(item.id) ? idxById.get(item.id) : undefined);

      if (existingIdx !== undefined) {
        const existing = list[existingIdx];
        const isPrevSeedArchive =
          existing.source === 'reqs-arkiv-tvattad' ||
          existing.source === 'reqs-arkiv-tvattad-v2';
        const isNewerSeedArchive =
          item.source === 'reqs-arkiv-tvattad-v2' ||
          item.source === 'reqs-export-2026-12-09';
        if (isPrevSeedArchive && isNewerSeedArchive && existing.source !== item.source) {
          const copy = { ...item, id: existing.id };
          this.ensureTrackToken(copy);
          list[existingIdx] = copy;
          changed += 1;
        }
        continue;
      }

      const copy = { ...item };
      this.ensureTrackToken(copy);
      const nextIdx = list.length;
      list.push(copy);
      if (caseKey) idxByCase.set(caseKey, nextIdx);
      if (copy.id) idxById.set(copy.id, nextIdx);
      changed += 1;
    }
    this.d().workorders = list;
    return changed;
  }
  createWorkOrder(data: Partial<WorkOrder>, actorName = 'Lokalsamordnare'): WorkOrder {
    assertPropertyExists(data.propertyId, (this.d().properties || []).map((p) => p.id), 'Ärendet');
    const now = new Date().toISOString();
    const prop = (this.d().properties || []).find((p) => p.id === data.propertyId);
    const seq = (this.d().workorders || []).length + 101;
    const cat = data.faultCategory || 'Övrigt';
    const woOcc = resolveOccupancyAndKstl(this.d().occupancies || [], data.propertyId || '', data.occupancyId, data.kstl);
    const autoTo = resolveAutoAssignee(data.assignedTo, prop, this.d().users || []);
    const assigned = autoTo ?? (data.assignedTo || '');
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
            text: `Tilldelat ${assigned} automatiskt (regel för ${prop?.name || 'lokalen'}).`,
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
                      ? `Tilldelat ${assigned} automatiskt (regel för ${prop?.name || 'lokalen'}).`
                      : `Tilldelad till ${assigned} vid skapande.`,
                  },
                ]
              : []),
            {
              id: `log-${Date.now()}`,
              at: now,
              by: creator,
              kind: 'system' as const,
              text: `Ärende skapat (${data.status || 'Ny'}).`,
            },
          ];
    const initialSubs: WorkOrderSubscriber[] = Array.isArray(data.subscribers) ? [...data.subscribers] : [];
    const repContact = (data.reporterContact || data.reporterName || '').trim();
    if (repContact && !initialSubs.some((s) => s.contact.toLowerCase() === repContact.toLowerCase())) {
      initialSubs.push({ name: data.reporterName || '', contact: repContact });
    }
    const created: WorkOrder = {
      id: `wo-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      caseNo: data.caseNo || `ÄR-${now.slice(0, 4)}-${seq}`,
      propertyId: data.propertyId || '',
      ...(data.installationId ? { installationId: data.installationId } : {}),
      projectId: data.projectId || null,
      title: data.title || 'Nytt ärende',
      description: data.description || '',
      faultCategory: cat,
      priority: data.source === 'kundportal' ? 2 : data.priority || 2,
      internallyPrioritized: data.source === 'kundportal' ? false : data.internallyPrioritized ?? true,
      type: data.type || 'Felanmälan',
      intakeMode: data.intakeMode || 'felanmalan',
      triageAnswers: data.triageAnswers,
      firstLineChecklist: data.firstLineChecklist,
      orderSpec: data.orderSpec,
      status: autoTo && (!data.status || data.status === 'Ny') ? 'Tilldelad' : data.status || 'Ny',
      ...(autoTo || data.autoAssigned ? { autoAssigned: true } : {}),
      costResponsibility: data.costResponsibility || suggestCostResponsibility(cat),
      ...(woOcc.occupancyId ? { occupancyId: woOcc.occupancyId } : {}),
      kstl: data.customKstlReason ? data.kstl || DEFAULT_KSTL : woOcc.kstl || data.kstl || DEFAULT_KSTL,
      customKstlReason: data.customKstlReason,
      assignedTo: assigned,
      ...(Array.isArray(data.involved) && data.involved.length > 0 ? { involved: data.involved } : {}),
      orderedBy: data.orderedBy || creator,
      reporterName: data.reporterName,
      reporterContact: data.reporterContact,
      customerTrackToken: data.customerTrackToken || generateCustomerTrackToken(data.caseNo || `ÄR-${now.slice(0, 4)}-${seq}`),
      createdByUserId: data.createdByUserId,
      subscribers: initialSubs,
      supplierId: data.supplierId,
      supplierName: data.supplierName,
      dueDate: data.dueDate || now.slice(0, 10),
      eventDate: data.eventDate || now.slice(0, 10),
      room: data.room,
      floor: data.floor,
      ...(Array.isArray(data.timeLogs) && data.timeLogs.length > 0 ? { timeLogs: data.timeLogs } : {}),
      ...(data.activeTimer ? { activeTimer: data.activeTimer } : {}),
      ...(Array.isArray(data.partsUsed) && data.partsUsed.length > 0 ? { partsUsed: data.partsUsed } : {}),
      costSek: Number(data.costSek) || 0,
      budgetDeviationComment: data.budgetDeviationComment,
      managerApprovalRequired: data.managerApprovalRequired,
      managerApprovedBy: data.managerApprovedBy,
      checklist: data.checklist || [],
      logs: initialLogs,
      orders: data.orders || [],
      source: data.source || 'lokal',
      createdAt: now.slice(0, 10),
      updatedAt: now,
    };
    this.d().workorders!.unshift(created);
    if (created.projectId && created.costSek > 0 && created.costResponsibility !== 'landlord') {
      this.applyProjectCostDelta(created.projectId, created.costSek, creator, created.budgetDeviationComment);
      this.notifyProjectLeaderOnChange(
        created.projectId,
        creator,
        `Nytt projektärende ${created.caseNo}: ${created.title} (${created.costSek.toLocaleString('sv-SE')} kr)`,
      );
    }
    if (created.propertyId) this.appendPropertyLog(created.propertyId, creator, `Ärende ${created.caseNo} skapat: ${created.title}`);
    if (autoTo) {
      this.pushNotification(
        [autoTo],
        `Nytt ärende till dig: ${created.caseNo} ${created.title} (${prop?.name || ''})`,
        { type: 'workorder', id: created.id },
        'workorder',
        'Automatisk tilldelning'
      );
    }
    if (isFaultReportTodoSource(created.source)) {
      const targetUserIds = resolveFaultReportCollaboratorIds(this.d().users || []);
      const todoPayload = buildFaultReportTodoPayload(created, prop);
      for (const ownerUserId of targetUserIds) {
        this.createTodo({
          ...todoPayload,
          ownerUserId,
        });
      }
    }
    return cloneData(created);
  }
  updateWorkOrder(
    id: string,
    updates: Partial<WorkOrder> & { expectedUpdatedAt?: string; forceOverwrite?: boolean },
    actorName = 'Lokalsamordnare',
  ): WorkOrder {
    const list = this.d().workorders!;
    const idx = list.findIndex((w) => w.id === id);
    if (idx === -1) throw new Error('Ärende hittades inte');
    const prev = list[idx];
    if (prev.locked) {
      throw new Error('Ärendet är låst. En administratör måste låsa upp ärendet innan det kan ändras.');
    }
    const cleanUpdates = { ...updates };
    delete cleanUpdates.expectedUpdatedAt;
    delete cleanUpdates.forceOverwrite;
    if (cleanUpdates.priority !== undefined && cleanUpdates.internallyPrioritized === undefined) {
      cleanUpdates.internallyPrioritized = true;
    }
    const pureLock = isPureLockPatch(cleanUpdates as Record<string, unknown>);
    const isUnlock = pureLock && cleanUpdates.lockedBy === null;
    if (!isUnlock && !updates.forceOverwrite) {
      assertRecordNotLockedByOther(prev, actorName);
    }
    if (pureLock) {
      list[idx] = {
        ...prev,
        lockedBy: cleanUpdates.lockedBy ?? null,
        lockedAt: cleanUpdates.lockedBy ? cleanUpdates.lockedAt || new Date().toISOString() : null,
      };
      return cloneData(list[idx]);
    }
    if (
      updates.expectedUpdatedAt &&
      prev.updatedAt &&
      updates.expectedUpdatedAt !== prev.updatedAt &&
      !updates.forceOverwrite
    ) {
      throw new ConflictError('Ärendet har ändrats av en annan användare sedan du öppnade det.', cloneData(prev));
    }

    const now = new Date().toISOString();
    const nextLogs = buildWorkOrderChangeLogs(prev, cleanUpdates, actorName, now);
    const next: WorkOrder = {
      ...prev,
      ...cleanUpdates,
      logs: nextLogs,
      closedAt:
        cleanUpdates.status === 'Klart' || cleanUpdates.status === 'Stängd'
          ? prev.closedAt || now.slice(0, 10)
          : cleanUpdates.status
          ? null
          : prev.closedAt,
      updatedAt: now,
      updatedBy: actorName,
      lockedBy: null,
      lockedAt: null,
    };
    if (next.status === 'Klart' && prev.status !== 'Klart') {
      this.notifySubscribersOnKlart(next, actorName);
    }
    list[idx] = next;

    const prevProjCost = prev.projectId && prev.costResponsibility !== 'landlord' ? Number(prev.costSek) || 0 : 0;
    const nextProjCost = next.projectId && next.costResponsibility !== 'landlord' ? Number(next.costSek) || 0 : 0;
    if (prev.projectId && prev.projectId === next.projectId) {
      const delta = nextProjCost - prevProjCost;
      if (delta !== 0) {
        this.applyProjectCostDelta(next.projectId, delta, actorName, next.budgetDeviationComment);
        this.notifyProjectLeaderOnChange(
          next.projectId,
          actorName,
          `Kostnad på ${next.caseNo} ändrad (${nextProjCost.toLocaleString('sv-SE')} kr).`,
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
          `Ärende ${next.caseNo} (${nextProjCost.toLocaleString('sv-SE')} kr) kopplat till projektet.`,
        );
      }
    }

    if (cleanUpdates.assignedTo && cleanUpdates.assignedTo !== prev.assignedTo) {
      this.pushNotification(
        [cleanUpdates.assignedTo],
        `Ärende tilldelat dig: ${next.caseNo} ${next.title}`,
        { type: 'workorder', id: next.id },
        'workorder',
        actorName || 'Lokalsamordning',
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
          actorName || 'Lokalsamordning',
        );
      }
    }
    if (next.status === 'Klart' || next.status === 'Stängd') {
      next.waitingForVendor = false;
    }
    this.checkExpiryNotifications();
    return cloneData(this.ensureTrackToken(next));
  }
  addWorkOrderLog(
    id: string,
    by: string,
    text: string,
    options?: { visibility?: WorkOrderLogVisibility; setWaiting?: boolean },
  ): WorkOrder {
    const wo = (this.d().workorders || []).find((w) => w.id === id);
    if (!wo) throw new Error('Ärende hittades inte');
    const now = new Date().toISOString();
    const isCustomer = options?.visibility === 'customer';
    wo.logs.unshift({
      id: `log-${Date.now()}`,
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
    return cloneData(this.ensureTrackToken(wo));
  }
  getCustomerTrackPortal(token: string): CustomerTrackPortalData {
    const cleanToken = String(token || '').trim();
    const list = this.d().workorders || [];
    list.forEach((w) => this.ensureTrackToken(w));
    const wo = list.find((w) => w.customerTrackToken === cleanToken);
    if (!wo) throw new Error('Spårningslänken är ogiltig eller ärendet hittades inte.');
    const prop = (this.d().properties || []).find((p) => p.id === wo.propertyId);
    return cloneData(buildCustomerTrackView(wo, prop));
  }
  submitCustomerTrackReply(
    token: string,
    payload: { authorName?: string; message: string },
  ): CustomerTrackPortalData {
    const cleanToken = String(token || '').trim();
    const message = String(payload?.message || '').trim();
    if (!message) throw new Error('Meddelande krävs.');
    const list = this.d().workorders || [];
    list.forEach((w) => this.ensureTrackToken(w));
    const wo = list.find((w) => w.customerTrackToken === cleanToken);
    if (!wo) throw new Error('Spårningslänken är ogiltig.');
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
      new Set([wo.assignedTo, ...(wo.involved || [])].map((s) => (s || '').trim()).filter(Boolean)),
    );
    if (notifyTargets.length > 0) {
      const notifMsg = wasCompleted
        ? `Beställaren återöppnade ${wo.caseNo} (${wo.title}): "${message.slice(0, 90)}"`
        : `Nytt svar från beställare på ${wo.caseNo} (${wo.title}): "${message.slice(0, 90)}"`;
      this.pushNotification(notifyTargets, notifMsg, { type: 'workorder', id: wo.id }, 'workorder', author);
    }
    const prop = (this.d().properties || []).find((p) => p.id === wo.propertyId);
    return cloneData(buildCustomerTrackView(wo, prop));
  }
  sendWorkOrderSupplierOrder(
    id: string,
    order: Omit<WorkOrderSentOrder, 'id' | 'sentAt'>,
    actorName = 'Lokalsamordnare',
    actorRole?: RoleKey,
  ): WorkOrder {
    const wo = (this.d().workorders || []).find((w) => w.id === id);
    if (!wo) throw new Error('Ärende hittades inte');
    const prevCost = wo.costResponsibility !== 'landlord' ? Number(wo.costSek) || 0 : 0;
    const estCost = Number(order.estimatedCostSek) || 0;
    if (requiresManagerApproval(actorRole, estCost) && !String(order.budgetDeviationComment || '').trim()) {
      throw new Error('Avvikelsekommentar krävs när uppskattat beställningsbelopp överstiger din attestgräns.');
    }
    const now = new Date().toISOString();
    const entry: WorkOrderSentOrder = {
      ...order,
      id: `ord-${Date.now()}`,
      sentAt: now,
      supToken: order.supToken || `sup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    wo.orders.unshift(entry);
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
      wo.orderedBy = actorName || wo.assignedTo || 'Lokalsamordnare';
    }
    if (wo.status !== 'Klart' && wo.status !== 'Stängd' && wo.status !== 'Hos leverantör') {
      const prevStatus = wo.status;
      wo.status = 'Hos leverantör';
      wo.logs.unshift({
        id: `log-st-${Date.now()}`,
        at: now,
        by: actorName,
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
      by: actorName,
      kind: 'order',
      text: `Beställd av ${order.supplierName}${order.supplierEmail ? ` (${order.supplierEmail})` : ''}${extraParts.length ? ` · ${extraParts.join(', ')}` : ''}.`,
    });
    wo.updatedAt = now;
    if (wo.projectId) {
      const nextProjCost = wo.costResponsibility !== 'landlord' ? Number(wo.costSek) || 0 : 0;
      const delta = nextProjCost - prevCost;
      if (delta !== 0) {
        this.applyProjectCostDelta(wo.projectId, delta, actorName, order.budgetDeviationComment);
      }
      this.notifyProjectLeaderOnChange(
        wo.projectId,
        actorName,
        `Leverantörsbeställning till ${order.supplierName} (${effectiveCost.toLocaleString('sv-SE')} kr) på ${wo.caseNo}.`,
      );
    }
    return cloneData(wo);
  }
  findPortalDuplicates(params: {
    propertyId: string;
    floor?: string;
    faultCategory?: string;
    title?: string;
    description?: string;
  }): WorkOrder[] {
    return cloneData(
      findDuplicateWorkOrders({
        workorders: this.d().workorders || [],
        ...params,
      }),
    );
  }
  appendPortalWorkOrder(
    targetId: string,
    payload: {
      comment?: string;
      reporterName?: string;
      reporterContact?: string;
      attachments?: Array<{ fileName: string; mimeType: string; fileSizeBytes: number; dataUrl: string }>;
    },
  ): WorkOrder {
    const wo = (this.d().workorders || []).find((w) => w.id === targetId);
    if (!wo) throw new Error('Ärende hittades inte');
    if (wo.locked || wo.status === 'Stängd') {
      throw new Error('Ärendet är stängt eller låst och kan inte kompletteras.');
    }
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
          reporter,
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
        reporter,
      );
    }
    return cloneData(wo);
  }
  deleteWorkOrder(id: string, actorUser?: AppUser): void {
    if (actorUser && !canDeleteWorkOrder(actorUser)) {
      throw new Error(
        'Behörighet saknas för att radera ärenden (kräver Admin, Lokalsamordnare eller Dispatcher).',
      );
    }
    const existing = (this.d().workorders || []).find((w) => w.id === id);
    this.d().workorders = (this.d().workorders || []).filter((w) => w.id !== id);
    if (existing?.projectId && existing.costResponsibility !== 'landlord' && Number(existing.costSek) > 0) {
      this.applyProjectCostDelta(existing.projectId, -Number(existing.costSek), 'Systemet');
    }
  }
  batchWorkOrders(
    params: { action: 'status' | 'assign' | 'close' | 'merge' | 'archive' | 'unarchive'; ids: string[]; value?: string; targetId?: string },
    actorName = 'Lokalsamordnare',
  ): { updated: number; mergedTarget?: WorkOrder } {
    let updated = 0;
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const list = this.d().workorders || [];

    if (params.action === 'merge') {
      const target = list.find((w) => w.id === (params.targetId || params.ids[0]));
      if (!target) return { updated: 0 };
      const subs: WorkOrderSubscriber[] = [...(target.subscribers || [])];
      const tContact = (target.reporterContact || target.reporterName || target.orderedBy || '').trim();
      if (tContact && !subs.some((x) => x.contact.toLowerCase() === tContact.toLowerCase())) {
        subs.push({ name: target.reporterName || target.orderedBy || '', contact: tContact });
      }
      const sources = params.ids
        .filter((id) => id !== target.id)
        .map((id) => list.find((w) => w.id === id))
        .filter((w): w is WorkOrder => Boolean(w && !w.mergedInto));

      const existingLogIds = new Set((target.logs || []).map((l) => l.id));
      const existingChecklistIds = new Set((target.checklist || []).map((c) => c.id));
      const existingChecklistByText = new Map(
        (target.checklist || []).map((c) => [c.text.trim().toLowerCase(), c])
      );
      const existingOrderIds = new Set((target.orders || []).map((o) => o.id));
      const existingTimeLogIds = new Set((target.timeLogs || []).map((t) => t.id));
      const existingPartIds = new Set((target.partsUsed || []).map((p) => p.id));

      for (const s of sources) {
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

        const sNotes = (s.internalNotes || '').trim();
        const tNotes = (target.internalNotes || '').trim();
        if (sNotes && !tNotes.includes(sNotes)) {
          target.internalNotes = tNotes ? `${tNotes}\n[${s.caseNo}] ${sNotes}` : `[${s.caseNo}] ${sNotes}`;
        }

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

        const summaryLogId = `log-m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
        existingLogIds.add(summaryLogId);
        target.logs.push({
          id: summaryLogId,
          at: now,
          by: actorName,
          kind: 'comment',
          text: `Sammanslaget med ${s.caseNo}: ${s.title}${sDesc ? ` — ${sDesc}` : ''}`,
        });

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

        (this.d().attachments || []).forEach((att) => {
          if (att.scope === 'workorder' && att.parentId === s.id) {
            att.parentId = target.id;
          }
        });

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

      target.logs.sort((a, b) => (b.at || '').localeCompare(a.at || ''));
      target.subscribers = subs;
      target.updatedAt = now;
      return { updated, mergedTarget: cloneData(target) };
    }

    const idSet = new Set(params.ids);
    for (const wo of list) {
      if (!idSet.has(wo.id)) continue;
      if (params.action === 'archive') {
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
      if (params.action === 'unarchive') {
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
      if (params.action === 'status' && params.value) {
        const prevStatus = wo.status;
        if (prevStatus !== params.value) {
          wo.status = params.value as WorkOrder['status'];
          if (wo.status === 'Klart' || wo.status === 'Stängd') wo.closedAt = today;
          else wo.closedAt = null;
          wo.logs.unshift({
            id: `log-b-${Date.now()}-${updated}`,
            at: now,
            by: actorName,
            kind: 'status',
            fromValue: prevStatus,
            toValue: params.value,
            text: `Massuppdaterad status: ${prevStatus} → ${params.value}`,
          });
          if (wo.status === 'Klart') {
            this.notifySubscribersOnKlart(wo, actorName);
          }
          wo.updatedAt = now;
          updated++;
        }
      } else if (params.action === 'assign' && params.value) {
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
        wo.assignedTo = params.value;
        wo.logs.unshift({
          id: `log-b-${Date.now()}-${updated}`,
          at: now,
          by: actorName,
          kind: 'assign',
          fromValue: prevAssignee,
          toValue: params.value,
          text: `Tilldelad (massåtgärd): ${prevAssignee} → ${params.value}`,
        });
        wo.updatedAt = now;
        updated++;
      } else if (params.action === 'close') {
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
  cloneWorkOrder(id: string, actorName = 'Lokalsamordnare'): WorkOrder {
    const src = (this.d().workorders || []).find((w) => w.id === id);
    if (!src) throw new Error('Ärende hittades inte');
    const now = new Date().toISOString();
    return this.createWorkOrder(
      {
        ...cloneData(src),
        id: undefined,
        caseNo: undefined,
        status: 'Ny',
        closedAt: null,
        title: `${src.title} (kopia)`,
        logs: [
          {
            id: `log-${Date.now()}`,
            at: now,
            by: actorName,
            kind: 'system',
            text: `Klonat från ${src.caseNo}.`,
          },
        ],
      },
      actorName
    );
  }
  unlockWorkOrder(id: string, reason: string, actorName = 'Admin'): WorkOrder {
    const wo = (this.d().workorders || []).find((w) => w.id === id);
    if (!wo) throw new Error('Ärende hittades inte');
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
      id: `log-${Date.now() + 1}`,
      at: now,
      by: actorName,
      kind: 'system',
      text: `Upplåst av ${actorName}: ${reason}`,
    });
    wo.updatedAt = now;
    return cloneData(wo);
  }

  // Installations, Equipment, Boundaries, Keys, Occupancies
  getPassageInventory(): PassageAlarmInventoryItem[] {
    return cloneData(this.d().passageInventory || []);
  }
  setPassageInventory(items: PassageAlarmInventoryItem[]): PassageAlarmInventoryItem[] {
    this.d().passageInventory = cloneData(Array.isArray(items) ? items : []);
    return cloneData(this.d().passageInventory || []);
  }
  getInstallations(propertyId?: string): Installation[] {
    const list = this.d().installations || [];
    return cloneData(propertyId ? list.filter((i) => i.propertyId === propertyId) : list);
  }
  createInstallation(data: Omit<Installation, 'id'>): Installation {
    assertPropertyExists(data.propertyId, (this.d().properties || []).map((p) => p.id), 'Inventarien');
    const created: Installation = {
      ...data,
      assetTag: data.assetTag?.trim() || nextAssetTag(this.d().installations || []),
      id: `ins-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    };
    this.d().installations!.unshift(created);
    return cloneData(created);
  }
  updateInstallation(id: string, updates: Partial<Installation>): Installation {
    const list = this.d().installations!;
    const idx = list.findIndex((i) => i.id === id);
    if (idx === -1) throw new Error('System hittades inte');
    list[idx] = { ...list[idx], ...updates };
    return cloneData(list[idx]);
  }
  replaceInstallation(id: string, newData: Omit<Installation, 'id'>) {
    const prev = this.updateInstallation(id, { status: 'Utbytt', endDate: new Date().toISOString().slice(0, 10) });
    const replacement = this.createInstallation(newData);
    return { previous: prev, replacement };
  }

  getEquipment(propertyId?: string): EquipmentItem[] {
    const list = this.d().equipment || [];
    return cloneData(propertyId ? list.filter((e) => e.propertyId === propertyId) : list);
  }
  createEquipment(data: Omit<EquipmentItem, 'id' | 'history'>): EquipmentItem {
    const created: EquipmentItem = { ...data, id: `eq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, history: [] };
    // Utrustning lagras i inventarieregistret.
    const inv = migrateLegacyInventory(this.d().installations || [], [created]);
    this.d().installations = inv.installations;
    return cloneData(created);
  }
  updateEquipment(id: string, updates: Partial<EquipmentItem>): EquipmentItem {
    const list = this.d().equipment!;
    const idx = list.findIndex((e) => e.id === id);
    if (idx === -1) throw new Error('Utrustning hittades inte');
    list[idx] = { ...list[idx], ...updates };
    return cloneData(list[idx]);
  }

  getBoundaries(propertyId?: string): BoundaryRule[] {
    const list = this.d().boundaries || [];
    return cloneData(propertyId ? list.filter((b) => b.propertyId === propertyId) : list);
  }
  upsertBoundary(data: { propertyId: string; area: string; responsible: BoundaryRule['responsible']; note?: string; sourceDocumentId?: string; sourcePage?: number }): BoundaryRule {
    const list = this.d().boundaries!;
    const idx = list.findIndex((b) => b.propertyId === data.propertyId && b.area === data.area);
    const rec: BoundaryRule = {
      id: idx >= 0 ? list[idx].id : `bnd-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      ...data,
      updatedAt: new Date().toISOString(),
    };
    if (idx >= 0) list[idx] = rec;
    else list.push(rec);
    return cloneData(rec);
  }

  getKeys(propertyId?: string): KeyRecord[] {
    const list = this.d().keys || [];
    return cloneData(propertyId ? list.filter((k) => k.propertyId === propertyId) : list);
  }
  createKey(data: Omit<KeyRecord, 'id'>, actorName = 'Lokalsamordnare'): KeyRecord {
    const now = new Date().toISOString();
    const today = now.slice(0, 10);
    const issuedDate = data.issuedDate || today;
    const holderName = data.holderName || data.issuedTo || '';
    const base: KeyRecord = {
      ...data,
      id: `key-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      holderName,
      issuedTo: data.issuedTo || holderName,
      issuedDate,
      issuedAt: data.issuedAt || now,
      updatedAt: now,
      updatedBy: data.updatedBy || actorName,
      receipt: data.receipt || {
        token: `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      },
    };
    base.lifecycleStatus = resolveKeyLifecycleStatus(base, today);
    this.d().keys!.unshift(base);
    this.appendPropertyLog(
      base.propertyId,
      base.updatedBy || actorName,
      `${base.kind} ${base.keyNumber} utlämnad till ${base.holderName}${base.returnDueAt ? ` (återlämnas/spärras ${base.returnDueAt})` : ''}`
    );
    this.checkExpiryNotifications();
    return cloneData(base);
  }
  updateKey(id: string, updates: Partial<KeyRecord>, actorName = 'Lokalsamordnare'): KeyRecord {
    const list = this.d().keys!;
    const idx = list.findIndex((k) => k.id === id);
    if (idx === -1) throw new Error('Nyckel hittades inte');
    const now = new Date().toISOString();
    const merged: KeyRecord = {
      ...list[idx],
      ...updates,
      issuedTo: updates.issuedTo ?? updates.holderName ?? list[idx].issuedTo ?? list[idx].holderName,
      updatedAt: now,
      updatedBy: updates.updatedBy || actorName,
    };
    merged.lifecycleStatus = resolveKeyLifecycleStatus(merged, now.slice(0, 10));
    list[idx] = merged;
    this.checkExpiryNotifications();
    return cloneData(list[idx]);
  }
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
    },
    actorName = 'Lokalsamordnare'
  ): KeyRecord {
    const existing = (this.d().keys || []).find((k) => k.id === keyId);
    if (!existing) throw new Error('Nyckel hittades inte');
    const token = existing.receipt?.token || `rec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const now = new Date().toISOString();
    const hasPhoto = Boolean(photoReceipt?.url || photoReceipt?.blobId);
    const updated = this.updateKey(
      keyId,
      {
        receipt: {
          token,
          method,
          signedAt: method === 'screen' || hasPhoto ? now : existing.receipt?.signedAt || null,
          signedName:
            method === 'screen' || hasPhoto
              ? signedName || existing.holderName
              : existing.receipt?.signedName || '',
          signatureDataUrl:
            method === 'screen'
              ? signatureDataUrl || existing.receipt?.signatureDataUrl
              : existing.receipt?.signatureDataUrl,
          photoReceiptType: photoReceipt?.type || existing.receipt?.photoReceiptType,
          photoReceiptUrl: photoReceipt?.url ?? existing.receipt?.photoReceiptUrl,
          photoReceiptBlobId: photoReceipt?.blobId ?? existing.receipt?.photoReceiptBlobId,
          photoReceiptName: photoReceipt?.name ?? existing.receipt?.photoReceiptName,
        },
      },
      actorName
    );
    if (method === 'screen' || hasPhoto) {
      this.appendPropertyLog(
        existing.propertyId,
        updated.receipt?.signedName || existing.holderName,
        `Nyckelkvittens registrerad för ${existing.keyNumber}`
      );
    }
    return updated;
  }
  getReceiptByToken(token: string) {
    const key = (this.d().keys || []).find((k) => k.receipt?.token === token);
    if (!key) throw new Error('Ogiltig kvittenslänk');
    const prop = (this.d().properties || []).find((p) => p.id === key.propertyId);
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
    const list = this.d().keys || [];
    const idx = list.findIndex((k) => k.receipt?.token === token);
    if (idx === -1) throw new Error('Ogiltig kvittenslänk');
    const key = list[idx];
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
    this.appendPropertyLog(
      key.propertyId,
      key.receipt.signedName || key.holderName,
      `Nyckelkvittens signerad digitalt för ${key.keyNumber}`
    );
    return this.getReceiptByToken(token);
  }

  // Attachments (Mappar & Versioner)
  getAttachments(scope?: WorkspaceAttachmentScope, parentId?: string): WorkspaceAttachment[] {
    const list = this.d().attachments || [];
    return cloneData(
      list.filter((a) => {
        if (scope && a.scope !== scope) return false;
        if (parentId && a.parentId !== parentId) return false;
        return true;
      })
    );
  }
  createAttachment(data: Partial<WorkspaceAttachment>, actorName = 'Lokalsamordnare'): WorkspaceAttachment {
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
      folderPath,
      isFolder,
      title,
      fileName,
      mimeType,
      fileSizeBytes,
      version,
      type: storageType,
      url: isFolder ? undefined : data.url,
      blobId: isFolder ? undefined : data.blobId,
      versions: isFolder
        ? []
        : data.versions && data.versions.length > 0
        ? cloneData(data.versions)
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
    this.d().attachments ||= [];
    this.d().attachments!.unshift(created);
    if (created.scope === 'project' && created.parentId && !created.isFolder) {
      this.notifyProjectLeaderOnChange(
        created.parentId,
        actorName || uploadedBy,
        `Ny projektbilaga "${created.title}" uppladdad.`,
      );
    }
    return cloneData(created);
  }
  updateAttachment(id: string, updates: Partial<WorkspaceAttachment>): WorkspaceAttachment {
    const list = this.d().attachments ||= [];
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Fil eller mapp hittades inte');
    list[idx] = {
      ...list[idx],
      ...updates,
      folderPath: updates.folderPath !== undefined ? normalizeFolderPath(updates.folderPath) : list[idx].folderPath,
    };
    return cloneData(list[idx]);
  }
  addAttachmentVersion(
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
    },
    actorName = 'Lokalsamordnare'
  ): WorkspaceAttachment {
    const list = this.d().attachments ||= [];
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Fil hittades inte');
    const prev = list[idx];
    if (prev.isFolder) return cloneData(prev);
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
              type: prev.type,
              url: prev.url,
              blobId: prev.blobId,
              dataUrl: prev.dataUrl,
              notes: prev.notes,
            },
          ];
    const nextVer = nextAttachmentVersion(prev.version);
    const nextFileName = String(payload.fileName || prev.fileName).trim();
    const nextMime = String(payload.mimeType || prev.mimeType || 'application/octet-stream');
    const nextSize = payload.fileSizeBytes !== undefined ? Number(payload.fileSizeBytes) || 0 : prev.fileSizeBytes;
    const nextType = payload.type || prev.type || (payload.url ? 'link' : 'embedded');
    const nextUrl = payload.url !== undefined ? payload.url : prev.url;
    const nextBlobId = payload.blobId !== undefined ? payload.blobId : prev.blobId;
    const nextDataUrl = payload.dataUrl !== undefined ? payload.dataUrl : prev.dataUrl;
    const updated: WorkspaceAttachment = {
      ...prev,
      fileName: nextFileName,
      title: prev.title || nextFileName,
      mimeType: nextMime,
      fileSizeBytes: nextSize,
      version: nextVer,
      type: nextType,
      url: nextUrl,
      blobId: nextBlobId,
      dataUrl: nextDataUrl,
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
          type: nextType,
          url: nextUrl,
          blobId: nextBlobId,
          dataUrl: nextDataUrl,
          notes: payload.notes,
        },
        ...existingVersions,
      ],
    };
    list[idx] = updated;
    return cloneData(updated);
  }
  deleteAttachment(id: string): void {
    const list = this.d().attachments || [];
    const target = list.find((a) => a.id === id);
    if (!target) return;
    if (target.isFolder) {
      const folderFullPath =
        target.folderPath === '/' ? `/${target.title}` : `${target.folderPath}/${target.title}`;
      this.d().attachments = list.filter((a) => {
        if (a.id === id) return false;
        if (a.scope === target.scope && a.parentId === target.parentId) {
          if (a.folderPath === folderFullPath || a.folderPath.startsWith(`${folderFullPath}/`)) {
            return false;
          }
        }
        return true;
      });
      return;
    }
    this.d().attachments = list.filter((a) => a.id !== id);
  }

  getOccupancies(propertyId?: string): Occupancy[] {
    const list = this.d().occupancies || [];
    return cloneData(propertyId ? list.filter((o) => o.propertyId === propertyId) : list);
  }
  createOccupancy(data: Omit<Occupancy, 'id'>): Occupancy {
    if (!(this.d().properties || []).some((p) => p.id === data.propertyId)) {
      throw new Error('Verksamheten måste höra till en befintlig lokal.');
    }
    const name = String(data.name || '').trim();
    if (!name) throw new Error('Verksamheten behöver ett namn.');
    assertKstlAvailable(this.d().occupancies || [], { ...data, name });
    const ccs = occupancyCostCenters({ ...data, name });
    const created: Occupancy = {
      ...data,
      name,
      kstl: ccs[0]?.code || undefined,
      costCenters: ccs,
      id: `occ-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    };
    this.d().occupancies!.push(created);
    return cloneData(created);
  }
  updateOccupancy(id: string, updates: Partial<Occupancy>, actor = 'Lokalsamordnare'): Occupancy {
    const list = this.d().occupancies!;
    const idx = list.findIndex((o) => o.id === id);
    if (idx === -1) throw new Error('Verksamheten hittades inte');
    const prev = list[idx];
    const pureLock = isPureLockPatch(updates as Record<string, unknown>);
    const isUnlock = pureLock && updates.lockedBy === null;
    if (!isUnlock) {
      assertRecordNotLockedByOther(prev, actor);
    }
    if (pureLock) {
      list[idx] = {
        ...prev,
        lockedBy: updates.lockedBy ?? null,
        lockedAt: updates.lockedBy ? updates.lockedAt || new Date().toISOString() : null,
      };
      return cloneData(list[idx]);
    }
    const { id: _id, propertyId: _pid, ...rest } = updates;
    const name = rest.name !== undefined ? String(rest.name).trim() : prev.name;
    if (!name) throw new Error('Verksamheten behöver ett namn.');
    const nowIso = new Date().toISOString();
    const merged: Occupancy = {
      ...prev,
      ...rest,
      name,
      updatedAt: nowIso,
      updatedBy: actor,
      lockedBy: null,
      lockedAt: null,
    };
    if (rest.kstl !== undefined || rest.costCenters !== undefined) {
      assertKstlAvailable(list, merged, id);
      const ccs = occupancyCostCenters(merged);
      merged.costCenters = ccs;
      merged.kstl = ccs[0]?.code || undefined;
    }
    const today = nowIso.slice(0, 10);
    merged.history = [
      { date: today, text: rest.endDate && !prev.endDate ? 'Verksamheten avslutades' : 'Verksamheten uppdaterades' },
      ...(prev.history || []),
    ];
    list[idx] = merged;
    return cloneData(merged);
  }
  deleteOccupancy(id: string): void {
    const list = this.d().occupancies || [];
    const idx = list.findIndex((o) => o.id === id);
    if (idx === -1) return;
    const removed = list[idx];
    list.splice(idx, 1);
    this.d().propertyLogs = this.d().propertyLogs || [];
    const now = new Date();
    this.d().propertyLogs!.unshift({
      id: `plog-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      propertyId: removed.propertyId,
      date: now.toISOString().slice(0, 10),
      time: now.toTimeString().slice(0, 5),
      by: 'Öppen användare',
      text: `Verksamhet borttagen: "${removed.name}"${removed.kstl ? ` (KSTL ${removed.kstl})` : ''}`,
    });
  }

  // Suppliers, Purchases, Budget
  getSuppliers(): Supplier[] {
    return cloneData(this.d().suppliers || []);
  }
  createSupplier(data: Omit<Supplier, 'id'>): Supplier {
    const created: Supplier = { ...data, id: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` };
    this.d().suppliers!.unshift(created);
    return cloneData(created);
  }
  updateSupplier(id: string, updates: Partial<Supplier>): Supplier {
    const list = this.d().suppliers!;
    const idx = list.findIndex((s) => s.id === id);
    if (idx === -1) throw new Error('Leverantör hittades inte');
    list[idx] = { ...list[idx], ...updates };
    return cloneData(list[idx]);
  }

  // Property Owners (Fastighetsägare)
  getPropertyOwners(): PropertyOwner[] {
    return cloneData(this.d().propertyOwners || []);
  }
  createPropertyOwner(data: Omit<PropertyOwner, 'id'>): PropertyOwner {
    if (!this.d().propertyOwners) this.d().propertyOwners = [];
    const created: PropertyOwner = {
      ...data,
      id: `owner-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      updatedAt: new Date().toISOString(),
    };
    this.d().propertyOwners!.unshift(created);
    return cloneData(created);
  }
  updatePropertyOwner(id: string, updates: Partial<PropertyOwner>): PropertyOwner {
    const list = this.d().propertyOwners || [];
    const idx = list.findIndex((o) => o.id === id);
    if (idx === -1) throw new Error('Fastighetsägare hittades inte');
    list[idx] = { ...list[idx], ...updates, updatedAt: new Date().toISOString() };
    return cloneData(list[idx]);
  }
  deletePropertyOwner(id: string): void {
    const list = this.d().propertyOwners || [];
    this.d().propertyOwners = list.filter((o) => o.id !== id);
  }

  getPurchases(year?: number): PurchaseItem[] {
    return cloneData(
      deriveAllPurchases({
        year,
        projects: this.d().projects || [],
        workorders: this.d().workorders || [],
        properties: this.d().properties || [],
        manualPurchases: this.d().purchases || [],
      }),
    );
  }
  createPurchase(data: Partial<PurchaseItem>): PurchaseItem {
    const created: PurchaseItem = {
      id: `pur-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      year: data.year || 2026,
      date: data.date || new Date().toISOString().slice(0, 10),
      propertyId: data.propertyId || undefined,
      occupancyId: data.occupancyId || undefined,
      kstl: data.kstl || undefined,
      orderedBy: data.orderedBy || 'Lokalsamordnare',
      verksamhet: data.verksamhet || '',
      what: data.what || 'Beställning',
      supplier: data.supplier || '',
      isNew: Boolean(data.isNew),
      singleInvoice: Boolean(data.singleInvoice),
      category: data.category || 'drift',
      categoryManual: data.categoryManual,
      amountSek: Number(data.amountSek) || 0,
      status: data.status || 'Beställt',
      projectStatus: data.projectStatus,
      source: data.source || 'manual',
      refId: data.refId,
      caseNo: data.caseNo,
      diaryNo: data.diaryNo,
      deliveryDate: data.deliveryDate,
      comment: data.comment,
    };
    this.d().purchases!.unshift(created);
    return cloneData(created);
  }
  updatePurchase(id: string, updates: Partial<PurchaseItem>, actor = 'Lokalsamordnare'): PurchaseItem {
    const list = this.d().purchases!;
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Beställningsrad hittades inte');
    const prev = list[idx];
    const pureLock = isPureLockPatch(updates as Record<string, unknown>);
    const isUnlock = pureLock && updates.lockedBy === null;
    if (!isUnlock) {
      assertRecordNotLockedByOther(prev, actor);
    }
    if (pureLock) {
      list[idx] = {
        ...prev,
        lockedBy: updates.lockedBy ?? null,
        lockedAt: updates.lockedBy ? updates.lockedAt || new Date().toISOString() : null,
      };
      return cloneData(list[idx]);
    }
    list[idx] = {
      ...prev,
      ...updates,
      updatedAt: new Date().toISOString(),
      updatedBy: actor,
      lockedBy: null,
      lockedAt: null,
    };
    return cloneData(list[idx]);
  }
  deletePurchase(id: string): void {
    this.d().purchases = (this.d().purchases || []).filter((p) => p.id !== id);
  }

  getBudget(year: number): AnnualBudget {
    const found = (this.d().budgets || []).find((b) => b.year === year);
    return found ? cloneData(found) : { year, driftBudgetSek: 0, investBudgetSek: 0 };
  }
  updateBudget(year: number, updates: Partial<AnnualBudget>): AnnualBudget {
    const list = this.d().budgets!;
    const idx = list.findIndex((b) => b.year === year);
    const next: AnnualBudget = {
      ...(idx >= 0 ? list[idx] : { year, driftBudgetSek: 0, investBudgetSek: 0 }),
      ...updates,
      year,
    };
    if (idx >= 0) list[idx] = next;
    else list.push(next);
    return cloneData(next);
  }

  // Årshjul
  getPlannedActions(year?: number): PlannedAction[] {
    const list = this.d().plannedActions || [];
    return cloneData(year ? list.filter((a) => a.year === year) : list);
  }
  createPlannedAction(data: Omit<PlannedAction, 'id'>): PlannedAction {
    const created: PlannedAction = { ...data, id: `pa-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` };
    this.d().plannedActions!.push(created);
    return cloneData(created);
  }
  updatePlannedAction(id: string, updates: Partial<PlannedAction>): PlannedAction {
    const list = this.d().plannedActions!;
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Åtgärd hittades inte');
    list[idx] = { ...list[idx], ...updates };
    return cloneData(list[idx]);
  }
  deletePlannedAction(id: string): void {
    this.d().plannedActions = (this.d().plannedActions || []).filter((a) => a.id !== id);
  }
  createWorkOrderFromPlannedAction(id: string) {
    const pa = (this.d().plannedActions || []).find((a) => a.id === id);
    if (!pa) throw new Error('Åtgärd hittades inte');
    if (pa.woId) throw new Error('Kontrollen har redan ett ärende.');
    const property = pa.propertyId ? this.getProperty(pa.propertyId) : undefined;
    if (!property || property.archived) {
      throw new Error('Kontrollen måste vara kopplad till en aktiv lokal innan ett ärende kan skapas.');
    }
    const monthStr = String(pa.month).padStart(2, '0');
    const workOrder = this.createWorkOrder({
      propertyId: property.id,
      projectId: pa.projectId ?? null,
      title: pa.title,
      description: pa.note || `Skapad från årshjul (${pa.category})`,
      faultCategory: 'Övrigt',
      type: 'Planerat underhåll',
      assignedTo: pa.responsible,
      dueDate: `${pa.year}-${monthStr}-28`,
      source: 'årshjul',
    });
    pa.status = 'Pågår';
    pa.woId = workOrder.id;
    return { action: cloneData(pa), workOrder };
  }

  // Module Config
  getModuleConfig(): ModuleConfig {
    const cur = this.d().moduleConfig || { modules: {}, labels: {}, guides: [] };
    this.d().moduleConfig = cur;
    return cloneData(cur);
  }
  updateModuleConfig(updates: Partial<ModuleConfig>): ModuleConfig {
    const cur = this.d().moduleConfig || { modules: {}, labels: {} };
    this.d().moduleConfig = {
      ...cur,
      modules: updates.modules !== undefined ? updates.modules : cur.modules || {},
      labels: updates.labels !== undefined ? updates.labels : cur.labels || {},
      ...(updates.orgName !== undefined ? { orgName: updates.orgName } : {}),
      ...(updates.orgShortName !== undefined ? { orgShortName: updates.orgShortName } : {}),
      ...(updates.orgCity !== undefined ? { orgCity: updates.orgCity } : {}),
      ...(updates.orgWebsite !== undefined ? { orgWebsite: updates.orgWebsite } : {}),
      ...(updates.orgDefaultKstl !== undefined ? { orgDefaultKstl: updates.orgDefaultKstl } : {}),
      ...(updates.customLists !== undefined
        ? { customLists: { ...(cur.customLists || {}), ...updates.customLists } }
        : {}),
      ...(updates.guides !== undefined ? { guides: updates.guides } : {}),
      ...(updates.presentation !== undefined ? { presentation: sanitizePresentationConfig(updates.presentation) } : {}),
      ...(updates.aiState !== undefined ? { aiState: sanitizeAiState(updates.aiState) } : {}),
      ...(updates.setup !== undefined ? { setup: updates.setup } : {}),
      ...(updates.bugReports !== undefined ? { bugReports: updates.bugReports } : {}),
      ...(updates.bugReportSettings !== undefined ? { bugReportSettings: updates.bugReportSettings } : {}),
      ...(updates.maintenance !== undefined ? { maintenance: sanitizeMaintenanceConfig(updates.maintenance) } : {}),
      updatedAt: new Date().toISOString(),
    };
    return this.getModuleConfig();
  }

  // Restore & Public Grunddata & Imports
  restoreBackup(bundle: BackupBundle, selectedModules: string[], keepAuth = true) {
    const mods = new Set(selectedModules.length ? selectedModules : ['all']);
    const all = mods.has('all');
    const incoming = bundle?.data || {};
    const cur = this.d();
    if ((all || mods.has('properties')) && Array.isArray(incoming.properties)) cur.properties = cloneData(incoming.properties);
    if ((all || mods.has('properties')) && Array.isArray(incoming.boundaries)) cur.boundaries = cloneData(incoming.boundaries);
    if ((all || mods.has('properties') || mods.has('occupancies')) && Array.isArray(incoming.occupancies)) cur.occupancies = cloneData(incoming.occupancies);
    if ((all || mods.has('properties')) && Array.isArray(incoming.propDocs)) cur.propDocs = cloneData(incoming.propDocs);
    if ((all || mods.has('properties')) && Array.isArray(incoming.propertyLogs)) cur.propertyLogs = cloneData(incoming.propertyLogs);
    if ((all || mods.has('projects')) && Array.isArray(incoming.projects)) cur.projects = cloneData(incoming.projects);
    if ((all || mods.has('projects')) && Array.isArray(incoming.tasks)) cur.tasks = cloneData(incoming.tasks);
    if ((all || mods.has('projects')) && Array.isArray(incoming.documents)) cur.documents = cloneData(incoming.documents);
    if ((all || mods.has('projects')) && Array.isArray(incoming.meetings)) cur.meetings = cloneData(incoming.meetings);
    if ((all || mods.has('projects')) && Array.isArray(incoming.templates)) cur.templates = cloneData(incoming.templates);
    if ((all || mods.has('properties')) && Array.isArray(incoming.propertyOwners)) cur.propertyOwners = cloneData(incoming.propertyOwners);
    if ((all || mods.has('properties')) && Array.isArray(incoming.propertyManagers)) cur.propertyManagers = cloneData(incoming.propertyManagers);
    if ((all || mods.has('projects')) && Array.isArray(incoming.checklistTemplates)) cur.checklistTemplates = cloneData(incoming.checklistTemplates);
    if ((all || mods.has('workorders')) && Array.isArray(incoming.workorders)) cur.workorders = cloneData(incoming.workorders);
    if ((all || mods.has('passage')) && Array.isArray(incoming.installations)) cur.installations = cloneData(incoming.installations);
    if ((all || mods.has('passage') || mods.has('passageInventory')) && Array.isArray(incoming.passageInventory)) cur.passageInventory = cloneData(incoming.passageInventory);
    if ((all || mods.has('properties') || mods.has('passage')) && Array.isArray(incoming.equipment)) cur.equipment = cloneData(incoming.equipment);
    if ((all || mods.has('properties') || mods.has('passage')) && Array.isArray(incoming.keys)) cur.keys = cloneData(incoming.keys);
    if ((all || mods.has('economy')) && Array.isArray(incoming.suppliers)) cur.suppliers = cloneData(incoming.suppliers);
    if ((all || mods.has('economy') || mods.has('purchases')) && Array.isArray(incoming.purchases)) cur.purchases = cloneData(incoming.purchases);
    if ((all || mods.has('economy')) && Array.isArray(incoming.budgets)) cur.budgets = cloneData(incoming.budgets);
    if ((all || mods.has('economy')) && incoming.outcome) cur.outcome = cloneData(incoming.outcome);
    if ((all || mods.has('annual')) && Array.isArray(incoming.plannedActions)) cur.plannedActions = cloneData(incoming.plannedActions);
    if (all && Array.isArray(incoming.news)) cur.news = cloneData(incoming.news);
    if (all && Array.isArray(incoming.absences)) cur.absences = cloneData(incoming.absences);
    if (all && Array.isArray(incoming.notifications)) cur.notifications = cloneData(incoming.notifications);
    if (all && Array.isArray(incoming.todos)) cur.todos = cloneData(incoming.todos);
    if ((all || mods.has('moduleConfig')) && incoming.moduleConfig) {
      cur.moduleConfig = cloneData({
        ...cur.moduleConfig,
        ...incoming.moduleConfig,
        modules: { ...(incoming.moduleConfig.modules || {}) },
        labels: {
          ...(cur.moduleConfig?.labels || {}),
          ...(incoming.moduleConfig.labels || {}),
        },
      });
    }
    if ((all || mods.has('registers') || mods.has('passage') || mods.has('properties') || mods.has('economy')) && incoming.registers) {
      cur.registers = cloneData(incoming.registers);
    }
    if ((all || mods.has('economy')) && incoming.depreciationMethod) {
      cur.depreciationMethod = incoming.depreciationMethod;
    }
    if (Array.isArray(incoming.attachments)) {
      if (all) {
        cur.attachments = cloneData(incoming.attachments);
      } else {
        const scopesToReplace = new Set<WorkspaceAttachmentScope>();
        if (mods.has('workorders')) scopesToReplace.add('workorder');
        if (mods.has('projects')) scopesToReplace.add('project');
        if (mods.has('properties')) scopesToReplace.add('property');
        if (scopesToReplace.size > 0) {
          cur.attachments = [
            ...(cur.attachments || []).filter((a) => !scopesToReplace.has(a.scope)),
            ...cloneData(incoming.attachments.filter((a) => scopesToReplace.has(a.scope))),
          ];
        }
      }
    }
    if (all && Array.isArray(incoming.users) && !keepAuth) {
      cur.users = cloneData(incoming.users);
    }
    this.checkExpiryNotifications();
    return { restoredModules: [...mods], counts: this.exportVaultBundle().counts };
  }

  seedPublicGrunddata(): { addedProperties: number; addedSuppliers: number } {
    const props = this.d().properties!;
    const objNos = new Set(props.map((p) => String(p.objectNo || '').trim().toUpperCase()));
    const ids = new Set(props.map((p) => p.id));
    let addedProperties = 0;
    for (const item of FASTIGHET_SEED_PROPERTIES) {
      if (ids.has(item.id) || (item.objectNo && objNos.has(item.objectNo.toUpperCase()))) continue;
      props.push({ ...item });
      ids.add(item.id);
      if (item.objectNo) objNos.add(item.objectNo.toUpperCase());
      addedProperties++;
    }
    const occs = this.d().occupancies!;
    const occIds = new Set(occs.map((o) => o.id));
    const occKeys = new Set(occs.map((o) => `${o.propertyId}::${String(o.name || '').trim().toLowerCase()}`));
    for (const o of FASTIGHET_SEED_OCCUPANCIES) {
      const key = `${o.propertyId}::${String(o.name || '').trim().toLowerCase()}`;
      if (occIds.has(o.id) || occKeys.has(key)) continue;
      if (!ids.has(o.propertyId)) continue;
      occs.push({
        ...o,
        costCenters: o.costCenters ? o.costCenters.map((cc) => ({ ...cc })) : undefined,
      });
      occIds.add(o.id);
      occKeys.add(key);
    }
    const sups = this.d().suppliers!;
    const supNames = new Set(sups.map((s) => s.company.toLowerCase()));
    let addedSuppliers = 0;
    for (const s of FASTIGHET_SEED_SUPPLIERS) {
      if (supNames.has(s.company.toLowerCase())) continue;
      sups.push({ ...s });
      addedSuppliers++;
    }
    return { addedProperties, addedSuppliers };
  }

  importPremises(rows: Array<Record<string, string>>, dryRun: boolean, updateExisting = true) {
    const cleanCell = (v?: string): string => {
      const s = String(v ?? '').trim();
      if (!s || s === '-' || s === '–' || s === '—') return '';
      return s;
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

    const props = this.d().properties!;
    const occs = this.d().occupancies!;
    let createdPremises = 0;
    let updatedPremises = 0;
    let createdOccupancies = 0;
    let updatedOccupancies = 0;
    const skipped: Array<{ row: number; reason: string }> = [];
    const conflicts: Array<{ row: number; objectNo: string; address: string; existing: string }> = [];
    const actions: Array<{ row: number; text: string }> = [];
    const createdInBatchIds = new Set<string>();
    const updatedPropIds = new Set<string>();

    rows.forEach((r, idx) => {
      const rowNum = idx + 1;
      const objNo = cleanCell(r.objectNo);
      const addr = cleanCell(r.address);
      const name = cleanCell(r.name);
      if (!objNo && !addr && !name) {
        skipped.push({ row: rowNum, reason: 'Tom rad' });
        return;
      }

      const kstl = cleanCell(r.kstl);
      const unit = cleanCell(r.unit);
      const rawFacilityType = cleanCell(r.facilityType);
      const occComment = cleanCell(r.occupancyComment);
      const allocationPrinciple = cleanCell(r.allocationPrinciple);
      const propertyDesignation = cleanCell(r.propertyDesignation);
      const rawLandlord = cleanCell(r.landlord);
      const rawLandlordType = cleanCell(r.landlordType);
      const isKnownLandlordType =
        /^(intern|extern)$/i.test(rawLandlordType) || /skånes\s*kommuner|skanes\s*kommuner/i.test(rawLandlordType);
      const landlord = rawLandlord || (!isKnownLandlordType ? rawLandlordType : '');
      const landlordType = isKnownLandlordType ? rawLandlordType : '';
      const landlordOrgNo = cleanCell(r.landlordOrgNo);
      const facilityCategoryLeb = cleanCell(r.facilityCategoryLeb);
      const areaParsed = parseAreaCell(r.totalAreaM2 || '');
      const apartmentsCount = parsePositiveInt(r.apartmentsCount || '');
      const contractNumber = cleanCell(r.contractNumber);
      const rawNotice = cleanCell(r.noticeDeadline);
      const parsedNoticeDate = rawNotice ? parseIsoDate(rawNotice) : null;
      const noticeDeadlineNote = rawNotice && !parsedNoticeDate ? rawNotice : '';
      const contractFromRaw = cleanCell(r.contractFrom);
      const contractFrom = (contractFromRaw && parseIsoDate(contractFromRaw)) || contractFromRaw;
      const contractToRaw = cleanCell(r.contractTo);
      const contractTo = (contractToRaw && parseIsoDate(contractToRaw)) || contractToRaw;
      const contractEndYear = cleanCell(r.contractEndYear);
      const contractLink = cleanCell(r.contractLink);
      const inventoryCompleted = cleanCell(r.inventoryCompleted);
      const uhpLink = cleanCell(r.uhpLink);
      const fireInventoryPriority = cleanCell(r.fireInventoryPriority);
      const sbaNote = cleanCell(r.sbaNote);
      const kitchenType = cleanCell(r.kitchenType);
      const projectName = cleanCell(r.projectName);
      const projectType = cleanCell(r.projectType);
      const projectDecision = cleanCell(r.projectDecision);
      const projectStage = cleanCell(r.projectStage);
      const projectComment = cleanCell(r.projectComment);
      const responsibleDol = cleanCell(r.responsibleDol);
      const procurementCaseNo = cleanCell(r.procurementCaseNo);
      const contractTermDerived =
        cleanCell(r.contractTerm) ||
        (contractFrom && contractTo ? `${contractFrom} – ${contractTo}` : contractTo || contractFrom || '');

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
      };

      let target = props.find(
        (p) =>
          (objNo && p.objectNo?.toLowerCase() === objNo.toLowerCase()) ||
          (addr && p.address.toLowerCase() === addr.toLowerCase()) ||
          (!objNo && !addr && name && p.name.toLowerCase() === name.toLowerCase())
      );

      const isSubRowSameBatch = target ? createdInBatchIds.has(target.id) : false;

      if (!target) {
        createdPremises++;
        actions.push({ row: rowNum, text: `Skapar ny lokal "${name || addr || objNo}"` });
        if (!dryRun) {
          target = this.createProperty({
            name: name || addr || `Lokal ${objNo}`,
            propertyCode: cleanCell(r.propertyCode) || objNo || `LOK-${rowNum}`,
            objectNo: objNo || undefined,
            address: addr || '',
            municipality: cleanCell(r.municipality) || this.d().moduleConfig?.orgCity || '',
            facilityType: (rawFacilityType as FacilityType) || 'Kontor & Administration',
            totalAreaM2: areaParsed.num ?? 0,
            landlord: landlord || '',
            contactPerson: cleanCell(r.contactPerson) || (responsibleDol && responsibleDol !== '?' ? responsibleDol : 'Kontaktperson'),
            contactEmail: cleanCell(r.contactEmail) || '',
            contactPhone: cleanCell(r.contactPhone) || '',
            ...extendedPropFields,
          });
          createdInBatchIds.add(target.id);
        }
      } else if (isSubRowSameBatch) {
        if (!dryRun) {
          const fillOnly: Partial<Property> = {};
          for (const [k, val] of Object.entries(extendedPropFields)) {
            const cur = (target as unknown as Record<string, unknown>)[k];
            if (cur === undefined || cur === null || cur === '' || cur === 0) {
              (fillOnly as Record<string, unknown>)[k] = val;
            }
          }
          if (Object.keys(fillOnly).length > 0) {
            target = this.updateProperty(target.id, fillOnly);
          }
        }
      } else if (updateExisting) {
        if (!updatedPropIds.has(target.id)) {
          updatedPremises++;
          updatedPropIds.add(target.id);
        }
        actions.push({ row: rowNum, text: `Uppdaterar "${target.name}"` });
        if (!dryRun) {
          const shouldUpdateName = !kstl && !unit && Boolean(name);
          target = this.updateProperty(target.id, {
            ...(shouldUpdateName ? { name } : {}),
            ...(addr ? { address: addr } : {}),
            ...(rawFacilityType && !kstl ? { facilityType: rawFacilityType as FacilityType } : {}),
            ...extendedPropFields,
          });
        }
      }

      if (target && (kstl || unit || name)) {
        const occName = name || target.name;
        const kNorm = kstl.toUpperCase();
        const existingOcc = kNorm
          ? occs.find(
              (o) =>
                o.propertyId === target!.id &&
                !o.endDate &&
                ((o.kstl || '').toUpperCase() === kNorm ||
                  (o.costCenters || []).some((c) => c.code.toUpperCase() === kNorm))
            )
          : occs.find(
              (o) => o.propertyId === target!.id && !o.endDate && o.name.trim().toLowerCase() === occName.toLowerCase()
            );

        const occFields: Partial<Occupancy> = {
          name: occName,
          facilityType: rawFacilityType || target.facilityType,
          ...(unit ? { unit } : {}),
          ...(occComment ? { note: occComment } : {}),
          ...(allocationPrinciple ? { allocationPrinciple } : {}),
          ...(cleanCell(r.totalAreaM2) ? { areaText: cleanCell(r.totalAreaM2) } : {}),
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
          ...(kstl ? { kstl, costCenters: [{ code: kstl, name: occName }] } : {}),
        };

        if (existingOcc) {
          if (updateExisting || isSubRowSameBatch) {
            updatedOccupancies++;
            if (!dryRun) {
              Object.assign(existingOcc, occFields);
            }
          }
        } else {
          createdOccupancies++;
          if (!dryRun) {
            this.createOccupancy({
              propertyId: target.id,
              name: occName,
              facilityType: rawFacilityType || target.facilityType,
              ...occFields,
            });
          }
        }
      }
    });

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

  importRelationalJson(rows: Array<Record<string, unknown>>, dryRun: boolean): RelationalImportReport {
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
    rows.forEach((raw, idx) => {
      const obj = String(raw.objektnummer || '').trim();
      const addr = String(raw.adress || '').trim();
      const name = String(raw.benamning || '').trim();
      if (!obj && !addr && !name) {
        rep.skipped.push(`Rad ${idx + 1}: saknar objektnummer, adress och benämning`);
        return;
      }
      const existing = (this.d().properties || []).find(
        (p) => (obj && p.objectNo === obj) || (addr && p.address.toLowerCase() === addr.toLowerCase())
      );
      if (existing) {
        rep.updated.lokaler++;
        rep.actions.push(`Uppdaterar lokal ${existing.name}`);
        if (!dryRun && name) existing.name = name;
      } else {
        rep.created.lokaler++;
        rep.actions.push(`Skapar lokal ${name || addr || obj}`);
        if (!dryRun) {
          this.createProperty({
            name: name || addr || `Lokal ${obj}`,
            propertyCode: obj || `TMP-${idx + 1}`,
            objectNo: obj || undefined,
            address: addr || '',
            municipality: this.d().moduleConfig?.orgCity || '',
            facilityType: 'Kontor & Administration',
            totalAreaM2: 0,
            contactPerson: '',
            contactEmail: '',
            contactPhone: '',
          });
        }
      }
    });
    return rep;
  }

  importMasterExcel(headers: string[], rows: string[][], dryRun: boolean): MasterExcelImportReport {
    const data = this.d();
    const baseProperties = mergePropertiesWithDefaults(data.properties || [], [], false);
    const baseOccupancies = mergeOccupanciesWithDefaults(data.occupancies || [], [], baseProperties, false);
    const res = importMasterExcelIntoState({
      headers,
      rows,
      existing: {
        properties: baseProperties,
        occupancies: baseOccupancies,
        installations: data.installations || [],
        boundaries: data.boundaries || [],
        suppliers: data.suppliers || [],
      },
      dryRun,
      actorName: 'Admin',
    });
    if (!dryRun) {
      const migrated = migrateLokalModel(res.properties, res.occupancies);
      for (const prop of migrated.properties) {
        prop.activeOccupancies = migrated.occupancies.filter((o) => o.propertyId === prop.id).length;
        prop.activeInstallations = res.installations.filter((i) => i.propertyId === prop.id).length;
      }
      data.properties = migrated.properties;
      data.occupancies = migrated.occupancies;
      data.installations = res.installations;
      data.boundaries = res.boundaries;
      data.suppliers = res.suppliers;
    }
    return res.report;
  }

  // PropertyDocs & Logs
  getPropertyDocs(propertyId?: string): PropertyDoc[] {
    const list = this.d().propDocs || [];
    return cloneData(propertyId ? list.filter((p) => p.propertyId === propertyId) : list);
  }
  createPropertyDoc(propertyId: string, data: Partial<PropertyDoc>): PropertyDoc {
    if (data.batchSourceDigest !== undefined) {
      if (typeof data.batchSourceDigest !== 'string' || !/^[a-f0-9]{64}$/.test(data.batchSourceDigest)) {
        throw new Error('Ogiltigt filfingeravtryck.');
      }
      if ((this.d().propDocs || []).some(doc => doc.batchSourceDigest === data.batchSourceDigest)) {
        throw new Error('PDF-filen finns redan i Fastighetssystem.');
      }
    }
    const occupancyId = approvedContractOccupancy(propertyId, data.occupancyId, this.d().occupancies || []);
    const today = new Date().toISOString().slice(0, 10);
    const created: PropertyDoc = {
      id: `pdoc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      propertyId,
      occupancyId,
      kind: data.kind || 'Övrigt',
      level: data.level || 'Lokal',
      title: data.title || 'Dokument',
      version: data.version || '1.0',
      link: data.link,
      fileId: data.fileId,
      fileName: data.fileName,
      fileType: data.fileType,
      batchSourceDigest: data.batchSourceDigest,
      fileSize: data.fileSize,
      validFrom: data.validFrom,
      validTo: data.validTo,
      note: data.note,
      current: data.current !== false,
      archived: Boolean(data.archived),
      createdAt: new Date().toISOString(),
      createdBy: data.createdBy || 'Lokalsamordnare',
      history: data.history || [{ date: today, text: 'Dokument skapat' }],
    };
    this.d().propDocs!.unshift(created);
    this.appendPropertyLog(propertyId, created.createdBy, `Dokument tillagt: ${created.title}`);
    return cloneData(created);
  }
  updatePropertyDoc(id: string, updates: Partial<PropertyDoc>, actor = 'Lokalsamordnare'): PropertyDoc {
    const list = this.d().propDocs!;
    const idx = list.findIndex((d) => d.id === id);
    if (idx === -1) throw new Error('Dokument hittades inte');
    const prev = list[idx];
    if (updates.propertyId !== undefined && updates.propertyId !== prev.propertyId) {
      throw new Error('Byt inte dokumentets fastighet när du uppdaterar metadata.');
    }
    const occupancyId = updates.occupancyId === undefined
      ? prev.occupancyId
      : approvedContractOccupancy(prev.propertyId, updates.occupancyId, this.d().occupancies || []);
    list[idx] = { ...prev, ...updates, batchSourceDigest: prev.batchSourceDigest, occupancyId };
    if (updates.archived === true && !prev.archived) {
      this.appendPropertyLog(prev.propertyId, actor, `Dokument arkiverat: ${list[idx].title}`);
    } else if (updates.archived === false && prev.archived) {
      this.appendPropertyLog(prev.propertyId, actor, `Dokument återställt: ${list[idx].title}`);
    } else {
      this.appendPropertyLog(prev.propertyId, actor, `Dokument uppdaterat: ${list[idx].title}`);
    }
    return cloneData(list[idx]);
  }
  archivePropertyDoc(id: string, actor = 'Lokalsamordnare'): PropertyDoc {
    return this.updatePropertyDoc(id, { archived: true, current: false }, actor);
  }
  deletePropertyDocPermanent(id: string): void {
    this.d().propDocs = (this.d().propDocs || []).filter((d) => d.id !== id);
  }
  getPropertyLogs(propertyId?: string): PropertyLogEntry[] {
    const list = this.d().propertyLogs || [];
    return cloneData(propertyId ? list.filter((l) => l.propertyId === propertyId) : list);
  }

  // Users & Credentials in Vault / Demo / Standalone
  getUsers(): AppUser[] {
    return (this.d().users || []).map(sanitizeUserClient);
  }
  getRawUsers(): AppUser[] {
    return cloneData(this.d().users || []);
  }
  createUser(data: Partial<AppUser>): AppUser {
    const name = (data.name || 'Ny användare').trim();
    const parts = name.split(/\s+/).filter(Boolean);
    const autoInitials =
      parts.length >= 2 ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase() : name.slice(0, 2).toUpperCase();
    const created: AppUser = {
      id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      name,
      username: deriveUsername({ ...data, name }),
      initials: (data.initials || autoInitials).toUpperCase().slice(0, 4),
      title: (data.title || '').trim(),
      email: (data.email || '').trim(),
      phone: (data.phone || '').trim() || undefined,
      role: data.role || 'viewer',
      dashboard: data.dashboard || '',
      perms: data.perms,
      profile: data.profile || {},
      active: data.active !== false,
      mustChangePassword: Boolean(data.mustChangePassword),
      hasCredential: Boolean(data.hasCredential),
      createdAt: new Date().toISOString(),
    };
    this.d().users!.push(created);
    return sanitizeUserClient(created);
  }
  updateUser(id: string, updates: Partial<AppUser>): AppUser {
    const list = this.d().users!;
    const idx = list.findIndex((u) => u.id === id);
    if (idx === -1) throw new Error('Användare hittades inte');
    list[idx] = { ...list[idx], ...updates };
    list[idx].username = deriveUsername(list[idx]);
    return sanitizeUserClient(list[idx]);
  }
  updateUserProfile(userId: string, profile: UserProfileUpdate) {
    const list = this.d().users!;
    const idx = list.findIndex((u) => u.id === userId);
    if (idx === -1) throw new Error('Användare hittades inte');
    const nextProfile = applyUserProfileUpdate(list[idx].profile, profile);
    list[idx] = {
      ...list[idx],
      ...(profile.title !== undefined ? { title: String(profile.title).trim().slice(0, 120) } : {}),
      ...(profile.phone !== undefined ? { phone: String(profile.phone).trim().slice(0, 40) } : {}),
      profile: nextProfile,
    };
    return { ...nextProfile, title: list[idx].title, phone: list[idx].phone };
  }

  // Todos, News, Absences, Notifications, Outcome
  getTodos(): TodoItem[] {
    return cloneData(this.d().todos || []);
  }
  createTodo(
    data: Partial<TodoItem> & { text: string; category?: TodoItem['category']; ownerUserId?: string }
  ): TodoItem {
    const nowIso = new Date().toISOString();
    const cleanText = (data.title || data.text || '').trim();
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
      ...(data.createdBy ? { createdBy: data.createdBy } : {}),
      updatedAt: data.updatedAt || nowIso,
      ...(data.updatedBy || data.createdBy ? { updatedBy: data.updatedBy || data.createdBy } : {}),
      ...(data.ownerUserId ? { ownerUserId: data.ownerUserId } : {}),
    };
    this.d().todos!.unshift(created);
    return cloneData(created);
  }
  updateTodo(id: string, updates: Partial<TodoItem>): TodoItem {
    const list = this.d().todos!;
    const idx = list.findIndex((t) => t.id === id);
    if (idx === -1) throw new Error('Uppgift hittades inte');
    const nowIso = new Date().toISOString();
    const nextText =
      updates.title !== undefined
        ? updates.title.trim()
        : updates.text !== undefined
        ? updates.text.trim()
        : list[idx].text;
    const nextDone = updates.done !== undefined ? updates.done : list[idx].done;
    const nextDoneAt =
      updates.done !== undefined
        ? nextDone
          ? updates.doneAt || nowIso
          : null
        : updates.doneAt !== undefined
        ? updates.doneAt
        : list[idx].doneAt;
    list[idx] = {
      ...list[idx],
      ...updates,
      text: nextText,
      title: nextText,
      done: nextDone,
      doneAt: nextDoneAt,
      updatedAt: updates.updatedAt || nowIso,
    };
    return cloneData(list[idx]);
  }
  deleteTodo(id: string): void {
    this.d().todos = (this.d().todos || []).filter((t) => t.id !== id);
  }

  getNews(role?: string, includeExpired = false): NewsItem[] {
    const today = new Date().toISOString().slice(0, 10);
    return cloneData(
      (this.d().news || [])
        .filter((n) => includeExpired || !n.until || n.until >= today)
        .filter(
          (n) =>
            !n.audience?.length ||
            !role ||
            ['admin', 'manager'].includes(role) ||
            n.audience.includes(role as NewsItem['audience'][number])
        )
        .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || b.date.localeCompare(a.date))
    );
  }
  createNews(data: Partial<NewsItem>, actorUser?: AppUser): NewsItem {
    if (actorUser && !canManageNews(actorUser)) {
      throw new Error(
        'Behörighet saknas — endast Administratör, Dispatcher eller användare med nyhetsbehörighet får publicera nyheter.',
      );
    }
    const created: NewsItem = {
      id: `nw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: data.title || 'Nyhet',
      text: data.text || '',
      pinned: Boolean(data.pinned),
      until: data.until,
      audience: data.audience || [],
      date: new Date().toISOString().slice(0, 10),
      author: data.author || actorUser?.name || 'Administratör',
      ...(data.linkTarget ? { linkTarget: data.linkTarget } : {}),
      ...(data.linkLabel ? { linkLabel: data.linkLabel } : {}),
    };
    this.d().news!.unshift(created);
    return cloneData(created);
  }
  updateNews(id: string, updates: Partial<NewsItem>, actorUser?: AppUser): NewsItem {
    if (actorUser && !canManageNews(actorUser)) {
      throw new Error(
        'Behörighet saknas — endast Administratör, Dispatcher eller användare med nyhetsbehörighet får redigera nyheter.',
      );
    }
    const list = this.d().news!;
    const idx = list.findIndex((n) => n.id === id);
    if (idx === -1) throw new Error('Nyhet hittades inte');
    list[idx] = { ...list[idx], ...updates, edited: new Date().toISOString().slice(0, 10) };
    return cloneData(list[idx]);
  }
  deleteNews(id: string, actorUser?: AppUser): void {
    if (actorUser && !canManageNews(actorUser)) {
      throw new Error(
        'Behörighet saknas — endast Administratör, Dispatcher eller användare med nyhetsbehörighet får ta bort nyheter.',
      );
    }
    this.d().news = (this.d().news || []).filter((n) => n.id !== id);
  }

  getAbsences(): AbsenceRecord[] {
    const today = new Date().toISOString().slice(0, 10);
    this.d().absences = pruneReturnedAbsences(this.d().absences || [], today).map((a) => ({
      ...a,
      type: sanitizePlannedAbsenceType(a.type) || 'Semester',
      history: [],
    }));
    return cloneData(this.d().absences || []);
  }
  createAbsence(data: Partial<AbsenceRecord>, actorUser?: AppUser): AbsenceRecord {
    if (actorUser && !canManageAbsences(actorUser)) {
      throw new Error('Behörighet saknas för att registrera frånvaro.');
    }
    const today = new Date().toISOString().slice(0, 10);
    this.d().absences = pruneReturnedAbsences(this.d().absences || [], today);
    const safeType = sanitizePlannedAbsenceType(data.type);
    if (!safeType) {
      throw new Error(
        'Sjukfrånvaro eller medicinska orsaker får inte registreras (GDPR Art. 9). Endast Semester, Tjänstledig eller Längre frånvaro i planeringssyfte är tillåtet.'
      );
    }
    const cleanNote = String(data.note || '').trim();
    if (cleanNote && FORBIDDEN_ABSENCE_REASON_RE.test(cleanNote)) {
      throw new Error('Anteckningen får inte innehålla sjukdomsorsaker eller medicinska uppgifter (GDPR Art. 9).');
    }
    const fromDate = String(data.from || today).slice(0, 10);
    const toDate = String(data.to || fromDate).slice(0, 10);
    if (toDate < today) {
      throw new Error('Historisk frånvaro får inte registreras. Endast pågående eller kommande planerad ledighet stöds.');
    }
    const created: AbsenceRecord = {
      id: `abs-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      user: data.user || 'Lokalsamordnare',
      type: safeType,
      from: fromDate,
      to: toDate,
      note: cleanNote,
      partDay: data.partDay,
      createdBy: data.createdBy || actorUser?.name || 'Lokalsamordnare',
      createdAt: today,
      history: [],
    };
    this.d().absences!.push(created);
    return cloneData(created);
  }
  updateAbsence(id: string, updates: Partial<AbsenceRecord> & { backToday?: boolean }): AbsenceRecord {
    const today = new Date().toISOString().slice(0, 10);
    this.d().absences = pruneReturnedAbsences(this.d().absences || [], today);
    const list = this.d().absences!;
    const idx = list.findIndex((a) => a.id === id);
    if (idx === -1) throw new Error('Frånvaro hittades inte');
    const prev = list[idx];
    if (updates.backToday) {
      list.splice(idx, 1);
      return cloneData({ ...prev, to: today, history: [] });
    }
    if (updates.type !== undefined) {
      const safeType = sanitizePlannedAbsenceType(updates.type);
      if (!safeType) {
        throw new Error('Sjukfrånvaro eller medicinska orsaker får inte registreras (GDPR Art. 9).');
      }
      updates.type = safeType;
    }
    if (updates.note !== undefined && FORBIDDEN_ABSENCE_REASON_RE.test(String(updates.note))) {
      throw new Error('Anteckningen får inte innehålla sjukdomsorsaker eller medicinska uppgifter (GDPR Art. 9).');
    }
    const nextTo = String(updates.to ?? prev.to).slice(0, 10);
    if (nextTo < today) {
      list.splice(idx, 1);
      return cloneData({ ...prev, to: nextTo, history: [] });
    }
    list[idx] = { ...prev, ...updates, to: nextTo, history: [] };
    return cloneData(list[idx]);
  }
  deleteAbsence(id: string): void {
    this.d().absences = (this.d().absences || []).filter((a) => a.id !== id);
  }
  reassignAbsence(_absenceId: string, moves: Array<{ id: string; to: string }>, actorName = 'Lokalsamordnare') {
    let moved = 0;
    const now = new Date().toISOString();
    for (const m of moves) {
      const wo = (this.d().workorders || []).find((w) => w.id === m.id);
      if (wo && m.to?.trim()) {
        const prevOwner = wo.assignedTo || 'Ej tilldelad';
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
          id: `log-abs-${Date.now()}-${moved}`,
          at: now,
          by: actorName,
          kind: 'assign',
          fromValue: prevOwner,
          toValue: nextOwner,
          text: `Omfördelad vid frånvaro (${prevOwner} → ${nextOwner}).`,
        });
        wo.updatedAt = now;
        moved++;
      }
    }
    return { moved };
  }

  getNotifications(userName?: string): AppNotification[] {
    const list = this.d().notifications || [];
    return cloneData(userName ? list.filter((n) => !n.to || n.to === userName) : list);
  }
  markNotificationRead(id: string): AppNotification {
    const found = (this.d().notifications || []).find((n) => n.id === id);
    if (!found) throw new Error('Notis hittades inte');
    found.read = true;
    return cloneData(found);
  }
  markAllNotificationsRead(userName?: string): void {
    (this.d().notifications || []).forEach((n) => {
      if (!userName || n.to === userName || !n.to) n.read = true;
    });
  }

  getOutcome(year?: number): { years: number[]; year: number; data: OutcomeData | null } {
    const map = this.d().outcome || {};
    const years = Object.keys(map).map(Number).sort((a, b) => b - a);
    const target = year && map[year] ? year : years[0] || 2026;
    return { years, year: target, data: map[target] ? cloneData(map[target]) : null };
  }
  importOutcome(data: OutcomeData): OutcomeData {
    this.d().outcome![data.year] = cloneData(data);
    return cloneData(data);
  }
  addManualOutcomeRow(year: number, payload: { date: string; kind: 'drift' | 'invest'; sek: number; supplier?: string; text?: string; konto?: string; obj?: string }): OutcomeData {
    const map = this.d().outcome!;
    if (!map[year]) {
      map[year] = {
        year,
        source: 'manual',
        period: 'Jan-jan',
        month: 1,
        importedAt: new Date().toISOString().slice(0, 10),
        importedBy: 'Ekonom',
        fileName: `Manuellt utfall ${year}`,
        detail: { drift: 'Drift', invest: 'Investering' },
        budget: {},
        periods: [],
        previous: [],
        names: { konto: {}, vht: {}, obj: {} },
        rows: [],
      };
    }
    const row: OutcomeRow = {
      id: `or-${Date.now()}`,
      kind: payload.kind,
      konto: payload.konto || '',
      kstl: DEFAULT_KSTL,
      vht: '',
      obj: payload.obj || '',
      proj: '',
      verNr: '',
      date: payload.date,
      sek: Number(payload.sek) || 0,
      supplier: payload.supplier || '',
      text: payload.text || '',
      radtext: '',
    };
    map[year].rows.push(row);
    map[year] = rebuildManualOutcome(map[year]);
    return cloneData(map[year]);
  }
  importManualOutcomeRows(year: number, rows: Array<{ kind: 'drift' | 'invest'; date: string; sek: number; supplier?: string; text?: string; konto?: string; obj?: string }>) {
    let latest = this.getOutcome(year).data;
    for (const r of rows) {
      latest = this.addManualOutcomeRow(year, r);
    }
    return { data: latest!, added: rows.length };
  }
  updateManualOutcomeBudget(year: number, budget: { driftSek?: number; driftTotalSek?: number; investSek?: number; capitalSek?: number }): OutcomeData {
    const existing = this.getOutcome(year).data;
    if (!existing) {
      return this.addManualOutcomeRow(year, { date: `${year}-01-01`, kind: 'drift', sek: 0 });
    }
    this.d().outcome![year].budget = { ...this.d().outcome![year].budget, ...budget };
    return cloneData(this.d().outcome![year]);
  }
  deleteManualOutcomeRow(year: number, rowId: string): OutcomeData {
    const o = this.d().outcome![year];
    if (!o) throw new Error('Utfall saknas');
    o.rows = o.rows.filter((r, i) => (r.id || String(i)) !== rowId);
    this.d().outcome![year] = rebuildManualOutcome(o);
    return cloneData(this.d().outcome![year]);
  }
  deleteOutcome(year: number): void {
    delete this.d().outcome![year];
  }
}

export const memoryDriver = new MemoryBundleDriver();

/** Ger databasen i samma form som appen själv sparar den (utan att röra den aktiva sessionen). */
export function normalizeVaultBundle(bundle: BackupBundle): BackupBundle {
  const driver = new MemoryBundleDriver();
  driver.loadBundle(bundle);
  return driver.exportVaultBundle();
}
