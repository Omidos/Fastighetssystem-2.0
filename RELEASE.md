# Fastighetssystem v2026.12.24-2238

- Översiktskort med samma valda S/M/L-storlek har samma höjd på dator och surfplatta, oavsett om kortet är tomt eller fyllt. Rubriker och tomlägen har en enhetlig placering.
- Längre listor går att rulla i kortet på breda skärmar. På mobil och korta skärmar växer kortet vid behov så att sidan kan rullas naturligt.
- Befintliga kortplaceringar, sparade storleksval, behörigheter, färgtema och databas bevaras.

# Fastighetssystem v2026.12.24-2149

- Gemensam ikonkomponent för återkommande åtgärder i systemets moduler, detaljvyer, verktyg och listor. Tillgängliga namn, förklarande tooltips, befintligt Lucide-bibliotek och enhetliga mått enligt befintliga designtokens.
- Mer-menyerna i lokalkort, projekt och bilagor har ersatts med synliga ikonåtgärder. Samtliga behörighetsvillkor, händelsehanterare och arkiverings-/raderingsbekräftelser bevaras.
- Navigering, formulär, säkerhetsbekräftelser och formatval har kvar tydlig text. Knapprader radbryts på mindre skärmar. Toppen, teman, databasformat och arbetsflöden är oförändrade.

# Fastighetssystem v2026.12.24-0045

- Projekthantering: en projektansvarig plus flera medverkande lokalsamordnare från befintliga användarkonton. Lägg till, byt och ta bort direkt i projektet. Medlemskap ger inga administrativa behörigheter.
- Mina projekt visar projekt där du är ansvarig eller medverkande. Alla projekt, filter, kalender och tavla fungerar som förut — samma projekt, ingen duplicering.
- Tio fasta projekttyper: Underhåll, Renovering, Ombyggnad, Nybyggnation, Lokalanpassning, Passage och larm, Tekniska installationer, Verksamhetsflytt, Avveckling och Övrigt. Typen väljs vid skapande och kan ändras efteråt utan dataförlust.
- Innehållet anpassas efter typen: flytt av verksamhet är dold för underhåll/passage/teknik, valbar för renovering/ombyggnad/nybyggnation/lokalanpassning/avveckling/övrigt och aktiverad för verksamhetsflytt. Samma princip för behovsanalys, anbud, garanti och ändringslogg. Allt kan aktiveras manuellt med funktionschippen i projektet; dold funktion raderar aldrig data, och funktioner med registrerad information visas alltid.
- Befintliga projekt och äldre typer bevaras exakt som de är. Inga nya obligatoriska fält. Databasformatet är bakåtkompatibelt — nya fält är valfria tillägg i projektposten.
- Se docs/PROJEKT.md för standarder och regler som granskats (ISO 21502/41001/55001, PBL, arbetsmiljö/BAS-P/BAS-U, brandskydd/SBA, tillgänglighet, AB 04/ABT 06/ABK 09) och hur de tillämpas enkelt.
- Säkerhetskopiera före uppdatering.

# Fastighetssystem v2026.12.23-1940

- Kompakta plusknappar i projekt, lokaler och andra vyer. Knapparna har förklaringar vid hovring och namn för skärmläsare.
- Projektkontakter och Flytt & avveckling visas först i projektöversikten. Under Möten kan du bifoga Word och PDF till projektet.
- Fastighetsägare och Gränsdragning har egna flikar. Färre knappar och upprepade rubriker i Passage, Lathundar, Årshjul och Inställningar.
- Gemensamt paket för Windows och Linux x64. Databasformat, synk och startfiler är oförändrade sedan v2026.12.23-0235.
- Säkerhetskopiera före uppdatering. Vid manuell uppdatering, stäng programmet och ersätt programfilerna i samma mapp. Behåll data, databaser och säkerhetskopior.

# Fastighetssystem v2026.12.23-0235

- Mina projekt och Alla projekt har egna urval och stöd för tavla. Kalendern börjar utan förvalda projekt.
- Koppla från pausar registersynken. Koppla skickar väntande ändringar även efter omstart. Delade bilagor och säkerhetskopior påverkas inte av pausen.
- Använd hela ZIP-filen för Windows och Linux x64. Uppdateringen i appen byter inte startfilerna. Stoppa tidigare version och säkerhetskopiera aktuella data först.
- Vid första övergången till gemensam drift kör en ansvarig startfilen med `--skapa-team` en gång. Kontrollera att källan är aktuell. En äldre fristående installation kan ha nyare ändringar i en lokal arbetskopia. Befintliga konton delas inte.
- Starta sedan från samma mapp. Gemensamma filer ligger under `data`. Befintliga installationer med `Teamdata` behåller sin struktur.

# Fastighetssystem v2026.12.22-2027

- Admin kan uppdatera appen från den gemensamma ZIP-filen för Windows och Linux x64. Uppdateringen verifierar GitHubs SHA-256 och tar backup av vald SQLite-databas.
- Vid OneDrive-start sker uppdateringen lokalt per användare och dator.
- Installera den här versionen manuellt om du använder det tidigare gemensamma paketet. Stäng programmet, säkerhetskopiera arbetsmappen och ersätt programfilerna på samma sökväg. Behåll databaser, data och backup.
- Publika demot körs separat från gh-pages och börjar som lokalsamordnare.

# Fastighetssystem v2026.12.22 — release

Local-first verksamhetsstöd för fastighets- och lokalsamordning.
Svenska som standard, engelska för alla andra tillsvidare (autodetektering).
Endast generisk kod och påhittade exempeldata — inga riktiga data någonsin.

**Demo live:** https://omidos.github.io/Fastighetssystem-2.0/
**English:** [README.en.md](README.en.md) · [docs/en/](docs/en/)

## Nytt i v2026.12.22

- Underhållsplan ligger direkt under Passageinventering. På mobilen visas komponenterna som kort och dialogerna för redigering och utbyte ryms på skärmen.
- 838 äldre byggfiler har tagits bort från dokumentationsmappen.
- Nya demobyggen skrivs till `dist-demo-pages/` och hålls utanför installationspaketen.
- Versionsnumren i paketfilerna och dokumentationen stämmer nu överens.
- Databasformat och behörigheter är oförändrade.

## Tidigare i v2026.12.21 — Stamdata överst, Fastighetshjälpen diskret

- **Ärendemodalen: Stamdata & Utförande längst upp** — prioritet (intern),
  ansvarig, förfallodatum, kostnad, beställare, påminnelse, våning/rum och
  inblandade är det första man ser när ärendet öppnas. Felbeskrivning,
  bilder, checklista och meddelanden kommer under. Samma modell/tema som
  alla andra sidor och modaler (Mer, ?, X ytterst).
- **Fastighetshjälpen håller sig borta ur synfältet:** borttagen från
  översikten (ingen widget längre), ärendemodalen och alla sidor/modaler.
  Han bor under **?-hjälpen** (ärendeförslaget tas fram med ? i
  ärendekortet) och i **Verktyg → Fastighetshjälpen** (insikter,
  mappsortering). AI-motorn och inlärningen är oförändrade — bara
  synligheten är flyttad. Diskret, opt-in, aldrig på varje sida.
- Hjälptexterna uppdaterade så de beskriver var Fastighetshjälpen finns.
- Ingen LICENSE (beslut väntar). Strikt GDPR, inga riktiga data.
  DB-import i RAM endast i demon — aldrig i release.

## Tidigare: v2026.12.20.2 — översikt utan banners, enhetlig design

- **Översikten är användarens yta, inga banners:** Fastighetshjälpen och
  databas-inläsning ligger inte som banner/kort på översikten. De bor i
  **Verktyg** (Fastighetshjälpen med ignorera/återvisa; i demon även
  "Testa med egen data") och kan väljas till som **frivilliga widgets**
  i Anpassa — avstängda som standard.
- **Hela översikten anpassningsbar:** widgetregister med samma design och
  funktion för alla widgets (visa/dölj, flytta mellan kolumner, storlek
  S/M/L, dra eller piltangenter) oavsett vad som läggs till; val sparas
  per användare.
- **Modaler:** ordningen **Mer, ?, X ytterst** på samma rad/höjd med jämna
  gap i alla detaljmodaler.
- **Samma tema överallt:** CSS/designtokens enhetliggjorda (färger, kort,
  knappar, modaler, flikar, tabeller, radier, skuggor) — inga
  sid-specifika avvikelser. Fastighetssystem Grön är standardtema;
  täthet-knapparna fungerar och sparas.
- **Tagg, inte nyckel:** passage/offline & skåp använder tagg-ikon (Nfc)
  konsekvent; "Tagg" i passage-inventeringen. Ärende 📋 / Verktyg 🔧 /
  ekonomi 💵 tydligt olika ikoner.
- Komponentregister: textblock bort, modal som andra sidor, + Ny komponent
  på samma rad som sök/filter. Mobil: kompakta flik-chips, fri scroll.
- Ekonomi: fullbredd med tunn gul kant. Hjälpchip ovanför sidfoten.
- Demo (påhittad data): Återbruksartiklar med bild, passage-objekt,
  lathundar, DB/Excel/JSON-import **bara i RAM och endast i demon —
  aldrig i release**.
- Ingen LICENSE (beslut väntar). Strikt GDPR, inga riktiga data.


## Starta systemet (alla filer som behövs finns i repot)

Krav: Node.js 20 eller senare (startfilen kan installera portabel Node).

- **Windows:** dubbelklicka `Starta-Fastighetssystem.bat`
- **Linux:** kör `./Starta-Fastighetssystem.sh`

Det finns exakt en startfil per operativsystem. Den väljer automatiskt
rätt läge (team, SQLite, OneDrive, lokal källkod eller fristående
release); kör med `--help` för alla lägen. Servern lyssnar som standard
bara på den egna datorn (`127.0.0.1`) — öppna http://localhost:3000.

Alternativ för utveckling:

```bash
npm install
npm run build
npm start
```

## Första gången — guiden

När inget Admin-konto finns visas en guide i tre steg:

1. **Admin** — välj Admin-lösenord (minst 8 tecken, användarnamn `admin`).
   Lösenordet hashas med scrypt och sparas aldrig i klartext.
2. **Förvaltning** — förvaltning/organisation, stad/kommun, kontaktperson
   och kontakt-e-post, samt standardspråk (svenska/engelska).
3. **Moduler & inloggning** — välj vilka moduler som är aktiva från början,
   vilka som är synliga för lokalsamordnare, vilka som stängs av helt, och
   om lokalsamordnare får logga in utan lösenord.

Exempelstart: lokalsamordnaren börjar med bara sökning på fastigheter och
verksamheter (ändra, arkivera, lägga till) och kan logga in utan lösenord.
**Admin ser alltid alla moduler** och öppnar nya moduler efter hand under
**Inställningar → Moduler**, när allt är på plats. Avstängda moduler döljs
för alla utom admin; underliggande data ligger kvar.

> **Säkerhet:** Lösenordsfri lokalsamordnare är bara för betrott lokalt
> nätverk. Exponera aldrig servern (`HOST=0.0.0.0`, internet) med det
> påslaget. Modulspärren gäller även på servern, inte bara i menyn.

Valen sparas i databasen (`moduleConfig.setup`) och följer med synk,
export och migrering till andra databaser.

## Språk / Language

- Svenska är standardspråk. Engelska finns för alla utanför Sverige.
- Systemet känner av språket automatiskt: `sv*` → svenska, alla andra →
  engelska tillsvidare. Manuellt val i gränssnittet sparas per webbläsare
  och vinner över autodetektering; organisationens standardspråk väljs i
  första-gången-guiden.
- Språkregistret (`src/i18n/`) är byggt för fler språk: lägg till en fil
  per språk och registrera den. Saknade texter faller tillbaka på engelska
  och sedan svenska. Översättningen täcker navigation, översikt,
  fastigheter/verksamheter, ärenden/checklistor, projektmodul,
  första-gången-guiden, modulinställningar och demo-introt; övriga texter
  visas på svenska tills de översatts.
- English documentation: [README.en.md](README.en.md),
  [docs/en/GDPR.md](docs/en/GDPR.md), [docs/en/DATABASE.md](docs/en/DATABASE.md),
  [docs/en/AI-CORE.md](docs/en/AI-CORE.md), [docs/en/RELEASE.md](docs/en/RELEASE.md).

## Patch: fri scroll på mobil, visuella insikter

- Alla sidor följer samma princip som projektsidan: hela sidan rullar
  fritt upp och ner på mobil. Fastighetsdetaljen (lokalkortet) låser inte
  längre översta delen medan bara nedre delen rör sig; samma gäller
  guider, översiktens kort och ärendetabellen.
- Översikten: initialcirkeln borttagen, hälsningen mindre, och
  Fastighetshjälpens insikter visas som ikon + färg + stor siffra med
  riskstaplar — detaljer först vid tryck.

## Nytt i v2026.12.20.1 — självläkning, underhåll, genomgång

- **Namnbyte:** AI-kärnan heter nu **Fastighetshjälpen** (tidigare
  Hustomten; engelska: Property Assistant). Inlärd data följer med —
  databasnyckeln är oförändrad, ingen inlärning går förlorad.
- **Självläkning (watchdog):** starta med `--watch` så övervakas
  systemet och startar om sig självt vid krasch eller hängning, med
  backoff och max försök. Körs systemet redan öppnas bara sidan —
  aldrig en dubblett. Upptagen port: nästa lediga väljs automatiskt.
  `--autostart` gör att systemet startar självt vid inloggning
  (Windows Autostart / Linux systemd). Kollegorna dubbelklickar bara
  på en ikon. Se [docs/DRIFT_OCH_UNDERHALL.md](docs/DRIFT_OCH_UNDERHALL.md).
- **Underhållsläge (admin):** slå på "Underhåll pågår" med meddelande
  och beräknad återkomst, eller schemalägg kommande underhåll med
  notis i förväg och automatisk aktivering. Kollegor möts av en vänlig
  underhållssida; admin kan alltid logga in och arbeta. Systemhälsa
  (version, port, drifttid, omstarter, rensad felinfo) och omstart
  finns under Inställningar → Moduler.
- **Uppdatering:** publika releasen hämtas utan konto, kontrollsumma
  verifieras, backup tas före byte, hälsan kontrolleras efteråt och
  förra versionen återställs automatiskt om den nya inte startar.
- **Genomgång av systemet (valfri):** starta från ?-hjälpen. Kapitel
  per synlig modul, nästa/föregående/hoppa över/avsluta när som helst,
  framsteg sparas så du fortsätter där du slutade. Startar aldrig av
  sig själv. Finns även i demon, svenska och engelska.
- **Designprincip: visuellt först, text i andra hand** ([docs/DESIGN.md](docs/DESIGN.md)): ikoner och färgstatus framför text, kortare genomgångstexter med ikoner och punktframsteg, diskret rörelse som återkoppling, aria-labels kvar.
- **Presentation med skärmbilder** från demon (påhittade data) i
  README och i demon under "Mer info": översikt, fastighetssida,
  checklistärende, projektchecklista, admin/moduler och genomgången.


## Tidigare i v2026.12.20

- **Första-gången-guide** med Admin-lösenord, förvaltning/stad/kontakt,
  aktiva och synliga moduler per roll, lösenordsval för lokalsamordnare
  och standardspråk. Admin ser alltid alla moduler; moduler öppnas efter
  hand och kan stängas av helt.
- **Flytt- och startchecklista med beroenden:** Behovsanalys →
  Beslut/godkännande → Projektering → Bygg/ombyggnad → El → IT/nätverk →
  Passage → Larm → Porttelefon → Inredning/utrustning → Besiktning →
  Inflyttning/start → Uppföljning. IT, passage, larm och porttelefon kan
  inte påbörjas förrän bygget är klart (”Väntar på: Bygg/ombyggnad
  klart”); override kräver loggad anledning i ändringsloggen. Varje steg
  har ansvarig roll och täta avstämningar är inlagda.
- **Guidad behovsanalys** (dörrar med passage, ingång tagg/porttelefon,
  larmsektioner, behörigheter, tider, säkerhet, IT) som verksamheten
  godkänner — ändringar efter godkännande hamnar i ändringsloggen.
- **Ändringslogg** med beslut, kostnads- och tidskonsekvens, påverkade
  faser och summering; Fastighetshjälpen varnar vid sena ändringar.
- **Projektmodul** med färdig projektchecklista, kostnad för att inte
  åtgärda, etappförslag, garantibevakning och leverantörsuppföljning.
- **Första-linjen-checklistor** i felanmälan och progressiv visning
  (viktigaste först) på fastighetssidorna; demo-text bara på översikten.
- **Fastighetshjälpen**, lokal AI-kärna utan moln: tolkar svensk text, föreslår
  kategori och intern prioritet med förklaring, lär sig av rättelser,
  bearbetar bara i RAM och sparar inlärda vikter i samma databas.
- Intern prioritet (kunden väljer aldrig), mjuka riktvärden i stället
  för hård SLA, triage-kö, komponentregister och underhållsplan.
- Databasportabilitet: JSON/CSV/SQL-export och migrering till
  SQLite/PostgreSQL/MySQL.
- Strikt GDPR enligt EU och Malmö stads regler; inga cookies eller
  spårning i demon; inga riktiga data i repo eller demo.

## Verifiering

- Testsviten grön (400+ tester), `tsc --noEmit` OK.
- Demo byggd och verifierad under `/Fastighetssystem-2.0/`.
- Exakt en Windows- och en Linux-startfil; ingen LICENSE (valet väntar
  på projektägaren); hänvisningar i [NOTICE.md](NOTICE.md).

## Skapa GitHub-releasen (repoägaren)

1. Öppna https://github.com/Omidos/Fastighetssystem-2.0/releases
2. **Draft a new release** → **Choose a tag** → skriv `v2026.12.22` →
   **Create new tag: v2026.12.22 on publish**
3. Titel: `Fastighetssystem v2026.12.22`
4. Klistra in innehållet i den här filen som release notes.
5. Bifoga plattformspaketen som assets under Assets — det är dessa
   startfilerna hämtar (en källkods-zip räcker INTE, det var felet i
   v2026.12.20.2):
   - `fastighet-windows-x64.zip` + `fastighet-windows-x64.zip.sha256`
   - `fastighet-linux-x64.tar.gz` + `fastighet-linux-x64.tar.gz.sha256`
   Paketen innehåller app + buntad server + portabel Node-runtime.
   En extra källkods-zip är valfri.
6. **Publish release**.

## Startfilen bara första gången — sen sköts allt i systemet

`Starta-Fastighetssystem.bat` (Windows) / `Starta-Fastighetssystem.sh` (Linux)
gör bara första-gången-kontrollen: hittar/installerar Node vid behov,
kontrollerar beroenden, upptäcker om det är första körningen, startar servern
och öppnar webbläsaren. Därefter sköts **allt från Admin-inställningarna i
systemet** — ingen filredigering och ingen omkörning av setup behövs:

- Moduler och roller: vilka moduler som är aktiva/avstängda och synliga för
  Lokalsamordnare; admin öppnar nya moduler efter hand och ser alltid allt.
- Lösenordspolicy: om Lokalsamordnare kräver lösenord eller får logga in utan.
- Organisation/förvaltning och stad, kontaktuppgifter.
- Språk: svenska som standard, engelska, automatisk avkänning och manuell växling.
- Buggrapporter: slå på/av GitHub-synk, välja repo, granska kön och godkänna
  varje anonymiserad rapport innan den skickas.
- Uppdatering: "Sök uppdatering" hämtar den publika releasen utan
  användarnamn/lösenord; admin bekräftar, kontrollsumma verifieras och
  databasen säkerhetskopieras före uppgradering.
- Backup/export/migrering (JSON/CSV/SQL) och Fastighetshjälpens inlärning
  (exportera eller nollställ) — allt under Inställningar.
