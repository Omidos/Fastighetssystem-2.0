import { IconActionButton } from './IconActionButton';
import React, { useEffect, useState } from 'react';
import { AlertTriangle, FolderSync, Link2Off, Loader2, X } from 'lucide-react';
import { api } from '../services/api.ts';
import type { Property } from '../types/index.ts';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  type DocumentCategory,
} from '../utils/documentMatcher.ts';

export interface ReassignLinkedFileTarget {
  fileId?: string;
  attachmentId?: string;
  fileName: string;
  relativePath?: string;
  linkMode?: 'managed' | 'linked';
  currentPropertyId?: string;
  currentCategory?: string;
}

interface ReassignLinkedFileModalProps {
  target: ReassignLinkedFileTarget;
  properties: Property[];
  onClose: () => void;
  onChanged: (message: string) => void | Promise<void>;
}

export const ReassignLinkedFileModal: React.FC<ReassignLinkedFileModalProps> = ({
  target,
  properties,
  onClose,
  onChanged,
}) => {
  const activeProps = properties
    .filter((p) => !p.archived)
    .sort((a, b) => (a.name || '').localeCompare(b.name || '', 'sv'));

  const initialCat = (DOCUMENT_CATEGORIES as readonly string[]).includes(target.currentCategory || '')
    ? (target.currentCategory as DocumentCategory)
    : 'ovrigt';

  const [propertyId, setPropertyId] = useState<string>(target.currentPropertyId || '');
  const [category, setCategory] = useState<string>(initialCat);
  const [busy, setBusy] = useState(false);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.reassignAttachment({
        fileId: target.fileId,
        attachmentId: target.attachmentId,
        targetFolder: category,
        entityType: 'property',
        entityId: propertyId,
      });
      await onChanged(`Uppdaterade koppling för "${target.fileName}" (${DOCUMENT_CATEGORY_LABELS[category as DocumentCategory] || category}).`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte uppdatera kopplingen.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlink = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.unlinkAttachment({
        fileId: target.fileId,
        attachmentId: target.attachmentId,
      });
      await onChanged(`Tog bort kopplingen för "${target.fileName}". Källfilen på disk lämnades orörd.`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte ta bort kopplingen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reassign-linked-file-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        className="ds-modal-panel max-w-lg"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <FolderSync className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
            <h2 id="reassign-linked-file-title" className="text-base font-bold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
              Ändra koppling / Flytta
            </h2>
          </div>
          <IconActionButton action="close"
            type="button"
            onClick={onClose}
            disabled={busy}
            className="ds-icon-btn ds-btn-secondary cursor-pointer"
            aria-label="Stäng"
            data-tooltip="Stäng"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto flex-1">
          <div
            className="p-3 rounded-lg border text-xs space-y-1"
            style={{ backgroundColor: 'var(--ds-surface-2)', borderColor: 'var(--ds-border-soft)' }}
          >
            <div className="font-semibold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
              {target.fileName}
            </div>
            {target.relativePath && (
              <div className="font-mono text-[11px] break-all" style={{ color: 'var(--ds-muted)' }}>
                {target.relativePath}
              </div>
            )}
            {target.linkMode === 'linked' && (
              <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                Länkad fil på plats i OneDrive — flytt/omkoppling ändrar bara kopplingen i fastighet.db utan att flytta eller radera källfilen.
              </div>
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="p-2.5 rounded-lg border text-xs flex items-center gap-2"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-danger) 10%, var(--ds-surface))',
                borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                color: 'var(--ds-danger)',
              }}
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="reassign-property" className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                Fastighet
              </label>
              <select
                id="reassign-property"
                value={propertyId}
                onChange={(e) => setPropertyId(e.target.value)}
                className="ds-input w-full text-xs cursor-pointer"
                disabled={busy}
              >
                <option value="">— Ingen fastighet —</option>
                {activeProps.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.objectNo ? `${p.objectNo} · ` : ''}
                    {p.name || p.address || p.id}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="reassign-category" className="block text-xs font-semibold mb-1" style={{ color: 'var(--ds-muted)' }}>
                Kategori
              </label>
              <select
                id="reassign-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="ds-input w-full text-xs cursor-pointer"
                disabled={busy}
              >
                {DOCUMENT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {DOCUMENT_CATEGORY_LABELS[cat]} ({cat})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {confirmUnlink && (
            <div
              className="p-3 rounded-lg border text-xs space-y-2"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-warn) 10%, var(--ds-surface))',
                borderColor: 'color-mix(in srgb, var(--ds-warn) 35%, transparent)',
              }}
            >
              <p className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                Ta bort kopplingen från Fastighetssystem?
              </p>
              <p style={{ color: 'var(--ds-muted)' }}>
                Endast länken i fastighet.db tas bort. Din originalfil i OneDrive påverkas eller raderas aldrig.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleUnlink()}
                  className="ds-btn-danger text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2Off className="w-3.5 h-3.5" />}
                  <span>Bekräfta borttagning av koppling</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setConfirmUnlink(false)}
                  className="ds-btn-secondary text-xs cursor-pointer"
                >
                  Avbryt
                </button>
              </div>
            </div>
          )}
        </div>

        <div
          className="px-5 py-3 border-t flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <div className="ds-danger-row flex items-center gap-2">
            {!confirmUnlink && (
              <IconActionButton action="unlink"
                type="button"
                disabled={busy}
                onClick={() => setConfirmUnlink(true)}
                className="ds-btn-danger text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Link2Off className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Ta bort koppling</span>
              </IconActionButton>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button type="button" disabled={busy} onClick={onClose} className="ds-btn-secondary text-xs cursor-pointer">
              Avbryt
            </button>
            <button type="submit" disabled={busy} className="ds-btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer">
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Spara koppling</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
