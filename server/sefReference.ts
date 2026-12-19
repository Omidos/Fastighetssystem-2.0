import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { BoundaryParty, BoundaryRule } from '../src/types/index.ts';

export const SEF_REFERENCE_DOCUMENT_ID = 'sef-reference-pdf';
const MAX_PACKAGE_BYTES = 8 * 1024 * 1024;
const PARTIES = new Set<BoundaryParty>(['Fastighetsägaren', 'Verksamheten', 'Gemensamt', 'Oklart']);

type ReferenceRow = {
  area: string;
  section: string;
  responsible: BoundaryParty;
  note: string;
  sourcePage: number;
  takeoverSchedule?: string;
};
type ReferencePackage = { format: 'fastighet-sef-reference-v1'; title: string; pdf: string; rows: ReferenceRow[] };

function cleanText(value: unknown, max: number, allowEmpty = false): string {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u001f\u007f]/u.test(value) || (!allowEmpty && !value.trim())) {
    throw new Error('Underlaget innehåller ett ogiltigt textfält.');
  }
  return value.trim();
}
function parsePackage(input: unknown): ReferencePackage {
  const x = input as Record<string, unknown> | null;
  if (!x || x.format !== 'fastighet-sef-reference-v1' || !Array.isArray(x.rows) || x.rows.length < 1 || x.rows.length > 500) {
    throw new Error('Välj en giltig SEF-underlagsfil för Fastighetssystem.');
  }
  const title = cleanText(x.title, 180);
  if (!/\.pdf$/i.test(title) || /[/\\]/.test(title)) throw new Error('Ogiltigt PDF-namn.');
  if (typeof x.pdf !== 'string' || x.pdf.length > MAX_PACKAGE_BYTES - 128 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(x.pdf)) {
    throw new Error('Original-PDF saknas eller är för stor.');
  }
  const pdf = Buffer.from(x.pdf, 'base64');
  if (pdf.toString('base64') !== x.pdf || pdf.subarray(0, 5).toString() !== '%PDF-' ||
    !pdf.subarray(-4096).includes('%%EOF')) throw new Error('Originalfilen är inte en giltig PDF.');
  const seen = new Set<string>();
  const rows = x.rows.map((r): ReferenceRow => {
    if (!r || typeof r !== 'object' || !PARTIES.has(r.responsible) ||
      !Number.isInteger(r.sourcePage) || r.sourcePage < 1 || r.sourcePage > 999) {
      throw new Error('En rad saknar giltigt ansvar eller sida.');
    }
    const area = cleanText(r.area, 250);
    const section = cleanText(r.section, 160);
    const note = cleanText(r.note, 1400, true);
    const takeoverSchedule = r.takeoverSchedule === undefined ? undefined : cleanText(r.takeoverSchedule, 160);
    const key = `${r.sourcePage}|${section}|${area}`.toLocaleLowerCase('sv');
    if (seen.has(key)) throw new Error('Underlaget innehåller dubbla rader.');
    seen.add(key);
    return { area, section, responsible: r.responsible, note, sourcePage: r.sourcePage, takeoverSchedule };
  });
  return { format: x.format, title, pdf: x.pdf, rows };
}
const packagePath = (root: string) => path.join(root, '.fastighet-sef-reference.json');

export function readSefReference(root: string) {
  const target = packagePath(root);
  try {
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.size > MAX_PACKAGE_BYTES) return undefined;
    return parsePackage(JSON.parse(fs.readFileSync(target, 'utf8')));
  } catch {
    return undefined;
  }
}

export function importSefReference(root: string, input: unknown): { count: number; alreadyImported: boolean } {
  const ref = parsePackage(input);
  const bytes = JSON.stringify(ref);
  if (Buffer.byteLength(bytes) > MAX_PACKAGE_BYTES) throw new Error('SEF-underlaget är för stort.');
  const previous = readSefReference(root);
  if (previous && JSON.stringify(previous) === bytes) return { count: ref.rows.length, alreadyImported: true };
  const temp = path.join(root, `.fastighet-sef-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', mode: 0o600 });
    // Publishes in one step and never replaces an existing reference, even if another instance imports concurrently.
    fs.linkSync(temp, packagePath(root));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new Error('Ett annat SEF-underlag finns redan. Det har inte skrivits över.');
    }
    throw new Error('Kunde inte spara SEF-underlaget i den lokala datamappen.');
  } finally {
    try { fs.unlinkSync(temp); } catch { /* temp not created */ }
  }
  return { count: ref.rows.length, alreadyImported: false };
}

export function withSefReference(root: string, existing: BoundaryRule[]): BoundaryRule[] {
  const ref = readSefReference(root);
  if (!ref) return existing;
  // Only supersede the displayed legacy standard, never property overrides stored in the database.
  return [...existing.filter(row => row.propertyId !== 'global-sef'), ...ref.rows.map((row, i): BoundaryRule => ({
    ...row, id: `sef-reference-${i + 1}`, propertyId: 'global-sef',
    sourceDocumentId: SEF_REFERENCE_DOCUMENT_ID, updatedAt: '',
  }))];
}
