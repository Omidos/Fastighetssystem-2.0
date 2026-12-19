# Informationssäkerhet, KLASSA-klassificering & GDPR — Fastighetssystem

> **Målgrupp:** Säkerhetssamordnare, informationssäkerhetsansvarig, dataskyddsombud (DPO), systemägare och IT-arkitekter.  
> **Systemversion:** se `package.json` (`YYYY.MM.DD-HHMM`)  
> **Status:** Tekniskt underlag, inte beslut om informationsklassning, rättslig grund, GDPR eller skarp produktionsdrift. Ansvarig organisation måste bedöma den faktiska installationen, datan, avtalen och externa tjänster.

---

## 1. Systembeskrivning & avgränsning

**Fastighetssystem** är ett lokalt/internt verksamhetsstöd för förvaltning av kommunala vård- och omsorgslokaler (fastighetsregister, verksamhetskopplingar, lokalanpassningsprojekt, felanmälan/ärenden, avtal, ritningar, passage-/larminventering, nyckelkvittenser och ekonomiuppföljning).

### Viktig avgränsning (Vad systemet INTE är)
- Systemet är **INTE ett vård- eller journalsystem** (ingen behandling enligt Patientdatalagen eller Socialtjänstlagen).
- Systemet är **INTE ett HR-, närvarokontroll- eller tidsredovisningssystem**. Planerad ledighet (enbart semester, tjänstledighet och längre planerad frånvaro) används uteslutande för driftplanering/ärendeomfördelning — **aldrig för sjukdomsorsaker och aldrig för efterkontroll** av varken chefer eller administratörer — och raderas automatiskt efter återkomst.
- Systemet är **INTE ett personalspårnings- eller övervakningsverktyg**. RCO- och övriga passage-/larmloggar får uteslutande analyseras för teknisk felsökning (larm, batterier, felkoder, falsklarm, handhavande vs systemfel), helt anonymiserade i RAM utan att peka ut individer och raderas direkt utan att sparas någonstans.
- **Inga uppgifter om brukare, patienter, anhöriga eller hälsotillstånd (Art. 9 GDPR)** får registreras i systemet. Användare påminns uttryckligen om detta i kund-/spårningsportalen (*"Obs: Ange inga personnummer eller känsliga uppgifter om boende (GDPR)."*).
- **Inga portkoder, larmkoder eller lösenord** får lagras i fria fält. Vissa importfält har filter; det är ingen garanti för upptäckt av hemligheter i fritext.

---

## 2. Förslag till informationsklassning (SKR:s KLASSA / MSB-modell)

Klassningen nedan bygger på SKR:s modell (nivå 0–3, där 0 = Obetydlig, 1 = Måttlig, 2 = Betydande, 3 = Allvarlig skada vid incident).

### Samlad rekommenderad systemklassning

| Dimension | Rekommenderad nivå | Huvudmotivering |
| --- | :---: | --- |
| **Konfidentialitet (K)** | **Nivå 2 (Betydande)** | Innehåller **ritningar, skalskydds-, larm- och passagesystemdata** (RCO/ARX/medicinskåp/dörrar) för skyddsvärda vårdboenden samt nyckel-/tagginnehav. Röjande kan underlätta inbrott eller skada fysisk säkerhet (jfr **OSL 18 kap. 8 §** — säkerhets- eller bevakningsåtgärd). Innehåller även anställdas kontaktuppgifter och affärs-/avtalsvillkor. |
| **Riktighet (R)** | **Nivå 2 (Betydande)** | Felaktiga uppgifter om ansvarsgränser (DoU/SEF), SBA/OVK-besiktningar, nyckelspärrar, kostnadsställen (KSTL) eller attestbelopp kan leda till brister i brandskydd/säkerhet, felaktiga utbetalningar eller försenad felavhjälpning i vårdlokaler. |
| **Tillgänglighet (T)** | **Nivå 1–2 (Måttlig till Betydande)** | Kortare avbrott (< 4–8 timmar) kan hanteras manuellt via telefon/e-post, men längre driftstopp (> 1 arbetsdag) försvårar felanmälan, projektstyrning och uppföljning av larm/passage. |
| **Spårbarhet (S)** | **Nivå 2 (Betydande)** | Kommunal verksamhet kräver spårbarhet för vem som beställt arbeten, ändrat status, attesterat kostnader över beloppsgräns, lämnat ut/spärrat nycklar samt arkiverat ärenden/projekt. |

### Delklassning per informationsmängd

| Informationsmängd | Exempel på innehåll | K | R | T | Lagrum / Anmärkning |
| --- | --- | :-: | :-: | :-: | --- |
| **Fastighets- & verksamhetsregister** | Adresser, objektnummer, yta (m²), verksamhetstyp, KSTL | 1 | 2 | 2 | Mestadels allmän handling, men koppling till boendeform kräver eftertanke. |
| **Ritningar, passage & larm** | Planritningar, placering av larm/centraler, RCO/ARX, medicinskåp, kodlås | **2** | 2 | 1 | **Särskilt skyddsvärt (OSL 18 kap. 8 §)**. Kräver alltid inloggning (`/local-docs/*` autentiserad) och restriktiv behörighet (`passage`-modul avstängd för icke-behöriga roller). |
| **Nyckel- & taggkvittenser** | Innehavarens namn, roll, e-post, taggnummer, digital signatur | 2 | 2 | 1 | Personuppgifter (anställda) + fysisk åtkomst till vårdlokaler. |
| **Ärenden & felanmälan** | Felbeskrivning, rum, foton, anmälarens namn/kontakt, arbetsloggar | 1–2 | 2 | 2 | Risk att anmälare skriver in känsliga fritextuppgifter — mildras av Texttvätt (GDPR), EXIF-rensning och portalvarning. |
| **Projekt, ekonomi & leverantörer** | Budget, beställningar, avtal, kontaktpersoner hos leverantörer/ägare | 1–2 | 2 | 1 | Affärs- och upphandlingssekretess kan förekomma i enskilda avtal (OSL 19 kap. / 31 kap.). |
| **Användarkonton & behörigheter** | Användarnamn, namn, e-post, roll, `scrypt`-lösenordshashar | 2 | **2–3** | 2 | Manipulering av admin-behörighet ger full åtkomst till hela systemet. |
| **Planerad ledighet (driftplanering)** | Pågående/kommande **Semester**, **Tjänstledig** eller **Längre frånvaro** (endast för omfördelning av ärenden) | 1 | 1 | 1 | **Inga sjukdomsorsaker/VAB (Art. 9 förbjudet)**. Ingen historik sparas — raderas automatiskt vid återkomst (`to < idag`) så efterkontroll är tekniskt omöjlig för både chefer och admin. |
| **RCO-, passage- & larmloggar (tillfällig felsökning)** | Tekniska händelser (larm, batterier, felkoder, falsklarm, handhavande vs tekniskt fel) | **0** *(ej lagrat)* | 1 | 1 | **Ingen lagring någonstans (bearbetning i webbläsarens arbetsminne).** Alla personnamn (för- & efternamn), kort-/tagg-ID, personnummer, e-post och telefon anonymiseras före visning. Får aldrig användas för personalspårning/kartläggning; raderas direkt efter analys. |

---

## 3. GDPR-anpassningar (Dataskyddsförordningen)

### 3.1 Behandlade personuppgifter & rättslig grund

| Kategori av registrerade | Typ av personuppgifter | Rättslig grund (GDPR) |
| --- | --- | --- |
| **Kommunanställda & handläggare** | Namn, arbetsmejl, tjänstetelefon, roll, titel, användarnamn, åtgärdsloggar samt pågående/framtida planerad ledighet *(endast semester, tjänstledighet eller längre frånvaro — raderas automatiskt efter återkomst)* | Art. 6.1 e *(Allmänt intresse / myndighetsutövning — arbetsgivarens lokalförsörjning, driftplanering och systematiska brand-/arbetsmiljöarbete)* |
| **Anmälare (vårdpersonal/beställare)** | Namn och tjänstekontakt i felanmälan/ärendelogg | Art. 6.1 e *(Allmänt intresse — felavhjälpning i kommunal verksamhet)* |
| **Nyckel-/tagginnehavare (personal)** | Namn, tjänsteroll, e-post, digital namnteckning på kvittens | Art. 6.1 e & b *(Säkerhetskontroll av tillträde till kommunala lokaler)* |
| **Externa kontaktpersoner** *(leverantörer, fastighetsägare, projektkontakter)* | Företagsnamn, kontaktpersons namn, yrkesroll, jobbmejl, jobbtelefon | Art. 6.1 b & e *(Fullgörande av hyres-/ramavtal samt kommunal förvaltning)* |

> **Inga känsliga personuppgifter (Art. 9)** och **inga personnummer (Art. 87 / 3 kap. 10 § DSL)** ska behandlas i registren.

### 3.2 Inbyggt dataskydd i koden (Privacy by Design & Default)

Systemet har flera konkret implementerade tekniska skydd för GDPR:

1. **Texttvätt (GDPR) — bearbetning i webbläsarens arbetsminne (`src/utils/privacyScrubber.ts`, `PrivacyScrubberView.tsx`)**
   - Körs uteslutande i webbläsarens arbetsminne (RAM) — sparar **aldrig** källtext i IndexedDB, `localStorage`, `sessionStorage` eller över nätverk.
   - Identifierar och maskerar automatiskt:
     - Svenska personnummer och samordningsnummer (med **Luhn-validering**, medan organisationsnummer med månad ≥ 20 bevaras intakta för avtalsanalys).
     - E-postadresser, svenska telefonnummer, bank-/kontonummer (IBAN/BG/PG) samt personnamn (etiketterade fält, `Efternamn, Förnamn` och vanliga svenska förnamn).
   - Gör det säkert att tvätta avtalstexter eller ärendeutdrag före extern delning eller AI-analys.

2. **RCO-, passage- & larmloggar — Strikt förbud mot personalspårning, full anonymisering & noll lagring (`src/utils/rcoLogAnalyzer.ts`, `RcoLogAnalyzerView.tsx`)**
   - **Ändamålsbegränsning (GDPR Art. 5.1 b):** RCO-loggar och övriga passage-/larmloggar får **uteslutande** användas för teknisk felsökning av anläggningen (larm, låg batterinivå, felkoder, falsklarm samt att skilja handhavande från tekniskt systemfel). De får **aldrig** användas för spårning, kartläggning eller kontroll av personal.
   - **Inget utpekande av individer:** Inga personer kan hängas ut eller pekas ut av varken tekniker, chefer eller administratörer. Verktyget maskerar **fullständiga personnamn (både förnamn och efternamn → `[PERSON ANONYMISERAD]`)**, **kort-/tagg-/användar-/AD-ID (`[ID MASKERAT]`)**, **personnummer (`[PERSONNR MASKERAT]`)**, **e-post** och **telefonnummer** i RAM **innan** en enda rad tolkas eller visas.
   - **Avsedd lokal, tillfällig analys:** Analysen sker bearbetning i webbläsarens arbetsminne — ska inte skicka analysunderlaget till servern, databasen, IndexedDB, `localStorage`, `sessionStorage` eller cookies, saknar export-/sparaknapp för loggrader och rensas automatiskt vid byte av vy, omladdning eller stängning av fliken (`useEffect` cleanup + `beforeunload`).

3. **Planerad ledighet — Endast planeringssyfte, förbud mot sjukdomsorsaker & automatisk radering efter återkomst (`src/utils/fastighetDomain.ts`, `server/fastighetStorage.ts`, `memoryDriver.ts`, `server.ts`)**
   - **Endast planerad frånvaro:** Tillåtna typer är tekniskt begränsade i både typer, klient och server-API till enbart **`Semester`**, **`Tjänstledig`** och **`Längre frånvaro`**.
   - **Teknisk spärr mot sjukdom/hälsa (GDPR Art. 9):** Registrering av sjukdom, sjukfrånvaro, VAB, läkarbesök, diagnos eller medicinska orsaker blockeras aktivt med felkod `400` i både typ- och anteckningsfält (`FORBIDDEN_ABSENCE_REASON_RE`, `sanitizePlannedAbsenceType`).
   - **Ingen efterkontroll för chefer eller admin (Lagringsminimering Art. 5.1 e):** Systemet bygger ingen frånvarohistorik (`history: []`), tillåter inte registrering av historiska datum och **raderar automatiskt** alla ledighetsposter så snart slutdatumet passerats (`to < idag` via `pruneReturnedAbsences()` vid varje läsning, skrivning, backup och restore) samt omedelbart när en person markeras åter i tjänst (`backToday: true`). Det är därmed tekniskt omöjligt att använda systemet för efterkontroll av närvaro eller frånvaro.

4. **Automatisk EXIF- & GPS-rensning på bilder (`src/utils/imageCompress.ts`)**
   - Alla foton som laddas upp (t.ex. via felanmälan/mobilkamera) ritas om via HTML5 Canvas till komprimerad JPEG (max 1600 px), vilket **strippar bort all EXIF-metadata inklusive GPS-koordinater, kameramodell och tidsstämplar**.

5. **Dataminimering i publika portaler (`server.ts`, `CustomerTrackPortal.tsx`)**
   - Den oautentiserade QR-felanmälningsportalen (`/api/portal/context`) returnerar enbart ett strikt minimerat urval publika fastighets-/verksamhetsfält (`id`, `name`, `address`, `objectNo`, `municipality`, `facilityType`, `lat`, `lng`, `kstl`) — aldrig kontaktuppgifter, avtalsvillkor, interna anteckningar eller SBA-detaljer.
   - Spårningsportalen visar endast publika kundmeddelanden (`visibility === 'customer'`), aldrig interna handläggarloggar, samt påminner om förbud mot personnummer/boendeuppgifter.

6. **Automatiskt hemlighets- & personuppgiftsfilter vid import/export**
   - `server/fastighetStorage.ts` filtrerar bort nycklar som matchar portkoder, larmkoder, PIN och lösenord (`SECRET_KEY`-regex) vid import.
   - `src/utils/xlsxHelper.ts` flaggar personuppgiftskolumner (`PERSONAL_RE`) vid fältkoll inför import.
   - `src/utils/omniIndexedDb.ts` rensar temporär importdata i `sessionStorage` omedelbart efter import och strippar interna låsfält vid Excel-export.

7. **Rollstyrd åtkomstbegränsning (Behörighet efter behov — Art. 5.1 f & Art. 32)**
   - Servern verkställer roll- och modulbehörighet (RBAC) för 10 roller och 13 moduler på varje skyddat API-anrop.
   - Rollen `care_staff` (Vårdpersonal) är strikt isolerad till att endast kunna läsa/ändra sina egna ärenden och bilagor (`isOwnWorkOrder`).
   - Modulen `passage` (Passage & Larm / Inventarier) är som standard stängd för ej behöriga roller och kan låsas helt till administratör.

8. **Arkivering, spårbarhet & kommunal arkivlag**
   - I kommunal verksamhet ska allmänna handlingar bevaras enligt **Arkivlagen** och förvaltningens dokumenthanteringsplan (DHP), inte raderas av misstag.
   - Systemet använder därför **arkivering** (`archived: true`, `archivedAt`, med tvingande bekräftelse genom att skriva `"Arkivera"`) i stället för destruktiv radering av projekt och ärenden. *(Undantag: planerad ledighet och tillfälliga RCO-loggar är inga allmänna handlingar som ska arkiveras — dessa raderas omedelbart enligt punkterna 2 och 3 ovan.)*
   - För framtida gallring/registerutdrag (GDPR Art. 15–17) finns komplett export per modul samt fullständig normaliserad SQL-/JSON-export så personuppgifter enkelt kan lokaliseras, exporteras eller gallras enligt gällande gallringsbeslut.

9. **Tom start & automatisk rensning av gammal webbläsardata (`src/utils/browserCacheReset.ts`)**
   - Appskalet i Git och det byggda paketet (`dist/`) startar helt utan förladdade fastigheter, verksamheter, ärenden, användarnamn, budgetar, lathundar eller LBP-poster. All verksamhetsdata kommer uteslutande från användarens egen lokala `fastighet-databas.json` som kopplas via File System Access API (`localFileDb.ts`) eller läses in lokalt.
   - Vid första laddning rensar `runOneTimeCleanSlatePurge()` automatiskt eventuell kvardröjande webbläsardata (`localStorage`, `sessionStorage`, alla 7 IndexedDB-databaser och `Cache Storage`) så att inga gamla cache-rester ligger kvar i webbläsaren. Alla `IDBDatabase`-anslutningar stängs direkt efter slutförd transaktion.

10. **Tredjelandsöverföring (Schrems II) & externa anrop**
    - **Kärnsystemet gör 0 externa molnanrop** för verksamhetsdata — all datalagring sker lokalt i din egen `fastighet-databas.json` / egen filserver.
    - **Två frivilliga externa anrop finns i klient/server som säkerhetssamordnaren bör känna till:**
      1. **OpenStreetMap Nominatim (`POST /api/maps/geocode`) + OSM-kartrutor:** Skickar enbart gatuadress (t.ex. *"Exempelväg 1, Exempelkommun"*) — adressen kan vara känslig eller utgöra personuppgift i sitt sammanhang. Kartan stödjer även interna WMS-lager.
      2. **Google Fonts-cache i PWA-konfiguration (`vite.config.ts`):** Runtime-cache-regel för `fonts.googleapis.com` / `fonts.gstatic.com`. Inför strikt kommunal produktionsdrift rekommenderas att ta bort denna regel och använda lokala systemtypsnitt / lokalt hostade `.woff2`-filer för 100 % noll tredjepartsanrop.

---

### JSON-verktygets arbetskopia

En importerad fil redigeras lokalt i webbläsaren och skrivs inte tillbaka till originalet. **Spara som ny JSON** exporterar hela arbetskopian till en ny fil; hantera den enligt samma informationsklass som originalet. Den aktiva databasen är skrivskyddad i JSON-verktyget. Använd syntetiska exempel i förhandsvisning och test. Konfliktvarningen för den kopplade databasen fungerar som tidigare.

## 4. Resultat av teknisk säkerhetsgranskning (v2.9.0)

### 4.1 Styrkor som verifierades i koden
- **Lösenordssäkerhet:** Servern använder `crypto.scryptSync` (unikt 16-bytes salt, 64-bytes hash) och konstant-tidsjämförelse (`crypto.timingSafeEqual`). Lösenordshashar strippas alltid bort av `sanitizeUser()` innan användarobjekt returneras via API.
- **Sessionssäkerhet:** 256-bitars kryptografisk slump-token (`crypto.randomBytes(32)`), `HttpOnly`-cookie (`SameSite=Lax` på HTTP, `Secure; SameSite=None; Partitioned` på HTTPS), 24 h TTL samt inloggnings-rate-limit (max 10 misslyckade försök / 15 min per IP).
- **CSRF-skydd:** Muterande cookie-anrop (`POST`/`PUT`/`PATCH`/`DELETE`) kräver `X-Requested-With`-header eller matchande `Origin`-header (`isValidCookieMutationRequest`).
- **XSS-skydd:** Hela kodbasen (React 19 + server) innehåller **0** förekomster av `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval`, `new Function` eller `child_process`.
- **Separation kod vs. data:** Git-repot (`git/`) innehåller **0** kunddokument, **0** databaser och **0** backuper — skyddat av skärpt `.gitignore`.

### 4.2 Brister som upptäcktes och åtgärdades i v2.9.0

| # | Allvarlighetsgrad | Fynd i kodgranskningen | Åtgärd implementerad i v2.9.0 (`server.ts`) |
| :-: | --- | --- | --- |
| 1 | **Kritisk** | `GET /fastighet-databas.json` i utvecklingsläge saknade inloggningskontroll och exponerade hela databasen på nätverket. | Skyddad med `requireAdmin(req, res)` (401/403 för alla utom inloggad administratör). |
| 2 | **Hög** | `GET /local-docs/*` saknade sessionskontroll, validerade inte symlänkars verkliga mål (`realpathSync`) och saknade script-isolering för HTML/SVG-filer i `Inventering/`. | Kräver nu aktiv inloggning (`resolveRequestUser`), validerar `fs.realpathSync` strikt inom `data/` (blockerar `fastighet-databas.json` & `backups/`), sätter `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` samt `Content-Security-Policy: sandbox` för `.html`/`.htm`/`.svg`/`.xml`/`.js`. |
| 3 | **Hög** | HTTP-säkerhetsheaders saknades och Express annonserade `X-Powered-By: Express`. | `app.disable('x-powered-by')` + global middleware som sätter `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, `Permissions-Policy` samt `Strict-Transport-Security` (vid HTTPS). |
| 4 | **Hög** | Publik QR-endpoint `GET /api/portal/context` returnerade fullständiga fastighets- och verksamhetsobjekt (inkl. interna anteckningar, avtals-/SBA-fält). | Dataminimerad till enbart publika portal-fält (`id`, `name`, `address`, `objectNo`, `municipality`, `facilityType`, `lat`, `lng`, `kstl`, `unit`). |
| 5 | **Medel** | Publika skriv-endpoints (`/api/portal/workorders`, `/append`, `/api/track/:token/reply`, `/api/supplier/:token/report`, `/api/receipt/:token/sign`) saknade rate-limiting (DoS-/spamrisk). | IP-baserad rate-limit tillagd (max 40 anrop / 15 min per bucket) + periodisk rensning av utgångna sessioner och rate-limit-poster i RAM. |
| 6 | **Medel** | Lösenordsbyte eller inaktivering av konto ogiltigförklarade inte befintliga aktiva sessioner. | `revokeUserSessions()` ogiltigförklarar nu alla övriga sessioner vid eget lösenordsbyte och samtliga sessioner vid admin-återställning eller när konto sätts `active: false`. |

---

## 5. Kvarstående risker & krav inför kommunal produktionsdrift

Systemet är i dagsläget utformat för **lokal / pilotdrift** i en skyddad intern mapp. Följande åtgärder är **obligatoriska** innan systemet tas i skarp produktion på kommunal server (KLASSA Nivå 2):

| Prio | Område | Kvarstående risk i lokalt läge | Krav inför produktionssättning |
| :-: | --- | --- | --- |
| **P0** | **Kryptering i vila (Data at Rest)** | `data/fastighet-databas.json` och filer i `data/dokument/` lagras i klartext på filsystemet (endast lösenord är hashade med `scrypt`). | Migrera databasen till central krypterad SQL-server (**PostgreSQL 15+** eller **MS SQL Server** via inbyggd `Migrera DB / SQL`), samt lagra dokument på krypterad servervolym (BitLocker/LUKS/TDE) med strikta NTFS/POSIX-rättigheter. |
| **P0** | **Kryptering i transit (TLS/HTTPS)** | Lokal Node-server kör HTTP (`localhost:3000`). | Publicera alltid bakom kommunal reverse proxy (nginx/IIS/Azure App Gateway) med **TLS 1.2/1.3 (HTTPS)** och sätt `HOST=127.0.0.1` + `NODE_ENV=production`. |
| **P0** | **Identitet & SSO (MFA)** | Lokala konton med användarnamn/lösenord (ingen central livscykelhantering vid avslutad anställning). | Integrera **Microsoft Entra ID (OIDC/SAML2)** med **MFA** och automatisk avaktivering när anställd slutar i AD. |
| **P1** | **Tredjepartsberoende (`xlsx`)** | `xlsx@0.18.5` (SheetJS community) har kända äldre CVE:er för opålitliga Excel-filer (idag begränsat till Admin-import av interna filer). | Ersätt `xlsx` med `exceljs` eller uppdaterad kommersiell/CVE-fri parser före bred produktionsdrift. |
| **P1** | **Central revisionslogg (SIEM)** | Ändringsloggar ligger i databasen (per objekt), men ingen extern skrivskyddad säkerhetslogg finns för inloggningar/nekat tillträde/export. | Skicka strukturerade säkerhetshändelser (login, misslyckad login, rolländring, backup/export, läsning av skyddade ritningar) till kommunens centrala loggserver/SIEM. |
| **P1** | **Fristående HTML-läge (`standalone`)** | `build:standalone` lagrar session i `localStorage` och har JS-fallback-hash (`fb2:`) om WebCrypto saknas. | Använd **aldrig** fristående HTML-fil för data i KLASSA Nivå 2 — enbart serverdrift bakom HTTPS + SSO. |
| **P2** | **Publik QR-portal på internet** | Om QR-portalen nås från mobilnät utanför kommunens intranät ökar exponeringsytan. | Begränsa QR-portalen till kommunens nätverk/VPN eller placera den bakom WAF + striktare rate-limiting/CSRF och separerad DMZ-kö. |
| **P2** | **Noll externa anrop (Schrems II)** | PWA-konfigurationen har en cache-regel för Google Fonts och kartan använder OSM/Nominatim vid manuell geokodning. | Ta bort Google Fonts-regeln i `vite.config.ts` och peka geokodning/kartor mot Exempelkommunens interna **Stadsatlas / WMS** vid behov av 100 % isolerad drift. |

---

## 6. Kontakt & förvaltningsansvar

Vid klassificeringsmöte (KLASSA) eller konsekvensbedömning (DPIA) hänvisas även till den tekniska arkitekturdokumentationen i [ARKITEKTUR_OCH_UTVECKLARGUIDE.md](./ARKITEKTUR_OCH_UTVECKLARGUIDE.md).

## Demo, dokumentationsbilder och release

Använd syntetiska exempel i **Presentation → Starta presentation**, chefspresentation och bilder till GitHub. Visa inte verkliga fastigheter, personer, ritningar, loggar, säkerhetsuppgifter, filvägar eller autentiseringsuppgifter i material som ska delas. Vid ändrade behörigheter eller arbetsflöden ska berörd lathund, demo och presentation ändras samtidigt.

Skarp drift kräver en godkänd miljö samt verifiering med en icke-administratör. Testa att rätt användare kan läsa och skriva exakt avsedda uppgifter, och att backup/återställning kan genomföras utan att skarp information sprids.

## Kontroll av roller inför drift

Adminvyn för konton och moduler visas för den faktiska administratörsrollen. Profilen ändrar egna profiluppgifter, inte rollen. Servern spärrar skyddade anrop tills ett påtvingat lösenordsbyte är gjort. Bilagelistan filtrerar varje posts modulbehörighet. Lokala dokument kontrolleras mot målmappens behörighet; okända mappar är endast för admin. Skrivning av passageinventering kräver passagebehörighet.

Före drift: verifiera godkända arbetsroller mot verksamhetens behov, inte bara menyer. Prova fristående med separata konton för admin, skrivroll och läsroll, inklusive att en läsroll nekas skrivning, en roll utan modul inte får dokument och att en helt ny installation kan få sin första admin utan öppen självregistrering.

### Gräns för denna överlämning
Förhandsvisning och loopback-test med fiktiva uppgifter är inte produktions- eller GDPR-godkännande. Håll riktiga data, bilagor, bilder och autentiseringsuppgifter utanför Git och demomaterial. OneDrive innebär molnsynk och måste bedömas separat. Se [överlämningen](OVERLAMNING.md) för verifiering av roller, återställning och drift.


## Pilotgräns för filer och konton

> **Pilotstatus:** Källkoden och de färdiga paketen är byggda från en rensad kopia. 130 tester passerade. Linux-paketet är provkört med fiktiv JSON, inklusive startbackup, omläsning och rollkontroll. Windows-paketet behöver fortfarande provköras på Windows utan adminrättigheter. OneDrive-synk, informationsklassning och användning med verkliga uppgifter är inte godkända genom dessa tester. Typkontrollen har sedan tidigare fel, och `xlsx` har en känd advisory; använd endast betrodda filer i piloten.

Den rensade releasen innehåller inga riktiga användarhemligheter och startaren får inte återinföra automatiska datarensningar. Vanliga användare arkiverar; permanent radering är för aktiv administratör. En person med direkt skrivåtkomst till en OneDrive-fil kan fortfarande skriva till filen utanför appen. Granska aktuella val för kartor, direkta länkar, lokal lagring och molnsynk innan verkliga uppgifter används.

## Mötesinspelning och transkribering

Använd endast funktionen om verksamheten godkänt ändamål, hantering och information till deltagare. En kryssruta i appen ersätter inte bedömningen. Prova alltid med fiktivt ljud; dokumentet är inte ett godkännande att spela in ett skarpt möte.

Mikrofonen startas av användaren. Inspelning och transkript hanteras lokalt i webbläsaren, sparas inte automatiskt i Fastighetssystem och skickas inte från den här funktionen till någon transkriberingstjänst. Vid första transkriberingen hämtar webbläsaren en talmodell från Hugging Face (cirka 185 MB) till lokal modellcache. Det är ett externt nätanrop även om ljudet inte laddas upp. Bedöm modellvärden och den lokala miljön före skarp användning; kontrollera nätverkstrafik i [TODO: testa mötestranskribering](KVALITETSKONTROLL.md#todo-testa-motestranskribering).

Export av ljud/text och kopiering till urklipp är separata användarval. Godkänd lagringsplats, mottagare, gallring och eventuell vidarebehandling måste bedömas separat. Inget överförs automatiskt till Teams eller Copilot.
