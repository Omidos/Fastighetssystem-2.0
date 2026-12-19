export type FastighetGlossaryCategory = 'verksamhet' | 'fastighetsagare' | 'begrepp';

export interface FastighetGlossaryEntry {
  id: string;
  term: string;
  expansion: string;
  category: FastighetGlossaryCategory;
  synonyms: string[];
  builtIn?: boolean;
}

const CUSTOM_GLOSSARY_KEY = 'fastighet.localAi.glossary.v1';

export const BUILTIN_FASTIGHET_GLOSSARY: ReadonlyArray<FastighetGlossaryEntry> = [
  {
    id: 'builtin-ordbo',
    term: 'ORDBO',
    expansion: 'Ordinärt boende',
    category: 'verksamhet',
    synonyms: [
      'ordbo',
      'ordinärt boende',
      'ordinart boende',
      'hemtjänst',
      'hemtjanst',
      'hemvård',
      'hemvard',
      'hemvårdshubb',
      'hemvardshubb',
      'hemtjänstlokal',
    ],
    builtIn: true,
  },
  {
    id: 'builtin-sabo',
    term: 'SÄBO',
    expansion: 'Särskilt boende',
    category: 'verksamhet',
    synonyms: [
      'säbo',
      'sabo',
      'särskilt boende',
      'sarskilt boende',
      'vård- och omsorgsboende',
      'vard- och omsorgsboende',
      'vårdboende',
      'vardboende',
      'äldreboende',
      'aldreboende',
      'demensboende',
    ],
    builtIn: true,
  },
  {
    id: 'builtin-vardbo',
    term: 'VÅRDBO',
    expansion: 'Vård- och omsorgsboende',
    category: 'verksamhet',
    synonyms: [
      'vårdbo',
      'vardbo',
      'vård och omsorg',
      'vard och omsorg',
      'vård- och omsorgsboende',
      'vard- och omsorgsboende',
      'vårdboende',
      'vardboende',
      'särskilt boende',
      'säbo',
      'korttidsboende',
    ],
    builtIn: true,
  },
  {
    id: 'builtin-hsl',
    term: 'HSL',
    expansion: 'Hälso- och sjukvård',
    category: 'verksamhet',
    synonyms: [
      'hsl',
      'hälso- och sjukvård',
      'halso- och sjukvard',
      'hälso och sjukvård',
      'hemsjukvård',
      'hemsjukvard',
    ],
    builtIn: true,
  },
  {
    id: 'builtin-hof',
    term: 'HoF',
    expansion: 'Hälsa och förebyggande',
    category: 'verksamhet',
    synonyms: [
      'hof',
      'hälsa och förebyggande',
      'halsa och forebyggande',
      'förebyggande',
      'forebyggande',
      'mötesplats',
      'motesplats',
      'träffpunkt',
      'traffpunkt',
      'dagverksamhet',
    ],
    builtIn: true,
  },
  {
    id: 'builtin-lss',
    term: 'LSS',
    expansion: 'LSS-boende och daglig verksamhet',
    category: 'verksamhet',
    synonyms: [
      'lss',
      'lss-boende',
      'lss boende',
      'gruppbostad',
      'servicebostad',
      'daglig verksamhet',
    ],
    builtIn: true,
  },
  {
    id: 'builtin-stab',
    term: 'STAB',
    expansion: 'Stab och administration',
    category: 'verksamhet',
    synonyms: [
      'stab',
      'administration',
      'administrativ enhet',
      'kontor & administration',
      'kontor',
    ],
    builtIn: true,
  },
  {
    id: 'builtin-sef',
    term: 'Stadsfastigheter',
    expansion: 'Kommunfastigheter (Intern / SEF)',
    category: 'fastighetsagare',
    synonyms: [
      'stadsfastigheter',
      'kommunfastigheter',
      'stadsfastigheter exempel',
      'kommunfastigheter (intern)',
      'stadsfastigheter intern',
      'sef',
      'serviceförvaltningen',
      'serviceforvaltningen',
    ],
    builtIn: true,
  },
  {
    id: 'builtin-kstl',
    term: 'KSTL',
    expansion: 'Kostnadsställe',
    category: 'begrepp',
    synonyms: ['kstl', 'kostnadsställe', 'kostnadsstalle', 'kostnadsställen', 'kostnadsstallen'],
    builtIn: true,
  },
  {
    id: 'builtin-sba',
    term: 'SBA',
    expansion: 'Systematiskt brandskyddsarbete',
    category: 'begrepp',
    synonyms: ['sba', 'systematiskt brandskyddsarbete', 'brandskydd', 'brandskyddsansvarig'],
    builtIn: true,
  },
  {
    id: 'builtin-ovk',
    term: 'OVK',
    expansion: 'Obligatorisk ventilationskontroll',
    category: 'begrepp',
    synonyms: ['ovk', 'obligatorisk ventilationskontroll', 'ventilation'],
    builtIn: true,
  },
  {
    id: 'builtin-lbp',
    term: 'LBP',
    expansion: 'Lokalbehovsplan',
    category: 'begrepp',
    synonyms: ['lbp', 'lokalbehovsplan', 'lokalförsörjningsplan'],
    builtIn: true,
  },
] as const;

export function normalizeSwedishText(input?: string | null): string {
  return (input || '')
    .toLocaleLowerCase('sv-SE')
    .replace(/[–—−]/g, '-')
    .replace(/[^\p{L}\p{N}\s/-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function foldSwedishDiacritics(input: string): string {
  return input
    .toLocaleLowerCase('sv-SE')
    .replace(/å/g, 'a')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/é/g, 'e');
}

function sanitizeTerm(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function loadCustomFastighetGlossary(): FastighetGlossaryEntry[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = localStorage.getItem(CUSTOM_GLOSSARY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const entries: FastighetGlossaryEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const term = sanitizeTerm(obj.term, 48);
      const expansion = sanitizeTerm(obj.expansion, 120);
      if (!term || !expansion) continue;
      const category: FastighetGlossaryCategory =
        obj.category === 'fastighetsagare' || obj.category === 'begrepp' ? obj.category : 'verksamhet';
      const rawSyns = Array.isArray(obj.synonyms) ? obj.synonyms : [];
      const synonyms = Array.from(
        new Set(
          [term, expansion, ...rawSyns.map((s) => sanitizeTerm(s, 80))]
            .map((s) => normalizeSwedishText(s))
            .filter(Boolean)
        )
      );
      entries.push({
        id: sanitizeTerm(obj.id, 64) || `custom-${entries.length + 1}`,
        term,
        expansion,
        category,
        synonyms,
        builtIn: false,
      });
    }
    return entries.slice(0, 100);
  } catch {
    return [];
  }
}

export function saveCustomFastighetGlossary(entries: FastighetGlossaryEntry[]): void {
  try {
    if (typeof localStorage === 'undefined') return;
    const clean = entries
      .filter((e) => !e.builtIn && e.term.trim() && e.expansion.trim())
      .slice(0, 100)
      .map((e) => ({
        id: e.id,
        term: sanitizeTerm(e.term, 48),
        expansion: sanitizeTerm(e.expansion, 120),
        category: e.category,
        synonyms: Array.from(
          new Set(
            [e.term, e.expansion, ...e.synonyms]
              .map((s) => normalizeSwedishText(s))
              .filter(Boolean)
          )
        ),
      }));
    localStorage.setItem(CUSTOM_GLOSSARY_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors in restricted/private mode
  }
}

export function addCustomGlossaryEntry(
  input: {
    term: string;
    expansion: string;
    category?: FastighetGlossaryCategory;
    synonyms?: string[];
  },
  existing?: FastighetGlossaryEntry[]
): FastighetGlossaryEntry[] {
  const current = existing ?? loadCustomFastighetGlossary();
  const term = sanitizeTerm(input.term, 48);
  const expansion = sanitizeTerm(input.expansion, 120);
  if (!term || !expansion) return current;
  const category: FastighetGlossaryCategory = input.category || 'verksamhet';
  const extraSyns = (input.synonyms || []).map((s) => sanitizeTerm(s, 80)).filter(Boolean);
  const synonyms = Array.from(
    new Set([term, expansion, ...extraSyns].map((s) => normalizeSwedishText(s)).filter(Boolean))
  );
  const normTerm = normalizeSwedishText(term);
  const filtered = current.filter((e) => normalizeSwedishText(e.term) !== normTerm);
  const next: FastighetGlossaryEntry[] = [
    ...filtered,
    {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      term,
      expansion,
      category,
      synonyms,
      builtIn: false,
    },
  ];
  saveCustomFastighetGlossary(next);
  return next;
}

export function removeCustomGlossaryEntry(id: string, existing?: FastighetGlossaryEntry[]): FastighetGlossaryEntry[] {
  const current = existing ?? loadCustomFastighetGlossary();
  const next = current.filter((e) => e.id !== id);
  saveCustomFastighetGlossary(next);
  return next;
}

export function getMergedFastighetGlossary(customEntries?: FastighetGlossaryEntry[]): FastighetGlossaryEntry[] {
  const custom = customEntries ?? loadCustomFastighetGlossary();
  const byTerm = new Map<string, FastighetGlossaryEntry>();
  for (const entry of BUILTIN_FASTIGHET_GLOSSARY) {
    byTerm.set(normalizeSwedishText(entry.term), entry);
  }
  for (const entry of custom) {
    const key = normalizeSwedishText(entry.term);
    const prev = byTerm.get(key);
    if (prev) {
      byTerm.set(key, {
        ...prev,
        expansion: entry.expansion || prev.expansion,
        synonyms: Array.from(new Set([...prev.synonyms, ...entry.synonyms])),
      });
    } else {
      byTerm.set(key, entry);
    }
  }
  return Array.from(byTerm.values());
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Checks whether a normalized haystack contains a glossary synonym with safe word boundaries
 * (allowing Swedish compound prefixes/suffixes for longer multi-char terms where appropriate).
 */
export function textContainsGlossaryTerm(haystackRaw: string, synonymRaw: string): boolean {
  const hay = normalizeSwedishText(haystackRaw);
  const syn = normalizeSwedishText(synonymRaw);
  if (!hay || !syn) return false;
  if (hay === syn) return true;

  const hayFold = foldSwedishDiacritics(hay);
  const synFold = foldSwedishDiacritics(syn);

  // Short acronyms (<= 4 chars like hof, hsl, lss, sef, sba, ovk) require strict word boundaries
  // so "hof" doesn't match inside unrelated words.
  if (syn.length <= 4) {
    const strictRe = new RegExp(`(?:^|[\\s/(),.-])${escapeRegExp(syn)}(?:$|[\\s/(),.-]|s\\b)`, 'i');
    if (strictRe.test(hay)) return true;
    const strictFoldRe = new RegExp(`(?:^|[\\s/(),.-])${escapeRegExp(synFold)}(?:$|[\\s/(),.-]|s\\b)`, 'i');
    // Avoid false positives when folding e.g. "säbo" -> "sabo" only with boundary
    return strictFoldRe.test(hayFold);
  }

  // Longer terms (5+ chars like "ordinärt boende", "särskilt boende", "hemtjänst", "stadsfastigheter")
  const boundRe = new RegExp(`(?:^|[\\s/(),.-])${escapeRegExp(syn)}`, 'i');
  if (boundRe.test(hay)) return true;
  const boundFoldRe = new RegExp(`(?:^|[\\s/(),.-])${escapeRegExp(synFold)}`, 'i');
  return boundFoldRe.test(hayFold);
}

/**
 * Finds a glossary entry mentioned in a user question (preferring exact/longer synonym matches).
 */
export function findGlossaryEntryInQuestion(
  question: string,
  category?: FastighetGlossaryCategory,
  glossary?: FastighetGlossaryEntry[]
): FastighetGlossaryEntry | null {
  const entries = (glossary ?? getMergedFastighetGlossary()).filter(
    (e) => !category || e.category === category
  );
  const qNorm = normalizeSwedishText(question);
  if (!qNorm) return null;

  let best: { entry: FastighetGlossaryEntry; score: number } | null = null;
  for (const entry of entries) {
    const candidates = [entry.term, entry.expansion, ...entry.synonyms];
    for (const syn of candidates) {
      if (textContainsGlossaryTerm(qNorm, syn)) {
        // Prefer exact canonical term match and longer synonym matches
        const isCanonical = normalizeSwedishText(syn) === normalizeSwedishText(entry.term);
        const score = syn.length * 10 + (isCanonical ? 50 : 0);
        if (!best || score > best.score) {
          best = { entry, score };
        }
      }
    }
  }
  return best ? best.entry : null;
}

/**
 * Checks whether a record's text fields match a given glossary entry.
 */
export function recordMatchesGlossaryEntry(
  fields: Array<string | undefined | null>,
  entry: FastighetGlossaryEntry
): boolean {
  const combined = fields.filter(Boolean).join(' · ');
  if (!combined) return false;
  const terms = [entry.term, entry.expansion, ...entry.synonyms];
  return terms.some((syn) => textContainsGlossaryTerm(combined, syn));
}
