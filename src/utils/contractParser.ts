import { BoundaryParty, Property } from '../types/index.ts';
import { normalizeAddress, RESP_AREAS } from './fastighetDomain.ts';
import { extractTextFromLocalFile } from './localDocumentEngine.ts';

const RESP_SYNONYMS: Record<string, string[]> = {
  Brand: ['brand', 'brandskydd', 'sba', 'brandlarm', 'släckare'],
  Passage: ['passage', 'passersystem', 'tagg', 'taggar', 'kortläsare'],
  Larm: ['larm', 'inbrottslarm', 'trygghetslarm'],
  'Lås och nycklar': ['lås', 'nycklar', 'nyckel', 'cylinder'],
  Dörrautomatik: ['dörrautomatik', 'dörrautomat', 'automatik'],
  Hiss: ['hiss', 'hissar'],
  'Ventilation (OVK)': ['ventilation', 'ovk', 'fläkt'],
  'El och belysning': ['el', 'belysning', 'lampor'],
  VVS: ['vvs', 'vatten', 'avlopp', 'rör'],
  Värme: ['värme', 'element', 'fjärrvärme'],
  'Byggnad och ytskikt': ['byggnad', 'ytskikt', 'fasad', 'tak', 'golv', 'målning'],
  'Utemiljö och snö': ['utemiljö', 'snö', 'snöröjning', 'halkbekämpning', 'trädgård'],
  Städ: ['städ', 'städning'],
  Vitvaror: ['vitvaror', 'vitvara', 'kyl', 'frys', 'diskmaskin'],
};

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function unzipDocx(buf: ArrayBuffer): Promise<Record<string, string>> {
  const b = new Uint8Array(buf);
  let e = b.length - 22;
  while (e >= 0 && u32(b, e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Filen är inte en giltig .docx-fil.');
  const n = u16(b, e + 10);
  let p = u32(b, e + 16);
  const files: Record<string, string> = {};
  for (let i = 0; i < n; i++) {
    if (u32(b, p) !== 0x02014b50) break;
    const method = u16(b, p + 10);
    const csize = u32(b, p + 20);
    const nlen = u16(b, p + 28);
    const xlen = u16(b, p + 30);
    const clen = u16(b, p + 32);
    const off = u32(b, p + 42);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen));
    if (name === 'word/document.xml') {
      const start = off + 30 + u16(b, off + 26) + u16(b, off + 28);
      const data = b.subarray(start, start + csize);
      if (method === 0) {
        files[name] = new TextDecoder().decode(data);
      } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
        const ds = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        files[name] = new TextDecoder().decode(await new Response(ds).arrayBuffer());
      }
    }
    p += 46 + nlen + xlen + clen;
  }
  return files;
}

async function inflatePdfStream(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  for (const fmt of ['deflate', 'deflate-raw'] as const) {
    try {
      const ds = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream(fmt));
      return new Uint8Array(await new Response(ds).arrayBuffer());
    } catch {
      // prova nästa format
    }
  }
  return null;
}

function decodePdfLiteral(raw: string): string {
  let out = '';
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch !== '\\') {
      out += ch;
      continue;
    }
    const n = raw[++i];
    if (n === 'n') out += '\n';
    else if (n === 'r') out += '\r';
    else if (n === 't') out += '\t';
    else if (n === 'b' || n === 'f') out += ' ';
    else if (n === '(' || n === ')' || n === '\\') out += n;
    else if (/[0-7]/.test(n || '')) {
      let oct = n;
      if (/[0-7]/.test(raw[i + 1] || '')) oct += raw[++i];
      if (/[0-7]/.test(raw[i + 1] || '')) oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8));
    } else if (n === '\r' && raw[i + 1] === '\n') {
      i++;
    } else if (n && n !== '\n') {
      out += n;
    }
  }
  if (out.startsWith('\xFE\xFF')) {
    let u = '';
    for (let i = 2; i + 1 < out.length; i += 2) {
      u += String.fromCharCode((out.charCodeAt(i) << 8) | out.charCodeAt(i + 1));
    }
    return u;
  }
  return out;
}

function extractPdfOpsText(src: string): string {
  const chunks: string[] = [];
  const tokenRe = /\((?:\\.|[^\\()])*\)\s*Tj|\[(?:[^[\]]|\((?:\\.|[^\\()])*\))*\]\s*TJ|\bT\*|\bTd\b|\bTD\b/g;
  let m: RegExpExecArray | null;
  while ((m = tokenRe.exec(src))) {
    const tok = m[0];
    if (tok === 'T*' || tok === 'Td' || tok === 'TD') {
      chunks.push('\n');
      continue;
    }
    const strRe = /\(((?:\\.|[^\\()])*)\)/g;
    let sm: RegExpExecArray | null;
    while ((sm = strRe.exec(tok))) chunks.push(decodePdfLiteral(sm[1]));
    if (tok.endsWith('TJ')) chunks.push(' ');
  }
  return chunks.join('').replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

export async function extractDocumentTextClient(file: File): Promise<string> {
  const name = file.name || '';
  if (/\.(pdf|xlsx|xls|docx|txt|csv|md)$/i.test(name) || file.type === 'application/pdf') {
    try {
      const { text } = await extractTextFromLocalFile(file);
      if (text) return text;
    } catch (err) {
      // Fallback till enkel PDF/DOCX-ström om pdfjs/mammoth misslyckas på ovanlig fil
      if (/\.(xlsx|xls)$/i.test(name)) {
        throw err;
      }
    }
  }
  if (/\.txt$/i.test(name)) {
    return (await file.text()).replace(/\r/g, '').trim();
  }
  if (/\.docx$/i.test(name)) {
    const files = await unzipDocx(await file.arrayBuffer());
    const xmlStr = files['word/document.xml'];
    if (!xmlStr) throw new Error('Kunde inte läsa word/document.xml i Word-filen.');
    const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
    const paras = Array.from(doc.getElementsByTagName('w:p'));
    return paras
      .map((p) => Array.from(p.getElementsByTagName('w:t')).map((t) => t.textContent || '').join('').trim())
      .filter(Boolean)
      .join('\n');
  }
  if (/\.pdf$/i.test(name) || file.type === 'application/pdf') {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const latin = new TextDecoder('latin1').decode(bytes);
    const out: string[] = [];
    const re = /stream\r?\n/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(latin))) {
      const start = m.index + m[0].length;
      const end = latin.indexOf('endstream', start);
      if (end < 0) break;
      let endTrim = end;
      while (endTrim > start && (bytes[endTrim - 1] === 10 || bytes[endTrim - 1] === 13)) endTrim--;
      const dictCtx = latin.slice(Math.max(0, m.index - 240), m.index);
      let decoded = '';
      if (/\/FlateDecode/i.test(dictCtx)) {
        const inf = await inflatePdfStream(bytes.subarray(start, endTrim));
        if (inf) decoded = new TextDecoder('latin1').decode(inf);
      } else {
        decoded = latin.slice(start, endTrim);
      }
      if (decoded && (decoded.includes('Tj') || decoded.includes('TJ'))) {
        const txt = extractPdfOpsText(decoded);
        if (txt) out.push(txt);
      }
      re.lastIndex = end + 9;
    }
    const joined = out.join('\n').trim();
    if (joined) return joined;
    const fallback = (latin.match(/[A-Za-zÅÄÖåäö0-9.,:;()/\-\s]{12,}/g) || [])
      .filter((s) => !/obj|endobj|stream|xref|trailer/i.test(s))
      .join('\n')
      .trim();
    return fallback || '(Ingen läsbar textström hittades – PDF:en kan vara inskannad som bild.)';
  }
  throw new Error('Filformatet stöds inte. Välj .pdf, .xlsx, .xls, .docx eller .txt.');
}

export interface ParsedContractResult {
  propertyId: string;
  kind: 'Hyresavtal' | 'Gränsdragningslista';
  landlord: string;
  contractTerm: string;
  noticePeriod: string;
  noticeDeadline: string;
  rentInfo: string;
  areaSqm: string;
  boundaries: Record<string, { responsible: BoundaryParty | ''; note: string }>;
  extractedText: string;
}

function pickLine(text: string, patterns: RegExp[]): string {
  for (const re of patterns) {
    const m = text.match(re);
    if (m && m[1]) return m[1].replace(/\s+/g, ' ').trim().slice(0, 140);
  }
  return '';
}

function detectParty(ctx: string): BoundaryParty | '' {
  const low = ctx.toLowerCase();
  const hasTenantParty = /\b(hg|hyresgäst(en)?|lokalnyttjare|ln)\b/.test(low);
  const hasLandlord = /\b(hv|hyresvärd(en)?|fastighetsägare(n)?|lokalförsörjare|lf|sef)\b/.test(low);
  const hasTenant = /\bverksamhet(en)?\b/.test(low);
  if (hasTenantParty && hasLandlord) return 'Gemensamt';
  if (hasLandlord) return 'Fastighetsägaren';
  if (hasTenantParty) return 'Hyresgästen';
  if (hasTenant) return 'Verksamheten';
  return '';
}

export function parseContractDocument(
  text: string,
  properties: Property[],
  forcedPropertyId = ''
): ParsedContractResult {
  const clean = String(text || '').replace(/\r/g, '');
  const lines = clean.split('\n').map((l) => l.trim()).filter(Boolean);

  let matched: Property | undefined = forcedPropertyId
    ? properties.find((p) => p.id === forcedPropertyId)
    : undefined;
  if (!matched && properties.length) {
    const upper = clean.toUpperCase();
    matched = properties.find(
      (p) => p.objectNo && new RegExp(`\\b${p.objectNo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(upper)
    );
    if (!matched) {
      const low = clean.toLowerCase();
      matched = properties.find((p) => {
        const na = normalizeAddress(p.address);
        return na.length >= 5 && low.includes(na);
      });
    }
  }

  const landlord = pickLine(clean, [
    /(?:hyresvärd|fastighetsägare)\s*(?:namn)?\s*[:\t-]+\s*([^\n]+)/i,
    /(?:hyresvärd|fastighetsägare)\s*\n([^\n]+)/i,
  ]);
  const contractTerm = pickLine(clean, [
    /(?:avtalstid|hyrestid|kontraktstid)\s*[:\t-]+\s*([^\n]+)/i,
    /(?:gäller\s+från|fr\.o\.m\.?)\s*(\d{4}-\d{2}-\d{2}\s*(?:[-–till]+\s*\d{4}-\d{2}-\d{2})?)/i,
  ]);
  const noticePeriod = pickLine(clean, [
    /(?:uppsägningstid)\s*[:\t-]+\s*([^\n]+)/i,
    /(\d+\s*(?:månader|mån|år)\s*före\s*hyrestidens\s*utgång)/i,
  ]);
  const noticeDeadline = pickLine(clean, [
    /(?:säg\s*upp\s*senast|uppsägning\s*senast|senast\s*uppsägning)\s*[:\t-]+\s*(\d{4}-\d{2}-\d{2}|[^\n]+)/i,
  ]);
  const rentInfo = pickLine(clean, [/(?:årshyra|grundhyra|månadshyra|hyra)\s*[:\t-]+\s*([^\n]+)/i]);
  const areaRaw = pickLine(clean, [/(?:yta|lokalyta|utnyttjad\s*area|loa)\s*[:\t-]+\s*([\d\s,.]+\s*m[²2]?)/i]);
  const areaNum = areaRaw ? Number(areaRaw.replace(/[^\d.,]/g, '').replace(',', '.')) : NaN;

  const isBoundary = /gränsdragningslista|ansvarsfördelning|underhålls-?\s*och\s*utbytesansvar/i.test(clean);
  const boundaries: Record<string, { responsible: BoundaryParty | ''; note: string }> = {};
  for (const area of RESP_AREAS) {
    const syns = RESP_SYNONYMS[area] || [area.toLowerCase()];
    const hitLines = lines.filter((l) => syns.some((s) => l.toLowerCase().includes(s)));
    if (!hitLines.length) continue;
    let party: BoundaryParty | '' = '';
    for (const hl of hitLines) {
      party = detectParty(hl);
      if (party) break;
    }
    boundaries[area] = { responsible: party, note: hitLines[0].slice(0, 180) };
  }

  return {
    propertyId: matched?.id || '',
    kind: isBoundary ? 'Gränsdragningslista' : 'Hyresavtal',
    landlord,
    contractTerm,
    noticePeriod,
    noticeDeadline,
    rentInfo,
    areaSqm: Number.isFinite(areaNum) && areaNum > 0 ? String(areaNum) : '',
    boundaries,
    extractedText: clean,
  };
}
