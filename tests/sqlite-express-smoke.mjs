import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { once } from 'node:events';

const root = mkdtempSync(join(tmpdir(), 'fastighet-sqlite-smoke-'));
const knowledgeHome = mkdtempSync(join(tmpdir(), 'fastighet-knowledge-home-'));
const env = { ...process.env, HOME: knowledgeHome, USERPROFILE: knowledgeHome, HOST: '127.0.0.1', NODE_ENV: 'production', FASTIGHET_SQLITE_ROOT: root };
delete env.ADMIN_PASSWORD;
delete env.STANDARD_PASSWORD;
delete env.FASTIGHET_FASTIGHETER_PILOT;
delete env.OneDrive;
delete env.OneDriveCommercial;
delete env.OneDriveConsumer;

const socket = createServer();
socket.listen(0, '127.0.0.1');
await once(socket, 'listening');
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const site = 'http://127.0.0.1:' + port;
const db = join(root, 'fastighet.db');
let server, logs = '';
const fixture = {
  version: 3, app: 'Fastighetssystem', exportedAt: '2021-01-01', counts: {},
  data: {
    properties: [{
      id: 'testing', name: 'Fiktiv lokal', objectNo: '0042', propertyCode: '0042', propertyDesignation: 'Exempelhus SÄBO',
      address: 'Exempelgatan 2', totalAreaM2: 15, municipality: 'Exempelkommun', createdAt: '2021-01-01T00:00:00Z',
    }],
    occupancies: [{ id: 'occ-1', propertyId: 'testing', name: 'Fiktiv verksamhet' }],
    unknownModule: [{ stored: 'Fiktivt fält' }],
  },
};
const request = async (path, { method = 'GET', body, token, headers = {} } = {}) => {
  const r = await fetch(site + '/api' + path, { method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}), 'X-Requested-With': 'OmniFASTIGHET',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers,
    }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const raw = await r.text();
  try { return {status:r.status,data:JSON.parse(raw)}; } catch { return {status:r.status,data:raw}; }
};
async function start() {
  server = spawn(process.execPath, ['--import', 'tsx', 'server.ts', '--port', String(port)], { env: { ...env, PORT: String(port), FASTIGHET_MANAGED_SHUTDOWN: '1' }, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  for (const stream of [server.stdout, server.stderr]) stream.on('data', chunk => { logs += chunk; });
  for (let i = 0; i < 120; i++) {
    if (server.exitCode !== null) throw new Error(logs);
    try { if (await fetch(site + '/api/health').then(r => r.ok)) return; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error('Serverstart tog för lång tid.\n' + logs);
}
async function stop() {
  if (server && server.exitCode === null) {
    const current = server;
    const exited = once(current, 'exit');
    const timeout = setTimeout(() => current.kill('SIGTERM'), 12000);
    current.send({ method: 'stop-local-fastighet' });
    const [code, signal] = await exited;
    clearTimeout(timeout);
    assert.equal(signal, null, 'managed stop must not need a signal');
    assert.equal(code, 0);
  }
  server = undefined;
}

try {
  assert.equal(existsSync(db), false);
  await start();
  assert.equal(existsSync(db), false, 'första start skapar inte en skendatabas');
  const input = { method: 'POST', body: { password: 'Fiktivt testlösen 2026', migrateBundle: fixture } };
  const initial = await request('/auth/bootstrap', { ...input, headers: { 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(initial.status, 403);
  const admin = await request('/auth/bootstrap', input);
  assert.equal(admin.status, 201, JSON.stringify(admin.data) + logs);
  assert.equal(readFileSync(db).subarray(0, 15).toString(), 'SQLite format 3');
  const token = admin.data.token;
  assert.equal((await request('/admin/sqlite/migration-report')).status, 401);
  assert.deepEqual((await request('/admin/sqlite/migration-report', { token })).data.notices,
    [{ propertyId: 'testing', issue: 'activity' }]);
  const before = await request('/properties/testing', { token });
  assert.equal(before.data.objectNo, '0042');
  assert.equal(before.data.propertyDesignation, '');
  const invalid = await request('/properties/testing', { method: 'PUT', token, body: { propertyDesignation: 'Fiktiv verksamhet' } });
  assert.equal(invalid.status, 422);
  const put = await request('/properties/testing', { method: 'PUT', token,
    body: { propertyDesignation: 'Granskat kvarter 2', expectedUpdatedAt: before.data.updatedAt ?? before.data.createdAt },
  });
  assert.equal(put.status, 200, JSON.stringify(put.data) + logs);
  const conflict = await request('/properties/testing', { method: 'PUT', token,
    body: { propertyDesignation: 'Fiktivt kvarter 3', expectedUpdatedAt: before.data.updatedAt ?? before.data.createdAt, forceOverwrite: true },
  });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.data.latest.propertyDesignation, 'Granskat kvarter 2');
  assert.equal((await request('/maps/geocode', { method: 'POST', token, body: { address: 'Fiktivt' } })).status, 403);
  const savedModules = await request('/settings/modules', {
    method: 'PUT', token, body: { modules: { passage: false, projects: false }, orgName: 'Fiktiv organisation' },
  });
  assert.equal(savedModules.status, 200);
  assert.deepEqual(savedModules.data.modules, { passage: false, projects: false });
  // Real linked source, file hashes, local index and permission checks.
  const sourceDir = join(root, 'fiktiva-dokument');
  mkdirSync(sourceDir);
  const original = join(sourceDir, 'serviceavtal.txt');
  const textV1 = 'Fiktivt ventilationsavtal. Kontroll av luftflöden.';
  writeFileSync(original, textV1);
  assert.equal((await request('/admin/knowledge/search?q=ventilationsavtal')).status, 401);
  assert.equal((await request('/admin/document-import/preview-file?relativePath=fiktiva-dokument%2Fserviceavtal.txt', {token})).status, 403);
  const scanned = await request('/admin/document-import/scan', {method: 'POST', token, body: {folderPath: sourceDir, includeSubfolders: true}});
  assert.equal(scanned.status, 200);
  assert.equal(scanned.data.files.length, 1);
  const rel = scanned.data.files[0].relativePath;
  const linked = await request('/admin/document-import/link', {method:'POST',token,body:{items:[{relativePath:rel,propertyId:'testing',category:'avtal',title:'Fiktivt serviceavtal'}]}});
  assert.equal(linked.status, 201, JSON.stringify(linked.data));
  const pending = await request('/admin/knowledge/pending', {token});
  assert.equal(pending.status, 200);
  assert.equal(pending.data.pending.length, 1);
  const fileId = pending.data.pending[0].fileId;
  const digest = text => createHash('sha256').update(text).digest('hex');
  const index = await request('/admin/knowledge/index', {method:'POST',token,body:{fileId,hash:digest(textV1),text:textV1}});
  assert.equal(index.status,200,JSON.stringify(index.data));
  assert.equal((await request('/admin/knowledge/pending',{token})).data.current,1);
  const result = await request('/admin/knowledge/search?q=ventilationsavtal',{token});
  assert.equal(result.data.hits[0].hash,digest(textV1));
  assert.equal(readFileSync(original,'utf8'),textV1);
  const textV2 = 'Fiktivt ändrat ventilationsprotokoll.';
  writeFileSync(original,textV2);
  assert.equal((await request('/admin/knowledge/search?q=ventilationsavtal',{token})).data.hits.length,0);
  assert.equal((await request('/admin/knowledge/pending',{token})).data.pending.length,1);
  const updatedIndex = await request('/admin/knowledge/index',{method:'POST',token,body:{fileId,hash:digest(textV2),text:textV2}});
  assert.equal(updatedIndex.status,200);
  // Keep the live Team-Synk connection open during the managed stop.
  const stream = await fetch(site + '/api/sync/stream', {
    headers: { Authorization: 'Bearer ' + token, 'X-Requested-With': 'OmniFASTIGHET' },
  });
  assert.equal(stream.status, 200);
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  const startedStop = Date.now();
  await stop();
  assert.ok(Date.now() - startedStop < 10000, 'SSE must not block managed restart');
  await stream.body.cancel().catch(() => {});
  const backupDir = join(root, 'backup');
  const firstDaily = readdirSync(backupDir).find(name => /^fastighet-\d{4}-\d{2}-\d{2}\.db$/.test(name));
  assert.ok(firstDaily);
  renameSync(join(backupDir, firstDaily), join(backupDir, 'retained-copy.db'));
  await start();
  assert.ok(existsSync(join(backupDir, firstDaily)), 'start utan skrivning skapar dagens snapshot');
  const login = await request('/auth/login', { method: 'POST', body: { username: 'admin', password: 'Fiktivt testlösen 2026' } });
  assert.equal(login.status, 200, JSON.stringify(login.data) + logs);
  const after = await request('/properties/testing', { token: login.data.token });
  assert.equal(after.data.propertyDesignation, 'Granskat kvarter 2');
  assert.equal((await request('/admin/knowledge/search?q=ventilationsprotokoll',{token:login.data.token})).data.hits[0].hash,digest(textV2));
  const persistedModules = await request('/settings/modules', { token: login.data.token });
  assert.deepEqual(persistedModules.data.modules, { passage: false, projects: false });
  assert.equal(persistedModules.data.orgName, 'Fiktiv organisation');
  const reset = await request('/settings/modules', {
    method: 'PUT', token: login.data.token, body: { modules: {} },
  });
  assert.equal(reset.status, 200);
  assert.deepEqual(reset.data.modules, {});
  await stop();
  // A zero-byte daily file from an interrupted backup must not suppress the
  // next startup's backup. The old bytes and previous valid copy are retained.
  writeFileSync(join(backupDir, firstDaily), '');
  const retained = readFileSync(join(backupDir, 'retained-copy.db'));
  await start();
  assert.equal(readFileSync(join(backupDir, firstDaily)).subarray(0, 15).toString(), 'SQLite format 3');
  assert.deepEqual(readFileSync(join(backupDir, 'retained-copy.db')), retained);
  const damaged = readdirSync(backupDir).filter(name => name.startsWith(firstDaily + '.invalid-'));
  assert.equal(damaged.length, 1);
  assert.equal(readFileSync(join(backupDir, damaged[0])).length, 0);
  const nextLogin = await request('/auth/login', { method: 'POST', body: { username: 'admin', password: 'Fiktivt testlösen 2026' } });
  assert.equal(nextLogin.status, 200);
  const defaultsAfterRestart = await request('/settings/modules', { token: nextLogin.data.token });
  assert.deepEqual(defaultsAfterRestart.data.modules, {});
  assert.equal(defaultsAfterRestart.data.orgName, 'Fiktiv organisation');
  await stop();

  const snapshot = spawnSync(process.execPath, ['fastighet-local.cjs', '--sqlite-backup', root], { encoding: 'utf8' });
  assert.equal(snapshot.status, 0, snapshot.stdout + snapshot.stderr);
  assert.equal(readdirSync(join(root, 'backup')).filter(p => p.endsWith('.db')).length, 3);
  console.log('SQLite: skyddad setup, beteckning, 409-konflikt, omstart och backup verifierade.');
} finally {
  await stop();
  rmSync(root, { recursive: true, force: true });
  rmSync(knowledgeHome, {recursive:true,force:true});
}
