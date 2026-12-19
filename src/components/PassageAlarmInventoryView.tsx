import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  KeyRound,
  Pencil,
  Plus,
  Radio,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Occupancy, PassageAlarmInventoryItem, Property } from '../types/index.ts';
import { readModuleTable, writeModuleTable } from '../utils/omniIndexedDb.ts';
import { api } from '../services/api.ts';
import {
  buildPassageInventoryExportRows,
  matchPropertyAndOccupancy,
  mergePassageInventoryItems,
  parsePassageAlarmCsv,
} from '../utils/passageAlarmCsv.ts';
import { StandardExportButton, StandardExportSheet } from './StandardExportButton.tsx';
import { ViewModeToggle, useViewMode } from './ViewModeToggle.tsx';

interface PassageAlarmInventoryViewProps {
  properties: Property[];
  occupancies: Occupancy[];
  canEdit: boolean;
  activeUserName?: string;
  onOpenProperty?: (propertyId: string) => void;
  openCreateInitially?: boolean;
  onConsumeCreateFlag?: () => void;
}

const STATUS_OPTIONS = [
  'OK',
  'Installation pågår',
  'Planering pågår',
  'Åtgärd behövs',
  'Måste bytas',
  'Uppföljning',
  'Flyttar snart',
] as const;

const PASSAGE_SYSTEM_OPTIONS = [
  'RCO',
  'ARX',
  'Kodlås',
  'Kodläsare',
  'Bewator',
  'Salto',
  'DinBox',
  'Bravida Integra',
  'Stanley',
  'RCO/NOX/Salto',
  'RCO Porttelefon',
  'Porttelefon',
  'Lokalt',
] as const;

const TAG_TYPE_OPTIONS = [
  'MIFARE',
  'Prox/EM',
  'MIFARE ARX',
  'Salto',
  'DinBox',
  'Stanley',
  'ARX',
  'Bewator',
] as const;

const ALARM_TECH_OPTIONS = ['4G', '2G', '3G', 'IP / Dual Path', 'Okänd'] as const;

function createEmptyDraft(
  property?: Property,
  occupancy?: Occupancy
): Omit<PassageAlarmInventoryItem, 'id'> {
  return {
    propertyId: property?.id || '',
    occupancyId: occupancy?.id || '',
    objectNo: property?.objectNo || '',
    propertyName: property?.name || '',
    occupancyName: occupancy?.name || '',
    address: property?.address || '',
    landlord: property?.landlord || '',
    passageSystem: '',
    status: '',
    tagType: '',
    intercom: '',
    centralSwitch: '',
    macAddress: '',
    centralIp: '',
    centralUnit: '',
    switchPort: '',
    visitedDate: '',
    priority: '',
    installDate: '',
    contractNo: '',
    tenderCostSek: null,
    supplier: '',
    drawings: '',
    medicineCabinets: null,
    offlineDoors: null,
    hotelLocks: '',
    staffCount: '',
    serviceContract: '',
    supplierContact: '',
    supplierContactInfo: '',
    tagReader: '',
    ups: '',
    notes: '',
    alarmHwId: '',
    alarmActivity: '',
    alarmActive: '',
    alarmModel: '',
    alarmTechnology: '',
  };
}

function getStatusBadgeClass(status: string): string {
  const s = status.trim().toLowerCase();
  if (s === 'ok') return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
  if (s.includes('måste bytas') || s.includes('åtgärd')) {
    return 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
  }
  if (s.includes('installation') || s.includes('planering')) {
    return 'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800';
  }
  if (s.includes('uppföljning')) {
    return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
  }
  if (s.includes('flyttar')) {
    return 'bg-purple-50 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800';
  }
  return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
}

function hasLegacyAlarmTech(item: PassageAlarmInventoryItem): boolean {
  const tech = (item.alarmTechnology || '').toLowerCase();
  return tech.includes('2g') || tech.includes('3g') || tech.includes('okänd');
}

function hasAlarmData(item: PassageAlarmInventoryItem): boolean {
  return Boolean(
    item.alarmHwId?.trim() ||
      item.alarmActivity?.trim() ||
      item.alarmActive?.trim() ||
      item.alarmModel?.trim() ||
      item.alarmTechnology?.trim()
  );
}

function formatSek(val?: number | null): string {
  if (val == null || !Number.isFinite(val)) return '–';
  return `${Math.round(val).toLocaleString('sv-SE')} kr`;
}

export const PassageAlarmInventoryView: React.FC<PassageAlarmInventoryViewProps> = ({
  properties,
  occupancies,
  canEdit,
  activeUserName,
  onOpenProperty,
  openCreateInitially = false,
  onConsumeCreateFlag,
}) => {
  const [items, setItems] = useState<PassageAlarmInventoryItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [viewMode, setViewMode] = useViewMode('passageInventory', 'list');

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [systemFilter, setSystemFilter] = useState('');
  const [visitFilter, setVisitFilter] = useState<'' | 'visited' | 'unvisited'>('');
  const [alarmFilter, setAlarmFilter] = useState<'' | 'has_alarm' | 'no_alarm' | 'legacy'>('');

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Omit<PassageAlarmInventoryItem, 'id'>>(createEmptyDraft());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Local CSV import modal
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [csvInput, setCsvInput] = useState('');
  const [importError, setImportError] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadFromDb = useCallback(async () => {
    try {
      let raw: Record<string, unknown>[] = [];
      try {
        const fromApi = await api.getPassageInventory();
        if (Array.isArray(fromApi) && fromApi.length > 0) {
          raw = fromApi as unknown as Record<string, unknown>[];
          // Spegla till lokal IndexedDB-cache så offline-läget alltid är uppdaterat
          await writeModuleTable('passageInventory', raw, 'replace').catch(() => {});
        }
      } catch {
        // Fallback till lokal IndexedDB vid offline
      }
      if (raw.length === 0) {
        raw = await readModuleTable('passageInventory');
      }
      const normalized = raw.map((rec, idx) => {
        const item = rec as unknown as PassageAlarmInventoryItem;
        const linked =
          item.propertyId && properties.some((p) => p.id === item.propertyId)
            ? { property: properties.find((p) => p.id === item.propertyId), occupancy: occupancies.find((o) => o.id === item.occupancyId) }
            : matchPropertyAndOccupancy(item, properties, occupancies);
        return {
          ...createEmptyDraft(),
          ...item,
          id: item.id || `pas-${idx}-${Date.now().toString(36)}`,
          propertyId: item.propertyId || linked.property?.id,
          occupancyId: item.occupancyId || linked.occupancy?.id,
        };
      });
      setItems(normalized);
    } catch {
      setItems([]);
    } finally {
      setLoaded(true);
    }
  }, [properties, occupancies]);

  useEffect(() => {
    void loadFromDb();
  }, [loadFromDb]);

  const persistItems = useCallback(async (next: PassageAlarmInventoryItem[]) => {
    setItems(next);
    await Promise.all([
      api.savePassageInventory(next).catch(() => {}),
      writeModuleTable(
        'passageInventory',
        next as unknown as Record<string, unknown>[],
        'replace'
      ).catch(() => {}),
    ]);
  }, []);

  // Close modals on Escape
  useEffect(() => {
    if (!modalOpen && !importModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModalOpen(false);
        setImportModalOpen(false);
        setConfirmDeleteId(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, importModalOpen]);

  const propertyById = useMemo(
    () => new Map(properties.map((p) => [p.id, p])),
    [properties]
  );

  const distinctSystems = useMemo(() => {
    const set = new Set<string>();
    items.forEach((i) => {
      if (i.passageSystem?.trim()) set.add(i.passageSystem.trim());
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'sv'));
  }, [items]);

  const distinctStatuses = useMemo(() => {
    const set = new Set<string>(STATUS_OPTIONS);
    items.forEach((i) => {
      if (i.status?.trim()) set.add(i.status.trim());
    });
    return Array.from(set);
  }, [items]);

  // Filtered inventory items
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter && (item.status || '').trim() !== statusFilter) return false;
      if (systemFilter && (item.passageSystem || '').trim() !== systemFilter) return false;
      if (visitFilter === 'visited' && !item.visitedDate?.trim()) return false;
      if (visitFilter === 'unvisited' && Boolean(item.visitedDate?.trim())) return false;
      if (alarmFilter === 'has_alarm' && !hasAlarmData(item)) return false;
      if (alarmFilter === 'no_alarm' && hasAlarmData(item)) return false;
      if (alarmFilter === 'legacy' && !hasLegacyAlarmTech(item)) return false;

      if (!q) return true;
      const haystack = [
        item.objectNo,
        item.propertyName,
        item.occupancyName,
        item.address,
        item.landlord,
        item.passageSystem,
        item.status,
        item.tagType,
        item.centralIp,
        item.centralSwitch,
        item.macAddress,
        item.supplier,
        item.contractNo,
        item.alarmHwId,
        item.alarmActivity,
        item.alarmModel,
        item.alarmTechnology,
        item.notes,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [items, search, statusFilter, systemFilter, visitFilter, alarmFilter]);

  // KPI metrics (matching user CSV summary rows)
  const kpis = useMemo(() => {
    const total = items.length;
    const visited = items.filter((i) => Boolean(i.visitedDate?.trim())).length;
    const visitedPct = total > 0 ? Math.round((visited / total) * 1000) / 10 : 0;
    const remainingPct = total > 0 ? Math.round((100 - visitedPct) * 10) / 10 : 0;

    let okCount = 0;
    let actionCount = 0;
    let ongoingCount = 0;
    let medicineCabinets = 0;
    let offlineDoors = 0;
    let totalTenderSek = 0;
    let activeAlarms = 0;
    let legacyAlarms = 0;

    items.forEach((i) => {
      const s = (i.status || '').toLowerCase();
      if (s === 'ok') okCount++;
      else if (s.includes('måste bytas') || s.includes('åtgärd')) actionCount++;
      else if (s.includes('installation') || s.includes('planering')) ongoingCount++;

      if (typeof i.medicineCabinets === 'number' && Number.isFinite(i.medicineCabinets)) {
        medicineCabinets += i.medicineCabinets;
      }
      if (typeof i.offlineDoors === 'number' && Number.isFinite(i.offlineDoors)) {
        offlineDoors += i.offlineDoors;
      }
      if (typeof i.tenderCostSek === 'number' && Number.isFinite(i.tenderCostSek)) {
        totalTenderSek += i.tenderCostSek;
      }
      if ((i.alarmActive || '').toLowerCase().includes('aktiv')) activeAlarms++;
      if (hasLegacyAlarmTech(i)) legacyAlarms++;
    });

    return {
      total,
      visited,
      visitedPct,
      remainingPct,
      okCount,
      actionCount,
      ongoingCount,
      medicineCabinets,
      offlineDoors,
      totalOffline: medicineCabinets + offlineDoors,
      totalTenderSek,
      activeAlarms,
      legacyAlarms,
    };
  }, [items]);

  // Live CSV import preview
  const csvPreview = useMemo(() => {
    if (!csvInput.trim()) return null;
    try {
      return parsePassageAlarmCsv(csvInput, properties, occupancies, activeUserName);
    } catch {
      return null;
    }
  }, [csvInput, properties, occupancies, activeUserName]);

  const openCreateModal = (prefillProp?: Property, prefillOcc?: Occupancy) => {
    setEditingId(null);
    setConfirmDeleteId(null);
    setDraft(createEmptyDraft(prefillProp, prefillOcc));
    setModalOpen(true);
  };

  const onConsumeCreateFlagRef = useRef(onConsumeCreateFlag);
  onConsumeCreateFlagRef.current = onConsumeCreateFlag;

  useEffect(() => {
    if (!openCreateInitially) return;
    if (canEdit) openCreateModal();
    onConsumeCreateFlagRef.current?.();
  }, [openCreateInitially, canEdit]);

  const openEditModal = (item: PassageAlarmInventoryItem) => {
    setEditingId(item.id);
    setConfirmDeleteId(null);
    const { id: _ignored, ...rest } = item;
    setDraft({ ...createEmptyDraft(), ...rest });
    setModalOpen(true);
  };

  const handleSelectPropertyInModal = (propId: string) => {
    if (!propId) {
      setDraft((prev) => ({ ...prev, propertyId: '', occupancyId: '' }));
      return;
    }
    const prop = propertyById.get(propId);
    if (!prop) return;
    setDraft((prev) => ({
      ...prev,
      propertyId: prop.id,
      occupancyId: '',
      objectNo: prop.objectNo || prev.objectNo,
      propertyName: prop.name || prev.propertyName,
      address: prop.address || prev.address,
      landlord: prop.landlord || prev.landlord,
    }));
  };

  const handleSelectOccupancyInModal = (occId: string) => {
    if (!occId) {
      setDraft((prev) => ({ ...prev, occupancyId: '' }));
      return;
    }
    const occ = occupancies.find((o) => o.id === occId);
    if (!occ) return;
    setDraft((prev) => ({
      ...prev,
      occupancyId: occ.id,
      occupancyName: occ.name || prev.occupancyName,
    }));
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    const nowIso = new Date().toISOString();
    const record: PassageAlarmInventoryItem = {
      ...draft,
      id: editingId || `pas-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      propertyName: draft.propertyName.trim() || draft.address.trim() || draft.objectNo.trim() || 'Namnlös lokal',
      updatedAt: nowIso,
      updatedBy: activeUserName || undefined,
    };
    const next = editingId
      ? items.map((i) => (i.id === editingId ? record : i))
      : [record, ...items];
    await persistItems(next);
    setModalOpen(false);
    setEditingId(null);
  };

  const handleDeleteItem = async (id: string) => {
    if (!canEdit) return;
    const next = items.filter((i) => i.id !== id);
    await persistItems(next);
    setConfirmDeleteId(null);
    if (editingId === id) {
      setModalOpen(false);
      setEditingId(null);
    }
  };

  const handleCsvFileSelected = (file?: File | null) => {
    if (!file) return;
    setImportError('');
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setCsvInput(content);
    };
    reader.onerror = () => {
      setImportError('Kunde inte läsa filen.');
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleConfirmCsvImport = async () => {
    if (!canEdit || !csvPreview || csvPreview.items.length === 0) return;
    const next =
      importMode === 'replace'
        ? csvPreview.items
        : mergePassageInventoryItems(items, csvPreview.items);
    await persistItems(next);
    setCsvInput('');
    setImportError('');
    setImportModalOpen(false);
  };

  const getExportSheets = useCallback((): StandardExportSheet[] => {
    const rowsObj = buildPassageInventoryExportRows(filteredItems);
    const headers = rowsObj.length > 0 ? Object.keys(rowsObj[0]) : [
      'Objektnummer',
      'Benämning',
      'Verksamhet',
      'Adress',
      'Fastighetsägare',
      'Passage',
      'Status',
      'Taggtyp',
      'Central IP',
      'Besökt',
      'Leverantör',
      'Medicinskåp',
      'Offline-dörrar',
      'Larm HW ID',
      'Larm aktiv',
      'Larm modell',
      'Larm teknologi',
      'Anteckningar',
    ];
    return [
      {
        name: 'Inventering passage & Larm',
        headers,
        rows: rowsObj.map((r) =>
          headers.map((h) => r[h] as string | number | boolean | null | undefined)
        ),
      },
    ];
  }, [filteredItems]);

  const modalOccupancies = useMemo(() => {
    if (!draft.propertyId) return occupancies;
    return occupancies.filter((o) => o.propertyId === draft.propertyId);
  }, [draft.propertyId, occupancies]);

  return (
    <div className="space-y-4">
      {/* KPI summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Besökta
            </span>
            <ClipboardCheck className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
          </div>
          <p className="text-xl font-bold tabular-nums mt-1">
            {kpis.visited} / {kpis.total}
          </p>
          <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            {kpis.visitedPct.toLocaleString('sv-SE')}% besökta · {kpis.remainingPct.toLocaleString('sv-SE')}% kvar
          </p>
        </div>

        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Status
            </span>
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
          </div>
          <p className="text-xl font-bold tabular-nums mt-1">{kpis.okCount} OK</p>
          <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            {kpis.actionCount} åtgärd/byte · {kpis.ongoingCount} pågår
          </p>
        </div>

        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Offline &amp; Skåp
            </span>
            <KeyRound className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
          </div>
          <p className="text-xl font-bold tabular-nums mt-1">{kpis.totalOffline} st</p>
          <p className="text-[11px] tabular-nums mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            {kpis.medicineCabinets} medicinskåp · {kpis.offlineDoors} offline-dörrar
          </p>
        </div>

        <div className="ds-kpi-flat">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Larm
            </span>
            <Radio className="w-4 h-4 shrink-0" style={{ color: kpis.legacyAlarms > 0 ? 'var(--ds-warn)' : 'var(--ds-ok)' }} />
          </div>
          <p className="text-xl font-bold tabular-nums mt-1">{kpis.activeAlarms} aktiva</p>
          <p className="text-[11px] tabular-nums mt-0.5" style={{ color: kpis.legacyAlarms > 0 ? 'var(--ds-danger)' : 'var(--ds-muted)' }}>
            {kpis.legacyAlarms > 0 ? `${kpis.legacyAlarms} med 2G/3G/okänd` : 'Alla kontrollerade 4G'}
          </p>
        </div>

        <div className="ds-kpi-flat col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              Anbud
            </span>
            <Building2 className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
          </div>
          <p className="text-xl font-bold tabular-nums mt-1">{formatSek(kpis.totalTenderSek)}</p>
        </div>
      </div>

      {/* Main toolbar */}
      <div className="ds-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <span className="text-xs font-semibold tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            Visar {filteredItems.length} av {items.length} poster
          </span>

          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={() => setImportModalOpen(true)}
                  data-tooltip="Importera CSV"
                  aria-label="Importera CSV"
                  className="ds-btn-secondary cursor-pointer"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>Importera CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal()}
                  data-tooltip="Ny inventeringspost"
                  aria-label="Ny inventeringspost"
                  className="ds-btn-primary cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Ny post</span>
                </button>
              </>
            )}
            <StandardExportButton
              label="Ladda ner"
              fileBaseName="inventering-passage-larm"
              getSheets={getExportSheets}
              jsonPayload={() => filteredItems}
              disabled={filteredItems.length === 0}
            />
            <ViewModeToggle mode={viewMode} onChange={setViewMode} />
          </div>
        </div>

        {/* Search & filters — kompakt enradig verktygsrad */}
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--ds-muted)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Sök objektnr, lokal, verksamhet, adress, IP, larm-ID..."
              className="ds-input text-xs"
              style={{ paddingLeft: '2.25rem' }}
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrera på status"
            className="ds-input text-xs shrink-0"
            style={{ width: 'auto', minWidth: '130px' }}
          >
            <option value="">Alla statusar</option>
            {distinctStatuses.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={systemFilter}
            onChange={(e) => setSystemFilter(e.target.value)}
            aria-label="Filtrera på passagesystem"
            className="ds-input text-xs shrink-0"
            style={{ width: 'auto', minWidth: '150px' }}
          >
            <option value="">Alla passagesystem</option>
            {distinctSystems.map((sys) => (
              <option key={sys} value={sys}>
                {sys}
              </option>
            ))}
          </select>

          <select
            value={visitFilter}
            onChange={(e) => setVisitFilter(e.target.value as typeof visitFilter)}
            aria-label="Filtrera på besök"
            className="ds-input text-xs shrink-0"
            style={{ width: 'auto', minWidth: '115px' }}
          >
            <option value="">Alla besök</option>
            <option value="visited">Besökta</option>
            <option value="unvisited">Ej besökta</option>
          </select>

          <select
            value={alarmFilter}
            onChange={(e) => setAlarmFilter(e.target.value as typeof alarmFilter)}
            aria-label="Filtrera på larm"
            className="ds-input text-xs shrink-0"
            style={{ width: 'auto', minWidth: '115px' }}
          >
            <option value="">Alla larm</option>
            <option value="has_alarm">Med larm</option>
            <option value="no_alarm">Saknar larm</option>
            <option value="legacy">2G / 3G / Okänd</option>
          </select>
        </div>
      </div>

      {/* INVENTERING */}
      {!loaded ? (
            <div className="ds-card p-8 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
              Laddar inventering...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="ds-card p-8 text-center space-y-3">
              <p className="text-sm font-semibold">
                {items.length === 0
                  ? 'Inga inventeringsposter sparade lokalt ännu'
                  : 'Inga poster matchar nuvarande filter'}
              </p>
              {items.length === 0 && canEdit && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportModalOpen(true)}
                    className="ds-btn-primary cursor-pointer"
                  >
                    <Upload className="w-4 h-4" />
                    <span>Importera CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => openCreateModal()}
                    className="ds-btn-secondary cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Lägg till post</span>
                  </button>
                </div>
              )}
            </div>
          ) : viewMode === 'list' ? (
            <div className="ds-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr
                      className="border-b text-[11px] font-semibold uppercase tracking-wide"
                      style={{
                        borderColor: 'var(--ds-border)',
                        backgroundColor: 'var(--ds-surface-3)',
                        color: 'var(--ds-muted)',
                      }}
                    >
                      <th className="py-2.5 px-3 whitespace-nowrap">Objektnr</th>
                      <th className="py-2.5 px-3">Lokal &amp; Verksamhet</th>
                      <th className="py-2.5 px-3 hidden md:table-cell">Passage / Tagg</th>
                      <th className="py-2.5 px-3 whitespace-nowrap">Status</th>
                      <th className="py-2.5 px-3 hidden xl:table-cell whitespace-nowrap">Central IP</th>
                      <th className="py-2.5 px-3 hidden lg:table-cell whitespace-nowrap">Skåp / Offline</th>
                      <th className="py-2.5 px-3 hidden md:table-cell">Larm</th>
                      <th className="py-2.5 px-3 hidden xl:table-cell whitespace-nowrap">Besökt</th>
                      <th className="py-2.5 px-3 text-right whitespace-nowrap">Åtgärd</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
                    {filteredItems.map((item) => {
                      const legacyAlarm = hasLegacyAlarmTech(item);
                      return (
                        <tr
                          key={item.id}
                          onClick={() => openEditModal(item)}
                          className="cursor-pointer transition-colors hover:bg-[var(--ds-accent-soft)]"
                        >
                          <td className="py-2.5 px-3 font-mono text-xs whitespace-nowrap">
                            {item.objectNo || '–'}
                          </td>
                          <td className="py-2.5 px-3 min-w-[200px]">
                            <div className="font-semibold text-xs leading-snug">
                              {item.propertyName || '–'}
                            </div>
                            <div className="text-[11px] truncate max-w-[280px]" style={{ color: 'var(--ds-muted)' }}>
                              {[item.occupancyName, item.address].filter(Boolean).join(' · ') || '–'}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 hidden md:table-cell">
                            <div className="text-xs font-medium">{item.passageSystem || '–'}</div>
                            {item.tagType && (
                              <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                                {item.tagType}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            {item.status ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getStatusBadgeClass(
                                  item.status
                                )}`}
                              >
                                {item.status}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--ds-muted)' }}>–</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 hidden xl:table-cell font-mono text-xs whitespace-nowrap">
                            {item.centralIp || '–'}
                          </td>
                          <td className="py-2.5 px-3 hidden lg:table-cell font-mono text-xs whitespace-nowrap">
                            {item.medicineCabinets != null || item.offlineDoors != null
                              ? `${item.medicineCabinets ?? 0} / ${item.offlineDoors ?? 0}`
                              : '–'}
                          </td>
                          <td className="py-2.5 px-3 hidden md:table-cell">
                            {hasAlarmData(item) ? (
                              <div className="flex flex-col gap-0.5">
                                <span
                                  className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                                    legacyAlarm ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'
                                  }`}
                                >
                                  {legacyAlarm && <AlertTriangle className="w-3.5 h-3.5 shrink-0" />}
                                  <span>
                                    {[item.alarmActive, item.alarmTechnology].filter(Boolean).join(' · ') || 'Registrerat'}
                                  </span>
                                </span>
                                {item.alarmModel && (
                                  <span className="text-[11px] truncate max-w-[180px]" style={{ color: 'var(--ds-muted)' }}>
                                    {item.alarmModel}
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span style={{ color: 'var(--ds-muted)' }}>–</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 hidden xl:table-cell font-mono text-xs whitespace-nowrap">
                            {item.visitedDate || '–'}
                          </td>
                          <td
                            className="py-2.5 px-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="ds-btn-group justify-end">
                              {item.propertyId && onOpenProperty && (
                                <button
                                  type="button"
                                  onClick={() => onOpenProperty(item.propertyId!)}
                                  data-tooltip="Öppna lokal"
                                  aria-label="Öppna lokal"
                                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                                >
                                  <ArrowUpRight className="w-4 h-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                data-tooltip={canEdit ? 'Redigera' : 'Visa detaljer'}
                                aria-label={canEdit ? 'Redigera' : 'Visa detaljer'}
                                className="ds-icon-btn ds-btn-secondary cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              {canEdit && (
                                <PurgeOnly><button
                                  type="button"
                                  onClick={() =>
                                    confirmDeleteId === item.id
                                      ? void handleDeleteItem(item.id)
                                      : setConfirmDeleteId(item.id)
                                  }
                                  data-tooltip={confirmDeleteId === item.id ? 'Bekräfta radering' : 'Ta bort'}
                                  data-tooltip-align="right"
                                  aria-label={confirmDeleteId === item.id ? 'Bekräfta radering' : 'Ta bort'}
                                  className={`ds-icon-btn cursor-pointer ${
                                    confirmDeleteId === item.id ? 'ds-btn-danger' : 'ds-btn-secondary'
                                  }`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button></PurgeOnly>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredItems.map((item) => {
                const legacyAlarm = hasLegacyAlarmTech(item);
                return (
                  <div
                    key={item.id}
                    onClick={() => openEditModal(item)}
                    className="ds-card p-4 space-y-2.5 cursor-pointer transition-colors hover:border-[var(--ds-accent)]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          {item.objectNo && (
                            <span className="font-mono text-[11px] font-semibold" style={{ color: 'var(--ds-muted)' }}>
                              {item.objectNo}
                            </span>
                          )}
                          {item.status && (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-semibold ${getStatusBadgeClass(
                                item.status
                              )}`}
                            >
                              {item.status}
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-bold truncate mt-0.5">{item.propertyName || '–'}</h3>
                        <p className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                          {[item.occupancyName, item.address].filter(Boolean).join(' · ') || '–'}
                        </p>
                      </div>
                      <div className="ds-btn-group" onClick={(e) => e.stopPropagation()}>
                        {item.propertyId && onOpenProperty && (
                          <button
                            type="button"
                            onClick={() => onOpenProperty(item.propertyId!)}
                            data-tooltip="Öppna lokal"
                            aria-label="Öppna lokal"
                            className="ds-icon-btn ds-btn-secondary cursor-pointer"
                          >
                            <ArrowUpRight className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs pt-1 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
                      <div>
                        <span className="text-[11px] block" style={{ color: 'var(--ds-muted)' }}>
                          Passage
                        </span>
                        <span className="font-medium">
                          {[item.passageSystem, item.tagType].filter(Boolean).join(' · ') || '–'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] block" style={{ color: 'var(--ds-muted)' }}>
                          Central IP
                        </span>
                        <span className="font-mono">{item.centralIp || '–'}</span>
                      </div>
                      <div>
                        <span className="text-[11px] block" style={{ color: 'var(--ds-muted)' }}>
                          Larm
                        </span>
                        <span
                          className={
                            legacyAlarm
                              ? 'font-semibold text-rose-700 dark:text-rose-300'
                              : 'font-medium'
                          }
                        >
                          {hasAlarmData(item)
                            ? [item.alarmActive, item.alarmTechnology].filter(Boolean).join(' · ') || 'Registrerat'
                            : '–'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[11px] block" style={{ color: 'var(--ds-muted)' }}>
                          Leverantör / Besökt
                        </span>
                        <span className="truncate block">
                          {[item.supplier, item.visitedDate].filter(Boolean).join(' · ') || '–'}
                        </span>
                      </div>
                    </div>

                    {item.notes && (
                      <p
                        className="text-[11px] line-clamp-2 pt-1 border-t"
                        style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}
                      >
                        {item.notes}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}

      {/* MODAL: ADD / EDIT PASSAGE & ALARM RECORD */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editingId ? 'Redigera inventering' : 'Ny inventeringspost'}
        >
          <div
            className="ds-modal-panel ds-form-dialog max-w-4xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0"
              style={{ borderColor: 'var(--ds-border)' }}
            >
              <h2 className="text-base font-bold truncate">
                {editingId ? draft.propertyName || 'Redigera post' : 'Ny inventeringspost'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                data-tooltip="Stäng"
                data-tooltip-align="right"
                aria-label="Stäng"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="overflow-y-auto p-5 space-y-5">
              {/* Block 1: Fastighet/Lokal & Verksamhet först */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Lokal &amp; Verksamhet
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Fastighet / Lokal</label>
                    <select
                      value={draft.propertyId || ''}
                      onChange={(e) => handleSelectPropertyInModal(e.target.value)}
                      disabled={!canEdit}
                      className="ds-input"
                    >
                      <option value="">Välj lokal</option>
                      {properties.map((p) => (
                        <option key={p.id} value={p.id}>
                          {[p.objectNo, p.name, p.address].filter(Boolean).join(' – ')}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Verksamhet</label>
                    <select
                      value={draft.occupancyId || ''}
                      onChange={(e) => handleSelectOccupancyInModal(e.target.value)}
                      disabled={!canEdit}
                      className="ds-input"
                    >
                      <option value="">Välj verksamhet</option>
                      {modalOccupancies.map((o) => (
                        <option key={o.id} value={o.id}>
                          {[o.name, o.kstl ? `KSTL ${o.kstl}` : ''].filter(Boolean).join(' · ')}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Objektnummer</label>
                    <input
                      type="text"
                      value={draft.objectNo}
                      onChange={(e) => setDraft({ ...draft, objectNo: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Benämning *</label>
                    <input
                      type="text"
                      required
                      value={draft.propertyName}
                      onChange={(e) => setDraft({ ...draft, propertyName: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Verksamhet (text)</label>
                    <input
                      type="text"
                      value={draft.occupancyName}
                      onChange={(e) => setDraft({ ...draft, occupancyName: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Adress</label>
                    <input
                      type="text"
                      value={draft.address}
                      onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Fastighetsägare</label>
                    <input
                      type="text"
                      value={draft.landlord}
                      onChange={(e) => setDraft({ ...draft, landlord: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                </div>
              </div>

              {/* Block 2: Passage, Status & Dörrar */}
              <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
                <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Passage, Tagg &amp; Dörrar
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Passagesystem</label>
                    <input
                      type="text"
                      list="passage-systems-list"
                      value={draft.passageSystem}
                      onChange={(e) => setDraft({ ...draft, passageSystem: e.target.value })}
                      disabled={!canEdit}
                      placeholder="Välj eller ange"
                      className="ds-input"
                    />
                    <datalist id="passage-systems-list">
                      {PASSAGE_SYSTEM_OPTIONS.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Status</label>
                    <select
                      value={draft.status}
                      onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    >
                      <option value="">Välj status</option>
                      {distinctStatuses.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Taggtyp</label>
                    <input
                      type="text"
                      list="tag-types-list"
                      value={draft.tagType}
                      onChange={(e) => setDraft({ ...draft, tagType: e.target.value })}
                      disabled={!canEdit}
                      placeholder="Välj eller ange"
                      className="ds-input"
                    />
                    <datalist id="tag-types-list">
                      {TAG_TYPE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Taggläsare</label>
                    <input
                      type="text"
                      value={draft.tagReader}
                      onChange={(e) => setDraft({ ...draft, tagReader: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Porttelefon</label>
                    <input
                      type="text"
                      value={draft.intercom}
                      onChange={(e) => setDraft({ ...draft, intercom: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">UPS</label>
                    <input
                      type="text"
                      value={draft.ups}
                      onChange={(e) => setDraft({ ...draft, ups: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Besökt</label>
                    <input
                      type="date"
                      value={draft.visitedDate}
                      onChange={(e) => setDraft({ ...draft, visitedDate: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Medicinskåp</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.medicineCabinets ?? ''}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          medicineCabinets: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Offline-dörrar</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.offlineDoors ?? ''}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          offlineDoors: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Hotellås</label>
                    <input
                      type="text"
                      value={draft.hotelLocks}
                      onChange={(e) => setDraft({ ...draft, hotelLocks: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Personal</label>
                    <input
                      type="text"
                      value={draft.staffCount}
                      onChange={(e) => setDraft({ ...draft, staffCount: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Prio</label>
                    <input
                      type="text"
                      value={draft.priority}
                      onChange={(e) => setDraft({ ...draft, priority: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                </div>
              </div>

              {/* Block 3: Nätverk & Central */}
              <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
                <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Nätverk &amp; Central
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Central IP</label>
                    <input
                      type="text"
                      value={draft.centralIp}
                      onChange={(e) => setDraft({ ...draft, centralIp: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Central Switch</label>
                    <input
                      type="text"
                      value={draft.centralSwitch}
                      onChange={(e) => setDraft({ ...draft, centralSwitch: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">MAC-adress</label>
                    <input
                      type="text"
                      value={draft.macAddress}
                      onChange={(e) => setDraft({ ...draft, macAddress: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Centralenhet</label>
                    <input
                      type="text"
                      value={draft.centralUnit}
                      onChange={(e) => setDraft({ ...draft, centralUnit: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Port</label>
                    <input
                      type="text"
                      value={draft.switchPort}
                      onChange={(e) => setDraft({ ...draft, switchPort: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Ritningar</label>
                    <input
                      type="text"
                      value={draft.drawings}
                      onChange={(e) => setDraft({ ...draft, drawings: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                </div>
              </div>

              {/* Block 4: Avtal & Leverantör */}
              <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
                <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Avtal &amp; Leverantör
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Leverantör</label>
                    <input
                      type="text"
                      value={draft.supplier}
                      onChange={(e) => setDraft({ ...draft, supplier: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Avtal</label>
                    <input
                      type="text"
                      value={draft.contractNo}
                      onChange={(e) => setDraft({ ...draft, contractNo: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Anbud (kr)</label>
                    <input
                      type="number"
                      min={0}
                      value={draft.tenderCostSek ?? ''}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          tenderCostSek: e.target.value === '' ? null : Number(e.target.value),
                        })
                      }
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Datum install</label>
                    <input
                      type="date"
                      value={draft.installDate}
                      onChange={(e) => setDraft({ ...draft, installDate: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Serviceavtal</label>
                    <input
                      type="text"
                      value={draft.serviceContract}
                      onChange={(e) => setDraft({ ...draft, serviceContract: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Kontakt leverantör</label>
                    <input
                      type="text"
                      value={draft.supplierContact}
                      onChange={(e) => setDraft({ ...draft, supplierContact: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Leverantör tel &amp; e-post</label>
                  <input
                    type="text"
                    value={draft.supplierContactInfo}
                    onChange={(e) => setDraft({ ...draft, supplierContactInfo: e.target.value })}
                    disabled={!canEdit}
                    className="ds-input"
                  />
                </div>
              </div>

              {/* Block 5: Larm */}
              <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
                <h3 className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Larm
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Larm HW ID</label>
                    <input
                      type="text"
                      value={draft.alarmHwId}
                      onChange={(e) => setDraft({ ...draft, alarmHwId: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Larm verksamhet</label>
                    <input
                      type="text"
                      value={draft.alarmActivity}
                      onChange={(e) => setDraft({ ...draft, alarmActivity: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Larm aktiv</label>
                    <select
                      value={draft.alarmActive}
                      onChange={(e) => setDraft({ ...draft, alarmActive: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    >
                      <option value="">Välj status</option>
                      <option value="Aktiv">Aktiv</option>
                      <option value="Inaktiv">Inaktiv</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold mb-1">Larm modell</label>
                    <input
                      type="text"
                      value={draft.alarmModel}
                      onChange={(e) => setDraft({ ...draft, alarmModel: e.target.value })}
                      disabled={!canEdit}
                      className="ds-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Larm teknologi</label>
                    <input
                      type="text"
                      list="alarm-tech-list"
                      value={draft.alarmTechnology}
                      onChange={(e) => setDraft({ ...draft, alarmTechnology: e.target.value })}
                      disabled={!canEdit}
                      placeholder="Välj eller ange"
                      className="ds-input"
                    />
                    <datalist id="alarm-tech-list">
                      {ALARM_TECH_OPTIONS.map((opt) => (
                        <option key={opt} value={opt} />
                      ))}
                    </datalist>
                  </div>
                </div>
              </div>

              {/* Block 6: Anteckningar */}
              <div className="space-y-2 pt-3 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
                <label className="block text-[11px] font-semibold">Anteckningar</label>
                <textarea
                  rows={3}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  disabled={!canEdit}
                  className="ds-input min-h-[84px]"
                />
              </div>

              {canEdit && (
                <div
                  className="flex items-center justify-between gap-2 pt-3 border-t"
                  style={{ borderColor: 'var(--ds-border-soft)' }}
                >
                  <div>
                    {editingId && (
                      <PurgeOnly><button
                        type="button"
                        onClick={() =>
                          confirmDeleteId === editingId
                            ? void handleDeleteItem(editingId)
                            : setConfirmDeleteId(editingId)
                        }
                        className="ds-btn-danger cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>{confirmDeleteId === editingId ? 'Bekräfta radering' : 'Ta bort'}</span>
                      </button></PurgeOnly>
                    )}
                  </div>
                  <button type="submit" className="ds-btn-primary cursor-pointer">
                    <span>Spara</span>
                  </button>
                </div>
              )}
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* MODAL: LOCAL CSV IMPORT */}
      {importModalOpen &&
        canEdit &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setImportModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Importera CSV för passage och larm"
        >
          <div
            className="ds-modal-panel max-w-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0"
              style={{ borderColor: 'var(--ds-border)' }}
            >
              <h2 className="text-base font-bold">Importera CSV (lokalt)</h2>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                data-tooltip="Stäng"
                data-tooltip-align="right"
                aria-label="Stäng"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    handleCsvFileSelected(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="ds-btn-secondary cursor-pointer"
                >
                  <Upload className="w-4 h-4" />
                  <span>Välj CSV-fil</span>
                </button>

                <select
                  value={importMode}
                  onChange={(e) => setImportMode(e.target.value as 'merge' | 'replace')}
                  aria-label="Importläge"
                  className="ds-input w-auto"
                >
                  <option value="merge">Slå ihop med befintliga</option>
                  <option value="replace">Ersätt hela inventeringen</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">CSV-innehåll</label>
                <textarea
                  rows={8}
                  value={csvInput}
                  onChange={(e) => {
                    setImportError('');
                    setCsvInput(e.target.value);
                  }}
                  placeholder="Klistra in semikolon- eller kommaseparerad CSV med rubrikrad..."
                  className="ds-input font-mono text-xs min-h-[160px]"
                />
              </div>

              {importError && (
                <p className="text-xs font-semibold text-rose-600">{importError}</p>
              )}

              {csvPreview && (
                <div
                  className="p-3 rounded-lg border text-xs flex flex-wrap items-center gap-x-4 gap-y-1"
                  style={{
                    borderColor: 'var(--ds-border)',
                    backgroundColor: 'var(--ds-surface-3)',
                  }}
                >
                  <span className="font-bold">{csvPreview.items.length} poster klara</span>
                  <span style={{ color: 'var(--ds-muted)' }}>
                    {csvPreview.matchedProperties} kopplade lokaler
                  </span>
                  <span style={{ color: 'var(--ds-muted)' }}>
                    {csvPreview.matchedOccupancies} kopplade verksamheter
                  </span>
                  {csvPreview.skippedFooterRows > 0 && (
                    <span style={{ color: 'var(--ds-muted)' }}>
                      {csvPreview.skippedFooterRows} summeringsrader bortfiltrerade
                    </span>
                  )}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={!csvPreview || csvPreview.items.length === 0}
                  onClick={() => void handleConfirmCsvImport()}
                  className="ds-btn-primary cursor-pointer disabled:opacity-45"
                >
                  <span>Importera {csvPreview?.items.length ? `(${csvPreview.items.length})` : ''}</span>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};







