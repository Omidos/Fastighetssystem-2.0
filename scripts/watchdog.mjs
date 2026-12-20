#!/usr/bin/env node
/**
 * Watchdog — systemet sköter sig själv.
 *
 * Startar servern, kontrollerar /api/health med timeout och startar om
 * automatiskt om den kraschar eller hänger sig (backoff, max försök).
 * Kollegan dubbelklickar bara på en ikon; ingen teknisk kunskap behövs.
 *
 * Användning:
 *   node scripts/watchdog.mjs [--port 3000] [--open] -- <serverkommando...>
 * Exempel:
 *   node scripts/watchdog.mjs --open -- node server.js
 *
 * Status skrivs till data/watchdog-status.json (inga personuppgifter).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function backoffMs(attempt, baseMs = 2000, maxMs = 60000) {
  return Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt));
}

export function shouldGiveUp(restartTimestamps, now, maxRestarts = 5, windowMs = 600000) {
  return restartTimestamps.filter((t) => now - t < windowMs).length >= maxRestarts;
}

export async function probeHealth(port, timeoutMs = 3000, fetchFn = fetch) {
  try {
    const res = await fetchFn(`http://127.0.0.1:${port}/api/health`, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'manual',
    });
    if (!res.ok) return 'other';
    const body = await res.json().catch(() => null);
    return body && body.ok === true && typeof body.version === 'string' ? 'fastighet' : 'other';
  } catch {
    return 'unknown';
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const args = process.argv.slice(2);
  const sep = args.indexOf('--');
  const opts = sep >= 0 ? args.slice(0, sep) : args;
  const command = sep >= 0 ? args.slice(sep + 1) : [];
  const portIdx = opts.indexOf('--port');
  let port = portIdx >= 0 ? Number(opts[portIdx + 1]) || 3000 : 3000;
  const openBrowser = opts.includes('--open');
  if (!command.length) {
    console.error('Användning: node scripts/watchdog.mjs [--port 3000] [--open] -- <serverkommando...>');
    process.exit(2);
  }

  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dataDir = path.join(root, 'data');
  const statusPath = path.join(dataDir, 'watchdog-status.json');
  const writeStatus = (patch) => {
    try {
      fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
      let prev = {};
      try { prev = JSON.parse(fs.readFileSync(statusPath, 'utf8')); } catch { /* ny fil */ }
      fs.writeFileSync(statusPath, JSON.stringify({ ...prev, ...patch, updatedAt: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 });
    } catch { /* status är bästa-försök */ }
  };

  // Körs systemet redan? Öppna bara webbläsaren — starta aldrig en dubblett.
  // Upptagen port av annat program: välj nästa lediga, stoppa aldrig andras.
  const preferredPort = port;
  let portChosen = false;
  for (let i = 0; i < 6 && !portChosen; i++) {
    const candidate = preferredPort + i;
    const kind = await probeHealth(candidate, 1500);
    if (kind === 'fastighet') {
      console.log(`Fastighetssystem körs redan: http://127.0.0.1:${candidate}/`);
      writeStatus({ state: 'already-running', port: candidate });
      if (openBrowser) openUrl(`http://127.0.0.1:${candidate}/`);
      return;
    }
    if (kind === 'unknown') {
      port = candidate;
      portChosen = true;
      if (i > 0) console.log(`Port ${preferredPort} används av ett annat program. Systemet startar på port ${port} i stället — du behöver inte göra något.`);
    }
  }
  if (!portChosen) {
    console.error('Flera portar är upptagna av andra program. Stäng dem och dubbelklicka på ikonen igen, eller kontakta admin.');
    writeStatus({ state: 'error', error: 'portar upptagna' });
    process.exit(1);
  }

  const restarts = [];
  let attempt = 0;
  let stopping = false;
  process.on('SIGINT', () => { stopping = true; });
  process.on('SIGTERM', () => { stopping = true; });

  while (!stopping) {
    console.log(`Startar Fastighetssystem på http://127.0.0.1:${port}/ …`);
    writeStatus({ state: 'starting', port, attempt, lastRestartAt: new Date().toISOString() });
    const child = spawn(command[0], command.slice(1), {
      cwd: root,
      stdio: 'inherit',
      shell: false,
      windowsHide: true,
      env: { ...process.env, PORT: String(port), HOST: process.env.HOST || '127.0.0.1', FASTIGHET_WATCHDOG: '1' },
    });
    let exited = false;
    let exitCode = null;
    child.on('exit', (code) => { exited = true; exitCode = code; });
    child.on('error', () => { exited = true; exitCode = 1; });

    // Vänta tills servern svarar, öppna då webbläsaren en gång.
    let healthy = false;
    let failures = 0;
    const startedAt = Date.now();
    while (!stopping && !exited) {
      await sleep(3000);
      const kind = await probeHealth(port, 3000);
      if (kind === 'fastighet') {
        if (!healthy) {
          healthy = true;
          attempt = 0;
          console.log(`Fastighetssystem är igång: http://127.0.0.1:${port}/`);
          writeStatus({ state: 'running', port, pid: child.pid, startedAt: new Date(startedAt).toISOString(), restarts: restarts.length });
          if (openBrowser) openUrl(`http://127.0.0.1:${port}/`);
        }
        failures = 0;
      } else if (healthy || Date.now() - startedAt > 60000) {
        failures++;
        if (failures >= 3) {
          console.warn('Systemet svarar inte. Startar om det automatiskt…');
          writeStatus({ state: 'restarting', port, reason: 'svarar inte på hälsokontroll' });
          try { child.kill('SIGTERM'); } catch { /* redan borta */ }
          await sleep(5000);
          if (!exited) { try { child.kill('SIGKILL'); } catch { /* ok */ } }
          break;
        }
      }
    }
    if (stopping) {
      try { child.kill('SIGTERM'); } catch { /* ok */ }
      break;
    }
    // Admin begärde omstart via systemet (exitkod 75): starta direkt.
    if (exitCode === 75) {
      console.log('Omstart begärd av admin. Startar om…');
      writeStatus({ state: 'restarting', port, reason: 'admin-omstart' });
      continue;
    }
    restarts.push(Date.now());
    if (shouldGiveUp(restarts, Date.now())) {
      console.error('Systemet kunde inte starta efter flera försök. Kontakta admin — felinformation finns i data/watchdog-status.json.');
      writeStatus({ state: 'error', port, error: 'för många omstarter', restarts: restarts.length });
      process.exit(1);
    }
    const wait = backoffMs(attempt++);
    console.warn(`Systemet stannade. Startar om automatiskt om ${Math.round(wait / 1000)} sekunder…`);
    writeStatus({ state: 'restarting', port, attempt, restarts: restarts.length });
    await sleep(wait);
  }
}

function openUrl(url) {
  const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  try {
    const child = spawn(cmd, [url], { detached: true, stdio: 'ignore', shell: false, windowsHide: true });
    child.on('error', () => console.log(`Öppna ${url} i webbläsaren.`));
    child.unref();
  } catch {
    console.log(`Öppna ${url} i webbläsaren.`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('Watchdog-fel:', err?.message || err);
    process.exit(1);
  });
}
