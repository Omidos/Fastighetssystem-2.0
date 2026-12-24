import { IconActionButton } from '../IconActionButton';
import { PurgeOnly } from '../PurgeAccess.tsx';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Occupancy, Property } from '../../types/index.ts';
import {
  LBP_DEPT_META,
  lbpDb,
  type LbpDeptCode,
  type LbpRecord,
  buildLiveLbpRecords,
} from '../../utils/lbpStore.ts';
import { StandardExportButton, type StandardExportSheet } from '../StandardExportButton.tsx';
import { useViewMode, ViewModeToggle } from '../ViewModeToggle.tsx';

interface LbpViewProps {
  properties: Property[];
  occupancies: Occupancy[];
  canEdit: boolean;
  onOpenProperty?: (id: string) => void;
}

type LbpTab = 'kpi' | 'forecast' | 'inventory';

const DEPTS: LbpDeptCode[] = ['VÅRDBO', 'ORDBO', 'HoF', 'STAB', 'Ej klassad'];

const DEPT_BADGE_CLASS: Record<LbpDeptCode, string> = {
  VÅRDBO: 'bg-teal-50 text-teal-800 border-teal-200',
  ORDBO: 'bg-sky-50 text-sky-800 border-sky-200',
  HoF: 'bg-amber-50 text-amber-800 border-amber-200',
  STAB: 'bg-slate-100 text-slate-700 border-slate-200',
  'Ej klassad': 'bg-slate-100 text-slate-700 border-slate-200',
};

const fmtInt = (n: number) => Math.round(n).toLocaleString('sv-SE');
const fmtDec = (n: number, d = 1) =>
  n.toLocaleString('sv-SE', { minimumFractionDigits: d, maximumFractionDigits: d });

export const LbpView: React.FC<LbpViewProps> = ({ properties, occupancies, canEdit, onOpenProperty }) => {
  const [localPlans, setLocalPlans] = useState<LbpRecord[]>([]);
  const [manualInventory, setManualInventory] = useState(false);
  const records = useMemo(() => buildLiveLbpRecords(properties, occupancies), [properties, occupancies]);
  const [activeTab, setActiveTab] = useState<LbpTab>('kpi');

  // Tab 1: Simulators
  const [shareTargetPct, setShareTargetPct] = useState<number>(0);
  const [convLocs, setConvLocs] = useState<number>(0);

  // Tab 2: Forecast sensitivity + hover tooltip
  const [extraIndexRate, setExtraIndexRate] = useState<number>(0);
  const [hoveredYear, setHoveredYear] = useState<number | null>(null);

  // Tab 3: Inventory filters
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('ALLA');
  const [ownerFilter, setOwnerFilter] = useState<string>('ALLA');
  const [sortBy, setSortBy] = useState<'name' | 'area' | 'apartments' | 'dept'>('name');
  const [viewMode, setViewMode] = useViewMode('lbp-inventory', 'list');

  // Modal editor
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<LbpRecord | null>(null);
  const [form, setForm] = useState({
    n: '',
    v: 'VÅRDBO' as LbpDeptCode,
    t: '',
    o: '',
    a: '',
    fk: 'Intern',
    fn: '',
    y: '0',
    l: '0',
    s: '',
    p: '',
  });

  const loadRecords = useCallback(async () => {
    try {
      const existing = await lbpDb.getAll();
      setLocalPlans(existing);
    } catch {
      setLocalPlans([]);
    }
  }, []);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  // Tab 1 calculations
  // Dynamiska nyckeltal beräknade direkt från inläst lokalbestånd (0 när databasen är tom)
  const liveBaseline = useMemo(() => {
    const totalLocs = records.length;
    const extLocs = records.filter((r) => (r.fk || '').trim().toLowerCase() === 'extern').length;
    const intLocs = records.filter((r) => (r.fk || '').trim().toLowerCase().includes('intern')).length;
    const sharedLocs = records.filter((r) => Boolean(r.p && r.p.trim() && r.p.trim() !== '-')).length;
    const sharedPct = totalLocs > 0 ? Number(((sharedLocs / totalLocs) * 100).toFixed(1)) : 0;
    const extPct = totalLocs > 0 ? (extLocs / totalLocs) * 100 : 0;
    const intPct = totalLocs > 0 ? (intLocs / totalLocs) * 100 : 0;
    const totalAreaSqm = records.reduce((s, r) => s + (Number(r.y) || 0), 0);
    const totalApartments = records.reduce((s, r) => s + (Number(r.l) || 0), 0);
    const intAreaSqm = records
      .filter((r) => (r.fk || '').trim().toLowerCase().includes('intern'))
      .reduce((s, r) => s + (Number(r.y) || 0), 0);
    const extAreaSqm = records
      .filter((r) => (r.fk || '').trim().toLowerCase() === 'extern')
      .reduce((s, r) => s + (Number(r.y) || 0), 0);
    const otherAreaSqm = Math.max(0, totalAreaSqm - intAreaSqm - extAreaSqm);
    const avgRentAll = 1885;
    const avgRentExt = 2066;
    const avgRentInt = 1636;
    const rentDiffExtInt = avgRentExt - avgRentInt;
    const intCostMnkr = (intAreaSqm * avgRentInt) / 1_000_000;
    const extCostMnkr = ((extAreaSqm + otherAreaSqm) * avgRentExt) / 1_000_000;
    const totalCostMnkr = intCostMnkr + extCostMnkr;

    return {
      totalLocs,
      extLocs,
      intLocs,
      sharedLocs,
      sharedPct,
      extPct,
      intPct,
      totalAreaSqm,
      totalApartments,
      intCostMnkr,
      extCostMnkr,
      totalCostMnkr,
      avgRentAll,
      avgRentExt,
      avgRentInt,
      rentDiffExtInt,
    };
  }, [records]);

  const deptStats = useMemo(() => {
    return DEPTS.map((code) => {
      const items = records.filter((r) => r.v === code);
      const total = items.length;
      const ext = items.filter((r) => (r.fk || '').trim().toLowerCase() === 'extern').length;
      const intCount = items.filter((r) => (r.fk || '').trim().toLowerCase().includes('intern')).length;
      const shared = items.filter((r) => Boolean(r.p && r.p.trim() && r.p.trim() !== '-')).length;
      const apartments = items.reduce((s, r) => s + (Number(r.l) || 0), 0);
      const sharePct = liveBaseline.totalLocs > 0 ? (total / liveBaseline.totalLocs) * 100 : 0;
      return {
        code,
        name: LBP_DEPT_META[code].name,
        total,
        sharePct,
        ext,
        int: intCount,
        apartments,
        shared,
      };
    });
  }, [records, liveBaseline.totalLocs]);

  useEffect(() => {
    setShareTargetPct(liveBaseline.sharedPct);
    setConvLocs((prev) => Math.min(prev, liveBaseline.extLocs));
  }, [liveBaseline.sharedPct, liveBaseline.extLocs]);

  // Tab 1 live simulation metrics
  const sim = useMemo(() => {
    const avgSqmPerLoc = liveBaseline.totalLocs > 0 ? liveBaseline.totalAreaSqm / liveBaseline.totalLocs : 0;
    const effectiveSharePct = Math.max(shareTargetPct, liveBaseline.sharedPct);
    const targetSharedLocs =
      liveBaseline.totalLocs > 0 ? Math.round((effectiveSharePct / 100) * liveBaseline.totalLocs) : 0;
    const extraSharedLocs = Math.max(0, targetSharedLocs - liveBaseline.sharedLocs);
    const freedSqm = extraSharedLocs * avgSqmPerLoc * 0.15;
    const shareSavingsMnkr = (freedSqm * liveBaseline.avgRentAll) / 1_000_000;

    const clampedConv = Math.min(convLocs, liveBaseline.extLocs);
    const newExt = Math.max(0, liveBaseline.extLocs - clampedConv);
    const newInt = liveBaseline.intLocs + clampedConv;
    const convPctOfExt = liveBaseline.extLocs > 0 ? (clampedConv / liveBaseline.extLocs) * 100 : 0;
    const convertedSqm = clampedConv * avgSqmPerLoc;
    const convSavingsMnkr = (convertedSqm * liveBaseline.rentDiffExtInt) / 1_000_000;

    const adjustedTotalCost = Math.max(0, liveBaseline.totalCostMnkr - shareSavingsMnkr - convSavingsMnkr);

    return {
      targetSharedLocs,
      extraSharedLocs,
      freedSqm,
      shareSavingsMnkr,
      newExt,
      newInt,
      convPctOfExt,
      convertedSqm,
      convSavingsMnkr,
      adjustedTotalCost,
    };
  }, [shareTargetPct, convLocs, liveBaseline]);

  // Tab 2 forecast data (dynamiskt baserat på inläst lokalbestånd)
  const forecastData = useMemo(() => {
    const baseYear = new Date().getFullYear();
    const annualBaseGrowth = 0.02;
    return Array.from({ length: 12 }, (_, idx) => {
      const year = baseYear + idx;
      const factor = Math.pow(1 + annualBaseGrowth + extraIndexRate / 100, idx);
      const intVal = liveBaseline.intCostMnkr * factor;
      const extVal = liveBaseline.extCostMnkr * factor;
      return {
        year,
        int: intVal,
        ext: extVal,
        total: intVal + extVal,
      };
    });
  }, [extraIndexRate, liveBaseline.intCostMnkr, liveBaseline.extCostMnkr]);

  const rowMid = forecastData[Math.min(3, forecastData.length - 1)] || forecastData[0];
  const rowEnd = forecastData[forecastData.length - 1] || forecastData[0];
  const hoveredForecast = forecastData.find((d) => d.year === hoveredYear) || null;

  // Local planning drafts stay separate from the live register and all KPIs.
  const inventoryRecords = activeTab === 'inventory' && manualInventory && canEdit ? localPlans : records;
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = inventoryRecords.filter((r) => {
      if (deptFilter !== 'ALLA' && r.v !== deptFilter) return false;
      if (ownerFilter !== 'ALLA') {
        if (ownerFilter === 'Avtal via Skånes kommuner') {
          if (r.fk !== 'Avtal via Skånes kommuner') return false;
        } else {
          const fk = (r.fk || '').toLowerCase();
          if (ownerFilter === 'Intern' && !fk.includes('intern')) return false;
          if (ownerFilter === 'Extern' && fk !== 'extern') return false;
        }
      }
      if (q) {
        const hay = `${r.n} ${r.occupancyText || ''} ${r.v} ${r.t} ${r.o} ${r.a} ${r.fk} ${r.fn} ${r.p}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      switch (sortBy) {
        case 'area':
          return (b.y || 0) - (a.y || 0);
        case 'apartments':
          return (b.l || 0) - (a.l || 0);
        case 'dept':
          return a.v.localeCompare(b.v, 'sv');
        case 'name':
        default:
          return a.n.localeCompare(b.n, 'sv');
      }
    });
  }, [inventoryRecords, search, deptFilter, ownerFilter, sortBy]);

  const totals = useMemo(() => {
    const area = filtered.reduce((sum, r) => sum + (Number(r.y) || 0), 0);
    const apartments = filtered.reduce((sum, r) => sum + (Number(r.l) || 0), 0);
    return { area, apartments };
  }, [filtered]);

  const hasActiveInventoryFilters =
    Boolean(search.trim()) || deptFilter !== 'ALLA' || ownerFilter !== 'ALLA';

  const openNew = () => {
    setEditing(null);
    setForm({ n: '', v: 'VÅRDBO', t: '', o: '', a: '', fk: 'Intern', fn: '', y: '0', l: '0', s: '', p: '' });
    setModalOpen(true);
  };

  const openEdit = (rec: LbpRecord) => {
    setEditing(rec);
    setForm({
      n: rec.n,
      v: rec.v,
      t: rec.t,
      o: rec.o,
      a: rec.a,
      fk: rec.fk,
      fn: rec.fn,
      y: String(rec.y || 0),
      l: String(rec.l || 0),
      s: rec.s === '-' ? '' : rec.s,
      p: rec.p === '-' ? '' : rec.p,
    });
    setModalOpen(true);
  };

  const openInventoryRow = (r: LbpRecord) => {
    if (r.sourcePropertyId) onOpenProperty?.(r.sourcePropertyId);
    else if (manualInventory && canEdit) openEdit(r);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.n.trim()) return;
    const rec: LbpRecord = {
      id: editing?.id || `lbp_${Date.now()}`,
      n: form.n.trim(),
      v: form.v,
      t: form.t.trim() || '-',
      o: form.o.trim() || '-',
      a: form.a.trim() || '-',
      fk: form.fk.trim() || '-',
      fn: form.fn.trim() || '-',
      y: Number(form.y) || 0,
      l: Number(form.l) || 0,
      s: form.s.trim() || '-',
      p: form.p.trim() || '-',
      _status: editing ? 'Ändrad' : 'Ny',
    };
    await lbpDb.put(rec);
    await loadRecords();
    setModalOpen(false);
  };

  const handleDelete = async (id: string) => {
    await lbpDb.delete(id);
    await loadRecords();
    setModalOpen(false);
  };

  const buildSheets = (): StandardExportSheet[] => [
    {
      name: activeTab === 'inventory' && manualInventory ? 'Lokala arbetsrader' : 'Lokalbestånd',
      headers: [
        'Lokal',
        'Verksamheter',
        'Avdelning',
        'Typ av lokal',
        'Objektsnr',
        'Adress',
        'Ägarkategori',
        'Fastighetsägare',
        'Yta (m²)',
        'Lgh',
        'Slutår',
        'Samnyttjande',
      ],
      rows: filtered.map((r) => [r.n, r.occupancyText || '', r.v, r.t, r.o, r.a, r.fk, r.fn, r.y, r.l, r.s, r.p]),
    },
    {
      name: 'Kostnadsprognos',
      headers: ['År', 'Intern (mnkr)', 'Extern (mnkr)', 'Totalt (mnkr)', 'Intern andel (%)'],
      rows: forecastData.map((d) => [
        d.year,
        Number(d.int.toFixed(1)),
        Number(d.ext.toFixed(1)),
        Number(d.total.toFixed(1)),
        d.total > 0 ? Number(((d.int / d.total) * 100).toFixed(1)) : 0,
      ]),
    },
    {
      name: 'Avdelningar',
      headers: ['Avdelning', 'Namn', 'Lokaler', 'Andel (%)', 'Interna', 'Externa', 'Lgh', 'Samnyttjade'],
      rows: deptStats.map((d) => [
        d.code,
        d.name,
        d.total,
        Number(d.sharePct.toFixed(1)),
        d.int,
        d.ext,
        d.apartments,
        d.shared,
      ]),
    },
  ].slice(0, activeTab === 'inventory' && manualInventory ? 1 : 3);

  // SVG chart geometry
  const chartGeom = useMemo(() => {
    const W = 940;
    const H = 360;
    const padL = 52;
    const padR = 20;
    const padT = 40;
    const padB = 38;
    const chartW = W - padL - padR;
    const chartH = H - padT - padB;
    const rawMax = Math.max(0, ...forecastData.map((d) => d.total));
    const maxVal = rawMax > 0 ? Math.max(10, Math.ceil(rawMax / 10) * 10) : 100;
    const yScale = (v: number) => padT + chartH - (v / maxVal) * chartH;
    const stepX = chartW / Math.max(1, forecastData.length);
    const barW = Math.min(34, stepX * 0.6);
    const yTicks = Array.from({ length: 6 }, (_, i) => (maxVal / 5) * i);
    const linePoints = forecastData
      .map((d, i) => `${padL + i * stepX + stepX / 2},${yScale(d.total)}`)
      .join(' ');
    return { W, H, padL, padR, padT, padB, chartW, chartH, maxVal, yScale, stepX, barW, yTicks, linePoints };
  }, [forecastData]);

  return (
    <div className="space-y-4">
      {/* Page header & tab navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--ds-ink-strong)' }}>
            Lokalbehovsplan
          </h1>
          <span className="text-xs tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {liveBaseline.totalLocs} lokaler i beståndet
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <StandardExportButton
            label="Ladda ner"
            fileBaseName={`lokalbehovsplan-${new Date().toISOString().slice(0, 10)}`}
            getSheets={buildSheets}
          />
          {canEdit && manualInventory && activeTab === 'inventory' && (
            <IconActionButton action="add"
              type="button"
              onClick={openNew}
              className="ds-btn-primary inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Ny arbetsrad</span>
            </IconActionButton>
          )}
        </div>
      </div>

      {/* 3-tab segmented switcher */}
      <div className="overflow-x-auto pb-0.5">
        <div className="ds-segmented" role="tablist" aria-label="Flikar i lokalbehovsplan">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'kpi'}
            data-active={activeTab === 'kpi' ? 'true' : 'false'}
            onClick={() => setActiveTab('kpi')}
            className="ds-segmented-btn cursor-pointer"
          >
            Nyckeltal &amp; Samnyttjande
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'forecast'}
            data-active={activeTab === 'forecast' ? 'true' : 'false'}
            onClick={() => setActiveTab('forecast')}
            className="ds-segmented-btn cursor-pointer"
          >
            Kostnadsprognos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'inventory'}
            data-active={activeTab === 'inventory' ? 'true' : 'false'}
            onClick={() => setActiveTab('inventory')}
            className="ds-segmented-btn cursor-pointer"
          >
            <span>Lokalbestånd</span>
            <span className="tabular-nums opacity-75">({records.length})</span>
          </button>
        </div>
      </div>

      <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
        Nyckeltal och prognos använder det aktiva lokalregistret. Ändringar i Lokaler visas här automatiskt. Prognosens hyresnivåer är schabloner.
      </p>

      {/* ====================================================================
          FLIK 1: NYCKELTAL & SAMNYTTJANDE
          ==================================================================== */}
      {activeTab === 'kpi' && (
        <div className="space-y-4">
          {/* Top KPI grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="ds-card p-4 flex flex-col justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Aktiva lokaler
                </div>
                <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--ds-ink-strong)' }}>
                  {liveBaseline.totalLocs} st
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded-md font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                  {liveBaseline.extLocs} externa ({fmtDec(liveBaseline.extPct)} %)
                </span>
                <span className="px-2 py-0.5 rounded-md font-semibold bg-teal-50 text-teal-800 border border-teal-200">
                  {liveBaseline.intLocs} interna ({fmtDec(liveBaseline.intPct)} %)
                </span>
              </div>
            </div>

            <div className="ds-card p-4 flex flex-col justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Lägenheter / platser
                </div>
                <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--ds-ink-strong)' }}>
                  {fmtInt(liveBaseline.totalApartments)}
                </div>
              </div>
              <div className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                {deptStats.filter((d) => d.total > 0).length} avdelningar med registrerade lokaler
              </div>
            </div>

            <div className="ds-card p-4 flex flex-col justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Samnyttjade lokaler
                </div>
                <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--ds-ink-strong)' }}>
                  {sim.targetSharedLocs} st
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="px-2 py-0.5 rounded-md font-semibold bg-teal-50 text-teal-800 border border-teal-200 tabular-nums">
                  {fmtDec(liveBaseline.totalLocs > 0 ? shareTargetPct : 0)} % samnyttjande
                </span>
              </div>
            </div>

            <div className="ds-card p-4 flex flex-col justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Total lokalyta
                </div>
                <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--ds-ink-strong)' }}>
                  {fmtInt(liveBaseline.totalAreaSqm)} m²
                </div>
              </div>
              <div className="text-xs tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                {liveBaseline.totalAreaSqm > 0
                  ? `~${fmtInt(liveBaseline.avgRentAll)} kr/m² (schablon)`
                  : 'Ingen lokalyta registrerad'}
              </div>
            </div>

            <div className="ds-card p-4 flex flex-col justify-between gap-2">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                  Beräknad lokalkostnad
                </div>
                <div className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--ds-ink-strong)' }}>
                  {fmtDec(sim.adjustedTotalCost)} mnkr
                </div>
              </div>
              <div className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                {liveBaseline.totalLocs > 0
                  ? 'Beräknad utifrån inläst yta'
                  : 'Läs in databas-JSON för beräkning'}
              </div>
            </div>
          </div>

          {/* Simulators + Department distribution */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {/* Left: Simulators */}
            <div className="ds-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                  Simulera lokalförsörjningsstrategi
                </h2>
                <IconActionButton action="reset"
                  type="button"
                  onClick={() => {
                    setShareTargetPct(liveBaseline.sharedPct);
                    setConvLocs(0);
                  }}
                  aria-label="Återställ nuläge"
                  data-tooltip="Återställ nuläge"
                  data-tooltip-align="right"
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </IconActionButton>
              </div>

              {/* Slider 1: Samnyttjande */}
              <div
                className="p-4 rounded-xl border space-y-3"
                style={{ backgroundColor: 'var(--ds-surface-2)', borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label htmlFor="lbp-slider-share" className="text-xs font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    Samnyttjandemål (%)
                  </label>
                  <span className="text-sm font-bold tabular-nums text-teal-700">
                    {fmtDec(liveBaseline.totalLocs > 0 ? shareTargetPct : 0)} % ({sim.targetSharedLocs} lokaler)
                  </span>
                </div>
                <input
                  id="lbp-slider-share"
                  type="range"
                  min={liveBaseline.sharedPct}
                  max={Math.max(50, liveBaseline.sharedPct)}
                  step={0.1}
                  disabled={liveBaseline.totalLocs === 0}
                  value={Math.max(shareTargetPct, liveBaseline.sharedPct)}
                  onChange={(e) => setShareTargetPct(parseFloat(e.target.value))}
                  className="w-full accent-teal-600 cursor-pointer disabled:opacity-40"
                />
                <div className="flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                  <span>Nuläge: {fmtDec(liveBaseline.sharedPct)} %</span>
                  <span>Mål: 35 %</span>
                  <span>{fmtDec(Math.max(50, liveBaseline.sharedPct))} %</span>
                </div>
                <div
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2.5 border-t"
                  style={{ borderColor: 'var(--ds-border-soft)' }}
                >
                  <div className="p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--ds-surface-solid)', borderColor: 'var(--ds-border-soft)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>Fler samnyttjade</div>
                    <div className="text-sm font-bold tabular-nums mt-0.5" style={{ color: 'var(--ds-ink-strong)' }}>
                      +{sim.extraSharedLocs} st
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--ds-surface-solid)', borderColor: 'var(--ds-border-soft)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>Frigjord yta (15 %)</div>
                    <div className="text-sm font-bold tabular-nums mt-0.5" style={{ color: 'var(--ds-ink-strong)' }}>
                      {fmtInt(sim.freedSqm)} m²
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--ds-surface-solid)', borderColor: 'var(--ds-border-soft)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>Årlig besparing</div>
                    <div className="text-sm font-bold tabular-nums mt-0.5 text-teal-700">
                      {fmtDec(sim.shareSavingsMnkr)} mnkr
                    </div>
                  </div>
                </div>
              </div>

              {/* Slider 2: Extern -> Intern */}
              <div
                className="p-4 rounded-xl border space-y-3"
                style={{ backgroundColor: 'var(--ds-surface-2)', borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <label htmlFor="lbp-slider-conv" className="text-xs font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                    Omvandling: Extern → Intern
                  </label>
                  <span className="text-sm font-bold tabular-nums text-amber-700">
                    {Math.min(convLocs, liveBaseline.extLocs)} lokaler ({fmtDec(sim.convPctOfExt, 0)} % av ext.)
                  </span>
                </div>
                <input
                  id="lbp-slider-conv"
                  type="range"
                  min={0}
                  max={Math.max(1, liveBaseline.extLocs)}
                  step={1}
                  disabled={liveBaseline.extLocs === 0}
                  value={Math.min(convLocs, liveBaseline.extLocs)}
                  onChange={(e) => setConvLocs(parseInt(e.target.value, 10))}
                  className="w-full accent-amber-600 cursor-pointer disabled:opacity-40"
                />
                <div className="flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                  <span>Nuläge: {liveBaseline.extLocs} externa</span>
                  <span>-{Math.round(liveBaseline.extLocs / 2)} externa</span>
                  <span>-{liveBaseline.extLocs} externa</span>
                </div>
                <div
                  className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2.5 border-t"
                  style={{ borderColor: 'var(--ds-border-soft)' }}
                >
                  <div className="p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--ds-surface-solid)', borderColor: 'var(--ds-border-soft)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>Ny fördelning</div>
                    <div className="text-sm font-bold tabular-nums mt-0.5" style={{ color: 'var(--ds-ink-strong)' }}>
                      {sim.newInt} int / {sim.newExt} ext
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--ds-surface-solid)', borderColor: 'var(--ds-border-soft)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>Omvandlad yta</div>
                    <div className="text-sm font-bold tabular-nums mt-0.5" style={{ color: 'var(--ds-ink-strong)' }}>
                      {fmtInt(sim.convertedSqm)} m²
                    </div>
                  </div>
                  <div className="p-2.5 rounded-lg border" style={{ backgroundColor: 'var(--ds-surface-solid)', borderColor: 'var(--ds-border-soft)' }}>
                    <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>Hyresskillnad ({liveBaseline.rentDiffExtInt} kr/m²)</div>
                    <div className="text-sm font-bold tabular-nums mt-0.5 text-teal-700">
                      {fmtDec(sim.convSavingsMnkr)} mnkr/år
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: Department breakdown */}
            <div className="ds-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                  Fördelning per avdelning
                </h2>
                <div className="flex flex-wrap items-center gap-3 text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 inline-block" />
                    Intern värd
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                    Extern värd
                  </span>
                </div>
              </div>

              {/* Stacked department bars */}
              <div className="space-y-3">
                {deptStats.map((d) => {
                  const maxDeptTotal = Math.max(1, ...deptStats.map((x) => x.total));
                  const intW = (d.int / maxDeptTotal) * 100;
                  const extW = (d.ext / maxDeptTotal) * 100;
                  return (
                    <div key={d.code} className="space-y-1">
                      <div className="flex flex-wrap justify-between gap-1 text-xs">
                        <span>
                          <strong style={{ color: 'var(--ds-ink-strong)' }}>{d.code}</strong>{' '}
                          <span style={{ color: 'var(--ds-muted)' }}>({d.name})</span>
                        </span>
                        <span className="tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                          <strong>{d.total} lokaler</strong> ({fmtDec(d.sharePct)} %) · {d.int} int / {d.ext} ext
                        </span>
                      </div>
                      <div
                        className="w-full h-2.5 rounded-full overflow-hidden flex"
                        style={{ backgroundColor: 'var(--ds-surface-2)' }}
                      >
                        <div className="bg-teal-600 h-full transition-all" style={{ width: `${intW}%` }} />
                        <div className="bg-amber-500 h-full transition-all" style={{ width: `${extW}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Department table */}
              <div className="border rounded-xl overflow-hidden" style={{ borderColor: 'var(--ds-border-soft)' }}>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr
                        className="border-b text-[11px] font-semibold uppercase tracking-wide"
                        style={{
                          borderColor: 'var(--ds-border-soft)',
                          backgroundColor: 'var(--ds-surface-2)',
                          color: 'var(--ds-muted)',
                        }}
                      >
                        <th className="py-2 px-3">Avdelning</th>
                        <th className="py-2 px-3 text-right">Lokaler</th>
                        <th className="py-2 px-3 text-right">Andel</th>
                        <th className="py-2 px-3 text-right">Externa</th>
                        <th className="py-2 px-3 text-right">Lgh</th>
                        <th className="py-2 px-3 text-right">Samnyttj.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
                      {deptStats.map((d) => (
                        <tr key={d.code}>
                          <td className="py-2 px-3">
                            <div className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                              {d.code}
                            </div>
                            <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                              {d.name}
                            </div>
                          </td>
                          <td className="py-2 px-3 text-right font-semibold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
                            {d.total}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                            {fmtDec(d.sharePct)} %
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 font-semibold">
                              {d.ext} st
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                            {fmtInt(d.apartments)}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">
                            <span className="px-1.5 py-0.5 rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                              {d.shared} st
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          FLIK 2: KOSTNADSPROGNOS
          ==================================================================== */}
      {activeTab === 'forecast' && (
        <div className="space-y-4">
          <div className="ds-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                Lokalkostnadsprognos ({forecastData[0]?.year}–{rowEnd?.year}, mnkr)
              </h2>
            </div>

            {records.length === 0 ? (
              <div className="p-6 rounded-xl border text-center text-xs" style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}>
                Inga lokaler inlästa ännu. Läs in din lokala databas-JSON eller lägg till lokaler för att beräkna kostnadsprognos.
              </div>
            ) : (
              <>
                {/* Sensitivity slider */}
                <div
                  className="p-4 rounded-xl border flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  style={{ backgroundColor: 'var(--ds-surface-2)', borderColor: 'var(--ds-border-soft)' }}
                >
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <label htmlFor="lbp-slider-index" className="text-xs font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                        Extra årlig hyresindexering
                      </label>
                      <span className="text-sm font-bold tabular-nums text-teal-700">
                        {extraIndexRate === 0
                          ? '+0,0 % / år (Basprognos 2 %/år)'
                          : `${extraIndexRate > 0 ? '+' : ''}${fmtDec(extraIndexRate)} % / år`}
                      </span>
                    </div>
                    <input
                      id="lbp-slider-index"
                      type="range"
                      min={-1.0}
                      max={3.0}
                      step={0.2}
                      value={extraIndexRate}
                      onChange={(e) => setExtraIndexRate(parseFloat(e.target.value))}
                      className="w-full accent-teal-600 cursor-pointer"
                    />
                    <div className="flex justify-between text-[11px] tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                      <span>-1,0 %</span>
                      <span>Basprognos (0,0 %)</span>
                      <span>+3,0 %</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <div className="p-2.5 px-3 rounded-lg border" style={{ backgroundColor: 'var(--ds-surface-solid)', borderColor: 'var(--ds-border-soft)' }}>
                      <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>Prognos {rowMid?.year}</div>
                      <div className="text-sm font-bold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
                        {fmtDec(rowMid?.total || 0)} mnkr
                      </div>
                    </div>
                    <div className="p-2.5 px-3 rounded-lg border" style={{ backgroundColor: 'var(--ds-surface-solid)', borderColor: 'var(--ds-border-soft)' }}>
                      <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>Slutår {rowEnd?.year}</div>
                      <div className="text-sm font-bold tabular-nums text-teal-700">
                        {fmtDec(rowEnd?.total || 0)} mnkr
                      </div>
                    </div>
                    <IconActionButton action="reset"
                      type="button"
                      onClick={() => setExtraIndexRate(0)}
                      aria-label="Återställ basprognos"
                      data-tooltip="Återställ basprognos"
                      data-tooltip-align="right"
                      className="ds-icon-btn ds-btn-secondary cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </IconActionButton>
                  </div>
                </div>

                {/* Legend & active hovered bar summary */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-4" style={{ color: 'var(--ds-muted)' }}>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-teal-600 inline-block" />
                      Intern värd
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                      Extern hyresvärd
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: 'var(--ds-ink-strong)' }} />
                      Total lokalkostnad (mnkr)
                    </span>
                  </div>

                  {hoveredForecast && (
                    <div
                      className="px-3 py-1 rounded-lg border text-xs tabular-nums flex flex-wrap items-center gap-3"
                      style={{ backgroundColor: 'var(--ds-surface-2)', borderColor: 'var(--ds-border)' }}
                    >
                      <strong style={{ color: 'var(--ds-ink-strong)' }}>{hoveredForecast.year}</strong>
                      <span style={{ color: 'var(--ds-ink)' }}>
                        Totalt: <strong>{fmtDec(hoveredForecast.total)} mnkr</strong>
                      </span>
                      <span className="text-teal-700 font-medium">
                        Intern: {fmtDec(hoveredForecast.int)} ({hoveredForecast.total > 0 ? fmtDec((hoveredForecast.int / hoveredForecast.total) * 100, 0) : '0'} %)
                      </span>
                      <span className="text-amber-700 font-medium">
                        Extern: {fmtDec(hoveredForecast.ext)} ({hoveredForecast.total > 0 ? fmtDec((hoveredForecast.ext / hoveredForecast.total) * 100, 0) : '0'} %)
                      </span>
                    </div>
                  )}
                </div>

                {/* Responsive SVG stacked bar + trendline chart */}
                <div className="overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${chartGeom.W} ${chartGeom.H}`}
                    className="w-full min-w-[660px] h-auto block"
                    role="img"
                    aria-label="Stapel- och linjediagram över beräknade lokalkostnader"
                  >
                    {/* Horizontal gridlines */}
                    {chartGeom.yTicks.map((val) => {
                      const y = chartGeom.yScale(val);
                      return (
                        <g key={val}>
                          <line
                            x1={chartGeom.padL}
                            y1={y}
                            x2={chartGeom.W - chartGeom.padR}
                            y2={y}
                            stroke="var(--ds-border-soft)"
                            strokeWidth="1"
                          />
                          <text
                            x={chartGeom.padL - 8}
                            y={y + 4}
                            textAnchor="end"
                            fontSize="11"
                            fill="var(--ds-muted)"
                          >
                            {Math.round(val)}
                          </text>
                        </g>
                      );
                    })}

                    {/* Stacked bars */}
                    {forecastData.map((d, i) => {
                      const cx = chartGeom.padL + i * chartGeom.stepX + chartGeom.stepX / 2;
                      const x = cx - chartGeom.barW / 2;
                      const yIntTop = chartGeom.yScale(d.int);
                      const hInt = chartGeom.padT + chartGeom.chartH - yIntTop;
                      const yTotTop = chartGeom.yScale(d.total);
                      const hExt = Math.max(0, yIntTop - yTotTop);
                      const isHovered = hoveredYear === d.year;

                      return (
                        <g
                          key={d.year}
                          onMouseEnter={() => setHoveredYear(d.year)}
                          onMouseLeave={() => setHoveredYear(null)}
                          onFocus={() => setHoveredYear(d.year)}
                          onBlur={() => setHoveredYear(null)}
                          tabIndex={0}
                          className="cursor-pointer outline-none"
                        >
                          {isHovered && (
                            <rect
                              x={cx - chartGeom.stepX / 2 + 2}
                              y={chartGeom.padT}
                              width={chartGeom.stepX - 4}
                              height={chartGeom.chartH}
                              rx="6"
                              fill="var(--ds-accent-soft)"
                            />
                          )}
                          <rect
                            x={x}
                            y={yIntTop}
                            width={chartGeom.barW}
                            height={hInt}
                            fill="#0f766e"
                            rx="2"
                          />
                          <rect
                            x={x}
                            y={yTotTop}
                            width={chartGeom.barW}
                            height={hExt}
                            fill="#d97706"
                            rx="2"
                          />
                          <text
                            x={cx}
                            y={yTotTop - 8}
                            textAnchor="middle"
                            fontSize="10.5"
                            fontWeight="700"
                            fill="var(--ds-ink-strong)"
                          >
                            {fmtDec(d.total)}
                          </text>
                          <text
                            x={cx}
                            y={chartGeom.H - 14}
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight={i === 0 ? '700' : '500'}
                            fill="var(--ds-muted)"
                          >
                            {d.year}
                          </text>
                          <rect
                            x={cx - chartGeom.stepX / 2}
                            y={chartGeom.padT}
                            width={chartGeom.stepX}
                            height={chartGeom.chartH}
                            fill="transparent"
                          />
                        </g>
                      );
                    })}

                    {/* Total trendline */}
                    <polyline
                      fill="none"
                      stroke="var(--ds-ink-strong)"
                      strokeWidth="2"
                      points={chartGeom.linePoints}
                      pointerEvents="none"
                    />
                    {forecastData.map((d, i) => {
                      const cx = chartGeom.padL + i * chartGeom.stepX + chartGeom.stepX / 2;
                      const cy = chartGeom.yScale(d.total);
                      return (
                        <circle
                          key={`pt-${d.year}`}
                          cx={cx}
                          cy={cy}
                          r={hoveredYear === d.year ? 5 : 3.2}
                          fill="var(--ds-ink-strong)"
                          stroke="var(--ds-surface-solid)"
                          strokeWidth="1.5"
                          pointerEvents="none"
                        />
                      );
                    })}
                  </svg>
                </div>
              </>
            )}
          </div>

          {/* Forecast table */}
          {records.length > 0 && (
            <div tabIndex={0} role="region" aria-label="Årlig kostnadsprognos" className="ds-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr
                      className="border-b text-[11px] font-semibold uppercase tracking-wide"
                      style={{
                        borderColor: 'var(--ds-border)',
                        backgroundColor: 'var(--ds-surface-2)',
                        color: 'var(--ds-muted)',
                      }}
                    >
                      <th className="py-2.5 px-4 whitespace-nowrap">År</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Intern (mnkr)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Extern (mnkr)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Totalt (mnkr)</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Intern andel</th>
                      <th className="py-2.5 px-4 text-right whitespace-nowrap">Förändring</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
                    {forecastData.map((d, idx) => {
                      const prev = idx > 0 ? forecastData[idx - 1].total : null;
                      const diff = prev !== null ? d.total - prev : 0;
                      const intShare = d.total > 0 ? (d.int / d.total) * 100 : 0;
                      return (
                        <tr key={d.year} className="transition-colors hover:bg-[var(--ds-accent-soft)]">
                          <td className="py-2.5 px-4 font-semibold tabular-nums whitespace-nowrap" style={{ color: 'var(--ds-ink-strong)' }}>
                            <span>{d.year}</span>
                            {idx === 0 && (
                              <span className="ml-2 px-1.5 py-0.5 text-[10px] rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                                Basår
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                            {fmtDec(d.int)}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                            {fmtDec(d.ext)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-semibold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
                            {fmtDec(d.total)}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                            {fmtDec(intShare)} %
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums whitespace-nowrap" style={{ color: 'var(--ds-muted)' }}>
                            {prev === null ? '–' : `${diff >= 0 ? '+' : ''}${fmtDec(diff)} mnkr`}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          FLIK 3: LOKALBESTÅND (108 POSTER)
          ==================================================================== */}
      {activeTab === 'inventory' && (
        <div className="space-y-4">
          {canEdit && <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={!manualInventory ? 'ds-btn-primary' : 'ds-btn-secondary'} aria-pressed={!manualInventory} onClick={() => { setManualInventory(false); setDeptFilter('ALLA'); setOwnerFilter('ALLA'); }}>Aktivt lokalregister</button>
            <button type="button" className={manualInventory ? 'ds-btn-primary' : 'ds-btn-secondary'} aria-pressed={manualInventory} onClick={() => { setManualInventory(true); setDeptFilter('ALLA'); setOwnerFilter('ALLA'); }}>Lokala arbetsrader</button>
            {manualInventory && <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>Tidigare sparade arbetsrader finns kvar här och räknas inte i nyckeltalen.</span>}
          </div>}
          {/* Filters */}
          <div className="ds-card p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
              <div className="relative flex-1 min-w-48 max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Sök lokal, objektsnr, adress, värd..."
                  className="ds-input pl-9"
                />
              </div>
              <select
                aria-label="Avdelning"
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
                className="ds-input !w-auto cursor-pointer"
              >
                <option value="ALLA">Avdelning: Alla</option>
                {DEPTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
              <select
                aria-label="Fastighetsägare"
                value={ownerFilter}
                onChange={(e) => setOwnerFilter(e.target.value)}
                className="ds-input !w-auto cursor-pointer"
              >
                <option value="ALLA">Ägare: Alla</option>
                <option value="Intern">Intern (Stadsfastigheter)</option>
                <option value="Extern">Extern hyresvärd</option>
                <option value="Avtal via Skånes kommuner">Avtal via Skånes kommuner</option>
              </select>
              <select
                aria-label="Sortera"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
                className="ds-input !w-auto cursor-pointer"
              >
                <option value="name">Sortera: Namn</option>
                <option value="area">Sortera: Yta</option>
                <option value="apartments">Sortera: Lägenheter</option>
                <option value="dept">Sortera: Avdelning</option>
              </select>
              {hasActiveInventoryFilters && (
                <IconActionButton action="clear"
                  type="button"
                  onClick={() => {
                    setSearch('');
                    setDeptFilter('ALLA');
                    setOwnerFilter('ALLA');
                  }}
                  aria-label="Rensa filter"
                  data-tooltip="Rensa filter"
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </IconActionButton>
              )}
            </div>
            <ViewModeToggle mode={viewMode} onChange={setViewMode} />
          </div>

          {/* Live summary strip */}
          <div className="ds-card px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs tabular-nums">
            <div className="flex flex-wrap items-center gap-4">
              <span style={{ color: 'var(--ds-muted)' }}>
                Träffar: <strong style={{ color: 'var(--ds-ink-strong)' }}>{fmtInt(filtered.length)} st</strong>
              </span>
              <span style={{ color: 'var(--ds-muted)' }}>
                Redovisad yta: <strong style={{ color: 'var(--ds-ink-strong)' }}>{fmtInt(totals.area)} m²</strong>
              </span>
              <span style={{ color: 'var(--ds-muted)' }}>
                Lägenheter: <strong style={{ color: 'var(--ds-ink-strong)' }}>{fmtInt(totals.apartments)} lgh</strong>
              </span>
            </div>
          </div>

          {/* Cards or Table */}
          {viewMode === 'cards' ? (
            filtered.length === 0 ? (
              <div className="ds-card p-10 text-center text-sm" style={{ color: 'var(--ds-muted)' }}>
                Inga lokaler i lokalbehovsplanen matchar filtret.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {filtered.map((r) => (
                  <div
                    key={r.id}
                    onClick={() => openInventoryRow(r)}
                    className={`ds-card p-4 space-y-2.5 transition-colors ${
                      (canEdit || r.sourcePropertyId) ? 'cursor-pointer hover:border-[var(--ds-accent)]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                          {r.sourcePropertyId && onOpenProperty ? <button type="button" className="text-left underline-offset-2 hover:underline" onClick={(e) => { e.stopPropagation(); openInventoryRow(r); }}>{r.n}</button> : r.n}
                        </div>
                        {r.occupancyText && <div className="text-xs" style={{ color: 'var(--ds-muted)' }}>{r.occupancyText}</div>}
                        <div className="text-xs font-mono" style={{ color: 'var(--ds-muted)' }}>
                          {r.o && r.o !== '-' ? `Obj ${r.o}` : '—'}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                          DEPT_BADGE_CLASS[r.v] || DEPT_BADGE_CLASS.STAB
                        }`}
                      >
                        {r.v}
                      </span>
                    </div>

                    {r.t && r.t !== '-' && (
                      <div className="text-xs line-clamp-2" style={{ color: 'var(--ds-ink)' }}>
                        {r.t}
                      </div>
                    )}

                    <div className="space-y-1 text-xs" style={{ color: 'var(--ds-muted)' }}>
                      {r.a && r.a !== '-' && (
                        <div className="flex items-center gap-1.5 truncate">
                          <MapPin className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          <span className="truncate">{r.a}</span>
                        </div>
                      )}
                      <div className="flex items-center gap-1.5 truncate">
                        <Building2 className="w-3.5 h-3.5 shrink-0 opacity-70" />
                        <span className="truncate">
                          {r.fk && r.fk !== '-' ? `${r.fk} · ` : ''}
                          {r.fn && r.fn !== '-' ? r.fn : '—'}
                        </span>
                      </div>
                    </div>

                    <div
                      className="pt-2 border-t flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums"
                      style={{ borderColor: 'var(--ds-border-soft)' }}
                    >
                      <span style={{ color: 'var(--ds-ink)' }}>
                        {r.y ? `${fmtInt(r.y)} m²` : '— m²'}
                        {r.l ? ` · ${r.l} lgh` : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {r.s && r.s !== '-' && (
                          <span style={{ color: 'var(--ds-muted)' }}>Slutår {r.s}</span>
                        )}
                        {r.p && r.p !== '-' && (
                          <span className="px-1.5 py-0.5 text-[10px] rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                            {r.p}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div tabIndex={0} role="region" aria-label="Lokalbestånd" className="ds-card overflow-hidden">
              <div className="overflow-x-auto max-h-[640px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10">
                    <tr
                      className="border-b text-[11px] font-semibold uppercase tracking-wide"
                      style={{
                        borderColor: 'var(--ds-border)',
                        backgroundColor: 'var(--ds-surface-2)',
                        color: 'var(--ds-muted)',
                      }}
                    >
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Lokal / Verksamhet</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Avd</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Typ av lokal</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Adress &amp; Objektsnr</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Ägare</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Fastighetsägare</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Yta m²</th>
                      <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Lgh</th>
                      <th className="py-2.5 px-3.5 whitespace-nowrap">Slutår / Samnyttjande</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
                    {filtered.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => openInventoryRow(r)}
                        className={`transition-colors ${
                          (canEdit || r.sourcePropertyId) ? 'cursor-pointer hover:bg-[var(--ds-accent-soft)]' : ''
                        }`}
                      >
                        <td className="py-2.5 px-3.5 font-semibold whitespace-nowrap" style={{ color: 'var(--ds-ink-strong)' }}>
                          {r.sourcePropertyId && onOpenProperty ? <button type="button" className="text-left underline-offset-2 hover:underline" onClick={(e) => { e.stopPropagation(); openInventoryRow(r); }}>{r.n}</button> : r.n}
                          {r.occupancyText && <div className="text-xs font-normal whitespace-normal" style={{ color: 'var(--ds-muted)' }}>{r.occupancyText}</div>}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                              DEPT_BADGE_CLASS[r.v] || DEPT_BADGE_CLASS.STAB
                            }`}
                          >
                            {r.v}
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 max-w-[210px] truncate" style={{ color: 'var(--ds-ink)' }}>
                          {r.t || '—'}
                        </td>
                        <td className="py-2.5 px-3.5 max-w-[210px]">
                          <div className="truncate" style={{ color: 'var(--ds-ink)' }}>
                            {r.a && r.a !== '-' ? r.a : '—'}
                          </div>
                          <div className="text-[11px] font-mono truncate" style={{ color: 'var(--ds-muted)' }}>
                            {r.o && r.o !== '-' ? `Obj: ${r.o}` : '—'}
                          </div>
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-md border ${
                              r.fk === 'Intern'
                                ? 'bg-teal-50 text-teal-800 border-teal-200'
                                : r.fk === 'Extern'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {r.fk || '—'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3.5 max-w-[190px] truncate" style={{ color: 'var(--ds-muted)' }}>
                          {r.fn && r.fn !== '-' ? r.fn : '—'}
                        </td>
                        <td className="py-2.5 px-3.5 text-right tabular-nums whitespace-nowrap" style={{ color: 'var(--ds-ink)' }}>
                          {r.y > 0 ? fmtInt(r.y) : '–'}
                        </td>
                        <td className="py-2.5 px-3.5 text-right tabular-nums whitespace-nowrap" style={{ color: 'var(--ds-ink)' }}>
                          {r.l > 0 ? r.l : '–'}
                        </td>
                        <td className="py-2.5 px-3.5 whitespace-nowrap">
                          <div style={{ color: 'var(--ds-ink)' }}>
                            {r.s && r.s !== '-' ? `Slutår: ${r.s}` : '–'}
                          </div>
                          {r.p && r.p !== '-' && (
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 text-[10px] rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">
                              {r.p}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                    {filtered.length === 0 && (
                      <tr>
                        <td colSpan={9} className="text-center py-10 text-sm" style={{ color: 'var(--ds-muted)' }}>
                          Inga lokaler i lokalbehovsplanen matchar filtret.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Centered themed modal */}
      {modalOpen && (
        <div
          className="ds-modal-backdrop"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editing ? 'Redigera lokalpost' : 'Ny lokalpost'}
        >
          <form
            className="ds-modal-panel max-w-lg"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => void handleSave(e)}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between gap-2 shrink-0"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                {editing ? 'Redigera lokalpost' : 'Ny lokalpost'}
              </h3>
              <IconActionButton action="close"
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Stäng"
                data-tooltip="Stäng"
                data-tooltip-align="right"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Namn *
                  </label>
                  <input
                    required
                    value={form.n}
                    onChange={(e) => setForm((f) => ({ ...f, n: e.target.value }))}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Avdelning
                  </label>
                  <select
                    value={form.v}
                    onChange={(e) => setForm((f) => ({ ...f, v: e.target.value as LbpDeptCode }))}
                    className="ds-input cursor-pointer"
                  >
                    {DEPTS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Objektnummer
                  </label>
                  <input
                    value={form.o}
                    onChange={(e) => setForm((f) => ({ ...f, o: e.target.value }))}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Adress
                  </label>
                  <input
                    value={form.a}
                    onChange={(e) => setForm((f) => ({ ...f, a: e.target.value }))}
                    className="ds-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Ägartyp
                  </label>
                  <select
                    value={form.fk}
                    onChange={(e) => setForm((f) => ({ ...f, fk: e.target.value }))}
                    className="ds-input cursor-pointer"
                  >
                    <option value="Intern">Intern</option>
                    <option value="Extern">Extern</option>
                    <option value="Avtal via Skånes kommuner">Avtal via Skånes kommuner</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Fastighetsägare
                  </label>
                  <input
                    value={form.fn}
                    onChange={(e) => setForm((f) => ({ ...f, fn: e.target.value }))}
                    className="ds-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Yta (m²)
                  </label>
                  <input
                    type="number"
                    value={form.y}
                    onChange={(e) => setForm((f) => ({ ...f, y: e.target.value }))}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Lägenheter
                  </label>
                  <input
                    type="number"
                    value={form.l}
                    onChange={(e) => setForm((f) => ({ ...f, l: e.target.value }))}
                    className="ds-input"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Slutår
                  </label>
                  <input
                    value={form.s}
                    onChange={(e) => setForm((f) => ({ ...f, s: e.target.value }))}
                    placeholder="T.ex. 2029"
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                    Samnyttjande
                  </label>
                  <input
                    value={form.p}
                    onChange={(e) => setForm((f) => ({ ...f, p: e.target.value }))}
                    placeholder="T.ex. Nyckelfördelning"
                    className="ds-input"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-ink)' }}>
                  Verksamhetstyp
                </label>
                <input
                  value={form.t}
                  onChange={(e) => setForm((f) => ({ ...f, t: e.target.value }))}
                  className="ds-input"
                />
              </div>
            </div>

            <div
              className="px-5 py-3.5 border-t flex items-center justify-between gap-2 shrink-0"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              {editing ? (
                <PurgeOnly><IconActionButton action="delete"
                  type="button"
                  onClick={() => void handleDelete(editing.id)}
                  aria-label="Ta bort"
                  data-tooltip="Ta bort"
                  data-tooltip-align="left"
                  className="ds-icon-btn ds-btn-secondary text-rose-600 hover:bg-rose-50 hover:border-rose-200 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </IconActionButton></PurgeOnly>
              ) : (
                <span />
              )}
              <button type="submit" className="ds-btn-primary cursor-pointer">
                Spara
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
