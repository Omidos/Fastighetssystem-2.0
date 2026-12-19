import { AnnotationMode, getDocument, GlobalWorkerOptions, Util } from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { jsPDF } from 'jspdf';
import { clipMask, suggestPdfMasks } from './pdfMaskGeometry.ts';
import type { PdfMask, PdfRun } from './pdfMaskGeometry.ts';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type PageMasks = { number: number; width: number; height: number; masks: PdfMask[]; matches: number; hasText: boolean; lines?: PdfRun[][]; nativeLines?: PdfRun[][]; ocrConfidence?: number };
export type RedactionDocument = { doc: PDFDocumentProxy; pages: PageMasks[]; close: () => Promise<void> };
type CanvasFactory = () => HTMLCanvasElement;
const maxFileBytes = 24 * 1024 * 1024;
const maxPages = 40;

export async function inspectPdfPage(page: PDFPageProxy, includeBoundaryRuns = false): Promise<PageMasks> {
  const { width, height, transform } = page.getViewport({ scale: 1 });
  if (!(width > 0 && height > 0)) throw new Error('En PDF-sida har ogiltiga mått.');
  const content = await page.getTextContent();
  const lines: PdfRun[][] = [];
  let line: PdfRun[] = [];
  let previous: { x: number; y: number; ux: number; uy: number; width: number; em: number } | undefined;
  let hasText = false;
  function split() {
    if (line.length) lines.push(line);
    line = [];
    previous = undefined;
  }
  for (const item of content.items) {
    if (!('str' in item)) continue;
    const run = item as TextItem;
    if (run.str.trim()) {
      hasText = true;
      const m = Util.transform(transform, run.transform);
      const x = m[4], y = m[5], scale = Math.hypot(m[0], m[1]), em = Math.max(run.height, Math.hypot(m[2], m[3]), 1);
      const ux = scale ? m[0] / scale : 1, uy = scale ? m[1] / scale : 0;
      const w = Math.max(run.width, em * 0.3);
      if (previous) {
        const dx = x - previous.x, dy = y - previous.y;
        const along = dx * ux + dy * uy, across = -dx * uy + dy * ux;
        if (previous.ux * ux + previous.uy * uy < 0.99 || Math.abs(across) > Math.max(2, em * 0.4) ||
            along < -2 || along - previous.width > Math.max(12, em * 1.8)) split();
      }
      const corners = [-2, w + 2].flatMap((a) => [-em * 1.12 - 2, em * 0.35 + 2].map((b) =>
        [x + a * ux - b * uy, y + a * uy + b * ux]
      ));
      const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
      line.push({ text: run.str, box: clipMask(Math.min(...xs) / width, Math.min(...ys) / height, Math.max(...xs) / width, Math.max(...ys) / height) });
      previous = { x, y, ux, uy, width: w, em };
    }
    if (run.hasEOL) split();
  }
  split();
  return { number: page.pageNumber, width, height, hasText, ...suggestPdfMasks(lines), ...(includeBoundaryRuns ? {lines} : {}) };
}

type ScanOptions = {
  scan?: (canvas: HTMLCanvasElement, includeBoundaryRuns?: boolean) => Promise<{ masks: PdfMask[]; matches: number; lines?: PdfRun[][]; confidence?: number }>;
  includeBoundaryRuns?: boolean;
  keepNativeRuns?: boolean;
  progress?: (current: number, total: number) => void;
  signal?: AbortSignal;
  canvasFactory?: CanvasFactory;
};
function overlapsEnough(box: PdfMask, existing: PdfMask) {
  const width = Math.max(0, Math.min(box.x + box.width, existing.x + existing.width) - Math.max(box.x, existing.x));
  const height = Math.max(0, Math.min(box.y + box.height, existing.y + existing.height) - Math.max(box.y, existing.y));
  return width * height >= box.width * box.height * 0.94;
}

export async function openPdfForRedaction(file: File, options: ScanOptions = {}): Promise<RedactionDocument> {
  if (file.size > maxFileBytes) throw new Error('PDF-filen är för stor. Dela den i delar på högst 24 MB.');
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    enableXfa: false, useWasm: false, useSystemFonts: true, useWorkerFetch: false, stopAtErrors: true,
  });
  const cancel = () => { void task.destroy().catch(() => undefined); };
  options.signal?.addEventListener('abort', cancel, { once: true });
  const close = () => {
    options.signal?.removeEventListener('abort', cancel);
    return task.destroy();
  };
  try {
    options.signal?.throwIfAborted();
    const doc = await task.promise;
    if (!doc.numPages || doc.numPages > maxPages) throw new Error('Välj en PDF med högst 40 sidor.');
    const pages: PageMasks[] = [];
    for (let number = 1; number <= doc.numPages; number++) {
      options.signal?.throwIfAborted();
      options.progress?.(number, doc.numPages);
      const page = await inspectPdfPage(await doc.getPage(number), options.includeBoundaryRuns);
      // OCR every page, including mixed pages with a header in text and a scanned body.
      if (options.scan) {
        const canvas = (options.canvasFactory ?? (() => document.createElement('canvas')))();
        try {
          if (options.keepNativeRuns) page.nativeLines = page.lines;
          await drawPdfPage(doc, page, canvas, [], 3);
          const recognized = await options.scan(canvas, options.includeBoundaryRuns);
          page.ocrConfidence = recognized.confidence;
          // Prefer the positioned OCR of the rendered page, including mixed pages.
          if (options.includeBoundaryRuns && recognized.lines?.some(line=>line.length)) page.lines = recognized.lines;
          const extra = recognized.masks.filter((box) => !page.masks.some((existing) => overlapsEnough(box, existing)));
          page.masks.push(...extra);
          if (extra.length) page.matches += recognized.matches;
        } finally { canvas.width = 0; canvas.height = 0; }
      }
      pages.push(page);
    }
    return { doc, pages, close };
  } catch (error) {
    await close().catch(() => undefined);
    throw error;
  }
}

export async function drawPdfPage(doc: PDFDocumentProxy, meta: PageMasks, canvas: HTMLCanvasElement, masks: PdfMask[] = [], desiredScale = 2) {
  const page = await doc.getPage(meta.number);
  // Cap memory by side and area; the same scale is used in preview and export.
  const scale = Math.min(desiredScale, 3200 / Math.max(meta.width, meta.height), Math.sqrt(6_000_000 / (meta.width * meta.height)));
  const viewport = page.getViewport({ scale });
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Webbläsaren kan inte rita PDF-sidan.');
  await page.render({ canvas, canvasContext: ctx, viewport, annotationMode: AnnotationMode.DISABLE, background: '#ffffff' }).promise;
  // Destructive pixel fill on the new canvas. Only the resulting PNG, not page objects,
  // links, annotations, layers, original text, metadata or attachments, goes to jsPDF.
  ctx.fillStyle = '#ffffff';
  for (const m of masks) {
    const x = Math.floor(m.x * viewport.width), y = Math.floor(m.y * viewport.height);
    const endX = Math.ceil((m.x + m.width) * viewport.width), endY = Math.ceil((m.y + m.height) * viewport.height);
    ctx.fillRect(x, y, endX - x, endY - y);
  }
  page.cleanup();
}

export async function exportMaskedPdf(
  input: RedactionDocument, pageMasks: (page: PageMasks) => PdfMask[],
  canvasFactory: CanvasFactory = () => document.createElement('canvas'),
  signal?: AbortSignal,
): Promise<ArrayBuffer> {
  let output: jsPDF | undefined;
  for (const page of input.pages) {
    signal?.throwIfAborted();
    const canvas = canvasFactory();
    try {
      await drawPdfPage(input.doc, page, canvas, pageMasks(page));
      signal?.throwIfAborted();
      const options = { orientation: page.width > page.height ? 'landscape' as const : 'portrait' as const, size: [page.width, page.height] };
      if (!output) output = new jsPDF({ unit: 'pt', format: options.size, orientation: options.orientation, compress: true });
      else output.addPage(options.size, options.orientation);
      output.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, page.width, page.height, undefined, 'FAST');
    } finally { canvas.width = 0; canvas.height = 0; }
  }
  if (!output) throw new Error('PDF-filen hade inga sidor.');
  return output.output('arraybuffer');
}
