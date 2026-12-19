# Lathundar: Fastighetssystem
Alla namn, nummer och situationer i guiden är fiktiva.

## Starta och hitta en lokal
1. Första gången, följ [pilotstarten](../distribution/README.md). Sedan klickar du på **Fastighetssystem** på skrivbordet. Logga in med ditt eget appkonto.
2. Öppna **Lokaler**. Sök på namn, adress, objektnummer eller verksamhet. Exempel: **Exempelgården**, objekt **9001**.
3. Öppna raden för att se ljust formaterad dialog, verksamheter, dokument och kontakter. Vilka flikar du ser beror på behörigheten.

## Rätta en felaktig uppgift
Öppna lokalen, välj pennikonen, kontrollera att objektnumret är rätt, ändra uppgiften och spara. Flytta inte verksamhetens kategori eller kostnadsställe till lokalen. Arkivera i stället för att radera en post om den inte ska synas. Permanent radering är en separat adminåtgärd.

## Registrera ärende och beställning
Välj **Ny** på Översikt eller öppna rätt modul och dess skapa-dialog. Sök fram lokal, välj verksamhet och kostnadsställe om flera finns och kontrollera utfallet innan du sparar. Om ett eget kostnadsställe behövs, skriv bara in det på ärendet. Ändra status stegvis och använd avsluta först när du är klar. Översiktens snabbregistrering lämnar dig på Översikt.

## Håll koll på projekt och ekonomin
Ett enkelt nytt projekt behöver framför allt lokal, tydligt namn, ansvarig och uppskattad kostnad. Kontrollera budget och utfall var för sig. I Beställningslistan visar filter antal och totalsummor för matchande rader. Öppna en länkad rad för att kontrollera ärende eller projekt i sitt sammanhang.

## Databaskoppling (`Koppla DB` & `Koppla bort`)
Längst ner på inloggningssidan (och under **Admin → Verktyg → Databashantering**) ser du aktuell programversion samt vilken databas som är ansluten (`fastighet.db (SQLite)`), eller om appen är i **tomt läge (frånkopplad)**.

- **Koppla bort:** Kopplar bort databasen från den aktiva sessionen, tömmer visad data (0 poster) och spärrar all skrivning tills en databas kopplas igen. Filen på disk raderas aldrig.
- **Koppla DB:** Återansluter `fastighet.db` från startmappen (eller läser in en vald JSON-export utan att skriva över en befintlig aktiv databas).

## Admin-menyn `Verktyg`
Endast inloggad **Admin** ser menyn **Verktyg** i toppmenyn:
1. **Databastabeller:** Bläddra i alla SQLite-tabeller, klicka på främmande nycklar (t.ex. `→ Exempel Ägare AB`) för att hoppa direkt till kopplad post, redigera celler direkt med versionskontroll, samt använd **Kopiera för Excel** och **Klistra in från Excel** (med förhandsvisning och validering före sparning).
2. **Databashantering:** Status för `fastighet.db`, antal säkerhetskopior i `backup/`, samt **Koppla DB** / **Koppla bort**.
3. **RCO-analys:** Lokal logganalys och GDPR-tvätt direkt i webbläsarens arbetsminne (RAM).

## Design: Täthetslägen, Bakåt-knapp & Formulärutkast
- **Täthet:** Under **Inställningar → Tema & CSS** kan du välja mellan **Kompakt**, **Standard** och **Luftig** för att anpassa avstånd i tabeller, knappar och kort.
- **Bakåt-knappen (dator & mobil):** Webbläsarens och mobilens Bakåt-knapp går nu tillbaka till föregående vy i Fastighetssystem i stället för att lämna sidan.
- **Automatiska utkast:** Påbörjad text i *Nytt ärende* och *Nytt projekt* sparas automatiskt lokalt i webbläsaren om sidan råkar laddas om, och rensas direkt när du sparar.

## Backup och uppdatering
Lägg alltid startmappen `fastighetfastighet` **utanför OneDrive**. Appen skapar dagliga konsekventa SQLite-kopior i `backup/` (samt före uppdatering och rensning). Kopiera bara färdiga säkerhetskopior till godkänd lagring — synka aldrig en aktiv `fastighet.db`.

Öppna **Inställningar → Uppdatering**. När en ny version finns visas en tydlig ruta med **Uppdatera nu**. Förlopp visas endast under uppdatering, och versionsnoteringar och tekniska detaljer är valfria. Om anslutningen bryts under omstart, vänta tills systemet svarar. Ladda vid behov om sidan och kontrollera versionsnumret innan du försöker igen.

## Visa systemet för andra
Aktivera **Presentation** med administratörsbehörighet, välj målgrupp och starta visningen. Använd bara den fiktiva demon när gränssnittet visas för någon som inte har tillgång till arbetsdatan. I de rensade instruktionerna ingår ingen skarp larmrutin, ritning eller leverantörsbilaga; följ godkända interna instruktioner för sådana uppgifter.

<a id="spela-in-och-transkribera-ett-mote"></a>
## Spela in och transkribera ett möte

Mötestranskriberingen är tillgänglig i den fulla appvyn (kräver projektets redigeringsbehörighet, ej i den begränsade lokalsamordnarvyn).

1. Öppna **Projekt → [ditt testprojekt] → Möten & Protokoll**. Välj ett möte och **Spela in och transkribera**. Projektets redigeringsbehörighet krävs.
2. För mikrofon: informera deltagarna, följ verksamhetens regler, kryssa i rutan och välj **Starta inspelning**. Ge webbläsaren mikrofonåtkomst på localhost eller HTTPS. Välj **Stoppa inspelning** när du är klar. Alternativt väljer du **Öppna sparad ljudfil**.
3. Provlyssna och välj **Spara MP3** (eller **Spara ljudfil** om originalformatet behölls). Håll fliken öppen tills filen sparats. Appen kan spela in upp till 60 minuter; en importerad fil får vara högst 64 MB och måste kunna avkodas av webbläsaren.
4. Välj **Transkribera på svenska**. Första gången hämtas Whisper-modellen från Hugging Face (cirka 185 MB), så nätåtkomst krävs för en ny profil utan modellcache. Själva ljudet och texten behandlas lokalt. Räkna inte med offlinefunktion förrän just din webbläsare har testats.
5. Kontrollera namn, siffror och beslut. Välj **Kopiera text** eller **Spara text**. Det här skapar inget mötesprotokoll automatiskt och skickar inget till Copilot eller Teams. Stängning utan egen export kan kasta utkastet.

Denna funktion startar ingen automatisk inspelning och fångar inte ett Teams-möte via en integration. Använd ett fiktivt prov enligt [TODO: testa mötestranskribering](KVALITETSKONTROLL.md#todo-testa-motestranskribering) först.

### Admin – Arkiv
Under Verktyg → Arkiv kan administratör markera en eller flera arkiverade lokaler och verksamheter, återställa dem eller rensa dem permanent. Rensning kräver ordet RENSA och separat säkerhetskopia. Vid aktiv Team-Synk spärras fysisk rensning; arkivering och återställning fungerar som ändringshändelser. För att reparera tidigare saknade arkivhändelser, använd Databas & Synk → Skicka arkiveringar igen.
