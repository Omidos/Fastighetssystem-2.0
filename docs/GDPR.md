# GDPR och dataskydd — Fastighetssystem

Fastighetssystem ska följa GDPR strikt, enligt EU:s regler och i linje med
Malmö stads regler och riktlinjer för dataskydd och informationssäkerhet.
Detta dokument beskriver hur systemet är byggt för det och vad den
organisation som använder systemet ansvarar för. Det är ett tekniskt och
organisatoriskt underlag — det ersätter inte organisationens egen
dataskyddsbedömning, registerförteckning eller beslut av
personuppgiftsansvarig och dataskyddsombud (DPO).

Se även [SAKERHET_KLASSIFICERING_GDPR.md](SAKERHET_KLASSIFICERING_GDPR.md)
för informationsklassning och säkerhetsdetaljer.

## Grundregel: inga riktiga data i repot eller demon

- Det publika repot och demo-sidan innehåller **endast påhittade data**.
  Det gamla (privata) repot innehöll inga riktiga data eller riktiga
  filer — bara inspiration från ett arbetssätt. Inga riktiga filer har
  någonsin lagts i repot och ska aldrig läggas där.
- Lägg **aldrig** in riktiga personuppgifter, avtal, ritningar,
  databaser, backuper, loggar eller bilagor i Git eller i demon.
  `.gitignore` har säkerhetsspärrar, men de ersätter inte omdöme.
- Demo-data ska vara tydligt fiktiv (påhittade fastigheter, personer och
  adresser, e-post på `example.invalid`).

## Inbyggt dataskydd (privacy by design och by default)

- **Local-first:** systemet körs lokalt hos användarorganisationen.
  Ingen molntjänst, ingen telemetri, ingen spårning, inga
  underbiträden som standard.
- **Bearbetning i RAM:** AI-kärnan Fastighetshjälpen och dokumenttolkningen
  arbetar i minnet, fil för fil. Inga cachefiler, tempfiler,
  miniatyrer eller indexfiler skrivs till OneDrive eller andra
  synkade mappar. Källmappar ändras aldrig vid import.
- **Inlärning stannar lokalt:** Fastighetshjälpens inlärda tillstånd sparas
  kompakt i samma databas som övriga data (inga råa dokumentkopior,
  inga personuppgifter i modellvikterna), följer med vid export och
  migrering, och kan inspekteras, exporteras och nollställas.
- **Dataminimering och ändamålsbegränsning:** samla bara in uppgifter
  som behövs för fastighetsförvaltningen. Inga uppgifter om brukare,
  patienter eller hälsotillstånd (artikel 9 GDPR) ska registreras.
  Inga personnummer, portkoder, larmkoder eller lösenord i fritextfält.
- **Kunden väljer aldrig prioritet** och ser bara förenklad status;
  interna bedömningar stannar internt.

## Roller och ansvar

- Den organisation som använder systemet (till exempel en kommunal
  förvaltning) är **personuppgiftsansvarig** och bestämmer ändamål,
  rättslig grund (artikel 6 GDPR), lagringstider och behörigheter.
- Systemet i sig är ett verktyg utan egen insamling; det finns inga
  underbiträden som standard. Väljer organisationen externa tjänster
  (molnlagring, e-post, integrationer) ska personuppgiftsbiträdesavtal
  (artikel 28) och överföringsbedömningar göras av organisationen.
- Följ Malmö stads gällande riktlinjer för dataskydd,
  informationssäkerhet, molntjänster och arkivering vid kommunal
  användning, samt offentlighets- och sekretesslagen där den gäller
  (till exempel skydd för ritningar och skalskyddsuppgifter).

## Registrerades rättigheter

Systemet ska stödja organisationens hantering av rättigheterna i
artikel 15–22 GDPR:

- **Tillgång och rättelse:** sök, visa och korrigera uppgifter per
  person/fastighet via registren.
- **Radering och begränsning:** ta bort eller begränsa uppgifter när
  ändamålet upphört eller lagringstiden gått ut; respektera
  arkivlagstiftning och gallringsbeslut.
- **Dataportabilitet:** full export till öppna format (JSON, CSV per
  samling, SQL för SQLite/PostgreSQL/MySQL) och import/migrering —
  se [DATABAS.md](DATABAS.md).
- **Invändning och information:** organisationen informerar registrerade
  (artikel 13–14) och hanterar invändningar; systemet ska inte användas
  för profilering eller övervakning av individer.

## Lagring, gallring och säkerhet

- Bestäm lagringstider per informationsmängd och gallra aktivt;
  systemet ska inte bli ett arkiv av gammal slentrian.
- Säkerhetsåtgärder i systemet: inloggning med hashade lösenord
  (scrypt), HttpOnly-cookies, CSRF-skydd, rate limiting, behörigheter
  per roll/modul, revisionslogg och lokal drift som standard
  (`127.0.0.1`; nätverksexponering kräver aktivt val).
- Organisationen ansvarar för kryptering i vila och under transport
  där det behövs, säkerhetskopiering, åtkomstkontroll till
  lagringsytor (till exempel OneDrive/SharePoint-behörigheter),
  uppdateringar och incidenthantering.
- **Personuppgiftsincidenter:** upptäck, begränsa, dokumentera och
  anmäl enligt artikel 33–34 GDPR (72 timmar till IMY när det krävs)
  via organisationens incidentprocess och DPO.

## Konsekvensbedömning (DPIA)

Vid kommunal eller annan storskalig användning rekommenderas en
konsekvensbedömning enligt artikel 35 GDPR före skarp drift, särskilt
om systemet hanterar uppgifter om anställda, hyresgäster, nycklar,
passage/larm eller ritningar över skyddsvärda lokaler. Bedömningen ska
också pröva Malmö stads krav på informationsklassning och
molntjänstanvändning.

## Demo-sidan

Den publika demon (GitHub Pages) sätter inga cookies, använder ingen
spårning eller analys och laddar inga externa skript eller typsnitt.
Ingenting skickas till eller sparas på någon server; allt lever i
besökarens webbläsarminne. Externa kartbilder hämtas först om
besökaren aktivt öppnar kartvyn. Demon innehåller endast påhittade
data och ska aldrig matas med riktiga personuppgifter.

## Sammanfattning

Inga riktiga data i repot eller demon — någonsin. Local-first, RAM-bara
bearbetning, ingen telemetri, inga underbiträden som standard, export
och migrering i öppna format, och en ansvarig organisation som äger
rättslig grund, lagringstider och rättighetshantering enligt GDPR och
Malmö stads regler.

## Buggrapporter ("Anmäl bugg")

Den diskreta buggknappen i sidfoten skapar en rapport som tvättas automatiskt
(e-post, telefon, personnummer, IP-adresser, konton samt förvaltningens egna
namn/ort/kontakt tas bort) och förhandsvisas exakt för användaren. Rapporten
sparas endast i en lokal kö i databasen — ingenting lämnar systemet
automatiskt. Först när admin har slagit på GitHub-synk (standard: av) och
godkänt den enskilda rapporten kan den synkas, via en förifylld GitHub
issue-länk utan token i klienten. Ingen IP, ingen verksamhet, inga
personuppgifter, fastighetsnamn eller adresser följer med. Är synken av kan
admin i stället kopiera/exportera den anonymiserade rapporten.
