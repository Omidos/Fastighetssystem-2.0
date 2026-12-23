'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const net = require('node:net');
const https = require('node:https');
const { spawn, spawnSync } = require('node:child_process');
const { setTimeout: sleep } = require('node:timers/promises');

delete process.env.FASTIGHET_SQLITE_NAME;
const team = process.env.FASTIGHET_TEAM_WORK && process.env.FASTIGHET_TEAM_DATA && fs.existsSync(path.join(__dirname,'team.cjs'));
const source = fs.realpathSync(__dirname);
const portable = !team && fs.existsSync(path.join(source, 'runtime', 'node.exe')) &&
  fs.existsSync(path.join(source, 'runtime', 'node'));
// The executable's directory remains the shared root even if the caller's
// working directory or drive differs. Team work files stay per profile.
if (portable) {
  const args = process.argv.slice(2);
  const initializing = args[0] === '--skapa-team';
  const hasTeam = ['data', 'Teamdata'].some(folder => fs.existsSync(path.join(source, folder, 'team.json')));
  if (initializing || hasTeam || args[0] === '--team') {
    const script = path.join(source, initializing ? 'app/teamSeed.bundle.cjs' : 'team.cjs');
    if (!fs.existsSync(script)) {
      console.error('Fastighetssystem: Teamstart saknas. Kontrollera programpaketet.');
      process.exit(1);
    }
    const result = spawnSync(process.execPath, ['--no-warnings', script, ...args.slice(initializing || args[0] === '--team' ? 1 : 0)],
      { cwd: source, stdio: 'inherit', windowsHide: true });
    if (result.error) console.error('Fastighetssystem: Teamstarten kunde inte köras.');
    process.exit(result.status ?? 1);
  }
  if (['register', 'Drift'].some(name => fs.existsSync(path.join(source, 'data', name)))) {
    console.error('Fastighetssystem: Teamets data är ofullständiga. Kontrollera data/team.json och synkningen.');
    process.exit(1);
  }
}
const win = process.platform === 'win32';
const syncRoots = ['OneDrive', 'OneDriveCommercial', 'OneDriveConsumer', 'FASTIGHET_ONEDRIVE_ROOT', 'FASTIGHET_SYNC_DIR'];
function synced(target) {
  return target.split(path.sep).some(segment => /^onedrive(?:$| - )/i.test(segment)) ||
    syncRoots.some(key => {
      const dir = process.env[key]?.trim();
      if (!dir) return false;
      const rel = path.relative(dir, target);
      return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep);
    });
}
const redirected = portable && synced(source);
function workDirectory() {
  if (team) return fs.realpathSync(process.env.FASTIGHET_TEAM_WORK);
  if (!redirected) return source;
  const home = require('node:os').homedir();
  const base = win ? process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local')
    : process.env.XDG_DATA_HOME || path.join(home, '.local', 'share');
  const key = crypto.createHash('sha256').update(win ? source.toLowerCase() : source).digest('hex').slice(0, 20);
  return path.resolve(base, 'Fastighetssystem', 'OneDriveStart', key);
}
const root = workDirectory();
const preferredPort = '3086';
const reservePort = '3087';
let port = preferredPort;
const localUrl = () => 'http://127.0.0.1:' + port + '/';
const tagPattern = /^v(\d{4})\.(\d{2})\.(\d{2})(?:\.(\d+))?(?:-(\d{4}))?$/;
const localTag = tag => tagPattern.test(tag);
const repo = 'Omidos/Fastighetssystem-2.0';
let app = path.join(source, 'app');
const data = path.join(root, 'data');
const backup = path.join(root, 'backup');
let db = path.join(root, 'fastighet.db');
const statePath = path.join(data, 'local-run.json');
const updateStatusPath = path.join(data, 'update-status.json');
const launcherLog = path.join(data, 'launcher-last-error.txt');
const lock = path.join(data, 'launcher.lock');
const stopTimeoutMs = 25000;
const id = () => crypto.randomBytes(16).toString('hex');

function writeUpdateStatus(patch) {
  try {
    if (!fs.existsSync(data)) fs.mkdirSync(data, { recursive: true, mode: 0o700 });
    let prev = {};
    try {
      if (fs.existsSync(updateStatusPath)) prev = JSON.parse(fs.readFileSync(updateStatusPath, 'utf8'));
    } catch { prev = {}; }
    const next = {
      ...prev,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    fs.writeFileSync(updateStatusPath, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  } catch {
    // Non-fatal: status file is best-effort observability for the UI.
  }
}

function checkLocalRoot() {
  for (const item of [root, data, backup, db]) {
    let parent = item;
    while (!fs.existsSync(parent) && parent !== path.dirname(parent)) parent = path.dirname(parent);
    const target = path.resolve(fs.realpathSync(parent), path.relative(parent, item));
    if (target.startsWith('\\') || synced(target)) {
      throw Error('Arbetsmappen måste ligga lokalt utanför OneDrive. Inga data flyttades.');
    }
  }
}

function prepareLocalWorkspace(args) {
  checkLocalRoot();

  if (!args.includes('--stop') && ['data/fastighet-databas.json', 'fastighet-databas.json', 'shared-data']
      .some(name => fs.existsSync(path.join(source, name)))) {
    throw Error('Befintliga data i OneDrive. Ingen ny databas skapades. Använd den befintliga installationen eller teamstarten.');
  }
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  checkLocalRoot();
  console.log('Start från OneDrive. Databasen är lokal för denna dator och användare. Arbetsmapp: ' + root);
}

// Look only beside the launcher and in data/. Never activate caches or backups.
function candidates(dir) {
  const found = [];
  for (const prefix of ['', 'data']) {
    const folder = path.join(dir, prefix);
    if (!ensureRegular(folder, true, true)) continue;
    for (const name of fs.readdirSync(folder)) {
      if (!/\.db$/i.test(name) || /^(fastighet-local|knowledge|local-knowledge)\.db$/i.test(name) ||
          /(^|[._ -])(backup|bak|snapshot|kopia|conflict|conflicted)([._ -]|$)/i.test(name)) continue;
      const file = path.join(folder, name);
      ensureRegular(file, false);
      if (fs.lstatSync(file).nlink !== 1) throw Error('Databas med flera länkar kan inte väljas.');
      found.push({ file, name: path.relative(dir, file), preferred: /^hvof\.db$/i.test(name) });
    }
  }
  return found;
}

function verifyDatabase(file) {
  const { DatabaseSync } = require('node:sqlite');
  let conn;
  let problem = 'Filen går inte att läsa som SQLite.';
  try {
    conn = new DatabaseSync(file, { readOnly: true, allowExtension: false });
    conn.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON;');
    const format = conn.prepare('PRAGMA application_id').get().application_id;
    const version = conn.prepare('PRAGMA user_version').get().user_version;
    const legacy = format === 0x48564f46;
    problem = 'Okänt databasformat eller version (ID ' + format + ', version ' + version + ').';
    if ((!legacy && format !== 0x46415354) || version !== 1) throw Error();
    problem = 'Databasens metadata saknas eller är ofullständiga.';
    const meta = legacy ? 'hvof_meta' : 'fastighet_meta';
    const row = conn.prepare('SELECT generation, arrays_json FROM ' + meta + ' WHERE singleton=1').get();
    if (!row || !JSON.parse(row.arrays_json).keys.includes('users')) throw Error();
    problem = 'Användartabellen kunde inte läsas.';
    const admin = conn.prepare('SELECT raw_json FROM users ORDER BY position').all()
      .some(row => {
        const u = JSON.parse(row.raw_json);
        return (u.role === 'admin' || u.username === 'admin') && u.passwordHash && u.passwordSalt;
      });
    problem = 'Ingen aktiverad administratör hittades i databasen.';
    if (!admin) throw Error();
    return legacy;
  } catch {
    throw Error('Befintliga data kunde inte öppnas. ' + problem + ' Ingen ny databas skapades.');
  } finally { conn?.close(); }
}

// Only ever called on a temporary local copy. Preserve the original and its user records.
function convertLegacyCopy(temp) {
  const { DatabaseSync } = require('node:sqlite');
  const conn = new DatabaseSync(temp, { allowExtension: false });
  try {
    conn.exec('PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;');
    conn.exec('ALTER TABLE hvof_meta RENAME TO fastighet_meta; PRAGMA application_id=0x46415354;');
    if (conn.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw Error();
    conn.exec('COMMIT');
  } catch {
    throw Error('HVOF-kopian kunde inte konverteras säkert. Originalet är orört.');
  } finally { conn.close(); }
  if (verifyDatabase(temp)) throw Error('Kopian har fel format.');
}

function importClosedDatabase(from, to, check) {
  function stable() {
    for (const ext of ['-wal', '-journal', '-shm']) {
      const file = from + ext;
      if (fs.existsSync(file) && fs.statSync(file).size) throw Error('Stäng databasen och låt OneDrive synka färdigt först.');
    }
    return crypto.createHash('sha256').update(fs.readFileSync(from)).digest('hex');
  }
  const temp = path.join(root, '.import-' + id());
  try {
    const before = stable();
    fs.copyFileSync(from, temp, fs.constants.COPYFILE_EXCL);
    fs.chmodSync(temp, 0o600);
    if (before !== stable() || before !== crypto.createHash('sha256').update(fs.readFileSync(temp)).digest('hex'))
      throw Error('Databasen ändrades under kopiering. Vänta tills synken är klar.');
    if (verifyDatabase(temp)) convertLegacyCopy(temp);
    if (!check) fs.copyFileSync(temp, to, fs.constants.COPYFILE_EXCL);
  } finally { fs.rmSync(temp, { force: true }); }
}

function selectDatabase(check) {
  const files = candidates(root);
  const local = files.filter(item => !/^converted-[a-f0-9]{20}\.db$/i.test(path.basename(item.name)));
  const remote = redirected ? candidates(source) : [];
  const all = [...local, ...remote.filter(r => !local.some(l => l.name === r.name))];
  const preferred = all.filter(item => item.preferred);
  const choices = preferred.length ? preferred : all;
  if (choices.length > 1) throw Error('Flera databaser hittades. Låt endast rätt databas ligga i startmappen eller döp den till hvof.db.');
  const selected = choices[0];
  const marker = path.join(data, 'selected-database.txt');
  const previous = ensureRegular(marker, false, true) ? fs.readFileSync(marker, 'utf8') : null;
  if (previous && (!files.some(item => item.name === previous) || !selected))
    throw Error('Den tidigare databasen saknas: ' + previous + '. Återställ den innan du startar.');
  let name = selected?.name || 'fastighet.db';
  if (!selected) return;
  let file = path.join(root, name);
  if (!remote.includes(selected) && verifyDatabase(file)) {
    const key = crypto.createHash('sha256').update(name).digest('hex').slice(0, 20);
    name = path.join('data', 'converted-' + key + '.db');
    file = path.join(root, name);
    if (!ensureRegular(file, false, true)) importClosedDatabase(selected.file, file, check);
    else if (verifyDatabase(file)) throw Error('Fel format på arbetskopian.');
    console.log('HVOF-format. Originalet bevaras och arbetet sker i en separat lokal kopia.');
  } else if (remote.includes(selected)) {
    importClosedDatabase(selected.file, file, check);
    console.log(check ? 'Tillgänglig i OneDrive: ' + selected.name : 'Lokal kopia skapad. Originalet i OneDrive är oförändrat.');
  }
  if (name !== 'fastighet.db' && !fs.readFileSync(path.join(app, 'fastighet-local.cjs'), 'utf8').includes('FASTIGHET_SQLITE_NAME')) {
    throw Error('Den installerade servern kräver hela paketet från version 1335 för detta databasnamn.');
  }
  process.env.FASTIGHET_SQLITE_NAME = name;
  if (!check && previous !== name) fs.writeFileSync(marker, name, {mode:0o600});
  if (!check || !remote.includes(selected)) console.log('Vald databas: ' + file);
}

// Called under launcher.lock only after checking that no managed server remains.
function cleanStartLogs() {
  checkLocalRoot();
  if (fs.existsSync(statePath)) return;
  for (const name of fs.readdirSync(data)) {
    if (!/^run-[a-f0-9]{32}$/.test(name)) continue;
    const dir = path.join(data, name);
    try {
      if (!fs.lstatSync(dir).isDirectory()) continue;
      for (const file of fs.readdirSync(dir)) {
        if (!['start.log', 'stop', 'ready'].includes(file)) continue;
        const item = path.join(dir, file);
        const st = fs.lstatSync(item);
        if (!st.isFile() || st.nlink !== 1) continue;
        if (file !== 'start.log' && (st.size > 32 ||
          !(file === 'stop' ? /^stop\s*$/ : /^\d+\s*$/).test(fs.readFileSync(item, 'utf8')))) continue;
        fs.unlinkSync(item);
      }
      if (!fs.readdirSync(dir).length) fs.rmdirSync(dir);
    } catch { /* Leave locked files and unknown contents intact. */ }
  }
}

function failureHint(dir) {
  try {
    const file = path.join(dir, 'start.log');
    ensureRegular(file, false);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(32768);
    try {
      fs.readSync(fd, buf, 0, buf.length, Math.max(0, fs.fstatSync(fd).size - buf.length));
    } finally { fs.closeSync(fd); }
    const log = buf.toString('utf8').replace(/\x00+$/, '');
    const dest = path.join(data, 'last-start-error.log');
    if (fs.existsSync(dest)) {
      ensureRegular(dest, false);
      if (fs.statSync(dest).nlink !== 1) return 'Kontrollera lokala startloggen.';
      fs.unlinkSync(dest);
    }
    fs.writeFileSync(dest, new Date().toISOString() + '\n' + log, {flag:'wx', mode:0o600});
    if (/Arbetsfiler måste ligga lokalt/.test(log)) return 'Arbetsmappen ligger i en synkad mapp. Använd lokal start.';
    if (/EADDRINUSE|Port .*upptagen/.test(log)) return 'Den lokala porten är upptagen.';
    if (/ENOSPC/.test(log)) return 'Det saknas ledigt diskutrymme.';
    if (/SQLITE_BUSY|database is locked/.test(log)) return 'Databasen är låst. Kontrollera andra instanser.';
    return 'Läs data/last-start-error.log lokalt.';
  } catch { return 'Kontrollera den lokala startloggen.'; }
}

function ensureRegular(file, expectDirectory, optional = false) {
  let stat;
  try { stat = fs.lstatSync(file); } catch (error) {
    if (optional && error.code === 'ENOENT') return false;
    throw error;
  }
  if (stat.isSymbolicLink() || !(expectDirectory ? stat.isDirectory() : stat.isFile())) {
    throw Error('Oväntad filtyp i startmappen: ' + path.basename(file));
  }
  return true;
}

function safeDirectory(directory) {
  try { fs.mkdirSync(directory, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  ensureRegular(directory, true);
}

function ownedTag(directory) {
  if (!ensureRegular(directory, true, true)) return null;
  const marker = path.join(directory, '.fastighet-sqlite-release');
  if (!ensureRegular(marker, false, true)) return null;
  const tag = fs.readFileSync(marker, 'utf8').trim();
  if (!localTag(tag) ||
      !ensureRegular(path.join(directory, 'fastighet-local.cjs'), false, true) ||
      !ensureRegular(path.join(directory, 'dist'), true, true) ||
      !ensureRegular(path.join(directory, 'dist', 'index.html'), false, true)) return null;
  return tag;
}

function versionCompare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function run(binary, args, settings = {}) {
  const interactive = settings.interactive === true;
  const result = spawnSync(binary, args, {
    cwd: settings.cwd || root,
    encoding: interactive ? undefined : 'utf8',
    stdio: interactive ? 'inherit' : 'pipe',
    maxBuffer: 32 * 1024 * 1024,
    timeout: settings.timeout || 120000,
    shell: false,
    windowsHide: true,
    env: settings.env || process.env,
  });
  return { ok: !result.error && result.status === 0, stdout: result.stdout || '', stderr: result.stderr || '', status: result.status, error: result.error };
}

function ghPath() {
  const runtime = path.join(data, 'runtime');
  const bundled = path.join(runtime, win ? 'gh.exe' : 'gh');
  if (ensureRegular(runtime, true, true) && ensureRegular(bundled, false, true)) return bundled;
  return 'gh';
}

function releaseFailure(r, authenticated) {
  const err = r.error;
  const detail = r.stderr || '';
  if (err?.code === 'ENOENT') return 'GitHub CLI (gh) saknas i data/runtime eller PATH.';
  if (err?.code === 'ETIMEDOUT' || /timed? out|timeout|deadline exceeded/i.test(detail)) return 'GitHub svarade inte i tid. Kontrollera nätverk och eventuell företagsproxy.';
  if (/HTTP 404|not found|could not resolve to a repository/i.test(detail)) return 'Den privata FASTIGHETSSYSTEM-releasen hittades inte. Kontrollera repobehörighet och rätt GitHub-konto.';
  if (/HTTP 403|rate limit|forbidden|resource not accessible/i.test(detail)) return 'GitHub nekade åtkomst till releaser. Kontrollera behörighet eller anropsgräns.';
  if (/HTTP 401|bad credentials|not logged|authentication|auth login/i.test(detail) || !authenticated) return 'GitHub CLI är inte inloggat med giltig behörighet. Kör startfilen med --login.';
  return 'Kunde inte läsa GitHub Releases. Kontrollera nätverk, GitHub CLI och eventuell företagsproxy.';
}

function latestRelease(gh, allowLogin) {
  const args = ['release', 'list', '--repo', repo, '--limit', '60', '--json', 'tagName,isDraft,isPrerelease'];
  const query = () => {
    let r = run(gh, args, { timeout: 12000 });
    let rest = false;
    if (!r.ok && r.error?.code !== 'ENOENT') {
      r = run(gh, ['api', '--hostname', 'github.com', 'repos/' + repo + '/releases?per_page=100'], { timeout: 12000 });
      rest = true;
    }
    return {r,rest};
  };
  let {r,rest} = query();
  let authenticated = true;
  if (!r.ok) {
    const auth = run(gh, ['auth', 'status', '--hostname', 'github.com'], { timeout: 10000 });
    authenticated = auth.ok;
    if (allowLogin && !authenticated && !r.error) {
      console.log('Logga in på GitHub i webbläsaren för att läsa den privata releasen.');
      const login = run(gh, ['auth', 'login', '--hostname', 'github.com', '--web', '--git-protocol', 'https'], {
        interactive: true, timeout: 600000,
      });
      if (login.ok) { authenticated = true; ({r,rest} = query()); }
    }
  }
  if (!r.ok) return { reachable: false, tag: null, error: releaseFailure(r, authenticated) };
  let releases;
  try { releases = JSON.parse(r.stdout); } catch { return { reachable: false, tag: null, error: 'Oväntat svar från GitHub CLI.' }; }
  if (!Array.isArray(releases)) return { reachable: false, tag: null, error: 'Oväntat svar från GitHub CLI.' };
  if (rest) releases = releases.map(r => ({tagName:r.tag_name, isDraft:r.draft, isPrerelease:r.prerelease}));
  const tags = releases.filter(r => r?.isDraft === false && r.isPrerelease === false && tagPattern.test(r.tagName))
    .map(r => r.tagName).sort((a, b) => versionCompare(b, a));
  return { reachable: true, tag: tags[0] || null };
}

async function digest(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function tarPath() {
  if (!win) return '/usr/bin/tar';
  const base = process.env.SystemRoot || 'C:\\Windows';
  for (const dir of ['Sysnative', 'System32']) {
    const candidate = path.join(base, dir, 'tar.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  throw Error('Windows systemverktyg tar.exe saknas.');
}

function verifyArchiveEntries(tool, archive) {
  // The release builder emits regular files and directories only.
  const listed = run(tool, ['-tf', archive]);
  const details = run(tool, ['-tvf', archive]);
  if (!listed.ok || !details.ok) throw Error('Paketet kunde inte läsas.');
  const files = listed.stdout.split(/\r?\n/).filter(Boolean);
  const metadata = details.stdout.split(/\r?\n/).filter(Boolean);
  const seen = new Set();
  if (!files.length || files.length !== metadata.length ||
    metadata.some(line => !/^[-d]/.test(line) || line.includes(' link to ') || line.includes(' -> '))) {
    throw Error('Paketet innehåller en filtyp som inte stöds (t.ex. länk).');
  }
  for (const entry of files) {
    const clean = entry.replace(/\/$/, '');
    if (clean !== 'app' && !clean.startsWith('app/')) throw Error('Paketet skriver utanför app-mappen.');
    const segments = clean.split('/');
    if (segments.some(s => !s || s === '.' || s === '..' || /[\x00-\x1f\\:]/.test(s) ||
      (win && (/[. ]$/.test(s) || /^(?:con|nul|prn|aux|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s))))) {
      throw Error('Paketet innehåller en osäker sökväg.');
    }
    const key = win ? clean.toLowerCase() : clean;
    if (seen.has(key)) throw Error('Paketet innehåller dubbla sökvägar.');
    seen.add(key);
  }
}

// A package fingerprint is recorded before the app has ever run. Never recursively
// discard a previous app if anything changed, was added, or was linked afterwards.
const seal = '.fastighet-package-sha256';
async function packageDigest(dir) {
  const hash = crypto.createHash('sha256');
  async function visit(folder) {
    for (const name of fs.readdirSync(folder).sort()) {
      if (folder === dir && name === seal) continue;
      const item = path.join(folder, name);
      const st = fs.lstatSync(item);
      hash.update(JSON.stringify(path.relative(dir, item)));
      if (st.isDirectory()) await visit(item);
      else if (st.isFile() && st.nlink === 1) hash.update(await digest(item));
      else throw Error('Okänd filtyp i föregående app.');
    }
  }
  await visit(dir);
  return hash.digest('hex');
}

async function pruneVerifiedApps(keep) {
  for (const name of fs.readdirSync(data)) {
    const dir = path.join(data,name);
    if (dir === keep || !/^previous-[a-f0-9]{32}$/.test(name)) continue;
    try {
      if (!ownedTag(dir)) continue;
      const marker = path.join(dir,seal);
      if (!ensureRegular(marker,false,true) || fs.statSync(marker).size !== 64) continue;
      if (fs.readFileSync(marker,'utf8') === await packageDigest(dir)) {
        fs.rmSync(dir,{recursive:true});
      }
    } catch { /* Leave unverified, modified or locked packages in place. */ }
  }
}


// Publikt repo: hämta release utan användarnamn/lösenord/token.
function downloadPublic(url, dest, redirects = 5) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Fastighetssystem-update' }, timeout: 120000 }, res => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location && redirects > 0) {
        res.resume();
        resolve(downloadPublic(res.headers.location, dest, redirects - 1));
        return;
      }
      if (res.statusCode !== 200) { res.resume(); reject(Error('HTTP ' + res.statusCode)); return; }
      const out = fs.createWriteStream(dest, { flags: 'wx', mode: 0o600 });
      res.pipe(out);
      out.on('finish', () => out.close(() => resolve()));
      out.on('error', reject);
    });
    req.on('timeout', () => req.destroy(Error('timeout')));
    req.on('error', reject);
  });
}
async function fetchReleasePublic(tag, asset, stage) {
  const base = 'https://github.com/' + repo + '/releases/download/' + tag + '/';
  await downloadPublic(base + asset, path.join(stage, asset));
  await downloadPublic(base + asset + '.sha256', path.join(stage, asset + '.sha256'));
}

async function stageRelease(stage, gh, tag, onStep) {
  const platform = win ? 'windows' : 'linux';
  const ext = win ? '.zip' : '.tar.gz';
  const asset = 'fastighet-sqlite-' + platform + '-x64' + ext;
  if (onStep) onStep('downloading', 2, 'Laddar ner ' + asset + ' (' + tag + ')…');
  let fetchedOk = false;
  try { await fetchReleasePublic(tag, asset, stage); fetchedOk = true; }
  catch { /* Faller tillbaka till gh om publika hämtningen misslyckas. */ }
  if (!fetchedOk) {
    const fetched = run(gh, ['release', 'download', tag, '--repo', repo, '--pattern', asset,
      '--pattern', asset + '.sha256', '--dir', stage], { timeout: 480000 });
    if (!fetched.ok) throw Error('Paket eller kontrollsumma saknas för ' + tag + ' (' + platform + ').');
  }
  if (onStep) onStep('verifying', 3, 'Verifierar SHA-256-kontrollsumma och arkivinnehåll…');
  const archive = path.join(stage, asset);
  const checksum = path.join(stage, asset + '.sha256');
  ensureRegular(archive, false); ensureRegular(checksum, false);
  if (fs.statSync(checksum).size > 1024) throw Error('Ogiltig kontrollsummefil.');
  const sum = fs.readFileSync(checksum, 'utf8').trim().match(/^([a-f0-9]{64})[ \t]+\*?([A-Za-z0-9.-]+)$/i);
  if (!sum || sum[2] !== asset || await digest(archive) !== sum[1].toLowerCase()) {
    throw Error('Paketets SHA-256 stämmer inte. Ingen uppdatering gjordes.');
  }
  const tar = tarPath();
  verifyArchiveEntries(tar, archive);
  const extracted = run(tar, ['-xf', archive, '-C', stage]);
  if (!extracted.ok) throw Error('Det verifierade paketet kunde inte packas upp.');
  const stagedApp = path.join(stage, 'app');
  if (ownedTag(stagedApp) !== tag) throw Error('Paketet är inte rätt taggade SQLite-release.');
  fs.writeFileSync(path.join(stagedApp,seal), await packageDigest(stagedApp), {flag:'wx',mode:0o600});
  return stagedApp;
}

function isRunning(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); }
  catch (error) { if (error.code === 'ESRCH') return false; throw error; }
  if (!win) {
    // Containers without a reaping PID 1 can retain a stopped child's zombie PID.
    try {
      const stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
      if (/^[ZXx] /.test(stat.slice(stat.lastIndexOf(')') + 2))) return false;
    } catch (error) { if (error.code === 'ENOENT') return false; }
  }
  return true;
}

function controlDir(state) {
  const dir = path.join(data, 'run-' + state.id);
  ensureRegular(dir, true);
  return dir;
}

// A fresh reply from the managed launcher identifies a portable session without
// a system-wide PowerShell process scan. A stale PID alone is never sufficient.
async function portableSession(state) {
  const dir = controlDir(state);
  const nonce = id();
  const request = path.join(dir, 'probe');
  const reply = path.join(dir, 'reply-' + nonce);
  if (ensureRegular(request, false, true)) fs.unlinkSync(request);
  fs.writeFileSync(request, nonce, { flag: 'wx', mode: 0o600 });
  try {
    for (let i = 0; i < 50; i++) {
      await sleep(100);
      if (ensureRegular(reply, false, true) && fs.readFileSync(reply, 'utf8') === String(state.pid)) return true;
      if (!isRunning(state.pid)) return false;
    }
    throw Error('Den lokala startaren svarar inte. Ingen annan process har stoppats eller startats.');
  } finally {
    fs.rmSync(request, { force: true });
    fs.rmSync(reply, { force: true });
  }
}

async function runningState() {
  if (!ensureRegular(statePath, false, true)) return null;
  let state;
  try { state = JSON.parse(fs.readFileSync(statePath, 'utf8')); } catch { throw Error('Lokal körinformation kan inte läsas. Ingen process stoppades.'); }
  if (!state || !/^[a-f0-9]{32}$/.test(state.id) || !Number.isSafeInteger(state.pid) || state.pid <= 0 || !localTag(state.tag)) {
    throw Error('Ogiltig lokal körinformation. Ingen process stoppades.');
  }
  // The file may have been left by another machine or a previous boot.
  // Never wait on or terminate a PID without verifying its actual program.
  if (!isRunning(state.pid) || !ensureRegular(path.join(data, 'run-' + state.id), true, true) ||
      !(portable ? await portableSession(state) : findFolderNodePids().includes(state.pid))) {
    fs.unlinkSync(statePath);
    console.log('Ignorerar föråldrad lokal körstatus.');
    return null;
  }
  return state;
}

function ready(state) {
  const file = path.join(controlDir(state), 'ready');
  return ensureRegular(file, false, true) && fs.readFileSync(file, 'utf8').trim() === String(state.pid) && isRunning(state.pid);
}

async function stop(state) {
  if (!state) return;
  const file = path.join(controlDir(state), 'stop');
  // Never send an OS signal to a persisted PID; a PID may have been reused.
  if (!ensureRegular(file, false, true)) fs.writeFileSync(file, 'stop\n', { flag: 'wx', mode: 0o600 });
  const began = Date.now();
  while (isRunning(state.pid) && Date.now() - began < stopTimeoutMs) await sleep(250);
  if (isRunning(state.pid)) {
    // Older versions may have an open SSE connection. Re-identify processes
    // by their program path; never signal a PID only because the file says so.
    console.log('Tidigare Fastighetssystem svarade inte på stopp. Kontrollerar kvarvarande programprocesser.');
    await stopFolderNodeProcesses();
    if (isRunning(state.pid)) throw Error('Den lokala servern rapporterade inte att den stängts. Ingen oidentifierad process stoppades.');
  }
  if (portable && [preferredPort, reservePort].includes(String(state.port)) && !(await waitForFreePort(state.port))) {
    throw Error('Den tidigare serverporten är fortfarande upptagen. Ingen ny server startades.');
  }
  fs.unlinkSync(statePath);
}

function portIsFree(candidate = port) {
  return new Promise(resolve => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.listen({ host: '127.0.0.1', port: Number(candidate), exclusive: true }, () => {
      probe.close(error => resolve(!error));
    });
  });
}

async function waitForFreePort(candidate, timeout = 2500) {
  const began = Date.now();
  do {
    if (await portIsFree(candidate)) return true;
    await sleep(250);
  } while (Date.now() - began < timeout);
  return false;
}

async function healthKind(candidate) {
  try {
    const response = await fetch('http://127.0.0.1:' + candidate + '/api/health', {
      signal: AbortSignal.timeout(1800),
      redirect: 'manual',
    });
    if (!response.ok) return 'other';
    const body = await response.json().catch(() => null);
    if (body && body.ok === true && typeof body.version === 'string' &&
        typeof body.dbConnected === 'boolean' && typeof body.properties === 'number') return 'fastighet';
    return 'other';
  } catch { return 'unknown'; }
}

async function requireFreePort() {
  if (await waitForFreePort(port)) return;
  const kind = await healthKind(port);
  if (kind === 'fastighet') {
    throw Error('En annan FASTIGHETSSYSTEM-instans svarar på port ' + port +
      ' men tillhör inte den verifierade startmappen. Stäng den först; startar inte en andra instans med okänd databas.');
  }
  throw Error('Port ' + port + ' är fortfarande upptagen eller otillgänglig. Ingen annan process stoppades.');
}

// A non-HTTP listener can also be classified if its OS owner is visible
// and is not a Node executable. Missing privileges/tools remain "unknown".
function knownNonNodeListener(candidate) {
  if (!win) {
    const sockets = run('ss', ['-tlnp', 'sport = :' + candidate], { timeout: 5000 });
    if (!sockets.ok) return false;
    const lines = sockets.stdout.split(/\r?\n/).filter(line => /^LISTEN\s/.test(line));
    if (!lines.length || lines.some(line => !/pid=\d+/.test(line))) return false;
    const pids = [...sockets.stdout.matchAll(/pid=(\d+)/g)].map(match => Number(match[1]));
    return pids.length > 0 && pids.every(pid => {
      try {
        const exe = fs.readlinkSync('/proc/' + pid + '/exe').replace(/ \(deleted\)$/, '');
        const comm = fs.readFileSync('/proc/' + pid + '/comm', 'utf8').trim();
        return !['node', 'nodejs'].includes(path.basename(exe)) && !['node', 'nodejs', 'MainThread'].includes(comm);
      } catch { return false; }
    });
  }
  const sockets = run('netstat.exe', ['-ano', '-p', 'tcp'], { timeout: 5000 });
  if (!sockets.ok) return false;
  const lines = sockets.stdout.split(/\r?\n/).map(line => line.trim().split(/\s+/))
    .filter(parts => parts[0] === 'TCP' && parts[1]?.endsWith(':' + candidate) &&
      /^(?:0\.0\.0\.0|\[::\]):0$/.test(parts[2] || ''));
  return lines.length > 0 && lines.every(parts => {
    const pid = Number(parts.at(-1));
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    const result = run('tasklist.exe', ['/FI', 'PID eq ' + pid, '/FO', 'CSV', '/NH'], { timeout: 5000 });
    const name = result.stdout.trim().match(/^"([^"]+)","(\d+)"/);
    return result.ok && name && Number(name[2]) === pid && !/^node(?:js)?\.exe$/i.test(name[1]);
  });
}

async function choosePort() {
  if (await waitForFreePort(port)) {
    // Do not open a second Fastighetssystem on the same machine while a different
    // installation may be serving the same database on the reserve port.
    const other = port === preferredPort ? reservePort : preferredPort;
    if (!(await portIsFree(other)) && await healthKind(other) === 'fastighet') {
      throw Error('En annan FASTIGHETSSYSTEM-instans svarar på port ' + other +
        '. Stäng den först för att skydda databasen.');
    }
    console.log('Port ' + port + ' är ledig.');
    return;
  }
  const kind = await healthKind(port);
  if (kind === 'fastighet') throw Error('En annan eller oidentifierad FASTIGHETSSYSTEM-instans kör på port ' + port +
    '. Stäng den först för att inte riskera dubbel databasåtkomst.');
  const alternative = port === preferredPort ? reservePort : preferredPort;
  // A non-Fastighetssystem HTTP response is positive evidence that the first port
  // belongs to another service. An unresponsive listener is not proof.
  if ((kind === 'other' || (kind === 'unknown' && knownNonNodeListener(port))) && await waitForFreePort(alternative)) {
    console.log('Port ' + port + ' används av ett annat program. Använder reservport ' + alternative + '.');
    port = alternative;
    return;
  }
  throw Error('Port ' + port + ' är upptagen eller otillgänglig, och säker reservstart kunde inte bekräftas. Ingen oidentifierad process stoppades.');
}

function cleanupLegacyLock() {
  const legacyLock = path.join(root, 'fastighet.lock');
  try {
    if (fs.existsSync(legacyLock) && fs.lstatSync(legacyLock).isFile()) {
      fs.unlinkSync(legacyLock);
    }
  } catch {
    // Best-effort cleanup of leftover legacy fastighet.lock file.
  }
}

// A Node executable or an HTTP health response is not proof of Fastighetssystem ownership.
const serverScripts = ['fastighet-local.cjs', 'server.bundle.cjs', 'server.ts'];
const normalize = value => {
  let resolved = path.resolve(value);
  try { resolved = fs.realpathSync(resolved); } catch { /* process may refer to a removed file */ }
  return win ? resolved.toLowerCase() : resolved;
};
const ownScripts = new Set([root, app].flatMap(dir =>
  serverScripts.map(script => normalize(path.join(dir, script)))));
const noStopArgs = new Set(['--sqlite-backup', '--prepare', '--help']);
function scriptArgument(args) {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (['-e', '--eval', '-p', '--print', '-'].includes(arg) || /^(--eval|--print)=/.test(arg)) return null;
    if (['--import', '--require', '-r', '--loader', '--experimental-loader'].includes(arg)) { i++; continue; }
    if (!arg.startsWith('-')) return arg;
  }
  return null;
}
function hasOwnScript(args, cwd) {
  if (args.some(arg => noStopArgs.has(arg))) return false;
  const script = scriptArgument(args);
  if (!script || !(path.isAbsolute(script) || cwd)) return false;
  const absolute = normalize(path.resolve(cwd || root, script));
  if (ownScripts.has(absolute)) return true;
  // A previous update may have renamed app/ while an old process was still alive.
  const rel = path.relative(normalize(data), absolute).split(path.sep);
  return rel.length === 2 && /^previous-[a-f0-9]{32}$/.test(rel[0]) &&
    serverScripts.includes(win ? rel[1].toLowerCase() : rel[1]);
}

function findFolderNodePids() {
  const pids = new Set();
  const validPid = pid => Number.isSafeInteger(pid) && pid > 0 &&
    pid !== process.pid && pid !== process.ppid;
  if (win) {
    const psScript = `[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop | ` +
      'Select-Object ProcessId,ParentProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress';
    const res = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 8000 });
    if (!res.ok) throw Error('Kunde inte kontrollera lokala FASTIGHETSSYSTEM-processer. Starten avbröts.');
    let rows;
    try { rows = res.stdout.trim() ? [JSON.parse(res.stdout)].flat() : []; }
    catch { throw Error('Kunde inte läsa lokala processer. Starten avbröts.'); }
    const candidates = rows.filter(row => row && validPid(row.ProcessId)).map(row => ({
      ...row,
      args: (row.CommandLine || '').match(/"[^"]*"|[^\s"]+/g)?.slice(1).map(arg => arg.replace(/^"|"$/g, '')) || [],
    }));
    for (const row of candidates) {
      if (hasOwnScript(row.args, null)) pids.add(row.ProcessId);
    }
    // Old installations can use a relative script with the portable runtime,
    // or launch a relative server as the child of a verified Fastighetssystem launcher.
    for (const row of candidates) {
      if (row.args.some(arg => noStopArgs.has(arg))) continue;
      const relativeScript = serverScripts.includes((scriptArgument(row.args) || '').replace(/^\.[\\/]/, '').toLowerCase());
      const ownedRuntime = row.ExecutablePath &&
        normalize(row.ExecutablePath) === normalize(path.join(data, 'runtime', 'node.exe'));
      if (relativeScript && (ownedRuntime || pids.has(row.ParentProcessId))) pids.add(row.ProcessId);
    }
  } else {
    for (const entry of fs.readdirSync('/proc')) {
      const pid = Number(entry);
      if (!/^\d+$/.test(entry) || !validPid(pid)) continue;
      try {
        const exe = fs.readlinkSync('/proc/' + pid + '/exe').replace(/ \(deleted\)$/, '');
        const comm = fs.readFileSync('/proc/' + pid + '/comm', 'utf8').trim();
        if (!['node', 'nodejs'].includes(path.basename(exe)) && !['node', 'nodejs'].includes(comm)) continue;
        const args = fs.readFileSync('/proc/' + pid + '/cmdline', 'utf8').split('\0').slice(1);
        let cwd = null;
        try { cwd = fs.readlinkSync('/proc/' + pid + '/cwd').replace(/ \(deleted\)$/, ''); } catch { /* absolute script still works */ }
        if (hasOwnScript(args, cwd)) {
          pids.add(pid);
          continue;
        }
        // A launcher can have been started through a second code folder while
        // explicitly using this same SQLite root. Verify the Fastighetssystem package and
        // exact root before stopping it; never inspect or print DB contents.
        const script = scriptArgument(args);
        if (!script || !(path.isAbsolute(script) || cwd)) continue;
        const scriptPath = normalize(path.resolve(cwd || root, script));
        if (!serverScripts.includes(path.basename(scriptPath))) continue;
        const dir = path.dirname(scriptPath);
        const argRoot = args.indexOf('--sqlite-root');
        let explicitRoot = argRoot >= 0 ? args[argRoot + 1] : null;
        if (!explicitRoot) {
          const env = fs.readFileSync('/proc/' + pid + '/environ', 'utf8').split('\0');
          explicitRoot = env.find(value => value.startsWith('FASTIGHET_SQLITE_ROOT='))?.slice('FASTIGHET_SQLITE_ROOT='.length);
        }
        if (explicitRoot && path.isAbsolute(explicitRoot) && normalize(explicitRoot) === normalize(root) &&
            (ownedTag(dir) || (fs.existsSync(path.join(dir, 'fastighet-local.cjs')) &&
              fs.existsSync(path.join(dir, 'server.ts'))))) pids.add(pid);
      } catch { /* Process exited or belongs to another user. */ }
    }
  }
  return [...pids];
}

async function stopFolderNodeProcesses() {
  if (team || portable) return; // Sharing a program path does not imply ownership of other processes.
  const pids = findFolderNodePids();
  if (!pids.length) return;
  for (const pid of pids) {
    if (win) {
      run('taskkill.exe', ['/PID', String(pid)], { timeout: 5000 });
    } else {
      try { process.kill(pid, 'SIGTERM'); } catch { /* may already have exited */ }
    }
  }
  const began = Date.now();
  while (Date.now() - began < 5000 && pids.some(pid => isRunning(pid))) await sleep(200);
  if (win) {
    // Managed instances were stopped through their private control channel.
    // Only re-identified orphaned Fastighetssystem processes may need Windows taskkill /F.
    const stillOwned = new Set(findFolderNodePids());
    for (const pid of pids) {
      if (stillOwned.has(pid) && isRunning(pid)) run('taskkill.exe', ['/PID', String(pid), '/F'], { timeout: 5000 });
    }
  }
  const forceBegan = Date.now();
  while (Date.now() - forceBegan < 5000 && pids.some(pid => isRunning(pid))) await sleep(200);
  if (pids.some(pid => isRunning(pid))) throw Error('En tidigare FASTIGHETSSYSTEM-process kunde inte stängas. Starten avbröts för att skydda databasen.');
  console.log('Stängde befintlig FASTIGHETSSYSTEM-process i startmappen.');
}

function serviceEnv() {
  const env = { ...process.env };
  for (const name of Object.keys(env)) {
    if (/^(?:GH_.+|GITHUB_TOKEN|NODE_OPTIONS|TRUST_PROXY|FASTIGHET_(?:DATA_DIR|DB_FILE|SQLITE_ROOT|WINDOWS_CONTROL_DIR|MANAGED_SHUTDOWN))$/i.test(name)) delete env[name];
  }
  delete env.FASTIGHET_UPDATE_TARGET;
  env.FASTIGHET_START_ROOT = source;
  env.HOST = '127.0.0.1';
  return env;
}

function writeState(state) {
  fs.writeFileSync(statePath, JSON.stringify(state) + '\n', { flag: 'wx', mode: 0o600 });
}

async function start(tag) {
  await requireFreePort();
  cleanStartLogs();
  const state = { id: id(), tag, port, database: process.env.FASTIGHET_SQLITE_NAME };
  const dir = path.join(data, 'run-' + state.id);
  safeDirectory(dir);
  const log = fs.openSync(path.join(dir, 'start.log'), 'wx', 0o600);
  let child;
  try {
    child = spawn(process.execPath, [path.join(app, 'fastighet-local.cjs'),
      '--sqlite-root', root, '--port', port, '--no-browser'], {
      cwd: app,
      env: { ...serviceEnv(), FASTIGHET_WINDOWS_CONTROL_DIR: dir, FASTIGHET_LAUNCHER_DIR: source },
      stdio: ['ignore', log, log],
      detached: true,
      windowsHide: true,
      shell: false,
    });
  } finally { fs.closeSync(log); }
  let spawnError;
  child.on('error', error => { spawnError = error; });
  child.unref();
  if (child.pid) {
    state.pid = child.pid;
    try {
      writeState(state);
    } catch (error) {
      fs.writeFileSync(path.join(dir, 'stop'), 'stop\n', { flag: 'wx', mode: 0o600 });
      throw error;
    }
  }
  const began = Date.now();
  while (!spawnError && isRunning(state.pid) && Date.now() - began < stopTimeoutMs) {
    if (ready(state)) return;
    await sleep(250);
  }
  if (state.pid) await stop(state);
  throw Error('Fastighetssystem kunde inte bekräfta lokal start. ' + failureHint(dir));
}

async function fingerprint() {
  if (ensureRegular(db + '-journal', false, true) && fs.statSync(db + '-journal').size > 0) {
    throw Error('SQLite har en aktiv journal. Be alla spara och stänga via Teams. Radera inga filer. Kör sedan Starta-Fastighetssystem.bat eller Starta-Fastighetssystem.sh från den lokala mappen.');
  }
  for (const suffix of ['-wal', '-shm']) {
    if (ensureRegular(db + suffix, false, true)) {
      throw Error('SQLite har en aktiv journal. Be alla spara och stänga via Teams. Radera inga filer. Kör sedan Starta-Fastighetssystem.bat eller Starta-Fastighetssystem.sh från den lokala mappen.');
    }
  }
  return ensureRegular(db, false, true) ? await digest(db) : null;
}

function snapshot(application) {
  const r = run(process.execPath, [path.join(application, 'fastighet-local.cjs'), '--sqlite-backup', root], {
    interactive: true, cwd: application, env: serviceEnv(),
  });
  if (!r.ok) throw Error('Säkerhetskopieringen misslyckades. Ingen uppdatering gjordes. Kontrollera ledigt utrymme och att mappen backup är skrivbar. Stäng andra databasprogram.');
}

function launchBrowser() {
  console.log('Fastighetssystem kör lokalt: ' + localUrl());
  if (process.argv.includes('--no-browser') || process.argv.includes('--update') || (!win && !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)) return;
  const child = spawn(win ? 'explorer.exe' : 'xdg-open', [localUrl()], { detached: true, stdio: 'ignore', windowsHide: true, shell: false });
  child.on('error', () => {
    console.error('Webbläsaren kunde inte öppnas. Öppna ' + localUrl());
    process.exitCode = 1;
  });
  child.unref();
}

// Watchdog: övervaka servern och starta om vid krasch/hängning.
// Kollegan dubbelklickar bara på ikonen; systemet sköter sig självt.
async function watchLoop() {
  const statusPath = path.join(data, 'watchdog-status.json');
  const writeWatchStatus = (patch) => {
    try {
      safeDirectory(data);
      let prev = {};
      try { prev = JSON.parse(fs.readFileSync(statusPath, 'utf8')); } catch { /* ny */ }
      fs.writeFileSync(statusPath, JSON.stringify({ ...prev, ...patch, updatedAt: new Date().toISOString() }, null, 2) + '\n', { mode: 0o600 });
    } catch { /* bästa försök */ }
  };
  const restarts = [];
  let failures = 0;
  let attempt = 0;
  console.log('Watchdog aktiv: systemet startar om sig självt vid fel. Stäng det här fönstret för att stoppa övervakningen.');
  for (;;) {
    const kinds = [await healthKind(preferredPort), await healthKind(reservePort)];
    if (kinds.includes('fastighet')) {
      failures = 0; attempt = 0;
      writeWatchStatus({ state: 'running', port: kinds[0] === 'fastighet' ? Number(preferredPort) : Number(reservePort), restarts: restarts.length });
      await sleep(10000);
      continue;
    }
    failures++;
    if (failures < 3) { await sleep(5000); continue; }
    const now = Date.now();
    if (restarts.filter(t => now - t < 600000).length >= 5) {
      console.error('Systemet kunde inte starta efter flera försök. Kontakta admin — felinformation finns i data/watchdog-status.json.');
      writeWatchStatus({ state: 'error', error: 'för många omstarter', restarts: restarts.length });
      process.exitCode = 1;
      return;
    }
    restarts.push(now);
    const wait = Math.min(60000, 2000 * 2 ** attempt++);
    console.warn('Systemet svarar inte. Startar om automatiskt…');
    writeWatchStatus({ state: 'restarting', restarts: restarts.length, lastRestartAt: new Date().toISOString() });
    const child = spawn(process.execPath, [__filename, '--no-browser'], { cwd: root, stdio: 'inherit', shell: false, windowsHide: true, env: { ...process.env, FASTIGHET_WATCHDOG: '1' } });
    await new Promise(resolve => { child.on('exit', resolve); child.on('error', resolve); });
    failures = 0;
    await sleep(wait);
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (redirected) prepareLocalWorkspace(args);
  if (args.includes('--watch')) { checkLocalRoot(); await watchLoop(); return; }
  const updateMode = args.includes('--update');
  const loginMode = args.includes('--login');
  const report = (state, step, message, extra = {}) => {
    if (args.includes('--check') || args.includes('--stop') || args.includes('--help') || loginMode) return;
    writeUpdateStatus({ state, step, totalSteps: 6, message, error: null, ...extra });
  };
  if (args.some(arg => !['--stop', '--no-browser', '--check', '--help', '--update', '--login', '--watch'].includes(arg)) ||
      Number(args.includes('--stop')) + Number(args.includes('--check')) + Number(args.includes('--help')) + Number(updateMode) + Number(loginMode) > 1) {
    throw Error('Använd startfilen utan argument, eller med --check, --login, --update, --stop eller --no-browser.');
  }
  if (args.includes('--help')) {
    console.log('Fastighetssystem lokal SQLite-start: --check visar installerad/senaste version, --login loggar in på GitHub via webbläsaren, --update kör självuppdatering med statusfil, --stop stänger appen, --no-browser startar utan webbläsare.');
    return;
  }
  if (Number(process.versions.node.split('.')[0]) < 22 || !['win32', 'linux'].includes(process.platform) || process.arch !== 'x64') {
    throw Error('Den här startaren behöver Node 22/24 och Windows eller Linux x64.');
  }
  if (!args.includes('--stop')) checkLocalRoot();
  if (loginMode) {
    const gh = ghPath();
    const auth = run(gh, ['auth', 'login', '--hostname', 'github.com', '--web', '--git-protocol', 'https'], {interactive:true, timeout:600000});
    if (!auth.ok) throw Error('GitHub-inloggningen misslyckades. Ingen app eller databas ändrades.');
    const remote = latestRelease(gh, false);
    if (!remote.reachable) throw Error(remote.error);
    console.log('GitHub-inloggning klar. Senaste publicerade version: ' + (remote.tag || 'ingen') + '. Kör startfilen igen.');
    return;
  }
  safeDirectory(data);
  safeDirectory(backup);
  ensureRegular(db, false, true);
  try { fs.mkdirSync(lock, { mode: 0o700 }); }
  catch (error) {
    if (error.code === 'EEXIST') throw Error('En start/uppdatering pågår redan. Se README om en tidigare start avbröts.');
    throw error;
  }
  try {
    const check = args.includes('--check');
    const state = await runningState();
    if (args.includes('--stop')) {
      if (state) await stop(state);
      await stopFolderNodeProcesses();
      cleanupLegacyLock();
      try { checkLocalRoot(); cleanStartLogs(); } catch { /* Never prune shared roots. */ }
      console.log('Fastighetssystem är stängt.');
      for (const candidate of [preferredPort, reservePort]) {
        if (!(await portIsFree(candidate))) console.log('Port ' + candidate + ' används fortfarande. Ingen annan process stoppades.');
      }
      return;
    }
    // A OneDrive launch may have a newer app on this device. Never rename shared files.
    const installDir = path.join(root, 'app');
    const localVersion = redirected && ownedTag(installDir);
    if (localVersion && localVersion > (ownedTag(app) || '')) app = installDir;
    const tag = ownedTag(app);
    if (portable && updateMode) {
      if (!state || state.tag !== tag) throw Error('Starta om programmet innan du uppdaterar.');
      const name = state.database || 'fastighet.db';
      if (!/^(?:data[\\/])?[^\\/:]+\.db$/i.test(name)) throw Error('Ogiltigt databasnamn.');
      process.env.FASTIGHET_SQLITE_NAME = name;
      db = path.join(root, name);
      checkLocalRoot();
      ensureRegular(db, false);
    }
    if (!tag && ensureRegular(app, true, true)) throw Error('app-mappen tillhör inte en verifierad SQLite-release. Ingen fil ersattes.');

    if (portable && !updateMode) {
      if (!tag) throw Error('Ofullständig installation. Packa upp hela ZIP-filen i en lokal mapp.');
      for (const file of ['server.bundle.cjs', 'preUpdateBackup.bundle.cjs', 'package.json']) {
        ensureRegular(path.join(app, file), false);
      }
      if (check) selectDatabase(true);
      if (check) return console.log('Fastighetssystem ' + tag + ' lokalt, ' + process.platform + ' x64.');
    }
    if (team && !check && state && state.tag === tag && ready(state)) {
      port = String(state.port);
      launchBrowser();
      return;
    }
    // Mandatory Stop on every normal Starta-Fastighetssystem.bat / Starta-Fastighetssystem.sh execution (except read-only --check and live-polled --update).
    if (!check && !updateMode) {
      console.log('Stoppar tidigare FASTIGHETSSYSTEM-instans före start…');
      if (state) await stop(state);
      await stopFolderNodeProcesses();
      await choosePort();
      cleanupLegacyLock();
    } else if (!check) {
      // Keep the browser's current origin during an in-app update.
      if (state && [preferredPort, reservePort].includes(String(state.port))) port = String(state.port);
      cleanupLegacyLock();
    }

    if (team) {
      if (!tag) throw Error('Appen saknas. Vänta på OneDrive och kontrollera att hela paketet är tillgängligt.');
      if (check) return console.log('OneDrive ' + tag);
      const driver = require('./team.cjs');
      driver.prepare(root);
      try { await start(tag); driver.log('Start OK ' + tag); }
      catch (error) { driver.log('Startfel ' + tag + '. Kontrollera synk och lokal startlogg.'); throw error; }
      launchBrowser();
      return;
    }
    if (portable && !updateMode) {
      selectDatabase(false);
      console.log('Startar den lokala servern…');
      await start(tag);
      launchBrowser();
      return;
    }
    if (!check) console.log('Kontrollerar senaste versionen på GitHub…');
    report('checking', 1, 'Söker efter senaste versionen på GitHub…', { currentVersion: tag || null, targetVersion: null });
    const gh = ghPath();
    const updater = portable && updateMode ? require('./runtime/portable-update.cjs') : null;
    const remote = updater ? await updater.latest(process.env.FASTIGHET_UPDATE_TARGET)
      : latestRelease(gh, !check && !tag && !updateMode);
    if (check) {
      console.log('Installerad: ' + (tag || 'ingen') + '. Senaste publicerade SQLite-release: ' +
        (remote.tag || (remote.reachable ? 'ingen' : 'kunde inte läsas')) + '.');
      if (!remote.reachable) console.warn(remote.error);
      return;
    }
    if (!remote.tag && !tag) {
      throw Error(remote.reachable ? 'Ingen stabil SQLite-release är publicerad ännu.' :
        remote.error);
    }
    if (updateMode && !remote.reachable) {
      throw Error(remote.error);
    }
    if (!remote.tag || (tag && versionCompare(remote.tag, tag) <= 0)) {
      if (!remote.reachable) {
        console.warn(remote.error + ' Startar den installerade versionen.');
        writeUpdateStatus({state:'error',step:1,totalSteps:6,message:remote.error,currentVersion:tag,targetVersion:null,error:remote.error});
      }
      if (updateMode) {
        const currentState = await runningState();
        if (!currentState) { await stopFolderNodeProcesses(); await choosePort(); await start(tag); }
      } else {
        await start(tag);
      }
      if (remote.reachable) {
        const message = remote.tag ? 'Redan på senaste publicerade versionen (' + tag + ').' : 'Ingen stabil release hittades. Installerad version behålls.';
        console.log(message);
        writeUpdateStatus({state:'completed',step:6,totalSteps:6,message,error:null,currentVersion:tag,targetVersion:remote.tag});
      }
      launchBrowser();
      return;
    }
    report('downloading', 2, 'Förbereder nedladdning av ' + remote.tag + '…', { currentVersion: tag || null, targetVersion: remote.tag });
    const stage = fs.mkdtempSync(path.join(data, '.install-'));
    const previous = path.join(data, 'previous-' + id());
    let swapped = false;
    try {
      let stagedApp;
      try {
        if (updater) {
          stagedApp = await updater.stage(stage, remote, (state, step, msg) =>
            report(state, step, msg, {currentVersion: tag, targetVersion: remote.tag}));
          fs.writeFileSync(path.join(stagedApp,seal), await packageDigest(stagedApp), {flag:'wx',mode:0o600});
        } else stagedApp = await stageRelease(stage, gh, remote.tag, (st, stepNum, msg) => report(st, stepNum, msg, { currentVersion: tag || null, targetVersion: remote.tag }));
      } catch (error) {
        if (updateMode) throw error;
        if (!tag) throw error;
        await start(tag);
        report('error', 2, error.message, {error:error.message,currentVersion:tag,targetVersion:remote.tag});
        console.warn(error.message + ' Öppnar den installerade versionen.');
        launchBrowser();
        return;
      }
      report('backing_up', 4, 'Stoppar lokal server och tar säkerhetskopia av vald databas till backup/…', { currentVersion: tag || null, targetVersion: remote.tag });
      const activeBeforeSwap = await runningState();
      if (updater && (activeBeforeSwap?.id !== state.id || !fs.existsSync(db)))
        throw Error('Sessionen eller databasen har ändrats. Ingen uppdatering gjordes.');
      if (activeBeforeSwap) await stop(activeBeforeSwap);
      await stopFolderNodeProcesses();
      await choosePort();
      cleanupLegacyLock();
      const oldHash = await fingerprint();
      if (oldHash) {
        try {
          snapshot(tag ? app : stagedApp);
        } catch (error) {
          if (!tag || await fingerprint() !== oldHash) throw error;
          await start(tag);
          if (updateMode) throw error;
          report('error', 4, error.message, {error:error.message,currentVersion:tag,targetVersion:remote.tag});
          console.warn(error.message + ' Öppnar den installerade versionen.');
          launchBrowser();
          return;
        }
      }
      report('replacing', 5, 'Ersätter applikationsfiler i app/ (fastighet.db, data/ och backup/ lämnas orörda)…', { currentVersion: tag || null, targetVersion: remote.tag });
      const oldApp = app;
      const moveExisting = tag && (!redirected || localVersion);
      if (moveExisting) {
        try { fs.renameSync(installDir, previous); }
        catch (error) {
          if (ownedTag(app) === tag && await fingerprint() === oldHash) await start(tag);
          throw Error('Appmappen är låst. Stäng öppna programfiler och försök igen med Starta-Fastighetssystem.bat eller Starta-Fastighetssystem.sh. Ingen databas skrevs tillbaka.');
        }
      }
      try {
        fs.renameSync(stagedApp, installDir);
        app = installDir;
        swapped = true;
        report('restarting', 6, 'Startar om lokal server med ' + remote.tag + '…', { currentVersion: tag || null, targetVersion: remote.tag });
        await start(remote.tag);
      } catch (error) {
        const stillRunning = await runningState();
        if (!stillRunning && await fingerprint() === oldHash) {
          if (swapped) fs.renameSync(app, path.join(stage, 'failed-app'));
          if (tag) {
            if (moveExisting) fs.renameSync(previous, installDir);
            app = oldApp;
            await start(tag);
            launchBrowser();
            const rollbackMsg = 'Föregående programversion återställdes. Databasen ändrades inte. ' + (error.message.startsWith('Fastighetssystem kunde inte bekräfta') ? error.message : 'Kontrollera den lokala startloggen.');
            if (updateMode) {
              writeUpdateStatus({ state: 'error', step: 6, totalSteps: 6, message: rollbackMsg, error: error.message, currentVersion: tag, targetVersion: remote.tag });
              return;
            }
            report('error', 6, rollbackMsg, {error:error.message,currentVersion:tag,targetVersion:remote.tag});
            console.warn(rollbackMsg);
            return;
          }
        }
        throw Error(error.message + (tag ? ' Föregående app finns kvar i data/' + path.basename(previous) + '/. Ingen databas skrevs tillbaka.' : ''));
      }
      if (moveExisting) await pruneVerifiedApps(previous);
      if (moveExisting) console.log('Föregående verifierade app behölls i data/' + path.basename(previous) + '/.');
      // Best-effort refresh of launcher scripts if published alongside the release (never touches fastighet.db/data/backup).
      if (!portable) try {
        const launcherStage = path.join(stage, 'launcher');
        fs.mkdirSync(launcherStage, { recursive: true });
        const scriptName = win ? 'Starta-Fastighetssystem.bat' : 'Starta-Fastighetssystem.sh';
        const dl = run(gh, ['release', 'download', remote.tag, '--repo', repo, '--pattern', 'fastighet-start.cjs', '--pattern', scriptName, '--dir', launcherStage], { timeout: 30000 });
        if (dl.ok) {
          for (const fname of ['fastighet-start.cjs', scriptName]) {
            const srcFile = path.join(launcherStage, fname);
            if (fs.existsSync(srcFile) && fs.lstatSync(srcFile).isFile() && fs.statSync(srcFile).size > 50) {
              const dstFile = path.join(root, fname);
              fs.copyFileSync(srcFile, dstFile);
              if (fname === 'Starta-Fastighetssystem.sh') fs.chmodSync(dstFile, 0o755);
            }
          }
        }
      } catch {
        // Non-fatal: app update already succeeded.
      }
      console.log('Installerade ' + remote.tag + '.');
      report('completed', 6, 'Uppdatering till ' + remote.tag + ' klar!', { currentVersion: remote.tag, targetVersion: remote.tag });
      launchBrowser();
    } finally { fs.rmSync(stage, { recursive: true, force: true }); }
  } finally { fs.rmdirSync(lock); }
}

main().catch(error => {
  try { checkLocalRoot(); } catch { console.error(error.message); process.exitCode = 1; return; }
  if (process.argv.includes('--update')) {
    writeUpdateStatus({ state: 'error', message: error.message, error: error.message });
  }
  console.error('Fastighetssystem: ' + error.message);
  try {
    checkLocalRoot();
    if (ensureRegular(data, true, true) && (!fs.existsSync(launcherLog) || ensureRegular(launcherLog, false))) {
      fs.writeFileSync(launcherLog, new Date().toISOString() + '\n' + error.message + '\n', { mode: 0o600 });
      console.error('Felinformation sparad lokalt i data/launcher-last-error.txt.');
    }
  } catch { /* logging must never hide the original error */ }
  process.exitCode = 1;
});
