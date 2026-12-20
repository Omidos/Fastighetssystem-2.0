/**
 * Genomgång av systemet — valfri, aldrig påtvingad.
 * Startas bara från ?-hjälpen. Kapitel per synlig modul, framsteg
 * sparas lokalt så man kan fortsätta där man slutade.
 */

export interface TourChapter {
  id: string;
  /** Vy att navigera till (modulnyckel). */
  view: string;
  title: { sv: string; en: string };
  body: { sv: string; en: string };
  /** Bara för admin. */
  adminOnly?: boolean;
}

export const TOUR_CHAPTERS: TourChapter[] = [
  {
    id: 'dashboard', view: 'dashboard',
    title: { sv: 'Översikt', en: 'Overview' },
    body: {
      sv: 'Din startsida: nyheter, att göra, mina ärenden och Fastighetshjälpens insikter. Viktigaste först — resten finns vid behov.',
      en: 'Your start page: news, to-dos, my cases and Property Assistant insights. Most important first — the rest is there when needed.',
    },
  },
  {
    id: 'properties', view: 'properties',
    title: { sv: 'Fastigheter & verksamheter', en: 'Properties & operations' },
    body: {
      sv: 'Sök fastighet eller verksamhet. På fastighetssidan ser du först fastighet, adress, fastighetsägare och verksamheterna i huset — mer information öppnas vid behov.',
      en: 'Search for a property or operation. The property page shows property, address, owner and the operations in the building first — more opens on demand.',
    },
  },
  {
    id: 'workorders', view: 'workorders',
    title: { sv: 'Ärenden & checklistor', en: 'Cases & checklists' },
    body: {
      sv: 'Felanmälan med första-linjen-checklistor (dörr/passage, larm, hiss…). Kunden väljer aldrig prioritet — den sätts internt i triagen. Fastighetshjälpen föreslår kategori och prioritet med förklaring.',
      en: 'Fault reports with first-line checklists (door/access, alarm, lift…). The customer never chooses priority — it is set internally in triage. Property Assistant suggests category and priority with an explanation.',
    },
  },
  {
    id: 'projects', view: 'projects',
    title: { sv: 'Projekt', en: 'Projects' },
    body: {
      sv: 'Projekt från början till slut med färdig checklista. Flytt och nya verksamheter har beroenden — IT och passage kommer först när bygget är klart — och ändringslogg med kostnad och tid.',
      en: 'Projects from start to finish with a ready-made checklist. Moves and new operations have dependencies — IT and access only after construction — and a change log with cost and time.',
    },
  },
  {
    id: 'components', view: 'components',
    title: { sv: 'Komponenter & underhållsplan', en: 'Components & maintenance plan' },
    body: {
      sv: 'Tak, hiss, ventilation, dörrar… med ålder, livslängd och felrisk. Underhållsplanen visar kommande åtgärder och kostnader per år.',
      en: 'Roofs, lifts, ventilation, doors… with age, lifespan and failure risk. The maintenance plan shows upcoming actions and costs per year.',
    },
  },
  {
    id: 'passage', view: 'passageInventory',
    title: { sv: 'Passage & larm', en: 'Access & alarm' },
    body: {
      sv: 'Inventering av passagesystem (t.ex. RCO), dörrar, centraler och larm per fastighet — så du ser vad huset själv indikerar.',
      en: 'Inventory of access systems (e.g. RCO), doors, panels and alarms per property — so you see what the building itself indicates.',
    },
  },
  {
    id: 'economy', view: 'economy',
    title: { sv: 'Ekonomi', en: 'Economy' },
    body: {
      sv: 'Beställningar, budget och leverantörer. Akuta leverantörsbesök syns här — bundling och förebyggande arbete kapar kostnaderna.',
      en: 'Orders, budget and suppliers. Acute supplier visits show up here — bundling and preventive work cut the costs.',
    },
  },
  {
    id: 'hustomten', view: 'dashboard',
    title: { sv: 'Fastighetshjälpen', en: 'Property Assistant' },
    body: {
      sv: 'Systemets lokala AI-kärna. Den tolkar svensk text, föreslår och förklarar varför, lär sig av dina rättelser — helt lokalt, bara i RAM, inga personuppgifter till molnet. Tryck ? när du behöver hjälp.',
      en: 'The Property Assistant — the local AI core. It interprets text, suggests and explains why, and learns from your corrections — fully local, in RAM only, no personal data to the cloud. Press ? whenever you need help.',
    },
  },
  {
    id: 'settings', view: 'settings', adminOnly: true,
    title: { sv: 'Admin: moduler, underhåll & uppdatering', en: 'Admin: modules, maintenance & updates' },
    body: {
      sv: 'Admin ser alltid alla moduler och öppnar nya efter hand. Här finns också underhållsläge, kommande underhåll, systemhälsa, omstart och uppdatering från publika releasen utan konto.',
      en: 'Admins always see all modules and open new ones gradually. Here you also find maintenance mode, upcoming maintenance, system health, restart and updates from the public release with no account.',
    },
  },
];

export const TOUR_PROGRESS_KEY = 'fastighetssystem-tour-progress';

export function visibleChapters(
  allowedViews: readonly string[],
  role?: string
): TourChapter[] {
  return TOUR_CHAPTERS.filter(
    (chapter) =>
      allowedViews.includes(chapter.view) && (!chapter.adminOnly || role === 'admin')
  );
}

export interface TourProgress {
  chapterId: string;
  completed: boolean;
}

export function loadTourProgress(
  storage: Pick<Storage, 'getItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined
): TourProgress | null {
  try {
    const raw = storage?.getItem(TOUR_PROGRESS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (typeof parsed?.chapterId !== 'string') return null;
    return { chapterId: parsed.chapterId, completed: parsed.completed === true };
  } catch {
    return null;
  }
}

export function saveTourProgress(
  progress: TourProgress,
  storage: Pick<Storage, 'setItem'> | undefined =
    typeof localStorage !== 'undefined' ? localStorage : undefined
): void {
  try {
    storage?.setItem(TOUR_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Privat läge — genomgången fungerar ändå, bara utan minne.
  }
}

/** Startindex: fortsätt där man slutade, annars från början. */
export function resumeIndex(chapters: TourChapter[], progress: TourProgress | null): number {
  if (!progress || progress.completed) return 0;
  const idx = chapters.findIndex((c) => c.id === progress.chapterId);
  return idx >= 0 ? idx : 0;
}
