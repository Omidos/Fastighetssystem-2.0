import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import { TableRowsSkeleton } from './SkeletonLoader.tsx';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  History,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import type {
  ComponentCondition,
  Occupancy,
  Property,
  PropertyComponent,
  PropertyComponentKind,
  WorkOrder,
} from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  applyComponentReplacement,
  buildMaintenanceForecast,
  COMPONENT_DEFAULT_LIFESPAN,
  COMPONENT_KINDS,
  componentDueStatus,
  componentDueYear,
  CONDITION_LABELS,
  validateComponentInput,
} from '../utils/componentPlan.ts';
import { formatSEK } from '../utils/formatters.ts';
import { DetailDialogPanel } from './DetailDialogPanel.tsx';

interface ComponentRegisterViewProps {
  properties: Property[];
  occupancies?: Occupancy[];
  canEdit?: boolean;
  /** Skapa ärende (planerat underhåll) från en komponent. */
  canCreateWorkOrder?: boolean;
  onCreateWorkOrder?: (data: Partial<WorkOrder>) => Promise<WorkOrder>;
  actorName?: string;
}

type SortKey = 'dueYear' | 'name' | 'cost' | 'condition' | 'installationYear';
type StatusFilter = 'all' | 'overdue' | 'due-soon' | 'ok';

interface ComponentForm {
  id?: string;
  expectedUpdatedAt?: string;
  propertyId: string;
  occupancyId: string;
  name: string;
  kind: PropertyComponentKind;
  location: string;
  installationYear: string;
  lifespanYears: string;
  replacementCostSek: string;
  condition: ComponentCondition;
  notes: string;
  history?: PropertyComponent['history'];
}

const emptyForm = (propertyId: string): ComponentForm => ({
  propertyId,
  occupancyId: '',
  name: '',
  kind: 'Tak',
  location: '',
  installationYear: String(new Date().getFullYear()),
  lifespanYears: String(COMPONENT_DEFAULT_LIFESPAN.Tak),
  replacementCostSek: '',
  condition: 3,
  notes: '',
});

const statusBadge = (status: ReturnType<typeof componentDueStatus>, dueYear: number) => {
  if (status === 'overdue')
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold"
        style={{ backgroundColor: 'color-mix(in srgb, var(--ds-danger) 14%, transparent)', color: 'var(--ds-danger)' }}>
        <AlertTriangle className="h-3 w-3" /> Förfallen {dueYear}
      </span>
    );
  if (status === 'due-soon')
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold"
        style={{ backgroundColor: 'color-mix(in srgb, var(--ds-warn) 16%, transparent)', color: 'var(--ds-warn)' }}>
        <CalendarClock className="h-3 w-3" /> Åtgärd {dueYear}
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{ backgroundColor: 'color-mix(in srgb, var(--ds-ok) 13%, transparent)', color: 'var(--ds-ok)' }}>
      Åtgärd {dueYear}
    </span>
  );
};

export const ComponentRegisterView: React.FC<ComponentRegisterViewProps> = ({
  properties,
  occupancies = [],
  canEdit = false,
  canCreateWorkOrder = false,
  onCreateWorkOrder,
  actorName,
}) => {
  const [components, setComponents] = useState<PropertyComponent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tab, setTab] = useState<'register' | 'plan'>('register');
  const [search, setSearch] = useState('');
  const [propertyFilter, setPropertyFilter] = useState('all');
  const [kindFilter, setKindFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('dueYear');
  const [form, setForm] = useState<ComponentForm | null>(null);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [replaceTarget, setReplaceTarget] = useState<PropertyComponent | null>(null);
  const [replaceYear, setReplaceYear] = useState(String(new Date().getFullYear()));
  const [replaceCost, setReplaceCost] = useState('');
  const [replaceLifespan, setReplaceLifespan] = useState('');
  const [replaceNote, setReplaceNote] = useState('');

  const activeProperties = useMemo(
    () => properties.filter((p) => !p.archived),
    [properties]
  );
  const propertyNames = useMemo(() => new Map(properties.map(p => [p.id, p.name])), [properties]);
  const propertyName = useCallback(
    (id: string) => propertyNames.get(id) || 'Okänd fastighet',
    [propertyNames]
  );

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setComponents(await api.getRegister('components'));
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte hämta komponentregistret.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const currentYear = new Date().getFullYear();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = components.filter((c) => {
      if (propertyFilter !== 'all' && c.propertyId !== propertyFilter) return false;
      if (kindFilter !== 'all' && c.kind !== kindFilter) return false;
      if (statusFilter !== 'all' && componentDueStatus(c, currentYear) !== statusFilter) return false;
      if (!q) return true;
      return [c.name, c.kind, c.location || '', propertyName(c.propertyId), c.notes || '']
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
    switch (sortKey) {
      case 'name':
        sorted.sort((a, b) => a.name.localeCompare(b.name, 'sv'));
        break;
      case 'cost':
        sorted.sort((a, b) => b.replacementCostSek - a.replacementCostSek);
        break;
      case 'condition':
        sorted.sort((a, b) => a.condition - b.condition || componentDueYear(a) - componentDueYear(b));
        break;
      case 'installationYear':
        sorted.sort((a, b) => a.installationYear - b.installationYear);
        break;
      default:
        sorted.sort((a, b) => componentDueYear(a) - componentDueYear(b) || b.replacementCostSek - a.replacementCostSek);
    }
    return sorted;
  }, [components, search, propertyFilter, kindFilter, statusFilter, sortKey, propertyName, currentYear]);

  const forecast = useMemo(
    () =>
      buildMaintenanceForecast(components, {
        fromYear: currentYear,
        years: 10,
        propertyId: propertyFilter === 'all' ? undefined : propertyFilter,
      }),
    [components, propertyFilter, currentYear]
  );
  const maxYearCost = Math.max(
    forecast.overdue.costSek,
    ...forecast.byYear.map((y) => y.costSek),
    1
  );
  const overdueCount = useMemo(
    () => components.filter((c) => componentDueStatus(c, currentYear) === 'overdue').length,
    [components, currentYear]
  );

  const openCreate = () => {
    setFormErrors([]);
    setForm(emptyForm(propertyFilter !== 'all' ? propertyFilter : activeProperties[0]?.id || ''));
  };

  const openEdit = (c: PropertyComponent) => {
    setFormErrors([]);
    setForm({
      id: c.id,
      expectedUpdatedAt: c.updatedAt,
      propertyId: c.propertyId,
      occupancyId: c.occupancyId || '',
      name: c.name,
      kind: c.kind,
      location: c.location || '',
      installationYear: String(c.installationYear),
      lifespanYears: String(c.lifespanYears),
      replacementCostSek: String(c.replacementCostSek),
      condition: c.condition,
      notes: c.notes || '',
      history: c.history,
    });
  };

  const saveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form || saving) return;
    const payload = {
      propertyId: form.propertyId,
      occupancyId: form.occupancyId || undefined,
      name: form.name.trim(),
      kind: form.kind,
      location: form.location.trim() || undefined,
      installationYear: Number(form.installationYear),
      lifespanYears: Number(form.lifespanYears),
      replacementCostSek: Number(form.replacementCostSek.replace(/\s/g, '').replace(',', '.')),
      condition: form.condition,
      notes: form.notes.trim() || undefined,
    };
    const errors = validateComponentInput(payload, { currentYear });
    if (errors.length) {
      setFormErrors(errors);
      return;
    }
    setSaving(true);
    setFormErrors([]);
    try {
      if (form.id) {
        const updated = await api.updateRegisterItem('components', form.id, {
          ...payload,
          expectedUpdatedAt: form.expectedUpdatedAt,
        });
        setComponents((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        setNotice(`Komponenten ”${updated.name}” sparades.`);
      } else {
        const created = await api.createRegisterItem('components', payload);
        setComponents((prev) => [created, ...prev]);
        setNotice(`Komponenten ”${created.name}” lades till i registret.`);
      }
      setForm(null);
    } catch (err) {
      setFormErrors([err instanceof Error ? err.message : 'Kunde inte spara komponenten.']);
    } finally {
      setSaving(false);
    }
  };

  const deleteComponent = async (c: PropertyComponent) => {
    if (!window.confirm(`Ta bort komponenten ”${c.name}” ur registret? Historiken försvinner med den.`)) return;
    try {
      await api.deleteRegisterItem('components', c.id);
      setComponents((prev) => prev.filter((x) => x.id !== c.id));
      setNotice(`Komponenten ”${c.name}” togs bort.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte ta bort komponenten.');
    }
  };

  const openReplace = (c: PropertyComponent) => {
    setReplaceTarget(c);
    setReplaceYear(String(currentYear));
    setReplaceCost(String(c.replacementCostSek));
    setReplaceLifespan(String(c.lifespanYears));
    setReplaceNote('');
    setFormErrors([]);
  };

  const saveReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replaceTarget || saving) return;
    try {
      const replaced = applyComponentReplacement(replaceTarget, {
        year: Number(replaceYear),
        replacementCostSek: replaceCost.trim() === '' ? undefined : Number(replaceCost.replace(/\s/g, '').replace(',', '.')),
        lifespanYears: replaceLifespan.trim() === '' ? undefined : Number(replaceLifespan),
        note: replaceNote,
        actor: actorName,
      });
      setSaving(true);
      const updated = await api.updateRegisterItem('components', replaced.id, {
        installationYear: replaced.installationYear,
        replacementCostSek: replaced.replacementCostSek,
        lifespanYears: replaced.lifespanYears,
        condition: replaced.condition,
        history: replaced.history,
        expectedUpdatedAt: replaceTarget.updatedAt,
      });
      setComponents((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      setNotice(
        `”${updated.name}” markerades som utbytt/renoverad ${updated.installationYear}. Nästa åtgärd beräknas till ${componentDueYear(updated)}.`
      );
      setReplaceTarget(null);
    } catch (err) {
      setFormErrors([err instanceof Error ? err.message : 'Kunde inte spara utbytet.']);
    } finally {
      setSaving(false);
    }
  };

  const createWorkOrderFromComponent = async (c: PropertyComponent) => {
    if (!onCreateWorkOrder) return;
    const due = componentDueYear(c);
    try {
      const created = await onCreateWorkOrder({
        propertyId: c.propertyId,
        occupancyId: c.occupancyId,
        title: `Planerat underhåll: ${c.name} (${c.kind})`,
        description:
          `Komponent ur underhållsplanen för ${propertyName(c.propertyId)}` +
          (c.location ? `, ${c.location}` : '') +
          `. Installerad ${c.installationYear}, förväntad livslängd ${c.lifespanYears} år, ` +
          `åtgärdsår ${due}. Skick ${CONDITION_LABELS[c.condition]}. ` +
          `Schablonkostnad ${formatSEK(c.replacementCostSek)}.` +
          (c.notes ? ` Anteckning: ${c.notes}` : ''),
        faultCategory: c.kind,
        room: c.location || '',
        priority: due < currentYear ? 1 : 2,
        type: 'Planerat underhåll',
        status: 'Ny',
        costResponsibility: 'fastighet',
        dueDate: `${Math.max(due, currentYear)}-12-31`,
        costSek: c.replacementCostSek,
        source: `component:${c.id}`,
      });
      setNotice(`Ärende ${created.caseNo} skapades för ”${c.name}”.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte skapa ärende från komponenten.');
    }
  };

  const formOccupancies = form
    ? occupancies.filter((o) => o.propertyId === form.propertyId && !o.archived)
    : [];

  const forecastRow = (
    label: string,
    items: PropertyComponent[],
    costSek: number,
    tone: 'danger' | 'normal'
  ) => (
    <div key={label} className="py-2" style={{ borderBottom: '1px solid var(--ds-border-soft)' }}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold" style={tone === 'danger' ? { color: 'var(--ds-danger)' } : undefined}>
          {label}
        </span>
        <span className="text-sm">
          {items.length} åtgärd{items.length === 1 ? '' : 'er'} · <strong>{formatSEK(costSek)}</strong>
        </span>
      </div>
      <div
        className="mt-1 h-3 w-full overflow-hidden rounded"
        style={{ backgroundColor: 'color-mix(in srgb, var(--ds-muted) 15%, transparent)' }}
        role="img"
        aria-label={`${label}: ${formatSEK(costSek)}`}
      >
        <div
          className="h-full rounded"
          style={{
            width: `${Math.max(costSek > 0 ? 2 : 0, (costSek / maxYearCost) * 100)}%`,
            backgroundColor: tone === 'danger' ? 'var(--ds-danger)' : 'var(--ds-accent)',
          }}
        />
      </div>
      {items.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-sm" style={{ color: 'var(--ds-muted)' }}>
          {items.map((c) => (
            <li key={c.id}>
              {c.name} ({c.kind}) – {propertyName(c.propertyId)} · {formatSEK(c.replacementCostSek)}
              {tone === 'danger' ? ` · åtgärdsår ${componentDueYear(c)}` : ''}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Data direkt — ingen rubrik/beskrivning (Omid: han vet var han är). */}
      <h2 className="sr-only">Komponentregister &amp; underhållsplan</h2>

      {error && (
        <div className="ds-card p-3 text-sm" role="alert" style={{ color: 'var(--ds-danger)' }}>{error}</div>
      )}
      {notice && (
        <div className="ds-card p-3 text-sm" role="status" style={{ color: 'var(--ds-ok)' }}>{notice}</div>
      )}

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Komponentregister">
        <button type="button" role="tab" aria-selected={tab === 'register'}
          onClick={() => setTab('register')}
          className={`${tab === 'register' ? 'ds-btn-primary' : 'ds-btn-secondary'} px-3 py-2 text-sm`}>
          Komponenter ({components.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'plan'}
          onClick={() => setTab('plan')}
          className={`${tab === 'plan' ? 'ds-btn-primary' : 'ds-btn-secondary'} px-3 py-2 text-sm`}>
          Underhållsplan 10 år{overdueCount > 0 ? ` · ${overdueCount} förfallna` : ''}
        </button>
      </div>

      <div className="ds-card p-2.5 flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-0.5 text-xs min-w-36 flex-[1_1_160px]">
          <span className="font-semibold">Sök</span>
          <span className="relative">
            <Search className="h-4 w-4 absolute left-2 top-2.5" style={{ color: 'var(--ds-muted)' }} />
            <input className="ds-input w-full pl-8" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Namn, typ, placering, fastighet…" aria-label="Sök komponenter" />
          </span>
        </label>
        <label className="flex flex-col gap-0.5 text-xs min-w-0">
          <span className="font-semibold">Fastighet</span>
          <select className="ds-input max-w-40 w-full text-sm" value={propertyFilter} onChange={(e) => setPropertyFilter(e.target.value)} aria-label="Filtrera på fastighet">
            <option value="all">Alla fastigheter</option>
            {activeProperties.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </label>
        {tab === 'register' && (
          <>
            <label className="flex flex-col gap-0.5 text-xs min-w-0">
              <span className="font-semibold">Typ</span>
              <select className="ds-input max-w-32 w-full text-sm" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)} aria-label="Filtrera på typ">
                <option value="all">Alla typer</option>
                {COMPONENT_KINDS.map((k) => (
                  <option key={k} value={k}>{k}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-0.5 text-xs min-w-0">
              <span className="font-semibold">Status</span>
              <select className="ds-input max-w-32 w-full text-sm" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as StatusFilter)} aria-label="Filtrera på status">
                <option value="all">Alla</option>
                <option value="overdue">Förfallna</option>
                <option value="due-soon">Åtgärd inom 2 år</option>
                <option value="ok">Senare</option>
              </select>
            </label>
            <label className="flex flex-col gap-0.5 text-xs min-w-0">
              <span className="font-semibold">Sortera</span>
              <select className="ds-input max-w-36 w-full text-sm" value={sortKey} onChange={(e) => setSortKey(e.target.value as SortKey)} aria-label="Sortera komponenter">
                <option value="dueYear">Åtgärdsår</option>
                <option value="name">Namn</option>
                <option value="cost">Schablonkostnad</option>
                <option value="condition">Skick (sämst först)</option>
                <option value="installationYear">Installationsår</option>
              </select>
            </label>
          </>
        )}
        {canEdit && (
          <IconActionButton action="add" type="button" onClick={openCreate} aria-label="Ny komponent"
            className="ds-btn-primary px-3 py-2 text-sm inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap ml-auto">
            <Plus className="h-4 w-4" /> Ny komponent
          </IconActionButton>
        )}
      </div>

      {loading ? (
        <TableRowsSkeleton rows={6} label="Hämtar komponentregistret…" />
      ) : tab === 'plan' ? (
        <section className="ds-card p-4" aria-label="Underhållsplan">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-bold">
              Prognos {forecast.fromYear}–{forecast.fromYear + forecast.years - 1}
              {propertyFilter !== 'all' ? ` · ${propertyName(propertyFilter)}` : ' · hela beståndet'}
            </h3>
            <p className="text-sm">
              Totalt inkl. förfallet: <strong>{formatSEK(forecast.totalCostSek)}</strong>
              {' '}(i perioden {formatSEK(forecast.windowCostSek)})
            </p>
          </div>
          {forecast.overdue.items.length > 0 &&
            forecastRow('Förfallet (åtgärdsår passerat)', forecast.overdue.items, forecast.overdue.costSek, 'danger')}
          {forecast.byYear.map((y) => forecastRow(String(y.year), y.items, y.costSek, 'normal'))}
          {forecast.later.items.length > 0 && (
            <p className="pt-2 text-sm" style={{ color: 'var(--ds-muted)' }}>
              Efter {forecast.fromYear + forecast.years - 1}: {forecast.later.items.length} komponenter
              för {formatSEK(forecast.later.costSek)} (ingår inte i totalen ovan).
            </p>
          )}
          {components.length === 0 && (
            <p className="pt-2 text-sm" style={{ color: 'var(--ds-muted)' }}>
              Inga komponenter registrerade ännu. Lägg till tak, fasad, hiss, ventilation med mera
              så byggs planen automatiskt.
            </p>
          )}
        </section>
      ) : filtered.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--ds-muted)' }}>
          {components.length === 0
            ? 'Inga komponenter registrerade ännu.'
            : 'Inga komponenter matchar sökningen/filtren.'}
        </p>
      ) : (
        <div className="ds-card overflow-x-auto">
          <table className="component-register w-full text-sm">
            <thead>
              <tr className="text-left" style={{ color: 'var(--ds-muted)', borderBottom: '1px solid var(--ds-border-soft)' }}>
                <th className="p-3">Komponent</th>
                <th className="p-3">Fastighet</th>
                <th className="p-3">Installerad</th>
                <th className="p-3">Livslängd</th>
                <th className="p-3">Skick</th>
                <th className="p-3 text-right">Schablonkostnad</th>
                <th className="p-3">Åtgärd</th>
                <th className="p-3"><span className="sr-only">Åtgärder</span></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id} className="cursor-pointer hover:bg-[var(--ds-surface-2)]" style={{ borderBottom: '1px solid var(--ds-border-soft)' }}
                  onClick={(e) => { if (!(e.target as HTMLElement).closest('button,details,a,input,select')) openEdit(c); }}>
                  <td className="p-3">
                    <button type="button" className="font-semibold text-left cursor-pointer hover:underline"
                      aria-label={`Öppna ${c.name}`} onClick={() => openEdit(c)}>{c.name}</button>
                    <div style={{ color: 'var(--ds-muted)' }}>
                      {c.kind}{c.location ? ` · ${c.location}` : ''}
                    </div>
                    {c.notes && <div style={{ color: 'var(--ds-muted)' }}>{c.notes}</div>}
                    {(c.history?.length ?? 0) > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer inline-flex items-center gap-1" style={{ color: 'var(--ds-muted)' }}>
                          <History className="h-3.5 w-3.5" /> Historik ({c.history!.length})
                        </summary>
                        <ul className="mt-1 space-y-0.5" style={{ color: 'var(--ds-muted)' }}>
                          {[...c.history!].reverse().map((h, i) => (
                            <li key={i}>{h.date}: {h.text}{h.by ? ` (${h.by})` : ''}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </td>
                  <td className="p-3"><span className="lg:hidden font-medium" style={{ color: 'var(--ds-muted)' }}>Fastighet</span>{propertyName(c.propertyId)}</td>
                  <td className="p-3"><span className="lg:hidden font-medium" style={{ color: 'var(--ds-muted)' }}>Installerad</span>{c.installationYear}</td>
                  <td className="p-3"><span className="lg:hidden font-medium" style={{ color: 'var(--ds-muted)' }}>Livslängd</span>{c.lifespanYears} år</td>
                  <td className="p-3"><span className="lg:hidden font-medium" style={{ color: 'var(--ds-muted)' }}>Skick</span>{CONDITION_LABELS[c.condition]}</td>
                  <td className="p-3 text-right"><span className="lg:hidden font-medium" style={{ color: 'var(--ds-muted)' }}>Schablonkostnad</span>{formatSEK(c.replacementCostSek)}</td>
                  <td className="p-3"><span className="lg:hidden font-medium" style={{ color: 'var(--ds-muted)' }}>Åtgärd</span>{statusBadge(componentDueStatus(c, currentYear), componentDueYear(c))}</td>
                  <td className="p-3">
                    <div className="flex justify-end gap-1">
                      {canCreateWorkOrder && onCreateWorkOrder && (
                        <IconActionButton action="add" type="button" className="ds-icon-btn ds-btn-secondary" title="Skapa ärende (planerat underhåll)"
                          aria-label={`Skapa ärende för ${c.name}`} onClick={() => void createWorkOrderFromComponent(c)}>
                          <Wrench className="h-4 w-4" />
                        </IconActionButton>
                      )}
                      {canEdit && (
                        <>
                          <IconActionButton action="refresh" type="button" className="ds-icon-btn ds-btn-secondary" title="Markera utbytt/renoverad"
                            aria-label={`Markera ${c.name} som utbytt eller renoverad`} onClick={() => openReplace(c)}>
                            <RefreshCw className="h-4 w-4" />
                          </IconActionButton>
                          <IconActionButton action="edit" type="button" className="ds-icon-btn ds-btn-secondary" title="Redigera"
                            aria-label={`Redigera ${c.name}`} onClick={() => openEdit(c)}>
                            <Pencil className="h-4 w-4" />
                          </IconActionButton>
                          <PurgeOnly><IconActionButton action="delete" type="button" className="ds-icon-btn ds-btn-secondary" title="Ta bort"
                            aria-label={`Ta bort ${c.name}`} onClick={() => void deleteComponent(c)}>
                            <Trash2 className="h-4 w-4" />
                          </IconActionButton></PurgeOnly>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {form && (
        <div className="ds-modal-backdrop max-w-[100vw] h-[100dvh]" role="dialog" aria-modal="true" aria-labelledby="component-form-title"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setForm(null); }}>
          <DetailDialogPanel reserveHelpSpace helpTitle="Komponent" helpText="Detaljer och redigering för komponenten. Åtgärdsår räknas fram: installationsår + livslängd.">
            <form className="contents" onSubmit={saveForm}>
              <div className="ds-detail-dialog-header p-4 flex items-start justify-between gap-3">
                <h3 id="component-form-title" className="font-bold min-w-0 [overflow-wrap:anywhere]">
                  {form.id ? form.name || 'Komponent' : 'Ny komponent'}
                </h3>
                <IconActionButton action="close" type="button" className="ds-icon-btn ds-btn-secondary shrink-0" aria-label="Stäng" onClick={() => setForm(null)}>
                  <X className="h-4 w-4" />
                </IconActionButton>
              </div>
              <div className="ds-detail-dialog-body p-4 space-y-3">
                {formErrors.length > 0 && (
                  <div role="alert" className="text-sm" style={{ color: 'var(--ds-danger)' }}>
                    {formErrors.map((msg) => <p key={msg}>{msg}</p>)}
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                    <span className="font-semibold">Namn *</span>
                    <input className="ds-input" required value={form.name} maxLength={200}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      placeholder="T.ex. Takbeläggning, huvudbyggnad" />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Typ *</span>
                    <select className="ds-input" value={form.kind}
                      onChange={(e) => {
                        const kind = e.target.value as PropertyComponentKind;
                        setForm({
                          ...form,
                          kind,
                          lifespanYears: form.id ? form.lifespanYears : String(COMPONENT_DEFAULT_LIFESPAN[kind]),
                        });
                      }}>
                      {COMPONENT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
                    </select>
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Fastighet *</span>
                    <select className="ds-input" required value={form.propertyId}
                      onChange={(e) => setForm({ ...form, propertyId: e.target.value, occupancyId: '' })}>
                      <option value="">Välj fastighet…</option>
                      {activeProperties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </label>
                  {formOccupancies.length > 0 && (
                    <label className="flex flex-col gap-0.5 text-xs min-w-0">
                      <span className="font-semibold">Verksamhet/lokaldel</span>
                      <select className="ds-input" value={form.occupancyId}
                        onChange={(e) => setForm({ ...form, occupancyId: e.target.value })}>
                        <option value="">Hela fastigheten</option>
                        {formOccupancies.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                      </select>
                    </label>
                  )}
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Placering</span>
                    <input className="ds-input" value={form.location} maxLength={300}
                      onChange={(e) => setForm({ ...form, location: e.target.value })}
                      placeholder="T.ex. Hus A, trapphus 2" />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Installationsår *</span>
                    <input className="ds-input" required inputMode="numeric" value={form.installationYear}
                      onChange={(e) => setForm({ ...form, installationYear: e.target.value })} />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Förväntad livslängd (år) *</span>
                    <input className="ds-input" required inputMode="numeric" value={form.lifespanYears}
                      onChange={(e) => setForm({ ...form, lifespanYears: e.target.value })} />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Schablonkostnad utbyte (kr) *</span>
                    <input className="ds-input" required inputMode="numeric" value={form.replacementCostSek}
                      onChange={(e) => setForm({ ...form, replacementCostSek: e.target.value })}
                      placeholder="T.ex. 850000" />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Skick *</span>
                    <select className="ds-input" value={form.condition}
                      onChange={(e) => setForm({ ...form, condition: Number(e.target.value) as ComponentCondition })}>
                      {([1, 2, 3, 4, 5] as ComponentCondition[]).map((n) => (
                        <option key={n} value={n}>{CONDITION_LABELS[n]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-sm sm:col-span-2">
                    <span className="font-semibold">Anteckningar</span>
                    <textarea className="ds-input" rows={3} maxLength={5000} value={form.notes}
                      onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                  </label>
                </div>
                {Number(form.installationYear) > 0 && Number(form.lifespanYears) > 0 && (
                  <p className="text-sm" style={{ color: 'var(--ds-muted)' }}>
                    Beräknat åtgärdsår: {Number(form.installationYear) + Number(form.lifespanYears)}
                  </p>
                )}
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button type="button" className="ds-btn-secondary px-3 py-2 text-sm" onClick={() => setForm(null)}>Avbryt</button>
                  <button type="submit" className="ds-btn-primary px-3 py-2 text-sm" disabled={saving}>
                    {saving ? 'Sparar…' : 'Spara komponent'}
                  </button>
                </div>
              </div>
            </form>
          </DetailDialogPanel>
        </div>
      )}

      {replaceTarget && (
        <div className="ds-modal-backdrop max-w-[100vw] h-[100dvh]" role="dialog" aria-modal="true" aria-labelledby="component-replace-title"
          onMouseDown={(e) => { if (e.target === e.currentTarget) setReplaceTarget(null); }}>
          <DetailDialogPanel>
            <form className="contents" onSubmit={saveReplace}>
              <div className="ds-detail-dialog-header p-4 flex items-start justify-between gap-3">
                <h3 id="component-replace-title" className="font-bold min-w-0 [overflow-wrap:anywhere]">
                  Utbytt/renoverad: {replaceTarget.name}
                </h3>
                <IconActionButton action="close" type="button" className="ds-icon-btn ds-btn-secondary shrink-0" aria-label="Stäng" onClick={() => setReplaceTarget(null)}>
                  <X className="h-4 w-4" />
                </IconActionButton>
              </div>
              <div className="ds-detail-dialog-body p-4 space-y-3">
                {formErrors.length > 0 && (
                  <div role="alert" className="text-sm" style={{ color: 'var(--ds-danger)' }}>
                    {formErrors.map((msg) => <p key={msg}>{msg}</p>)}
                  </div>
                )}
                <p className="text-sm" style={{ color: 'var(--ds-muted)' }}>
                  Installationsåret uppdateras, åtgärden sparas i komponentens historik och
                  underhållsplanen räknas om. Skicket sätts till 5 (mycket gott).
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">År för utbyte/renovering *</span>
                    <input className="ds-input" required inputMode="numeric" value={replaceYear}
                      onChange={(e) => setReplaceYear(e.target.value)} />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Ny schablonkostnad (kr)</span>
                    <input className="ds-input" inputMode="numeric" value={replaceCost}
                      onChange={(e) => setReplaceCost(e.target.value)} />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Ny livslängd (år)</span>
                    <input className="ds-input" inputMode="numeric" value={replaceLifespan}
                      onChange={(e) => setReplaceLifespan(e.target.value)} />
                  </label>
                  <label className="flex flex-col gap-0.5 text-xs min-w-0">
                    <span className="font-semibold">Anteckning</span>
                    <input className="ds-input" value={replaceNote} maxLength={500}
                      onChange={(e) => setReplaceNote(e.target.value)}
                      placeholder="T.ex. Omlagt av entreprenör" />
                  </label>
                </div>
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button type="button" className="ds-btn-secondary px-3 py-2 text-sm" onClick={() => setReplaceTarget(null)}>Avbryt</button>
                  <button type="submit" className="ds-btn-primary px-3 py-2 text-sm" disabled={saving}>
                    {saving ? 'Sparar…' : 'Markera utbytt/renoverad'}
                  </button>
                </div>
              </div>
            </form>
          </DetailDialogPanel>
        </div>
      )}
    </div>
  );
};
