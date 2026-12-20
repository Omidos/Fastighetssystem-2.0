/**
 * Första-linjen-checklistor för felanmälan.
 *
 * Syfte: verksamhet/vaktmästare gör säkra grundkontroller innan ärendet
 * tilldelas eller beställs externt. Det minskar onödiga leverantörsbesök
 * och ger triage/Fastighetshjälpen fakta i stället för gissningar.
 *
 * Säkerhetsgräns: checklistorna ber aldrig någon röra låsfunktion,
 * brand-/utrymningskrav eller larmkedja utöver tillåtna återställningar
 * i panel. Vid akut fara skickas ärendet direkt ("akut fara").
 *
 * Prioritet sätts alltid internt av personal — checklistan föreslår
 * bara signaler till Fastighetshjälpen/triage, kunden väljer aldrig prioritet.
 */

export type FirstLineAnswer = 'ja' | 'nej' | 'ej-aktuellt';

export interface FirstLineQuestion {
  id: string;
  text: string;
  /** Kort hjälptext, t.ex. säkerhetsgräns. */
  hint?: string;
}

export interface FirstLineTemplate {
  id: string;
  title: string;
  /** Felkategorier (formulärets värden eller domännamn) mallen hör till. */
  categories: string[];
  /** Nyckelord i beskrivningen som pekar på mallen. */
  keywords: string[];
  safetyNote: string;
  questions: FirstLineQuestion[];
}

export interface FirstLineChecklistRecord {
  templateId: string;
  templateTitle: string;
  answers: Record<string, FirstLineAnswer>;
  /** true = skickat direkt på grund av akut fara, checklistan ofullständig. */
  acuteDanger: boolean;
  status: 'genomford' | 'ej-genomford' | 'akut';
  completedAt: string;
}

export const FIRST_LINE_TEMPLATES: FirstLineTemplate[] = [
  {
    id: 'dorr-passage',
    title: 'Dörr / passage',
    categories: ['Passage / Larm', 'Lås & Passage', 'Bygg / Fastighet', 'Bygg & Inredning'],
    keywords: ['dörr', 'dorr', 'passage', 'lås', 'las', 'kortläsare', 'dörrautomatik', 'entr', 'port'],
    safetyNote:
      'Rör aldrig låsfunktion, nödöppning eller utrymningskrav. Kan dörren inte låsas eller utrymning påverkas: välj ”akut fara — skicka direkt”.',
    questions: [
      { id: 'stanga-lasa', text: 'Går dörren att stänga och låsa?' },
      {
        id: 'indikerar-oppen',
        text: 'Indikerar passage/larm (t.ex. RCO) att dörren stått öppen?',
        hint: 'Titta i panel/passagesystem om det finns — ändra inga inställningar.',
      },
      { id: 'vaktmastare-tittat', text: 'Har vaktmästare tittat på dörr och sensorer?' },
      { id: 'hinder', text: 'Finns hinder i dörrblad, tröskel eller sensor?' },
      {
        id: 'utrymning',
        text: 'Är nödöppning eller utrymning påverkad?',
        hint: 'Ja här betyder säkerhetsärende — personalen prioriterar internt direkt.',
      },
    ],
  },
  {
    id: 'larm',
    title: 'Larm',
    categories: ['Passage / Larm', 'Lås & Passage'],
    keywords: ['larm', 'detektor', 'sektion', 'panel', 'piper', 'siren', 'inbrott', 'brandlarm'],
    safetyNote:
      'Återställ bara larmfel i panelen enligt lokal rutin. Koppla aldrig bort detektorer eller larmkedja. Vid brand eller fara: larma 112 först.',
    questions: [
      { id: 'rensat-panel', text: 'Har larmfelen rensats i panelen (om panel finns)?' },
      { id: 'ringt-larmcentral', text: 'Har ni ringt larmcentralen?' },
      { id: 'larmcentral-hort-av-sig', text: 'Har larmcentralen hört av sig till er?' },
      { id: 'vaktmastare-tittat', text: 'Har vaktmästare tittat på dörr och larmsensorer?' },
      {
        id: 'sektion-kand',
        text: 'Vet ni vilken sektion eller detektor det gäller?',
        hint: 'Skriv sektion/detektor i beskrivningen om ni vet den.',
      },
    ],
  },
  {
    id: 'hiss',
    title: 'Hiss',
    categories: ['Bygg / Fastighet', 'Bygg & Inredning', 'VVS / Ventilation / El', 'VVS & El'],
    keywords: ['hiss', 'elevator'],
    safetyNote:
      'Öppna aldrig hisschakt eller dörrar med våld. Är någon instängd: välj ”akut fara — skicka direkt” och ring jour/112 enligt rutin.',
    questions: [
      { id: 'instangd', text: 'Är någon instängd i hissen?' },
      { id: 'stannat-plan', text: 'Har hissen stannat vid ett våningsplan med stängda dörrar?' },
      { id: 'hinder-dorr', text: 'Finns hinder i hissdörrens spår eller sensor?' },
      { id: 'felkod', text: 'Visar hissen någon felkod eller varning?' },
      { id: 'vaktmastare-tittat', text: 'Har vaktmästare tittat på hissen utifrån?' },
    ],
  },
  {
    id: 'ventilation-varme',
    title: 'Ventilation / värme',
    categories: ['VVS / Ventilation / El', 'VVS & El'],
    keywords: ['ventilation', 'värme', 'varme', 'kallt', 'varmt', 'element', 'radiator', 'fläkt', 'luft'],
    safetyNote:
      'Justera bara termostat/ventiler enligt lokal rutin. Öppna inga el- eller styrskåp.',
    questions: [
      { id: 'hela-huset', text: 'Gäller felet hela huset eller bara ett rum?' },
      { id: 'termostat', text: 'Är termostaten påslagen och inställd som vanligt?' },
      { id: 'ventiler-oppna', text: 'Är ventiler/don öppna och inte övertäckta?' },
      { id: 'fonster-stangda', text: 'Är fönster och ytterdörrar stängda?' },
      { id: 'vaktmastare-tittat', text: 'Har vaktmästare tittat på det?' },
    ],
  },
  {
    id: 'vatten-lackage',
    title: 'Vatten / läckage',
    categories: ['VVS / Ventilation / El', 'VVS & El', 'Bygg / Fastighet', 'Bygg & Inredning'],
    keywords: ['vatten', 'läck', 'lack', 'dropp', 'avlopp', 'stopp', 'översväm', 'fukt'],
    safetyNote:
      'Stäng av vattnet vid avstängningsventilen om det forsar och ni vet var den sitter. Rör inte el nära vatten — vid fara, välj ”akut fara”.',
    questions: [
      { id: 'forsar', text: 'Forsar vattnet eller droppar det?' },
      { id: 'avstangt', text: 'Har vattnet stängts av vid ventilen?' },
      { id: 'el-nara', text: 'Finns eluttag eller elutrustning nära vattnet?' },
      { id: 'synlig-kalla', text: 'Syns var vattnet kommer ifrån?' },
      { id: 'vaktmastare-tittat', text: 'Har vaktmästare tittat på läckaget?' },
    ],
  },
  {
    id: 'el',
    title: 'El',
    categories: ['VVS / Ventilation / El', 'VVS & El', 'Vitvaror', 'Kök & Vitvaror'],
    keywords: ['el', 'ström', 'strom', 'säkring', 'sackring', 'uttag', 'belysning', 'lampa', 'jordfelsbrytare'],
    safetyNote:
      'Byt bara säkring/återställ jordfelsbrytare enligt lokal rutin. Öppna aldrig elcentraler utöver det, och rör inget som luktar bränt eller sprakar — välj då ”akut fara”.',
    questions: [
      { id: 'hela-huset', text: 'Är hela huset strömlöst eller bara ett rum/uttag?' },
      { id: 'sakring', text: 'Har säkring/jordfelsbrytare kontrollerats enligt rutin?' },
      { id: 'annan-apparat', text: 'Fungerar annan el i samma rum?' },
      { id: 'brant-lukt', text: 'Luktar det bränt eller syns skador på uttag/kabel?' },
      { id: 'vaktmastare-tittat', text: 'Har vaktmästare tittat på det?' },
    ],
  },
  {
    id: 'generell',
    title: 'Generell första linjen',
    categories: ['Vitvaror', 'Kök & Vitvaror', 'Bygg / Fastighet', 'Bygg & Inredning'],
    keywords: [],
    safetyNote: 'Gör bara enkla, säkra kontroller. Vid fara för person eller egendom: välj ”akut fara — skicka direkt”.',
    questions: [
      { id: 'vaktmastare-tittat', text: 'Har vaktmästare tittat på felet?' },
      { id: 'enkelt-atgardat', text: 'Har enkla åtgärder provats (t.ex. omstart, rengöring, åtdragning)?' },
      { id: 'paverkar-verksamhet', text: 'Stoppar felet verksamheten just nu?' },
      { id: 'sakerhetsrisk', text: 'Finns risk för personskada eller större skada?' },
    ],
  },
];

const norm = (s: string) =>
  String(s || '')
    .toLowerCase()
    .replace(/å/g, 'a')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o');

/** Mallar som hör till en felkategori (formulärvärde eller domännamn). */
export function templatesForCategory(category: string): FirstLineTemplate[] {
  const clean = String(category || '').replace(/^\d+\.\s*/, '').trim();
  if (!clean || clean === 'Ej vald') return [];
  const hits = FIRST_LINE_TEMPLATES.filter((t) => t.categories.includes(clean));
  return hits.length ? hits : [FIRST_LINE_TEMPLATES[FIRST_LINE_TEMPLATES.length - 1]];
}

/**
 * Väljer bästa mall för kategori + beskrivning. Beskrivningens nyckelord
 * avgör mellan mallar i samma kategori (t.ex. dörr vs larm).
 */
export function resolveChecklistTemplate(
  category: string,
  description = '',
): FirstLineTemplate | null {
  const candidates = templatesForCategory(category);
  if (!candidates.length) return null;
  if (candidates.length === 1) return candidates[0];
  const text = norm(description);
  let best = candidates[0];
  let bestScore = -1;
  for (const t of candidates) {
    const score = t.keywords.reduce(
      (sum, kw) => sum + (text.includes(norm(kw)) ? 1 : 0),
      0,
    );
    if (score > bestScore) {
      best = t;
      bestScore = score;
    }
  }
  return best;
}

export function getChecklistTemplate(id: string): FirstLineTemplate | null {
  return FIRST_LINE_TEMPLATES.find((t) => t.id === id) ?? null;
}

/** Alla frågor besvarade? (ja/nej/ej-aktuellt räknas som svar.) */
export function isChecklistComplete(
  template: FirstLineTemplate,
  answers: Record<string, FirstLineAnswer | undefined>,
): boolean {
  return template.questions.every((q) => Boolean(answers[q.id]));
}

export function unansweredQuestions(
  template: FirstLineTemplate,
  answers: Record<string, FirstLineAnswer | undefined>,
): FirstLineQuestion[] {
  return template.questions.filter((q) => !answers[q.id]);
}

/**
 * Status för triage:
 * - 'akut' = skickat direkt vid akut fara, checklistan ofullständig.
 * - 'genomford' = alla frågor besvarade; felet kvarstår enligt anmälan
 *   och är redo för intern tilldelning/leverantör.
 * - 'ej-genomford' = första linjen inte genomförd (t.ex. äldre ärenden
 *   eller ofullständiga svar) — badge i triage.
 */
export function firstLineStatus(
  record: FirstLineChecklistRecord | undefined | null,
): 'genomford' | 'ej-genomford' | 'akut' | 'saknas' {
  if (!record) return 'saknas';
  return record.status;
}

export function buildChecklistRecord(
  template: FirstLineTemplate,
  answers: Record<string, FirstLineAnswer>,
  acuteDanger: boolean,
  now = new Date().toISOString(),
): FirstLineChecklistRecord {
  const complete = isChecklistComplete(template, answers);
  return {
    templateId: template.id,
    templateTitle: template.title,
    answers: { ...answers },
    acuteDanger,
    status: acuteDanger && !complete ? 'akut' : complete ? 'genomford' : 'ej-genomford',
    completedAt: now,
  };
}

const ANSWER_LABEL: Record<FirstLineAnswer, string> = {
  ja: 'Ja',
  nej: 'Nej',
  'ej-aktuellt': 'Ej aktuellt',
};

/** Läsbar sammanfattning för ärendebeskrivning/triage. */
export function checklistSummaryLines(record: FirstLineChecklistRecord): string[] {
  const template = getChecklistTemplate(record.templateId);
  const lines = [
    `Första linjen-checklista: ${record.templateTitle}${
      record.status === 'akut'
        ? ' (akut fara — skickat direkt, ofullständig)'
        : record.status === 'genomford'
          ? ' (genomförd)'
          : ' (ej genomförd)'
    }`,
  ];
  for (const q of template?.questions ?? []) {
    const a = record.answers[q.id];
    lines.push(`- ${q.text} ${a ? ANSWER_LABEL[a] : 'Ej besvarad'}`);
  }
  return lines;
}

export interface ChecklistSignals {
  /** 0..1 brådska att mata Fastighetshjälpens prioriteringsförslag. */
  urgency: number;
  rules: string[];
  /** true när svaren pekar på säkerhetsärende (intern prio 1-kandidat). */
  securityRisk: boolean;
}

/**
 * Översätter checklistesvar till signaler för Fastighetshjälpen/triage.
 * Exempel: dörr går inte att låsa + passage indikerar öppen = säkerhet.
 */
export function checklistSignals(
  record: FirstLineChecklistRecord | undefined | null,
): ChecklistSignals {
  const rules: string[] = [];
  let urgency = 0;
  let securityRisk = false;
  if (!record) return { urgency, rules, securityRisk };
  const a = record.answers;
  const bump = (score: number, rule: string, security = false) => {
    urgency = Math.max(urgency, score);
    rules.push(rule);
    if (security) securityRisk = true;
  };

  if (record.acuteDanger) bump(1, 'Checklista: anmälaren angav akut fara', true);

  switch (record.templateId) {
    case 'dorr-passage':
      if (a['stanga-lasa'] === 'nej')
        bump(0.9, 'Checklista: dörren går inte att stänga/låsa', true);
      if (a['indikerar-oppen'] === 'ja')
        bump(0.8, 'Checklista: passage/larm indikerar att dörren stått öppen', true);
      if (a['utrymning'] === 'ja')
        bump(1, 'Checklista: nödöppning/utrymning påverkad', true);
      if (a['vaktmastare-tittat'] === 'ja' && a['stanga-lasa'] === 'nej')
        rules.push('Checklista: vaktmästare har tittat — redo för leverantör/intern tilldelning');
      break;
    case 'larm':
      if (a['larmcentral-hort-av-sig'] === 'ja')
        bump(0.7, 'Checklista: larmcentralen har hört av sig');
      if (a['rensat-panel'] === 'nej' && a['ringt-larmcentral'] === 'nej')
        rules.push('Checklista: panel ej rensad och larmcentral ej ringd — första linjen återstår');
      if (a['vaktmastare-tittat'] === 'ja')
        rules.push('Checklista: vaktmästare har tittat på dörr/sensorer');
      break;
    case 'hiss':
      if (a['instangd'] === 'ja') bump(1, 'Checklista: person instängd i hiss', true);
      if (a['felkod'] === 'ja') bump(0.5, 'Checklista: hissen visar felkod');
      break;
    case 'vatten-lackage':
      if (a['forsar'] === 'ja') bump(0.9, 'Checklista: vatten forsar', true);
      if (a['el-nara'] === 'ja') bump(0.9, 'Checklista: el nära vatten', true);
      if (a['avstangt'] === 'ja') rules.push('Checklista: vattnet avstängt vid ventil');
      break;
    case 'el':
      if (a['brant-lukt'] === 'ja') bump(0.95, 'Checklista: bränd lukt/skada på el', true);
      if (a['hela-huset'] === 'ja') bump(0.7, 'Checklista: hela huset strömlöst');
      break;
    case 'ventilation-varme':
      if (a['hela-huset'] === 'ja') bump(0.5, 'Checklista: ventilation/värme gäller hela huset');
      break;
    default:
      if (a['sakerhetsrisk'] === 'ja') bump(0.9, 'Checklista: säkerhetsrisk angiven', true);
      if (a['paverkar-verksamhet'] === 'ja')
        bump(0.6, 'Checklista: felet stoppar verksamheten');
  }
  return { urgency, rules, securityRisk };
}

/**
 * Bundling: öppna ärenden på samma fastighet + samma kategori som kan
 * tas vid samma leverantörsbesök (en inställelse i stället för flera).
 */
export function bundlingCandidates<T extends {
  id: string;
  propertyId: string;
  faultCategory: string;
  status: string;
}>(workOrders: T[], current: T): T[] {
  const closed = new Set(['Klart', 'Stängd', 'Avslutad', 'closed', 'done']);
  return workOrders.filter(
    (w) =>
      w.id !== current.id &&
      w.propertyId &&
      w.propertyId === current.propertyId &&
      w.faultCategory === current.faultCategory &&
      !closed.has(w.status),
  );
}
