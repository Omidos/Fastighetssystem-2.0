# Property Management System (Fastighetssystem)

[På svenska](README.md) · **[Product presentation (Swedish)](https://omidos.github.io/Fastighetssystem-2.0/presentation/)** · **[Live demo](https://omidos.github.io/Fastighetssystem-2.0/)**

A local-first operations system for property and premises coordination:
properties and premises, operations, cases, projects, agreements, keys,
installations, documents, economy and follow-up — in one web app.

The system ships as an empty app shell with no operational data. All data
is stored locally (JSON or SQLite) by whoever runs it, with optional sync
via a shared folder such as OneDrive. The repository contains only generic
code and invented example data. No real data has ever been placed here,
and none ever will be.

## Language

Swedish is the default language. English is available for everyone outside
Sweden: the system auto-detects language (`sv*` → Swedish, everyone else →
English for now), each user can switch manually, and the organisation
default is chosen in the first-run guide. The language registry
(`src/i18n/`) is built for more languages; missing strings fall back to
English, then Swedish. Translation currently covers navigation, overview,
properties/operations, cases/checklists, the project module, the first-run
guide, module settings and the demo intro; other strings remain Swedish
until translated.

## Presentation

Screenshots from the demo with invented data. Try it:
https://omidos.github.io/Fastighetssystem-2.0/ — press **?** and choose
the guided tour for an optional step-by-step walkthrough.

| Overview with Property Assistant insights | Property page, most important first |
|---|---|
| ![Overview with Property Assistant insights](public/screenshots/overview.svg) | ![Property page, most important first](public/screenshots/property.svg) |
| **Fault report with first-line checklist** | **Project checklist with dependencies** |
| ![Fault report with first-line checklist](public/screenshots/checklist.svg) | ![Project checklist with dependencies and change log](public/screenshots/project.svg) |
| **Admin: modules, maintenance & self-healing** | **Guided tour (optional)** |
| ![Admin settings with maintenance and self-healing](public/screenshots/setup.svg) | ![Guided tour of the system](public/screenshots/tour.svg) |

Self-healing: watchdog start (`--watch`) restarts on crash/hang,
autostart on login, maintenance mode with advance notice, and automatic
rollback if an update fails to start. See
[docs/en/OPERATIONS.md](docs/en/OPERATIONS.md).
Design principle: [visual first, text second](docs/en/DESIGN.md).


## Highlights

- Property and premises register with map, drawings and documents
- Component register and maintenance plan with a 10-year forecast
- Case handling with fault reports and first-line checklists. Customers
  never choose priority — it is set internally, new cases go to a triage
  queue, and target times are soft guidance, not hard SLA
- Projects with a ready-made checklist, relocation/start checklists with
  dependencies (IT and access control only after construction is complete),
  guided needs analysis approved by the operation, and a change log with
  cost and delay consequences
- **Property Assistant**, a local AI core (no cloud AI, no LLM): interprets Swedish
  free text, suggests category and internal priority with explanations,
  warns about duplicates, scores component risk, interprets and sorts
  folders of agreements and drawings, and learns from staff corrections.
  All processing happens in RAM only — no cache files in OneDrive — and
  learned weights are stored in the same database. See
  [docs/en/AI-CORE.md](docs/en/AI-CORE.md)
- Role-based permissions, module visibility per role, GDPR tooling
- Database portability: JSON/CSV/SQL export and migration to
  SQLite/PostgreSQL/MySQL — see [docs/en/DATABASE.md](docs/en/DATABASE.md)
- Strict GDPR compliance under EU rules and Malmö city rules — see
  [docs/en/GDPR.md](docs/en/GDPR.md)

## Getting started

Requirements: Node.js 20 or later (the start file can install portable Node).

- **Windows:** double-click `Starta-Fastighetssystem.bat`
- **Linux:** run `./Starta-Fastighetssystem.sh`

There is exactly one start file per operating system. It picks the right
mode automatically; run with `--help` for all modes. The server listens
only on your own computer by default (`127.0.0.1`) — open
http://localhost:3000.

First run shows a three-step guide: Admin password, administration/city/
contact and default language, then which modules are active, which are
visible to the Premises Coordinator, which are disabled entirely, and
whether the coordinator may log in without a password. Example start:
the coordinator begins with property/operations search only. **Admin
always sees all modules** and unlocks more over time under
Settings → Modules.

> Passwordless coordinator login is for trusted local networks only.
> Never expose the server to the internet with it enabled.

Release notes: [RELEASE.md](RELEASE.md) (Swedish) ·
[docs/en/RELEASE.md](docs/en/RELEASE.md) (English summary).

## Demo

The demo starts directly with invented example data, no login or server,
and saves nothing. Never enter real data in the demo.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Credits and inspiration:
[NOTICE.md](NOTICE.md). No licence has been chosen yet.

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
