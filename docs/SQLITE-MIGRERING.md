# SQLite och portabel lokal drift

SQLite-läget startas explicit med `node fastighet-local.cjs --sqlite-root MAPP`.
Vanlig appstart och AI Studios inloggning i andra miljöer behöver inte byta databas.
I SQLite-läget är databasen `fastighet.db` i den valda **lokala, osynkade** mappen.

## Arbetsflöde

1. Använd **Admin** i toppmenyn och koppla en FASTIGHETSSYSTEM-backup vid första start.
   Befintlig arbetsfil eller befintlig SQLite-fil skrivs inte över av importen.
2. Efter aktivering öppnar appen direkt i Fastigheter. Det lokala
   samordnarläget kan läsa och redigera fastigheter och verksamheter, men kan
   inte öppna övriga moduler eller logga in med lösenord.
3. Admin loggar in med lösenord och använder det vanliga gränssnittet.
   Efter utloggning visas Fastigheter igen.
4. Appen skapar dagliga ögonblickskopior och portabla startaren gör en
   säkerhetskopia före uppdatering. Återställ inte en backup under pågående
   drift. Originalexporten ska ligga kvar separat.

Import rapporterar beteckningar som har ändrats eller inte kunnat tolkas, så
att de kan granskas mot originalet. Den skyddade Admin-vägen `/api/admin/sqlite/migration-report` returnerar post-ID och orsak. Objektnummer kommer från Fastighetssystem och sparas
som text. Adresser och verksamheter ska inte ligga i fastighetsbeteckningen.
Vid en versionskonflikt sparas inget förrän användaren har granskat den nya
versionen. En avsiktlig överskrivning kan också blockeras om någon hunnit
ändra posten igen.

## Driftgräns

**Kör aldrig flera lokala exemplar mot synkade kopior av den aktiva databasen.**
SQLite-transaktioner, versionskontroll och låsfil fungerar mot en och samma
lokala fil. OneDrive ger inte en gemensam transaktion mellan datorer. Synka
endast färdiga säkerhetskopior enligt verksamhetens lagringsregler. Samtidigt
arbete från flera datorer kräver en gemensam tjänst som ensam äger databasen,
med godkänd nätverksåtkomst och användarbehörighet. Det är inte aktiverat här.

## Extern verifiering

Ingen adress skickas automatiskt i SQLite-läget. Funktionen för Admin kan öppna
[Exempelkommunensatlas](https://exempel.se/kartor) efter uttryckligt val av publik adress,
och hjälper till att hitta Exempelkommunens publicerade verksamhetsinformation.
Det är manuell granskning, inte ett automatiskt FASTIGHETSSYSTEM-register. Utebliven träff
bevisar inte att FASTIGHETSSYSTEM-koppling saknas. Ingen godkänd automatisk primärkälla för
FASTIGHETSSYSTEM-tillhörighet har verifierats. Det publika [Nominatim-API:t](https://operations.osmfoundation.org/policies/nominatim/)
har villkor som begränsar automatiskt framtagna integrationer och kräver att
konfidentiellt material inte skickas dit.

## Verifiering

Kör `npm ci`, `npm run lint`, `npm test`, `npm run build`,
`node tests/sqlite-express-smoke.mjs` och `node tests/sqlite-local-roles.mjs`.
På Linux: `node tests/sqlite-release-launch.mjs`. Verifiera Windows på
Windows, inklusive faktisk start och uppdatering, före stabil publicering.
Paketering och startfiler beskrivs i [distribution/sqlite](../distribution/sqlite/README.md).
Skicka aldrig en arbetsdatabas eller en säkerhetskopia till GitHub.
