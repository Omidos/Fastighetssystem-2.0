import { IconActionButton } from './IconActionButton';
import React, { useEffect, useRef, useState } from 'react';
import { ArrowDownToLine, ChevronLeft, ChevronRight } from 'lucide-react';
import { drawPdfPage, exportMaskedPdf, openPdfForRedaction } from '../utils/pdfRedaction.ts';
import type { RedactionDocument } from '../utils/pdfRedaction.ts';
import { clipMask } from '../utils/pdfMaskGeometry.ts';
import type { PdfMask } from '../utils/pdfMaskGeometry.ts';
import { proposeScannedBoundaries, SCAN_PARTIES } from '../utils/scannedBoundaries.ts';
import type { BoundaryProposal, ReviewedBoundary } from '../utils/scannedBoundaries.ts';
import { RESP_AREAS } from '../utils/fastighetDomain.ts';

import { pdfTemplateSlots, readPdfTemplateMasks, storePdfTemplateMasks } from '../utils/pdfTemplateMasks.ts';

type Point = { x: number; y: number };

export type PdfContractContext = {
  propertyId: string;
  userId: string;
  propertyName?: string;
  existingBoundaryAreas: string[];
  onSave: (pdf: File, boundaries: ReviewedBoundary[]) => Promise<void>;
  onComplete?: () => void;
};

export type BatchRedactionReview = {
  requiredPages: number[];
  masks: Readonly<Record<number, PdfMask[]>>;
  boundaryRows: BoundaryProposal[];
  supportsBoundaries: boolean;
};

export function PdfRedactionPanel({ file, contractContext, batchReview }: {
  file: File;
  contractContext?: PdfContractContext;
  batchReview?: BatchRedactionReview;
}) {
  const [input, setInput] = useState<RedactionDocument>();
  const [pageIndex, setPageIndex] = useState(0);
  const [visited, setVisited] = useState<Set<number>>(() => new Set());
  const [manual, setManual] = useState<Record<number, PdfMask[]>>({});
  const [templateSlot, setTemplateSlot] = useState(0);
  const [remember, setRemember] = useState(false);
  const [loadedTemplate, setLoadedTemplate] = useState(false);
  const [ready, setReady] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedContract, setSavedContract] = useState(false);
  const [error, setError] = useState('');
  const [box, setBox] = useState<PdfMask>();
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const [skipped, setSkipped] = useState<Record<number, number[]>>({});
  const [progress, setProgress] = useState('');
  const [boundaryRows,setBoundaryRows] = useState<(BoundaryProposal & {included:boolean})[]>([]);
  const [manualArea,setManualArea] = useState('');
  const already = new Set((contractContext?.existingBoundaryAreas ?? []).map(a=>a.trim().toLocaleLowerCase('sv-SE')));
  const boundaryIsExisting = (area:string) => already.has(area.toLocaleLowerCase('sv-SE'));
  const canvas = useRef<HTMLCanvasElement>(null);
  const start = useRef<Point | undefined>(undefined);
  const activeDocument = useRef<AbortSignal>(undefined);

  useEffect(() => {
    const abort = new AbortController();
    let opened: RedactionDocument | undefined;
    let closeOcr: (() => void) | undefined;
    activeDocument.current = abort.signal;
    setBusy(false);
    setSavedContract(false);
    setInput(undefined);
    setReady(false);
    setVisited(new Set());
    setManual({});
    setSkipped({});
    setSaveError('');
    setTemplateSlot(0);
    setRemember(false);
    setLoadedTemplate(false);
    setPageIndex(batchReview?.requiredPages.length ? batchReview.requiredPages[0] - 1 : 0);
    setReviewed(false);
    setError('');
    setNotice('');
    setBoundaryRows([]);
    setManualArea('');
    setProgress('Förbereder lokal textigenkänning…');
    void (async () => {
      const makeOcr = batchReview ? undefined : (await import('../utils/localPdfOcr.ts')).makeLocalPdfOcr;
      if (abort.signal.aborted) return;
      const ocr = makeOcr?.(abort.signal);
      closeOcr = ocr?.close;
      try {
        const value = await openPdfForRedaction(file, {
          scan: ocr?.scan,
          includeBoundaryRuns: Boolean(contractContext && !batchReview),
          signal: abort.signal,
          progress: (current, total) => setProgress(`OCR: granskar sida ${current} av ${total}…`),
        });
        if (abort.signal.aborted) void value.close().catch(() => undefined);
        else {
          opened = value;
          if (batchReview) {
            for (const page of value.pages) page.masks = [...(batchReview.masks[page.number] ?? [])];
            setBoundaryRows(batchReview.boundaryRows.map(row=>({...row,included:false})));
          } else if (contractContext) {
            setBoundaryRows(proposeScannedBoundaries(value.pages).map(row=>({...row,included:false})));
          }
          // No OCR text is kept in application state after deriving the proposals.
          for (const page of value.pages) delete page.lines;
          setInput(value);
        }
      } finally { closeOcr?.(); }
    })().catch(() => {
      if (!abort.signal.aborted) setError('PDF eller lokal OCR gick inte att läsa. Försök igen med en olåst PDF på högst 40 sidor och 24 MB. Ingen kopia har sparats.');
    });
    return () => {
      abort.abort();
      closeOcr?.();
      if (opened) void opened.close().catch(() => undefined);
    };
  }, [file, contractContext?.userId, contractContext?.propertyId, batchReview]);

  const page = input?.pages[pageIndex];
  const manualMasks = manual[pageIndex] ?? [];
  const suggestions = page?.masks ?? [];
  const automatic = suggestions.filter((_, i) => !skipped[pageIndex]?.includes(i));

  useEffect(() => {
    if (!input || !page) return;
    let current = true;
    setReady(false);
    setError('');
    // Never draw two pages into the same live canvas if a render takes longer than navigation.
    const temp = document.createElement('canvas');
    void drawPdfPage(input.doc, page, temp).then(() => {
      if (!current || !canvas.current) return;
      const target = canvas.current;
      target.width = temp.width;
      target.height = temp.height;
      target.getContext('2d')?.drawImage(temp, 0, 0);
      setVisited((seen) => new Set(seen).add(pageIndex));
      setReady(true);
    }).catch(() => {
      if (current) setError('Sidan kunde inte visas. Ingen PDF kan sparas innan alla sidor kan granskas.');
    }).finally(() => { temp.width = 0; temp.height = 0; });
    return () => { current = false; };
  }, [input, page, pageIndex]);

  const pointer = ({ currentTarget, clientX, clientY }: React.PointerEvent<SVGSVGElement>): Point => {
    const rect = currentTarget.getBoundingClientRect();
    return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height };
  };
  const maskAt = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!start.current) return;
    const end = pointer(event);
    return clipMask(start.current.x, start.current.y, end.x, end.y);
  };
  const total = input?.pages.reduce((n, item) => n + item.masks.filter((_, i) => !skipped[item.number - 1]?.includes(i)).length, 0) ?? 0;
  const totalManual = Object.values(manual).reduce((n, masks) => n + masks.length, 0);
  const requiredVisited = batchReview
    ? batchReview.requiredPages.every(number => visited.has(number - 1))
    : visited.size === input?.pages.length;
  const canReview = Boolean(input && requiredVisited && (contractContext || total || totalManual) && !error);

  function chooseTemplate(slot: number) {
    if (!input || !contractContext) return;
    const keepManual = !templateSlot && totalManual > 0;
    setTemplateSlot(slot);
    setReviewed(false);
    setRemember(false);
    if (keepManual) return;
    setManual({});
    setLoadedTemplate(false);
    try {
      const suggested = readPdfTemplateMasks(window.localStorage, contractContext.userId, contractContext.propertyId, slot, input.pages);
      if (suggested) {
        setManual(suggested);
        setLoadedTemplate(true);
      }
    } catch { /* PDF review still works without local browser storage. */ }
  }

  function rememberApprovedTemplate() {
    if (!remember || !templateSlot || !contractContext || !input) return false;
    try {
      return storePdfTemplateMasks(window.localStorage, contractContext.userId, contractContext.propertyId, templateSlot, input.pages, manual);
    } catch { return false; }
  }

  async function savePdf() {
    if (!input || !canReview || !reviewed || busy || savedContract) return;
    const signal = activeDocument.current;
    const isCurrent = () => signal && !signal.aborted;
    setBusy(true);
    setSaveError('');
    setNotice('');
    try {
      const result = await exportMaskedPdf(input, (p) => [
        ...p.masks.filter((_, i) => !skipped[p.number - 1]?.includes(i)),
        ...(manual[p.number - 1] ?? []),
      ], undefined, signal);
      if (!isCurrent()) return;
      const filename = 'maskerad-kopia.pdf';
      if (contractContext) {
        const approved = boundaryRows.flatMap(row =>
          row.included && row.responsible && !boundaryIsExisting(row.area) ?
            [{area:row.area,responsible:row.responsible,page:row.page}] : []);
        await contractContext.onSave(new File([result], filename, { type: 'application/pdf' }), approved);
        if (isCurrent()) setSavedContract(true);
      } else {
        const url = URL.createObjectURL(new Blob([result], { type: 'application/pdf' }));
        const download = document.createElement('a');
        download.href = url;
        // Do not copy the potentially sensitive source filename or metadata.
        download.download = filename;
        document.body.append(download);
        download.click();
        download.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      }
      if (!isCurrent()) return;
      const remembered = rememberApprovedTemplate();
      setNotice((batchReview ? 'Maskerad kopia sparad på fastigheten.' : contractContext ? 'Maskerad kopia sparad som avtal.' : 'Maskerad PDF-kopia skapad.') + (remember ? (remembered
        ? (totalManual ? ' Korrigeringen har sparats för mallen.' : ' Mallens sparade rutor har tagits bort.')
        : ' Korrigeringen kunde inte sparas för mallen.') : ''));
      if (!remember || remembered) contractContext?.onComplete?.();
    } catch (error) {
      if (isCurrent()) {
        setSaveError(error instanceof Error ? error.message : 'PDF-kopian kunde inte sparas. Originalfilen har inte ändrats.');
        setReviewed(false);
      }
    } finally { if (isCurrent()) setBusy(false); }
  }

  return (
    <section className="ds-card p-4 space-y-3" aria-label={batchReview ? "Granska sidor i PDF-batchen" : "Maskera personnummer i PDF"}>
      <div>
        <h2 className="font-semibold">{batchReview ? "Granska markerade sidor" : "Maskera personnummer i PDF"}</h2>
        <p className="text-sm" style={{ color: 'var(--ds-muted)' }}>
          {batchReview ? 'Öppna de markerade sidorna och dra en vit ruta över sådant som behöver täckas. Du kan även öppna övriga sidor.' : 'Textigenkänningen körs lokalt. Granska alla sidor och dra en vit ruta över sådant som har missats.'}
        </p>
      </div>
      {!input && !error && <p role="status" className="text-sm">{progress}</p>}
      {error && <p role="alert" className="text-sm" style={{ color: 'var(--ds-danger)' }}>{error}</p>}
      {input && page && (
        <>
          {contractContext && !batchReview && <div className="flex items-center flex-wrap gap-2 text-sm">
            <label className="flex items-center gap-2">
              Avtalsmall
              <select className="ds-input" value={templateSlot} disabled={busy || Boolean(templateSlot && totalManual && !loadedTemplate)}
                onChange={(event) => chooseTemplate(Number(event.target.value))}>
                <option value={0}>Ingen mall</option>
                {pdfTemplateSlots.map((slot) => <option key={slot} value={slot}>Mall {slot}</option>)}
              </select>
            </label>
            {loadedTemplate && <>
              <span role="status">Sparade rutor visas som förslag. Kontrollera att avtalet har samma layout.</span>
              <IconActionButton action="delete" type="button" className="ds-btn-secondary px-3 py-2" disabled={busy || !totalManual}
                onClick={() => { setManual({}); setReviewed(false); }}>Ta bort mallrutorna</IconActionButton>
            </>}
            {templateSlot > 0 && <label className="flex gap-2 items-center">
              <input type="checkbox" checked={remember} disabled={busy || (!totalManual && !loadedTemplate)}
                onChange={(event) => setRemember(event.target.checked)} />
              Kom ihåg korrigeringen för den här mallen
            </label>}
          </div>}
          <div className="flex items-center flex-wrap gap-2 text-sm">
            <IconActionButton type="button" className="ds-btn-secondary p-2" title="Föregående sida" aria-label="Föregående sida" disabled={pageIndex === 0 || !ready || busy} onClick={() => { setReady(false); setPageIndex((i) => i - 1); }}><ChevronLeft size={16} aria-hidden="true" /></IconActionButton>
            <span>Sida {pageIndex + 1} av {input.pages.length}</span>
            <IconActionButton type="button" className="ds-btn-secondary p-2" title="Nästa sida" aria-label="Nästa sida" disabled={pageIndex + 1 === input.pages.length || !ready || busy} onClick={() => { setReady(false); setPageIndex((i) => i + 1); }}><ChevronRight size={16} aria-hidden="true" /></IconActionButton>
            {batchReview && batchReview.requiredPages.length > 0 && (
              <label className="flex items-center gap-2">
                Markera sida
                <select className="ds-input" value={batchReview.requiredPages.includes(pageIndex + 1) ? pageIndex + 1 : ''}
                  onChange={event => {
                    const value = Number(event.target.value);
                    if (value > 0 && value !== pageIndex + 1) { setReady(false); setPageIndex(value - 1); }
                  }} disabled={busy || !ready}>
                  <option value="">Välj markerad sida</option>
                  {batchReview.requiredPages.map(number => <option key={number} value={number}>Sida {number}{visited.has(number-1) ? ' (öppnad)' : ''}</option>)}
                </select>
              </label>
            )}
            <span className="ml-auto">Föreslagna rutor på sidan: {automatic.length}</span>
          </div>
          {!page.hasText && <p className="text-sm">Sidan är skannad eller saknar textlager. Kontrollera OCR-rutorna och lägg till det som saknas.</p>}
          <div className="mx-auto max-w-3xl relative" aria-busy={!ready}>
            <canvas ref={canvas} className={`w-full h-auto block border ${ready ? '' : 'invisible'}`} aria-label={`Förhandsvisning, sida ${pageIndex + 1}`} />
            {!ready && !error && <p className="absolute inset-0 p-3" role="status">Visar sidan…</p>}
            {ready && <svg
              viewBox="0 0 1 1" preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full touch-none cursor-crosshair"
              aria-label="Rita manuella täckrutor"
              onPointerDown={(event) => {
                if (busy || event.button !== 0) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                start.current = pointer(event);
                setBox(undefined);
              }}
              onPointerMove={(event) => setBox(maskAt(event))}
              onPointerCancel={() => { setBox(undefined); start.current = undefined; }}
              onPointerUp={(event) => {
                const mask = maskAt(event);
                start.current = undefined;
                setBox(undefined);
                if (mask && mask.width > 0.002 && mask.height > 0.002) {
                  setManual((old) => ({ ...old, [pageIndex]: [...(old[pageIndex] ?? []), mask] }));
                  setReviewed(false);
                }
              }}>
              {[...automatic, ...manualMasks, ...(box ? [box] : [])].map((mask, i) => <rect key={i} {...mask} fill="white" />)}
            </svg>}
          </div>
          {contractContext && suggestions.length > 0 && (
            <details className="text-sm space-y-2">
              <summary className="cursor-pointer">Rätta OCR-förslagen på sidan</summary>
              <p>Avmarkera bara en ruta om den täcker något som ska vara kvar. Kontrollera sidan igen efteråt.</p>
              <div className="flex flex-wrap gap-3">
                {suggestions.map((_, index) => <label key={index} className="inline-flex items-center gap-1">
                  <input type="checkbox" checked={!skipped[pageIndex]?.includes(index)} disabled={busy}
                    onChange={(event) => {
                      const included = event.currentTarget.checked;
                      setSkipped((previous) => {
                        const list = previous[pageIndex] ?? [];
                        return { ...previous, [pageIndex]: included ? list.filter((n) => n !== index) : [...list, index] };
                      });
                      setReviewed(false);
                    }} />
                  Ruta {index + 1}
                </label>)}
              </div>
            </details>
          )}
          {contractContext && (!batchReview || batchReview.supportsBoundaries) && <section aria-label="Granska gränsdragningar" className="ds-card p-3 space-y-2 text-sm">
            <h4 className="font-semibold">Gränsdragningar</h4>
            <p className="text-xs" style={{color:'var(--ds-muted)'}}>
              Kontrollera ansvar mot originalsidan och markera bara rader som får sparas på fastigheten. Befintliga regler skrivs inte över.
            </p>
            {!boundaryRows.length && <p className="text-xs">Inga säkra områden hittades. Lägg till ett område manuellt om avtalet anger ansvar.</p>}
            {boundaryRows.map((row,index)=>{
              const exists = boundaryIsExisting(row.area);
              const update = (patch: Partial<BoundaryProposal & {included:boolean}>) => setBoundaryRows(rows=>rows.map((entry,i)=>i===index?{...entry,...patch}:entry));
              return <div key={row.area} className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-1">
                  <input aria-label={`Spara gränsdragning: ${row.area}`} type="checkbox" checked={!exists && row.included}
                    disabled={busy || exists || !row.responsible} onChange={event=>update({included:event.target.checked})} />
                  <span>{row.area}</span>
                </label>
                {exists ? <span className="text-xs" style={{color:'var(--ds-muted)'}}>Finns redan</span> : <select className="ds-input w-auto text-xs"
                  aria-label={`Ansvarig för ${row.area}`} value={row.responsible} disabled={busy}
                  onChange={event=>update({responsible:event.target.value as BoundaryProposal['responsible'],included:false})}>
                  <option value="">Välj ansvarig</option>
                  {SCAN_PARTIES.map(party=><option key={party}>{party}</option>)}
                </select>}
                <IconActionButton action="preview" type="button" className="ds-btn-secondary text-xs px-2 py-1" disabled={busy}
                  onClick={()=>setPageIndex(row.page-1)}>Visa sida {row.page}</IconActionButton>
              </div>;
            })}
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Lägg till område" className="ds-input w-auto text-xs" value={manualArea} disabled={busy} onChange={e=>setManualArea(e.target.value)}>
                <option value="">Välj område</option>
                {RESP_AREAS.filter(area=>!boundaryIsExisting(area) && !boundaryRows.some(row=>row.area===area)).map(area=><option key={area}>{area}</option>)}
              </select>
              <IconActionButton action="add" type="button" className="ds-btn-secondary px-2 py-1 text-xs" disabled={!manualArea || busy} onClick={()=>{
                if (boundaryIsExisting(manualArea) || boundaryRows.some(row=>row.area===manualArea)) return;
                setBoundaryRows(rows=>[...rows,{area:manualArea, page:pageIndex+1,responsible:'',included:false}]);
                setManualArea('');
              }}>Lägg till från sidan</IconActionButton>
            </div>
          </section>}
          {saveError && <p role="alert" className="text-sm" style={{ color: 'var(--ds-danger)' }}>{saveError}</p>}
          <div className="flex flex-wrap gap-3 items-center">
            <button type="button" className="ds-btn-secondary px-3 py-2 text-sm" disabled={!manualMasks.length || busy} onClick={() => {
              setManual((old) => ({ ...old, [pageIndex]: (old[pageIndex] ?? []).slice(0, -1) }));
              setReviewed(false);
            }}>Ångra senaste rutan</button>
            <label className="flex gap-2 items-center text-sm">
              <input type="checkbox" checked={reviewed} disabled={!canReview || busy} onChange={(event) => setReviewed(event.target.checked)} />
              {batchReview ? 'Jag har granskat de markerade sidorna och kontrollerat maskningen' : 'Jag har granskat alla sidor och täckt uppgifterna som ska bort'}
            </label>
            <IconActionButton action="export" type="button" className="ds-btn-primary inline-flex items-center gap-2 px-3 py-2 text-sm" disabled={!reviewed || !canReview || busy || savedContract} onClick={() => void savePdf()}>
              <ArrowDownToLine size={16} aria-hidden="true" />{busy ? 'Sparar PDF…' : batchReview ? 'Godkänn och koppla maskerad PDF' : contractContext ? 'Godkänn och spara avtal' : 'Spara maskerad PDF'}
            </IconActionButton>
          </div>
          {notice && <p role="status" className="text-sm">{notice}</p>}
          <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
            Kopian behåller sidornas utseende men innehåller bara sidbilder. Textsökning, länkar, formulär och digitala signaturer följer inte med. Originalfilen ändras inte.
          </p>
        </>
      )}
    </section>
  );
}
