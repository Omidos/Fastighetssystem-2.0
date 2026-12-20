# Fastighetshjälpen — systemets lokala AI-kärna

Fastighetshjälpen är Fastighetssystems egen lätta inlärningsmotor. Den är **inte**
en språkmodell (LLM) och använder ingen molntjänst. Den är en hybrid av
små, förklarbara lager som körs helt lokalt — i webbläsaren, på servern
och i demoläget — och lär sig av systemets egna data och personalens
rättelser.

## Arkitektur

```
Moduler (ärenden, komponenter, register, ekonomi, dokument, möten)
        │  händelser (AiEventBus)          ▲ förslag + konfidens + förklaring
        ▼                                  │
┌──────────────────────────────────────────────────────────────┐
│ FastighetshjälpenCore                                                 │
│  1. Svensk normalisering + fastighetsordbok                  │
│     (stamning, synonymer, tecken-trigram för stavfel)        │
│  2. Statistisk klassificerare (Naive Bayes) på egna ärenden  │
│  3. Fallminne (case-based reasoning, TF–IDF-likhet)          │
│  4. Kunskapsgraf-regler (kategori→komponent, skick, säsong)  │
│  5. Fuzzy brådskesignaler (vatten, brand, inlåst …)          │
└──────────────────────────────────────────────────────────────┘
        │ inlärda vikter (liten JSON)
        ▼
Samma databas som resten av systemet (moduleConfig.aiState)
```

Varje lager är etablerad teknik. Det nya är kombinationen, anpassad för
svenska felanmälningar och fastighetsdrift, helt offline och med
förklaring till varje förslag. Vi påstår inte att algoritmen är
världsunik — originaliteten ligger i sammansättningen och
domänanpassningen.

## Vad kärnan gör per modul

| Modul | Funktion |
|---|---|
| Ärenden | Kategori- och internprioritetsförslag, dubblettvarning, liknande ärenden, förklaring. Kunden sätter aldrig prioritet. |
| Komponenter/underhåll | Felriskpoäng (ålder/livslängd, skick, felhistorik, säsong), åtgärdsförslag. |
| Register/sök | Svensk fritextfråga tolkas till filter (”visa hissar äldre än 20 år i centrum”), datakvalitetskontroller. |
| Ekonomi | Avvikelseupptäckt (median/MAD, dubblettfakturor), kostnadsprognos med trend och säsong. |
| Dokument | Klassificering av avtal/ritningar/protokoll/fakturor, fältextraktion (parter, datum, belopp, skala, revision, indexklausul). |
| Mappimport | Inventera mapp, tolka varje fil, föreslå placering fastighet/kategori, granskningskö, revisionslogg med ångra. |
| Dashboard | Proaktiva insikter: komponentrisker, förfall, trender, triage-kö, avvikelser. |
| Möten | Extraherar åtgärdspunkter med ansvarig/datum och extraktiv sammanfattning. |

## Inlärning och lagring — samma databas

- Personalen accepterar eller rättar förslag. Rättelser uppdaterar
  vikterna direkt (online-inlärning) med avklingning, så motorn följer
  verksamhetens språk över tid.
- Inlärd state är en **egen post i samma databas** som resten av
  systemet (`moduleConfig.aiState`, versionsatt schema): ord→kategori-
  och ord→prioritet-vikter plus rättelsestatistik. Inga råa
  dokumentkopior, inga personuppgifter i vikterna.
- Den synkas, säkerhetskopieras, exporteras och migreras med allt
  annat: ingår i backup/portabilitetsexport och som tabellen
  `ai_learned_state` i SQL-migreringen.
- Exportera inlärd state som JSON eller nollställ inlärningen från
  ärendedetaljens Fastighetshjälpen-panel. Ärendedata påverkas inte av
  nollställning.

## RAM-only — inga cachefiler i OneDrive

All bearbetning sker i minnet:

- Skanning, textextraktion, klassificering, hashning och sorterings-
  förslag sker i RAM. Inga cache-, temp-, index- eller miniatyrfiler
  skrivs till OneDrive/synkade mappar eller projektmappar.
- Mappimport bearbetar **fil för fil** med storlekstak och släpper
  buffertar direkt — hela mappen laddas aldrig i RAM samtidigt.
- Källmappen ändras aldrig. Enda beständiga skrivningar är dokument/
  poster användaren bekräftar, samt den kompakta inlärda staten i
  databasen.
- Simulatorn och testerna skriver inga filer.

## Virtuell simulator

`npm run ai:sim` kör en syntetisk värld (påhittade fastigheter,
komponenter, ärenden, kostnader och dokumentmappar) helt i RAM och
rapporterar träffsäkerhet per modul. Simulatorn används för träning,
regressionstest och för att pröva sällsynta fall säkert.

## Ärliga begränsningar

- Förstår mönster, inte språk som en människa. Osäkra förslag markeras
  och människan bestämmer alltid.
- Träffsäkerheten i simulatorn är optimistisk — syntetiska texter är
  renare än verkliga felanmälningar. Mät på egna ärenden över tid.
- Skannade ritningar/dokument utan textlager kräver OCR; i v1 tolkas
  filnamn, sökväg och extraherbar text. OCR-resultat kan matas in som
  text till samma tolk.
- Prioritetsförslag är vägledning, inte SLA-krav.
- Inlärda vikter kan spegla verksamhetens vanor — granska och
  nollställ vid behov.
