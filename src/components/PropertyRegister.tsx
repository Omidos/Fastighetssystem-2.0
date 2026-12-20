import { PropertyEditConflict, type VersionedPropertyUpdate } from '../utils/propertyEditConflict';
import { LinkedReminderButton } from './LinkedReminderButton.tsx';
import { DetailDialogPanel } from './DetailDialogPanel.tsx';
import { ScanContractPanel } from './ScanContractPanel.tsx';
import { PublicPropertyVerification } from './PublicPropertyVerification.tsx';
import type { ReviewedBoundary } from '../utils/scannedBoundaries.ts';
import React, { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import QRCode from 'qrcode';
import { api } from '../services/api.ts';
import { readPropertyDesignation } from '../utils/propertyDesignation.ts';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';
import { ContractParserModal } from './ContractParserModal.tsx';
import { PropertyAgreementView } from './PropertyAgreementView.tsx';
import { PropertyAgreementList } from './PropertyAgreementList.tsx';
import { BoundariesView } from './BoundariesView.tsx';
import { DrawingsView } from './DrawingsView.tsx';
import { ArchiveConfirmModal } from './ArchiveConfirmModal.tsx';
import {
  BoundaryParty,
  BoundaryRule,
  EquipmentItem,
  EquipmentStatus,
  EquipmentType,
  Installation,
  InstallationKind,
  InstallationStatus,
  KeyKind,
  KeyRecord,
  KeyStatus,
  ModuleConfig,
  RoleKey,
  Occupancy,
  Project,
  Property,
  PropertyDoc,
  PropertyDocKind,
  PropertyDocLevel,
  PropertyLogEntry,
  PropertyManagerContact,
  PropertyOwner,
  PurchaseItem,
  Supplier,
  WorkOrder,
} from '../types/index.ts';
import { PropertyOwnersView, propertyMatchesOwner } from './PropertyOwnersView.tsx';
import { formatDate, formatSEK, getStatusBadgeClasses, getWorkOrderStatusStyle, SYSTEM_TODAY } from '../utils/formatters.ts';
import {
  ACCESS_SYSTEMS,
  EQUIPMENT_TYPES,
  PROP_DOC_KINDS,
  PROP_DOC_LEVELS,
} from '../utils/fastighetDomain.ts';
import {
  ResetColumnOrderButton,
  SortableHeaderContent,
  TableColumnDef,
  useTablePrefs,
} from '../utils/tablePrefs.tsx';
import {
  canStoreFiles,
  detectDocMimeType,
  DOC_FILE_ACCEPT,
  DRAWING_FILE_ACCEPT,
  formatBytes,
  loadDocFile,
  previewKind,
  saveDocFile,
} from '../utils/docFiles.ts';
import { isOptionalModuleEnabled } from '../utils/moduleDefaults.ts';
import { LokalSection } from './Navbar.tsx';
import { PropertyMapView } from './PropertyMapView.tsx';
import { NursingHomeCompareView } from './NursingHomeCompareView.tsx';
import { KeyReceiptPortal } from './KeyReceiptPortal.tsx';
import { EntityFilesPanel } from './EntityFilesPanel.tsx';
import { PropertyLinkedFilesSection } from './PropertyLinkedFilesSection.tsx';
import { useViewMode, ViewModeToggle } from './ViewModeToggle.tsx';
import { UniversalDocumentPreviewModal } from './UniversalDocumentPreviewModal.tsx';
import { CameraCaptureButton } from './CameraCaptureButton.tsx';
import { occupancyCostCenters, sanitizeExternalUrl } from '../utils/lokalModel.ts';
import {
  Archive,
  ArrowLeft,
  ArrowLeftRight,
  Briefcase,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Columns3,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  FolderUp,
  Link2,
  List,
  MapPin,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  QrCode,
  RotateCcw,
  Scale,
  Search,
  Star,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';

const DEFAULT_HIDDEN_PROPERTY_COLUMNS = ['postalAddress', 'municipality', 'costCenters'];
const COMPACT_PROPERTY_COLUMN = 'text-[var(--ds-muted)]';

function compactPropertyText(text: string | null | undefined, displayText = text) {
  return <span className="block min-w-0 max-w-[9rem] truncate sm:max-w-[12rem] xl:max-w-[15rem]" title={text || undefined}>{displayText || '–'}</span>;
}

/**
 * Progressiv visning: viktigaste informationen först, detaljer vid behov.
 * Sekundära block fälls ihop som standard och öppnas av användaren.
 */
function DisclosureSection({
  title,
  hint,
  defaultOpen = false,
  children,
}: {
  title: string;
  hint?: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="ds-card overflow-hidden">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-5 py-3.5 text-left cursor-pointer"
      >
        <span className="min-w-0">
          <span className="block text-sm font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>{title}</span>
          {hint && !open && (
            <span className="block text-xs truncate" style={{ color: 'var(--ds-muted)' }}>{hint}</span>
          )}
        </span>
        <ChevronDown
          className="w-4 h-4 shrink-0 transition-transform"
          style={{ color: 'var(--ds-muted)', transform: open ? 'rotate(180deg)' : undefined }}
          aria-hidden="true"
        />
      </button>
      {open && <div className="px-5 pb-5">{children}</div>}
    </section>
  );
}

/** Sekundära åtgärder samlade bakom en enda "Mer"-knapp i stället för många synliga knappar. */
function MoreMenu({
  label = 'Mer',
  activeLabel,
  children,
}: {
  label?: string;
  activeLabel?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer whitespace-nowrap"
      >
        <MoreHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
        <span>{activeLabel || label}</span>
        <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 top-full z-40 mt-1.5 min-w-52 rounded-xl border p-1.5 shadow-lg flex flex-col gap-0.5"
          style={{ backgroundColor: 'var(--ds-surface-solid, var(--ds-surface))', borderColor: 'var(--ds-border)' }}
          onClick={() => setOpen(false)}
        >
          {children}
        </div>
      )}
    </div>
  );
}

const moreMenuItemClass =
  'w-full inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-left cursor-pointer hover:bg-[var(--ds-surface-2)]';

function agreementDateInput(value?: string) {
  return value?.match(/^\d{4}-\d{2}-\d{2}(?=$|T| )/)?.[0] || '';
}

const INST_KINDS: InstallationKind[] = [
  'IT & Datorer',
  'Nätverk & Fiber',
  'Kablage & Infrastruktur',
  'Kameror & CCTV',
  'AV & Telefoni',
  'Vitvaror & Kök',
  'Möbler & Inredning',
  'Passagesystem',
  'Porttelefon',
  'Kodlås',
  'Mekaniskt (nycklar)',
  'Larmcentral',
  'Larm',
  'Brandskydd',
  'Övrigt',
];
const INST_STATUSES: InstallationStatus[] = [
  'Aktiv',
  'Planerad',
  'Pågående installation',
  'Utbytt',
  'Avvecklad',
];

function getInstStatusBadge(status: InstallationStatus): string {
  switch (status) {
    case 'Aktiv':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'Planerad':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'Pågående installation':
      return 'bg-sky-50 text-sky-800 border-sky-200';
    default:
      return 'bg-[var(--ds-surface-3)] text-[var(--ds-muted)] border-[var(--ds-border)]';
  }
}

const IdCardPrintModal = lazy(() => import('./IdCardPrintModal.tsx').then(m => ({ default: m.IdCardPrintModal })));

type CoordinatorVersion = { expectedVersion?: string };
const pickedVersion = (row: unknown): string => (row as { rowVersion?: string })?.rowVersion || '';

interface PropertyRegisterProps {
  localCoordinator?: boolean;
  properties: Property[];
  projects: Project[];
  workorders: WorkOrder[];
  installations: Installation[];
  equipment?: EquipmentItem[];
  keys: KeyRecord[];
  occupancies: Occupancy[];
  propertyOwners?: PropertyOwner[];
  boundaries?: BoundaryRule[];
  boundaryFocus?: { id: string; area: string } | null;
  onImportSefReference?: (file: File) => Promise<{count: number; alreadyImported: boolean}>;
  propDocs: PropertyDoc[];
  propertyLogs?: PropertyLogEntry[];
  suppliers?: Supplier[];
  purchases?: PurchaseItem[];
  economyYear?: number;
  moduleConfig?: ModuleConfig;
  activeUserRole?: RoleKey;
  subView?: LokalSection;
  onSubViewChange?: (subView: LokalSection) => void;
  canViewMap?: boolean;
  canViewCompare?: boolean;
  canViewPassage?: boolean;
  canViewEconomy?: boolean;
  canEditPassage?: boolean;
  openCreatePassageInitially?: boolean;
  onConsumePassageCreateFlag?: () => void;
  initialSelectedPropertyId?: string | null;
  onSelectedPropertyIdChange?: (id: string | null) => void;
  openCreateInitially?: boolean;
  onConsumeCreateFlag?: () => void;
  canEdit?: boolean;
  isAdmin?: boolean;
  canVerifyPublicProperty?: boolean;
  activeUserName?: string;
  activeUserId?: string;
  onSelectProject: (projectId: string) => void;
  onSelectWorkOrder: (woId: string) => void;
  onCreateWorkOrderForProperty?: (propertyId: string) => void;
  onOpenEconomyForProperty?: (propertyId: string) => void;
  onOpenCustomerPortal?: (propertyId: string) => void;
  onSetLinkedReminder?: (property:Property) => void;
  linkedReminderOf?: (id:string) => string | null | undefined;
  onCreateProperty: (prop: Omit<Property, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdateProperty?: (id: string, updates: VersionedPropertyUpdate & CoordinatorVersion) => Promise<void>;
  onRemoveProperty?: (id: string, mode: 'move' | 'delete', targetId?: string) => Promise<void>;
  onCreateOccupancy?: (data: Omit<Occupancy, 'id'>) => Promise<void>;
  onUpdateOccupancy?: (id: string, updates: Partial<Occupancy> & CoordinatorVersion) => Promise<void>;
  onDeleteOccupancy?: (id: string) => Promise<void>;
  onCreatePropertyOwner?: (data: Omit<PropertyOwner, 'id'>) => Promise<void>;
  onUpdatePropertyOwner?: (id: string, updates: Partial<PropertyOwner>) => Promise<void>;
  onDeletePropertyOwner?: (id: string) => Promise<void>;
  onSaveBoundary?: (data: {
    propertyId: string;
    area: string;
    responsible: BoundaryParty;
    note?: string;
  }) => Promise<void>;
  onCreateKey: (data: Omit<KeyRecord, 'id'>) => Promise<void>;
  onUpdateKey: (id: string, updates: Partial<KeyRecord>) => Promise<void>;
  onCreatePropDoc: (propertyId: string, data: Partial<PropertyDoc>, boundaries?: ReviewedBoundary[]) => Promise<void>;
  onUpdatePropDoc: (id: string, updates: Partial<PropertyDoc>) => Promise<void>;
  onArchivePropDoc: (id: string) => Promise<void>;
  onPurgeArchivedPropDocs?: (propertyId: string, ids: string[]) => Promise<void>;
  onCreateInstallation?: (data: Omit<Installation, 'id'>) => Promise<void>;
  onUpdateInstallation?: (id: string, updates: Partial<Installation>) => Promise<void>;
  onReplaceInstallation?: (id: string, newData: Omit<Installation, 'id'>) => Promise<void>;
  onCreateEquipment?: (data: Omit<EquipmentItem, 'id' | 'history'>) => Promise<void>;
  onUpdateEquipment?: (id: string, updates: Partial<EquipmentItem>) => Promise<void>;
  onIssueKeyReceipt?: (keyId: string) => Promise<KeyRecord>;
  onRefreshData?: () => Promise<void>;
}

function resolvePropertyManagers(p: Property): PropertyManagerContact[] {
  if (Array.isArray(p.propertyManagers) && p.propertyManagers.length > 0) {
    return p.propertyManagers.filter(
      (m) => (m.name || '').trim() || (m.phone || '').trim() || (m.email || '').trim()
    );
  }
  const names = (p.propertyManager || '')
    .split(/\s*[/,;]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const phones = (p.propertyManagerPhone || '')
    .split(/\s*[/,;]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const emails = (p.propertyManagerEmail || '')
    .split(/\s*[/,;]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const count = Math.max(names.length, phones.length, emails.length);
  if (count === 0) return [];
  const out: PropertyManagerContact[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      name: names[i] || names[0] || '',
      phone: phones[i] || (phones.length === 1 ? phones[0] : ''),
      email: emails[i] || (emails.length === 1 ? emails[0] : ''),
    });
  }
  return out;
}

const EMPTY_EQUIPMENT: EquipmentItem[] = [];
const EMPTY_PROPERTY_LOGS: PropertyLogEntry[] = [];
const EMPTY_PROPERTY_OWNERS: PropertyOwner[] = [];
const EMPTY_BOUNDARIES: BoundaryRule[] = [];
const EMPTY_SUPPLIERS: Supplier[] = [];
const EMPTY_PURCHASES: PurchaseItem[] = [];

const foldRegisterSearch = (s: string) => s.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const registerSearchMatches = (q: string, value: string) => q.split(' ').every(term=>foldRegisterSearch(value).includes(term));

export const PropertyRegister: React.FC<PropertyRegisterProps> = ({
  properties,
  projects,
  workorders,
  installations,
  equipment = EMPTY_EQUIPMENT,
  keys,
  occupancies,
  propDocs,
  propertyLogs = EMPTY_PROPERTY_LOGS,
  propertyOwners = EMPTY_PROPERTY_OWNERS,
  boundaries = EMPTY_BOUNDARIES,
  boundaryFocus,
  onImportSefReference,
  suppliers = EMPTY_SUPPLIERS,
  purchases = EMPTY_PURCHASES,
  economyYear = 2026,
  moduleConfig,
  activeUserRole,
  subView = 'list',
  onSubViewChange,
  canViewMap = true,
  canViewCompare = true,
  canViewEconomy = true,
  canEditPassage = false,
  initialSelectedPropertyId,
  onSelectedPropertyIdChange,
  openCreateInitially,
  onConsumeCreateFlag,
  canEdit = true,
  localCoordinator = false,
  isAdmin = false,
  canVerifyPublicProperty = false,
  activeUserName = 'Lokalsamordnare',
  activeUserId = '',
  onSelectProject,
  onSelectWorkOrder,
  onCreateWorkOrderForProperty,
  onOpenEconomyForProperty,
  onOpenCustomerPortal,
  onSetLinkedReminder,
  linkedReminderOf,
  onCreateProperty,
  onUpdateProperty,
  onRemoveProperty,
  onCreateOccupancy,
  onUpdateOccupancy,
  onDeleteOccupancy,
  onCreatePropertyOwner,
  onUpdatePropertyOwner,
  onDeletePropertyOwner,
  onSaveBoundary,
  onCreateKey,
  onUpdateKey,
  onCreatePropDoc,
  onUpdatePropDoc,
  onArchivePropDoc,
  onPurgeArchivedPropDocs,
  onCreateInstallation,
  onUpdateInstallation,
  onReplaceInstallation,
  onCreateEquipment,
  onUpdateEquipment,
  onIssueKeyReceipt,
  onRefreshData,
}) => {
  const [localSubView, setLocalSubView] = useState<LokalSection>(subView);
  const activeSubView = onSubViewChange ? subView : localSubView;
  const setSubView = (next: LokalSection) => {
    if (onSubViewChange) onSubViewChange(next);
    else setLocalSubView(next);
  };
  const [listTab, setListTab] = useState<'properties' | 'occupancies' | 'owners' | 'boundaries' | 'drawings' | 'agreements'>(
    activeSubView === 'boundaries'
      ? 'boundaries'
      : activeSubView === 'drawings'
      ? 'drawings'
      : 'properties'
  );

  useEffect(() => {
    if (activeSubView === 'boundaries') {
      setListTab('boundaries');
    } else if (activeSubView === 'drawings') {
      setListTab('drawings');
    }
  }, [activeSubView, boundaryFocus]);

  const [viewMode, setViewMode] = useViewMode('properties', 'list');
  const propertyScrollId = useId();
  const [propertyScroll, setPropertyScroll] = useState<HTMLDivElement | null>(null);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });

  useEffect(() => {
    if (!propertyScroll) {
      setScrollEdges((old) => (old.left || old.right ? { left: false, right: false } : old));
      return;
    }
    const updateScrollEdges = () => {
      const remaining = propertyScroll.scrollWidth - propertyScroll.clientWidth - propertyScroll.scrollLeft;
      const left = propertyScroll.scrollLeft > 1;
      const right = remaining > 1;
      setScrollEdges((old) => old.left === left && old.right === right ? old : { left, right });
    };
    const observer = new ResizeObserver(updateScrollEdges);
    observer.observe(propertyScroll);
    const table = propertyScroll.firstElementChild;
    if (table) observer.observe(table);
    propertyScroll.addEventListener('scroll', updateScrollEdges, { passive: true });
    updateScrollEdges();
    return () => {
      observer.disconnect();
      propertyScroll.removeEventListener('scroll', updateScrollEdges);
    };
  }, [propertyScroll]);

  function scrollPropertyList(direction: -1 | 1) {
    if (!propertyScroll) return;
    propertyScroll.scrollBy({
      left: direction * Math.max(160, propertyScroll.clientWidth * 0.65),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  const [showParserModal, setShowParserModal] = useState(false);
  const [scanContractPropertyId, setScanContractPropertyId] = useState<string>();
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(
    initialSelectedPropertyId || null
  );
  const [activeTab, setActiveTab] = useState<
    'overview' | 'boundaries' | 'dok' | 'passage' | 'economy' | 'activity' | 'history'
  >('overview');
  const [dokSubView, setDokSubView] = useState<'docs' | 'drawings'>('docs');
  const [receiptPreviewToken, setReceiptPreviewToken] = useState<string | null>(null);
  const [idCardModalKey, setIdCardModalKey] = useState<KeyRecord | null | 'new'>(null);
  const [copiedReceiptKeyId, setCopiedReceiptKeyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [archiveFilter, setArchiveFilter] = useState<'active' | 'archived' | 'all'>('active');

  // Archive property modal (ask whether to archive occupancies or move/merge to another property)
  const [archivePropModal, setArchivePropModal] = useState<Property | null>(null);
  const [archiveOccAction, setArchiveOccAction] = useState<'archive' | 'move'>('archive');
  const [archiveTargetPropId, setArchiveTargetPropId] = useState<string>('');
  const [archivePropConfirmText, setArchivePropConfirmText] = useState<string>('');
  const [archivingProp, setArchivingProp] = useState(false);
  const [archiveOccModal, setArchiveOccModal] = useState<Occupancy | null>(null);
  const [archiveDocModal, setArchiveDocModal] = useState<PropertyDoc | null>(null);
  const [purgeDocs, setPurgeDocs] = useState<{ propertyId: string; propertyName: string; docs: PropertyDoc[] } | null>(null);

  // Create property form
  const [isCreating, setIsCreating] = useState(false);
  const [name, setName] = useState('');
  const [designation, setDesignation] = useState('');
  const [objectNo, setObjectNo] = useState('');
  const [address, setAddress] = useState('');
  const [municipality, setMunicipality] = useState(moduleConfig?.orgCity || '');
  const [ownerId, setOwnerId] = useState('');
  const [landlord, setLandlord] = useState('');
  const [area, setArea] = useState<number>(1500);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');

  // Edit property modal state
  const [editingProperty, setEditingProperty] = useState<Property | null>(null);
  const [editPropForm, setEditPropForm] = useState({
    name: '',
    objectNo: '',
    propertyDesignation: '',
    address: '',
    postalAddress: '',
    municipality: '',
    totalAreaM2: '',
    apartmentsCount: '',
    landlord: '',
    landlordType: 'Extern',
    faultReportEmail: '',
    propertyManager: '',
    propertyManagerPhone: '',
    propertyManagerEmail: '',
    propertyManagers: [] as PropertyManagerContact[],
    contactPerson: '',
    contactPhone: '',
    contactEmail: '',
    contractNumber: '',
    contractTerm: '',
    contractFrom: '',
    contractTo: '',
    noticeDeadline: '',
    noticePeriod: '',
    baseRentYearSek: '',
    websiteUrl: '',
    sbaResponsible: '',
    sbaNextCheck: '',
    note: '',
  });
  const [savingEditProp, setSavingEditProp] = useState(false);
  const [editPropError, setEditPropError] = useState('');
  const [propertyConflict, setPropertyConflict] = useState<Property | null>(null);
  const [confirmDeletePropId, setConfirmDeletePropId] = useState<string | null>(null);

  // Create / Edit occupancy (Verksamhet) modal state
  const [occModalOpen, setOccModalOpen] = useState(false);
  const [editingOcc, setEditingOcc] = useState<Occupancy | null>(null);
  const [occForm, setOccForm] = useState({
    propertyId: '',
    name: '',
    typeText: '',
    businessBranch: '',
    unit: '',
    kstlList: '',
    websiteUrl: '',
    apartmentsCount: '',
    startDate: '',
    endDate: '',
    note: '',
  });
  const [savingOcc, setSavingOcc] = useState(false);
  const [occError, setOccError] = useState('');
  const [confirmDeleteOccId, setConfirmDeleteOccId] = useState<string | null>(null);
  

  // Inventory & equipment on Lokalkort
  const [revealedInstIds, setRevealedInstIds] = useState<Record<string, boolean>>({});
  const [showEndedInst, setShowEndedInst] = useState(false);
  const [instModalMode, setInstModalMode] = useState<'none' | 'create' | 'replace'>('none');
  const [replacingInst, setReplacingInst] = useState<Installation | null>(null);
  const [instSystem, setInstSystem] = useState('');
  const [instKind, setInstKind] = useState<InstallationKind>('IT & Datorer');
  const [instStatus, setInstStatus] = useState<InstallationStatus>('Aktiv');
  const [instSupplier, setInstSupplier] = useState(suppliers[0]?.company || '');
  const [instPlannedStart, setInstPlannedStart] = useState('');
  const [instPlannedEnd, setInstPlannedEnd] = useState('');
  const [instServiceEnd, setInstServiceEnd] = useState('');
  const [instWarrantyEnd, setInstWarrantyEnd] = useState('');
  const [instIp, setInstIp] = useState('');
  const [instMac, setInstMac] = useState('');
  const [instIntercomNo, setInstIntercomNo] = useState('');
  const [instNote, setInstNote] = useState('');

  const [showAddEq, setShowAddEq] = useState(false);
  const [eqType, setEqType] = useState<EquipmentType>('Dator / Arbetsstation');
  const [eqName, setEqName] = useState('');
  const [eqLocation, setEqLocation] = useState('');
  const [eqBrand, setEqBrand] = useState('');
  const [eqSerial, setEqSerial] = useState('');
  const [eqANumber, setEqANumber] = useState('');

  // Add key form
  const [newKeyNo, setNewKeyNo] = useState('');
  const [newKeyKind, setNewKeyKind] = useState<KeyKind>('Tagg');
  const [newKeyHolder, setNewKeyHolder] = useState('');
  const [newKeyGroup, setNewKeyGroup] = useState('All personal');

  // Lokaldokument state
  const [docKindFilter, setDocKindFilter] = useState<string>('');
  const [showArchivedDocs, setShowArchivedDocs] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [docToast, setDocToast] = useState<{ msg: string; err?: boolean } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Document create/edit modal
  const [docModalMode, setDocModalMode] = useState<'none' | 'create' | 'edit' | 'link'>('none');
  const [editingDoc, setEditingDoc] = useState<PropertyDoc | null>(null);
  const [dTitle, setDTitle] = useState('');
  const [dKind, setDKind] = useState<PropertyDocKind>('Övrigt');
  const [dVersion, setDVersion] = useState('1.0');
  const [dLevel, setDLevel] = useState<PropertyDocLevel>('Lokal');
  const [dLink, setDLink] = useState('');
  const [dValidFrom, setDValidFrom] = useState('');
  const [dValidTo, setDValidTo] = useState('');
  const [dNote, setDNote] = useState('');
  const [dCurrent, setDCurrent] = useState(true);

  // In-app file preview modal (PDF / Excel / Word / Image / Text from IndexedDB)
  const [previewDoc, setPreviewDoc] = useState<{
    doc: PropertyDoc;
    blob: Blob;
  } | null>(null);

  // QR Code felanmalan modal state
  const [qrModalProp, setQrModalProp] = useState<Property | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrCopied, setQrCopied] = useState(false);

  // Checkboxes for selecting up to 4 lokaler to compare side-by-side
  const [compareSelectedIds, setCompareSelectedIds] = useState<string[]>([]);
  const toggleCompareProperty = (propertyId: string) => {
    setCompareSelectedIds((prev) => {
      if (prev.includes(propertyId)) return prev.filter((id) => id !== propertyId);
      if (prev.length >= 4) return prev;
      return [...prev, propertyId];
    });
  };

  const buildPortalUrl = (propertyId: string) => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/?portal=felanmalan&propertyId=${encodeURIComponent(propertyId)}`;
  };

  const openQrModal = async (prop: Property) => {
    setQrModalProp(prop);
    setQrCopied(false);
    try {
      const url = buildPortalUrl(prop.id);
      const dataUrl = await QRCode.toDataURL(url, {
        width: 320,
        margin: 2,
        color: { dark: '#0f172a', light: '#ffffff' },
      });
      setQrDataUrl(dataUrl);
    } catch {
      setQrDataUrl('');
    }
  };

  const handlePrintQrPoster = () => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    document.body.classList.add('printing-qr-poster');
    const cleanup = () => {
      document.body.classList.remove('printing-qr-poster');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    setTimeout(cleanup, 1500);
  };

  const notifyDoc = (msg: string, err = false) => {
    setDocToast({ msg, err });
    setTimeout(() => setDocToast(null), 4000);
  };

  const onSelectedPropertyIdChangeRef = useRef(onSelectedPropertyIdChange);
  onSelectedPropertyIdChangeRef.current = onSelectedPropertyIdChange;
  const lastSyncedPropertyIdRef = useRef<string | null | undefined>(initialSelectedPropertyId);
  const onConsumeCreateFlagRef = useRef(onConsumeCreateFlag);
  onConsumeCreateFlagRef.current = onConsumeCreateFlag;

  useEffect(() => {
    lastSyncedPropertyIdRef.current = initialSelectedPropertyId;
    if (initialSelectedPropertyId === undefined) {
      return;
    }
    setSelectedPropertyId((prev) =>
      prev === initialSelectedPropertyId ? prev : initialSelectedPropertyId
    );
  }, [initialSelectedPropertyId]);

  useEffect(() => {
    if (selectedPropertyId === lastSyncedPropertyIdRef.current) return;
    lastSyncedPropertyIdRef.current = selectedPropertyId;
    onSelectedPropertyIdChangeRef.current?.(selectedPropertyId);
  }, [selectedPropertyId]);

  useEffect(() => {
    if (openCreateInitially && canEdit) {
      setSelectedPropertyId(null);
      setSubView('list');
      setIsCreating(true);
      onConsumeCreateFlagRef.current?.();
    }
  }, [openCreateInitially, canEdit]);

  // Escape key closes edit modals, preview, QR modal, doc modal, or installation modal
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (archivePropModal) {
        setArchivePropModal(null);
      } else if (occModalOpen) {
        setOccModalOpen(false);
        setEditingOcc(null);
        setOccError('');
      } else if (editingProperty) {
        setEditingProperty(null);
        setEditPropError('');
        setConfirmDeletePropId(null);
      } else if (instModalMode !== 'none') {
        setInstModalMode('none');
      } else if (qrModalProp) {
        setQrModalProp(null);
      } else if (previewDoc) {
        setPreviewDoc(null);
      } else if (showAddEq) {
        setShowAddEq(false);
      } else if (isCreating) {
        setIsCreating(false);
      } else if (docModalMode !== 'none') {
        setDocModalMode('none');
      } else if (selectedPropertyId) {
        setSelectedPropertyId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewDoc, docModalMode, qrModalProp, instModalMode, editingProperty, occModalOpen, isCreating, showAddEq, archivePropModal, selectedPropertyId]);

  useEffect(() => {
    if (!selectedPropertyId) setDokSubView('docs');
  }, [selectedPropertyId]);

  const openEditPropertyModal = (p: Property) => {
    setEditingProperty(p);
    setPropertyConflict(null);
    setEditPropError('');
    setConfirmDeletePropId(null);
    setEditPropForm({
      name: p.name || '',
      objectNo: p.objectNo || '',
      propertyDesignation: readPropertyDesignation(p),
      address: p.address || '',
      postalAddress: p.postalAddress || '',
      municipality: p.municipality || moduleConfig?.orgCity || '',
      totalAreaM2: p.totalAreaM2 ? String(p.totalAreaM2) : '',
      apartmentsCount: p.apartmentsCount != null ? String(p.apartmentsCount) : '',
      landlord: p.landlord || '',
      landlordType: p.landlordType || 'Extern',
      faultReportEmail: p.faultReportEmail || '',
      propertyManager: p.propertyManager || '',
      propertyManagerPhone: p.propertyManagerPhone || '',
      propertyManagerEmail: p.propertyManagerEmail || '',
      propertyManagers: (() => {
        const list = resolvePropertyManagers(p);
        return list.length > 0 ? list.map((m) => ({ ...m })) : [{ name: '', phone: '', email: '' }];
      })(),
      contactPerson: p.contactPerson || '',
      contactPhone: p.contactPhone || '',
      contactEmail: p.contactEmail || '',
      contractNumber: p.contractNumber || '',
      contractTerm: p.contractTerm || '',
      contractFrom: agreementDateInput(p.contractFrom),
      contractTo: agreementDateInput(p.contractTo),
      noticeDeadline: agreementDateInput(p.noticeDeadline),
      noticePeriod: p.noticePeriod || '',
      baseRentYearSek: p.baseRentYearSek != null ? String(p.baseRentYearSek) : '',
      websiteUrl: p.websiteUrl || '',
      sbaResponsible: p.sbaResponsible || '',
      sbaNextCheck: p.sbaNextCheck || '',
      note: p.note || p.sbaNote || '',
    });
  };

  const handleSavePropertyEdit = async (e?: React.FormEvent, overwriteVersion?: string) => {
    e?.preventDefault();
    if (propertyConflict && overwriteVersion === undefined) return;
    if (!editingProperty || !onUpdateProperty || !editPropForm.name.trim() || savingEditProp) return;
    const updatedAgreementDates = (['contractFrom', 'contractTo', 'noticeDeadline'] as const)
      .filter(key => editPropForm[key] !== agreementDateInput(editingProperty[key]));
    if (
      updatedAgreementDates.some(key => key === 'contractFrom' || key === 'contractTo') &&
      editPropForm.contractFrom && editPropForm.contractTo &&
      editPropForm.contractFrom > editPropForm.contractTo
    ) {
      setEditPropError('Avtalets slutdatum får inte vara före startdatum.');
      return;
    }
    setSavingEditProp(true);
    setEditPropError('');
    try {
      const cleanWeb = editPropForm.websiteUrl.trim()
        ? sanitizeExternalUrl(editPropForm.websiteUrl.trim()) || editPropForm.websiteUrl.trim()
        : '';
      await onUpdateProperty(editingProperty.id, {
        ...(localCoordinator ? { expectedVersion: pickedVersion(editingProperty) } : {
          expectedUpdatedAt: overwriteVersion ?? editingProperty.updatedAt ?? editingProperty.createdAt ?? '',
        }),
        name: editPropForm.name.trim(),
        ...(editPropForm.objectNo.trim() && editPropForm.objectNo.trim() !== editingProperty.objectNo
          ? { objectNo: editPropForm.objectNo.trim(), propertyCode: editingProperty.propertyCode }
          : {}),
        ...(editPropForm.propertyDesignation.trim() !== readPropertyDesignation(editingProperty)
          ? { propertyDesignation: editPropForm.propertyDesignation.trim() }
          : {}),
        address: editPropForm.address.trim(),
        postalAddress: editPropForm.postalAddress.trim() || undefined,
        municipality: editPropForm.municipality.trim() || moduleConfig?.orgCity || '',
        totalAreaM2: Number(editPropForm.totalAreaM2) || 0,
        apartmentsCount: editPropForm.apartmentsCount.trim()
          ? Number(editPropForm.apartmentsCount)
          : undefined,
        landlord: editPropForm.landlord.trim() || undefined,
        landlordType: editPropForm.landlordType || undefined,
        faultReportEmail: editPropForm.faultReportEmail.trim() || undefined,
        propertyManager: (() => {
          const clean = editPropForm.propertyManagers
            .map((m) => ({
              name: (m.name || '').trim(),
              role: (m.role || '').trim() || undefined,
              phone: (m.phone || '').trim() || undefined,
              email: (m.email || '').trim() || undefined,
            }))
            .filter((m) => m.name || m.phone || m.email);
          return clean.map((m) => m.name).filter(Boolean).join(' / ') || undefined;
        })(),
        propertyManagerPhone: (() => {
          const clean = editPropForm.propertyManagers
            .map((m) => (m.phone || '').trim())
            .filter(Boolean);
          return clean.join(' / ') || undefined;
        })(),
        propertyManagerEmail: (() => {
          const clean = editPropForm.propertyManagers
            .map((m) => (m.email || '').trim())
            .filter(Boolean);
          return clean.join(' / ') || undefined;
        })(),
        propertyManagers: (() => {
          const clean = editPropForm.propertyManagers
            .map((m) => ({
              name: (m.name || '').trim(),
              role: (m.role || '').trim() || undefined,
              phone: (m.phone || '').trim() || undefined,
              email: (m.email || '').trim() || undefined,
            }))
            .filter((m) => m.name || m.phone || m.email);
          return clean.length > 0 ? clean : undefined;
        })(),
        contactPerson: editPropForm.contactPerson.trim() || undefined,
        contactPhone: editPropForm.contactPhone.trim() || undefined,
        contactEmail: editPropForm.contactEmail.trim() || undefined,
        ...(!localCoordinator ? {
        contractNumber: editPropForm.contractNumber.trim() || '',
        contractTerm: editPropForm.contractTerm.trim() || '',
        ...Object.fromEntries(updatedAgreementDates.map(key => [key, editPropForm[key]])),
        noticePeriod: editPropForm.noticePeriod.trim() || '',
        baseRentYearSek: editPropForm.baseRentYearSek.trim()
          ? Number(editPropForm.baseRentYearSek)
          : undefined,
        } : {}),
        websiteUrl: cleanWeb || undefined,
        ...(!localCoordinator ? {
        sbaResponsible: editPropForm.sbaResponsible.trim() || undefined,
        sbaNextCheck: editPropForm.sbaNextCheck.trim() || undefined,
        sbaNote: editPropForm.note.trim() || undefined,
        } : {}),
        note: editPropForm.note.trim() || undefined,
      });
      setPropertyConflict(null);
      setEditingProperty(null);
      setConfirmDeletePropId(null);
    } catch (err) {
      if (err instanceof PropertyEditConflict) setPropertyConflict(err.latest);
      else setEditPropError(err instanceof Error ? err.message : 'Kunde inte spara lokalen.');
    } finally {
      setSavingEditProp(false);
    }
  };

  const handleConfirmDeleteProperty = async (propId: string) => {
    if (!onRemoveProperty || savingEditProp) return;
    setSavingEditProp(true);
    setEditPropError('');
    try {
      await onRemoveProperty(propId, 'delete');
      setEditingProperty(null);
      setConfirmDeletePropId(null);
      if (selectedPropertyId === propId) setSelectedPropertyId(null);
    } catch (err) {
      setEditPropError(err instanceof Error ? err.message : 'Kunde inte ta bort lokalen.');
    } finally {
      setSavingEditProp(false);
    }
  };

  const openCreateOccupancyModal = (propertyId = '') => {
    setEditingOcc(null);
    setOccError('');
    setConfirmDeleteOccId(null);
    setOccForm({
      propertyId: propertyId || selectedPropertyId || '',
      name: '',
      typeText: '',
      businessBranch: '',
      unit: '',
      kstlList: '',
      websiteUrl: '',
      apartmentsCount: '',
      startDate: '',
      endDate: '',
      note: '',
    });
    setOccModalOpen(true);
  };

  const openEditOccupancyModal = (occ: Occupancy) => {
    setEditingOcc(occ);
    setOccError('');
    setConfirmDeleteOccId(null);
    const codes = occupancyCostCenters(occ).map((c) => c.code);
    setOccForm({
      propertyId: occ.propertyId,
      name: occ.name || '',
      typeText: occ.typeText || occ.facilityType || '',
      businessBranch: occ.businessBranch || '',
      unit: occ.unit || '',
      kstlList: codes.join(', '),
      websiteUrl: occ.websiteUrl || '',
      apartmentsCount: occ.apartmentsCount != null ? String(occ.apartmentsCount) : '',
      startDate: occ.startDate || '',
      endDate: occ.endDate || '',
      note: occ.note || '',
    });
    setOccModalOpen(true);
  };

  const handleSaveOccupancy = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = occForm.name.trim();
    if (!cleanName || savingOcc) return;
    if (!editingOcc && !occForm.propertyId) {
      setOccError('Välj en fastighet för verksamheten.');
      return;
    }
    setSavingOcc(true);
    setOccError('');
    try {
      const parsedCodes = Array.from(
        new Set(
          occForm.kstlList
            .split(/[,;\s]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        )
      );
      const costCenters = parsedCodes.map((code) => ({ code, name: cleanName }));
      const cleanWeb = occForm.websiteUrl.trim()
        ? sanitizeExternalUrl(occForm.websiteUrl.trim()) || occForm.websiteUrl.trim()
        : '';

      const commonPayload: Omit<Occupancy, 'id' | 'propertyId'> = {
        name: cleanName,
        typeText: occForm.typeText.trim() || undefined,
        facilityType: occForm.typeText.trim() || undefined,
        businessBranch: occForm.businessBranch.trim() || undefined,
        unit: occForm.unit.trim() || undefined,
        kstl: parsedCodes[0] || '',
        costCenters,
        websiteUrl: cleanWeb || undefined,
        apartmentsCount: occForm.apartmentsCount.trim()
          ? Number(occForm.apartmentsCount)
          : undefined,
        startDate: occForm.startDate.trim() || undefined,
        endDate: occForm.endDate.trim() || null,
        note: occForm.note.trim() || undefined,
      };

      if (editingOcc && onUpdateOccupancy) {
        await onUpdateOccupancy(editingOcc.id, {
          ...commonPayload,
          ...(localCoordinator ? { expectedVersion: pickedVersion(editingOcc) } : {}),
        });
      } else if (onCreateOccupancy) {
        await onCreateOccupancy({
          propertyId: occForm.propertyId,
          ...commonPayload,
        });
      }
      setOccModalOpen(false);
      setEditingOcc(null);
    } catch (err) {
      setOccError(err instanceof Error ? err.message : 'Kunde inte spara verksamheten.');
    } finally {
      setSavingOcc(false);
    }
  };

  const handleConfirmDeleteOccupancy = async (occId: string) => {
    if (!onDeleteOccupancy) return;
    try {
      await onDeleteOccupancy(occId);
      setConfirmDeleteOccId(null);
      if (editingOcc?.id === occId) {
        setOccModalOpen(false);
        setEditingOcc(null);
      }
    } catch (err) {
      setOccError(err instanceof Error ? err.message : 'Kunde inte ta bort verksamheten.');
    }
  };

  const propertyOccupancyLabels = useMemo(() => {
    const byProperty = new Map<string, { names: Set<string>; costCenters: Set<string> }>();
    for (const occ of occupancies) {
      if (occ.archived) continue;
      const group = byProperty.get(occ.propertyId) || { names: new Set<string>(), costCenters: new Set<string>() };
      if (occ.name.trim()) group.names.add(occ.name.trim());
      occupancyCostCenters(occ).forEach(item => { if (item.code.trim()) group.costCenters.add(item.code.trim()); });
      byProperty.set(occ.propertyId, group);
    }
    return new Map([...byProperty].map(([key, { names, costCenters }]) => [key, {
      names: [...names].join(', '),
      costCenters: [...costCenters].join(', '),
    }]));
  }, [occupancies]);

  const filteredProperties = useMemo(() => {
    const q = foldRegisterSearch(searchQuery);
    return properties.filter((p) => {
      if (archiveFilter === 'active' && p.archived) return false;
      if (archiveFilter === 'archived' && !p.archived) return false;
      if (!q) return true;
      const linked = propertyOccupancyLabels.get(p.id);
      return registerSearchMatches(q, `${p.objectNo || ''} ${p.name} ${p.address} ${p.propertyCode} ${p.landlord || ''} ${linked?.names || ''} ${linked?.costCenters || ''} ${p.propertyDesignation || ''}`);
    });
  }, [properties, propertyOccupancyLabels, searchQuery, archiveFilter]);

  const visibleArea = useMemo(() => {
    const unique = new Map(filteredProperties.map((p) => [p.id, p]));
    let area = 0;
    let missing = 0;
    for (const p of unique.values()) {
      const primary = Number(p.areaSqm);
      const backup = Number(p.totalAreaM2);
      const known = Number.isFinite(primary) && primary > 0 ? primary : backup;
      if (Number.isFinite(known) && known > 0) area += known;
      else missing += 1;
    }
    return { count: unique.size, area, missing };
  }, [filteredProperties]);

  const propById = useMemo(() => {
    const m = new Map<string, Property>();
    properties.forEach((p) => m.set(p.id, p));
    return m;
  }, [properties]);

  const filteredOccupancies = useMemo(() => {
    const q = foldRegisterSearch(searchQuery);
    return [...occupancies]
      .filter((o) => {
        if (archiveFilter === 'active' && (o.archived || propById.get(o.propertyId)?.archived)) return false;
        if (archiveFilter === 'archived' && !o.archived) return false;
        if (!q) return true;
        const p = propById.get(o.propertyId);
        const codes = occupancyCostCenters(o).map((c) => c.code).join(' ');
        return registerSearchMatches(q, `${o.name} ${codes} ${o.typeText || ''} ${o.businessBranch || ''} ${
          o.facilityType || ''
        } ${o.unit || ''} ${p?.name || ''} ${p?.objectNo || ''} ${p?.address || ''}`);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  }, [occupancies, searchQuery, propById, archiveFilter]);

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === selectedPropertyId) || null,
    [properties, selectedPropertyId]
  );

  const propStatsByPropId = useMemo(() => {
    const map = new Map<
      string,
      {
        projectCount: number;
        inst: Installation[];
      }
    >();
    properties.forEach((p) => {
      const projectCount = projects.filter(
        (pr) => pr.propertyId === p.id && !pr.archived
      ).length;
      const inst = installations.filter(
        (i) => i.propertyId === p.id && i.status !== 'Utbytt' && i.status !== 'Avvecklad'
      );
      map.set(p.id, {
        projectCount,
        inst,
      });
    });
    return map;
  }, [properties, projects, installations]);

  const [inlinePropId, setInlinePropId] = useState<string | null>(null);
  const [inlinePropSaving, setInlinePropSaving] = useState(false);
  const [inlinePropDraft, setInlinePropDraft] = useState<{
    objectNo: string;
    name: string;
    address: string;
    totalAreaM2: string;
    landlord: string;
  }>({
    objectNo: '',
    name: '',
    address: '',
    totalAreaM2: '',
    landlord: '',
  });

  const [inlineOccId, setInlineOccId] = useState<string | null>(null);
  const [inlineOccSaving, setInlineOccSaving] = useState(false);
  const [inlineOccDraft, setInlineOccDraft] = useState<{
    kstl: string;
    name: string;
    typeText: string;
    unit: string;
    propertyId: string;
    websiteUrl: string;
  }>({
    kstl: '',
    name: '',
    typeText: '',
    unit: '',
    propertyId: '',
    websiteUrl: '',
  });

  const startInlineEditProperty = (p: Property) => {
    setInlinePropId(p.id);
    setInlinePropDraft({
      objectNo: p.objectNo || p.propertyCode || '',
      name: p.name || '',
      address: p.address || '',
      totalAreaM2: String(p.areaSqm ?? p.totalAreaM2 ?? ''),
      landlord: p.landlord || p.municipality || '',
    });
  };

  const cancelInlineEditProperty = () => {
    setInlinePropId(null);
  };

  const saveInlineEditProperty = async (p: Property) => {
    if (!onUpdateProperty || inlinePropSaving) return;
    const cleanName = inlinePropDraft.name.trim();
    if (!cleanName) return;
    setInlinePropSaving(true);
    try {
      const parsedArea = Number(String(inlinePropDraft.totalAreaM2).replace(',', '.').trim());
      const areaVal = Number.isFinite(parsedArea) && parsedArea >= 0 ? Math.round(parsedArea) : p.totalAreaM2 ?? 0;
      const cleanObj = inlinePropDraft.objectNo.trim();
      await onUpdateProperty(p.id, {
        objectNo: cleanObj || undefined,
        propertyCode: cleanObj || p.propertyCode,
        name: cleanName,
        address: inlinePropDraft.address.trim(),
        totalAreaM2: areaVal,
        areaSqm: areaVal,
        landlord: inlinePropDraft.landlord.trim() || undefined,
      });
      setInlinePropId(null);
    } finally {
      setInlinePropSaving(false);
    }
  };

  const startInlineEditOccupancy = (occ: Occupancy) => {
    const kstlCodes = occupancyCostCenters(occ)
      .map((c) => c.code)
      .join(', ');
    setInlineOccId(occ.id);
    setInlineOccDraft({
      kstl: kstlCodes,
      name: occ.name || '',
      typeText: occ.typeText || occ.facilityType || occ.businessBranch || '',
      unit: occ.unit || '',
      propertyId: occ.propertyId || '',
      websiteUrl: occ.websiteUrl || '',
    });
  };

  const cancelInlineEditOccupancy = () => {
    setInlineOccId(null);
  };

  const saveInlineEditOccupancy = async (occ: Occupancy) => {
    if (!onUpdateOccupancy || inlineOccSaving) return;
    const cleanName = inlineOccDraft.name.trim();
    if (!cleanName) return;
    setInlineOccSaving(true);
    try {
      const codes = inlineOccDraft.kstl
        .split(/[,;\s]+/)
        .map((c) => c.trim())
        .filter(Boolean);
      const nextWebsite = inlineOccDraft.websiteUrl.trim()
        ? sanitizeExternalUrl(inlineOccDraft.websiteUrl.trim()) || inlineOccDraft.websiteUrl.trim()
        : '';
      await onUpdateOccupancy(occ.id, {
        name: cleanName,
        kstl: codes[0] || '',
        costCenters: codes.map((code) => ({ code, name: '' })),
        typeText: inlineOccDraft.typeText.trim() || undefined,
        unit: inlineOccDraft.unit.trim() || undefined,
        propertyId: inlineOccDraft.propertyId || occ.propertyId,
        websiteUrl: nextWebsite || undefined,
      });
      setInlineOccId(null);
    } finally {
      setInlineOccSaving(false);
    }
  };

  const handlePropInlineKeyDown = (e: React.KeyboardEvent, p: Property) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void saveInlineEditProperty(p);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelInlineEditProperty();
    }
  };

  const handleOccInlineKeyDown = (e: React.KeyboardEvent, occ: Occupancy) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void saveInlineEditOccupancy(occ);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelInlineEditOccupancy();
    }
  };

  const propColumns = useMemo<TableColumnDef<Property>[]>(
    () => [
      {
        key: 'objectNo',
        label: 'Objektnummer',
        headerLabel: 'Obj.nr',
        sortValue: (p) => p.objectNo || p.propertyCode || '',
        thClassName: 'whitespace-nowrap',
        tdClassName: 'font-mono text-[var(--ds-muted)] whitespace-nowrap',
        render: (p) =>
          inlinePropId === p.id ? (
            <input
              type="text"
              value={inlinePropDraft.objectNo}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setInlinePropDraft((d) => ({ ...d, objectNo: e.target.value }))}
              onKeyDown={(e) => handlePropInlineKeyDown(e, p)}
              aria-label="Objektnummer"
              className="w-24 px-2 py-1 text-xs font-mono rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
          ) : (
            p.objectNo || p.propertyCode || '–'
          ),
      },
      {
        key: 'name',
        label: 'Benämning',
        sortValue: (p) => p.name,
        render: (p) => {
          if (inlinePropId === p.id) {
            return (
              <input
                type="text"
                autoFocus
                value={inlinePropDraft.name}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setInlinePropDraft((d) => ({ ...d, name: e.target.value }))}
                onKeyDown={(e) => handlePropInlineKeyDown(e, p)}
                aria-label="Benämning"
                className="w-full min-w-[160px] px-2 py-1 text-xs font-semibold rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
            );
          }
          return (
            <p className="max-w-[11rem] truncate text-xs sm:text-sm font-semibold text-[var(--ds-ink-strong)] group-hover:text-teal-800 xl:max-w-[15rem]" title={p.name}>
              {p.name}
            </p>
          );
        },
      },
      {
        key: 'occupancies',
        label: 'Verksamheter',
        thClassName: 'whitespace-nowrap',
        tdClassName: COMPACT_PROPERTY_COLUMN,
        sortValue: (p) => propertyOccupancyLabels.get(p.id)?.names,
        render: (p) => compactPropertyText(propertyOccupancyLabels.get(p.id)?.names),
      },
      {
        key: 'address',
        label: 'Adress',
        sortValue: (p) => p.address || '',
        tdClassName: COMPACT_PROPERTY_COLUMN,
        render: (p) =>
          inlinePropId === p.id ? (
            <input
              type="text"
              value={inlinePropDraft.address}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setInlinePropDraft((d) => ({ ...d, address: e.target.value }))}
              onKeyDown={(e) => handlePropInlineKeyDown(e, p)}
              aria-label="Adress"
              className="w-full min-w-[140px] px-2 py-1 text-xs rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
          ) : (
            compactPropertyText(p.address)
          ),
      },
      {
        key: 'area',
        label: 'Yta',
        align: 'right',
        sortValue: (p) => p.areaSqm ?? p.totalAreaM2 ?? 0,
        thClassName: 'whitespace-nowrap',
        tdClassName: 'text-right font-mono tabular-nums text-[var(--ds-ink)] whitespace-nowrap',
        render: (p) => {
          if (inlinePropId === p.id) {
            return (
              <input
                type="number"
                min={0}
                value={inlinePropDraft.totalAreaM2}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setInlinePropDraft((d) => ({ ...d, totalAreaM2: e.target.value }))}
                onKeyDown={(e) => handlePropInlineKeyDown(e, p)}
                aria-label="Yta i kvadratmeter"
                className="w-24 px-2 py-1 text-xs font-mono text-right rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
              />
            );
          }
          const area = p.areaSqm ?? p.totalAreaM2 ?? 0;
          return area > 0 ? `${area.toLocaleString('sv-SE')} m²` : '–';
        },
      },
      {
        key: 'landlord',
        label: 'Fastighetsägare',
        headerLabel: 'Ägare',
        sortValue: (p) => p.landlord || p.municipality || '',
        thClassName: 'whitespace-nowrap',
        tdClassName: COMPACT_PROPERTY_COLUMN,
        render: (p) =>
          inlinePropId === p.id ? (
            <input
              type="text"
              value={inlinePropDraft.landlord}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => setInlinePropDraft((d) => ({ ...d, landlord: e.target.value }))}
              onKeyDown={(e) => handlePropInlineKeyDown(e, p)}
              aria-label="Fastighetsägare"
              className="w-36 px-2 py-1 text-xs rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
            />
          ) : (
            compactPropertyText(
              p.landlord || p.municipality,
              p.landlord?.trim().toLocaleLowerCase('sv-SE') === 'kommunfastigheter'
                ? 'Stadsfastigheter'
                : p.landlord || p.municipality,
            )
          ),
      },
      {
        key: 'propertyDesignation',
        label: 'Fastighetsbeteckning',
        headerLabel: 'Fast.beteckning',
        sortValue: readPropertyDesignation,
        render: p => compactPropertyText(readPropertyDesignation(p)),
        tdClassName: COMPACT_PROPERTY_COLUMN,
      },
      {
        key: 'postalAddress',
        label: 'Postadress',
        sortValue: p => p.postalAddress,
        render: p => compactPropertyText(p.postalAddress),
        tdClassName: COMPACT_PROPERTY_COLUMN,
      },
      {
        key: 'municipality',
        label: 'Kommun',
        sortValue: p => p.municipality,
        render: p => compactPropertyText(p.municipality),
        tdClassName: COMPACT_PROPERTY_COLUMN,
      },
      {
        key: 'costCenters',
        label: 'Kostnadsställen',
        headerLabel: 'KST',
        sortValue: p => propertyOccupancyLabels.get(p.id)?.costCenters,
        render: p => compactPropertyText(propertyOccupancyLabels.get(p.id)?.costCenters),
        tdClassName: COMPACT_PROPERTY_COLUMN,
      },
      {
        key: 'propertyManager',
        label: 'Förvaltare',
        sortValue: p => resolvePropertyManagers(p).map(person => person.name).filter(Boolean).join(', '),
        render: p => compactPropertyText(resolvePropertyManagers(p).map(person => person.name).filter(Boolean).join(', ')),
        tdClassName: COMPACT_PROPERTY_COLUMN,
      },
      {
        key: 'projects',
        label: 'Projekt',
        align: 'right',
        sortValue: (p) => propStatsByPropId.get(p.id)?.projectCount ?? 0,
        thClassName: 'whitespace-nowrap',
        tdClassName: 'text-right font-mono tabular-nums whitespace-nowrap',
        render: (p) => {
          const projectCount = propStatsByPropId.get(p.id)?.projectCount ?? 0;
          return (
            <span className={projectCount > 0 ? 'font-semibold text-teal-700' : 'text-[var(--ds-muted)]'}>
              {projectCount}
            </span>
          );
        },
      },
      {
        key: '_action',
        label: '',
        sortable: false,
        align: 'right',
        tdClassName: 'text-right w-20 whitespace-nowrap',
        render: (p) =>
          inlinePropId === p.id ? (
            <div
              className="inline-flex items-center justify-end gap-1"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                disabled={inlinePropSaving || !inlinePropDraft.name.trim()}
                onClick={() => void saveInlineEditProperty(p)}
                data-tooltip="Spara ändringar (Enter)"
                data-tooltip-align="right"
                aria-label="Spara lokal"
                className="ds-icon-btn w-7 h-7 text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-md cursor-pointer disabled:opacity-50"
              >
                <Check className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={inlinePropSaving}
                onClick={cancelInlineEditProperty}
                data-tooltip="Avbryt (Esc)"
                data-tooltip-align="right"
                title="Avbryt redigering" aria-label="Avbryt redigering"
                className="ds-icon-btn w-7 h-7 text-[var(--ds-muted)] hover:text-red-700 hover:bg-[var(--ds-surface-3)] rounded-md cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center justify-end gap-1">
              {canEdit && onUpdateProperty && !localCoordinator && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    startInlineEditProperty(p);
                  }}
                  data-tooltip="Ändra direkt i raden"
                  data-tooltip-align="right"
                  aria-label={`Redigera ${p.name}`}
                  className="ds-icon-btn w-7 h-7 text-[var(--ds-muted)] hover:text-teal-700 hover:bg-[var(--ds-surface-3)] rounded-md cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              )}
              <ChevronRight className="w-4 h-4 text-[var(--ds-muted)] group-hover:text-teal-700 inline" />
            </div>
          ),
      },
    ],
    [propStatsByPropId, propertyOccupancyLabels, canEdit, onUpdateProperty, inlinePropId, inlinePropDraft, inlinePropSaving]
  );

  const propTable = useTablePrefs('prop-v3', propColumns, filteredProperties, {
    key: 'objectNo',
    dir: 1,
  });


  const { userId: columnUserId, profile: columnProfile, updateProfilePrefs } = useUserPrefs();
  const savedHiddenColumns = columnProfile?.propertyListHiddenColumns;
  const [hiddenPropertyColumns, setHiddenPropertyColumns] = useState(savedHiddenColumns ?? DEFAULT_HIDDEN_PROPERTY_COLUMNS);
  useEffect(() => {
    setHiddenPropertyColumns(savedHiddenColumns ?? DEFAULT_HIDDEN_PROPERTY_COLUMNS);
  }, [columnUserId, savedHiddenColumns]);
  const shownPropertyColumns = propTable.orderedCols.filter(col => !hiddenPropertyColumns.includes(col.key) && (!localCoordinator || col.key !== 'projects'));
  const savePropertyColumns = (next: string[]) => {
    setHiddenPropertyColumns(next);
    if (propTable.sortKey && next.includes(propTable.sortKey)) propTable.toggleSort('name');
    updateProfilePrefs({ propertyListHiddenColumns: next });
  };

  const openPropInstModal = (
    mode: 'create' | 'replace',
    presetStatus: InstallationStatus = 'Planerad',
    targetInst?: Installation
  ) => {
    setInstModalMode(mode);
    setReplacingInst(targetInst || null);
    setInstSystem(mode === 'replace' ? '' : targetInst?.system || '');
    setInstKind(targetInst?.kind || 'IT & Datorer');
    setInstStatus(mode === 'replace' ? 'Planerad' : presetStatus);
    setInstSupplier(targetInst?.supplier || suppliers[0]?.company || '');
    setInstPlannedStart(SYSTEM_TODAY);
    setInstPlannedEnd('');
    setInstServiceEnd('');
    setInstWarrantyEnd('');
    setInstIp('');
    setInstMac('');
    setInstIntercomNo('');
    setInstNote(
      mode === 'replace' && targetInst
        ? `Ersätter ${targetInst.system}`
        : ''
    );
  };

  const handlePropInstSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProperty || !instSystem.trim()) return;
    const matchedSup = suppliers.find((s) => s.company === instSupplier);
    const payload: Omit<Installation, 'id'> = {
      propertyId: selectedProperty.id,
      system: instSystem.trim(),
      kind: instKind,
      status: instStatus,
      supplierId: matchedSup?.id,
      supplier: instSupplier || undefined,
      plannedStart: instPlannedStart || undefined,
      plannedEnd: instPlannedEnd || undefined,
      serviceEnd: instServiceEnd || undefined,
      warrantyEnd: instWarrantyEnd || undefined,
      ip: instIp.trim() || undefined,
      mac: instMac.trim() || undefined,
      intercomNo: instIntercomNo.trim() || undefined,
      startDate: instStatus === 'Aktiv' ? SYSTEM_TODAY : undefined,
      note: instNote.trim() || undefined,
    };
    if (instModalMode === 'replace' && replacingInst && onReplaceInstallation) {
      await onReplaceInstallation(replacingInst.id, payload);
    } else if (onCreateInstallation) {
      await onCreateInstallation(payload);
    }
    setInstModalMode('none');
    setReplacingInst(null);
  };

  const [createPropertyError, setCreatePropertyError] = useState('');
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !name.trim()) return;

    setCreatePropertyError('');
    try {
    const matchedOwner = ownerId ? propertyOwners.find((o) => o.id === ownerId) : undefined;
    await onCreateProperty({
      name: name.trim(),
      propertyCode: objectNo.trim() || designation.trim() || name.trim().slice(0, 12),
      propertyDesignation: designation.trim(),
      objectNo: objectNo.trim() || undefined,
      address: address.trim(),
      municipality: municipality.trim() || moduleConfig?.orgCity || '',
      ownerId: matchedOwner?.id || undefined,
      landlord: (matchedOwner?.name || landlord).trim(),
      landlordType: matchedOwner?.ownerType || undefined,
      faultReportEmail: matchedOwner?.faultReportEmail || undefined,
      totalAreaM2: Number(area) || 1000,
      contactPerson: contactName.trim() || 'Kontaktperson',
      contactEmail: contactEmail.trim() || '',
      contactPhone: contactPhone.trim() || '',
    });

    setName('');
    setDesignation('');
    setObjectNo('');
    setAddress('');
    setOwnerId('');
    setLandlord('');
    setIsCreating(false);
    } catch (error) {
      setCreatePropertyError(error instanceof Error ? error.message : 'Lokalen kunde inte skapas.');
    }
  };

  const handleAddKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !selectedProperty || !newKeyNo.trim() || !newKeyHolder.trim()) return;
    await onCreateKey({
      propertyId: selectedProperty.id,
      keyNumber: newKeyNo.trim(),
      kind: newKeyKind,
      holderName: newKeyHolder.trim(),
      accessGroup: newKeyGroup.trim(),
      status: 'Utlämnad',
      issuedDate: '2026-11-14',
    });
    setNewKeyNo('');
    setNewKeyHolder('');
  };

  // --- Lokaldokument helpers ---
  const openDocCreateModal = (mode: 'create' | 'link', existing?: PropertyDoc) => {
    if (existing) {
      setEditingDoc(existing);
      setDTitle(existing.title);
      setDKind(existing.kind);
      setDVersion(existing.version || '1.0');
      setDLevel(existing.level || 'Lokal');
      setDLink(existing.link || '');
      setDValidFrom(existing.validFrom || '');
      setDValidTo(existing.validTo || '');
      setDNote(existing.note || '');
      setDCurrent(existing.current);
      setDocModalMode('edit');
    } else {
      setEditingDoc(null);
      setDTitle('');
      setDKind((docKindFilter as PropertyDocKind) || (mode === 'link' ? 'Hyresavtal' : 'Övrigt'));
      setDVersion('1.0');
      setDLevel('Lokal');
      setDLink('');
      setDValidFrom('');
      setDValidTo('');
      setDNote('');
      setDCurrent(true);
      setDocModalMode(mode);
    }
  };

  const handleDocModalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProperty || !dTitle.trim()) return;
    if (docModalMode === 'edit' && editingDoc) {
      await onUpdatePropDoc(editingDoc.id, {
        title: dTitle.trim(),
        kind: dKind,
        version: dVersion.trim() || '1.0',
        level: dLevel,
        link: dLink.trim() || undefined,
        validFrom: dValidFrom || undefined,
        validTo: dValidTo || undefined,
        note: dNote.trim() || undefined,
        current: dCurrent,
      });
      notifyDoc('Dokumentet har uppdaterats.');
    } else {
      await onCreatePropDoc(selectedProperty.id, {
        title: dTitle.trim(),
        kind: dKind,
        version: dVersion.trim() || '1.0',
        level: dLevel,
        link: dLink.trim() || undefined,
        validFrom: dValidFrom || undefined,
        validTo: dValidTo || undefined,
        note: dNote.trim() || undefined,
        current: dCurrent,
      });
      notifyDoc(docModalMode === 'link' ? 'Länken har lagts till på lokalen.' : 'Dokumentet har lagts till.');
    }
    setDocModalMode('none');
  };

  const handleFilesAdded = async (files: FileList | File[]) => {
    if (!selectedProperty || !canEdit) return;
    if (!canStoreFiles()) {
      notifyDoc('Webbläsaren stöder inte lokal filsparning (IndexedDB).', true);
      return;
    }
    const list = Array.from(files);
    for (const file of list) {
      const mime = detectDocMimeType(file, docKindFilter === 'Ritning');
      if (!mime) {
        notifyDoc(`${file.name}: endast PDF, Excel, Word, TXT och bilder kan bifogas.`, true);
        continue;
      }
      if (!file.size) {
        notifyDoc(`${file.name}: filen är tom.`, true);
        continue;
      }
      if (file.size > 50 * 1024 * 1024) {
        notifyDoc(`${file.name} är för stor (max 50 MB).`, true);
        continue;
      }
      const fileId = await saveDocFile(file);
      const cleanTitle = file.name.replace(/\.[^.]+$/, '').slice(0, 140) || 'Bifogat dokument';
      await onCreatePropDoc(selectedProperty.id, {
        title: cleanTitle,
        kind: (docKindFilter as PropertyDocKind) || 'Övrigt',
        level: 'Lokal',
        version: '1.0',
        fileId,
        fileName: file.name,
        fileType: mime,
        fileSize: file.size,
        current: true,
      });
      notifyDoc(`"${file.name}" bifogad till ${selectedProperty.name}.`);
    }
  };

  const handleOpenPreview = async (doc: PropertyDoc) => {
    if (!doc.fileId) return;
    const blob = await loadDocFile(doc.fileId).catch(() => undefined);
    if (!blob?.size) {
      notifyDoc('Originalfilen saknas i denna webbläsare. Be en användare med redigeringsbehörighet att koppla rätt fil igen.', true);
      return;
    }
    const kind = previewKind(doc.fileType, doc.fileName);
    if (!kind) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = doc.fileName || doc.title;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }
    setPreviewDoc({ doc, blob });
  };

  const closePreview = () => {
    setPreviewDoc(null);
  };

  // Shared Edit Modals (accessible from both Lokalkort and Lista/Verksamheter)
  const editModals = (
    <>
      {editingProperty && canEdit && onUpdateProperty && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => {
            setEditingProperty(null);
            setConfirmDeletePropId(null);
            setEditPropError('');
          }}
        >
          <form
            onSubmit={handleSavePropertyEdit}
            onClick={(e) => e.stopPropagation()}
            className="ds-modal-panel max-w-2xl"
          >
            <div className="px-5 py-3.5 border-b border-[var(--ds-border)] flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-[var(--ds-ink-strong)] truncate">
                  Redigera lokal · {editingProperty.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingProperty(null);
                  setConfirmDeletePropId(null);
                  setEditPropError('');
                }}
                aria-label="Stäng"
                className="ds-icon-btn w-8 h-8 rounded-lg text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] hover:bg-[var(--ds-surface-3)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {propertyConflict && (
                <div role="alert" className="p-3 rounded-lg border border-[var(--ds-border)] space-y-2">
                  <p>Fastigheten har ändrats av {propertyConflict.updatedBy || 'en annan användare'}
                    {propertyConflict.updatedAt ? ' · ' + new Date(propertyConflict.updatedAt).toLocaleString('sv-SE') : ''}.</p>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="ds-btn-secondary" disabled={savingEditProp}
                      onClick={() => openEditPropertyModal(propertyConflict)}>Ladda senaste version</button>
                    <button type="button" className="ds-btn-secondary" disabled={savingEditProp}
                      onClick={() => void handleSavePropertyEdit(undefined, propertyConflict.updatedAt ?? propertyConflict.createdAt ?? '')}>
                      Skriv över med mina ändringar
                    </button>
                  </div>
                </div>
              )}
              {editPropError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
                  {editPropError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Lokalnamn *</label>
                  <input
                    type="text"
                    required
                    value={editPropForm.name}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, name: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Objektnr</label>
                  <input
                    type="text"
                    value={editPropForm.objectNo}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, objectNo: e.target.value }))}
                    className="ds-input text-xs font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="edit-property-designation" className="block font-medium text-[var(--ds-ink)] mb-1">Fastighetsbeteckning</label>
                  <input
                    id="edit-property-designation"
                    type="text"
                    value={editPropForm.propertyDesignation}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, propertyDesignation: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Gatuadress</label>
                  <input
                    type="text"
                    value={editPropForm.address}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, address: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Postadress</label>
                  <input
                    type="text"
                    value={editPropForm.postalAddress}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, postalAddress: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Kommun</label>
                  <input
                    type="text"
                    value={editPropForm.municipality}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, municipality: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
              </div>

              {canVerifyPublicProperty && (
                <PublicPropertyVerification key={JSON.stringify([editingProperty.id, editPropForm.address])} address={editPropForm.address} />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Area (m²)</label>
                  <input
                    type="number"
                    value={editPropForm.totalAreaM2}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, totalAreaM2: e.target.value }))}
                    className="ds-input text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Antal lägenheter</label>
                  <input
                    type="number"
                    value={editPropForm.apartmentsCount}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, apartmentsCount: e.target.value }))}
                    className="ds-input text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--ds-border-soft)]">
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Fastighetsägare</label>
                  <input
                    type="text"
                    value={editPropForm.landlord}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, landlord: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Ägartyp</label>
                  <select
                    value={editPropForm.landlordType}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, landlordType: e.target.value }))}
                    className="ds-input text-xs cursor-pointer"
                  >
                    <option value="Extern">Extern</option>
                    <option value="Intern">Intern</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Felanmälan hyresvärd</label>
                  <input
                    type="text"
                    value={editPropForm.faultReportEmail}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, faultReportEmail: e.target.value }))}
                    placeholder="felanmalan@..."
                    className="ds-input text-xs font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="block font-medium text-[var(--ds-ink)]">
                    Förvaltare ({editPropForm.propertyManagers.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setEditPropForm((f) => ({
                        ...f,
                        propertyManagers: [...f.propertyManagers, { name: '', phone: '', email: '' }],
                      }))
                    }
                    className="ds-btn-secondary text-xs cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Lägg till förvaltare</span>
                  </button>
                </div>
                {editPropForm.propertyManagers.map((mgr, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_1fr_auto] gap-2 items-center"
                  >
                    <input
                      type="text"
                      value={mgr.name || ''}
                      onChange={(e) =>
                        setEditPropForm((f) => ({
                          ...f,
                          propertyManagers: f.propertyManagers.map((item, i) =>
                            i === idx ? { ...item, name: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder={`Förvaltare ${idx + 1} (namn)`}
                      aria-label={`Förvaltare ${idx + 1} namn`}
                      className="ds-input"
                    />
                    <input
                      type="tel"
                      value={mgr.phone || ''}
                      onChange={(e) =>
                        setEditPropForm((f) => ({
                          ...f,
                          propertyManagers: f.propertyManagers.map((item, i) =>
                            i === idx ? { ...item, phone: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder="Telefon"
                      aria-label={`Förvaltare ${idx + 1} telefon`}
                      className="ds-input font-mono"
                    />
                    <input
                      type="email"
                      value={mgr.email || ''}
                      onChange={(e) =>
                        setEditPropForm((f) => ({
                          ...f,
                          propertyManagers: f.propertyManagers.map((item, i) =>
                            i === idx ? { ...item, email: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder="E-post"
                      aria-label={`Förvaltare ${idx + 1} e-post`}
                      className="ds-input font-mono"
                    />
                    {editPropForm.propertyManagers.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditPropForm((f) => ({
                            ...f,
                            propertyManagers: f.propertyManagers.filter((_, i) => i !== idx),
                          }))
                        }
                        data-tooltip="Ta bort förvaltare"
                        aria-label={`Ta bort förvaltare ${idx + 1}`}
                        className="ds-icon-btn ds-btn-secondary cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              {!localCoordinator && <>              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--ds-border-soft)]">
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Avtalsnummer</label>
                  <input
                    type="text"
                    value={editPropForm.contractNumber}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, contractNumber: e.target.value }))}
                    className="ds-input text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Avtalstid</label>
                  <input
                    type="text"
                    value={editPropForm.contractTerm}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, contractTerm: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Uppsägningstid</label>
                  <input
                    type="text"
                    value={editPropForm.noticePeriod}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, noticePeriod: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Årshyra (SEK)</label>
                  <input
                    type="number"
                    value={editPropForm.baseRentYearSek}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, baseRentYearSek: e.target.value }))}
                    className="ds-input text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {([
                  ['contractFrom', 'Gäller från'],
                  ['contractTo', 'Gäller till'],
                  ['noticeDeadline', 'Säg upp senast'],
                ] as const).map(([field, label]) => (
                  <label key={field} className="block font-medium text-[var(--ds-ink)]">
                    {label}
                    <input type="date" value={editPropForm[field]}
                      onChange={(e) => setEditPropForm(f => ({ ...f, [field]: e.target.value }))}
                      className="ds-input mt-1 text-xs" />
                  </label>
                ))}
              </div>

</>}              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Kontakt på plats</label>
                  <input
                    type="text"
                    value={editPropForm.contactPerson}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, contactPerson: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Telefon</label>
                  <input
                    type="tel"
                    value={editPropForm.contactPhone}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, contactPhone: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Hemsida</label>
                  <input
                    type="url"
                    value={editPropForm.websiteUrl}
                    onChange={(e) => setEditPropForm((f) => ({ ...f, websiteUrl: e.target.value }))}
                    placeholder="https://..."
                    className="ds-input text-xs"
                  />
                </div>
              </div>

              {isOptionalModuleEnabled('fireSafety', moduleConfig, activeUserRole) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">SBA-ansvarig</label>
                    <input
                      type="text"
                      value={editPropForm.sbaResponsible}
                      onChange={(e) => setEditPropForm((f) => ({ ...f, sbaResponsible: e.target.value }))}
                      className="ds-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Nästa SBA-kontroll</label>
                    <input
                      type="date"
                      value={editPropForm.sbaNextCheck}
                      onChange={(e) => setEditPropForm((f) => ({ ...f, sbaNextCheck: e.target.value }))}
                      className="ds-input text-xs"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block font-medium text-[var(--ds-ink)] mb-1">Notering</label>
                <textarea
                  rows={2}
                  value={editPropForm.note}
                  onChange={(e) => setEditPropForm((f) => ({ ...f, note: e.target.value }))}
                  className="ds-input text-xs"
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--ds-border)] flex items-center justify-between gap-2 bg-[var(--ds-surface-2)]">
              <div>
                {onRemoveProperty && (
                  confirmDeletePropId === editingProperty.id ? (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        disabled={savingEditProp}
                        onClick={() => void handleConfirmDeleteProperty(editingProperty.id)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                      >
                        Bekräfta borttagning
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeletePropId(null)}
                        className="text-xs text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                      >
                        Ångra
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeletePropId(editingProperty.id)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Ta bort</span>
                    </button>
                  )
                )}
              </div>
              <button
                type="submit"
                disabled={savingEditProp || !!propertyConflict || !editPropForm.name.trim()}
                className="ds-btn-primary cursor-pointer"
              >
                {savingEditProp ? 'Sparar...' : 'Spara'}
              </button>
            </div>
          </form>
        </div>
        , document.body
      )}

      {occModalOpen && canEdit && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => {
            setOccModalOpen(false);
            setEditingOcc(null);
            setOccError('');
            setConfirmDeleteOccId(null);
          }}
        >
          <form
            onSubmit={handleSaveOccupancy}
            onClick={(e) => e.stopPropagation()}
            className="ds-modal-panel ds-form-dialog max-w-lg"
          >
            <div className="ds-form-heading px-5 py-3.5 border-b border-[var(--ds-border)] flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[var(--ds-ink-strong)] truncate">
                {editingOcc ? `Redigera verksamhet · ${editingOcc.name}` : 'Ny verksamhet'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setOccModalOpen(false);
                  setEditingOcc(null);
                  setOccError('');
                  setConfirmDeleteOccId(null);
                }}
                aria-label="Stäng"
                className="ds-icon-btn w-8 h-8 rounded-lg text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] hover:bg-[var(--ds-surface-3)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
              {occError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
                  {occError}
                </div>
              )}

              {!editingOcc && (
                <div>
                  <label className="block font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Fastighet *
                  </label>
                  <select
                    required
                    value={occForm.propertyId}
                    onChange={(e) => setOccForm((f) => ({ ...f, propertyId: e.target.value }))}
                    className="ds-input cursor-pointer"
                  >
                    <option value="">Välj fastighet</option>
                    {[...properties]
                      .sort((a, b) => a.name.localeCompare(b.name, 'sv'))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {[
                            `${p.name}${p.objectNo ? ` (${p.objectNo})` : ''}`,
                            p.address,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-medium text-[var(--ds-ink)] mb-1">Verksamhet *</label>
                <input
                  type="text"
                  required
                  placeholder="T.ex. Hemtjänst, Vårdboende, HSL, Mötesplats"
                  value={occForm.name}
                  onChange={(e) => setOccForm((f) => ({ ...f, name: e.target.value }))}
                  className="ds-input text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Kostnadsställen (KSTL)</label>
                  <input
                    type="text"
                    placeholder="T.ex. 5139, 5140"
                    value={occForm.kstlList}
                    onChange={(e) => setOccForm((f) => ({ ...f, kstlList: e.target.value }))}
                    className="ds-input text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Verksamhetstyp</label>
                  <input
                    type="text"
                    placeholder="T.ex. SÄBO, Hemtjänst, HSL"
                    value={occForm.typeText}
                    onChange={(e) => setOccForm((f) => ({ ...f, typeText: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Enhet</label>
                  <input
                    type="text"
                    value={occForm.unit}
                    onChange={(e) => setOccForm((f) => ({ ...f, unit: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Verksamhetsgren</label>
                  <input
                    type="text"
                    value={occForm.businessBranch}
                    onChange={(e) => setOccForm((f) => ({ ...f, businessBranch: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Hemsida (exempel.se)</label>
                  <input
                    type="url"
                    placeholder="https://exempel.se/..."
                    value={occForm.websiteUrl}
                    onChange={(e) => setOccForm((f) => ({ ...f, websiteUrl: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Lägenheter</label>
                  <input
                    type="number"
                    value={occForm.apartmentsCount}
                    onChange={(e) => setOccForm((f) => ({ ...f, apartmentsCount: e.target.value }))}
                    className="ds-input text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Startdatum</label>
                  <input
                    type="date"
                    value={occForm.startDate}
                    onChange={(e) => setOccForm((f) => ({ ...f, startDate: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Slutdatum</label>
                  <input
                    type="date"
                    value={occForm.endDate}
                    onChange={(e) => setOccForm((f) => ({ ...f, endDate: e.target.value }))}
                    className="ds-input text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--ds-ink)] mb-1">Notering</label>
                <textarea
                  rows={2}
                  value={occForm.note}
                  onChange={(e) => setOccForm((f) => ({ ...f, note: e.target.value }))}
                  className="ds-input text-xs"
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--ds-border)] flex items-center justify-between gap-2 bg-[var(--ds-surface-2)]">
              <div>
                {editingOcc && (onUpdateOccupancy || onDeleteOccupancy) && (
                  onDeleteOccupancy && confirmDeleteOccId === editingOcc.id ? (
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleConfirmDeleteOccupancy(editingOcc.id)}
                        className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                      >
                        Bekräfta borttagning
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteOccId(null)}
                        className="text-xs text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                      >
                        Ångra
                      </button>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-1.5">
                      {!localCoordinator && onUpdateOccupancy && (
                        <button
                          type="button"
                          onClick={async () => {
                            if (editingOcc.archived) {
                              await onUpdateOccupancy(editingOcc.id, {
                                archived: false,
                                archivedAt: undefined,
                              });
                              setOccModalOpen(false);
                              setEditingOcc(null);
                            } else {
                              setArchiveOccModal(editingOcc);
                            }
                          }}
                          className="ds-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs cursor-pointer"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          <span>{editingOcc.archived ? 'Återställ' : 'Arkivera'}</span>
                        </button>
                      )}
                      {onDeleteOccupancy && <button
                        type="button"
                        onClick={() => setConfirmDeleteOccId(editingOcc.id)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Ta bort</span>
                      </button>}
                    </div>
                  )
                )}
              </div>
              <button
                type="submit"
                disabled={savingOcc || !occForm.name.trim()}
                className="ds-btn-primary cursor-pointer"
              >
                {savingOcc ? 'Sparar...' : 'Spara'}
              </button>
            </div>
          </form>
        </div>
        , document.body
      )}
    </>
  );

  const openArchivePropertyModal = (p: Property) => {
    setArchivePropModal(p);
    setArchivePropConfirmText('');
    const activeOccs = occupancies.filter((o) => o.propertyId === p.id && !o.archived);
    setArchiveOccAction(activeOccs.length > 0 ? 'move' : 'archive');
    const firstTarget = properties.find((other) => other.id !== p.id && !other.archived);
    setArchiveTargetPropId(firstTarget?.id || '');
  };

  const handleConfirmArchiveProperty = async () => {
    if (!archivePropModal || !onUpdateProperty) return;
    setArchivingProp(true);
    try {
      const nowIso = new Date().toISOString();
      const activeOccs = occupancies.filter(
        (o) => o.propertyId === archivePropModal.id && !o.archived
      );
      if (activeOccs.length > 0 && onUpdateOccupancy) {
        if (archiveOccAction === 'move' && archiveTargetPropId) {
          const targetOccs = occupancies.filter(
            (o) => o.propertyId === archiveTargetPropId && !o.archived
          );
          const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
          for (const occ of activeOccs) {
            const match = targetOccs.find((t) => normName(t.name) === normName(occ.name));
            if (match) {
              // Merge into existing occupancy on target property
              const mergedCC = [...occupancyCostCenters(match)];
              for (const cc of occupancyCostCenters(occ)) {
                if (!mergedCC.some((e) => e.code.trim().toLowerCase() === cc.code.trim().toLowerCase())) {
                  mergedCC.push(cc);
                }
              }
              const mergedNotes = [
                match.note,
                occ.note && occ.note !== match.note ? occ.note : '',
                `Sammanslagen med ${occ.name} från ${archivePropModal.name} (${nowIso.slice(0, 10)})`,
              ]
                .filter(Boolean)
                .join('\n');
              await onUpdateOccupancy(match.id, {
                costCenters: mergedCC,
                kstl: mergedCC[0]?.code || match.kstl || occ.kstl,
                unit: match.unit || occ.unit,
                typeText: match.typeText || occ.typeText,
                note: mergedNotes,
              });
              await onUpdateOccupancy(occ.id, {
                archived: true,
                archivedAt: nowIso,
                note: [
                  occ.note,
                  `Sammanslagen till ${match.name} på ${propById.get(archiveTargetPropId)?.name || archiveTargetPropId} (${nowIso.slice(0, 10)})`,
                ]
                  .filter(Boolean)
                  .join('\n'),
              });
            } else {
              await onUpdateOccupancy(occ.id, { propertyId: archiveTargetPropId });
            }
          }
        } else {
          for (const occ of activeOccs) {
            await onUpdateOccupancy(occ.id, { archived: true, archivedAt: nowIso });
          }
        }
      }
      await onUpdateProperty(archivePropModal.id, {
        archived: true,
        archivedAt: nowIso,
      });
      setArchivePropModal(null);
      if (selectedPropertyId === archivePropModal.id) {
        setSelectedPropertyId(null);
      }
    } finally {
      setArchivingProp(false);
    }
  };

  const archivePropertyModal =
    archivePropModal &&
    typeof document !== 'undefined' &&
    createPortal(
      (() => {
        const activeOccs = occupancies.filter(
          (o) => o.propertyId === archivePropModal.id && !o.archived
        );
        const otherActiveProps = properties
          .filter((p) => p.id !== archivePropModal.id && !p.archived)
          .sort((a, b) => a.name.localeCompare(b.name, 'sv'));
        const targetOccs = archiveTargetPropId
          ? occupancies.filter((o) => o.propertyId === archiveTargetPropId && !o.archived)
          : [];
        const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
        const mergeMatches = activeOccs.filter((occ) =>
          targetOccs.some((t) => normName(t.name) === normName(occ.name))
        );

        return (
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Arkivera fastighet"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !archivingProp) setArchivePropModal(null);
            }}
          >
            <div
              className="ds-modal-panel max-w-lg"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                    Arkivera fastighet
                  </div>
                  <h2 className="text-base font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                    {archivePropModal.name}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => !archivingProp && setArchivePropModal(null)}
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                  aria-label="Stäng"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
                {activeOccs.length === 0 ? (
                  <p style={{ color: 'var(--ds-ink)' }}>
                    Fastigheten har inga aktiva kopplade verksamheter. Vill du arkivera{' '}
                    <strong>{archivePropModal.name}</strong>? Du kan återställa den när som helst via filtret{' '}
                    <em>Arkiverade</em>.
                  </p>
                ) : (
                  <>
                    <p style={{ color: 'var(--ds-ink)' }}>
                      Fastigheten har <strong>{activeOccs.length} aktiva verksamheter</strong> (
                      {activeOccs.map((o) => o.name).join(', ')}). Hur vill du hantera dem?
                    </p>

                    <div className="space-y-2">
                      <label className="ds-card p-3 flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="radio"
                          name="archiveOccAction"
                          checked={archiveOccAction === 'move'}
                          onChange={() => setArchiveOccAction('move')}
                          className="mt-0.5"
                        />
                        <div className="flex-1 space-y-2">
                          <div className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                            Flytta verksamheter till en annan fastighet
                          </div>
                          {archiveOccAction === 'move' && (
                            <div className="space-y-2">
                              <select
                                value={archiveTargetPropId}
                                onChange={(e) => setArchiveTargetPropId(e.target.value)}
                                className="ds-input w-full text-xs cursor-pointer"
                              >
                                <option value="">Välj målfastighet...</option>
                                {otherActiveProps.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.name} {p.objectNo ? `(${p.objectNo})` : ''} — {p.address}
                                  </option>
                                ))}
                              </select>
                              {mergeMatches.length > 0 && (
                                <div
                                  className="p-2.5 rounded-lg border text-[11px]"
                                  style={{
                                    backgroundColor: 'color-mix(in srgb, var(--ds-accent) 10%, transparent)',
                                    borderColor: 'var(--ds-accent-border)',
                                    color: 'var(--ds-ink)',
                                  }}
                                >
                                  <strong>Automatisk sammanslagning (merge):</strong>{' '}
                                  {mergeMatches.map((m) => m.name).join(', ')} finns redan på målfastigheten och
                                  slås ihop utan att data eller kostnadsställen går förlorade.
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </label>

                      <label className="ds-card p-3 flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="radio"
                          name="archiveOccAction"
                          checked={archiveOccAction === 'archive'}
                          onChange={() => setArchiveOccAction('archive')}
                          className="mt-0.5"
                        />
                        <div>
                          <div className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                            Arkivera även kopplade verksamheter ({activeOccs.length} st)
                          </div>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                            Både fastigheten och verksamheterna arkiveras och kan återställas senare.
                          </div>
                        </div>
                      </label>
                    </div>
                  </>
                )}

                <div className="pt-2 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Skriv <span className="font-mono font-bold">Arkivera</span> för att bekräfta
                  </label>
                  <input
                    type="text"
                    value={archivePropConfirmText}
                    onChange={(e) => setArchivePropConfirmText(e.target.value)}
                    placeholder="Arkivera"
                    className="ds-input w-full text-xs"
                  />
                </div>
              </div>

              <div
                className="px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <button
                  type="button"
                  onClick={() => void handleConfirmArchiveProperty()}
                  disabled={
                    archivingProp ||
                    archivePropConfirmText.trim().toLowerCase() !== 'arkivera' ||
                    (activeOccs.length > 0 && archiveOccAction === 'move' && !archiveTargetPropId)
                  }
                  className="ds-btn-primary inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Archive className="w-3.5 h-3.5" />
                  <span>{archivingProp ? 'Arkiverar...' : 'Arkivera fastighet'}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })(),
      document.body
    );

  // --- LOKALKORT DETAIL MODAL ---
  const propertyDetailModal = selectedProperty
    ? (() => {
    const propProjects = projects.filter((p) => p.propertyId === selectedProperty.id);
    const propWorkorders = workorders.filter((w) => w.propertyId === selectedProperty.id);
    const propInstallations = installations.filter((i) => i.propertyId === selectedProperty.id);
    const insA = propInstallations
      .filter((i) => i.status !== 'Utbytt' && i.status !== 'Avvecklad')
      .sort((a, b) => {
        const order = (s: InstallationStatus) =>
          s === 'Planerad' || s === 'Pågående installation' ? 0 : 1;
        return order(a.status) - order(b.status);
      });
    const insE = propInstallations.filter(
      (i) => i.status === 'Utbytt' || i.status === 'Avvecklad'
    );
    const propEquipment = equipment.filter((e) => e.propertyId === selectedProperty.id);
    const propKeys = keys.filter((k) => k.propertyId === selectedProperty.id);
    const propOccupancies = occupancies.filter((o) => o.propertyId === selectedProperty.id);
    const propAllDocs = propDocs.filter((d) => d.propertyId === selectedProperty.id);
    const propertyDrawings = propAllDocs.filter((d) => d.kind === 'Ritning');
    const propertyDocuments = propAllDocs.filter((d) => d.kind !== 'Ritning');
    const activeDocsCount = propertyDocuments.filter((d) => !d.archived).length;
    const activeDrawingsCount = propertyDrawings.filter((d) => !d.archived).length;
    const visibleDocs = propertyDocuments.filter((d) => {
      if (!showArchivedDocs && d.archived) return false;
      if (docKindFilter && d.kind !== docKindFilter) return false;
      return true;
    });

    const archivedToPurge = visibleDocs.filter(d => d.archived === true).slice(0, 200);
    const propPurchases = purchases.filter((p) => p.propertyId === selectedProperty.id);
    const propInvestPurchases = propPurchases.filter((p) => p.category === 'invest');
    const propDriftPurchases = propPurchases.filter((p) => p.category === 'drift');
    const propProjectBudgetTotal = propProjects.reduce((s, p) => s + (p.budgetTotalSek || 0), 0);
    const propProjectSpentTotal = propProjects.reduce((s, p) => s + (p.spentTotalSek || 0), 0);
    const propInvestPurchaseTotal = propInvestPurchases.reduce((s, p) => s + p.amountSek, 0);
    const propDriftTotal = propDriftPurchases.reduce((s, p) => s + p.amountSek, 0);
    const propWoCostTotal = propWorkorders.reduce((s, w) => s + (w.costSek || 0), 0);

    const propLogs = propertyLogs.filter((l) => l.propertyId === selectedProperty.id);
    const propSpecificBoundariesCount = boundaries.filter(
      (b) => b.propertyId === selectedProperty.id
    ).length;

    const propTabs: Array<{ key: typeof activeTab; label: string; count?: number }> = localCoordinator
      ? [{ key: 'overview', label: 'Översikt' }]
      : [
      { key: 'overview', label: 'Översikt & Avtal' },
      {
        key: 'boundaries',
        label: 'Gränsdragning',
        count: propSpecificBoundariesCount > 0 ? propSpecificBoundariesCount : undefined,
      },
      {
        key: 'dok',
        label: 'Dokument & Ritningar',
        count: activeDocsCount + activeDrawingsCount,
      },
      {
        key: 'passage',
        label: 'Inventarier & Nycklar',
        count: propKeys.length + propInstallations.length + propEquipment.length,
      },
      ...(canViewEconomy
        ? [
            {
              key: 'economy' as const,
              label: 'Investeringar & Ekonomi',
              count: propPurchases.length + propProjects.length,
            },
          ]
        : []),
      {
        key: 'activity',
        label: 'Projekt & Ärenden',
        count: propProjects.length + propWorkorders.length,
      },
      { key: 'history', label: 'Historik', count: propLogs.length },
    ];

    return typeof document !== 'undefined'
      ? createPortal(
          <div
            className="ds-modal-backdrop z-[55]"
            role="dialog"
            aria-modal="true"
            aria-label={selectedProperty.name}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setSelectedPropertyId(null);
            }}
          >
            <DetailDialogPanel reserveHelpSpace helpTitle="Lokalkort" helpText="Fastighet, adress, fastighetsägare och verksamheter först. Mer information finns under flikarna och utfällbara rubriker. Hela sidan rullar fritt på mobil.">
        <header className="ds-detail-dialog-header px-4 sm:px-5 pt-4 pb-3 space-y-3">
        {/* Top bar with Back + Standard Top-Right X Close Button */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSelectedPropertyId(null)}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Lokaler</span>
            </button>
            <span className="hidden sm:inline" style={{ color: 'var(--ds-border)' }}>/</span>
            <span
              className="font-mono text-xs hidden sm:inline tabular-nums"
              style={{ color: 'var(--ds-muted)' }}
            >
              Objektnr {selectedProperty.objectNo || '–'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {((onSetLinkedReminder && !selectedProperty.archived) || !localCoordinator) && (
            <MoreMenu>
              {onSetLinkedReminder && !selectedProperty.archived && (
                <span className="[&_button]:w-full [&_button]:justify-start">
                  <LinkedReminderButton
                    when={linkedReminderOf?.(selectedProperty.id)}
                    onClick={() => onSetLinkedReminder(selectedProperty)}
                  />
                </span>
              )}
              {!localCoordinator && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => openQrModal(selectedProperty)}
                  className={moreMenuItemClass}
                >
                  <QrCode className="w-4 h-4" aria-hidden="true" />
                  <span>QR-kod och kundportal</span>
                </button>
              )}
              {!localCoordinator && canEdit && onUpdateProperty && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    if (selectedProperty.archived) {
                      void onUpdateProperty(selectedProperty.id, {
                        archived: false,
                        archivedAt: undefined,
                      });
                    } else {
                      openArchivePropertyModal(selectedProperty);
                    }
                  }}
                  className={moreMenuItemClass}
                >
                  <Archive className="w-4 h-4" style={{ color: 'var(--ds-warn)' }} aria-hidden="true" />
                  <span>{selectedProperty.archived ? 'Återställ fastighet' : 'Arkivera fastighet'}</span>
                </button>
              )}
            </MoreMenu>
            )}
            {canEdit && onCreateWorkOrderForProperty && (
              <button
                type="button"
                onClick={() => onCreateWorkOrderForProperty(selectedProperty.id)}
                className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer whitespace-nowrap"
              >
                <Wrench className="w-3.5 h-3.5" style={{ color: 'var(--ds-warn)' }} />
                <span>Ärende</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setSelectedPropertyId(null)}
              aria-label="Stäng lokalkort och gå tillbaka"
              data-tooltip="Stäng"
              data-tooltip-align="right"
              className="ds-icon-btn ds-btn-secondary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Lokalkort: rubriken och flikarna ligger utanför skrollytan. */}
        <div>
            <div
              className="min-w-0 space-y-0.5"
              title={[
                selectedProperty.propertyCode,
                `Obj ${selectedProperty.objectNo || '–'}`,
                propOccupancies.some((o) => o.kstl)
                  ? `KSTL ${propOccupancies.map((o) => o.kstl).filter(Boolean).join(', ')}`
                  : '',
                `${(selectedProperty.totalAreaM2 ?? 0).toLocaleString('sv-SE')} m²`,
                selectedProperty.landlord || selectedProperty.municipality || '–',
              ]
                .filter(Boolean)
                .join(' · ')}
            >
              <h1
                className="text-xl sm:text-2xl font-bold truncate"
                style={{ color: 'var(--ds-ink-strong)' }}
              >
                {selectedProperty.name}
              </h1>
              <p
                className="text-sm font-semibold truncate"
                style={{ color: 'var(--ds-accent)' }}
              >
                {propOccupancies.length ? `${propOccupancies.length} ${propOccupancies.length === 1 ? 'verksamhet' : 'verksamheter'}` : ''}
              </p>
              <p className="text-xs truncate" style={{ color: 'var(--ds-muted)' }}>
                {selectedProperty.address}
              </p>
            </div>
            {/* Sammanfattning först: nyckeltal utan att öppna detaljer. */}
            <dl className="flex flex-wrap gap-x-5 gap-y-1 mt-2 text-xs" aria-label="Nyckeltal">
              <div className="flex gap-1.5">
                <dt style={{ color: 'var(--ds-muted)' }}>Verksamheter</dt>
                <dd className="font-semibold tabular-nums">{propOccupancies.length}</dd>
              </div>
              {(selectedProperty.totalAreaM2 ?? 0) > 0 && (
                <div className="flex gap-1.5">
                  <dt style={{ color: 'var(--ds-muted)' }}>Yta</dt>
                  <dd className="font-semibold tabular-nums">
                    {Math.round(selectedProperty.totalAreaM2 ?? 0).toLocaleString('sv-SE')} m²
                  </dd>
                </div>
              )}
              <div className="flex gap-1.5">
                <dt style={{ color: 'var(--ds-muted)' }}>Ärenden</dt>
                <dd className="font-semibold tabular-nums">{propWorkorders.length}</dd>
              </div>
              <div className="flex gap-1.5">
                <dt style={{ color: 'var(--ds-muted)' }}>Dokument &amp; ritningar</dt>
                <dd className="font-semibold tabular-nums">{activeDocsCount + activeDrawingsCount}</dd>
              </div>
              {selectedProperty.archived && (
                <div className="flex gap-1.5">
                  <dt style={{ color: 'var(--ds-muted)' }}>Status</dt>
                  <dd className="font-semibold" style={{ color: 'var(--ds-warn)' }}>Arkiverad</dd>
                </div>
              )}
            </dl>

          <div className="ds-detail-tabs" role="tablist" aria-label="Flikar på lokalkortet"
            onKeyDown={(e) => {
              const directions = ['ArrowLeft', 'ArrowRight', 'Home', 'End'];
              if (!directions.includes(e.key) || e.altKey || e.ctrlKey || e.metaKey) return;
              const current = propTabs.findIndex((tab) => tab.key === activeTab);
              const last = propTabs.length - 1;
              const next = e.key === 'Home' ? 0 : e.key === 'End' ? last : e.key === 'ArrowRight'
                ? (current + 1) % propTabs.length : (current <= 0 ? last : current - 1);
              e.preventDefault();
              setActiveTab(propTabs[next].key);
              e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
            }}>
            {propTabs.map((t) => (
              <button key={t.key} id={'lokalkort-tab-' + t.key} type="button" role="tab"
                aria-selected={activeTab === t.key} aria-controls={activeTab === t.key ? 'lokalkort-panel' : undefined}
                tabIndex={activeTab === t.key ? 0 : -1} onClick={() => setActiveTab(t.key)} className="ds-detail-tab">
                <span>{t.label}</span>
                {typeof t.count === 'number' && t.count > 0 && <span className="ds-detail-tab-count">{t.count}</span>}
              </button>
            ))}
          </div>
        </div>
        </header>
        <div key={activeTab} id="lokalkort-panel" className="ds-detail-dialog-body p-4 sm:p-5" role="tabpanel"
          aria-labelledby={'lokalkort-tab-' + activeTab} tabIndex={0}>
        {/* TAB 1: Översikt & Avtal */}
        {activeTab === 'overview' && (
          <div className="space-y-5">
            {!localCoordinator && (
            <DisclosureSection
              title="Avtal"
              hint="Hyresavtal och villkor — öppna vid behov"
            >
            <PropertyAgreementView
              key={selectedProperty.id}
              property={selectedProperty}
              documents={propAllDocs}
              occupancyNames={new Map(propOccupancies.map(occ => [occ.id, occ.name]))}
              onOpenFile={handleOpenPreview}
              onManageDrawings={() => {
                setDokSubView('drawings');
                setActiveTab('dok');
              }}
              onManageDocuments={() => {
                setDocKindFilter('Hyresavtal');
                setShowArchivedDocs(false);
                setDokSubView('docs');
                setActiveTab('dok');
              }}
            />
            </DisclosureSection>
            )}
            <DisclosureSection
              title="Kopplade filer"
              hint="Länkade dokument och mappar — öppna vid behov"
            >
            <PropertyLinkedFilesSection
              propertyId={selectedProperty.id}
              category="avtal"
              properties={properties}
              canEdit={canEdit}
            />
            </DisclosureSection>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div className="ds-card p-5 space-y-3">
                <div className="flex items-center justify-between border-b border-[var(--ds-border-soft)] pb-2">
                  <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                    Fastighetsägare &amp; kontakt
                  </h3>
                  {canEdit && onUpdateProperty && (
                    <button
                      type="button"
                      onClick={() => openEditPropertyModal(selectedProperty)}
                      data-tooltip="Redigera lokal"
                      data-tooltip-align="right"
                      aria-label="Redigera lokaluppgifter"
                      className="ds-icon-btn w-7 h-7 rounded-md text-[var(--ds-muted)] hover:text-teal-700 hover:bg-[var(--ds-surface-3)] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <dl className="space-y-2 text-xs">
                  {(() => {
                    const linkedOwner = propertyOwners.find((o) =>
                      propertyMatchesOwner(selectedProperty, o)
                    );
                    const managersList = resolvePropertyManagers(selectedProperty);
                    return (
                      <>
                        <div className="flex justify-between gap-4">
                          <dt className="text-[var(--ds-muted)] shrink-0">Fastighetsägare</dt>
                          <dd className="font-medium text-[var(--ds-ink-strong)] text-right space-y-0.5">
                            <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                              <span>
                                {linkedOwner?.name || selectedProperty.landlord || '–'}
                                {(linkedOwner?.ownerType || selectedProperty.landlordType)
                                  ? ` (${linkedOwner?.ownerType || selectedProperty.landlordType})`
                                  : ''}
                              </span>
                              {linkedOwner?.website && (
                                <a
                                  href={
                                    /^https?:\/\//i.test(linkedOwner.website)
                                      ? linkedOwner.website
                                      : `https://${linkedOwner.website}`
                                  }
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  data-tooltip="Öppna fastighetsägarens hemsida"
                                  aria-label="Öppna fastighetsägarens hemsida"
                                  className="opacity-70 hover:opacity-100"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                            {linkedOwner &&
                              (linkedOwner.switchboardPhone ||
                                linkedOwner.customerServicePhone ||
                                linkedOwner.emergencyPhone) && (
                                <div
                                  className="text-[11px] font-mono tabular-nums space-x-2"
                                  style={{ color: 'var(--ds-muted)' }}
                                >
                                  {linkedOwner.switchboardPhone && (
                                    <span>Växel: {linkedOwner.switchboardPhone}</span>
                                  )}
                                  {linkedOwner.customerServicePhone && (
                                    <span>Kundtjänst: {linkedOwner.customerServicePhone}</span>
                                  )}
                                  {linkedOwner.emergencyPhone && (
                                    <span className="font-semibold" style={{ color: 'var(--ds-warn)' }}>
                                      Jour: {linkedOwner.emergencyPhone}
                                    </span>
                                  )}
                                </div>
                              )}
                          </dd>
                        </div>
                        {managersList.length > 0 && (
                          <div className="flex justify-between gap-4">
                            <dt className="text-[var(--ds-muted)] shrink-0">
                              {managersList.length > 1 ? 'Förvaltare' : 'Förvaltare'}
                            </dt>
                            <dd className="text-[var(--ds-ink)] text-right space-y-1">
                              {managersList.map((m, idx) => (
                                <div key={`${m.name}-${idx}`} className="leading-snug">
                                  {[m.name, m.phone, m.email].filter(Boolean).join(' · ')}
                                </div>
                              ))}
                            </dd>
                          </div>
                        )}
                      </>
                    );
                  })()}
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--ds-muted)]">Felanmälan hyresvärd</dt>
                    <dd className="font-mono text-[var(--ds-ink)] text-right">
                      {selectedProperty.faultReportEmail || '–'}
                    </dd>
                  </div>
                  {(selectedProperty.totalAreaM2 > 0 || selectedProperty.apartmentsCount) && (
                    <div className="flex justify-between gap-4">
                      <dt className="text-[var(--ds-muted)]">Yta / Lägenheter</dt>
                      <dd className="text-[var(--ds-ink)] text-right tabular-nums">
                        {selectedProperty.totalAreaM2 > 0
                          ? `${Math.round(selectedProperty.totalAreaM2 ?? 0).toLocaleString('sv-SE')} m²`
                          : '–'}
                        {selectedProperty.apartmentsCount
                          ? ` · ${selectedProperty.apartmentsCount} lgh`
                          : ''}
                      </dd>
                    </div>
                  )}
                  {isOptionalModuleEnabled('fireSafety', moduleConfig, activeUserRole) && (
                    <div className="flex justify-between gap-4">
                      <dt className="text-[var(--ds-muted)]">Brandskydd (SBA)</dt>
                      <dd className="font-medium text-[var(--ds-ink-strong)] text-right">
                        {selectedProperty.sbaResponsible || 'Saknas'}
                        {selectedProperty.sbaNextCheck
                          ? ` · Nästa ${formatDate(selectedProperty.sbaNextCheck)}`
                          : ''}
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between gap-4">
                    <dt className="text-[var(--ds-muted)]">Kontakt på plats</dt>
                    <dd className="text-[var(--ds-ink)] text-right">
                      {[selectedProperty.contactPerson, selectedProperty.contactPhone]
                        .filter(Boolean)
                        .join(' · ') || '–'}
                    </dd>
                  </div>
                  {selectedProperty.websiteUrl && (
                    <div className="flex justify-between gap-4">
                      <dt className="text-[var(--ds-muted)]">Hemsida</dt>
                      <dd className="text-right">
                        <a
                          href={selectedProperty.websiteUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                        >
                          <span>Öppna</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </dd>
                    </div>
                  )}
                  {(selectedProperty.note || selectedProperty.sbaNote) && (
                    <div className="pt-2 border-t border-[var(--ds-border-soft)] text-[var(--ds-muted)]">
                      <span className="font-medium text-[var(--ds-ink)] block mb-0.5">Notering:</span>
                      {selectedProperty.note || selectedProperty.sbaNote}
                    </div>
                  )}
                </dl>
              </div>

              <div className="ds-card p-5 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-[var(--ds-border-soft)] pb-2">
                  <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                    Verksamheter i lokalen ({propOccupancies.length})
                  </h3>
                  <div className="flex items-center gap-2">
                    {canEdit && onCreateOccupancy && (
                      <button
                        type="button"
                        onClick={() => openCreateOccupancyModal(selectedProperty.id)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900 bg-teal-50 hover:bg-teal-100 border border-teal-200 px-2 py-1 rounded-md cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Lägg till</span>
                      </button>
                    )}
                    {!localCoordinator && (
                    <button
                      type="button"
                      onClick={() => {
                        setDokSubView('docs');
                        setActiveTab('dok');
                      }}
                      className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                    >
                      Dokument ({activeDocsCount}) →
                    </button>)}
                  </div>
                </div>
                {propOccupancies.length === 0 ? (
                  <div className="p-3 bg-[var(--ds-surface-2)] border border-[var(--ds-border)] rounded-lg text-xs flex items-center justify-between gap-2">
                    <span className="text-[var(--ds-muted)]">Inga verksamheter registrerade.</span>
                    {canEdit && onCreateOccupancy && (
                      <button
                        type="button"
                        onClick={() => openCreateOccupancyModal(selectedProperty.id)}
                        className="text-xs font-semibold text-teal-700 hover:underline cursor-pointer"
                      >
                        + Lägg till
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {propOccupancies.map((occ) => {
                      const kstlCodes = occupancyCostCenters(occ).map((c) => c.code);
                      return (
                        <div
                          key={occ.id}
                          className="p-3 bg-[var(--ds-surface-2)] border border-[var(--ds-border)] rounded-lg text-xs flex items-start justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-[var(--ds-ink-strong)]">{occ.name}</p>
                              {occ.websiteUrl && (
                                <a
                                  href={occ.websiteUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-700 hover:underline"
                                >
                                  <span>Hemsida (exempel.se)</span>
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                            <p className="text-[var(--ds-muted)] mt-0.5">
                              {[
                                occ.typeText || occ.facilityType || occ.businessBranch,
                                occ.unit,
                                kstlCodes.length > 0 ? `KSTL ${kstlCodes.join(', ')}` : '',
                                occ.apartmentsCount ? `${occ.apartmentsCount} lgh` : '',
                              ]
                                .filter(Boolean)
                                .join(' · ') || '–'}
                            </p>
                            {occ.note && <p className="text-[var(--ds-muted)] mt-1">{occ.note}</p>}
                          </div>
                          {canEdit && (onUpdateOccupancy || onDeleteOccupancy) && (
                            <div className="flex items-center gap-1 shrink-0">
                              {onUpdateOccupancy && (
                                <button
                                  type="button"
                                  onClick={() => openEditOccupancyModal(occ)}
                                  data-tooltip="Redigera verksamhet"
                                  data-tooltip-align="right"
                                  aria-label={`Redigera ${occ.name}`}
                                  className="ds-icon-btn w-7 h-7 rounded-md text-[var(--ds-muted)] hover:text-teal-700 hover:bg-[var(--ds-surface-solid)] cursor-pointer"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {onDeleteOccupancy && (
                                confirmDeleteOccId === occ.id ? (
                                  <button
                                    type="button"
                                    onClick={() => void handleConfirmDeleteOccupancy(occ.id)}
                                    className="px-2 py-1 text-[11px] font-semibold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                                  >
                                    Ta bort?
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteOccId(occ.id)}
                                    data-tooltip="Ta bort verksamhet"
                                    data-tooltip-align="right"
                                    aria-label={`Ta bort ${occ.name}`}
                                    className="ds-icon-btn w-7 h-7 rounded-md text-[var(--ds-muted)] hover:text-red-600 hover:bg-[var(--ds-surface-solid)] cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                )
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {!localCoordinator && <>                {/* Compact QR Felanmälan Shortcut */}
                <div
                  className="pt-3 border-t flex flex-wrap items-center justify-between gap-2"
                  style={{ borderColor: 'var(--ds-border-soft)' }}
                >
                  <p className="text-xs font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    QR-felanmälan
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    {onOpenCustomerPortal && (
                      <button
                        type="button"
                        onClick={() => onOpenCustomerPortal(selectedProperty.id)}
                        className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Kundportal</span>
                      </button>
                    )}
                  </div>
                </div>
</>}              </div>
            </div>

          </div>
        )}

        {/* TAB 1b: Gränsdragning för vald lokal */}
        {activeTab === 'boundaries' && (
          <BoundariesView
            boundaries={boundaries}
            properties={properties}
            propDocs={propDocs}
            property={selectedProperty}
            canEdit={canEdit}
            onSaveBoundary={async (data) => {
              if (onSaveBoundary) {
                await onSaveBoundary(data);
              } else {
                await api.upsertBoundary(data);
                await onRefreshData?.();
              }
            }}
            onOpenParser={canEdit ? () => setShowParserModal(true) : undefined}
          />
        )}

        {/* TAB 2: DOKUMENT & RITNINGAR (Samlad flik med smidig vyväxlare) */}
        {activeTab === 'dok' && (
          <div className="space-y-4">
            <div
              className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-2)]" role="tablist" aria-label="Dokument och ritningar">
                <button
                  type="button"
                  role="tab"
                  aria-selected={dokSubView === 'docs'}
                  onClick={() => setDokSubView('docs')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    dokSubView === 'docs'
                      ? 'bg-[var(--ds-surface-solid)] text-[var(--ds-ink-strong)] shadow-xs border border-[var(--ds-border)]'
                      : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)]'
                  }`}
                >
                  <span>Dokument &amp; Avtal</span>
                  <span className="text-[11px] font-mono opacity-80">({activeDocsCount})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={dokSubView === 'drawings'}
                  onClick={() => setDokSubView('drawings')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    dokSubView === 'drawings'
                      ? 'bg-[var(--ds-surface-solid)] text-[var(--ds-ink-strong)] shadow-xs border border-[var(--ds-border)]'
                      : 'text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)]'
                  }`}
                >
                  <span>Ritningar</span>
                  <span className="text-[11px] font-mono opacity-80">({activeDrawingsCount})</span>
                </button>
              </div>
              <span className="text-[11px] text-[var(--ds-muted)]">
                {dokSubView === 'docs'
                  ? 'Avtal, bilagor, besiktningar och kopplade filer'
                  : 'Planritningar, areaberäkning och gällande versioner'}
              </span>
            </div>

            {docToast && (
              <div
                className={`px-4 py-2.5 rounded-lg text-xs font-medium border flex items-center justify-between ${
                  docToast.err
                    ? 'bg-rose-50 border-rose-200 text-rose-800'
                    : 'bg-teal-50 border-teal-200 text-teal-900'
                }`}
              >
                <span>{docToast.msg}</span>
                <button
                  type="button"
                  onClick={() => setDocToast(null)}
                  className="p-0.5 hover:opacity-75 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {dokSubView === 'docs' ? (
              <div className="space-y-4">
            <EntityFilesPanel
              scope="property"
              parentId={selectedProperty.id}
              entityTitle={selectedProperty.name}
              propertyName={selectedProperty.name}
              properties={properties}
              activeUserName={activeUserName}
              canEdit={canEdit}
              title="Mappar & Arbetsfiler"
            />

            {canEdit && scanContractPropertyId === selectedProperty.id && (
              <ScanContractPanel key={selectedProperty.id} property={selectedProperty} occupancies={propOccupancies}
                docs={propAllDocs} boundaries={boundaries} userId={activeUserId} onCreate={onCreatePropDoc}
                onClose={() => setScanContractPropertyId(undefined)}
                onSaved={() => { setScanContractPropertyId(undefined); setDocKindFilter(''); notifyDoc('Godkänt avtal sparat under Dokument.'); }}
              />
            )}

            <div className="ds-card p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h3
                  className="text-sm font-semibold"
                  style={{ color: 'var(--ds-ink-strong)' }}
                  title="Bifoga hyresavtal, gränsdragningslistor och protokoll (sparas lokalt i webbläsaren)"
                >
                  Lokaldokument ({visibleDocs.length})
                </h3>

                {canEdit && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button type="button" className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                      onClick={() => setScanContractPropertyId(selectedProperty.id)}>
                      <FileText className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
                      <span>Skanna avtal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowParserModal(true)}
                      className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                      <span>Tolka PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openDocCreateModal('link')}
                      className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                      <span>Länk</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => openDocCreateModal('create')}
                      className="ds-btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Dokument</span>
                    </button>
                    <CameraCaptureButton
                      tooltipAlign="right"
                      onCapture={async (file) => {
                        await handleFilesAdded([file]);
                      }}
                    />
                  </div>
                )}
              </div>

              {/* Drag-and-drop upload zone */}
              {canEdit && (
                <div
                  onClick={() => fileInputRef.current?.click()}
                  onDragEnter={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(true);
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(true);
                  }}
                  onDragLeave={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(false);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(false);
                    if (e.dataTransfer?.files?.length) {
                      handleFilesAdded(e.dataTransfer.files);
                    }
                  }}
                  className={`ds-doc-drop border-2 border-dashed rounded-xl p-5 text-center cursor-pointer transition-colors ${
                    isDraggingFile
                      ? 'border-teal-600 bg-teal-50/70'
                      : 'border-[var(--ds-border)] bg-[var(--ds-surface-2)] hover:border-teal-500 hover:bg-teal-50/30'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept={docKindFilter === 'Ritning' ? DRAWING_FILE_ACCEPT : DOC_FILE_ACCEPT}
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) {
                        handleFilesAdded(e.target.files);
                        e.target.value = '';
                      }
                    }}
                  />
                  <FolderUp className="w-6 h-6 text-teal-700 mx-auto mb-1.5" />
                  <p className="text-xs font-semibold text-[var(--ds-ink)]">
                    {docKindFilter === 'Ritning' ? 'Släpp originalritningen här (PDF, bild, DWG, DXF eller IFC)' : 'Släpp PDF, Excel, Word eller bild här — eller klicka för att välja fil'}
                  </p>
                  <p className="text-[11px] text-[var(--ds-muted)] mt-0.5">
                    Dokumentet kopplas automatiskt till {selectedProperty.name} (max 50 MB per fil)
                  </p>
                </div>
              )}

              {/* Filters */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={docKindFilter}
                    onChange={(e) => setDocKindFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs border border-[var(--ds-border)] rounded-lg bg-[var(--ds-surface-solid)] text-[var(--ds-ink)] cursor-pointer"
                  >
                    <option value="">Alla kategorier ({activeDocsCount})</option>
                    {PROP_DOC_KINDS.filter((kind) => kind !== 'Ritning').map((k) => {
                      const cnt = propertyDocuments.filter((d) => !d.archived && d.kind === k).length;
                      return (
                        <option key={k} value={k}>
                          {k} ({cnt})
                        </option>
                      );
                    })}
                  </select>

                  <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ds-muted)] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showArchivedDocs}
                      onChange={(e) => setShowArchivedDocs(e.target.checked)}
                      className="rounded border-[var(--ds-border)]"
                    />
                    <span>Visa arkiverade</span>
                  </label>
                  {showArchivedDocs && onPurgeArchivedPropDocs && archivedToPurge.length > 0 && (
                    <button type="button" className="ds-btn-secondary text-xs" style={{ color: 'var(--ds-danger)' }}
                      onClick={() => setPurgeDocs({ propertyId: selectedProperty.id, propertyName: selectedProperty.name, docs: archivedToPurge })}>
                      Rensa arkiverade ({archivedToPurge.length})
                    </button>
                  )}
                </div>

                {!canEdit && (
                  <span className="text-xs text-[var(--ds-muted)]">Läsläge · Behörighet för ändring saknas</span>
                )}
              </div>

              {/* Document list / table */}
              {visibleDocs.length === 0 ? (
                <div className="py-10 text-center border border-[var(--ds-border)] rounded-xl bg-[var(--ds-surface-2)]">
                  <FileText className="w-7 h-7 text-[var(--ds-muted)] mx-auto mb-2" />
                  <p className="text-sm font-medium text-[var(--ds-ink)]">
                    Inga dokument i vald kategori
                  </p>
                  <p className="text-xs text-[var(--ds-muted)] mt-0.5">
                    Släpp en PDF ovan eller klicka på Dokument för att koppla handlingar till lokalen.
                  </p>
                </div>
              ) : (
                <div className="border border-[var(--ds-border)] rounded-xl overflow-hidden divide-y divide-[var(--ds-border-soft)]">
                  {visibleDocs.map((doc) => {
                    const lastHist = doc.history[0];
                    return (
                      <div
                        key={doc.id}
                        className={`p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[var(--ds-surface-2)] transition-colors ${
                          doc.archived ? 'opacity-65 bg-[var(--ds-surface-2)]' : ''
                        }`}
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                              {doc.title}
                            </span>
                            {doc.version && (
                              <span className="font-mono text-[11px] text-[var(--ds-muted)]">
                                v{doc.version}
                              </span>
                            )}
                            {doc.current && !doc.archived && (
                              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200">
                                Gällande
                              </span>
                            )}
                            {!doc.current && !doc.archived && (
                              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-[var(--ds-surface-3)] text-[var(--ds-muted)] border border-[var(--ds-border)]">
                                Äldre version
                              </span>
                            )}
                            {doc.archived && (
                              <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                                Arkiverad
                              </span>
                            )}
                          </div>

                          <p className="text-xs text-[var(--ds-muted)]">
                            {doc.kind} · Nivå: {doc.level}
                            {doc.occupancyId && ` · Verksamhet: ${propOccupancies.find((o) => o.id === doc.occupancyId)?.name || 'Ej tillgänglig'}`}
                            {doc.validTo ? ` · Gäller till ${formatDate(doc.validTo)}` : ''}
                            {` · Upplagd ${formatDate(doc.createdAt.slice(0, 10))} av ${doc.createdBy}`}
                          </p>

                          {doc.note && (
                            <p className="text-xs text-[var(--ds-muted)]">{doc.note}</p>
                          )}

                          <div className="flex flex-wrap items-center gap-3 pt-0.5">
                            {doc.fileId && (
                              <button
                                type="button"
                                onClick={() => handleOpenPreview(doc)}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>
                                  Öppna fil: {doc.fileName || 'Bilaga'}
                                  {doc.fileSize ? ` (${formatBytes(doc.fileSize)})` : ''}
                                </span>
                              </button>
                            )}
                            {doc.link && (
                              <a
                                href={doc.link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                <span>Öppna extern länk</span>
                              </a>
                            )}
                            {lastHist && (
                              <span className="text-[11px] text-[var(--ds-muted)]">
                                Senast: {lastHist.date} — {lastHist.text}
                              </span>
                            )}
                          </div>
                        </div>

                        {canEdit && (
                          <div className="ds-btn-group shrink-0">
                            {!doc.current && !doc.archived && (
                              <button
                                type="button"
                                onClick={() => onUpdatePropDoc(doc.id, { current: true })}
                                data-tooltip="Markera som gällande version"
                                aria-label="Markera som gällande version"
                                className="ds-icon-btn ds-btn-secondary cursor-pointer"
                              >
                                <Star className="w-3.5 h-3.5" style={{ color: 'var(--ds-warn)' }} />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openDocCreateModal('create', doc)}
                              data-tooltip="Ändra metadata"
                              aria-label="Ändra metadata"
                              className="ds-icon-btn ds-btn-secondary cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {doc.archived ? (
                              <button
                                type="button"
                                onClick={() => onUpdatePropDoc(doc.id, { archived: false })}
                                data-tooltip="Återställ dokument"
                                aria-label="Återställ dokument"
                                className="ds-icon-btn ds-btn-secondary cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setArchiveDocModal(doc)}
                                data-tooltip="Arkivera dokument"
                                aria-label="Arkivera dokument"
                                className="ds-icon-btn ds-btn-secondary cursor-pointer"
                              >
                                <Archive className="w-3.5 h-3.5" style={{ color: 'var(--ds-warn)' }} />
                              </button>
                            )}
                            {doc.archived && onPurgeArchivedPropDocs && (
                              <button type="button"
                                onClick={() => setPurgeDocs({ propertyId: selectedProperty.id, propertyName: selectedProperty.name, docs: [doc] })}
                                data-tooltip="Rensa arkiverat dokument" aria-label="Rensa arkiverat dokument"
                                className="ds-icon-btn ds-btn-secondary cursor-pointer" style={{ color: 'var(--ds-danger)' }}>
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
              </div>
            ) : (
          <div className="space-y-4">
            <PropertyLinkedFilesSection
              propertyId={selectedProperty.id}
              category="ritningar"
              properties={properties}
              canEdit={canEdit}
            />
            <DrawingsView
              key={selectedProperty.id}
              properties={[selectedProperty]}
              fixedPropertyId={selectedProperty.id}
              draftScope={activeUserId}
              propDocs={propertyDrawings}
              onCreateDrawing={canEdit ? onCreatePropDoc : undefined}
              renderManagement={canEdit ? (doc) => (
                <div className="ds-btn-group inline-flex ml-1">
                  {!doc.current && !doc.archived && (
                    <button type="button" className="ds-icon-btn ds-btn-secondary" title="Markera som gällande version"
                      aria-label="Markera som gällande version" onClick={() => void onUpdatePropDoc(doc.id, { current: true })}>
                      <Star className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button type="button" className="ds-icon-btn ds-btn-secondary" title="Ändra metadata" aria-label="Ändra metadata"
                    onClick={() => openDocCreateModal('create', doc)}><Pencil className="w-3.5 h-3.5" /></button>
                  {doc.archived ? (
                    <button type="button" className="ds-icon-btn ds-btn-secondary" title="Återställ ritning" aria-label="Återställ ritning"
                      onClick={() => void onUpdatePropDoc(doc.id, { archived: false })}><RotateCcw className="w-3.5 h-3.5" /></button>
                  ) : (
                    <button type="button" className="ds-icon-btn ds-btn-secondary" title="Arkivera ritning" aria-label="Arkivera ritning"
                      onClick={() => setArchiveDocModal(doc)}><Archive className="w-3.5 h-3.5" /></button>
                  )}
                  {doc.archived && onPurgeArchivedPropDocs && (
                    <button type="button" className="ds-icon-btn ds-btn-secondary" title="Rensa arkiverad ritning" aria-label="Rensa arkiverad ritning"
                      onClick={() => setPurgeDocs({ propertyId: selectedProperty.id, propertyName: selectedProperty.name, docs: [doc] })}>
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ) : undefined}
            />
          </div>
            )}
          </div>
        )}

        {/* TAB 3: Inventarier, Utrustning & Nycklar */}
        {activeTab === 'passage' && (
          <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="ds-card p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--ds-border-soft)] pb-2.5">
                <div className="flex items-center gap-2">
                  <Cpu className="w-4 h-4 text-teal-700" />
                  <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                    Inventarier &amp; system ({insA.length})
                  </h3>
                </div>
                {(canEditPassage || canEdit) && onCreateInstallation && (
                  <button
                    type="button"
                    onClick={() => openPropInstModal('create', 'Aktiv')}
                    className="ds-btn-primary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Lägg till / Planera</span>
                  </button>
                )}
              </div>
              {insA.length === 0 ? (
                <p className="text-xs text-[var(--ds-muted)] py-1">
                  Inga aktiva eller planerade system/inventarier registrerade på {selectedProperty.name} ännu.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {insA.map((ins) => {
                    const isRev = !!revealedInstIds[ins.id];
                    const hasNet = !!(ins.ip || ins.mac || ins.intercomNo);
                    return (
                      <div
                        key={ins.id}
                        className="p-3.5 border border-[var(--ds-border)] rounded-xl bg-[var(--ds-surface-2)] text-xs space-y-2"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-[var(--ds-ink-strong)] text-sm">{ins.system}</span>
                              <span
                                className={`text-[11px] font-medium px-2 py-0.5 rounded border ${getInstStatusBadge(
                                  ins.status
                                )}`}
                              >
                                {ins.status}
                              </span>
                            </div>
                            <p className="text-[var(--ds-muted)] mt-0.5">
                              {ins.kind} · {ins.supplier || 'Leverantör ej angiven'}
                            </p>
                          </div>

                          {(canEditPassage || canEdit) && onUpdateInstallation && (
                            <select
                              value={ins.status}
                              onChange={(e) =>
                                onUpdateInstallation(ins.id, {
                                  status: e.target.value as InstallationStatus,
                                })
                              }
                              className="px-2 py-1 text-[11px] font-medium border border-[var(--ds-border)] rounded-md bg-[var(--ds-surface-solid)] cursor-pointer"
                            >
                              {INST_STATUSES.map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        {(ins.plannedStart || ins.plannedEnd) && (
                          <p className="text-amber-800 font-medium">
                            Planerad period: {ins.plannedStart ? formatDate(ins.plannedStart) : '–'} →{' '}
                            {ins.plannedEnd ? formatDate(ins.plannedEnd) : '–'}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--ds-muted)]">
                          {ins.serviceEnd && (
                            <span className="text-emerald-700 font-medium">
                              Serviceavtal t.o.m. {formatDate(ins.serviceEnd)}
                            </span>
                          )}
                          {ins.warrantyEnd && (
                            <span>Garanti t.o.m. {formatDate(ins.warrantyEnd)}</span>
                          )}
                          {hasNet && (
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedInstIds((prev) => ({ ...prev, [ins.id]: !prev[ins.id] }))
                              }
                              className="inline-flex items-center gap-1 font-mono text-[var(--ds-ink)] hover:text-teal-700 cursor-pointer"
                            >
                              {isRev ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                              <span>
                                {isRev
                                  ? [
                                      ins.ip && `IP ${ins.ip}`,
                                      ins.mac && `MAC ${ins.mac}`,
                                      ins.intercomNo && `Port ${ins.intercomNo}`,
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')
                                  : 'IP/MAC ••••••'}
                              </span>
                            </button>
                          )}
                        </div>

                        {ins.note && <p className="text-[var(--ds-muted)]">{ins.note}</p>}

                        {(canEditPassage || canEdit) && (
                          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200/70">
                            {onReplaceInstallation && (
                              <button
                                type="button"
                                onClick={() => openPropInstModal('replace', 'Planerad', ins)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[var(--ds-surface-solid)] border border-[var(--ds-border)] hover:border-teal-400 text-[var(--ds-ink)] rounded cursor-pointer"
                              >
                                <ArrowLeftRight className="w-3 h-3 text-teal-700" />
                                <span>Byt</span>
                              </button>
                            )}
                            {onUpdateInstallation && (
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateInstallation(ins.id, { status: 'Avvecklad' })
                                }
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-[var(--ds-surface-solid)] border border-[var(--ds-border)] hover:bg-rose-50 hover:text-rose-700 text-[var(--ds-muted)] rounded cursor-pointer"
                              >
                                <span>Avveckla</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {insE.length > 0 && (
                <div className="pt-2 border-t border-[var(--ds-border-soft)]">
                  <button
                    type="button"
                    onClick={() => setShowEndedInst((v) => !v)}
                    className="text-xs font-medium text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                  >
                    {showEndedInst ? '▼' : '▶'} Utbytta och avvecklade system ({insE.length})
                  </button>
                  {showEndedInst && (
                    <div className="mt-2.5 space-y-2">
                      {insE.map((ins) => (
                        <div
                          key={ins.id}
                          className="p-3 border border-[var(--ds-border)] rounded-lg bg-[var(--ds-surface-2)] text-xs opacity-80 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[var(--ds-ink)]">{ins.system}</span>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-slate-200 text-[var(--ds-ink)]">
                              {ins.status}
                            </span>
                          </div>
                          <p className="text-[var(--ds-muted)]">
                            {ins.kind} · {ins.supplier || '–'}
                            {ins.endDate ? ` · Avslutad ${formatDate(ins.endDate)}` : ''}
                          </p>
                          {ins.note && <p className="text-[var(--ds-muted)]">{ins.note}</p>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="ds-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                  Nycklar &amp; Taggar med kvittens ({propKeys.length})
                </h3>
                {canEdit && <button
                  type="button"
                  onClick={() => setIdCardModalKey('new')}
                  className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs px-2.5 py-1 cursor-pointer"
                  title="Fotostudio och utskrift för personalens ID-kort (CR80)"
                >
                  <Printer className="w-3.5 h-3.5 text-teal-700" />
                  <span>Personal-ID</span>
                </button>}
              </div>

              {canEdit && (
                <form onSubmit={handleAddKeySubmit} className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={newKeyNo}
                    onChange={(e) => setNewKeyNo(e.target.value)}
                    placeholder="Tagg-/nyckelnr"
                    className="px-2.5 py-1.5 text-xs border border-[var(--ds-border)] rounded-lg"
                  />
                  <select
                    value={newKeyKind}
                    onChange={(e) => setNewKeyKind(e.target.value as KeyKind)}
                    className="px-2.5 py-1.5 text-xs border border-[var(--ds-border)] rounded-lg bg-[var(--ds-surface-solid)]"
                  >
                    <option value="Tagg">Tagg</option>
                    <option value="Passerkort">Passerkort</option>
                    <option value="Nyckel">Nyckel</option>
                    <option value="Kod">Kod</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={newKeyHolder}
                    onChange={(e) => setNewKeyHolder(e.target.value)}
                    placeholder="Innehavare (namn)"
                    className="px-2.5 py-1.5 text-xs border border-[var(--ds-border)] rounded-lg"
                  />
                  <button
                    type="submit"
                    className="ds-btn-primary px-3 py-1.5 text-xs font-medium cursor-pointer"
                  >
                    Lämna ut
                  </button>
                </form>
              )}

              <div className="divide-y divide-[var(--ds-border-soft)] border border-[var(--ds-border)] rounded-lg">
                {propKeys.length === 0 ? (
                  <p className="p-4 text-xs text-[var(--ds-muted)] text-center">
                    Inga utlämnade taggar eller nycklar registrerade.
                  </p>
                ) : (
                  propKeys.map((k) => (
                    <div
                      key={k.id}
                      className="px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[var(--ds-ink-strong)]">
                          <span className="font-mono text-[var(--ds-muted)] mr-1.5">{k.keyNumber}</span>
                          {k.holderName}
                        </p>
                        <p className="text-[var(--ds-muted)]">
                          {k.kind} · {k.accessGroup || 'Standard'} · {formatDate(k.issuedDate)}
                          {k.receipt?.signedAt ? (
                            <span className="ml-1.5 font-medium" style={{ color: 'var(--ds-ok)' }}>
                              · Kvitterad <span className="tabular-nums">{k.receipt.signedAt}</span> ({k.receipt.signedName})
                            </span>
                          ) : null}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {(k.receipt?.token || canEdit) && (
                          <button
                            type="button"
                            onClick={async () => {
                              let token = k.receipt?.token;
                              if (!token && canEdit && onIssueKeyReceipt) {
                                const updated = await onIssueKeyReceipt(k.id);
                                token = updated.receipt?.token;
                              }
                              if (token) {
                                const url = `${window.location.origin}/?receipt=${encodeURIComponent(token)}`;
                                try {
                                  await navigator.clipboard.writeText(url);
                                  setCopiedReceiptKeyId(k.id);
                                  setTimeout(() => setCopiedReceiptKeyId(null), 2000);
                                } catch {
                                  // ignore clipboard
                                }
                                setReceiptPreviewToken(token);
                              }
                            }}
                            title={
                              k.receipt?.signedAt
                                ? 'Visa signerad digital nyckelkvittens'
                                : 'Skapa/öppna digital nyckelkvittens och kopiera signeringslänk'
                            }
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border rounded cursor-pointer"
                            style={{
                              borderColor: k.receipt?.signedAt ? 'var(--ds-ok)' : 'var(--ds-border)',
                              backgroundColor: 'var(--ds-surface)',
                              color: k.receipt?.signedAt ? 'var(--ds-ok)' : 'var(--ds-ink)',
                            }}
                          >
                            {k.receipt?.signedAt ? (
                              <Check className="w-3 h-3" style={{ color: 'var(--ds-ok)' }} />
                            ) : (
                              <Link2 className="w-3 h-3" style={{ color: 'var(--ds-accent)' }} />
                            )}
                            <span>
                              {copiedReceiptKeyId === k.id
                                ? 'Länk kopierad'
                                : k.receipt?.signedAt
                                ? 'Visa kvittens'
                                : 'Kvittens'}
                            </span>
                          </button>
                        )}
                        {canEdit && <button
                          type="button"
                          onClick={() => setIdCardModalKey(k)}
                          title="Skapa personal-ID med förifyllt namn"
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border rounded cursor-pointer"
                          style={{
                            borderColor: 'var(--ds-border)',
                            backgroundColor: 'var(--ds-surface)',
                            color: 'var(--ds-ink)',
                          }}
                        >
                          <Printer className="w-3 h-3 text-teal-700" />
                          <span>ID-kort</span>
                        </button>}
                        <select
                          disabled={!canEdit}
                          value={k.status}
                          onChange={(e) =>
                            onUpdateKey(k.id, { status: e.target.value as KeyStatus })
                          }
                          className="px-2 py-1 text-xs border border-[var(--ds-border)] rounded bg-[var(--ds-surface-solid)] cursor-pointer disabled:opacity-60"
                        >
                          <option value="Utlämnad">Utlämnad</option>
                          <option value="Återlämnad">Återlämnad</option>
                          <option value="Spärrad">Spärrad</option>
                          <option value="Förlorad">Förlorad</option>
                        </select>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Utrustning på lokalen */}
          <div className="ds-card p-5 space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--ds-border-soft)] pb-2">
              <div className="flex items-center gap-2">
                <Cpu className="w-4 h-4 text-teal-700" />
                <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                  Utrustning på lokalen ({propEquipment.length})
                </h3>
              </div>
              {(canEditPassage || canEdit) && onCreateEquipment && (
                <button
                  type="button"
                  onClick={() => setShowAddEq((v) => !v)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium bg-[var(--ds-surface-solid)] border border-[var(--ds-border)] hover:bg-[var(--ds-surface-2)] text-[var(--ds-ink)] rounded-lg cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-teal-700" />
                  <span>Lägg till utrustning</span>
                </button>
              )}
            </div>

            {showAddEq && (canEditPassage || canEdit) && onCreateEquipment && typeof document !== 'undefined' && createPortal(
              <div
                className="ds-modal-backdrop"
                onClick={() => setShowAddEq(false)}
              >
                <form
                  onClick={(e) => e.stopPropagation()}
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!eqName.trim()) return;
                    await onCreateEquipment({
                      propertyId: selectedProperty.id,
                      type: eqType,
                      name: eqName.trim(),
                      location: eqLocation.trim() || undefined,
                      brand: eqBrand.trim() || undefined,
                      serial: eqSerial.trim() || undefined,
                      aNumber: eqANumber.trim() || undefined,
                      status: 'I drift',
                    });
                    setEqName('');
                    setEqLocation('');
                    setEqBrand('');
                    setEqSerial('');
                    setEqANumber('');
                    setShowAddEq(false);
                  }}
                  className="ds-modal-panel max-w-lg overflow-y-auto p-5 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between pb-2 border-b border-[var(--ds-border-soft)]">
                    <h4 className="text-sm font-bold text-[var(--ds-ink-strong)]">Ny utrustning</h4>
                    <button
                      type="button"
                      onClick={() => setShowAddEq(false)}
                      aria-label="Stäng formulär"
                      className="p-1.5 text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] hover:bg-[var(--ds-surface-3)] rounded-lg cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <select
                      value={eqType}
                      onChange={(e) => setEqType(e.target.value as EquipmentType)}
                      className="ds-input text-xs"
                    >
                      {EQUIPMENT_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={eqName}
                      onChange={(e) => setEqName(e.target.value)}
                      placeholder="Benämning (t.ex. Huvudentré D101)"
                      className="ds-input text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={eqLocation}
                      onChange={(e) => setEqLocation(e.target.value)}
                      placeholder="Plats / dörrnr"
                      className="ds-input text-xs"
                    />
                    <input
                      type="text"
                      value={eqBrand}
                      onChange={(e) => setEqBrand(e.target.value)}
                      placeholder="Fabrikat / modell"
                      className="ds-input text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={eqSerial}
                      onChange={(e) => setEqSerial(e.target.value)}
                      placeholder="Serienummer"
                      className="ds-input text-xs font-mono"
                    />
                    <input
                      type="text"
                      value={eqANumber}
                      onChange={(e) => setEqANumber(e.target.value)}
                      placeholder="A-nummer (inventarienr)"
                      className="ds-input text-xs font-mono"
                    />
                  </div>
                  <div className="flex justify-end pt-2 border-t border-[var(--ds-border-soft)]">
                    <button
                      type="submit"
                      className="ds-btn-primary cursor-pointer"
                    >
                      Spara
                    </button>
                  </div>
                </form>
              </div>,
              document.body
            )}

            {propEquipment.length === 0 ? (
              <p className="text-xs text-[var(--ds-muted)] py-1">
                Ingen enskild utrustning (dörrautomatik, kortläsare, central) registrerad på {selectedProperty.name} ännu.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {propEquipment.map((eq) => (
                  <div
                    key={eq.id}
                    className="p-3 border border-[var(--ds-border)] rounded-lg text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--ds-ink-strong)]">
                        {eq.type} · {eq.name}
                      </p>
                      <p className="text-[var(--ds-muted)] mt-0.5">
                        {[
                          eq.location,
                          eq.brand,
                          eq.serial && `S/N ${eq.serial}`,
                          eq.aNumber && `A-nr ${eq.aNumber}`,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Inga detaljer angivna'}
                      </p>
                    </div>
                    {(canEditPassage || canEdit) && onUpdateEquipment && (
                      <select
                        value={eq.status}
                        onChange={(e) =>
                          onUpdateEquipment(eq.id, {
                            status: e.target.value as EquipmentStatus,
                          })
                        }
                        className="px-2 py-1 text-[11px] border border-[var(--ds-border)] rounded bg-[var(--ds-surface-solid)] cursor-pointer shrink-0"
                      >
                        <option value="I drift">I drift</option>
                        <option value="Ur drift">Ur drift</option>
                        <option value="Utbytt">Utbytt</option>
                      </select>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
          </div>
        )}

        {/* TAB 5: Investeringar & Ekonomi för denna lokal */}
        {activeTab === 'economy' && canViewEconomy && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 flex-1">
                <div className="ds-card p-4">
                  <p className="text-xs font-medium text-[var(--ds-muted)]">Intecknade investeringar ({economyYear})</p>
                  <p className="text-lg font-bold text-[var(--ds-ink-strong)] tabular-nums mt-0.5">
                    {formatSEK(propInvestPurchaseTotal)}
                  </p>
                  <p className="text-[11px] text-[var(--ds-muted)] mt-0.5 tabular-nums">
                    Upparbetat projekt: {formatSEK(propProjectSpentTotal)} · Portfölj: {formatSEK(propProjectBudgetTotal)}
                  </p>
                </div>
                <div className="ds-card p-4">
                  <p className="text-xs font-medium text-[var(--ds-muted)]">Driftbeställningar ({economyYear})</p>
                  <p className="text-lg font-bold text-[var(--ds-ink-strong)] tabular-nums mt-0.5">
                    {formatSEK(propDriftTotal)}
                  </p>
                  <p className="text-[11px] text-[var(--ds-muted)] mt-0.5 tabular-nums">
                    {propDriftPurchases.length} beställningsrader
                  </p>
                </div>
                <div className="ds-card p-4">
                  <p className="text-xs font-medium text-[var(--ds-muted)]">Ärendekostnader</p>
                  <p className="text-lg font-bold text-[var(--ds-ink-strong)] tabular-nums mt-0.5">
                    {formatSEK(propWoCostTotal)}
                  </p>
                  <p className="text-[11px] text-[var(--ds-muted)] mt-0.5 tabular-nums">
                    {propWorkorders.filter((w) => w.costSek > 0).length} av {propWorkorders.length} ärenden med kostnad
                  </p>
                </div>
              </div>
            </div>

            <div className="ds-card overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[var(--ds-border)] flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                  Beställningar &amp; investeringsposter – {selectedProperty.name} ({propPurchases.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    onOpenEconomyForProperty?.(selectedProperty.id);
                    setSelectedPropertyId(null);
                  }}
                  className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  Öppna i Ekonomi &amp; Beställningslista →
                </button>
              </div>
              {propPurchases.length === 0 ? (
                <p className="p-6 text-xs text-[var(--ds-muted)] text-center">
                  Inga beställningar eller investeringsrader kopplade till {selectedProperty.name} ännu.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-[var(--ds-border)] text-[var(--ds-muted)] bg-[var(--ds-surface-2)]">
                        <th className="py-2.5 px-4">Datum</th>
                        <th className="py-2.5 px-4">Beskrivning</th>
                        <th className="py-2.5 px-4">Leverantör</th>
                        <th className="py-2.5 px-4">Typ</th>
                        <th className="py-2.5 px-4 text-right">Belopp</th>
                        <th className="py-2.5 px-4">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--ds-border-soft)]">
                      {propPurchases.map((p) => (
                        <tr key={p.id} className="hover:bg-[var(--ds-surface-2)]">
                          <td className="py-2.5 px-4 font-mono text-[var(--ds-muted)] whitespace-nowrap">
                            {p.date}
                          </td>
                          <td className="py-2.5 px-4 font-medium text-[var(--ds-ink-strong)]">{p.what}</td>
                          <td className="py-2.5 px-4 text-[var(--ds-muted)]">{p.supplier || '–'}</td>
                          <td className="py-2.5 px-4">
                            <span
                              className={`font-medium ${
                                p.category === 'invest' ? 'text-indigo-700' : 'text-sky-700'
                              }`}
                            >
                              {p.category === 'invest' ? 'Investering' : 'Drift'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-[var(--ds-ink-strong)]">
                            {formatSEK(p.amountSek)}
                          </td>
                          <td className="py-2.5 px-4 text-[var(--ds-muted)]">{p.projectStatus || p.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 6: Projekt & Ärenden */}
        {activeTab === 'activity' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="ds-card p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                Projekt ({propProjects.length})
              </h3>
              {propProjects.length === 0 ? (
                <p className="text-xs text-[var(--ds-muted)]">Inga projekt i denna lokal.</p>
              ) : (
                <div className="space-y-2">
                  {propProjects.map((proj) => {
                    const pSt = getStatusBadgeClasses(proj.status);
                    return (
                      <button
                        key={proj.id}
                        onClick={() => onSelectProject(proj.id)}
                        className="w-full p-3 rounded-lg border border-[var(--ds-border)] hover:border-teal-400 text-left flex items-center justify-between gap-2 text-xs cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-mono text-[var(--ds-muted)]">{proj.projectNumber}</p>
                          <p className="font-semibold text-[var(--ds-ink-strong)] truncate">{proj.name}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className={`px-2 py-0.5 rounded border font-medium ${pSt.bg} ${pSt.text} ${pSt.border}`}>
                            {proj.status}
                          </span>
                          <ChevronRight className="w-4 h-4 text-[var(--ds-muted)]" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="ds-card p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                Ärenden ({propWorkorders.length})
              </h3>
              {propWorkorders.length === 0 ? (
                <p className="text-xs text-[var(--ds-muted)]">Inga ärenden i denna lokal.</p>
              ) : (
                <div className="space-y-2">
                  {propWorkorders.map((wo) => (
                    <button
                      key={wo.id}
                      onClick={() => onSelectWorkOrder(wo.id)}
                      className="w-full p-3 rounded-lg border border-[var(--ds-border)] hover:border-teal-400 text-left flex items-center justify-between text-xs cursor-pointer"
                    >
                      <div className="min-w-0 pr-2">
                        <p className="font-mono text-[var(--ds-muted)]">{wo.caseNo}</p>
                        <p className="font-semibold text-[var(--ds-ink-strong)] truncate">{wo.title}</p>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded border shrink-0 ${getWorkOrderStatusStyle(
                          wo.status
                        )}`}
                      >
                        {wo.status}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 6: Historik (Ändringslogg för dokument, nycklar och inventarier) */}
        {activeTab === 'history' && (
          <div className="ds-card overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--ds-border)]">
              <h3 className="text-sm font-semibold text-[var(--ds-ink-strong)]">
                Ändringshistorik – {selectedProperty.name} ({propLogs.length})
              </h3>
              <p className="text-xs text-[var(--ds-muted)] mt-0.5">
                Spårbar logg över uppladdade dokument, uppdaterade nycklar, inventarier och kvittenser.
              </p>
            </div>
            {propLogs.length === 0 ? (
              <p className="p-6 text-xs text-[var(--ds-muted)] text-center">
                Ingen ändringshistorik registrerad ännu för denna lokal.
              </p>
            ) : (
              <div className="divide-y divide-[var(--ds-border-soft)]">
                {propLogs.map((log) => (
                  <div
                    key={log.id}
                    className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[var(--ds-ink-strong)]">{log.text}</p>
                      <p className="text-[var(--ds-muted)] mt-0.5">Av {log.by}</p>
                    </div>
                    <span className="font-mono text-[11px] text-[var(--ds-muted)] shrink-0 tabular-nums">
                      {log.date} {log.time}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        </div>

         {canEdit && idCardModalKey !== null && <Suspense fallback={<p role="status" className="text-xs">Öppnar personal-ID…</p>}>
          <IdCardPrintModal isOpen onClose={() => setIdCardModalKey(null)}
            keyRecord={idCardModalKey === 'new' ? null : idCardModalKey}
            property={selectedProperty} />
        </Suspense>}

        {receiptPreviewToken && typeof document !== 'undefined' && createPortal(
          <div
            className="fixed inset-0 z-[70] bg-slate-900/60 backdrop-blur-xs overflow-y-auto"
            onClick={() => setReceiptPreviewToken(null)}
          >
            <div onClick={(e) => e.stopPropagation()}>
              <KeyReceiptPortal
                token={receiptPreviewToken}
                onExit={() => setReceiptPreviewToken(null)}
                onSigned={async () => {
                  await onRefreshData?.();
                }}
              />
            </div>
          </div>
          , document.body
        )}

        {/* MODAL: Add / Edit Property Document */}
        {docModalMode !== 'none' && typeof document !== 'undefined' && createPortal(
          <div
            onClick={() => setDocModalMode('none')}
            className="ds-modal-backdrop"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="ds-modal-panel max-w-lg p-5 sm:p-6 space-y-4 overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[var(--ds-border-soft)] pb-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-bold text-[var(--ds-ink-strong)]">
                    {docModalMode === 'edit'
                      ? `Ändra ${editingDoc?.title}`
                      : docModalMode === 'link'
                      ? `Ny länk – ${selectedProperty.name}`
                      : `Nytt dokument – ${selectedProperty.name}`}
                  </h3>
                  <p className="text-xs text-[var(--ds-muted)] truncate">
                    {selectedProperty.address}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDocModalMode('none')}
                  aria-label="Stäng och backa"
                  className="shrink-0 p-1.5 rounded-lg bg-[var(--ds-surface-3)] hover:bg-[var(--ds-surface-3)] text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <form onSubmit={handleDocModalSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Titel *</label>
                  <input
                    type="text"
                    required
                    value={dTitle}
                    onChange={(e) => setDTitle(e.target.value)}
                    placeholder="T.ex. Hyresavtal 2026, Gränsdragningslista, Planritning plan 1"
                    className="ds-input text-xs"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Kategori</label>
                    <select
                      value={dKind}
                      onChange={(e) => setDKind(e.target.value as PropertyDocKind)}
                      className="ds-input text-xs"
                    >
                      {PROP_DOC_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>

                  {docModalMode !== 'link' && (
                    <div>
                      <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Version</label>
                      <input
                        type="text"
                        value={dVersion}
                        onChange={(e) => setDVersion(e.target.value)}
                        placeholder="1.0"
                        className="ds-input text-xs font-mono"
                      />
                    </div>
                  )}
                </div>

                {docModalMode !== 'link' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Nivå</label>
                      <select
                        value={dLevel}
                        onChange={(e) => setDLevel(e.target.value as PropertyDocLevel)}
                        className="ds-input text-xs"
                      >
                        {PROP_DOC_LEVELS.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Gäller från</label>
                      <input
                        type="date"
                        value={dValidFrom}
                        onChange={(e) => setDValidFrom(e.target.value)}
                        className="ds-input text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Gäller till</label>
                      <input
                        type="date"
                        value={dValidTo}
                        onChange={(e) => setDValidTo(e.target.value)}
                        className="ds-input text-xs"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">
                    Länk (SharePoint eller webbadress){docModalMode === 'link' ? ' *' : ''}
                  </label>
                  <input
                    type="url"
                    required={docModalMode === 'link'}
                    value={dLink}
                    onChange={(e) => setDLink(e.target.value)}
                    placeholder="https://..."
                    className="ds-input text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Anteckning</label>
                  <textarea
                    rows={2}
                    value={dNote}
                    onChange={(e) => setDNote(e.target.value)}
                    className="ds-input text-xs"
                  />
                </div>

                {docModalMode === 'create' && (
                  <label className="flex items-center gap-2 text-xs text-[var(--ds-ink)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dCurrent}
                      onChange={(e) => setDCurrent(e.target.checked)}
                      className="rounded border-[var(--ds-border)]"
                    />
                    <span>Gällande version (ersätter tidigare version med samma titel)</span>
                  </label>
                )}

                <div className="flex justify-end pt-2 border-t border-[var(--ds-border-soft)]">
                  <button
                    type="submit"
                    className="ds-btn-primary cursor-pointer"
                  >
                    {docModalMode === 'edit' ? 'Spara' : 'Lägg till'}
                  </button>
                </div>
              </form>
            </div>
          </div>
          , document.body
        )}

        {/* MODAL: In-App PDF / Excel / Word / Image Preview */}
        <UniversalDocumentPreviewModal
          document={
            previewDoc
              ? {
                  title: previewDoc.doc.title,
                  fileName: previewDoc.doc.fileName || previewDoc.doc.title,
                  mimeType: previewDoc.doc.fileType,
                  subtitle: previewDoc.doc.kind,
                  blob: previewDoc.blob,
                }
              : null
          }
          onClose={closePreview}
        />
        {/* MODAL: QR-kod & Felanmälningsportal för vald lokal */}
        {qrModalProp && (() => {
          const portalUrl = buildPortalUrl(qrModalProp.id);
          const modalOccs = occupancies.filter((o) => o.propertyId === qrModalProp.id);
          const modalVerksamhet = modalOccs.filter((o) => !o.archived).map((o) => o.name).filter(Boolean).join(', ');
          return typeof document !== 'undefined' ? createPortal(
            <div
              onClick={() => setQrModalProp(null)}
              className="ds-modal-backdrop"
            >
              <div
                onClick={(e) => e.stopPropagation()}
                className="ds-modal-panel max-w-md"
              >
                <div className="px-5 py-3.5 border-b border-[var(--ds-border)] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[var(--ds-ink-strong)] truncate">
                      QR-kod till kundportal
                    </h3>
                    <p className="text-[11px] text-[var(--ds-muted)] truncate">
                      Skanna med mobilkamera för direkt felanmälan
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setQrModalProp(null)}
                    aria-label="Stäng QR-dialog"
                    className="p-1.5 rounded-lg text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] hover:bg-[var(--ds-surface-3)] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Printable poster area */}
                <div id="qr-poster-print" className="p-6 text-center space-y-4 bg-white">
                  <div className="space-y-0.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-teal-700">
                      Felanmälan · Kundportal
                    </p>
                    <h4 className="text-xl font-bold text-slate-900">{qrModalProp.name}</h4>
                    <p className="text-xs font-semibold text-teal-800">{modalVerksamhet}</p>
                    <p className="text-xs text-slate-500">{qrModalProp.address}</p>
                  </div>

                  <div className="inline-flex items-center justify-center p-4 bg-white border-2 border-slate-200 rounded-2xl shadow-xs">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`QR-kod för felanmälan på ${qrModalProp.name}`}
                        className="w-52 h-52 object-contain"
                      />
                    ) : (
                      <div className="w-52 h-52 flex items-center justify-center text-xs text-slate-400">
                        Genererar QR-kod...
                      </div>
                    )}
                  </div>

                  <p className="text-xs text-slate-600 max-w-xs mx-auto">
                    Skanna QR-koden med telefonen för att skicka in ett ärende direkt till
                    lokalsamordningen med lokalen förvald.
                  </p>
                  <p className="text-[10px] font-mono text-slate-400 break-all px-2">
                    {portalUrl}
                  </p>
                </div>

                <div className="px-5 py-3.5 bg-[var(--ds-surface-2)] border-t border-[var(--ds-border)] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(portalUrl);
                          setQrCopied(true);
                          setTimeout(() => setQrCopied(false), 2000);
                        } catch {
                          // ignore clipboard fallback
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[var(--ds-surface-solid)] border border-[var(--ds-border)] hover:bg-[var(--ds-surface-3)] text-[var(--ds-ink)] rounded-lg cursor-pointer"
                    >
                      {qrCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{qrCopied ? 'Kopierad' : 'Kopiera länk'}</span>
                    </button>

                    {qrDataUrl && (
                      <a
                        href={qrDataUrl}
                        download={`qr-felanmalan-${qrModalProp.objectNo || qrModalProp.id}.png`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[var(--ds-surface-solid)] border border-[var(--ds-border)] hover:bg-[var(--ds-surface-3)] text-[var(--ds-ink)] rounded-lg cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>PNG</span>
                      </a>
                    )}

                    <button
                      type="button"
                      onClick={handlePrintQrPoster}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-[var(--ds-surface-solid)] border border-[var(--ds-border)] hover:bg-[var(--ds-surface-3)] text-[var(--ds-ink)] rounded-lg cursor-pointer"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Skriv ut</span>
                    </button>
                  </div>

                  {onOpenCustomerPortal && (
                    <button
                      type="button"
                      onClick={() => {
                        const id = qrModalProp.id;
                        setQrModalProp(null);
                        onOpenCustomerPortal(id);
                      }}
                      className="ds-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Öppna kundportal</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
            , document.body
          ) : null;
        })()}

        {/* MODAL: Planera / Lägg till / Byt system på lokalen */}
        {instModalMode !== 'none' && typeof document !== 'undefined' && createPortal(
          <div
            onClick={() => setInstModalMode('none')}
            className="ds-modal-backdrop"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="ds-modal-panel max-w-lg p-5 sm:p-6 space-y-4 overflow-y-auto"
            >
              <div className="flex items-start justify-between gap-3 border-b border-[var(--ds-border-soft)] pb-3">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[var(--ds-ink-strong)]">
                    {instModalMode === 'replace'
                      ? `Byt system (${replacingInst?.system}) – ${selectedProperty.name}`
                      : `Planera / lägg till inventarie – ${selectedProperty.name}`}
                  </h3>
                  <p className="text-xs text-[var(--ds-muted)] truncate">{selectedProperty.address}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setInstModalMode('none')}
                  aria-label="Stäng"
                  className="shrink-0 p-1.5 rounded-lg bg-[var(--ds-surface-3)] hover:bg-[var(--ds-surface-3)] text-[var(--ds-muted)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handlePropInstSubmit} className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Inventarie / System *</label>
                    <input
                      type="text"
                      required
                      list="prop-access-systems-list"
                      value={instSystem}
                      onChange={(e) => setInstSystem(e.target.value)}
                      placeholder="T.ex. Dell Arbetsstation, Cisco Switch, Passagesystem..."
                      className="ds-input text-xs"
                    />
                    <datalist id="prop-access-systems-list">
                      {ACCESS_SYSTEMS.map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Typ</label>
                    <select
                      value={instKind}
                      onChange={(e) => setInstKind(e.target.value as InstallationKind)}
                      className="ds-input text-xs"
                    >
                      {INST_KINDS.map((k) => (
                        <option key={k} value={k}>
                          {k}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Status</label>
                    <select
                      value={instStatus}
                      onChange={(e) => setInstStatus(e.target.value as InstallationStatus)}
                      className="ds-input text-xs"
                    >
                      {INST_STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Leverantör</label>
                    <select
                      value={instSupplier}
                      onChange={(e) => setInstSupplier(e.target.value)}
                      className="ds-input text-xs"
                    >
                      <option value="">Välj leverantör...</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.company}>
                          {s.company}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Planerad start</label>
                    <input
                      type="date"
                      value={instPlannedStart}
                      onChange={(e) => setInstPlannedStart(e.target.value)}
                      className="ds-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Planerat slut</label>
                    <input
                      type="date"
                      value={instPlannedEnd}
                      onChange={(e) => setInstPlannedEnd(e.target.value)}
                      className="ds-input text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Serviceavtal t.o.m.</label>
                    <input
                      type="date"
                      value={instServiceEnd}
                      onChange={(e) => setInstServiceEnd(e.target.value)}
                      className="ds-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Garanti t.o.m.</label>
                    <input
                      type="date"
                      value={instWarrantyEnd}
                      onChange={(e) => setInstWarrantyEnd(e.target.value)}
                      className="ds-input text-xs"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">IP-adress</label>
                    <input
                      type="text"
                      value={instIp}
                      onChange={(e) => setInstIp(e.target.value)}
                      placeholder="10.x.x.x"
                      className="ds-input text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">MAC-adress</label>
                    <input
                      type="text"
                      value={instMac}
                      onChange={(e) => setInstMac(e.target.value)}
                      placeholder="00:1A:..."
                      className="ds-input text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[var(--ds-ink)] mb-1">Porttelefonnr</label>
                    <input
                      type="text"
                      value={instIntercomNo}
                      onChange={(e) => setInstIntercomNo(e.target.value)}
                      placeholder="101"
                      className="ds-input text-xs font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-medium text-[var(--ds-ink)] mb-1">Notering</label>
                  <textarea
                    rows={2}
                    value={instNote}
                    onChange={(e) => setInstNote(e.target.value)}
                    className="ds-input text-xs"
                  />
                </div>

                <div className="flex justify-end pt-2 border-t border-[var(--ds-border-soft)]">
                  <button
                    type="submit"
                    className="ds-btn-primary cursor-pointer"
                  >
                    {instModalMode === 'replace' ? 'Byt' : 'Spara'}
                  </button>
                </div>
              </form>
            </div>
          </div>
          , document.body
        )}
            </DetailDialogPanel>
          </div>,
          document.body
        )
      : null;
      })()
    : null;

  // --- MAIN LOKALER HUB (LOKALER | VERKSAMHETER | KARTA) ---
  return (
    <div className="space-y-4">
      {/* Bold Header + Section Switcher + Primary Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 min-w-0 max-w-full">
          <h1 className="text-2xl font-bold tracking-tight">Lokaler</h1>
          <div className="ds-segmented ds-segmented-wrap" role="tablist" aria-label="Flikar i lokaler">
            <button
              type="button"
              role="tab"
              aria-selected={
                activeSubView === 'compare' ||
                (activeSubView !== 'map' && listTab === 'properties')
              }
              data-active={
                activeSubView === 'compare' ||
                (activeSubView !== 'map' && listTab === 'properties')
                  ? 'true'
                  : 'false'
              }
              onClick={() => {
                setSubView('list');
                setListTab('properties');
              }}
              className="ds-segmented-btn cursor-pointer"
            >
              <List className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
              <span>Lokaler ({properties.filter(p => !p.archived).length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeSubView !== 'map' && activeSubView !== 'compare' && listTab === 'occupancies'}
              data-active={
                activeSubView !== 'map' && activeSubView !== 'compare' && listTab === 'occupancies'
                  ? 'true'
                  : 'false'
              }
              onClick={() => {
                setSubView('list');
                setListTab('occupancies');
              }}
              className="ds-segmented-btn cursor-pointer"
            >
              <Briefcase className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
              <span>Verksamheter ({occupancies.filter(o => !o.archived && !propById.get(o.propertyId)?.archived).length})</span>
            </button>
            {canViewMap && (
              <button
                type="button"
                role="tab"
                aria-selected={activeSubView === 'map'}
                data-active={activeSubView === 'map' ? 'true' : 'false'}
                onClick={() => setSubView('map')}
                className="ds-segmented-btn cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                <span>Karta</span>
              </button>
            )}
          </div>
          {!localCoordinator && (
            <MoreMenu
              activeLabel={
                listTab === 'agreements' ? 'Avtal'
                : listTab === 'owners' ? 'Fastighetsägare'
                : listTab === 'boundaries' ? 'Gränsdragning'
                : listTab === 'drawings' ? 'Ritningar'
                : undefined
              }
            >
              <button type="button" role="menuitem" className={moreMenuItemClass}
                onClick={() => { setSubView('list'); setListTab('agreements'); }}>
                <FileText className="w-4 h-4" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
                <span>Avtal</span>
              </button>
              <button type="button" role="menuitem" className={moreMenuItemClass}
                onClick={() => { setSubView('list'); setListTab('owners'); }}>
                <Building2 className="w-4 h-4" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
                <span>Fastighetsägare ({propertyOwners.length})</span>
              </button>
              <button type="button" role="menuitem" className={moreMenuItemClass}
                onClick={() => { setSubView('list'); setListTab('boundaries'); }}>
                <Scale className="w-4 h-4" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
                <span>Gränsdragning ({boundaries.length})</span>
              </button>
              {moduleConfig?.modules?.drawings !== false && (
                <button type="button" role="menuitem" className={moreMenuItemClass}
                  onClick={() => { setSubView('list'); setListTab('drawings'); }}>
                  <FileText className="w-4 h-4" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
                  <span>Ritningar ({propDocs.filter((d) => !d.archived && d.kind === 'Ritning').length})</span>
                </button>
              )}
            </MoreMenu>
          )}
          </div>

          {activeSubView !== 'map' &&
            activeSubView !== 'compare' &&
            listTab !== 'owners' &&
            listTab !== 'boundaries' &&
            listTab !== 'drawings' &&
            listTab !== 'agreements' && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={archiveFilter}
                onChange={(e) => setArchiveFilter(e.target.value as 'active' | 'archived' | 'all')}
                className="ds-input text-xs cursor-pointer"
                aria-label="Visa aktiva eller arkiverade"
              >
                <option value="active">Aktiva</option>
                <option value="archived">Arkiverade</option>
                <option value="all">Alla (inkl. arkiverade)</option>
              </select>
              {canEdit && (listTab === 'occupancies' && onCreateOccupancy ? (
                <button
                  type="button"
                  onClick={() => openCreateOccupancyModal()}
                  className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Ny verksamhet</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreating(!isCreating)}
                  className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Ny lokal</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {activeSubView === 'map' && canViewMap ? (
          <PropertyMapView
            properties={properties}
            workorders={workorders}
            projects={projects}
            onOpenProperty={(id) => {
              setSelectedPropertyId(id);
              setSubView('list');
            }}
            onNewWorkOrderForProperty={(propertyId) => {
              if (onCreateWorkOrderForProperty) {
                onCreateWorkOrderForProperty(propertyId);
              } else {
                setSelectedPropertyId(propertyId);
                setSubView('list');
              }
            }}
            onUpdatePropertyCoords={async (propertyId, lat, lng) => {
              if (!canEdit || !onUpdateProperty) return;
              await onUpdateProperty(propertyId, { lat, lng });
            }}
          />
        ) : activeSubView === 'compare' && canViewCompare ? (
          <NursingHomeCompareView
            properties={properties}
            occupancies={occupancies}
            initialSelectedIds={compareSelectedIds}
            onSelectedIdsChange={setCompareSelectedIds}
            onBack={() => {
              setSubView('list');
              setListTab('properties');
            }}
            onOpenProperty={(id) => {
              setSelectedPropertyId(id);
              setSubView('list');
              setListTab('properties');
            }}
          />
        ) : listTab === 'agreements' ? (
          <PropertyAgreementList
            properties={properties}
            documents={propDocs}
            ownerName={property => propertyOwners.find(owner => propertyMatchesOwner(property, owner))?.name || property.landlord || ''}
            onOpen={id => {
              setActiveTab('overview');
              setSelectedPropertyId(id);
            }}
          />
        ) : listTab === 'owners' ? (
          <PropertyOwnersView
            owners={propertyOwners}
            properties={properties}
            canEdit={canEdit}
            onCreateOwner={async (data) => {
              await onCreatePropertyOwner?.(data);
            }}
            onUpdateOwner={async (id, updates) => {
              await onUpdatePropertyOwner?.(id, updates);
            }}
            onDeleteOwner={onDeletePropertyOwner}
            onLinkProperties={async (owner, selectedIds) => {
              if (!onUpdateProperty) return;
              const selectedSet = new Set(selectedIds);
              for (const prop of properties) {
                const wasLinked = propertyMatchesOwner(prop, owner);
                const shouldLink = selectedSet.has(prop.id);
                if (shouldLink && (prop.ownerId !== owner.id || prop.landlord !== owner.name)) {
                  await onUpdateProperty(prop.id, {
                    ownerId: owner.id,
                    landlord: owner.name,
                    landlordType: owner.ownerType || prop.landlordType || 'Extern',
                    faultReportEmail: prop.faultReportEmail || owner.faultReportEmail,
                  });
                } else if (!shouldLink && wasLinked) {
                  await onUpdateProperty(prop.id, {
                    ownerId: undefined,
                    landlord: '',
                  });
                }
              }
            }}
            onCreatePropertyForOwner={(owner) => {
              setOwnerId(owner.id);
              setLandlord(owner.name);
              setSubView('list');
              setListTab('properties');
              setIsCreating(true);
            }}
            onOpenProperty={(id) => {
              setSelectedPropertyId(id);
              setSubView('list');
              setListTab('properties');
            }}
          />
        ) : listTab === 'drawings' ? (
          <DrawingsView
            properties={properties}
            draftScope={activeUserId}
            propDocs={propDocs}
            onCreateDrawing={canEdit ? onCreatePropDoc : undefined}
            onSelectProperty={(id) => {
              setSelectedPropertyId(id);
              setDokSubView('drawings');
              setActiveTab('dok');
              setSubView('list');
              setListTab('properties');
            }}
          />
        ) : listTab === 'boundaries' ? (
          <BoundariesView
            boundaries={boundaries}
            focusRule={boundaryFocus}
            onImportSefReference={onImportSefReference}
            properties={properties}
            propDocs={propDocs}
            canEdit={canEdit}
            onSaveBoundary={async (data) => {
              if (onSaveBoundary) {
                await onSaveBoundary(data);
              } else {
                await api.upsertBoundary(data);
                await onRefreshData?.();
              }
            }}
            onOpenProperty={(id) => {
              setSelectedPropertyId(id);
              setActiveTab('boundaries');
              setSubView('list');
              setListTab('properties');
            }}
          />
        ) : listTab === 'occupancies' ? (
        <div className="space-y-4">
          <div className="ds-card p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="relative flex-1 min-w-56 max-w-md">
              <Search className="w-4 h-4 text-[var(--ds-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Sök verksamhet, KSTL, enhet eller fastighet..."
                className="w-full pl-9 pr-3 py-1.5 text-sm border border-[var(--ds-border)] rounded-lg bg-[var(--ds-surface-2)] focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
            <span className="text-xs text-[var(--ds-muted)] tabular-nums">
              {filteredOccupancies.length} verksamheter
            </span>
            {searchQuery.trim() && <button type="button" className="ds-btn-secondary text-xs" onClick={()=>setListTab('properties')}>{filteredProperties.length} fastigheter →</button>}
          </div>

          <div className="ds-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--ds-border)] text-xs font-medium text-[var(--ds-muted)] bg-[var(--ds-surface-2)]">
                    <th className="py-2 px-3">KSTL</th>
                    <th className="py-2 px-3">Verksamhet</th>
                    <th className="py-2 px-3 hidden md:table-cell">Typ / Enhet</th>
                    <th className="py-2 px-3">Fastighet</th>
                    <th className="py-2 px-3 hidden lg:table-cell">Objektnr</th>
                    <th className="py-2 px-3 hidden sm:table-cell">Hemsida</th>
                    {canEdit && <th className="py-2 px-3 text-right w-20" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ds-border-soft)] text-xs">
                  {filteredOccupancies.map((occ) => {
                    const isEditingOcc = inlineOccId === occ.id;
                    const prop = propById.get(isEditingOcc ? inlineOccDraft.propertyId : occ.propertyId);
                    const kstlCodes = occupancyCostCenters(occ).map((c) => c.code).join(', ');
                    return (
                      <tr
                        key={occ.id}
                        onClick={() => {
                          if (isEditingOcc) return;
                          if (prop) {
                            setActiveTab('overview');
                            setSelectedPropertyId(prop.id);
                          }
                        }}
                        className={
                          isEditingOcc
                            ? 'bg-teal-50/40'
                            : 'hover:bg-[var(--ds-surface-2)] cursor-pointer group'
                        }
                      >
                        <td className="py-2.5 px-3 font-mono font-semibold text-[var(--ds-ink)] whitespace-nowrap">
                          {isEditingOcc ? (
                            <input
                              type="text"
                              value={inlineOccDraft.kstl}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setInlineOccDraft((d) => ({ ...d, kstl: e.target.value }))}
                              onKeyDown={(e) => handleOccInlineKeyDown(e, occ)}
                              aria-label="KSTL"
                              placeholder="T.ex. 1234"
                              className="w-24 px-2 py-1 text-xs font-mono rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                            />
                          ) : (
                            kstlCodes || '–'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-[var(--ds-ink-strong)]">
                          {isEditingOcc ? (
                            <input
                              type="text"
                              autoFocus
                              value={inlineOccDraft.name}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setInlineOccDraft((d) => ({ ...d, name: e.target.value }))}
                              onKeyDown={(e) => handleOccInlineKeyDown(e, occ)}
                              aria-label="Verksamhet"
                              className="w-full min-w-[150px] px-2 py-1 text-xs font-semibold rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                            />
                          ) : (
                            occ.name
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--ds-muted)] hidden md:table-cell">
                          {isEditingOcc ? (
                            <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                              <input
                                type="text"
                                value={inlineOccDraft.typeText}
                                onChange={(e) => setInlineOccDraft((d) => ({ ...d, typeText: e.target.value }))}
                                onKeyDown={(e) => handleOccInlineKeyDown(e, occ)}
                                aria-label="Typ"
                                placeholder="Typ"
                                className="w-28 px-2 py-1 text-xs rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                              />
                              <input
                                type="text"
                                value={inlineOccDraft.unit}
                                onChange={(e) => setInlineOccDraft((d) => ({ ...d, unit: e.target.value }))}
                                onKeyDown={(e) => handleOccInlineKeyDown(e, occ)}
                                aria-label="Enhet"
                                placeholder="Enhet"
                                className="w-28 px-2 py-1 text-xs rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                              />
                            </div>
                          ) : (
                            [occ.typeText || occ.facilityType || occ.businessBranch, occ.unit]
                              .filter(Boolean)
                              .join(' · ') || '–'
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-[var(--ds-ink)]">
                          {isEditingOcc ? (
                            <select
                              value={inlineOccDraft.propertyId}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => setInlineOccDraft((d) => ({ ...d, propertyId: e.target.value }))}
                              onKeyDown={(e) => handleOccInlineKeyDown(e, occ)}
                              aria-label="Fastighet"
                              className="w-40 px-2 py-1 text-xs rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                            >
                              {properties.map((pOpt) => (
                                <option key={pOpt.id} value={pOpt.id}>
                                  {pOpt.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            prop?.name || '–'
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[var(--ds-muted)] hidden lg:table-cell">
                          {prop?.objectNo || '–'}
                        </td>
                        <td
                          className="py-2.5 px-3 hidden sm:table-cell"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {isEditingOcc ? (
                            <input
                              type="url"
                              value={inlineOccDraft.websiteUrl}
                              onChange={(e) => setInlineOccDraft((d) => ({ ...d, websiteUrl: e.target.value }))}
                              onKeyDown={(e) => handleOccInlineKeyDown(e, occ)}
                              aria-label="Hemsida"
                              placeholder="https://exempel.se/..."
                              className="w-36 px-2 py-1 text-xs rounded border border-teal-500 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                            />
                          ) : occ.websiteUrl ? (
                            <a
                              href={occ.websiteUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                            >
                              <span>exempel.se</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <span className="text-[var(--ds-muted)]">–</span>
                          )}
                        </td>
                        {canEdit && (
                          <td
                            className="py-2.5 px-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {isEditingOcc ? (
                              <div className="inline-flex items-center justify-end gap-1">
                                <button
                                  type="button"
                                  disabled={inlineOccSaving || !inlineOccDraft.name.trim()}
                                  onClick={() => void saveInlineEditOccupancy(occ)}
                                  data-tooltip="Spara ändringar (Enter)"
                                  data-tooltip-align="right"
                                  aria-label="Spara verksamhet"
                                  className="ds-icon-btn w-7 h-7 rounded-md text-emerald-700 bg-emerald-50 hover:bg-emerald-100 cursor-pointer disabled:opacity-50"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={inlineOccSaving}
                                  onClick={cancelInlineEditOccupancy}
                                  data-tooltip="Avbryt (Esc)"
                                  data-tooltip-align="right"
                                  title="Avbryt redigering" aria-label="Avbryt redigering"
                                  className="ds-icon-btn w-7 h-7 rounded-md text-[var(--ds-muted)] hover:text-red-700 hover:bg-[var(--ds-surface-3)] cursor-pointer"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex items-center justify-end gap-1">
                                {onUpdateOccupancy && (
                                  <button
                                    type="button"
                                    onClick={() => localCoordinator ? openEditOccupancyModal(occ) : startInlineEditOccupancy(occ)}
                                    data-tooltip="Ändra direkt i raden"
                                    data-tooltip-align="right"
                                    aria-label={`Redigera ${occ.name}`}
                                    className="ds-icon-btn w-7 h-7 rounded-md text-[var(--ds-muted)] hover:text-teal-700 hover:bg-[var(--ds-surface-3)] cursor-pointer"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                {!localCoordinator && onUpdateOccupancy && <button type="button" className="ds-icon-btn ds-btn-secondary" title={occ.archived ? 'Återställ verksamhet' : 'Arkivera verksamhet'} aria-label={(occ.archived ? 'Återställ ' : 'Arkivera ') + occ.name} onClick={()=>occ.archived ? void onUpdateOccupancy(occ.id,{archived:false,archivedAt:undefined}) : setArchiveOccModal(occ)}><Archive className="w-3.5 h-3.5"/></button>}
                                {onDeleteOccupancy && (
                                  confirmDeleteOccId === occ.id ? (
                                    <button
                                      type="button"
                                      onClick={() => void handleConfirmDeleteOccupancy(occ.id)}
                                      className="px-2 py-1 text-[11px] font-semibold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                                    >
                                      Ta bort?
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setConfirmDeleteOccId(occ.id)}
                                      data-tooltip="Ta bort verksamhet"
                                      data-tooltip-align="right"
                                      aria-label={`Ta bort ${occ.name}`}
                                      className="ds-icon-btn w-7 h-7 rounded-md text-[var(--ds-muted)] hover:text-red-600 hover:bg-[var(--ds-surface-3)] cursor-pointer"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )
                                )}
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filteredOccupancies.length === 0 && (
                    <tr>
                      <td colSpan={canEdit ? 7 : 6} className="py-8 text-center text-[var(--ds-muted)]">
                        Inga verksamheter hittades.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <>

      {/* Sök och visningsläge för fastighetsregistret */}
      <div className="ds-card p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-56 max-w-md">
            <Search className="w-4 h-4 text-[var(--ds-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Sök fastighet, verksamhet, objektnummer eller adress…"
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-[var(--ds-border)] rounded-lg bg-[var(--ds-surface-2)] focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {searchQuery.trim() && <div className="flex flex-wrap gap-2 text-xs"><span>{filteredProperties.length} fastigheter</span><button type="button" className="ds-btn-secondary" onClick={()=>setListTab('occupancies')}>{filteredOccupancies.length} verksamheter →</button></div>}
          {canViewCompare && !localCoordinator && compareSelectedIds.length > 0 && (
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSubView('compare')}
                className="ds-btn-primary inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
                title="Jämför valda lokaler sida vid sida"
              >
                <Scale className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Jämför ({compareSelectedIds.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setCompareSelectedIds([])}
                className="ds-btn-secondary px-2 py-1.5 text-xs cursor-pointer"
                title="Rensa valda lokaler"
                aria-label="Rensa valda lokaler för jämförelse"
              >
                Rensa
              </button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between sm:justify-end gap-3">
          {viewMode === 'list' && (scrollEdges.left || scrollEdges.right) && (
            <div className="inline-flex shrink-0 items-center gap-1" role="group" aria-label="Rulla i lokallistan">
              <button type="button" className="ds-icon-btn disabled:opacity-40"
                aria-label="Rulla lokallistan åt vänster" title="Rulla åt vänster"
                aria-controls={propertyScrollId} disabled={!scrollEdges.left}
                onClick={() => scrollPropertyList(-1)}>
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <button type="button" className="ds-icon-btn disabled:opacity-40"
                aria-label="Rulla lokallistan åt höger" title="Rulla åt höger"
                aria-controls={propertyScrollId} disabled={!scrollEdges.right}
                onClick={() => scrollPropertyList(1)}>
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          {viewMode === 'list' && (
            <details className="relative" onKeyDown={e => {
              if (e.key !== 'Escape' || !e.currentTarget.open) return;
              e.preventDefault();
              e.stopPropagation();
              e.currentTarget.open = false;
              e.currentTarget.querySelector('summary')?.focus();
            }}>
              <summary className="ds-btn-secondary inline-flex list-none cursor-pointer items-center gap-1.5">
                <Columns3 className="h-4 w-4" aria-hidden="true" /> Kolumner
              </summary>
              <div className="absolute right-0 z-10 mt-2 min-w-48 space-y-2 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-solid)] p-3 shadow-lg">
                {propTable.orderedCols.filter(col => col.label && col.key !== 'name').map(col => (
                  <label key={col.key} className="flex items-center gap-2 whitespace-nowrap text-xs">
                    <input type="checkbox" checked={!hiddenPropertyColumns.includes(col.key)}
                      onChange={event => savePropertyColumns(event.target.checked
                        ? hiddenPropertyColumns.filter(key => key !== col.key)
                        : [...hiddenPropertyColumns, col.key])} />
                    {col.label}
                  </label>
                ))}
                <button type="button" className="text-xs text-[var(--ds-accent)] hover:underline"
                  onClick={() => savePropertyColumns(DEFAULT_HIDDEN_PROPERTY_COLUMNS)}>Visa standardkolumner</button>
              </div>
            </details>
          )}
          <ResetColumnOrderButton
            visible={viewMode === 'list' && propTable.isReordered}
            onReset={propTable.resetColOrder}
          />
          <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-[var(--ds-muted)] tabular-nums" role="status" aria-live="polite" aria-label="Summering av visade lokaler">
            <span><strong>{visibleArea.count.toLocaleString('sv-SE')}</strong> {visibleArea.count === 1 ? 'lokal' : 'lokaler'}</span>
            <span><strong>{visibleArea.area.toLocaleString('sv-SE', { maximumFractionDigits: 2 })} m²</strong> registrerad yta</span>
            {visibleArea.missing > 0 && <span>· {visibleArea.missing.toLocaleString('sv-SE')} utan yta</span>}
          </div>
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {/* Create Property Modal */}
      {isCreating && canEdit && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setIsCreating(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateSubmit}
            className="ds-modal-panel ds-form-dialog max-w-2xl"
          >
                {createPropertyError && <p role="alert" className="text-rose-700">{createPropertyError}</p>}
            <div className="ds-form-heading px-5 py-3.5 border-b border-[var(--ds-border)] flex items-center justify-between gap-2 shrink-0">
              <h4 className="text-sm font-bold text-[var(--ds-ink-strong)]">
                Registrera ny lokal
              </h4>
              <button
                type="button"
                onClick={() => setIsCreating(false)}
                aria-label="Stäng formulär"
                className="ds-icon-btn w-8 h-8 rounded-lg text-[var(--ds-muted)] hover:text-[var(--ds-ink-strong)] hover:bg-[var(--ds-surface-3)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Lokalnamn *</label>
                  <input
                    type="text"
                    required
                    placeholder="T.ex. Kontorshus Centrum"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="ds-input text-xs"
                  />
                </div>

                <div>
                  <label htmlFor="new-property-designation" className="block text-xs font-medium text-[var(--ds-ink)] mb-1">
                    Fastighetsbeteckning
                  </label>
                  <input
                    id="new-property-designation"
                    type="text"
                    value={designation}
                    onChange={(e) => setDesignation(e.target.value)}
                    className="ds-input text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Objektnr</label>
                  <input
                    type="text"
                    placeholder="T.ex. 1001"
                    value={objectNo}
                    onChange={(e) => setObjectNo(e.target.value)}
                    className="ds-input text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Gatuadress</label>
                  <input
                    type="text"
                    placeholder="Storgatan 12"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">
                    Fastighetsägare
                  </label>
                  <select
                    value={ownerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setOwnerId(nextId);
                      const found = propertyOwners.find((o) => o.id === nextId);
                      if (found) setLandlord(found.name);
                      else if (!nextId) setLandlord('');
                    }}
                    className="ds-input text-xs cursor-pointer"
                  >
                    <option value="">Välj fastighetsägare</option>
                    {propertyOwners.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  {!ownerId && (
                    <input
                      type="text"
                      value={landlord}
                      onChange={(e) => setLandlord(e.target.value)}
                      placeholder="Eller ange fastighetsägare manuellt"
                      className="mt-1.5 ds-input text-xs"
                    />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Area (m²)</label>
                  <input
                    type="number"
                    value={area}
                    onChange={(e) => setArea(Number(e.target.value))}
                    className="ds-input text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Kontaktperson</label>
                  <input
                    type="text"
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">E-post</label>
                  <input
                    type="email"
                    value={contactEmail}
                    onChange={(e) => setContactEmail(e.target.value)}
                    className="ds-input text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[var(--ds-ink)] mb-1">Telefon</label>
                  <input
                    type="tel"
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="ds-input text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="px-5 py-3 border-t border-[var(--ds-border-soft)] flex justify-end shrink-0">
              <button
                type="submit"
                className="ds-btn-primary cursor-pointer"
              >
                Spara
              </button>
            </div>
          </form>
        </div>
        , document.body
      )}

      {/* Properties List or Cards */}
      {viewMode === 'list' ? (
        <div className="ds-card overflow-hidden">
          <div id={propertyScrollId} ref={setPropertyScroll} className="overflow-x-auto">
            <table className="w-full text-left border-collapse" aria-label="Lokaler">
              <thead>
                <tr className="border-b border-[var(--ds-border)] text-xs font-medium text-[var(--ds-muted)] bg-[var(--ds-surface-2)]">
                  {canViewCompare && !localCoordinator && (
                    <th
                      className="py-2 pl-3 pr-1 w-9 text-center select-none"
                      title="Kryssa i upp till 4 lokaler för att jämföra"
                      aria-label="Välj lokaler för jämförelse"
                    >
                      <Scale className="w-3.5 h-3.5 mx-auto opacity-75" aria-hidden="true" />
                    </th>
                  )}
                  {shownPropertyColumns.map((col) => {
                    const hp = propTable.getHeaderProps(col);
                    return (
                      <th
                        key={col.key}
                        draggable={hp.draggable}
                        title={col.headerLabel ? [col.label, hp.title].filter(Boolean).join(' – ') : hp.title}
                        aria-label={col.headerLabel ? col.label : undefined}
                        aria-sort={hp['aria-sort']}
                        onClick={hp.onClick}
                        tabIndex={hp.canSort ? 0 : undefined}
                        onKeyDown={hp.canSort ? e => {
                          if (e.key !== 'Enter' && e.key !== ' ') return;
                          e.preventDefault();
                          propTable.toggleSort(col.key);
                        } : undefined}
                        onDragStart={hp.onDragStart}
                        onDragOver={hp.onDragOver}
                        onDragLeave={hp.onDragLeave}
                        onDrop={hp.onDrop}
                        onDragEnd={hp.onDragEnd}
                        className={`py-2 px-2.5 sm:px-4 group select-none ${
                          hp.canSort || hp.canDrag ? 'cursor-pointer hover:text-[var(--ds-ink-strong)]' : ''
                        } ${col.align === 'right' ? 'text-right' : ''} ${
                          hp.isDragOver ? 'bg-teal-50 border-l-2 border-teal-500' : ''
                        } ${col.thClassName || ''}`}
                      >
                        {col.label ? (
                          <SortableHeaderContent
                            label={col.headerLabel ?? col.label}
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
              <tbody className="divide-y divide-[var(--ds-border-soft)] text-xs">
                {propTable.sortedRows.map((property) => {
                  const isEditingProp = inlinePropId === property.id;
                  const isCompareChecked = compareSelectedIds.includes(property.id);
                  return (
                    <tr
                      key={property.id}
                      title={`Obj ${property.objectNo || property.propertyCode} · ${(property.areaSqm ?? property.totalAreaM2 ?? 0).toLocaleString(
                        'sv-SE'
                      )} m² · ${property.landlord || property.municipality}`}
                      onClick={() => {
                        if (isEditingProp) return;
                        setActiveTab('overview');
                        setSelectedPropertyId(property.id);
                      }}
                      className={
                        isEditingProp
                          ? 'bg-teal-50/40'
                          : isCompareChecked
                          ? 'bg-[var(--ds-accent-soft)] hover:opacity-95 cursor-pointer group'
                          : 'hover:bg-[var(--ds-surface-2)] cursor-pointer group'
                      }
                    >
                      {canViewCompare && !localCoordinator && (
                        <td
                          className="py-2 pl-3 pr-1 w-9 text-center"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="checkbox"
                            checked={isCompareChecked}
                            disabled={!isCompareChecked && compareSelectedIds.length >= 4}
                            onChange={() => toggleCompareProperty(property.id)}
                            aria-label={`Välj ${property.name} för jämförelse`}
                            title={
                              !isCompareChecked && compareSelectedIds.length >= 4
                                ? 'Max 4 lokaler kan jämföras samtidigt'
                                : `Välj ${property.name} för jämförelse`
                            }
                            className="w-4 h-4 rounded accent-[var(--ds-accent)] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed align-middle"
                          />
                        </td>
                      )}
                      {shownPropertyColumns.map((col) => (
                        <td key={col.key} className={`py-2 px-2.5 sm:px-4 ${col.tdClassName || ''}`}>
                          {col.render(property)}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
          {filteredProperties.map((property) => {
            const propProjects = projects.filter((p) => p.propertyId === property.id && !p.archived);
            const propDocCount = propDocs.filter(
              (d) => d.propertyId === property.id && !d.archived
            ).length;
            const propOccs = occupancies.filter((o) => o.propertyId === property.id && !o.archived);
            const verksamhetLabel = propOccs.length ? `${propOccs.length} ${propOccs.length === 1 ? 'verksamhet' : 'verksamheter'}` : '';
            const areaVal = property.areaSqm ?? property.totalAreaM2 ?? 0;
            const isCompareChecked = compareSelectedIds.includes(property.id);

            return (
              <div
                key={property.id}
                title={`Obj ${property.objectNo || property.propertyCode} · ${areaVal.toLocaleString(
                  'sv-SE'
                )} m² · ${property.landlord || property.municipality}`}
                onClick={() => {
                  setActiveTab('overview');
                  setSelectedPropertyId(property.id);
                }}
                data-selected={selectedPropertyId === property.id ? 'true' : undefined}
                className={`ds-card p-3.5 sm:p-4 hover:border-[var(--ds-accent)] transition-colors cursor-pointer flex flex-col justify-between space-y-2.5 ${
                  isCompareChecked ? 'ring-2 ring-[var(--ds-accent)]/50' : ''
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-2">
                      {canViewCompare && !localCoordinator && (
                        <input
                          type="checkbox"
                          checked={isCompareChecked}
                          disabled={!isCompareChecked && compareSelectedIds.length >= 4}
                          onClick={(e) => e.stopPropagation()}
                          onChange={() => toggleCompareProperty(property.id)}
                          aria-label={`Välj ${property.name} för jämförelse`}
                          className="w-4 h-4 rounded accent-[var(--ds-accent)] cursor-pointer disabled:opacity-35"
                        />
                      )}
                      <span className="text-[11px] font-mono text-[var(--ds-muted)]">
                        {property.objectNo || property.propertyCode || '–'}
                      </span>
                    </div>
                    {areaVal > 0 && (
                      <span className="text-[11px] font-mono tabular-nums text-[var(--ds-muted)]">
                        {areaVal.toLocaleString('sv-SE')} m²
                      </span>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-[var(--ds-ink-strong)] truncate">{property.name}</h3>
                  <p className="text-xs font-semibold text-teal-800 truncate">{verksamhetLabel}</p>
                  <p className="text-xs text-[var(--ds-muted)] truncate">{property.address}</p>
                </div>

                <div className="pt-2.5 border-t border-[var(--ds-border-soft)] flex items-center justify-between text-xs text-[var(--ds-muted)]">
                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                    {!localCoordinator && <>
                      <span>{propDocCount} dok</span>
                      <span>·</span>
                      <span>{propProjects.length} projekt</span>
                    </>}
                  </div>
                  <ChevronRight className="w-4 h-4 text-teal-700 shrink-0" />
                </div>
              </div>
            );
          })}
        </div>
      )}
        </>
      )}
      <ContractParserModal
        isOpen={showParserModal}
        properties={properties}
        defaultPropertyId={selectedPropertyId || ''}
        onClose={() => setShowParserModal(false)}
        onUpdateProperty={onUpdateProperty || (async () => {})}
        onSaveBoundary={async (propertyId, area, responsible, note) => {
          await api.upsertBoundary({ propertyId, area, responsible, note });
        }}
        onCreatePropDoc={onCreatePropDoc}
      />
      {propertyDetailModal}
      {archivePropertyModal}
      {editModals}

      {/* Bekräfta arkivering av verksamhet (kräver att användaren skriver "Arkivera") */}
      <ArchiveConfirmModal
        isOpen={Boolean(archiveOccModal)}
        title="Arkivera verksamhet"
        description={
          archiveOccModal ? (
            <>
              Är du säker på att du vill arkivera verksamheten{' '}
              <strong>{archiveOccModal.name}</strong>? Inget raderas — verksamheten sparas i arkivet och kan återställas när som helst.
            </>
          ) : null
        }
        confirmLabel="Arkivera verksamhet"
        requireKeyword={true}
        zIndexClass="z-[75]"
        onClose={() => setArchiveOccModal(null)}
        onConfirm={async () => {
          if (!archiveOccModal || !onUpdateOccupancy) return;
          await onUpdateOccupancy(archiveOccModal.id, {
            archived: true,
            archivedAt: new Date().toISOString(),
          });
          setOccModalOpen(false);
          setEditingOcc(null);
        }}
      />

      <ArchiveConfirmModal
        isOpen={Boolean(purgeDocs && onPurgeArchivedPropDocs)}
        title="Rensa arkiverade dokument"
        description={purgeDocs && <>
          <strong>{purgeDocs.docs.length} arkiverade dokument · {purgeDocs.propertyName}</strong>
          <span className="block my-2 max-h-32 overflow-auto">
            {purgeDocs.docs.map(doc => <span className="block" key={doc.id}>{doc.title || doc.fileName || 'Dokument utan titel'}</span>)}
          </span>
          Dokumentposter, anteckningar och text tas bort ur aktiv databas. Aktiva dokument, externa original och webbläsarens filcache lämnas kvar. En separat säkerhetskopia tas först.
        </>}
        confirmLabel="Rensa arkiverade" requireKeyword keyword="RENSA" zIndexClass="z-[75]"
        onClose={() => setPurgeDocs(null)}
        onConfirm={async () => {
          if (!purgeDocs || !onPurgeArchivedPropDocs) return;
          try {
            await onPurgeArchivedPropDocs(purgeDocs.propertyId, purgeDocs.docs.map(d => d.id));
            notifyDoc(`${purgeDocs.docs.length} arkiverade dokument rensades.`);
          } catch (err) {
            notifyDoc(err instanceof Error ? err.message : 'Rensningen misslyckades.', true);
          }
        }}
      />

      {/* Enkel bekräftelse vid arkivering av lokaldokument */}
      <ArchiveConfirmModal
        isOpen={Boolean(archiveDocModal)}
        title="Arkivera dokument"
        description={
          archiveDocModal ? (
            <>
              Är du säker på att du vill arkivera dokumentet{' '}
              <strong>{archiveDocModal.title || archiveDocModal.fileName || 'detta dokument'}</strong>? Du kan återställa det när som helst.
            </>
          ) : null
        }
        confirmLabel="Arkivera dokument"
        requireKeyword={false}
        zIndexClass="z-[75]"
        onClose={() => setArchiveDocModal(null)}
        onConfirm={async () => {
          if (!archiveDocModal) return;
          await onArchivePropDoc(archiveDocModal.id);
        }}
      />
    </div>
  );
};


// Lokalkortets fasta ram och flikar återanvänder designvariablerna i index.css.




