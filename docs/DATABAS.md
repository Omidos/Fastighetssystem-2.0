# Databas, integration och migrering

Fastighetssystem är local-first (JSON eller SQLite lokalt, valbar synk via
delad mapp/OneDrive), men data är **inte inlåst**: allt kan exporteras till
öppna format och migreras till en annan databas, till exempel PostgreSQL.

## Designprinciper för ärenden

- **Prioritet sätts internt.** Kunden/hyresgästen väljer aldrig prioritet i
  felanmälan; publika endpoints ignorerar kundskickad prioritet. Nya
  kundärenden hamnar i triage-kön (*Ej prioriterade*) tills personal sätter
  intern prioritet 1–3.
- **Statusflöde:** Ny (mottagen) → Tilldelad → Pågår → Hos leverantör /
  Väntar → Klart → Stängd. Varje statusbyte tidsstämplas i ärendets historik.
  Kunden ser en förenklad status (Mottagen, Under handläggning, Åtgärd pågår,
  Väntar på komplettering, Klart, Stängd) — aldrig intern prioritet.
- **Riktvärden, inte strikt SLA.** Tider per prioritet (Prio 1: 4 t,
  Prio 2: 48 t, Prio 3: 120 t) är mjuka riktvärden för intern vägledning.
  Det finns inga hårda SLA-brottslarm eller eskaleringar.

## Datamodell i korthet

Data lagras som samlingar (collections) med text-id:n och relationer via
id-fält, till exempel `workorders.propertyId → properties.id` och
`occupancies.propertyId → properties.id`. Huvudsamlingar i exporten:

| Samling | Innehåll |
| --- | --- |
| `properties` | Fastigheter/lokaler |
| `occupancies` | Verksamheter/hyresgäster i fastigheter |
| `workorders` | Felanmälan och arbetsorder (status, intern prioritet, historik i `logs`) |
| `installations`, `equipment` | Installationer och utrustning |
| `registers_components` m.fl. | Komponentregister, underhåll, avtal, reservdelar |
| `projects`, `tasks`, `meetings`, `documents` | Projekt och dokument |
| `suppliers`, `propertyOwners`, `propertyManagers` | Leverantörer och ägare |
| `keys`, `boundaries`, `passageInventory` | Nycklar, gränsdragningar, passage/larm |
| `purchases`, `budgets`, `plannedActions` | Ekonomi |
| `attachments`, `propDocs` | Bilagor och fastighetsdokument |
| `users`, `todos`, `notifications`, `absences`, `news` | Användare och internt |

Det normaliserade relationsschemat (tabeller, kolumner, främmande nycklar)
finns i `src/utils/sqlMigration.ts` (`RELATIONAL_TABLES`) och kan laddas ner
som DDL för PostgreSQL, MySQL/MariaDB, SQL Server eller SQLite från
Import/Export i appen.

## Exportformat (admin)

Alla endpoints kräver admininloggning. Exporten innehåller aldrig
lösenordshashar.

| Endpoint | Format |
| --- | --- |
| `GET /api/export/portability.json` | Komplett JSON-export med schemaversion (`version`) |
| `GET /api/export/csv/:collection` | CSV för en samling, t.ex. `/api/export/csv/workorders` |
| `GET /api/export/sql?dialect=sqlite\|postgres\|mysql` | SQL-dump (CREATE TABLE + INSERT) |
| `GET /api/backup` | Backup-bundle (samma data, används av återställning) |
| `POST /api/import/validate-bundle` | Validera en exportfil före import (schemaversion m.m.) |
| `POST /api/restore` | Återställ/importera en bundle till en ny instans |

I appen: **Import/Export → Databasmigrering** erbjuder SQL-schema, komplett
SQL (schema + data), relationell JSON och CSV per samling.

Nästlade fält (t.ex. ärendehistorik `logs`, checklistor) JSON-kodas i
CSV-celler och SQL-textkolumner, så exporten är förlustfri. Den relationella
SQL-migreringen normaliserar dessutom kärntabellerna och behåller hela
posten i `raw_json` som säkerhetsnät.

## Migrera med CLI

```bash
# 1. Exportera JSON från appen (Import/Export eller /api/export/portability.json)
# 2. Konvertera till PostgreSQL:
node scripts/migrate-db.mjs fastighet-export.json --format sql --dialect postgres --out migration.sql
psql "$DATABASE_URL" -f migration.sql

# Eller SQLite / MySQL:
node scripts/migrate-db.mjs fastighet-export.json --format sql --dialect sqlite --out migration.sql
sqlite3 fastighet.db < migration.sql
node scripts/migrate-db.mjs fastighet-export.json --format sql --dialect mysql --out migration.sql

# Eller CSV per samling (för Excel/BI/andra system):
node scripts/migrate-db.mjs fastighet-export.json --format csv --out ./csv-export
```

Verktyget validerar schemaversionen och vägrar krypterade filer — exportera
okrypterad JSON för migrering. Import till en ny Fastighetssystem-instans
görs med `POST /api/restore` (eller återställning i appen) och är testad som
round-trip: export → import bevarar data.

## Integration

- **REST-API:** servern exponerar JSON-API under `/api/...` med
  sessionsinloggning och CSRF-skydd för skrivningar. Publika endpoints finns
  bara för kundportal (`/api/portal/...`), leverantörsportal och
  spårningslänk — de returnerar dataminimerade vyer.
- **Filintegration:** schemalägg hämtning av
  `/api/export/portability.json` eller CSV/SQL-exporterna ovan för BI,
  data warehouse eller andra verksamhetssystem.
- **Framtida databasadapter:** lagringen är samlad bakom
  `server/fastighetStorage.ts` och `server/storage.ts` med SQLite-läge i
  `server/sqlite/`. En PostgreSQL-adapter kan byggas mot samma
  samlingsmodell; i dag är den praktiska vägen export → SQL-migrering ovan.
  Känd koppling: OneDrive-synken bygger på händelsefiler i delad mapp och
  följer inte med vid byte till central databas — då ersätts synken av
  databasens egen samtidighetshantering.
