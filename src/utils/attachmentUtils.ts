import { WorkspaceAttachmentScope } from '../types/index.ts';

export const ATTACHMENT_MAX_BYTES = 2.5 * 1024 * 1024; // 2.5 MB per file

export function normalizeFolderPath(raw?: string): string {
  const cleaned = String(raw || '/')
    .trim()
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/');
  if (!cleaned || cleaned === '/') return '/';
  const withLead = cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
  return withLead.length > 1 && withLead.endsWith('/') ? withLead.slice(0, -1) : withLead;
}

export function joinFolderPath(parentPath: string, folderName: string): string {
  const base = normalizeFolderPath(parentPath);
  const seg = String(folderName || '')
    .trim()
    .replace(/[/\\]+/g, '-')
    .replace(/^\.+$/, '');
  if (!seg) return base;
  return base === '/' ? `/${seg}` : `${base}/${seg}`;
}

export function nextAttachmentVersion(current?: string): string {
  const parsed = parseInt(String(current || '1.0').split('.')[0], 10);
  const nextMajor = Number.isFinite(parsed) && parsed >= 1 ? parsed + 1 : 2;
  return `${nextMajor}.0`;
}

export function formatAttachmentBytes(bytes?: number): string {
  const b = Number(bytes) || 0;
  if (b <= 0) return '0 B';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export interface AttachmentTemplateDef {
  id: string;
  label: string;
  fileName: string;
  buildContent: (ctx: {
    scope: WorkspaceAttachmentScope;
    entityTitle?: string;
    propertyName?: string;
    authorName: string;
    dateIso: string;
  }) => string;
}

export const ATTACHMENT_TEMPLATES: AttachmentTemplateDef[] = [
  {
    id: 'sba-protokoll',
    label: 'SBA-checklista & egenkontroll',
    fileName: 'SBA-egenkontroll.txt',
    buildContent: ({ entityTitle, propertyName, authorName, dateIso }) =>
      [
        'HÄLSA-, VÅRD- OCH OMSORGSFÖRVALTNINGEN · EXEMPELKOMMUNEN',
        'SBA-EGENKONTROLL & BRANDSKYDDSBILAGA',
        '====================================================',
        `Datum:      ${dateIso.slice(0, 10)}`,
        `Upprättad:  ${authorName}`,
        `Lokal:      ${propertyName || 'Ej angiven'}`,
        `Objekt:     ${entityTitle || 'Ärende / Projekt'}`,
        '',
        'KONTROLLPUNKTER:',
        '[ ] Utrymningsvägar fria och belysta',
        '[ ] Branddörrar och dörrstängare kontrollerade (ej uppställda)',
        '[ ] Handbrandsläckare och inomhusbrandposter åtkomliga',
        '[ ] Automatiskt brandlarm / detektorer utan felindikering',
        '[ ] Åtgärdsbehov dokumenterade i ärende/arbetsorder',
        '',
        'Noteringar:',
        '- ',
      ].join('\n'),
  },
  {
    id: 'besiktningsprotokoll',
    label: 'Besiktningsprotokoll',
    fileName: 'Besiktningsprotokoll.txt',
    buildContent: ({ entityTitle, propertyName, authorName, dateIso }) =>
      [
        'BESIKTNINGSPROTOKOLL · LOKALSAMORDNING Fastighetssystem',
        '====================================================',
        `Datum:        ${dateIso.slice(0, 10)}`,
        `Besiktningsman: ${authorName}`,
        `Lokal:        ${propertyName || 'Ej angiven'}`,
        `Uppdrag:      ${entityTitle || 'Projekt / Ärende'}`,
        '',
        '1. OMFATTNING',
        '   Genomgång av utfört arbete, funktion och åtkomlighet.',
        '',
        '2. IAKTTAGELSER & BRISTER',
        '   - Inga anmärkningar noterade / Ange eventuella restpunkter:',
        '',
        '3. BESLUT',
        '   [ ] Godkänd utan anmärkning',
        '   [ ] Godkänd med mindre anmärkning (åtgärdas senast: YYYY-MM-DD)',
        '   [ ] Ej godkänd — ny besiktning krävs',
      ].join('\n'),
  },
  {
    id: 'arbetsorderbilaga',
    label: 'Arbetsorderbilaga & instruktion',
    fileName: 'Arbetsorderbilaga.txt',
    buildContent: ({ entityTitle, propertyName, authorName, dateIso }) =>
      [
        'ARBETSORDERBILAGA · TEKNISK INSTRUKTION',
        '====================================================',
        `Datum:      ${dateIso.slice(0, 10)}`,
        `Handläggare: ${authorName}`,
        `Lokal:      ${propertyName || 'Ej angiven'}`,
        `Ärende:     ${entityTitle || '-'}`,
        '',
        'UPPDRAGSBESKRIVNING & ÅTKOMST:',
        '- Kontakta enhetschef/vaktmästeri på plats före tillträde till boendemiljö.',
        '- Säkerställ att porttelefon/passagesystem återställs i normalläge efter avslutat jobb.',
        '- Bifoga foton före/efter i filfliken och återrapportera via leverantörslänk.',
      ].join('\n'),
  },
  {
    id: 'gransdragningsbilaga',
    label: 'Gränsdragningsbilaga (Ansvar)',
    fileName: 'Gransdragningsbilaga.txt',
    buildContent: ({ entityTitle, propertyName, authorName, dateIso }) =>
      [
        'GRÄNSDRAGNINGSBILAGA · ANSVARSFÖRDELNING',
        '====================================================',
        `Datum:      ${dateIso.slice(0, 10)}`,
        `Ansvarig:   ${authorName}`,
        `Lokal:      ${propertyName || 'Ej angiven'}`,
        `Referens:   ${entityTitle || '-'}`,
        '',
        'PARTER:',
        '- Fastighetsägare (Stadsfastigheter / extern värd): Byggnad, stomme, fasad, VVS-stammar.',
        '- Fastighetssystem Lokalsamordning: Verksamhetsspecifikt passagesystem, trygghetslarm, anpassningar.',
        '- Verksamhet: Daglig skötsel, lös inredning, SBA-egenkontroll.',
        '',
        'ÖVERENSKOMMELSE FÖR DETTA ÄRENDE:',
        '- ',
      ].join('\n'),
  },
];

export function textToDataUrl(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  const b64 = btoa(binary);
  return `data:text/plain;charset=utf-8;base64,${b64}`;
}

function isFileProtocolRuntime(): boolean {
  try {
    return typeof window !== 'undefined' && window.location?.protocol === 'file:';
  } catch {
    return false;
  }
}

function isStandaloneAttachmentContext(): boolean {
  try {
    if (isFileProtocolRuntime()) return true;
    if (typeof window !== 'undefined') {
      const w = window as unknown as { __OMNI_STANDALONE__?: boolean };
      if (w.__OMNI_STANDALONE__ === true) return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Returnerar ordnade kandidat-URL:er för en bilaga så att fristående körning (file:// / HTML)
 * först provar relativ sökväg (./assets/...) istället för hårdkodad rot-URL (/assets/...).
 */
export function resolveAttachmentUrlCandidates(rawUrl?: string | null): string[] {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return [];
  if (/^(data:|blob:|https?:\/\/)/i.test(trimmed)) {
    return [trimmed];
  }
  if (trimmed.startsWith('/')) {
    const relative = `./${trimmed.replace(/^\/+/, '')}`;
    if (isFileProtocolRuntime()) {
      return [relative];
    }
    if (isStandaloneAttachmentContext()) {
      return [relative, trimmed];
    }
    return [trimmed, relative];
  }
  return [trimmed];
}

export function getPrimaryAttachmentUrl(rawUrl?: string | null): string {
  const candidates = resolveAttachmentUrlCandidates(rawUrl);
  return candidates[0] || String(rawUrl || '').trim();
}

export async function fetchAttachmentWithFallback(
  rawUrl: string
): Promise<{ response: Response; resolvedUrl: string } | null> {
  const candidates = resolveAttachmentUrlCandidates(rawUrl);
  const expectsHtml = /\.html?([?#]|$)/i.test(rawUrl);

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate);
      if (!res.ok) continue;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      // Skydda mot att SPA-fallback returnerar index.html (200 OK) för saknade bilagor
      if (!expectsHtml && contentType.includes('text/html')) {
        continue;
      }
      return { response: res, resolvedUrl: candidate };
    } catch {
      // Prova nästa kandidat utan att krascha
    }
  }
  return null;
}

export function buildMissingAttachmentMessage(fileName?: string): string {
  const label = fileName ? ` ”${fileName}”` : '';
  if (isStandaloneAttachmentContext()) {
    return `Bilagan${label} kunde inte laddas i fristående läge. Placera tillhörande bilagemapp (t.ex. assets/) bredvid HTML-filen eller öppna appen via lokal webbserver (localhost).`;
  }
  return `Bilagan${label} kunde inte hittas på servern. Kontrollera att filen finns kvar eller ladda upp den på nytt.`;
}

