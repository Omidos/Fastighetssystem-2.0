import { IconActionButton } from './IconActionButton';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BoundaryParty,
  BoundaryRule,
  Property,
  PropertyDoc,
} from '../types/index.ts';
import { RESP_AREAS, RESP_PARTIES } from '../utils/fastighetDomain.ts';
import {
  ResetColumnOrderButton,
  SortableHeaderContent,
  TableColumnDef,
  useTablePrefs,
} from '../utils/tablePrefs.tsx';
import {
  ExternalLink,
  FileText,
  Pencil,
  Plus,
  Scale,
  Search,
  X,
} from 'lucide-react';

interface BoundariesViewProps {
  boundaries: BoundaryRule[];
  properties: Property[];
  propDocs: PropertyDoc[];
  /** Om satt visas vyn i lokalkortsläge för just denna fastighet. */
  property?: Property | null;
  canEdit?: boolean;
  onSaveBoundary: (data: {
    propertyId: string;
    area: string;
    responsible: BoundaryParty;
    note?: string;
  }) => Promise<void>;
  onOpenProperty?: (propertyId: string) => void;
  onOpenParser?: () => void;
  onImportSefReference?: (file: File) => Promise<{count: number; alreadyImported: boolean}>;
  focusRule?: { id: string; area: string } | null;
}

const SEF_PDF_URL = '/local-docs/gransdragning/Ansvarsf%C3%B6rdelning%20SEF%20Beslutad%20251006.pdf';

function isInternalStadsfastigheter(p: Property): boolean {
  const landlord = (p.landlord || '').toLowerCase();
  return (
    p.landlordType === 'Intern' ||
    landlord.includes('stadsfastighet')
  );
}

function partyBadgeStyle(party: BoundaryParty): React.CSSProperties {
  switch (party) {
    case 'Fastighetsägaren':
      return {
        backgroundColor: 'color-mix(in srgb, var(--ds-accent) 13%, transparent)',
        borderColor: 'color-mix(in srgb, var(--ds-accent) 32%, transparent)',
        color: 'var(--ds-accent)',
      };
    case 'Verksamheten':
    case 'Hyresgästen':
      return {
        backgroundColor: 'color-mix(in srgb, var(--ds-ok) 13%, transparent)',
        borderColor: 'color-mix(in srgb, var(--ds-ok) 32%, transparent)',
        color: 'var(--ds-ok)',
      };
    case 'Gemensamt':
    case 'KT sköter':
      return {
        backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, transparent)',
        borderColor: 'color-mix(in srgb, var(--ds-warn) 35%, transparent)',
        color: 'var(--ds-warn)',
      };
    default:
      return {
        backgroundColor: 'color-mix(in srgb, var(--ds-muted) 12%, transparent)',
        borderColor: 'var(--ds-border)',
        color: 'var(--ds-muted)',
      };
  }
}

export const BoundariesView: React.FC<BoundariesViewProps> = ({
  boundaries,
  properties,
  propDocs,
  property = null,
  canEdit = false,
  onSaveBoundary,
  onOpenProperty,
  onOpenParser,
  onImportSefReference,
  focusRule,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>('all');
  const [partyFilter, setPartyFilter] = useState<string>('all');
  const [importing, setImporting] = useState(false);
  const [importStatus, setImportStatus] = useState('');
  useEffect(() => {
    if (!property && focusRule) {
      setScopeFilter('sef');
      setPartyFilter('all');
      setSearchQuery(focusRule.area);
    }
  }, [property, focusRule]);

  const doImport = async (file: File) => {
    if (!onImportSefReference || importing) return;
    setImporting(true);
    setImportStatus('');
    try {
      const result = await onImportSefReference(file);
      setScopeFilter('sef');
      setPartyFilter('all');
      setSearchQuery('');
      setImportStatus(result.alreadyImported ? 'SEF-underlaget är redan importerat.' : `${result.count} SEF-regler importerades och är nu sökbara.`);
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : 'SEF-underlaget kunde inte importeras.');
    } finally { setImporting(false); }
  };

  // Edit / Create modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [formPropertyId, setFormPropertyId] = useState('');
  const [formArea, setFormArea] = useState<string>(RESP_AREAS[0]);
  const [formResponsible, setFormResponsible] = useState<BoundaryParty>('Fastighetsägaren');
  const [formNote, setFormNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen]);

  const propById = useMemo(
    () => new Map(properties.map((p) => [p.id, p])),
    [properties]
  );

  // Map propertyId -> original Gränsdragningslista PDF doc(s)
  const boundaryDocsByProp = useMemo(() => {
    const map = new Map<string, PropertyDoc[]>();
    for (const d of propDocs) {
      if (d.archived || d.kind !== 'Gränsdragningslista') continue;
      const list = map.get(d.propertyId) || [];
      list.push(d);
      map.set(d.propertyId, list);
    }
    return map;
  }, [propDocs]);

  const globalSefRules = useMemo(
    () => boundaries.filter((b) => b.propertyId === 'global-sef'),
    [boundaries]
  );

  const propertySpecificRules = useMemo(
    () =>
      property
        ? boundaries.filter((b) => b.propertyId === property.id)
        : boundaries.filter((b) => b.propertyId !== 'global-sef'),
    [boundaries, property]
  );

  const isPropertyInternal = property ? isInternalStadsfastigheter(property) : false;
  const usesSefFallback = Boolean(
    property && propertySpecificRules.length === 0 && isPropertyInternal && globalSefRules.length
  );
  const hasImportedSource = globalSefRules.some(r => r.sourceDocumentId === 'sef-reference-pdf');

  const propertyDocsForCurrent = useMemo(
    () => (property ? boundaryDocsByProp.get(property.id) || [] : []),
    [property, boundaryDocsByProp]
  );

  // Properties that have specific boundary rules (for dropdown filter in overview mode)
  const propertiesWithRules = useMemo(() => {
    const ids = new Set(
      boundaries.filter((b) => b.propertyId !== 'global-sef').map((b) => b.propertyId)
    );
    return properties
      .filter((p) => ids.has(p.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  }, [boundaries, properties]);

  const activeRows = useMemo(() => {
    let base: BoundaryRule[];
    if (property) {
      base = usesSefFallback ? globalSefRules : propertySpecificRules;
    } else if (scopeFilter === 'sef') {
      base = globalSefRules;
    } else if (scopeFilter === 'specific') {
      base = propertySpecificRules;
    } else if (scopeFilter !== 'all') {
      base = boundaries.filter((b) => b.propertyId === scopeFilter);
    } else {
      base = boundaries;
    }

    const q = searchQuery.trim().toLowerCase();
    return base.filter((r) => {
      if (partyFilter !== 'all' && r.responsible !== partyFilter) return false;
      if (!q) return true;
      const prop = propById.get(r.propertyId);
      const hay = [
        r.area,
        r.responsible,
        r.section || '',
        r.note || '',
        r.takeoverSchedule || '',
        r.propertyId === 'global-sef' ? 'sef stadsfastigheter intern standard' : '',
        prop?.name || '',
        prop?.address || '',
        prop?.objectNo || '',
        prop?.landlord || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [
    property,
    usesSefFallback,
    globalSefRules,
    propertySpecificRules,
    boundaries,
    scopeFilter,
    partyFilter,
    searchQuery,
    propById,
  ]);

  const openModal = (existing?: BoundaryRule) => {
    setFormError('');
    if (existing) {
      setFormPropertyId(existing.propertyId === 'global-sef' && property ? property.id : existing.propertyId);
      setFormArea(existing.area);
      setFormResponsible(existing.responsible);
      setFormNote(existing.note || '');
    } else {
      setFormPropertyId(property?.id || propertiesWithRules[0]?.id || properties[0]?.id || '');
      setFormArea(RESP_AREAS[0]);
      setFormResponsible('Fastighetsägaren');
      setFormNote('');
    }
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formPropertyId || !formArea.trim() || saving) return;
    setSaving(true);
    setFormError('');
    try {
      await onSaveBoundary({
        propertyId: formPropertyId,
        area: formArea.trim(),
        responsible: formResponsible,
        note: formNote.trim() || undefined,
      });
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Kunde inte spara gränsdragningsregeln.');
    } finally {
      setSaving(false);
    }
  };

  const columns = useMemo<TableColumnDef<BoundaryRule>[]>(() => {
    const cols: TableColumnDef<BoundaryRule>[] = [];

    if (!property) {
      cols.push({
        key: 'property',
        label: 'Fastighet / Standard',
        fixedFirst: true,
        sortValue: (r) =>
          r.propertyId === 'global-sef'
            ? '00 SEF-standard (Stadsfastigheter)'
            : propById.get(r.propertyId)?.name || r.propertyId,
        tdClassName: 'py-2 px-2.5 sm:py-2.5 sm:px-4',
        render: (r) => {
          if (r.propertyId === 'global-sef') {
            return (
              <div className="min-w-0">
                <span className="font-semibold text-xs" style={{ color: 'var(--ds-ink-strong)' }}>
                  SEF-standard (Interna)
                </span>
                <p className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                  Gemensam referens för Exempelkommunens internhyra
                </p>
              </div>
            );
          }
          const prop = propById.get(r.propertyId);
          return (
            <div className="min-w-0">
              {prop && onOpenProperty ? (
                <button
                  type="button"
                  onClick={() => onOpenProperty(prop.id)}
                  className="text-left font-semibold text-xs hover:underline cursor-pointer"
                  style={{ color: 'var(--ds-accent)' }}
                >
                  {prop.name}
                </button>
              ) : (
                <span className="font-semibold text-xs" style={{ color: 'var(--ds-ink-strong)' }}>
                  {prop?.name || r.propertyId}
                </span>
              )}
              {prop && (
                <p className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                  <span className="font-mono tabular-nums">{prop.objectNo || '–'}</span>
                  {prop.address ? ` · ${prop.address}` : ''}
                </p>
              )}
            </div>
          );
        },
      });
    }

    cols.push(
      {
        key: 'area',
        label: 'Område',
        fixedFirst: Boolean(property),
        sortValue: (r) => r.area,
        tdClassName: 'py-2 px-2.5 sm:py-2.5 sm:px-4',
        render: (r) => (
          <div className="min-w-0">
            <span className="font-semibold text-xs" style={{ color: 'var(--ds-ink-strong)' }}>
              {r.area}
            </span>
            {r.section && (
              <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                {r.section}
              </p>
            )}
          </div>
        ),
      },
      {
        key: 'responsible',
        label: 'Ansvarig',
        sortValue: (r) => r.responsible,
        tdClassName: 'py-2 px-2.5 sm:py-2.5 sm:px-4 whitespace-nowrap',
        render: (r) => (
          <span
            className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold border"
            style={partyBadgeStyle(r.responsible)}
          >
            {r.responsible}
          </span>
        ),
      },
      {
        key: 'note',
        label: 'Fördelning & anmärkning',
        sortValue: (r) => r.note || '',
        tdClassName: 'py-2 px-2.5 sm:py-2.5 sm:px-4 max-w-md',
        render: (r) => (
          <span className="text-xs leading-snug" style={{ color: 'var(--ds-ink)' }}>
            {[r.takeoverSchedule, r.note].filter(Boolean).join(' · ') || '–'}
          </span>
        ),
      }
    );

    if (!property || usesSefFallback) {
      cols.push({
        key: 'doc',
        label: 'Original',
        sortable: false,
        tdClassName: 'py-2 px-2.5 sm:py-2.5 sm:px-4 whitespace-nowrap',
        render: (r) => {
          if (r.propertyId === 'global-sef') {
            return (
              <a
                href={r.sourceDocumentId === 'sef-reference-pdf'
                  ? `/api/boundaries/sef-reference/pdf#page=${r.sourcePage || 1}`
                  : SEF_PDF_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-medium hover:underline cursor-pointer"
                style={{ color: 'var(--ds-accent)' }}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>{r.sourcePage ? `PDF · s. ${r.sourcePage}` : 'SEF-PDF'}</span>
              </a>
            );
          }
          const docs = boundaryDocsByProp.get(r.propertyId) || [];
          const first = docs.find((d) => d.link);
          if (!first?.link) {
            return (
              <span className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                –
              </span>
            );
          }
          return (
            <a
              href={first.link}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium hover:underline cursor-pointer"
              style={{ color: 'var(--ds-accent)' }}
              title={first.title}
            >
              <FileText className="w-3.5 h-3.5" />
              <span>{docs.length > 1 ? `PDF (${docs.length})` : 'Original-PDF'}</span>
            </a>
          );
        },
      });
    }

    if (canEdit) {
      cols.push({
        key: 'actions',
        label: '',
        sortable: false,
        align: 'right',
        tdClassName: 'py-2 px-2.5 sm:py-2.5 sm:px-4 text-right whitespace-nowrap',
        render: (r) => r.propertyId === 'global-sef' ? null : (
          <IconActionButton action="edit"
            type="button"
            onClick={() => openModal(r)}
            aria-label={`Redigera gränsdragning för ${r.area}`}
            data-tooltip="Redigera regel"
            data-tooltip-align="right"
            className="ds-icon-btn ds-btn-secondary cursor-pointer"
          >
            <Pencil className="w-3.5 h-3.5" />
          </IconActionButton>
        ),
      });
    }

    return cols;
  }, [property, propById, boundaryDocsByProp, canEdit, onOpenProperty, usesSefFallback]);

  const tablePrefs = useTablePrefs(
    property ? 'prop-boundaries' : 'all-boundaries',
    columns,
    activeRows,
    { key: property ? 'area' : 'property', dir: 1 }
  );

  return (
    <div className="space-y-3">
      {/* Kontextbanner på lokalkortet */}
      {property && (
        <div className="ds-card p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <Scale className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} />
              <h3 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                {propertySpecificRules.length > 0
                  ? `Lokalspecifik gränsdragningslista (${propertySpecificRules.length} områden)`
                  : usesSefFallback
                  ? 'Exempelkommunens SEF-standard som referens'
                  : 'Ingen lokalspecifik gränsdragningslista registrerad ännu'}
              </h3>
            </div>
            <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
              {propertySpecificRules.length > 0
                ? 'Tolkade ansvarsregler används automatiskt i felanmälan.'
                : usesSefFallback
                ? `${globalSefRules.length} referensregler. Kontrollera avtal och övertagande för fastigheten.`
                : 'Lägg till regler manuellt eller tolka en avtalsbilaga.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {propertyDocsForCurrent.map((doc) =>
              doc.link ? (
                <a
                  key={doc.id}
                  href={doc.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>{propertyDocsForCurrent.length > 1 ? doc.title : 'Öppna original-PDF'}</span>
                  <ExternalLink className="w-3 h-3 opacity-70" />
                </a>
              ) : null
            )}
            {usesSefFallback && (
              <a
                href={hasImportedSource ? '/api/boundaries/sef-reference/pdf' : SEF_PDF_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Öppna SEF-PDF</span>
                <ExternalLink className="w-3 h-3 opacity-70" />
              </a>
            )}
            {canEdit && onOpenParser && (
              <button
                type="button"
                onClick={onOpenParser}
                className="ds-btn-secondary text-xs cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Tolka PDF</span>
              </button>
            )}
            {canEdit && (
              <IconActionButton action="add"
                type="button"
                onClick={() => openModal()}
                aria-label="Lägg till regel"
                title="Lägg till regel"
                className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </IconActionButton>
            )}
          </div>
        </div>
      )}

      {/* Kompakt verktygsrad */}
      <div className="ds-card p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-52 max-w-sm">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--ds-muted)' }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                property
                  ? 'Sök område eller anmärkning (t.ex. vitvaror, lås)...'
                  : 'Sök fastighet, område, t.ex. vitvaror, kortläsare...'
              }
              className="ds-input w-full pl-9"
            />
          </div>

          {!property && (
            <select
              value={scopeFilter}
              onChange={(e) => setScopeFilter(e.target.value)}
              aria-label="Filtrera fastighet eller standard"
              className="ds-input cursor-pointer max-w-64"
            >
              <option value="all">Alla ({boundaries.length} regler)</option>
              <option value="specific">
                Externa DoU-listor ({propertiesWithRules.length} fastigheter · {propertySpecificRules.length})
              </option>
              <option value="sef">SEF-standard Interna ({globalSefRules.length})</option>
              {propertiesWithRules.length > 0 && (
                <optgroup label="Per fastighet">
                  {propertiesWithRules.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.objectNo ? `${p.objectNo} · ` : ''}
                      {p.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          )}

          <select
            value={partyFilter}
            onChange={(e) => setPartyFilter(e.target.value)}
            aria-label="Filtrera ansvarig part"
            className="ds-input cursor-pointer"
          >
            <option value="all">Alla ansvariga</option>
            {RESP_PARTIES.map((party) => (
              <option key={party} value={party}>
                {party}
              </option>
            ))}
            <option value="Fastighetssystem">Fastighetssystem</option>
          </select>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            {activeRows.length} regler
          </span>
          <ResetColumnOrderButton
            visible={tablePrefs.isReordered}
            onReset={tablePrefs.resetColOrder}
          />
          {!property && onImportSefReference && !hasImportedSource && (
            <label className="ds-btn-secondary text-xs cursor-pointer focus-within:ring-2">
              {importing ? 'Importerar…' : 'Importera SEF-underlag'}
              <input type="file" className="sr-only" aria-label="Importera SEF-underlag" accept=".json,application/json" disabled={importing}
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) void doImport(file);
                }} />
            </label>
          )}
          {!property && canEdit && (
            <IconActionButton action="add"
              type="button"
              onClick={() => openModal()}
              aria-label="Ny regel"
              title="Ny regel"
              className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </IconActionButton>
          )}
        </div>
      </div>

      {importStatus && <p role="status" className="text-xs">{importStatus}</p>}

      {/* Tabell */}
      <div className="ds-card overflow-hidden">
        {tablePrefs.sortedRows.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
            Inga gränsdragningsregler matchade filtret.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b text-xs font-semibold"
                  style={{
                    borderColor: 'var(--ds-border)',
                    backgroundColor: 'var(--ds-surface-2)',
                    color: 'var(--ds-muted)',
                  }}
                >
                  {tablePrefs.orderedCols.map((col) => {
                    const hdr = tablePrefs.getHeaderProps(col);
                    return (
                      <th
                        key={col.key}
                        draggable={hdr.draggable}
                        onDragStart={hdr.onDragStart}
                        onDragOver={hdr.onDragOver}
                        onDrop={hdr.onDrop}
                        onDragEnd={hdr.onDragEnd}
                        onClick={hdr.onClick}
                        title={hdr.title}
                        className={`py-2 px-2.5 sm:px-4 whitespace-nowrap select-none cursor-pointer ${col.thClassName || ''} ${
                          col.align === 'right' ? 'text-right' : ''
                        }`}
                      >
                        <SortableHeaderContent
                          label={col.label}
                          isSorted={tablePrefs.sortKey === col.key}
                          sortDir={tablePrefs.sortDir}
                          canSort={col.sortable !== false}
                          canDrag={!col.fixedFirst}
                        />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y text-xs" style={{ borderColor: 'var(--ds-border-soft)' }}>
                {tablePrefs.sortedRows.map((row) => (
                  <tr
                    key={row.id}
                    className="transition-colors hover:bg-[var(--ds-accent-soft)]"
                  >
                    {tablePrefs.orderedCols.map((col) => (
                      <td key={col.key} className={col.tdClassName || 'py-2 px-2.5 sm:px-4'}>
                        {col.render(row)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal: Lägg till / redigera gränsdragningsregel */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          className="ds-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="boundary-modal-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <form
            onSubmit={handleSave}
            className="ds-modal-panel max-w-lg"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <div
              className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <h2 id="boundary-modal-title" className="text-base font-bold truncate">
                Gränsdragningsregel
              </h2>
              <IconActionButton action="close"
                type="button"
                onClick={() => setModalOpen(false)}
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
                aria-label="Stäng"
                data-tooltip="Stäng"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div className="p-5 space-y-3 overflow-y-auto flex-1">
              {formError && (
                <div
                  className="p-2.5 rounded-lg border text-xs"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-danger) 12%, transparent)',
                    borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                    color: 'var(--ds-danger)',
                  }}
                >
                  {formError}
                </div>
              )}

              {!property && (
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Fastighet *
                  </label>
                  <select
                    required
                    value={formPropertyId}
                    onChange={(e) => setFormPropertyId(e.target.value)}
                    className="ds-input w-full cursor-pointer"
                  >
                    <option value="">— Välj fastighet —</option>
                    {[...properties]
                      .sort((a, b) => a.name.localeCompare(b.name, 'sv'))
                      .map((p) => (
                        <option key={p.id} value={p.id}>
                          {[p.objectNo, p.name].filter(Boolean).join(' · ')}
                          {p.address ? ` (${p.address})` : ''}
                        </option>
                      ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Ansvarsområde *
                  </label>
                  <input
                    type="text"
                    required
                    list="fastighet-resp-areas-list"
                    value={formArea}
                    onChange={(e) => setFormArea(e.target.value)}
                    className="ds-input w-full"
                    placeholder="T.ex. Vitvaror, Lås och nycklar..."
                  />
                  <datalist id="fastighet-resp-areas-list">
                    {RESP_AREAS.map((a) => (
                      <option key={a} value={a} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Ansvarig part *
                  </label>
                  <select
                    value={formResponsible}
                    onChange={(e) => setFormResponsible(e.target.value as BoundaryParty)}
                    className="ds-input w-full cursor-pointer"
                  >
                    {RESP_PARTIES.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                    <option value="Fastighetssystem">Fastighetssystem</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                  Fördelning / anmärkning (t.ex. skillnad mellan drift, underhåll och utbyte)
                </label>
                <textarea
                  rows={3}
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  className="ds-input w-full py-2"
                  style={{ height: 'auto' }}
                  placeholder="T.ex. Tillsyn/underhåll: Fastighetssystem · Utbyte: Fastighetsägaren vid utsliten livslängd."
                />
              </div>
            </div>

            <div
              className="px-5 py-3 border-t flex items-center justify-end gap-2 shrink-0"
              style={{ borderColor: 'var(--ds-border-soft)' }}
            >
              <button
                type="submit"
                disabled={saving || !formPropertyId || !formArea.trim()}
                className="ds-btn-primary cursor-pointer"
              >
                {saving ? 'Sparar...' : 'Spara'}
              </button>
            </div>
          </form>
        </div>,
        document.body
      )}
    </div>
  );
};
