# Fastighetssystem i godkänd OneDrive

## Start

Använd den enda startfilen i repots rot: `Starta-Fastighetssystem.bat`
(Windows) eller `Starta-Fastighetssystem.sh` (Linux). Första gången körs den
med `--install` för programfilerna (portabel Node 24 hämtas och
SHA-256-verifieras vid behov). Kollegor dubbelklickar sedan på samma fil
bredvid `fastighet-onedrive-install.cjs`, eller kör den med `--onedrive`;
saknas komponenter installeras de automatiskt. Med `--genvag` skapas en
skrivbordsgenväg. Starten behöver inga administratörsrättigheter.
Den vanliga portabla SQLite-starten kräver en lokal mapp.

Finns en äldre aktiv `fastighet.db` direkt i OneDrive behöver ansvarig först stänga samtliga instanser,
säkra en lokal kopia och kontrollera vilken databas som är aktuell. Teamstarten migrerar inte
en sådan fil automatiskt. Kontrollera antal och senaste ändringar med fiktiva testdata före drift.
Byt inte team med en befintlig arbetsmapp.

## Lagring och trafik

* OneDrive innehåller program, portabel Node och teamets gemensamma bas, händelser, arkiv och synkstatus.
* Windows använder normalt `%LOCALAPPDATA%\\Fastighetssystem`, Linux `~/.local/share/fastighet` för arbetsdatabas,
  lokala kopior, kvitton. Håll även omdirigerade mappar utanför molnsynk.
* Kontroll av händelser sker normalt var 15:e sekund. Vid vila rapporteras datorstatus var femte minut.
  OneDrive kan fördröja leveransen. Vid samtidiga ändringar av samma fält avgör tidsstämpeln,
  därefter händelsens ID. Kontrollera konflikter och håll datorernas klockor synkroniserade.
* Nya gemensamma baser utelämnar användarkonton och importfiler. Uppdateringen tar inte bort gamla
  delade filer eller historiska versioner. Teamarkiv rensas inte automatiskt.
* Se [lagringsguiden](../sqlite/README.md) för 30 dagars backup och loggar.

## Engångskontroll av en äldre Windows-installation, 1432

Använd endast om ansvarig bekräftat att fastighet.db bredvid den gamla startfilen är enda aktuella
databasen och ingen aktiv teamsynk finns. Spara allt och stäng appen på alla
datorer. Vänta in OneDrive och håll övriga användare utloggade.
Lägg `Starta-Fastighetssystem.bat` och hjälpfilen `lokal-overgang.cjs`
bredvid den gamla startfilen. Kör `Starta-Fastighetssystem.bat
--lokal-overgang` en gång på ansvarigs dator. Den stoppar den lokala instansen, kontrollerar databasen och skapar en
separat lokal installation i %LOCALAPPDATA%\Fastighetssystem. Där finns även en verifierad
kopia i backup\fore-overgang-1432.db. Databasen, den lokala spegeln om den finns,
data\attachments och startmiljön kopieras. Äldre säkerhetskopior, modeller,
kunskapsindex, loggar och externt länkade filer lämnas på sin tidigare plats.
Den ordinarie startaren hämtar senaste stabila programmet via GitHub.

Kontrollera version, inloggning, antal fastigheter, de senaste ändringarna och
bilagorna. Om hämtningen misslyckas efter kopiering, använd den lokala `Starta-Fastighetssystem.bat`.
Kör aldrig båda installationerna parallellt. Verktyget startar en lokal kontroll,
aktiverar ingen delning och spärrar inte gamla startfiler på andra datorer.
Gör inga verksamhetsändringar förrän en gemensam övergång är samordnad.
Anslut inga fler klienter innan teamsynk och grundsnapshot har verifierats.
