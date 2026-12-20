# Operations, self-healing and maintenance

Goal: colleagues never need technical knowledge, and the admin does
not have to be support. The system looks after itself as far as possible.

## For colleagues — one icon is enough

- Double-click **Starta Fastighetssystem** (the desktop icon) or open
  the browser favourite.
- If the system is already running, the page simply opens — a duplicate
  is never started.
- If the page does not respond, double-click the icon again. The system
  checks itself, restarts on failure and opens the browser when ready.
- If the port is taken by another program, the system automatically
  picks the next free port and explains it in plain language. Other
  programs are never stopped.
- During maintenance a friendly page explains what is happening and
  when the system is expected back. Nothing to do.

## Self-healing (watchdog)

- Windows: `Starta-Fastighetssystem.bat --watch`
- Linux: `./Starta-Fastighetssystem.sh --watch`

The watchdog polls `/api/health` with a timeout. If the server crashes
or hangs (three missed checks) it restarts automatically with backoff.
After too many restarts in a short window it stops and writes error
info to `data/watchdog-status.json` — then contact the admin. No
personal data is stored in status or log files.

### Autostart on login

- Windows: `Starta-Fastighetssystem.bat --autostart` creates a Startup
  folder shortcut running the watchdog at login.
- Linux: `./Starta-Fastighetssystem.sh --autostart` creates a systemd
  user service; enable with
  `systemctl --user enable --now fastighetssystem`.

## Maintenance mode (admin)

Under **Settings → Modules → Maintenance & self-healing**:

- **Start maintenance now** with a message and expected return time.
  Colleagues (including the portal) see the maintenance page; admins
  can always log in and keep working.
- **Upcoming maintenance**: schedule start/end and a message.
  Colleagues see a notice in advance; it activates automatically.
- **System health**: version, port, uptime, watchdog status, restarts
  and scrubbed error info. **Restart the system** works when the
  watchdog is active.
- Turn maintenance on before updating, so nobody meets a dead page.

## Updates colleagues do not notice

Updates are fetched from the public release with no username or
password. The admin confirms, the SHA-256 checksum is verified, the
database is backed up before the swap and health is checked afterwards.
If the new version fails to start, the previous version is restored
automatically (rollback) — data, settings, modules and language are
always preserved.

## Guided tour (optional)

Press **?** and choose the guided tour for a step-by-step walkthrough per visible module. It never starts by itself, can be skipped or exited anytime, and resumes where you left off. Also available in the demo.
