import type { Property, PropertyDocKind } from '../types/index.ts';
import { readPropertyDesignation } from './propertyDesignation.ts';
import type { PdfMask, PdfRun } from './pdfMaskGeometry.ts';
import type { PageMasks } from './pdfRedaction.ts';
import { scrubTextInRam, type PrivacyScrubOptions } from './privacyScrubber.ts';
import { proposeScannedBoundaries, type BoundaryProposal } from './scannedBoundaries.ts';

export const BATCH_PDF_LIMIT = 50;
export const BATCH_PDF_FILE_BYTES = 24 * 1024 * 1024;
export const BATCH_PDF_TOTAL_BYTES = 300 * 1024 * 1024;
export const BATCH_PDF_KINDS = ['Hyresavtal', 'Hyresunderlag', 'Gränsdragningslista', 'Ritning', 'Serviceavtal', 'Övrigt'] as const satisfies readonly PropertyDocKind[];
export type BatchPdfKind = (typeof BATCH_PDF_KINDS)[number];

export type BatchPage = {
  number: number;
  masks: PdfMask[];
  issues: string[];
};
export type BatchPdfAnalysis = {
  propertyId: string;
  kind: BatchPdfKind | '';
  routeIssue: string;
  pages: BatchPage[];
  boundaryRows: BoundaryProposal[];
};
const fold = (s?: string) => (s || '').normalize('NFKC').toLocaleLowerCase('sv-SE').replace(/\s+/gu, ' ').trim();

const headings: [BatchPdfKind, RegExp][] = [
  ['Hyresavtal', /^(?:lokalhyresavtal|hyresavtal|hyreskontrakt|inhyrningsavtal|uthyrningsavtal)\b/u],
  ['Hyresunderlag', /^(?:hyresunderlag|hyresavi|hyresspecifikation|hyresberäkning|hyresfaktura)\b/u],
  ['Gränsdragningslista', /^(?:gränsdragningslista|gränsdragning|ansvarsfördelning|gränsdragningsbilaga)\b/u],
  ['Ritning', /^(?:ritning|planritning|situationsplan|sektionsritning|fasadritning|relationsritning|planlösning)\b/u],
  ['Serviceavtal', /^(?:serviceavtal|underhållsavtal)\b/u],
];
const labelledObject = /\b(?:objektnummer|objekt\s*nr\.?|obj\.?\s*nr\.?|förvaltningsobjekt|objektsnummer)\s*[:=]?\s*([a-z0-9][a-z0-9./-]{0,30})/gu;
const isWhole = (source: string, value: string) => {
  const pattern = value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^\\p{L}\\p{N}])${pattern}(?![\\p{L}\\p{N}])`, 'u').test(source);
};
const headingKinds = (page?: PageMasks) => {
  const sources = [page?.lines ?? [], page?.nativeLines ?? []];
  const lines = sources.flatMap(source => source.slice(0, 10).map(line => fold(line.map(run => run.text).join(' '))));
  return new Set(lines.flatMap(line => headings.filter(([, test]) => test.test(line)).map(([kind]) => kind)));
};
const objectNumbers = (lines: string[]) => lines.flatMap(line => [...line.matchAll(labelledObject)].map(match => match[1].replace(/\.$/u, '')));
const orderedLines = (page: PageMasks) => [...(page.lines ?? []), ...(page.nativeLines ?? [])]
  .map(line => fold(line.map(run => run.text).join(' '))).filter(Boolean);

export function routeBatchPdf(pages: PageMasks[], properties: Property[]) {
  const firstKinds = headingKinds(pages[0]);
  const allKinds = new Set(pages.flatMap(page => [...headingKinds(page)]));
  const mixedKinds = allKinds.size > 1;
  const kind: BatchPdfKind | '' = firstKinds.size === 1 && !mixedKinds ? [...firstKinds][0] : '';
  const active = properties.filter(property => !property.archived);
  const knownNumbers = new Map<string, Property[]>();
  for (const p of active) {
    const key = fold(p.objectNo);
    if (key) knownNumbers.set(key, [...(knownNumbers.get(key) ?? []), p]);
  }
  const lines = [...new Set(pages.flatMap(orderedLines))];
  const allText = lines.join(' ');
  const explicit = new Set(objectNumbers(lines));
  const corroborated = (p: Property) => [readPropertyDesignation(p), p.address].map(fold).some(value => value.length >= 5 && isWhole(allText, value));
  const candidates = active.filter(p => corroborated(p));
  const matched = [...new Set([...explicit].flatMap(number => (knownNumbers.get(number) ?? []).map(p => p.id)))];
  const conflict = explicit.size > 1 || matched.length > 1 || candidates.length > 1 ||
    (matched.length === 1 && candidates.length === 1 && candidates[0].id !== matched[0]);
  const propertyId = !conflict ? (matched[0] || (!explicit.size && candidates.length === 1 ? candidates[0].id : '')) : '';
  const routeIssue = [
    conflict ? 'Olika fastighetsuppgifter i dokumentet.' : !propertyId ? 'Fastigheten behöver väljas.' : !matched.length ? 'Fastigheten föreslås från adress eller beteckning. Kontrollera kopplingen.' : '',
    mixedKinds ? 'Olika dokumenttyper hittades i samma PDF.' : !kind ? 'Dokumenttypen behöver väljas.' : '',
  ].filter(Boolean).join(' ');
  const flaggedPages = new Map<number, string[]>();
  for (const page of pages) {
    const issues: string[] = [];
    if (mixedKinds && headingKinds(page).size) issues.push('Sidan har en rubrik som påverkar dokumenttypen.');
    const pageLines = orderedLines(page);
    if (conflict && (objectNumbers(pageLines).length || candidates.some(p =>
      [readPropertyDesignation(p), p.address].map(fold).some(value => value.length >= 5 && isWhole(pageLines.join(' '), value))
    ))) issues.push('Sidan innehåller fastighetsuppgifter som behöver jämföras.');
    if (issues.length) flaggedPages.set(page.number, issues);
  }
  return { propertyId, kind, routeIssue, flaggedPages };
}

const STRICT_OPTIONS: PrivacyScrubOptions = {
  maskPersonalIds: true, maskPhones: true, maskEmails: true,
  maskNames: true, maskBankAccounts: true, allowlistWords: [],
};
const riskLabels = /\b(?:underteckn\p{L}*|underskrift\p{L}*|signatur\p{L}*|namnförtydligande|personnummer|samordningsnummer|kontaktperson|födelsedatum)\b/iu;
function joinedLine(runs: PdfRun[]) {
  return runs.map(run => run.text).join(' ');
}

export function analyzeBatchPdf(
  pages: PageMasks[], properties: Property[], allowedRoleEmails: (propertyId: string) => string[] = () => [],
): BatchPdfAnalysis {
  const { flaggedPages, ...route } = routeBatchPdf(pages, properties);
  const scrubOptions = {
    ...STRICT_OPTIONS,
    approvedPublicEmails: route.propertyId && !route.routeIssue ? allowedRoleEmails(route.propertyId) : [],
  };
  const boundaries = !route.kind || route.kind === 'Hyresavtal' || route.kind === 'Gränsdragningslista'
    ? proposeScannedBoundaries(pages.map(page => ({
      number: page.number,
      lines: page.lines?.length ? page.lines : page.nativeLines,
    }))) : [];
  const pageResults = pages.map(page => {
    const issues = new Set(flaggedPages.get(page.number));
    const masks = new Map(page.masks.map(box => [JSON.stringify(box), box]));
    for (const source of [page.lines ?? [], page.nativeLines ?? []]) for (const line of source) {
      const value = joinedLine(line);
      if (riskLabels.test(value)) issues.add('Sida med underskrift eller känsligt fält.');
      if (scrubTextInRam(value, scrubOptions).totalMasked > 0) {
        issues.add('Föreslagen personmaskning behöver kontrolleras.');
        for (const run of line) if (run.box.width > 0 && run.box.height > 0) masks.set(JSON.stringify(run.box), run.box);
      }
    }
    const ocrWords = (page.lines ?? []).flat().map(r => r.text).join(' ').trim().split(/\s+/u).filter(Boolean).length;
    if (page.masks.length) issues.add('Föreslagen personmaskning behöver kontrolleras.');
    if (ocrWords < 12 || !Number.isFinite(page.ocrConfidence) || page.ocrConfidence! < 85) {
      issues.add('Textigenkänningen var för svag.');
    }
    if (route.kind === 'Ritning' && Math.max(page.width, page.height) > 1600) {
      issues.add('Stor ritning. Kontrollera läsbarheten i den maskerade kopian.');
    }
    if (boundaries.some(row => row.page === page.number)) issues.add('Ansvarspunkter behöver bekräftas.');
    if (route.kind === 'Hyresavtal' && page.number === pages.at(-1)?.number) issues.add('Kontrollera avtalets sista sida för underskrifter.');
    return { number: page.number, issues: [...issues], masks: [...masks.values()] };
  });
  return { ...route, pages: pageResults, boundaryRows: boundaries };
}
