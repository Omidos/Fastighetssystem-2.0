export const DOCUMENT_CATEGORIES = [
  'avtal',
  'ritningar',
  'garanti',
  'dokumentation',
  'lathundar',
  'bilder',
  'ekonomi',
  'projekt',
  'korrespondens',
  'besiktning',
  'ovrigt',
] as const;

export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  avtal: 'Avtal',
  ritningar: 'Ritningar',
  garanti: 'Garanti',
  dokumentation: 'Dokumentation',
  lathundar: 'Lathundar',
  bilder: 'Bilder',
  ekonomi: 'Ekonomi',
  projekt: 'Projektunderlag',
  korrespondens: 'Korrespondens',
  besiktning: 'Besiktning / kontroll',
  ovrigt: 'Övrigt',
};

export type DocumentMatchClassification = 'exact' | 'review' | 'none';
export type DocumentMatchSource = 'path' | 'pdf_text' | 'ocr' | 'none';

export interface PropertyMatchTarget {
  id: string;
  name?: string;
  objectNo?: string;
  propertyCode?: string;
  propertyDesignation?: string;
  address?: string;
  aliases?: string[];
}

export interface PropertyMatchCandidate {
  propertyId: string;
  propertyName: string;
  score: number;
  reason: string;
}

export interface DocumentMatchResult {
  category: DocumentCategory;
  categoryConfidence: 'high' | 'medium' | 'low';
  categoryReason: string;
  propertyId: string;
  propertyName: string;
  propertyConfidence: 'high' | 'medium' | 'none';
  propertyReason: string;
  classification: DocumentMatchClassification;
  matchSource: DocumentMatchSource;
  candidates: PropertyMatchCandidate[];
}

export function normalizeSwedishText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('å', 'a')
    .replaceAll('ä', 'a')
    .replaceAll('ö', 'o')
    .replace(/[^a-z0-9:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const CATEGORY_KEYWORDS: Array<{ category: DocumentCategory; keywords: string[] }> = [
  { category: 'ekonomi', keywords:['delfaktura','slutfaktura','faktura','a conto','aconto','offert','bestallning','kostnadskalkyl','budget','kreditfaktura'] },
  { category: 'besiktning', keywords:['besiktningsprotokoll','besiktning','egenkontroll','kontrollprotokoll'] },
  { category: 'projekt', keywords:['projektplan','projektunderlag','projektprotokoll','motesprotokoll','tidplan','projektbeskrivning'] },
  { category: 'korrespondens', keywords:['korrespondens','e post','brev','mejl'] },
  {
    category: 'avtal',
    keywords: [
      'avtal',
      'hyresavtal',
      'lokalhyresavtal',
      'kontrakt',
      'serviceavtal',
      'tillaggsavtal',
      'uppsagning',
      'gransdragning',
      'gransdragningslista',
      'bilaga avtal',
      'hyresvillkor',
    ],
  },
  {
    category: 'ritningar',
    keywords: [
      'ritning',
      'ritningar',
      'planritning',
      'situationsplan',
      'fasadritning',
      'sektionsritning',
      'relationsritning',
      'a-ritning',
      'k-ritning',
      'vvs-ritning',
      'elritning',
      'dwg',
      'plan 1',
      'plan 2',
      'plan 0',
      'bottenvaning',
    ],
  },
  {
    category: 'garanti',
    keywords: ['garanti', 'garantibevis', 'garantitid', 'garantibesiktning', 'reklamation'],
  },
  {
    category: 'lathundar',
    keywords: ['lathund', 'lathundar', 'checklista', 'rutin', 'handbok', 'anvandarmanual', 'snabbguide'],
  },
  {
    category: 'dokumentation',
    keywords: [
      'dokumentation',
      'drift',
      'skotsel',
      'besiktning',
      'besiktningsprotokoll',
      'ovk',
      'protokoll',
      'intyg',
      'brandskydd',
      'sba',
      'manual',
      'instruktion',
      'energideklaration',
      'radon',
      'serviceavtal',
      'underhall',
    ],
  },
  {
    category: 'bilder',
    keywords: ['bild', 'bilder', 'foto', 'foton', 'fotografi', 'img', 'photo'],
  },
];

function containsKeyword(haystack: string, keyword: string): boolean {
  const normKw = normalizeSwedishText(keyword);
  if (!normKw) return false;
  if (normKw.includes(' ')) {
    return haystack.includes(normKw);
  }
  const tokens = haystack.split(' ');
  return tokens.some((t) => t === normKw || (normKw.length >= 5 && t.startsWith(normKw)));
}

function detectCategory(
  pathText: string,
  fileText: string,
  contentText: string,
  mimeType?: string,
  fileName?: string
): { category: DocumentCategory; confidence: 'high' | 'medium' | 'low'; reason: string; fromContent: boolean } {
  // 2. Check file name
  for (const entry of CATEGORY_KEYWORDS) {
    for (const kw of entry.keywords) {
      if (containsKeyword(fileText, kw)) {
        return {
          category: entry.category,
          confidence: 'high',
          reason: `Filnamn matchar "${DOCUMENT_CATEGORY_LABELS[entry.category]}"`,
          fromContent: false,
        };
      }
    }
  }

  // 3. Check extracted PDF text / OCR content
  if (contentText) {
    for (const entry of CATEGORY_KEYWORDS) {
      for (const kw of entry.keywords) {
        if (containsKeyword(contentText, kw)) {
          return {
            category: entry.category,
            confidence: 'medium',
            reason: `Dokumenttext/OCR matchar "${DOCUMENT_CATEGORY_LABELS[entry.category]}"`,
            fromContent: true,
          };
        }
      }
    }
  }

  // 1. Check folder path segments first (strongest signal)
  for (const entry of CATEGORY_KEYWORDS) {
    for (const kw of entry.keywords) {
      if (containsKeyword(pathText, kw)) {
        return {
          category: entry.category,
          confidence: 'high',
          reason: `Mappsökväg matchar "${DOCUMENT_CATEGORY_LABELS[entry.category]}"`,
          fromContent: false,
        };
      }
    }
  }

  // 4. Image MIME / extension fallback -> bilder
  const lowerName = (fileName || '').toLowerCase();
  if ((mimeType && mimeType.startsWith('image/')) || /\.(png|jpe?g|webp|gif|bmp|tif|tiff)$/i.test(lowerName)) {
    return {
      category: 'bilder',
      confidence: 'high',
      reason: 'Bildfil (filtyp)',
      fromContent: false,
    };
  }

  return {
    category: 'ovrigt',
    confidence: 'low',
    reason: 'Ingen tydlig kategori (standard: Övrigt)',
    fromContent: false,
  };
}

function hasWholeToken(haystack: string, needle: string): boolean {
  if (!haystack || !needle) return false;
  const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'i').test(haystack);
}

function scoreProperty(
  prop: PropertyMatchTarget,
  pathAndFile: string,
  contentText: string
): { score: number; reason: string; fromContent: boolean } {
  let bestScore = 0;
  let bestReason = '';
  let fromContent = false;

  const tryField = (rawVal: string | undefined, label: string, pathWeight: number, contentWeight: number, minLen = 3) => {
    const norm = normalizeSwedishText(rawVal || '');
    if (!norm || norm.length < minLen) return;
    if (hasWholeToken(pathAndFile, norm)) {
      if (pathWeight > bestScore) {
        bestScore = pathWeight;
        bestReason = `${label} "${rawVal}" i filnamn/mapp`;
        fromContent = false;
      }
      return;
    }
    // Also check substring match for longer distinctive names (>= 6 chars)
    if (norm.length >= 6 && pathAndFile.includes(norm)) {
      const subScore = Math.max(10, pathWeight - 12);
      if (subScore > bestScore) {
        bestScore = subScore;
        bestReason = `${label} "${rawVal}" i sökväg`;
        fromContent = false;
      }
      return;
    }
    if (contentText) {
      if (hasWholeToken(contentText, norm)) {
        if (contentWeight > bestScore) {
          bestScore = contentWeight;
          bestReason = `${label} "${rawVal}" i PDF-text/OCR`;
          fromContent = true;
        }
      } else if (norm.length >= 6 && contentText.includes(norm)) {
        const subContent = Math.max(10, contentWeight - 10);
        if (subContent > bestScore) {
          bestScore = subContent;
          bestReason = `${label} "${rawVal}" i dokumenttext`;
          fromContent = true;
        }
      }
    }
  };

  // Object number (allow 3+ digits or exact code)
  const objNo = (prop.objectNo || '').trim();
  if (objNo.length >= 3) {
    tryField(objNo, 'Objektsnr', 95, 88, 3);
    // Also match without leading zeros if >= 3 digits remain
    const trimmedZero = objNo.replace(/^0+/, '');
    if (trimmedZero.length >= 3 && trimmedZero !== objNo) {
      tryField(trimmedZero, 'Objektsnr', 80, 72, 3);
    }
  }

  tryField(prop.propertyCode, 'Fastighetskod', 90, 82, 3);
  tryField(prop.propertyDesignation, 'Fastighetsbeteckning', 92, 86, 4);
  tryField(prop.name, 'Fastighetsnamn', 88, 80, 4);
  tryField(prop.address, 'Adress', 82, 74, 5);
  for (const address of (prop.address || '').split(/[,;\n]/)) {
    const street = address.trim().replace(/\s+\d.*$/, '').trim();
    if (street !== address.trim() && normalizeSwedishText(street).length >= 5) tryField(street, 'Gatunamn (kontrollera nummer)', 65, 60, 5);
  }
  for (const part of (prop.name || '').split(/[()]/).map(p=>p.trim())) {
    if (part !== prop.name) tryField(part, 'Del av fastighetsnamn', 65, 60, 5);
  }
  for (const alias of prop.aliases || []) tryField(alias, 'Verksamhetsnamn', 85, 79, 4);

  return { score: bestScore, reason: bestReason, fromContent };
}

export function matchDocumentToPropertyAndCategory(input: {
  relativePath: string;
  fileName: string;
  mimeType?: string;
  extractedText?: string;
  textSource?: 'pdf_text' | 'ocr';
  properties: PropertyMatchTarget[];
}): DocumentMatchResult {
  const cleanRel = (input.relativePath || '').replace(/\\/g, '/');
  const dirPart = cleanRel.includes('/') ? cleanRel.slice(0, cleanRel.lastIndexOf('/')) : '';
  const pathText = normalizeSwedishText(dirPart);
  const fileText = normalizeSwedishText(input.fileName || '');
  const pathAndFile = `${pathText} ${fileText}`.trim();
  const contentText = normalizeSwedishText(input.extractedText || '');

  const cat = detectCategory(pathText, fileText, contentText, input.mimeType, input.fileName);

  const scored: Array<PropertyMatchCandidate & { fromContent: boolean }> = [];
  for (const prop of input.properties || []) {
    if (!prop || !prop.id) continue;
    const res = scoreProperty(prop, pathAndFile, contentText);
    if (res.score > 0) {
      scored.push({
        propertyId: prop.id,
        propertyName: prop.name || prop.objectNo || prop.address || prop.id,
        score: res.score,
        reason: res.reason,
        fromContent: res.fromContent,
      });
    }
  }
  scored.sort((a, b) => b.score - a.score);

  const top = scored[0] || null;
  const second = scored[1] || null;
  const unambiguous = Boolean(top && (!second || top.score - second.score >= 12));

  let propertyConfidence: 'high' | 'medium' | 'none' = 'none';
  if (top) {
    if (top.score >= 80 && unambiguous) {
      propertyConfidence = 'high';
    } else {
      propertyConfidence = 'medium';
    }
  }

  let classification: DocumentMatchClassification = 'none';
  if (propertyConfidence === 'high' && cat.confidence !== 'low') {
    classification = 'exact';
  } else if (top || cat.confidence !== 'low') {
    classification = 'review';
  } else {
    classification = 'none';
  }

  let matchSource: DocumentMatchSource = 'none';
  if (top?.fromContent || cat.fromContent) {
    matchSource = input.textSource || 'pdf_text';
  } else if (top || cat.confidence !== 'low') {
    matchSource = 'path';
  }

  return {
    category: cat.category,
    categoryConfidence: cat.confidence,
    categoryReason: cat.reason,
    propertyId: top && unambiguous ? top.propertyId : '',
    propertyName: top && unambiguous ? top.propertyName : '',
    propertyConfidence,
    propertyReason: top ? (!unambiguous ? 'Flera möjliga fastigheter: ' + scored.slice(0,3).map(p=>p.propertyName).join(', ') : top.reason) : 'Ingen fastighet hittades',
    classification,
    matchSource,
    candidates: scored.slice(0, 3).map(({ propertyId, propertyName, score, reason }) => ({
      propertyId,
      propertyName,
      score,
      reason,
    })),
  };
}
