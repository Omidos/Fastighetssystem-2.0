import { IconActionButton } from './IconActionButton';
import { useMemo, useRef, useState } from 'react';
import { ArrowDownToLine, Files, X } from 'lucide-react';
import type { BoundaryRule, Occupancy, Property } from '../types/index.ts';
import { BATCH_PDF_KINDS, BATCH_PDF_LIMIT, type BatchPdfKind } from '../utils/pdfBatchAnalysis.ts';
import type { BatchEntry, PdfBatch } from '../utils/usePdfBatch.ts';
import { PdfRedactionPanel } from './PdfRedactionPanel.tsx';

export function PdfBatchPanel({ batch, properties, occupancies, boundaries, userId }: {
  batch: PdfBatch;
  properties: Property[];
  occupancies: Occupancy[];
  boundaries: BoundaryRule[];
  userId: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState('');
  const [onlyReview, setOnlyReview] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [approveReady, setApproveReady] = useState(false);
  const counts = {
    ready: batch.entries.filter(item => item.status === 'ready').length,
    review: batch.entries.filter(item => item.status === 'review').length,
    saved: batch.entries.filter(item => item.status === 'saved').length,
    failed: batch.entries.filter(item => item.status === 'failed' || item.status === 'duplicate').length,
  };
  const unsavedCount = counts.ready + counts.review;
  const clearQueue = () => {
    setApproveReady(false);
    setConfirmClear(false);
    batch.clear();
  };
  const reviewing = batch.entries.find(item => item.id === selected && item.status === 'review');
  const idle = !batch.running && !batch.saving;
  const list = onlyReview && idle
    ? batch.entries.filter(item => item.status === 'review' || item.status === 'failed' || item.status === 'duplicate')
    : batch.entries;
  const available = useMemo(() => properties.filter(p=>!p.archived).sort((a,b)=>a.name.localeCompare(b.name,'sv')), [properties]);
  const statusLabels = {
    waiting:'Väntar', reading:'Läser', ready:'Klar att koppla', review:'Granska', saved:'Kopplad', failed:'Kunde inte läsas', duplicate:'Dubblett',
  };

  return (
    <section aria-label="PDF-batch" className="ds-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-sm font-semibold"><Files className="h-4 w-4" aria-hidden="true" /> PDF-batch</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input ref={input} type="file" accept=".pdf,application/pdf" multiple hidden
            onChange={event => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              if (files.length && idle) {
                setSelected('');
                setApproveReady(false);
                setOnlyReview(true);
                void batch.start(files);
              }
            }} />
          {idle && batch.entries.length === 0 && (
            <button type="button" className="ds-btn-secondary" onClick={()=>input.current?.click()}>Välj PDF-filer</button>
          )}
          {!idle && <button type="button" className="ds-btn-secondary" onClick={batch.cancel}>Avbryt batch</button>}
          {idle && batch.entries.length > 0 && !reviewing && !confirmClear && (
            <button type="button" className="ds-btn-secondary" onClick={() => {
              if (unsavedCount) {
                setApproveReady(false);
                setConfirmClear(true);
              } else clearQueue();
            }}>Töm kö</button>
          )}
        </div>
      </div>
      <p className="text-xs text-[var(--ds-muted)]">Högst {BATCH_PDF_LIMIT} filer åt gången. Du kan byta sida i Fastighetssystem medan kön arbetar. Låt webbläsarfliken vara öppen.</p>
      {confirmClear && idle && <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--ds-border)] p-3">
        <p role="status" className="text-xs">Töm kön? {unsavedCount} osparade i kön tas bort. Redan kopplade dokument påverkas inte.</p>
        <button type="button" className="ds-btn-secondary" onClick={() => setConfirmClear(false)}>Behåll kön</button>
        <button type="button" className="ds-btn-secondary" onClick={clearQueue}>Töm ändå</button>
      </div>}
      {batch.notice && <p role="alert" className="text-sm">{batch.notice}</p>}
      {batch.progress && <p role="status" className="text-sm">{batch.progress}</p>}
      {batch.entries.length > 0 && <>
        <p className="text-xs text-[var(--ds-muted)]" aria-live="polite">
          {counts.ready} klara · {counts.review} behöver granskas · {counts.saved} kopplade · {counts.failed} överhoppade
        </p>
        {idle && counts.ready > 0 && !reviewing && !confirmClear && <div className="flex flex-wrap items-center gap-2">
          {!approveReady ?
            <IconActionButton action="link" type="button" className="ds-btn-primary" onClick={()=>setApproveReady(true)}>
              <ArrowDownToLine className="h-4 w-4" aria-hidden="true" /> Koppla klara ({counts.ready})
            </IconActionButton>
            : <>
              <span className="text-xs text-[var(--ds-muted)]">Spara de klara maskerade kopiorna på föreslagen fastighet? Osäkra filer lämnas kvar i kön.</span>
              <button type="button" className="ds-btn-secondary" onClick={()=>setApproveReady(false)}>Avbryt</button>
              <button type="button" className="ds-btn-primary" onClick={()=>{setApproveReady(false); void batch.saveReady();}}>Spara klara kopior</button>
            </>}
        </div>}
        {idle && counts.ready > 0 && <p className="text-xs text-[var(--ds-muted)]">
          Klar betyder att inga osäkra träffar hittades. Automatisk läsning kan ändå missa uppgifter.
        </p>}
        <label className="flex items-center gap-2 text-xs">
          <input type="checkbox" checked={onlyReview} onChange={e=>setOnlyReview(e.target.checked)} />
          Visa bara granskning och överhoppade
        </label>
        {list.length > 0 && <ul className="divide-y divide-[var(--ds-border-soft)]">
          {list.map(item => {
            const property = available.find(p=>p.id === item.analysis?.propertyId);
            const issueCount = item.analysis?.pages.filter(p=>p.issues.length).length ?? 0;
            return <li key={item.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-xs">
              <div className="min-w-0">
                <p className="break-all font-medium">{item.displayName}</p>
                <p className="text-[var(--ds-muted)]">
                  {[statusLabels[item.status], item.analysis?.kind, property?.name, issueCount ? `${issueCount} markerade sidor` : '', item.issue].filter(Boolean).join(' · ')}
                </p>
              </div>
              {item.status === 'review' && idle && !confirmClear && (
                <button type="button" className="ds-btn-secondary" onClick={()=>{setApproveReady(false);setSelected(item.id);}}>Granska</button>
              )}
            </li>;
          })}
        </ul>}
        {reviewing && <BatchReview key={reviewing.id} row={reviewing} properties={available} occupancies={occupancies}
          boundaries={boundaries} userId={userId} onClose={()=>setSelected('')}
          onSave={batch.saveReviewed} />}
        <p className="text-xs text-[var(--ds-muted)]">PDF-kopiorna finns bara i den här webbläsaren och ingår inte i JSON-backupen. Originalen ändras inte. Textlager, formulär och digitala signaturer följer inte med.</p>
      </>}
    </section>
  );
}

function BatchReview({ row, properties, occupancies, boundaries, userId, onClose, onSave }: {
  row: BatchEntry;
  properties: Property[];
  occupancies: Occupancy[];
  boundaries: BoundaryRule[];
  userId: string;
  onClose: () => void;
  onSave: PdfBatch['saveReviewed'];
}) {
  const [propertyId, setPropertyId] = useState(row.analysis?.propertyId ?? '');
  const [occupancyId, setOccupancyId] = useState('');
  const [kind, setKind] = useState<BatchPdfKind | ''>(row.analysis?.kind ?? '');
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const property = properties.find(p=>p.id === propertyId);
  const isBoundarySource = kind === 'Hyresavtal' || kind === 'Gränsdragningslista';
  const review = useMemo(() => {
    const flagged = (row.analysis?.pages ?? []).filter(p=>p.issues.length).map(p=>p.number);
    const required = row.analysis?.routeIssue ? [...new Set([1, ...flagged])] : flagged;
    return {
      requiredPages: required.length ? required : [1],
      masks: Object.fromEntries((row.analysis?.pages ?? []).map(page=>[page.number, page.masks])),
      boundaryRows: isBoundarySource ? row.analysis?.boundaryRows ?? [] : [],
      supportsBoundaries: isBoundarySource,
    };
  }, [row.analysis, isBoundarySource]);

  return (
    <div className="space-y-3 rounded-lg border border-[var(--ds-border)] p-3" aria-label="Granska valt dokument">
      <div className="flex items-start justify-between gap-2">
        <h3 className="break-all text-sm font-semibold">{row.displayName}</h3>
        <IconActionButton action="close" type="button" className="ds-icon-btn ds-btn-secondary" title="Stäng granskning" aria-label="Stäng granskning" disabled={saving} onClick={onClose}><X size={16} aria-hidden="true" /></IconActionButton>
      </div>
      {row.analysis?.routeIssue && <p className="text-xs text-[var(--ds-muted)]">{row.analysis.routeIssue}</p>}
      {(row.analysis?.pages ?? []).some(page=>page.issues.length) && <details className="text-xs">
        <summary className="cursor-pointer">Varför markerades sidorna?</summary>
        <ul className="ml-4 list-disc pt-1">
          {row.analysis!.pages.filter(p=>p.issues.length).map(page => <li key={page.number}>Sida {page.number}: {page.issues.join(' ')}</li>)}
        </ul>
      </details>}
      <div className="grid gap-2 text-xs sm:grid-cols-2">
        <label>Fastighet
          <select className="ds-input mt-1" value={propertyId} disabled={editing} onChange={e=>{setPropertyId(e.target.value);setOccupancyId('');}}>
            <option value="">Välj fastighet</option>
            {properties.map(p=><option key={p.id} value={p.id}>{p.name}{p.objectNo ? ` · ${p.objectNo}` : ''}</option>)}
          </select>
        </label>
        <label>Dokumenttyp
          <select className="ds-input mt-1" value={kind} disabled={editing} onChange={e=>setKind(e.target.value as BatchPdfKind | '')}>
            <option value="">Välj dokumenttyp</option>
            {BATCH_PDF_KINDS.map(k=><option key={k}>{k}</option>)}
          </select>
        </label>
        <label>Verksamhet (valfritt)
          <select className="ds-input mt-1" value={occupancyId} disabled={editing || !propertyId} onChange={e=>setOccupancyId(e.target.value)}>
            <option value="">Hela fastigheten</option>
            {occupancies.filter(o=>o.propertyId===propertyId && !o.archived).map(o=><option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        </label>
        <label>Titel utan personuppgifter (valfritt)
          <input className="ds-input mt-1" maxLength={120} value={title} disabled={editing} onChange={e=>setTitle(e.target.value)} />
        </label>
      </div>
      {!editing && <IconActionButton action="open" type="button" className="ds-btn-primary" disabled={!property || !kind || !row.source} onClick={()=>setEditing(true)}>Öppna markerade sidor</IconActionButton>}
      {editing && property && row.source && <>
        <button type="button" className="ds-btn-secondary" disabled={saving} onClick={()=>setEditing(false)}>Byt dokumentuppgifter</button>
        <PdfRedactionPanel file={row.source} batchReview={review} contractContext={{
          propertyId, propertyName: property.name, userId,
          existingBoundaryAreas: boundaries.filter(b=>b.propertyId === propertyId).map(b=>b.area),
          async onSave(file, approved) {
            setSaving(true);
            try { await onSave(row, { propertyId, occupancyId, kind, title }, file, approved); }
            finally { setSaving(false); }
          },
          onComplete: onClose,
        }} />
      </>}
    </div>
  );
}
