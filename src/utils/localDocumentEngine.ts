/**
 * 100 % LOKAL DOKUMENTMOTOR I WEBBLÄSAREN (RAM)
 * Avkodar PDF (pdfjs-dist), Excel (xlsx) och Word (mammoth) helt lokalt i webbläsaren.
 * Ingen fildata lämnar någonsin enheten.
 */
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { originalDrawingFormat } from './docFiles.ts';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export type DocumentPreviewFormat = 'image' | 'pdf' | 'excel' | 'word' | 'text' | 'unknown';

export interface ExcelPreviewSheet {
  name: string;
  rows: string[][];
  totalRows: number;
}

export interface WordBlockNode {
  tag: 'h1' | 'h2' | 'h3' | 'p' | 'ul' | 'ol' | 'table' | 'blockquote';
  text?: string;
  items?: string[];
  rows?: string[][];
}

export function detectDocumentFormat(mimeType = '', fileName = ''): DocumentPreviewFormat {
  if (originalDrawingFormat(fileName)) return 'unknown';
  const mime = mimeType.toLowerCase();
  const name = fileName.toLowerCase();

  if (mime.startsWith('image/') || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name)) {
    return 'image';
  }
  if (mime === 'application/pdf' || /\.pdf$/i.test(name)) {
    return 'pdf';
  }
  if (
    mime.includes('spreadsheet') ||
    mime.includes('excel') ||
    /\.(xlsx|xls|ods)$/i.test(name)
  ) {
    return 'excel';
  }
  if (
    mime.includes('wordprocessingml') ||
    mime.includes('msword') ||
    /\.docx$/i.test(name)
  ) {
    return 'word';
  }
  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    /\.(txt|csv|log|md|json|xml)$/i.test(name)
  ) {
    return 'text';
  }
  return 'unknown';
}

export function dataUrlToArrayBuffer(dataUrl: string): ArrayBuffer {
  const idx = dataUrl.indexOf(',');
  if (idx === -1) {
    return new TextEncoder().encode(dataUrl).buffer;
  }
  const header = dataUrl.slice(0, idx);
  const body = dataUrl.slice(idx + 1);
  if (header.includes(';base64')) {
    const bin = atob(body);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes.buffer;
  }
  const decoded = decodeURIComponent(body);
  return new TextEncoder().encode(decoded).buffer;
}

export function decodeUtf8Buffer(buf: ArrayBuffer): string {
  return new TextDecoder('utf-8').decode(new Uint8Array(buf));
}

export async function extractPdfTextFromBuffer(
  buffer: ArrayBuffer
): Promise<{ text: string; pageCount: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const pdf = await loadingTask.promise;
  const pageCount = pdf.numPages;
  const parts: string[] = [];

  for (let pageNo = 1; pageNo <= pageCount; pageNo++) {
    const page = await pdf.getPage(pageNo);
    const content = await page.getTextContent();
    let line = '';
    const lines: string[] = [];
    for (const item of content.items) {
      if ('str' in item) {
        const str = item.str || '';
        line += str;
        if ('hasEOL' in item && item.hasEOL) {
          if (line.trim()) lines.push(line.trim());
          line = '';
        } else if (str && !str.endsWith(' ')) {
          line += ' ';
        }
      }
    }
    if (line.trim()) lines.push(line.trim());
    const pageBody = lines.join('\n').replace(/[ \t]{2,}/g, ' ').trim();
    if (pageCount > 1) {
      parts.push(`--- Sida ${pageNo} av ${pageCount} ---\n${pageBody}`);
    } else {
      parts.push(pageBody);
    }
  }

  return {
    text: parts.filter(Boolean).join('\n\n').trim(),
    pageCount,
  };
}

export async function renderPdfPagesToImages(
  buffer: ArrayBuffer,
  maxPages = 20,
  scale = 1.4
): Promise<{ pages: string[]; totalPages: number }> {
  const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buffer.slice(0)) });
  const pdf = await loadingTask.promise;
  const totalPages = pdf.numPages;
  const count = Math.min(totalPages, maxPages);
  const pages: string[] = [];

  for (let pageNo = 1; pageNo <= count; pageNo++) {
    const page = await pdf.getPage(pageNo);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    pages.push(canvas.toDataURL('image/jpeg', 0.88));
  }

  return { pages, totalPages };
}

export function extractExcelPreviewFromBuffer(
  buffer: ArrayBuffer,
  maxRowsPerSheet = 400
): ExcelPreviewSheet[] {
  const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' });
  return workbook.SheetNames.map((name) => {
    const ws = workbook.Sheets[name];
    const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
      blankrows: false,
    });
    const normalized = matrix.map((row) =>
      Array.isArray(row) ? row.map((cell) => (cell == null ? '' : String(cell).trim())) : []
    );
    return {
      name,
      totalRows: normalized.length,
      rows: normalized.slice(0, maxRowsPerSheet),
    };
  });
}

export function extractExcelTextFromBuffer(
  buffer: ArrayBuffer
): { text: string; sheetCount: number } {
  const sheets = extractExcelPreviewFromBuffer(buffer, 10000);
  const blocks = sheets.map((sheet) => {
    const lines = sheet.rows
      .map((row) => row.join(' \t ').trim())
      .filter((line) => line.replace(/\t/g, '').trim().length > 0);
    if (sheets.length > 1) {
      return `=== Blad: ${sheet.name} ===\n${lines.join('\n')}`;
    }
    return lines.join('\n');
  });
  return {
    text: blocks.filter(Boolean).join('\n\n').trim(),
    sheetCount: sheets.length,
  };
}

export async function extractWordTextFromBuffer(buffer: ArrayBuffer): Promise<string> {
  const res = await mammoth.extractRawText({ arrayBuffer: buffer });
  return (res.value || '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Konverterar .docx lokalt till strukturerade React-säkra block utan rå HTML-injektion.
 */
export async function extractWordBlocksFromBuffer(
  buffer: ArrayBuffer
): Promise<WordBlockNode[]> {
  const res = await mammoth.convertToHtml({ arrayBuffer: buffer });
  const doc = new DOMParser().parseFromString(res.value || '', 'text/html');
  const blocks: WordBlockNode[] = [];

  const walk = (root: Element) => {
    for (const el of Array.from(root.children)) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4' || tag === 'h5' || tag === 'h6') {
        const text = (el.textContent || '').trim();
        if (text) {
          const level = tag === 'h1' ? 'h1' : tag === 'h2' ? 'h2' : 'h3';
          blocks.push({ tag: level, text });
        }
      } else if (tag === 'p') {
        const text = (el.textContent || '').trim();
        if (text) blocks.push({ tag: 'p', text });
      } else if (tag === 'blockquote') {
        const text = (el.textContent || '').trim();
        if (text) blocks.push({ tag: 'blockquote', text });
      } else if (tag === 'ul' || tag === 'ol') {
        const items = Array.from(el.querySelectorAll(':scope > li'))
          .map((li) => (li.textContent || '').trim())
          .filter(Boolean);
        if (items.length > 0) blocks.push({ tag, items });
      } else if (tag === 'table') {
        const rows = Array.from(el.querySelectorAll('tr'))
          .map((tr) =>
            Array.from(tr.querySelectorAll('th, td')).map((cell) =>
              (cell.textContent || '').replace(/\s+/g, ' ').trim()
            )
          )
          .filter((r) => r.some(Boolean));
        if (rows.length > 0) blocks.push({ tag: 'table', rows });
      } else if (el.children.length > 0) {
        walk(el);
      } else {
        const text = (el.textContent || '').trim();
        if (text) blocks.push({ tag: 'p', text });
      }
    }
  };

  walk(doc.body);
  return blocks;
}

export async function extractTextFromLocalFile(file: File): Promise<{
  text: string;
  format: DocumentPreviewFormat;
  unitLabel?: string;
}> {
  const format = detectDocumentFormat(file.type, file.name);
  const buffer = await file.arrayBuffer();

  if (format === 'pdf') {
    const { text, pageCount } = await extractPdfTextFromBuffer(buffer);
    if (!text) {
      throw new Error(
        'Ingen markerbar text hittades i PDF-filen (kan vara en inskannad bild-PDF).'
      );
    }
    return { text, format, unitLabel: `${pageCount} ${pageCount === 1 ? 'sida' : 'sidor'}` };
  }

  if (format === 'excel') {
    const { text, sheetCount } = extractExcelTextFromBuffer(buffer);
    if (!text) {
      throw new Error('Excel-filen innehöll ingen läsbar text.');
    }
    return { text, format, unitLabel: `${sheetCount} ${sheetCount === 1 ? 'blad' : 'blad'}` };
  }

  if (format === 'word') {
    const text = await extractWordTextFromBuffer(buffer);
    if (!text) {
      throw new Error('Word-dokumentet innehöll ingen läsbar text.');
    }
    return { text, format, unitLabel: 'Word' };
  }

  if (/\.doc$/i.test(file.name)) {
    throw new Error('Äldre .doc-format stöds ej lokalt — spara om som .docx eller .pdf.');
  }

  const text = decodeUtf8Buffer(buffer).replace(/\r/g, '').trim();
  return { text, format: 'text' };
}

/**
 * Komprimerar kamerafoto lokalt i webbläsaren så foton från mobilkamera
 * blir snabba och ryms med god marginal i IndexedDB.
 */
export async function compressCameraImage(
  file: File,
  maxDimension = 1600,
  quality = 0.82
): Promise<File> {
  if (!file.type.startsWith('image/')) return file;
  try {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Kunde inte läsa kamerabild'));
      reader.readAsDataURL(file);
    });

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Kunde inte avkoda kamerabild'));
      el.src = dataUrl;
    });

    const ratio = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
    const width = Math.max(1, Math.round(img.width * ratio));
    const height = Math.max(1, Math.round(img.height * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, width, height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', quality)
    );
    if (!blob) return file;

    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
      now.getHours()
    )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
    const cleanName =
      file.name && !/^image\./i.test(file.name)
        ? file.name.replace(/\.[^.]+$/, '.jpg')
        : `foto-${stamp}.jpg`;

    return new File([blob], cleanName, { type: 'image/jpeg' });
  } catch {
    return file;
  }
}
