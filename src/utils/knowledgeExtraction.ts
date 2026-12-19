import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { detectDocumentFormat, extractExcelTextFromBuffer, extractWordTextFromBuffer, decodeUtf8Buffer } from './localDocumentEngine.ts';
import type { makeLocalPdfOcr } from './localPdfOcr.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export async function extractPdfTextAndMaybeOcr(
  buffer: ArrayBuffer,
  ocrEngine: ReturnType<typeof makeLocalPdfOcr> | null,
  signal: AbortSignal
): Promise<{ text: string; source: 'pdf_text' | 'ocr' }> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const pdf = await loadingTask.promise;
  try {
    const chunks: string[] = [];
    let usedOcr = false;
    for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
      if (signal.aborted) throw new Error('Avbruten');
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      let pageText = content.items.map(it => 'str' in it ? String(it.str || '') : '').join(' ').trim();
      if (pageText.length < 40) {
        if (!ocrEngine) throw new Error('Lokal OCR saknas för en skannad sida.');
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(1.8, 2400 / Math.max(base.width, base.height)) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('PDF-sidan kunde inte renderas.');
        await page.render({ canvas, canvasContext: ctx, viewport }).promise;
        const result = await ocrEngine.scan(canvas, true);
        pageText = (result.lines || []).map(line => line.map(run => run.text).join(' ')).join('\n').trim() || pageText;
        usedOcr = true;
        canvas.width = canvas.height = 0;
      }
      chunks.push('--- Sida ' + pageNo + ' ---\n' + pageText);
      page.cleanup();
    }
    return { text: chunks.join('\n'), source: usedOcr ? 'ocr' : 'pdf_text' };
  } finally {
    await loadingTask.destroy();
  }
}

export async function extractImageOcr(
  blob: Blob,
  ocrEngine: ReturnType<typeof makeLocalPdfOcr>
): Promise<{ text: string; source: 'ocr' }> {
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 2600 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return { text: '', source: 'ocr' };
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const result = await ocrEngine.scan(canvas, true);
    const text = (result.lines || [])
      .map((line) => line.map((run) => run.text).join(' '))
      .join('\n')
      .trim();
    return { text, source: 'ocr' };
  } finally {
    bitmap.close();
  }
}

export async function extractKnowledgeFile(buffer: ArrayBuffer, fileName: string, mimeType: string,
  signal: AbortSignal, ocr: ReturnType<typeof makeLocalPdfOcr> | null) {
  if (signal.aborted) throw new Error('Avbruten');
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buffer)), b => b.toString(16).padStart(2, '0')).join('');
  const format = detectDocumentFormat(mimeType, fileName);
  let result: {text: string; source: 'pdf_text' | 'ocr'} = {text: '', source: 'pdf_text'};
  if (format === 'pdf') result = await extractPdfTextAndMaybeOcr(buffer, ocr, signal);
  else if (format === 'image' && ocr) result = await extractImageOcr(new Blob([buffer], {type: mimeType}), ocr);
  else if (format === 'word') result.text = await extractWordTextFromBuffer(buffer);
  else if (format === 'excel') result.text = extractExcelTextFromBuffer(buffer).text;
  else if (format === 'text') result.text = decodeUtf8Buffer(buffer);
  if (signal.aborted) throw new Error('Avbruten');
  if (!result.text.trim()) throw new Error('Ingen läsbar text hittades.');
  return {...result, hash, truncated: result.text.length > 2000000, text: result.text.slice(0, 2000000)};
}
