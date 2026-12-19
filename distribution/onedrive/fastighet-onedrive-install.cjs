'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');

const WIN = process.platform === 'win32';
const ONEDRIVE_ROOT = fs.realpathSync(__dirname);
const APP_DIR = path.join(ONEDRIVE_ROOT, 'app');
const SYNC_DIR = path.join(ONEDRIVE_ROOT, 'sync');
const RUNTIME_DIR = path.join(ONEDRIVE_ROOT, 'runtime');
const REPO = 'Omidos/Fastighetssystem-2.0';
const PREFERRED_PORTS = [3086, 3087];
const TAG_RE = /^v(\d{4})\.(\d{2})\.(\d{2})-(\d{4})$/;

function getColleagueLocalDir() {
  const dir = workstationDir();
  let parent = dir;
  while (!fs.existsSync(parent) && path.dirname(parent) !== parent) parent = path.dirname(parent);
  const actual = path.resolve(fs.realpathSync(parent), path.relative(parent, dir));
  for (const base of [ONEDRIVE_ROOT, process.env.OneDrive, process.env.OneDriveCommercial, process.env.OneDriveConsumer]) {
    if (!base) continue;
    const rel = path.relative(base, actual);
    if (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)) throw Error('Välj en lokal arbetsmapp utanför OneDrive.');
  }
  return dir;
}

function workstationDir() {
  if (process.env.FASTIGHET_LOCAL_WORK_DIR && process.env.FASTIGHET_LOCAL_WORK_DIR.trim()) {
    return path.resolve(process.env.FASTIGHET_LOCAL_WORK_DIR.trim());
  }
  if (WIN) {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(base, 'Fastighetssystem');
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
  return path.join(xdg, 'fastighet');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function resolveTarBin() {
  if (!WIN) return 'tar';
  const base = process.env.SystemRoot || 'C:\\Windows';
  for (const sub of ['Sysnative', 'System32']) {
    const candidate = path.join(base, sub, 'tar.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'tar.exe';
}

function probeFastighetHealth(port) {
  return new Promise((resolve) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 1200 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        if (body.length < 16384) body += chunk;
      });
      res.on('end', () => {
        try {
          const data = JSON.parse(body);
          if (res.statusCode === 200 && data && data.ok === true && Number.isInteger(data.properties)) {
            resolve({
              port,
              pid: Number.isSafeInteger(data.pid) ? data.pid : null,
              version: typeof data.version === 'string' ? data.version : null,
            });
            return;
          }
        } catch {
          // Not an Fastighetssystem server
        }
        resolve(null);
      });
      res.on('error', () => resolve(null));
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => resolve(null));
  });
}

function isPidAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err && err.code !== 'ESRCH';
  }
}

function killVerifiedFastighetPid(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0 || pid === process.pid) return;
  if (WIN) {
    spawnSync('taskkill.exe', ['/PID', String(pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
      shell: false,
    });
  } else {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Already exited
    }
  }
}

async function stopActiveFastighetInstances(localDir) {
  const stoppedPids = new Set();

  // 1. Check local run-state.json written by previous OneDrive launch
  const stateFile = path.join(localDir, 'run-state.json');
  if (fs.existsSync(stateFile)) {
    try {
      const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
      const health = state && Number.isInteger(state.port) ? await probeFastighetHealth(state.port) : null;
      if (health && health.pid && health.pid === state.pid) {
        console.log(`Stoppar aktiv FASTIGHETSSYSTEM-instans (PID ${health.pid}, port ${health.port})...`);
        killVerifiedFastighetPid(health.pid);
        stoppedPids.add(health.pid);
      }
    } catch {
      // Ignore stale state file
    }
  }

  // 2. Check standard Fastighetssystem ports (3086, 3087) via verified /api/health endpoint
  for (const port of PREFERRED_PORTS) {
    const health = await probeFastighetHealth(port);
    if (health && health.pid && !stoppedPids.has(health.pid)) {
      console.log(`Stoppar aktiv FASTIGHETSSYSTEM-server på port ${port} (PID ${health.pid}, version ${health.version || 'okänd'})...`);
      killVerifiedFastighetPid(health.pid);
      stoppedPids.add(health.pid);
    }
  }

  // Wait up to 10s for stopped PIDs to exit cleanly
  if (stoppedPids.size > 0) {
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      const stillAlive = Array.from(stoppedPids).filter(isPidAlive);
      if (stillAlive.length === 0) break;
      await sleep(250);
    }
    if (!WIN) {
      for (const pid of stoppedPids) {
        if (isPidAlive(pid)) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // Ignore
          }
        }
      }
    }
    try {
      fs.rmSync(stateFile, { force: true });
    } catch {
      // Ignore
    }
    console.log('Tidigare FASTIGHETSSYSTEM-instans stoppad.');
  }
}

function isPortFree(port) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.listen({ host: '127.0.0.1', port, exclusive: true }, () => srv.close(() => resolve(true)));
  });
}

async function pickFreePort() {
  for (const p of PREFERRED_PORTS) {
    if (await isPortFree(p)) return p;
  }
  throw new Error(`Portarna ${PREFERRED_PORTS.join(' och ')} är upptagna av andra program. Stäng dem eller välj ledig port.`);
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function copyTree(src, dst) {
  const stat = fs.lstatSync(src);
  if (stat.isSymbolicLink()) return;
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyTree(path.join(src, entry), path.join(dst, entry));
    }
  } else if (stat.isFile()) {
    fs.copyFileSync(src, dst);
  }
}

function findGhBinary() {
  const candidates = [
    path.join(RUNTIME_DIR, WIN ? 'win-x64' : 'linux-x64', WIN ? 'gh.exe' : 'gh'),
    path.join(ONEDRIVE_ROOT, 'data', 'runtime', WIN ? 'gh.exe' : 'gh'),
    WIN ? 'gh.exe' : 'gh',
  ];
  for (const bin of candidates) {
    const r = spawnSync(bin, ['--version'], { stdio: 'pipe', windowsHide: true, shell: false });
    if (!r.error && r.status === 0) return bin;
  }
  return null;
}

function detectLocalRepoSource() {
  const repoRoot = path.resolve(ONEDRIVE_ROOT, '..', '..');
  const distIndex = path.join(repoRoot, 'dist', 'index.html');
  const bundle = path.join(repoRoot, 'server.bundle.cjs');
  const localEntry = path.join(repoRoot, 'fastighet-local.cjs');
  const pkgPath = path.join(repoRoot, 'package.json');
  if (
    fs.existsSync(distIndex) &&
    fs.existsSync(bundle) &&
    fs.existsSync(localEntry) &&
    fs.existsSync(pkgPath)
  ) {
    return repoRoot;
  }
  return null;
}

function readInstalledAppTag() {
  const marker = path.join(APP_DIR, '.fastighet-sqlite-release');
  if (fs.existsSync(marker)) {
    return fs.readFileSync(marker, 'utf8').trim();
  }
  const pkg = path.join(APP_DIR, 'package.json');
  if (fs.existsSync(pkg)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(pkg, 'utf8'));
      if (parsed && typeof parsed.version === 'string') return `v${parsed.version}`;
    } catch {
      // Ignore
    }
  }
  return null;
}

async function installAppIntoOneDrive() {
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'fastighet-onedrive-app-'));
  try {
    const stagedApp = path.join(stage, 'app');
    const localRepo = detectLocalRepoSource();

    // 1. Prefer GitHub Release if gh CLI is available and reachable
    const gh = findGhBinary();
    let installedFrom = '';
    let installedTag = '';

    if (gh) {
      const list = spawnSync(
        gh,
        ['release', 'list', '--repo', REPO, '--limit', '20', '--json', 'tagName,isDraft,isPrerelease'],
        { encoding: 'utf8', windowsHide: true, shell: false, timeout: 15000 }
      );
      if (!list.error && list.status === 0) {
        let releases = [];
        try { releases = JSON.parse(list.stdout); } catch { releases = []; }
        const tags = Array.isArray(releases)
          ? releases
              .filter((r) => r && !r.isDraft && !r.isPrerelease && TAG_RE.test(r.tagName))
              .map((r) => r.tagName)
              .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
          : [];
        if (tags[0] && tags[0] === readInstalledAppTag() && fs.existsSync(path.join(APP_DIR, 'server.bundle.cjs'))) {
          console.log('Senaste versionen är redan installerad.');
          return;
        }
        if (tags[0]) {
          const platform = WIN ? 'windows' : 'linux';
          const ext = WIN ? '.zip' : '.tar.gz';
          const asset = `fastighet-sqlite-${platform}-x64${ext}`;
          console.log(`Hämtar senaste FASTIGHETSSYSTEM-release ${tags[0]} (${asset}) från GitHub...`);
          const dl = spawnSync(
            gh,
            ['release', 'download', tags[0], '--repo', REPO, '--pattern', asset, '--pattern', `${asset}.sha256`, '--dir', stage],
            { stdio: 'inherit', windowsHide: true, shell: false, timeout: 300000 }
          );
          if (!dl.error && dl.status === 0) {
            const archivePath = path.join(stage, asset);
            const sumPath = path.join(stage, `${asset}.sha256`);
            const sumMatch = fs.readFileSync(sumPath, 'utf8').trim().match(/^([a-f0-9]{64})\s+\*?(\S+)$/i);
            const actualHash = await sha256File(archivePath);
            if (!sumMatch || sumMatch[1].toLowerCase() !== actualHash) {
              throw new Error('SHA-256-kontrollsumman för FASTIGHETSSYSTEM-paketet stämde inte. Installationen avbröts.');
            }
            const tarBin = resolveTarBin();
            const extRes = spawnSync(tarBin, ['-xf', archivePath, '-C', stage], {
              stdio: 'inherit',
              windowsHide: true,
              shell: false,
            });
            if (extRes.error || extRes.status !== 0 || !fs.existsSync(path.join(stagedApp, 'server.bundle.cjs'))) {
              throw new Error('Kunde inte packa upp FASTIGHETSSYSTEM-paketet.');
            }
            installedFrom = 'GitHub Release';
            installedTag = tags[0];
          }
        }
      }
    }

    // 2. Fallback: copy directly from local built Fastighetssystem repo (great for local testing & offline staging!)
    if (!installedFrom && localRepo) {
      console.log(`Kopierar lokal FASTIGHETSSYSTEM-byggnation från ${localRepo} till OneDrive-mappen...`);
      fs.mkdirSync(stagedApp, { recursive: true });
      for (const item of ['dist', 'server.bundle.cjs', 'preUpdateBackup.bundle.cjs', 'fastighet-local.cjs', 'package.json']) {
        const src = path.join(localRepo, item);
        if (fs.existsSync(src)) copyTree(src, path.join(stagedApp, item));
      }
      if (fs.existsSync(path.join(localRepo, 'public'))) {
        copyTree(path.join(localRepo, 'public'), path.join(stagedApp, 'public'));
      }
      const pkg = JSON.parse(fs.readFileSync(path.join(localRepo, 'package.json'), 'utf8'));
      const verTag = `v${pkg.version || '2026.12.17-0000'}`;
      fs.writeFileSync(path.join(stagedApp, '.fastighet-sqlite-release'), `${verTag}\n`);
      installedFrom = 'Lokal byggnation';
      installedTag = verTag;
    }

    if (!installedFrom) {
      if (fs.existsSync(path.join(APP_DIR, 'server.bundle.cjs'))) {
        console.log(`Behåller befintlig installerad Fastighetssystem i app/ (${readInstalledAppTag() || 'okänd version'}).`);
        return;
      }
      throw new Error(
        'Hittade varken GitHub-release (gh ej inloggad) eller lokalt byggd Fastighetssystem (dist/ + server.bundle.cjs). Kör npm run build && npm run build:server först eller logga in med gh.'
      );
    }

    // Atomically swap app/ inside OneDrive folder (keeps backup briefly during swap)
    const oldBackup = `${APP_DIR}.prev-${Date.now()}`;
    if (fs.existsSync(APP_DIR)) {
      fs.renameSync(APP_DIR, oldBackup);
    }
    try {
      copyTree(stagedApp, APP_DIR);
      if (fs.existsSync(oldBackup)) {
        fs.rmSync(oldBackup, { recursive: true, force: true });
      }
    } catch (err) {
      if (!fs.existsSync(APP_DIR) && fs.existsSync(oldBackup)) {
        fs.renameSync(oldBackup, APP_DIR);
      }
      throw err;
    }
    console.log(`Fastighetssystem ${installedTag} installerat i ${APP_DIR} (${installedFrom}).`);
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}

function ensureSharedSyncStructure() {
  for (const sub of ['base', 'events', 'archive']) {
    ensureDir(path.join(SYNC_DIR, sub));
  }
}

function fileDigest(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const hash = crypto.createHash('sha256');
    const buffer = Buffer.allocUnsafe(256 * 1024);
    let bytes;
    while ((bytes = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) hash.update(buffer.subarray(0, bytes));
    return hash.digest('hex');
  } finally { fs.closeSync(fd); }
}

function configureColleagueLocalWorkspace(localDir) {
  ensureDir(localDir);
  ensureSharedSyncStructure();

  // Auto-configure OneDrive Append-Only Event-Sync sidecar locally (never stored on OneDrive)
  const syncConfigPath = path.join(localDir, 'sync_config.json');
  const runtimeConfig = path.join(localDir, 'data', 'sync_config.json');
  ensureDir(path.dirname(runtimeConfig));
  let existing = {};
  if (fs.existsSync(runtimeConfig) || fs.existsSync(syncConfigPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(fs.existsSync(runtimeConfig) ? runtimeConfig : syncConfigPath, 'utf8')) || {};
    } catch {
      throw Error('Kan inte läsa lokala synkinställningar. Befintlig arbetsmapp lämnades orörd.');
    }
  }
  const userName =
    (typeof existing.userName === 'string' && existing.userName.trim()) ||
    os.userInfo().username ||
    'FASTIGHETSSYSTEM-användare';
  const clientId =
    (typeof existing.clientId === 'string' && existing.clientId.trim()) ||
    `pc-${crypto.createHash('sha256').update(`${os.hostname()}-${userName}`).digest('hex').slice(0, 6)}`;

  const nextConfig = {
    syncDir: SYNC_DIR,
    userName,
    clientId,
    enabled: true,
  };
  if (existing.syncDir && path.resolve(existing.syncDir) !== path.resolve(SYNC_DIR)) {
    throw Error('Den lokala arbetsmappen tillhör redan en annan synkmapp. Inga data flyttades.');
  }
  if (existing.enabled === false) nextConfig.enabled = false;
  const localDb = path.join(localDir, 'fastighet.db');
  if (!fs.existsSync(localDb) && fs.existsSync(path.join(ONEDRIVE_ROOT, 'fastighet.db'))) {
    throw Error('Äldre arbetsdatabas hittades direkt i OneDrive. Kontrollera vilken databas som är aktuell innan teamstart.');
  }
  const sharedBaseDb = path.join(SYNC_DIR, 'base', 'fastighet-base.db');
  if (nextConfig.enabled && !fs.existsSync(localDb) && fs.existsSync(sharedBaseDb)) {
    console.log('Initierar din lokala arbetsdatabas från OneDrive grundsnapshot...');
    const staged = path.join(localDir, '.init-' + crypto.randomBytes(8).toString('hex') + '.tmp');
    try {
      fs.copyFileSync(sharedBaseDb, staged, fs.constants.COPYFILE_EXCL);
      const metaFile = path.join(SYNC_DIR, 'base', 'snapshot-meta.json');
      if (fs.existsSync(metaFile)) {
        const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
        if (meta.sha256 && fileDigest(staged) !== meta.sha256) {
          throw Error('Väntar på att OneDrive hämtar en komplett gemensam databas.');
        }
      }
      fs.copyFileSync(staged, localDb, fs.constants.COPYFILE_EXCL);
    } finally { fs.rmSync(staged, { force: true }); }
  }


  for (const file of [syncConfigPath, runtimeConfig]) {
    if (!fs.existsSync(file) || Object.keys(nextConfig).some(key => existing[key] !== nextConfig[key])) {
      fs.writeFileSync(file, JSON.stringify(nextConfig, null, 2) + '\n', { mode: 0o600 });
    }
  }
}

function openBrowser(url) {
  if (process.argv.includes('--no-browser')) return;
  if (!WIN && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) return;
  const opener = WIN ? 'explorer.exe' : 'xdg-open';
  const child = spawn(opener, [url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    shell: false,
  });
  child.on('error', () => console.log(`Öppna ${url} i webbläsaren.`));
  child.unref();
}

async function startFromOneDrive() {
  const localDir = getColleagueLocalDir();
  ensureDir(localDir);

  if (!fs.existsSync(path.join(APP_DIR, 'server.bundle.cjs')) || !fs.existsSync(path.join(APP_DIR, 'dist', 'index.html'))) {
    console.log('FASTIGHETSSYSTEM-programfiler saknas i OneDrive-mappen — kör lokal installation först...');
    await runInstall({ startAfter: false });
  }

  await stopActiveFastighetInstances(localDir);
  configureColleagueLocalWorkspace(localDir);

  const port = await pickFreePort();
  const logPath = path.join(localDir, 'fastighet-last-start.log');
  const logFd = fs.openSync(logPath, 'w', 0o600);
  const entry = path.join(APP_DIR, 'fastighet-local.cjs');

  let child;
  try {
    child = spawn(process.execPath, [entry, '--sqlite-root', localDir, '--port', String(port), '--no-browser'], {
      cwd: APP_DIR,
      env: {
        ...process.env,
        FASTIGHET_ONEDRIVE_ROOT: ONEDRIVE_ROOT,
        FASTIGHET_SYNC_DIR: SYNC_DIR,
      },
      stdio: ['ignore', logFd, logFd],
      detached: true,
      windowsHide: true,
      shell: false,
    });
  } finally {
    fs.closeSync(logFd);
  }
  child.unref();

  const deadline = Date.now() + 25000;
  let ready = null;
  while (Date.now() < deadline) {
    ready = await probeFastighetHealth(port);
    if (ready) break;
    await sleep(300);
  }

  if (!ready) {
    throw new Error(`Fastighetssystem kunde inte starta på port ${port}. Se loggfilen: ${logPath}`);
  }

  const stateFile = path.join(localDir, 'run-state.json');
  fs.writeFileSync(
    stateFile,
    JSON.stringify(
      {
        pid: ready.pid || child.pid,
        port,
        version: ready.version || readInstalledAppTag(),
        oneDriveRoot: ONEDRIVE_ROOT,
        startedAt: new Date().toISOString(),
      },
      null,
      2
    ) + '\n',
    { mode: 0o600 }
  );

  const url = `http://127.0.0.1:${port}/`;
  console.log(`Fastighetssystem kör lokalt på ${url} (OneDrive-mapp: ${ONEDRIVE_ROOT})`);
  console.log(`Din lokala arbetsdatabas: ${path.join(localDir, 'fastighet.db')}`);
  console.log(`Delad OneDrive-synk:      ${SYNC_DIR}`);
  openBrowser(url);
}

async function runInstall({
  startAfter = false,
} = {}) {
  const localDir = getColleagueLocalDir();
  ensureDir(localDir);
  await stopActiveFastighetInstances(localDir);
  await installAppIntoOneDrive();
  ensureSharedSyncStructure();
  console.log('====================================================');
  console.log('Fastighetssystem OneDrive-installation klar!');
  console.log(`Delad mapp: ${ONEDRIVE_ROOT}`);
  console.log('Kollegor dubbelklickar bara på Starta-Fastighetssystem.bat (Windows) eller Starta-Fastighetssystem.sh (Linux).');
  console.log('====================================================');

  if (startAfter) {
    await startFromOneDrive();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'start';
  const startAfter = args.includes('--start');

  if (cmd === 'install') {
    await runInstall({ startAfter });
  } else if (cmd === 'start') {
    await startFromOneDrive();
  } else if (cmd === 'stop' || cmd === '--stop') {
    await stopActiveFastighetInstances(getColleagueLocalDir());
  } else if (cmd === 'check' || cmd === '--check') {
    const appReady = fs.existsSync(path.join(APP_DIR, 'server.bundle.cjs'));
    console.log(
      JSON.stringify(
        {
          oneDriveRoot: ONEDRIVE_ROOT,
          appInstalled: appReady,
          appTag: readInstalledAppTag(),
          syncDirReady: fs.existsSync(path.join(SYNC_DIR, 'events')),
          colleagueLocalDir: getColleagueLocalDir(),
        },
        null,
        2
      )
    );
  } else {
    console.log(
      'Användning: node fastighet-onedrive-install.cjs [install|start|stop|check] [--start]'
    );
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('Fastighetssystem fel:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}

module.exports = {
  getColleagueLocalDir,
  configureColleagueLocalWorkspace,
  ensureSharedSyncStructure,
  probeFastighetHealth,
  stopActiveFastighetInstances,
};
