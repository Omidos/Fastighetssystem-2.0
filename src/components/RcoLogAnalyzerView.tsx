import { IconActionButton } from './IconActionButton';
import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  ArrowUpDown,
  Bell,
  Clock,
  Copy,
  DoorOpen,
  Download,
  FileText,
  GraduationCap,
  Nfc,
  ListChecks,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Upload,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type { Property } from '../types/index.ts';
import {
  scrubRcoLogsInRam,
  type PrivacyScrubOptions,
} from '../utils/privacyScrubber.ts';
import {
  analyzeRcoLogs,
  buildRcoCsvExport,
  buildRcoServiceReport,
  decodeRcoLogBuffer,
  detectRcoBuildingNode,
  EXAMPLE_RCO_LOGS,
  parseRcoLogText,
  type RcoLogEntry,
} from '../utils/rcoLogParser.ts';

interface RcoLogAnalyzerViewProps {
  properties?: Property[];
  gdprEnabled?: boolean;
  onToggleGdpr?: (enabled: boolean) => void;
  maskTagIds?: boolean;
  onToggleMaskTagIds?: (enabled: boolean) => void;
  gdprOptions?: PrivacyScrubOptions;
  onSendToScrubber?: (text: string, title?: string) => void;
}

const DEFAULT_GDPR_OPTIONS: PrivacyScrubOptions = {
  maskPersonalIds: true,
  maskPhones: true,
  maskEmails: true,
  maskNames: true,
  maskBankAccounts: true,
  allowlistWords: [],
};

type RcoTab =
  | 'overview'
  | 'training'
  | 'm5cleanup'
  | 'mechanical'
  | 'alarmschedule'
  | 'explorer';

type ExplorerFilter = 'ALL' | 'PASSAGE' | 'ERROR' | 'LARM';

export const RcoLogAnalyzerView: React.FC<RcoLogAnalyzerViewProps> = ({
  properties = [],
  gdprEnabled,
  onToggleGdpr,
  maskTagIds,
  onToggleMaskTagIds,
  gdprOptions = DEFAULT_GDPR_OPTIONS,
  onSendToScrubber,
}) => {
  const [logs, setLogs] = useState<RcoLogEntry[]>([]);
  const [localGdprEnabled, setLocalGdprEnabled] = useState(true);
  const [localMaskTagIds, setLocalMaskTagIds] = useState(false);
  const [activeTab, setActiveTab] = useState<RcoTab>('overview');
  const [objectName, setObjectName] = useState<string>('Fastighet X');
  const [detectedNodeId, setDetectedNodeId] = useState<string>('');
  const [activeFileName, setActiveFileName] = useState<string | null>(null);
  const [dateFilter, setDateFilter] = useState<string>('ALL');
  const [dragOver, setDragOver] = useState(false);

  const activeGdprEnabled = gdprEnabled ?? localGdprEnabled;
  const activeMaskTagIds = maskTagIds ?? localMaskTagIds;
  const setActiveGdprEnabled = (next: boolean) => {
    if (onToggleGdpr) onToggleGdpr(next);
    else setLocalGdprEnabled(next);
  };
  const setActiveMaskTagIds = (next: boolean) => {
    if (onToggleMaskTagIds) onToggleMaskTagIds(next);
    else setLocalMaskTagIds(next);
  };

  // Explorer controls
  const [logSearch, setLogSearch] = useState('');
  const [logTypeFilter, setLogTypeFilter] = useState<ExplorerFilter>('ALL');

  // Sort state per table
  const [trainingSort, setTrainingSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'totalErrors',
    dir: 'desc',
  });
  const [m5Sort, setM5Sort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'count',
    dir: 'desc',
  });
  const [mechSort, setMechSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'forced',
    dir: 'desc',
  });
  const [explorerSort, setExplorerSort] = useState<{ key: string; dir: 'asc' | 'desc' }>({
    key: 'date',
    dir: 'desc',
  });

  // Modals & notices
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(
    null
  );
  const [serviceReportModal, setServiceReportModal] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const scrubbedResult = useMemo(
    () =>
      scrubRcoLogsInRam(logs, {
        ...gdprOptions,
        maskTagIds: activeMaskTagIds,
      }),
    [logs, gdprOptions, activeMaskTagIds]
  );

  const effectiveLogs = activeGdprEnabled ? scrubbedResult.logs : logs;
  const analysis = useMemo(
    () => analyzeRcoLogs(effectiveLogs, dateFilter),
    [effectiveLogs, dateFilter]
  );
  const hasData = effectiveLogs.length > 0;

  const showNotice = (type: 'success' | 'error' | 'info', text: string) => {
    setNotice({ type, text });
  };

  const applyParsedLogs = (parsed: RcoLogEntry[], fileName: string, isDemo = false) => {
    setLogs(parsed);
    setDateFilter('ALL');
    setActiveFileName(fileName);
    const detected = detectRcoBuildingNode(parsed);
    setDetectedNodeId(detected.nodeId);
    const matchingProp = properties.find(
      (p) =>
        detected.suggestedObjectName &&
        p.name.toLowerCase().includes(detected.suggestedObjectName.toLowerCase())
    );
    setObjectName(matchingProp ? matchingProp.name : detected.suggestedObjectName);
    showNotice(
      isDemo ? 'info' : 'success',
      isDemo
        ? `Demomall för Exempelfastighet inläst (${parsed.length} rader · ${detected.nodeId}).`
        : `Läste in ${parsed.length} loggrader från ${fileName} (${detected.nodeId}).`
    );
  };

  const handleFile = async (file: File) => {
    try {
      const buffer = await file.arrayBuffer();
      const text = decodeRcoLogBuffer(buffer);
      const parsed = parseRcoLogText(text);
      if (parsed.length === 0) {
        showNotice(
          'error',
          'Kunde inte tolka filen. Kontrollera att det är en tab-separerad .txt-fil exporterad från RCO / R-CARD M5.'
        );
        return;
      }
      applyParsedLogs(parsed, file.name, false);
    } catch {
      showNotice('error', 'Ett fel uppstod vid inläsning av loggfilen.');
    }
  };

  const handleLoadDemo = () => {
    applyParsedLogs([...EXAMPLE_RCO_LOGS], 'exempel_larmlogg.txt', true);
  };

  const handleReset = () => {
    setLogs([]);
    setActiveFileName(null);
    setDetectedNodeId('');
    setDateFilter('ALL');
    setObjectName('Fastighet X');
    showNotice('info', 'Analysverktyget är nollställt och redo för en ny loggfil.');
  };

  const handleExportCsv = () => {
    if (!hasData) {
      showNotice('error', 'Öppna en RCO-logg först.');
      return;
    }
    const csv = buildRcoCsvExport(effectiveLogs);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rco_analys_${objectName.toLowerCase().replace(/\s+/g, '_')}${activeGdprEnabled ? '_gdpr' : ''}_export.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    showNotice(
      'success',
      `Exporterade ${effectiveLogs.length} loggrader till CSV${activeGdprEnabled ? ' (GDPR-tvättad i RAM)' : ''}.`
    );
  };

  const copyTsv = async (headers: string[], rows: Array<Array<string | number>>, label: string) => {
    const tsv = [headers.join('\t'), ...rows.map((r) => r.join('\t'))].join('\n');
    try {
      await navigator.clipboard.writeText(tsv);
      showNotice('success', `${label} kopierad i tab-separerat format (redo för Excel eller e-post).`);
    } catch {
      showNotice('error', 'Kunde inte kopiera till urklipp i denna webbläsare.');
    }
  };

  const toggleSort = (
    current: { key: string; dir: 'asc' | 'desc' },
    setter: React.Dispatch<React.SetStateAction<{ key: string; dir: 'asc' | 'desc' }>>,
    key: string
  ) => {
    setter(
      current.key === key
        ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' }
        : { key, dir: 'desc' }
    );
  };

  const sortedTraining = useMemo(() => {
    const arr = [...analysis.trainingUsers];
    const { key, dir } = trainingSort;
    arr.sort((a, b) => {
      const av = (a as unknown as Record<string, string | number>)[key] ?? '';
      const bv = (b as unknown as Record<string, string | number>)[key] ?? '';
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv), 'sv');
      return dir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [analysis.trainingUsers, trainingSort]);

  const sortedM5 = useMemo(() => {
    const arr = [...analysis.missingTags];
    const { key, dir } = m5Sort;
    arr.sort((a, b) => {
      const av = (a as unknown as Record<string, string | number>)[key] ?? '';
      const bv = (b as unknown as Record<string, string | number>)[key] ?? '';
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv), 'sv');
      return dir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [analysis.missingTags, m5Sort]);

  const sortedMech = useMemo(() => {
    const arr = [...analysis.doorAlarmStats];
    const { key, dir } = mechSort;
    arr.sort((a, b) => {
      const av = (a as unknown as Record<string, string | number>)[key] ?? '';
      const bv = (b as unknown as Record<string, string | number>)[key] ?? '';
      const cmp =
        typeof av === 'number' && typeof bv === 'number'
          ? av - bv
          : String(av).localeCompare(String(bv), 'sv');
      return dir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [analysis.doorAlarmStats, mechSort]);

  const filteredExplorerLogs = useMemo(() => {
    let list = effectiveLogs;
    if (dateFilter !== 'ALL') {
      list = list.filter((l) => l.date === dateFilter);
    }
    if (logTypeFilter === 'PASSAGE') {
      list = list.filter((l) => l.eventType === 'Passage in');
    } else if (logTypeFilter === 'ERROR') {
      list = list.filter(
        (l) => l.eventType.includes('Obehörig') || l.eventType.includes('spärrad')
      );
    } else if (logTypeFilter === 'LARM') {
      list = list.filter(
        (l) => l.eventType.includes('uppbruten') || l.eventType.includes('Inbrott')
      );
    }
    const q = logSearch.trim().toLowerCase();
    if (q) {
      list = list.filter((l) =>
        `${l.firstName} ${l.lastName} ${l.unit} ${l.eventType} ${l.group} ${l.date}`
          .toLowerCase()
          .includes(q)
      );
    }
    const { key, dir } = explorerSort;
    return [...list].sort((a, b) => {
      const av =
        key === 'person'
          ? `${a.firstName} ${a.lastName}`.trim()
          : ((a as unknown as Record<string, string>)[key] ?? '');
      const bv =
        key === 'person'
          ? `${b.firstName} ${b.lastName}`.trim()
          : ((b as unknown as Record<string, string>)[key] ?? '');
      const cmp = av.localeCompare(bv, 'sv');
      return dir === 'asc' ? cmp : -cmp;
    });
  }, [effectiveLogs, dateFilter, logTypeFilter, logSearch, explorerSort]);

  const topDoors = analysis.doorCounts.slice(0, 6);
  const maxDoorCount = Math.max(1, ...topDoors.map((d) => d.count));
  const maxHourly = Math.max(1, ...analysis.hourlyActivity);

  const tabs: Array<{ key: RcoTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }> = [
    { key: 'overview', label: 'Översikt & KPI:er', icon: Activity },
    { key: 'training', label: 'Utbildningsbehov', icon: GraduationCap, badge: analysis.trainingUsers.length || undefined },
    { key: 'm5cleanup', label: 'M5 – Saknade taggar', icon: Nfc, badge: analysis.missingTags.length || undefined },
    { key: 'mechanical', label: 'Mekaniskt & Slitage', icon: Wrench, badge: analysis.doorAlarms || undefined },
    { key: 'alarmschedule', label: 'Larmscheman & Flöde', icon: Clock },
    { key: 'explorer', label: 'Loggutforskare', icon: ListChecks, badge: logs.length || undefined },
  ];

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="ds-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-accent) 14%, transparent)',
                color: 'var(--ds-accent)',
              }}
            >
              <Shield className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm sm:text-base font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                  RCO Analys &amp; Säkerhetsdashboard
                </h2>
                {activeFileName && (
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    {activeFileName}
                  </span>
                )}
                {detectedNodeId && (
                  <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--ds-surface-2)] text-[var(--ds-muted)] border border-[var(--ds-border-soft)]">
                    {detectedNodeId}
                  </span>
                )}
              </div>
              <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                Systematisk analys av RCO / R-CARD M5-loggar – 100 % lokalt och offline i webbläsaren
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-2)]">
              <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--ds-muted)]">
                Objekt:
              </span>
              <input
                type="text"
                list="rco-property-datalist"
                value={objectName}
                onChange={(e) => setObjectName(e.target.value)}
                className="w-36 bg-transparent text-xs font-semibold outline-none"
                style={{ color: 'var(--ds-ink-strong)' }}
              />
              <datalist id="rco-property-datalist">
                {properties.map((p) => (
                  <option key={p.id} value={p.name} />
                ))}
              </datalist>
            </div>

            {hasData && (
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-2)]">
                <span className="text-[10px] font-bold uppercase tracking-wide text-[var(--ds-muted)]">
                  Dygn:
                </span>
                <select
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="bg-transparent text-xs font-semibold outline-none cursor-pointer"
                  style={{ color: 'var(--ds-ink-strong)' }}
                >
                  <option value="ALL">Alla dagar ({analysis.availableDates.length})</option>
                  {analysis.availableDates.map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <IconActionButton action="import"
              type="button"
              onClick={handleLoadDemo}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Fiktiv logg (demo)</span>
            </IconActionButton>

            <IconActionButton action="export"
              type="button"
              onClick={handleExportCsv}
              disabled={!hasData}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </IconActionButton>

            {hasData && (
              <IconActionButton action="reset"
                type="button"
                onClick={handleReset}
                title="Nollställ inläst logg"
                className="ds-btn-secondary inline-flex items-center gap-1 text-xs cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </IconActionButton>
            )}
          </div>
        </div>

        {/* Drag & Drop upload bar */}
        <div
          onClick={() => fileInputRef.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void handleFile(f);
          }}
          className={`rounded-xl border-2 border-dashed px-4 py-3 flex flex-wrap items-center justify-between gap-3 cursor-pointer transition-colors ${
            dragOver
              ? 'border-teal-500 bg-teal-50/50'
              : 'border-[var(--ds-border)] bg-[var(--ds-surface-2)] hover:border-teal-500/60'
          }`}
        >
          <div className="flex items-center gap-3">
            <Upload className="w-5 h-5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
            <div>
              <p className="text-xs font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                Släpp exporterad RCO-logg (.txt) här eller klicka för att bläddra
              </p>
              <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                Stödjer tab-separerade RCO / R-CARD M5-filer (UTF-8 och Windows-1252/ANSI)
              </p>
            </div>
          </div>
          <span className="ds-btn-primary text-xs px-3 py-1.5">Välj .txt-fil</span>
          <input
            ref={fileInputRef}
            type="file"
            accept=".txt,.log,.tsv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
        </div>

        {/* Tvätta GDPR Core Control Strip */}
        <div
          className="rounded-xl border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs"
          style={{
            backgroundColor: activeGdprEnabled
              ? 'color-mix(in srgb, #10b981 8%, var(--ds-surface))'
              : 'var(--ds-surface-2)',
            borderColor: activeGdprEnabled
              ? 'color-mix(in srgb, #10b981 30%, var(--ds-border))'
              : 'var(--ds-border)',
          }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none font-semibold">
              <input
                type="checkbox"
                checked={activeGdprEnabled}
                onChange={(e) => setActiveGdprEnabled(e.target.checked)}
                className="rounded border-slate-300"
              />
              <ShieldCheck
                className={`w-4 h-4 shrink-0 ${
                  activeGdprEnabled ? 'text-emerald-700' : 'text-slate-400'
                }`}
              />
              <span style={{ color: 'var(--ds-ink-strong)' }}>
                Tvätta GDPR-kärna (anonymisera persondata i RAM)
              </span>
            </label>

            {activeGdprEnabled && (
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px]">
                <input
                  type="checkbox"
                  checked={activeMaskTagIds}
                  onChange={(e) => setActiveMaskTagIds(e.target.checked)}
                  className="rounded border-slate-300"
                />
                <span style={{ color: 'var(--ds-muted)' }}>Maskera även kort-/tagg-ID</span>
              </label>
            )}

            {hasData && activeGdprEnabled && (
              <span className="text-[11px] font-medium text-emerald-800 tabular-nums">
                {scrubbedResult.stats.personsAnonymized} personer pseudonymiserade ·{' '}
                {scrubbedResult.stats.fieldsScrubbed} fält tvättade
              </span>
            )}
          </div>

          {hasData && onSendToScrubber && (
            <button
              type="button"
              onClick={() => {
                const tsv = [
                  'Datum\tTid\tEnhet\tFörnamn\tEfternamn\tKortnamn\tHändelse',
                  ...effectiveLogs.map(
                    (l) =>
                      `${l.date}\t${l.time}\t${l.unit}\t${l.firstName}\t${l.lastName}\t${l.group}\t${l.eventType}`
                  ),
                ].join('\n');
                onSendToScrubber(tsv, `RCO-logg ${objectName}`);
              }}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-[11px] py-1 px-2.5 cursor-pointer"
              title="Skicka loggen direkt till Texttvätt-kärnan för manuell granskning eller avidentifierad export"
            >
              <FileText className="w-3.5 h-3.5 text-teal-700" />
              <span>Öppna i Texttvätt (GDPR)</span>
            </button>
          )}
        </div>

        {notice && (
          <div
            className={`px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 ${
              notice.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : notice.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-sky-50 border-sky-200 text-sky-900'
            }`}
          >
            <span>{notice.text}</span>
            <IconActionButton action="close"
              type="button"
              onClick={() => setNotice(null)}
              className="p-0.5 rounded hover:bg-black/5 cursor-pointer"
              aria-label="Stäng meddelande"
            >
              <X className="w-3.5 h-3.5" />
            </IconActionButton>
          </div>
        )}

        {/* Sub-navigation Tabs */}
        <div className="ds-detail-tabs" role="group" aria-label="Flikar i RCO-logganalys">
          {tabs.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setActiveTab(t.key)}
                className="ds-detail-tab" aria-pressed={active}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
                {t.badge !== undefined && t.badge > 0 && (
                  <span className="ds-detail-tab-count">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB: OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
            <div className="ds-kpi-flat">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--ds-muted)]">Totalt antal passager</span>
                <DoorOpen className="w-4 h-4 text-teal-600" />
              </div>
              <p className="text-2xl font-bold tabular-nums mt-1">{analysis.passagesCount}</p>
            </div>
            <div className="ds-kpi-flat">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--ds-muted)]">Unika medarbetare in</span>
                <Users className="w-4 h-4 text-purple-600" />
              </div>
              <p className="text-2xl font-bold tabular-nums mt-1">{analysis.uniquePeopleCount}</p>
            </div>
            <div className="ds-kpi-flat">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--ds-muted)]">Pinkods- / tidsfel</span>
                <AlertTriangle className="w-4 h-4 text-amber-600" />
              </div>
              <p className="text-2xl font-bold tabular-nums mt-1 text-amber-700">{analysis.pinErrors}</p>
            </div>
            <div className="ds-kpi-flat">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--ds-muted)]">Saknade taggar i M5</span>
                <Nfc className="w-4 h-4 text-rose-600" />
              </div>
              <p className="text-2xl font-bold tabular-nums mt-1 text-rose-700">{analysis.m5Missing}</p>
            </div>
            <div className="ds-kpi-flat">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[var(--ds-muted)]">Dörrlarm (Uppbruten)</span>
                <Bell className="w-4 h-4 text-emerald-600" />
              </div>
              <p className="text-2xl font-bold tabular-nums mt-1">{analysis.doorAlarms}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Native SVG Bar Chart */}
            <div className="ds-card p-4 lg:col-span-2 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--ds-ink-strong)]">
                  Passager per dörr / enhet (Topp 6)
                </h3>
                {analysis.dateSpan && (
                  <span className="text-[11px] font-mono text-[var(--ds-muted)]">
                    {analysis.dateSpan.from} – {analysis.dateSpan.to}
                  </span>
                )}
              </div>
              {!hasData || topDoors.length === 0 ? (
                <div className="h-56 flex items-center justify-center rounded-lg bg-[var(--ds-surface-2)] text-xs text-[var(--ds-muted)]">
                  {hasData ? 'Inga godkända passager i valt urval.' : 'Ladda in en loggfil eller testa Fiktiv logg (demo) för att rita diagram.'}
                </div>
              ) : (
                <div className="w-full overflow-x-auto">
                  <svg viewBox="0 0 560 220" className="w-full h-56">
                    {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
                      const x = 185 + frac * 330;
                      return (
                        <g key={idx}>
                          <line x1={x} y1={14} x2={x} y2={195} stroke="#e2e8f0" strokeDasharray="3,3" />
                          <text x={x} y={210} fontSize={10} fill="#64748b" textAnchor="middle">
                            {Math.round(maxDoorCount * frac)}
                          </text>
                        </g>
                      );
                    })}
                    {topDoors.map((door, idx) => {
                      const rowH = 180 / Math.max(1, topDoors.length);
                      const barH = Math.min(22, rowH * 0.62);
                      const y = 16 + idx * rowH + (rowH - barH) / 2;
                      const w = (door.count / maxDoorCount) * 330;
                      const shortName = door.name.replace(/\s*\(\d+\)\s*$/, '').slice(0, 26);
                      return (
                        <g key={door.name}>
                          <title>{`${door.name}: ${door.count} passager in`}</title>
                          <text
                            x={176}
                            y={y + barH / 2 + 3.5}
                            fontSize={10}
                            fontWeight={600}
                            fill="#334155"
                            textAnchor="end"
                          >
                            {shortName}
                          </text>
                          <rect x={185} y={y} width={Math.max(4, w)} height={barH} rx={4} fill="#0e7490" />
                          <text
                            x={192 + Math.max(4, w)}
                            y={y + barH / 2 + 3.5}
                            fontSize={10}
                            fontWeight={700}
                            fill="#0f172a"
                          >
                            {door.count}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              )}
            </div>

            {/* Chronological Incident Timeline + Daily Passages */}
            <div className="ds-card p-4 flex flex-col justify-between space-y-3">
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-[var(--ds-ink-strong)]">
                  Larmförlopp – {objectName}
                </h3>
                {!hasData ? (
                  <p className="text-xs text-[var(--ds-muted)]">Ingen aktiv logg inläst ännu.</p>
                ) : analysis.criticalEvents.length === 0 ? (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                    Inga dörrlarm, terminalspärrar eller skarpa inbrottslarm hittades i urvalet.
                  </div>
                ) : (
                  <>
                    <p className="text-xs font-semibold text-rose-700">
                      Hittade {analysis.criticalEvents.length} larm- &amp; säkerhetshändelser
                    </p>
                    <div className="border-l-2 border-slate-200 pl-3 space-y-2 max-h-44 overflow-y-auto text-xs">
                      {analysis.criticalEvents.slice(0, 6).map((ev, i) => (
                        <div key={`${ev.date}-${ev.time}-${i}`}>
                          <p className="font-semibold text-[var(--ds-ink-strong)]">
                            {ev.date} {ev.time.slice(0, 5)} · {ev.unit.replace(/\s*\(\d+\)\s*$/, '')}
                          </p>
                          <p className="text-[11px] text-[var(--ds-muted)]">
                            {ev.humanSummary}
                            {ev.person ? ` (${ev.person})` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>

              {analysis.dailyPassages.length > 0 && (
                <div className="pt-2 border-t border-[var(--ds-border-soft)] space-y-1">
                  <p className="text-[11px] font-semibold text-[var(--ds-muted)]">
                    Passager per dygn (hela filen)
                  </p>
                  <div className="max-h-24 overflow-y-auto space-y-0.5 text-xs font-mono">
                    {analysis.dailyPassages.map((d) => (
                      <div key={d.date} className="flex justify-between">
                        <span className="text-[var(--ds-ink)]">{d.date}</span>
                        <span className="font-bold text-teal-700">{d.count} st</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Quick-look Insights */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="ds-card p-4 flex flex-col justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-amber-800 flex items-center gap-1.5">
                  <GraduationCap className="w-4 h-4" /> Utbildningsbehov
                </h4>
                <p className="text-xs text-[var(--ds-muted)] mt-1">
                  Identifiera personal som ofta slår fel pinkod eller får timeout för riktad larmgenomgång.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('training')}
                className="ds-btn-secondary self-start text-xs cursor-pointer"
              >
                Visa kandidater ({analysis.trainingUsers.length})
              </button>
            </div>
            <div className="ds-card p-4 flex flex-col justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-rose-800 flex items-center gap-1.5">
                  <Nfc className="w-4 h-4" /> Databasrensning i M5
                </h4>
                <p className="text-xs text-[var(--ds-muted)] mt-1">
                  Spåra taggar som nekas pga. saknad ID-kod i R-CARD M5 så de kan spärras eller läggas in.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('m5cleanup')}
                className="ds-btn-secondary self-start text-xs cursor-pointer"
              >
                Visa saknade taggar ({analysis.missingTags.length})
              </button>
            </div>
            <div className="ds-card p-4 flex flex-col justify-between gap-3">
              <div>
                <h4 className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                  <Wrench className="w-4 h-4" /> Dörrar med hårdvarufel
                </h4>
                <p className="text-xs text-[var(--ds-muted)] mt-1">
                  Hitta kärvande dörrstängare och glappande magnetkontakter utifrån &quot;Dörr uppbruten&quot;-larm.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('mechanical')}
                className="ds-btn-secondary self-start text-xs cursor-pointer"
              >
                Se dörrbelastning ({analysis.doorAlarmStats.length})
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB: TRAINING */}
      {activeTab === 'training' && (
        <div className="ds-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--ds-ink-strong)]">
                Sektionschefernas utbildningslista
              </h3>
              <p className="text-xs text-[var(--ds-muted)]">
                Personal med flest pinkods- och timeout-fel. Underlag för riktad larmutbildning.
              </p>
            </div>
            <IconActionButton action="copy"
              type="button"
              disabled={sortedTraining.length === 0}
              onClick={() =>
                void copyTsv(
                  ['Medarbetare', 'Korttyp / Grupp', 'Pinkodsfel', 'Timeout-fel', 'Totalt fel', 'Senaste dörr'],
                  sortedTraining.map((r) => [r.name, r.group, r.pinError, r.timeoutError, r.totalErrors, r.lastDoor]),
                  'Utbildningslistan'
                )
              }
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Kopiera lista</span>
            </IconActionButton>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-2)] text-[var(--ds-muted)]">
                  {[
                    ['name', 'Medarbetare'],
                    ['group', 'Korttyp / Grupp'],
                    ['pinError', 'Pinkodsfel'],
                    ['timeoutError', 'Timeout-fel'],
                    ['totalErrors', 'Totalt fel'],
                    ['lastDoor', 'Senaste felaktiga dörr'],
                  ].map(([k, lbl]) => (
                    <th
                      key={k}
                      onClick={() => toggleSort(trainingSort, setTrainingSort, k)}
                      className="py-2 px-3 cursor-pointer select-none whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        {lbl} <ArrowUpDown className="w-3 h-3 opacity-50" />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-soft)]">
                {sortedTraining.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[var(--ds-muted)]">
                      {hasData ? 'Inga pinkods- eller timeout-fel i urvalet.' : 'Ingen loggfil inläst ännu.'}
                    </td>
                  </tr>
                ) : (
                  sortedTraining.map((row) => (
                    <tr key={row.name} className="hover:bg-[var(--ds-surface-2)]">
                      <td className="py-2 px-3 font-semibold text-[var(--ds-ink-strong)]">{row.name}</td>
                      <td className="py-2 px-3">{row.group}</td>
                      <td className="py-2 px-3 font-mono font-semibold text-amber-700">{row.pinError}</td>
                      <td className="py-2 px-3 font-mono text-[var(--ds-muted)]">{row.timeoutError}</td>
                      <td className="py-2 px-3 font-mono font-bold text-[var(--ds-ink-strong)]">{row.totalErrors}</td>
                      <td className="py-2 px-3 text-[var(--ds-muted)]">{row.lastDoor}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: M5 CLEANUP */}
      {activeTab === 'm5cleanup' && (
        <div className="ds-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--ds-ink-strong)]">
                Spärr- och uppdateringslista för R-CARD M5
              </h3>
              <p className="text-xs text-[var(--ds-muted)]">
                Obehöriga taggar som saknas i M5-databasen. Bör spärras eller kopplas till rätt medarbetare.
              </p>
            </div>
            <IconActionButton action="copy"
              type="button"
              disabled={sortedM5.length === 0}
              onClick={() =>
                void copyTsv(
                  ['Tagg / ID-kod', 'Systemlogg', 'Antal försök', 'Mest besökta dörr', 'Senaste tid', 'Åtgärd'],
                  sortedM5.map((r) => [r.id, 'Saknas i M5-databas', r.count, r.door, r.lastTime, r.suggestedAction]),
                  'M5-listan'
                )
              }
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>Kopiera lista</span>
            </IconActionButton>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-2)] text-[var(--ds-muted)]">
                  {[
                    ['id', 'Tagg / ID-kod'],
                    ['count', 'Antal försök'],
                    ['door', 'Mest besökta dörr'],
                    ['lastTime', 'Senaste tidsstämpel'],
                    ['suggestedAction', 'Föreslagen åtgärd'],
                  ].map(([k, lbl]) => (
                    <th
                      key={k}
                      onClick={() => toggleSort(m5Sort, setM5Sort, k)}
                      className="py-2 px-3 cursor-pointer select-none whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        {lbl} <ArrowUpDown className="w-3 h-3 opacity-50" />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-soft)]">
                {sortedM5.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[var(--ds-muted)]">
                      {hasData ? 'Inga okända eller saknade M5-taggar i urvalet.' : 'Ingen loggfil inläst ännu.'}
                    </td>
                  </tr>
                ) : (
                  sortedM5.map((row) => (
                    <tr key={row.id} className="hover:bg-[var(--ds-surface-2)]">
                      <td className="py-2 px-3 font-mono font-semibold text-[var(--ds-ink-strong)]">{row.id}</td>
                      <td className="py-2 px-3 font-mono font-bold">{row.count}</td>
                      <td className="py-2 px-3">{row.door}</td>
                      <td className="py-2 px-3 font-mono text-[var(--ds-muted)]">{row.lastTime}</td>
                      <td className="py-2 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            row.severity === 'rose'
                              ? 'bg-rose-100 text-rose-800'
                              : row.severity === 'amber'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {row.suggestedAction}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: MECHANICAL */}
      {activeTab === 'mechanical' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="ds-card p-4 lg:col-span-2 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[var(--ds-ink-strong)]">
                Misstänkta lås- och dörrstängarfel
              </h3>
              <p className="text-xs text-[var(--ds-muted)]">
                Jämför passager mot &quot;Dörr uppbruten&quot;-larm för att hitta slappa dörrstängare eller glappande magnetkontakter.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-2)] text-[var(--ds-muted)]">
                    {[
                      ['unit', 'Dörr / Enhet'],
                      ['passageVolume', 'Passager'],
                      ['forced', '"Dörr uppbruten"'],
                      ['ratio', 'Riskindex'],
                      ['recommendedAction', 'Rekommenderad åtgärd'],
                    ].map(([k, lbl]) => (
                      <th
                        key={k}
                        onClick={() => toggleSort(mechSort, setMechSort, k)}
                        className="py-2 px-3 cursor-pointer select-none whitespace-nowrap"
                      >
                        <span className="inline-flex items-center gap-1">
                          {lbl} <ArrowUpDown className="w-3 h-3 opacity-50" />
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ds-border-soft)]">
                  {sortedMech.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-[var(--ds-muted)]">
                        {hasData ? 'Ingen dörrdata att visa.' : 'Ingen loggfil inläst ännu.'}
                      </td>
                    </tr>
                  ) : (
                    sortedMech.map((row) => (
                      <tr key={row.unit} className="hover:bg-[var(--ds-surface-2)]">
                        <td className="py-2 px-3 font-semibold text-[var(--ds-ink-strong)]">{row.unit}</td>
                        <td className="py-2 px-3 font-mono">{row.passageVolume}</td>
                        <td className="py-2 px-3 font-mono font-bold text-rose-600">{row.forced}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              row.riskLabel === 'Hög Risk'
                                ? 'bg-rose-100 text-rose-800'
                                : row.riskLabel === 'Medel Risk'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {row.riskLabel} ({row.ratio.toFixed(1)}%)
                          </span>
                        </td>
                        <td className="py-2 px-3 font-medium">{row.recommendedAction}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="ds-card p-4 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-[var(--ds-ink-strong)]">
                Beställ låssmed / serviceunderlag
              </h3>
              <p className="text-xs text-[var(--ds-muted)] leading-relaxed">
                Skapa ett färdigformulerat felanmälnings- och serviceunderlag med RCO-beteckning och diagnos för ramavtalad entreprenör.
              </p>
              <div className="p-3 rounded-lg bg-[var(--ds-surface-2)] border border-[var(--ds-border-soft)] text-xs text-[var(--ds-muted)]">
                <strong>Drifttips:</strong> Bifoga alltid exakt RCO-nod och dörrbeteckning för snabbare åtgärd.
              </div>
            </div>
            <IconActionButton action="add"
              type="button"
              disabled={!hasData}
              onClick={() =>
                setServiceReportModal(
                  buildRcoServiceReport(effectiveLogs, objectName, detectedNodeId)
                )
              }
              className="ds-btn-primary w-full inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-4 h-4" />
              <span>Skapa serviceunderlag (Text)</span>
            </IconActionButton>
          </div>
        </div>
      )}

      {/* TAB: ALARM SCHEDULE */}
      {activeTab === 'alarmschedule' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="ds-card p-4 lg:col-span-2 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-[var(--ds-ink-strong)]">
                Aktivitetsmönster per timme (dygnets 24 timmar)
              </h3>
              <p className="text-xs text-[var(--ds-muted)]">
                Jämför rörelse- och passageaktivitet mot automatiska tillkopplingstider för att undvika onödiga falsklarm.
              </p>
            </div>
            {!hasData ? (
              <div className="h-56 flex items-center justify-center rounded-lg bg-[var(--ds-surface-2)] text-xs text-[var(--ds-muted)]">
                Ladda en loggfil för att rita dygnskurva.
              </div>
            ) : (
              <svg viewBox="0 0 560 220" className="w-full h-56">
                {[0, 0.25, 0.5, 0.75, 1].map((frac, idx) => {
                  const y = 20 + frac * 165;
                  return (
                    <g key={idx}>
                      <line x1={38} y1={y} x2={542} y2={y} stroke="#e2e8f0" />
                      <text x={32} y={y + 3} fontSize={9} fill="#64748b" textAnchor="end">
                        {Math.round(maxHourly * (1 - frac))}
                      </text>
                    </g>
                  );
                })}
                {(() => {
                  const pts = analysis.hourlyActivity.map((val, hour) => ({
                    x: 38 + (hour / 23) * 504,
                    y: 20 + (1 - val / maxHourly) * 165,
                    val,
                    hour,
                  }));
                  const lineD = pts
                    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                    .join(' ');
                  const areaD = `${lineD} L 542 185 L 38 185 Z`;
                  return (
                    <>
                      <path d={areaD} fill="rgba(79,70,229,0.10)" />
                      <path d={lineD} fill="none" stroke="#4f46e5" strokeWidth={2.5} />
                      {pts.map((p) => (
                        <g key={p.hour}>
                          {p.hour % 4 === 0 && (
                            <text x={p.x} y={205} fontSize={9} fill="#64748b" textAnchor="middle">
                              {`${String(p.hour).padStart(2, '0')}:00`}
                            </text>
                          )}
                          <circle cx={p.x} cy={p.y} r={3} fill="#4f46e5" stroke="#ffffff" strokeWidth={1.5}>
                            <title>{`${String(p.hour).padStart(2, '0')}:00 — ${p.val} händelser`}</title>
                          </circle>
                        </g>
                      ))}
                    </>
                  );
                })()}
              </svg>
            )}
          </div>

          <div className="ds-card p-4 space-y-3">
            <h3 className="text-sm font-bold text-[var(--ds-ink-strong)]">
              Analys av larmscheman
            </h3>
            {!hasData ? (
              <p className="text-xs text-[var(--ds-muted)]">Väntar på inläst loggfil...</p>
            ) : analysis.autoArmingSchemes.length === 0 ? (
              <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                <strong>Inga autotillkopplingar funna.</strong> Systemet verkar larmas manuellt under denna loggperiod.
              </div>
            ) : (
              <div className="space-y-2.5 text-xs">
                <p className="font-semibold text-[var(--ds-ink-strong)]">
                  Detekterade automatiska tillkopplingar:
                </p>
                {analysis.autoArmingSchemes.map((s) => (
                  <div
                    key={s.area}
                    className="border-l-2 border-teal-600 pl-2.5 py-0.5 space-y-0.5"
                  >
                    <p className="font-semibold text-[var(--ds-ink-strong)]">{s.area}</p>
                    <p className="font-mono text-[var(--ds-muted)]">Tidpunkt: kl. {s.time}</p>
                  </div>
                ))}
                <p className="text-[11px] text-[var(--ds-muted)] pt-2 border-t border-[var(--ds-border-soft)]">
                  <strong>Rekommendation:</strong> Säkerställ med berörda chefer att arbetspassen slutar minst 30 minuter före automatisk tillkoppling.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: EXPLORER */}
      {activeTab === 'explorer' && (
        <div className="ds-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[var(--ds-ink-strong)]">
                RCO Loggutforskare &amp; Live-sök
              </h3>
              <p className="text-xs text-[var(--ds-muted)]">
                Visar {filteredExplorerLogs.length} av {logs.length} rader
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ds-muted)]" />
                <input
                  type="text"
                  value={logSearch}
                  onChange={(e) => setLogSearch(e.target.value)}
                  placeholder="Sök dörr, person, ID-kod..."
                  className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-2)] w-56"
                />
              </div>
              <select
                value={logTypeFilter}
                onChange={(e) => setLogTypeFilter(e.target.value as ExplorerFilter)}
                className="px-2.5 py-1.5 text-xs rounded-lg border border-[var(--ds-border)] bg-[var(--ds-surface-2)]"
              >
                <option value="ALL">Alla händelser</option>
                <option value="PASSAGE">Bara godkända passager</option>
                <option value="ERROR">Behörighetsfel / Spärrar</option>
                <option value="LARM">Dörrlarm &amp; Inbrottslarm</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-[var(--ds-border)] bg-[var(--ds-surface-2)] text-[var(--ds-muted)]">
                  {[
                    ['date', 'Datum'],
                    ['time', 'Tid'],
                    ['unit', 'Dörr / Enhet'],
                    ['person', 'Person'],
                    ['group', 'Grupp'],
                    ['eventType', 'Händelse'],
                  ].map(([k, lbl]) => (
                    <th
                      key={k}
                      onClick={() => toggleSort(explorerSort, setExplorerSort, k)}
                      className="py-2 px-3 cursor-pointer select-none whitespace-nowrap"
                    >
                      <span className="inline-flex items-center gap-1">
                        {lbl} <ArrowUpDown className="w-3 h-3 opacity-50" />
                      </span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-soft)] font-mono text-[11px]">
                {filteredExplorerLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center font-sans text-xs text-[var(--ds-muted)]">
                      {hasData ? 'Inga rader matchade filtret.' : 'Ingen loggfil inläst ännu.'}
                    </td>
                  </tr>
                ) : (
                  filteredExplorerLogs.slice(0, 500).map((log, i) => {
                    const isAlarm =
                      log.eventType.includes('Inbrott') || log.eventType.includes('uppbruten');
                    const isErr = log.eventType.includes('Obehörig');
                    const isPass = log.eventType === 'Passage in';
                    return (
                      <tr key={`${log.date}-${log.time}-${i}`} className="hover:bg-[var(--ds-surface-2)]">
                        <td className="py-1.5 px-3 text-[var(--ds-muted)] whitespace-nowrap">{log.date}</td>
                        <td className="py-1.5 px-3 text-[var(--ds-muted)] whitespace-nowrap">{log.time}</td>
                        <td className="py-1.5 px-3 font-semibold text-[var(--ds-ink-strong)]">{log.unit}</td>
                        <td className="py-1.5 px-3 font-sans">
                          {`${log.firstName} ${log.lastName}`.trim() || '–'}
                        </td>
                        <td className="py-1.5 px-3 text-[var(--ds-muted)]">{log.group || '–'}</td>
                        <td
                          className={`py-1.5 px-3 ${
                            isAlarm
                              ? 'text-rose-700 font-bold bg-rose-50/70'
                              : isErr
                              ? 'text-amber-800'
                              : isPass
                              ? 'text-emerald-700 font-semibold'
                              : 'text-[var(--ds-ink)]'
                          }`}
                        >
                          {log.eventType}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Service Report Modal */}
      {serviceReportModal &&
        createPortal(
          <div
            className="ds-modal-backdrop z-[90]"
            role="dialog"
            aria-modal="true"
            onClick={() => setServiceReportModal(null)}
          >
            <div
              className="ds-modal-panel max-w-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-3.5 border-b border-[var(--ds-border-soft)] flex items-center justify-between">
                <h3 className="text-sm font-bold text-[var(--ds-ink-strong)]">
                  Genererat serviceunderlag – {objectName}
                </h3>
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setServiceReportModal(null)}
                  className="p-1 rounded hover:bg-[var(--ds-surface-2)] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </IconActionButton>
              </div>
              <pre className="p-5 text-xs font-mono whitespace-pre-wrap overflow-y-auto max-h-[65vh] bg-[var(--ds-surface-2)] text-[var(--ds-ink)]">
                {serviceReportModal}
              </pre>
              <div className="px-5 py-3 border-t border-[var(--ds-border-soft)] flex flex-wrap justify-end gap-2">
                {onSendToScrubber && (
                  <button
                    type="button"
                    onClick={() => {
                      const text = serviceReportModal;
                      setServiceReportModal(null);
                      onSendToScrubber(text, `Serviceunderlag ${objectName}`);
                    }}
                    className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Öppna i Texttvätt (GDPR)</span>
                  </button>
                )}
                <IconActionButton action="copy"
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(serviceReportModal);
                      showNotice('success', 'Serviceunderlaget har kopierats till urklipp.');
                      setServiceReportModal(null);
                    } catch {
                      showNotice('error', 'Kunde inte kopiera automatiskt.');
                    }
                  }}
                  className="ds-btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Kopiera text</span>
                </IconActionButton>
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setServiceReportModal(null)}
                  className="ds-btn-secondary text-xs cursor-pointer"
                >
                  Stäng
                </IconActionButton>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};



