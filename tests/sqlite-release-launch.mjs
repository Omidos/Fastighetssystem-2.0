#!/usr/bin/env node
// Linux integration test with real archive operations and disposable SQLite/app fixtures.
// Kör: node tests/sqlite-release-launch.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourceDir = path.join(repoRoot, 'distribution', 'sqlite');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fastighet-sqlite-release-'));
const root = path.join(tmp, 'portable folder');
const releases = path.join(tmp, 'releases');
const launcher = path.join(root, 'Starta-Fastighetssystem.sh');
const env = { ...process.env, FASTIGHET_SQLITE_FIXTURE_RELEASES: releases };

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', env, ...options });
  assert.ifError(result.error);
  return result;
}
// Motsvarar bash `startfil ... | grep -q mönster` med pipefail: utdata ska
// matcha och startfilen ska avsluta med kod 0.
function launchMatches(pattern, args, { combined = false } = {}) {
  const result = run(launcher, args);
  const output = combined ? result.stdout + result.stderr : result.stdout;
  assert.match(output, pattern, `saknar ${pattern} i utdata från ${args.join(' ')}:\n${output}`);
  assert.equal(result.status, 0, `startfilen ${args.join(' ')} gav kod ${result.status}:\n${result.stdout}${result.stderr}`);
  return result;
}
function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function countIn(dir, pattern) {
  return fs.readdirSync(dir).filter((name) => pattern.test(name)).length;
}
function readPid() {
  return JSON.parse(fs.readFileSync(path.join(root, 'data', 'local-run.json'), 'utf8')).pid;
}
async function fetchRoot() {
  const response = await fetch('http://127.0.0.1:3086', { signal: AbortSignal.timeout(10000) });
  assert.equal(response.status, 200);
  return response.text();
}

const asset = 'fastighet-sqlite-linux-x64.tar.gz';
function makeRelease(tag, mode = '') {
  const dir = path.join(tmp, `input-${tag}`);
  const output = path.join(releases, tag);
  fs.mkdirSync(path.join(dir, 'app', 'dist'), { recursive: true });
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(dir, 'app', '.fastighet-sqlite-release'), `${tag}\n`);
  fs.writeFileSync(path.join(dir, 'app', 'dist', 'index.html'), '<html lang="sv"><title>Fiktiv testkandidat</title></html>\n');
  fs.writeFileSync(path.join(dir, 'app', 'fastighet-local.cjs'), `
const fs = require('node:fs');
const http = require('node:http');
const p = require('node:path');
const a = process.argv.slice(2);
const sql = require('node:sqlite');
if (a[0] === '--sqlite-backup') {
  const db = new sql.DatabaseSync(p.join(a[1], 'fastighet.db'));
  db.prepare('VACUUM INTO ?').run(p.join(a[1], 'backup', 'fixture-backup-'+Date.now()+'.db'));
  db.close();
  process.exit(0);
}
if (a[0] !== '--sqlite-root' || a[2] !== '--port' || a[3] !== '3086' || a[4] !== '--no-browser') process.exit(11);
if (fs.existsSync(p.join(__dirname, 'FAIL-START'))) process.exit(7);
const dir = process.env.FASTIGHET_WINDOWS_CONTROL_DIR;
const server = http.createServer((_, r) => r.end('Fiktivt svar för FASTIGHETSSYSTEM-test'));
server.listen(Number(a[3]), '127.0.0.1', () => {
  fs.writeFileSync(p.join(dir, 'ready'), String(process.pid) + '\\n');
});
const watcher = setInterval(() => {
  if (!fs.existsSync(p.join(dir, 'stop'))) return;
  clearInterval(watcher);
  server.close(() => fs.unlinkSync(p.join(dir, 'ready')));
}, 70);
`);
  if (mode === 'fail') fs.writeFileSync(path.join(dir, 'app', 'FAIL-START'), '');
  if (mode === 'link') fs.symlinkSync(path.join(root, 'fastighet.db'), path.join(dir, 'app', 'unsafe-link'));
  const tar = run('tar', ['-czf', path.join(output, asset), '-C', dir, 'app']);
  assert.equal(tar.status, 0, tar.stderr);
  fs.writeFileSync(path.join(output, `${asset}.sha256`), `${sha256(path.join(output, asset))}  ${asset}\n`);
  if (mode === 'damaged') fs.appendFileSync(path.join(output, asset), 'garbage');
}
function setCurrent(tag) {
  fs.writeFileSync(path.join(releases, 'list.json'),
    `[{"tagName":"v9.9.9","isPrerelease":false,"isDraft":false},{"tagName":"v2099.12.31-2359","isPrerelease":true,"isDraft":false},{"tagName":"v2099.12.30-2359","isPrerelease":false,"isDraft":true},{"tagName":"${tag}","isPrerelease":false,"isDraft":false}]\n`);
}

try {
  fs.mkdirSync(path.join(root, 'data', 'runtime'), { recursive: true });
  fs.mkdirSync(releases, { recursive: true });
  // Den enda startfilen kopieras bredvid fastighet-start.cjs; den ska då
  // automatiskt välja SQLite-läget.
  fs.copyFileSync(path.join(repoRoot, 'Starta-Fastighetssystem.sh'), launcher);
  fs.chmodSync(launcher, 0o755);
  fs.copyFileSync(path.join(sourceDir, 'fastighet-start.cjs'), path.join(root, 'fastighet-start.cjs'));
  fs.writeFileSync(path.join(root, 'data', 'runtime', 'gh'), `#!/usr/bin/env bash
set -euo pipefail
case "\${1-} \${2-}" in
  'release list')
    if [[ -e "$FASTIGHET_SQLITE_FIXTURE_RELEASES/not-signed-in" ]]; then exit 1; fi
    if [[ -e "$FASTIGHET_SQLITE_FIXTURE_RELEASES/old-cli" ]]; then echo 'unknown flag: --json' >&2; exit 1; fi
    cat "$FASTIGHET_SQLITE_FIXTURE_RELEASES/list.json"
    ;;
  'api --hostname')
    if [[ -e "$FASTIGHET_SQLITE_FIXTURE_RELEASES/not-signed-in" ]]; then exit 1; fi
    node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.env.FASTIGHET_SQLITE_FIXTURE_RELEASES+"/list.json","utf8")).map(r=>({tag_name:r.tagName,draft:r.isDraft,prerelease:r.isPrerelease}))))' ;;
  'auth status') exit 1 ;;
  'auth login')
    for arg in "$@"; do [[ "$arg" != "--web" ]] || found=1; done
    [[ "\${found-}" == "1" ]]
    touch "$FASTIGHET_SQLITE_FIXTURE_RELEASES/web-login-checked"
    rm -f "$FASTIGHET_SQLITE_FIXTURE_RELEASES/not-signed-in"
    ;;
  'release download')
    tag=$3
    shift 3
    dir=''
    while (($#)); do
      if [[ "$1" == "--dir" ]]; then dir=$2; break; else shift; fi
    done
    cp "$FASTIGHET_SQLITE_FIXTURE_RELEASES/$tag/"* "$dir/"
    ;;
  *) exit 99 ;;
esac
`, { mode: 0o755 });

  setCurrent('v2026.12.14-1901');
  makeRelease('v2026.12.14-1901');
  fs.writeFileSync(path.join(releases, 'not-signed-in'), '');
  launchMatches(/kunde inte läsas/, ['--check']);
  assert.ok(fs.existsSync(path.join(releases, 'not-signed-in')));
  launchMatches(/Installerade v2026\.12\.14-1901/, ['--no-browser']);
  assert.ok(fs.existsSync(path.join(releases, 'web-login-checked')));
  assert.equal(fs.existsSync(path.join(root, 'fastighet.db')), false);
  assert.equal(await fetchRoot(), 'Fiktivt svar för FASTIGHETSSYSTEM-test');
  let oldPid = readPid();
  fs.writeFileSync(path.join(releases, 'old-cli'), '');
  launchMatches(/Senaste publicerade SQLite-release: v2026\.12\.14-1901/, ['--check']);
  fs.rmSync(path.join(releases, 'old-cli'));
  const testDirs = Number(process.env.FASTIGHET_TEST_DIRS || 100);
  for (let n = 0; n < testDirs; n++) {
    const dir = path.join(root, 'data', `run-${n.toString(16).padStart(32, '0')}`);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'stop'), 'stop\n');
    fs.writeFileSync(path.join(dir, 'ready'), '123');
    fs.writeFileSync(path.join(dir, 'start.log'), 'fixture');
  }
  const restartTests = Number(process.env.FASTIGHET_RESTART_TESTS || 2);
  for (let n = 0; n < restartTests; n++) {
    const result = run(launcher, ['--no-browser']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(countIn(path.join(root, 'data'), /^run-/), 1);
  }
  fs.writeFileSync(path.join(root, 'fastighet.lock'), '');
  launchMatches(/Fastighetssystem kör lokalt/, ['--no-browser']);
  assert.equal(fs.existsSync(path.join(root, 'fastighet.lock')), false);
  const newPid = readPid();
  assert.notEqual(oldPid, newPid);
  oldPid = newPid;
  const createDb = run(process.execPath, ['-e',
    'const a=new (require("node:sqlite").DatabaseSync)(process.argv[1]); a.exec("CREATE TABLE fixture (id TEXT)"); a.prepare("INSERT INTO fixture VALUES (?)").run("fiktiv-test"); a.close()',
    path.join(root, 'fastighet.db')]);
  assert.equal(createDb.status, 0, createDb.stderr);
  const oldDigest = sha256(path.join(root, 'fastighet.db'));
  makeRelease('v2026.12.14-1902', 'damaged');
  setCurrent('v2026.12.14-1902');
  launchMatches(/SHA-256 stämmer inte/, ['--no-browser'], { combined: true });
  oldPid = readPid();
  makeRelease('v2026.12.14-1903');
  setCurrent('v2026.12.14-1903');
  launchMatches(/Installerade v2026\.12\.14-1903/, ['--no-browser']);
  assert.notEqual(oldPid, readPid());
  assert.equal(oldDigest, sha256(path.join(root, 'fastighet.db')));
  assert.equal(countIn(path.join(root, 'backup'), /\.db$/), 1);
  makeRelease('v2026.12.14-1904', 'fail');
  setCurrent('v2026.12.14-1904');
  launchMatches(/Föregående programversion återställdes/, ['--no-browser'], { combined: true });
  assert.ok(fs.existsSync(path.join(root, 'data', 'last-start-error.log')));
  assert.equal(countIn(path.join(root, 'data'), /^run-/), 1);
  assert.equal(fs.readFileSync(path.join(root, 'app', '.fastighet-sqlite-release'), 'utf8').trim(), 'v2026.12.14-1903');
  assert.equal(oldDigest, sha256(path.join(root, 'fastighet.db')));
  assert.equal(countIn(path.join(root, 'backup'), /\.db$/), 2);
  makeRelease('v2026.12.14-1905', 'link');
  setCurrent('v2026.12.14-1905');
  launchMatches(/filtyp som inte stöds/, ['--no-browser'], { combined: true });
  launchMatches(/Fastighetssystem är stängt\./, ['--stop']);
  assert.equal(fs.existsSync(path.join(root, 'data', 'local-run.json')), false);
  assert.equal(countIn(path.join(root, 'data'), /^run-/), 0);
  await assert.rejects(fetchRoot());
  for (const tag of ['v2026.12.14-1906', 'v2026.12.14-1907']) {
    makeRelease(tag);
    setCurrent(tag);
    const result = run(process.execPath, [path.join(root, 'fastighet-start.cjs'), '--update', '--no-browser']);
    assert.match(result.stdout, new RegExp(`Installerade ${tag.replaceAll('.', '\\.')}`));
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(countIn(path.join(root, 'data'), /^previous-/), 1);
  }
  const prior = fs.readdirSync(path.join(root, 'data')).find((name) => name.startsWith('previous-'));
  fs.writeFileSync(path.join(root, 'data', prior, 'unknown.txt'), 'keep\n');
  makeRelease('v2026.12.14-1908');
  setCurrent('v2026.12.14-1908');
  const update1908 = run(process.execPath, [path.join(root, 'fastighet-start.cjs'), '--update', '--no-browser']);
  assert.match(update1908.stdout, /Installerade v2026\.12\.14-1908/);
  assert.equal(update1908.status, 0, update1908.stdout + update1908.stderr);
  assert.equal(fs.readFileSync(path.join(root, 'data', prior, 'unknown.txt'), 'utf8').trim(), 'keep');
  run(launcher, ['--stop']);
  fs.writeFileSync(path.join(root, 'fastighet.db-journal'), 'busy\n');
  makeRelease('v2026.12.14-1909');
  setCurrent('v2026.12.14-1909');
  const journal = run(process.execPath, [path.join(root, 'fastighet-start.cjs'), '--update', '--no-browser']);
  assert.notEqual(journal.status, 0);
  assert.match(journal.stdout + journal.stderr, /Radera inga filer/);
  assert.equal(fs.readFileSync(path.join(root, 'fastighet.db-journal'), 'utf8').trim(), 'busy');
  assert.equal(fs.readFileSync(path.join(root, 'app', '.fastighet-sqlite-release'), 'utf8').trim(), 'v2026.12.14-1908');
  assert.equal(oldDigest, sha256(path.join(root, 'fastighet.db')));
  fs.rmSync(path.join(root, 'fastighet.db-journal'));
  fs.writeFileSync(path.join(releases, 'not-signed-in'), '');
  launchMatches(/Startar den installerade versionen/, ['--no-browser'], { combined: true });
  assert.equal(await fetchRoot(), 'Fiktivt svar för FASTIGHETSSYSTEM-test');
  launchMatches(/Fastighetssystem är stängt\./, ['--stop']);
  assert.equal(fs.existsSync(path.join(root, 'data', 'local-run.json')), false);
  assert.equal(countIn(path.join(root, 'data'), /^run-/), 0);
  const updateStatus = JSON.parse(fs.readFileSync(path.join(root, 'data', 'update-status.json'), 'utf8'));
  assert.equal(updateStatus.state, 'error');
  assert.equal(updateStatus.targetVersion, null);
  console.log('Linux: kontroll, obligatorisk stopp-omstart, fastighet.lock-städning, checksumma, snapshot, återställning, länkskydd, offline-fallback och stopp godkända.');
} finally {
  try {
    if (fs.existsSync(launcher)) spawnSync(launcher, ['--stop'], { stdio: 'ignore', env });
  } catch { /* städning får inte dölja testfelet */ }
  fs.rmSync(tmp, { recursive: true, force: true });
}
