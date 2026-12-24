import { IconActionButton } from './IconActionButton';
import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, Keyboard, X } from 'lucide-react';

export interface PageHelpEntry {
  title: string;
  what: string;
  how: string[];
}

export const PAGE_HELP: Record<string, PageHelpEntry> = {
  dashboard: {
    title: 'Översikt',
    what: 'Din startsida med fyra fokuserade paneler: Nyheter, Att göra (Outlook To Do), Mina ärenden och Mina projekt.',
    how: [
      'Lägg till eller fäst viktiga nyheter direkt i panelen Nyheter.',
      'Hantera uppgifter med deluppgifter, återkommande intervall och schemalagda påminnelser i Att göra.',
      'Växla mellan Mina och Alla öppna i Mina ärenden och Mina projekt för snabb överblick.',
      'Välj Anpassa översikten för att flytta, dölja eller återställa dina rutor. Spara när du är nöjd.',
      'Använd + i toppraden för att direkt skapa ärende, projekt, lokal, beställning eller användare. Håll pekaren över en ikon för att se vad den gör.',
    ],
  },
  workorders: {
    title: 'Ärenden',
    what: 'Alla felanmälningar och arbetsordrar. Här tar du emot, fördelar, dokumenterar åtgärder, beställer från leverantörer och stänger ärenden.',
    how: [
      'Växla mellan Mina ärenden, Alla ärenden och Analys, och filtrera på lokal, status eller handläggare.',
      'Markera kryssrutor till vänster i listan för massåtgärder (status, tilldelning, arkivering eller slå ihop dubbletter).',
      'I ärendekortet visas ärendets rubrik och felbeskrivning först, följt av Stamdata & Utförande (prioritet, ansvarig, förfallodatum och kostnad). Bilder & dokument finns tillsammans med Checklista och Meddelanden längre ned.',
      'Fastighetshjälpen håller sig borta ur synfältet: hans förslag för ärendet tar du fram med ? i ärendekortet, och insikter/mappar finns under Verktyg → Fastighetshjälpen.',
      'I Meddelanden visas skrivna meddelanden som standard — klicka på "Detaljer" för att se hela systemloggen.',
    ],
  },
  projects: {
    title: 'Projekt, Kalender & Årshjul',
    what: 'Större lokalanpassningar, IT-/teknikutbyggnad, OVK, säkerhetsprojekt och ombyggnation med Mina projekt, Alla projekt, Kalender och Årshjul.',
    how: [
      'Växla överst mellan "Mina projekt" (där du är projektledare), "Alla projekt", "Kalender" (Gantt och månadsvy) samt "Årshjul".',
      'Klicka på ett projekt för att öppna projektets arbetsyta med Översikt, Milstolpar, Kanban, Checklistor, Dokumentmappar och Möten & Protokoll.',
      'Projekt med budget följs automatiskt upp i Ekonomi → Beställningslista och Investeringsunderlag.',
    ],
  },
  properties: {
    title: 'Lokaler (Lista & Karta)',
    what: 'Navet för alla lokaler och fastigheter med lokallista, OpenLayers-karta, fastighetsägare, gränsdragning, ritningar, inventarier, nycklar och dokument.',
    how: [
      'Växla överst mellan Lokaler, Verksamheter, Karta, Avtal, Fastighetsägare, Gränsdragning och Ritningar.',
      'Klicka på en lokal i listan eller kartan för att öppna lokalkortet med Översikt & Avtal, Verksamheter (KSTL), Dokument, Nycklar och Ekonomi.',
      'Under lokalkortets flik "Dokument" bifogar du PDF/bilder eller länkar kopplade direkt till lokalen.',
      'Krysset längst upp till höger (eller Escape) stänger lokalkortet.',
    ],
  },
  map: {
    title: 'Fastighetskarta',
    what: 'Interaktiv OpenLayers-karta över samtliga registrerade lokaler med bakgrundskartorna Karta (OSM), Satellit och WMS-lagret Stadsatlas Fastighetssystem.',
    how: [
      'Klicka på en markör för att se lokalens adress, fastighetsägare, öppna ärenden och öppna lokalkortet direkt.',
      'Filtrera mellan alla lokaler, lokaler med akuta ärenden eller pågående projekt.',
      'Skapa ett nytt ärende direkt kopplat till vald lokal från kartans sidopanel.',
    ],
  },
  passage: {
    title: 'Inventering passage & Larm',
    what: 'Inventering av lokalernas passagesystem, dörrar, centraler, larm, porttelefoner, kodlås och medicinskåp med CSV-import och standardexport.',
    how: [
      'Sök eller filtrera på lokal, systemtyp eller status direkt i inventeringslistan.',
      'Importera rader från CSV eller exportera aktuell lista med Ladda ner (CSV, XLS, JSON).',
      'Klicka på en rad för att redigera eller uppdatera tekniska uppgifter.',
    ],
  },
  economy: {
    title: 'Ekonomi & Beställningar',
    what: 'Samlad beställningslista (Drift vs Investering), årsbudget mot ram, utfall Excel, investeringsunderlag samt leverantörsregister.',
    how: [
      'Avslutade ärenden med kostnad och startade projekt med budget hamnar automatiskt i Beställningslistan.',
      'Inköp från 25 000 kr och uppåt klassas automatiskt som investering.',
      'Växla till Utfall Excel för utfallsimport och till Leverantörer för ramavtalsleverantörer.',
    ],
  },
  annual: {
    title: 'Årshjul',
    what: 'Planerade och återkommande årliga kontroller och projektkopplade aktiviteter över årets 12 månader och kvartal (Q1–Q4).',
    how: [
      'Klicka på en månad i det interaktiva Polar-SVG-hjulet eller använd Q1–Q4-knapparna för att filtrera åtgärder.',
      'Byt mellan Lista och Årsmatris beroende på om du vill ha detaljvy eller helårsöverblick.',
      'Koppla en åtgärd till ett projekt för direktklick, eller klicka "Skapa ärende" för att omvandla den direkt till ett skarpt ärende.',
    ],
  },
  timeline: {
    title: 'Kalender',
    what: 'Visuell tidslinje och månadsöversikt över alla projektens tidsplaner, milstolpar och kommande byggmöten.',
    how: [
      'Jämför start- och slutdatum mellan olika vård- och fastighetsprojekt för att undvika krockar.',
      'Klicka på ett projekt i tidslinjen för att hoppa rakt in i projektets arbetsyta.',
    ],
  },
  m365: {
    title: 'Microsoft 365',
    what: 'Översikt och simuleringslogg för integrationen mot Teams-kanaler, Outlook-kalender och SharePoint.',
    how: [
      'Se vilka Teams-aviseringar och Outlook-bokningar som har skickats från projekt och möten.',
      'Använd knapparna i respektive projekt för att skicka skarpa eller akuta Teams-meddelanden.',
    ],
  },
  importExport: {
    title: 'Import, Fältkoll & Export',
    what: 'Importera lokaler via Excel/CSV med förhandsgranskning, exportera hela databasen till Excel eller JSON-säkerhetskopia.',
    how: [
      'Använd Excel/CSV-import med torrtest (förhandsgranskning) innan lokaler skapas eller uppdateras.',
      'Ladda ner en JSON-kopia av registret eller återställ enskilda moduler vid behov. Bifogade filer behöver sparas separat.',
    ],
  },
  users: {
    title: 'Användare, Roller & Att göra',
    what: 'Skapa användare, välj standardroll, anpassa behörighet (Ingen åtkomst / Läsa / Ändra) per modul och hantera teamets Att göra-lista.',
    how: [
      'Växla användare direkt uppe i toppraden eller med "Logga in som" för att testa exakt vad varje roll ser och får göra.',
      'I användarkortet kan du överrida enskilda moduler eller återställa till rollens standardbehörighet.',
      'Under fliken "Att göra (Todo)" samlar du punkter för drift och GitHub-leveranser – bocka av när det är klart.',
    ],
  },
  guides: {
    title: 'Lathundar',
    what: 'Samlad, yrkesoberoende kunskapsbank för lathundar, rutiner, snabbreferenser, journummer och mallar.',
    how: [
      'Sök direkt i fritextfältet eller filtrera på kategori i dropdown-menyn.',
      'Klicka på en lathund för att läsa den i modal — kopplade PDF:er och dokument förhandsgranskas direkt.',
      'Klicka på "Ny lathund" eller pennikonen för att skapa eller uppdatera lathundar.',
    ],
  },
  drawings: {
    title: 'Ritningar',
    what: 'Samlad översikt över alla ritningar (PDF och bild) kopplade till objekt i registret.',
    how: [
      'Sök på objektnamn, adress, objektsnummer eller filnamn, eller filtrera på ett specifikt objekt.',
      'Klicka på "Visa" eller ritningens namn för att öppna förhandsgranskning direkt i modal med zoom.',
      'Klicka på objektnamnet för att hoppa direkt till objektets dokumentflik.',
    ],
  },
  jsonGraph: {
    title: 'JSON-verktyg',
    what: 'Bläddra i databastabeller som administratör eller öppna en JSON-fil som arbetskopia.',
    how: [
      'Klicka på "Ladda aktiv databas" och välj tabell till vänster. Redigerbara celler är understrukna; spara för att skriva till den aktiva databasen.',
      'Öppna en .json-fil, släpp en fil direkt i fönstret eller klistra in JSON i redigeraren till vänster för omedelbar grafuppdatering.',
      'Klicka på noder för att kopiera JSONPath/JSON eller fokusera på en enskild gren, sök efter nycklar/värden och exportera grafen som SVG eller PNG.',
    ],
  },
  settings: {
    title: 'Inställningar (Kugghjul)',
    what: 'All konfiguration på ett ställe: Tema & Glasdesign, Moduler (Av/På), Användare & Todo, Office 365 samt Import & Export.',
    how: [
      'Välj flik överst: Tema & CSS, Moduler, Användare & Todo, Office 365 eller Import & Export.',
      'Under Tema & CSS byter du bl.a. till Glasdesign, Nordisk, Ljusblå, Mörkt läge eller Fältläge (48 px).',
      'Avaktiverade moduler döljs i sidomenyn, översikten, snabbsökningen + -menyn men all data sparas tryggt kvar.',
    ],
  },
};

interface PageHelpModalProps {
  isOpen: boolean;
  pageKey: string;
  onClose: () => void;
  /** Valfri genomgång av systemet — startas bara om användaren vill. */
  onStartTour?: () => void;
}

export const PageHelpModal: React.FC<PageHelpModalProps> = ({ isOpen, pageKey, onClose, onStartTour }) => {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const entry = PAGE_HELP[pageKey] || PAGE_HELP.dashboard;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Fastighetshjälpen hjälper dig — ${entry.title}`}
      onClick={onClose}
    >
      <div
        className="ds-modal-panel max-w-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-3.5 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className="w-8 h-8 rounded-lg border flex items-center justify-center shrink-0"
              style={{
                backgroundColor: 'color-mix(in srgb, var(--ds-accent) 12%, var(--ds-surface))',
                borderColor: 'color-mix(in srgb, var(--ds-accent) 32%, transparent)',
                color: 'var(--ds-accent)',
              }}
            >
              <HelpCircle className="w-4 h-4" />
            </div>
            <h3
              className="text-base font-bold truncate"
              style={{ color: 'var(--ds-ink-strong)' }}
            >
              Fastighetshjälpen hjälper dig — {entry.title}
            </h3>
          </div>
          <IconActionButton action="close"
            type="button"
            onClick={onClose}
            className="ds-icon-btn ds-btn-secondary shrink-0 cursor-pointer"
            title="Stäng hjälp" aria-label="Stäng hjälp"
            data-tooltip="Stäng"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>

        <div className="p-5 space-y-4 text-sm overflow-y-auto flex-1">
          <p className="font-medium leading-relaxed" style={{ color: 'var(--ds-ink)' }}>
            {entry.what}
          </p>

          {entry.how[0] && (
            <p className="text-xs leading-relaxed border rounded-lg px-3 py-2" style={{ borderColor: 'var(--ds-border-soft)', backgroundColor: 'var(--ds-surface-2)', color: 'var(--ds-ink)' }}>
              <strong>Nästa steg:</strong> {entry.how[0]}
            </p>
          )}

          <div className="space-y-2">
            <p
              className="text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--ds-muted)' }}
            >
              Så gör du
            </p>
            <ul className="space-y-2">
              {entry.how.map((step, i) => (
                <li
                  key={i}
                  className="flex items-start gap-2.5 text-xs leading-relaxed border rounded-lg px-3 py-2"
                  style={{
                    backgroundColor: 'var(--ds-surface-2)',
                    borderColor: 'var(--ds-border-soft)',
                    color: 'var(--ds-ink)',
                  }}
                >
                  <span
                    className="font-mono text-[11px] font-bold shrink-0 mt-0.5 tabular-nums"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    {i + 1}.
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ul>
          </div>

          {onStartTour && (
            <button
              type="button"
              onClick={() => { onClose(); onStartTour(); }}
              className="ds-btn-primary w-full px-4 py-2 text-xs font-semibold cursor-pointer"
              title="Valfri genomgång — hoppa över eller avsluta när som helst, fortsätt där du slutade"
            >
              🧭 Genomgång av systemet (valfri)
            </button>
          )}
          <div
            className="flex items-center gap-2 pt-3 border-t text-xs"
            style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}
          >
            <Keyboard className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-muted)' }} />
            <span>
              Tryck{' '}
              <kbd
                className="font-mono px-1.5 py-0.5 border rounded"
                style={{
                  backgroundColor: 'var(--ds-surface-2)',
                  borderColor: 'var(--ds-border)',
                  color: 'var(--ds-ink-strong)',
                }}
              >
                Ctrl+K
              </kbd>{' '}
              för att söka överallt.
            </span>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
