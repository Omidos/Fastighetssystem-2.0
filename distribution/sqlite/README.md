# Portabel SQLite-start för Fastighetssystem

## Gemensam ZIP för Windows och Linux x64

Vid ny start stängs den tidigare servern för samma installation först.
HVOF-databaser i format 1 konverteras en gång till en separat lokal arbetskopia.
Originalet lämnas kvar. Säkerhetskopiera arbetskopian som visas vid start.

Vid start från OneDrive ligger databasen, loggarna och säkerhetskopiorna lokalt
på varje dator per användare. Detta ger ingen delad databas. Startaren visar
arbetsmappens sökväg. Säkerhetskopiera den mappen. Behåll programmappens namn
och sökväg vid uppdatering, eftersom en annan sökväg ger en separat arbetsmapp.

Packa upp hela ZIP-filen lokalt eller i OneDrive. Kör
`Starta-Fastighetssystem.bat` på Windows eller `bash Starta-Fastighetssystem.sh` på Linux.
Båda använder samma app och varsin medföljande Node 24. Normal start och
`--check` fungerar utan GitHub. Använd `--stop` för att stänga servern.
Befintlig hvof.db i startmappen eller i data prioriteras, annars väljs en ensam
kompatibel .db-fil. Vid flera möjliga val avbryts starten. Stäng databasen
och låt OneDrive synka färdigt före första start. I OneDrive skapas en lokal
kopia en gång. Senare ändringar i filerna synkas inte mellan kopiorna.
Skapa ett nytt administratörskonto endast vid nyinstallation utan databas.
Äldre JSON-filer och teaminstallationer flyttas inte automatiskt.

Bygg från en ren granskad arbetskopia med `npm ci`, `npm run build:server`
och `npm run build`. Ange sökvägar till granskade Node 24 x64-binärer och deras
licens i `FASTIGHET_PACK_WINDOWS_NODE`, `FASTIGHET_PACK_LINUX_NODE` och
`FASTIGHET_PACK_NODE_LICENSE`. Sätt `FASTIGHET_PACK_TARGET=portable` och kör
`node distribution/sqlite/package.cjs vYYYY.MM.DD-HHMM UTMAPP --granskad`
med byggversionen som tagg. Bara en ZIP skapas.

## Äldre separata paket med nätbaserad uppdatering

Kopiera mappen `fastighetfastighet` till en **lokal arbetsmapp** med skrivrätt. För Team-Synk används en separat godkänd delad OneDrive-mapp.
Kör `Starta-Fastighetssystem.bat` på Windows x64 eller
`./Starta-Fastighetssystem.sh` på Linux x64. Bredvid `fastighet-start.cjs`
väljer den enda startfilen automatiskt SQLite-läget (i repot kan det också
väljas explicit med `--sqlite`). Ingen
administratörsbehörighet behövs. Startaren använder den portabla Node 24 i
`data/runtime/node.exe` (Windows) eller `data/runtime/node` (Linux). Finns den
inte används en redan installerad Node 24. Lägg respektive officiella GitHub CLI
i `data/runtime/gh.exe` eller `data/runtime/gh`, annars används befintlig
`gh`. Windows behöver systemets tar.exe; Linux behöver /usr/bin/tar. Ett komplett
startpaket inkluderar Node och GitHub CLI med tillhörande licenser.

Första nedladdningen från det privata repot öppnar GitHubs webbinloggning om det
behövs. Du måste redan ha läsbehörighet till repot. Följ GitHubs instruktioner;
skriv aldrig in GitHub-lösenordet i Fastighetssystem. Det här är separat från Admin-inloggning
i själva appen. Göms inloggningsfönstret på Windows, starta från Kommandotolken.

- `Starta-Fastighetssystem.sh --check` / `Starta-Fastighetssystem.bat --check`: visa installerad och senaste
  tillgängliga SQLite-taggen. Ingen inloggning eller installation.
- Normal start: stoppa tidigare Fastighetssystem i just denna mapp, kontrollera att
  port 3086 är ledig (reservport 3087 när det är säkert), kontrollera uppdateringar och starta. Öppna flikar med
  Team-Synk blockerar inte avstängningen.
- `Starta-Fastighetssystem.sh --stop` / `Starta-Fastighetssystem.bat --stop`: stäng instansen för just denna mapp.
  Andra eller oidentifierade processer stoppas inte. Om en annan tjänst på
  port 3086 kan identifieras och port 3087 är ledig, används reservporten.
  Om en oidentifierad FASTIGHETSSYSTEM-instans svarar vägrar startaren att köra dubbelt.
  Vid fel visas det i startfönstret och sparas i `data/launcher-last-error.txt`.
- Om en äldre startare inte kommer förbi portfelet: hämta `fastighet-start.cjs`
  från den senaste stabila releasen och ersätt endast filen i startmappen.
  Lämna `fastighet.db`, `data/`, `backup/` och OneDrive-synkmappen orörda.
- `--no-browser` för automatisk provning eller för att själv öppna
  adressen som startaren visar (normalt `http://127.0.0.1:3086/`, annars port 3087).

```text
fastighetfastighet/
  Starta-Fastighetssystem.sh eller Starta-Fastighetssystem.bat
  fastighet-start.cjs
  app/                      kod och färdigbyggd app
  fastighet.db                   aktiv, lokal SQLite-databas
  backup/                   konsekventa, tidstämplade .db-säkerhetskopior
  data/                     lokala loggar, bilagor och portabel runtime
```

**Avsedd fleranvändarmodell:** varje dator har egen lokal arbetsdatabas.
OneDrive delas för snapshot och oföränderliga eventfiler; skriv aldrig samtidigt
till synkade kopior av en aktiv SQLite-fil. Team-Synk ska verifieras med
fiktiva data i det ordinarie webbflödet innan den används i skarp drift.
Ingen arbetsdata skickas till GitHub. Om ingen databas finns visas appens normala första start.
Startaren väljer eller importerar inte privata JSON-filer automatiskt.

## Publiceringskontrakt

SQLite har en stabil datumtaggserie: `vYYYY.MM.DD-HHMM`. En draft,
prerelease, vanliga `v0.*`-taggar eller saknad kontrollsumma aktiveras inte.
Platformspaket och kontrollsummor för en stabil SQLite-release:

- `fastighet-sqlite-linux-x64.tar.gz` och `fastighet-sqlite-linux-x64.tar.gz.sha256`
- `fastighet-sqlite-windows-x64.zip` och `fastighet-sqlite-windows-x64.zip.sha256`

Kontrollsummefilen ska innehålla en SHA-256 och det exakta filnamnet på samma
rad. Arkivet innehåller bara `app/` med vanliga filer och mappar; uteslut
symboliska länkar och hårda länkar (t.ex. paketerar man inte `node_modules/.bin`
om det består av länkar). `app/.fastighet-sqlite-release` innehåller release-taggen
ordagrant. `app/fastighet-local.cjs` och `app/dist/index.html` kontrolleras före
aktivering. Koden måste implementera följande kontrakt:

- `fastighet-local.cjs --sqlite-root <absolut rot> --port 3086 --no-browser (eller 3087 vid reservstart)` startar på
  loopback, med databasen i roten. Den går i förgrunden och stödjer det befintliga
  hanterade protokollet `FASTIGHET_WINDOWS_CONTROL_DIR` på båda plattformar:
  `ready` innehåller PID för fastighet-local-processen; `stop` begär mjuk avstängning.
- `fastighet-local.cjs --sqlite-backup <absolut rot>` skapar en konsekvent snapshot i
  `backup/` och lämnar inte kvar en server. Misslyckad snapshot ger felkod.

Startaren verifierar det nya paketet **innan** den gamla appen stängs, gör sedan
backup innan den byter app. Den gamla appen sparas i `data/previous-…`. Vid en
startkrasch med oförändrad databas kan föregående app startas automatiskt. Har
databasen ändrats så skriver startaren aldrig tillbaka en tidigare version av den:
behåll båda filer och återställ manuellt efter granskning. GitHubs
releasebehörigheter är källan till paketets autenticitet; SHA-256 kontrollerar att
det nedladdade paketet matchar den publicerade kontrollsumman.

Om själva startskriptet kraschar kan `data/launcher.lock` vara kvar. Kontrollera
att ingen start/uppdatering fortfarande pågår och ta sedan bort endast den tomma
låsmappen. Rör inte `fastighet.db`, journaler eller `data/local-run.json`.

## Lagring och felsökning

* Arbetsdatabasen fastighet.db innehåller register och projekt. data/fastighet-local.db är synkens lokala spegel. Behåll båda. SQLite kan skapa en journal under skrivning. Radera aldrig journalen för att låsa upp en fil.
* Lokala data/ innehåller även bilagor, startmiljö, synkinställningar, kvitton, eventuell kö och status. Dokumentimport kan lagra importhistorik, regler och textcache. Webbläsaren kan lagra lokala inställningar, utkast och cache. Projekt- och ärendehistorik är verksamhetsdata.
* Starten använder en privat run-mapp med start.log, ready och stop. Serverns utdata begränsas till 256 KiB i den portabla starten. Nästa start eller stopp efter avslutad process tar bort kända startfiler och tomma run-mappar. Låsta filer, länkar och okända filer kan ligga kvar. Senaste startfel finns i last-start-error.log (högst 32 KiB loggutdrag) och senaste startarfel i launcher-last-error.txt. De ersätts vid nya fel. Teamstart har en egen fastighet-last-start.log. Dela inga loggar externt.
* data/update-status.json anger senast bekräftat steg. Under omstart kan webbläsaren visa steg 4 trots att processen kommit till steg 6. Läs message och state lokalt. Vid error, kontrollera version, ledigt utrymme och att backup/ är skrivbar. Vid låsning, be alla spara och stänga, låt synken slutföras och stäng eventuella SQLite-verktyg. Försök igen från den lokala startmappen. Vid kvarstående fel, avbryt och behåll filerna för lokal felsökning.
* Vid uppdatering behövs tillfälligt plats för hämtat arkiv, uppackad app i data/.install-…, tidigare app och databasbackup. Normalt rensas mellanlagringen efteråt. En tidigare verifierad version behålls för återställning. Tidigare paket utan kontrollsumma, ändrade filer och avbrott vid strömavbrott kan kräva manuell granskning.
* backup/ innehåller en dagskopia per använd svensk kalenderdag under 30 dagar, högst tre kopior före uppdatering och högst 30 före rensning. Äldre automatiska kopior rensas efter en ny verifierad kopia. Senaste per kategori sparas även efter uppehåll. Vid baskopiering för synk sparas högst tre förkopior i data/backups. Kopian vid övergång från 1432 och manuella exporter rensas inte. En backup skapas först som en tillfällig lokal fil som kontrolleras innan den publiceras. Lokal disk måste stödja hårda länkar, till exempel NTFS. Misslyckas backup avbryts uppdateringen.
* Databaskopior omfattar inte separata bilagor. Säkerhetskopiera data/attachments separat enligt verksamhetens godkända lokala rutin. En kopia på samma disk skyddar inte mot diskhaveri.
* Vid aktiverad teamsynk delas bas, ändringsfiler, arkiv och synkstatus i den godkända mappen. Aktiva arbetsfiler ska ligga lokalt. Administratören samordnar avbrott via Teams.

SQLite tar en konsekvent kopia i `backup/` när du startar eller använder Fastighetssystem
första gången under en ny svensk kalenderdag. Appen kontrollerar också var
15:e minut, så den behöver ingen ny ändring för att ta nästa dags kopia medan
den är igång. Om Fastighetssystem är stängt körs ingen schemalagd kopia. Kopian innehåller
databasen, inte separata bilagefiler. Håll den aktiva `fastighet.db` lokalt per dator; skicka aldrig arbetsdata till GitHub.

### Om uppdateringen hoppas över

Kör `Starta-Fastighetssystem.bat --check` (Windows) eller `./Starta-Fastighetssystem.sh --check` (Linux) från startmappen för att visa installerad och senaste **publicerade stabila** version. Utkast och förhandsversioner installeras aldrig automatiskt. Vid saknad eller utgången behörighet: kör `Starta-Fastighetssystem.bat --login` eller `./Starta-Fastighetssystem.sh --login` och logga in med GitHub-kontot som har läsbehörighet till det privata repot. Ingen administratörsbehörighet krävs. Kör sedan startfilen igen. Om nätet inte kan nås fortsätter Fastighetssystem med befintlig app utan att skriva över databasen. Det visas som fel vid uppdateringskontroll, inte som en bekräftad senaste version.

På äldre startfiler utan `--login` kan den medföljande GitHub CLI användas från startmappen: `data\runtime\gh.exe auth login --hostname github.com --web --git-protocol https`. Linux: `./data/runtime/gh auth login --hostname github.com --web --git-protocol https`. Dela aldrig en GitHub-token eller inloggningskod med någon.
