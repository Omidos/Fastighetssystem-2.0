import type { BoundaryParty, BoundaryRule, PropertyDoc } from '../types/index.ts';
import { RESP_AREAS } from './fastighetDomain.ts';
import type { PdfRun } from './pdfMaskGeometry.ts';

export const SCAN_PARTIES = ['Fastighetsägaren', 'Verksamheten', 'Hyresgästen', 'KT sköter', 'Gemensamt'] as const;
export type ReviewedBoundary = { area: string; responsible: BoundaryParty; page: number };
export type BoundaryProposal = { area: string; responsible: BoundaryParty | ''; page: number };
const aliases: Partial<Record<typeof RESP_AREAS[number], string>> = {
  'Ventilation (OVK)': 'ventilation|ovk',
  'El och belysning': 'el|belysning',
  'Byggnad och ytskikt': 'byggnad|ytskikt|fasad|tak',
  'Lås och nycklar': 'lås|nycklar',
  'Utemiljö och snö': 'utemiljö|snöröjning|halkbekämpning',
  Brand: 'brand|brandskydd|brandlarm|sba',
  Passage: 'passage|passersystem|passagesystem|kortläsare',
  Larm: 'larm|inbrottslarm|trygghetslarm',
  Hiss: 'hiss|hissar',
  Städ: 'städ|städning',
};
const fold = (s: string) => s.normalize('NFKC').toLocaleLowerCase('sv-SE').replace(/\s+/g,' ').trim();
const exactWord = (s: string, word: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])(?:${word})(?![\\p{L}\\p{N}])`,'u').test(s);
const partyTerms: [BoundaryParty,string][] = [
  ['Fastighetsägaren','fastighetsägare(?:n)?|hyresvärd(?:en)?|hv'],
  ['Verksamheten','verksamhet(?:en)?'],
  ['Hyresgästen','hyresgäst(?:en)?|lokalnyttjare|hg'],
  ['KT sköter','kt sköter'],
  ['Gemensamt','gemensamt|delat ansvar'],
];
const parties = (s: string) => partyTerms.filter(([,words]) => exactWord(s,words)).map(([party]) => party);
const areas = (s: string) => RESP_AREAS.filter(area =>
  exactWord(s,aliases[area] || fold(area).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')));
const midX = (v: PdfRun) => v.box.x + v.box.width / 2;

function visualRows(runs: PdfRun[]) {
  const rows: { y: number; runs: PdfRun[] }[] = [];
  for (const run of [...runs].sort((a,b) => a.box.y-b.box.y)) {
    const y = run.box.y + run.box.height/2;
    const row = rows.at(-1);
    if (row && Math.abs(y-row.y) < Math.min(0.012,Math.max(0.005,run.box.height*0.52))) row.runs.push(run);
    else rows.push({y,runs:[run]});
  }
  return rows.map(({runs}) => runs.sort((a,b) => midX(a)-midX(b)));
}

// OCR remains in memory. Persist only reviewed responsibility, area and source page.
export function proposeScannedBoundaries(pages: {number:number; lines?: PdfRun[][]}[]): BoundaryProposal[] {
  const byArea = new Map<string, { first: number; guesses: Set<BoundaryParty> }>();
  for (const page of pages) {
    let columns: { x:number; party:BoundaryParty }[] = [];
    for (const row of visualRows((page.lines ?? []).flat().slice(0,6000))) {
      const rowText = fold(row.map(run=>run.text).join(' '));
      const hits = areas(rowText);
      const marked = row.filter(run=>/^[x×✓✔]$/iu.test(run.text.trim()));
      const headings = row.flatMap(run => {
        const one = parties(fold(run.text));
        return one.length === 1 && !/[,:;.!?]/.test(run.text) ? [{x:midX(run),party:one[0]}] : [];
      });
      if (!hits.length && new Set(headings.map(h=>h.party)).size >= 2 &&
          headings.at(-1)!.x - headings[0].x >= 0.1) { columns = headings; continue; }

      if (hits.length !== 1) continue;
      const listed = parties(rowText);
      const suffix = rowText.match(/[:;–—|]\s*([^:;–—|]+)$/)?.[1];
      const looksExplicit = Boolean(suffix && parties(suffix).length) ||
        /\b(ansvar(?:ar|et)?|underhåll|bekostar|sköter|äger)\b/u.test(rowText);
      if (!columns.length && !looksExplicit && !marked.length) continue;
      let guess: BoundaryParty | '' = '';
      if (looksExplicit && listed.length === 1) guess = listed[0];
      if (!listed.length && columns.length && marked.length === 1) {
        const closest = columns.map(c=>({...c,d:Math.abs(c.x-midX(marked[0]))})).sort((a,b)=>a.d-b.d);
        if (closest[0].d < 0.09 && closest[1].d-closest[0].d > 0.035) guess=closest[0].party;
      }
      const area = hits[0];
      const entry = byArea.get(area) ?? {first:page.number,guesses:new Set<BoundaryParty>()};
      if (guess) { if (!entry.guesses.size) entry.first=page.number; entry.guesses.add(guess); }
      byArea.set(area,entry);
    }
  }
  return [...byArea].map(([area,v]) => ({area,page:v.first,responsible:v.guesses.size===1?[...v.guesses][0]:''}));
}

export function checkedScannedBoundaries(value: unknown, propertyId: string, existing: BoundaryRule[]): ReviewedBoundary[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > RESP_AREAS.length) throw new Error('Ogiltiga gränsdragningar.');
  const used = new Set<string>();
  return value.map(raw => {
    const area = RESP_AREAS.find(a=>a===raw?.area);
    const responsible = SCAN_PARTIES.find(p=>p===raw?.responsible);
    const page = raw?.page;
    if (!area || !responsible || !Number.isInteger(page) || page<1 || page>40 || used.has(area)) {
      throw new Error('Välj ett känt område, ansvarig och giltig sida för varje gränsdragning.');
    }
    if (existing.some(b=>b.propertyId===propertyId && fold(b.area)===fold(area))) {
      throw new Error(`Det finns redan en gränsdragning för ${area}. Ladda om och granska den befintliga regeln.`);
    }
    used.add(area);
    return {area,responsible,page};
  });
}

export function sourceForScannedBoundary(doc: PropertyDoc, page: number) {
  return { sourceDocumentId:doc.id, sourcePage:page, note:`Granskad från skannat ${doc.kind === 'Gränsdragningslista' ? 'dokument' : 'avtal'}, sida ${page}.` };
}
