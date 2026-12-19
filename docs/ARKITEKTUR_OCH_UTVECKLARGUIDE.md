# Arkitektur- & Utvecklarguide — Fastighetssystem

> **Pilotstatus:** Källkoden och de färdiga paketen är byggda från en rensad kopia. 130 tester passerade. Linux-paketet är provkört med fiktiv JSON, inklusive startbackup, omläsning och rollkontroll. Windows-paketet behöver fortfarande provköras på Windows utan adminrättigheter. OneDrive-synk, informationsklassning och användning med verkliga uppgifter är inte godkända genom dessa tester. Typkontrollen har sedan tidigare fel, och `xlsx` har en känd advisory; använd endast betrodda filer i piloten.

Piloten startar normalt på **127.0.0.1:3086** via [distribution](../distribution/README.md). Port 3000 i utvecklarexemplen avser direktstart från källkod. En statisk dist ersätter inte Express-servern. Lösenord för riktiga driftkonton följer inte med denna kod.

> **Målgrupp:** Utvecklare, kodgranskare (Code Reviewers), AI-agenter, systemförvaltare och driftsansvariga.  
> **Version:** `se package.json (YYYY.MM.DD-HHMM)`  
> **Syfte:** Ge en komplett bild av hur systemet är uppbyggt, exakt vad som finns i Git respektive `fastighet-databas.json`, hur lokal filkoppling/offline/3-vägs merge fungerar och hur man säkert vidareutvecklar eller migrerar till SQL-server.

---

## 1. Vad gör systemet? (Översikt)

**Fastighetssystem** är ett **local-first** verksamhetsstöd för fastighets- och lokalsamordning. Systemet levereras som ett **helt tomt appskal** (noll förladdad data) och laddar all verksamhetsdata från användarens lokala `fastighet-databas.json`:

- **Fastigheter & Lokaler (kärnan):** Objektnummer, adress, yta (m²), fastighetsägare, förvaltare, gränsdragning (DoU/SEF), ritningar, avtal, nycklar, OpenLayers-karta och dokument.
- **Verksamheter:** Kopplade till lokaler (`propertyId`) med ett eller flera kostnadsställen (KSTL) och hemsidelänk.
- **Ärenden / Felanmälan:** Fullbredds tabell (100-raders laddning, alltid-synliga massåtgärder inkl. dubblettsammanslagning och arkivering), 2-kolumns ärendemodal med inline-redigering av rubrik & kategori (penn-knapp), renodlad toppknapprad, auto-växande felbeskrivning, checklista, meddelandelogg (`Detaljer`-växling), kompakt bilduppladdning, leverantörsbeställning (`.ds-modal-*`), analysvy, guidad felanmälan (utan statisk adresslista) samt publika QR-portaler.
- **Projekt, Kalender & Årshjul:** Lokalanpassningar, flyttkedjor, kontaktpersoner, budget/utfall, milstolpar, uppgifter, mötesprotokoll, ritningar, Gantt-/månadskalender samt Polar-SVG-årshjul.
- **Passage, Larm & Inventarier:** Inventering av passersystem (RCO, ARX, Aptus, kodlås m.m.), dörrar, medicinskåp och teknisk utrustning.
- **Lokalbehovsplan (LBP) & Återbruk (Malvin):** 100 % dynamiskt beräknade nyckeltal, avdelningsfördelning, simulatorer och hyresprognos från inlästa poster (`0` när tomt) samt internt återbruk i lokal IndexedDB.
- **Ekonomi & Leverantörer:** Årsbudget (drift/investering), beställningslista (25 000 kr-regel), Excel-utfall, investeringsunderlag och ramavtalsleverantörer.
- **Lathundar, Verktyg & Dataskydd:** Kunskapsbank (`GuidesView`) med bildkarusell, kraschfri relativ bilagahantering och delning, Texttvätt (GDPR) och RCO-logganalys (bearbetning i webbläsarens arbetsminne), ritningsvisare (`LayerEngine`) samt Import/Export/SQL-migrering.

---

## 2. Övergripande arkitektur & lagringsgränser

```mermaid
flowchart TB
  subgraph Client["Webbläsare (React 19 + TypeScript + Tailwind v4)"]
    BOOT["main.tsx -> browserCacheReset.ts\n(engångsrensning av gammal cache)"]
    UI["Komponenter & Modaler\n(67 filer + views/LbpView.tsx)"]
    API["API-klient (api.ts)\n+ memoryDriver.ts (tom start)"]
    LFILE["Lokal filkoppling (localFileDb.ts)\nshowOpenFilePicker + tyst 3-vägs merge"]
    IDB["Webbläsarcache & tidigare utkast\n(fastighet-local-file-sync, fastighet-offline-db, omni-fastighet-local-db)"]
    RAM["RAM-verktyg (bearbetning i webbläsarens arbetsminne)\nprivacyScrubber.ts & rcoLogAnalyzer.ts"]
    BOOT --> UI
    UI --> API
    UI --> RAM
    API <--> LFILE
    API <--> IDB
    LFILE <--> IDB
  end

  subgraph OneDrive["Användarens mapp / OneDrive (UTANFÖR git!)"]
    JSON["data/fastighet-databas.json\n(Masterdatabas — BackupBundle)"]
    DOCS["bilagor/ & lathundar/\n(Original-PDF, ritningar, bilder)"]
  end

  subgraph Server["Valfri lokal Node.js + Express-server (server.ts)"]
    MW["Säkerhetsheaders + Auth/RBAC + CSRF + Rate Limit"]
    ROUTES["REST-API (/api/*) & Filserver (/local-docs/*)"]
    STORE["Domänlager (fastighetStorage.ts + storage.ts, tom start)"]
    LDB["server/localDb.ts (atomisk skrivning + 3-vägs merge)"]
    MW --> ROUTES --> STORE --> LDB
  end

  subgraph Prod["Framtida central databas (valfri)"]
    SQL["PostgreSQL / MySQL / MS SQL / SQLite\n(src/utils/sqlMigration.ts)"]
  end

  LFILE -- "File System Access API (Delad fil)" --> JSON
  UI -- "Relativ sökväg först (attachmentUtils.ts)" --> DOCS
  API -. "HTTP JSON + HttpOnly-cookie (express-läge)" .-> MW
  LDB <--> JSON
  JSON -. "SQL-migrering (DDL + INSERT)" .-> SQL
```

### Exakt gräns: Git vs. JSON-filen vs. Webbläsaren

| Lager | Exakt innehåll |
| --- | --- |
| **`fastighet-databas.json`** (`BackupBundle`) | Toppnivå: `version`, `exportedAt`, `app`, `counts`, `data`. Under `data`: `properties`, `occupancies`, `propertyOwners`, `propertyManagers`, `workorders`, `projects`, `tasks`, `documents`, `meetings`, `templates`, `checklistTemplates`, `installations`, `passageInventory`, `equipment`, `boundaries`, `keys`, `suppliers`, `purchases`, `budgets`, `outcome`, `plannedActions`, `propDocs`, `attachments`, `users`, `todos`, `news`, `absences`, `notifications`, `propertyLogs`, `moduleConfig` (inkl. `guides`), `registers`, `depreciationMethod`, `importFiles`. |
| **OneDrive (`bilagor/`, `lathundar/`)** | Tunga originalfiler (PDF, ritningar, avtal, serviceavtal, bilder) kopplade via relativa sökvägar. |
| **IndexedDB / `localStorage`** | Filhandtag + synkcache (`fastighet-local-file-sync`), tidigare osparade utkast (`fastighet-offline-db`, endast återställning), tabell-/100-dagars backupcache (`omni-fastighet-local-db`), bilagepekare (`lokalsamordning-files`, `omni-pekare`), LBP-poster (`omni-lbp-local-db`), återbruk (`omni-fastighet-reuse-db`) samt lätta UI-inställningar i `localStorage` (`fastighet_clean_slate_2026_v1`, tema, sökvägsanteckning). |
| **Endast RAM** | Texttvätt (GDPR) och RCO-logganalys. Raderas omedelbart vid vybyte/stängning. |

---

## 3. Hur JSON-inläsning, filkoppling och offline fungerar i detalj

1. **Uppgradering från äldre FASTIGHETSSYSTEM-PWA:** Den gamla serviceworkern avregistreras på samma loopback-adress. Bara den identifierade FASTIGHETSSYSTEM-appcachen tas bort. Utkast, filkopplingar och inställningar bevaras.
2. **Koppling via `Läs in ny DB` (`Navbar.tsx` → `localFileDb.ts`):**
   - Försöker öppna skrivbart filhandtag via `window.showOpenFilePicker` (`localFileDb.linkExistingFile()`).
   - Handtaget sparas i IndexedDB (`fastighet-local-file-sync`), datan laddas in via `memoryDriver.loadBundle()` (eller `api.restoreBackup()` i serverläge), och `IDBDatabase.close()` körs efter varje avslutad transaktion.
   - Saknar webbläsaren File System Access API (Firefox/Safari) används `<input type="file">` som fallback (inläsning till lokal cache + manuell export).
3. **Prioritet för statusknappen i `Navbar.tsx`:**
   - `checkDbConnection()` hanterar `authMode === 'standalone'` och läser `localFileDb.getSnapshot().status`.
   - Vid rendering kontrolleras `fileState.status === 'connected' || fileState.status === 'syncing'` **före** `dbStatus === 'offline'`. Resultatet blir en **grön ikon + texten `Delad fil`** så fort en lokal JSON-fil är kopplad.
   - Databaspanelen visar filnamn, manuell sökvägsnotering, senast sparad tidpunkt till fil och tydlig lista på vad som enbart finns i webbläsarens cache/IndexedDB.
4. **Tyst 3-vägs konfliktsammanslagning (`localFileDb.syncNow()` + `vaultMerge.ts`):**
   - Före skrivning jämförs `file.lastModified` på disk mot `lastKnownModified`.
   - Har filen ändrats av en annan användare i OneDrive körs `mergeBundles(base, local, disk)` från `src/utils/vaultMerge.ts` **tyst i bakgrunden**, den sammanslagna JSON:en skrivs till filen och `lastKnownModified` uppdateras. Konfliktruta visas enbart vid fel.
5. **Sparning i serverläge:** Ändringar kräver svar från servern; ingen lokal kö skapas. Tidigare kontobundna utkast går att kopiera från databaspanelen och skickas aldrig automatiskt.
6. **Bilagor & lathundar i fristående läge (`attachmentUtils.ts`):**
   - Provar relativ sökväg först (undviker hårdkodade rot-URL:er `/assets/...` som enda väg) och visar tydligt felmeddelande utan krasch om en extern fil saknas.

---

### JSON-verktyg och visuell anpassning

`JsonGraphView.tsx` samordnar datakällor, graf och träd. `JsonTableWorkspace.tsx` visar nästlade objekt/listor, söker och sorterar utan att ändra ursprungsordningen, och exporterar hela JSON-arbetskopian. Importen är skild från `localFileDb` och skriver inte till den aktiva databasen. Aktiv DB är skrivskyddad i verktyget.

Offline-status visas utan automatisk dialog; användaren öppnar anslutningsalternativen själv. Konfliktdialogen förblir separat. Tema & CSS har tre frivilliga stilprover som använder den befintliga anpassningsmodellen.

## 4. Teknikstack

| Lager | Teknik | Roll |
| --- | --- | --- |
| **Frontend** | React 19, TypeScript 7, Vite 8 | SPA-klient med strikt typning |
| **Styling** | Tailwind CSS v4 + enhetliga design-tokens (`src/index.css`) | 8 enhetliga teman (Fastighetssystem/Exempelstaden-schema, Excel Rutnät, macOS Glas), valfri `data-glass="1"`, 4 färglägen, 2 knapptätheter |
| **Backend** | Node.js 20+, Express 4, `tsx` | Valfri lokal REST- & dokumentserver |
| **Kartor** | OpenLayers (`ol`) | OSM, ortofoto och WMS-lager |
| **Dokument/Export** | `pdfjs-dist`, `jspdf`, `mammoth`, `xlsx`, `qrcode` | Lokal PDF/DOCX/bild-visning och Excel/PDF-export |
| **Testning** | Vitest 5 (`npm test`) | 21 automatiska testsviter, 157 tester |
| **Webbläsare** | Ingen installerbar PWA | Färskt appskal laddas från FASTIGHETSSYSTEM-servern. Gamla FASTIGHETSSYSTEM-serviceworkers avregistreras vid uppdatering på loopback. |

---

## 5. Komplett filkarta

```text
├── README.md                              # Översikt för användare, utvecklare & AI
├── package.json                           # Skript, beroenden & ensam versionskälla (YYYY.MM.DD-HHMM)
├── vite.config.ts                         # Vite + Tailwind v4
├── vite.standalone.config.ts              # Fristående single-HTML-bygge
├── server.ts                              # Express-server: headers, sessioner, RBAC, REST-API, /local-docs/*
├── server/
│   ├── fastighetStorage.ts                     # Domänlager i minnet (tom start, scrypt-auth)
│   ├── storage.ts                         # Fastigheter, projekt, uppgifter, möten, ritningar (tom start)
│   ├── localDb.ts                         # Atomisk skrivning av fastighet-databas.json, daglig backup & 3-vägs merge
│   └── graphService.ts                    # Microsoft 365-integration (Teams/Outlook/SharePoint)
├── src/
│   ├── main.tsx                           # Startpunkt (await runOneTimeCleanSlatePurge() före mount)
│   ├── App.tsx                            # Routing, globalt state, bakgrundssynk, offline-hantering
│   ├── index.css                          # LÅST enhetligt designsystem (8 teman, Excel 1px rutnät, macOS Glas, .ds-*)
│   ├── types/index.ts                     # Centrala TypeScript-typer (inkl. BackupBundle)
│   ├── config/systemModules.ts            # Central moduldefinition för Import/Export
│   ├── hooks/useAutoReconnect.ts          # Online/offline-detektion & automatisk synk
│   ├── services/
│   │   ├── api.ts                         # API-klient (Express REST / memoryDriver)
│   │   └── memoryDriver.ts                # Klientens lokala spegel av server-API:t (tom start)
│   ├── components/                        # 68 UI-komponenter + views/LbpView.tsx
│   │   ├── Navbar.tsx                     # Navigering, global sök, Delad fil/Offline-panel, APP_VERSION
│   │   ├── LoginGate.tsx                  # Inloggning & fristående sessionsstart (includeBaseData: false)
│   │   ├── DashboardOverview.tsx          # Rollstyrd översikt (Nyheter, Att göra, Ärenden, Projekt)
│   │   ├── PropertyRegister.tsx           # Fastigheter, verksamheter, ägare & lokaldokument
│   │   ├── WorkorderManager.tsx           # Ärendelista, 2-kolumns ärendemodal, inline titel/kategori-penna
│   │   ├── WorkorderAnalyticsView.tsx     # Ärendeanalys, SLA & statistik
│   │   ├── FaultReportForm.tsx       # Felanmälningsformulär (endast inlästa lokaler & KSTL)
│   │   ├── ProjectList.tsx / ProjectDetail.tsx # Projektportfölj, mallar, checklistor, uppgifter, möten
│   │   ├── AnnualWheel.tsx                # Interaktivt Polar-SVG-årshjul
│   │   ├── GuidesView.tsx                 # Lathundar med bildkarusell & relativ bilagahantering
│   │   ├── ImportExportHub.tsx            # 3-stegs import (utan seed), export, 100-dagars backup, SQL
│   │   ├── PrivacyScrubberView.tsx        # Texttvätt (GDPR) & RCO-logganalys (bearbetning i webbläsarens arbetsminne)
│   │   ├── JsonGraphView.tsx              # JSON-verktyg: tabell, graf/träd och skrivskyddad DB-visning
│   │   ├── UniversalDocumentPreviewModal.tsx # Förhandsgranskning PDF, bild, DOCX, Excel m.m.
│   │   └── views/LbpView.tsx              # Lokalbehovsplan (100 % dynamisk från inlästa poster)
│   └── utils/                             # 51 hjälpmoduler
│       ├── browserCacheReset.ts           # Engångsrensning av localStorage/IndexedDB/Cache Storage
│       ├── localFileDb.ts                 # File System Access API, IDB-stängning & tyst 3-vägs merge
│       ├── vaultMerge.ts                  # Deterministisk 3-vägs merge på ID- och fältnivå
│       ├── vault.ts                       # Krypterat filvalv (PBKDF2 310k + AES-256-GCM)
│       ├── legacyOfflineDrafts.ts         # Återställ tidigare osparade utkast
│       ├── attachmentUtils.ts             # Relativ sökvägsupplösning & kraschfri bilagehantering
│       ├── omniIndexedDb.ts               # IndexedDB-motor, icke-destruktiv merge & 100-dagars backup
│       ├── sqlMigration.ts                # SQL-migrering (PostgreSQL, MySQL, MS SQL, SQLite)
│       ├── permissions.ts                 # 10 roller, 13 moduler, attestgränser, care_staff-isolering
│       ├── privacyScrubber.ts             # RAM-baserad GDPR-anonymisering (Luhn m.m.)
│       ├── rcoLogAnalyzer.ts              # RAM-baserad RCO-logganalys med PII-maskering
│       ├── jsonGraphEngine.ts             # JSON-graf layout-, sök-, hopfällnings- & SVG-exportmotor
│       ├── lbpStore.ts / reuseDb.ts       # Lokala IndexedDB-lager för LBP och Återbruk
│       ├── imageCompress.ts               # Bildkomprimering som strippar EXIF/GPS-metadata
│       └── themeTokens.ts                 # LÅST temamotor (8 enhetliga teman, glassEffect & legacy-migrering)
├── tests/                                 # 21 Vitest-sviter (157 tester)
├── docs/                                  # Arkitekturguide + Säkerhet/KLASSA/GDPR
└── .agents/skills/                        # AI-skills (UI-design, PDF/OCR-import, release/commit)
```

---

## 6. Datamodell & centrala relationer

```mermaid
erDiagram
  PROPERTY_OWNERS ||--o{ PROPERTIES : "äger (ownerId)"
  PROPERTIES ||--o{ OCCUPANCIES : "inhyser verksamhet"
  PROPERTIES ||--o{ PROJECTS : "har projekt"
  PROPERTIES ||--o{ WORKORDERS : "har ärenden"
  PROPERTIES ||--o{ BOUNDARIES : "gränsdragning"
  PROPERTIES ||--o{ PROPERTY_DOCS : "lokaldokument"
  PROPERTIES ||--o{ PURCHASES : "beställningar"
  PROPERTIES ||--o{ PLANNED_ACTIONS : "årshjul"
  PROJECTS ||--o{ PROJECT_CONTACTS : "kontaktpersoner"
  PROJECTS ||--o{ PROJECT_RELOCATIONS : "flyttkedjor"
  PROJECTS ||--o{ PROJECT_DOCUMENTS : "ritningar/dokument"
```

1. **Fastighet vs. Verksamhet:** `Property` är byggnaden; `Occupancy` är verksamheten som äger KSTL och eventuell hemsida.
2. **Arkivering före radering:** Projekt, ärenden och dokument arkiveras (`archived: true`, `archivedAt`) i stället för att raderas av misstag.
3. **3-vägs merge:** `mergeBundles(base, local, disk)` skyddar mot överskrivning vid delad fil i OneDrive.
4. **Arbetslås:** `lockedBy` / `lockedAt` (30 min TTL) visar vem som redigerar och strippas vid Excel-export.

---

## 7. Autentisering, roller & behörigheter

Delas mellan frontend och backend via `src/utils/permissions.ts`:
- **Server-auth (`server/fastighetStorage.ts`):** `crypto.scryptSync` (16 byte salt, 64 byte nyckel) + `crypto.timingSafeEqual`, 32-byte sessionstoken i `HttpOnly`-cookie (`omni_session`) + Bearer-token.
- **10 roller:** `admin`, `coordinator`, `pm`, `finance`, `field`, `janitor`, `care_staff`, `manager`, `dispatcher`, `viewer`.
- **13 behörighetsmoduler:** `none` | `read` | `edit`, per-användaröverskrivning via `user.perms`.
- **Attestgränser & isolering:** `janitor` (5 000 kr), `care_staff` (10 000 kr, strikt isolerad till egna ärenden via `isOwnWorkOrder`), `coordinator` (25 000 kr).

---

## 8. Utvecklarkommandon & miljövariabler

```bash
npm install           # Installera beroenden
npm run dev           # Vite dev-server (för test mot lokal/OneDrive JSON)
npm start             # Fullstack Express + Vite på http://localhost:3000
npm run lint          # TypeScript-kontroll (tsc --noEmit, måste ge 0 fel)
npm test              # Vitest (19 sviter, 130 tester i den första pilotgranskningen)
npm run build         # Produktionsbygge till dist/
npm run build:standalone # Valfri enfils-HTML
```

| Miljövariabel | Standardvärde | Beskrivning |
| --- | --- | --- |
| `NODE_ENV` | `development` | `production` serverar byggd `dist/` |
| `PORT` | `3000` | HTTP-port |
| `HOST` | `127.0.0.1` | Bara den egna datorn som standard. `0.0.0.0` exponerar på LAN och ska bara användas medvetet, bakom betrodd reverse proxy med TLS. Sätt då även `TRUST_PROXY=true` så att forwarded-headers litas på. |
| `FASTIGHET_DATA_DIR` | `../data` (fallback `./shared-data`) | Mapp för `fastighet-databas.json`, `backups/` och `dokument/` |
| `FASTIGHET_DB_FILE` | `fastighet-databas.json` | Databasfilens namn |

---

## 9. SQL-migrering (framtida produktionsdatabas)

`src/utils/sqlMigration.ts` (och knappen **Migrera DB / SQL** i **Import & Export**) genererar komplett DDL + `INSERT` i FK-ordning för **PostgreSQL 15+**, **MySQL 8+ / MariaDB**, **MS SQL Server** och **SQLite 3** över 17 normaliserade tabeller med `raw_json`-kolumn för 100 % fältbevarande.

---

## 10. Checklista för utvecklare, kodgranskare & AI-agenter

- [ ] **Tom start bevarad:** Inga nya hårdkodade exempelposter, seed-fastigheter eller statiska KPI-siffror i varken server eller klient.
- [ ] **Designkvalitet:** ändringar i gemensamma stilar och tokens är kontrollerade i berörda vyer och teman.
- [ ] **Modaler portaliserade:** Nya modaler använder `createPortal(..., window.document.body)` + `.ds-modal-backdrop` + `.ds-modal-panel`.
- [ ] **Paritet mellan Express & `memoryDriver`:** Nya operationer fungerar i både serverläge och fristående lokal JSON-drift.
- [ ] **Behörighet på serversidan:** Varje ny endpoint i `server.ts` kontrollerar `requireAdmin`, `requirePerm` eller `resolveRequestUser`.
- [ ] **IndexedDB-resurser:** Öppnade `IDBDatabase`-anslutningar stängs alltid efter slutförd transaktion.
- [ ] **Ingen kunddata i git:** `git status` innehåller 0 `.json`-databaser, PDF:er, ritningar eller Excel-filer.
- [ ] **Inga farliga sinks:** 0 `dangerouslySetInnerHTML`, `innerHTML`, `eval` eller okontrollerade filvägar.
- [ ] **Grön verifiering:** `npm run lint`, `npm test` (20 sviter / 130 tester i pilotgranskningen) och `npm run build` passerar med 0 fel.
- [ ] **Release-rutin:** Uppdatera `"version"` i `package.json` och `APP_VERSION` i `src/components/Navbar.tsx` tillsammans.

## Releasefrys, demo och tester

**Presentation → Starta presentation** är en skrivskyddad lokal vy med fiktiva exempel och generiska illustrationer. Ingen domändata läses eller sparas. Ändringar i arbetsflöden ska verifieras mot demo, lathundar och chefspresentation i samma leverans. Global sökning gör inget matchningsarbete medan dialogen är stängd.

Kör typkontroll, bygge och testsvit på den revision som ska tas i drift. Särskilda regressionsfall: avvisad helsystemsimport ska inte uppdatera den lokala importvyn; ärenden utan textformat på ärendenummer ska inte krascha sammanslagning; ärenden med samma nummer men olika ID måste kontrolleras för kvarvarande referenser.

### Slutversion och lokal start
Vid lokalt pilotbruk byggs webbgränssnittet och den ordinarie Express-servern binds till 127.0.0.1. Databas och konfiguration med lokala filvägar hålls utanför Git. Startpaketet ändrar inte åtkomst eller första admin. Följ [överlämningen](OVERLAMNING.md) innan ren byggning eller nytt repo.

## Lokal mötesinspelning och svensk transkribering

- **Ingång:** `ProjectDetail` → `MeetingProtocolManager` → `MeetingRecorder` med projektets redigeringsbehörighet. Inspelning är en aktiv mikrofonhandling via MediaRecorder på localhost/HTTPS, inte Teams- eller kalenderinspelning.
- **Ljud:** webbläsarens arbetsminne, lokal uppspelning och explicita nedladdningar. `meetingMp3.worker.ts` kodar MP3 i mono; originalformatet behålls om kodningen misslyckas.
- **Tal:** `meetingSpeech.worker.ts` tar emot PCM vid 16 kHz, kör en revisionslåst svensk KB-Whisper-modell med Transformers.js/ONNX WASM och lämnar text i dialogen. Modellen hämtas från Hugging Face vid första användning (cirka 185 MB); webbläsarcache är konfigurerad men offlineutfallet måste testas. ONNX-WASM och worker byggs med appen.
- **Inga automatiska skrivningar eller sändningar:** ingen inspelning, ljudfil eller transkriberad text läggs automatiskt i Fastighetssystem/OneDrive/Copilot. Den lokala användaren väljer export eller urklipp och vad som sedan används i protokollet.
- **Release:** Mötestranskriberingen ingår i testbygget `v0.1.3-rc`, inte i den publicerade `v0.1.2`. Det är en testkandidat, inte en publicerad stabil uppdatering. Se [TODO: testa mötestranskribering](KVALITETSKONTROLL.md#todo-testa-motestranskribering); verifiera även att MP3- och WASM-filer och respektive licensnotiser finns i det faktiska paketet.
