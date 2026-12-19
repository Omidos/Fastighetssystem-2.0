export interface WorkbookSheetData {
  name: string;
  rows: string[][];
}

export interface ExportSheetInput {
  name: string;
  headers: string[];
  rows: Array<Array<string | number | boolean | null | undefined>>;
  moneyCols?: number[];
}

export interface FieldCheckColumn {
  name: string;
  filled: number;
  pct: number;
  kind: string;
  unique: number;
  mappedField: string;
  personal: boolean;
}

export interface FieldCheckSheetReport {
  file: string;
  sheet: string;
  headerRow: number;
  rows: number;
  kind: string;
  where?: string;
  cols: FieldCheckColumn[];
  error?: string;
}

export const PREMISE_IMPORT_FIELDS: Array<{
  key: string;
  label: string;
  group: string;
  hints: RegExp;
}> = [
  { key: 'objectNo', label: 'Objektnummer', group: 'Lokal', hints: /^(objekt|obj|byggnadsnr|fastighetsnr|nr|id)/i },
  { key: 'name', label: 'Fastighets- / Boendenamn', group: 'Lokal', hints: /^(namn|fastighet|boende|verksamhet|enhet)/i },
  { key: 'address', label: 'Gatuadress', group: 'Lokal', hints: /^(adress|gatuadress|gata)/i },
  { key: 'municipality', label: 'Kommun / Förvaltning', group: 'Lokal', hints: /^(kommun|förvaltning|stadsdel)/i },
  { key: 'facilityType', label: 'Verksamhetstyp', group: 'Lokal', hints: /^(typ|verksamhetstyp|kategori|boendeform)/i },
  { key: 'totalAreaM2', label: 'Yta (m²)', group: 'Lokal', hints: /^(yta|area|loa|bra|kvm|m2)/i },
  { key: 'landlord', label: 'Hyresvärd / Fastighetsägare', group: 'Avtal', hints: /^(hyresvärd|fastighetsägare|ägare|värd)/i },
  { key: 'faultReportEmail', label: 'Felanmälan e-post', group: 'Avtal', hints: /^(felanmälan|driftmejl|support)/i },
  { key: 'contractTerm', label: 'Avtalstid', group: 'Avtal', hints: /^(avtal|avtalstid|löptid)/i },
  { key: 'noticePeriod', label: 'Uppsägningstid', group: 'Avtal', hints: /^(uppsägning|uppsägningstid)/i },
  { key: 'kstl', label: 'KSTL / Kostnadsställe', group: 'Ekonomi', hints: /^(kstl|kostnadsställe|ansvar)/i },
  { key: 'sbaResponsible', label: 'SBA-ansvarig', group: 'Brand & Kontakt', hints: /^(sba|brandskydd)/i },
  { key: 'contactPerson', label: 'Kontaktperson', group: 'Brand & Kontakt', hints: /^(kontakt|chef|enhetschef|samordnare)/i },
  { key: 'contactEmail', label: 'E-post kontakt', group: 'Brand & Kontakt', hints: /^(e-?post|mail|email)/i },
  { key: 'contactPhone', label: 'Telefon kontakt', group: 'Brand & Kontakt', hints: /^(telefon|tel|mobil)/i },
];

/* ---------------- Läsa .xlsx / .csv / .tsv ---------------- */

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) =>
  (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function unzipXlsx(buf: ArrayBuffer) {
  const b = new Uint8Array(buf);
  let e = b.length - 22;
  while (e >= 0 && u32(b, e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Filen är inte en giltig Excel-fil (.xlsx)');
  const n = u16(b, e + 10);
  let p = u32(b, e + 16);
  const files: Record<string, { method: number; csize: number; off: number }> = {};

  for (let i = 0; i < n; i++) {
    if (u32(b, p) !== 0x02014b50) break;
    const method = u16(b, p + 10);
    const csize = u32(b, p + 20);
    const nlen = u16(b, p + 28);
    const xlen = u16(b, p + 30);
    const clen = u16(b, p + 32);
    const off = u32(b, p + 42);
    const name = new TextDecoder().decode(b.subarray(p + 46, p + 46 + nlen));
    files[name] = { method, csize, off };
    p += 46 + nlen + xlen + clen;
  }

  const read = async (name: string): Promise<string | null> => {
    const f = files[name];
    if (!f) return null;
    const start = f.off + 30 + u16(b, f.off + 26) + u16(b, f.off + 28);
    const data = b.subarray(start, start + f.csize);
    if (f.method === 0) return new TextDecoder().decode(data);
    if (f.method !== 8) throw new Error('Komprimeringen i Excel-filen stöds inte');
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Webbläsaren kan inte packa upp .xlsx-filer. Spara som CSV och försök igen.');
    }
    const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new TextDecoder().decode(await new Response(ds).arrayBuffer());
  };

  return { read };
}

const parseXml = (s: string) => new DOMParser().parseFromString(s, 'application/xml');
const kids = (el: Document | Element, tag: string) => Array.from(el.getElementsByTagName(tag));

const colIndex = (ref: string) => {
  let n = 0;
  for (const ch of ref.replace(/\d+/g, '')) {
    n = n * 26 + ch.charCodeAt(0) - 64;
  }
  return n - 1;
};

const excelDateToIso = (v: number) => {
  const d = new Date(Math.round((v - 25569) * 864e5));
  return Number.isNaN(d.getTime()) ? String(v) : d.toISOString().slice(0, 10);
};

export function parseCsvText(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/)[0] || '';
  const delimiter = [';', '\t', ',']
    .map((c) => [c, firstLine.split(c).length] as const)
    .sort((a, b) => b[1] - a[1])[0][0];

  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cur);
      cur = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

export async function decodeTextFile(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

export async function readWorkbookFile(file: File): Promise<WorkbookSheetData[]> {
  if (/\.(csv|tsv|txt)$/i.test(file.name)) {
    return [{ name: file.name.replace(/\.\w+$/, ''), rows: parseCsvText(await decodeTextFile(file)) }];
  }

  const z = await unzipXlsx(await file.arrayBuffer());
  const wb = parseXml((await z.read('xl/workbook.xml')) || '<workbook/>');
  const rels = parseXml((await z.read('xl/_rels/workbook.xml.rels')) || '<Relationships/>');
  const target: Record<string, string> = Object.fromEntries(
    kids(rels, 'Relationship').map((r) => [
      r.getAttribute('Id') || '',
      r.getAttribute('Target') || '',
    ])
  );

  const ssXml = await z.read('xl/sharedStrings.xml');
  const shared = ssXml
    ? kids(parseXml(ssXml), 'si').map((si) =>
        kids(si, 't')
          .map((t) => t.textContent || '')
          .join('')
      )
    : [];

  const stXml = await z.read('xl/styles.xml');
  const dateStyles = new Set<number>();
  if (stXml) {
    const st = parseXml(stXml);
    const custom: Record<string, string> = Object.fromEntries(
      kids(st, 'numFmt').map((f) => [
        f.getAttribute('numFmtId') || '',
        f.getAttribute('formatCode') || '',
      ])
    );
    const xfs = st.getElementsByTagName('cellXfs')[0];
    if (xfs) {
      kids(xfs, 'xf').forEach((x, idx) => {
        const id = x.getAttribute('numFmtId') || '0';
        if (
          (+id >= 14 && +id <= 22) ||
          (/[ymd]/i.test(custom[id] || '') && !/[h]/i.test(custom[id] || ''))
        ) {
          dateStyles.add(idx);
        }
      });
    }
  }

  const out: WorkbookSheetData[] = [];
  for (const s of kids(wb, 'sheet')) {
    const rid =
      s.getAttribute('r:id') ||
      s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ||
      '';
    let path = target[rid] || '';
    path = path.startsWith('/') ? path.slice(1) : 'xl/' + path.replace(/^\.\//, '');
    const src = await z.read(path);
    if (!src) continue;

    const rows: string[][] = [];
    let lastRow = -1;
    for (const r of kids(parseXml(src), 'row')) {
      const ri = r.getAttribute('r') ? Number(r.getAttribute('r')) - 1 : lastRow + 1;
      lastRow = ri;
      const row: string[] = [];
      rows[ri] = row;
      let lastCol = -1;
      for (const c of kids(r, 'c')) {
        const t = c.getAttribute('t');
        const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
        const sIdx = Number(c.getAttribute('s') || 0);
        let val =
          t === 's'
            ? shared[Number(v)] ?? ''
            : t === 'inlineStr'
            ? kids(c, 't')
                .map((x) => x.textContent || '')
                .join('')
            : t === 'b'
            ? v === '1'
              ? 'Ja'
              : 'Nej'
            : v;
        if (!t && v && dateStyles.has(sIdx) && /^\d+(\.\d+)?$/.test(v)) {
          val = excelDateToIso(Number(v));
        }
        const ci = c.getAttribute('r') ? colIndex(c.getAttribute('r')!) : lastCol + 1;
        lastCol = ci;
        row[ci] = val ?? '';
      }
    }

    out.push({
      name: s.getAttribute('name') || 'Blad',
      rows: Array.from(rows, (r) => Array.from(r || [], (x) => (x == null ? '' : String(x)))),
    });
  }
  return out;
}

/* ---------------- Skriva .xlsx ---------------- */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

const crc32 = (b: Uint8Array) => {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function createZipBlob(files: Array<[string, string]>): Blob {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let off = 0;
  const le = (n: number, w: number) => {
    const a = new Uint8Array(w);
    for (let i = 0; i < w; i++) a[i] = (n >>> (8 * i)) & 0xff;
    return a;
  };

  for (const [name, text] of files) {
    const nb = enc.encode(name);
    const db = enc.encode(text);
    const crc = crc32(db);
    const head = [
      le(0x04034b50, 4),
      le(20, 2),
      le(0x0800, 2),
      le(0, 2),
      le(0, 4),
      le(crc, 4),
      le(db.length, 4),
      le(db.length, 4),
      le(nb.length, 2),
      le(0, 2),
      nb,
    ];
    const cd = [
      le(0x02014b50, 4),
      le(20, 2),
      le(20, 2),
      le(0x0800, 2),
      le(0, 2),
      le(0, 4),
      le(crc, 4),
      le(db.length, 4),
      le(db.length, 4),
      le(nb.length, 2),
      le(0, 2),
      le(0, 2),
      le(0, 2),
      le(0, 2),
      le(0, 4),
      le(off, 4),
      nb,
    ];
    parts.push(...head, db);
    central.push(...cd);
    off += head.reduce((s, a) => s + a.length, 0) + db.length;
  }

  const csize = central.reduce((s, a) => s + a.length, 0);
  const end = [
    le(0x06054b50, 4),
    le(0, 2),
    le(0, 2),
    le(files.length, 2),
    le(files.length, 2),
    le(csize, 4),
    le(off, 4),
    le(0, 2),
  ];

  const allArrays = [...parts, ...central, ...end];
  const totalBytes = allArrays.reduce((s, a) => s + a.byteLength, 0);
  const merged = new Uint8Array(totalBytes);
  let pos = 0;
  for (const a of allArrays) {
    merged.set(a, pos);
    pos += a.byteLength;
  }

  return new Blob([merged.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

const escXml = (s: unknown) =>
  String(s ?? '')
    .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');

const colName = (i: number) => {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

export function writeWorkbookBlob(sheets: ExportSheetInput[]): Blob {
  const safeSheets = sheets.length
    ? sheets
    : [{ name: 'Tom', headers: ['Information'], rows: [['Inga rader att exportera']] }];

  const sheetXml = ({ headers, rows, moneyCols = [] }: ExportSheetInput) => {
    const moneySet = new Set(moneyCols);
    const all = [headers, ...rows];
    const nData = all.length;
    const widths = headers.map((h, i) =>
      Math.min(
        56,
        Math.max(
          10,
          String(h).length + 2,
          ...rows.map((r) => String(r[i] ?? '').length)
        ) + 2
      )
    );

    const cell = (v: unknown, ci: number, rn: number, isHeader: boolean) => {
      const ref = colName(ci) + rn;
      const st = isHeader ? ' s="1"' : moneySet.has(ci) ? ' s="2"' : '';
      if (!isHeader && typeof v === 'number' && Number.isFinite(v)) {
        return `<c r="${ref}"${st}><v>${v}</v></c>`;
      }
      return `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${escXml(
        v === true ? 'Ja' : v === false ? 'Nej' : v
      )}</t></is></c>`;
    };

    const xmlRows = all
      .map(
        (r, ri) =>
          `<row r="${ri + 1}">${r
            .map((v, ci) => cell(v, ci, ri + 1, ri === 0))
            .join('')}</row>`
      )
      .join('');

    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${widths
      .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
      .join('')}</cols><sheetData>${xmlRows}</sheetData><autoFilter ref="A1:${colName(
      Math.max(0, headers.length - 1)
    )}${nData}"/></worksheet>`;
  };

  const files: Array<[string, string]> = [
    [
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${safeSheets
        .map(
          (_, i) =>
            `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
        )
        .join('')}</Types>`,
    ],
    [
      '_rels/.rels',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    ],
    [
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${safeSheets
        .map(
          (s, i) =>
            `<sheet name="${escXml(s.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`
        )
        .join('')}</sheets></workbook>`,
    ],
    [
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${safeSheets
        .map(
          (_, i) =>
            `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`
        )
        .join('')}<Relationship Id="rId${safeSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    [
      'xl/styles.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0&quot; kr&quot;"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
    ],
    ...safeSheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)] as [string, string]),
  ];

  return createZipBlob(files);
}

export function triggerBlobDownload(blob: Blob, fileName: string): boolean {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 1500);
    return true;
  } catch {
    return false;
  }
}

export const toTsvText = (
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
) =>
  [headers, ...rows]
    .map((r) => r.map((v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t'))
    .join('\n');

/* ---------------- Fältkoll & Kolumnförslag ---------------- */

export function guessHeaderRowIndex(rows: string[][]): number {
  const idx = rows.findIndex((r) => (r || []).filter((c) => String(c ?? '').trim() !== '').length >= 2);
  return idx < 0 ? 0 : idx;
}

export function suggestPremiseMapping(headers: string[]): string[] {
  const used = new Set<string>();
  return headers.map((h) => {
    const clean = String(h || '').trim();
    if (!clean) return '';
    const match = PREMISE_IMPORT_FIELDS.find((f) => f.hints.test(clean) && !used.has(f.key));
    if (match) {
      used.add(match.key);
      return match.key;
    }
    return '';
  });
}

const PERSONAL_RE = /namn|rapportör|e-?post|e-?mail|mejl|telefon|tel\b|mobil|kontakt|portkod|kod|lösen|personnr|personnummer|ändrad av|utförare|beställ/i;

const USER_CHECK_COLS: Array<[string, RegExp]> = [
  ['Namn', /^(namn|för- och efternamn|name)$/i],
  ['E-post', /^(e-?post|e-?mail|mejl|epostadress)$/i],
  ['Roll', /^(roll|role|behörighet)$/i],
  ['Titel', /^(titel|befattning|yrkestitel|title)$/i],
  ['Telefon', /^(telefon|tel|mobil|phone)$/i],
];

const ORDER_CHECK_COLS: Array<[string, RegExp]> = [
  ['Datum', /^datum$/i],
  ['Vad', /^(vad|beskrivning|artikel)$/i],
  ['Beställdes av', /beställ/i],
  ['Verksamhet', /^verksamhet/i],
  ['Leverantör', /^leverantör/i],
  ['Driftkostnad', /^drift/i],
  ['Investering', /^invest/i],
  ['Status', /^status$/i],
];

const normHeader = (s: unknown) =>
  String(s ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s*\*$/, '')
    .replace(/\s+/g, ' ');

function classifyFieldCheckHeaders(headers: string[]): {
  kind: string;
  where: string;
  map: string[];
} {
  const n = headers.map(normHeader);

  const um = headers.map(
    (h) => (USER_CHECK_COLS.find(([, re]) => re.test(String(h).trim())) || [''])[0]
  );
  if (
    um.includes('E-post') &&
    um.includes('Namn') &&
    headers.filter((h) => String(h ?? '').trim() !== '').length <= 8
  ) {
    return {
      kind: 'Användare',
      where: 'Inställningar / Admin → Användare → Importera användare',
      map: um,
    };
  }

  const om = headers.map(
    (h) => (ORDER_CHECK_COLS.find(([, re]) => re.test(String(h).trim())) || [''])[0]
  );
  if (
    om.includes('Vad') &&
    om.includes('Leverantör') &&
    (om.includes('Driftkostnad') || om.includes('Investering'))
  ) {
    return {
      kind: 'Beställningslista',
      where: 'Ekonomi → Beställningslista',
      map: om,
    };
  }

  const pm = suggestPremiseMapping(headers).map(
    (k) => PREMISE_IMPORT_FIELDS.find((f) => f.key === k)?.label || ''
  );
  if (pm.filter(Boolean).length >= 2) {
    return {
      kind: 'Lokaler',
      where: 'Lokaler / Import & Export → Importera Excel',
      map: pm,
    };
  }

  return {
    kind: 'Okänd – ingen import passar ännu',
    where: '',
    map: headers.map(() => ''),
  };
}

function detectKind(values: string[]): string {
  const filled = values.map((v) => String(v ?? '').trim()).filter(Boolean);
  if (!filled.length) return 'tom';
  const share = (re: RegExp) => filled.filter((v) => re.test(v)).length / filled.length;
  if (share(/^[^@\s]+@[^@\s]+\.[^@\s]+$/) > 0.6) return 'e-post';
  if (
    share(/^\d{4}-\d{2}-\d{2}/) > 0.6 ||
    (share(/^\d{5}(\.\d+)?$/) > 0.8 && filled.every((x) => +x > 30000 && +x < 60000))
  ) {
    return 'datum';
  }
  if (share(/^\+?[\d\s-]{7,}$/) > 0.6 && share(/^0|^\+46/) > 0.5) return 'telefon';
  if (share(/^-?[\d\s]+([.,]\d+)?$/) > 0.8) return 'tal';
  if (share(/^(ja|nej|x|true|false|sant|falskt)$/i) > 0.8) return 'ja/nej';
  const avg = filled.reduce((s, x) => s + x.length, 0) / filled.length;
  return avg > 60 ? 'lång text' : 'text';
}

export async function runFieldCheckOnFiles(files: File[]): Promise<FieldCheckSheetReport[]> {
  const out: FieldCheckSheetReport[] = [];
  for (const f of files) {
    try {
      const sheets = await readWorkbookFile(f);
      for (const s of sheets) {
        const rows = s.rows || [];
        const hi = guessHeaderRowIndex(rows);
        const head = (rows[hi] || []).map((h) => String(h ?? '').trim());
        const data = rows.slice(hi + 1).filter((r) => (r || []).some((c) => String(c ?? '').trim() !== ''));
        if (!head.some(Boolean) && !data.length) continue;

        const c = classifyFieldCheckHeaders(head);

        const cols: FieldCheckColumn[] = head
          .map((h, i) => {
            const vals = data.map((r) => String(r[i] ?? ''));
            const nonEmpty = vals.filter((v) => v.trim() !== '');
            return {
              name: h || `(kolumn ${i + 1} utan rubrik)`,
              filled: nonEmpty.length,
              pct: data.length ? Math.round((100 * nonEmpty.length) / data.length) : 0,
              kind: detectKind(vals),
              unique: new Set(nonEmpty.map((v) => v.trim().toLowerCase())).size,
              mappedField: c.map[i] || '',
              personal: PERSONAL_RE.test(h),
            };
          })
          .filter((colItem) => colItem.filled > 0 || !colItem.name.startsWith('('));

        out.push({
          file: f.name,
          sheet: s.name,
          headerRow: hi + 1,
          rows: data.length,
          kind: c.kind,
          where: c.where,
          cols,
        });
      }
    } catch (err) {
      out.push({
        file: f.name,
        sheet: '',
        headerRow: 0,
        rows: 0,
        kind: 'Fel',
        where: '',
        cols: [],
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
  return out;
}

export function formatFieldCheckReportText(reports: FieldCheckSheetReport[]): string {
  const lines = [
    'FÄLTKOLL – Lokalsamordning Vård & Omsorg',
    `Gjord ${new Date().toLocaleString('sv-SE')}. Innehåller bara kolumnrubriker och antal – inga cellvärden.`,
    '',
  ];
  for (const s of reports) {
    if (s.error) {
      lines.push(`## ${s.file}: kunde inte läsas (${s.error})`, '');
      continue;
    }
    lines.push(
      `## ${s.file} – flik "${s.sheet}"`,
      `Passar: ${s.kind}${s.where ? ` (${s.where})` : ''}. Rubrikrad ${s.headerRow}, ${s.rows} rader.`
    );
    s.cols.forEach((c) => {
      lines.push(
        `- ${c.name}: ${c.filled}/${s.rows} ifyllda (${c.pct} %), ${c.kind}, ${c.unique} olika${
          c.mappedField ? ` → ${c.mappedField}` : ' → (kopplas inte)'
        }${c.personal ? ' [personuppgift?]' : ''}`
      );
    });
    lines.push('');
  }
  return lines.join('\n');
}
