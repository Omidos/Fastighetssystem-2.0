import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Brain, CalendarClock, Check, ChevronDown, CircleDollarSign, Database, EyeOff, FolderOpen, GitPullRequestArrow, Inbox, ShieldCheck, Sparkles, TrendingUp, Undo2, Wrench, X } from 'lucide-react';
import { insightFingerprint, loadIgnoredInsights, saveIgnoredInsights, visibleInsights } from '../utils/insightIgnore.ts';
import type { Property, PropertyComponent, WorkOrder } from '../types/index.ts';
import { Fastighetshjälpen, casesFromWorkOrders } from '../utils/aiMotor.ts';
import type { AiLearnedState } from '../utils/aiMotor.ts';
import { FilingLog, buildInsights, planFolderImport } from '../utils/aiCore.ts';
import type { ImportFile, ImportPlanItem } from '../utils/aiCore.ts';
import { api } from '../services/api.ts';

const box: React.CSSProperties = {
  backgroundColor: 'var(--ds-surface)',
  border: '1px solid var(--ds-border)',
  borderRadius: 'var(--ds-radius)',
  boxShadow: 'var(--ds-shadow)',
};

/** Fastighetshjälpens förslag i ärendedetaljen. Personalen bekräftar/rättar — det tränar motorn. */
export function FastighetshjalpenSuggestionPanel(props: {
  workorder: WorkOrder;
  workorders: WorkOrder[];
  learnedState?: AiLearnedState | null;
  canEdit?: boolean;
  onApply: (updates: Partial<WorkOrder>, learned: AiLearnedState) => Promise<void>;
  onResetLearned?: () => Promise<void>;
}) {
  const { workorder: wo, workorders, learnedState, canEdit, onApply, onResetLearned } = props;
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const engine = useMemo(
    () => new Fastighetshjälpen(casesFromWorkOrders(workorders.filter((w) => w.id !== wo.id)), learnedState),
    [workorders, wo.id, learnedState]
  );
  const suggestion = useMemo(
    () => engine.suggest({
      text: `${wo.title}. ${wo.description}`,
      propertyId: wo.propertyId,
      excludeCaseId: wo.id,
      firstLineChecklist: wo.firstLineChecklist ?? null,
    }),
    [engine, wo]
  );
  const apply = async (category: string, priority: 1 | 2 | 3) => {
    setBusy(true);
    try {
      const learned = engine.learn({
        text: `${wo.title}. ${wo.description}`,
        suggestedCategory: suggestion.category,
        suggestedPriority: suggestion.priority,
        finalCategory: category,
        finalPriority: priority,
      });
      await onApply(
        { faultCategory: category, priority, internallyPrioritized: true },
        learned
      );
      setDone(category === suggestion.category && priority === suggestion.priority
        ? 'Förslaget accepterat — Fastighetshjälpen lärde sig att den hade rätt.'
        : 'Rättelsen sparad — Fastighetshjälpen lärde sig av den.');
    } finally { setBusy(false); }
  };
  return (
    <section aria-label="Fastighetshjälpens förslag" className="p-3.5 space-y-2" style={box}>
      <h3 className="text-xs font-semibold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--ds-muted)' }}>
        <Brain size={14} aria-hidden="true" /> Fastighetshjälpen föreslår (lokalt, lär sig av rättelser)
      </h3>
      <p className="text-sm" style={{ color: 'var(--ds-ink)' }}>
        Kategori <strong>{suggestion.category}</strong> ({Math.round(suggestion.categoryConfidence * 100)}%)
        {' · '}Intern prioritet <strong>P{suggestion.priority}</strong> ({Math.round(suggestion.priorityConfidence * 100)}%)
        {suggestion.componentKind ? <> · Komponent: <strong>{suggestion.componentKind}</strong></> : null}
        {suggestion.uncertain ? ' · Osäkert förslag — granska extra' : ''}
      </p>
      {(suggestion.explanation.rules.length > 0 || suggestion.explanation.cases.length > 0) && (
        <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
          Varför: {[
            ...suggestion.explanation.rules,
            ...suggestion.explanation.cases.map((c) => `liknande ärende ${Math.round(c.similarity * 100)}% (${c.category})`),
          ].join('; ')}
        </p>
      )}
      {suggestion.duplicates.length > 0 && (
        <p className="text-xs" style={{ color: 'var(--ds-danger, #b91c1c)' }}>
          Möjlig dubblett: {suggestion.duplicates.map((d) => `${d.text.slice(0, 60)} (${Math.round(d.similarity * 100)}%)`).join('; ')}
        </p>
      )}
      {canEdit && !done && (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} className="ds-btn-primary px-3 py-1.5 text-xs"
            onClick={() => void apply(suggestion.category, suggestion.priority)}>
            <Check size={13} aria-hidden="true" /> Acceptera förslaget
          </button>
          <button type="button" disabled={busy} className="ds-btn-secondary px-3 py-1.5 text-xs"
            onClick={() => void apply(wo.faultCategory, wo.priority)}>
            Behåll nuvarande (lär motorn)
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="ds-btn-secondary px-2 py-1 text-xs" onClick={() => {
          const blob = new Blob([JSON.stringify(engine.exportState(), null, 2)], { type: 'application/json' });
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'fastighetshjalpen-inlard-state.json';
          a.click();
          URL.revokeObjectURL(a.href);
        }}>Exportera inlärd state (JSON)</button>
        {canEdit && onResetLearned && (
          <button type="button" className="ds-btn-secondary px-2 py-1 text-xs" onClick={() => {
            if (window.confirm('Nollställa Fastighetshjälpens inlärda vikter? Ärendedata påverkas inte.')) void onResetLearned();
          }}>Nollställ inlärning</button>
        )}
        <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>
          {learnedState?.corrections ?? 0} rättelser inlärda · sparas i samma databas
        </span>
      </div>
      {done && <p className="text-xs" role="status" style={{ color: 'var(--ds-muted)' }}>{done}</p>}
    </section>
  );
}

/** Proaktiva insikter: ikon + färg + siffra först, detaljer vid tryck. */
const INSIGHT_ICONS: Record<string, typeof AlertTriangle> = {
  'risk-components': Wrench,
  'due-soon': CalendarClock,
  'triage-queue': Inbox,
  'cost-anomalies': CircleDollarSign,
  'data-quality': Database,
};
function insightIcon(id: string) {
  if (id.startsWith('trend-')) return TrendingUp;
  if (id.startsWith('warranty-')) return ShieldCheck;
  if (id.startsWith('late-changes-')) return GitPullRequestArrow;
  return INSIGHT_ICONS[id] ?? Sparkles;
}
const SEVERITY_COLOR: Record<string, string> = {
  akut: 'var(--ds-danger, #b91c1c)',
  varning: 'var(--ds-warn, #b45309)',
  info: 'var(--ds-accent)',
};

/** Insikter i Verktyg (aldrig på översikten): ikon + siffra, detaljer vid tryck, ignorera per insikt/alla. */
export function FastighetshjalpenInsightsPanel(props: {
  workorders: WorkOrder[];
  properties: Property[];
}) {
  const [components, setComponents] = useState<PropertyComponent[]>([]);
  const [projects, setProjects] = useState<import('../types/index.ts').Project[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [ignored, setIgnored] = useState<string[]>(() =>
    loadIgnoredInsights(typeof window !== 'undefined' ? window.localStorage : null));
  useEffect(() => {
    let alive = true;
    api.getProjects().then((rows) => { if (alive) setProjects(rows); }).catch(() => { if (alive) setProjects([]); });
    api.getRegister('components')
      .then((rows) => { if (alive) setComponents(rows as PropertyComponent[]); })
      .catch(() => { if (alive) setComponents([]); });
    return () => { alive = false; };
  }, []);
  const insights = useMemo(
    () => buildInsights({ workorders: props.workorders, components, properties: props.properties, projects }).slice(0, 5),
    [props.workorders, components, props.properties, projects]
  );
  const visible = visibleInsights(insights, ignored);
  const ignoredCount = insights.length - visible.length;
  if (!insights.length) return null;
  const updateIgnored = (next: string[]) => {
    setIgnored(next);
    saveIgnoredInsights(typeof window !== 'undefined' ? window.localStorage : null, next);
  };
  const ignore = (fingerprint: string) => updateIgnored([...ignored, fingerprint]);
  const ignoreAll = () => updateIgnored([...ignored, ...visible.map(insightFingerprint)]);
  return (
    <section aria-label="Fastighetshjälpens insikter" className="px-3 py-2" style={box}>
      <div className="flex items-center gap-1.5">
        <h2 className="text-[11px] font-semibold uppercase tracking-wider flex items-center gap-1.5" style={{ color: 'var(--ds-muted)' }}>
          <Sparkles size={13} aria-hidden="true" /> Fastighetshjälpen
          {visible.length > 0 && (
            <span className="rounded-full px-1.5 text-[10px] font-bold tabular-nums"
              style={{ backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' }}>
              {visible.length}
            </span>
          )}
        </h2>
        {visible.length > 0 && (
          <button type="button" onClick={ignoreAll}
            className="ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium cursor-pointer hover:bg-[var(--ds-surface-2)]"
            style={{ color: 'var(--ds-muted)' }}
            aria-label="Ignorera alla Fastighetshjälpens insikter" title="Ignorera alla">
            <EyeOff size={12} aria-hidden="true" /> Ignorera
          </button>
        )}
      </div>
      {visible.length > 0 && (
        <ul className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
          {visible.map((i) => {
            const Icon = insightIcon(i.id);
            const color = SEVERITY_COLOR[i.severity] ?? SEVERITY_COLOR.info;
            const count = i.title.match(/^\d+/)?.[0];
            const label = count ? i.title.slice(count.length).trim() : i.title;
            const risks = [...i.detail.matchAll(/([^;(]+?)\(([^,]+), risk (\d+)%\)/g)]
              .map((m) => ({ name: m[1].trim(), kind: m[2].trim(), pct: Number(m[3]) }));
            const open = openId === i.id;
            return (
              <li key={i.id}>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-label={`${i.title}. ${open ? 'Dölj detaljer' : 'Visa detaljer'}`}
                    onClick={() => setOpenId(open ? null : i.id)}
                    className="flex-1 min-w-0 flex items-center gap-2 py-1.5 text-left cursor-pointer rounded-lg"
                  >
                    <span className="w-7 h-7 rounded-full inline-flex items-center justify-center shrink-0"
                      style={{ backgroundColor: 'var(--ds-surface-2)', color }} aria-hidden="true">
                      <Icon size={15} />
                    </span>
                    {count && (
                      <span className="text-lg font-bold tabular-nums leading-none shrink-0" style={{ color }}>
                        {count}
                      </span>
                    )}
                    <span className="flex-1 min-w-0 truncate text-[13px] font-medium" style={{ color: 'var(--ds-ink-strong)' }}>
                      {label}
                    </span>
                    <ChevronDown size={14} aria-hidden="true" className="shrink-0 transition-transform"
                      style={{ color: 'var(--ds-muted)', transform: open ? 'rotate(180deg)' : undefined }} />
                  </button>
                  <button type="button" onClick={() => ignore(insightFingerprint(i))}
                    className="shrink-0 inline-flex items-center justify-center w-7 h-7 rounded-full cursor-pointer hover:bg-[var(--ds-surface-2)]"
                    style={{ color: 'var(--ds-muted)' }}
                    aria-label={`Ignorera: ${i.title}`} title="Ignorera">
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>
                {open && (
                  <div className="pb-2 pl-9 pr-1 space-y-1.5">
                    {risks.length > 0 ? risks.map((r) => (
                      <div key={r.name} className="flex items-center gap-2 text-xs">
                        <span className="flex-1 min-w-0 truncate" style={{ color: 'var(--ds-ink)' }}>
                          {r.name} <span style={{ color: 'var(--ds-muted)' }}>· {r.kind}</span>
                        </span>
                        <span className="w-20 h-1.5 rounded-full overflow-hidden shrink-0" style={{ backgroundColor: 'var(--ds-surface-3)' }}
                          role="img" aria-label={`Risk ${r.pct} procent`}>
                          <span className="block h-full rounded-full" style={{ width: `${r.pct}%`, backgroundColor: color }} />
                        </span>
                        <span className="font-bold tabular-nums w-10 text-right" style={{ color }}>{r.pct}%</span>
                      </div>
                    )) : (
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--ds-muted)' }}>{i.detail}</p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {ignoredCount > 0 && (
        <p className="pt-1 text-[11px]" style={{ color: 'var(--ds-muted)' }}>
          {ignoredCount} ignorerad{ignoredCount > 1 ? 'e' : ''} ·{' '}
          <button type="button" className="font-semibold cursor-pointer underline-offset-2 hover:underline"
            style={{ color: 'var(--ds-accent)' }} onClick={() => updateIgnored([])}>
            Visa igen
          </button>
        </p>
      )}
    </section>
  );
}

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const TEXT_EXT = /\.(txt|md|csv|json)$/i;

async function hashFile(file: File): Promise<string> {
  // En fil i taget i RAM; bufferten släpps direkt efter hash.
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Mappimport med autosortering. ALL bearbetning sker i RAM:
 * inga cache-, temp-, index- eller miniatyrfiler skrivs någonstans.
 * Källmappen rörs aldrig; personalen bekräftar varje placering.
 */
export function FastighetshjalpenFolderImportPanel(props: { properties: Property[] }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [plan, setPlan] = useState<ImportPlanItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [log] = useState(() => new FilingLog());
  const [filed, setFiled] = useState<string[]>([]);
  const [status, setStatus] = useState('');

  const onFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    setStatus(`Läser ${list.length} filer i minnet (inga filer skrivs)…`);
    const files: ImportFile[] = [];
    // Fil för fil med baktryck: aldrig hela mappen i RAM samtidigt.
    for (const file of [...list]) {
      const path = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      let text: string | undefined;
      let hash: string | undefined;
      if (file.size <= MAX_FILE_BYTES) {
        hash = await hashFile(file).catch(() => undefined);
        if (TEXT_EXT.test(file.name) && file.size <= 1024 * 1024) {
          text = await file.text().catch(() => undefined);
        }
      }
      files.push({ path, sizeBytes: file.size, hash, text, mimeType: file.type });
    }
    const planned = planFolderImport(files, props.properties);
    setPlan(planned);
    setFiled([]);
    setStatus(
      `${planned.length} filer inventerade i RAM: ` +
      `${planned.filter((p) => p.status === 'redo').length} redo, ` +
      `${planned.filter((p) => p.status === 'granska').length} att granska, ` +
      `${planned.filter((p) => p.status === 'dubblett').length} dubbletter, ` +
      `${planned.filter((p) => p.status === 'ostödd').length} ostödda. Källmappen är orörd.`
    );
    setBusy(false);
  };

  const confirm = (item: ImportPlanItem) => {
    if (!item.suggestion) return;
    const rec = log.file({ filePath: item.file.path, destination: item.suggestion.destination, by: 'personal' });
    setFiled((f) => [...f, rec.id]);
  };
  const undo = (id: string) => {
    log.undo(id);
    setFiled((f) => f.filter((x) => x !== id));
  };

  return (
    <section aria-label="Fastighetshjälpen: importera mapp" className="p-4 space-y-3" style={box}>
      <h2 className="text-sm font-semibold flex items-center gap-2" style={{ color: 'var(--ds-ink-strong)' }}>
        <FolderOpen size={16} aria-hidden="true" /> Fastighetshjälpen sorterar mapp (avtal, ritningar, dokument)
      </h2>
      <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
        Välj en mapp (t.ex. OneDrive-synkad). All tolkning sker i RAM — inga cache- eller
        tempfiler skrivs, källmappen ändras aldrig. Fastighetshjälpen föreslår placering per fastighet
        och kategori; du bekräftar, och varje placering kan ångras.
      </p>
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        multiple
        webkitdirectory=""
        onChange={(e) => void onFiles(e.target.files)}
      />
      <button type="button" disabled={busy} className="ds-btn-primary px-3 py-1.5 text-xs"
        onClick={() => inputRef.current?.click()}>
        {busy ? 'Bearbetar i minnet…' : 'Välj mapp att tolka'}
      </button>
      {status && <p className="text-xs" role="status" style={{ color: 'var(--ds-muted)' }}>{status}</p>}
      {plan.length > 0 && (
        <ul className="space-y-1.5 max-h-80 overflow-auto">
          {plan.map((item) => {
            const rec = log.active().find((r) => r.filePath === item.file.path);
            return (
              <li key={item.file.path} className="text-xs flex flex-wrap items-center gap-2" style={{ color: 'var(--ds-ink)' }}>
                <span className="font-medium break-all">{item.file.path}</span>
                {item.suggestion ? (
                  <span style={{ color: 'var(--ds-muted)' }}>
                    → {item.suggestion.destination} ({Math.round(item.suggestion.confidence * 100)}%)
                    {item.status === 'granska' ? ' · granska' : ''}
                  </span>
                ) : (
                  <span style={{ color: 'var(--ds-muted)' }}>{item.status}: {item.reason}</span>
                )}
                {item.suggestion && !rec && (
                  <button type="button" className="ds-btn-secondary px-2 py-0.5 text-xs" onClick={() => confirm(item)}>
                    Bekräfta placering
                  </button>
                )}
                {rec && (
                  <>
                    <span role="status">Placerad ✓</span>
                    <button type="button" className="ds-btn-secondary px-2 py-0.5 text-xs" onClick={() => undo(rec.id)}>
                      <Undo2 size={12} aria-hidden="true" /> Ångra
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {filed.length > 0 && (
        <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
          {filed.length} placeringar bekräftade i revisionsloggen (kan ångras ovan).
          <X size={12} aria-hidden="true" className="hidden" />
        </p>
      )}
    </section>
  );
}
