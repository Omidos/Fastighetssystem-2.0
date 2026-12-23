import fs from 'node:fs';
import { join, resolve } from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
const tmp = fs.mkdtempSync(join(os.tmpdir(), 'fastighet-test-'));
const win = process.platform === 'win32';
const parent = join(tmp, 'OneDrive - Test');
fs.mkdirSync(parent);
const team = join(parent, 'Valfri mapp ö ' + randomUUID()),
  shared = join(team, 'data');
const asset = resolve(
  process.argv[2],
  win ? 'fastighet-onedrive-windows-x64.zip' : 'fastighet-onedrive-linux-x64.tar.gz',
);
const tar = win ? join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
assert.equal(spawnSync(tar, ['-xf', asset, '-C', parent]).status, 0);
fs.renameSync(join(parent, 'FASTIGHETSSYSTEM-Team'), team);
const runtime = join(team, 'runtime', win ? 'node.exe' : 'node');
const profile = (name) => join(tmp, name);
const run = (name, args, input, fail = false) => {
  const env = { ...process.env, LOCALAPPDATA: profile(name), XDG_DATA_HOME: profile(name), OneDrive: parent };
  const r = spawnSync(runtime, args, { cwd: team, env, encoding: 'utf8', input, timeout: 65000 });
  if (r.error) throw r.error;
  assert.equal(r.status, fail ? 1 : 0, r.stdout + r.stderr);
  return r.stdout;
};
const start = (name) => run(name, ['team.cjs', '--no-browser']);
const stop = (name) => run(name, ['team.cjs', '--stop']);
const auth = {},
  passwords = {};
async function api(name, path, body, status = 200) {
  const res = await fetch('http://127.0.0.1:' + 3086 + '/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Connection: 'close',
      'X-Requested-With': 'OmniFASTIGHET',
      'Content-Type': 'application/json',
      ...auth[name],
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  assert.equal(res.status, status, path + ' ' + text.slice(0, 200));
  return path.startsWith('attachments/files') ? text : JSON.parse(text);
}
async function activate(name) {
  const { token } = await api(
    name,
    'auth/bootstrap',
    { password: (passwords[name] = 'Fiktiv-' + randomUUID()) },
    201,
  );
  auth[name] = { Authorization: 'Bearer ' + token };
}
try {
  run('a', ['team.cjs', '--no-browser'], undefined, true);
  run('a', ['app/teamSeed.bundle.cjs'], 'NY\nJA\n');
  run('a', ['app/teamSeed.bundle.cjs'], 'NY\nJA\n', true);
  console.log(start('a'));
  assert.ok(start('a').includes('3086'));
  const cmd = win ? 'cmd.exe' : 'bash';
  const checkStart = spawnSync(cmd, win
    ? ['/d', '/c', 'Starta-Fastighetssystem.bat --check']
    : ['Starta-Fastighetssystem.sh', '--check'], {
    cwd: team,
    encoding: 'utf8',
    timeout: 15000,
    env: { ...process.env, LOCALAPPDATA: profile('a'), XDG_DATA_HOME: profile('a') },
  });
  assert.equal(checkStart.status, 0, checkStart.stderr);
  assert.match(checkStart.stdout, /OneDrive v/);
  await activate('a');
  const p = await api('a', 'projects', { name: 'Testprojekt' }, 201);
  const attachment = await api(
    'a',
    'attachments/store',
    {
      fileName: 'exempel.txt',
      base64: Buffer.from('test').toString('base64'),
      entityType: 'project',
      entityId: p.id,
      mimeType: 'text/plain',
    },
    201,
  );
  stop('a');
  const first = join(shared, 'Drift', fs.readdirSync(join(shared, 'Drift'))[0], 'backup');
  const daily = fs.readdirSync(first).find((x) => /^fastighet-....-..-..[.]db$/.test(x));
  fs.renameSync(join(first, daily), join(first, 'fastighet-2000-01-01.db'));
  console.log(start('b'));
  await activate('b');
  assert.equal((await api('b', 'projects/' + p.id)).name, 'Testprojekt');
  assert.equal(await api('b', 'attachments/files/' + attachment.record.fileId), 'test');
  await api('b', 'sync/config', {syncDir: tmp}, 409);
  assert.equal((await api('b','sync/config',{enabled:false})).status.config.enabled,false);
  const eventCount = () => fs.readdirSync(join(shared,'sync','events')).length;
  const before = eventCount();
  const other = await api('b', 'projects', { name: 'Andra projektet' }, 201);
  await api('b', 'system/update/check', undefined, 409);
  assert.equal(eventCount(), before);
  assert.ok((await api('b','sync/status')).outboxCount > 0);
  stop('b');
  start('b');
  const login = await api('b','auth/login',{username:'admin',password:passwords.b});
  auth.b = { Authorization:'Bearer '+login.token };
  assert.equal((await api('b','sync/status')).config.enabled,false);
  const connected = (await api('b','sync/config',{enabled:true})).status;
  assert.equal(connected.outboxCount,0);
  assert.ok(connected.active);
  assert.ok(eventCount() > before);
  stop('b');
  console.log(start('a'));
  auth.a = {
    Authorization:
      'Bearer ' + (await api('a', 'auth/login', { username: 'admin', password: passwords.a })).token,
  };
  await api('a', 'sync/now', {}, 200);
  assert.equal((await api('a', 'projects/' + other.id)).name, 'Andra projektet');
  assert.ok(!fs.existsSync(join(first, 'fastighet-2000-01-01.db')));
  assert.ok(fs.existsSync(join(first, daily)));
  await api('a', 'sync/compact', {});
  stop('a');
  const drift = join(shared, 'Drift');
  assert.equal(fs.readdirSync(drift).length, 2);
  for (const id of fs.readdirSync(drift)) {
    const dir = join(drift, id);
    assert.ok(fs.readFileSync(join(dir, 'drift.log'), 'utf8').includes('Start OK'));
    const backups = join(dir, 'backup');
    const names = fs.readdirSync(backups);
    assert.equal(names.length, 1);
    const db = new DatabaseSync(join(backups, names[0]), { readOnly: true });
    try {
      assert.equal(db.prepare('pragma quick_check').get().quick_check, 'ok');
      assert.equal(db.prepare('select count(*) as n from users').get().n, 0);
      assert.ok(db.prepare('select count(*) as n from projects').get().n >= 1);
    } finally {
      db.close();
    }
  }
  assert.equal(
    fs
      .readdirSync(shared, { recursive: true })
      .some((f) => /run-|local-run|sync_config|fastighet-local.db/.test(f)),
    false,
  );
  assert.ok(!fs.readdirSync(profile('a'), { recursive: true }).some((f) => f.endsWith('.tmp-journal')));
  const source = join(tmp, 'restore');
  fs.mkdirSync(source);
  fs.copyFileSync(join(first, daily), join(source, 'fastighet.db'));
  const check = spawnSync(runtime, [join(team, 'app', 'teamSeed.bundle.cjs')], {
    cwd: source,
    input: source + '\nJA\n',
    encoding: 'utf8',
  });
  assert.equal(check.status, 0, check.stderr);
  const recovered = new DatabaseSync(join(source, 'data', 'sync', 'base', 'fastighet-base.db'), {
    readOnly: true,
  });
  try {
    assert.equal(recovered.prepare('select count(*) as n from projects').get().n, 2);
  } finally {
    recovered.close();
  }
  const moved = join(parent, 'Annat namn ' + randomUUID());
  fs.mkdirSync(join(moved,'data'), {recursive:true});
  const old = join(moved,'hvof.db');
  fs.copyFileSync(join(first,daily),old);
  const legacy = new DatabaseSync(old);
  legacy.exec('PRAGMA journal_mode=DELETE; ALTER TABLE fastighet_meta RENAME TO hvof_meta; PRAGMA application_id=0x48564f46;');
  legacy.close();
  const original = fs.readFileSync(old);
  const seed = spawnSync(runtime,[join(team,'app','teamSeed.bundle.cjs')],{
    cwd:moved, input:'\nJA\n', encoding:'utf8', env:{...process.env,OneDrive:parent}
  });
  assert.equal(seed.status,0,seed.stderr);
  assert.deepEqual(fs.readFileSync(old),original);
  assert.ok(fs.existsSync(join(moved,'data','team.json')));
  assert.ok(!fs.existsSync(join(moved,'data','data')));
  const meta = join(shared, 'sync', 'base', 'snapshot-meta.json');
  fs.writeFileSync(meta, '{"sha256":"fel"}');
  run('c', ['team.cjs', '--no-browser'], undefined, true);
  assert.ok(!fs.readdirSync(profile('c'), { recursive: true }).some((f) => f.endsWith('fastighet.db')));
  console.log('Team package PASS');
} finally {
  for (const n of ['b', 'a'])
    try {
      stop(n);
    } catch {}
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
}
