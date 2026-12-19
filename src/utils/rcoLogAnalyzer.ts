/**
 * REN RAM-BASERAD RCO-LOGGANALYSATOR (INGEN PERSISTENT LAGRING)
 *
 * - Endast för teknisk felsökning (larm, batterier, felkoder, falsklarm, handhavande vs systemfel).
 * - Får ALDRIG användas för spårning eller kartläggning av personal.
 * - Körs 100 % i webbläsarens tillfälliga RAM-minne och raderas direkt efter analys.
 * - Rör aldrig IndexedDB, localStorage, sessionStorage, cookies eller nätverk.
 * - Maskerar FULLSTÄNDIGA personnamn (både förnamn & efternamn), kort-/tagg-/användar-ID,
 *   personnummer, e-postadresser och telefonnummer INNAN data returneras eller visas.
 */

export type RcoCategoryKey = 'fel' | 'handhavandefel' | 'batteri' | 'sakerhetslarm';

export interface PiiScrubStats {
  surnamesMasked: number;
  idsMasked: number;
  emailsMasked: number;
  phonesMasked: number;
  linesProcessed: number;
}

export interface RcoColumnMapping {
  timestampCol: number; // -1 om ingen
  domainCol: number;
  verksamhetCol: number;
  unitCol: number;
  eventCol: number;
  personCol: number;
}

export interface RcoLogEntry {
  id: number;
  lineNumber: number;
  timestamp: string;
  domain: string;
  verksamhet: string;
  unit: string;
  eventText: string;
  rawScrubbed: string;
  columnsScrubbed: string[];
  categories: RcoCategoryKey[];
  isRawFallback: boolean;
}

export interface RcoAnalysisResult {
  fileName: string;
  fileSize: number;
  delimiter: string | null;
  delimiterLabel: string;
  hasHeaderRow: boolean;
  headers: string[];
  detectedMapping: RcoColumnMapping;
  patternConfirmed: boolean;
  isRawFallback: boolean;
  piiStats: PiiScrubStats;
  /** Redan maskerade rader i RAM — råa personuppgifter behålls aldrig. */
  scrubbedLines: string[];
  entries: RcoLogEntry[];
}

export interface RcoGroupSummary {
  key: string;
  total: number;
  fel: number;
  handhavandefel: number;
  batteri: number;
  sakerhetslarm: number;
}

export const RCO_CATEGORY_META: Record<
  RcoCategoryKey,
  { label: string; description: string; accent: string }
> = {
  fel: {
    label: 'Fel',
    description: 'Tekniska fel, kommunikations-, central- och systemfel',
    accent: '#dc2626',
  },
  handhavandefel: {
    label: 'Handhavandefel',
    description: 'Pinkodfel, ogiltig kod/kort, kodtimeout, nekad behörighet',
    accent: '#d97706',
  },
  batteri: {
    label: 'Batteri',
    description: 'Låg batterinivå, batterifel eller ackumulatorvarning',
    accent: '#0284c7',
  },
  sakerhetslarm: {
    label: 'Säkerhetslarm',
    description: 'Inbrott, överfall/hotkod, dörrlarm, sektioner och sabotage',
    accent: '#7c3aed',
  },
};

/* ---------------- Personuppgiftsrensning (PII) i RAM ---------------- */

const EMAIL_RE = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;

// Svenska & internationella telefonnummer utan att träffa YYYY-MM-DD eller HH:MM:SS
const PHONE_RE =
  /(?<![\d:-])(?:\+46|0046|0)(?:[\s-]?\d){7,10}(?![\d:-])|\b(?:tel|telefon|mobil|tfn)[:.\s]+\+?[\d\s()-]{6,15}\b/gi;

// Svenska personnummer / samordningsnummer (10 eller 12 siffror; bevarar org.nr där mm >= 20)
const PNR_RE = /\b(?:19|20)?(\d{2})(0[1-9]|1[0-2])([0-3]\d|[6-9]\d)[-+\s]?(\d{4})\b/g;

// Indirekta personidentifierare i passage-/larmloggar (kortnummer, tagg-ID, användar-ID, AD-konto)
const PERSON_ID_RE =
  /(\b(?:kortnr|kortnummer|kort-?id|tagg|taggnr|tagg-?id|card|cardno|card-?id|badge|uid|userid|användar-?id|ad-?konto|ad)\s*[:=#]\s*)([A-Za-z0-9._-]{2,28})/gi;

// Etiketterade personfält i RCO-loggar (1 eller flera ord)
const LABELLED_NAME_RE =
  /(\b(?:användare|namn|person|kortinnehavare|innehavare|operatör|utförd av|handläggare|user|cardholder)\s*[:=]\s*)([A-ZÅÄÖa-zåäöéü'-]+(?:\s*,\s*[A-ZÅÄÖa-zåäöéü'-]+|(?:\s+[A-ZÅÄÖa-zåäöéü'-]+){0,3}))/gi;

// "Efternamn, Förnamn" (vanligt i RCO M5 / R-CARD M5)
const LAST_COMMA_FIRST_RE =
  /\b([A-ZÅÄÖ][a-zåäöéü'-]{1,28})\s*,\s*([A-ZÅÄÖ][a-zåäöéü'-]{1,28})\b/g;

// Två versalinledda ord i fri text som kan vara "Förnamn Efternamn"
const TWO_WORD_NAME_RE =
  /\b([A-ZÅÄÖ][a-zåäöéü'-]{1,22})\s+([A-ZÅÄÖ][a-zåäöéü'-]{2,26}(?:-[A-ZÅÄÖ][a-zåäöéü'-]{2,22})?)\b/g;

// Ord som INTE ska tolkas som personnamn (tekniska RCO-begrepp, domäner, lokaltyper, orter, veckodagar)
const NON_PERSON_WORDS = new Set([
  'exempelstaden', 'stad', 'fastighet', 'rco', 'm5', 'card', 'r-card', 'omni', 'stadsfastigheter',
  'särskilt', 'boende', 'hemtjänst', 'dagverksamhet', 'gruppbostad', 'vårdboende',
  'korttidsboende', 'servicebostad', 'mötesplats', 'kontor', 'förvaltning', 'enhet',
  'domän', 'verksamhet', 'fastighet', 'lokal', 'byggnad', 'entré', 'huvudentré',
  'personalentré', 'bakdörr', 'trapphus', 'korridor', 'källare', 'vind', 'plan', 'våning',
  'dörr', 'dörrlarm', 'dörrcentral', 'läsare', 'kortläsare', 'central', 'centralapparat',
  'undercentral', 'nod', 'buss', 'sektion', 'larmsektion', 'zon', 'område', 'larmområde',
  'inbrott', 'inbrottslarm', 'överfall', 'överfallslarm', 'hotkod', 'sabotage', 'sabotagelarm',
  'brand', 'brandlarm', 'utrymning', 'utrymningslarm', 'trygghetslarm', 'säkerhetslarm',
  'batteri', 'batterifel', 'batterinivå', 'låg', 'lågt', 'ackumulator', 'spänning', 'nätfel',
  'fel', 'systemfel', 'tekniskt', 'kommunikation', 'kommunikationsfel', 'offline', 'online',
  'kontakt', 'ingen', 'timeout', 'kodtimeout', 'pinkod', 'pinkodfel', 'ogiltig', 'ogiltigt',
  'felaktig', 'felaktigt', 'okänd', 'okänt', 'spärrad', 'spärrat', 'nekad', 'nekat',
  'tillträde', 'behörighet', 'saknar', 'handhavande', 'handhavandefel', 'access', 'denied',
  'granted', 'door', 'forced', 'held', 'open', 'alarm', 'fault', 'error', 'battery', 'low',
  'normal', 'återställt', 'återställd', 'kvitterad', 'kvitterat', 'larm', 'varning', 'info',
  'passagesystem', 'passerkort', 'tagg', 'nyckel', 'porttelefon', 'hiss', 'ovk', 'sba',
  'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag',
  'januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti',
  'september', 'oktober', 'november', 'december',
  'norr', 'söder', 'öster', 'väster', 'centrum', 'limhamn', 'fosie', 'hyllie', 'oxie',
  'husie', 'kirseberg', 'rosengård', 'bunkeflo', 'slottsstaden', 'västra', 'hamnen',
  'gatan', 'vägen', 'torget', 'allén', 'plan', 'huset', 'hemmet', 'gården', 'parken',
]);

function isLikelyTechOrPlaceWord(word: string): boolean {
  const lower = word.toLowerCase();
  if (NON_PERSON_WORDS.has(lower)) return true;
  if (/(gatan|vägen|torget|stigen|allén|gränd|platsen|boendet|hemmet|gården|central|läsare|dörr|larm|sektion|fel|enhet|avdelning|vård)$/i.test(lower)) {
    return true;
  }
  return false;
}

function scrubPersonCellValue(raw: string, stats: PiiScrubStats): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '-' || trimmed === '—' || trimmed === '[PERSON ANONYMISERAD]') {
    return trimmed;
  }
  // Fullständig anonymisering av personkolumnen — varken förnamn, efternamn eller ID får visas
  stats.surnamesMasked += 1;
  return '[PERSON ANONYMISERAD]';
}

export function scrubLinePii(rawLine: string, stats: PiiScrubStats): string {
  let line = rawLine;

  // 1. E-postadresser
  line = line.replace(EMAIL_RE, () => {
    stats.emailsMasked += 1;
    return '[E-POST MASKERAD]';
  });

  // 2. Svenska personnummer / samordningsnummer
  line = line.replace(PNR_RE, () => {
    stats.idsMasked += 1;
    return '[PERSONNR MASKERAT]';
  });

  // 3. Indirekta personidentifierare (kortnummer, tagg-ID, AD-konto, användar-ID)
  line = line.replace(PERSON_ID_RE, (_m, prefix: string) => {
    stats.idsMasked += 1;
    return `${prefix}[ID MASKERAT]`;
  });

  // 4. Telefonnummer
  line = line.replace(PHONE_RE, (match) => {
    const digits = match.replace(/\D/g, '');
    if (digits.length < 7) return match;
    stats.phonesMasked += 1;
    return '[TELEFON MASKERAD]';
  });

  // 5a. Etiketterade personfält — hela namnet anonymiseras (varken förnamn eller efternamn kvarstår)
  line = line.replace(LABELLED_NAME_RE, (_m, prefix: string, namePart: string) => {
    const trimmed = namePart.trim();
    if (!trimmed || trimmed === '[PERSON' || trimmed.startsWith('[')) return `${prefix}${namePart}`;
    if (isLikelyTechOrPlaceWord(trimmed)) return `${prefix}${namePart}`;
    stats.surnamesMasked += 1;
    return `${prefix}[PERSON ANONYMISERAD]`;
  });

  // 5b. "Efternamn, Förnamn" i löptext/kolumn — hela namnet anonymiseras
  line = line.replace(LAST_COMMA_FIRST_RE, (full, last: string, first: string) => {
    if (isLikelyTechOrPlaceWord(last) || isLikelyTechOrPlaceWord(first)) return full;
    stats.surnamesMasked += 1;
    return '[PERSON ANONYMISERAD]';
  });

  // 5c. Tvåordsnamn ("Förnamn Efternamn") i övrig text — hela namnet anonymiseras
  line = line.replace(TWO_WORD_NAME_RE, (full, first: string, last: string) => {
    if (isLikelyTechOrPlaceWord(first) || isLikelyTechOrPlaceWord(last)) return full;
    // Undvik förkortningar helt i versaler
    if (first === first.toUpperCase() || last === last.toUpperCase()) return full;
    stats.surnamesMasked += 1;
    return '[PERSON ANONYMISERAD]';
  });

  return line;
}

/* ---------------- Avgränsare, kolumnigenkänning & klassificering ---------------- */

const DELIMITER_CANDIDATES: Array<{ sep: string; label: string }> = [
  { sep: '\t', label: 'Tabb (\\t)' },
  { sep: ';', label: 'Semikolon (;)' },
  { sep: '|', label: 'Lodrätt streck (|)' },
  { sep: ',', label: 'Komma (,)' },
];

function splitByDelimiter(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === sep) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectDelimiter(sampleLines: string[]): { sep: string | null; label: string; consistent: boolean } {
  const probe = sampleLines.slice(0, 30).filter((l) => l.trim().length > 0);
  if (probe.length === 0) return { sep: null, label: 'Rå rad (fallback)', consistent: false };

  let best: { sep: string; label: string; score: number; consistent: boolean } | null = null;

  for (const cand of DELIMITER_CANDIDATES) {
    const counts = probe.map((l) => splitByDelimiter(l, cand.sep).length);
    const multi = counts.filter((c) => c >= 3);
    if (multi.length < Math.max(1, Math.ceil(probe.length * 0.5))) continue;

    // Kontrollera kolumnkonsekvens
    const freq = new Map<number, number>();
    for (const c of counts) freq.set(c, (freq.get(c) || 0) + 1);
    const topCount = Math.max(...freq.values());
    const consistency = topCount / probe.length;
    const score = multi.length * 2 + consistency * 10 + (cand.sep === '\t' || cand.sep === ';' ? 1 : 0);

    if (!best || score > best.score) {
      best = {
        sep: cand.sep,
        label: cand.label,
        score,
        consistent: consistency >= 0.7,
      };
    }
  }

  if (best) {
    return { sep: best.sep, label: best.label, consistent: best.consistent };
  }

  // Kontrollera minst 2 mellanslag som kolumnavgränsare
  const multiSpaceCounts = probe.map((l) => l.trim().split(/\s{2,}/).length);
  if (multiSpaceCounts.filter((c) => c >= 3).length >= Math.ceil(probe.length * 0.6)) {
    return { sep: '  ', label: 'Flera mellanslag', consistent: false };
  }

  return { sep: null, label: 'Rå rad (fallback)', consistent: false };
}

function splitRow(line: string, sep: string | null): string[] {
  if (!sep) return [line.trim()];
  if (sep === '  ') return line.trim().split(/\s{2,}/).map((s) => s.trim());
  return splitByDelimiter(line, sep);
}

const HEADER_HINT_RE =
  /^(datum|tid|tidpunkt|timestamp|date|time|domän|domain|verksamhet|enhet|lokal|fastighet|händelse|meddelande|event|larm|text|beskrivning|enhet\/dörr|dörr|läsare|sektion|användare|person|namn|kortinnehavare|kategori|typ|status|prioritet)$/i;

function looksLikeHeaderRow(cells: string[]): boolean {
  if (cells.length < 2) return false;
  // Om raden innehåller en tydlig ISO-tidpunkt är det sannolikt en datarad
  if (cells.some((c) => /\d{4}-\d{2}-\d{2}/.test(c))) return false;
  const headerHits = cells.filter((c) => HEADER_HINT_RE.test(c.trim())).length;
  return headerHits >= 2;
}

function guessMapping(headers: string[], sampleRows: string[][]): RcoColumnMapping {
  const m: RcoColumnMapping = {
    timestampCol: -1,
    domainCol: -1,
    verksamhetCol: -1,
    unitCol: -1,
    eventCol: -1,
    personCol: -1,
  };

  headers.forEach((h, idx) => {
    const clean = h.trim().toLowerCase();
    if (m.timestampCol === -1 && /^(datum|tid|tidpunkt|timestamp|date|time|skapad)/.test(clean)) {
      m.timestampCol = idx;
    } else if (m.domainCol === -1 && /^(domän|domain|kund|område|site|system)/.test(clean)) {
      m.domainCol = idx;
    } else if (m.verksamhetCol === -1 && /^(verksamhet|enhet|avdelning|boende|fastighet|lokal|objekt)/.test(clean)) {
      m.verksamhetCol = idx;
    } else if (m.unitCol === -1 && /^(dörr|läsare|central|nod|sektion|terminal|punkt|enhet\/dörr|adress)/.test(clean)) {
      m.unitCol = idx;
    } else if (m.personCol === -1 && /^(användare|person|namn|kortinnehavare|innehavare|operatör|user)/.test(clean)) {
      m.personCol = idx;
    } else if (m.eventCol === -1 && /^(händelse|meddelande|event|beskrivning|larm|text|orsak|detalj)/.test(clean)) {
      m.eventCol = idx;
    }
  });

  // Innehållsbaserad gissning om rubriker saknades
  if (sampleRows.length > 0) {
    const colCount = headers.length;
    if (m.timestampCol === -1) {
      for (let c = 0; c < colCount; c++) {
        const hits = sampleRows.filter((r) => /\d{4}-\d{2}-\d{2}|\d{2}:\d{2}:\d{2}/.test(r[c] || '')).length;
        if (hits >= Math.ceil(sampleRows.length * 0.5)) {
          m.timestampCol = c;
          break;
        }
      }
    }
    if (m.eventCol === -1) {
      // Välj den kolumn med längst genomsnittlig text eller mest larm/felord
      let bestCol = -1;
      let bestScore = 0;
      for (let c = 0; c < colCount; c++) {
        if (c === m.timestampCol || c === m.domainCol || c === m.verksamhetCol || c === m.personCol) continue;
        const avgLen =
          sampleRows.reduce((s, r) => s + (r[c] || '').length, 0) / Math.max(1, sampleRows.length);
        const kwHits = sampleRows.filter((r) => classifyRcoText(r[c] || '').length > 0).length;
        const score = avgLen + kwHits * 25;
        if (score > bestScore) {
          bestScore = score;
          bestCol = c;
        }
      }
      m.eventCol = bestCol;
    }
  }

  return m;
}

/* ---------------- Klassificering i 4 händelsekategorier ---------------- */

const BATTERI_RE =
  /batteri|battery|låg(?:t)?\s+batteri|batterifel|batterinivå|battery\s*low|ackumulator|backupbatteri|byt\s+batteri|svagt\s+batteri/i;

const HANDHAVANDE_RE =
  /pinkod|pin-?kod|fel\s+kod|felaktig\s+(?:pin|kod|tagg|kort)|ogiltig(?:t)?\s+(?:pin|kod|kort|tagg|bricka)|kodtimeout|pin\s*timeout|timeout\s+(?:kod|pin)|okän(?:d|t)\s+(?:kort|tagg|kod|användare)|spärra(?:d|t)\s+(?:kort|tagg|kod)|saknar\s+behörighet|ej\s+behörig|neka(?:d|t)\s+tillträde|access\s+denied|invalid\s+(?:pin|code|card)|wrong\s+(?:pin|code)|handhavande/i;

const SAKERHETSLARM_RE =
  /inbrott|överfall|hotkod|duress|dörrlarm|dörr\s+(?:öppen\s+för\s+länge|uppbruten|forcerad|ej\s+stängd)|door\s+(?:forced|held)|uppbruten|forcerad|sektion(?:slarm|\s+\d+)?|larmsektion|säkerhetslarm|sabotage(?:larm)?|brandlarm|utrymningslarm|nödöppning|larm\s+utlöst|alarm\s+triggered/i;

const TEKNISKT_FEL_RE =
  /systemfel|tekniskt\s+fel|kommunikationsfel|comm\s*(?:error|fault|fail)|offline|ingen\s+kontakt|kontakt\s+förlorad|bussfel|läsarfel|centralfel|spänningsbortfall|nätbortfall|nätfel|strömavbrott|hårdvarufel|minnesfel|databasfel|anslutningsfel|synkfel|modulfel|kortslutning|avbrott\s+i\s+slinga|slingfel|\bfault\b|\berror\b|\bfel\b/i;

export function classifyRcoText(text: string): RcoCategoryKey[] {
  const cats: RcoCategoryKey[] = [];
  if (BATTERI_RE.test(text)) cats.push('batteri');
  if (HANDHAVANDE_RE.test(text)) cats.push('handhavandefel');
  if (SAKERHETSLARM_RE.test(text)) cats.push('sakerhetslarm');
  // Undvik att pinkodfel/batterifel/handhavandefel automatiskt räknas som tekniskt systemfel
  const cleanedForTech = text
    .replace(HANDHAVANDE_RE, ' ')
    .replace(BATTERI_RE, ' ');
  if (TEKNISKT_FEL_RE.test(cleanedForTech)) cats.push('fel');
  return cats;
}

function extractInlineField(line: string, keys: RegExp): string {
  const m = line.match(keys);
  return m?.[1]?.trim() || '';
}

function extractTimestampFallback(line: string): string {
  const m = line.match(
    /\b(\d{4}-\d{2}-\d{2}(?:[T\s]\d{2}:\d{2}(?::\d{2})?)?|\d{2}\.\d{2}\.\d{4}\s+\d{2}:\d{2}(?::\d{2})?|\d{2}:\d{2}:\d{2})\b/
  );
  return m?.[1] || '';
}

function buildEntriesFromScrubbed(
  scrubbedLines: string[],
  delimiter: string | null,
  hasHeaderRow: boolean,
  mapping: RcoColumnMapping,
  isRawFallback: boolean,
  piiStats: PiiScrubStats
): RcoLogEntry[] {
  const startIdx = hasHeaderRow ? 1 : 0;
  const entries: RcoLogEntry[] = [];

  for (let i = startIdx; i < scrubbedLines.length; i++) {
    const rawLine = scrubbedLines[i];
    if (!rawLine.trim()) continue;

    const rawCells = splitRow(rawLine, delimiter);
    // Extra personkolumns-rensning om en kolumn är utpekad som personkolumn
    const cells = rawCells.map((cell, idx) =>
      idx === mapping.personCol ? scrubPersonCellValue(cell, piiStats) : cell
    );

    const timestamp =
      (mapping.timestampCol >= 0 ? cells[mapping.timestampCol] : '') ||
      extractTimestampFallback(rawLine) ||
      '—';

    const domain =
      (mapping.domainCol >= 0 ? cells[mapping.domainCol] : '') ||
      extractInlineField(rawLine, /(?:domän|domain|dom)\s*[:=]\s*([^;|,\t]+)/i) ||
      'Okänd domän';

    const verksamhet =
      (mapping.verksamhetCol >= 0 ? cells[mapping.verksamhetCol] : '') ||
      extractInlineField(rawLine, /(?:verksamhet|enhet|lokal|boende|fastighet)\s*[:=]\s*([^;|,\t]+)/i) ||
      'Okänd verksamhet';

    const unit =
      (mapping.unitCol >= 0 ? cells[mapping.unitCol] : '') ||
      extractInlineField(rawLine, /(?:dörr|läsare|sektion|central|enhet)\s*[:=]\s*([^;|,\t]+)/i) ||
      '';

    const eventText =
      (mapping.eventCol >= 0 ? cells[mapping.eventCol] : '') ||
      (isRawFallback ? rawLine : cells.filter((_, idx) => idx !== mapping.timestampCol && idx !== mapping.personCol).join(' · ')) ||
      rawLine;

    const combinedForClassification = `${eventText} ${unit} ${rawLine}`;
    const categories = classifyRcoText(combinedForClassification);

    entries.push({
      id: i,
      lineNumber: i + 1,
      timestamp,
      domain,
      verksamhet,
      unit,
      eventText,
      rawScrubbed: rawLine,
      columnsScrubbed: cells,
      categories,
      isRawFallback,
    });
  }

  return entries;
}

export async function decodeRcoTxtInRam(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('windows-1252').decode(buf);
  }
}

/**
 * Läser och analyserar en .txt-loggfil 100 % i RAM.
 * All PII (efternamn, e-post, telefon) maskeras innan något returneras.
 */
export async function analyzeRcoLogFileInRam(file: File): Promise<RcoAnalysisResult> {
  const rawText = (await decodeRcoTxtInRam(file)).replace(/^\uFEFF/, '');
  const rawLines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);

  const piiStats: PiiScrubStats = {
    surnamesMasked: 0,
    idsMasked: 0,
    emailsMasked: 0,
    phonesMasked: 0,
    linesProcessed: rawLines.length,
  };

  // Maskera ALLA rader i RAM omedelbart innan någon tolkning eller visning sker
  const scrubbedLines = rawLines.map((line) => scrubLinePii(line, piiStats));

  const detected = detectDelimiter(scrubbedLines);
  const firstCells = scrubbedLines.length > 0 ? splitRow(scrubbedLines[0], detected.sep) : [];
  const hasHeaderRow = Boolean(detected.sep && looksLikeHeaderRow(firstCells));

  const maxCols = Math.max(
    firstCells.length,
    ...scrubbedLines.slice(0, 40).map((l) => splitRow(l, detected.sep).length),
    1
  );

  const headers = hasHeaderRow
    ? Array.from({ length: maxCols }, (_, i) => firstCells[i] || `Kolumn ${i + 1}`)
    : Array.from({ length: maxCols }, (_, i) => `Kolumn ${i + 1}`);

  const sampleRows = scrubbedLines
    .slice(hasHeaderRow ? 1 : 0, 30)
    .map((l) => splitRow(l, detected.sep));

  const detectedMapping = detected.sep
    ? guessMapping(headers, sampleRows)
    : {
        timestampCol: -1,
        domainCol: -1,
        verksamhetCol: -1,
        unitCol: -1,
        eventCol: -1,
        personCol: -1,
      };

  const hasReliableStructure = Boolean(
    detected.sep &&
      detected.consistent &&
      (hasHeaderRow || detectedMapping.eventCol >= 0) &&
      maxCols >= 3
  );

  const isRawFallback = !hasReliableStructure;
  const entries = buildEntriesFromScrubbed(
    scrubbedLines,
    detected.sep,
    hasHeaderRow,
    detectedMapping,
    isRawFallback,
    piiStats
  );

  return {
    fileName: file.name,
    fileSize: file.size,
    delimiter: detected.sep,
    delimiterLabel: detected.label,
    hasHeaderRow,
    headers,
    detectedMapping,
    patternConfirmed: hasReliableStructure,
    isRawFallback,
    piiStats,
    scrubbedLines,
    entries,
  };
}

/**
 * Tillämpar användarens bekräftade kolumnmönster direkt på de redan maskerade raderna i RAM.
 */
export function reapplyRcoPatternInRam(
  current: RcoAnalysisResult,
  nextMapping: RcoColumnMapping,
  hasHeaderRow: boolean,
  delimiter: string | null
): RcoAnalysisResult {
  const nextStats: PiiScrubStats = { ...current.piiStats };
  const firstCells = current.scrubbedLines.length > 0 ? splitRow(current.scrubbedLines[0], delimiter) : [];
  const maxCols = Math.max(
    firstCells.length,
    ...current.scrubbedLines.slice(0, 40).map((l) => splitRow(l, delimiter).length),
    1
  );
  const headers = hasHeaderRow
    ? Array.from({ length: maxCols }, (_, i) => firstCells[i] || `Kolumn ${i + 1}`)
    : Array.from({ length: maxCols }, (_, i) => `Kolumn ${i + 1}`);

  const isRawFallback = delimiter === null;
  const entries = buildEntriesFromScrubbed(
    current.scrubbedLines,
    delimiter,
    hasHeaderRow,
    nextMapping,
    isRawFallback,
    nextStats
  );

  const delimLabel =
    delimiter === null
      ? 'Rå rad (fallback)'
      : delimiter === '  '
      ? 'Flera mellanslag'
      : DELIMITER_CANDIDATES.find((d) => d.sep === delimiter)?.label || delimiter;

  return {
    ...current,
    delimiter,
    delimiterLabel: delimLabel,
    hasHeaderRow,
    headers,
    detectedMapping: nextMapping,
    patternConfirmed: !isRawFallback,
    isRawFallback,
    piiStats: nextStats,
    entries,
  };
}

export function summarizeRcoByKey(
  entries: RcoLogEntry[],
  field: 'domain' | 'verksamhet'
): RcoGroupSummary[] {
  const map = new Map<string, RcoGroupSummary>();
  for (const e of entries) {
    const key = e[field] || (field === 'domain' ? 'Okänd domän' : 'Okänd verksamhet');
    let g = map.get(key);
    if (!g) {
      g = { key, total: 0, fel: 0, handhavandefel: 0, batteri: 0, sakerhetslarm: 0 };
      map.set(key, g);
    }
    g.total += 1;
    for (const c of e.categories) {
      g[c] += 1;
    }
  }
  return Array.from(map.values()).sort((a, b) => b.total - a.total || a.key.localeCompare(b.key, 'sv'));
}
