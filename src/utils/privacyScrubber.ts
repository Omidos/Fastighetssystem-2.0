import { isRoleAddress } from './publicRoleContacts.ts';
/**
 * REN RAM-BASERAD TEXTTVÄTT / GDPR-ANONYMISERING
 * Konceptet är inspirerat av Malmö stads öppna verktyg malmostad/secretaries; implementationen är egen.
 *
 * - Körs 100 % lokalt i webbläsarens RAM-minne.
 * - Sparar aldrig källtext i IndexedDB, localStorage, sessionStorage eller nätverk.
 * - Stödjer både fritext, tabb-/Excel-exporter (t.ex. Reqs Arkiv - Felanmälan)
 *   och avtalstexter för AI-tolkning & sökning (bevarar tabbkolumner, org.nr,
 *   datum, hyresbelopp, uppsägningstid samt ärendenummer som RH-/FA-).
 */

export interface PrivacyScrubOptions {
  maskPersonalIds: boolean;
  maskPhones: boolean;
  maskEmails: boolean;
  maskNames: boolean;
  maskBankAccounts?: boolean;
  allowlistWords: string[];
  approvedPublicEmails?: string[];
}

export interface PrivacyScrubCounts {
  personalIds: number;
  phones: number;
  emails: number;
  names: number;
  bankAccounts: number;
}

export interface ContractAiHighlights {
  orgNumbers: string[];
  dates: string[];
  amounts: string[];
  noticeTerms: string[];
}

export interface PrivacyScrubResult {
  scrubbedText: string;
  counts: PrivacyScrubCounts;
  totalMasked: number;
  contractHighlights: ContractAiHighlights;
}

// Luhn-kontroll för 10-siffrigt svenskt personnummer (YYMMDDXXXX)
function isValidSwedishLuhn(tenDigits: string): boolean {
  if (!/^\d{10}$/.test(tenDigits)) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let digit = Number(tenDigits[i]);
    if (i % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  const check = (10 - (sum % 10)) % 10;
  return check === Number(tenDigits[9]);
}

function isValidPnrDate(mm: number, dd: number): boolean {
  if (mm < 1 || mm > 12) return false;
  // Normal dag 1-31 eller samordningsnummer 61-91
  return (dd >= 1 && dd <= 31) || (dd >= 61 && dd <= 91);
}

// Svenska organisationsnummer har månadssiffror >= 20 (t.ex. 556123-4567, 212000-1124)
const ORG_NR_RE = /\b(?:16)?(\d{2})([2-9]\d)(\d{2})-(\d{4})\b/g;

// Undvik falska träffar på externa ärendenummer som RH-2612041234, FA-261204-1234, ÄR-...
const PNR_RE = /(?<![A-Za-zÅÄÖåäö]-)\b(?:(19|20))?(\d{2})(\d{2})(\d{2})([-+ ]?)(\d{4})\b/g;
const EMAIL_RE = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
const PHONE_RE =
  /(?<![\d:-])(?:\+46|0046|0)(?:[ -]?\d){7,10}(?![\d:-])|\b(?:tel|telefon|mobil|tfn)[:. ]+\+?[\d ()-]{6,15}\b/gi;

const BANK_ACCOUNT_RE =
  /\b(?:SE\d{2}(?: ?\d{4}){5}|(?:bankgiro|bg|plusgiro|pg|kontonr|kontonummer|clearing)[:. -]*\d[\d -]{4,16}\d)\b/gi;

// Använd enbart horisontella mellanslag ([ \u00a0]) — aldrig \s som sväljer \t och \n i tabeller!
const NAME_PART = "[A-ZÅÄÖ][a-zåäöéü'-]+(?:-[A-ZÅÄÖ][a-zåäöéü'-]+)?";

const LABELLED_PERSON_RE = new RegExp(
  `(\\b(?:namn|anmälare|rapportör|kontakt|kontaktperson|handläggare|användare|kortinnehavare|operatör|utförd av|utförare|ändrad av|arkiverad av|utskrivet av|patient|brukare|anhörig|beställare|chef|enhetschef|sektionschef|avtalsansvarig|vår referens|er referens|referens|undertecknad|firmatecknare|ombud|mottagare|namnförtydligande|projektledare|hyresvärdens kontakt|hyresgästens kontakt|fastighetsansvarig|förvaltare)[ \\u00a0]*[:=][ \\u00a0\\t]*)(${NAME_PART}(?:,[ \\u00a0]*${NAME_PART}|(?:[ \\u00a0]+${NAME_PART}){1,2})?)`,
  'gi'
);

const LAST_COMMA_FIRST_RE = new RegExp(
  `\\b(${NAME_PART})[ \\u00a0]*,[ \\u00a0]*(${NAME_PART})\\b`,
  'g'
);

// Exempelhantering för namnlistor och signaturer.
const MULTI_CAP_NAME_RE = new RegExp(
  `\\b(${NAME_PART})[ \\u00a0]+(${NAME_PART})(?:[ \\u00a0]+(${NAME_PART}))?\\b`,
  'g'
);

// Exempelhantering för namnlistor och signaturer.
const SIGNATURE_NAME_RE = new RegExp(
  `(\\b(?:mvh|mv|med vänlig hälsning|hälsningar|tack|vh)(?:[,:.]?[ \\u00a0]+|[,:./][ \\u00a0]*\\r?\\n[ \\u00a0]*))(${NAME_PART}(?:[ \\u00a0]+${NAME_PART}){0,2})\\b`,
  'gi'
);
const SLASH_SIGNATURE_RE = new RegExp(
  `(\\/[ \\u00a0]*)([A-Za-zÅÄÖåäö][a-zåäöéü'-]+(?:[ \\u00a0]+${NAME_PART})?)(?=[\\s.,!?)\\]]|$)`,
  'g'
);

// Tabellkolumner som innehåller personnamn (t.ex. Reqs-export: Rapportör - Namn, Utförare, Ändrad av, Arkiverad av)
const PERSON_COLUMN_HEADER_RE =
  /^(rapportör(?:\s*-\s*namn)?|anmälare|utförare|ändrad\s*av|arkiverad\s*av|handläggare|kontaktperson|beställare|namn|användare|utskrivet\s*av)$/i;

// System-/gruppetiketter som ska bevaras i Utförare-kolumnen (ej enskilda personuppgifter)
const SYSTEM_GROUP_VALUE_RE =
  /^(?:\d+\.?\s*hvo\b|hvo\b|fastighet\b|intern\s*service\b|sef\b|kopal\b|exempelbolaget\b|rikshem\b|riksbyggen\b|trianon\b|brinova\b|certego\b|assemblin\b|ocab\b|drift\b|felanmälan\b|lokalsamordning\b|ej\s*tilldelad\b|ingen\b|-+$)/i;

const COMMON_SWEDISH_FIRST_NAMES = new Set([
  'anna', 'eva', 'maria', 'karin', 'kristina', 'lena', 'kerstin', 'ingrid', 'sara', 'emma',
  'linnea', 'sofia', 'elin', 'maja', 'alice', 'astrid', 'julia', 'hannah', 'hanna', 'ida',
  'linda', 'susanne', 'helena', 'birgitta', 'marie', 'elisabeth', 'ulrika', 'camilla', 'jenny',
  'johanna', 'malin', 'therese', 'asa', 'åsa', 'annika', 'monica', 'anette', 'carina', 'pia',
  'lars', 'mikael', 'anders', 'johan', 'erik', 'per', 'peter', 'thomas', 'tomas', 'jan',
  'daniel', 'fredrik', 'andreas', 'stefan', 'hans', 'mats', 'bengt', 'bo', 'nils', 'henrik',
  'martin', 'magnus', 'mattias', 'jonas', 'patrik', 'niklas', 'oskar', 'oscar', 'viktor',
  'victor', 'filip', 'william', 'lucas', 'lukas', 'liam', 'noah', 'oliver', 'elias', 'hugo',
  'karl', 'carl', 'sven', 'gustav', 'axel', 'david', 'simon', 'emil', 'anton', 'alexander',
  'robert', 'christian', 'kristian', 'björn', 'ulf', 'göran', 'håkan', 'leif', 'kjell', 'christer',
  'mohammed', 'muhammad', 'ali', 'ahmed', 'omar', 'hassan', 'fatima', 'amina', 'leila',
  'omid', 'reza', 'amir', 'samira', 'nadia', 'jasmin', 'jasmina', 'marko', 'ivan', 'elena',
  // Vanliga namn i kommunal drift/vård
  'sofie', 'sophie', 'lisa', 'josefin', 'josefine', 'rebecca', 'pauline', 'lina', 'pernilla',
  'helen', 'helene', 'hélène', 'liselotte', 'jeannette', 'lotta', 'cecilia', 'sandra', 'felicia',
  'catrin', 'tina', 'ilona', 'kajsa', 'diana', 'matilda', 'aneta', 'nelly', 'jennifer', 'edina',
  'nerma', 'nermana', 'nermin', 'natasa', 'natasja', 'fatmire', 'azhin', 'ardita', 'eljesa', 'xufe',
  'ilknur', 'morelia', 'joacim', 'joakim', 'almir', 'muslim', 'musse', 'samina', 'edvin', 'edwin',
  'dhama', 'bahaa', 'elvir', 'sultan', 'ann', 'ina', 'nikita', 'emmalie', 'emmali',
]);

const SWEDISH_SURNAME_SUFFIX_RE =
  /(sson|son|sen|ström|berg|lind|kvist|qvist|lund|holm|gren|blad|fors|dahl|dal|vall|wall|man|mark|sjö|vik|bäck|fält|näs|stedt|én|in|vic|vić|ski|sky|ova|eva)$/i;

const BUILTIN_PROTECTED_WORDS = new Set([
  // Platser, organisationer, kommun
  'exempelstaden', 'stad', 'skåne', 'sverige', 'fastighet', 'hvo', 'stadsfastigheter', 'serviceförvaltningen',
  'hälsa', 'vård', 'omsorg', 'förvaltning', 'enhet', 'sektion', 'avdelning', 'avd',
  'särskilt', 'boende', 'vårdboende', 'äldreboende', 'hemtjänst', 'dagverksamhet', 'dagrehab',
  'korttid', 'korttidsboende', 'växelvården', 'mötesplats', 'gruppboende', 'gruppbostad',
  'servicebostad', 'kontor', 'lokal', 'fastighet', 'byggnad', 'kostenheten', 'staben', 'hsl', 'kra', 'rehab',
  'säbo', 'vb', 'ab', 'hb', 'kb', 'lss', 'hr', 'it', 'ovk', 'sba', 'vvs', 'sef', 'kt', 'sgp',
  // Tekniska termer, status & kolumnord
  'entré', 'huvudentré', 'trapphus', 'korridor', 'källare', 'källarplan', 'våning', 'vån',
  'plan', 'rum', 'lgh', 'lägenhet', 'kök', 'köket', 'tvättstuga', 'tvättstugan', 'toalett',
  'badrum', 'duschrum', 'förråd', 'soprum', 'miljöhus', 'hall', 'vardagsrum', 'trädgård', 'parkeringen',
  'dörr', 'dörren', 'dörrautomatik', 'porttelefon', 'passagesystem', 'kortläsare', 'taggläsare',
  'larmcentral', 'larmcentralen', 'brandlarm', 'lås', 'persienner', 'vitvaror', 'storköksmaskiner',
  'felanmälan', 'beställning', 'ärende', 'projekt', 'avtal', 'hyresvärd', 'förvaltare',
  'hyresavtal', 'ramavtal', 'serviceavtal', 'lokalhyresavtal', 'tilläggsavtal', 'hyresgäst',
  'uppsägningstid', 'förlängningstid', 'indexklausul', 'baskostnad', 'kallhyra', 'varmhyra',
  'driftskostnad', 'fastighetsskatt', 'mervärdesskatt', 'konsumentprisindex', 'hyresnämnden',
  'jordabalken', 'leverantör', 'entreprenör', 'organisationsnummer', 'kostnadsställe', 'kstl',
  'objektsnummer', 'förvaltningsobjekt', 'intern', 'service', 'prio',
  'avslutad', 'pågår', 'klart', 'stängd', 'väntar', 'tilldelad', 'nej', 'ja', 'övrigt',
  'montering', 'demontering', 'transport', 'besiktning', 'reparation', 'översvämning',
  'lampbyte', 'kökselement', 'iordningställa', 'ej', 'vald', 'kännedom', 'akut', 'obs',
  // Leverantörer & fastighetsägare
  'exempelbolaget', 'exempelbolagets', 'exempelfastigheter', 'mkb', 'vasakronan', 'castellum', 'rikshem', 'riksbyggen',
  'riksbyggens', 'trianon', 'brinova', 'kopal', 'certego', 'assemblin', 'ocab', 'electrolux',
  'professional', 'rco', 'assa', 'aptus', 'iks', 'aktiebolag', 'fastighets', 'fastigheter',
  // Dagar & månader
  'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag', 'söndag',
  'januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti',
  'september', 'oktober', 'november', 'december', 'dec',
  // Vanliga startord i meningar som aldrig är personnamn
  'hej', 'det', 'den', 'detta', 'dessa', 'jag', 'vi', 'ni', 'han', 'hon', 'dom', 'dem',
  'man', 'alla', 'ingen', 'någon', 'när', 'om', 'vid', 'efter', 'före', 'under', 'över',
  'från', 'till', 'med', 'utan', 'har', 'kan', 'ska', 'vill', 'önskar', 'behöver', 'finns',
  'står', 'går', 'blir', 'var', 'är', 'vänligen', 'tacksam', 'gäller', 'avser', 'enligt',
  'hjälp', 'byte', 'flytt', 'stopp', 'läcker', 'rinner', 'sitter', 'hänger', 'saknas',
]);

const PROTECTED_PLACE_SUFFIX_RE =
  /(gatan|gata|vägen|väg|torget|stigen|allén|gränd|platsen|stråket|kajen|ringen|boendet|boende|hemmet|gården|gård|parken|skolan|huset|central|centralen|läsare|dörr|dörren|larm|sektion|enhet|enheten|avdelning|avtal|hyra|klausul|bilaga|fastigheter|bolag|rummet|stugan|maskinen|kranen|vasken|brunnen|skåp|skåpet|tavlan|fönstret|trädgården)$/i;

function isProtectedWord(word: string, customAllowlist: Set<string>): boolean {
  const lower = word.toLowerCase().replace(/^[^a-zåäö]+|[^a-zåäö]+$/gi, '');
  if (!lower) return true;
  if (customAllowlist.has(lower) || BUILTIN_PROTECTED_WORDS.has(lower)) return true;
  if (PROTECTED_PLACE_SUFFIX_RE.test(lower)) return true;
  return false;
}

function isSystemGroupEntry(val: string, customAllowlist: Set<string>): boolean {
  const clean = val.trim();
  if (!clean) return true;
  if (SYSTEM_GROUP_VALUE_RE.test(clean)) return true;
  if (clean.includes('gruppmejl') || clean.includes('(Ansvarig)') || clean.includes('Felanmälan')) {
    return true;
  }
  const words = clean.split(/[\s/()-]+/).filter(Boolean);
  if (words.length > 0 && words.every((w) => isProtectedWord(w, customAllowlist))) {
    return true;
  }
  return false;
}

function scrubPersonCellValue(
  cell: string,
  customAllowlist: Set<string>,
  counts: PrivacyScrubCounts
): string {
  const trimmed = cell.trim();
  if (!trimmed || trimmed === '[NAMN]') return cell;
  if (/^[\d.,:/-]+$/.test(trimmed)) return cell;

// Exempelhantering för namnlistor och signaturer.
  const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
  let changed = false;
  const outParts = parts.map((part) => {
    if (part === '[NAMN]' || isSystemGroupEntry(part, customAllowlist)) {
      return part;
    }
    // Om cellen ser ut som ett personnamn (1–4 ord, mestadels bokstäver, ej bara skyddade ord)
    if (/[a-zåäö]{2,}/i.test(part)) {
      counts.names += 1;
      changed = true;
      return '[NAMN]';
    }
    return part;
  });

  if (!changed) return cell;
  // Slå ihop intilliggande duplicerade "[NAMN]" i samma cell vid behov, behåll systemgrupper
  const compact: string[] = [];
  for (const p of outParts) {
    if (p === '[NAMN]' && compact[compact.length - 1] === '[NAMN]') continue;
    compact.push(p);
  }
  const leadingSpace = cell.match(/^[ ]*/)?.[0] || '';
  const trailingSpace = cell.match(/[ ]*$/)?.[0] || '';
  return `${leadingSpace}${compact.join(', ')}${trailingSpace}`;
}

/**
 * Tabellmedveten maskering för tabb-separerade exporter (t.ex. Reqs Arkiv - Felanmälan).
 * Identifierar kolumner med personnamn utifrån rubrikraden och maskerar dem säkert utan att
 * rubba tabb-strukturen eller förstöra fastighetsnamn/systemgrupper.
 */
function scrubTsvPersonColumns(
  text: string,
  customAllowlist: Set<string>,
  counts: PrivacyScrubCounts
): string {
  if (!text.includes('\t')) return text;

  const lineBreak = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);

  // Hitta rubrikraden (första raden med >= 4 tabbar där minst en kolumn är en känd namnkolumn)
  let headerIdx = -1;
  let personColIndices = new Set<number>();
  let totalCols = 0;

  for (let i = 0; i < Math.min(lines.length, 30); i++) {
    const cols = lines[i].split('\t');
    if (cols.length < 4) continue;
    const found = new Set<number>();
    cols.forEach((h, idx) => {
      if (PERSON_COLUMN_HEADER_RE.test(h.trim())) {
        found.add(idx);
      }
    });
    if (found.size > 0) {
      headerIdx = i;
      personColIndices = found;
      totalCols = cols.length;
      break;
    }
  }

  if (headerIdx < 0) return text;

  // Maskera även eventuella metadata-rader ovanför rubrikraden (t.ex. "Utskrivet av:\tSofia...")
  for (let i = 0; i < headerIdx; i++) {
    const cols = lines[i].split('\t');
    if (cols.length === 2 && PERSON_COLUMN_HEADER_RE.test(cols[0].replace(/:$/, '').trim())) {
      cols[1] = scrubPersonCellValue(cols[1], customAllowlist, counts);
      lines[i] = cols.join('\t');
    }
  }

  // Samla upp flerradiga poster säkert (ett ärende i Reqs-export kan ha radbrytning inuti Beskrivning/Interna noteringar)
  let currentColOffset = 0;
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const rawLine = lines[i];
    if (!rawLine.includes('\t')) continue;

    // En ny post börjar vanligtvis om offset == 0 eller om raden har fullt kolumnantal eller börjar med ärendenr (FA-...)
    const parts = rawLine.split('\t');
    if (parts.length === totalCols || /^FA-\d{6}-\d+\s*$/i.test(parts[0].trim())) {
      currentColOffset = 0;
    }

    for (let j = 0; j < parts.length; j++) {
      const colIdx = currentColOffset + j;
      if (personColIndices.has(colIdx)) {
        parts[j] = scrubPersonCellValue(parts[j], customAllowlist, counts);
      }
    }

    lines[i] = parts.join('\t');
    currentColOffset = (currentColOffset + parts.length - 1) % totalCols;
    if (currentColOffset === totalCols - 1) {
      currentColOffset = 0;
    }
  }

  return lines.join(lineBreak);
}

function uniqueLimited(matches: string[], limit = 12): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of matches) {
    const clean = raw.replace(/\s+/g, ' ').trim();
    if (!clean || seen.has(clean.toLowerCase())) continue;
    seen.add(clean.toLowerCase());
    out.push(clean);
    if (out.length >= limit) break;
  }
  return out;
}

export function extractContractHighlights(scrubbedText: string): ContractAiHighlights {
  if (!scrubbedText) {
    return { orgNumbers: [], dates: [], amounts: [], noticeTerms: [] };
  }

  const orgNumbers = uniqueLimited(scrubbedText.match(ORG_NR_RE) || []);
  const dates = uniqueLimited(scrubbedText.match(/\b(?:19|20)\d{2}-\d{2}-\d{2}\b/g) || []);
  const amounts = uniqueLimited(
    scrubbedText.match(
      /\b\d{1,3}(?:[\s\u00a0]\d{3})*(?:,\d{1,2})?\s?(?:kr\/m²|kr\/kvm|kr\/år|kr\/mån|SEK|tkr|mkr|kr)\b/gi
    ) || []
  );
  const noticeTerms = uniqueLimited(
    scrubbedText.match(
      /\b\d{1,2}\s?(?:månader|månaders|mån|år|års)\s?(?:uppsägningstid|förlängningstid|förlängning|bindningstid)\b|\buppsägningstid[:\s]+\d{1,2}\s?(?:månader|mån|år)\b/gi
    ) || []
  );

  return { orgNumbers, dates, amounts, noticeTerms };
}

export function scrubTextInRam(
  input: string,
  options: PrivacyScrubOptions
): PrivacyScrubResult {
  const counts: PrivacyScrubCounts = {
    personalIds: 0,
    phones: 0,
    emails: 0,
    names: 0,
    bankAccounts: 0,
  };

  if (!input) {
    return {
      scrubbedText: '',
      counts,
      totalMasked: 0,
      contractHighlights: { orgNumbers: [], dates: [], amounts: [], noticeTerms: [] },
    };
  }

  const customAllowlist = new Set(
    options.allowlistWords.map((w) => w.trim().toLowerCase()).filter(Boolean)
  );
  const publicEmails = new Set((options.approvedPublicEmails ?? []).filter(isRoleAddress).map((value) => value.trim().toLowerCase()));


  let text = input;

  // 0. Tabellkolumner med personnamn först (bevarar tabbar exakt och fångar alla internationella/gemena namn)
  if (options.maskNames) {
    text = scrubTsvPersonColumns(text, customAllowlist, counts);
  }

  // 1. E-postadresser
  if (options.maskEmails) {
    text = text.replace(EMAIL_RE, (match) => {
      if (customAllowlist.has(match.toLowerCase()) || publicEmails.has(match.toLowerCase())) return match;
      counts.emails += 1;
      return '[E-POST]';
    });
  }

  // 2. Svenska personnummer / samordningsnummer (bevarar organisationsnummer mm >= 20 samt ärendenummer RH-/FA-)
  if (options.maskPersonalIds) {
    text = text.replace(
      PNR_RE,
      (match, _century, yy: string, mm: string, dd: string, sep: string, last4: string) => {
        if (customAllowlist.has(match.toLowerCase())) return match;
        const mmNum = Number(mm);
        const ddNum = Number(dd);
        if (!isValidPnrDate(mmNum, ddNum)) return match;
        const ten = `${yy}${mm}${dd}${last4}`;
        // Godkänn om giltig Luhn ELLER tydlig avgränsare (- eller +)
        if (!isValidSwedishLuhn(ten) && sep !== '-' && sep !== '+') return match;
        counts.personalIds += 1;
        return '[PERSONNUMMER]';
      }
    );
  }

  // 3. Bankgiro / Plusgiro / IBAN / kontonummer (användbart för avtal)
  if (options.maskBankAccounts) {
    text = text.replace(BANK_ACCOUNT_RE, (match) => {
      if (customAllowlist.has(match.toLowerCase())) return match;
      counts.bankAccounts += 1;
      return '[KONTO]';
    });
  }

  // 4. Telefonnummer
  if (options.maskPhones) {
    text = text.replace(PHONE_RE, (match) => {
      if (customAllowlist.has(match.toLowerCase())) return match;
      if (match.includes('[PERSONNUMMER]') || match.includes('[KONTO]')) return match;
      counts.phones += 1;
      return '[TELEFON]';
    });
  }

  // 5. Personnamn i fritext (etiketterade fält, hälsningar, "Efternamn, Förnamn", 2–3-ordiga namn)
  if (options.maskNames) {
    text = text.replace(LABELLED_PERSON_RE, (full, prefix: string, value: string) => {
      const words = value.split(/[ ,]+/).filter(Boolean);
      if (words.length === 0 || words.every((w) => isProtectedWord(w, customAllowlist))) {
        return full;
      }
      if (isSystemGroupEntry(value, customAllowlist)) return full;
      counts.names += 1;
      return `${prefix}[NAMN]`;
    });

    text = text.replace(SIGNATURE_NAME_RE, (full, prefix: string, value: string) => {
      const words = value.split(/[ ]+/).filter(Boolean);
      if (words.length === 0 || words.some((w) => isProtectedWord(w, customAllowlist))) {
        return full;
      }
      counts.names += 1;
      return `${prefix}[NAMN]`;
    });

    text = text.replace(SLASH_SIGNATURE_RE, (full, slash: string, name: string) => {
      const words = name.split(/[ \u00a0]+/).filter(Boolean);
      if (words.length === 0 || words.some((w) => isProtectedWord(w, customAllowlist))) return full;
      if (!COMMON_SWEDISH_FIRST_NAMES.has(words[0].toLowerCase())) return full;
      counts.names += 1;
      return `${slash}[NAMN]`;
    });

    text = text.replace(LAST_COMMA_FIRST_RE, (full, last: string, first: string) => {
      if (isProtectedWord(last, customAllowlist) || isProtectedWord(first, customAllowlist)) {
        return full;
      }
      const looksLikeName =
        COMMON_SWEDISH_FIRST_NAMES.has(first.toLowerCase()) ||
        SWEDISH_SURNAME_SUFFIX_RE.test(last);
      if (!looksLikeName) return full;
      counts.names += 1;
      return '[NAMN]';
    });

    text = text.replace(
      MULTI_CAP_NAME_RE,
      (full, w1: string, w2: string, w3?: string) => {
        if (isProtectedWord(w1, customAllowlist) || isProtectedWord(w2, customAllowlist)) {
          return full;
        }
        const w1First = COMMON_SWEDISH_FIRST_NAMES.has(w1.toLowerCase());
        const w2Surname = SWEDISH_SURNAME_SUFFIX_RE.test(w2);
        const w3Valid = Boolean(w3 && !isProtectedWord(w3, customAllowlist));
        const w3Surname = Boolean(w3Valid && w3 && SWEDISH_SURNAME_SUFFIX_RE.test(w3));

        if (!w1First && !w2Surname && !w3Surname) return full;

        // Om w3 är ett skyddat ord (t.ex. "Anna Lind SÄBO"), behåll w3!
        if (w3 && !w3Valid) {
          if (!w1First && !w2Surname) return full;
          counts.names += 1;
          return `[NAMN] ${w3}`;
        }

        // Om 3-ordigt namn där w1 är förnamn, maskera alla tre
        if (w3 && w3Valid && (w1First || w3Surname)) {
          counts.names += 1;
          return '[NAMN]';
        }

        // Annars om bara w1 + w2 bildar namnet, bevara w3
        if (w3) {
          counts.names += 1;
          return `[NAMN] ${w3}`;
        }

        counts.names += 1;
        return '[NAMN]';
      }
    );
  }

  const totalMasked =
    counts.personalIds + counts.phones + counts.emails + counts.names + counts.bankAccounts;
  const contractHighlights = extractContractHighlights(text);

  return { scrubbedText: text, counts, totalMasked, contractHighlights };
}

export interface RcoLogScrubEntry {
  date: string;
  time: string;
  unit: string;
  firstName: string;
  lastName: string;
  group: string;
  eventType: string;
}

export interface RcoGdprScrubStats {
  entriesProcessed: number;
  personsAnonymized: number;
  tagIdsMasked: number;
  fieldsScrubbed: number;
}

export interface RcoGdprScrubResult<T extends RcoLogScrubEntry = RcoLogScrubEntry> {
  logs: T[];
  stats: RcoGdprScrubStats;
}

const RCO_INLINE_PERSON_RE =
  /(?:(?:\)|Hemtjänst|tillkopplat)\s+)([A-ZÅÄÖ][a-zåäöéü'-]+(?:\s+[A-ZÅÄÖ][a-zåäöéü'-]+){1,3})(\/[^(\r\n]+)?(\s*\(\d{5,}\))?/g;
const RCO_PAREN_TAG_ID_RE = /\((\d{6,})\)/g;
const RCO_MISSING_TAG_ID_RE = /(ID-kod\s+)([0-9/]{5,})/gi;

/**
 * Systemadapter för RCO / R-CARD M5 som körs direkt genom kärnan Tvätta GDPR (100 % RAM-only).
 * Tilldelar deterministiska pseudonymer ("Person #1", "Person #2", ...) i RAM så att
 * utbildningsbehov, passageflöden och dörrstatistik fungerar med full precision utan att
 * exponera personnamn, personnummer, e-post eller telefonnummer.
 */
export function scrubRcoLogsInRam<T extends RcoLogScrubEntry>(
  logs: T[],
  options: PrivacyScrubOptions & { maskTagIds?: boolean }
): RcoGdprScrubResult<T> {
  const customAllowlist = new Set(
    (options.allowlistWords || []).map((w) => w.trim().toLowerCase()).filter(Boolean)
  );
  const personPseudonyms = new Map<string, string>();
  let nextPersonNumber = 1;
  let tagIdsMasked = 0;
  let fieldsScrubbed = 0;

  const getPseudonym = (rawFullName: string): string => {
    const clean = rawFullName.replace(/\s+/g, ' ').trim();
    const key = clean.toLowerCase();
    if (!key) return '';
    if (customAllowlist.has(key)) return clean;
    const words = clean.split(' ').filter(Boolean);
    if (words.length > 0 && words.every((w) => customAllowlist.has(w.toLowerCase()))) {
      return clean;
    }
    const existing = personPseudonyms.get(key);
    if (existing) return existing;
    const label = `Person #${nextPersonNumber++}`;
    personPseudonyms.set(key, label);
    return label;
  };

  // Första pass: samla kända personnamn från kolumner så inline-förekomster får samma pseudonym
  if (options.maskNames) {
    for (const row of logs) {
      const full = `${row.firstName || ''} ${row.lastName || ''}`.trim();
      if (full) {
        getPseudonym(full);
      }
    }
  }

  const scrubbed = logs.map((row) => {
    let firstName = row.firstName;
    let lastName = row.lastName;
    let eventType = row.eventType;

    // 1. Maskera namnkolumnerna deterministiskt
    if (options.maskNames) {
      const full = `${firstName || ''} ${lastName || ''}`.trim();
      if (full) {
        const pseudo = getPseudonym(full);
        if (pseudo !== full) {
          firstName = pseudo;
          lastName = '';
          fieldsScrubbed += 1;
        }
      }

      // Maskera inbäddade RCO-namn i händelsetext.
      eventType = eventType.replace(
        RCO_INLINE_PERSON_RE,
        (fullMatch, personName: string, groupPart?: string, idPart?: string) => {
          const pseudo = getPseudonym(personName);
          if (pseudo === personName) return fullMatch;
          fieldsScrubbed += 1;
          const prefix = fullMatch.slice(0, fullMatch.indexOf(personName));
          let resolvedIdPart = idPart || '';
          if (options.maskTagIds && resolvedIdPart) {
            tagIdsMasked += 1;
            resolvedIdPart = ' ([ID])';
          }
          return `${prefix}${pseudo}${groupPart || ''}${resolvedIdPart}`;
        }
      );

      // Ersätt eventuella kvarvarande exakta förekomster av kända namn i händelsetext
      for (const [key, pseudo] of personPseudonyms.entries()) {
        if (!key || key.length < 3) continue;
        const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`\\b${escaped}\\b`, 'gi');
        if (re.test(eventType)) {
          eventType = eventType.replace(re, pseudo);
          fieldsScrubbed += 1;
        }
      }
    }

    // 3. Maskera eventuella kort-/tagg-ID om valt
    if (options.maskTagIds) {
      eventType = eventType.replace(RCO_PAREN_TAG_ID_RE, () => {
        tagIdsMasked += 1;
        fieldsScrubbed += 1;
        return '([ID])';
      });
      eventType = eventType.replace(RCO_MISSING_TAG_ID_RE, (_m, prefix: string) => {
        tagIdsMasked += 1;
        fieldsScrubbed += 1;
        return `${prefix}[TAGG-ID]`;
      });
    }

    // 4. Kör kärnans regler för personnummer, e-post, telefon och konto på händelsetexten
    if (options.maskPersonalIds || options.maskEmails || options.maskPhones || options.maskBankAccounts) {
      const corePass = scrubTextInRam(eventType, {
        ...options,
        // Namn är redan deterministiskt pseudonymiserade ovan för att bevara RCO-gruppering
        maskNames: false,
      });
      if (corePass.totalMasked > 0) {
        eventType = corePass.scrubbedText;
        fieldsScrubbed += corePass.totalMasked;
      }
    }

    return {
      ...row,
      firstName,
      lastName,
      eventType,
    };
  });

  return {
    logs: scrubbed,
    stats: {
      entriesProcessed: logs.length,
      personsAnonymized: personPseudonyms.size,
      tagIdsMasked,
      fieldsScrubbed,
    },
  };
}

