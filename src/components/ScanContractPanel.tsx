import { IconActionButton } from './IconActionButton';
import React, { useState } from 'react';
import { FileUp, X } from 'lucide-react';
import type { BoundaryRule, Occupancy, Property, PropertyDoc } from '../types/index.ts';
import type { ReviewedBoundary } from '../utils/scannedBoundaries.ts';
import { approvedContractOccupancy, registerApprovedContract } from '../utils/approvedContract.ts';
import { canStoreFiles, saveDocFile } from '../utils/docFiles.ts';
import { PdfRedactionPanel } from './PdfRedactionPanel.tsx';

export function ScanContractPanel({ property, occupancies, userId, docs, boundaries, onCreate, onClose, onSaved }: {
  property: Property;
  occupancies: Occupancy[];
  userId: string;
  docs: PropertyDoc[];
  boundaries: BoundaryRule[];
  onCreate: (propertyId: string, data: Partial<PropertyDoc>, boundaries?: ReviewedBoundary[]) => Promise<void>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState('');
  const [occupancyId, setOccupancyId] = useState('');
  const [source, setSource] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const propertyOccupancies = occupancies.filter((item) => item.propertyId === property.id && !item.archived);
  const sameTitle = docs.some((doc) =>
    doc.propertyId === property.id && doc.kind === 'Hyresavtal' && doc.current && !doc.archived &&
    doc.title.trim().toLocaleLowerCase('sv-SE') === title.trim().toLocaleLowerCase('sv-SE')
  );

  async function approve(masked: File, approved: ReviewedBoundary[]) {
    if (!canStoreFiles()) throw new Error('Webbläsaren kan inte spara lokala dokumentfiler.');
    if (sameTitle) throw new Error('Det finns redan ett gällande hyresavtal med den titeln. Välj en annan titel.');
    const occupancy = approvedContractOccupancy(property.id, occupancyId, propertyOccupancies);
    setBusy(true);
    try {
      await registerApprovedContract(property.id, title, occupancy, masked, { saveFile: saveDocFile, createDoc: onCreate, boundaries: approved });
    } finally { setBusy(false); }
  }

  return <section aria-label="Skanna avtal" className="ds-card p-4 space-y-3">
    <div className="flex items-start gap-3 justify-between">
      <div>
        <h3 className="font-semibold">Skanna avtal</h3>
        <p className="text-sm" style={{ color: 'var(--ds-muted)' }}>Fastighet: {property.name}{property.objectNo ? ` · ${property.objectNo}` : ''}</p>
      </div>
      <IconActionButton action="close" type="button" className="ds-icon-btn ds-btn-secondary" title="Stäng avtalsskanning" aria-label="Stäng avtalsskanning" onClick={onClose} disabled={busy}><X size={16} aria-hidden="true" /></IconActionButton>
    </div>
    <div className="grid gap-3 md:grid-cols-2 text-sm">
      <label className="grid gap-1">
        Titel utan personuppgifter
        <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} disabled={Boolean(source)} placeholder="Till exempel Hyresavtal 2027" className="rounded border px-3 py-2" />
      </label>
      <label className="grid gap-1">
        Verksamhet (valfritt)
        <select value={occupancyId} onChange={(event) => setOccupancyId(event.target.value)} disabled={Boolean(source)} className="rounded border px-3 py-2">
          <option value="">Gäller hela fastigheten</option>
          {propertyOccupancies.map((occupancy) => <option value={occupancy.id} key={occupancy.id}>{occupancy.name}</option>)}
        </select>
      </label>
    </div>
    {!source && <label className="flex flex-wrap items-center gap-2 text-sm">
      <FileUp size={16} aria-hidden="true" />
      Välj inskannad PDF
      <input type="file" accept=".pdf,application/pdf" disabled={!title.trim() || sameTitle}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (!file) return;
          if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
            setError('Välj en inskannad PDF.');
            return;
          }
          setError('');
          setSource(file);
        }} />
    </label>}
    {sameTitle && <p role="status" className="text-sm">Det finns redan ett gällande hyresavtal med den titeln. Välj en annan titel.</p>}
    {error && <p role="alert" className="text-sm" style={{ color: 'var(--ds-danger)' }}>{error}</p>}
    {source && <>
      <button type="button" className="ds-btn-secondary px-3 py-2 text-sm" disabled={busy} onClick={() => setSource(undefined)}>Byt fil eller uppgifter</button>
      <PdfRedactionPanel file={source} contractContext={{ propertyId: property.id, userId, propertyName: property.name, existingBoundaryAreas: boundaries.filter(row=>row.propertyId===property.id).map(row=>row.area), onSave: approve, onComplete: onSaved }} />
      <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>Den godkända kopian sparas i denna webbläsare. Dokumentposten kopplas till fastigheten. Originalet sparas inte här.</p>
    </>}
  </section>;
}
