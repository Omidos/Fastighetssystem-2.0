import { IconActionButton } from './IconActionButton';
import { DetailDialogPanel } from './DetailDialogPanel.tsx';
import { LinkedReminderButton } from './LinkedReminderButton.tsx';
import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clearFormDraft, loadFormDraft, saveFormDraft } from '../utils/formDrafts.ts';
import { occupancyCostCenters } from '../utils/lokalModel.ts';
import { getRecordLockState } from '../utils/omniIndexedDb.ts';
import {
  AppUser,
  CostResponsibility,
  ModuleConfig,
  Occupancy,
  Project,
  Property,
  Supplier,
  WorkOrder,
  WorkOrderStatus,
} from '../types/index.ts';
import {
  dayDiff,
  formatDate,
  formatSEK,
  getWorkOrderStatusStyle,
  SYSTEM_TODAY,
} from '../utils/formatters.ts';
import {
  buildOrderEmail,
  buildWorkOrderShareText,
  DEFAULT_KSTL,
  FAULT_CATEGORIES,
  rankNearestProperties,
  resolveOrgShortName,
  suggestCostResponsibility,
} from '../utils/fastighetDomain.ts';
import { exportWorkOrderPdf } from '../utils/pdfExport.ts';
import { SupplierReportPortal } from './SupplierReportPortal.tsx';
import { EntityFilesPanel } from './EntityFilesPanel.tsx';
import { EntityActivityPanel } from './EntityActivityPanel.tsx';
import { useViewMode, ViewModeToggle } from './ViewModeToggle.tsx';
import {
  ResetColumnOrderButton,
  SortableHeaderContent,
  TableColumnDef,
  useTablePrefs,
} from '../utils/tablePrefs.tsx';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';
import { PersonPicker } from './PersonPicker.tsx';
import { WorkorderAnalyticsView } from './WorkorderAnalyticsView.tsx';
import { ArchiveConfirmModal } from './ArchiveConfirmModal.tsx';
import {
  buildOutlookComposeUrl,
  buildTeamsChatUrl,
  openReusableSideWindow,
  OutlookBrandIcon,
  TeamsBrandIcon,
} from '../utils/sideWindowShare.tsx';
import { isAwaitingInternalPriority } from '../utils/workOrderFlow.ts';
import {
  bundlingCandidates,
  checklistSummaryLines,
  firstLineStatus,
} from '../utils/firstLineChecklists.ts';
import { FastighetshjalpenSuggestionPanel } from './FastighetshjalpenPanels.tsx';
import type { AiLearnedState } from '../utils/aiMotor.ts';
import {
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  Columns,
  Copy,
  CopyPlus,
  ExternalLink,
  FileText,
  Link2,
  LocateFixed,
  Lock,
  Mail,
  MapPin,
  Merge,
  Pencil,
  Plus,
  Search,
  Share2,
  Square,
  Star,
  Trash2,
  Archive,
  Unlock,
  UserCheck,
  ClipboardList,
  X,
} from 'lucide-react';

export type WorkorderSubTab = 'list' | 'assignments' | 'analytics';

interface WorkorderManagerProps {
  workorders: WorkOrder[];
  properties: Property[];
  occupancies?: Occupancy[];
  projects: Project[];
  suppliers: Supplier[];
  users?: AppUser[];
  moduleConfig?: ModuleConfig;
  subTab?: WorkorderSubTab;
  onSubTabChange?: (tab: WorkorderSubTab) => void;
  initialSelectedId?: string | null;
  onSelectedIdChange?: (id: string | null) => void;
  initialCreatePropertyId?: string | null;
  openCreateInitially?: boolean;
  stayOnPageAfterCreate?: boolean;
  canEdit?: boolean;
  canOrder?: boolean;
  canEditCreateCosts?: boolean;
  activeUserId?: string;
  activeUserName?: string;
  onClearSelection?: () => void;
  onSetLinkedReminder?: (workorder: WorkOrder) => void;
  linkedReminderOf?: (id: string) => string | null | undefined;
  onConsumeCreateFlag?: () => void;
  onCreateWorkOrder: (data: Partial<WorkOrder>) => Promise<WorkOrder>;
  onUpdateWorkOrder: (id: string, updates: Partial<WorkOrder> & { expectedUpdatedAt?: string }) => Promise<void>;
  onAddLog: (id: string, by: string, text: string) => Promise<void>;
  onSendOrder: (
    id: string,
    order: {
      supplierId: string;
      supplierName: string;
      supplierEmail: string;
      subject: string;
      body: string;
    }
  ) => Promise<void>;
  onDeleteWorkOrder: (id: string) => Promise<void>;
  onCreateSupplier?: (data: Omit<Supplier, 'id'>) => Promise<Supplier>;
  onBatchWorkOrders?: (params: {
    action: 'status' | 'assign' | 'close' | 'merge' | 'archive' | 'unarchive';
    ids: string[];
    value?: string;
    targetId?: string;
  }) => Promise<void>;
  onCloneWorkOrder?: (id: string) => Promise<WorkOrder>;
  onUnlockWorkOrder?: (id: string, reason: string) => Promise<void>;
  onRefreshData?: () => Promise<void>;
  onAiLearnedState?: (state: AiLearnedState) => Promise<void>;
}

const STATUSES: WorkOrderStatus[] = [
  'Ny',
  'Tilldelad',
  'Pågår',
  'Hos leverantör',
  'Väntar',
  'Klart',
  'Stängd',
];
const ACTIVE_STATUSES: readonly WorkOrderStatus[] = STATUSES.filter((s) => s !== 'Klart' && s !== 'Stängd');
const WORKORDER_PAGE_SIZE = 100;

const EMPTY_OCCUPANCIES: Occupancy[] = [];
const EMPTY_USERS: AppUser[] = [];

export const WorkorderManager: React.FC<WorkorderManagerProps> = ({
  workorders,
  properties,
  occupancies = EMPTY_OCCUPANCIES,
  projects,
  suppliers,
  users = EMPTY_USERS,
  moduleConfig,
  subTab,
  onSubTabChange,
  initialSelectedId,
  onSelectedIdChange,
  initialCreatePropertyId,
  openCreateInitially,
  stayOnPageAfterCreate = false,
  canEdit = true,
  canOrder = true,
  canEditCreateCosts = canOrder,
  activeUserId = 'usr-admin',
  activeUserName,
  onClearSelection,
  onConsumeCreateFlag,
  onCreateWorkOrder,
  onUpdateWorkOrder,
  onSetLinkedReminder,
  linkedReminderOf,
  onAddLog,
  onSendOrder,
  onDeleteWorkOrder,
  onCreateSupplier,
  onBatchWorkOrders,
  onCloneWorkOrder,
  onUnlockWorkOrder,
  onRefreshData,
  onAiLearnedState,
}) => {
  const [localSubTab, setLocalSubTab] = useState<WorkorderSubTab>('assignments');
  const activeSubTab: WorkorderSubTab = subTab ?? localSubTab;
  const setActiveSubTab = (t: WorkorderSubTab) => {
    if (onSubTabChange) onSubTabChange(t);
    else setLocalSubTab(t);
  };

  const [viewMode, setViewMode] = useViewMode('workorders', 'list');
  const [filterScope, setFilterScope] = useState<'all' | 'open' | 'closed' | 'archived' | 'triage' | 'prio1' | 'late' | 'landlord' | 'fastighet'>('open');
  const [archiveWoModal, setArchiveWoModal] = useState<WorkOrder | null>(null);
  const [batchArchiveModalOpen, setBatchArchiveModalOpen] = useState(false);
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPropertyId, setSelectedPropertyId] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(initialSelectedId || null);
  const [hoveredPreview, setHoveredPreview] = useState<{
    wo: WorkOrder;
    top: number;
    left: number;
  } | null>(null);
  const hoverTimerRef = useRef<number | null>(null);

  const clearHoverPreview = () => {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredPreview(null);
  };

  // Batch & columns & Supplier portal preview
  const canSelectBatch = Boolean(canEdit && onBatchWorkOrders);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchAssignTo, setBatchAssignTo] = useState('');
  const [visibleCount, setVisibleCount] = useState(WORKORDER_PAGE_SIZE);
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState<string>('');
  const [merging, setMerging] = useState(false);
  const [colPickerOpen, setColPickerOpen] = useState(false);
  const { profile: userProfile, updateProfilePrefs } = useUserPrefs();
  const resolvedVisibleCols = useMemo(
    () => ({
      caseNo: userProfile?.woVisibleCols?.caseNo ?? true,
      assigned: userProfile?.woVisibleCols?.assigned ?? true,
      dueDate: userProfile?.woVisibleCols?.dueDate ?? true,
      cost: userProfile?.woVisibleCols?.cost ?? true,
      room: userProfile?.woVisibleCols?.room ?? true,
    }),
    [userProfile?.woVisibleCols]
  );
  const [visibleCols, setVisibleCols] = useState(resolvedVisibleCols);

  useEffect(() => {
    setVisibleCols(resolvedVisibleCols);
  }, [activeUserId, resolvedVisibleCols]);
  const [supplierPreviewToken, setSupplierPreviewToken] = useState<string | null>(null);
  const [copiedSupTokenId, setCopiedSupTokenId] = useState<string | null>(null);
  const [unlockReason, setUnlockReason] = useState('');
  const [unlockPromptOpen, setUnlockPromptOpen] = useState(false);
  const [confirmDeleteWo, setConfirmDeleteWo] = useState(false);
  const [editingHeader, setEditingHeader] = useState(false);
  const headerVersion = useRef<string | undefined>(undefined);
  const descVersion = useRef<string | undefined>(undefined);
  const descEditing = useRef(false);
  const [editError, setEditError] = useState('');
  const [titleDraft, setTitleDraft] = useState('');
  const [categoryDraft, setCategoryDraft] = useState('');
  const [savingHeader, setSavingHeader] = useState(false);

  // Create modal
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newPropId, setNewPropId] = useState('');
  const [newLocalSearch, setNewLocalSearch] = useState('');
  const [newOccupancyChoice, setNewOccupancyChoice] = useState('');
  const [newKstChoice, setNewKstChoice] = useState('');
  const [newCustomKst, setNewCustomKst] = useState('');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);
  const createPending = useRef(false);
  const localSearchRef = useRef<HTMLInputElement | null>(null);

  const chooseCreateLocal = (id: string, occupancyId = '') => {
    setNewPropId(id);
    setNewLocalSearch('');
    setNewOccupancyChoice(occupancyId);
    setNewKstChoice('');
    setNewCustomKst('');
    setNewProjectId('');
    setCreateError('');
  };
  const openCreateForm = (propertyId = '') => {
    const saved = !propertyId
      ? loadFormDraft<{
          propertyId?: string;
          occupancyChoice?: string;
          title?: string;
          description?: string;
          category?: string;
          priority?: 1 | 2 | 3;
          room?: string;
          floor?: string;
        }>('workorder-create', 'new')
      : null;
    if (saved) {
      chooseCreateLocal(saved.data.propertyId || '', saved.data.occupancyChoice || '');
      setNewTitle(saved.data.title || '');
      setNewDesc(saved.data.description || '');
      setNewCategory(saved.data.category || FAULT_CATEGORIES[0]);
      setNewPriority(saved.data.priority || 2);
      setNewRoom(saved.data.room || '');
      setNewFloor(saved.data.floor || '');
      setNewEstHours(0);
      setNewCostSek(0);
      setNewCostResp('fastighet');
      setNewAssignedTo(activeUserName || '');
      setShowCreateMore(Boolean(saved.data.room || saved.data.floor));
      setGpsRef(null);
      setGpsError(false);
      setGpsExactMatch(false);
      setIsCreateOpen(true);
      return;
    }
    chooseCreateLocal(propertyId);
    setNewTitle('');
    setNewDesc('');
    setNewCategory(FAULT_CATEGORIES[0]);
    setNewPriority(2);
    setNewRoom('');
    setNewFloor('');
    setNewEstHours(0);
    setNewCostSek(0);
    setNewCostResp('fastighet');
    setNewAssignedTo(activeUserName || '');
    setShowCreateMore(false);
    setGpsRef(null);
    setGpsError(false);
    setGpsExactMatch(false);
    setIsCreateOpen(true);
  };
  const [newProjectId, setNewProjectId] = useState<string>('');
  const [newCategory, setNewCategory] = useState<string>(FAULT_CATEGORIES[0]);
  const [newRoom, setNewRoom] = useState('');
  const [newFloor, setNewFloor] = useState('');
  const [newEstHours, setNewEstHours] = useState<number>(0);
  const [newPriority, setNewPriority] = useState<1 | 2 | 3>(2);
  const [newCostResp, setNewCostResp] = useState<CostResponsibility>('fastighet');
  const [newCostSek, setNewCostSek] = useState<number>(0);
  const orgShort = resolveOrgShortName(moduleConfig);
  const defaultKstl = moduleConfig?.orgDefaultKstl ?? DEFAULT_KSTL;
  const [newAssignedTo, setNewAssignedTo] = useState(activeUserName || '');
  const [showCreateMore, setShowCreateMore] = useState(false);
  const [gpsRef, setGpsRef] = useState<{ lat: number; lng: number; label: string; isLive: boolean } | null>(null);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState(false);
  const [gpsExactMatch, setGpsExactMatch] = useState(false);

  useEffect(() => {
    if (!isCreateOpen) return;
    if (!newTitle.trim() && !newDesc.trim() && !newRoom.trim() && !newFloor.trim()) return;
    saveFormDraft('workorder-create', 'new', {
      propertyId: newPropId,
      occupancyChoice: newOccupancyChoice,
      title: newTitle,
      description: newDesc,
      category: newCategory,
      priority: newPriority,
      room: newRoom,
      floor: newFloor,
    });
  }, [isCreateOpen, newPropId, newOccupancyChoice, newTitle, newDesc, newCategory, newPriority, newRoom, newFloor]);

  // Detail workbench drafts
  const [descDraft, setDescDraft] = useState('');
  const descTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [newChecklistText, setNewChecklistText] = useState('');

  // Supplier Order modal & sharing
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [orderSupplierId, setOrderSupplierId] = useState('');
  const [orderSubject, setOrderSubject] = useState('');
  const [orderBody, setOrderBody] = useState('');
  const [includeDescInMail, setIncludeDescInMail] = useState(true);
  const [includeLogInMail, setIncludeLogInMail] = useState(false);
  const [copiedQuickCard, setCopiedQuickCard] = useState(false);
  const [sideShareFeedback, setSideShareFeedback] = useState<string | null>(null);
  const [sideShareSending, setSideShareSending] = useState(false);
  const [orderWasSent, setOrderWasSent] = useState(false);

  useEffect(() => { setOrderWasSent(false); }, [orderSupplierId, orderSubject, orderBody]);
  const sideShareFeedbackTimerRef = useRef<number | null>(null);

  // Avsluta ärende modal (cost + orderedBy -> Beställningslista)
  const [finishModalOpen, setFinishModalOpen] = useState(false);
  const [finishTargetStatus, setFinishTargetStatus] = useState<'Klart' | 'Stängd'>('Klart');
  const [finishCostSek, setFinishCostSek] = useState<number>(0);
  const [finishOrderedBy, setFinishOrderedBy] = useState('');
  const [finishCostResp, setFinishCostResp] = useState<CostResponsibility>('fastighet');
  const [finishNote, setFinishNote] = useState('');
  const [finishSaving, setFinishSaving] = useState(false);
  const [finishConfirmed, setFinishConfirmed] = useState(false);
  const [batchCloseIds, setBatchCloseIds] = useState<string[]>([]);
  const [statusDraft, setStatusDraft] = useState<WorkOrderStatus>('Ny');
  const [statusSaving, setStatusSaving] = useState(false);
  const [statusError, setStatusError] = useState('');

  // Inline create supplier inside Order modal
  const [inlineSupOpen, setInlineSupOpen] = useState(false);
  const [inlineSupCompany, setInlineSupCompany] = useState('');
  const [inlineSupOrgNo, setInlineSupOrgNo] = useState('');
  const [inlineSupScope, setInlineSupScope] = useState('');
  const [inlineSupContact, setInlineSupContact] = useState('');
  const [inlineSupPhone, setInlineSupPhone] = useState('');
  const [inlineSupEmail, setInlineSupEmail] = useState('');
  const [inlineSupNotes, setInlineSupNotes] = useState('');
  const [inlineSupFramework, setInlineSupFramework] = useState(true);
  const [inlineSupSaving, setInlineSupSaving] = useState(false);

  const onSelectedIdChangeRef = useRef(onSelectedIdChange);
  onSelectedIdChangeRef.current = onSelectedIdChange;
  const lastSyncedSelectedIdRef = useRef<string | null | undefined>(initialSelectedId);
  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  useEffect(() => {
    lastSyncedSelectedIdRef.current = initialSelectedId;
    if (initialSelectedId === undefined || initialSelectedId === selectedIdRef.current) return;
    setSelectedId(initialSelectedId);
    if (initialSelectedId) {
      setFilterScope('all');
    }
    clearHoverPreview();
  }, [initialSelectedId]);

  useEffect(() => {
    if (selectedId === lastSyncedSelectedIdRef.current) return;
    lastSyncedSelectedIdRef.current = selectedId;
    onSelectedIdChangeRef.current?.(selectedId);
  }, [selectedId]);

  // Markera att aktuell användare jobbar med ärendet (och släpp vid stängning)
  useEffect(() => {
    if (!selectedId || !canEdit || !activeUserName) return;
    const current = workorders.find((w) => w.id === selectedId);
    if (!current) return;
    const lock = getRecordLockState(current, activeUserName);
    if (lock.lockedByOther) return;
    let acquired = false;
    if (!lock.locked) {
      acquired = true;
      void onUpdateWorkOrder(selectedId, {
        lockedBy: activeUserName,
        lockedAt: new Date().toISOString(),
      }).catch(() => {});
    }
    return () => {
      if (acquired) {
        void onUpdateWorkOrder(selectedId, { lockedBy: null, lockedAt: null }).catch(() => {});
      }
    };
  }, [selectedId, canEdit, activeUserName]);

  useEffect(() => {
    clearHoverPreview();
    setSideShareFeedback(null);
    setEditingHeader(false);
  }, [filterScope, searchQuery, selectedPropertyId, selectedId]);

  const startEditHeader = (wo: WorkOrder) => {
    headerVersion.current = wo.updatedAt;
    setEditError('');
    setTitleDraft(wo.title || '');
    setCategoryDraft(wo.faultCategory || FAULT_CATEGORIES[0]);
    setEditingHeader(true);
  };

  const handleSaveHeader = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedWo || !canEdit) return;
    const cleanTitle = titleDraft.trim();
    if (!cleanTitle) return;
    const updates: Partial<WorkOrder> = {};
    if (cleanTitle !== selectedWo.title) {
      updates.title = cleanTitle;
    }
    if (categoryDraft && categoryDraft !== selectedWo.faultCategory) {
      updates.faultCategory = categoryDraft;
    }
    if (Object.keys(updates).length === 0) {
      setEditingHeader(false);
      return;
    }
    setSavingHeader(true);
    try {
      await onUpdateWorkOrder(selectedWo.id, { ...updates, expectedUpdatedAt: headerVersion.current });
      setEditingHeader(false);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Ändringen kunde inte sparas.');
    } finally {
      setSavingHeader(false);
    }
  };

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current !== null) {
        window.clearTimeout(hoverTimerRef.current);
        hoverTimerRef.current = null;
      }
      if (sideShareFeedbackTimerRef.current !== null) {
        window.clearTimeout(sideShareFeedbackTimerRef.current);
        sideShareFeedbackTimerRef.current = null;
      }
    };
  }, []);

  const runCreateGpsLookup = (autoSelectClosest: boolean) => {
    setGpsError(false);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsRef(null);
      setGpsExactMatch(false);
      setGpsError(true);
      return;
    }
    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGpsLoading(false);
        const next = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          label: 'Min plats',
          isLive: true,
        };
        setGpsRef(next);
        const ranked = rankNearestProperties(next.lat, next.lng, properties, 4);
        const exact = ranked.length > 0 && ranked[0].distanceMeters <= 150;
        setGpsExactMatch(exact);
        if (autoSelectClosest && ranked.length > 0) {
          chooseCreateLocal(ranked[0].property.id);
        }
      },
      () => {
        setGpsLoading(false);
        setGpsRef(null);
        setGpsExactMatch(false);
        setGpsError(true);
      },
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 60000 }
    );
  };

  const onConsumeCreateFlagRef = useRef(onConsumeCreateFlag);
  onConsumeCreateFlagRef.current = onConsumeCreateFlag;

  useEffect(() => {
    if (!openCreateInitially) return;
    if (canEdit) openCreateForm(initialCreatePropertyId || '');
    onConsumeCreateFlagRef.current?.();
  }, [openCreateInitially, initialCreatePropertyId, canEdit]);

  useEffect(() => {
    if (isCreateOpen) localSearchRef.current?.focus();
  }, [isCreateOpen]);

  useEffect(() => {
    if (!isCreateOpen && !orderModalOpen && !finishModalOpen && !mergeModalOpen && !supplierPreviewToken && !archiveWoModal && !batchArchiveModalOpen && !selectedId) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (archiveWoModal) {
          setArchiveWoModal(null);
        } else if (batchArchiveModalOpen) {
          setBatchArchiveModalOpen(false);
        } else if (supplierPreviewToken) setSupplierPreviewToken(null);
        else if (finishModalOpen) setFinishModalOpen(false);
        else if (orderModalOpen) setOrderModalOpen(false);
        else if (mergeModalOpen) setMergeModalOpen(false);
        else if (isCreateOpen) { if (!createPending.current) setIsCreateOpen(false); }
        else if (selectedId) setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isCreateOpen, orderModalOpen, finishModalOpen, mergeModalOpen, supplierPreviewToken, archiveWoModal, batchArchiveModalOpen, selectedId]);

  const propMap = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);
  const activeSuppliers = useMemo(() => suppliers.filter((s) => !s.archived), [suppliers]);
  const nearestCreateSuggestions = useMemo(
    () => (gpsRef ? rankNearestProperties(gpsRef.lat, gpsRef.lng, properties, 4) : []),
    [gpsRef, properties]
  );
  const localDirectory = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const byProperty = new Map<string, Occupancy[]>();
    for (const occ of occupancies) {
      if (occ.archived || (occ.endDate && occ.endDate <= today)) continue;
      const entries = byProperty.get(occ.propertyId) || [];
      entries.push(occ);
      byProperty.set(occ.propertyId, entries);
    }
    return { byProperty, activeProperties: properties.filter((p) => !p.archived) };
  }, [properties, occupancies]);
  const newProperty = newPropId ? propMap.get(newPropId) : undefined;
  const localOccupancies = localDirectory.byProperty.get(newPropId) || [];
  const newOccupancy = localOccupancies.find((o) => o.id === newOccupancyChoice) ||
    (localOccupancies.length === 1 ? localOccupancies[0] : undefined);
  const newCostCenters = newOccupancy ? occupancyCostCenters(newOccupancy) : [];
  const chosenCenter = newCostCenters.find((cc) => cc.code === newKstChoice);
  const customKstSelected = canEditCreateCosts && newKstChoice === '__custom__';
  const resolvedCreateKst = customKstSelected ? newCustomKst.trim() :
    chosenCenter?.code || (newCostCenters.length === 1 ? newCostCenters[0].code : '');
  const localResults = useMemo(() => {
    const fold = (v: string) => v.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const terms = fold(newLocalSearch.trim()).split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const matches = (label: string) => terms.every((term) => fold(label).includes(term));
    const out: Array<{ property: Property; occupancy?: Occupancy }> = [];
    for (const property of localDirectory.activeProperties) {
      const label = [property.objectNo, property.name, property.address].filter(Boolean).join(' ');
      const units = localDirectory.byProperty.get(property.id) || [];
      if (matches(label)) {
        out.push({ property });
      } else {
        for (const occupancy of units) {
          if (matches(label + ' ' + occupancy.name)) out.push({ property, occupancy });
        }
      }
    }
    return out.slice(0, 15);
  }, [newLocalSearch, localDirectory]);

  useEffect(() => {
    setVisibleCount(WORKORDER_PAGE_SIZE);
  }, [filterScope, selectedPropertyId, assigneeFilter, activeSubTab, deferredSearchQuery]);

  const filtered = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const me = (activeUserName || '').toLowerCase();
    return workorders.filter((w) => {
      const isOpen = w.status !== 'Klart' && w.status !== 'Stängd';
      const isLate = isOpen && w.dueDate && w.dueDate < SYSTEM_TODAY;
      if (activeSubTab === 'assignments' || assigneeFilter === 'mine') {
        const mine =
          (w.assignedTo || '').toLowerCase().includes(me) ||
          (w.involved || []).some((n) => n.toLowerCase().includes(me));
        if (!mine) return false;
      } else if (assigneeFilter !== 'all') {
        if ((w.assignedTo || '') !== assigneeFilter) return false;
      }
      if (filterScope === 'archived') {
        if (!w.archived) return false;
      } else if (filterScope !== 'all' && w.archived) {
        return false;
      }
      if (filterScope === 'open' && !isOpen) return false;
      if (filterScope === 'closed' && isOpen) return false;
      if (filterScope === 'triage' && !isAwaitingInternalPriority(w)) return false;
      if (filterScope === 'prio1' && (!isOpen || w.priority !== 1)) return false;
      if (filterScope === 'late' && !isLate) return false;
      if (filterScope === 'landlord' && w.costResponsibility !== 'landlord') return false;
      if (filterScope === 'fastighet' && w.costResponsibility !== 'fastighet') return false;
      if (selectedPropertyId !== 'all' && w.propertyId !== selectedPropertyId) return false;
      if (q) {
        const propName = propMap.get(w.propertyId)?.name.toLowerCase() || '';
        const text = `${w.caseNo} ${w.title} ${w.description} ${w.faultCategory} ${w.assignedTo} ${w.room || ''} ${propName}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [workorders, activeSubTab, activeUserName, assigneeFilter, filterScope, selectedPropertyId, deferredSearchQuery, propMap]);

  const duplicateMatches = useMemo(() => {
    const words = newTitle
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    if (!newPropId || words.length === 0) return [];
    return workorders.filter((w) => {
      if (w.propertyId !== newPropId) return false;
      if (w.status === 'Klart' || w.status === 'Stängd') return false;
      const hay = `${w.title} ${w.description}`.toLowerCase();
      return words.some((word) => hay.includes(word));
    });
  }, [newPropId, newTitle, workorders]);

  const updateColPref = (key: keyof typeof visibleCols) => {
    const next = { ...visibleCols, [key]: !visibleCols[key] };
    setVisibleCols(next);
    updateProfilePrefs({ woVisibleCols: next });
  };

  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allFilteredSelected =
    filtered.length > 0 && filtered.every((w) => selectedIdSet.has(w.id));

  useEffect(() => {
    setSelectedIds([]);
  }, [filterScope]);

  const toggleSelectBatch = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((w) => w.id));
    }
  };

  const runBatchAction = async (params: {
    action: 'status' | 'assign' | 'close' | 'merge' | 'archive' | 'unarchive';
    ids: string[];
    value?: string;
    targetId?: string;
  }) => {
    if (!onBatchWorkOrders || batchBusy || params.ids.length === 0) return;
    setBatchBusy(true);
    try {
      await onBatchWorkOrders(params);
      setSelectedIds([]);
    } finally {
      setBatchBusy(false);
    }
  };

  const selectedWo = useMemo(
    () => (selectedId ? workorders.find((w) => w.id === selectedId) || null : null),
    [workorders, selectedId]
  );

  useEffect(() => {
    setStatusDraft(selectedWo?.status || 'Ny');
    setStatusError('');
    setFinishModalOpen(false);
  }, [selectedWo?.id]);

  useEffect(() => {
    setStatusDraft(selectedWo?.status || 'Ny');
  }, [selectedWo?.status]);

  const saveActiveStatus = async () => {
    if (!selectedWo || !canEdit || statusSaving || statusDraft === selectedWo.status || !ACTIVE_STATUSES.includes(statusDraft)) return;
    setStatusSaving(true);
    setStatusError('');
    try { await onUpdateWorkOrder(selectedWo.id, { status: statusDraft }); }
    catch (error) { setStatusError(error instanceof Error ? error.message : 'Statusen kunde inte sparas.'); }
    finally { setStatusSaving(false); }
  };

  useEffect(() => {
    descEditing.current = false;
    setEditError('');
    setNewChecklistText('');
  }, [selectedWo?.id]);

  useEffect(() => {
    if (!descEditing.current) setDescDraft(selectedWo?.description || '');
  }, [selectedWo?.id, selectedWo?.description]);

  useLayoutEffect(() => {
    const el = descTextareaRef.current;
    if (!el) return;
    const syncHeight = () => {
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    };
    syncHeight();
    window.addEventListener('resize', syncHeight);
    return () => window.removeEventListener('resize', syncHeight);
  }, [descDraft, selectedWo?.id]);

  const handleCloseDetail = () => {
    setSelectedId(null);
    clearHoverPreview();
    setConfirmDeleteWo(false);
    setUnlockPromptOpen(false);
    onClearSelection?.();
  };

  const handleRowMouseEnter = (e: React.MouseEvent<HTMLElement>, wo: WorkOrder) => {
    if (typeof window === 'undefined' || window.innerWidth < 768) return;
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const cardW = 384;
    const cardH = 290;
    const preferRight = rect.right + 16 + cardW <= window.innerWidth - 16;
    const left = preferRight
      ? rect.right + 14
      : Math.max(16, Math.min(window.innerWidth - cardW - 16, rect.left + Math.min(260, rect.width * 0.4)));
    const top = Math.max(70, Math.min(window.innerHeight - cardH - 16, rect.top - 8));
    hoverTimerRef.current = window.setTimeout(() => {
      hoverTimerRef.current = null;
      setHoveredPreview({ wo, top, left });
    }, 1100);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || createPending.current || !newTitle.trim()) return;
    if (!newProperty || newProperty.archived || newLocalSearch.trim()) {
      setCreateError('Välj en lokal i sökresultatet.');
      return;
    }
    if (localOccupancies.length > 0 && !newOccupancy) {
      setCreateError('Välj vilken verksamhet ärendet gäller.');
      return;
    }
    if ((newCostCenters.length > 0 || customKstSelected) && !resolvedCreateKst) {
      setCreateError('Välj eller skriv ett kostnadsställe.');
      return;
    }
    const days = newPriority === 1 ? 2 : newPriority === 2 ? 7 : 14;
    const computedDueDate = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
    createPending.current = true;
    setCreating(true);
    setCreateError('');
    try {
      const created = await onCreateWorkOrder({
        propertyId: newProperty.id,
        occupancyId: newOccupancy?.id,
        projectId: newProjectId || null,
        title: newTitle.trim(),
        description: newDesc.trim(),
        faultCategory: newCategory,
        room: newRoom.trim(),
        floor: newFloor.trim() || undefined,
        estHours: Number(newEstHours) || undefined,
        priority: newPriority,
        type: 'Felanmälan',
        costResponsibility: newCostResp,
        kstl: resolvedCreateKst,
        ...(customKstSelected ? { customKstlReason: 'Annat kostnadsställe angivet vid felanmälan' } : {}),
        assignedTo: newAssignedTo.trim() || activeUserName || '',
        dueDate: computedDueDate,
        costSek: canEditCreateCosts ? Number(newCostSek) || 0 : 0,
      });
      clearFormDraft('workorder-create', 'new');
      if (!stayOnPageAfterCreate) setSelectedId(created.id);
      setIsCreateOpen(false);
    } catch (error) {
      setCreateError(error instanceof Error ? error.message : 'Ärendet kunde inte sparas. Försök igen.');
    } finally {
      createPending.current = false;
      setCreating(false);
    }
  };

  const regenerateEmailDraft = (
    sup: Supplier | undefined,
    wo: WorkOrder,
    incDesc: boolean,
    incLog: boolean
  ) => {
    const prop = propMap.get(wo.propertyId);
    const { subject, body } = buildOrderEmail({
      supplier: sup,
      property: prop,
      workOrder: wo,
      signerName: activeUserName || wo.assignedTo || 'Lokalsamordnare',
      includeDescription: incDesc,
      includeLatestLog: incLog,
    });
    setOrderSubject(subject);
    setOrderBody(body);
  };

  const openSupplierOrderModal = (wo: WorkOrder) => {
    const defaultSup = activeSuppliers.find((s) => s.id === wo.supplierId);
    setOrderSupplierId(defaultSup?.id || '');
    setIncludeDescInMail(true);
    setIncludeLogInMail(false);
    regenerateEmailDraft(defaultSup, wo, true, false);
    setInlineSupOpen(false);
    setOrderWasSent(false);
    setOrderModalOpen(true);
  };

  const handleSupplierSelectChange = (supId: string) => {
    setOrderSupplierId(supId);
    if (!selectedWo) return;
    const sup = activeSuppliers.find((s) => s.id === supId);
    regenerateEmailDraft(sup, selectedWo, includeDescInMail, includeLogInMail);
  };

  const handleToggleMailOptions = (nextDesc: boolean, nextLog: boolean) => {
    setIncludeDescInMail(nextDesc);
    setIncludeLogInMail(nextLog);
    if (!selectedWo) return;
    const sup = activeSuppliers.find((s) => s.id === orderSupplierId);
    regenerateEmailDraft(sup, selectedWo, nextDesc, nextLog);
  };

  const handleCreateInlineSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateSupplier || !inlineSupCompany.trim()) return;
    setInlineSupSaving(true);
    try {
      const created = await onCreateSupplier({
        company: inlineSupCompany.trim(),
        orgNo: inlineSupOrgNo.trim() || undefined,
        scope: inlineSupScope.trim() || 'Service & installation',
        contactName: inlineSupContact.trim() || 'Kontaktperson',
        email: inlineSupEmail.trim() || 'order@example.invalid',
        phone: inlineSupPhone.trim() || '',
        framework: inlineSupFramework,
        notes: inlineSupNotes.trim() || undefined,
      });
      setOrderSupplierId(created.id);
      if (selectedWo) {
        regenerateEmailDraft(created, selectedWo, includeDescInMail, includeLogInMail);
      }
      setInlineSupOpen(false);
      setInlineSupCompany('');
      setInlineSupOrgNo('');
      setInlineSupScope('');
      setInlineSupContact('');
      setInlineSupPhone('');
      setInlineSupEmail('');
      setInlineSupNotes('');
      setInlineSupFramework(true);
    } finally {
      setInlineSupSaving(false);
    }
  };

  const handleCopyQuickCard = async (wo: WorkOrder) => {
    const sup = suppliers.find((s) => s.id === wo.supplierId);
    const text = buildWorkOrderShareText({
      property: propMap.get(wo.propertyId),
      workOrder: wo,
      supplier: sup,
    });
    try {
      await navigator.clipboard.writeText(text);
      setCopiedQuickCard(true);
      setTimeout(() => setCopiedQuickCard(false), 2200);
    } catch {
      // Fallback ignored
    }
  };

  const showSideShareFeedback = (msg: string, durationMs = 4800) => {
    setSideShareFeedback(msg);
    if (sideShareFeedbackTimerRef.current !== null) {
      window.clearTimeout(sideShareFeedbackTimerRef.current);
    }
    sideShareFeedbackTimerRef.current = window.setTimeout(() => {
      setSideShareFeedback(null);
      sideShareFeedbackTimerRef.current = null;
    }, durationMs);
  };

  const handleConfirmOrder = async () => {
    if (!selectedWo || !orderWasSent || sideShareSending) return;
    const sup = activeSuppliers.find((s) => s.id === orderSupplierId);
    if (!sup || !orderSubject.trim() || !orderBody.trim()) return;
    setSideShareSending(true);
    try {
      await onSendOrder(selectedWo.id, {
        supplierId: sup.id, supplierName: sup.company, supplierEmail: sup.email || '',
        subject: orderSubject, body: orderBody,
      });
      setOrderModalOpen(false);
      showSideShareFeedback('Skickad beställning loggad. Status: Hos leverantör.');
    } catch (error) {
      showSideShareFeedback(error instanceof Error ? error.message : 'Kunde inte logga beställningen.');
    } finally { setSideShareSending(false); }
  };

  const handleShareWorkOrderOutlook = (supplier?: Supplier) => {
    const to = supplier?.email?.trim();
    if (!to || !orderSubject.trim() || !orderBody.trim()) return;
    const outlookWindow = openReusableSideWindow(buildOutlookComposeUrl({
      to, subject: orderSubject, body: orderBody,
    }));
    showSideShareFeedback(outlookWindow
      ? 'Kontrollera mottagaren och skicka i Outlook. Logga sedan beställningen här.'
      : 'Outlook-fönstret gick inte att öppna. Tillåt popupfönster och försök igen.');
  };

  const handleShareWorkOrderTeams = (wo: WorkOrder) => {
    const text = buildWorkOrderShareText({
      property: propMap.get(wo.propertyId), workOrder: wo,
      supplier: suppliers.find((s) => s.id === wo.supplierId),
    });
    openReusableSideWindow(buildTeamsChatUrl(''));
    if (!navigator.clipboard?.writeText) {
      showSideShareFeedback('Teams öppnas. Kopiering är inte tillgänglig i den här webbläsaren.');
      return;
    }
    void navigator.clipboard.writeText(text).then(
      () => showSideShareFeedback('Kopierat. Välj mottagare och klistra in i Teams.'),
      () => showSideShareFeedback('Teams öppnas, men ärendet kunde inte kopieras.')
    );
  };

  const toggleChecklistItem = async (wo: WorkOrder, itemId: string) => {
    const updated = wo.checklist.map((c) => (c.id === itemId ? { ...c, done: !c.done } : c));
    await onUpdateWorkOrder(wo.id, { checklist: updated });
  };

  const handleAddChecklistItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWo || !newChecklistText.trim() || !canEdit) return;
    const nextItem = {
      id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      text: newChecklistText.trim(),
      done: false,
    };
    await onUpdateWorkOrder(selectedWo.id, {
      checklist: [...selectedWo.checklist, nextItem],
    });
    setNewChecklistText('');
  };

  const openFinishModal = (wo: WorkOrder, targetStatus: 'Klart' | 'Stängd' = 'Klart') => {
    setFinishConfirmed(false);
    setFinishTargetStatus(targetStatus);
    setFinishCostSek(wo.costSek || 0);
    setFinishOrderedBy(wo.orderedBy || activeUserName || wo.assignedTo || 'Lokalsamordnare');
    setFinishCostResp(wo.costResponsibility);
    setFinishNote('');
    setFinishModalOpen(true);
  };

  const handleFinishSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWo || !canEdit || !finishConfirmed || finishSaving || selectedWo.status === 'Klart' || selectedWo.status === 'Stängd') return;
    setFinishSaving(true);
    try {
      const costVal = Math.max(0, Number(finishCostSek) || 0);
      const orderer =
        finishOrderedBy.trim() || activeUserName || selectedWo.assignedTo || 'Lokalsamordnare';
      await onUpdateWorkOrder(selectedWo.id, {
        status: finishTargetStatus,
        costSek: costVal,
        orderedBy: orderer,
        costResponsibility: finishCostResp,
      });
      const logMsg = finishNote.trim()
        ? `${finishNote.trim()}${
            costVal > 0 ? ` (Kostnad: ${formatSEK(costVal)}, beställare: ${orderer})` : ''
          }`
        : `Ärende avslutat${
            costVal > 0
              ? ` med kostnad ${formatSEK(costVal)} (beställare: ${orderer})`
              : ''
          }.`;
      await onAddLog(selectedWo.id, activeUserName || orderer, logMsg);
      setFinishModalOpen(false);
    } finally {
      setFinishSaving(false);
    }
  };

  const counts = useMemo(() => {
    const active = workorders.filter((w) => !w.archived);
    const open = active.filter((w) => w.status !== 'Klart' && w.status !== 'Stängd');
    const archived = workorders.filter((w) => Boolean(w.archived));
    return {
      all: workorders.length,
      open: open.length,
      closed: active.length - open.length,
      archived: archived.length,
      triage: open.filter((w) => isAwaitingInternalPriority(w)).length,
      prio1: open.filter((w) => w.priority === 1).length,
      late: open.filter((w) => w.dueDate && w.dueDate < SYSTEM_TODAY).length,
      landlord: active.filter((w) => w.costResponsibility === 'landlord').length,
      fastighet: active.filter((w) => w.costResponsibility === 'fastighet').length,
    };
  }, [workorders]);

  const woColumns = useMemo<TableColumnDef<WorkOrder>[]>(() => {
    const cols: TableColumnDef<WorkOrder>[] = [];
    if (canSelectBatch) {
      cols.push({
        key: '_batch',
        label: '',
        fixedFirst: true,
        sortable: false,
        thClassName: 'w-9',
        tdClassName: 'w-9',
        render: (wo) => {
          const checked = selectedIdSet.has(wo.id);
          return (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSelectBatch(wo.id);
              }}
              className="text-teal-700 inline-flex items-center justify-center p-0.5 rounded hover:bg-teal-50 cursor-pointer"
              title={checked ? `Avmarkera ${wo.title}` : `Markera ${wo.title}`} aria-label={checked ? `Avmarkera ${wo.title}` : `Markera ${wo.title}`}
              aria-pressed={checked}
            >
              {checked ? (
                <CheckSquare className="w-4 h-4" />
              ) : (
                <Square className="w-4 h-4 text-slate-400" />
              )}
            </button>
          );
        },
      });
    }
    if (visibleCols.caseNo) {
      cols.push({
        key: 'caseNo',
        label: 'Ärendenr',
        sortValue: (w) => w.caseNo,
        thClassName: 'hidden sm:table-cell',
        tdClassName: 'font-mono text-slate-600 whitespace-nowrap tabular-nums hidden sm:table-cell',
        render: (w) => w.caseNo,
      });
    }
    cols.push({
      key: 'title',
      label: 'Ärende',
      sortValue: (w) => w.title,
      render: (w) => {
        const latestLog = w.logs[0];
        const prop = propMap.get(w.propertyId);
        const lock = getRecordLockState(w, activeUserName);
        return (
          <div className="min-w-0 max-w-md space-y-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  clearHoverPreview();
                  setSelectedId(w.id);
                }}
                className="min-w-0 text-left text-xs sm:text-sm font-bold text-slate-900 group-hover:text-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 line-clamp-1 cursor-pointer"
              >
                {w.title}
              </button>
              {lock.locked && lock.lockedBy && (
                <span
                  className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 whitespace-nowrap"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, transparent)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-warn)',
                  }}
                  title={`Redigeras just nu av ${lock.lockedBy}`}
                >
                  Jobbar nu: {lock.lockedBy}
                </span>
              )}
              {firstLineStatus(w.firstLineChecklist) === 'ej-genomford' && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 whitespace-nowrap bg-amber-50 border-amber-300 text-amber-800">
                  Första linjen ej genomförd
                </span>
              )}
              {firstLineStatus(w.firstLineChecklist) === 'akut' && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 whitespace-nowrap bg-red-50 border-red-300 text-red-800">
                  Akut fara — checklista ofullständig
                </span>
              )}
              {firstLineStatus(w.firstLineChecklist) === 'genomford' && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 whitespace-nowrap bg-emerald-50 border-emerald-300 text-emerald-800">
                  Första linjen genomförd
                </span>
              )}
            </div>
            <p className="sm:hidden text-[11px] text-slate-600 truncate">
              {prop?.name || 'Okänd lokal'} · {w.caseNo}
              {w.assignedTo ? ` · ${w.assignedTo}` : ''}
            </p>
            {w.description && (
              <p className="hidden sm:block text-[11px] text-slate-500 truncate">{w.description}</p>
            )}
            {latestLog && (
              <p className="hidden md:block text-[11px] text-slate-600 truncate">
                Logg ({latestLog.by}): {latestLog.text}
              </p>
            )}
          </div>
        );
      },
    });
    cols.push({
      key: 'status',
      label: 'Status',
      sortValue: (w) => w.status,
      tdClassName: 'whitespace-nowrap',
      render: (w) => (
        <span
          className={`text-[11px] font-medium px-2 py-0.5 rounded border ${getWorkOrderStatusStyle(
            w.status
          )}`}
        >
          {w.status}
        </span>
      ),
    });
    cols.push({
      key: 'priority',
      label: 'Prio',
      sortValue: (w) => w.priority,
      tdClassName: 'whitespace-nowrap',
      render: (w) => (
        <span className={w.priority === 1 ? 'font-semibold text-rose-700' : 'text-slate-600'}>
          P{w.priority}
        </span>
      ),
    });
    cols.push({
      key: 'property',
      label: 'Lokal',
      sortValue: (w) => propMap.get(w.propertyId)?.name || '',
      thClassName: 'hidden sm:table-cell',
      tdClassName: 'hidden sm:table-cell',
      render: (w) => {
        const p = propMap.get(w.propertyId);
        return (
          <div className="min-w-0 max-w-xs">
            <p className="text-xs font-semibold text-teal-800 truncate">{p?.name || 'Okänd lokal'}</p>
            {p?.facilityType && (
              <p className="text-[11px] text-slate-500 truncate">{p.facilityType}</p>
            )}
          </div>
        );
      },
    });
    if (visibleCols.room) {
      cols.push({
        key: 'room',
        label: 'Rum / Plats',
        sortValue: (w) => w.room || '',
        thClassName: 'hidden lg:table-cell',
        tdClassName: 'text-slate-600 whitespace-nowrap hidden lg:table-cell',
        render: (w) => w.room || '–',
      });
    }
    if (visibleCols.assigned) {
      cols.push({
        key: 'assignedTo',
        label: 'Handläggare',
        sortValue: (w) => w.assignedTo || '',
        thClassName: 'hidden md:table-cell',
        tdClassName: 'text-slate-700 whitespace-nowrap hidden md:table-cell',
        render: (w) => w.assignedTo || '–',
      });
    }
    if (visibleCols.dueDate) {
      cols.push({
        key: 'dueDate',
        label: 'Förfaller',
        sortValue: (w) => w.dueDate || '9999-12-31',
        thClassName: 'hidden sm:table-cell',
        tdClassName: 'whitespace-nowrap tabular-nums hidden sm:table-cell',
        render: (w) => {
          const isOpen = w.status !== 'Klart' && w.status !== 'Stängd';
          const overdueDays =
            isOpen && w.dueDate && w.dueDate < SYSTEM_TODAY
              ? Math.abs(dayDiff(SYSTEM_TODAY, w.dueDate))
              : 0;
          return (
            <span className={overdueDays > 0 ? 'font-semibold text-rose-700' : 'text-slate-600'}>
              {formatDate(w.dueDate)}
              {overdueDays > 0 ? ` (${overdueDays}d sen)` : ''}
            </span>
          );
        },
      });
    }
    if (visibleCols.cost) {
      cols.push({
        key: 'costSek',
        label: 'Kostnad',
        align: 'right',
        sortValue: (w) => w.costSek || 0,
        thClassName: 'hidden lg:table-cell',
        tdClassName: 'text-right font-mono tabular-nums text-slate-700 whitespace-nowrap hidden lg:table-cell',
        render: (w) => (w.costSek > 0 ? formatSEK(w.costSek) : '–'),
      });
    }
    cols.push({
      key: '_chevron',
      label: '',
      sortable: false,
      align: 'right',
      thClassName: 'hidden sm:table-cell',
      tdClassName: 'text-right w-8 hidden sm:table-cell',
      render: () => (
        <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-teal-700 inline transition-colors" />
      ),
    });
    return cols;
  }, [canSelectBatch, selectedIdSet, visibleCols, propMap]);

  const woTable = useTablePrefs('wo', woColumns, filtered, { key: 'dueDate', dir: 1 });

  return (
    <div
      className="space-y-4 relative"
    >
      {selectedWo &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop z-[55]"
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedWo.caseNo} ${selectedWo.title}`}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSelectedId(null);
            }}
          >
            <DetailDialogPanel
              key={selectedWo.id}
              helpTitle="Ärende"
              helpText="Felbeskrivningen visas först. Prioritet, ansvarig och förfallodatum finns under Stamdata & Utförande. Fastighetshjälpen håller sig borta tills du tar fram honom här under ?."
              helpContent={(
              <FastighetshjalpenSuggestionPanel
                workorder={selectedWo}
                workorders={workorders}
                learnedState={moduleConfig?.aiState ?? null}
                canEdit={canEdit}
                onApply={async (updates, learned) => {
                  await onUpdateWorkOrder(selectedWo.id, updates);
                  await onAiLearnedState?.(learned);
                }}
                onResetLearned={async () => {
                  const { emptyAiState } = await import('../utils/aiMotor.ts');
                  await onAiLearnedState?.(emptyAiState());
                }}
              />
              )}
            >
          <header className="ds-detail-dialog-header px-4 sm:px-5 pt-4 pb-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span
                className="font-mono text-xs font-semibold tabular-nums"
                style={{ color: 'var(--ds-muted)' }}
              >
                {selectedWo.caseNo}
              </span>
              <label className="text-xs font-medium">Status
                <select aria-label="Ärendestatus" className="ds-input ml-2 w-auto" value={statusDraft} disabled={!canEdit || statusSaving}
                  onChange={(e) => setStatusDraft(e.target.value as WorkOrderStatus)}>
                  {!ACTIVE_STATUSES.includes(selectedWo.status) && <option value={selectedWo.status}>{selectedWo.status}</option>}
                  {ACTIVE_STATUSES.map((s) => <option value={s} key={s}>{s}</option>)}
                </select>
              </label>
              {canEdit && statusDraft !== selectedWo.status && (
                <button type="button" className="ds-btn-secondary text-xs" disabled={statusSaving} onClick={saveActiveStatus}>{statusSaving ? 'Sparar…' : 'Spara status'}</button>
              )}
              {canEdit && ACTIVE_STATUSES.includes(selectedWo.status) && (
                <button type="button" onClick={() => openFinishModal(selectedWo)} className="ds-btn-secondary text-xs">Avsluta ärende…</button>
              )}
              {statusError && <p role="alert" className="text-xs" style={{ color: 'var(--ds-danger)' }}>{statusError}</p>}
            </div>

            <div className="order-first sm:order-none w-full sm:w-auto flex flex-wrap items-center gap-1.5">
              <IconActionButton action="export"
                type="button"
                onClick={() =>
                  exportWorkOrderPdf({
                    workOrder: selectedWo,
                    property: propMap.get(selectedWo.propertyId),
                  })
                }
                title="Exportera arbetsorder till PDF" aria-label="Exportera arbetsorder till PDF"
                data-tooltip="PDF"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <FileText className="w-4 h-4" style={{ color: 'var(--ds-accent)' }} />
              </IconActionButton>
              {canEdit && onCloneWorkOrder && (
                <IconActionButton
                  type="button"
                  onClick={async () => {
                    const cloned = await onCloneWorkOrder(selectedWo.id);
                    setSelectedId(cloned.id);
                  }}
                  title="Klona ärende" aria-label="Klona ärende"
                  data-tooltip="Klona"
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                >
                  <CopyPlus className="w-4 h-4" />
                </IconActionButton>
              )}
              {canEdit && (
                <IconActionButton action="archive"
                  type="button"
                  onClick={async () => {
                    if (selectedWo.archived) {
                      await onUpdateWorkOrder(selectedWo.id, {
                        archived: false,
                        archivedAt: undefined,
                      });
                    } else {
                      setArchiveWoModal(selectedWo);
                    }
                  }}
                  title={selectedWo.archived ? 'Återställ ärende från arkiv' : 'Arkivera ärende'} aria-label={selectedWo.archived ? 'Återställ ärende från arkiv' : 'Arkivera ärende'}
                  data-tooltip={selectedWo.archived ? 'Återställ' : 'Arkivera'}
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  style={{ color: 'var(--ds-warn)' }}
                >
                  <Archive className="w-4 h-4" />
                </IconActionButton>
              )}
              {canEdit && selectedWo.locked && onUnlockWorkOrder && (
                <button
                  type="button"
                  onClick={() => setUnlockPromptOpen((v) => !v)}
                  title="Lås upp ett stängt/låst ärende"
                  className="ds-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
                  style={{
                    color: 'var(--ds-warn)',
                    borderColor: 'var(--ds-warn)',
                  }}
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Lås upp</span>
                </button>
              )}
              {canOrder && (
                <IconActionButton
                  type="button"
                  disabled={sideShareSending}
                  onClick={() => openSupplierOrderModal(selectedWo)}
                  title="Förbered beställning i Outlook" aria-label="Förbered beställning i Outlook"
                  data-tooltip="Outlook-utkast"
                  className="ds-icon-btn ds-btn-secondary cursor-pointer disabled:opacity-60"
                >
                  <OutlookBrandIcon className="w-4 h-4" />
                </IconActionButton>
              )}
              <IconActionButton action="share"
                type="button"
                onClick={() => handleShareWorkOrderTeams(selectedWo)}
                aria-label="Dela ärende via Teams i sidofönster"
                title="Dela ärende via Teams (öppnas i återanvändbart sidofönster)"
                data-tooltip="Teams"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <TeamsBrandIcon className="w-4 h-4" />
              </IconActionButton>
              <IconActionButton action="close"
                type="button"
                onClick={handleCloseDetail}
                title="Stäng ärende och gå tillbaka" aria-label="Stäng ärende och gå tillbaka"
                data-tooltip="Stäng"
                data-tooltip-align="right"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>
          </header>
          <div className="ds-detail-dialog-body p-4 sm:p-5 space-y-4" tabIndex={0} aria-label="Ärendeinnehåll">

          {sideShareFeedback && !orderModalOpen && (
            <div
              role="status"
              aria-live="polite"
              className="px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--ds-surface-2)',
                border: '1px solid var(--ds-border)',
                color: 'var(--ds-accent)',
              }}
            >
              <span>{sideShareFeedback}</span>
              <IconActionButton action="close"
                type="button"
                onClick={() => setSideShareFeedback(null)}
                title="Stäng meddelande" aria-label="Stäng meddelande"
                className="p-0.5 rounded hover:opacity-80 cursor-pointer shrink-0"
                style={{ color: 'var(--ds-muted)' }}
              >
                <X className="w-3.5 h-3.5" />
              </IconActionButton>
            </div>
          )}

          {unlockPromptOpen && selectedWo.locked && onUnlockWorkOrder && (
            <div
              className="p-3 rounded-xl flex flex-wrap items-center gap-2 text-xs"
              style={{
                backgroundColor: 'var(--ds-surface-2)',
                border: '1px solid var(--ds-warn)',
              }}
            >
              <Lock className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-warn)' }} />
              <input
                type="text"
                value={unlockReason}
                onChange={(e) => setUnlockReason(e.target.value)}
                placeholder="Orsak till upplåsning (loggas i historik)..."
                className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded text-xs"
                style={{
                  backgroundColor: 'var(--ds-surface)',
                  color: 'var(--ds-ink)',
                  border: '1px solid var(--ds-border)',
                }}
              />
              <button
                type="button"
                onClick={async () => {
                  await onUnlockWorkOrder(
                    selectedWo.id,
                    unlockReason.trim() || 'Behov av komplettering'
                  );
                  setUnlockPromptOpen(false);
                  setUnlockReason('');
                }}
                className="px-3 py-1.5 rounded text-white font-semibold cursor-pointer"
                style={{ backgroundColor: 'var(--ds-warn)' }}
              >
                Bekräfta upplåsning
              </button>
            </div>
          )}

          {/* Full-width Top Card: Case Identity + Felbeskrivning */}
          <div
            className="p-4 sm:p-5 space-y-2.5"
            style={{
              backgroundColor: 'var(--ds-surface)',
              border: '1px solid var(--ds-border)',
              borderRadius: 'var(--ds-radius)',
              boxShadow: 'var(--ds-shadow)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 min-w-0">
                <span
                  className="font-mono font-semibold tabular-nums"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  {selectedWo.caseNo}
                </span>
                <span className="font-semibold" style={{ color: 'var(--ds-accent)' }}>
                  {propMap.get(selectedWo.propertyId)?.name || 'Okänd lokal'}
                  {propMap.get(selectedWo.propertyId)?.facilityType
                    ? ` · ${propMap.get(selectedWo.propertyId)?.facilityType}`
                    : ''}
                  {selectedWo.room ? ` · ${selectedWo.room}` : ''}
                </span>
                {propMap.get(selectedWo.propertyId)?.address && (
                  <span style={{ color: 'var(--ds-muted)' }}>
                    · {propMap.get(selectedWo.propertyId)?.address}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!editingHeader && (
                  <span className="font-medium" style={{ color: 'var(--ds-muted)' }}>
                    {selectedWo.faultCategory || selectedWo.type}
                  </span>
                )}
                {canEdit && !editingHeader && (
                  <IconActionButton action="edit"
                    type="button"
                    onClick={() => startEditHeader(selectedWo)}
                    aria-label="Ändra rubrik och kategori"
                    title="Ändra rubrik och kategori"
                    data-tooltip="Ändra"
                    className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </IconActionButton>
                )}
              </div>
            </div>

            {editError && <p role="alert" className="text-xs text-[var(--ds-danger)]">{editError}</p>}
            {editingHeader ? (
              <form
                onSubmit={(e) => void handleSaveHeader(e)}
                className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-0.5"
              >
                <input
                  type="text"
                  value={titleDraft}
                  onChange={(e) => setTitleDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setEditingHeader(false);
                  }}
                  aria-label="Rubrik"
                  placeholder="Rubrik"
                  autoFocus
                  required
                  className="ds-input flex-1 text-sm font-semibold"
                />
                <select
                  value={categoryDraft}
                  onChange={(e) => setCategoryDraft(e.target.value)}
                  aria-label="Kategori"
                  className="ds-input sm:w-52 text-xs font-medium cursor-pointer"
                >
                  {categoryDraft &&
                    !FAULT_CATEGORIES.includes(categoryDraft as (typeof FAULT_CATEGORIES)[number]) && (
                      <option value={categoryDraft}>{categoryDraft}</option>
                    )}
                  {FAULT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="submit"
                    disabled={savingHeader || !titleDraft.trim()}
                    aria-label="Spara"
                    title="Spara"
                    className="ds-icon-btn ds-btn-primary cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <IconActionButton action="close"
                    type="button"
                    disabled={savingHeader}
                    onClick={() => setEditingHeader(false)}
                    aria-label="Avbryt"
                    title="Avbryt"
                    className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </IconActionButton>
                </div>
              </form>
            ) : (
              <h1
                className="text-lg font-bold leading-snug"
                style={{ color: 'var(--ds-ink)' }}
              >
                {selectedWo.title}
              </h1>
            )}

            {selectedWo.mergedInto && (() => {
              const targetWo = workorders.find((w) => w.id === selectedWo.mergedInto);
              return (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg border text-xs"
                  style={{
                    backgroundColor: 'var(--ds-accent-soft)',
                    borderColor: 'var(--ds-border)',
                  }}
                >
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Merge className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Sammanslaget in i{' '}
                      <strong>{targetWo ? `${targetWo.caseNo} — ${targetWo.title}` : selectedWo.mergedInto}</strong>
                    </span>
                  </span>
                  {targetWo && (
                    <button
                      type="button"
                      onClick={() => setSelectedId(targetWo.id)}
                      className="ds-btn-secondary text-xs cursor-pointer"
                    >
                      Öppna huvudärende
                    </button>
                  )}
                </div>
              );
            })()}

            <div
              className="pt-2.5"
              style={{ borderTop: '1px solid var(--ds-border-soft)' }}
            >
              <label
                className="block text-[11px] font-semibold uppercase tracking-wider mb-1.5"
                style={{ color: 'var(--ds-muted)' }}
              >
                Beskrivning av fel
              </label>
              <textarea
                ref={descTextareaRef}
                rows={1}
                disabled={!canEdit}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                onFocus={() => {
                  if (!descEditing.current) descVersion.current = selectedWo.updatedAt;
                  descEditing.current = true;
                  setEditError('');
                }}
                onBlur={() => {
                  if (!canEdit) return;
                  if (descDraft === (selectedWo.description || '')) {
                    descEditing.current = false;
                    return;
                  }
                  void onUpdateWorkOrder(selectedWo.id, { description: descDraft, expectedUpdatedAt: descVersion.current })
                    .then(() => { descEditing.current = false; })
                    .catch((error) => setEditError(error instanceof Error ? error.message : 'Beskrivningen kunde inte sparas.'));
                }}
                placeholder="Ingen felbeskrivning angiven."
                className="w-full px-3 py-2.5 text-sm leading-relaxed rounded-lg overflow-hidden resize-none disabled:opacity-75 focus:outline-none"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  color: 'var(--ds-ink)',
                  border: '1px solid var(--ds-border-soft)',
                }}
              />
            </div>
          </div>

          {/* Stamdata & Utförande */}
          <div
            className="p-4 sm:p-5 space-y-3.5"
            style={{
              backgroundColor: 'var(--ds-surface)',
              border: '1px solid var(--ds-border)',
              borderRadius: 'var(--ds-radius)',
              boxShadow: 'var(--ds-shadow)',
            }}
          >
            <h2
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--ds-muted)' }}
            >
              Stamdata &amp; Utförande
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">

              <div>
                <label
                  className="block text-[11px] font-medium mb-1"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Prioritet (intern)
                </label>
                <select
                  disabled={!canEdit}
                  value={selectedWo.priority}
                  onChange={(e) =>
                    onUpdateWorkOrder(selectedWo.id, {
                      priority: Number(e.target.value) as 1 | 2 | 3,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    color: 'var(--ds-ink)',
                    border: '1px solid var(--ds-border)',
                  }}
                >
                  <option value={1}>Prio 1 · Akut</option>
                  <option value={2}>Prio 2 · Normal</option>
                  <option value={3}>Prio 3 · Låg</option>
                </select>
              </div>

              <div>
                <label
                  className="block text-[11px] font-medium mb-1"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Ansvarig
                </label>
                <PersonPicker
                  compact
                  users={users}
                  workorders={workorders}
                  disabled={!canEdit}
                  value={selectedWo.assignedTo}
                  onChange={(name) =>
                    onUpdateWorkOrder(selectedWo.id, { assignedTo: name })
                  }
                  ariaLabel="Välj ansvarig"
                />
              </div>

              <div>
                <label
                  className="block text-[11px] font-medium mb-1"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Förfallodatum
                </label>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={selectedWo.dueDate || ''}
                  onChange={(e) =>
                    onUpdateWorkOrder(selectedWo.id, { dueDate: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    color: 'var(--ds-ink)',
                    border: '1px solid var(--ds-border)',
                  }}
                />
              </div>

              <div>
                <label
                  className="block text-[11px] font-medium mb-1"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Kostnad (kr)
                </label>
                <input
                  type="number"
                  min={0}
                  disabled={!canEdit}
                  value={selectedWo.costSek}
                  onChange={(e) =>
                    onUpdateWorkOrder(selectedWo.id, {
                      costSek: Number(e.target.value) || 0,
                      orderedBy:
                        selectedWo.orderedBy ||
                        activeUserName ||
                        selectedWo.assignedTo,
                    })
                  }
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums rounded-lg disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    color: 'var(--ds-ink)',
                    border: '1px solid var(--ds-border)',
                  }}
                />
              </div>

              <div>
                <label
                  className="block text-[11px] font-medium mb-1"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Beställare
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={selectedWo.orderedBy ?? ''}
                  placeholder={selectedWo.assignedTo || 'Vem som beställde'}
                  onChange={(e) =>
                    onUpdateWorkOrder(selectedWo.id, { orderedBy: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    color: 'var(--ds-ink)',
                    border: '1px solid var(--ds-border)',
                  }}
                />
              </div>

              {onSetLinkedReminder && !selectedWo.archived && <div>
                <p className="block text-[11px] font-medium mb-1" style={{color:'var(--ds-muted)'}}>Personlig påminnelse</p>
                <LinkedReminderButton when={linkedReminderOf?.(selectedWo.id)} onClick={()=>onSetLinkedReminder(selectedWo)}/>
              </div>}

              <div>
                <label
                  className="block text-[11px] font-medium mb-1"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Våning / Rum
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={selectedWo.floor || ''}
                  placeholder="T.ex. Plan 2"
                  onChange={(e) =>
                    onUpdateWorkOrder(selectedWo.id, { floor: e.target.value })
                  }
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    color: 'var(--ds-ink)',
                    border: '1px solid var(--ds-border)',
                  }}
                />
              </div>
            </div>

            <div>
              <label
                className="block text-[11px] font-medium mb-1"
                style={{ color: 'var(--ds-muted)' }}
              >
                Inblandade
              </label>
              <input
                type="text"
                disabled={!canEdit}
                value={(selectedWo.involved || []).join(', ')}
                placeholder="Namn/roll (komma-separerat)..."
                onChange={(e) =>
                  onUpdateWorkOrder(selectedWo.id, {
                    involved: e.target.value
                      .split(',')
                      .map((s) => s.trim())
                      .filter(Boolean),
                  })
                }
                className="w-full px-2.5 py-1.5 text-xs rounded-lg disabled:opacity-60"
                style={{
                  backgroundColor: 'var(--ds-surface)',
                  color: 'var(--ds-ink)',
                  border: '1px solid var(--ds-border)',
                }}
              />
            </div>
          </div>

          {/* 2-Column Workbench Grid */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
            {/* LEFT COLUMN: Bilder & dokument → första linjen (Fastighetshjälpen bor under ?, inte i synfältet) */}
            <div className="xl:col-span-5 space-y-4">
              <EntityFilesPanel
                scope="workorder"
                parentId={selectedWo.id}
                title="Bilder & dokument"
                simpleMode
                entityTitle={`${selectedWo.caseNo} ${selectedWo.title}`}
                propertyName={propMap.get(selectedWo.propertyId)?.name}
                activeUserName={activeUserName || 'Lokalsamordnare'}
                canEdit={canEdit}
                onFileEvent={(txt) =>
                  onAddLog(selectedWo.id, activeUserName || 'Lokalsamordnare', txt)
                }
              />

              {selectedWo.firstLineChecklist && (
                <div
                  className="p-4 sm:p-5 space-y-2"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    border: '1px solid var(--ds-border)',
                    borderRadius: 'var(--ds-radius)',
                    boxShadow: 'var(--ds-shadow)',
                  }}
                >
                  <h2
                    className="text-xs font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Första linjen-checklista
                  </h2>
                  <ul className="text-xs space-y-1" style={{ color: 'var(--ds-ink)' }}>
                    {checklistSummaryLines(selectedWo.firstLineChecklist).map((line, i) => (
                      <li key={i} className={i === 0 ? 'font-semibold' : ''}>
                        {line}
                      </li>
                    ))}
                  </ul>
                  {firstLineStatus(selectedWo.firstLineChecklist) === 'genomford' && (
                    <p className="text-xs font-medium text-emerald-700">
                      Första linjen genomförd och felet kvarstår — redo för intern
                      tilldelning eller leverantör.
                    </p>
                  )}
                  {firstLineStatus(selectedWo.firstLineChecklist) === 'ej-genomford' && (
                    <p className="text-xs font-medium text-amber-700">
                      Första linjen ej genomförd — be verksamheten/vaktmästaren göra
                      grundkontrollerna innan leverantör beställs.
                    </p>
                  )}
                  {(() => {
                    const bundle = bundlingCandidates(workorders, selectedWo);
                    return bundle.length > 0 ? (
                      <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                        Bundling: {bundle.length} öppet ärende
                        {bundle.length === 1 ? '' : 'n'} till på samma fastighet och
                        kategori ({bundle.map((b) => b.caseNo).join(', ')}) — ta dem vid
                        samma leverantörsbesök, en inställelse i stället för flera.
                      </p>
                    ) : null;
                  })()}
                </div>
              )}


            </div>

            {/* RIGHT COLUMN: Checklista → Meddelanden → Leverantörsbeställningar */}
            <div className="xl:col-span-7 space-y-4">
              {(() => {
                const items = selectedWo.checklist || [];
                const doneCount = items.filter((c) => c.done).length;
                const pct = items.length > 0 ? Math.round((doneCount / items.length) * 100) : 0;
                return (
                  <div
                    className="rounded-xl overflow-hidden"
                    style={{
                      backgroundColor: 'var(--ds-surface)',
                      border: '1px solid var(--ds-border)',
                      borderRadius: 'var(--ds-radius)',
                      boxShadow: 'var(--ds-shadow)',
                    }}
                  >
                    <div
                      className="px-4 py-3 flex items-center justify-between gap-2"
                      style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
                    >
                      <div className="flex items-center gap-2">
                        <CheckSquare className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                        <h3 className="text-sm font-semibold tracking-tight" style={{ color: 'var(--ds-ink-strong)' }}>
                          Checklista
                        </h3>
                      </div>
                      <span
                        className="font-mono text-[11px] font-semibold tabular-nums px-2 py-0.5 rounded-md"
                        style={{
                          backgroundColor:
                            items.length > 0 && doneCount === items.length
                              ? 'color-mix(in srgb, var(--ds-ok) 16%, transparent)'
                              : 'var(--ds-surface-2)',
                          color:
                            items.length > 0 && doneCount === items.length
                              ? 'var(--ds-ok)'
                              : 'var(--ds-muted)',
                        }}
                      >
                        {doneCount}/{items.length} klara
                      </span>
                    </div>

                    {items.length > 0 && (
                      <div className="h-1 w-full" style={{ backgroundColor: 'var(--ds-surface-2)' }}>
                        <div
                          className="h-full transition-all duration-200"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: pct === 100 ? 'var(--ds-ok)' : 'var(--ds-accent)',
                          }}
                        />
                      </div>
                    )}

                    <div className="p-3 space-y-2">
                      {items.length === 0 ? (
                        <p className="text-xs py-1" style={{ color: 'var(--ds-muted)' }}>
                          Inga punkter i checklistan ännu.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {items.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-start gap-2 rounded-lg px-2.5 py-2 border transition-colors"
                              style={{
                                backgroundColor: item.done
                                  ? 'color-mix(in srgb, var(--ds-ok) 7%, var(--ds-surface-2))'
                                  : 'var(--ds-surface-2)',
                                borderColor: 'var(--ds-border-soft)',
                              }}
                            >
                              <button
                                type="button"
                                disabled={!canEdit}
                                onClick={() => canEdit && void toggleChecklistItem(selectedWo, item.id)}
                                className={`ds-no-touch-min flex-1 flex items-start gap-2 text-left text-xs ${
                                  canEdit ? 'cursor-pointer' : 'cursor-default'
                                }`}
                              >
                                {item.done ? (
                                  <CheckSquare
                                    className="w-4 h-4 mt-0.5 shrink-0"
                                    style={{ color: 'var(--ds-ok)' }}
                                  />
                                ) : (
                                  <Square
                                    className="w-4 h-4 mt-0.5 shrink-0"
                                    style={{ color: 'var(--ds-accent)' }}
                                  />
                                )}
                                <span
                                  className={`leading-snug ${
                                    item.done ? 'line-through opacity-70' : 'font-medium'
                                  }`}
                                  style={{ color: 'var(--ds-ink-strong)' }}
                                >
                                  {item.text}
                                </span>
                              </button>
                              {canEdit && (
                                <IconActionButton action="close"
                                  type="button"
                                  onClick={() =>
                                    void onUpdateWorkOrder(selectedWo.id, {
                                      checklist: items.filter((c) => c.id !== item.id),
                                    })
                                  }
                                  title={`Ta bort ${item.text}`} aria-label={`Ta bort ${item.text}`}
                                  className="ds-no-touch-min p-0.5 rounded opacity-50 hover:opacity-100 cursor-pointer shrink-0"
                                  style={{ color: 'var(--ds-muted)' }}
                                >
                                  <X className="w-3.5 h-3.5" />
                                </IconActionButton>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {canEdit && (
                        <form onSubmit={handleAddChecklistItem} className="flex gap-1.5 pt-1">
                          <input
                            type="text"
                            value={newChecklistText}
                            onChange={(e) => setNewChecklistText(e.target.value)}
                            placeholder="+ Lägg till punkt i checklistan..."
                            className="flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg focus:outline-none"
                            style={{
                              backgroundColor: 'var(--ds-surface-2)',
                              color: 'var(--ds-ink)',
                              border: '1px solid var(--ds-border)',
                            }}
                          />
                          <button
                            type="submit"
                            disabled={!newChecklistText.trim()}
                            className="ds-no-touch-min px-2.5 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
                            style={{
                              backgroundColor: 'var(--ds-surface)',
                              color: 'var(--ds-accent)',
                              border: '1px solid var(--ds-border)',
                              borderRadius: 'var(--ds-btn-r)',
                            }}
                          >
                            Lägg till
                          </button>
                        </form>
                      )}
                    </div>
                  </div>
                );
              })()}

              <EntityActivityPanel
                entries={selectedWo.logs || []}
                canEdit={canEdit}
                onAddEntry={(txt) =>
                  onAddLog(selectedWo.id, activeUserName || 'Lokalsamordnare', txt)
                }
              />

              {selectedWo.orders.length > 0 && (
                <div
                  className="p-4 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    border: '1px solid var(--ds-border)',
                    borderRadius: 'var(--ds-radius)',
                    boxShadow: 'var(--ds-shadow)',
                  }}
                >
                  <p
                    className="text-[11px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Leverantörsbeställningar ({selectedWo.orders.length})
                  </p>
                  {selectedWo.orders.map((ord) => (
                    <div
                      key={ord.id}
                      className="p-2.5 rounded-lg text-xs space-y-1.5"
                      style={{
                        backgroundColor: 'var(--ds-surface-2)',
                        border: '1px solid var(--ds-border)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5 font-semibold">
                        <span style={{ color: 'var(--ds-ink)' }}>{ord.supplierName}</span>
                        <span
                          className="font-mono text-[11px] tabular-nums"
                          style={{ color: 'var(--ds-ok)' }}
                        >
                          {formatDate(ord.sentAt)}
                          {ord.supplierAction ? ` · ${ord.supplierAction}` : ''}
                        </span>
                      </div>
                      <p style={{ color: 'var(--ds-muted)' }}>{ord.subject}</p>
                      {ord.supplierNote && (
                        <p
                          className="rounded px-2 py-1 text-[11px]"
                          style={{
                            backgroundColor: 'var(--ds-surface)',
                            color: 'var(--ds-ink)',
                            border: '1px solid var(--ds-border-soft)',
                          }}
                        >
                          Svar: {ord.supplierNote} ({ord.supplierReportedAt})
                        </p>
                      )}
                      {ord.supToken && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <IconActionButton action="link"
                            type="button"
                            onClick={async () => {
                              const url = `${window.location.origin}/?supplier=${encodeURIComponent(ord.supToken!)}`;
                              try {
                                await navigator.clipboard.writeText(url);
                                setCopiedSupTokenId(ord.id);
                                setTimeout(() => setCopiedSupTokenId(null), 2000);
                              } catch {
                                // ignore clipboard
                              }
                            }}
                            className="ds-no-touch-min inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium cursor-pointer"
                            style={{
                              backgroundColor: 'var(--ds-surface)',
                              color: 'var(--ds-ink)',
                              border: '1px solid var(--ds-border)',
                            }}
                          >
                            <Link2 className="w-3 h-3" />
                            <span>
                              {copiedSupTokenId === ord.id
                                ? 'Länk kopierad!'
                                : 'Kopiera rapportlänk'}
                            </span>
                          </IconActionButton>
                          <IconActionButton action="open"
                            type="button"
                            onClick={() => setSupplierPreviewToken(ord.supToken!)}
                            className="ds-no-touch-min ds-btn-primary inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium cursor-pointer"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Öppna leverantörsvy</span>
                          </IconActionButton>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
          </div>
            </DetailDialogPanel>
          </div>,
          document.body
        )}

      {/* FULL-WIDTH WORKORDERS LIST WITH DESKTOP HOVER OVERVIEW */}
      <>
          {/* Header & Sub-Navigation Tabs */}
          <div className="ds-page-header">
            <div className="flex flex-wrap items-center gap-3">
              <h1
                className="text-2xl font-bold tracking-tight"
                style={{ color: 'var(--ds-ink-strong)' }}
              >
                Ärenden
              </h1>
              <div className="ds-segmented ds-segmented-wrap" role="tablist" aria-label="Flikar i ärenden">
                {(
                  [
                    ['assignments', 'Mina ärenden', UserCheck],
                    ['list', 'Alla ärenden', ClipboardList],
                    ['analytics', 'Analys', BarChart3],
                  ] as const
                ).map(([tabKey, lbl, Icon]) => (
                  <button
                    key={tabKey}
                    type="button"
                    role="tab"
                    aria-selected={activeSubTab === tabKey}
                    data-active={activeSubTab === tabKey ? 'true' : 'false'}
                    onClick={() => setActiveSubTab(tabKey)}
                    className="ds-segmented-btn cursor-pointer"
                  >
                    <Icon className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                    <span>{lbl}</span>
                  </button>
                ))}
              </div>
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2">
                <IconActionButton action="add"
                  type="button"
                  onClick={() => openCreateForm()}
                  title="Registrera ny felanmälan eller arbetsorder"
                  aria-label="Nytt ärende"
                  className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                </IconActionButton>
              </div>
            )}
          </div>

          {activeSubTab === 'analytics' ? (
            <WorkorderAnalyticsView
              workorders={workorders}
              properties={properties}
              users={users}
              canEdit={canEdit}
              onUpdateWorkOrder={onUpdateWorkOrder}
              onOpenWorkOrder={(woId) => setSelectedId(woId)}
            />
          ) : (
          <>
          {/* Filter Toolbar */}
          <div className="ds-filter-bar">
            <div className="flex flex-col md:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  style={{ color: 'var(--ds-muted)' }}
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label="Sök ärenden"
                  placeholder="Sök ämnesrad, lokal, beskrivning, ärendenr..."
                  className="ds-input w-full text-sm"
                  style={{ paddingLeft: '2.25rem' }}
                />
              </div>
              <select
                value={selectedPropertyId}
                onChange={(e) => setSelectedPropertyId(e.target.value)}
                title="Filtrera ärenden per lokal"
                className="ds-input md:w-auto text-xs font-medium cursor-pointer"
              >
                <option value="all">Alla lokaler ({properties.length})</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="ds-filter-row">
              <div className="ds-filter-group">
                <label className="ds-filter-field">
                  <span className="font-medium">Visa</span>
                  <select
                    value={filterScope}
                    onChange={(e) => setFilterScope(e.target.value as typeof filterScope)}
                    className="ds-input w-auto text-xs font-medium cursor-pointer"
                  >
                    <option value="open">Aktiva / Öppna ({counts.open})</option>
                    <option value="closed">Avslutade ({counts.closed})</option>
                    <option value="archived">Arkiverade ({counts.archived})</option>
                    <option value="all">Alla inkl. arkiverade ({counts.all})</option>
                    <option value="triage">Ej prioriterade – triage ({counts.triage})</option>
                    <option value="prio1">Prio 1 ({counts.prio1})</option>
                    <option value="late">Försenade ({counts.late})</option>
                    <option value="fastighet">
                      {orgShort} ({counts.fastighet})
                    </option>
                    <option value="landlord">Fastighetsägare ({counts.landlord})</option>
                  </select>
                </label>

                {activeSubTab !== 'assignments' && (
                  <label className="ds-filter-field">
                    <span className="font-medium">Handläggare</span>
                    <select
                      value={assigneeFilter}
                      onChange={(e) => setAssigneeFilter(e.target.value)}
                      className="ds-input w-auto text-xs font-medium cursor-pointer"
                    >
                      <option value="all">Alla handläggare</option>
                      {activeUserName && <option value="mine">Mina öppna ({activeUserName})</option>}
                      {users
                        .filter((u) => u.active)
                        .map((u) => (
                          <option key={u.id} value={u.name}>
                            {u.name}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </div>

              <div className="ds-filter-group">
                <ResetColumnOrderButton
                  visible={viewMode === 'list' && woTable.isReordered}
                  onReset={woTable.resetColOrder}
                />

                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setColPickerOpen((v) => !v)}
                    className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    <Columns className="w-3.5 h-3.5" />
                    <span>Kolumner</span>
                  </button>
                  {colPickerOpen && (
                    <div className="ds-create-menu absolute right-0 mt-1.5 w-44 p-2.5 z-30 space-y-1.5 text-xs">
                      {(
                        [
                          ['caseNo', 'Ärendenr'],
                          ['room', 'Rum / Plats'],
                          ['assigned', 'Handläggare'],
                          ['dueDate', 'Förfallodatum'],
                          ['cost', 'Kostnad'],
                        ] as Array<[keyof typeof visibleCols, string]>
                      ).map(([k, lbl]) => (
                        <label
                          key={k}
                          className="flex items-center gap-2 cursor-pointer"
                          style={{ color: 'var(--ds-ink)' }}
                        >
                          <input
                            type="checkbox"
                            checked={visibleCols[k]}
                            onChange={() => updateColPref(k)}
                            className="rounded"
                          />
                          <span>{lbl}</span>
                        </label>
                      ))}
                    </div>
                  )}
                </div>

                <ViewModeToggle mode={viewMode} onChange={setViewMode} />
              </div>
            </div>
          </div>

          {/* Batch Action Bar — vänsterjusterad direkt ovanför bockrutorna */}
          {canSelectBatch && selectedIds.length > 0 && (
            <div
              className="ds-card px-3 py-2.5 flex flex-wrap items-center justify-start gap-2 text-xs"
              style={{
                backgroundColor: 'var(--ds-accent-soft)',
                borderColor: 'var(--ds-accent-border)',
              }}
            >
              <button
                type="button"
                onClick={toggleSelectAllFiltered}
                disabled={batchBusy}
                className="ds-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold cursor-pointer"
                title={allFilteredSelected ? 'Avmarkera alla' : `Välj alla ${filtered.length} ärenden`}
              >
                {allFilteredSelected ? (
                  <CheckSquare className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                ) : (
                  <Square className="w-3.5 h-3.5" style={{ color: 'var(--ds-muted)' }} />
                )}
                <span className="tabular-nums">
                  {selectedIds.length} / {filtered.length} valda
                </span>
              </button>

              <select
                value=""
                disabled={batchBusy}
                onChange={async (e) => {
                  const val = e.target.value;
                  if (!val) return;
                  await runBatchAction({ action: 'status', ids: selectedIds, value: val });
                }}
                className="ds-input w-auto text-xs cursor-pointer"
              >
                <option value="">Ändra status...</option>
                {ACTIVE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>

              <div className="flex items-center gap-1.5">
                <PersonPicker
                  users={users}
                  workorders={workorders}
                  value={batchAssignTo}
                  onChange={setBatchAssignTo}
                  placeholder="Tilldela handläggare..."
                  allowEmpty
                  emptyLabel="Tilldela handläggare..."
                  allowCustom={false}
                  compact
                  ariaLabel="Välj handläggare för masstilldelning"
                  className="min-w-[200px]"
                />
                {batchAssignTo && (
                  <button
                    type="button"
                    disabled={batchBusy}
                    onClick={async () => {
                      await runBatchAction({
                        action: 'assign',
                        ids: selectedIds,
                        value: batchAssignTo,
                      });
                      setBatchAssignTo('');
                    }}
                    className="ds-btn-primary px-2.5 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    OK
                  </button>
                )}
              </div>

              {filterScope !== 'archived' && (
                <IconActionButton action="close"
                  type="button"
                  disabled={batchBusy}
                  onClick={() => setBatchCloseIds([...selectedIds])}
                  className="ds-btn-secondary text-xs cursor-pointer disabled:opacity-50"
                >
                  Stäng valda…
                </IconActionButton>
              )}

              {filterScope === 'archived' ? (
                <IconActionButton action="archive"
                  type="button"
                  disabled={batchBusy}
                  onClick={() => void runBatchAction({ action: 'unarchive', ids: selectedIds })}
                  className="ds-btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>{batchBusy ? 'Återställer...' : `Återställ (${selectedIds.length})`}</span>
                </IconActionButton>
              ) : (
                <IconActionButton action="archive"
                  type="button"
                  disabled={batchBusy}
                  onClick={() => setBatchArchiveModalOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                  style={{ backgroundColor: 'var(--ds-warn)', borderRadius: 'var(--ds-btn-r)' }}
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>{batchBusy ? 'Arkiverar...' : `Arkivera (${selectedIds.length})`}</span>
                </IconActionButton>
              )}

              {selectedIds.length >= 2 && (
                <button
                  type="button"
                  disabled={batchBusy}
                  onClick={() => {
                    const chosen = selectedIds
                      .map((id) => workorders.find((w) => w.id === id))
                      .filter((w): w is WorkOrder => Boolean(w));
                    const preferred =
                      chosen
                        .filter((w) => w.status !== 'Stängd' && w.status !== 'Klart')
                        .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))[0] ||
                      chosen[0];
                    setMergeTargetId(preferred?.id || selectedIds[0]);
                    setMergeModalOpen(true);
                  }}
                  className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Merge className="w-3 h-3" />
                  <span>Slå ihop</span>
                </button>
              )}

              <IconActionButton action="clear"
                type="button"
                disabled={batchBusy}
                onClick={() => setSelectedIds([])}
                className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs cursor-pointer"
                title="Avmarkera alla"
              >
                <X className="w-3 h-3" />
                <span>Rensa</span>
              </IconActionButton>
            </div>
          )}

          {/* Workorders List or Cards */}
          {filtered.length === 0 ? (
            <div className="ds-empty-state">
              <span className="ds-empty-icon" aria-hidden="true">
                <ClipboardList className="w-5 h-5" />
              </span>
              <p className="text-sm font-medium" style={{ color: 'var(--ds-ink)' }}>
                Inga ärenden
              </p>
            </div>
          ) : viewMode === 'cards' ? (
            <div className="space-y-2.5" onMouseLeave={clearHoverPreview}>
              <div
                className="flex items-center justify-between text-xs px-1 gap-2"
                style={{ color: 'var(--ds-muted)' }}
              >
                <div className="flex items-center gap-2.5">
                  {canSelectBatch && (
                    <button
                      type="button"
                      onClick={toggleSelectAllFiltered}
                      className="inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                      style={{ color: 'var(--ds-ink)' }}
                      title={allFilteredSelected ? 'Avmarkera alla ärenden' : `Välj alla ${filtered.length} ärenden`} aria-label={allFilteredSelected ? 'Avmarkera alla ärenden' : `Välj alla ${filtered.length} ärenden`}
                    >
                      {allFilteredSelected ? (
                        <CheckSquare className="w-4 h-4" style={{ color: 'var(--ds-accent)' }} />
                      ) : (
                        <Square className="w-4 h-4" style={{ color: 'var(--ds-muted)' }} />
                      )}
                      <span>Välj alla</span>
                    </button>
                  )}
                  <span className="font-medium tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                    {filtered.length > visibleCount
                      ? `Visar ${visibleCount} av ${filtered.length} ärenden`
                      : `${filtered.length} ärenden`}
                  </span>
                </div>
                <span className="hidden md:inline">
                  Hovra på ett ärende för snabb översikt · klicka för att öppna
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
                {filtered.slice(0, visibleCount).map((wo) => {
                  const prop = propMap.get(wo.propertyId);
                  const isOpen = wo.status !== 'Klart' && wo.status !== 'Stängd';
                  const overdueDays =
                    isOpen && wo.dueDate && wo.dueDate < SYSTEM_TODAY
                      ? Math.abs(dayDiff(SYSTEM_TODAY, wo.dueDate))
                      : 0;
                  const latestLog = wo.logs[0];

                  const batchSelected = canSelectBatch && selectedIdSet.has(wo.id);

                  return (
                    <div
                      key={wo.id}
                      role="button"
                      tabIndex={0}
                      onMouseEnter={(e) => handleRowMouseEnter(e, wo)}
                      onMouseLeave={clearHoverPreview}
                      onClick={() => {
                        clearHoverPreview();
                        setConfirmDeleteWo(false);
                        setSelectedId(wo.id);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          clearHoverPreview();
                          setConfirmDeleteWo(false);
                          setSelectedId(wo.id);
                        }
                      }}
                      data-selected={batchSelected || selectedId === wo.id ? 'true' : undefined}
                      className="ds-card p-3 sm:p-4 hover:border-[var(--ds-accent-border)] transition-colors cursor-pointer text-left flex flex-col justify-between gap-2.5 sm:gap-3 group"
                    >
                      <div className="space-y-1.5 min-w-0">
                        {/* 1. Ämnesrad först & fet */}
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 flex items-start gap-2">
                            {canSelectBatch && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelectBatch(wo.id);
                                }}
                                title={batchSelected ? `Avmarkera ${wo.title}` : `Markera ${wo.title}`} aria-label={batchSelected ? `Avmarkera ${wo.title}` : `Markera ${wo.title}`}
                                aria-pressed={batchSelected}
                                className="mt-0.5 inline-flex items-center justify-center p-0.5 rounded cursor-pointer shrink-0"
                                style={{ color: batchSelected ? 'var(--ds-accent)' : 'var(--ds-muted)' }}
                              >
                                {batchSelected ? (
                                  <CheckSquare className="w-4 h-4" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                            )}
                            <div className="min-w-0 flex-1">
                              <p
                                className="text-sm font-bold transition-colors line-clamp-1"
                                style={{ color: 'var(--ds-ink-strong)' }}
                              >
                                {wo.title}
                              </p>
                              <p
                                className="text-xs font-semibold truncate mt-0.5"
                                style={{ color: 'var(--ds-accent)' }}
                              >
                                {prop?.name || 'Okänd lokal'}
                                {prop?.facilityType ? ` · ${prop.facilityType}` : ''}
                                {wo.room ? ` (${wo.room})` : ''}
                              </p>
                            </div>
                          </div>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded border shrink-0 ${getWorkOrderStatusStyle(
                              wo.status
                            )}`}
                          >
                            {wo.status}
                          </span>
                        </div>

                        {wo.description && (
                          <p
                            className="text-xs line-clamp-2 leading-snug"
                            style={{ color: 'var(--ds-muted)' }}
                          >
                            {wo.description}
                          </p>
                        )}

                        {latestLog && (
                          <p
                            className="text-[11px] rounded-md px-2 py-1 line-clamp-1"
                            style={{
                              color: 'var(--ds-muted)',
                              backgroundColor: 'var(--ds-surface-2)',
                              border: '1px solid var(--ds-border-soft)',
                            }}
                          >
                            Logg ({latestLog.by}): {latestLog.text}
                          </p>
                        )}
                      </div>

                      <div
                        className="pt-2 flex items-center justify-between text-[11px] gap-2"
                        style={{
                          borderTop: '1px solid var(--ds-border-soft)',
                          color: 'var(--ds-muted)',
                        }}
                      >
                        <div className="flex items-center gap-2 flex-wrap tabular-nums">
                          <span className="font-mono">{wo.caseNo}</span>
                          {wo.assignedTo && (
                            <>
                              <span>·</span>
                              <span>{wo.assignedTo}</span>
                            </>
                          )}
                          {(() => {
                            const lock = getRecordLockState(wo, activeUserName);
                            return lock.locked && lock.lockedBy ? (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border whitespace-nowrap"
                                style={{
                                  backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, transparent)',
                                  borderColor: 'var(--ds-border)',
                                  color: 'var(--ds-warn)',
                                }}
                              >
                                Jobbar nu: {lock.lockedBy}
                              </span>
                            ) : null;
                          })()}
                          {wo.priority === 1 && (
                            <span className="font-semibold" style={{ color: 'var(--ds-danger)' }}>
                              · Akut P1
                            </span>
                          )}
                          {firstLineStatus(wo.firstLineChecklist) === 'ej-genomford' && (
                            <span className="font-semibold text-amber-700">
                              · Första linjen ej genomförd
                            </span>
                          )}
                          {firstLineStatus(wo.firstLineChecklist) === 'akut' && (
                            <span className="font-semibold" style={{ color: 'var(--ds-danger)' }}>
                              · Akut fara
                            </span>
                          )}
                          {overdueDays > 0 && (
                            <span className="font-semibold" style={{ color: 'var(--ds-danger)' }}>
                              · {overdueDays}d sen
                            </span>
                          )}
                        </div>
                        <ChevronRight
                          className="w-4 h-4 shrink-0"
                          style={{ color: 'var(--ds-muted)' }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              {filtered.length > visibleCount && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2 text-xs">
                  <IconActionButton action="preview"
                    type="button"
                    onClick={() => setVisibleCount((c) => c + WORKORDER_PAGE_SIZE)}
                    className="ds-btn-secondary text-xs cursor-pointer"
                  >
                    Visa {Math.min(WORKORDER_PAGE_SIZE, filtered.length - visibleCount)} till (av {filtered.length})
                  </IconActionButton>
                  {filtered.length - visibleCount > WORKORDER_PAGE_SIZE && (
                    <IconActionButton action="preview"
                      type="button"
                      onClick={() => setVisibleCount((c) => c + 500)}
                      className="ds-btn-secondary text-xs cursor-pointer"
                    >
                      Visa 500 till
                    </IconActionButton>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="ds-card overflow-hidden">
              <div
                className="px-4 py-2.5 flex items-center justify-between text-xs"
                style={{
                  borderBottom: '1px solid var(--ds-border)',
                  color: 'var(--ds-muted)',
                }}
              >
                <span className="font-medium tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                  {woTable.sortedRows.length > visibleCount
                    ? `Visar ${visibleCount} av ${woTable.sortedRows.length} ärenden`
                    : `${woTable.sortedRows.length} ärenden`}
                </span>
                <span className="hidden md:inline">
                  Dra kolumnrubrik för att ordna om · hovra på rad för snabb översikt
                </span>
              </div>

              <div className="ds-table-scroll overflow-auto max-h-[calc(100vh-260px)]" onMouseLeave={clearHoverPreview}>
                <table className="w-full text-left border-collapse">
                  <thead
                    className="sticky top-0 z-10"
                    style={{
                      backgroundColor: 'var(--ds-surface-2)',
                      boxShadow: 'inset 0 -1px 0 0 var(--ds-border)',
                    }}
                  >
                    <tr className="text-xs font-medium" style={{ color: 'var(--ds-muted)' }}>
                      {woTable.orderedCols.map((col) => {
                        const hp = woTable.getHeaderProps(col);
                        return (
                          <th
                            key={col.key}
                            draggable={hp.draggable}
                            title={hp.title}
                            aria-sort={hp['aria-sort']}
                            onClick={hp.onClick}
                            onDragStart={hp.onDragStart}
                            onDragOver={hp.onDragOver}
                            onDragLeave={hp.onDragLeave}
                            onDrop={hp.onDrop}
                            onDragEnd={hp.onDragEnd}
                            className={`py-2 px-2.5 sm:py-2.5 sm:px-3 group select-none ${
                              hp.canSort || hp.canDrag ? 'cursor-pointer' : ''
                            } ${col.align === 'right' ? 'text-right' : ''} ${col.thClassName || ''}`}
                            style={
                              hp.isDragOver
                                ? {
                                    backgroundColor: 'var(--ds-accent-soft)',
                                    borderLeft: '2px solid var(--ds-accent)',
                                  }
                                : undefined
                            }
                          >
                            {col.key === '_batch' ? (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleSelectAllFiltered();
                                }}
                                className="inline-flex items-center justify-center p-0.5 rounded cursor-pointer"
                                style={{
                                  color: allFilteredSelected ? 'var(--ds-accent)' : 'var(--ds-muted)',
                                }}
                                title={
                                  allFilteredSelected
                                    ? 'Avmarkera alla'
                                    : `Välj alla (${filtered.length})`
                                }
                                aria-label={
                                  allFilteredSelected
                                    ? 'Avmarkera alla ärenden'
                                    : `Välj alla ${filtered.length} ärenden`
                                }
                              >
                                {allFilteredSelected ? (
                                  <CheckSquare className="w-4 h-4" />
                                ) : (
                                  <Square className="w-4 h-4" />
                                )}
                              </button>
                            ) : col.label ? (
                              <SortableHeaderContent
                                label={col.label}
                                isSorted={hp.isSorted}
                                sortDir={hp.sortDir}
                                canSort={hp.canSort}
                                canDrag={hp.canDrag}
                              />
                            ) : null}
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="text-xs">
                    {woTable.sortedRows.slice(0, visibleCount).map((wo) => {
                      const rowSelected = canSelectBatch && selectedIdSet.has(wo.id);
                      return (
                        <tr
                          key={wo.id}
                          onMouseEnter={(e) => handleRowMouseEnter(e, wo)}
                          onMouseLeave={clearHoverPreview}
                          onClick={() => {
                            clearHoverPreview();
                            setSelectedId(wo.id);
                          }}
                          className="cursor-pointer group transition-colors hover:bg-[var(--ds-surface-2)]"
                          style={{
                            borderBottom: '1px solid var(--ds-border-soft)',
                            ...(rowSelected ? { backgroundColor: 'var(--ds-accent-soft)' } : {}),
                          }}
                        >
                          {woTable.orderedCols.map((col) => (
                            <td
                              key={col.key}
                              onClick={
                                col.key === '_batch'
                                  ? (e) => {
                                      e.stopPropagation();
                                      toggleSelectBatch(wo.id);
                                    }
                                  : undefined
                              }
                              className={`py-2 px-2.5 sm:py-2.5 sm:px-3 ${col.tdClassName || ''}`}
                            >
                              {col.render(wo)}
                            </td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {woTable.sortedRows.length > visibleCount && (
                <div
                  className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  style={{
                    borderTop: '1px solid var(--ds-border)',
                    color: 'var(--ds-muted)',
                    backgroundColor: 'var(--ds-surface-2)',
                  }}
                >
                  <span className="tabular-nums">
                    Visar {visibleCount} av {woTable.sortedRows.length} ärenden
                  </span>
                  <div className="flex items-center gap-2">
                    <IconActionButton action="preview"
                      type="button"
                      onClick={() => setVisibleCount((c) => c + WORKORDER_PAGE_SIZE)}
                      className="ds-btn-secondary text-xs cursor-pointer"
                    >
                      Visa {Math.min(WORKORDER_PAGE_SIZE, woTable.sortedRows.length - visibleCount)} till
                    </IconActionButton>
                    {woTable.sortedRows.length - visibleCount > WORKORDER_PAGE_SIZE && (
                      <IconActionButton action="preview"
                        type="button"
                        onClick={() => setVisibleCount((c) => c + 500)}
                        className="ds-btn-secondary text-xs cursor-pointer"
                      >
                        Visa 500 till
                      </IconActionButton>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Desktop Floating Hover Preview Card */}
          {hoveredPreview && (() => {
            const hWo = hoveredPreview.wo;
            const hProp = propMap.get(hWo.propertyId);
            const hLog = hWo.logs[0];
            return (
              <div
                style={{ top: hoveredPreview.top, left: hoveredPreview.left }}
                className="ds-create-menu fixed pointer-events-none hidden md:block z-40 w-96 p-4 shadow-2xl space-y-2.5"
              >
                <div
                  className="flex items-start justify-between gap-2 pb-2"
                  style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
                >
                  <div className="min-w-0">
                    <p
                      className="text-sm font-bold leading-snug"
                      style={{ color: 'var(--ds-ink-strong)' }}
                    >
                      {hWo.title}
                    </p>
                    <p
                      className="text-xs font-semibold mt-0.5 truncate"
                      style={{ color: 'var(--ds-accent)' }}
                    >
                      {hProp?.name || 'Okänd lokal'}
                      {hWo.room ? ` · ${hWo.room}` : ''}
                    </p>
                    {hProp?.address && (
                      <p className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                        {hProp.address}
                      </p>
                    )}
                  </div>
                  <span
                    className={`text-[11px] font-medium px-2 py-0.5 rounded border shrink-0 ${getWorkOrderStatusStyle(
                      hWo.status
                    )}`}
                  >
                    {hWo.status}
                  </span>
                </div>

                <div>
                  <p
                    className="text-[10px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Beskrivning av fel
                  </p>
                  <p
                    className="text-xs leading-relaxed line-clamp-3 mt-0.5"
                    style={{ color: 'var(--ds-ink)' }}
                  >
                    {hWo.description || 'Ingen beskrivning angiven.'}
                  </p>
                </div>

                <div>
                  <p
                    className="text-[10px] font-semibold uppercase tracking-wider"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Senaste logg &amp; vad som är gjort
                  </p>
                  {hLog ? (
                    <p className="text-xs mt-0.5 line-clamp-2" style={{ color: 'var(--ds-ink)' }}>
                      <span className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                        {hLog.by}
                      </span>{' '}
                      <span className="font-mono text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                        ({formatDate(hLog.at)})
                      </span>
                      : {hLog.text}
                    </p>
                  ) : (
                    <p className="text-xs italic mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                      Inget loggat ännu.
                    </p>
                  )}
                </div>

                <div
                  className="pt-2 flex items-center justify-between text-[11px] tabular-nums"
                  style={{
                    borderTop: '1px solid var(--ds-border-soft)',
                    color: 'var(--ds-muted)',
                  }}
                >
                  <span>
                    <strong className="font-mono" style={{ color: 'var(--ds-ink)' }}>
                      {hWo.caseNo}
                    </strong>{' '}
                    · Prio {hWo.priority}
                    {hWo.assignedTo ? ` · ${hWo.assignedTo}` : ''}
                  </span>
                  <span>
                    {hWo.costSek > 0 ? formatSEK(hWo.costSek) : `Senast ${formatDate(hWo.dueDate)}`}
                  </span>
                </div>
              </div>
            );
          })()}
          </>
          )}
      </>

      {/* Modal: Enkel bekräftelse vid arkivering av enskilt ärende */}
      <ArchiveConfirmModal
        isOpen={Boolean(archiveWoModal)}
        title="Arkivera ärende"
        description={
          archiveWoModal ? (
            <>
              Är du säker på att du vill arkivera ärendet{' '}
              <strong>
                {archiveWoModal.caseNo} — {archiveWoModal.title}
              </strong>
              ? Inget raderas — ärendet och alla loggar/filer sparas i arkivet och kan återställas när som helst.
            </>
          ) : null
        }
        confirmLabel="Arkivera ärende"
        requireKeyword={false}
        onClose={() => setArchiveWoModal(null)}
        onConfirm={async () => {
          if (!archiveWoModal) return;
          const targetId = archiveWoModal.id;
          await onUpdateWorkOrder(targetId, {
            archived: true,
            archivedAt: new Date().toISOString(),
            lockedBy: null,
            lockedAt: null,
          });
          if (selectedId === targetId) setSelectedId(null);
        }}
      />

      {/* Modal: Enkel bekräftelse vid massarkivering av ärenden */}
      <ArchiveConfirmModal
        isOpen={batchArchiveModalOpen && selectedIds.length > 0}
        title="Arkivera markerade ärenden"
        description={
          <>
            Är du säker på att du vill arkivera{' '}
            <strong>
              {selectedIds.length} {selectedIds.length === 1 ? 'markerat ärende' : 'markerade ärenden'}
            </strong>
            ? Inget raderas — ärendena kan återställas från arkivet när som helst.
          </>
        }
        confirmLabel={`Arkivera (${selectedIds.length})`}
        requireKeyword={false}
        onClose={() => setBatchArchiveModalOpen(false)}
        onConfirm={async () => {
          await runBatchAction({ action: 'archive', ids: selectedIds });
        }}
      />

      {/* Create WorkOrder Modal */}
      {isCreateOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="new-workorder-title"
          onClick={() => { if (!createPending.current) setIsCreateOpen(false); }}
        >
          <div
            className="ds-modal-panel ds-form-dialog max-w-2xl w-full"
            style={{ backgroundColor: 'var(--ds-surface-solid, #fff)' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 ds-form-heading" style={{ backgroundColor: 'var(--ds-surface-solid, #fff)' }}>
              <h3 id="new-workorder-title" className="text-base font-bold">Nytt ärende / felanmälan</h3>
              <div className="flex items-center gap-1.5">
                {(newTitle.trim() || newDesc.trim() || newRoom.trim() || newFloor.trim()) && (
                  <button
                    type="button"
                    disabled={creating}
                    onClick={() => {
                      clearFormDraft('workorder-create', 'new');
                      setNewTitle('');
                      setNewDesc('');
                      setNewRoom('');
                      setNewFloor('');
                      setCreateError('');
                    }}
                    className="ds-btn-secondary !px-2.5 !py-1 text-xs"
                  >
                    Kasta utkast
                  </button>
                )}
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setIsCreateOpen(false)}
                  disabled={creating}
                  title="Stäng" aria-label="Stäng" className="ds-icon-btn ds-btn-secondary"
                >
                  <X className="w-4 h-4" />
                </IconActionButton>
              </div>
            </div>

            <form onSubmit={handleCreateSubmit} className="flex flex-col min-h-0 flex-1" style={{ backgroundColor: 'var(--ds-surface-solid, #fff)' }}>
              <div className="p-4 sm:p-5 space-y-3 min-h-0 flex-1 overflow-y-auto overscroll-contain" tabIndex={0} aria-label="Uppgifter om nytt ärende">
              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label htmlFor="new-workorder-location" className="text-xs font-medium">Lokal *</label>
                  <IconActionButton
                    type="button"
                    onClick={() => runCreateGpsLookup(false)}
                    title="Hämta Min plats via GPS och föreslå närmaste lokal"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                  >
                    <LocateFixed className="w-3 h-3" />
                    <span>{gpsLoading ? 'Hämtar GPS...' : gpsRef ? 'Uppdatera min plats' : 'Hämta min plats'}</span>
                  </IconActionButton>
                </div>
                <input id="new-workorder-location" type="search" ref={localSearchRef}
                  value={newLocalSearch} onChange={(e) => setNewLocalSearch(e.target.value)}
                  placeholder="Sök adress, fastighet, verksamhet eller objektnummer" className="ds-input w-full" autoComplete="off"
                  onKeyDown={(e) => { if (e.key === 'Enter' && newLocalSearch.trim()) e.preventDefault(); }} />
                {newLocalSearch.trim() ? (
                  localResults.length ? (
                    <ul aria-label="Sökresultat" className="ds-card mt-2 max-h-52 overflow-y-auto divide-y divide-slate-200">
                      {localResults.map(({ property, occupancy }) => (
                        <li key={JSON.stringify([property.id, occupancy?.id])}>
                          <button type="button" className="w-full px-3 py-2 text-left text-sm hover:bg-slate-100 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2"
                            onClick={() => chooseCreateLocal(property.id, occupancy?.id)}>
                            <span className="block font-medium">{occupancy?.name || property.name}</span>
                            <span className="block text-xs text-slate-500">{[property.objectNo, occupancy && property.name, property.address].filter(Boolean).join(' · ')}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : <p role="status" className="mt-2 text-sm text-slate-600">Ingen lokal matchar sökningen.</p>
                ) : newProperty && !newProperty.archived ? (
                  <div className="ds-card mt-2 flex items-center justify-between gap-2 px-3 py-2 text-sm">
                    <span>{[newProperty.objectNo, newProperty.name, newProperty.address].filter(Boolean).join(' · ')}</span>
                    <IconActionButton action="clear" type="button" className="ds-icon-btn ds-btn-secondary" title="Rensa vald lokal" aria-label="Rensa vald lokal"
                      onClick={() => { chooseCreateLocal(''); localSearchRef.current?.focus(); }}><X className="h-4 w-4" /></IconActionButton>
                  </div>
                ) : null}
                {(gpsError || nearestCreateSuggestions.length > 0) && (
                  <div className="mt-1.5 space-y-1">
                    {gpsError && (
                      <p className="text-[11px] text-slate-500">
                        Min plats är inte tillgänglig. Sök efter lokalen i stället.
                      </p>
                    )}
                    {nearestCreateSuggestions.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[11px] text-slate-500 mr-1">
                          {gpsExactMatch ? 'Närmast:' : `Från ${gpsRef?.label || 'Min plats'}:`}
                        </span>
                        {nearestCreateSuggestions.map(({ property, distanceLabel }) => {
                          const isSel = newPropId === property.id;
                          return (
                            <button
                              key={property.id}
                              type="button"
                              onClick={() => chooseCreateLocal(property.id)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] transition-colors cursor-pointer ${
                                isSel
                                  ? 'bg-teal-700 text-white border-teal-700 font-semibold'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-teal-400'
                              }`}
                            >
                              <MapPin className="w-2.5 h-2.5 shrink-0" />
                              <span className="truncate max-w-[140px]">{property.name}</span>
                              <span className={`font-mono text-[10px] ${isSel ? 'text-teal-100' : 'text-slate-500'}`}>
                                {distanceLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {newProperty && !newProperty.archived && !newLocalSearch.trim() && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="new-workorder-occupancy" className="block text-xs font-medium mb-1">Verksamhet</label>
                    <select id="new-workorder-occupancy" className="ds-input w-full"
                      value={newOccupancy?.id || ''} disabled={localOccupancies.length < 2}
                      onChange={(e) => { setNewOccupancyChoice(e.target.value); setNewKstChoice(''); setNewCustomKst(''); setCreateError(''); }}>
                      <option value="">{localOccupancies.length ? 'Välj verksamhet' : 'Ingen verksamhet registrerad'}</option>
                      {localOccupancies.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="new-workorder-kst" className="block text-xs font-medium mb-1">Kostnadsställe</label>
                    <select id="new-workorder-kst" className="ds-input w-full"
                      disabled={(localOccupancies.length > 0 && !newOccupancy) || (!canEditCreateCosts && newCostCenters.length < 2)}
                      value={customKstSelected ? '__custom__' : resolvedCreateKst}
                      onChange={(e) => { setNewKstChoice(e.target.value); setNewCustomKst(''); setCreateError(''); }}>
                      <option value="">{!newOccupancy && localOccupancies.length ? 'Välj verksamhet först' : newCostCenters.length ? 'Välj kostnadsställe' : 'Inget registrerat'}</option>
                      {newCostCenters.map((cc) => <option key={cc.code} value={cc.code}>{cc.code}{cc.name ? ' · ' + cc.name : ''}</option>)}
                      {canEditCreateCosts && <option value="__custom__">Annat kostnadsställe</option>}
                    </select>
                    {customKstSelected && <input className="ds-input w-full mt-2" aria-label="Eget kostnadsställe" maxLength={40}
                      value={newCustomKst} onChange={(e) => setNewCustomKst(e.target.value)} placeholder="Ange kostnadsställe" required />}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="new-workorder-subject">Rubrik *</label>
                <input
                  type="text"
                  id="new-workorder-subject" required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="T.ex. Dörrautomatik entré fungerar inte"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {duplicateMatches.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                    <span>Liknande öppet ärende finns redan ({duplicateMatches.length})</span>
                  </p>
                  <div className="space-y-1">
                    {duplicateMatches.slice(0, 2).map((dup) => (
                      <button
                        key={dup.id}
                        type="button"
                        onClick={() => {
                          setIsCreateOpen(false);
                          setSelectedId(dup.id);
                        }}
                        className="block w-full text-left px-2 py-1 rounded bg-white/80 border border-amber-200 hover:border-amber-400 cursor-pointer truncate"
                      >
                        <span className="font-mono">{dup.caseNo}</span> · {dup.title} ({dup.status})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Beskrivning</label>
                <textarea
                  rows={2}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Kort beskrivning av vad som behöver åtgärdas..."
                  className="ds-input text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kategori
                  </label>
                  <select
                    value={newCategory}
                    onChange={(e) => {
                      const cat = e.target.value;
                      setNewCategory(cat);
                      setNewCostResp(suggestCostResponsibility(cat));
                    }}
                    className="ds-input text-xs"
                  >
                    {FAULT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Prioritet</label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(Number(e.target.value) as 1 | 2 | 3)}
                    className="ds-input text-xs"
                  >
                    <option value={1}>Prio 1 – Akut</option>
                    <option value={2}>Prio 2 – Normal</option>
                    <option value={3}>Prio 3 – Planerad</option>
                  </select>
                </div>
              </div>

              {projects.length > 0 && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kopplat projekt (valfritt)
                  </label>
                  <select
                    value={newProjectId}
                    onChange={(e) => setNewProjectId(e.target.value)}
                    className="ds-input text-xs"
                  >
                    <option value="">Inget projekt</option>
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.projectNumber} · {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <button
                  type="button"
                  onClick={() => setShowCreateMore((v) => !v)}
                  className="text-xs font-medium text-teal-800 hover:underline cursor-pointer"
                >
                  {showCreateMore ? '− Dölj fler fält' : '+ Fler detaljer (rum, tilldelad, kostnad)'}
                </button>
              </div>

              {showCreateMore && (
                <div className="space-y-3 pt-1 border-t border-slate-100">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Rum / Plats</label>
                      <input
                        type="text"
                        value={newRoom}
                        onChange={(e) => setNewRoom(e.target.value)}
                        placeholder="T.ex. Entré Plan 2"
                        className="ds-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Tilldelad</label>
                      <PersonPicker
                        users={users}
                        workorders={workorders}
                        value={newAssignedTo}
                        onChange={setNewAssignedTo}
                        ariaLabel="Välj tilldelad person"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Kostnadsansvar
                      </label>
                      <select
                        value={newCostResp}
                        onChange={(e) => setNewCostResp(e.target.value as CostResponsibility)}
                        className="ds-input text-xs"
                      >
                        <option value="fastighet">
                          {orgShort}
                          {resolvedCreateKst ? ' (' + resolvedCreateKst + ')' : ''}
                        </option>
                        <option value="landlord">Fastighetsägaren</option>
                        <option value="verksamhet">Verksamheten</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Uppskattad kostnad (kr)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={newCostSek}
                        onChange={(e) => setNewCostSek(Number(e.target.value))}
                        className="ds-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Våning / Est. tim</label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          value={newFloor}
                          onChange={(e) => setNewFloor(e.target.value)}
                          placeholder="Plan"
                          className="ds-input text-xs"
                        />
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={newEstHours}
                          onChange={(e) => setNewEstHours(Number(e.target.value))}
                          placeholder="Tim"
                          className="ds-input text-xs"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              </div>
              <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-t border-slate-100 shrink-0" style={{ backgroundColor: 'var(--ds-surface-solid, #fff)' }}>
                {createError ? <p role="alert" className="text-sm text-red-700">{createError}</p> : <span />}
                <button type="submit" disabled={creating} className="ds-btn-primary cursor-pointer">
                  {creating ? 'Sparar…' : 'Skapa'}
                </button>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}

      {/* Supplier Order & Share Modal */}
      {orderModalOpen && selectedWo && (() => {
        const currentSup = activeSuppliers.find((s) => s.id === orderSupplierId);

        return typeof document !== 'undefined' ? createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-modal-title"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setOrderModalOpen(false);
            }}
          >
            <div
              className="ds-modal-panel max-w-2xl"
              onMouseDown={(e) => e.stopPropagation()}
            >
              {/* Header */}
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="min-w-0">
                  <div
                    className="text-[11px] font-semibold uppercase tracking-wide truncate"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    {selectedWo.title} · {propMap.get(selectedWo.propertyId)?.name || 'Lokal'}
                    {selectedWo.kstl ? ` · KSTL ${selectedWo.kstl}` : ''}
                  </div>
                  <h2
                    id="order-modal-title"
                    className="text-base font-bold truncate"
                    style={{ color: 'var(--ds-ink-strong)' }}
                  >
                    Dela &amp; beställ hos leverantör
                  </h2>
                </div>
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setOrderModalOpen(false)}
                  title="Stäng beställningsruta" aria-label="Stäng beställningsruta"
                  data-tooltip="Stäng"
                  data-tooltip-align="right"
                  className="ds-icon-btn ds-btn-secondary cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </IconActionButton>
              </div>

              {/* Scrollable Body */}
              <div className="p-5 space-y-4 overflow-y-auto flex-1">
                {/* Leverantörsval + Inline + Ny leverantör */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="order-supplier-select"
                      className="text-xs font-semibold"
                      style={{ color: 'var(--ds-muted)' }}
                    >
                      Leverantör ({activeSuppliers.length})
                    </label>
                    {onCreateSupplier && (
                      <IconActionButton action="add"
                        type="button"
                        onClick={() => setInlineSupOpen((v) => !v)}
                        title="Lägg till ny leverantör direkt utan att lämna ärendet"
                        className="ds-btn-secondary text-xs cursor-pointer"
                        style={{ minHeight: '28px', paddingInline: '10px', color: 'var(--ds-accent)' }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{inlineSupOpen ? 'Dölj' : 'Ny leverantör'}</span>
                      </IconActionButton>
                    )}
                  </div>

                  <select
                    id="order-supplier-select"
                    value={orderSupplierId}
                    onChange={(e) => handleSupplierSelectChange(e.target.value)}
                    className="ds-input text-xs cursor-pointer"
                  >
                    <option value="">{activeSuppliers.length ? 'Välj leverantör' : 'Ingen leverantör registrerad'}</option>
                    {activeSuppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.company} ({s.contactName} · {s.scope})
                      </option>
                    ))}
                  </select>

                  {currentSup && (
                    <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                      Mottagare:{' '}
                      <span className="font-mono" style={{ color: 'var(--ds-ink)' }}>
                        {currentSup.email}
                      </span>
                      {currentSup.phone ? ` · ${currentSup.phone}` : ''}
                      {currentSup.orgNo ? ` · Org.nr ${currentSup.orgNo}` : ''}
                    </p>
                  )}
                </div>

                {/* Inline New Supplier Mini-Form */}
                {inlineSupOpen && onCreateSupplier && (
                  <form
                    onSubmit={handleCreateInlineSupplier}
                    className="p-4 rounded-xl border space-y-3"
                    style={{
                      backgroundColor: 'var(--ds-surface-2)',
                      borderColor: 'var(--ds-border-soft)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                        Ny leverantör
                      </p>
                      <IconActionButton action="close"
                        type="button"
                        onClick={() => setInlineSupOpen(false)}
                        title="Stäng" aria-label="Stäng"
                        className="ds-icon-btn ds-btn-secondary cursor-pointer"
                        style={{ width: '28px', height: '28px', minWidth: '28px', minHeight: '28px' }}
                      >
                        <X className="w-3.5 h-3.5" />
                      </IconActionButton>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                          Företag *
                        </label>
                        <input
                          type="text"
                          required
                          value={inlineSupCompany}
                          onChange={(e) => setInlineSupCompany(e.target.value)}
                          placeholder="T.ex. Skåne Lås & Passage AB"
                          className="ds-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                          Avtalsområde
                        </label>
                        <input
                          type="text"
                          value={inlineSupScope}
                          onChange={(e) => setInlineSupScope(e.target.value)}
                          placeholder="T.ex. Lås, larm och dörrautomatik"
                          className="ds-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                          Kontaktperson
                        </label>
                        <input
                          type="text"
                          value={inlineSupContact}
                          onChange={(e) => setInlineSupContact(e.target.value)}
                          placeholder="Förnamn Efternamn"
                          className="ds-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                          Telefon
                        </label>
                        <input
                          type="text"
                          value={inlineSupPhone}
                          onChange={(e) => setInlineSupPhone(e.target.value)}
                          placeholder="010-..."
                          className="ds-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                          E-post
                        </label>
                        <input
                          type="email"
                          value={inlineSupEmail}
                          onChange={(e) => setInlineSupEmail(e.target.value)}
                          placeholder="order@example.invalid"
                          className="ds-input text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                          Org.nr
                        </label>
                        <input
                          type="text"
                          value={inlineSupOrgNo}
                          onChange={(e) => setInlineSupOrgNo(e.target.value)}
                          placeholder="556xxx-xxxx"
                          className="ds-input text-xs font-mono"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <label
                        className="inline-flex items-center gap-2 text-xs cursor-pointer"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        <input
                          type="checkbox"
                          checked={inlineSupFramework}
                          onChange={(e) => setInlineSupFramework(e.target.checked)}
                          className="rounded accent-[var(--ds-accent)]"
                        />
                        <span>Ramavtalsleverantör</span>
                      </label>
                      <button
                        type="submit"
                        disabled={inlineSupSaving}
                        className="ds-btn-primary text-xs cursor-pointer disabled:opacity-60"
                      >
                        {inlineSupSaving ? 'Sparar...' : 'Spara'}
                      </button>
                    </div>
                  </form>
                )}

                {/* Draft content toggles */}
                <div className="flex flex-wrap items-center gap-4 text-xs" style={{ color: 'var(--ds-ink)' }}>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeDescInMail}
                      onChange={(e) => handleToggleMailOptions(e.target.checked, includeLogInMail)}
                      className="rounded accent-[var(--ds-accent)]"
                    />
                    <span>Inkludera felbeskrivning</span>
                  </label>
                  {selectedWo.logs.length > 0 && (
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeLogInMail}
                        onChange={(e) => handleToggleMailOptions(includeDescInMail, e.target.checked)}
                        className="rounded accent-[var(--ds-accent)]"
                      />
                      <span>Inkludera senaste logg</span>
                    </label>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="order-subject-input"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Ämnesrad
                  </label>
                  <input
                    id="order-subject-input"
                    type="text"
                    value={orderSubject}
                    onChange={(e) => setOrderSubject(e.target.value)}
                    className="ds-input text-xs font-medium"
                  />
                </div>

                <div>
                  <label
                    htmlFor="order-body-textarea"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Mejltext (kan redigeras före delning)
                  </label>
                  <textarea
                    id="order-body-textarea"
                    rows={8}
                    value={orderBody}
                    onChange={(e) => setOrderBody(e.target.value)}
                    className="ds-input text-xs font-mono leading-relaxed resize-y"
                  />
                </div>
              </div>

              {/* Pinned Footer — identical system style to GuidesView modal */}
              <div
                className="px-5 py-3 border-t space-y-2 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                {sideShareFeedback && (
                  <p
                    role="status"
                    aria-live="polite"
                    className="text-xs font-medium"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    {sideShareFeedback}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleShareWorkOrderOutlook(currentSup)}
                    disabled={!currentSup?.email?.trim() || !orderSubject.trim() || !orderBody.trim()}
                    className="ds-btn-primary text-xs cursor-pointer disabled:opacity-60"
                  >
                    <OutlookBrandIcon className="w-4 h-4" aria-hidden="true" />
                    Öppna i Outlook
                  </button>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 text-xs">
                      <input type="checkbox" checked={orderWasSent} onChange={(e) => setOrderWasSent(e.currentTarget.checked)} />
                      Jag har skickat mejlet
                    </label>
                    <button type="button" onClick={handleConfirmOrder}
                      disabled={!orderWasSent || !currentSup || !orderSubject.trim() || !orderBody.trim() || sideShareSending}
                      className="ds-btn-secondary text-xs cursor-pointer disabled:opacity-60"
                    >
                      <span>{sideShareSending ? 'Loggar…' : 'Logga skickad'}</span>
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        ) : null;
      })()}

      {/* Finish WorkOrder Modal (Cost + Beställare -> Beställningslista) */}
      {finishModalOpen && selectedWo && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finish-modal-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setFinishModalOpen(false);
          }}
        >
          <div
            className="ds-modal-panel max-w-md"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <div className="min-w-0">
                <div
                  className="text-[11px] font-semibold uppercase tracking-wide truncate"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  {selectedWo.title} · {propMap.get(selectedWo.propertyId)?.name || 'Lokal'}
                </div>
                <h2
                  id="finish-modal-title"
                  className="text-base font-bold truncate"
                  style={{ color: 'var(--ds-ink-strong)' }}
                >
                  Avsluta ärende · {selectedWo.caseNo}
                </h2>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setFinishModalOpen(false)}
                title="Stäng" aria-label="Stäng"
                data-tooltip="Stäng"
                data-tooltip-align="right"
                className="ds-icon-btn ds-btn-secondary cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <form onSubmit={handleFinishSubmit} className="flex flex-col flex-1 min-h-0">
              <div className="p-5 space-y-3.5 overflow-y-auto flex-1">
                <label className="block text-xs font-semibold">Slutstatus
                  <select value={finishTargetStatus} onChange={(e) => { setFinishTargetStatus(e.target.value as 'Klart' | 'Stängd'); setFinishConfirmed(false); }} className="ds-input mt-1">
                    <option value="Klart">Klart</option><option value="Stängd">Stängd</option>
                  </select>
                </label>
                <div>
                  <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--ds-muted)' }}>
                    Faktisk kostnad (kr)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={finishCostSek}
                    onChange={(e) => {
                      const nextVal = Math.max(0, Number(e.target.value) || 0);
                      setFinishCostSek(nextVal);
                      if (nextVal > 0 && finishCostResp === 'landlord') {
                        setFinishCostResp('fastighet');
                      }
                    }}
                    className="ds-input text-sm font-mono font-semibold tabular-nums"
                  />
                  <p className="text-xs mt-1.5" style={{ color: 'var(--ds-muted)' }}>
                    Kostnad över 0 kr ({orgShort}) läggs automatiskt i{' '}
                    <strong style={{ color: 'var(--ds-ink)' }}>Ekonomi → Beställningslista</strong> med{' '}
                    <span className="font-mono">{selectedWo.caseNo}</span>,{' '}
                    {propMap.get(selectedWo.propertyId)?.name || 'lokal'} och beställare.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--ds-muted)' }}>
                      Vem som beställde *
                    </label>
                    <input
                      type="text"
                      required
                      value={finishOrderedBy}
                      onChange={(e) => setFinishOrderedBy(e.target.value)}
                      placeholder="Namn på beställare"
                      className="ds-input text-xs"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--ds-muted)' }}>
                      Kostnadsansvar
                    </label>
                    <select
                      value={finishCostResp}
                      onChange={(e) => setFinishCostResp(e.target.value as CostResponsibility)}
                      className="ds-input text-xs cursor-pointer"
                    >
                      <option value="fastighet">
                        {orgShort}
                        {selectedWo.kstl ? ` (${selectedWo.kstl})` : ''}
                      </option>
                      <option value="verksamhet">Verksamheten</option>
                      <option value="landlord">Fastighetsägaren (ej i beställningslista)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--ds-muted)' }}>
                    Vad som är gjort / slutanteckning (valfritt)
                  </label>
                  <textarea
                    rows={2}
                    value={finishNote}
                    onChange={(e) => setFinishNote(e.target.value)}
                    placeholder="T.ex. Dörrstängare utbytt och funktionsprovad."
                    className="ds-input text-xs resize-y"
                  />
                </div>
                <label className="flex gap-2 items-center text-sm">
                  <input type="checkbox" checked={finishConfirmed} onChange={(e) => setFinishConfirmed(e.target.checked)} /> Jag har kontrollerat uppgifterna och vill avsluta ärendet.
                </label>
              </div>

              <div
                className="px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <button
                  type="button"
                  onClick={() => setFinishModalOpen(false)}
                  className="ds-btn-secondary text-xs cursor-pointer"
                >
                  Avbryt
                </button>
                <button
                  type="submit"
                  disabled={finishSaving || !finishConfirmed}
                  className="ds-btn-primary text-xs cursor-pointer disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{finishSaving ? 'Sparar…' : 'Bekräfta avslut'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {batchCloseIds.length > 0 && typeof document !== 'undefined' && createPortal(
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Stäng valda ärenden">
          <div className="ds-modal-panel max-w-sm p-5 space-y-3">
            <h2 className="font-semibold">Stäng {batchCloseIds.length} valda ärenden?</h2>
            <p className="text-sm">Ärendena får status Stängd. Kostnaderna ändras inte.</p>
            <div className="flex justify-end gap-2">
              <button type="button" disabled={batchBusy} onClick={() => setBatchCloseIds([])} className="ds-btn-secondary">Avbryt</button>
              <button type="button" disabled={batchBusy} className="ds-btn-primary" onClick={async () => {
                await runBatchAction({ action: 'close', ids: batchCloseIds });
                setBatchCloseIds([]);
              }}>Bekräfta stängning</button>
            </div>
          </div>
        </div>, document.body
      )}

      {/* Merge Duplicate Workorders Modal */}
      {mergeModalOpen && onBatchWorkOrders && (() => {
        const mergeCandidates = selectedIds
          .map((id) => workorders.find((w) => w.id === id))
          .filter((w): w is WorkOrder => Boolean(w));
        const activeTargetId = mergeCandidates.some((w) => w.id === mergeTargetId)
          ? mergeTargetId
          : mergeCandidates[0]?.id || '';
        const duplicates = mergeCandidates.filter((w) => w.id !== activeTargetId);
        const totalLogsToMerge = duplicates.reduce((sum, w) => sum + (w.logs?.length || 0), 0);
        const totalChecklistToMerge = duplicates.reduce((sum, w) => sum + (w.checklist?.length || 0), 0);

        return typeof document !== 'undefined' ? createPortal(
          <div
            className="ds-modal-backdrop"
            onClick={() => !merging && setMergeModalOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && !merging) setMergeModalOpen(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Slå ihop dubblettärenden"
          >
            <div className="ds-modal-panel max-w-xl" onClick={(e) => e.stopPropagation()}>
              <div
                className="flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0"
                style={{ borderColor: 'var(--ds-border)' }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Merge className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                  <h2 className="text-sm font-bold truncate">Slå ihop ärenden</h2>
                </div>
                <IconActionButton action="close"
                  type="button"
                  onClick={() => !merging && setMergeModalOpen(false)}
                  data-tooltip="Stäng"
                  data-tooltip-align="right"
                  title="Stäng" aria-label="Stäng"
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </IconActionButton>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto">
                <div className="space-y-2">
                  <p className="text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>
                    Välj huvudärende
                  </p>
                  <div className="space-y-2">
                    {mergeCandidates.map((wo) => {
                      const isPrimary = wo.id === activeTargetId;
                      const prop = propMap.get(wo.propertyId);
                      return (
                        <button
                          key={wo.id}
                          type="button"
                          onClick={() => setMergeTargetId(wo.id)}
                          className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                            isPrimary
                              ? 'border-[var(--ds-accent)] bg-[var(--ds-accent-soft)]'
                              : 'border-[var(--ds-border)] hover:bg-[var(--ds-surface-2)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold truncate">
                              <span className="font-mono mr-1.5">{wo.caseNo}</span>
                              {wo.title}
                            </span>
                            <span className="text-[11px] font-semibold shrink-0 px-1.5 py-0.5 rounded bg-black/5">
                              {isPrimary ? 'Huvudärende' : 'Stängs som dubblett'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-1 text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                            <span>{prop?.name || wo.occupancyName || 'Okänd lokal'}</span>
                            <span>{wo.status}</span>
                            <span>{wo.logs?.length || 0} loggar</span>
                            {wo.createdAt && <span>{wo.createdAt.slice(0, 10)}</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div
                  className="rounded-lg border px-3 py-2.5 text-xs flex flex-wrap items-center gap-x-4 gap-y-1"
                  style={{ borderColor: 'var(--ds-border-soft)', backgroundColor: 'var(--ds-surface-2)' }}
                >
                  <span>
                    <strong>{duplicates.length}</strong> {duplicates.length === 1 ? 'dubblett' : 'dubbletter'} stängs med hänvisning
                  </span>
                  <span>
                    <strong>{totalLogsToMerge}</strong> loggar förs över
                  </span>
                  {totalChecklistToMerge > 0 && (
                    <span>
                      <strong>{totalChecklistToMerge}</strong> checklistepunkter
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-end pt-2 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
                  <button
                    type="button"
                    disabled={merging || !activeTargetId || duplicates.length === 0}
                    onClick={async () => {
                      if (!activeTargetId) return;
                      setMerging(true);
                      try {
                        await onBatchWorkOrders({
                          action: 'merge',
                          ids: selectedIds,
                          targetId: activeTargetId,
                        });
                        setSelectedIds([]);
                        setMergeModalOpen(false);
                        setSelectedId(activeTargetId);
                      } finally {
                        setMerging(false);
                      }
                    }}
                    className="ds-btn-primary cursor-pointer disabled:opacity-60"
                  >
                    <Merge className="w-4 h-4 shrink-0" />
                    <span>{merging ? 'Slår ihop...' : 'Slå ihop ärenden'}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
          , document.body
        ) : null;
      })()}

      {/* Supplier Portal In-App Preview */}
      {supplierPreviewToken && typeof document !== 'undefined' && createPortal(
        <div
          className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
          onClick={() => setSupplierPreviewToken(null)}
        >
          <div onClick={(e) => e.stopPropagation()}>
            <SupplierReportPortal
              token={supplierPreviewToken}
              onExit={() => setSupplierPreviewToken(null)}
              onUpdated={async () => {
                await onRefreshData?.();
              }}
            />
          </div>
        </div>
        , document.body
      )}
    </div>
  );
};


