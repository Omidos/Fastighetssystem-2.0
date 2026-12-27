import { IconActionButton } from './IconActionButton';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Building2,
  Check,
  Copy,
  ExternalLink,
  Link2,
  Mail,
  Pencil,
  Phone,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { Property, PropertyOwner } from '../types/index.ts';
import { CardColumnsToggle, useCardColumns, useViewMode, ViewModeToggle } from './ViewModeToggle.tsx';
import { StandardExportButton, type StandardExportSheet } from './StandardExportButton.tsx';

interface PropertyOwnersViewProps {
  owners: PropertyOwner[];
  properties: Property[];
  canEdit?: boolean;
  onCreateOwner: (data: Omit<PropertyOwner, 'id'>) => Promise<void>;
  onUpdateOwner: (id: string, updates: Partial<PropertyOwner>) => Promise<void>;
  onDeleteOwner?: (id: string) => Promise<void>;
  onLinkProperties: (owner: PropertyOwner, selectedPropertyIds: string[]) => Promise<void>;
  onCreatePropertyForOwner: (owner: PropertyOwner) => void;
  onOpenProperty?: (propertyId: string) => void;
}

function normName(s?: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/\b(ab|hb|kb|fastighets|fastigheter|förvaltning|exempelkommunen)\b/g, ' ')
    .replace(/[^a-zåäö0-9]+/g, ' ')
    .trim();
}

export function propertyMatchesOwner(prop: Property, owner: PropertyOwner): boolean {
  if (prop.ownerId && prop.ownerId === owner.id) return true;
  if (prop.ownerId && prop.ownerId !== owner.id) return false;
  const pLandlord = (prop.landlord || '').trim().toLowerCase();
  const oName = (owner.name || '').trim().toLowerCase();
  if (!pLandlord || !oName) return false;
  if (pLandlord === oName) return true;
  const pn = normName(prop.landlord);
  const on = normName(owner.name);
  if (pn && on && (pn === on || (pn.length >= 5 && on.length >= 5 && (pn.includes(on) || on.includes(pn))))) {
    return true;
  }
  return false;
}

const EMPTY_FORM = {
  name: '',
  ownerType: 'Extern',
  orgNo: '',
  website: '',
  address: '',
  postalAddress: '',
  phone: '',
  switchboardPhone: '',
  customerServicePhone: '',
  emergencyPhone: '',
  email: '',
  faultReportEmail: '',
  notes: '',
};

export const PropertyOwnersView: React.FC<PropertyOwnersViewProps> = ({
  owners,
  properties,
  canEdit = false,
  onCreateOwner,
  onUpdateOwner,
  onDeleteOwner,
  onLinkProperties,
  onCreatePropertyForOwner,
  onOpenProperty,
}) => {
  const [viewMode, setViewMode] = useViewMode('propertyOwners', 'list');
  const [cardCols, setCardCols] = useCardColumns('propertyOwners', 2);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | 'Intern' | 'Extern'>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Detail view modal
  const [viewingOwner, setViewingOwner] = useState<PropertyOwner | null>(null);

  // Create / Edit owner modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingOwner, setEditingOwner] = useState<PropertyOwner | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Link existing properties modal
  const [linkingOwner, setLinkingOwner] = useState<PropertyOwner | null>(null);
  const [linkSearch, setLinkSearch] = useState('');
  const [selectedPropIds, setSelectedPropIds] = useState<Set<string>>(new Set());
  const [savingLinks, setSavingLinks] = useState(false);

  useEffect(() => {
    if (!modalOpen && !linkingOwner && !viewingOwner) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (linkingOwner && !savingLinks) setLinkingOwner(null);
        else if (modalOpen && !saving) {
          setModalOpen(false);
          setConfirmDeleteId(null);
        } else if (viewingOwner) {
          setViewingOwner(null);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, linkingOwner, viewingOwner, saving, savingLinks]);

  const linkedPropsByOwner = useMemo(() => {
    const map = new Map<string, Property[]>();
    for (const owner of owners) {
      map.set(
        owner.id,
        properties.filter((p) => propertyMatchesOwner(p, owner))
      );
    }
    return map;
  }, [owners, properties]);

  const visibleOwners = useMemo(() => {
    const q = search.trim().toLowerCase();
    return owners.filter((o) => {
      if (typeFilter && (o.ownerType || 'Extern') !== typeFilter) return false;
      if (!q) return true;
      const linkedNames = (linkedPropsByOwner.get(o.id) || [])
        .map((p) => `${p.name} ${p.address || ''} ${p.objectNo || ''}`)
        .join(' ');
      const haystack = [
        o.name,
        o.ownerType,
        o.orgNo,
        o.phone,
        o.switchboardPhone,
        o.customerServicePhone,
        o.emergencyPhone,
        o.email,
        o.faultReportEmail,
        o.address,
        o.notes,
        linkedNames,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [owners, search, typeFilter, linkedPropsByOwner]);

  const openCreateModal = () => {
    setEditingOwner(null);
    setForm(EMPTY_FORM);
    setConfirmDeleteId(null);
    setModalOpen(true);
  };

  const openEditModal = (owner: PropertyOwner) => {
    setEditingOwner(owner);
    setForm({
      name: owner.name || '',
      ownerType: owner.ownerType || 'Extern',
      orgNo: owner.orgNo || '',
      website: owner.website || '',
      address: owner.address || '',
      postalAddress: owner.postalAddress || '',
      phone: owner.phone || '',
      switchboardPhone: owner.switchboardPhone || '',
      customerServicePhone: owner.customerServicePhone || '',
      emergencyPhone: owner.emergencyPhone || '',
      email: owner.email || '',
      faultReportEmail: owner.faultReportEmail || '',
      notes: owner.notes || '',
    });
    setConfirmDeleteId(null);
    setModalOpen(true);
  };

  const openLinkModal = (owner: PropertyOwner) => {
    const currentlyLinked = linkedPropsByOwner.get(owner.id) || [];
    setSelectedPropIds(new Set(currentlyLinked.map((p) => p.id)));
    setLinkSearch('');
    setLinkingOwner(owner);
  };

  const handleSaveOwner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const payload: Omit<PropertyOwner, 'id'> = {
        name: form.name.trim(),
        ownerType: form.ownerType || 'Extern',
        orgNo: form.orgNo.trim() || undefined,
        website: form.website.trim() || undefined,
        address: form.address.trim() || undefined,
        postalAddress: form.postalAddress.trim() || undefined,
        phone: form.phone.trim() || undefined,
        switchboardPhone: form.switchboardPhone.trim() || undefined,
        customerServicePhone: form.customerServicePhone.trim() || undefined,
        emergencyPhone: form.emergencyPhone.trim() || undefined,
        email: form.email.trim() || undefined,
        faultReportEmail: form.faultReportEmail.trim() || undefined,
        notes: form.notes.trim() || undefined,
      };
      if (editingOwner) {
        await onUpdateOwner(editingOwner.id, payload);
      } else {
        await onCreateOwner(payload);
      }
      setModalOpen(false);
      setEditingOwner(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOwner = async (id: string) => {
    setSaving(true);
    try {
      await onDeleteOwner?.(id);
      setModalOpen(false);
      setEditingOwner(null);
      setConfirmDeleteId(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveLinks = async () => {
    if (!linkingOwner) return;
    setSavingLinks(true);
    try {
      await onLinkProperties(linkingOwner, Array.from(selectedPropIds));
      setLinkingOwner(null);
    } finally {
      setSavingLinks(false);
    }
  };

  const handleCopyEmail = (id: string, email: string) => {
    navigator.clipboard?.writeText(email).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const getExportSheets = (): StandardExportSheet[] => [
    {
      name: 'Fastighetsägare',
      headers: [
        'Fastighetsägare',
        'Typ',
        'Org.nr',
        'Växel',
        'Kundtjänst',
        'Journummer',
        'Telefon',
        'E-post',
        'Felanmälan-mejl',
        'Webbplats',
        'Adress',
        'Antal lokaler',
        'Lokaler',
        'Anteckningar',
      ],
      rows: visibleOwners.map((o) => {
        const linked = linkedPropsByOwner.get(o.id) || [];
        return [
          o.name,
          o.ownerType || '',
          o.orgNo || '',
          o.switchboardPhone || '',
          o.customerServicePhone || '',
          o.emergencyPhone || '',
          o.phone || '',
          o.email || '',
          o.faultReportEmail || '',
          o.website || '',
          o.address || '',
          linked.length,
          linked.map((p) => p.name).join(', '),
          o.notes || '',
        ];
      }),
    },
  ];

  const filteredModalProperties = useMemo(() => {
    const q = linkSearch.trim().toLowerCase();
    return properties
      .filter((p) => {
        if (!q) return true;
        return [p.name, p.address, p.objectNo, p.landlord]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => {
        const aSel = selectedPropIds.has(a.id) ? 0 : 1;
        const bSel = selectedPropIds.has(b.id) ? 0 : 1;
        if (aSel !== bSel) return aSel - bSel;
        return a.name.localeCompare(b.name, 'sv');
      });
  }, [properties, linkSearch, selectedPropIds]);

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="ds-card p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[200px] max-w-md">
            <Search
              className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              style={{ color: 'var(--ds-muted)' }}
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Sök fastighetsägare, org.nr, kontakt eller lokal..."
              className="ds-input pl-9"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as '' | 'Intern' | 'Extern')}
            aria-label="Filtrera typ"
            className="ds-input w-auto min-w-[120px]"
          >
            <option value="">Alla typer</option>
            <option value="Intern">Intern</option>
            <option value="Extern">Extern</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs tabular-nums" style={{ color: 'var(--ds-muted)' }}>
            Visar {visibleOwners.length} av {owners.length}
          </span>
          {canEdit && (
            <IconActionButton action="add"
              type="button"
              onClick={openCreateModal}
              aria-label="Ny fastighetsägare"
              title="Ny fastighetsägare"
              className="ds-btn-primary ds-icon-btn shrink-0 cursor-pointer"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </IconActionButton>
          )}
          <StandardExportButton
            label="Ladda ner"
            fileBaseName="fastighetsagare"
            getSheets={getExportSheets}
            jsonPayload={() => visibleOwners}
            disabled={visibleOwners.length === 0}
          />
          {viewMode === 'cards' && <CardColumnsToggle value={cardCols} onChange={setCardCols} />}
          <ViewModeToggle mode={viewMode} onChange={setViewMode} />
        </div>
      </div>

      {/* Empty state */}
      {visibleOwners.length === 0 ? (
        <div className="ds-card p-10 text-center space-y-2">
          <Building2 className="w-7 h-7 mx-auto opacity-30" />
          <p className="text-sm font-semibold">Inga fastighetsägare hittades</p>
        </div>
      ) : viewMode === 'list' ? (
        <div className="ds-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b text-xs font-medium"
                  style={{
                    borderColor: 'var(--ds-border)',
                    backgroundColor: 'var(--ds-surface-3)',
                    color: 'var(--ds-muted)',
                  }}
                >
                  <th className="py-2.5 px-3 sm:px-4">Fastighetsägare</th>
                  <th className="py-2.5 px-3 sm:px-4 hidden md:table-cell">Typ / Org.nr</th>
                  <th className="py-2.5 px-3 sm:px-4">Kontakt &amp; Felanmälan</th>
                  <th className="py-2.5 px-3 sm:px-4">Kopplade lokaler</th>
                  {canEdit && <th className="py-2.5 px-3 sm:px-4 text-right">Åtgärd</th>}
                </tr>
              </thead>
              <tbody className="divide-y text-xs" style={{ borderColor: 'var(--ds-border-soft)' }}>
                {visibleOwners.map((owner) => {
                  const linked = linkedPropsByOwner.get(owner.id) || [];
                  const primaryEmail = owner.faultReportEmail || owner.email || '';
                  return (
                    <tr key={owner.id} className="hover:bg-[var(--ds-accent-soft)] transition-colors">
                      <td className="py-2.5 px-3 sm:px-4">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingOwner(owner)}
                            className="text-xs sm:text-sm font-bold hover:underline text-left cursor-pointer"
                            style={{ color: 'var(--ds-ink-strong)' }}
                          >
                            {owner.name}
                          </button>
                          {owner.website && (
                            <a
                              href={/^https?:\/\//i.test(owner.website) ? owner.website : `https://${owner.website}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              data-tooltip="Öppna hemsida"
                              aria-label="Öppna hemsida"
                              className="opacity-60 hover:opacity-100"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                        </div>
                        {owner.address && (
                          <p className="text-[11px] truncate max-w-[240px]" style={{ color: 'var(--ds-muted)' }}>
                            {owner.address}
                          </p>
                        )}
                      </td>

                      <td className="py-2.5 px-3 sm:px-4 hidden md:table-cell">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold">{owner.ownerType || 'Extern'}</span>
                          {owner.orgNo && (
                            <span className="font-mono" style={{ color: 'var(--ds-muted)' }}>
                              {owner.orgNo}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 sm:px-4">
                        <div className="space-y-0.5">
                          {(owner.switchboardPhone || owner.phone) && (
                            <p className="inline-flex items-center gap-1 font-medium font-mono tabular-nums">
                              <Phone className="w-3 h-3 opacity-60 shrink-0" />
                              <span style={{ color: 'var(--ds-muted)' }} className="font-sans">Växel:</span>
                              <span>{owner.switchboardPhone || owner.phone}</span>
                            </p>
                          )}
                          {owner.customerServicePhone && (
                            <p className="text-[11px] font-mono tabular-nums">
                              <span style={{ color: 'var(--ds-muted)' }} className="font-sans">Kundtjänst: </span>
                              <span>{owner.customerServicePhone}</span>
                            </p>
                          )}
                          {owner.emergencyPhone && (
                            <p className="text-[11px] font-mono tabular-nums font-semibold" style={{ color: 'var(--ds-warn)' }}>
                              <span className="font-sans">Jour: </span>
                              <span>{owner.emergencyPhone}</span>
                            </p>
                          )}
                          {primaryEmail && (
                            <div className="flex items-center gap-1">
                              <a
                                href={
                                  primaryEmail.includes('@') && !/^https?:\/\//i.test(primaryEmail)
                                    ? `mailto:${primaryEmail}`
                                    : /^https?:\/\//i.test(primaryEmail)
                                      ? primaryEmail
                                      : `https://${primaryEmail}`
                                }
                                target={primaryEmail.includes('@') && !/^https?:\/\//i.test(primaryEmail) ? undefined : '_blank'}
                                rel={primaryEmail.includes('@') && !/^https?:\/\//i.test(primaryEmail) ? undefined : 'noopener noreferrer'}
                                className="font-mono hover:underline truncate max-w-[200px]"
                                style={{ color: 'var(--ds-accent)' }}
                              >
                                {primaryEmail}
                              </a>
                              <IconActionButton action="copy"
                                type="button"
                                onClick={() => handleCopyEmail(owner.id, primaryEmail)}
                                data-tooltip="Kopiera e-post"
                                aria-label="Kopiera e-post"
                                className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer"
                              >
                                {copiedId === owner.id ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </IconActionButton>
                            </div>
                          )}
                          {!owner.phone &&
                            !owner.switchboardPhone &&
                            !owner.customerServicePhone &&
                            !owner.emergencyPhone &&
                            !primaryEmail && <span style={{ color: 'var(--ds-muted)' }}>–</span>}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 sm:px-4">
                        {linked.length === 0 ? (
                          <span style={{ color: 'var(--ds-muted)' }}>0 lokaler</span>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-bold tabular-nums mr-1">{linked.length} st</span>
                            {linked.slice(0, 3).map((p) => (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => onOpenProperty?.(p.id)}
                                className="px-1.5 py-0.5 rounded border text-[11px] hover:underline cursor-pointer truncate max-w-[140px]"
                                style={{
                                  borderColor: 'var(--ds-border)',
                                  backgroundColor: 'var(--ds-surface-2)',
                                }}
                              >
                                {p.name}
                              </button>
                            ))}
                            {linked.length > 3 && (
                              <span className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                                +{linked.length - 3}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {canEdit && (
                        <td className="py-2.5 px-3 sm:px-4 text-right whitespace-nowrap">
                          <div className="ds-btn-group justify-end">
                            <IconActionButton action="link"
                              type="button"
                              onClick={() => openLinkModal(owner)}
                              data-tooltip="Koppla lokaler"
                              aria-label="Koppla lokaler"
                              className="ds-icon-btn ds-btn-secondary cursor-pointer"
                            >
                              <Link2 className="w-4 h-4" />
                            </IconActionButton>
                            <IconActionButton action="add"
                              type="button"
                              onClick={() => onCreatePropertyForOwner(owner)}
                              data-tooltip="Ny lokal för ägare"
                              aria-label="Ny lokal för ägare"
                              className="ds-icon-btn ds-btn-secondary cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </IconActionButton>
                            <IconActionButton action="edit"
                              type="button"
                              onClick={() => openEditModal(owner)}
                              data-tooltip="Ändra"
                              data-tooltip-align="right"
                              aria-label="Ändra"
                              className="ds-icon-btn ds-btn-secondary cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </IconActionButton>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="ds-card-grid-wide" data-cols={cardCols}>
          {visibleOwners.map((owner) => {
            const linked = linkedPropsByOwner.get(owner.id) || [];
            const primaryEmail = owner.faultReportEmail || owner.email || '';
            return (
              <div key={owner.id} className="ds-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewingOwner(owner)}
                        className="text-sm font-bold truncate hover:underline text-left cursor-pointer"
                        style={{ color: 'var(--ds-ink-strong)' }}
                      >
                        {owner.name}
                      </button>
                      {owner.website && (
                        <a
                          href={/^https?:\/\//i.test(owner.website) ? owner.website : `https://${owner.website}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-tooltip="Öppna hemsida"
                          aria-label="Öppna hemsida"
                          className="opacity-60 hover:opacity-100 shrink-0"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                      <span className="font-semibold">{owner.ownerType || 'Extern'}</span>
                      {owner.orgNo && <span className="font-mono">{owner.orgNo}</span>}
                      <span>· {linked.length} lokaler</span>
                    </div>
                  </div>

                  {canEdit && (
                    <div className="ds-btn-group shrink-0">
                      <IconActionButton action="link"
                        type="button"
                        onClick={() => openLinkModal(owner)}
                        data-tooltip="Koppla lokaler"
                        aria-label="Koppla lokaler"
                        className="ds-icon-btn ds-btn-secondary cursor-pointer"
                      >
                        <Link2 className="w-4 h-4" />
                      </IconActionButton>
                      <IconActionButton action="add"
                        type="button"
                        onClick={() => onCreatePropertyForOwner(owner)}
                        data-tooltip="Ny lokal för ägare"
                        aria-label="Ny lokal för ägare"
                        className="ds-icon-btn ds-btn-secondary cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </IconActionButton>
                      <IconActionButton action="edit"
                        type="button"
                        onClick={() => openEditModal(owner)}
                        data-tooltip="Ändra"
                        data-tooltip-align="right"
                        aria-label="Ändra"
                        className="ds-icon-btn ds-btn-secondary cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                      </IconActionButton>
                    </div>
                  )}
                </div>

                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap gap-x-4 gap-y-0.5 font-mono tabular-nums">
                    {(owner.switchboardPhone || owner.phone) && (
                      <p className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5 opacity-60 shrink-0" />
                        <span className="font-sans" style={{ color: 'var(--ds-muted)' }}>Växel:</span>
                        <span>{owner.switchboardPhone || owner.phone}</span>
                      </p>
                    )}
                    {owner.customerServicePhone && (
                      <p className="inline-flex items-center gap-1">
                        <span className="font-sans" style={{ color: 'var(--ds-muted)' }}>Kundtjänst:</span>
                        <span>{owner.customerServicePhone}</span>
                      </p>
                    )}
                    {owner.emergencyPhone && (
                      <p className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--ds-warn)' }}>
                        <span className="font-sans">Jour:</span>
                        <span>{owner.emergencyPhone}</span>
                      </p>
                    )}
                  </div>
                  {primaryEmail && (
                    <div className="flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 opacity-60 shrink-0" />
                      <a
                        href={
                          primaryEmail.includes('@') && !/^https?:\/\//i.test(primaryEmail)
                            ? `mailto:${primaryEmail}`
                            : /^https?:\/\//i.test(primaryEmail)
                              ? primaryEmail
                              : `https://${primaryEmail}`
                        }
                        target={primaryEmail.includes('@') && !/^https?:\/\//i.test(primaryEmail) ? undefined : '_blank'}
                        rel={primaryEmail.includes('@') && !/^https?:\/\//i.test(primaryEmail) ? undefined : 'noopener noreferrer'}
                        className="font-mono hover:underline truncate"
                        style={{ color: 'var(--ds-accent)' }}
                      >
                        {primaryEmail}
                      </a>
                      <IconActionButton action="copy"
                        type="button"
                        onClick={() => handleCopyEmail(owner.id, primaryEmail)}
                        data-tooltip="Kopiera e-post"
                        aria-label="Kopiera e-post"
                        className="p-0.5 opacity-60 hover:opacity-100 cursor-pointer shrink-0"
                      >
                        {copiedId === owner.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </IconActionButton>
                    </div>
                  )}
                  {owner.notes && (
                    <p className="text-[11px] line-clamp-2 pt-1" style={{ color: 'var(--ds-muted)' }}>
                      {owner.notes}
                    </p>
                  )}
                </div>

                {linked.length > 0 && (
                  <div className="pt-2 border-t flex flex-wrap gap-1.5" style={{ borderColor: 'var(--ds-border-soft)' }}>
                    {linked.slice(0, 6).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => onOpenProperty?.(p.id)}
                        className="px-2 py-0.5 rounded border text-[11px] hover:underline cursor-pointer truncate max-w-[180px]"
                        style={{
                          borderColor: 'var(--ds-border)',
                          backgroundColor: 'var(--ds-surface-2)',
                        }}
                      >
                        {p.name}
                      </button>
                    ))}
                    {linked.length > 6 && (
                      <span className="text-[11px] self-center" style={{ color: 'var(--ds-muted)' }}>
                        +{linked.length - 6} till
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Detail View Modal for Property Owner */}
      {viewingOwner &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="ds-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label={viewingOwner.name}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) setViewingOwner(null);
            }}
          >
            <div
              className="ds-modal-panel max-w-2xl"
              onMouseDown={(e) => e.stopPropagation()}
            >
              <div
                className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                    Fastighetsägare · {viewingOwner.ownerType || 'Extern'}
                    {viewingOwner.orgNo ? ` · ${viewingOwner.orgNo}` : ''}
                  </div>
                  <h2 className="text-base font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                    {viewingOwner.name}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {canEdit && (
                    <IconActionButton action="edit"
                      type="button"
                      onClick={() => {
                        const o = viewingOwner;
                        setViewingOwner(null);
                        openEditModal(o);
                      }}
                      className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 text-xs cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Redigera</span>
                    </IconActionButton>
                  )}
                  <IconActionButton action="close"
                    type="button"
                    onClick={() => setViewingOwner(null)}
                    className="ds-icon-btn ds-btn-secondary cursor-pointer"
                    aria-label="Stäng"
                  >
                    <X className="w-4 h-4" />
                  </IconActionButton>
                </div>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto flex-1 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(viewingOwner.switchboardPhone || viewingOwner.phone) && (
                    <div className="ds-card p-3">
                      <div className="text-[11px] font-semibold" style={{ color: 'var(--ds-muted)' }}>Växel</div>
                      <div className="font-mono font-semibold tabular-nums mt-0.5">{viewingOwner.switchboardPhone || viewingOwner.phone}</div>
                    </div>
                  )}
                  {viewingOwner.customerServicePhone && (
                    <div className="ds-card p-3">
                      <div className="text-[11px] font-semibold" style={{ color: 'var(--ds-muted)' }}>Kundtjänst</div>
                      <div className="font-mono font-semibold tabular-nums mt-0.5">{viewingOwner.customerServicePhone}</div>
                    </div>
                  )}
                  {viewingOwner.emergencyPhone && (
                    <div className="ds-card p-3">
                      <div className="text-[11px] font-semibold" style={{ color: 'var(--ds-muted)' }}>Journummer</div>
                      <div className="font-mono font-semibold tabular-nums mt-0.5" style={{ color: 'var(--ds-warn)' }}>{viewingOwner.emergencyPhone}</div>
                    </div>
                  )}
                  {(viewingOwner.faultReportEmail || viewingOwner.email) && (
                    <div className="ds-card p-3">
                      <div className="text-[11px] font-semibold" style={{ color: 'var(--ds-muted)' }}>
                        {viewingOwner.faultReportEmail ? 'Felanmälan / e-post' : 'E-post'}
                      </div>
                      <div className="font-mono font-semibold truncate mt-0.5" style={{ color: 'var(--ds-accent)' }}>
                        {viewingOwner.faultReportEmail || viewingOwner.email}
                      </div>
                    </div>
                  )}
                  {viewingOwner.address && (
                    <div className="ds-card p-3 sm:col-span-2">
                      <div className="text-[11px] font-semibold" style={{ color: 'var(--ds-muted)' }}>Adress</div>
                      <div className="mt-0.5">{viewingOwner.address}</div>
                    </div>
                  )}
                </div>

                {viewingOwner.notes && (
                  <div className="ds-card p-3 whitespace-pre-line" style={{ color: 'var(--ds-ink)' }}>
                    <div className="text-[11px] font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>Anteckningar</div>
                    {viewingOwner.notes}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                      Kopplade lokaler ({(linkedPropsByOwner.get(viewingOwner.id) || []).length})
                    </div>
                    {canEdit && (
                      <div className="flex items-center gap-1.5">
                        <IconActionButton action="link"
                          type="button"
                          onClick={() => {
                            const o = viewingOwner;
                            setViewingOwner(null);
                            openLinkModal(o);
                          }}
                          className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs cursor-pointer"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>Koppla lokaler</span>
                        </IconActionButton>
                        {onCreatePropertyForOwner && (
                          <IconActionButton action="add"
                            type="button"
                            onClick={() => {
                              const o = viewingOwner;
                              setViewingOwner(null);
                              onCreatePropertyForOwner(o);
                            }}
                            className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Ny lokal</span>
                          </IconActionButton>
                        )}
                      </div>
                    )}
                  </div>

                  {(linkedPropsByOwner.get(viewingOwner.id) || []).length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>Inga lokaler kopplade.</p>
                  ) : (
                    <div className="ds-card divide-y overflow-hidden" style={{ borderColor: 'var(--ds-border-soft)' }}>
                      {(linkedPropsByOwner.get(viewingOwner.id) || []).map((p) => (
                        <div key={p.id} className="px-3 py-2 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold truncate" style={{ color: 'var(--ds-ink-strong)' }}>{p.name}</div>
                            <div className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                              {p.objectNo ? `${p.objectNo} · ` : ''}{p.address}
                            </div>
                          </div>
                          {onOpenProperty && (
                            <IconActionButton action="open"
                              type="button"
                              onClick={() => {
                                setViewingOwner(null);
                                onOpenProperty(p.id);
                              }}
                              className="ds-btn-secondary px-2.5 py-1 text-xs cursor-pointer shrink-0"
                            >
                              Öppna
                            </IconActionButton>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div
                className="px-5 py-3 border-t flex items-center justify-end shrink-0"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <IconActionButton action="close"
                  type="button"
                  onClick={() => setViewingOwner(null)}
                  className="ds-btn-secondary cursor-pointer"
                >
                  Stäng
                </IconActionButton>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Modal: Create / Edit Property Owner */}
      {modalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => !saving && setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={editingOwner ? 'Redigera fastighetsägare' : 'Ny fastighetsägare'}
        >
          <div className="ds-modal-panel max-w-xl" onClick={(e) => e.stopPropagation()}>
            <div
              className="flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0"
              style={{ borderColor: 'var(--ds-border)' }}
            >
              <h2 className="text-sm font-bold truncate">
                {editingOwner ? editingOwner.name : 'Ny fastighetsägare'}
              </h2>
              <IconActionButton action="close"
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                data-tooltip="Stäng"
                data-tooltip-align="right"
                aria-label="Stäng"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <form onSubmit={handleSaveOwner} className="p-5 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold mb-1">Namn *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="T.ex. Stadsfastigheter, Exempelbolaget, Exempelfastigheter"
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Typ</label>
                  <select
                    value={form.ownerType}
                    onChange={(e) => setForm({ ...form, ownerType: e.target.value })}
                    className="ds-input"
                  >
                    <option value="Extern">Extern</option>
                    <option value="Intern">Intern</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Växel</label>
                  <input
                    type="text"
                    value={form.switchboardPhone}
                    onChange={(e) => setForm({ ...form, switchboardPhone: e.target.value })}
                    placeholder="040-..."
                    className="ds-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Kundtjänst</label>
                  <input
                    type="text"
                    value={form.customerServicePhone}
                    onChange={(e) => setForm({ ...form, customerServicePhone: e.target.value })}
                    placeholder="040- / 010-..."
                    className="ds-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Journummer</label>
                  <input
                    type="text"
                    value={form.emergencyPhone}
                    onChange={(e) => setForm({ ...form, emergencyPhone: e.target.value })}
                    placeholder="Akut efter kontorstid"
                    className="ds-input font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Org.nr</label>
                  <input
                    type="text"
                    value={form.orgNo}
                    onChange={(e) => setForm({ ...form, orgNo: e.target.value })}
                    placeholder="556xxx-xxxx"
                    className="ds-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Direkt / Övrig telefon</label>
                  <input
                    type="text"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    className="ds-input font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">E-post</label>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(e) => setForm({ ...form, email: e.target.value })}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Felanmälan e-post / portal</label>
                  <input
                    type="text"
                    value={form.faultReportEmail}
                    onChange={(e) => setForm({ ...form, faultReportEmail: e.target.value })}
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Hemsida</label>
                  <input
                    type="text"
                    value={form.website}
                    onChange={(e) => setForm({ ...form, website: e.target.value })}
                    placeholder="https://..."
                    className="ds-input"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold mb-1">Adress</label>
                  <input
                    type="text"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="ds-input"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold mb-1">Anteckningar</label>
                <textarea
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm({ ...form, notes: e.target.value })}
                  className="ds-input min-h-[64px]"
                />
              </div>

              <div
                className="flex items-center justify-between gap-2 pt-3 border-t"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                {editingOwner && onDeleteOwner ? (
                  confirmDeleteId === editingOwner.id ? (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleDeleteOwner(editingOwner.id)}
                      className="ds-btn-secondary text-rose-700 border-rose-300 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      <span>Bekräfta borttagning</span>
                    </button>
                  ) : (
                    <IconActionButton action="delete"
                      type="button"
                      onClick={() => setConfirmDeleteId(editingOwner.id)}
                      data-tooltip="Ta bort fastighetsägare"
                      aria-label="Ta bort fastighetsägare"
                      className="ds-icon-btn ds-btn-secondary text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </IconActionButton>
                  )
                ) : (
                  <span />
                )}

                <button type="submit" disabled={saving} className="ds-btn-primary cursor-pointer disabled:opacity-60">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{saving ? 'Sparar...' : 'Spara'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Modal: Link Existing Properties to Owner */}
      {linkingOwner &&
        typeof document !== 'undefined' &&
        createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => !savingLinks && setLinkingOwner(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Koppla lokaler"
        >
          <div className="ds-modal-panel max-w-xl" onClick={(e) => e.stopPropagation()}>
            <div
              className="flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0"
              style={{ borderColor: 'var(--ds-border)' }}
            >
              <div className="min-w-0">
                <h2 className="text-sm font-bold truncate">Koppla lokaler — {linkingOwner.name}</h2>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => !savingLinks && setLinkingOwner(null)}
                data-tooltip="Stäng"
                data-tooltip-align="right"
                aria-label="Stäng"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            <div className="p-4 space-y-3 overflow-y-auto flex-1">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    style={{ color: 'var(--ds-muted)' }}
                  />
                  <input
                    type="text"
                    value={linkSearch}
                    onChange={(e) => setLinkSearch(e.target.value)}
                    placeholder="Sök lokal, adress eller objektnr..."
                    className="ds-input pl-9"
                  />
                </div>
                <span className="text-xs font-semibold tabular-nums shrink-0" style={{ color: 'var(--ds-muted)' }}>
                  {selectedPropIds.size} valda
                </span>
              </div>

              <div className="max-h-[46vh] overflow-y-auto divide-y rounded-lg border" style={{ borderColor: 'var(--ds-border)' }}>
                {filteredModalProperties.map((prop) => {
                  const checked = selectedPropIds.has(prop.id);
                  return (
                    <label
                      key={prop.id}
                      className="flex items-center gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-[var(--ds-accent-soft)] transition-colors"
                      style={{ borderColor: 'var(--ds-border-soft)' }}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          setSelectedPropIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(prop.id)) next.delete(prop.id);
                            else next.add(prop.id);
                            return next;
                          });
                        }}
                        className="rounded cursor-pointer shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold truncate">{prop.name}</p>
                        <p className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                          {[prop.objectNo, prop.address, prop.landlord].filter(Boolean).join(' · ')}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>

              <div
                className="flex items-center justify-between gap-2 pt-2 border-t"
                style={{ borderColor: 'var(--ds-border-soft)' }}
              >
                <IconActionButton action="add"
                  type="button"
                  onClick={() => {
                    const owner = linkingOwner;
                    setLinkingOwner(null);
                    onCreatePropertyForOwner(owner);
                  }}
                  className="ds-btn-secondary cursor-pointer"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <span>Skapa ny lokal</span>
                </IconActionButton>
                <button
                  type="button"
                  disabled={savingLinks}
                  onClick={handleSaveLinks}
                  className="ds-btn-primary cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{savingLinks ? 'Sparar...' : 'Spara kopplingar'}</span>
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
