# Fastighetssystem i en delad mapp

Startfilens mapp är alltid roten. Namn och enhetsbokstav spelar ingen roll. Alla ska öppna samma delade mapp. Två fristående mappar med samma namn synkas inte med varandra. Äldre installationer med Teamdata/team.json fortsätter använda sin befintliga mapp.

Synk är på från början för varje ny profil. Under Databas & Synk pausar **Koppla från** utbytet av registerändringar på den här profilen. **Koppla** skickar väntande ändringar och läser in nya. Bilagor och säkerhetskopior ligger fortfarande i den delade mappen.

## Start på ny dator

1. Öppna mappen med startfilerna i Utforskaren. Om ni använder OneDrive gäller följande. Välj **Behåll alltid på den här enheten** och vänta på gröna markeringar. Använd en Windows x64-dator där IT tillåter körning av BAT och medföljande Node. Webbläsarversionen av OneDrive räcker inte.
2. Dubbelklicka på **Starta-Fastighetssystem.bat** (den enda startfilen; bredvid `team.cjs` och `runtime` väljer den automatiskt teamläget). Ingen installation, GitHub-inloggning eller administratörsrättighet i Windows behövs. Använd **Logga in**. På ny profil måste en betrodd användare aktivera det lokala Admin-kontot och sätta ett eget lösenord. Appens konton följer inte med OneDrive.
3. Kontrollera ett känt projekt, senaste ändringen och en bilaga innan du skriver. Saknas något, avbryt och kontrollera synken på båda datorerna. Skapa aldrig ett nytt team för att åtgärda saknade data.
4. Spara, kontrollera synk och stäng appfliken. För fullständigt stopp, kör `Starta-Fastighetssystem.bat --stop` i teammappen. Vänta tills OneDrive synkat klart före datorbyte. Linux x64 använder motsvarande `Starta-Fastighetssystem.sh` och behöver en synkad mapp med körbehörighet.

## Endast teamägaren, en gång

Hämta hela `fastighet-onedrive-windows-x64.zip` med kontrollsumma från den privata releasen. Kontrollera med Get-FileHash, packa upp i **en ny mapp** och begränsa åtkomst till behöriga. Skydda programfilerna mot ändring av andra. Teamet behöver skrivrätt till data. Kör aldrig flera olika startpaket mot samma material.

* Nytt tomt team för prov med fiktiva data går att skapa med `Starta-Fastighetssystem.bat --skapa-team` (Linux: `Starta-Fastighetssystem.sh --skapa-team`), följt av NY och JA.
* Vid övergång från en enda fristående lokal installation, spara och stoppa den gamla appen. Kontrollera en separat kopia av databas och bilagor. Kör `Starta-Fastighetssystem.bat --skapa-team`, tryck Enter för en ensam hvof.db eller fastighet.db i startmappen eller data och bekräfta med JA. Du kan också ange en separat lokal källa. Källan ändras inte. Bilagor i data/attachments används på plats eller kopieras från en separat källa. Granska innehållet först. Lokala fillänkar måste laddas upp som bilagor.
* Vid gammal 1432 i OneDrive, använd först övergångsguiden för `Starta-Fastighetssystem.bat --lokal-overgang` enbart om källan saknar aktiv synk. Finns redan en teamgrund eller en kö, avbryt. Stäm av samtliga datorer och köer innan någon väljer en gemensam källa. Importera aldrig en äldre kopia över en aktiv synk.
* Vänta på synken. Testa två datorer med fiktiva projekt, samtidig ändring, avbrott, återanslutning och bilagor före riktig drift. Jämför igen efter omstart.

## Vad lagras?

| Plats | Innehåll |
|---|---|
| data/team.json och data/sync | Teamets identitet, grundkopia, ändringsfiler, arkiv och synkstatus med användarnamn, tid och antal. Status uppdateras normalt var femte minut under drift. Rensa inte händelser för hand. |
| data/attachments och data/register | Delade bilagor och ett registerkort per fil. Undvik att redigera samma bilaga samtidigt. |
| data/Drift/&lt;profil-id&gt;/drift.log | En återanvänd logg med högst 200 startrader per datorprofil. Vid utebliven dagskopia skrivs även backupfel.log om mappen är skrivbar. Den tas bort när en ny dagskopia lyckas. Inga projekttexter eller råa felutskrifter i den loggen. |
| data/Drift/&lt;profil-id&gt;/backup | En databaskopia per aktiv svensk kalenderdag och profil. Kontroll vid start och var 15:e minut. Vid ny verifierad kopia rensas äldre än 30 kalenderdagar. Senaste kopian per kategori skyddas. Högst tre före grundbyte, högst 30 före rensning. Ingen automatisk städning av avställda profiler. |
| %LOCALAPPDATA%/FASTIGHETSSYSTEM-Teams/&lt;team-id&gt; | Automatisk arbetskopia, konton, spegel, lokal kö och kvitton, lås, temporära filer och körmapp med teknisk startlogg. Avslutade kända körmappar städas. Senaste fel kan ligga kvar i last-start-error.log och launcher-last-error.txt under data. Linux använder XDG_DATA_HOME eller ~/.local/share. |

Skrivning sker först i arbetskopian. Kontrollera även OneDrives egen status. Fastighetssystem kan inte bekräfta att en annan dator har fått filerna. En förlorad dator kan innehålla osynkade uppgifter. Driftkopiorna saknar lokala konton, importfiler och separata bilagor. Ta med register och bilagemapp i en godkänd oberoende säkerhetskopia. OneDrive kan synka även raderingar. Papperskorg och versionshistorik styrs utanför appen.

## Fel och uppdateringar

* Saknad eller felaktig grundkopia, kontrollera att team.json och båda filerna i sync/base är helt synkade. Vänta på OneDrive. Radera inget.
* Vid låsning, spara och stäng på den berörda datorn. Kör stoppkommandot. Kontrollera ledigt utrymme och starta igen. Vid backupfel, kontrollera skrivrätt till Drift och vänta på nästa försök. Vänta med rensning och uppdatering.
* Vid datorförlust, anmäl till IT och spärra enheten. Följ instruktionen överst. Om även teamets data skadats, stoppa alla klienter. Kopiera en verifierad dagskopia till en ny lokal provmapp som fastighet.db. Använd `Starta-Fastighetssystem.bat --skapa-team` i en separat tom paketmapp med provmappen som källa. Återställ matchande data/register och data/attachments i den nya startmappen, verifiera projekt och bilagor innan ni byter. Bevara originalet.
* Programbyte samordnas av teamägaren. Skicka i Teams eller Outlook ”Spara, kontrollera synken och stäng Fastighetssystem med Starta-Fastighetssystem.bat --stop. Bekräfta när du är klar. Vänta på klartecken innan du öppnar igen.” Vänta på alla svar och synk. Verifiera backup. Byt enbart programfiler, app och runtime mot samma nya version. Lämna data orörd. Testa från en dator innan övriga startar. Återgå vid behov till föregående programpaket efter kompatibilitetskontroll. Teamstarten hämtar aldrig själv en release från GitHub.
