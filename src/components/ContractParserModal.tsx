import { IconActionButton } from './IconActionButton';
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Save, Upload, X } from 'lucide-react';
import { BoundaryParty, Property, PropertyDoc } from '../types/index.ts';
import { RESP_AREAS, RESP_PARTIES } from '../utils/fastighetDomain.ts';
import {
  extractDocumentTextClient,
  parseContractDocument,
  ParsedContractResult,
} from '../utils/contractParser.ts';
import {
  PreviewableDocument,
  UniversalDocumentPreviewModal,
} from './UniversalDocumentPreviewModal.tsx';

interface ContractParserModalProps {
  isOpen: boolean;
  properties: Property[];
  defaultPropertyId?: string;
  onClose: () => void;
  onUpdateProperty: (id: string, data: Partial<Property>) => Promise<void>;
  onSaveBoundary: (propertyId: string, area: string, responsible: BoundaryParty, note?: string) => Promise<void>;
  onCreatePropDoc: (propertyId: string, data: Partial<PropertyDoc>) => Promise<void>;
}

export const ContractParserModal: React.FC<ContractParserModalProps> = ({
  isOpen,
  properties,
  defaultPropertyId = '',
  onClose,
  onUpdateProperty,
  onSaveBoundary,
  onCreatePropDoc,
}) => {
  const [fileName, setFileName] = useState('');
  const [loadedFile, setLoadedFile] = useState<File | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [parsed, setParsed] = useState<ParsedContractResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sortedProps = useMemo(
    () => [...properties].sort((a, b) => (a.address || '').localeCompare(b.address || '', 'sv')),
    [properties]
  );

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !previewOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, previewOpen, onClose]);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleFile = async (file: File | null) => {
    if (!file) return;
    setError(null);
    try {
      const text = await extractDocumentTextClient(file);
      const res = parseContractDocument(text, properties, defaultPropertyId);
      setLoadedFile(file);
      setFileName(file.name);
      setTitle(file.name.replace(/\.[^.]+$/, ''));
      setParsed(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte tolka filen.');
    }
  };

  const handleSave = async () => {
    if (!parsed || !parsed.propertyId) {
      setError('Välj vilken lokal dokumentet ska kopplas till.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const patch: Partial<Property> = {};
      if (parsed.landlord.trim()) patch.landlord = parsed.landlord.trim();
      if (parsed.contractTerm.trim()) patch.contractTerm = parsed.contractTerm.trim();
      if (parsed.noticePeriod.trim()) patch.noticePeriod = parsed.noticePeriod.trim();
      if (parsed.noticeDeadline.trim()) patch.noticeDeadline = parsed.noticeDeadline.trim();
      const areaNum = Number(parsed.areaSqm);
      if (Number.isFinite(areaNum) && areaNum > 0) patch.areaSqm = areaNum;
      if (Object.keys(patch).length > 0) {
        await onUpdateProperty(parsed.propertyId, patch);
      }

      const summary = [
        parsed.landlord && `Fastighetsägare: ${parsed.landlord}`,
        parsed.contractTerm && `Avtalstid: ${parsed.contractTerm}`,
        parsed.noticePeriod && `Uppsägningstid: ${parsed.noticePeriod}`,
        parsed.noticeDeadline && `Säg upp senast: ${parsed.noticeDeadline}`,
        parsed.rentInfo && `Hyra: ${parsed.rentInfo}`,
      ]
        .filter(Boolean)
        .join(' · ')
        .slice(0, 1000);

      await onCreatePropDoc(parsed.propertyId, {
        title: title.trim() || fileName || 'Tolkat dokument',
        kind: parsed.kind,
        level: 'Lokal',
        note: summary,
        extractedText: parsed.extractedText.slice(0, 50000),
        current: true,
      });

      for (const area of RESP_AREAS) {
        const b = parsed.boundaries[area];
        if (b && b.responsible) {
          await onSaveBoundary(parsed.propertyId, area, b.responsible, b.note);
        }
      }

      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kunde inte spara.');
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ds-modal-panel max-w-4xl"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <FileText className="w-5 h-5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
            <h3
              className="text-base font-semibold truncate"
              style={{ color: 'var(--ds-ink-strong)' }}
            >
              Tolka avtal &amp; gränsdragning
            </h3>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {loadedFile && (
              <IconActionButton action="preview"
                type="button"
                onClick={() => setPreviewOpen(true)}
                className="ds-btn-secondary text-xs cursor-pointer"
              >
                Förhandsgranska
              </IconActionButton>
            )}
            <IconActionButton action="close"
              type="button"
              onClick={onClose}
              title="Stäng" aria-label="Stäng"
              data-tooltip="Stäng"
              className="ds-icon-btn ds-btn-secondary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </IconActionButton>
          </div>
        </div>

        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
            Tolkas lokalt i webbläsaren och sparas sökbart på lokalen (Ctrl+K).
          </p>

          <label className="ds-doc-drop flex flex-col items-center justify-center gap-1.5 p-5 cursor-pointer">
            <Upload className="w-6 h-6" style={{ color: 'var(--ds-accent)' }} />
            <span className="text-sm font-medium text-center break-all" style={{ color: 'var(--ds-ink-strong)' }}>
              {fileName || 'Välj PDF, Excel, Word eller TXT'}
            </span>
            <input
              type="file"
              accept=".pdf,.xlsx,.xls,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              className="hidden"
              onChange={(e) => handleFile(e.target.files?.[0] || null)}
            />
          </label>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg border text-xs"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-danger) 12%, var(--ds-surface))',
                borderColor: 'color-mix(in srgb, var(--ds-danger) 35%, transparent)',
                color: 'var(--ds-ink-strong)',
              }}
            >
              {error}
            </div>
          )}

          {parsed && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Mållokal
                  </label>
                  <select
                    value={parsed.propertyId}
                    onChange={(e) => setParsed({ ...parsed, propertyId: e.target.value })}
                    className="ds-input text-sm cursor-pointer"
                  >
                    <option value="">— Välj lokal —</option>
                    {sortedProps.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.objectNo ? `${p.objectNo} · ` : ''}
                        {p.address} {p.name && p.name !== p.address ? `(${p.name})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Dokumentkategori
                  </label>
                  <select
                    value={parsed.kind}
                    onChange={(e) => setParsed({ ...parsed, kind: e.target.value as 'Hyresavtal' | 'Gränsdragningslista' })}
                    className="ds-input text-sm cursor-pointer"
                  >
                    <option value="Hyresavtal">Hyresavtal</option>
                    <option value="Gränsdragningslista">Gränsdragningslista</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Dokumenttitel
                  </label>
                  <input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="ds-input text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Fastighetsägare
                  </label>
                  <input
                    value={parsed.landlord}
                    onChange={(e) => setParsed({ ...parsed, landlord: e.target.value })}
                    className="ds-input text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Avtalstid
                  </label>
                  <input
                    value={parsed.contractTerm}
                    onChange={(e) => setParsed({ ...parsed, contractTerm: e.target.value })}
                    className="ds-input text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Uppsägningstid
                  </label>
                  <input
                    value={parsed.noticePeriod}
                    onChange={(e) => setParsed({ ...parsed, noticePeriod: e.target.value })}
                    className="ds-input text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Säg upp senast
                  </label>
                  <input
                    value={parsed.noticeDeadline}
                    onChange={(e) => setParsed({ ...parsed, noticeDeadline: e.target.value })}
                    className="ds-input text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1" style={{ color: 'var(--ds-muted)' }}>
                    Hyra / villkor
                  </label>
                  <input
                    value={parsed.rentInfo}
                    onChange={(e) => setParsed({ ...parsed, rentInfo: e.target.value })}
                    className="ds-input text-sm"
                  />
                </div>
              </div>

              <div>
                <h4
                  className="text-xs font-bold uppercase mb-2"
                  style={{ color: 'var(--ds-muted)' }}
                >
                  Ansvarsfördelning per område
                </h4>
                <div
                  className="border rounded-lg max-h-56 overflow-x-auto overflow-y-auto"
                  style={{ borderColor: 'var(--ds-border)' }}
                >
                  <table className="w-full min-w-[460px] text-xs">
                    <thead
                      className="sticky top-0"
                      style={{ backgroundColor: 'var(--ds-surface-2)' }}
                    >
                      <tr>
                        <th className="text-left p-2 whitespace-nowrap">Område</th>
                        <th className="text-left p-2 whitespace-nowrap">Ansvarig</th>
                        <th className="text-left p-2 whitespace-nowrap">Anteckning / klausul</th>
                      </tr>
                    </thead>
                    <tbody>
                      {RESP_AREAS.map((area) => {
                        const cur = parsed.boundaries[area] || { responsible: '', note: '' };
                        return (
                          <tr
                            key={area}
                            className="border-t"
                            style={{ borderColor: 'var(--ds-border-soft)' }}
                          >
                            <td className="p-2 font-medium whitespace-nowrap">{area}</td>
                            <td className="p-2">
                              <select
                                value={cur.responsible}
                                onChange={(e) =>
                                  setParsed({
                                    ...parsed,
                                    boundaries: {
                                      ...parsed.boundaries,
                                      [area]: { ...cur, responsible: e.target.value as BoundaryParty | '' },
                                    },
                                  })
                                }
                                className="ds-input text-xs py-1 px-2 cursor-pointer min-w-[130px]"
                              >
                                <option value="">— Hoppa över —</option>
                                {RESP_PARTIES.map((pt) => (
                                  <option key={pt} value={pt}>
                                    {pt}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="p-2">
                              <input
                                value={cur.note}
                                onChange={(e) =>
                                  setParsed({
                                    ...parsed,
                                    boundaries: {
                                      ...parsed.boundaries,
                                      [area]: { ...cur, note: e.target.value },
                                    },
                                  })
                                }
                                className="ds-input text-xs py-1 px-2 min-w-[160px]"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        <div
          className="flex justify-end gap-2 px-5 py-3 border-t shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <IconActionButton action="save"
            type="button"
            disabled={!parsed || saving}
            onClick={handleSave}
            className="ds-btn-primary inline-flex items-center gap-1.5 text-sm font-medium disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" /> {saving ? 'Sparar...' : 'Spara till lokal'}
          </IconActionButton>
        </div>
      </div>

      <UniversalDocumentPreviewModal
        document={
          previewOpen && loadedFile
            ? ({
                title: title.trim() || loadedFile.name,
                fileName: loadedFile.name,
                mimeType: loadedFile.type,
                blob: loadedFile,
              } as PreviewableDocument)
            : null
        }
        onClose={() => setPreviewOpen(false)}
      />
    </div>,
    document.body
  );
};
