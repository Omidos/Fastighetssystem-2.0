# Release v2026.12.22 (English summary)

Maintenance release. Demo builds now use a separate output directory. Maintenance planning now follows Access Inventory in the menu. Component forms and replacement actions fit phone screens.

Swedish primary release notes: [../../RELEASE.md](../../RELEASE.md).

Start with exactly one start file per OS: `Starta-Fastighetssystem.bat`
(Windows) or `Starta-Fastighetssystem.sh` (Linux), then open
http://localhost:3000. First run guides you through Admin password,
administration/city/contact and default language, then active modules,
modules visible to the Premises Coordinator, disabled modules, and
whether the coordinator may log in without a password (trusted local
network only). Admin always sees all modules and unlocks more over time.

New: first-run guide with per-role module visibility enforced server-side;
relocation/start checklists with dependencies (IT/access/alarm/intercom
only after construction is complete) and logged overrides; guided needs
analysis approved by the operation; change log with cost/delay totals and
Property Assistant late-change warnings; project module with ready-made checklist;
first-line checklists; progressive disclosure; Swedish default with
English auto-detected for everyone outside Sweden; strict GDPR, invented
demo data only, no licence chosen yet.

## Start file only the first time — then everything is managed in the system

`Starta-Fastighetssystem.bat` (Windows) / `Starta-Fastighetssystem.sh` (Linux)
only does the first-time check: finds/installs Node if needed, checks
dependencies, detects the first run, starts the server and opens the browser.
After that **everything is managed from the Admin settings in the system** —
no file editing and no re-running setup:

- Modules and roles: which modules are active/disabled and visible to the
  coordinator (Lokalsamordnare); the admin unlocks new modules gradually and
  always sees everything.
- Password policy: whether the coordinator requires a password or may log in
  without one.
- Organisation/administration and city, contact details.
- Language: Swedish by default, English, auto-detection and manual switching.
- Bug reports: enable/disable GitHub sync, choose the repo, review the queue
  and approve each anonymised report before it is sent.
- Updates: "Check for updates" fetches the public release with no
  username/password; the admin confirms, the checksum is verified and the
  database is backed up before upgrading.
- Backup/export/migration (JSON/CSV/SQL) and Property Assistant's learning
  (export or reset) — all under Settings.

New in v2026.12.20.1: the AI core is now called **Property Assistant**
(Swedish: Fastighetshjälpen; learned data is preserved). Self-healing
watchdog (`--watch`, autostart on login, automatic port choice, no
duplicates), admin maintenance mode with scheduled upcoming-maintenance
notice and system health/restart, update rollback on failed start, an
optional guided tour from the ? help (also in the demo, resumable, never
forced), and a screenshot presentation in the README and demo.
See [OPERATIONS.md](OPERATIONS.md).
