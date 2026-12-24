import { IconActionButton } from './IconActionButton';
import React, { useMemo, useRef, useState } from 'react';
import { AppUser, Property, WorkOrder } from '../types/index.ts';
import { FAULT_CATEGORIES } from '../utils/fastighetDomain.ts';
import { formatDate } from '../utils/formatters.ts';
import {
  AnalyticsBucket,
  AnalyticsCategoryMode,
  AnalyticsDimension,
  AnalyticsFilterState,
  AnalyticsMetric,
  AnalyticsPeriod,
  AnalyticsPriorityFilter,
  AnalyticsStatusFilter,
  buildWorkorderAnalytics,
  CategoryIssueFlag,
  CategoryKeywordRules,
  formatResolutionDuration,
  getWorkOrderResolutionHours,
  isClosedWorkOrder,
  loadCategoryKeywordRules,
  MISSING_CATEGORY_LABEL,
  resetCategoryKeywordRules,
  resolveWorkOrderAssigneeInfo,
  saveCategoryKeywordRules,
} from '../utils/workorderAnalytics.ts';
import {
  ArrowRight,
  BarChart3,
  Building2,
  Calendar,
  Check,
  CheckSquare,
  ExternalLink,
  Filter,
  FolderTree,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Square,
  Tag,
  User,
  Users,
  X,
} from 'lucide-react';

interface WorkorderAnalyticsViewProps {
  workorders: WorkOrder[];
  properties: Property[];
  users: AppUser[];
  canEdit: boolean;
  onUpdateWorkOrder: (id: string, updates: Partial<WorkOrder>) => Promise<void>;
  onOpenWorkOrder: (workOrderId: string) => void;
}

interface DrilldownSelection {
  title: string;
  subtitle: string;
  workOrderIds: string[];
}

type CleanupTab = 'queue' | 'rules';
type QueueFilter = 'all' | 'missing' | 'generic_other' | 'mismatch';

const DIMENSION_OPTIONS: Array<{
  key: AnalyticsDimension;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'month', label: 'Per månad', Icon: Calendar },
  { key: 'property', label: 'Per fastighet', Icon: Building2 },
  { key: 'category', label: 'Per kategori', Icon: Tag },
  { key: 'group', label: 'Per grupp', Icon: Users },
  { key: 'user', label: 'Per användare', Icon: User },
];

const PERIOD_OPTIONS: Array<{ key: AnalyticsPeriod; label: string }> = [
  { key: 'all', label: 'Alla år' },
  { key: '12m', label: 'Senaste 12 mån' },
  { key: 'ytd', label: 'I år' },
  { key: '90d', label: 'Senaste 90 dagar' },
  { key: '30d', label: 'Senaste 30 dagar' },
  { key: 'custom', label: 'Anpassat intervall' },
];

const DEFAULT_FILTERS: AnalyticsFilterState = {
  period: 'all',
  fromDate: '',
  toDate: '',
  status: 'all',
  priority: 'all',
  propertyId: 'all',
  includeArchived: false,
  categoryMode: 'registered',
};

export const WorkorderAnalyticsView: React.FC<WorkorderAnalyticsViewProps> = ({
  workorders,
  properties,
  users,
  canEdit,
  onUpdateWorkOrder,
  onOpenWorkOrder,
}) => {
  const [filters, setFilters] = useState<AnalyticsFilterState>(DEFAULT_FILTERS);
  const [dimension, setDimension] = useState<AnalyticsDimension>('month');
  const [metric, setMetric] = useState<AnalyticsMetric>('count');
  const [chartSearch, setChartSearch] = useState('');
  const [showAllBuckets, setShowAllBuckets] = useState(false);

  const [rules, setRules] = useState<CategoryKeywordRules>(() => loadCategoryKeywordRules());
  const [drilldown, setDrilldown] = useState<DrilldownSelection | null>(null);
  const [showAllDrilldown, setShowAllDrilldown] = useState(false);

  // Free-text quick rule assignment
  const [assigningWord, setAssigningWord] = useState<string | null>(null);
  const [assignTargetCategory, setAssignTargetCategory] = useState<string>(FAULT_CATEGORIES[0]);

  // Cleanup & rule editor workbench state
  const [cleanupTab, setCleanupTab] = useState<CleanupTab>('queue');
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('all');
  const [selectedQueueIds, setSelectedQueueIds] = useState<Record<string, boolean>>({});
  const [rowCategoryOverrides, setRowCategoryOverrides] = useState<Record<string, string>>({});
  const [applyingBulk, setApplyingBulk] = useState(false);
  const [bulkProgress, setBulkProgress] = useState<{ done: number; total: number } | null>(null);
  const [bulkMessage, setBulkMessage] = useState<{ kind: 'ok' | 'warn'; text: string } | null>(null);

  const [selectedRuleCategory, setSelectedRuleCategory] = useState<string>(FAULT_CATEGORIES[0]);
  const [newKeywordInput, setNewKeywordInput] = useState('');

  const cleanupSectionRef = useRef<HTMLDivElement | null>(null);
  const drilldownSectionRef = useRef<HTMLDivElement | null>(null);

  const analytics = useMemo(
    () =>
      buildWorkorderAnalytics({
        workorders,
        properties,
        users,
        filters,
        rules,
      }),
    [workorders, properties, users, filters, rules]
  );

  const workOrderById = useMemo(() => {
    const map = new Map<string, WorkOrder>();
    for (const wo of workorders) map.set(wo.id, wo);
    return map;
  }, [workorders]);

  const propertyById = useMemo(() => {
    const map = new Map<string, Property>();
    for (const p of properties) map.set(p.id, p);
    return map;
  }, [properties]);

  const activeBuckets = useMemo(() => {
    const raw = analytics.buckets[dimension] || [];
    const q = chartSearch.trim().toLowerCase();
    const filtered = q
      ? raw.filter(
          (b) =>
            b.label.toLowerCase().includes(q) ||
            (b.sublabel && b.sublabel.toLowerCase().includes(q))
        )
      : raw;

    if (metric === 'resolution' && dimension !== 'month') {
      return [...filtered].sort((a, b) => {
        const av = a.resolution.meanHours ?? -1;
        const bv = b.resolution.meanHours ?? -1;
        return bv - av || b.totalCount - a.totalCount;
      });
    }
    return filtered;
  }, [analytics.buckets, dimension, chartSearch, metric]);

  const visibleBuckets = useMemo(() => {
    if (dimension === 'month' || showAllBuckets) return activeBuckets;
    return activeBuckets.slice(0, 12);
  }, [activeBuckets, dimension, showAllBuckets]);

  const maxMetricValue = useMemo(() => {
    let maxVal = 0;
    for (const b of visibleBuckets) {
      if (metric === 'count') {
        if (b.totalCount > maxVal) maxVal = b.totalCount;
      } else {
        const mean = b.resolution.meanHours ?? 0;
        const med = b.resolution.medianHours ?? 0;
        if (mean > maxVal) maxVal = mean;
        if (med > maxVal) maxVal = med;
      }
    }
    return maxVal > 0 ? maxVal : 1;
  }, [visibleBuckets, metric]);

  // Suggestions queue items
  const suggestionItems = useMemo(() => {
    return analytics.filteredWorkOrders
      .map((wo) => ({
        wo,
        analysis: analytics.analysesById[wo.id],
      }))
      .filter((entry) => {
        if (!entry.analysis) return false;
        if (entry.analysis.issueFlag === 'ok') return false;
        if (queueFilter !== 'all' && entry.analysis.issueFlag !== queueFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const aHasSugg = a.analysis.suggestedCategory ? 1 : 0;
        const bHasSugg = b.analysis.suggestedCategory ? 1 : 0;
        if (bHasSugg !== aHasSugg) return bHasSugg - aHasSugg;
        return b.analysis.score - a.analysis.score;
      });
  }, [analytics.filteredWorkOrders, analytics.analysesById, queueFilter]);

  const queueCounts = useMemo(() => {
    let missing = 0;
    let genericOther = 0;
    let mismatch = 0;
    for (const wo of analytics.filteredWorkOrders) {
      const flag = analytics.analysesById[wo.id]?.issueFlag;
      if (flag === 'missing') missing += 1;
      else if (flag === 'generic_other') genericOther += 1;
      else if (flag === 'mismatch') mismatch += 1;
    }
    return {
      all: missing + genericOther + mismatch,
      missing,
      generic_other: genericOther,
      mismatch,
    };
  }, [analytics.filteredWorkOrders, analytics.analysesById]);

  const drilldownWorkOrders = useMemo(() => {
    if (!drilldown) return [];
    const list: WorkOrder[] = [];
    for (const id of drilldown.workOrderIds) {
      const wo = workOrderById.get(id);
      if (wo) list.push(wo);
    }
    return list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [drilldown, workOrderById]);

  const openDrilldown = (title: string, subtitle: string, workOrderIds: string[]) => {
    setDrilldown({ title, subtitle, workOrderIds });
    setShowAllDrilldown(false);
    window.setTimeout(() => {
      drilldownSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
  };

  const handleUpdateRules = (next: CategoryKeywordRules) => {
    setRules(next);
    saveCategoryKeywordRules(next);
  };

  const handleAddKeywordsToCategory = (category: string, rawInput: string) => {
    const pieces = rawInput
      .split(/[,;\n]+/)
      .map((s) => s.trim().toLowerCase())
      .filter((s) => s.length >= 2);
    if (pieces.length === 0) return;
    const current = rules[category] || [];
    const merged = Array.from(new Set([...current, ...pieces]));
    handleUpdateRules({ ...rules, [category]: merged });
  };

  const handleRemoveKeywordFromCategory = (category: string, keyword: string) => {
    const current = rules[category] || [];
    handleUpdateRules({
      ...rules,
      [category]: current.filter((k) => k !== keyword),
    });
  };

  const handleResetRules = () => {
    const defaults = resetCategoryKeywordRules();
    setRules(defaults);
    setBulkMessage({ kind: 'ok', text: 'Sökordsreglerna återställdes till standard.' });
  };

  const handleConfirmQuickWordRule = (word: string, targetCategory: string) => {
    handleAddKeywordsToCategory(targetCategory, word);
    setAssigningWord(null);
    setBulkMessage({
      kind: 'ok',
      text: `Lade till "${word}" under ${targetCategory}. Analysen uppdaterades direkt.`,
    });
  };

  const getTargetCategoryForRow = (woId: string, suggested: string | null): string => {
    return rowCategoryOverrides[woId] ?? suggested ?? '';
  };

  const toggleQueueRow = (woId: string) => {
    setSelectedQueueIds((prev) => ({ ...prev, [woId]: !prev[woId] }));
  };

  const selectHighConfidenceSuggestions = () => {
    const next: Record<string, boolean> = {};
    for (const item of suggestionItems) {
      if (item.analysis.suggestedCategory && item.analysis.confidence === 'hög') {
        next[item.wo.id] = true;
      }
    }
    setSelectedQueueIds(next);
  };

  const selectAllWithSuggestion = () => {
    const next: Record<string, boolean> = {};
    for (const item of suggestionItems) {
      const target = getTargetCategoryForRow(item.wo.id, item.analysis.suggestedCategory);
      if (target) next[item.wo.id] = true;
    }
    setSelectedQueueIds(next);
  };

  const clearQueueSelection = () => {
    setSelectedQueueIds({});
  };

  const selectedApplicableItems = useMemo(() => {
    return suggestionItems
      .filter((item) => selectedQueueIds[item.wo.id])
      .map((item) => ({
        wo: item.wo,
        targetCategory: getTargetCategoryForRow(item.wo.id, item.analysis.suggestedCategory),
      }))
      .filter((entry) => Boolean(entry.targetCategory));
  }, [suggestionItems, selectedQueueIds, rowCategoryOverrides]);

  const handleApplyBulkCategories = async () => {
    if (!canEdit || applyingBulk || selectedApplicableItems.length === 0) return;
    setApplyingBulk(true);
    setBulkMessage(null);
    setBulkProgress({ done: 0, total: selectedApplicableItems.length });

    let succeeded = 0;
    let failed = 0;
    const completedIds = new Set<string>();

    for (let i = 0; i < selectedApplicableItems.length; i++) {
      const { wo, targetCategory } = selectedApplicableItems[i];
      try {
        await onUpdateWorkOrder(wo.id, { faultCategory: targetCategory });
        succeeded += 1;
        completedIds.add(wo.id);
      } catch {
        failed += 1;
      }
      setBulkProgress({ done: i + 1, total: selectedApplicableItems.length });
    }

    setSelectedQueueIds((prev) => {
      const next = { ...prev };
      for (const id of completedIds) delete next[id];
      return next;
    });
    setApplyingBulk(false);
    setBulkProgress(null);

    if (failed === 0) {
      setBulkMessage({
        kind: 'ok',
        text: `${succeeded} ${succeeded === 1 ? 'ärende' : 'ärenden'} fick ny kategori.`,
      });
    } else {
      setBulkMessage({
        kind: 'warn',
        text: `${succeeded} uppdaterades, men ${failed} kunde inte sparas.`,
      });
    }
  };

  const isFiltered =
    filters.period !== 'all' ||
    filters.status !== 'all' ||
    filters.priority !== 'all' ||
    filters.propertyId !== 'all' ||
    filters.includeArchived;

  const issueLabel = (flag: CategoryIssueFlag): string => {
    if (flag === 'missing') return 'Saknar kategori';
    if (flag === 'generic_other') return 'Står som Övrigt';
    if (flag === 'mismatch') return 'Möjlig felkategori';
    return 'OK';
  };

  const renderBucketBar = (bucket: AnalyticsBucket) => {
    const isSelected = drilldown?.title === bucket.label && drilldown.workOrderIds.length === bucket.workOrderIds.length;
    if (metric === 'count') {
      const totalPct = Math.max(2, Math.round((bucket.totalCount / maxMetricValue) * 100));
      const closedRatio = bucket.totalCount > 0 ? (bucket.closedCount / bucket.totalCount) * 100 : 0;
      return (
        <button
          key={bucket.key}
          type="button"
          onClick={() =>
            openDrilldown(
              bucket.label,
              `${bucket.totalCount} ärenden · ${bucket.openCount} öppna · ${bucket.closedCount} avslutade · Medel ${formatResolutionDuration(bucket.resolution.meanHours)} · Median ${formatResolutionDuration(bucket.resolution.medianHours)}`,
              bucket.workOrderIds
            )
          }
          className="w-full text-left px-3 py-2.5 rounded-lg transition-colors cursor-pointer group focus-visible:outline-2 focus-visible:outline-offset-2"
          style={{
            backgroundColor: isSelected ? 'var(--ds-accent-soft)' : 'transparent',
            borderBottom: '1px solid var(--ds-border-soft)',
          }}
        >
          <div className="grid grid-cols-1 md:grid-cols-[minmax(180px,240px)_1fr_auto] items-center gap-2 md:gap-4">
            <div className="min-w-0">
              <div
                className="text-sm font-semibold truncate group-hover:underline"
                style={{ color: 'var(--ds-ink)' }}
              >
                {bucket.label}
              </div>
              {bucket.sublabel && (
                <div className="text-xs truncate" style={{ color: 'var(--ds-muted)' }}>
                  {bucket.sublabel}
                </div>
              )}
            </div>

            <div className="w-full">
              <div
                className="h-5 w-full rounded overflow-hidden flex"
                style={{ backgroundColor: 'var(--ds-surface-3)' }}
              >
                <div
                  className="h-full flex overflow-hidden rounded transition-opacity group-hover:opacity-90"
                  style={{ width: `${totalPct}%` }}
                >
                  <div
                    className="h-full"
                    style={{
                      width: `${closedRatio}%`,
                      backgroundColor: 'var(--ds-accent)',
                    }}
                    title={`Avslutade: ${bucket.closedCount}`}
                  />
                  <div
                    className="h-full flex-1"
                    style={{
                      backgroundColor: 'var(--ds-accent)',
                      opacity: 0.42,
                    }}
                    title={`Öppna: ${bucket.openCount}`}
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-0.5 text-xs font-mono tabular-nums whitespace-nowrap">
              <span className="font-bold text-sm" style={{ color: 'var(--ds-ink)' }}>
                {bucket.totalCount}
              </span>
              <span style={{ color: 'var(--ds-muted)' }}>
                {bucket.sharePct.toFixed(1).replace('.', ',')}%
              </span>
              <span aria-hidden="true" style={{ color: 'var(--ds-border)' }}>
                ·
              </span>
              <span style={{ color: 'var(--ds-muted)' }} title="Öppna / Avslutade">
                {bucket.openCount} öp / {bucket.closedCount} avs
              </span>
              <span aria-hidden="true" style={{ color: 'var(--ds-border)' }}>
                ·
              </span>
              <span style={{ color: 'var(--ds-muted)' }} title="Medel / Median lösningstid">
                {formatResolutionDuration(bucket.resolution.meanHours)} /{' '}
                {formatResolutionDuration(bucket.resolution.medianHours)}
              </span>
            </div>
          </div>
        </button>
      );
    }

    // Resolution time bar mode (Mean + Median side-by-side dual bars)
    const meanPct =
      bucket.resolution.meanHours !== null
        ? Math.max(2, Math.round((bucket.resolution.meanHours / maxMetricValue) * 100))
        : 0;
    const medianPct =
      bucket.resolution.medianHours !== null
        ? Math.max(2, Math.round((bucket.resolution.medianHours / maxMetricValue) * 100))
        : 0;

    return (
      <button
        key={bucket.key}
        type="button"
        onClick={() =>
          openDrilldown(
            bucket.label,
            `${bucket.totalCount} ärenden · ${bucket.resolution.resolvedCount} avslutade med tid · Medel ${formatResolutionDuration(bucket.resolution.meanHours)} · Median ${formatResolutionDuration(bucket.resolution.medianHours)}`,
            bucket.workOrderIds
          )
        }
        className="w-full text-left px-3 py-2.5 rounded-lg transition-colors cursor-pointer group"
        style={{
          backgroundColor: isSelected ? 'var(--ds-accent-soft)' : 'transparent',
          borderBottom: '1px solid var(--ds-border-soft)',
        }}
      >
        <div className="grid grid-cols-1 md:grid-cols-[minmax(180px,240px)_1fr_auto] items-center gap-2 md:gap-4">
          <div className="min-w-0">
            <div
              className="text-sm font-semibold truncate group-hover:underline"
              style={{ color: 'var(--ds-ink)' }}
            >
              {bucket.label}
            </div>
            <div className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
              {bucket.resolution.resolvedCount} avslutade av {bucket.totalCount}
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="text-[11px] w-12 shrink-0" style={{ color: 'var(--ds-muted)' }}>
                Medel
              </span>
              <div
                className="h-3 flex-1 rounded overflow-hidden"
                style={{ backgroundColor: 'var(--ds-surface-3)' }}
              >
                {meanPct > 0 && (
                  <div
                    className="h-full rounded"
                    style={{ width: `${meanPct}%`, backgroundColor: 'var(--ds-accent)' }}
                  />
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] w-12 shrink-0" style={{ color: 'var(--ds-muted)' }}>
                Median
              </span>
              <div
                className="h-3 flex-1 rounded overflow-hidden"
                style={{ backgroundColor: 'var(--ds-surface-3)' }}
              >
                {medianPct > 0 && (
                  <div
                    className="h-full rounded"
                    style={{ width: `${medianPct}%`, backgroundColor: 'var(--ds-ok)' }}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 text-xs font-mono tabular-nums whitespace-nowrap">
            <div className="text-right">
              <div className="font-bold" style={{ color: 'var(--ds-ink)' }}>
                {formatResolutionDuration(bucket.resolution.meanHours)}
              </div>
              <div style={{ color: 'var(--ds-ok)' }}>
                {formatResolutionDuration(bucket.resolution.medianHours)}
              </div>
            </div>
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="space-y-5">
      {/* Global Filter Bar */}
      <div className="ds-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Filter className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
            <select
              aria-label="Tidsperiod"
              value={filters.period}
              onChange={(e) => {
                setDrilldown(null);
                setFilters((prev) => ({ ...prev, period: e.target.value as AnalyticsPeriod }));
              }}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer"
              style={{
                backgroundColor: 'var(--ds-surface-solid)',
                borderColor: 'var(--ds-border)',
                color: 'var(--ds-ink)',
              }}
            >
              {PERIOD_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>

            {filters.period === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  aria-label="Från datum"
                  value={filters.fromDate}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, fromDate: e.target.value }))
                  }
                  className="px-2 py-1.5 text-xs font-mono rounded-lg border"
                  style={{
                    backgroundColor: 'var(--ds-surface-solid)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                  }}
                />
                <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                  –
                </span>
                <input
                  type="date"
                  aria-label="Till datum"
                  value={filters.toDate}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, toDate: e.target.value }))
                  }
                  className="px-2 py-1.5 text-xs font-mono rounded-lg border"
                  style={{
                    backgroundColor: 'var(--ds-surface-solid)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                  }}
                />
              </div>
            )}

            {/* Status segmented control */}
            <div
              className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border"
              style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)' }}
            >
              {(
                [
                  ['all', 'Alla'],
                  ['open', 'Öppna'],
                  ['closed', 'Avslutade'],
                ] as Array<[AnalyticsStatusFilter, string]>
              ).map(([stKey, stLabel]) => (
                <button
                  key={stKey}
                  type="button"
                  onClick={() => {
                    setDrilldown(null);
                    setFilters((prev) => ({ ...prev, status: stKey }));
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors"
                  style={
                    filters.status === stKey
                      ? { backgroundColor: 'var(--ds-surface-solid)', color: 'var(--ds-ink)' }
                      : { color: 'var(--ds-muted)' }
                  }
                >
                  {stLabel}
                </button>
              ))}
            </div>

            <select
              aria-label="Prioritet"
              value={filters.priority}
              onChange={(e) => {
                setDrilldown(null);
                setFilters((prev) => ({
                  ...prev,
                  priority: e.target.value as AnalyticsPriorityFilter,
                }));
              }}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer"
              style={{
                backgroundColor: 'var(--ds-surface-solid)',
                borderColor: 'var(--ds-border)',
                color: 'var(--ds-ink)',
              }}
            >
              <option value="all">Alla prioriteter</option>
              <option value="1">Prio 1 (Akut)</option>
              <option value="2">Prio 2 (Normal)</option>
              <option value="3">Prio 3 (Låg)</option>
            </select>

            <select
              aria-label="Fastighet"
              value={filters.propertyId}
              onChange={(e) => {
                setDrilldown(null);
                setFilters((prev) => ({ ...prev, propertyId: e.target.value }));
              }}
              className="px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer max-w-[220px]"
              style={{
                backgroundColor: 'var(--ds-surface-solid)',
                borderColor: 'var(--ds-border)',
                color: 'var(--ds-ink)',
              }}
            >
              <option value="all">Alla fastigheter ({properties.length})</option>
              {properties.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>

            <label
              className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none whitespace-nowrap"
              style={{ color: 'var(--ds-muted)' }}
            >
              <input
                type="checkbox"
                checked={filters.includeArchived}
                onChange={(e) =>
                  setFilters((prev) => ({ ...prev, includeArchived: e.target.checked }))
                }
                className="rounded"
              />
              <span>Inkl. arkiverade</span>
            </label>

            {isFiltered && (
              <IconActionButton action="reset"
                type="button"
                onClick={() => {
                  setDrilldown(null);
                  setFilters((prev) => ({
                    ...DEFAULT_FILTERS,
                    categoryMode: prev.categoryMode,
                  }));
                }}
                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md cursor-pointer hover:underline whitespace-nowrap"
                style={{ color: 'var(--ds-accent)' }}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Nollställ filter</span>
              </IconActionButton>
            )}
          </div>

          {/* Registered vs Virtual Keyword Analysis toggle */}
          <div className="flex flex-wrap items-center gap-2 max-w-full">
            <span className="text-xs whitespace-nowrap" style={{ color: 'var(--ds-muted)' }}>
              Kategorikälla:
            </span>
            <div
              className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-lg border max-w-full overflow-x-auto"
              style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)' }}
            >
              {(
                [
                  ['registered', 'Registrerad', 'Registrerad kategori'],
                  ['virtual', 'Sökord', 'Sökordsanalys (virtuell)'],
                ] as Array<[AnalyticsCategoryMode, string, string]>
              ).map(([modeKey, modeLabel, modeTip]) => (
                <button
                  key={modeKey}
                  type="button"
                  title={modeTip}
                  onClick={() => {
                    setDrilldown(null);
                    setFilters((prev) => ({ ...prev, categoryMode: modeKey }));
                  }}
                  className="px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors"
                  style={
                    filters.categoryMode === modeKey
                      ? { backgroundColor: 'var(--ds-accent)', color: 'var(--ds-accent-ink)' }
                      : { color: 'var(--ds-muted)' }
                  }
                >
                  {modeLabel}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ds-card p-4 space-y-1">
          <div className="text-xs font-medium" style={{ color: 'var(--ds-muted)' }}>
            Antal ärenden
          </div>
          <div
            className="text-3xl font-bold font-mono tabular-nums tracking-tight"
            style={{ color: 'var(--ds-ink)' }}
          >
            {analytics.totalCount}
          </div>
          <div className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {analytics.openCount} öppna · {analytics.closedCount} avslutade
          </div>
        </div>

        <div className="ds-card p-4 space-y-1">
          <div className="text-xs font-medium" style={{ color: 'var(--ds-muted)' }}>
            Medeltid till lösning
          </div>
          <div
            className="text-3xl font-bold font-mono tabular-nums tracking-tight"
            style={{ color: 'var(--ds-ink)' }}
          >
            {formatResolutionDuration(analytics.resolution.meanHours)}
          </div>
          <div className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {analytics.resolution.resolvedCount > 0
              ? `Baserat på ${analytics.resolution.resolvedCount} avslutade`
              : 'Inga avslutade ärenden i urvalet'}
          </div>
        </div>

        <div className="ds-card p-4 space-y-1">
          <div className="text-xs font-medium" style={{ color: 'var(--ds-muted)' }}>
            Mediantid till lösning
          </div>
          <div
            className="text-3xl font-bold font-mono tabular-nums tracking-tight"
            style={{ color: 'var(--ds-ok)' }}
          >
            {formatResolutionDuration(analytics.resolution.medianHours)}
          </div>
          <div className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {analytics.resolution.resolvedCount > 0
              ? `Min ${formatResolutionDuration(analytics.resolution.minHours)} · Max ${formatResolutionDuration(analytics.resolution.maxHours)}`
              : 'Tål enstaka långtidsärenden'}
          </div>
        </div>

        <div className="ds-card p-4 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium" style={{ color: 'var(--ds-muted)' }}>
              Kategoritäckning
            </span>
            {analytics.suggestionCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setCleanupTab('queue');
                  cleanupSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="text-xs font-semibold hover:underline cursor-pointer whitespace-nowrap"
                style={{ color: 'var(--ds-accent)' }}
              >
                Granska {analytics.suggestionCount} förslag
              </button>
            )}
          </div>
          <div
            className="text-3xl font-bold font-mono tabular-nums tracking-tight"
            style={{ color: 'var(--ds-ink)' }}
          >
            {analytics.categorizedPct.toFixed(0)}%
          </div>
          <div className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {analytics.missingCategoryCount} saknar · {analytics.genericOtherCount} Övrigt ·{' '}
            {analytics.mismatchCount} möjlig felkat.
          </div>
        </div>
      </div>

      {/* Main Interactive Dimension Bar Chart */}
      <div className="ds-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3" style={{ borderBottom: '1px solid var(--ds-border-soft)' }}>
          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg border"
              style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)' }}
            >
              {DIMENSION_OPTIONS.map(({ key, label, Icon }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setDimension(key);
                    setChartSearch('');
                    setShowAllBuckets(false);
                    setDrilldown(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors"
                  style={
                    dimension === key
                      ? { backgroundColor: 'var(--ds-surface-solid)', color: 'var(--ds-ink)' }
                      : { color: 'var(--ds-muted)' }
                  }
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {dimension !== 'month' && (
              <div className="relative">
                <Search
                  className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2"
                  style={{ color: 'var(--ds-muted)' }}
                />
                <input
                  type="text"
                  value={chartSearch}
                  onChange={(e) => setChartSearch(e.target.value)}
                  placeholder="Filtrera staplar..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border w-44"
                  style={{
                    backgroundColor: 'var(--ds-surface-solid)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                  }}
                />
              </div>
            )}

            <div
              className="inline-flex flex-wrap items-center gap-0.5 p-0.5 rounded-lg border max-w-full overflow-x-auto"
              style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)' }}
            >
              {(
                [
                  ['count', 'Antal', 'Antal ärenden'],
                  ['resolution', 'Lösningstid', 'Lösningstid (Medel & Median)'],
                ] as Array<[AnalyticsMetric, string, string]>
              ).map(([mKey, mLabel, mTip]) => (
                <button
                  key={mKey}
                  type="button"
                  title={mTip}
                  onClick={() => setMetric(mKey)}
                  className="px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer transition-colors"
                  style={
                    metric === mKey
                      ? { backgroundColor: 'var(--ds-surface-solid)', color: 'var(--ds-ink)' }
                      : { color: 'var(--ds-muted)' }
                  }
                >
                  {mLabel}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Context & Legend */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs" style={{ color: 'var(--ds-muted)' }}>
          <div>
            Klicka på valfri stapel för att visa underliggande ärenden.
            {dimension === 'category' && filters.categoryMode === 'virtual' && (
              <span> · Visar virtuell fördelning enligt lokal sökordsmotor.</span>
            )}
          </div>
          <div className="flex items-center gap-4">
            {metric === 'count' ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 h-2.5 rounded-xs"
                    style={{ backgroundColor: 'var(--ds-accent)' }}
                  />
                  Avslutade
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 h-2.5 rounded-xs"
                    style={{ backgroundColor: 'var(--ds-accent)', opacity: 0.42 }}
                  />
                  Öppna
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 h-2.5 rounded-xs"
                    style={{ backgroundColor: 'var(--ds-accent)' }}
                  />
                  Medeltid
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span
                    className="inline-block w-3 h-2.5 rounded-xs"
                    style={{ backgroundColor: 'var(--ds-ok)' }}
                  />
                  Mediantid
                </span>
              </>
            )}
          </div>
        </div>

        {/* Chart Area */}
        {visibleBuckets.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <BarChart3 className="w-8 h-8 mx-auto opacity-40" style={{ color: 'var(--ds-muted)' }} />
            <p className="text-sm font-medium" style={{ color: 'var(--ds-ink)' }}>
              Inga ärenden matchar aktuellt urval.
            </p>
            {isFiltered && (
              <button
                type="button"
                onClick={() => setFilters(DEFAULT_FILTERS)}
                className="text-xs font-semibold hover:underline cursor-pointer"
                style={{ color: 'var(--ds-accent)' }}
              >
                Visa alla ärenden
              </button>
            )}
          </div>
        ) : dimension === 'month' ? (
          /* Vertical Bar Chart for Monthly Timeline */
          <div className="space-y-4">
            <div className="overflow-x-auto pb-2">
              <div
                className="flex items-end gap-2.5 min-w-max px-2 pt-6 pb-2"
                style={{ minHeight: '240px' }}
              >
                {visibleBuckets.map((b) => {
                  const isSelected =
                    drilldown?.title === b.label &&
                    drilldown.workOrderIds.length === b.workOrderIds.length;
                  if (metric === 'count') {
                    const totalH = Math.max(8, Math.round((b.totalCount / maxMetricValue) * 170));
                    const closedH =
                      b.totalCount > 0 ? Math.round((b.closedCount / b.totalCount) * totalH) : 0;
                    const openH = Math.max(0, totalH - closedH);

                    return (
                      <button
                        key={b.key}
                        type="button"
                        onClick={() =>
                          openDrilldown(
                            b.label,
                            `${b.totalCount} ärenden · ${b.openCount} öppna · ${b.closedCount} avslutade · Medel ${formatResolutionDuration(b.resolution.meanHours)} · Median ${formatResolutionDuration(b.resolution.medianHours)}`,
                            b.workOrderIds
                          )
                        }
                        className="flex flex-col items-center gap-1.5 w-16 px-1 py-1.5 rounded-lg cursor-pointer transition-colors group"
                        style={{
                          backgroundColor: isSelected ? 'var(--ds-accent-soft)' : 'transparent',
                        }}
                        title={`${b.label}: ${b.totalCount} ärenden (${b.openCount} öppna, ${b.closedCount} avslutade)`}
                      >
                        <span
                          className="text-xs font-bold font-mono tabular-nums"
                          style={{ color: 'var(--ds-ink)' }}
                        >
                          {b.totalCount}
                        </span>
                        <div className="w-9 flex flex-col justify-end rounded-t overflow-hidden">
                          {openH > 0 && (
                            <div
                              style={{
                                height: `${openH}px`,
                                backgroundColor: 'var(--ds-accent)',
                                opacity: 0.42,
                              }}
                            />
                          )}
                          {closedH > 0 && (
                            <div
                              style={{
                                height: `${closedH}px`,
                                backgroundColor: 'var(--ds-accent)',
                              }}
                            />
                          )}
                        </div>
                        <span
                          className="text-[11px] font-medium whitespace-nowrap"
                          style={{ color: 'var(--ds-muted)' }}
                        >
                          {b.label}
                        </span>
                      </button>
                    );
                  }

                  const meanH =
                    b.resolution.meanHours !== null
                      ? Math.max(6, Math.round((b.resolution.meanHours / maxMetricValue) * 160))
                      : 0;
                  const medH =
                    b.resolution.medianHours !== null
                      ? Math.max(6, Math.round((b.resolution.medianHours / maxMetricValue) * 160))
                      : 0;

                  return (
                    <button
                      key={b.key}
                      type="button"
                      onClick={() =>
                        openDrilldown(
                          b.label,
                          `${b.totalCount} ärenden · ${b.resolution.resolvedCount} avslutade · Medel ${formatResolutionDuration(b.resolution.meanHours)} · Median ${formatResolutionDuration(b.resolution.medianHours)}`,
                          b.workOrderIds
                        )
                      }
                      className="flex flex-col items-center gap-1.5 w-20 px-1 py-1.5 rounded-lg cursor-pointer transition-colors"
                      style={{
                        backgroundColor: isSelected ? 'var(--ds-accent-soft)' : 'transparent',
                      }}
                      title={`${b.label}: Medel ${formatResolutionDuration(b.resolution.meanHours)} / Median ${formatResolutionDuration(b.resolution.medianHours)}`}
                    >
                      <span
                        className="text-[11px] font-mono tabular-nums text-center leading-tight"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        {formatResolutionDuration(b.resolution.meanHours)}
                      </span>
                      <div className="flex items-end gap-1 h-[160px]">
                        <div
                          className="w-4 rounded-t"
                          style={{
                            height: `${meanH}px`,
                            backgroundColor: 'var(--ds-accent)',
                          }}
                        />
                        <div
                          className="w-4 rounded-t"
                          style={{
                            height: `${medH}px`,
                            backgroundColor: 'var(--ds-ok)',
                          }}
                        />
                      </div>
                      <span
                        className="text-[11px] font-medium whitespace-nowrap"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        {b.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact numeric summary table below monthly chart */}
            <div className="overflow-x-auto" style={{ borderTop: '1px solid var(--ds-border-soft)' }}>
              <table className="w-full text-xs">
                <thead>
                  <tr style={{ color: 'var(--ds-muted)', borderBottom: '1px solid var(--ds-border-soft)' }}>
                    <th className="text-left py-2 px-2 font-semibold">Månad</th>
                    <th className="text-right py-2 px-2 font-semibold">Antal</th>
                    <th className="text-right py-2 px-2 font-semibold">Öppna</th>
                    <th className="text-right py-2 px-2 font-semibold">Avslutade</th>
                    <th className="text-right py-2 px-2 font-semibold">Medeltid</th>
                    <th className="text-right py-2 px-2 font-semibold">Mediantid</th>
                  </tr>
                </thead>
                <tbody>
                  {[...visibleBuckets].reverse().map((b) => (
                    <tr
                      key={b.key}
                      onClick={() =>
                        openDrilldown(
                          b.label,
                          `${b.totalCount} ärenden · Medel ${formatResolutionDuration(b.resolution.meanHours)} · Median ${formatResolutionDuration(b.resolution.medianHours)}`,
                          b.workOrderIds
                        )
                      }
                      className="cursor-pointer transition-colors hover:opacity-85"
                      style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
                    >
                      <td className="py-2 px-2 font-medium" style={{ color: 'var(--ds-ink)' }}>
                        {b.label}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-mono tabular-nums font-bold"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        {b.totalCount}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-mono tabular-nums"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        {b.openCount}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-mono tabular-nums"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        {b.closedCount}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-mono tabular-nums"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        {formatResolutionDuration(b.resolution.meanHours)}
                      </td>
                      <td
                        className="py-2 px-2 text-right font-mono tabular-nums"
                        style={{ color: 'var(--ds-ok)' }}
                      >
                        {formatResolutionDuration(b.resolution.medianHours)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          /* Horizontal Bar Chart for Property, Category, Group, User */
          <div className="space-y-1">
            {visibleBuckets.map((b) => renderBucketBar(b))}
            {activeBuckets.length > 12 && (
              <div className="pt-3 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllBuckets((prev) => !prev)}
                  className="text-xs font-semibold hover:underline cursor-pointer"
                  style={{ color: 'var(--ds-accent)' }}
                >
                  {showAllBuckets
                    ? 'Visa bara topp 12'
                    : `Visa alla ${activeBuckets.length} rader`}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Interactive Drill-Down Panel */}
      {drilldown && (
        <div
          ref={drilldownSectionRef}
          className="ds-card p-5 space-y-3"
          style={{ borderColor: 'var(--ds-accent-border)' }}
        >
          <div
            className="flex flex-wrap items-start justify-between gap-3 pb-3"
            style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
          >
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--ds-ink)' }}>
                Underliggande ärenden: {drilldown.title}
              </h2>
              <p className="text-xs font-mono tabular-nums mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                {drilldown.subtitle}
              </p>
            </div>
            <IconActionButton action="close"
              type="button"
              onClick={() => setDrilldown(null)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer"
              style={{
                backgroundColor: 'var(--ds-surface-solid)',
                borderColor: 'var(--ds-border)',
                color: 'var(--ds-ink)',
              }}
            >
              <X className="w-3.5 h-3.5" />
              <span>Stäng</span>
            </IconActionButton>
          </div>

          <div className="overflow-x-auto max-h-96 overflow-y-auto">
            <table className="w-full text-xs">
              <thead>
                <tr
                  style={{
                    color: 'var(--ds-muted)',
                    borderBottom: '1px solid var(--ds-border-soft)',
                  }}
                >
                  <th className="text-left py-2 px-2 font-semibold">Ärendenr</th>
                  <th className="text-left py-2 px-2 font-semibold">Rubrik & fastighet</th>
                  <th className="text-left py-2 px-2 font-semibold">Kategori</th>
                  <th className="text-left py-2 px-2 font-semibold">Handläggare</th>
                  <th className="text-left py-2 px-2 font-semibold">Status</th>
                  <th className="text-right py-2 px-2 font-semibold">Lösningstid</th>
                  <th className="text-right py-2 px-2 font-semibold">Åtgärd</th>
                </tr>
              </thead>
              <tbody>
                {(showAllDrilldown ? drilldownWorkOrders : drilldownWorkOrders.slice(0, 150)).map((wo) => {
                  const analysis = analytics.analysesById[wo.id];
                  const prop = propertyById.get(wo.propertyId);
                  const assigneeInfo = resolveWorkOrderAssigneeInfo(wo, users);
                  const resHrs = getWorkOrderResolutionHours(wo);
                  return (
                    <tr
                      key={wo.id}
                      style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
                    >
                      <td
                        className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        {wo.caseNo || wo.id.slice(0, 8)}
                      </td>
                      <td className="py-2.5 px-2 min-w-[200px]">
                        <div className="font-semibold" style={{ color: 'var(--ds-ink)' }}>
                          {wo.title || '(Utan rubrik)'}
                        </div>
                        <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                          {prop?.name || wo.address || 'Okänd fastighet'} ·{' '}
                          {formatDate(wo.createdAt)}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <div style={{ color: 'var(--ds-ink)' }}>
                          {wo.faultCategory || MISSING_CATEGORY_LABEL}
                        </div>
                        {analysis?.suggestedCategory &&
                          analysis.suggestedCategory !== wo.faultCategory && (
                            <div className="text-[11px]" style={{ color: 'var(--ds-accent)' }}>
                              Förslag: {analysis.suggestedCategory}
                            </div>
                          )}
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <div style={{ color: 'var(--ds-ink)' }}>{assigneeInfo.userName}</div>
                        <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                          {assigneeInfo.groupName}
                        </div>
                      </td>
                      <td className="py-2.5 px-2 whitespace-nowrap">
                        <span
                          className="font-medium"
                          style={{
                            color: isClosedWorkOrder(wo) ? 'var(--ds-ok)' : 'var(--ds-ink)',
                          }}
                        >
                          {wo.status}
                        </span>
                      </td>
                      <td
                        className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        {formatResolutionDuration(resHrs)}
                      </td>
                      <td className="py-2.5 px-2 text-right whitespace-nowrap">
                        <IconActionButton action="open"
                          type="button"
                          onClick={() => onOpenWorkOrder(wo.id)}
                          className="inline-flex items-center gap-1 font-semibold hover:underline cursor-pointer"
                          style={{ color: 'var(--ds-accent)' }}
                        >
                          <span>Öppna</span>
                          <ExternalLink className="w-3 h-3" />
                        </IconActionButton>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!showAllDrilldown && drilldownWorkOrders.length > 150 && (
              <div className="pt-3 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllDrilldown(true)}
                  className="text-xs font-semibold hover:underline cursor-pointer"
                  style={{ color: 'var(--ds-accent)' }}
                >
                  Visa alla {drilldownWorkOrders.length} ärenden (visar de 150 senaste)
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Two-Column Insights: Recurring Hotspots + Top Free-Text Words */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
        {/* Left: Recurring Problems / Hotspots */}
        <div className="ds-card p-5 space-y-3 flex flex-col">
          <div className="pb-2" style={{ borderBottom: '1px solid var(--ds-border-soft)' }}>
            <h2 className="text-base font-bold" style={{ color: 'var(--ds-ink)' }}>
              Återkommande problem (Fastighet × Kategori)
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--ds-muted)' }}>
              Kombinationer med högst volym i valt urval — klicka för att se ärendena.
            </p>
          </div>

          {analytics.hotspots.length === 0 ? (
            <p className="text-xs py-6" style={{ color: 'var(--ds-muted)' }}>
              Inga återkommande kombinationer (minst 2 ärenden) hittades i urvalet.
            </p>
          ) : (
            <div className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
              {analytics.hotspots.map((spot) => (
                <button
                  key={spot.key}
                  type="button"
                  onClick={() =>
                    openDrilldown(
                      `${spot.propertyName} — ${spot.category}`,
                      `${spot.totalCount} ärenden · ${spot.openCount} öppna · Median ${formatResolutionDuration(spot.resolution.medianHours)}`,
                      spot.workOrderIds
                    )
                  }
                  className="w-full text-left py-2.5 px-2 rounded-md flex items-center justify-between gap-3 cursor-pointer transition-colors hover:opacity-85"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold truncate" style={{ color: 'var(--ds-ink)' }}>
                      {spot.propertyName}
                    </div>
                    <div className="text-xs truncate" style={{ color: 'var(--ds-muted)' }}>
                      {spot.category} · {spot.openCount} öppna · Median{' '}
                      {formatResolutionDuration(spot.resolution.medianHours)}
                    </div>
                  </div>
                  <div
                    className="text-sm font-bold font-mono tabular-nums shrink-0"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    {spot.totalCount} st
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Top Free-Text Words + Quick Rule Mapping */}
        <div className="ds-card p-5 space-y-3 flex flex-col">
          <div className="pb-2" style={{ borderBottom: '1px solid var(--ds-border-soft)' }}>
            <h2 className="text-base font-bold" style={{ color: 'var(--ds-ink)' }}>
              Vanligaste sökorden i fritext
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--ds-muted)' }}>
              Klicka på ord för ärenden eller koppla till kategori.
            </p>
          </div>

          {analytics.topWords.length === 0 ? (
            <p className="text-xs py-6" style={{ color: 'var(--ds-muted)' }}>
              För få fritextärenden i urvalet för att räkna ut ordmönster.
            </p>
          ) : (
            <div className="divide-y max-h-[420px] overflow-y-auto" style={{ borderColor: 'var(--ds-border-soft)' }}>
              {analytics.topWords.map((item) => (
                <div key={item.word} className="py-2 px-1 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        openDrilldown(
                          `Sökord: "${item.word}"`,
                          `${item.count} ärenden nämner "${item.word}" · ${item.uncategorizedCount} saknar/Övrigt`,
                          item.workOrderIds
                        )
                      }
                      className="text-left min-w-0 cursor-pointer group"
                    >
                      <span
                        className="text-sm font-semibold group-hover:underline"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        {item.word}
                      </span>
                      <span className="text-xs ml-2" style={{ color: 'var(--ds-muted)' }}>
                        {item.mappedCategory
                          ? `Regel: ${item.mappedCategory}`
                          : 'Ej kopplat till regel'}
                        {item.uncategorizedCount > 0 &&
                          ` · ${item.uncategorizedCount} okategoriserade`}
                      </span>
                    </button>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className="text-xs font-mono tabular-nums font-bold"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        {item.count} st
                      </span>
                      {!item.mappedCategory && (
                        <IconActionButton action="link"
                          type="button"
                          onClick={() => {
                            setAssigningWord(assigningWord === item.word ? null : item.word);
                            setAssignTargetCategory(FAULT_CATEGORIES[0]);
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold hover:underline cursor-pointer whitespace-nowrap"
                          style={{ color: 'var(--ds-accent)' }}
                        >
                          <Plus className="w-3 h-3" />
                          <span>Koppla</span>
                        </IconActionButton>
                      )}
                    </div>
                  </div>

                  {assigningWord === item.word && (
                    <div className="flex flex-wrap items-center gap-2 pl-2 pt-1">
                      <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                        Lägg "{item.word}" i:
                      </span>
                      <select
                        value={assignTargetCategory}
                        onChange={(e) => setAssignTargetCategory(e.target.value)}
                        className="px-2 py-1 text-xs rounded-md border"
                        style={{
                          backgroundColor: 'var(--ds-surface-solid)',
                          borderColor: 'var(--ds-border)',
                          color: 'var(--ds-ink)',
                        }}
                      >
                        {FAULT_CATEGORIES.filter((c) => c !== 'Övrigt').map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          handleConfirmQuickWordRule(item.word, assignTargetCategory)
                        }
                        className="ds-btn-primary px-2.5 py-1 text-xs font-semibold cursor-pointer"
                      >
                        Spara regel
                      </button>
                      <IconActionButton action="close"
                        type="button"
                        onClick={() => setAssigningWord(null)}
                        title="Stäng" aria-label="Stäng"
                        data-tooltip="Stäng"
                        className="ds-icon-btn ds-btn-secondary cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </IconActionButton>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Keyword Engine & Bulk Recategorization Workbench */}
      <div ref={cleanupSectionRef} className="ds-card p-5 space-y-4">
        <div
          className="flex flex-wrap items-center justify-between gap-3 pb-3"
          style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
        >
          <div>
            <h2 className="text-base font-bold" style={{ color: 'var(--ds-ink)' }}>
              Kategoristädning & sökordsmotor
            </h2>
            <p className="text-xs mt-0.5" style={{ color: 'var(--ds-muted)' }}>
              Lokal regelmotor för massrättning av kategorier.
            </p>
          </div>

          <div
            className="inline-flex items-center gap-1 p-1 rounded-lg border"
            style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)' }}
          >
            <button
              type="button"
              onClick={() => setCleanupTab('queue')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer"
              style={
                cleanupTab === 'queue'
                  ? { backgroundColor: 'var(--ds-surface-solid)', color: 'var(--ds-ink)' }
                  : { color: 'var(--ds-muted)' }
              }
            >
              <FolderTree className="w-3.5 h-3.5" />
              <span>Förslagskö ({queueCounts.all})</span>
            </button>
            <button
              type="button"
              onClick={() => setCleanupTab('rules')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer"
              style={
                cleanupTab === 'rules'
                  ? { backgroundColor: 'var(--ds-surface-solid)', color: 'var(--ds-ink)' }
                  : { color: 'var(--ds-muted)' }
              }
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Sökordsregler</span>
            </button>
          </div>
        </div>

        {bulkMessage && (
          <div
            className="px-3 py-2 text-xs rounded-lg border flex items-center justify-between gap-2"
            style={{
              backgroundColor: 'var(--ds-surface-3)',
              borderColor: bulkMessage.kind === 'ok' ? 'var(--ds-ok)' : 'var(--ds-warn)',
              color: 'var(--ds-ink)',
            }}
          >
            <span>{bulkMessage.text}</span>
            <IconActionButton action="close"
              type="button"
              onClick={() => setBulkMessage(null)}
              className="cursor-pointer"
              style={{ color: 'var(--ds-muted)' }}
            >
              <X className="w-3.5 h-3.5" />
            </IconActionButton>
          </div>
        )}

        {cleanupTab === 'queue' ? (
          <div className="space-y-3">
            {/* Queue filter & bulk action bar */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs">
                <span className="font-semibold" style={{ color: 'var(--ds-muted)' }}>Visa i arbetskön</span>
                <select value={queueFilter} onChange={(e) => setQueueFilter(e.target.value as QueueFilter)}
                  className="ds-input text-xs py-1.5 w-auto">
                  <option value="all">Alla ({queueCounts.all})</option>
                  <option value="missing">Saknar kategori ({queueCounts.missing})</option>
                  <option value="generic_other">Övrigt ({queueCounts.generic_other})</option>
                  <option value="mismatch">Möjlig felkategori ({queueCounts.mismatch})</option>
                </select>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={selectHighConfidenceSuggestions}
                  title="Markera säkra förslag"
                  className="ds-btn-secondary px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Välj säkra
                </button>
                <button
                  type="button"
                  onClick={selectAllWithSuggestion}
                  title="Markera alla med förslag"
                  className="ds-btn-secondary px-2.5 py-1.5 text-xs font-medium cursor-pointer whitespace-nowrap"
                >
                  Välj alla
                </button>
                {Object.values(selectedQueueIds).some(Boolean) && (
                  <button
                    type="button"
                    onClick={clearQueueSelection}
                    className="px-2 py-1.5 text-xs font-medium cursor-pointer hover:underline whitespace-nowrap"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Avmarkera
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canEdit || applyingBulk || selectedApplicableItems.length === 0}
                  onClick={() => void handleApplyBulkCategories()}
                  className="ds-btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                  title={
                    canEdit
                      ? 'Spara valda kategoriförslag på ärendena'
                      : 'Kräver ändringsbehörighet för Ärenden'
                  }
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {applyingBulk && bulkProgress
                      ? `Sparar ${bulkProgress.done}/${bulkProgress.total}...`
                      : `Tillämpa valda (${selectedApplicableItems.length})`}
                  </span>
                </button>
              </div>
            </div>

            {!canEdit && (
              <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                Du har läsbehörighet. Du kan använda virtuell sökordsanalys ovan, men inte spara massrättning på ärenden.
              </p>
            )}

            {suggestionItems.length === 0 ? (
              <div className="py-10 text-center space-y-1">
                <p className="text-sm font-semibold" style={{ color: 'var(--ds-ink)' }}>
                  Inga ärenden i denna kö just nu.
                </p>
                <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                  Samtliga ärenden i aktuellt filter har en tydlig kategori som stämmer med texten.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr
                      style={{
                        color: 'var(--ds-muted)',
                        borderBottom: '1px solid var(--ds-border-soft)',
                      }}
                    >
                      <th className="py-2 px-2 w-8"></th>
                      <th className="text-left py-2 px-2 font-semibold">Ärende</th>
                      <th className="text-left py-2 px-2 font-semibold">Avvikelse</th>
                      <th className="text-left py-2 px-2 font-semibold">Nuvarande → Ny kategori</th>
                      <th className="text-left py-2 px-2 font-semibold">Träffade sökord</th>
                      <th className="text-right py-2 px-2 font-semibold">Säkerhet</th>
                    </tr>
                  </thead>
                  <tbody>
                    {suggestionItems.slice(0, 100).map(({ wo, analysis }) => {
                      const checked = Boolean(selectedQueueIds[wo.id]);
                      const prop = propertyById.get(wo.propertyId);
                      const targetCat = getTargetCategoryForRow(wo.id, analysis.suggestedCategory);
                      return (
                        <tr
                          key={wo.id}
                          style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
                        >
                          <td className="py-2.5 px-2 align-top">
                            <button
                              type="button"
                              title={`Markera ${wo.caseNo || wo.title}`} aria-label={`Markera ${wo.caseNo || wo.title}`}
                              onClick={() => toggleQueueRow(wo.id)}
                              className="cursor-pointer mt-0.5"
                              style={{ color: checked ? 'var(--ds-accent)' : 'var(--ds-muted)' }}
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </td>
                          <td className="py-2.5 px-2 align-top min-w-[210px]">
                            <button
                              type="button"
                              onClick={() => onOpenWorkOrder(wo.id)}
                              className="text-left font-semibold hover:underline cursor-pointer"
                              style={{ color: 'var(--ds-ink)' }}
                            >
                              {wo.title || '(Utan rubrik)'}
                            </button>
                            <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                              <span className="font-mono">{wo.caseNo}</span> ·{' '}
                              {prop?.name || wo.address || 'Okänd fastighet'}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 align-top whitespace-nowrap">
                            <span
                              className="font-medium"
                              style={{
                                color:
                                  analysis.issueFlag === 'missing'
                                    ? 'var(--ds-danger)'
                                    : analysis.issueFlag === 'mismatch'
                                      ? 'var(--ds-warn)'
                                      : 'var(--ds-muted)',
                              }}
                            >
                              {issueLabel(analysis.issueFlag)}
                            </span>
                          </td>
                          <td className="py-2.5 px-2 align-top">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span style={{ color: 'var(--ds-muted)' }}>
                                {wo.faultCategory || MISSING_CATEGORY_LABEL}
                              </span>
                              <ArrowRight
                                className="w-3 h-3 shrink-0"
                                style={{ color: 'var(--ds-muted)' }}
                              />
                              <select
                                aria-label={`Ny kategori för ${wo.caseNo}`}
                                value={targetCat}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setRowCategoryOverrides((prev) => ({ ...prev, [wo.id]: val }));
                                  if (val) {
                                    setSelectedQueueIds((prev) => ({ ...prev, [wo.id]: true }));
                                  }
                                }}
                                className="px-2 py-1 text-xs rounded-md border cursor-pointer"
                                style={{
                                  backgroundColor: 'var(--ds-surface-solid)',
                                  borderColor: 'var(--ds-border)',
                                  color: 'var(--ds-ink)',
                                }}
                              >
                                <option value="">Välj kategori...</option>
                                {FAULT_CATEGORIES.map((cat) => (
                                  <option key={cat} value={cat}>
                                    {cat}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </td>
                          <td className="py-2.5 px-2 align-top max-w-[220px]">
                            {analysis.matchedKeywords.length > 0 ? (
                              <span style={{ color: 'var(--ds-ink)' }}>
                                {analysis.matchedKeywords.join(', ')}
                              </span>
                            ) : (
                              <span style={{ color: 'var(--ds-muted)' }}>
                                Inget sökord träffade
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-2 align-top text-right whitespace-nowrap font-medium">
                            {analysis.confidence === 'hög' ? (
                              <span style={{ color: 'var(--ds-ok)' }}>Hög</span>
                            ) : analysis.confidence === 'medel' ? (
                              <span style={{ color: 'var(--ds-accent)' }}>Medel</span>
                            ) : analysis.confidence === 'låg' ? (
                              <span style={{ color: 'var(--ds-warn)' }}>Låg</span>
                            ) : (
                              <span style={{ color: 'var(--ds-muted)' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {suggestionItems.length > 100 && (
                  <p className="text-xs pt-2 text-center" style={{ color: 'var(--ds-muted)' }}>
                    Visar de 100 starkaste träffarna av {suggestionItems.length}. Filtrera på period eller kategori för mindre urval.
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Keyword Rules Editor */
          <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-4">
            <div
              className="space-y-0.5 pr-2 md:border-r max-h-96 overflow-y-auto"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              {FAULT_CATEGORIES.filter((c) => c !== 'Övrigt').map((cat) => {
                const count = (rules[cat] || []).length;
                const active = selectedRuleCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedRuleCategory(cat)}
                    className="w-full text-left px-3 py-2 rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-colors"
                    style={
                      active
                        ? { backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-ink)', fontWeight: 700 }
                        : { color: 'var(--ds-muted)' }
                    }
                  >
                    <span className="truncate">{cat}</span>
                    <span className="font-mono tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink)' }}>
                    Sökord för {selectedRuleCategory}
                  </h3>
                  <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                    Ord på 4+ tecken matchar även sammansatta ord (t.ex. "läcka" matchar "vattenläcka"). Ändringar sparas lokalt.
                  </p>
                </div>
                <IconActionButton action="reset"
                  type="button"
                  onClick={handleResetRules}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap"
                  style={{
                    backgroundColor: 'var(--ds-surface-solid)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-muted)',
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Återställ standard</span>
                </IconActionButton>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddKeywordsToCategory(selectedRuleCategory, newKeywordInput);
                  setNewKeywordInput('');
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={newKeywordInput}
                  onChange={(e) => setNewKeywordInput(e.target.value)}
                  placeholder="Lägg till sökord (separera flera med kommatecken)..."
                  className="flex-1 min-w-[220px] px-3 py-1.5 text-xs rounded-lg border"
                  style={{
                    backgroundColor: 'var(--ds-surface-solid)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                  }}
                />
                <button
                  type="submit"
                  className="ds-btn-primary inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Lägg till</span>
                </button>
              </form>

              <div className="flex flex-wrap gap-2">
                {(rules[selectedRuleCategory] || []).map((kw) => (
                  <button
                    key={kw}
                    type="button"
                    onClick={() => handleRemoveKeywordFromCategory(selectedRuleCategory, kw)}
                    title="Klicka för att ta bort sökordet"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border cursor-pointer transition-opacity hover:opacity-75"
                    style={{
                      backgroundColor: 'var(--ds-surface-3)',
                      borderColor: 'var(--ds-border)',
                      color: 'var(--ds-ink)',
                    }}
                  >
                    <span>{kw}</span>
                    <X className="w-3 h-3" style={{ color: 'var(--ds-muted)' }} />
                  </button>
                ))}
                {(rules[selectedRuleCategory] || []).length === 0 && (
                  <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                    Inga sökord inlagda ännu.
                  </span>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
