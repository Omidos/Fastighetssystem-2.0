# Fastighetssystem: startfilen

Det finns exakt en startfil per operativsystem, i repots rot:

- Windows: [**Starta-Fastighetssystem.bat**](../Starta-Fastighetssystem.bat)
- Linux: [**Starta-Fastighetssystem.sh**](../Starta-Fastighetssystem.sh)

Samma fil används för alla lägen och väljer automatiskt efter filerna
bredvid den: team ([team/README.md](team/README.md)), portabel SQLite
([sqlite/README.md](sqlite/README.md)), OneDrive
([onedrive/README.md](onedrive/README.md)) eller lokal källkod. Kör den med
`--help` för alla flaggor (`--team`, `--skapa-team`, `--sqlite`,
`--onedrive`, `--install`, `--genvag`, `--release`, `--lokal-overgang`).

Den här guiden beskriver det fristående release-läget (`--release`).
Varje fil är fristående i det läget. Lägg filen bredvid en **arbetskopia** av FASTIGHETSSYSTEM-JSON i
Utforskaren/filhanteraren. Lägg inte original eller säkerhetskopia bredvid
startfilen om det riskerar att bli den enda valbara filen. Backuper som
startfilen skapar ligger separat under **Backup/** och väljs inte automatiskt.

## Första gången på kollegans dator

1. Använd en granskad GitHub Release och ett GitHub-konto som redan har
   läsrätt till just det repo där releasen ligger. Det gamla FASTIGHETSSYSTEM-repot
   innehåller verkliga uppgifter i sin historik; ge inte kollegor åtkomst
   till det om de inte har rätt att se innehållet. Använd i så fall ett nytt
   rensat privat repo. Ange det som `ägare/repo` i filen `FASTIGHETSSYSTEM-repo.txt`
   bredvid startfilen. Om filen saknas används `Omidos/Fastighetssystem-2.0`.
2. **Linux:** Hämta den aktuella [startfilen från repots rot](../Starta-Fastighetssystem.sh)
   på `main`. Starta den. Om GitHub CLI saknas hämtas och verifieras en
   portabel version i din användarmapp. Vid första start utan inloggning
   öppnas GitHubs webbaserade godkännande. Följ terminalens eventuella
   uppmaning innan webbläsaren öppnas; startfilen fortsätter automatiskt.
   Finns redan en verifierad lokal release öppnas ingen ny inloggning vid ett
   nätfel. För hjälp med ett fel från filhanteraren, kör `bash Starta-Fastighetssystem.sh --release`.
   **Windows:** Hämta den aktuella [BAT-filen från repots rot](../Starta-Fastighetssystem.bat)
   på `main`. Dubbelklicka utan argument (fristående utan programfiler bredvid väljs release-läget automatiskt), eller kör med `--release`. Om GitHub CLI saknas hämtas och
   verifieras en portabel version i din användarmapp. Godkänn vid behov i
   GitHubs webbsida; du behöver inte installera Node eller köra som admin.
   En godkänd portabel GitHub CLI kan också läggas i `runtime/github/gh.exe`
   (Windows) eller `runtime/github/bin/gh` (Linux).
   Använd ett eget konto med läsrätt; dela aldrig konto eller token.
   Använd inte upplägget om arbetsplatsen inte tillåter det.
3. Dubbelklicka BAT-filen på Windows. På Linux gör filen körbar och kör den
   första gången med `bash Starta-Fastighetssystem.sh --release` om filhanteraren inte erbjuder Kör.
   Om precis en giltig FASTIGHETSSYSTEM-JSON ligger bredvid startfilen väljs den. I annat
   fall öppnas en filväljare (Linux: zenity/kdialog, annars terminalfråga).
   Sökvägen sparas per användare. Med `--release --choose-json` kan ansvarig välja om.
4. Appen öppnas på `http://127.0.0.1:3086/`. På skrivbordet skapas **Fastighetssystem**. På Linux kan skrivbordsmiljön kräva att genvägen en gång markeras
   som betrodd. Det är ingen central server, och Node och appens beroenden
   ligger redan i releasen. Appens vanliga inloggning och behörigheter gäller;
   startfilerna kringgår dem inte. Normala arbetsdagar: klicka på genvägen.
   Låt startfilen ligga kvar på samma sökväg.
   På Windows stängs startfönstret när appen kör i bakgrunden. Dubbelklick igen
   öppnar samma app utan att starta om den. För att avsluta medvetet, kör
   `Starta-Fastighetssystem.bat --release --stop`. Starta därefter igen för att hämta en uppdatering.
   Vid startfel visas sökvägen till felloggen. Äldre paket som saknar stöd för
   bakgrundsstart körs fortfarande i startfönstret.
5. Vid start kontrolleras senaste publicerade releasen. Ny version hämtas och
   SHA-256 kontrolleras innan den används. Samma version hämtas inte igen.
   Utan nät eller vid hämtfel används tidigare lokalt verifierat paket, om
   ett sådant finns. Felaktig kontrollsumma stoppar starten. `--release --check`
   kontrollerar utan att starta appen eller skriva i JSON-filen.
6. Före dagens första start kopieras JSON-filen till **Backup/** bredvid
   databasen, utan att dagens kopia skrivs över. Appens befintliga backup
   vid dagens första sparning finns också kvar. Om ingen startar appen eller
   sparar tas ingen ny kopia den dagen. Verifiera återställning.
   En person skriver åt gången i OneDrive: stäng appen och vänta på synk
   innan nästa öppnar. Appens behörigheter skyddar inte själva JSON-filen
   mot personer med skrivåtkomst till den i Utforskaren.

## Publicera en färdig release (pilotansvarig)

Startfilerna hämtar **GitHub Releases**, aldrig `main`, `node_modules` eller
npm-paket direkt på kollegans dator. Ett pushat Git-commit räcker alltså inte.

1. Skapa en rensad kodkopia. Kontrollera exempel/seed-data, bilder och
   inbäddade uppgifter även efter bygge. Skarpa data, databaser och historik
   ska inte ingå. Bygg på respektive målplattform/arkitektur med Fastighetssystemets
   befintliga rotstartare: Windows `Starta-Fastighetssystem.bat --prepare`,
   Linux `bash Starta-Fastighetssystem.sh --prepare`. Det är samma enda
   startfil: i källkoden bygger den lokalt, och fristående hos kollegorna
   (utan programfiler bredvid, eller med `--release`) är den nedladdaren.
2. Paketera med `node Packa-release.cjs "<appmapp>" "<sökväg till portabel Node>" "<utmapp>" --granskad`.
   Skriptet tar färdigt bygge, Node, serverkod och beroenden. `--granskad`
   är din bekräftelse på att innehållet är rensat; skriptet kan inte avgöra
   om inbäddad text eller bilder innehåller verkliga uppgifter.
3. Lägg följande i en ny, versionstaggad **privat** GitHub Release med
   alternativet att göra den till senaste release:
   - `fastighet-windows-x64.zip` + `fastighet-windows-x64.zip.sha256`
   - `fastighet-linux-x64.tar.gz` + `fastighet-linux-x64.tar.gz.sha256`
   - motsvarande `arm64` bara om ni behöver dem och faktiskt testat dem.
   Se [GitHubs releaseguide](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository).
   Använd ny tagg vid varje uppdatering, byt inte innehållet i en gammal tagg.
   Av säkerhetsskäl ska kollegor bara ladda ned från en release som ni själva
   kontrollerar.
4. Provkör på båda systemen från det konto som ska delta. Windows-starten
   är inte körd på Windows här. Linux-flödet är testat med fiktiv release
   och JSON, inklusive uppdatering, reservversion och verifierad backup.

## Möten

Mötesinspelning och manuella anteckningar finns kvar.