# Fastighetssystem

[English](README.en.md) · **[Presentation](https://omidos.github.io/Fastighetssystem-2.0/presentation/)** · **[Testa live-demon](https://omidos.github.io/Fastighetssystem-2.0/)** · [Releaser](https://github.com/Omidos/Fastighetssystem-2.0/releases) · Svenska är standardspråk — systemet känner av språket automatiskt (Sverige → svenska, alla andra → engelska tillsvidare) och varje användare kan byta själv.

![Fastighetssystem – faktisk översikt i publik demo](docs/presentation/assets/overview.webp)

Ett local-first verksamhetsstöd för fastighets- och lokalsamordning: fastigheter
och lokaler, verksamheter, ärenden, projekt, avtal, nycklar, installationer,
dokument, ekonomi och uppföljning — i en och samma webbapp.

Systemet levereras som ett tomt appskal utan verksamhetsdata. All data lagras
lokalt (JSON eller SQLite) hos den som kör systemet, med valbar synk via en
delad mapp, till exempel OneDrive. Repot innehåller endast generisk kod och
påhittade exempeldata.

## Presentation

[Utforska den nya presentationssidan](https://omidos.github.io/Fastighetssystem-2.0/presentation/) på dator, surfplatta eller mobil. [Öppna live-demon direkt](https://omidos.github.io/Fastighetssystem-2.0/) utan inloggning. Tryck **?** och välj **Genomgång av systemet** för en valfri steg-för-steg-genomgång.

Faktiska skärmbilder från den publika demon v2026.12.27-2105 med enbart fiktiva exempeldata.

| Lokaler | Ärenden |
|---|---|
| ![Lokalregister i den publika demon](docs/presentation/assets/properties.webp) | ![Ärendelista i den publika demon](docs/presentation/assets/cases.webp) |
| **Projekt** | **Ekonomi och årshjul** |
| ![Projektlista i den publika demon](docs/presentation/assets/projects.webp) | ![Ekonomi i den publika demon](docs/presentation/assets/finance.webp) |
| **Lokalbehovsplan** | **Komponentregister och underhållsplan** |
| ![Lokalbehovsplan i den publika demon](docs/presentation/assets/planning.webp) | ![Komponentregister i den publika demon](docs/presentation/assets/maintenance.webp) |
| **Återbruk** | **Översikt på mobil** |
| ![Återbruk i den publika demon](docs/presentation/assets/reuse.webp) | <img src="docs/presentation/assets/overview-mobile.webp" alt="Översikt på mobil i den publika demon" width="180"> |

Systemet sköter sig självt: watchdog-start (`--watch`) startar om vid
krasch/hängning, autostart vid inloggning, underhållsläge med notis i
förväg och automatisk återställning om en uppdatering inte startar.
Se [docs/DRIFT_OCH_UNDERHALL.md](docs/DRIFT_OCH_UNDERHALL.md).
Designprincip: [visuellt först, text i andra hand](docs/DESIGN.md).


## Funktioner i korthet

- Fastighets- och lokalregister med karta, ritningar och dokument
- Komponentregister och underhållsplan: byggdelar (tak, fasad, fönster, hiss,
  ventilation med mera) med installationsår, förväntad livslängd, skick 1–5
  och schablonkostnad genererar en automatisk 10-årsprognos per fastighet
  eller för hela beståndet, med förfallna åtgärder först; utbyte/renovering
  uppdaterar planen och kan bli ett ärende för planerat underhåll
- Ärendehantering med felanmälan, uppföljning och leverantörsportal.
  Kunden väljer aldrig prioritet — den sätts internt av personal, och nya
  kundärenden hamnar i en triage-kö tills de prioriterats. Statusflödet är
  enkelt (Mottagen → Tilldelad → Pågår → Klart) med mjuka riktvärden för
  handläggningstid, inte strikt SLA
- **Första-linjen-checklistor** i felanmälan: guidade grundkontroller per
  kategori (dörr/passage, larm, hiss, ventilation/värme, vatten/läckage,
  el) med ja/nej/ej-aktuellt, tydlig säkerhetsgräns och ”akut fara —
  skicka direkt”. Svaren följer ärendet till triage (badge för genomförd/
  ej genomförd), matar Fastighetshjälpens interna prioriteringsförslag och ger
  bundlingstips för samma fastighet och kategori — så onödiga
  leverantörsbesök undviks
- Projekt, checklistor, möten och protokoll
- Avtal, nycklar, passage- och larminventering
- Ekonomi: budget, inköp och uppföljning
- Import/export (Excel, PDF, JSON, CSV, SQL) och lokal dokumenttolkning
  med OCR. Data är inte inlåst: komplett JSON-export med schemaversion,
  CSV per samling och SQL-migrering till SQLite/PostgreSQL/MySQL finns i
  appen, via API och CLI (`scripts/migrate-db.mjs`) — se
  [docs/DATABAS.md](docs/DATABAS.md)
- **Fastighetshjälpen** — systemets lokala AI-kärna (ingen moln-AI, ingen LLM):
  tolkar svenska felanmälningar och föreslår kategori och intern
  prioritet med förklaring, varnar för dubbletter, poängsätter
  komponentrisk, hittar kostnadsavvikelser, tolkar och sorterar
  mappar med avtal och ritningar, och lär sig av personalens
  rättelser. All bearbetning sker i RAM — inga cachefiler i
  OneDrive — och inlärda vikter sparas i samma databas som resten
  av systemet. Se [docs/AI-MOTOR.md](docs/AI-MOTOR.md)
- Rollbaserad behörighet och GDPR-verktyg för maskning av personuppgifter
- Offline-stöd och synk mellan flera datorer via delad mapp — samtidiga
  ändringar av samma post loggas som konflikter med båda värdena bevarade
  för granskning under Databas & Synk

## Kom igång (release)

För den gemensamma ZIP-filen för Windows och Linux x64 ingår Node.js.
Vid start från OneDrive ligger databasen, loggarna och säkerhetskopiorna lokalt
på varje dator per användare. Detta ger ingen delad databas. Startaren visar
arbetsmappens sökväg. Säkerhetskopiera den mappen. Behåll programmappens namn
och sökväg vid uppdatering, eftersom en annan sökväg ger en separat arbetsmapp.

Packa upp hela arkivet i en lokal mapp eller i OneDrive och öppna mappen Fastighetssystem.

- **Windows** Dubbelklicka på `Starta-Fastighetssystem.bat`.
- **Linux** Kör `bash Starta-Fastighetssystem.sh`.

Webbläsaren öppnas på port 3086 eller 3087. En ny mapp börjar utan användardata.
Se [portabel SQLite-start](distribution/sqlite/README.md) för detaljer.

Vid första konfigurationen visas en guide i tre
steg: **Admin-lösenord** → **förvaltning, stad, kontakt och
standardspråk** → **aktiva moduler, moduler synliga för lokalsamordnare,
avstängda moduler och om lokalsamordnare får logga in utan lösenord**.
Exempelstart: lokalsamordnaren börjar med bara sökning på fastigheter och
verksamheter. Admin ser alltid alla moduler och öppnar fler efter hand
under Inställningar → Moduler. Lösenordsfri inloggning är bara för
betrott lokalt nätverk. Se [RELEASE.md](RELEASE.md).

## Kom igång (utveckling)

Krav: Node.js 20 eller senare.

```bash
npm install
ADMIN_PASSWORD='valj-ett-langt-losenord' npm run dev
```

Öppna sedan http://localhost:3000 och logga in som `admin` med lösenordet du
satte. Utan `ADMIN_PASSWORD` skapas standardkontona utan lösenord, vilket bara
ska användas lokalt vid utveckling.

Servern lyssnar som standard bara på den egna datorn (`HOST=127.0.0.1`).
Sätt `HOST=0.0.0.0` endast medvetet för LAN-åtkomst, helst bakom en betrodd
reverse proxy med TLS — sätt då även `TRUST_PROXY=true`, annars ignoreras
`x-forwarded-*`-headers (skydd mot spoofing av cookies/CSRF/rate-limit).

Andra kommandon:

```bash
npm test          # kör testsviten (vitest)
npm run lint      # typkontroll (tsc --noEmit)
npm run build     # bygg webbgränssnittet till dist/
npm start         # starta servern
npm run build:standalone  # en enda HTML-fil till dist-standalone/
npm run build:demo        # publik demo (påhittade data) till dist-demo/
```

## Demo

**Testa live: https://omidos.github.io/Fastighetssystem-2.0/**

Bygg med `npm run build:demo:pages`. Resultatet hamnar i den ignorerade
mappen `dist-demo-pages/`. GitHub Pages publiceras från `gh-pages`,
`/ (root)`. Lägg inga byggda demofiler i `main/docs`.

Demon startar som lokalsamordnare med egna ärenden och projekt.
Välj profilen LS och sedan Admin under Byt testroll för att testa administration.

Publicera från repots rot med Git och Node.js, utan ett eget Actions-flöde.
Använd en ny arbetsmapp för varje publicering. Då tas utgångna filer bort
i samma commit som de nya läggs till.

```sh
npm run build:demo:pages &&
git fetch origin gh-pages &&
git worktree add --detach ../fastighet-pages origin/gh-pages &&
git -C ../fastighet-pages rm -r -- . &&
node -e "require('node:fs').cpSync('dist-demo-pages','../fastighet-pages',{recursive:true})" &&
git -C ../fastighet-pages add -A &&
git -C ../fastighet-pages commit -m "Uppdatera publik demo" &&
git -C ../fastighet-pages push origin HEAD:gh-pages &&
git worktree remove ../fastighet-pages
```

Demot startar direkt med påhittade exempeldata, utan inloggning eller
server, och sparar ingenting: allt lever bara i webbläsarens minne.
OCR av skannade dokument är avstängt i demon för att hålla sidan lätt;
i den riktiga installationen körs OCR helt lokalt. Lägg aldrig in
riktiga data i demot.

## Exempeldata

All data i repot är påhittad. Demoläget i appen och testerna använder fiktiva
fastigheter, verksamheter och personer (e-postadresser på `example.invalid`).
Lägg aldrig in riktiga verksamhetsdata, personuppgifter, databaser, backuper
eller hemligheter i Git.

## GDPR och dataskydd

Systemet följer GDPR strikt enligt EU:s regler och i linje med Malmö
stads regler: local-first drift, bearbetning bara i RAM utan cachefiler
i OneDrive, ingen telemetri och inga underbiträden som standard.
Repot och demon innehåller endast påhittade data — inga riktiga data
eller filer har någonsin lagts här och ska aldrig läggas här. Läs
[docs/GDPR.md](docs/GDPR.md) för roller, rättigheter, lagring och
säkerhet.

## Driftlägen

- **Lokal JSON** – en databasfil som appen läser och skriver lokalt.
- **Lokal SQLite** – portabel drift med dagliga backuper och skrivlås.
  Se [docs/SQLITE-MIGRERING.md](docs/SQLITE-MIGRERING.md).
- **Team via delad mapp** – flera datorer synkar via en delad mapp
  (till exempel OneDrive). Se [distribution/team/README.md](distribution/team/README.md).
- **Startfil** – det finns exakt en startfil per operativsystem i repots rot:
  `Starta-Fastighetssystem.bat` (Windows) och `Starta-Fastighetssystem.sh`
  (Linux). Den väljer automatiskt rätt läge (team, SQLite, OneDrive, lokal
  källkod eller fristående release) efter filerna bredvid den; kör den med
  `--help` för alla lägen. Se [distribution/](distribution/README.md).

## Dokumentation

- [Fastighetshjälpen — lokal AI-kärna](docs/AI-MOTOR.md)
- [Databas, integration och migrering](docs/DATABAS.md)
- [Arkitektur- och utvecklarguide](docs/ARKITEKTUR_OCH_UTVECKLARGUIDE.md)
- [Kvalitetskontroll](docs/KVALITETSKONTROLL.md)
- [Säkerhet, klassificering och GDPR](docs/SAKERHET_KLASSIFICERING_GDPR.md)
- [Lathundar](docs/LATHUNDAR.md)

## Bidra

Alla bidrag välkomnas — se [CONTRIBUTING.md](CONTRIBUTING.md). Öppna gärna en
issue innan större förändringar så att vi kan diskutera upplägget.

## Licens

Ingen licens är vald ännu. Tills vidare gäller upphovsrätten fullt ut; kontakta
repoägaren om du vill använda koden i egna projekt.

Se [NOTICE.md](NOTICE.md) för tack och inspiration. Tack till Jesper för
inspiration till projektkartan: https://youtu.be/jlyuf_F2pZk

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
