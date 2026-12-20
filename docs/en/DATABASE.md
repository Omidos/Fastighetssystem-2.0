# Database, integration and migration (English summary)

Swedish primary document: [../DATABAS.md](../DATABAS.md).

- Local-first storage: JSON file or SQLite, optional sync via a shared
  folder (e.g. OneDrive) with conflict logging that preserves both values.
- Easy integration/migration is a design principle: complete JSON export
  with schema version, CSV per collection, and generic SQL dumps for
  SQLite, PostgreSQL and MySQL, available in the app, via API and via CLI
  (`node scripts/migrate-db.mjs export.json --format sql --dialect postgres`).
- First-run setup choices (organisation, city, contact, active/visible
  modules, coordinator password choice, default language) are stored in
  the database (`moduleConfig.setup`) and travel with sync, export and
  migration. Property Assistant's learned weights likewise live in the same database.
- Honest coupling note: folder sync does not follow to a central database;
  the migration path is export → SQL import.
