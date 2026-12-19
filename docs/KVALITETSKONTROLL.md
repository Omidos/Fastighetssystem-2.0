# Kvalitetskontroll före leverans

Bygg och enhetstest räcker inte för att säga att Fastighetssystem är färdigtestat.
Använd en separat lokal testdatabas med fiktiva uppgifter. Använd aldrig
den aktiva kommunala databasen för tester som skapar, ändrar eller tar bort data.

| Vad | Minsta test |
|---|---|
| Mobil och dator | 360 × 740, 412 × 760, liggande mobil och bred dator. Öppna verkliga dialoger, rulla båda vägar, byt flikar, fokusmarkera fält, kontrollera läsbarhet och stäng. Kontrollera tomma listor, långa texter, sökning utan träff och båda temalägen där CSS påverkas. |
| Uppgradering från äldre PWA | Öppna på samma lokala adress. Kontrollera att den gamla FASTIGHETSSYSTEM-serviceworkern och dess identifierade appcache försvinner, men att andra cachar och osparade utkast finns kvar. Verifiera att sparning inte lyckas utan servern. |
| Lokaler, avtal och dokument | Sök på namn, adress/verksamhet och nr; prova kolumnval, sortering, detaljflikar och bilagor. Prova korrekt och osäker PDF-koppling, dubblett, behörighet och export. |
| Ärenden och uppgifter | Skapa från Översikt och Lokaler med rätt lokal/verksamhet/KST. Validera felinmatning, spara, ändra status, lägg en personlig påminnelse och avsluta. Ladda om och verifiera vad som sparats. Prova läsbehörighet, nekad ändring och 0 kr respektive kostnadsföring. |
| Projekt och årshjul | Skapa projekt från tomt formulär och mall. Prova checklistor, flikar, datum över ett årsskifte, år/kvartal/månad/sökning och skapa ärende från kontroll med och utan lokal. Verifiera att upprepad åtgärd inte skapar en extra post. |
| Lagring, försörjning och roller | Kontrollerad import utan skrivning, export, backup och separat återställning; verifiera länkar och vilka filer som inte omfattas. Prova minst admin, redigerare och läsare, avstängda moduler och två separata testanvändare. |

Vid ändring: kör `npm run lint`, `npm test` och `npm run build`, reproducera
det rapporterade felet via användarens ingång och lägg till ett automatiskt
test där det går. Skriv vilka scenarier som passerat, vad som avvek och vad
som saknade testmiljö. Ett lyckat bygge är inte en godkänd release.

## Fastigheter i första lokala leveransen

Markören `.fastighet-fastigheter-pilot` i den portabla appmappen slår på läsläget.
En lokal administratör kan i stället välja `"fastigheterPilot": true`
eller `false` i FASTIGHETSSYSTEM-start.json. Direkt serverstart kräver
`FASTIGHET_FASTIGHETER_PILOT=1` och `HOST=127.0.0.1` (eller `::1`).
Kör inte läsläget via proxy eller på en delad webbserver. Skydda själva
databasmappen med ordinarie åtkomsträttigheter.

Prova från en ren webbläsarprofil: Fastigheter öppnas direkt, listan kan
sökas, ingen annan modul har innehåll utan inloggning och ett vanligt
konto kan inte logga in. Endast lokala aktiva objekt och enkla listfält
ska hämtas. Kontrollera att admin kan logga in, underhålla via ordinarie vy
och faktiskt logga ut till samma läsläge. Prova detta på den kopia av
databasen som används för releasetestet, aldrig mot arbetsdatabasen.


<a id="todo-testa-motestranskribering"></a>
## TODO: Testa mötestranskribering

**Status: väntar på praktiskt godkännande.** Funktionen ingår i testbygget `v0.1.3-rc` (inklusive tal- och MP3-workers). Publicerade `v0.1.2` innehåller den inte. Kod- och paketkontroll är inte godkänt mikrofon- eller transkriberingstest. Ingen verklig mötesinspelning behövs för detta ärende.

- [ ] **Starta rätt bygge:** använd separat testdatabas och testprofil. Logga in med projektredigering, öppna ett fiktivt projektmöte och kontrollera att **Spela in och transkribera** finns. Byt till läsroll och kontrollera att knappen saknas.
- [ ] **Mikrofon:** börja med nekad behörighet; appen ska visa en begriplig åtgärd och inte börja spela in. Tillåt mikrofonen via localhost/HTTPS, använd en kort uppläst svensk testfras, kontrollera startindikator och **Stoppa inspelning**. Kontrollera att webbläsarens mikrofonindikator upphör.
- [ ] **Ljudfil:** provlyssna, spara MP3 eller originalformat, stäng dialogen och öppna filen igen med **Öppna sparad ljudfil**. Prova ogiltigt format eller tom fil utan att appen fastnar.
- [ ] **Första svenska transkriberingen:** ny webbläsarprofil med godkänd nätåtkomst till modellvärden. Kontrollera nedladdningsstatus (cirka 185 MB), att det blir svensk text från den fiktiva frasen och att namn/siffror går att rätta. Kontrollera i nätverkspanelen att endast modell/runtime hämtas och att inget ljud eller transkript skickas.
- [ ] **Cache och fel:** kör igen i samma profil med nätet avstängt; notera utfallet i stället för att anta att cache fungerar. Prova avbruten nedladdning eller **Avbryt transkribering** och kontrollera att ljudet fortfarande kan spelas/sparas.
- [ ] **Export och stängning:** kopiera text, spara `.txt`, välj **Stäng och släng**, öppna dialogen på nytt. Kontrollera att inget utskrivet material finns i projektets protokoll eller databaskopia om du inte själv har lagt in det.
- [ ] **Miljö och redovisning:** verifiera separat Windows och Linux samt avsedda webbläsare; mobil och lång inspelning markeras bara testade om de verkligen provats. Skriv byggrevision, datum, apparat/webbläsare, nätläge och resultat. Använd inga riktiga mötesljud i loggar eller bilagor.

Kort fiktiv provfras: ”På testmötet beslutade vi att kontrollera lokalen den femtonde januari. Budgeten är tre tusen kronor.”

## Databasval vid första start

Admin väljer arbetsfil vid första lokala start. Ett befintligt adminlösenord i filen kan användas, annars kan Admin aktiveras för den valda databasen. Testläge är inte ett krav. Servern importerar till en ny, konfigurerad serverfil; filval från webbläsaren är inte en skrivkoppling till originalet. Finns en serverfil aktiveras Admin där utan att importera över filen. Nätverksanslutna instanser kan inte initieras utan inloggning. Fastighetspilotens läsvy är oförändrad.

Verifiera med `node tests/login-setup-local.mjs` och `node tests/fastigheter-pilot.mjs` efter `npm run build`. Använd fiktiv JSON och verifiera uppstart via SH respektive BAT innan stabil publicering.

