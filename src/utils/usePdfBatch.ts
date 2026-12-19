import { useEffect, useRef, useState } from 'react';
import { openPdfForRedaction, exportMaskedPdf } from './pdfRedaction.ts';
import { approvedContractOccupancy } from './approvedContract.ts';
import { canStoreFiles, saveDocFile } from './docFiles.ts';
import {
  analyzeBatchPdf, BATCH_PDF_FILE_BYTES, BATCH_PDF_LIMIT, BATCH_PDF_TOTAL_BYTES,
  type BatchPdfAnalysis, type BatchPdfKind,
} from './pdfBatchAnalysis.ts';
import { scrubTextInRam } from './privacyScrubber.ts';
import type { ReviewedBoundary } from './scannedBoundaries.ts';
import type { Occupancy, Property, PropertyDoc } from '../types/index.ts';

type BatchStatus = 'waiting' | 'reading' | 'ready' | 'review' | 'saved' | 'duplicate' | 'failed';
export type BatchEntry = {
  id: string;
  source?: File;
  // Filnamnet finns bara i vyn inför kontroll, aldrig i dokumentregister eller logg.
  displayName: string;
  status: BatchStatus;
  digest?: string;
  analysis?: BatchPdfAnalysis;
  issue?: string;
};
type Dependencies = {
  properties: Property[];
  occupancies: Occupancy[];
  documents: PropertyDoc[];
  approvedEmails: (propertyId: string) => string[];
  createDoc: (propertyId: string, data: Partial<PropertyDoc>, boundaries: ReviewedBoundary[]) => Promise<void>;
};
type Selection = { propertyId: string; occupancyId?: string; kind: BatchPdfKind | ''; title?: string };
const titleOptions = { maskPersonalIds:true, maskPhones:true, maskEmails:true, maskNames:true, maskBankAccounts:true, allowlistWords:[] };
const toHex = (input: ArrayBuffer) => [...new Uint8Array(input)].map(x => x.toString(16).padStart(2, '0')).join('');

export function usePdfBatch(userScope: string, deps: Dependencies) {
  const [entries, setEntries] = useState<BatchEntry[]>([]);
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState('');
  const [notice, setNotice] = useState('');
  const latest = useRef(deps);
  latest.current = deps;
  const scope = useRef(userScope);
  scope.current = userScope;
  const readTask = useRef<AbortController | undefined>(undefined);
  const saveTask = useRef<AbortController | undefined>(undefined);
  const duplicateHashesRef = useRef(new Set<string>());
  const pendingWrites = useRef(0);

  useEffect(() => {
    setEntries([]);
    setRunning(false);
    setSaving(false);
    setProgress('');
    setNotice('');
    duplicateHashesRef.current.clear();
    return () => {
      readTask.current?.abort();
      saveTask.current?.abort();
      readTask.current = undefined;
      saveTask.current = undefined;
    };
  }, [userScope]);

  const patch = (id: string, values: Partial<BatchEntry>) =>
    setEntries(old => old.map(row => row.id === id ? { ...row, ...values } : row));

  async function start(files: File[]) {
    if (!userScope || readTask.current || saveTask.current || pendingWrites.current || !files.length) return;
    if (files.length > BATCH_PDF_LIMIT || files.reduce((total,file)=>total+file.size,0) > BATCH_PDF_TOTAL_BYTES) {
      setNotice('Välj högst 50 PDF-filer och 300 MB totalt per omgång. Ingen fil har lästs in.');
      return;
    }
    if (!globalThis.crypto?.subtle) {
      setNotice('Använd Fastighetssystem på localhost eller via HTTPS för säker filkontroll.');
      return;
    }
    const controller = new AbortController();
    const currentScope = userScope;
    const valid = () => readTask.current === controller && scope.current === currentScope;
    readTask.current = controller;
    setRunning(true);
    setNotice('');
    const list: BatchEntry[] = files.map(file => ({
      id: crypto.randomUUID(), source: file, displayName: file.name, status: 'waiting',
    }));
    setEntries(list);
    const seen = new Set(duplicateHashesRef.current);
    const { signal } = controller;
    let closeOcr: (() => void) | undefined;
    try {
      const { makeLocalPdfOcr } = await import('./localPdfOcr.ts');
      let ocr = makeLocalPdfOcr(signal);
      closeOcr = () => ocr.close();
      signal.addEventListener('abort', closeOcr, { once: true });
      for (let index = 0; index < list.length; index += 1) {
        const row = list[index];
        const source = row.source!;
        signal.throwIfAborted();
        if (!valid()) return;
        patch(row.id, { status: 'reading' });
        try {
          if (source.size > BATCH_PDF_FILE_BYTES) throw new Error('Dela PDF-filen i delar på högst 24 MB.');
          if (await source.slice(0, 5).text() !== '%PDF-') throw new Error('Filen är inte en läsbar PDF.');
          const digest = toHex(await crypto.subtle.digest('SHA-256', await source.arrayBuffer()));
          signal.throwIfAborted();
          if (seen.has(digest) || latest.current.documents.some(d => d.batchSourceDigest === digest)) {
            if (valid()) patch(row.id, { status: 'duplicate', source: undefined, issue: 'Samma PDF finns redan i kön eller i Fastighetssystem.' });
            continue;
          }
          setProgress(`Fil ${index + 1} av ${list.length}`);
          const input = await openPdfForRedaction(source, {
            signal, includeBoundaryRuns: true, keepNativeRuns: true, scan: ocr.scan,
            progress: (page, total) => {
              if (valid()) setProgress(`Fil ${index + 1} av ${list.length} · sida ${page} av ${total}`);
            },
          });
          try {
            signal.throwIfAborted();
            const analysis = analyzeBatchPdf(input.pages, latest.current.properties, latest.current.approvedEmails);
            seen.add(digest);
            if (valid()) patch(row.id, {
              analysis, digest,
              status: analysis.routeIssue || analysis.pages.some(p => p.issues.length) ? 'review' : 'ready',
            });
          } finally { await input.close().catch(() => undefined); }
        } catch (error) {
          if (signal.aborted) break;
          if (valid()) patch(row.id, {
            status: 'failed',
            source: undefined,
            issue: error instanceof Error && /^(Dela PDF|Filen är|Välj en PDF)/.test(error.message)
              ? error.message : 'PDF eller OCR kunde inte läsas. Ingen kopia har sparats.',
          });
          ocr.close();
          ocr = makeLocalPdfOcr(signal);
        }
      }
    } catch {
      if (valid() && !signal.aborted) setNotice('PDF-batchen gick inte att starta.');
    } finally {
      closeOcr?.();
      if (valid()) {
        readTask.current = undefined;
        setEntries(old => old.map(row => ['waiting', 'reading'].includes(row.status)
          ? { ...row, source: undefined, status: 'failed', issue: signal.aborted ? 'Avbruten.' : 'Inte läst.' } : row));
        setRunning(false);
        setProgress('');
      }
    }
  }

  async function saveMasked(row: BatchEntry, selection: Selection, file: File, boundaries: ReviewedBoundary[] = [], signal?: AbortSignal) {
    const currentScope = userScope;
    const ensureAllowed = () => {
      signal?.throwIfAborted();
      if (!currentScope || scope.current !== currentScope) throw new Error('Användaren har bytts. Inget mer sparas.');
    };
    ensureAllowed();
    if (!canStoreFiles()) throw new Error('Webbläsaren kan inte spara kopian lokalt.');
    const { propertyId, kind } = selection;
    if (!latest.current.properties.some(p => p.id === propertyId && !p.archived) || !kind) {
      throw new Error('Välj en aktiv fastighet och en dokumenttyp.');
    }
    if (!row.digest || latest.current.documents.some(d => d.batchSourceDigest === row.digest)) throw new Error('PDF-filen finns redan i Fastighetssystem.');
    const occupancyId = approvedContractOccupancy(propertyId, selection.occupancyId, latest.current.occupancies);
    const title = selection.title?.trim() || `${kind} · ${row.digest.slice(0, 10)}`;
    if (title.length > 120 || scrubTextInRam(title, titleOptions).totalMasked > 0) throw new Error('Skriv en kort titel utan personuppgifter.');
    if (latest.current.documents.some(d => d.propertyId === propertyId && !d.archived && d.kind === kind && d.title.trim().toLocaleLowerCase('sv-SE') === title.toLocaleLowerCase('sv-SE'))) {
      throw new Error('Det finns redan ett dokument med den titeln. Välj en annan titel.');
    }
    if (file.type !== 'application/pdf' || file.size > 50 * 1024 * 1024 || await file.slice(0, 5).text() !== '%PDF-') {
      throw new Error('Den maskerade PDF-kopian måste vara en giltig PDF på högst 50 MB.');
    }
    ensureAllowed();
    const safeName = `maskerad-${row.digest.slice(0, 10)}.pdf`;
    const fileId = await saveDocFile(new File([file], safeName, { type: 'application/pdf' }));
    ensureAllowed();
    await latest.current.createDoc(propertyId, {
      title, kind, occupancyId, batchSourceDigest: row.digest,
      level: 'Lokal', version: '1.0', fileId, fileName: safeName, fileType: file.type, fileSize: file.size, current: true,
    }, boundaries);
    if (scope.current === currentScope) {
      duplicateHashesRef.current.add(row.digest);
      patch(row.id, { status: 'saved', source: undefined, issue: undefined });
    }
  }

  async function saveReady() {
    if (!userScope || readTask.current || saveTask.current || pendingWrites.current) return;
    const ready = entries.filter(row => row.status === 'ready' && row.analysis && row.source);
    if (!ready.length) return;
    const controller = new AbortController();
    const currentScope = userScope;
    const { signal } = controller;
    saveTask.current = controller;
    setSaving(true);
    setNotice('');
    try {
      for (const [index,row] of ready.entries()) {
        signal.throwIfAborted();
        if (scope.current !== currentScope) return;
        setProgress(`Sparar ${index + 1} av ${ready.length}…`);
        try {
          const analysis = row.analysis!;
          const input = await openPdfForRedaction(row.source!, { signal });
          try {
            const result = await exportMaskedPdf(input, p => analysis.pages[p.number - 1]?.masks ?? [], undefined, signal);
            await saveMasked(row, analysis, new File([result], 'maskerad-kopia.pdf', { type:'application/pdf' }), [], signal);
          } finally { await input.close().catch(() => undefined); }
        } catch (error) {
          if (signal.aborted || scope.current !== currentScope) return;
          patch(row.id, { status: 'review', issue: error instanceof Error ? error.message : 'Kopian kunde inte sparas.' });
        }
      }
    } catch {
      if (scope.current === currentScope && !signal.aborted) setNotice('De färdiga kopiorna kunde inte sparas.');
    } finally {
      if (saveTask.current === controller) {
        saveTask.current = undefined;
        setSaving(false);
        setProgress('');
      }
    }
  }

  return {
    entries, running, saving, progress, notice,
    start,
    cancel: () => { readTask.current?.abort(); saveTask.current?.abort(); },
    clear: () => { if (!readTask.current && !saveTask.current && !pendingWrites.current) { setEntries([]); setNotice(''); } },
    saveReady,
    async saveReviewed(row: BatchEntry, selection: Selection, file: File, rows: ReviewedBoundary[]) {
      if (readTask.current || saveTask.current || pendingWrites.current) throw new Error('En annan batchåtgärd pågår.');
      pendingWrites.current += 1;
      try { await saveMasked(row, selection, file, rows); }
      finally { pendingWrites.current -= 1; }
    },
  };
}

export type PdfBatch = ReturnType<typeof usePdfBatch>;
