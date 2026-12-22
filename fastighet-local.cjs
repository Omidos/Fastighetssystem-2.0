'use strict';

const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const net = require('node:net');
const { spawn, spawnSync } = require('node:child_process');

const root = __dirname;
const configPath = path.join(root, 'FASTIGHETSSYSTEM-start.json');
const windows = process.platform === 'win32';
const host = '127.0.0.1';
const stampPath = path.join(root, 'dist', '.fastighet-start-build');
const help = `Fastighetssystem lokal start
  --prepare             Installera projektets låsta beroenden och bygg appen.
  --check               Kontrollera projekt, bygg och vald databas utan att starta.
  --sqlite-root MAPP    Använd fastighet.db i en lokal portabel startmapp.
  --sqlite-backup MAPP  Skapa en konsekvent SQLite-säkerhetskopia och avsluta.
  --data-file SÖKVÄG    Använd en befintlig FASTIGHETSSYSTEM-databasfil.
  --port NUMMER         Välj port (standard: 3000).
  --no-browser          Starta utan att öppna webbläsaren.
Utan argument startar appen med inställningarna i FASTIGHETSSYSTEM-start.json.
Avsluta den lokala servern med Ctrl+C.`;

function parseArgs(args) {
  const opts = {};
  for (let i = 0; i < args.length; i++) {
    const key = args[i];
    if (['--help', '-h', '--prepare', '--check', '--no-browser'].includes(key)) {
      opts[key] = true;
    } else if (['--data-file', '--port', '--sqlite-root', '--sqlite-backup'].includes(key) && args[i + 1] && !args[i + 1].startsWith('--')) {
      opts[key] = args[++i];
    } else {
      throw new Error('Okänt eller ofullständigt alternativ: ' + key + '. Prova --help.');
    }
  }
  if (opts['--prepare'] && opts['--check']) throw new Error('Välj antingen --prepare eller --check.');
  const modes = ['--prepare', '--check', '--data-file', '--sqlite-root', '--sqlite-backup'].filter(key => opts[key]);
  if ((opts['--sqlite-root'] || opts['--sqlite-backup']) && modes.length !== 1) {
    throw new Error('SQLite-läget får inte kombineras med en annan databas eller startåtgärd.');
  }
  return opts;
}

function readJson(file, label) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch { throw new Error(label + ' går inte att läsa. Kontrollera sökväg och filrättigheter.'); }
  try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error(label + ' innehåller inte giltig JSON.'); }
}

function inside(base, child) {
  const rel = path.relative(base, child);
  return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep));
}

function validateProject() {
  const pkg = readJson(path.join(root, 'package.json'), 'Projektets package.json');
  if (!pkg?.scripts?.build || !/^tsx\s+server\.ts(?:\s|$)/.test(pkg?.scripts?.start || '')) {
    throw new Error('Detta ser inte ut som förväntad FASTIGHETSSYSTEM-projektkod. Packa upp den senaste kodexporten och lägg startfilerna bredvid package.json.');
  }
  const bundled = path.join(root, 'server.bundle.cjs');
  if (fs.existsSync(bundled) && fs.lstatSync(bundled).isFile()) {
    const source = fs.readFileSync(bundled, 'utf8');
    if (!source.includes('process.env.HOST') || !source.includes("'--port'") && !source.includes('"--port"')) {
      throw new Error('Den buntade serverfilen saknar förväntad lokal port-/adresskontroll.');
    }
    return pkg;
  }
  const server = path.join(root, 'server.ts');
  if (!fs.existsSync(server)) throw new Error('server.ts saknas i projektmappen.');
  const source = fs.readFileSync(server, 'utf8');
  if (!/\bconst\s+host\s*=\s*\(\s*process\.env\.HOST\s*\|\|/.test(source) ||
      !/\.listen\(\s*port\s*,\s*host\s*,/.test(source) ||
      !source.includes("'--port'")) {
    throw new Error('Serverversionen har inte den förväntade inställningen för lokal adress och port. Starten avbryts i stället för att öppna något på nätverket.');
  }
  return pkg;
}

function validateDb(setting) {
  if (typeof setting !== 'string' || !setting.trim()) {
    throw new Error('Ingen databas är vald. Kopiera fastighet-start.example.json till FASTIGHETSSYSTEM-start.json och ange dataFile, eller använd --data-file.');
  }
  const chosen = path.resolve(root, setting.trim());
  let db;
  try { db = fs.realpathSync(chosen); }
  catch { throw new Error('Hittar inte den valda databasen: ' + chosen + '\nIngen ny databas skapades.'); }
  if (!fs.statSync(db).isFile() || !/\.json$/i.test(db)) throw new Error('Databasen måste vara en befintlig JSON-fil.');
  for (const dir of ['public', 'dist', '.git', 'node_modules', 'runtime']) {
    const location = path.join(root, dir);
    const canonical = fs.existsSync(location) ? fs.realpathSync(location) : location;
    if (inside(location, chosen) || inside(canonical, db)) throw new Error('Databasfilen får inte ligga i ' + dir + '. Välj en separat datamapp.');
  }
  try {
    fs.accessSync(db, fs.constants.R_OK | fs.constants.W_OK);
    fs.accessSync(path.dirname(db), fs.constants.R_OK | fs.constants.W_OK);
  } catch { throw new Error('Servern behöver läs- och skrivrätt till den valda filen och dess mapp. Använd en behörig arbetsmapp, inte adminläge.'); }
  const bundle = readJson(db, 'Databasen');
  if (!bundle?.data || !Array.isArray(bundle.data.properties)) {
    throw new Error('Filen är inte en komplett FASTIGHETSSYSTEM-databas/backup med data.properties. Ingen import görs automatiskt.');
  }
  if (!Array.isArray(bundle.data.users) || !bundle.data.users.some(u => u && u.role === 'admin' && u.active !== false && Boolean(u.passwordHash))) {
    console.warn('Obs: inget aktivt adminkonto med lösenordshash hittades i filen. Startfilerna skapar inga konton. Använd en kopia med etablerad lokal inloggning.');
  }
  return { file: db, count: bundle.data.properties.filter(p => p && !p.archived).length };
}

function npmCommand(args, env) {
  const cli = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  const useCli = fs.existsSync(cli);
  if (windows && !useCli) {
    throw new Error('npm hittades inte bredvid Node. Använd den officiella Windows-ZIP-filen med både Node och npm.');
  }
  const result = spawnSync(useCli ? process.execPath : 'npm', useCli ? [cli, ...args] : args,
    { cwd: root, env, stdio: 'inherit', shell: false });
  if (result.error) throw new Error('npm kunde inte köras: ' + result.error.message);
  if (result.status !== 0) throw new Error('npm ' + args[0] + ' misslyckades. Läs npm:s fel ovan.');
}

function prepare() {
  if (!fs.existsSync(path.join(root, 'package-lock.json'))) {
    throw new Error('package-lock.json saknas. För en reproducerbar byggning behövs låsfilen från samma kodversion.');
  }
  console.log('Förbereder projektet lokalt. Första gången kan npm behöva internetåtkomst enligt datorns IT-regler.');
  const setupEnv = { ...process.env };
  delete setupEnv.NODE_ENV;
  const key = Object.keys(setupEnv).find(k => k.toUpperCase() === 'PATH') || 'PATH';
  setupEnv[key] = path.dirname(process.execPath) + path.delimiter + (setupEnv[key] || '');
  npmCommand(['ci', '--include=dev', '--no-audit', '--no-fund'], setupEnv);
  npmCommand(['run', 'build'], setupEnv);
  if (!fs.existsSync(path.join(root, 'dist', 'index.html'))) throw new Error('Bygget skapade inte dist/index.html.');
  fs.writeFileSync(stampPath, new Date().toISOString() + '\n');
  console.log('Klart. Kör Starta-Fastighetssystem igen när du har valt databas.');
}

function checkBuild() {
  const hasBundledServer = fs.existsSync(path.join(root, 'server.bundle.cjs'));
  if (!fs.existsSync(path.join(root, 'dist', 'index.html')) || (!hasBundledServer && !fs.existsSync(path.join(root, 'node_modules', 'tsx')))) {
    throw new Error('Projektet är inte byggt i den här mappen. Kör Starta-Fastighetssystem med --prepare först.');
  }
  if (hasBundledServer && !fs.existsSync(path.join(root, 'src'))) return;
  // Avvisa ett uppenbart äldre byggresultat. Kör ändå --prepare efter byte av kodversion.
  const stamp = fs.statSync(fs.existsSync(stampPath) ? stampPath : path.join(root, 'dist', 'index.html')).mtimeMs;
  const watched = ['src', 'package.json', 'package-lock.json', 'index.html', 'vite.config.ts'];
  function changed(filename) {
    if (!fs.existsSync(filename)) return false;
    const stat = fs.lstatSync(filename);
    if (stat.isSymbolicLink()) return false;
    return stat.isDirectory() ? fs.readdirSync(filename).some(x => changed(path.join(filename, x))) : stat.mtimeMs > stamp + 1000;
  }
  if (watched.some(x => changed(path.join(root,x)))) throw new Error('Koden är nyare än det lokala bygget. Kör --prepare för att bygga rätt version.');
}

function ensureFree(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', () => reject(new Error('Port ' + port + ' är upptagen eller otillgänglig. Kör den ordinarie startfilen (Starta-Fastighetssystem.bat/Starta-Fastighetssystem.sh) för säker stopp och omstart. Ingen annan process stoppades.')));
    probe.listen({ host, port, exclusive: true }, () => probe.close(resolve));
  });
}

function isHealthy(port) {
  return new Promise(resolve => {
    const req = http.get({ host, port, path: '/api/health', timeout: 800 }, res => {
      res.setEncoding('utf8');
      let body = '';
      res.on('data', chunk => { if (body.length < 8192) body += chunk; else req.destroy(); });
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          resolve(res.statusCode === 200 && data.ok === true && Number.isInteger(data.properties) ? data : null);
        } catch { resolve(null); }
      });
      res.on('error', () => resolve(null));
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(null));
  });
}

function openBrowser(url) {
  if (!windows && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return;
  const opener = windows ? 'explorer.exe' : 'xdg-open';
  const p = spawn(opener, [url], { detached: true, shell: false, windowsHide: true, stdio: 'ignore' });
  p.once('error', () => console.log('Öppna adressen manuellt i webbläsaren.'));
  p.unref();
}

async function start(db, port, browser, fastigheterPilot) {
  await ensureFree(port);
  const env = {
    ...process.env, HOST: host, PORT: String(port), NODE_ENV: 'production',
    FASTIGHET_DATA_DIR: db.sqliteRoot ? '' : path.dirname(db.file), FASTIGHET_DB_FILE: db.sqliteRoot ? '' : path.basename(db.file),
    FASTIGHET_FASTIGHETER_PILOT: fastigheterPilot ? '1' : '0',
  };
  if (db.sqliteRoot) env.FASTIGHET_SQLITE_ROOT = db.sqliteRoot;
  else delete env.FASTIGHET_SQLITE_ROOT;
  delete env.TRUST_PROXY;
  const control = process.env.FASTIGHET_WINDOWS_CONTROL_DIR;
  const managed = Boolean(control && path.isAbsolute(control) && fs.existsSync(control) && fs.statSync(control).isDirectory());
  delete env.FASTIGHET_WINDOWS_CONTROL_DIR;
  if (managed) env.FASTIGHET_MANAGED_SHUTDOWN = '1';
  const bundledServer = path.join(root, 'server.bundle.cjs');
  const serverArgs = fs.existsSync(bundledServer)
    ? [bundledServer, '--port', String(port)]
    : ['--import', 'tsx', 'server.ts', '--port', String(port)];
  const child = spawn(process.execPath, serverArgs,
    { cwd: root, stdio: managed ? ['ignore','pipe','pipe','ipc'] : 'inherit', env, shell: false, windowsHide: managed });
  if (managed) {
    // Limit console output per launch, but keep draining both streams to avoid blocking the server.
    let remaining = 256 * 1024;
    const write = chunk => {
      if (remaining <= 0) return;
      const part = chunk.subarray(0, remaining);
      remaining -= part.length;
      process.stderr.write(part);
    };
    child.stdout.on('data',write);
    child.stderr.on('data',write);
  }
  let ended = false;
  let shutdown = false;
  const halt = () => {
    if (ended || shutdown) return;
    shutdown = true;
    if (managed && child.connected) {
      child.send({ method: 'stop-local-fastighet' }, error => {
        if (error && !ended) console.error('Kunde inte be den lokala appen att stänga: ' + error.message);
      });
    } else {
      child.kill('SIGTERM');
    }
  };
  process.on('SIGINT', halt);
  process.on('SIGTERM', halt);
  const exit = new Promise(resolve => {
    child.once('error', error => { ended = true; console.error('Servern gick inte att starta:', error.message); resolve(1); });
    child.once('exit', (code, signal) => { ended = true; resolve(shutdown ? 0 : (code ?? (signal ? 1 : 0))); });
  });
  const stopPoll = managed ? setInterval(() => {
    if (fs.existsSync(path.join(control, 'stop'))) return halt();
    const probe = path.join(control, 'probe');
    if (fs.existsSync(probe)) {
      try {
        const nonce = fs.readFileSync(probe, 'utf8');
        if (/^[a-f0-9]{32}$/.test(nonce)) {
          fs.writeFileSync(path.join(control, 'reply-' + nonce), String(process.pid), { flag: 'wx', mode: 0o600 });
        }
      } catch { /* The requester may already have removed the probe or received the reply. */ }
    }
  }, 300) : null;
  void exit.then(() => {
    if (stopPoll) clearInterval(stopPoll);
    process.removeListener('SIGINT', halt);
    process.removeListener('SIGTERM', halt);
    if (managed) {
      try { fs.rmSync(path.join(control, 'ready'), { force: true }); } catch { /* diagnostic marker only */ }
    }
  });
  const url = 'http://' + host + ':' + port + '/';
  let health = null;
  for (let i = 0; i < 80 && !ended && !shutdown; i++) {
    health = await isHealthy(port);
    if (health || ended) break;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  if (!health && !ended && !shutdown) {
    console.error('Servern svarade inte på lokal hälsokontroll. Stoppar denna lokala start.');
    halt();
    await exit;
    return 1;
  }
  if (health && !ended && !shutdown) {
    console.log('\nFASTIGHET kör lokalt: ' + url + '\nDatabas: ' + (db.sqliteRoot ? path.join(db.sqliteRoot,process.env.FASTIGHET_SQLITE_NAME || 'fastighet.db') : db.file) +
      (managed ? '\nAppen kör i bakgrunden.' : '\nHåll fönstret öppet. Ctrl+C stoppar servern.'));
    if (db.count > 0 && health.properties === 0) {
      console.warn('Varning: filen har lokaler men servern rapporterar noll. Spara inga ändringar förrän datakällan är kontrollerad.');
      if (managed) {
        halt();
        await exit;
        return 1;
      }
    } else {
      if (managed) {
        try {
          fs.writeFileSync(path.join(control, 'ready'), String(process.pid), { flag: 'wx' });
        } catch (error) {
          halt();
          await exit;
          throw error;
        }
      }
      if (browser) openBrowser(url);
    }
  }
  return exit;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts['--help'] || opts['-h']) { console.log(help); return 0; }
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) throw new Error('Node.js 22.12 eller nyare krävs. En aktuell LTS-version rekommenderas.');
  const pkg = validateProject();
  if (opts['--prepare']) { prepare(); return 0; }
  const sqliteFolder = opts['--sqlite-root'] || opts['--sqlite-backup'];
  const sqliteRoot = sqliteFolder ? fs.realpathSync(path.resolve(sqliteFolder)) : null;
  if (sqliteRoot && major < 24) throw new Error('SQLite-läget kräver Node.js 24 LTS eller nyare.');
  if (opts['--sqlite-backup']) {
    const bundledBackup = path.join(root, 'preUpdateBackup.bundle.cjs');
    const backupArgs = fs.existsSync(bundledBackup)
      ? [bundledBackup]
      : ['--import', 'tsx', 'server/sqlite/preUpdateBackup.ts'];
    const result = spawnSync(process.execPath, backupArgs, {
      cwd: root, env: { ...process.env, HOST: host, FASTIGHET_SQLITE_ROOT: sqliteRoot }, stdio: 'inherit', shell: false,
    });
    if (result.error || result.status !== 0) throw new Error('SQLite-säkerhetskopian misslyckades. Ingen uppdatering ska göras.');
    return 0;
  }
  const cfg = fs.existsSync(configPath) ? readJson(configPath, 'FASTIGHETSSYSTEM-start.json') : {};
  if (!cfg || Array.isArray(cfg) || typeof cfg !== 'object') throw new Error('FASTIGHETSSYSTEM-start.json måste innehålla ett JSON-objekt.');
  const envPath = process.env.FASTIGHET_DATA_DIR ? path.join(process.env.FASTIGHET_DATA_DIR, process.env.FASTIGHET_DB_FILE || 'fastighet-databas.json') : undefined;
  const db = sqliteRoot ? { sqliteRoot } : validateDb(opts['--data-file'] || cfg.dataFile || envPath);
  const port = Number(opts['--port'] || cfg.port || process.env.FASTIGHET_PORT || 3000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Välj en port från 1024 till 65535.');
  checkBuild();
  if (opts['--check']) {
    console.log(`Klar för lokalt startförsök: Fastighetssystem ${pkg.version || ''}, Node ${process.versions.node}, ${db.count} aktiva lokaler i vald fil. Ingen server startades och inget skrevs till databasen.`);
    return 0;
  }
  const fastigheterPilot = cfg.fastigheterPilot ?? (process.env.FASTIGHET_FASTIGHETER_PILOT === '1' ||
    (process.env.FASTIGHET_FASTIGHETER_PILOT === undefined && fs.existsSync(path.join(root, '.fastighet-fastigheter-pilot'))));
  return start(db, port, cfg.openBrowser !== false && !opts['--no-browser'], !sqliteRoot && fastigheterPilot === true);
}

main().then(code => { process.exitCode = code; }).catch(error => {
  console.error('Fastighetssystem start: ' + error.message);
  process.exitCode = 1;
});
