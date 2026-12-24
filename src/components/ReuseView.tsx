import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  Check,
  Image as ImageIcon,
  ImagePlus,
  Pencil,
  Plus,
  Recycle,
  RotateCcw,
  Search,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import type { Installation, Property } from '../types/index.ts';
import {
  deleteReuseItem,
  loadReuseItems,
  REUSE_CATEGORIES,
  REUSE_CONDITIONS,
  type ReuseCategory,
  type ReuseCondition,
  type ReuseItem,
  type ReuseStatus,
  saveReuseItem,
} from '../utils/reuseDb.ts';
import { CameraCaptureButton } from './CameraCaptureButton.tsx';
import { StandardExportButton, type StandardExportSheet } from './StandardExportButton.tsx';

declare const __FASTIGHET_DEMO_BUILD__: boolean;

/** Påhittade demo-artiklar med enkel illustration (bara demo-bygget). */
function demoReuseItems(properties: Property[]): ReuseItem[] {
  if (typeof __FASTIGHET_DEMO_BUILD__ === 'undefined' || !__FASTIGHET_DEMO_BUILD__ || !properties.length) return [];
  const img = (emoji: string, bg: string) =>
    'data:image/svg+xml;utf8,' + encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="180"><rect width="240" height="180" fill="${bg}"/><text x="120" y="115" font-size="84" text-anchor="middle">${emoji}</text></svg>`);
  const now = new Date().toISOString();
  const seed: Array<[string, ReuseCategory, ReuseCondition, number, string, string, string]> = [
    ['Dörrstängare (demo)', 'Övrigt', 'Bra skick', 4, '🚪', '#e9f1eb', 'Förråd plan 1'],
    ['Kontorsstol (demo)', 'Möbler', 'Bruksskick', 6, '🪑', '#e7eff7', 'Mötesrum B'],
    ['Hylla 180 cm (demo)', 'Möbler', 'Bra skick', 2, '🗄️', '#f3ead9', 'Arkiv'],
    ['Takarmatur LED (demo)', 'Belysning & Inredning', 'Nyskick', 8, '💡', '#fdf3d7', 'Teknikrum'],
    ['Skrivbord 160×80 (demo)', 'Möbler', 'Bra skick', 3, '🖥️', '#e9f1eb', 'Kontor plan 2'],
  ];
  return seed.map(([title, category, condition, quantity, emoji, bg, loc], i) => ({
    id: `demo-reuse-${i + 1}`, title, category, condition, quantity,
    status: 'Tillgänglig' as const,
    sourcePropertyId: properties[i % properties.length].id,
    sourceLocation: loc, photoDataUrl: img(emoji, bg),
    note: 'Påhittad demo-artikel.', createdBy: 'Demo', createdAt: now, updatedAt: now,
  }));
}

interface ReuseViewProps {
  properties: Property[];
  installations: Installation[];
  canEdit?: boolean;
  activeUserName?: string;
}

const STATUS_FILTERS: Array<'Alla' | ReuseStatus> = ['Alla', 'Tillgänglig', 'Reserverad', 'Flyttad'];

function mapInstallationKindToReuseCategory(kind: Installation['kind']): ReuseCategory {
  if (kind === 'Möbler & Inredning') return 'Möbler';
  if (kind === 'Vitvaror & Kök') return 'Vitvaror & Kök';
  if (kind === 'IT & Datorer' || kind === 'Nätverk & Fiber' || kind === 'AV & Telefoni') {
    return 'IT & Teknik';
  }
  return 'Övrigt';
}

export const ReuseView: React.FC<ReuseViewProps> = ({
  properties,
  installations,
  canEdit = true,
  activeUserName = 'Lokalsamordnare',
}) => {
  const [items, setItems] = useState<ReuseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Alla' | ReuseStatus>('Alla');
  const [categoryFilter, setCategoryFilter] = useState<'Alla' | ReuseCategory>('Alla');

  // Create / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ReuseItem | null>(null);
  const [form, setForm] = useState<{
    title: string;
    category: ReuseCategory | '';
    condition: ReuseCondition;
    quantity: string;
    sourcePropertyId: string;
    sourceLocation: string;
    sourceInstallationId: string;
    photoDataUrl: string;
    note: string;
  }>({
    title: '',
    category: '',
    condition: 'Bra skick',
    quantity: '1',
    sourcePropertyId: '',
    sourceLocation: '',
    sourceInstallationId: '',
    photoDataUrl: '',
    note: '',
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Reserve modal state
  const [reservingItem, setReservingItem] = useState<ReuseItem | null>(null);
  const [reserveTargetPropId, setReserveTargetPropId] = useState('');
  const [reserveBy, setReserveBy] = useState(activeUserName);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    loadReuseItems().then((loaded) => {
      if (active) {
        setItems(loaded.length ? loaded : demoReuseItems(properties));
        setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (reservingItem) setReservingItem(null);
      else if (modalOpen) {
        setModalOpen(false);
        setEditingItem(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, reservingItem]);

  const propById = useMemo(() => {
    const map = new Map<string, Property>();
    properties.forEach((p) => map.set(p.id, p));
    return map;
  }, [properties]);

  const sortedProperties = useMemo(
    () => [...properties].sort((a, b) => a.name.localeCompare(b.name, 'sv')),
    [properties]
  );

  // Avvecklade/utbytta inventarier som ännu inte lagts upp för återbruk
  const retiredCandidates = useMemo(() => {
    const listedInstIds = new Set(items.map((i) => i.sourceInstallationId).filter(Boolean));
    return installations.filter(
      (ins) =>
        (ins.status === 'Avvecklad' || ins.status === 'Utbytt') && !listedInstIds.has(ins.id)
    );
  }, [installations, items]);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'Alla' && item.status !== statusFilter) return false;
      if (categoryFilter !== 'Alla' && item.category !== categoryFilter) return false;
      if (!q) return true;
      const srcProp = propById.get(item.sourcePropertyId);
      const tgtProp = item.targetPropertyId ? propById.get(item.targetPropertyId) : undefined;
      return `${item.title} ${item.category} ${item.condition} ${item.sourceLocation || ''} ${
        item.note || ''
      } ${srcProp?.name || ''} ${srcProp?.objectNo || ''} ${tgtProp?.name || ''} ${
        item.reservedBy || ''
      }`
        .toLowerCase()
        .includes(q);
    });
  }, [items, search, statusFilter, categoryFilter, propById]);

  const counts = useMemo(
    () => ({
      total: items.length,
      available: items.filter((i) => i.status === 'Tillgänglig').length,
      reserved: items.filter((i) => i.status === 'Reserverad').length,
      moved: items.filter((i) => i.status === 'Flyttad').length,
    }),
    [items]
  );

  const [lightboxImage, setLightboxImage] = useState<{
    src: string;
    title: string;
    subtitle?: string;
  } | null>(null);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxImage]);

  const openCreateModal = (prefillInst?: Installation) => {
    setEditingItem(null);
    setFormError('');
    if (prefillInst) {
      setForm({
        title: prefillInst.system || prefillInst.model || '',
        category: mapInstallationKindToReuseCategory(prefillInst.kind),
        condition: 'Bruksskick',
        quantity: '1',
        sourcePropertyId: prefillInst.propertyId || '',
        sourceLocation: [prefillInst.floor, prefillInst.room, prefillInst.position]
          .filter(Boolean)
          .join(', '),
        sourceInstallationId: prefillInst.id,
        photoDataUrl: '',
        note: prefillInst.note || '',
      });
    } else {
      setForm({
        title: '',
        category: '',
        condition: 'Bra skick',
        quantity: '1',
        sourcePropertyId: '',
        sourceLocation: '',
        sourceInstallationId: '',
        photoDataUrl: '',
        note: '',
      });
    }
    setModalOpen(true);
  };

  const openEditModal = (item: ReuseItem) => {
    setEditingItem(item);
    setFormError('');
    setForm({
      title: item.title,
      category: item.category,
      condition: item.condition,
      quantity: String(item.quantity),
      sourcePropertyId: item.sourcePropertyId,
      sourceLocation: item.sourceLocation || '',
      sourceInstallationId: item.sourceInstallationId || '',
      photoDataUrl: item.photoDataUrl || '',
      note: item.note || '',
    });
    setModalOpen(true);
  };

  const handlePhotoFile = (file?: File) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, photoDataUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim()) {
      setFormError('Ange benämning.');
      return;
    }
    if (!form.category) {
      setFormError('Välj kategori.');
      return;
    }
    if (!form.sourcePropertyId) {
      setFormError('Välj nuvarande lokal.');
      return;
    }
    setSaving(true);
    setFormError('');
    try {
      const now = new Date().toISOString();
      const qty = Math.max(1, Number(form.quantity) || 1);
      const next: ReuseItem = editingItem
        ? {
            ...editingItem,
            title: form.title.trim(),
            category: form.category,
            condition: form.condition,
            quantity: qty,
            sourcePropertyId: form.sourcePropertyId,
            sourceLocation: form.sourceLocation.trim() || undefined,
            photoDataUrl: form.photoDataUrl || undefined,
            note: form.note.trim() || undefined,
            updatedAt: now,
          }
        : {
            id: `reuse-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: form.title.trim(),
            category: form.category,
            condition: form.condition,
            quantity: qty,
            status: 'Tillgänglig',
            sourcePropertyId: form.sourcePropertyId,
            sourceLocation: form.sourceLocation.trim() || undefined,
            sourceInstallationId: form.sourceInstallationId || undefined,
            photoDataUrl: form.photoDataUrl || undefined,
            note: form.note.trim() || undefined,
            createdBy: activeUserName,
            createdAt: now,
            updatedAt: now,
          };
      await saveReuseItem(next);
      setItems((prev) => {
        const exists = prev.some((i) => i.id === next.id);
        return exists ? prev.map((i) => (i.id === next.id ? next : i)) : [next, ...prev];
      });
      setModalOpen(false);
      setEditingItem(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Kunde inte spara.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReserve = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reservingItem || !reserveTargetPropId) return;
    const now = new Date().toISOString();
    const updated: ReuseItem = {
      ...reservingItem,
      status: 'Reserverad',
      targetPropertyId: reserveTargetPropId,
      reservedBy: reserveBy.trim() || activeUserName,
      reservedAt: now.slice(0, 10),
      updatedAt: now,
    };
    await saveReuseItem(updated);
    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
    setReservingItem(null);
    setReserveTargetPropId('');
  };

  const handleMarkMoved = async (item: ReuseItem) => {
    const now = new Date().toISOString();
    const updated: ReuseItem = {
      ...item,
      status: 'Flyttad',
      movedAt: now.slice(0, 10),
      updatedAt: now,
    };
    await saveReuseItem(updated);
    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
  };

  const handleResetAvailable = async (item: ReuseItem) => {
    const now = new Date().toISOString();
    const updated: ReuseItem = {
      ...item,
      status: 'Tillgänglig',
      targetPropertyId: undefined,
      reservedBy: undefined,
      reservedAt: undefined,
      movedAt: undefined,
      updatedAt: now,
    };
    await saveReuseItem(updated);
    setItems((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
  };

  const handleDelete = async (id: string) => {
    await deleteReuseItem(id);
    setItems((prev) => prev.filter((i) => i.id !== id));
    setConfirmDeleteId(null);
  };

  const buildExportSheets = (): StandardExportSheet[] => [
    {
      name: 'Återbruk',
      headers: [
        'Benämning',
        'Kategori',
        'Skick',
        'Antal',
        'Status',
        'Nuvarande lokal',
        'Placering',
        'Mottagande lokal',
        'Reserverad av',
        'Notering',
      ],
      rows: filteredItems.map((i) => [
        i.title,
        i.category,
        i.condition,
        i.quantity,
        i.status,
        propById.get(i.sourcePropertyId)?.name || '',
        i.sourceLocation || '',
        i.targetPropertyId ? propById.get(i.targetPropertyId)?.name || '' : '',
        i.reservedBy || '',
        i.note || '',
      ]),
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-3">
          <h1 className="text-2xl font-bold tracking-tight">Återbruk</h1>
          <div className="flex items-center gap-2 text-xs tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            <span>{counts.available} tillgängliga</span>
            <span aria-hidden="true">·</span>
            <span>{counts.reserved} reserverade</span>
            <span aria-hidden="true">·</span>
            <span>{counts.moved} flyttade</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <StandardExportButton
            label="Ladda ner"
            fileBaseName={`aterbruk-${new Date().toISOString().slice(0, 10)}`}
            getSheets={buildExportSheets}
          />
          {canEdit && (
            <IconActionButton action="add"
              type="button"
              onClick={() => openCreateModal()}
              aria-label="Ny artikel"
              title="Ny artikel"
              className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </IconActionButton>
          )}
        </div>
      </div>

      {/* Filter bar */}
      <div className="ds-card p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-52 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Sök möbel, vitvara, lokal eller beställare..."
              className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          <select
            aria-label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'Alla' | ReuseStatus)}
            className="ds-input text-xs py-1.5 w-auto"
          >
            {STATUS_FILTERS.map(status => (
              <option key={status} value={status}>{status === 'Alla' ? 'Alla statusar' : status}</option>
            ))}
          </select>

          <select
            aria-label="Kategori"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'Alla' | ReuseCategory)}
            className="px-2.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white cursor-pointer"
          >
            <option value="Alla">Alla kategorier</option>
            {REUSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <span className="text-xs tabular-nums" style={{ color: 'var(--ds-muted)' }}>
          {filteredItems.length} artiklar
        </span>
      </div>

      {/* Avvecklade inventarier som kan läggas upp direkt */}
      {canEdit && retiredCandidates.length > 0 && (
        <div className="ds-card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
              Avvecklade inventarier klara för återbruk ({retiredCandidates.length})
            </h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {retiredCandidates.slice(0, 6).map((ins) => {
              const p = propById.get(ins.propertyId);
              return (
                <button
                  key={ins.id}
                  type="button"
                  onClick={() => openCreateModal(ins)}
                  className="inline-flex items-center gap-2 px-3 py-1.5 text-xs rounded-lg border border-slate-200 hover:border-teal-500 bg-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-teal-700 shrink-0" />
                  <span className="font-medium text-slate-900">{ins.system}</span>
                  <span className="text-slate-500">· {p?.name || 'Lokal'}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Main list */}
      <div className="ds-card overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
            Laddar återbruk...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <Recycle className="w-8 h-8 mx-auto opacity-40" />
            <p className="text-sm font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
              {items.length === 0 ? 'Inga återbruksartiklar ännu' : 'Inga artiklar matchar filtret'}
            </p>
            {canEdit && items.length === 0 && (
              <IconActionButton action="add"
                type="button"
                onClick={() => openCreateModal()}
                className="ds-btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Lägg upp första artikeln</span>
              </IconActionButton>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50/40">
                  <th className="py-2.5 px-3">Artikel</th>
                  <th className="py-2.5 px-3 hidden sm:table-cell">Kategori &amp; skick</th>
                  <th className="py-2.5 px-3 text-right">Antal</th>
                  <th className="py-2.5 px-3">Lokal</th>
                  <th className="py-2.5 px-3">Status</th>
                  {canEdit && <th className="py-2.5 px-3 text-right">Åtgärd</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredItems.map((item) => {
                  const srcProp = propById.get(item.sourcePropertyId);
                  const tgtProp = item.targetPropertyId
                    ? propById.get(item.targetPropertyId)
                    : undefined;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {item.photoDataUrl && (
                            <IconActionButton
                              type="button"
                              onClick={() =>
                                setLightboxImage({
                                  src: item.photoDataUrl!,
                                  title: item.title,
                                  subtitle: [
                                    `${item.category} · ${item.condition}`,
                                    srcProp?.name,
                                    item.note,
                                  ]
                                    .filter(Boolean)
                                    .join(' — '),
                                })
                              }
                              title="Förstora bild"
                              aria-label={`Förstora bild för ${item.title}`}
                              className="group relative w-10 h-10 rounded overflow-hidden border border-slate-200 hover:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500 shrink-0 cursor-zoom-in"
                            >
                              <img
                                src={item.photoDataUrl}
                                alt={item.title}
                                className="w-full h-full object-cover transition-transform group-hover:scale-105"
                              />
                              <span className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 flex items-center justify-center transition-colors">
                                <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                              </span>
                            </IconActionButton>
                          )}
                          <div className="min-w-0">
                            <p className="font-semibold text-slate-900 truncate">{item.title}</p>
                            {item.note && (
                              <p className="text-[11px] text-slate-500 truncate max-w-xs">
                                {item.note}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 hidden sm:table-cell whitespace-nowrap">
                        {item.category} · {item.condition}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800">
                        {item.quantity} st
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-slate-800 font-medium">
                          {srcProp?.name || '–'}
                          {tgtProp && (
                            <span className="inline-flex items-center gap-1 ml-1.5 text-teal-800">
                              <ArrowRight className="w-3 h-3" />
                              {tgtProp.name}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {[
                            item.sourceLocation,
                            item.reservedBy ? `Beställare: ${item.reservedBy}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-semibold">
                        <span
                          className={
                            item.status === 'Tillgänglig'
                              ? 'text-emerald-700'
                              : item.status === 'Reserverad'
                              ? 'text-amber-700'
                              : 'text-slate-500'
                          }
                        >
                          {item.status}
                        </span>
                      </td>
                      {canEdit && (
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {item.status === 'Tillgänglig' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReservingItem(item);
                                  setReserveTargetPropId('');
                                  setReserveBy(activeUserName);
                                }}
                                className="px-2.5 py-1 text-xs font-semibold rounded-md bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 cursor-pointer"
                              >
                                Reservera
                              </button>
                            )}
                            {item.status === 'Reserverad' && (
                              <>
                                <IconActionButton action="move"
                                  type="button"
                                  onClick={() => void handleMarkMoved(item)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 cursor-pointer"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Flyttad</span>
                                </IconActionButton>
                                <IconActionButton action="reset"
                                  type="button"
                                  onClick={() => void handleResetAvailable(item)}
                                  data-tooltip="Släpp reservation"
                                  aria-label="Släpp reservation"
                                  className="ds-icon-btn w-7 h-7 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                                >
                                  <RotateCcw className="w-3.5 h-3.5" />
                                </IconActionButton>
                              </>
                            )}
                            <IconActionButton action="edit"
                              type="button"
                              onClick={() => openEditModal(item)}
                              data-tooltip="Redigera"
                              aria-label={`Redigera ${item.title}`}
                              className="ds-icon-btn w-7 h-7 rounded-md text-slate-500 hover:text-teal-700 hover:bg-slate-100 cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </IconActionButton>
                            {confirmDeleteId === item.id ? (
                              <PurgeOnly><button
                                type="button"
                                onClick={() => void handleDelete(item.id)}
                                className="px-2 py-1 text-[11px] font-semibold rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                              >
                                Ta bort?
                              </button></PurgeOnly>
                            ) : (
                              <PurgeOnly><IconActionButton action="delete"
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                data-tooltip="Ta bort"
                                data-tooltip-align="right"
                                aria-label={`Ta bort ${item.title}`}
                                className="ds-icon-btn w-7 h-7 rounded-md text-slate-400 hover:text-red-600 hover:bg-slate-100 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </IconActionButton></PurgeOnly>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => {
            setModalOpen(false);
            setEditingItem(null);
          }}
        >
          <form
            onSubmit={handleSave}
            onClick={(e) => e.stopPropagation()}
            className="ds-modal-panel ds-form-dialog max-w-lg"
          >
            <div className="ds-form-heading px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <h3 className="text-sm font-bold text-slate-900">
                {editingItem ? 'Redigera återbruksartikel' : 'Ny återbruksartikel'}
              </h3>
              <IconActionButton action="close"
                type="button"
                onClick={() => {
                  setModalOpen(false);
                  setEditingItem(null);
                }}
                aria-label="Stäng"
                className="ds-icon-btn w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
              {formError && (
                <div className="p-2.5 rounded-lg bg-red-50 border border-red-200 text-red-700 font-medium">
                  {formError}
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 mb-1">Benämning *</label>
                <input
                  type="text"
                  required
                  placeholder="T.ex. Höj- och sänkbart skrivbord 160x80"
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Kategori *</label>
                  <select
                    required
                    value={form.category}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, category: e.target.value as ReuseCategory | '' }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white cursor-pointer"
                  >
                    <option value="">Välj kategori</option>
                    {REUSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Skick</label>
                  <select
                    value={form.condition}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, condition: e.target.value as ReuseCondition }))
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white cursor-pointer"
                  >
                    {REUSE_CONDITIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Antal</label>
                  <input
                    type="number"
                    min={1}
                    value={form.quantity}
                    onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Nuvarande lokal *</label>
                  <select
                    required
                    value={form.sourcePropertyId}
                    onChange={(e) => setForm((f) => ({ ...f, sourcePropertyId: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white cursor-pointer"
                  >
                    <option value="">Välj lokal</option>
                    {sortedProperties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.objectNo ? `(${p.objectNo})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Våning / Rum</label>
                  <input
                    type="text"
                    placeholder="T.ex. Plan 2, förråd B"
                    value={form.sourceLocation}
                    onChange={(e) => setForm((f) => ({ ...f, sourceLocation: e.target.value }))}
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                  />
                </div>
              </div>

              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handlePhotoFile(e.target.files?.[0])}
                />
                <div className="flex items-center gap-3">
                  <IconActionButton
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    aria-label={form.photoDataUrl ? 'Byt bild' : 'Lägg till bild'}
                    data-tooltip={form.photoDataUrl ? 'Byt bild' : 'Lägg till bild'}
                    className="ds-btn-secondary ds-icon-btn cursor-pointer"
                  >
                    <ImagePlus aria-hidden="true" className="w-4 h-4" />
                  </IconActionButton>
                  <CameraCaptureButton onCapture={(file) => handlePhotoFile(file)} />
                  {form.photoDataUrl && (
                    <div className="flex items-center gap-2">
                      <IconActionButton
                        type="button"
                        onClick={() =>
                          setLightboxImage({
                            src: form.photoDataUrl,
                            title: form.title || 'Förhandsvisning',
                            subtitle: form.note || undefined,
                          })
                        }
                        title="Förstora bild"
                        aria-label="Förstora förhandsvisningsbild"
                        className="group relative w-10 h-10 rounded overflow-hidden border border-slate-200 hover:border-teal-500 cursor-zoom-in"
                      >
                        <img
                          src={form.photoDataUrl}
                          alt="Förhandsvisning"
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute inset-0 bg-slate-900/0 group-hover:bg-slate-900/35 flex items-center justify-center transition-colors">
                          <ZoomIn className="w-3.5 h-3.5 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                        </span>
                      </IconActionButton>
                      <IconActionButton action="delete"
                        type="button"
                        onClick={() => setForm((f) => ({ ...f, photoDataUrl: '' }))}
                        aria-label="Ta bort bild"
                        data-tooltip="Ta bort bild"
                        className="ds-btn-secondary ds-icon-btn cursor-pointer text-red-700"
                      >
                        <Trash2 aria-hidden="true" className="w-4 h-4" />
                      </IconActionButton>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Notering</label>
                <textarea
                  rows={2}
                  value={form.note}
                  onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>

            <div className="px-5 py-3 border-t border-slate-200 flex justify-end bg-slate-50/60">
              <button type="submit" disabled={saving} className="ds-btn-primary cursor-pointer">
                {saving ? 'Sparar...' : 'Spara'}
              </button>
            </div>
          </form>
        </div>
        , document.body
      )}

      {/* Reserve Modal */}
      {reservingItem && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setReservingItem(null)}
        >
          <form
            onSubmit={handleConfirmReserve}
            onClick={(e) => e.stopPropagation()}
            className="ds-card w-full max-w-md overflow-hidden bg-white shadow-xl"
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 truncate">
                Reservera · {reservingItem.title}
              </h3>
              <IconActionButton action="close"
                type="button"
                onClick={() => setReservingItem(null)}
                aria-label="Stäng"
                className="ds-icon-btn w-8 h-8 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Mottagande lokal *</label>
                <select
                  required
                  value={reserveTargetPropId}
                  onChange={(e) => setReserveTargetPropId(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white cursor-pointer"
                >
                  <option value="">Välj mottagande lokal</option>
                  {sortedProperties
                    .filter((p) => p.id !== reservingItem.sourcePropertyId)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.objectNo ? `(${p.objectNo})` : ''}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Beställare / Kontakt</label>
                <input
                  type="text"
                  value={reserveBy}
                  onChange={(e) => setReserveBy(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg bg-white"
                />
              </div>
            </div>
            <div className="px-5 py-3 border-t border-slate-200 flex justify-end bg-slate-50/60">
              <button
                type="submit"
                disabled={!reserveTargetPropId}
                className="ds-btn-primary cursor-pointer"
              >
                Reservera
              </button>
            </div>
          </form>
        </div>
        , document.body
      )}

      {lightboxImage &&
        createPortal(
          <div
            className="fixed inset-0 z-[95] bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4 sm:p-6"
            role="dialog"
            aria-modal="true"
            aria-label={lightboxImage.title}
            onClick={() => setLightboxImage(null)}
          >
            <div
              className="relative max-w-4xl w-full max-h-[90vh] flex flex-col bg-white rounded-xl overflow-hidden shadow-2xl border border-slate-200"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900 truncate">
                    {lightboxImage.title}
                  </h3>
                  {lightboxImage.subtitle && (
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {lightboxImage.subtitle}
                    </p>
                  )}
                </div>
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  aria-label="Stäng bildvisning"
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </IconActionButton>
              </div>
              <div className="p-3 sm:p-5 bg-slate-900/95 flex items-center justify-center overflow-auto max-h-[78vh]">
                <img
                  src={lightboxImage.src}
                  alt={lightboxImage.title}
                  className="max-w-full max-h-[72vh] object-contain rounded"
                />
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};



