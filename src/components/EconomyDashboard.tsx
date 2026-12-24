import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AnnualBudget,
  CostCenterEntry,
  Occupancy,
  OutcomeData,
  PlannedAction,
  Project,
  Property,
  PurchaseCategory,
  PurchaseItem,
  PurchaseStatus,
  Supplier,
} from '../types/index.ts';
import { AnnualWheel } from './AnnualWheel.tsx';
import { OutcomeTab } from './OutcomeTab.tsx';
import { ArchiveConfirmModal } from './ArchiveConfirmModal.tsx';
import { EconomySubTab } from './Navbar.tsx';
import { useViewMode, ViewModeToggle } from './ViewModeToggle.tsx';
import { formatDate, formatMkr, formatSEK, formatSignedSEK, getStatusBadgeClasses } from '../utils/formatters.ts';
import {
  classifyPurchase,
  INVEST_LIMIT_SEK,
  purchaseCategoryReason,
} from '../utils/fastighetDomain.ts';
import {
  ResetColumnOrderButton,
  SortableHeaderContent,
  TableColumnDef,
  useTablePrefs,
} from '../utils/tablePrefs.tsx';
import {
  Archive,
  ArrowUpRight,
  Check,
  Copy,
  FileText,
  Mail,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';

interface EconomyDashboardProps {
  year: number;
  onYearChange: (year: number) => void;
  purchases: PurchaseItem[];
  budget: AnnualBudget;
  projects: Project[];
  properties: Property[];
  occupancies: Occupancy[];
  suppliers: Supplier[];
  annualYear?: number;
  onAnnualYearChange?: (year: number) => void;
  plannedActions?: PlannedAction[];
  activeSubTab?: EconomySubTab;
  onSubTabChange?: (tab: EconomySubTab) => void;
  canViewEconomy?: boolean;
  canViewAnnual?: boolean;
  canEdit?: boolean;
  canEditAnnual?: boolean;
  canCreateWorkOrder?: boolean;
  initialPropertyId?: string;
  openCreateMode?: 'purchase' | 'supplier' | 'annual' | null;
  onConsumeCreateFlag?: () => void;
  onCreatePurchase: (data: Partial<PurchaseItem>) => Promise<void>;
  onUpdatePurchase: (id: string, updates: Partial<PurchaseItem>) => Promise<void>;
  onDeletePurchase: (id: string) => Promise<void>;
  canOpenPurchaseSource?: (row: PurchaseItem) => boolean;
  onOpenPurchaseSource?: (row: PurchaseItem) => void;
  purchaseOrdererName?: string;
  onUpdateBudget: (year: number, updates: Partial<AnnualBudget>) => Promise<void>;
  onCreateSupplier: (data: Omit<Supplier, 'id'>) => Promise<Supplier | void>;
  onUpdateSupplier: (id: string, updates: Partial<Supplier>) => Promise<void>;
  onCreatePlannedAction?: (data: Omit<PlannedAction, 'id'>) => Promise<void>;
  onUpdatePlannedAction?: (id: string, updates: Partial<PlannedAction>) => Promise<void>;
  onCreateWorkOrderFromPlannedAction?: (id: string) => Promise<void>;
  onSetActionReminder?: (action:PlannedAction)=>void;
  actionReminderOf?: (id:string)=>string|null|undefined;
  annualReminderFocus?: {id:string; stamp:number};
  outcome?: OutcomeData | null;
  outcomeYears?: number[];
  onOutcomeYearChange?: (year: number) => void;
  onImportOutcome?: (data: OutcomeData) => Promise<void>;
  onDeleteOutcome?: (year: number) => Promise<void>;
  onAddManualRow?: (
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
  ) => Promise<void>;
  onImportManualRows?: (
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
  ) => Promise<number>;
  onUpdateManualBudget?: (
    year: number,
    budget: { driftSek?: number; driftTotalSek?: number; investSek?: number; capitalSek?: number }
  ) => Promise<void>;
  onDeleteManualRow?: (year: number, rowId: string) => Promise<void>;
  onExportAnnualReport?: (year: number) => void | Promise<void>;
}

const PURCHASE_STATUSES: PurchaseStatus[] = ['Planerat', 'Beställt', 'Levererat', 'Fakturerat', 'Klart'];

export const EconomyDashboard: React.FC<EconomyDashboardProps> = ({
  year,
  onYearChange,
  purchases,
  budget,
  projects,
  properties,
  occupancies,
  suppliers,
  annualYear = new Date().getFullYear(),
  onAnnualYearChange,
  plannedActions = [],
  activeSubTab,
  onSubTabChange,
  canViewEconomy = true,
  canViewAnnual = true,
  canEdit = true,
  canEditAnnual = true,
  canCreateWorkOrder = canEditAnnual,
  initialPropertyId = 'all',
  openCreateMode = null,
  onConsumeCreateFlag,
  onCreatePurchase,
  onUpdatePurchase,
  onDeletePurchase,
  canOpenPurchaseSource,
  onOpenPurchaseSource,
  purchaseOrdererName,
  onUpdateBudget,
  onCreateSupplier,
  onUpdateSupplier,
  onCreatePlannedAction,
  onUpdatePlannedAction,
  onCreateWorkOrderFromPlannedAction,
  onSetActionReminder,actionReminderOf,annualReminderFocus,
  outcome = null,
  outcomeYears = [2026],
  onOutcomeYearChange,
  onImportOutcome,
  onDeleteOutcome,
  onAddManualRow,
  onImportManualRows,
  onUpdateManualBudget,
  onDeleteManualRow,
  onExportAnnualReport,
}) => {
  const [localTab, setLocalTab] = useState<EconomySubTab>(
    canViewEconomy ? 'ledger' : 'annual'
  );
  const activeTab: EconomySubTab = activeSubTab ?? localTab;
  const setActiveTab = (tab: EconomySubTab) => {
    if (onSubTabChange) onSubTabChange(tab);
    else setLocalTab(tab);
  };
  const [ledgerViewMode, setLedgerViewMode] = useViewMode('economy-ledger', 'list');
  const [investViewMode, setInvestViewMode] = useViewMode('economy-investments', 'list');
  const [supplierViewMode, setSupplierViewMode] = useViewMode('economy-suppliers', 'list');
  const [openAnnualCreate, setOpenAnnualCreate] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'drift' | 'invest'>('all');
  const [propertyFilter, setPropertyFilter] = useState<string>(initialPropertyId || 'all');
  const [showArchivedSuppliers, setShowArchivedSuppliers] = useState(false);

  const permittedTabs = useMemo<Array<[EconomySubTab, string]>>(() => {
    const list: Array<[EconomySubTab, string]> = [];
    if (canViewEconomy) {
      list.push(['ledger', 'Beställningar']);
    }
    if (canViewAnnual) {
      list.push(['annual', `Årshjul (${plannedActions.length})`]);
    }
    if (canViewEconomy) {
      list.push(['budget', 'Budget']);
      list.push(['outcome', 'Utfall']);
      list.push(['investments', `Investering`]);
      list.push(['suppliers', `Leverantörer (${suppliers.filter((s) => !s.archived).length})`]);
    }
    return list;
  }, [canViewEconomy, canViewAnnual, plannedActions.length, suppliers]);

  useEffect(() => {
    if (permittedTabs.length > 0 && !permittedTabs.some(([k]) => k === activeTab)) {
      setActiveTab(permittedTabs[0][0]);
    }
  }, [permittedTabs, activeTab]);

  useEffect(() => {
    setPropertyFilter(initialPropertyId || 'all');
  }, [initialPropertyId]);

  // Add Purchase Modal
  const [isAddPurchaseOpen, setIsAddPurchaseOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseItem | null>(null);
  const [purchaseSaving, setPurchaseSaving] = useState(false);
  const [purchaseError, setPurchaseError] = useState('');
  const [pStatus, setPStatus] = useState<PurchaseStatus>('Beställt');
  const [pDate, setPDate] = useState('');
  const [pWhat, setPWhat] = useState('');
  const [pKstl, setPKstl] = useState('');
  const [pOrderedBy, setPOrderedBy] = useState(purchaseOrdererName || '');
  const [pPropertyId, setPPropertyId] = useState(properties[0]?.id || '');
  const [pSupplier, setPSupplier] = useState(suppliers[0]?.company || '');
  const [pAmount, setPAmount] = useState<number>(12000);
  const [pIsNew, setPIsNew] = useState(false);
  const [pSingleInvoice, setPSingleInvoice] = useState(true);
  const [pManualCat, setPManualCat] = useState<'' | PurchaseCategory>('');

  const openPurchaseModal = useCallback((row?: PurchaseItem) => {
    if (!canEdit || (row && (row.source !== 'manual' || row.archived || row.lockedBy))) return;
    const today = new Date().toISOString().slice(0, 10);
    setEditingPurchase(row ?? null);
    setPurchaseError('');
    setPDate(row?.date ?? (String(year) === today.slice(0, 4) ? today : String(year) + '-01-01'));
    setPWhat(row?.what ?? '');
    setPKstl(row?.kstl ?? '');
    setPOrderedBy(row?.orderedBy ?? purchaseOrdererName ?? '');
    setPPropertyId(row?.propertyId ?? '');
    setPSupplier(row?.supplier ?? '');
    setPAmount(row?.amountSek ?? 0);
    setPIsNew(row?.isNew ?? false);
    setPSingleInvoice(row?.singleInvoice ?? true);
    setPManualCat(row?.categoryManual ? row.category : '');
    setPStatus(row?.status ?? 'Beställt');
    setIsAddPurchaseOpen(true);
  }, [canEdit, purchaseOrdererName, year]);

  const renderPurchaseActions = useCallback((row: PurchaseItem) => {
    if (row.source === 'manual') {
      if (!canEdit || row.archived || row.lockedBy) return null;
      return <div className="inline-flex items-center gap-1">
        <IconActionButton action="edit" type="button" className="ds-btn-secondary ds-icon-btn cursor-pointer"
          onClick={() => openPurchaseModal(row)} aria-label="Redigera beställning" data-tooltip="Redigera">
          <Pencil aria-hidden="true" className="w-4 h-4" />
        </IconActionButton>
        <PurgeOnly><IconActionButton action="delete" type="button" onClick={() => void onDeletePurchase(row.id)}
          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer" aria-label="Ta bort rad" data-tooltip="Ta bort">
          <Trash2 aria-hidden="true" className="w-3.5 h-3.5" />
        </IconActionButton></PurgeOnly>
      </div>;
    }
    if (!onOpenPurchaseSource || !canOpenPurchaseSource?.(row)) return null;
    const label = row.source === 'workorder' ? 'Öppna ärendet' : 'Öppna projektet';
    return <IconActionButton type="button" className="ds-btn-secondary ds-icon-btn cursor-pointer"
      onClick={() => onOpenPurchaseSource(row)} aria-label={label} data-tooltip={label}>
      <ArrowUpRight aria-hidden="true" className="w-4 h-4" />
    </IconActionButton>;
  }, [canEdit, openPurchaseModal, onDeletePurchase, onOpenPurchaseSource, canOpenPurchaseSource]);

  // Edit Budget Modal
  const [isBudgetModalOpen, setIsBudgetModalOpen] = useState(false);
  const [bDrift, setBDrift] = useState(budget.driftBudgetSek);
  const [bInvest, setBInvest] = useState(budget.investBudgetSek);

  // Add / Edit Supplier Modal
  const [supplierSearch, setSupplierSearch] = useState('');
  const [copiedSupplierId, setCopiedSupplierId] = useState<string | null>(null);
  const [isAddSupplierOpen, setIsAddSupplierOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [archiveSupplierModal, setArchiveSupplierModal] = useState<Supplier | null>(null);
  const [sCompany, setSCompany] = useState('');
  const [sOrgNo, setSOrgNo] = useState('');
  const [sScope, setSScope] = useState('');
  const [sContact, setSContact] = useState('');
  const [sEmail, setSEmail] = useState('');
  const [sPhone, setSPhone] = useState('');
  const [sNotes, setSNotes] = useState('');
  const [sFramework, setSFramework] = useState(true);

  const openCreateSupplierModal = () => {
    setEditingSupplier(null);
    setSCompany('');
    setSOrgNo('');
    setSScope('');
    setSContact('');
    setSEmail('');
    setSPhone('');
    setSNotes('');
    setSFramework(true);
    setIsAddSupplierOpen(true);
  };

  const openEditSupplierModal = (sup: Supplier) => {
    setEditingSupplier(sup);
    setSCompany(sup.company);
    setSOrgNo(sup.orgNo || '');
    setSScope(sup.scope);
    setSContact(sup.contactName);
    setSEmail(sup.email);
    setSPhone(sup.phone);
    setSNotes(sup.notes || '');
    setSFramework(sup.framework);
    setIsAddSupplierOpen(true);
  };

  const onConsumeCreateFlagRef = useRef(onConsumeCreateFlag);
  onConsumeCreateFlagRef.current = onConsumeCreateFlag;
  const openPurchaseModalRef = useRef(openPurchaseModal);
  openPurchaseModalRef.current = openPurchaseModal;

  useEffect(() => {
    if (openCreateMode) {
      if (openCreateMode === 'annual') {
        if (canEditAnnual && canViewAnnual) {
          setActiveTab('annual');
          setOpenAnnualCreate(true);
        }
      } else if (canEdit && canViewEconomy) {
        if (openCreateMode === 'supplier') {
          setActiveTab('suppliers');
          openCreateSupplierModal();
        } else {
          setActiveTab('ledger');
          openPurchaseModalRef.current();
        }
      }
      onConsumeCreateFlagRef.current?.();
    }
  }, [openCreateMode, canEdit, canEditAnnual, canViewEconomy, canViewAnnual]);

  useEffect(() => {
    if (!isAddPurchaseOpen && !isBudgetModalOpen && !isAddSupplierOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddPurchaseOpen(false);
        setIsBudgetModalOpen(false);
        setIsAddSupplierOpen(false);
      }
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isAddPurchaseOpen, isBudgetModalOpen, isAddSupplierOpen]);

  const propMap = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);
  const projMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);

  const livePreviewCategory = useMemo(
    () =>
      classifyPurchase({
        source: 'manual',
        isNew: pIsNew,
        singleInvoice: pSingleInvoice,
        amountSek: pAmount,
        categoryManual: pManualCat,
      }),
    [pIsNew, pSingleInvoice, pAmount, pManualCat]
  );

  const livePreviewReason = useMemo(
    () =>
      purchaseCategoryReason({
        source: 'manual',
        isNew: pIsNew,
        singleInvoice: pSingleInvoice,
        amountSek: pAmount,
        category: livePreviewCategory,
        categoryManual: Boolean(pManualCat),
      }),
    [pIsNew, pSingleInvoice, pAmount, livePreviewCategory, pManualCat]
  );

  const purchaseKstOptions = useMemo(() => {
    if (!pPropertyId) return [];
    const prop = propMap.get(pPropertyId) as (Property & { costCenters?: CostCenterEntry[] }) | undefined;
    const occ = editingPurchase?.occupancyId
      ? occupancies.find((item) => item.id === editingPurchase.occupancyId)
      : undefined;
    if (editingPurchase?.occupancyId && occ?.propertyId !== pPropertyId) return [];
    const choices = occ ? [...(occ.costCenters ?? []), ...(occ.kstl ? [{ code: occ.kstl, name: occ.name }] : [])] : (prop?.costCenters ?? []);
    const pairs = choices.flatMap((item) => {
      const code = String(item?.code || (item as { kstl?: string })?.kstl || '').trim();
      return code ? [[code, { code, name: item.name }] as const] : [];
    });
    return [...new Map(pairs).values()];
  }, [pPropertyId, propMap, editingPurchase?.occupancyId, occupancies]);

  const ledgerOccupancyMap = useMemo(() => new Map(occupancies.map((o) => [o.id, o])), [occupancies]);
  const filteredPurchases = useMemo(() => {
    const words = (value: string) => value.toLocaleLowerCase('sv-SE').normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
    const terms = words(searchQuery.trim());
    const results = purchases.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (propertyFilter !== 'all' && r.propertyId !== propertyFilter) return false;
      return true;
    });
    if (!terms.length) return results;
    const indexed = results.map((r) => {
      const p = r.propertyId ? propMap.get(r.propertyId) : undefined;
      const linkedUnit = r.occupancyId ? ledgerOccupancyMap.get(r.occupancyId) : undefined;
      const unit = linkedUnit && (!r.propertyId || r.propertyId === linkedUnit.propertyId) ? linkedUnit : undefined;
      const fields = [r.orderedBy, r.supplier, r.verksamhet, unit?.name, p?.name, p?.address, p?.objectNo, p?.propertyCode];
      return { r, identity: fields.map((x) => words(String(x ?? ''))), all: words([...fields, r.what, r.caseNo, r.kstl].filter(Boolean).join(' ')) };
    });
    // Exakta namnträffar har företräde framför ord som råkar nämnas i beställningstexten.
    const named = indexed.filter(({ identity }) => identity.some((field) => terms.every((term) => field.includes(term))));
    if (named.length) return named.map(({ r }) => r);
    return indexed.filter(({ all }) => terms.every((term) => all.some((word) => word.startsWith(term)))).map(({ r }) => r);
  }, [purchases, categoryFilter, propertyFilter, searchQuery, propMap, ledgerOccupancyMap]);

  const ledgerSummary = useMemo(() => filteredPurchases.reduce((sum, r) => {
    const amount = Number(r.amountSek);
    if (Number.isFinite(amount)) {
      if (r.category === 'drift') sum.drift += amount;
      if (r.category === 'invest') sum.invest += amount;
    }
    return sum;
  }, { drift: 0, invest: 0 }), [filteredPurchases]);

  const ledgerColumns = useMemo<TableColumnDef<PurchaseItem>[]>(() => {
    const cols: TableColumnDef<PurchaseItem>[] = [
      {
        key: 'date',
        label: 'Datum',
        sortValue: (r) => r.date,
        thClassName: 'hidden md:table-cell',
        tdClassName: 'py-1.5 px-2 font-mono text-slate-600 whitespace-nowrap tabular-nums hidden md:table-cell',
        render: (r) => r.date,
      },
      {
        key: 'what',
        label: 'Nr & Beskrivning',
        fixedFirst: true,
        sortValue: (r) => r.what,
        tdClassName: 'py-1.5 px-2',
        render: (r) => (
          <>
            <div className="flex flex-wrap items-center gap-1.5">
              {r.caseNo && (
                <span className="font-mono text-[10px] sm:text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                  {r.caseNo}
                </span>
              )}
              <p className="font-medium text-slate-900 line-clamp-1">{r.what}</p>
            </div>
            <p className="md:hidden text-[11px] text-slate-500 truncate mt-0.5">
              {r.date} · {r.verksamhet}{r.kstl ? ` · KST ${r.kstl}` : ''}
              {r.supplier ? ` · ${r.supplier}` : ''}
            </p>
            <p className="hidden md:block text-[11px] text-slate-500 mt-0.5">
              {r.source === 'project'
                ? `Projekt · ${r.projectStatus || r.status} · ${
                    r.projectStatus === 'Avslutat' ? 'Faktisk kostnad' : 'Budgeterad'
                  }`
                : r.source === 'workorder'
                ? 'Ärende · Faktisk kostnad'
                : 'Direktbeställning'}
            </p>
          </>
        ),
      },
      {
        key: 'verksamhet',
        label: 'Lokal / Verksamhet',
        sortValue: (r) => r.verksamhet,
        thClassName: 'hidden sm:table-cell',
        tdClassName: 'py-1.5 px-2 text-slate-700 hidden sm:table-cell max-w-[10rem]',
        render: (r) => <>
          <span>{r.verksamhet}</span>
          {r.kstl && <span className="block text-[11px]" style={{ color: 'var(--ds-muted)' }}>KST {r.kstl}</span>}
        </>,
      },
      {
        key: 'orderedBy',
        label: 'Beställare',
        sortValue: (r) => r.orderedBy || '',
        thClassName: 'hidden xl:table-cell',
        tdClassName: 'py-1.5 px-2 text-slate-700 whitespace-nowrap hidden xl:table-cell',
        render: (r) => r.orderedBy || '–',
      },
      {
        key: 'supplier',
        label: 'Leverantör',
        sortValue: (r) => r.supplier || '',
        thClassName: 'hidden xl:table-cell',
        tdClassName: 'py-1.5 px-2 text-slate-600 hidden xl:table-cell max-w-[9rem] truncate',
        render: (r) => r.supplier || '–',
      },
    ];

    if (categoryFilter === 'all') {
      cols.push(
        {
          key: 'amountMobile',
          label: 'Belopp',
          align: 'right',
          sortValue: (r) => r.amountSek,
          thClassName: 'sm:hidden',
          tdClassName: 'sm:hidden py-2 px-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap',
          render: (r) => (
            <span className={r.category === 'invest' ? 'text-indigo-800' : 'text-slate-900'}>
              {formatSEK(r.amountSek)}
            </span>
          ),
        },
        {
          key: 'drift',
          label: 'Drift',
          align: 'right',
          sortValue: (r) => (r.category === 'drift' ? r.amountSek : 0),
          thClassName: 'hidden sm:table-cell',
          tdClassName: 'hidden sm:table-cell py-1.5 px-2 text-right font-mono text-slate-800 tabular-nums whitespace-nowrap',
          render: (r) => (r.category === 'drift' ? formatSEK(r.amountSek) : '–'),
        },
        {
          key: 'invest',
          label: 'Investering',
          align: 'right',
          sortValue: (r) => (r.category === 'invest' ? r.amountSek : 0),
          thClassName: 'hidden sm:table-cell',
          tdClassName: 'hidden sm:table-cell py-1.5 px-2 text-right font-mono font-semibold text-indigo-800 tabular-nums whitespace-nowrap',
          render: (r) => (r.category === 'invest' ? formatSEK(r.amountSek) : '–'),
        }
      );
    } else if (categoryFilter === 'drift') {
      cols.push({
        key: 'drift',
        label: 'Drift',
        align: 'right',
        sortValue: (r) => (r.category === 'drift' ? r.amountSek : 0),
        tdClassName: 'py-1.5 px-2 text-right font-mono font-semibold text-slate-800 tabular-nums whitespace-nowrap',
        render: (r) => (r.category === 'drift' ? formatSEK(r.amountSek) : '–'),
      });
    } else {
      cols.push({
        key: 'invest',
        label: 'Investering',
        align: 'right',
        sortValue: (r) => (r.category === 'invest' ? r.amountSek : 0),
        tdClassName: 'py-1.5 px-2 text-right font-mono font-semibold text-indigo-800 tabular-nums whitespace-nowrap',
        render: (r) => (r.category === 'invest' ? formatSEK(r.amountSek) : '–'),
      });
    }

    cols.push(
      {
        key: 'status',
        label: 'Status',
        sortValue: (r) => r.projectStatus || r.status,
        tdClassName: 'py-2 px-2 sm:py-2.5 sm:px-4',
        render: (r) =>
          r.source === 'project' && r.projectStatus ? (
            (() => {
              const st = getStatusBadgeClasses(r.projectStatus);
              return (
                <span
                  className={`inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-semibold border whitespace-nowrap ${st.bg} ${st.text} ${st.border}`}
                >
                  {r.projectStatus}
                </span>
              );
            })()
          ) : (
            <span
              className={`inline-flex items-center px-1.5 sm:px-2 py-0.5 rounded text-[10px] sm:text-[11px] font-semibold ${
                r.status === 'Klart'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {r.status}
            </span>
          ),
      },
      {
        key: 'actions',
        label: '',
        sortable: false,
        align: 'right',
        tdClassName: 'py-2 px-2.5 text-right whitespace-nowrap',
        render: renderPurchaseActions,
      }
    );

    return cols;
  }, [categoryFilter, renderPurchaseActions]);

  const ledgerPrefs = useTablePrefs('bl', ledgerColumns, filteredPurchases, {
    key: 'date',
    dir: -1,
  });

  const totals = useMemo(() => {
    const driftSpent = purchases.filter((p) => p.category === 'drift').reduce((s, p) => s + p.amountSek, 0);
    const investSpent = purchases.filter((p) => p.category === 'invest').reduce((s, p) => s + p.amountSek, 0);

    const byPropertyMap = new Map<string, { key: string; name: string; drift: number; invest: number; total: number }>();
    purchases.forEach((p) => {
      const key = p.propertyId || 'general';
      const name = p.propertyId ? propMap.get(p.propertyId)?.name || p.verksamhet : p.verksamhet || 'Förvaltningsgemensamt';
      const entry = byPropertyMap.get(key) || { key, name, drift: 0, invest: 0, total: 0 };
      if (p.category === 'drift') entry.drift += p.amountSek;
      else entry.invest += p.amountSek;
      entry.total += p.amountSek;
      byPropertyMap.set(key, entry);
    });

    const byProperty = Array.from(byPropertyMap.values()).sort((a, b) => b.total - a.total);
    return {
      driftSpent,
      investSpent,
      driftPct: budget.driftBudgetSek > 0 ? Math.round((driftSpent / budget.driftBudgetSek) * 100) : 0,
      investPct: budget.investBudgetSek > 0 ? Math.round((investSpent / budget.investBudgetSek) * 100) : 0,
      driftDev: driftSpent - budget.driftBudgetSek,
      investDev: investSpent - budget.investBudgetSek,
      byProperty,
    };
  }, [purchases, budget, propMap]);

  const investmentRows = useMemo(() => {
    return purchases
      .filter((p) => p.category === 'invest' && (propertyFilter === 'all' || p.propertyId === propertyFilter))
      .map((p) => {
        const prj = p.source === 'project' && p.refId ? projMap.get(p.refId) : undefined;
        const prop = p.propertyId ? propMap.get(p.propertyId) : undefined;
        const budgetSek = prj ? prj.budgetTotalSek : p.amountSek;
        const workedSek = prj ? prj.spentTotalSek : p.status === 'Klart' ? p.amountSek : 0;
        const deviationSek = workedSek - budgetSek;
        return {
          id: p.id,
          nr: p.caseNo || p.id.toUpperCase(),
          objectNo: prop?.objectNo || '–',
          lokal: prop ? ([prop.name, prop.address].filter(Boolean).join(', ') || p.verksamhet) : p.verksamhet,
          kstl: '',
          kategori: p.what,
          leverantor: p.supplier,
          status: p.projectStatus || prj?.status || p.status,
          budgetSek,
          workedSek,
          deviationSek,
          endDate: prj ? prj.endDate : p.date,
        };
      });
  }, [purchases, projMap, propMap, propertyFilter]);

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || purchaseSaving) return;
    if (!pWhat.trim() || !pDate || !Number.isFinite(pAmount) || pAmount < 0 || pAmount > 1e12) {
      setPurchaseError('Kontrollera datum, beskrivning och belopp.');
      return;
    }
    const latest = editingPurchase ? purchases.find((r) => r.id === editingPurchase.id) : undefined;
    if (editingPurchase && (!latest || latest.source !== 'manual' || latest.archived || latest.lockedBy)) {
      setPurchaseError('Beställningen har ändrats eller är låst. Öppna den igen.');
      return;
    }
    const preserveLocalLink = Boolean(latest?.projectId || latest?.occupancyId || latest?.refId);
    const localChanged = !latest || (!preserveLocalLink && pPropertyId !== (latest.propertyId || ''));
    const classificationChanged = !latest || latest.amountSek !== pAmount || latest.isNew !== pIsNew ||
      latest.singleInvoice !== pSingleInvoice || (latest.categoryManual ? latest.category : '') !== pManualCat;
    const form: Partial<PurchaseItem> = {
      date: pDate,
      what: pWhat.trim(),
      orderedBy: pOrderedBy.trim() || (latest ? '' : 'Lokalsamordnare'),
      supplier: pSupplier.trim(),
      status: pStatus,
      ...(!latest || (latest.kstl ?? '') !== pKstl.trim() ? { kstl: pKstl.trim() } : {}),
      ...(classificationChanged ? {
        amountSek: pAmount, isNew: pIsNew, singleInvoice: pSingleInvoice,
        ...(pManualCat ? { category: pManualCat, categoryManual: true } : { categoryManual: false }),
      } : {}),
      ...(localChanged ? { propertyId: pPropertyId, verksamhet: propMap.get(pPropertyId)?.name || 'Gemensamt' } : {}),
    };
    setPurchaseSaving(true);
    setPurchaseError('');
    try {
      if (latest) await onUpdatePurchase(latest.id, form);
      else await onCreatePurchase(form);
      setIsAddPurchaseOpen(false);
      setEditingPurchase(null);
    } catch (error) {
      setPurchaseError(error instanceof Error ? error.message : 'Kunde inte spara beställningen.');
    } finally { setPurchaseSaving(false); }
  };

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    await onUpdateBudget(year, {
      driftBudgetSek: Number(bDrift) || 0,
      investBudgetSek: Number(bInvest) || 0,
    });
    setIsBudgetModalOpen(false);
  };

  const handleSaveSupplierSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sCompany.trim()) return;
    const payload: Omit<Supplier, 'id'> = {
      company: sCompany.trim(),
      orgNo: sOrgNo.trim() || undefined,
      scope: sScope.trim() || 'Service & installation',
      contactName: sContact.trim() || 'Kontaktperson',
      email: sEmail.trim() || 'order@example.invalid',
      phone: sPhone.trim() || '',
      framework: sFramework,
      notes: sNotes.trim() || undefined,
    };
    if (editingSupplier) {
      await onUpdateSupplier(editingSupplier.id, payload);
    } else {
      await onCreateSupplier(payload);
    }
    setIsAddSupplierOpen(false);
    setEditingSupplier(null);
  };

  const handleCopySupplierEmail = async (sup: Supplier) => {
    try {
      await navigator.clipboard.writeText(sup.email);
      setCopiedSupplierId(sup.id);
      setTimeout(() => setCopiedSupplierId(null), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const visibleSuppliers = useMemo(() => {
    const q = supplierSearch.trim().toLowerCase();
    return suppliers.filter((s) => {
      if (!showArchivedSuppliers && s.archived) return false;
      if (!q) return true;
      const text = `${s.company} ${s.scope} ${s.contactName} ${s.email} ${s.orgNo || ''} ${s.notes || ''}`.toLowerCase();
      return text.includes(q);
    });
  }, [suppliers, showArchivedSuppliers, supplierSearch]);

  const navigation = (
    <div className="ds-detail-tabs ds-detail-tabs--compact" role="group" aria-label="Flikar i ekonomi">
      {permittedTabs.map(([k, label]) => (
        <button
          key={k}
          onClick={() => setActiveTab(k)}
          type="button" aria-pressed={activeTab === k} className="ds-detail-tab"
        >
          {label === 'Investeringsunderlag'
            ? `Investering (${investmentRows.length})`
            : label}
        </button>
      ))}
    </div>
  );

  return (
    <div className="space-y-3">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
<h1 className="sr-only">Ekonomi, Årshjul &amp; Beställningar</h1>

        {activeTab !== 'annual' && activeTab !== 'outcome' && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <select
              value={year}
              onChange={(e) => onYearChange(Number(e.target.value))}
              title="Välj budget- och räkenskapsår"
              className="px-3 py-2 text-xs font-mono font-medium border border-slate-200 rounded-lg bg-white text-slate-800 cursor-pointer"
            >
              <option value={2026}>År 2026</option>
              <option value={2027}>År 2027</option>
            </select>

            {onExportAnnualReport && (
              <IconActionButton action="export"
                type="button"
                onClick={() => void onExportAnnualReport(year)}
                title={`Exportera sammanställd årsrapport för ${year} (projekt, årshjul och ekonomi) till PDF`}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-teal-700" />
                <span>Årsrapport PDF</span>
              </IconActionButton>
            )}

            {activeTab === 'ledger' && canEdit && (
              <IconActionButton action="add"
                onClick={() => openPurchaseModal()}
                title="Registrera nytt inköp eller beställning (automatisk 25 000 kr drift/investeringsregel)"
                aria-label="Ny beställning"
                className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </IconActionButton>
            )}
            {activeTab === 'suppliers' && canEdit && (
              <IconActionButton action="add"
                onClick={openCreateSupplierModal}
                title="Lägg till ramavtals- eller serviceleverantör"
                aria-label="Ny leverantör"
                className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </IconActionButton>
            )}
          </div>
        )}
      </div>

      {activeTab !== 'annual' && navigation}

      {/* TAB: ÅRSHJUL */}
      {activeTab === 'annual' && canViewAnnual && (
        <AnnualWheel
          navigation={navigation}
          year={annualYear}
          onYearChange={onAnnualYearChange || (() => {})}
          actions={plannedActions}
          properties={properties}
          projects={projects}
          canEdit={canEditAnnual}
          canCreateWorkOrder={canCreateWorkOrder}
          openCreateInitially={openAnnualCreate}
          onConsumeCreateFlag={() => setOpenAnnualCreate(false)}
          onCreateAction={onCreatePlannedAction || (async () => {})}
          onUpdateAction={onUpdatePlannedAction || (async () => {})}
          onCreateWorkOrderFromAction={onCreateWorkOrderFromPlannedAction || (async () => {})}
          onSetActionReminder={onSetActionReminder}
          actionReminderOf={actionReminderOf}
          reminderFocus={annualReminderFocus}
          onExportAnnualReport={onExportAnnualReport}
        />
      )}

      {/* TAB: UTFALL EXCEL */}
      {activeTab === 'outcome' && canViewEconomy && (
        <OutcomeTab
          outcomeData={outcome}
          availableYears={outcomeYears}
          selectedYear={year}
          canEdit={canEdit}
          onSelectYear={(y) => {
            onYearChange(y);
            onOutcomeYearChange?.(y);
          }}
          onImportOutcome={onImportOutcome || (async () => {})}
          onDeleteOutcome={onDeleteOutcome || (async () => {})}
          onAddManualRow={onAddManualRow}
          onImportManualRows={onImportManualRows}
          onUpdateManualBudget={onUpdateManualBudget}
          onDeleteManualRow={onDeleteManualRow}
        />
      )}

      {/* TAB 1: BESTÄLLNINGSLISTA (avskalad — fokus på sök, filter och fullbreddslista) */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          <div className="ds-card overflow-hidden">
            <div className="p-3 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-col sm:flex-row gap-2 flex-1">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    aria-label="Sök beställare, leverantör, verksamhet eller lokal"
                    placeholder="Sök beställare, leverantör, verksamhet eller lokal…"
                    className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50/50"
                  />
                </div>
                <select
                  value={propertyFilter}
                  onChange={(e) => setPropertyFilter(e.target.value)}
                  title="Filtrera beställningar per lokal"
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 cursor-pointer"
                >
                  <option value="all">Alla lokaler ({properties.length})</option>
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
                <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
                  <span className="font-medium">Visa</span>
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value as 'all' | 'drift' | 'invest')}
                    className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-800 cursor-pointer"
                  >
                    <option value="all">Alla ({purchases.length})</option>
                    <option value="drift">Driftkostnad</option>
                    <option value="invest">Investering</option>
                  </select>
                </label>
                {ledgerViewMode === 'list' && (
                  <ResetColumnOrderButton
                    visible={ledgerPrefs.isReordered}
                    onReset={ledgerPrefs.resetColOrder}
                  />
                )}
                <ViewModeToggle mode={ledgerViewMode} onChange={setLedgerViewMode} />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-1 mx-2 my-2 rounded-lg px-3 py-2 text-sm tabular-nums" aria-live="polite" role="status" aria-label="Summering av visade beställningar" style={{ backgroundColor: 'var(--ds-surface-2)', color: 'var(--ds-ink)', border: '1px solid #eab308', boxShadow: 'inset 0 0 0 1px color-mix(in srgb, #eab308 35%, transparent)' }}>
              <span><strong>{filteredPurchases.length.toLocaleString('sv-SE')}</strong> {filteredPurchases.length === 1 ? 'beställning' : 'beställningar'}</span>
              <span>Drift <strong>{formatSEK(ledgerSummary.drift)}</strong></span>
              <span>Investering <strong>{formatSEK(ledgerSummary.invest)}</strong></span>
              <span>Totalt <strong>{formatSEK(ledgerSummary.drift + ledgerSummary.invest)}</strong></span>
            </div>

            {ledgerViewMode === 'cards' ? (
              <div className="p-2.5 sm:p-3.5 grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
                {filteredPurchases.map((r) => (
                  <div
                    key={r.id}
                    className="ds-card p-3 sm:p-4 space-y-2 flex flex-col justify-between"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.caseNo && (
                            <span className="font-mono text-[11px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                              {r.caseNo}
                            </span>
                          )}
                          <h3 className="text-sm font-bold text-slate-900 truncate">{r.what}</h3>
                        </div>
                        <p className="text-xs font-semibold text-teal-800 truncate mt-0.5">
                          {r.verksamhet}{r.kstl ? ` · KST ${r.kstl}` : ''}
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {r.date} · {r.orderedBy || '–'}{r.supplier ? ` · ${r.supplier}` : ''}
                        </p>
                      </div>
                      <span
                        className={`text-sm font-mono font-bold tabular-nums shrink-0 ${
                          r.category === 'invest' ? 'text-indigo-800' : 'text-slate-900'
                        }`}
                      >
                        {formatSEK(r.amountSek)}
                      </span>
                    </div>

                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-xs">
                      <span className="text-[11px] text-slate-500">
                        {r.category === 'invest' ? 'Investering' : 'Drift'} ·{' '}
                        {r.source === 'project'
                          ? `Projekt (${r.projectStatus || r.status})`
                          : r.source === 'workorder'
                          ? 'Ärende'
                          : 'Direktbeställning'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {r.source === 'project' && r.projectStatus ? (
                          (() => {
                            const st = getStatusBadgeClasses(r.projectStatus);
                            return (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold border ${st.bg} ${st.text} ${st.border}`}
                              >
                                {r.projectStatus}
                              </span>
                            );
                          })()
                        ) : (
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold ${
                              r.status === 'Klart'
                                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {r.status}
                          </span>
                        )}
                        {renderPurchaseActions(r)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                    {ledgerPrefs.orderedCols.map((col) => {
                      const hp = ledgerPrefs.getHeaderProps(col);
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
                          className={`group py-1.5 px-2 select-none ${
                            col.align === 'right' ? 'text-right' : ''
                          } ${hp.canSort ? 'cursor-pointer hover:text-slate-800' : ''} ${
                            hp.isDragOver ? 'bg-teal-50/80 ring-1 ring-inset ring-teal-400' : ''
                          } ${col.thClassName || ''}`}
                        >
                          {col.label ? (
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
                <tbody className="divide-y divide-slate-100 text-xs">
                  {ledgerPrefs.sortedRows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/80">
                      {ledgerPrefs.orderedCols.map((col) => (
                        <td key={col.key} className={col.tdClassName || 'py-1.5 px-2'}>
                          {col.render(r)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: ÅRSBUDGET & PROGNOS */}
      {activeTab === 'budget' && (
        <div className="space-y-5">
          {canEdit && (
            <div className="flex justify-end">
              <button
                onClick={() => {
                  setBDrift(budget.driftBudgetSek);
                  setBInvest(budget.investBudgetSek);
                  setIsBudgetModalOpen(true);
                }}
                className="px-3.5 py-2 text-xs font-medium bg-white border border-slate-200 hover:border-teal-400 rounded-lg text-slate-800 cursor-pointer"
              >
                Justera tilldelad årsram ({year})
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Driftram {year}</h3>
                <span className="font-mono text-xs font-semibold text-sky-700 tabular-nums">
                  {totals.driftPct}% förbrukat
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    totals.driftPct > 100 ? 'bg-red-600' : 'bg-sky-600'
                  }`}
                  style={{ width: `${Math.min(100, totals.driftPct)}%` }}
                />
              </div>
              <div className="space-y-1.5 pt-2 text-xs border-t border-slate-100">
                <div className="flex justify-between">
                  <span className="text-slate-500">Tilldelad ram</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatSEK(budget.driftBudgetSek)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Upparbetat / beställt</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatSEK(totals.driftSpent)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Avvikelse mot ram</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      totals.driftDev > 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatSignedSEK(totals.driftDev)}
                  </span>
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900">Investeringsram {year}</h3>
                <span className="font-mono text-xs font-semibold text-indigo-700 tabular-nums">
                  {totals.investPct}% intecknat
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    totals.investPct > 100 ? 'bg-red-600' : 'bg-indigo-600'
                  }`}
                  style={{ width: `${Math.min(100, totals.investPct)}%` }}
                />
              </div>
              <div className="space-y-1.5 pt-2 text-xs border-t border-slate-100">
                <div className="flex justify-between">
                  <span className="text-slate-500">Tilldelad investeringsram</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatMkr(budget.investBudgetSek)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Projekt & nyinköp</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {formatMkr(totals.investSpent)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Avvikelse mot ram</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      totals.investDev > 0 ? 'text-red-700' : 'text-emerald-700'
                    }`}
                  >
                    {formatSignedSEK(totals.investDev)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Cost breakdown per property */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">Kostnadsfördelning per lokal</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                    <th className="py-2.5 px-5">Lokal</th>
                    <th className="py-2.5 px-5 text-right">Drift</th>
                    <th className="py-2.5 px-5 text-right">Investering</th>
                    <th className="py-2.5 px-5 text-right">Totalt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {totals.byProperty.map((row) => (
                    <tr key={row.key} className="hover:bg-slate-50/80">
                      <td className="py-3 px-5 font-medium text-slate-900">{row.name}</td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-slate-700">
                        {formatSEK(row.drift)}
                      </td>
                      <td className="py-3 px-5 text-right font-mono tabular-nums text-indigo-800">
                        {formatSEK(row.invest)}
                      </td>
                      <td className="py-3 px-5 text-right font-mono font-semibold tabular-nums text-slate-900">
                        {formatSEK(row.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: INVESTERINGSUNDERLAG */}
      {activeTab === 'investments' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <p className="text-xs text-slate-600">
              Sammanställning för förvaltningschef och ekonom: projekt samt enskilda nyinköp över{' '}
              {formatSEK(INVEST_LIMIT_SEK)}.
            </p>
            <div className="flex items-center gap-2 self-start sm:self-auto">
              <select
                value={propertyFilter}
                onChange={(e) => setPropertyFilter(e.target.value)}
                title="Filtrera investeringsunderlag per lokal"
                className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 cursor-pointer"
              >
                <option value="all">Alla lokaler ({properties.length})</option>
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <ViewModeToggle mode={investViewMode} onChange={setInvestViewMode} />
            </div>
          </div>
          {investViewMode === 'cards' ? (
            <div className="p-2.5 sm:p-3.5 grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-3.5">
              {investmentRows.map((r) => (
                <div key={r.id} className="ds-card p-3 sm:p-4 space-y-1.5 sm:space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-mono text-[11px] text-slate-500">
                        {r.nr} · Obj {r.objectNo}
                      </p>
                      <h3 className="text-sm font-bold text-slate-900 truncate">{r.kategori}</h3>
                      <p className="text-xs font-semibold text-teal-800 truncate">{r.lokal}</p>
                    </div>
                    <span className="text-xs font-medium text-slate-700 bg-slate-100 px-2 py-0.5 rounded shrink-0">
                      {r.status}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs tabular-nums">
                    <span className="font-mono text-slate-600">Slut {formatDate(r.endDate)}</span>
                    <span className="font-mono font-semibold text-slate-900">
                      {formatSEK(r.workedSek)} / {formatSEK(r.budgetSek)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                  <th className="py-1.5 px-2 hidden md:table-cell">Nr</th>
                  <th className="py-1.5 px-2 hidden lg:table-cell">Objektnr</th>
                  <th className="py-1.5 px-2 hidden sm:table-cell">Lokal</th>
                  <th className="py-1.5 px-2">Kategori / Åtgärd</th>
                  <th className="py-1.5 px-2 hidden sm:table-cell">Status</th>
                  <th className="py-1.5 px-2 text-right">Budget</th>
                  <th className="py-1.5 px-2 text-right hidden md:table-cell">Upparbetat</th>
                  <th className="py-1.5 px-2 text-right hidden lg:table-cell">Slutdatum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {investmentRows.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/80">
                    <td className="py-1.5 px-2 font-mono font-medium text-slate-800 hidden md:table-cell">{r.nr}</td>
                    <td className="py-1.5 px-2 font-mono text-slate-600 hidden lg:table-cell">{r.objectNo}</td>
                    <td className="py-1.5 px-2 text-slate-700 max-w-xs truncate hidden sm:table-cell">{r.lokal}</td>
                    <td className="py-1.5 px-2 font-medium text-slate-900 max-w-xs">
                      <p className="truncate">{r.kategori}</p>
                      <p className="sm:hidden text-[11px] font-normal text-slate-500 truncate mt-0.5">
                        {r.lokal} · {r.status}
                      </p>
                    </td>
                    <td className="py-1.5 px-2 text-slate-700 hidden sm:table-cell">{r.status}</td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      {formatSEK(r.budgetSek)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-700 hidden md:table-cell whitespace-nowrap">
                      {formatSEK(r.workedSek)}
                    </td>
                    <td className="py-1.5 px-2 text-right font-mono tabular-nums text-slate-600 hidden lg:table-cell whitespace-nowrap">
                      {formatDate(r.endDate)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </div>
      )}

      {/* TAB 4: LEVERANTÖRSREGISTER */}
      {activeTab === 'suppliers' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={supplierSearch}
                onChange={(e) => setSupplierSearch(e.target.value)}
                placeholder="Sök företag, avtalsområde, kontakt eller org.nr..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-slate-500 tabular-nums">
                Visar {visibleSuppliers.length} av {suppliers.length}
              </span>
              <button
                type="button"
                onClick={() => setShowArchivedSuppliers(!showArchivedSuppliers)}
                className="text-xs font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer"
              >
                {showArchivedSuppliers ? 'Dölj arkiverade' : 'Visa arkiverade'}
              </button>
              <ViewModeToggle mode={supplierViewMode} onChange={setSupplierViewMode} />
            </div>
          </div>

          {supplierViewMode === 'list' ? (
            <div className="ds-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                      <th className="py-1.5 px-2">Företag &amp; Avtalsområde</th>
                      <th className="py-1.5 px-2 hidden md:table-cell">Avtal / Org.nr</th>
                      <th className="py-1.5 px-2">Kontakt &amp; Telefon</th>
                      <th className="py-1.5 px-2 hidden sm:table-cell">E-post</th>
                      {canEdit && <th className="py-1.5 px-2 text-right">Åtgärd</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {visibleSuppliers.map((sup) => (
                      <tr
                        key={sup.id}
                        title={sup.notes || undefined}
                        className={`hover:bg-slate-50/80 ${sup.archived ? 'opacity-60' : ''}`}
                      >
                        <td className="py-1.5 px-2">
                          <p className="text-xs sm:text-sm font-bold text-slate-900">{sup.company}</p>
                          <p className="text-[11px] sm:text-xs font-semibold text-teal-800">{sup.scope}</p>
                        </td>
                        <td className="py-1.5 px-2 hidden md:table-cell text-slate-600">
                          <div className="flex items-center gap-1.5">
                            {sup.framework && <span className="font-medium text-slate-800">Ramavtal</span>}
                            {sup.orgNo && <span className="font-mono">{sup.orgNo}</span>}
                            {sup.archived && <span className="text-amber-700 font-medium">Arkiverad</span>}
                          </div>
                        </td>
                        <td className="py-1.5 px-2 text-slate-700">
                          <p className="font-medium text-slate-800">{sup.contactName}</p>
                          <p className="text-[11px] text-slate-500">{sup.phone}</p>
                        </td>
                        <td className="py-1.5 px-2 hidden sm:table-cell">
                          <div className="flex items-center gap-1.5">
                            <a
                              href={`mailto:${sup.email}`}
                              className="font-mono text-slate-600 hover:text-teal-700 hover:underline truncate max-w-[200px]"
                            >
                              {sup.email}
                            </a>
                            <IconActionButton action="copy"
                              type="button"
                              onClick={() => handleCopySupplierEmail(sup)}
                              title="Kopiera e-postadress"
                              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                            >
                              {copiedSupplierId === sup.id ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </IconActionButton>
                          </div>
                        </td>
                        {canEdit && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <IconActionButton action="edit"
                                type="button"
                                onClick={() => openEditSupplierModal(sup)}
                                title="Ändra leverantörens uppgifter"
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">Ändra</span>
                              </IconActionButton>
                              <IconActionButton action="reset"
                                type="button"
                                onClick={() => {
                                  if (sup.archived) {
                                    void onUpdateSupplier(sup.id, { archived: false });
                                  } else {
                                    setArchiveSupplierModal(sup);
                                  }
                                }}
                                title={sup.archived ? 'Återställ leverantör' : 'Arkivera leverantör'}
                                className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                              >
                                {sup.archived ? <RotateCcw className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                              </IconActionButton>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 sm:gap-4">
            {visibleSuppliers.map((sup) => (
              <div
                key={sup.id}
                className={`bg-white border border-slate-200 rounded-xl p-3 sm:p-4 space-y-2 ${
                  sup.archived ? 'opacity-60' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-slate-900 truncate">{sup.company}</h3>
                    <p className="text-xs font-semibold text-teal-800 mt-0.5">{sup.scope}</p>
                    <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                      {sup.framework && <span className="font-medium text-slate-700">Ramavtal</span>}
                      {sup.orgNo && (
                        <>
                          {sup.framework && <span>·</span>}
                          <span className="font-mono">{sup.orgNo}</span>
                        </>
                      )}
                      {sup.archived && (
                        <>
                          <span>·</span>
                          <span className="text-amber-700 font-medium">Arkiverad</span>
                        </>
                      )}
                    </div>
                  </div>

                  {canEdit && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <IconActionButton action="edit"
                        type="button"
                        onClick={() => openEditSupplierModal(sup)}
                        title="Ändra leverantörens uppgifter"
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Ändra</span>
                      </IconActionButton>
                      <IconActionButton action="reset"
                        type="button"
                        onClick={() => {
                          if (sup.archived) {
                            void onUpdateSupplier(sup.id, { archived: false });
                          } else {
                            setArchiveSupplierModal(sup);
                          }
                        }}
                        title={sup.archived ? 'Återställ leverantör' : 'Arkivera leverantör'}
                        className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium border border-slate-200 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                      >
                        {sup.archived ? (
                          <>
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Återställ</span>
                          </>
                        ) : (
                          <>
                            <Archive className="w-3.5 h-3.5" />
                            <span>Arkivera</span>
                          </>
                        )}
                      </IconActionButton>
                    </div>
                  )}
                </div>

                <div className="text-xs text-slate-600 pt-2 border-t border-slate-100 space-y-1">
                  {(sup.contactName || sup.phone) && (
                    <p>
                      Kontakt:{' '}
                      {sup.contactName && <strong className="text-slate-800">{sup.contactName}</strong>}
                      {sup.contactName && sup.phone ? ' · ' : ''}
                      {sup.phone || null}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <a
                      href={`mailto:${sup.email}`}
                      className="inline-flex items-center gap-1 font-mono text-slate-600 hover:text-teal-700 hover:underline truncate"
                    >
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{sup.email}</span>
                    </a>
                    <IconActionButton action="copy"
                      type="button"
                      onClick={() => handleCopySupplierEmail(sup)}
                      title="Kopiera e-postadress"
                      className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer shrink-0"
                    >
                      {copiedSupplierId === sup.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </IconActionButton>
                  </div>
                  {sup.notes && <p className="text-slate-500 italic">{sup.notes}</p>}
                </div>
              </div>
            ))}
          </div>
          )}
        </div>
      )}

      {/* Shared purchase dialog: create or edit one direct order. */}
      {isAddPurchaseOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          role="dialog" aria-modal="true" aria-labelledby="purchase-dialog-title"
          onClick={() => !purchaseSaving && setIsAddPurchaseOpen(false)}
        >
          <div
            className="ds-modal-panel ds-form-dialog max-w-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-[var(--ds-border)] flex items-center justify-between shrink-0">
              <h3 id="purchase-dialog-title" className="text-base font-bold">{editingPurchase ? 'Redigera beställning' : 'Ny beställning'}</h3>
              <IconActionButton action="close" type="button" title="Stäng" aria-label="Stäng" data-tooltip="Stäng" disabled={purchaseSaving}
                onClick={() => setIsAddPurchaseOpen(false)}
                className="ds-btn-secondary ds-icon-btn cursor-pointer"
              >
                <X aria-hidden="true" className="w-4 h-4" />
              </IconActionButton>
            </div>
            <form onSubmit={handleSavePurchase} className="overflow-y-auto p-5 space-y-3">
              {purchaseError && <p role="alert" className="text-xs" style={{ color: 'var(--ds-danger)' }}>{purchaseError}</p>}
              {editingPurchase && (editingPurchase.projectId || editingPurchase.occupancyId || editingPurchase.refId) && (
                <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>Kopplingen till källan ändras inte här.</p>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Datum</label>
                  <input
                    type="date"
                    required
                    value={pDate}
                    onChange={(e) => setPDate(e.target.value)}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Lokal</label>
                  <select
                    value={pPropertyId}
                    disabled={Boolean(editingPurchase?.projectId || editingPurchase?.occupancyId || editingPurchase?.refId)}
                    onChange={(e) => { setPPropertyId(e.target.value); setPKstl(''); }}
                    className="ds-input"
                  >
                    <option value="">Förvaltningsgemensamt</option>
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="block text-xs font-medium">Kostnadsställe (KST)
                <input value={pKstl} onChange={(e) => setPKstl(e.target.value)} list="purchase-kst-options" className="ds-input mt-1" autoComplete="off" />
                <datalist id="purchase-kst-options">
                  {purchaseKstOptions.map((item) => <option key={item.code} value={item.code} label={item.name} />)}
                </datalist>
              </label>

              <div>
                <label className="block text-xs font-medium mb-1">
                  Vad beställs *
                </label>
                <input
                  type="text"
                  required
                  value={pWhat}
                  onChange={(e) => setPWhat(e.target.value)}
                  placeholder="T.ex. Ny diskmaskin avdelning 2 eller reparation dörrautomatik"
                  className="ds-input"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Belopp (kr) *
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    required
                    value={pAmount}
                    onChange={(e) => setPAmount(Number(e.target.value))}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">Leverantör</label>
                  <input
                    type="text"
                    value={pSupplier}
                    onChange={(e) => setPSupplier(e.target.value)}
                    className="ds-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block text-xs font-medium">Beställare
                  <input value={pOrderedBy} onChange={(e) => setPOrderedBy(e.target.value)} className="ds-input mt-1" />
                </label>
                {editingPurchase && (
                  <label className="block text-xs font-medium">Status
                    <select value={pStatus} onChange={(e) => setPStatus(e.target.value as PurchaseStatus)} className="ds-input mt-1">
                      {PURCHASE_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
                    </select>
                  </label>
                )}
              </div>
              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pIsNew}
                    onChange={(e) => setPIsNew(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>Nyinköp (ny utrustning/maskin)</span>
                </label>
                <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={pSingleInvoice}
                    onChange={(e) => setPSingleInvoice(e.target.checked)}
                    className="rounded border-slate-300 text-teal-700"
                  />
                  <span>På en faktura</span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1">
                  Klassning (automatisk eller manuell)
                </label>
                <select
                  value={pManualCat}
                  onChange={(e) => setPManualCat(e.target.value as '' | PurchaseCategory)}
                  className="ds-input"
                >
                  <option value="">Automatiskt enligt 25 000 kr-regeln</option>
                  <option value="drift">Driftkostnad (ändrat för hand)</option>
                  <option value="invest">Investering (ändrat för hand)</option>
                </select>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
                <p className="font-semibold text-slate-800">
                  Klassas som:{' '}
                  <span
                    className={
                      livePreviewCategory === 'invest' ? 'text-indigo-700' : 'text-sky-700'
                    }
                  >
                    {livePreviewCategory === 'invest' ? 'Investering' : 'Driftkostnad'}
                  </span>
                </p>
                <p className="text-slate-600 mt-0.5">{livePreviewReason}</p>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="submit" disabled={purchaseSaving}
                  className="ds-btn-primary cursor-pointer disabled:opacity-60"
                >
                  {purchaseSaving ? 'Sparar…' : editingPurchase ? 'Spara' : 'Lägg till'}
                </button>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}

      {/* Edit Annual Budget Modal */}
      {isBudgetModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setIsBudgetModalOpen(false)}
        >
          <div
            className="ds-modal-panel ds-form-dialog max-w-sm w-full overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Tilldelad ram {year}</h3>
              <IconActionButton action="close"
                onClick={() => setIsBudgetModalOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>
            <form onSubmit={handleSaveBudget} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Driftbudget (kr)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bDrift}
                  onChange={(e) => setBDrift(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Investeringsbudget (kr)
                </label>
                <input
                  type="number"
                  min={0}
                  value={bInvest}
                  onChange={(e) => setBInvest(Number(e.target.value))}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="submit"
                  className="ds-btn-primary cursor-pointer"
                >
                  Spara
                </button>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}

      {/* Add / Edit Supplier Modal */}
      {isAddSupplierOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setIsAddSupplierOpen(false)}
        >
          <div
            className="ds-modal-panel ds-form-dialog max-w-md w-full overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingSupplier ? 'Ändra leverantör' : 'Ny leverantör'}
              </h3>
              <IconActionButton action="close"
                type="button"
                onClick={() => setIsAddSupplierOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Stäng"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>
            <form onSubmit={handleSaveSupplierSubmit} className="p-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Företag *</label>
                  <input
                    type="text"
                    required
                    value={sCompany}
                    onChange={(e) => setSCompany(e.target.value)}
                    placeholder="T.ex. Bravida Sverige AB"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Org.nr</label>
                  <input
                    type="text"
                    value={sOrgNo}
                    onChange={(e) => setSOrgNo(e.target.value)}
                    placeholder="556xxx-xxxx"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Avtalsområde</label>
                <input
                  type="text"
                  value={sScope}
                  onChange={(e) => setSScope(e.target.value)}
                  placeholder="T.ex. El, passage och larm"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kontaktperson
                  </label>
                  <input
                    type="text"
                    value={sContact}
                    onChange={(e) => setSContact(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Telefon</label>
                  <input
                    type="text"
                    value={sPhone}
                    onChange={(e) => setSPhone(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">E-post</label>
                <input
                  type="email"
                  value={sEmail}
                  onChange={(e) => setSEmail(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Anteckningar (valfritt)
                </label>
                <input
                  type="text"
                  value={sNotes}
                  onChange={(e) => setSNotes(e.target.value)}
                  placeholder="T.ex. Jourtelefon, inställelsetid eller avtalsnr"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sFramework}
                  onChange={(e) => setSFramework(e.target.checked)}
                />
                <span>Upphandlad ramavtalsleverantör</span>
              </label>
              <div className="flex justify-end pt-2 border-t border-slate-100">
                <button
                  type="submit"
                  className="ds-btn-primary cursor-pointer"
                >
                  Spara
                </button>
              </div>
            </form>
          </div>
        </div>
        , document.body
      )}

      {/* Enkel bekräftelse vid arkivering av leverantör */}
      <ArchiveConfirmModal
        isOpen={Boolean(archiveSupplierModal)}
        title="Arkivera leverantör"
        description={
          archiveSupplierModal ? (
            <>
              Är du säker på att du vill arkivera leverantören{' '}
              <strong>{archiveSupplierModal.company}</strong>? Du kan återställa leverantören från arkivet när som helst.
            </>
          ) : null
        }
        confirmLabel="Arkivera leverantör"
        requireKeyword={false}
        onClose={() => setArchiveSupplierModal(null)}
        onConfirm={async () => {
          if (!archiveSupplierModal) return;
          await onUpdateSupplier(archiveSupplierModal.id, { archived: true });
        }}
      />
    </div>
  );
};


// KST lagras som kstl; historiska värden skrivs inte över av registerförslag.


