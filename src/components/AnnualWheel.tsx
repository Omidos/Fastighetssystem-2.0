import { LinkedReminderButton } from './LinkedReminderButton.tsx';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as XLSX from 'xlsx';
import {
  PlannedAction,
  PlannedActionStatus,
  Project,
  Property,
} from '../types/index.ts';
import { PLAN_CATEGORIES } from '../utils/fastighetDomain.ts';
import { useUserPrefs } from '../utils/userPrefsContext.tsx';
import {
  buildWheelCsvExport,
  EXCEL_VBA_MACRO_CODE,
  importedWheelYear,
  mapLiveProjectsToWheelItems,
  summarizeWheelSchedule,
  wheelActionMonths,
  QUARTER_MONTHS,
  SAMPLE_WHEEL_2026_ITEMS,
  transformExcelRowsToWheelItems,
  WHEEL_MONTH_NAMES,
  WHEEL_MONTH_SHORT,
  WHEEL_PORTFOLIO_STORAGE_KEY,
  WheelKluster,
  WheelPortfolioItem,
} from '../utils/annualWheelPortfolio.ts';
import {
  BudgetVsCalcBarChart,
  KlusterDonutChart,
  MonthlyLoadBarChart,
  TopHandlersBarChart,
} from './AnnualWheelCharts.tsx';
import {
  AlertTriangle,
  ArrowUpDown,
  Building2,
  Calculator,
  Calendar,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Coins,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Flame,
  FolderKanban,
  Grid,
  KeyRound,
  LayoutDashboard,
  List,
  ListChecks,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Trash2,
  Upload,
  Wrench,
  X,
} from 'lucide-react';

interface AnnualWheelProps {
  year: number;
  onYearChange: (year: number) => void;
  actions: PlannedAction[];
  properties: Property[];
  projects?: Project[];
  onSelectProject?: (projectId: string) => void;
  canEdit?: boolean;
  canCreateWorkOrder?: boolean;
  openCreateInitially?: boolean;
  onConsumeCreateFlag?: () => void;
  onCreateAction: (data: Omit<PlannedAction, 'id'>) => Promise<void>;
  onUpdateAction: (id: string, updates: Partial<PlannedAction>) => Promise<void>;
  onCreateWorkOrderFromAction: (id: string) => Promise<void>;
  onSetActionReminder?: (action:PlannedAction)=>void;
  actionReminderOf?: (id:string)=>string|null|undefined;
  reminderFocus?: {id:string;stamp:number};
  onExportAnnualReport?: (year: number) => void | Promise<void>;
}

type WheelTab = 'dashboard' | 'projects' | 'matrix' | 'passage';
type SortKey = 'id' | 'namn' | 'prio' | 'kluster' | 'ansvarig' | 'budget_tkr' | 'invest_tkr';

const MONTH_COLORS = [
  '#0ea5e9',
  '#0284c7',
  '#0d9488',
  '#10b981',
  '#22c55e',
  '#84cc16',
  '#eab308',
  '#f59e0b',
  '#f97316',
  '#ef4444',
  '#6366f1',
  '#3b82f6',
];

const QUARTERS = [
  { q: 1 as const, label: 'Q1', range: 'Jan–Mar', bg: '#e0f2fe', fg: '#0369a1' },
  { q: 2 as const, label: 'Q2', range: 'Apr–Jun', bg: '#dcfce7', fg: '#15803d' },
  { q: 3 as const, label: 'Q3', range: 'Jul–Sep', bg: '#fef3c7', fg: '#b45309' },
  { q: 4 as const, label: 'Q4', range: 'Okt–Dec', bg: '#e0e7ff', fg: '#4338ca' },
];

function polarArc(r0: number, r1: number, a0: number, a1: number): string {
  const pt = (r: number, a: number) => [r * Math.cos(a), r * Math.sin(a)];
  const [x0, y0] = pt(r1, a0);
  const [x1, y1] = pt(r1, a1);
  const [x2, y2] = pt(r0, a1);
  const [x3, y3] = pt(r0, a0);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  return `M${x0.toFixed(1)},${y0.toFixed(1)} A${r1},${r1} 0 ${large},1 ${x1.toFixed(
    1
  )},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} A${r0},${r0} 0 ${large},0 ${x3.toFixed(
    1
  )},${y3.toFixed(1)} Z`;
}

function loadImportedPortfolio(): WheelPortfolioItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(WHEEL_PORTFOLIO_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((item) => ({
      ...item,
      source: 'imported' as const,
      months: Array.isArray(item.months) ? item.months : [],
    }));
  } catch {
    return [];
  }
}

function saveImportedPortfolio(items: WheelPortfolioItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(WHEEL_PORTFOLIO_STORAGE_KEY, JSON.stringify(items));
  } catch {
    // Ignore quota errors
  }
}

function klusterBadgeClasses(kluster: WheelKluster): string {
  if (kluster === 'Passage') return 'bg-blue-50 text-blue-700 border-blue-200';
  if (kluster === 'Brand') return 'bg-rose-50 text-rose-700 border-rose-200';
  if (kluster === 'LS1') return 'bg-amber-50 text-amber-800 border-amber-200';
  if (kluster === 'LS2') return 'bg-purple-50 text-purple-700 border-purple-200';
  return 'bg-slate-100 text-slate-700 border-slate-200';
}

export const AnnualWheel: React.FC<AnnualWheelProps> = ({
  year,
  onYearChange,
  actions,
  properties,
  projects = [],
  onSelectProject,
  canEdit = true,
  canCreateWorkOrder = canEdit,
  openCreateInitially,
  onConsumeCreateFlag,
  onCreateAction,
  onUpdateAction,
  onCreateWorkOrderFromAction,
  onSetActionReminder,actionReminderOf,reminderFocus,
  onExportAnnualReport,
}) => {
  const { userId, profile, updateProfilePrefs } = useUserPrefs();
  const savedWheelMode = profile?.viewModes?.['annual-wheel'];
  const resolvedWheelMode: 'list' | 'matrix' =
    savedWheelMode === 'matrix' || savedWheelMode === 'list' ? savedWheelMode : 'list';

  // Active sub-tab inside Årshjul
  const [activeTab, setActiveTab] = useState<WheelTab>('dashboard');
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4 | null>(null);
  const [viewMode, setViewModeState] = useState<'list' | 'matrix'>(resolvedWheelMode);

  // Imported / manual Årshjul portfolio rows (persisted in localStorage)
  const [allImportedItems, setImportedItems] = useState<WheelPortfolioItem[]>(loadImportedPortfolio);
  const importedItems = useMemo(() => allImportedItems.filter(item => importedWheelYear(item) === year), [allImportedItems, year]);

  // Global portfolio filters
  const [searchQuery, setSearchQuery] = useState('');
  const [klusterFilter, setKlusterFilter] = useState<'ALL' | WheelKluster>('ALL');
  const [ansvarigFilter, setAnsvarigFilter] = useState('ALL');
  const [prioFilter, setPrioFilter] = useState<'ALL' | '1' | '2' | '3' | 'NONE'>('ALL');
  const [typFilter, setTypFilter] = useState<'ALL' | 'Investering' | 'Drift'>('ALL');

  // Table sorting & pagination (Projektdatabas)
  const [sortCol, setSortCol] = useState<SortKey>('id');
  const [sortAsc, setSortAsc] = useState(true);
  const [pageSize, setPageSize] = useState(25);
  const [currentPage, setCurrentPage] = useState(1);

  // Toast feedback
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const showToast = (msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 3200);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setViewModeState(resolvedWheelMode);
  }, [userId, resolvedWheelMode]);

  const setViewMode = (next: 'list' | 'matrix') => {
    setViewModeState(next);
    updateProfilePrefs({ viewModes: { 'annual-wheel': next } });
  };

  // Existing Create Planned Action modal
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [month, setMonth] = useState(() => new Date().getMonth() + 1);
  const [category, setCategory] = useState<string>(PLAN_CATEGORIES[0]);
  const [propertyId, setPropertyId] = useState('');
  const [projectId, setProjectId] = useState('');
  const [responsible, setResponsible] = useState('Passagesamordnare');
  const [autoWo, setAutoWo] = useState(true);
  const [recurring, setRecurring] = useState(true);

  // New Wheel Portfolio Project modal
  const [isNewProjOpen, setIsNewProjOpen] = useState(false);
  const [newProjNamn, setNewProjNamn] = useState('');
  const [newProjAdress, setNewProjAdress] = useState('');
  const [newProjVad, setNewProjVad] = useState('');
  const [newProjKluster, setNewProjKluster] = useState<WheelKluster>('Passage');
  const [newProjAnsvarig, setNewProjAnsvarig] = useState('');
  const [newProjPrio, setNewProjPrio] = useState<1 | 2 | 3>(1);
  const [newProjTyp, setNewProjTyp] = useState<'Investering' | 'Drift'>('Investering');
  const [newProjInvest, setNewProjInvest] = useState('');
  const [newProjBudget, setNewProjBudget] = useState('');
  const [newProjMonths, setNewProjMonths] = useState<string[]>([]);

  // Excel / CSV Import modal
  const [isImportOpen, setIsImportOpen] = useState(false);
  const [importWorkbook, setImportWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [importFileName, setImportFileName] = useState('');
  const [importSheetName, setImportSheetName] = useState('');
  const [stagedItems, setStagedItems] = useState<WheelPortfolioItem[]>([]);
  const [importMode, setImportMode] = useState<'replace' | 'append'>('replace');
  const [importError, setImportError] = useState('');
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Detail modal and Confirm Clear modal
  const [detailItem, setDetailItem] = useState<WheelPortfolioItem | null>(null);
  const [creatingWorkOrder, setCreatingWorkOrder] = useState<string | null>(null);
  const [isConfirmClearOpen, setIsConfirmClearOpen] = useState(false);

  const onConsumeCreateFlagRef = useRef(onConsumeCreateFlag);
  onConsumeCreateFlagRef.current = onConsumeCreateFlag;

  useEffect(() => {
    if (openCreateInitially) {
      if (canEdit) setIsAddOpen(true);
      onConsumeCreateFlagRef.current?.();
    }
  }, [openCreateInitially, canEdit]);

  // Escape handler for modals
  useEffect(() => {
    const anyOpen =
      isAddOpen ||
      isNewProjOpen ||
      isImportOpen ||
      Boolean(detailItem) ||
      isConfirmClearOpen;
    if (!anyOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isConfirmClearOpen) setIsConfirmClearOpen(false);
      else if (detailItem) setDetailItem(null);
      else if (isImportOpen) setIsImportOpen(false);
      else if (isNewProjOpen) setIsNewProjOpen(false);
      else if (isAddOpen) setIsAddOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isAddOpen, isNewProjOpen, isImportOpen, detailItem, isConfirmClearOpen]);

  const propMap = useMemo(() => new Map(properties.map((p) => [p.id, p])), [properties]);
  const projectMap = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const today = new Date();
  const todayMonth = today.getMonth() + 1;
  const todayYear = today.getFullYear();

  // Combine live app projects + imported/manual wheel portfolio items
  const liveWheelItems = useMemo(
    () => mapLiveProjectsToWheelItems(projects, properties, year),
    [projects, properties, year]
  );

  const allPortfolioItems = useMemo(
    () => [...importedItems, ...liveWheelItems],
    [importedItems, liveWheelItems]
  );

  // Unique ansvariga for dropdown
  const ansvarigOptions = useMemo(() => {
    const set = new Set<string>();
    allPortfolioItems.forEach((p) => {
      const clean = (p.ansvarig || '').trim();
      if (clean && clean !== 'Ej tilldelad') {
        clean
          .split(/[,/&]+/)
          .map((n) => n.trim())
          .filter(Boolean)
          .forEach((n) => set.add(n));
      }
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'sv'));
  }, [allPortfolioItems]);

  // Filtered portfolio items
  const filteredPortfolio = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const selMonthName = selectedMonth !== null ? WHEEL_MONTH_NAMES[selectedMonth - 1] : null;
    const qMonths = selectedQuarter !== null ? QUARTER_MONTHS[selectedQuarter] : null;

    return allPortfolioItems.filter((p) => {
      if (klusterFilter !== 'ALL' && p.kluster !== klusterFilter) return false;
      if (ansvarigFilter !== 'ALL') {
        if (!p.ansvarig.toLowerCase().includes(ansvarigFilter.toLowerCase())) return false;
      }
      if (prioFilter !== 'ALL') {
        if (prioFilter === 'NONE') {
          if (p.prio !== null) return false;
        } else if (String(p.prio) !== prioFilter) {
          return false;
        }
      }
      if (typFilter !== 'ALL' && p.typ !== typFilter) return false;
      if (selMonthName && !p.months.includes(selMonthName)) return false;
      if (qMonths && !p.months.some((m) => qMonths.includes(m))) return false;
      if (q) {
        const hay =
          `${p.id} ${p.namn} ${p.adress} ${p.verksamhet} ${p.vad} ${p.kommentar} ${p.sanela} ${p.ansvarig} ${p.kluster}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    allPortfolioItems,
    klusterFilter,
    ansvarigFilter,
    prioFilter,
    typFilter,
    selectedMonth,
    selectedQuarter,
    searchQuery,
  ]);

  // Reset page when filter changes
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    klusterFilter,
    ansvarigFilter,
    prioFilter,
    typFilter,
    selectedMonth,
    selectedQuarter,
  ]);

  // Search and year apply consistently to controls in the wheel and in the list.
  const actionsForWheel = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return actions.filter((a) => {
      if (a.year !== year || !wheelActionMonths(a).length) return false;
      if (q) {
        const propName = a.propertyId ? propMap.get(a.propertyId)?.name || '' : '';
        const hay = `${a.title} ${a.category} ${a.responsible} ${propName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [actions, year, searchQuery, propMap]);
  const visibleActions = useMemo(() => actionsForWheel.filter(action => wheelActionMonths(action).some(month =>
    (selectedMonth === null || month === selectedMonth) &&
    (selectedQuarter === null || Math.ceil(month / 3) === selectedQuarter)
  )), [actionsForWheel, selectedMonth, selectedQuarter]);

  const appliedReminderFocus=useRef<number | undefined>(undefined);
  useEffect(()=>{
    if(!reminderFocus||appliedReminderFocus.current===reminderFocus.stamp)return;
    const target=actions.find(a=>a.id===reminderFocus.id && a.year===year);
    if(!target)return;
    appliedReminderFocus.current=reminderFocus.stamp;
    setActiveTab('dashboard');setViewModeState('list');
    setSearchQuery('');setSelectedQuarter(null);setSelectedMonth(wheelActionMonths(target)[0] ?? null);
    const timer=window.setTimeout(()=>document.getElementById(`annual-action-${target.id}`)?.scrollIntoView({block:'center'}),140);
    return ()=>window.clearTimeout(timer);
  },[reminderFocus,actions,year]);

  // Portfolio items filtered by non-month filters (so wheel slices show full year distribution for active Kluster/Ansvarig/etc.)
  const portfolioWithoutMonthFilter = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPortfolioItems.filter((p) => {
      if (klusterFilter !== 'ALL' && p.kluster !== klusterFilter) return false;
      if (ansvarigFilter !== 'ALL' && !p.ansvarig.toLowerCase().includes(ansvarigFilter.toLowerCase())) {
        return false;
      }
      if (prioFilter !== 'ALL') {
        if (prioFilter === 'NONE') {
          if (p.prio !== null) return false;
        } else if (String(p.prio) !== prioFilter) return false;
      }
      if (typFilter !== 'ALL' && p.typ !== typFilter) return false;
      if (q) {
        const hay =
          `${p.id} ${p.namn} ${p.adress} ${p.verksamhet} ${p.vad} ${p.kommentar} ${p.sanela} ${p.ansvarig} ${p.kluster}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allPortfolioItems, klusterFilter, ansvarigFilter, prioFilter, typFilter, searchQuery]);

  const schedule = useMemo(
    () => summarizeWheelSchedule(portfolioWithoutMonthFilter, actionsForWheel, year),
    [portfolioWithoutMonthFilter, actionsForWheel, year],
  );
  const actionMonthCounts = schedule.months.map(m => m.actions);
  const wheelVisibleTotal = selectedMonth !== null ?
    schedule.months[selectedMonth - 1].projects + schedule.months[selectedMonth - 1].actions :
    selectedQuarter !== null ? schedule.quarters[selectedQuarter - 1] : schedule.total;

  // Kluster counts across full portfolio
  const klusterCounts = useMemo(
    () => ({
      ALL: allPortfolioItems.length,
      Passage: allPortfolioItems.filter((p) => p.kluster === 'Passage').length,
      Brand: allPortfolioItems.filter((p) => p.kluster === 'Brand').length,
      LS1: allPortfolioItems.filter((p) => p.kluster === 'LS1').length,
      LS2: allPortfolioItems.filter((p) => p.kluster === 'LS2').length,
      Ospecificerat: allPortfolioItems.filter((p) => p.kluster === 'Ospecificerat').length,
    }),
    [allPortfolioItems]
  );

  // 6 KPI summaries
  const kpis = useMemo(() => {
    const total = filteredPortfolio.length;
    const scheduled = filteredPortfolio.filter((p) => p.months.length > 0).length;
    const prio1 = filteredPortfolio.filter((p) => p.prio === 1).length;
    const budgetTkr = filteredPortfolio.reduce((s, p) => s + (p.budget_tkr || 0), 0);
    const investTkr = filteredPortfolio.reduce((s, p) => s + (p.invest_tkr || 0), 0);
    const driftTkr = filteredPortfolio.reduce((s, p) => s + (p.drift_tkr || 0), 0);
    const passageItems = filteredPortfolio.filter((p) => p.kluster === 'Passage');
    const passageBudget = passageItems.reduce((s, p) => s + (p.budget_tkr || 0), 0);
    const brandItems = filteredPortfolio.filter((p) => p.kluster === 'Brand');
    const brandBudget = brandItems.reduce((s, p) => s + (p.budget_tkr || 0), 0);
    const brandInvest = brandItems.reduce((s, p) => s + (p.invest_tkr || 0), 0);
    const diffMkr = (investTkr - budgetTkr) / 1000;

    return {
      total,
      scheduled,
      prio1,
      budgetTkr,
      investTkr,
      driftTkr,
      diffMkr,
      passageCount: passageItems.length,
      passageBudget,
      brandCount: brandItems.length,
      brandBudget,
      brandInvest,
    };
  }, [filteredPortfolio]);

  // Sorted & paginated portfolio for Projektdatabas
  const sortedPortfolio = useMemo(() => {
    return [...filteredPortfolio].sort((a, b) => {
      const va = a[sortCol] ?? '';
      const vb = b[sortCol] ?? '';
      if (typeof va === 'number' && typeof vb === 'number') {
        return sortAsc ? va - vb : vb - va;
      }
      return sortAsc
        ? String(va).localeCompare(String(vb), 'sv', { numeric: true })
        : String(vb).localeCompare(String(va), 'sv', { numeric: true });
    });
  }, [filteredPortfolio, sortCol, sortAsc]);

  const totalPages = Math.max(1, Math.ceil(sortedPortfolio.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pagedPortfolio = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return sortedPortfolio.slice(start, start + pageSize);
  }, [sortedPortfolio, safePage, pageSize]);

  const toggleSort = (col: SortKey) => {
    if (sortCol === col) {
      setSortAsc((prev) => !prev);
    } else {
      setSortCol(col);
      setSortAsc(true);
    }
  };

  // Handlers for existing PlannedActions
  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await onCreateAction({
      year,
      month,
      title: title.trim(),
      category,
      propertyId: propertyId || '',
      projectId: projectId || null,
      linkType: projectId ? 'project' : undefined,
      responsible: responsible.trim() || 'Lokalsamordnare',
      status: 'Planerad',
      autoWo,
      recurring,
    });
    setIsAddOpen(false);
    setTitle('');
    setProjectId('');
    showToast('Ny kontroll tillagd i årshjulet.');
  };

  const createWorkOrder = async (id: string) => {
    if (creatingWorkOrder) return;
    setCreatingWorkOrder(id);
    try {
      await onCreateWorkOrderFromAction(id);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Kunde inte skapa ärende från årshjulet.');
    } finally {
      setCreatingWorkOrder(null);
    }
  };

  const toggleStatus = async (a: PlannedAction) => {
    if (!canEdit) return;
    const next: PlannedActionStatus = a.status === 'Klar' ? 'Planerad' : 'Klar';
    await onUpdateAction(a.id, { status: next });
  };

  const yearForSheet = (name: string) => /^(?:19|20)\d{2}$/.test(name.trim()) ? Number(name.trim()) : year;

  // Excel / CSV Import handlers
  const parseSheetFromWorkbook = (wb: XLSX.WorkBook, sheetName: string) => {
    const ws = wb.Sheets[sheetName];
    if (!ws) {
      setStagedItems([]);
      return;
    }
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    const parsed = transformExcelRowsToWheelItems(rawRows, yearForSheet(sheetName));
    setStagedItems(parsed);
  };

  const processImportFile = (file: File) => {
    setImportError('');
    setImportFileName(file.name);
    const reader = new FileReader();
    reader.onload = (ev) => {
      try {
        const buf = ev.target?.result;
        if (!buf) throw new Error('Filen var tom.');
        const data = new Uint8Array(buf as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        if (!wb.SheetNames.length) throw new Error('Hittade inga kalkylblad i filen.');
        setImportWorkbook(wb);
        const preferred =
          wb.SheetNames.find((s) => s === String(year)) ||
          wb.SheetNames[0];
        setImportSheetName(preferred);
        parseSheetFromWorkbook(wb, preferred);
      } catch (err) {
        setImportError(
          `Kunde inte läsa filen: ${err instanceof Error ? err.message : 'okänt fel'}`
        );
        setImportWorkbook(null);
        setStagedItems([]);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  const handleConfirmImport = () => {
    if (stagedItems.length === 0) return;
    const targetYear = yearForSheet(importSheetName);
    const previous = importMode === 'replace' ? allImportedItems.filter(item => importedWheelYear(item) !== targetYear) : allImportedItems;
    const next = [...previous, ...stagedItems];
    setImportedItems(next);
    saveImportedPortfolio(next);
    setIsImportOpen(false);
    setImportWorkbook(null);
    setStagedItems([]);
    setImportFileName('');
    onYearChange(targetYear);
    resetPeriod();
    showToast(`Importerade ${stagedItems.length} projekt till årshjulet ${targetYear}.`);
  };

  const handleLoadSample2026 = () => {
    const sample = SAMPLE_WHEEL_2026_ITEMS.filter(item => !allImportedItems.some(row => row.id === item.id && importedWheelYear(row) === 2026));
    const next = [...allImportedItems, ...sample.map(item => ({ ...item, year: 2026 }))];
    setImportedItems(next);
    if (sample.length) saveImportedPortfolio(next);
    onYearChange(2026);
    resetPeriod();
    setIsImportOpen(false);
    showToast(sample.length ? `Laddade ${sample.length} exempelprojekt för 2026.` : 'Exemplet för 2026 finns redan.');
  };

  const handleClearImported = () => {
    const next = allImportedItems.filter(item => importedWheelYear(item) !== year);
    setImportedItems(next);
    saveImportedPortfolio(next);
    setIsConfirmClearOpen(false);
    showToast(`Importerade rader för ${year} har tömts.`);
  };

  const handleCreatePortfolioProject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjNamn.trim() || !newProjVad.trim()) return;
    const calcNum = Number(newProjInvest) || 0;
    const budNum = Number(newProjBudget) || 0;
    const nextLocalNumber = importedItems.reduce((highest, it) => Math.max(highest, Number(/^P-(\d+)$/.exec(it.id)?.[1]) || 0), 100);
    const newId = `P-${nextLocalNumber + 1}`;
    const item: WheelPortfolioItem = {
      id: newId,
      rad: importedItems.length + 2,
      verksamhet: 'Fastighet',
      namn: newProjNamn.trim(),
      adress: newProjAdress.trim(),
      vad: newProjVad.trim(),
      kommentar: 'Manuellt registrerat i Årshjul',
      sanela: '',
      typ: newProjTyp,
      prio: newProjPrio,
      kluster: newProjKluster,
      ansvarig: newProjAnsvarig.trim() || 'Ej tilldelad',
      drift_tkr: newProjTyp === 'Drift' ? calcNum : 0,
      invest_tkr: newProjTyp === 'Investering' ? calcNum : 0,
      budget_tkr: budNum,
      months: [...newProjMonths],
      klart: false,
      source: 'imported',
      year,
    };
    const next = [item, ...allImportedItems];
    setImportedItems(next);
    saveImportedPortfolio(next);
    setIsNewProjOpen(false);
    setNewProjNamn('');
    setNewProjAdress('');
    setNewProjVad('');
    setNewProjInvest('');
    setNewProjBudget('');
    setNewProjMonths([]);
    showToast(`Projekt ${newId} (${item.namn}) registrerades i årshjulet.`);
  };

  const handleToggleImportedKlart = (id: string) => {
    const next = allImportedItems.map(it => it.id === id && importedWheelYear(it) === year ? { ...it, klart: !it.klart } : it);
    setImportedItems(next);
    saveImportedPortfolio(next);
  };

  const handleExportCsv = () => {
    if (filteredPortfolio.length === 0) {
      showToast('Inga projekt i filtret att exportera.');
      return;
    }
    const csv = buildWheelCsvExport(filteredPortfolio, year);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Arshjul_${year}_Export_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Exporterade ${filteredPortfolio.length} rader till CSV.`);
  };

  const handleCopyVba = async () => {
    try {
      await navigator.clipboard.writeText(EXCEL_VBA_MACRO_CODE);
      showToast('VBA-koden kopierades till urklipp.');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = EXCEL_VBA_MACRO_CODE;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      showToast('VBA-koden kopierades till urklipp.');
    }
  };

  const resetPeriod = () => {
    setSelectedMonth(null);
    setSelectedQuarter(null);
  };
  const changeYear = (next: number) => {
    resetPeriod();
    onYearChange(next);
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setKlusterFilter('ALL');
    setAnsvarigFilter('ALL');
    setPrioFilter('ALL');
    setTypFilter('ALL');
    setSelectedMonth(null);
    setSelectedQuarter(null);
    showToast('Alla filter har återställts.');
  };

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    klusterFilter !== 'ALL' ||
    ansvarigFilter !== 'ALL' ||
    prioFilter !== 'ALL' ||
    typFilter !== 'ALL' ||
    selectedMonth !== null ||
    selectedQuarter !== null;

  const R0 = 76;
  const R1 = 158;
  const RQ0 = 166;
  const RQ1 = 202;

  return (
    <div className="space-y-5">
      {/* Header & Action Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--ds-ink-strong)' }}>
            Årshjul &amp; Projekthantering
          </h1>
          <span
            title="Låst Polar-SVG-design. Klicka på en månad eller ett kvartal i hjulet för att filtrera kontroller och projekt."
            className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-800 bg-teal-50 border border-teal-200 px-2 py-0.5 rounded"
          >
            <Lock className="w-3 h-3" />
            <span>{year}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Year Switcher */}
          <div className="inline-flex items-center border border-slate-200 rounded-lg bg-white">
            <button
              type="button"
              onClick={() => changeYear(year - 1)}
              title="Föregående år"
              className="p-2 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="Föregående år"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-mono text-xs font-semibold text-slate-900 tabular-nums">
              {year}
            </span>
            <button
              type="button"
              onClick={() => changeYear(year + 1)}
              title="Nästa år"
              className="p-2 text-slate-600 hover:text-slate-900 cursor-pointer"
              aria-label="Nästa år"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Excel/CSV Import */}
          <button
            type="button"
            onClick={() => {
              setImportError('');
              setIsImportOpen(true);
            }}
            title="Importera Excel (.xlsx, .xls) eller CSV-fil direkt till årshjulet"
            className="ds-btn-secondary text-xs cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-indigo-600" />
            <span>Importera Excel/CSV</span>
          </button>

          {/* Manual wheel project */}
          <button
            type="button"
            onClick={() => setIsNewProjOpen(true)}
            title="Registrera nytt projekt eller åtgärd i årshjulsportföljen"
            className="ds-btn-secondary text-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-600" />
            <span>Nytt i årshjul</span>
          </button>

          {/* Export CSV */}
          <button
            type="button"
            onClick={handleExportCsv}
            title="Exportera filtrerad projektlista till CSV (Excel)"
            className="ds-btn-secondary text-xs cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span className="hidden sm:inline">CSV</span>
          </button>

          {/* Clear Imported Data */}
          {importedItems.length > 0 && (
            <PurgeOnly><button
              type="button"
              onClick={() => setIsConfirmClearOpen(true)}
              title="Töm importerad årshjulsdata (påverkar ej skarpa projekt i Projektmodulen)"
              className="ds-btn-secondary text-xs text-rose-700 hover:bg-rose-50 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button></PurgeOnly>
          )}

          {/* Existing Årsrapport PDF */}
          {onExportAnnualReport && (
            <button
              type="button"
              onClick={() => void onExportAnnualReport(year)}
              title={`Exportera sammanställd årsrapport för ${year} (projekt, årshjul och ekonomi) till PDF`}
              className="ds-btn-secondary text-xs cursor-pointer"
            >
              <FileText className="w-3.5 h-3.5 text-teal-700" />
              <span>Årsrapport PDF</span>
            </button>
          )}

          {/* Existing New Planned Action */}
          {canEdit && (
            <button
              type="button"
              onClick={() => setIsAddOpen(true)}
              title="Lägg till en ny planerad kontroll eller underhållsåtgärd i årshjulet"
              className="ds-btn-primary text-xs cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ny kontroll</span>
            </button>
          )}
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="ds-segmented">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="ds-segmented-btn cursor-pointer"
            data-active={activeTab === 'dashboard' ? 'true' : 'false'}
          >
            <LayoutDashboard className="w-3.5 h-3.5" />
            <span>Dashboard &amp; Årshjul</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('projects')}
            className="ds-segmented-btn cursor-pointer"
            data-active={activeTab === 'projects' ? 'true' : 'false'}
          >
            <ListChecks className="w-3.5 h-3.5" />
            <span>Projektdatabas</span>
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-slate-200/80 text-slate-700">
              {filteredPortfolio.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('matrix')}
            className="ds-segmented-btn cursor-pointer"
            data-active={activeTab === 'matrix' ? 'true' : 'false'}
          >
            <CalendarDays className="w-3.5 h-3.5" />
            <span>Månadsmatris</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('passage')}
            className="ds-segmented-btn cursor-pointer"
            data-active={activeTab === 'passage' ? 'true' : 'false'}
          >
            <Shield className="w-3.5 h-3.5" />
            <span>Passage &amp; Brand Fokus</span>
          </button>
        </div>

        {importedItems.length === 0 && (
          <button
            type="button"
            onClick={handleLoadSample2026}
            className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50/70 text-indigo-800 hover:bg-indigo-100 cursor-pointer"
          >
            <Database className="w-3.5 h-3.5" />
            <span>Ladda 2026 exempelmall</span>
          </button>
        )}
      </div>

      {/* Global Filter Bar */}
      <section className="ds-panel p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Search + cluster filter */}
          <div className="flex flex-1 flex-wrap items-center gap-2.5">
            <div className="relative min-w-[220px] flex-1 max-w-sm">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Sök fastighet, adress, åtgärd eller person..."
                className="ds-input pl-8 pr-8 text-xs"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Rensa sökning"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs">
              <span className="font-semibold" style={{ color: 'var(--ds-muted)' }}>Kluster</span>
              <select
                value={klusterFilter}
                onChange={(e) => setKlusterFilter(e.target.value as 'ALL' | WheelKluster)}
                className="ds-input text-xs py-1.5 w-auto"
              >
                <option value="ALL">Alla ({klusterCounts.ALL})</option>
                <option value="Passage">Passage ({klusterCounts.Passage})</option>
                <option value="Brand">Brand ({klusterCounts.Brand})</option>
                <option value="LS1">LS1 ({klusterCounts.LS1})</option>
                <option value="LS2">LS2 ({klusterCounts.LS2})</option>
                {(klusterCounts.Ospecificerat > 0 || klusterFilter === 'Ospecificerat') && (
                  <option value="Ospecificerat">Ospecificerat ({klusterCounts.Ospecificerat})</option>
                )}
              </select>
            </label>
          </div>

          {/* Dropdown filters */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={ansvarigFilter}
              onChange={(e) => setAnsvarigFilter(e.target.value)}
              className="ds-input text-xs py-1.5 w-auto"
              aria-label="Filtrera på ansvarig"
            >
              <option value="ALL">Alla Ansvariga</option>
              {ansvarigOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <select
              value={prioFilter}
              onChange={(e) => setPrioFilter(e.target.value as 'ALL' | '1' | '2' | '3' | 'NONE')}
              className="ds-input text-xs py-1.5 w-auto"
              aria-label="Filtrera på prioritet"
            >
              <option value="ALL">Alla Prio</option>
              <option value="1">Prio 1 (Högst)</option>
              <option value="2">Prio 2</option>
              <option value="3">Prio 3</option>
              <option value="NONE">Ej specificerad</option>
            </select>

            <select
              value={typFilter}
              onChange={(e) => setTypFilter(e.target.value as 'ALL' | 'Investering' | 'Drift')}
              className="ds-input text-xs py-1.5 w-auto"
              aria-label="Filtrera på typ"
            >
              <option value="ALL">Alla Typer</option>
              <option value="Investering">Endast Investering</option>
              <option value="Drift">Endast Drift</option>
            </select>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                title="Återställ alla filter"
                className="ds-btn-secondary px-2.5 py-1.5 text-xs cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {(selectedMonth !== null || selectedQuarter !== null) && (
          <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between text-xs text-teal-800 bg-teal-50/70 px-3 py-1.5 rounded-lg">
            <span>
              Filtrerar på period:{' '}
              <strong>
                {selectedMonth !== null
                  ? `${WHEEL_MONTH_NAMES[selectedMonth - 1]} ${year}`
                  : `Kvartal ${selectedQuarter} (${QUARTERS[(selectedQuarter || 1) - 1].range})`}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => {
                setSelectedMonth(null);
                setSelectedQuarter(null);
              }}
              className="font-semibold underline hover:text-teal-950 cursor-pointer"
            >
              Visa hela året
            </button>
          </div>
        )}
      </section>

      {/* 6 KPI Summary Cards */}
      <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Projekt
            </span>
            <FolderKanban className="w-4 h-4 text-indigo-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl font-extrabold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
              {kpis.total}
            </span>
            <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>st</span>
          </div>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            <strong className="text-indigo-600 tabular-nums">{kpis.scheduled}</strong> tidsatta i hjulet
          </p>
        </div>

        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Prio 1 Kritiska
            </span>
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl font-extrabold tabular-nums text-rose-600">{kpis.prio1}</span>
            <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>st</span>
          </div>
          <p className="text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            Högsta prioritet {year}
          </p>
        </div>

        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Budget Inv.
            </span>
            <Coins className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl font-extrabold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
              {(kpis.budgetTkr / 1000).toFixed(1)}
            </span>
            <span className="text-xs font-medium" style={{ color: 'var(--ds-muted)' }}>Mkr</span>
          </div>
          <p className="text-[11px] mt-0.5 text-emerald-700 font-medium tabular-nums">
            {kpis.budgetTkr.toLocaleString('sv-SE')} tkr allokerat
          </p>
        </div>

        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Kalkyl Inv.
            </span>
            <Calculator className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl font-extrabold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
              {(kpis.investTkr / 1000).toFixed(1)}
            </span>
            <span className="text-xs font-medium" style={{ color: 'var(--ds-muted)' }}>Mkr</span>
          </div>
          <p
            className={`text-[11px] mt-0.5 font-medium tabular-nums ${
              kpis.diffMkr > 0 ? 'text-amber-600' : 'text-emerald-700'
            }`}
          >
            Diff: {kpis.diffMkr >= 0 ? '+' : ''}
            {kpis.diffMkr.toFixed(1)} Mkr
          </p>
        </div>

        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Kalkyl Drift
            </span>
            <Wrench className="w-4 h-4 text-purple-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl font-extrabold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
              {(kpis.driftTkr / 1000).toFixed(1)}
            </span>
            <span className="text-xs font-medium" style={{ color: 'var(--ds-muted)' }}>Mkr</span>
          </div>
          <p className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {kpis.driftTkr.toLocaleString('sv-SE')} tkr uppskattat
          </p>
        </div>

        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Passage / Larm
            </span>
            <Shield className="w-4 h-4 text-sky-600 shrink-0" />
          </div>
          <div className="flex items-baseline gap-1 mt-1">
            <span className="text-xl font-extrabold tabular-nums text-sky-600">
              {kpis.passageCount}
            </span>
            <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>st</span>
          </div>
          <p className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {(kpis.passageBudget / 1000).toFixed(1)} Mkr budget
          </p>
        </div>
      </section>

      {/* TAB 1: DASHBOARD & ÅRSHJUL */}
      {activeTab === 'dashboard' && (
        <div className="space-y-5">
          {/* Top Grid: Locked Polar-SVG Wheel + Monthly Load Chart */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Interactive Polar SVG Wheel */}
            <div className="lg:col-span-5 ds-panel p-5 flex flex-col items-center justify-between">
              <svg
                viewBox="-215 -215 430 430"
                className="w-full max-w-[350px] select-none"
                role="img"
                aria-label={`Årshjul ${year}`}
              >
                {/* Quarter outer rings */}
                {QUARTERS.map((qItem, qIdx) => {
                  const a0 = -Math.PI / 2 + qIdx * (Math.PI / 2) + 0.015;
                  const a1 = -Math.PI / 2 + (qIdx + 1) * (Math.PI / 2) - 0.015;
                  const isSelected = selectedQuarter === qItem.q;
                  const mid = (a0 + a1) / 2;
                  const lx = Math.cos(mid) * ((RQ0 + RQ1) / 2);
                  const ly = Math.sin(mid) * ((RQ0 + RQ1) / 2);
                  return (
                    <g
                      key={qItem.q}
                      onClick={() => {
                        setSelectedQuarter(isSelected ? null : qItem.q);
                        setSelectedMonth(null);
                      }}
                      className="cursor-pointer"
                    >
                      <path
                        d={polarArc(RQ0, RQ1, a0, a1)}
                        fill={isSelected ? qItem.fg : qItem.bg}
                        stroke={qItem.fg}
                        strokeOpacity={0.3}
                      />
                      <text
                        x={lx}
                        y={ly}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={isSelected ? '#ffffff' : qItem.fg}
                        fontSize="11"
                        fontWeight="700"
                      >
                        {qItem.label}
                      </text>
                    </g>
                  );
                })}

                {/* 12 Month Slices */}
                {WHEEL_MONTH_SHORT.map((mLabel, idx) => {
                  const mNum = idx + 1;
                  const mName = WHEEL_MONTH_NAMES[idx];
                  const a0 = -Math.PI / 2 + (idx * 2 * Math.PI) / 12 + 0.015;
                  const a1 = -Math.PI / 2 + ((idx + 1) * 2 * Math.PI) / 12 - 0.015;
                  const mid = (a0 + a1) / 2;
                  const lx = Math.cos(mid) * 130;
                  const ly = Math.sin(mid) * 130;
                  const cx = Math.cos(mid) * 98;
                  const cy = Math.sin(mid) * 98;
                  const { projects: projCount, actions: actCount, done: actDone } = schedule.months[idx];
                  const totalSliceCount = actCount + projCount;
                  const isSel = selectedMonth === mNum;
                  const dimmed =
                    (selectedMonth !== null && !isSel) ||
                    (selectedQuarter !== null && Math.ceil(mNum / 3) !== selectedQuarter);

                  return (
                    <g
                      key={mLabel}
                      onClick={() => {
                        setSelectedMonth(isSel ? null : mNum);
                        setSelectedQuarter(null);
                      }}
                      className="cursor-pointer transition-opacity"
                      opacity={dimmed ? 0.32 : 1}
                    >
                      <title>{`${mName}: ${projCount} projekt, ${actCount} kontroller`}</title>
                      <path
                        d={polarArc(R0, R1, a0, a1)}
                        fill={MONTH_COLORS[idx]}
                        stroke={isSel ? '#0f172a' : '#ffffff'}
                        strokeWidth={isSel ? 2.5 : 1}
                      />
                      {year === todayYear && mNum === todayMonth && (
                        <path d={polarArc(R1 - 6, R1, a0, a1)} fill="#0f172a" opacity={0.6} />
                      )}
                      <text
                        x={lx}
                        y={ly}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill="#ffffff"
                        fontSize="11"
                        fontWeight="700"
                      >
                        {mLabel}
                      </text>
                      {totalSliceCount > 0 && (
                        <>
                          <circle cx={cx} cy={cy} r="10.5" fill="#ffffff" fillOpacity={0.95} />
                          <text
                            x={cx}
                            y={cy + 0.5}
                            textAnchor="middle"
                            dominantBaseline="middle"
                            fill={
                              projCount === 0 && actCount > 0 && actDone === actCount
                                ? '#047857'
                                : '#0f172a'
                            }
                            fontSize="9.5"
                            fontWeight="700"
                          >
                            {totalSliceCount}
                          </text>
                        </>
                      )}
                    </g>
                  );
                })}

                {/* Center Reset Circle */}
                <g
                  onClick={() => {
                    setSelectedMonth(null);
                    setSelectedQuarter(null);
                  }}
                  className="cursor-pointer"
                >
                  <circle
                    r={R0 - 6}
                    fill="var(--ds-surface)"
                    stroke="var(--ds-border)"
                    strokeWidth="5"
                  />
                  <text
                    y="-16"
                    textAnchor="middle"
                    fontSize="10"
                    fontWeight="700"
                    fill="var(--ds-muted)"
                    letterSpacing="1"
                  >
                    ÅRSHJUL
                  </text>
                  <text
                    y="6"
                    textAnchor="middle"
                    fontSize="18"
                    fontWeight="800"
                    fill="var(--ds-ink-strong)"
                  >
                    {selectedMonth !== null
                      ? WHEEL_MONTH_SHORT[selectedMonth - 1].toUpperCase()
                      : selectedQuarter !== null
                      ? `Q${selectedQuarter}`
                      : year}
                  </text>
                  <text y="25" textAnchor="middle" fontSize="9" fontWeight="600" fill="var(--ds-accent)">
                    {wheelVisibleTotal} POSTER
                  </text>
                </g>
              </svg>

              <p className="mt-2 text-xs text-center text-[var(--ds-muted)]">Tidsatta projekt och kontroller</p>

              {/* Quarter Summary Buttons */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full mt-4">
                {QUARTERS.map((qItem) => {
                  const isSel = selectedQuarter === qItem.q;
                  return (
                    <button
                      key={qItem.q}
                      type="button"
                      onClick={() => {
                        setSelectedQuarter(isSel ? null : qItem.q);
                        setSelectedMonth(null);
                      }}
                      className={`p-2 rounded-lg border text-center transition-colors cursor-pointer ${
                        isSel
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <p className="text-xs font-bold">{qItem.label}</p>
                      <p className={`text-[11px] ${isSel ? 'text-teal-100' : 'text-slate-500'}`}>
                        {qItem.range}
                      </p>
                      <p className="text-[11px] font-mono mt-0.5 tabular-nums">
                        {schedule.quarters[qItem.q - 1]} st
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Monthly Load Bar Chart */}
            <div className="lg:col-span-7">
              <MonthlyLoadBarChart
                items={portfolioWithoutMonthFilter}
                actionMonthCounts={actionMonthCounts}
                selectedMonth={selectedMonth}
                onSelectMonth={(mNum) => {
                  setSelectedMonth((prev) => (prev === mNum ? null : mNum));
                  setSelectedQuarter(null);
                }}
              />
            </div>
          </div>

          {/* 3-Column Analytics Row */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <KlusterDonutChart
              items={filteredPortfolio}
              onSelectKluster={(k) =>
                setKlusterFilter((prev) => (prev === k ? 'ALL' : k))
              }
            />
            <BudgetVsCalcBarChart items={filteredPortfolio} />
            <TopHandlersBarChart
              items={filteredPortfolio}
              onSelectHandler={(name) =>
                setAnsvarigFilter((prev) => (prev === name ? 'ALL' : name))
              }
            />
          </div>

          {/* Existing Planerade kontroller & åtgärder (preserved 100%) */}
          <div className="ds-panel overflow-hidden">
            <div
              className="px-5 py-3.5 border-b flex flex-wrap items-center justify-between gap-2"
              style={{ borderColor: 'var(--ds-border)' }}
            >
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                  Planerade kontroller &amp; åtgärder –{' '}
                  {selectedMonth
                    ? `${WHEEL_MONTH_NAMES[selectedMonth - 1]} ${year}`
                    : selectedQuarter
                    ? `Kvartal ${selectedQuarter} (${year})`
                    : `Hela ${year}`}
                </h2>
                <span className="text-xs font-mono text-slate-500">
                  ({visibleActions.length} st)
                </span>
              </div>

              <div className="ds-segmented">
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  data-active={viewMode === 'list' ? 'true' : 'false'}
                  className="ds-segmented-btn cursor-pointer"
                >
                  <List className="w-3.5 h-3.5" />
                  <span>Lista</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('matrix')}
                  data-active={viewMode === 'matrix' ? 'true' : 'false'}
                  className="ds-segmented-btn cursor-pointer"
                >
                  <Grid className="w-3.5 h-3.5" />
                  <span>Kategorimatris</span>
                </button>
              </div>
            </div>

            {viewMode === 'matrix' ? (
              <div className="p-4 overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="py-2 pr-3">Kategori</th>
                      {WHEEL_MONTH_SHORT.map((m, idx) => (
                        <th
                          key={m}
                          className={`py-2 px-1.5 text-center ${
                            year === todayYear && idx + 1 === todayMonth
                              ? 'text-teal-700 font-bold'
                              : ''
                          }`}
                        >
                          {m}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {PLAN_CATEGORIES.map((cat) => (
                      <tr key={cat}>
                        <td className="py-2.5 pr-3 font-medium text-slate-800 whitespace-nowrap">
                          {cat}
                        </td>
                        {WHEEL_MONTH_SHORT.map((_, idx) => {
                          const mNum = idx + 1;
                          const hits = visibleActions.filter(a => a.category === cat && wheelActionMonths(a).includes(mNum) &&
                            (selectedMonth === null || selectedMonth === mNum) &&
                            (selectedQuarter === null || selectedQuarter === Math.ceil(mNum / 3)));
                          return (
                            <td key={mNum} className="py-2.5 px-1.5 text-center">
                              <div className="flex items-center justify-center gap-1">
                                {hits.map((h) => (
                                  <button
                                    key={h.id}
                                    type="button"
                                    disabled={!canEdit}
                                    onClick={() => void toggleStatus(h)}
                                    title={`${h.title} (${h.status})${canEdit ? ' – klicka för att ändra status' : ''}`}
                                    className={`ds-no-touch-min w-3 h-3 rounded-full cursor-pointer disabled:cursor-default ${
                                      h.status === 'Klar'
                                        ? 'bg-emerald-600'
                                        : h.status === 'Pågår'
                                        ? 'bg-amber-500'
                                        : 'bg-sky-600'
                                    }`}
                                  />
                                ))}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : visibleActions.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                <Calendar className="w-7 h-7 text-slate-300 mx-auto mb-1.5" />
                Inga kontroller planerade i vald period.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {visibleActions.map((act) => {
                  const prop = act.propertyId ? propMap.get(act.propertyId) : undefined;
                  return (
                    <div
                      key={act.id} id={`annual-action-${act.id}`}
                      className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-50/70"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => void toggleStatus(act)}
                          className={`mt-0.5 w-5 h-5 rounded border flex items-center justify-center shrink-0 cursor-pointer disabled:cursor-default ${
                            act.status === 'Klar'
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-300 bg-white hover:border-teal-600'
                          }`}
                          title={canEdit ? 'Markera som klar/planerad' : act.status}
                        >
                          {act.status === 'Klar' && <Check className="w-3.5 h-3.5" />}
                        </button>

                        <div className="min-w-0" title={`Ansvarig: ${act.responsible}`}>
                          <p
                            className={`text-sm font-bold ${
                              act.status === 'Klar'
                                ? 'line-through text-slate-400'
                                : 'text-slate-900'
                            }`}
                          >
                            {act.title}
                          </p>
                          <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="font-medium text-teal-800">
                              {prop ? prop.name : 'Alla lokaler'}
                            </span>
                            <span>·</span>
                            <span>{wheelActionMonths(act).map(m => WHEEL_MONTH_NAMES[m - 1]).join(', ')}</span>
                            <span>·</span>
                            <span>{act.category}</span>
                            {act.projectId && projectMap.get(act.projectId) && (
                              <>
                                <span>·</span>
                                <button
                                  type="button"
                                  onClick={() => onSelectProject?.(act.projectId!)}
                                  className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
                                  style={{ color: 'var(--ds-accent)' }}
                                >
                                  <FolderKanban className="w-3 h-3" />
                                  <span>{projectMap.get(act.projectId)!.name}</span>
                                </button>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {onSetActionReminder&&<LinkedReminderButton iconOnly when={actionReminderOf?.(act.id)}
                          onClick={()=>onSetActionReminder(act)}/>}

                        {act.woId ? (
                          <span className="text-xs font-medium text-emerald-700 whitespace-nowrap">
                            Ärende skapat
                          </span>
                        ) : canEdit && canCreateWorkOrder ? (
                          <button
                            type="button"
                            disabled={!prop || Boolean(prop.archived) || creatingWorkOrder !== null}
                            onClick={() => void createWorkOrder(act.id)}
                            className="ds-btn-secondary text-xs whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
                            title={!prop || prop.archived ? 'Välj en aktiv lokal för kontrollen innan ett ärende kan skapas' : 'Skapa ett ärende på den här lokalen'}
                          >
                            <Wrench className="w-3 h-3" aria-hidden="true" />
                            <span>{creatingWorkOrder === act.id ? 'Skapar…' : !prop || prop.archived ? 'Kräver aktiv lokal' : 'Skapa ärende'}</span>
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: PROJEKTDATABAS */}
      {activeTab === 'projects' && (
        <div className="space-y-4">
          <div className="ds-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                Projektdatabas
              </h2>
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-800 border border-teal-200 tabular-nums">
                Visar {filteredPortfolio.length} av {allPortfolioItems.length}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <select
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value) || 25);
                  setCurrentPage(1);
                }}
                className="ds-input text-xs py-1.5 w-auto"
              >
                <option value={15}>15 per sida</option>
                <option value={25}>25 per sida</option>
                <option value={50}>50 per sida</option>
                <option value={100}>100 per sida</option>
                <option value={9999}>Alla</option>
              </select>
              <button
                type="button"
                onClick={handleExportCsv}
                className="ds-btn-secondary text-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Exportera CSV</span>
              </button>
            </div>
          </div>

          <div className="ds-panel overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr
                    className="border-b text-[11px] uppercase tracking-wider"
                    style={{
                      backgroundColor: 'var(--ds-surface-2)',
                      borderColor: 'var(--ds-border)',
                      color: 'var(--ds-muted)',
                    }}
                  >
                    {(
                      [
                        { key: 'id', label: 'ID', align: 'left' },
                        { key: 'namn', label: 'Fastighet / Verksamhet', align: 'left' },
                      ] as const
                    ).map((col) => (
                      <th
                        key={col.key}
                        onClick={() => toggleSort(col.key)}
                        className="py-3 px-4 font-semibold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                      >
                        <span className="inline-flex items-center gap-1">
                          {col.label}
                          <ArrowUpDown className="w-3 h-3 opacity-50" />
                        </span>
                      </th>
                    ))}
                    <th className="py-3 px-4 font-semibold">Vad ska göras (Åtgärd)</th>
                    <th
                      onClick={() => toggleSort('prio')}
                      className="py-3 px-3 font-semibold text-center cursor-pointer whitespace-nowrap"
                    >
                      Prio
                    </th>
                    <th
                      onClick={() => toggleSort('kluster')}
                      className="py-3 px-3 font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Kluster
                    </th>
                    <th
                      onClick={() => toggleSort('ansvarig')}
                      className="py-3 px-3 font-semibold cursor-pointer whitespace-nowrap"
                    >
                      Ansvarig
                    </th>
                    <th
                      onClick={() => toggleSort('budget_tkr')}
                      className="py-3 px-3 font-semibold text-right cursor-pointer whitespace-nowrap"
                    >
                      Budget (tkr)
                    </th>
                    <th
                      onClick={() => toggleSort('invest_tkr')}
                      className="py-3 px-3 font-semibold text-right cursor-pointer whitespace-nowrap"
                    >
                      Kalkyl (tkr)
                    </th>
                    <th className="py-3 px-3 font-semibold text-center whitespace-nowrap">
                      Månader
                    </th>
                    <th className="py-3 px-3 font-semibold text-center">Status</th>
                    <th className="py-3 px-3 font-semibold text-center">Detalj</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {pagedPortfolio.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-12 text-center text-slate-500">
                        <p className="text-sm font-semibold mb-1">Inga projekt matchar filtret</p>
                        <p className="text-xs text-slate-400 mb-3">
                          Importera en Excel/CSV-fil, registrera manuellt eller ladda 2026-exempelmallen.
                        </p>
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => setIsImportOpen(true)}
                            className="ds-btn-primary text-xs cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Importera Excel</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleLoadSample2026}
                            className="ds-btn-secondary text-xs cursor-pointer"
                          >
                            Ladda 2026 exempelmall
                          </button>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    pagedPortfolio.map((p) => (
                      <tr
                        key={`${p.source}-${p.id}`}
                        onClick={() => setDetailItem(p)}
                        className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                          {p.id}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900 truncate max-w-[190px]">
                            {p.namn}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[190px]">
                            {p.adress || p.verksamhet}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-slate-700">
                          <div className="line-clamp-2 max-w-xs">{p.vad}</div>
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          {p.prio === 1 ? (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-200">
                              Prio 1
                            </span>
                          ) : p.prio === 2 ? (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 border border-amber-200">
                              Prio 2
                            </span>
                          ) : p.prio === 3 ? (
                            <span className="inline-flex px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-700">
                              Prio 3
                            </span>
                          ) : (
                            <span className="text-slate-300">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-semibold border ${klusterBadgeClasses(
                              p.kluster
                            )}`}
                          >
                            {p.kluster}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-700 whitespace-nowrap">
                          {p.ansvarig}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            p.budget_tkr > 0 ? 'text-emerald-700' : 'text-slate-400'
                          }`}
                        >
                          {p.budget_tkr > 0 ? p.budget_tkr.toLocaleString('sv-SE') : '-'}
                        </td>
                        <td
                          className={`py-2.5 px-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            p.invest_tkr > 0 ? 'text-blue-700' : 'text-slate-400'
                          }`}
                        >
                          {p.invest_tkr > 0 ? p.invest_tkr.toLocaleString('sv-SE') : '-'}
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          {p.months.length > 0 ? (
                            <div className="flex flex-wrap justify-center gap-0.5 max-w-[140px] mx-auto">
                              {p.months.slice(0, 4).map((m) => (
                                <span
                                  key={m}
                                  className="px-1.5 py-0.5 text-[9px] font-semibold rounded bg-slate-100 text-slate-700 border border-slate-200"
                                >
                                  {m.slice(0, 3)}
                                </span>
                              ))}
                              {p.months.length > 4 && (
                                <span className="text-[9px] text-slate-500">
                                  +{p.months.length - 4}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-[10px] text-slate-400 italic">Ej tidsatt</span>
                          )}
                        </td>
                        <td
                          className="py-2.5 px-3 text-center whitespace-nowrap"
                          onClick={(e) => {
                            if (p.source === 'imported') {
                              e.stopPropagation();
                              handleToggleImportedKlart(p.id);
                            }
                          }}
                        >
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                              p.klart
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                            title={
                              p.source === 'imported' ? 'Klicka för att växla Klar/Planerad' : undefined
                            }
                          >
                            {p.klart && <Check className="w-2.5 h-2.5" />}
                            {p.klart ? 'Klar' : 'Planerad'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {p.liveProjectId && onSelectProject && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onSelectProject(p.liveProjectId!);
                                }}
                                title="Öppna skarpt projekt i Projektmodulen"
                                className="p-1.5 rounded-lg text-teal-700 hover:bg-teal-50 cursor-pointer"
                              >
                                <FolderKanban className="w-3.5 h-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDetailItem(p);
                              }}
                              title="Visa fullständig information"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {sortedPortfolio.length > 0 && (
              <div
                className="px-4 py-3 border-t flex flex-col sm:flex-row items-center justify-between gap-2 text-xs"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  borderColor: 'var(--ds-border)',
                  color: 'var(--ds-muted)',
                }}
              >
                <span className="tabular-nums">
                  Visar {(safePage - 1) * pageSize + 1} –{' '}
                  {Math.min(safePage * pageSize, sortedPortfolio.length)} av{' '}
                  {sortedPortfolio.length} projekt
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                    className="px-2 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-2.5 font-mono text-xs font-semibold tabular-nums">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                    className="px-2 py-1 rounded border border-slate-200 bg-white disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MÅNADSMATRIS */}
      {activeTab === 'matrix' && (
        <div className="space-y-4">
          <div className="ds-panel p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                Månadsmatris – Schemalagda projekt {year}
              </h2>
              <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                Översikt över vilka månader respektive projekt har planerade aktiviteter
              </p>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-medium bg-emerald-100 text-emerald-800 self-start sm:self-auto">
              <Check className="w-3 h-3" />
              <span>Aktivitet inplanerad</span>
            </span>
          </div>

          <div className="ds-panel overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse min-w-[920px]">
              <thead className="bg-slate-900 text-white font-semibold text-[11px]">
                <tr>
                  <th className="py-3 px-4 w-64 sticky left-0 bg-slate-900 z-10 border-r border-slate-800">
                    Fastighet / Åtgärd
                  </th>
                  <th className="py-3 px-2 w-20 text-center border-r border-slate-800">Kluster</th>
                  <th className="py-3 px-2 w-24 text-center border-r border-slate-800">Ansvarig</th>
                  {WHEEL_MONTH_SHORT.map((mShort, idx) => {
                    const qBg =
                      idx < 3
                        ? 'bg-indigo-950/60'
                        : idx < 6
                        ? 'bg-emerald-950/60'
                        : idx < 9
                        ? 'bg-amber-950/60'
                        : 'bg-rose-950/60';
                    return (
                      <th
                        key={mShort}
                        className={`py-3 px-2 text-center border-r border-slate-800 last:border-r-0 ${qBg}`}
                      >
                        {mShort}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPortfolio.filter((p) => p.months.length > 0).length === 0 ? (
                  <tr>
                    <td colSpan={15} className="py-12 text-center text-slate-400">
                      Inga tidsatta projekt i nuvarande urval.
                    </td>
                  </tr>
                ) : (
                  filteredPortfolio
                    .filter((p) => p.months.length > 0)
                    .slice(0, 120)
                    .map((p) => (
                      <tr
                        key={`mat-${p.source}-${p.id}`}
                        onClick={() => setDetailItem(p)}
                        className="hover:bg-slate-50/70 cursor-pointer"
                      >
                        <td className="py-2 px-4 sticky left-0 bg-white border-r border-slate-200">
                          <div className="truncate max-w-[230px] font-semibold text-slate-900">
                            {p.namn}
                          </div>
                          <div className="text-[10px] text-slate-400 truncate max-w-[230px]">
                            {p.vad}
                          </div>
                        </td>
                        <td className="py-2 px-2 text-center border-r border-slate-100">
                          <span
                            className={`inline-flex px-1.5 py-0.5 rounded text-[10px] font-semibold border ${klusterBadgeClasses(
                              p.kluster
                            )}`}
                          >
                            {p.kluster}
                          </span>
                        </td>
                        <td className="py-2 px-2 text-center border-r border-slate-100 text-slate-600 whitespace-nowrap">
                          {p.ansvarig}
                        </td>
                        {WHEEL_MONTH_NAMES.map((mName) => {
                          const active = p.months.includes(mName);
                          return (
                            <td
                              key={mName}
                              className={`py-2 px-1 text-center border-r border-slate-100 last:border-r-0 ${
                                active ? 'bg-emerald-50/70' : 'text-slate-200'
                              }`}
                            >
                              {active ? (
                                <span className="inline-flex w-5 h-5 items-center justify-center rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                                  ✓
                                </span>
                              ) : (
                                '-'
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: PASSAGE & BRAND FOKUS */}
      {activeTab === 'passage' && (
        <div className="space-y-5">
          {/* Executive Banner */}
          <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white p-6 rounded-2xl shadow-sm">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  <span className="px-2.5 py-0.5 rounded-md bg-sky-500/20 text-sky-300 border border-sky-400/30 text-[11px] font-bold uppercase tracking-wider">
                    Säkerhet &amp; Behörighet
                  </span>
                  <span className="text-xs text-slate-300">
                    Ansvariga: <strong>Passage &amp; Brand</strong>
                  </span>
                </div>
                <h2 className="text-lg font-bold">
                  Passage- &amp; Brandlarmsportföljen {year}
                </h2>
                <p className="text-xs text-slate-300 max-w-2xl mt-1">
                  Nyckelfria system, tagglås, porttelefoner, SOS-kopplingar, utrymningsplaner och
                  centralbyten över vård- och omsorgsboenden och ordinärt boende.
                </p>
              </div>
              <div className="flex items-center gap-4 bg-white/10 px-4 py-3 rounded-xl border border-white/10 text-center shrink-0">
                <div className="pr-4 border-r border-white/15">
                  <div className="text-xl font-extrabold text-sky-300 tabular-nums">
                    {kpis.passageCount} st
                  </div>
                  <div className="text-[11px] text-slate-300">Passage {year}</div>
                </div>
                <div className="pr-4 border-r border-white/15">
                  <div className="text-xl font-extrabold text-emerald-300 tabular-nums">
                    {kpis.passageBudget.toLocaleString('sv-SE')} tkr
                  </div>
                  <div className="text-[11px] text-slate-300">Passage Budget</div>
                </div>
                <div>
                  <div className="text-xl font-extrabold text-rose-300 tabular-nums">
                    {kpis.brandCount} st
                  </div>
                  <div className="text-[11px] text-slate-300">Brand {year}</div>
                </div>
              </div>
            </div>
          </div>

          {/* Passage Project Cards */}
          <div>
            <h3 className="text-sm font-bold mb-3 flex items-center gap-2" style={{ color: 'var(--ds-ink-strong)' }}>
              <KeyRound className="w-4 h-4 text-blue-600" />
              <span>Passage- &amp; Larmprojekt ({kpis.passageCount})</span>
            </h3>
            {filteredPortfolio.filter((p) => p.kluster === 'Passage').length === 0 ? (
              <div className="ds-panel p-8 text-center text-xs text-slate-500">
                Inga passageprojekt i nuvarande urval.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredPortfolio
                  .filter((p) => p.kluster === 'Passage')
                  .map((p) => (
                    <div
                      key={`pass-${p.source}-${p.id}`}
                      className="ds-panel p-4 flex flex-col justify-between gap-3 hover:border-blue-300 transition"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200">
                            <KeyRound className="w-2.5 h-2.5" />
                            Passage &amp; Larm
                          </span>
                          <span className="text-xs font-mono font-bold text-slate-400">{p.id}</span>
                        </div>
                        <h4 className="text-sm font-bold text-slate-900">{p.namn}</h4>
                        <p className="text-xs text-slate-500 mb-2">{p.adress || 'Adress saknas'}</p>
                        <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-100 text-xs text-slate-700">
                          <strong>Åtgärd:</strong> {p.vad}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-slate-100 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-slate-400">Handläggare:</span>
                          <span className="font-semibold text-slate-800">{p.ansvarig}</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Budget {year}:</span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              p.budget_tkr > 0 ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {p.budget_tkr > 0
                              ? `${p.budget_tkr.toLocaleString('sv-SE')} tkr`
                              : 'Ej budgeterad'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-400">Kalkyl:</span>
                          <span className="font-mono font-bold text-blue-700 tabular-nums">
                            {p.invest_tkr.toLocaleString('sv-SE')} tkr
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="text-slate-400 shrink-0">Planerad tid:</span>
                          <span className="font-medium text-indigo-700 text-right truncate">
                            {p.months.length > 0 ? p.months.join(', ') : 'Ej månadssatt'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDetailItem(p)}
                          className="w-full mt-2 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs transition cursor-pointer"
                        >
                          Öppna fullständig info
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>

          {/* Brand Summary Section */}
          <div className="ds-panel p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--ds-ink-strong)' }}>
                  <Flame className="w-4 h-4 text-rose-600" />
                  <span>Brand- och Utrymningsprojekt – Översikt</span>
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                  Brandlarmsprojekt, utrymningsplaner, serviceavtal, nödbelysning samt byte av
                  brandlarmsanläggningar.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-rose-50/70 p-3 rounded-xl border border-rose-100">
                <div className="font-bold text-rose-900 text-sm tabular-nums">
                  {kpis.brandCount} Åtgärder
                </div>
                <div className="text-rose-700 mt-0.5">
                  Brandlarm, planer &amp; revisionsbesiktningar
                </div>
              </div>
              <div className="bg-rose-50/70 p-3 rounded-xl border border-rose-100">
                <div className="font-bold text-rose-900 text-sm tabular-nums">
                  {kpis.brandBudget.toLocaleString('sv-SE')} tkr
                </div>
                <div className="text-rose-700 mt-0.5">Budgeterade brandinvesteringar {year}</div>
              </div>
              <div className="bg-rose-50/70 p-3 rounded-xl border border-rose-100">
                <div className="font-bold text-rose-900 text-sm tabular-nums">
                  {kpis.brandInvest.toLocaleString('sv-SE')} tkr
                </div>
                <div className="text-rose-700 mt-0.5">Kalkylerad brandinvestering {year}</div>
              </div>
            </div>

            {filteredPortfolio.filter((p) => p.kluster === 'Brand').length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-1">
                {filteredPortfolio
                  .filter((p) => p.kluster === 'Brand')
                  .slice(0, 9)
                  .map((p) => (
                    <button
                      key={`brand-${p.source}-${p.id}`}
                      type="button"
                      onClick={() => setDetailItem(p)}
                      className="text-left p-3 rounded-xl border border-slate-200 hover:border-rose-300 bg-white transition cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="font-semibold text-xs text-slate-900 truncate">
                          {p.namn}
                        </span>
                        <span className="font-mono text-[10px] text-slate-400">{p.id}</span>
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2">{p.vad}</p>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <span>{p.ansvarig}</span>
                        <span className="font-mono font-semibold text-rose-700 tabular-nums">
                          {p.budget_tkr > 0 ? `${p.budget_tkr.toLocaleString('sv-SE')} tkr` : 'Drift'}
                        </span>
                      </div>
                    </button>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL 1: Existing Add Planned Action */}
      {isAddOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="ds-modal-backdrop" onClick={() => setIsAddOpen(false)}>
            <div
              className="ds-modal-panel ds-form-dialog max-w-md w-full overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="ds-form-heading px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900">Ny kontroll i Årshjulet</h3>
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  aria-label="Stäng" className="ds-icon-btn ds-btn-secondary"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleCreateSubmit} className="p-5 space-y-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Åtgärd *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="T.ex. Kvartalskontroll passersystem"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Månad</label>
                    <select
                      value={month}
                      onChange={(e) => setMonth(Number(e.target.value))}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {WHEEL_MONTH_NAMES.map((m, idx) => (
                        <option key={m} value={idx + 1}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Kategori</label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      {PLAN_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Lokal</label>
                    <select
                      value={propertyId}
                      onChange={(e) => setPropertyId(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Alla lokaler</option>
                      {properties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Ansvarig</label>
                    <input
                      type="text"
                      value={responsible}
                      onChange={(e) => setResponsible(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                    />
                  </div>
                </div>

                {projects.length > 0 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Kopplat projekt (valfritt)
                    </label>
                    <select
                      value={projectId}
                      onChange={(e) => {
                        const nextPid = e.target.value;
                        setProjectId(nextPid);
                        const chosen = projectMap.get(nextPid);
                        if (chosen?.propertyId && !propertyId) {
                          setPropertyId(chosen.propertyId);
                        }
                      }}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="">Inget projekt kopplat</option>
                      {projects.map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.projectNumber} · {pr.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className="flex items-center gap-4 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoWo}
                      onChange={(e) => setAutoWo(e.target.checked)}
                    />
                    <span>Kan skapa ärende</span>
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={recurring}
                      onChange={(e) => setRecurring(e.target.checked)}
                    />
                    <span>Återkommer varje år</span>
                  </label>
                </div>

                <div className="flex justify-end pt-2 border-t border-slate-100">
                  <button type="submit" className="ds-btn-primary cursor-pointer">
                    Lägg till
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 2: Excel / CSV Import */}
      {isImportOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="ds-modal-backdrop" onClick={() => setIsImportOpen(false)}>
            <div
              className="ds-modal-panel ds-form-dialog max-w-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="bg-slate-900 text-white px-5 py-4 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2.5">
                  <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
                  <div>
                    <h3 className="text-sm font-bold">Importera Projekt &amp; Årshjul</h3>
                    <p className="text-[11px] text-slate-300">
                      Läs in Excel (.xlsx, .xls) eller CSV-fil direkt i webbläsaren
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsImportOpen(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(true);
                  }}
                  onDragLeave={() => setIsDraggingFile(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingFile(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) processImportFile(file);
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition ${
                    isDraggingFile
                      ? 'border-indigo-500 bg-indigo-50'
                      : stagedItems.length > 0
                      ? 'border-emerald-400 bg-emerald-50/40'
                      : 'border-slate-300 hover:border-indigo-400 bg-slate-50/60'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) processImportFile(f);
                      e.target.value = '';
                    }}
                  />
                  <Upload className="w-7 h-7 mx-auto mb-2 text-indigo-600" />
                  <p className="text-xs font-semibold text-slate-800">
                    Släpp Excel- eller CSV-fil här, eller klicka för att bläddra
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    Stöder t.ex. <code>2026_Årshjul.xlsx</code> med flikar och månadskolumner Jan–Dec
                  </p>
                </div>

                {importError && (
                  <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
                    {importError}
                  </div>
                )}

                {importWorkbook && (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-slate-800 truncate">{importFileName}</span>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold tabular-nums">
                        {stagedItems.length} projekt hittade
                      </span>
                    </div>

                    {importWorkbook.SheetNames.length > 1 && (
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Välj flik (kalkylblad):
                        </label>
                        <select
                          value={importSheetName}
                          onChange={(e) => {
                            setImportSheetName(e.target.value);
                            parseSheetFromWorkbook(importWorkbook, e.target.value);
                          }}
                          className="ds-input text-xs py-1.5"
                        >
                          {importWorkbook.SheetNames.map((sn) => (
                            <option key={sn} value={sn}>
                              {sn}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="flex items-center gap-4 pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="wheelImportMode"
                          checked={importMode === 'replace'}
                          onChange={() => setImportMode('replace')}
                        />
                        <span>Ersätt tidigare import för {yearForSheet(importSheetName)}</span>
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="wheelImportMode"
                          checked={importMode === 'append'}
                          onChange={() => setImportMode('append')}
                        />
                        <span>Lägg till i listan</span>
                      </label>
                    </div>
                  </div>
                )}

                <details className="text-xs text-[var(--ds-muted)]">
                  <summary className="cursor-pointer">Valfritt: makro för äldre Excel-arbetsbok</summary>
                  <p className="mt-2">Makrot är bara för den lokala Excel-mallen 2026. Fastighetssystem läser filen utan makro, och koden körs inte i Fastighetssystem.</p>
                  <button type="button" className="ds-btn-secondary mt-2" onClick={() => void handleCopyVba()}>
                    <Copy className="h-4 w-4" aria-hidden="true" /> Kopiera VBA-makro
                  </button>
                </details>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleLoadSample2026}
                    className="ds-btn-secondary text-xs cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Ladda 2026 exempelmall</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsImportOpen(false)}
                      className="ds-btn-secondary text-xs cursor-pointer"
                    >
                      Avbryt
                    </button>
                    <button
                      type="button"
                      disabled={stagedItems.length === 0}
                      onClick={handleConfirmImport}
                      className="ds-btn-primary text-xs cursor-pointer disabled:opacity-45"
                    >
                      Importera {stagedItems.length > 0 ? `(${stagedItems.length})` : ''}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 3: New Manual Portfolio Project */}
      {isNewProjOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="ds-modal-backdrop" onClick={() => setIsNewProjOpen(false)}>
            <div
              className="ds-modal-panel ds-form-dialog max-w-lg w-full overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="ds-form-heading px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">
                  Nytt projekt i Årshjulsportföljen
                </h3>
                <button
                  type="button"
                  onClick={() => setIsNewProjOpen(false)}
                  aria-label="Stäng" className="ds-icon-btn ds-btn-secondary"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={handleCreatePortfolioProject} className="p-5 space-y-3 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Fastighet / Verksamhet *
                    </label>
                    <input
                      type="text"
                      required
                      list="wheel-props-datalist"
                      value={newProjNamn}
                      onChange={(e) => {
                        setNewProjNamn(e.target.value);
                        const matched = properties.find((p) => p.name === e.target.value);
                        if (matched && !newProjAdress) setNewProjAdress(matched.address || '');
                      }}
                      placeholder="t.ex. Exempellokalen"
                      className="ds-input text-xs"
                    />
                    <datalist id="wheel-props-datalist">
                      {properties.map((p) => (
                        <option key={p.id} value={p.name} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Adress</label>
                    <input
                      type="text"
                      value={newProjAdress}
                      onChange={(e) => setNewProjAdress(e.target.value)}
                      placeholder="t.ex. Von Troils väg 8"
                      className="ds-input text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Vad ska göras (Åtgärd) *
                  </label>
                  <textarea
                    required
                    rows={2}
                    value={newProjVad}
                    onChange={(e) => setNewProjVad(e.target.value)}
                    placeholder="Beskriv åtgärden, t.ex. Nytt passagesystem och porttelefon..."
                    className="ds-input text-xs"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Kluster</label>
                    <select
                      value={newProjKluster}
                      onChange={(e) => setNewProjKluster(e.target.value as WheelKluster)}
                      className="ds-input text-xs"
                    >
                      <option value="Passage">Passage</option>
                      <option value="Brand">Brand</option>
                      <option value="LS1">LS1</option>
                      <option value="LS2">LS2</option>
                      <option value="Ospecificerat">Ospecificerat</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Ansvarig</label>
                    <input
                      type="text"
                      value={newProjAnsvarig}
                      onChange={(e) => setNewProjAnsvarig(e.target.value)}
                      className="ds-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Prio</label>
                    <select
                      value={newProjPrio}
                      onChange={(e) => setNewProjPrio(Number(e.target.value) as 1 | 2 | 3)}
                      className="ds-input text-xs"
                    >
                      <option value={1}>1 (Hög)</option>
                      <option value={2}>2 (Medel)</option>
                      <option value={3}>3 (Låg)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Typ</label>
                    <select
                      value={newProjTyp}
                      onChange={(e) => setNewProjTyp(e.target.value as 'Investering' | 'Drift')}
                      className="ds-input text-xs"
                    >
                      <option value="Investering">Investering</option>
                      <option value="Drift">Drift</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Kalkyl (tkr)</label>
                    <input
                      type="number"
                      value={newProjInvest}
                      onChange={(e) => setNewProjInvest(e.target.value)}
                      placeholder="500"
                      className="ds-input text-xs"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Budget {year} (tkr)
                    </label>
                    <input
                      type="number"
                      value={newProjBudget}
                      onChange={(e) => setNewProjBudget(e.target.value)}
                      placeholder="500"
                      className="ds-input text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1.5">
                    Månader i årshjulet:
                  </label>
                  <div className="grid grid-cols-6 gap-1.5">
                    {WHEEL_MONTH_NAMES.map((mName, idx) => {
                      const checked = newProjMonths.includes(mName);
                      return (
                        <label
                          key={mName}
                          className={`flex items-center justify-center gap-1 py-1.5 rounded border cursor-pointer text-[11px] font-medium ${
                            checked
                              ? 'bg-teal-700 text-white border-teal-700'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            className="sr-only"
                            checked={checked}
                            onChange={() =>
                              setNewProjMonths((prev) =>
                                prev.includes(mName)
                                  ? prev.filter((x) => x !== mName)
                                  : [...prev, mName]
                              )
                            }
                          />
                          <span>{WHEEL_MONTH_SHORT[idx]}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsNewProjOpen(false)}
                    className="ds-btn-secondary text-xs cursor-pointer"
                  >
                    Avbryt
                  </button>
                  <button type="submit" className="ds-btn-primary text-xs cursor-pointer">
                    Spara i årshjulet
                  </button>
                </div>
              </form>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 4: Portfolio Item Detail */}
      {detailItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="ds-modal-backdrop" onClick={() => setDetailItem(null)}>
            <div
              className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${klusterBadgeClasses(
                        detailItem.kluster
                      )}`}
                    >
                      {detailItem.kluster}
                    </span>
                    <span className="font-mono text-xs text-slate-400">{detailItem.id}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 mt-1 truncate">
                    {detailItem.namn}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailItem(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3 bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Adress</span>
                    <span className="font-semibold text-slate-800">{detailItem.adress || '–'}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Verksamhet</span>
                    <span className="font-semibold text-slate-800">
                      {detailItem.verksamhet || '–'}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Ansvarig</span>
                    <span className="font-semibold text-slate-800">{detailItem.ansvarig}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] uppercase">Typ / Prio</span>
                    <span className="font-semibold text-slate-800">
                      {detailItem.typ} · {detailItem.prio ? `Prio ${detailItem.prio}` : 'Ej angiven'}
                    </span>
                  </div>
                </div>

                <div>
                  <span className="text-[11px] font-semibold text-slate-500 block mb-1">
                    Åtgärdsbeskrivning
                  </span>
                  <p className="text-slate-800 bg-slate-50 p-3 rounded-lg border border-slate-100">
                    {detailItem.vad}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-100">
                    <span className="block text-[10px] text-emerald-700 font-semibold">Budget</span>
                    <span className="font-mono font-bold text-sm text-emerald-900 tabular-nums">
                      {detailItem.budget_tkr.toLocaleString('sv-SE')} tkr
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-100">
                    <span className="block text-[10px] text-blue-700 font-semibold">
                      Kalkyl Inv.
                    </span>
                    <span className="font-mono font-bold text-sm text-blue-900 tabular-nums">
                      {detailItem.invest_tkr.toLocaleString('sv-SE')} tkr
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-purple-50 border border-purple-100">
                    <span className="block text-[10px] text-purple-700 font-semibold">
                      Kalkyl Drift
                    </span>
                    <span className="font-mono font-bold text-sm text-purple-900 tabular-nums">
                      {detailItem.drift_tkr.toLocaleString('sv-SE')} tkr
                    </span>
                  </div>
                </div>

                <div>
                  <span className="text-[11px] font-semibold text-slate-500 block mb-1.5">
                    Schemalagda månader
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {detailItem.months.length > 0 ? (
                      detailItem.months.map((m) => (
                        <span
                          key={m}
                          className="px-2.5 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 text-indigo-800 border border-indigo-200"
                        >
                          {m}
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-400 italic">
                        Ej schemalagd i någon specifik månad ännu.
                      </span>
                    )}
                  </div>
                </div>

                {detailItem.kommentar && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <span className="text-[10px] uppercase font-bold text-slate-500 block mb-0.5">
                      Kommentar
                    </span>
                    <p className="text-slate-700">{detailItem.kommentar}</p>
                  </div>
                )}

                {detailItem.sanela && (
                  <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
                    <span className="text-[10px] uppercase font-bold text-amber-800 block mb-0.5">
                      Handläggarens kommentar
                    </span>
                    <p className="text-amber-900">{detailItem.sanela}</p>
                  </div>
                )}

                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="text-[11px] text-slate-400">
                    {detailItem.source === 'live-project'
                      ? 'Källa: Projektmodulen'
                      : `Excelrad: Rad ${detailItem.rad}`}
                  </span>
                  <div className="flex items-center gap-2">
                    {detailItem.liveProjectId && onSelectProject && (
                      <button
                        type="button"
                        onClick={() => {
                          const pid = detailItem.liveProjectId!;
                          setDetailItem(null);
                          onSelectProject(pid);
                        }}
                        className="ds-btn-primary text-xs cursor-pointer"
                      >
                        <Building2 className="w-3.5 h-3.5" />
                        <span>Öppna i Projekt</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setDetailItem(null)}
                      className="ds-btn-secondary text-xs cursor-pointer"
                    >
                      Stäng
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* MODAL 6: Confirm Clear Imported Portfolio */}
      {isConfirmClearOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="ds-modal-backdrop" onClick={() => setIsConfirmClearOpen(false)}>
            <div
              className="bg-white border border-slate-200 rounded-2xl max-w-sm w-full shadow-2xl p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Töm importerad årshjulsdata?</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    Tar bort {importedItems.length} importerade eller manuella rader för {year}.
                    Skarpa projekt i Projektmodulen påverkas inte.
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsConfirmClearOpen(false)}
                  className="ds-btn-secondary text-xs cursor-pointer"
                >
                  Avbryt
                </button>
                <PurgeOnly><button
                  type="button"
                  onClick={handleClearImported}
                  className="px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Ja, töm importdata
                </button></PurgeOnly>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Subtle Floating Toast */}
      {toastMsg &&
        typeof document !== 'undefined' &&
        createPortal(
          <div role="status" className="fixed bottom-5 right-5 z-[9999] bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-lg border border-slate-700 text-xs flex items-center gap-2">
            <Check className="w-3.5 h-3.5 text-emerald-400" />
            <span>{toastMsg}</span>
          </div>,
          document.body
        )}
    </div>
  );
};
