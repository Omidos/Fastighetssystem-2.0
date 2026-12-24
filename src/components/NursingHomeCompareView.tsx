import { IconActionButton } from './IconActionButton';
import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink, Plus, RotateCcw, Scale, Search, X } from 'lucide-react';
import type { Occupancy, Property } from '../types/index.ts';
import { occupancyCostCenters } from '../utils/lokalModel.ts';
import { StandardExportButton, type StandardExportSheet } from './StandardExportButton.tsx';

interface NursingHomeCompareViewProps {
  properties: Property[];
  occupancies: Occupancy[];
  initialSelectedIds?: string[];
  onSelectedIdsChange?: (ids: string[]) => void;
  onBack?: () => void;
  onOpenProperty?: (propertyId: string) => void;
}

const MAX_COMPARE = 4;

export const NursingHomeCompareView: React.FC<NursingHomeCompareViewProps> = ({
  properties,
  occupancies,
  initialSelectedIds,
  onSelectedIdsChange,
  onBack,
  onOpenProperty,
}) => {
  // Förladdas med eventuellt ikryssade lokaler från Lokaler-listan
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    (initialSelectedIds || []).slice(0, MAX_COMPARE)
  );
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('Alla');

  useEffect(() => {
    if (!initialSelectedIds) return;
    const next = initialSelectedIds.slice(0, MAX_COMPARE);
    setSelectedIds((prev) =>
      prev.length === next.length && prev.every((id, idx) => id === next[idx]) ? prev : next
    );
  }, [initialSelectedIds]);

  const updateSelectedIds = (updater: (prev: string[]) => string[]) => {
    const next = updater(selectedIds).slice(0, MAX_COMPARE);
    if (next.length === selectedIds.length && next.every((id, idx) => id === selectedIds[idx])) {
      return;
    }
    setSelectedIds(next);
    onSelectedIdsChange?.(next);
  };

  const occsByPropId = useMemo(() => {
    const map = new Map<string, Occupancy[]>();
    occupancies.forEach((o) => {
      const list = map.get(o.propertyId) || [];
      list.push(o);
      map.set(o.propertyId, list);
    });
    return map;
  }, [occupancies]);

  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    properties.forEach((p) => {
      if (p.facilityType) set.add(p.facilityType);
    });
    occupancies.forEach((o) => {
      const t = o.typeText || o.businessBranch || o.facilityType;
      if (t) set.add(t);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'sv'));
  }, [properties, occupancies]);

  const filteredCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...properties]
      .filter((p) => {
        const pOccs = occsByPropId.get(p.id) || [];
        if (typeFilter !== 'Alla') {
          const matchesProp = p.facilityType === typeFilter;
          const matchesOcc = pOccs.some(
            (o) =>
              o.typeText === typeFilter ||
              o.businessBranch === typeFilter ||
              o.facilityType === typeFilter
          );
          if (!matchesProp && !matchesOcc) return false;
        }
        if (!q) return true;
        const occText = pOccs
          .map((o) => `${o.name} ${occupancyCostCenters(o).map((c) => c.code).join(' ')}`)
          .join(' ');
        return `${p.name} ${p.objectNo || ''} ${p.address || ''} ${p.landlord || ''} ${occText}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  }, [properties, occsByPropId, search, typeFilter]);

  const selectedProperties = useMemo(
    () =>
      selectedIds
        .map((id) => properties.find((p) => p.id === id))
        .filter((p): p is Property => Boolean(p)),
    [selectedIds, properties]
  );

  const toggleSelect = (id: string) => {
    updateSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= MAX_COMPARE) return prev;
      return [...prev, id];
    });
  };

  const computeRowData = (p: Property) => {
    const pOccs = occsByPropId.get(p.id) || [];
    const uniqueKstl = Array.from(
      new Set(pOccs.flatMap((o) => occupancyCostCenters(o).map((c) => c.code)))
    );
    const occAptSum = pOccs.reduce((sum, o) => sum + (o.apartmentsCount || 0), 0);
    const apartments = p.apartmentsCount ?? (occAptSum > 0 ? occAptSum : null);
    const area = p.totalAreaM2 > 0 ? Math.round(p.totalAreaM2) : null;
    const areaPerApt = area && apartments && apartments > 0 ? Math.round((area / apartments) * 10) / 10 : null;
    const exempelLinks = pOccs
      .filter((o) => Boolean(o.websiteUrl))
      .map((o) => ({ name: o.name, url: o.websiteUrl! }));
    return { pOccs, uniqueKstl, apartments, area, areaPerApt, exempelLinks };
  };

  const buildExportSheets = (): StandardExportSheet[] => {
    const data = selectedProperties.map((p) => ({ p, ...computeRowData(p) }));
    return [
      {
        name: 'Jämförelse',
        headers: ['Nyckeltal', ...data.map((d) => d.p.name)],
        rows: [
          ['Objektnr', ...data.map((d) => d.p.objectNo || '–')],
          ['Adress', ...data.map((d) => d.p.address || '–')],
          ['Yta (m²)', ...data.map((d) => (d.area != null ? d.area : '–'))],
          ['Lägenheter', ...data.map((d) => (d.apartments != null ? d.apartments : '–'))],
          ['Yta per lägenhet (m²)', ...data.map((d) => (d.areaPerApt != null ? d.areaPerApt : '–'))],
          ['Kostnadsställen (KSTL)', ...data.map((d) => d.uniqueKstl.join(', ') || '–')],
          [
            'Verksamheter',
            ...data.map((d) => d.pOccs.map((o) => o.name).join(', ') || '–'),
          ],
          ['Fastighetsägare', ...data.map((d) => d.p.landlord || '–')],
        ],
      },
    ];
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Tillbaka till lokaler</span>
            </button>
          )}
          <h1 className="text-2xl font-bold tracking-tight">Jämför boenden</h1>
          <span className="text-xs tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {selectedProperties.length} av {MAX_COMPARE} valda
          </span>
        </div>

        <div className="flex items-center gap-2">
          {selectedProperties.length > 0 && (
            <IconActionButton action="clear"
              type="button"
              onClick={() => updateSelectedIds(() => [])}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Rensa val</span>
            </IconActionButton>
          )}
          <StandardExportButton
            label="Ladda ner"
            fileBaseName={`jamforelse-boenden-${new Date().toISOString().slice(0, 10)}`}
            getSheets={buildExportSheets}
            disabled={selectedProperties.length === 0}
          />
        </div>
      </div>

      {/* Kompakt enradig väljare (sök + typ + rullgardinsmeny för att lägga till boenden) */}
      <div className="ds-card p-3 space-y-2.5">
        <div className="flex flex-wrap lg:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search
              className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--ds-muted)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Sök boende, lokal, adress eller KSTL..."
              className="ds-input text-xs"
              style={{ paddingLeft: '2.1rem' }}
            />
          </div>
          <select
            aria-label="Typ"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="ds-input text-xs cursor-pointer shrink-0"
            style={{ width: 'auto', minWidth: '140px' }}
          >
            <option value="Alla">Alla typer</option>
            {availableTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            aria-label="Lägg till boende för jämförelse"
            value=""
            disabled={selectedIds.length >= MAX_COMPARE}
            onChange={(e) => {
              if (e.target.value) toggleSelect(e.target.value);
            }}
            className="ds-input text-xs cursor-pointer shrink-0"
            style={{ width: 'auto', minWidth: '220px', maxWidth: '300px' }}
          >
            <option value="">
              {selectedIds.length >= MAX_COMPARE
                ? `Max ${MAX_COMPARE} boenden valda`
                : `+ Välj boende att jämföra (${filteredCandidates.filter((p) => !selectedIds.includes(p.id)).length})...`}
            </option>
            {filteredCandidates
              .filter((p) => !selectedIds.includes(p.id))
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.objectNo ? ` (${p.objectNo})` : ''}
                </option>
              ))}
          </select>
        </div>

        {selectedProperties.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
            {selectedProperties.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => toggleSelect(p.id)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md border font-semibold whitespace-nowrap cursor-pointer"
                style={{
                  backgroundColor: 'var(--ds-accent)',
                  color: 'var(--ds-accent-ink)',
                  borderColor: 'var(--ds-accent)',
                }}
                title="Ta bort från jämförelse"
              >
                <span>{p.name}</span>
                {p.objectNo && <span className="opacity-75 font-mono">({p.objectNo})</span>}
                <X className="w-3 h-3" />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Comparison Matrix */}
      <div className="ds-card overflow-hidden">
        {selectedProperties.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Scale className="w-8 h-8 mx-auto opacity-40" />
            <p className="text-sm font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
              Välj 2–4 boenden eller lokaler ovan för att jämföra sida vid sida
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b"
                  style={{
                    borderColor: 'var(--ds-border)',
                    backgroundColor: 'var(--ds-surface-2)',
                  }}
                >
                  <th
                    className="py-3 px-4 text-xs font-semibold w-44"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Nyckeltal
                  </th>
                  {selectedProperties.map((p) => (
                    <th key={p.id} className="py-3 px-4 align-top min-w-52">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          {onOpenProperty ? (
                            <button
                              type="button"
                              onClick={() => onOpenProperty(p.id)}
                              className="text-sm font-bold hover:underline text-left cursor-pointer"
                              style={{ color: 'var(--ds-ink-strong)' }}
                            >
                              {p.name}
                            </button>
                          ) : (
                            <div
                              className="text-sm font-bold"
                              style={{ color: 'var(--ds-ink-strong)' }}
                            >
                              {p.name}
                            </div>
                          )}
                          <div
                            className="text-[11px] font-normal mt-0.5"
                            style={{ color: 'var(--ds-muted)' }}
                          >
                            {[p.objectNo ? `Obj ${p.objectNo}` : '', p.address]
                              .filter(Boolean)
                              .join(' · ') || '–'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleSelect(p.id)}
                          aria-label={`Ta bort ${p.name} ur jämförelsen`}
                          className="ds-icon-btn ds-btn-secondary w-6 h-6 shrink-0 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ds-border-soft)] text-xs">
                <tr>
                  <td className="py-3 px-4 font-medium" style={{ color: 'var(--ds-muted)' }}>
                    Yta (m²)
                  </td>
                  {selectedProperties.map((p) => {
                    const { area } = computeRowData(p);
                    return (
                      <td
                        key={p.id}
                        className="py-3 px-4 font-mono tabular-nums font-semibold"
                        style={{ color: 'var(--ds-ink-strong)' }}
                      >
                        {area != null ? `${area.toLocaleString('sv-SE')} m²` : '–'}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="py-3 px-4 font-medium" style={{ color: 'var(--ds-muted)' }}>
                    Lägenheter
                  </td>
                  {selectedProperties.map((p) => {
                    const { apartments } = computeRowData(p);
                    return (
                      <td
                        key={p.id}
                        className="py-3 px-4 font-mono tabular-nums font-semibold"
                        style={{ color: 'var(--ds-ink-strong)' }}
                      >
                        {apartments != null ? `${apartments} lgh` : '–'}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="py-3 px-4 font-medium" style={{ color: 'var(--ds-muted)' }}>
                    Yta per lägenhet
                  </td>
                  {selectedProperties.map((p) => {
                    const { areaPerApt } = computeRowData(p);
                    return (
                      <td
                        key={p.id}
                        className="py-3 px-4 font-mono tabular-nums"
                        style={{ color: 'var(--ds-ink)' }}
                      >
                        {areaPerApt != null ? `${areaPerApt.toLocaleString('sv-SE')} m²/lgh` : '–'}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td
                    className="py-3 px-4 font-medium align-top"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Kostnadsställen (KSTL)
                  </td>
                  {selectedProperties.map((p) => {
                    const { uniqueKstl } = computeRowData(p);
                    return (
                      <td
                        key={p.id}
                        className="py-3 px-4 font-mono align-top"
                        style={{ color: 'var(--ds-ink-strong)' }}
                      >
                        {uniqueKstl.length > 0 ? uniqueKstl.join(', ') : '–'}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td
                    className="py-3 px-4 font-medium align-top"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Verksamheter
                  </td>
                  {selectedProperties.map((p) => {
                    const { pOccs } = computeRowData(p);
                    return (
                      <td key={p.id} className="py-3 px-4 align-top">
                        {pOccs.length === 0 ? (
                          <span style={{ color: 'var(--ds-muted)' }}>–</span>
                        ) : (
                          <div className="space-y-1.5">
                            {pOccs.map((o) => {
                              const codes = occupancyCostCenters(o).map((c) => c.code);
                              return (
                                <div key={o.id} style={{ color: 'var(--ds-ink)' }}>
                                  <div className="font-semibold">{o.name}</div>
                                  <div
                                    className="text-[11px]"
                                    style={{ color: 'var(--ds-muted)' }}
                                  >
                                    {[
                                      o.typeText || o.businessBranch || o.facilityType,
                                      o.unit,
                                      codes.length > 0 ? `KSTL ${codes.join(', ')}` : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>

                <tr>
                  <td className="py-3 px-4 font-medium" style={{ color: 'var(--ds-muted)' }}>
                    Fastighetsägare
                  </td>
                  {selectedProperties.map((p) => (
                    <td key={p.id} className="py-3 px-4" style={{ color: 'var(--ds-ink)' }}>
                      {p.landlord || '–'}
                      {p.landlordType ? ` (${p.landlordType})` : ''}
                    </td>
                  ))}
                </tr>

                <tr>
                  <td
                    className="py-3 px-4 font-medium align-top"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Hemsida (exempel.se)
                  </td>
                  {selectedProperties.map((p) => {
                    const { exempelLinks } = computeRowData(p);
                    return (
                      <td key={p.id} className="py-3 px-4 align-top">
                        {exempelLinks.length === 0 ? (
                          <span style={{ color: 'var(--ds-muted)' }}>–</span>
                        ) : (
                          <div className="space-y-1">
                            {exempelLinks.map((lnk) => (
                              <a
                                key={`${lnk.name}-${lnk.url}`}
                                href={lnk.url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 hover:underline font-medium mr-3"
                                style={{ color: 'var(--ds-accent)' }}
                              >
                                <span>{lnk.name}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ))}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
