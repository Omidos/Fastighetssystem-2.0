import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createWorker, OEM, PSM } from 'tesseract.js';
import { createCanvas } from '@napi-rs/canvas';
import { jsPDF } from 'jspdf';
import { describe, expect, it, vi } from 'vitest';
import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import { drawPdfPage, exportMaskedPdf, openPdfForRedaction } from './pdfRedaction.ts';
import { clipMask, masksFromOcr, suggestPdfMasks } from './pdfMaskGeometry.ts';

vi.mock('pdfjs-dist', async () => await import('pdfjs-dist/legacy/build/pdf.mjs'));
const require = createRequire(import.meta.url);
const canvasFactory = () => createCanvas(1, 1) as unknown as HTMLCanvasElement;
const sampleBox = { x: 0.1, y: 0.1, width: 0.2, height: 0.04 };

describe('local PDF masking', () => {
  it('finds split short and long personal numbers, not ordinary organisations or dates', () => {
    const make = (text: string) => ({ text, box: { ...sampleBox } });
    const output = suggestPdfMasks([
      [make('Personnummer: '), make('900101'), make('-'), make('1234')],
      [make('199001011234')], [make('900161+1234')],
      [make('556123-4567')], [make('2026-12-12')],
    ]);
    expect(output.matches).toBe(3);
    expect(output.masks).toHaveLength(5);
  });
  it('clips manual marks to the page and handles a drag in either direction', () => {
    expect(clipMask(1.05, 0.75, -0.02, 0.25)).toEqual({ x: 0, y: 0.25, width: 1, height: 0.5 });
  });
  it('exports the same page sizes and loses source text, metadata and covered pixels', async () => {
    GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
    const original = new jsPDF({ unit: 'pt', format: [300, 400] });
    original.setProperties({ title: 'DEMO 900101-1234', subject: 'Testmetadata' });
    original.setFontSize(18);
    original.text('DEMO: offentlig rubrik', 25, 30);
    original.text('900101-1234', 25, 95);
    original.addPage([420, 250], 'landscape');
    const picture = createCanvas(100, 25);
    picture.getContext('2d').fillRect(5, 5, 90, 15);
    original.addImage(picture.toDataURL(), 'PNG', 50, 50, 100, 25);
    const originalBytes = original.output('arraybuffer');
    const input = await openPdfForRedaction(new File([originalBytes], 'test.pdf'));
    try {
      expect(input.pages.map(({ width, height }) => [width, height])).toEqual([[300, 400], [420, 250]]);
      expect(input.pages[0].matches).toBe(1);
      expect(input.pages[1].hasText).toBe(false);
      const manual = clipMask(49 / 420, 49 / 250, 151 / 420, 76 / 250);
      const mask = input.pages[0].masks[0];
      const originalCanvas = canvasFactory();
      await drawPdfPage(input.doc, input.pages[0], originalCanvas);
      const output = await exportMaskedPdf(input, (p) => p.number === 1 ? p.masks : [manual], canvasFactory);
      const task = getDocument({ data: new Uint8Array(output), useSystemFonts: true });
      const pdf = await task.promise;
      try {
        expect(pdf.numPages).toBe(2);
        for (const n of [1, 2]) {
          const page = await pdf.getPage(n);
          expect((await page.getTextContent()).items).toHaveLength(0);
          const canvas = canvasFactory();
          await drawPdfPage(pdf, input.pages[n - 1], canvas);
          const redacted = n === 1 ? mask : manual;
          const x = Math.ceil(redacted.x * canvas.width) + 1, y = Math.ceil(redacted.y * canvas.height) + 1;
          const width = Math.floor(redacted.width * canvas.width) - 3;
          const height = Math.floor(redacted.height * canvas.height) - 3;
          const pixels = (v: HTMLCanvasElement) => v.getContext('2d')!.getImageData(x, y, width, height).data;
          if (n === 1) expect(pixels(originalCanvas).some((v) => v < 100)).toBe(true);
          expect(pixels(canvas).every((v) => v === 255)).toBe(true);
          expect(page.getViewport({ scale: 1 }).width).toBe(input.pages[n - 1].width);
          expect(page.getViewport({ scale: 1 }).height).toBe(input.pages[n - 1].height);
          if (n === 1) expect(canvas.getContext('2d')!.getImageData(48, 30, 240, 40).data.some((v) => v < 100)).toBe(true);
        }
        expect(JSON.stringify(await pdf.getMetadata())).not.toContain('Testmetadata');
        expect(new TextDecoder().decode(output)).not.toContain('900101-1234');
      } finally { await task.destroy(); }
    } finally { await input.close(); }
  });
  it('finds and permanently masks a personal number in a scanned PDF using the packaged Swedish OCR', async () => {
    GlobalWorkerOptions.workerSrc = pathToFileURL(require.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')).href;
    const original = new jsPDF({ unit: 'pt', format: [360, 240], orientation: 'landscape' });
    const raster = createCanvas(1080, 720);
    const ctx = raster.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, raster.width, raster.height);
    ctx.fillStyle = '#000000';
    ctx.font = '48px sans-serif';
    ctx.fillText('DEMO AVTAL', 90, 160);
    ctx.fillText('900101-1234', 90, 300);
    original.addImage(raster.toDataURL(), 'PNG', 0, 0, 360, 240);
    const langPath = dirname(require.resolve('@tesseract.js-data/swe/4.0.0/swe.traineddata.gz'));
    const worker = await createWorker('swe', OEM.TESSERACT_ONLY, { legacyCore: true, legacyLang: true,  langPath, cacheMethod: 'none' });
    try {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      const input = await openPdfForRedaction(new File([original.output('arraybuffer')], 'synthetic-scan.pdf'), {
        canvasFactory,
        scan: async (canvas) => {
          const image = canvas.toDataURL('image/png').split(',')[1];
          const { data: result } = await worker.recognize(Buffer.from(image, 'base64'), {}, { text: false, blocks: true });
          return masksFromOcr(result.blocks ?? [], canvas.width, canvas.height);
        },
      });
      try {
        expect(input.pages[0].hasText).toBe(false);
        expect(input.pages[0].matches).toBe(1);
        const output = await exportMaskedPdf(input, (p) => p.masks, canvasFactory);
        const outTask = getDocument({ data: new Uint8Array(output) });
        try {
          const pdf = await outTask.promise;
          expect((await (await pdf.getPage(1)).getTextContent()).items).toHaveLength(0);
          const canvas = canvasFactory();
          await drawPdfPage(pdf, input.pages[0], canvas);
          const image = canvas.toDataURL('image/png').split(',')[1];
          const { data: reread } = await worker.recognize(Buffer.from(image, 'base64'), {}, { text: true });
          expect(reread.text).toMatch(/DEMO AVTAL/);
          expect(reread.text).not.toMatch(/900101|1234/);
          const forbidden = canvas.getContext('2d')!.getImageData(55, 169, 225, 34).data;
          expect(forbidden.every((v) => v === 255)).toBe(true);
        } finally { await outTask.destroy(); }
      } finally { await input.close(); }
    } finally { await worker.terminate(); }
  }, 30_000);

});
