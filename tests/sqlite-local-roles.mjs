import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const suite = await mkdtemp(join(tmpdir(), 'fastighet-sqlite-local-roles-'));
const port = Number(process.env.FASTIGHET_ROLES_TEST_PORT || 3223);
const origin = 'http://127.0.0.1:' + port;
const password = 'Fiktiv-' + randomBytes(10).toString('hex');
const standardPassword = 'Fiktiv-' + randomBytes(10).toString('hex');
const standardHeaders = { 'X-Requested-With': 'OmniFASTIGHET' };
const local = '/local-coordinator';
let child;
let log = '';

async function start() {
  child = spawn(process.execPath, ['--import', 'tsx', 'server.ts', '--port', String(port)], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), NODE_ENV: 'production',
      FASTIGHET_FASTIGHETER_PILOT: '0', FASTIGHET_SQLITE_ROOT: suite, FASTIGHET_DATA_DIR: suite,
      FASTIGHET_DB_FILE: 'fastighet.db', ADMIN_PASSWORD: '', STANDARD_PASSWORD: standardPassword },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => { log += chunk; }); child.stderr.on('data', chunk => { log += chunk; });
  for (let i = 0; i < 80; i++) {
    if (child.exitCode !== null) throw new Error(log || 'Servern stannade');
    if (await fetch(origin + '/api/health').then(r => r.ok).catch(() => false)) return;
    await new Promise(resolve => setTimeout(resolve, 125));
  }
  throw new Error(log || 'Servern svarade inte');
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exit = once(child, 'exit'); child.kill(); await exit;
}
async function api(path, status, { method = 'GET', body, headers = standardHeaders } = {}) {
  const res = await fetch(origin + '/api' + path, { method, headers: body === undefined ? headers : {
    'Content-Type': 'application/json', ...headers,
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const result = await res.json();
  assert.equal(res.status, status, `${path}: ${JSON.stringify(result).slice(0, 250)}`);
  return result;
}

try {
  await start();
  assert.equal((await api('/auth/status', 200)).sqliteLocalCoordinator, true);
  assert.equal((await api('/auth/status', 200)).localCoordinatorReady, false);
  await api(local + '/properties', 503);
  const own = { id: 'p-fiktiv', name: 'Fiktiva huset', objectNo: 'QA7', propertyCode: 'QA7',
    address: 'Fiktivgatan 1', municipality: 'Exempelstaden', propertyDesignation: 'Fiktivteg 1:7',
    totalAreaM2: 100, contractNumber: 'test-avtal', projectName: 'Fiktiv-projekt', contactPerson: 'Exempelperson' };
  const bundle = { version: 3, exportedAt: new Date().toISOString(), app: 'Fastighetssystem', counts: {},
    data: { properties: [own], occupancies: [{ id: 'occ-7', name: 'Fiktiv blå verksamhet', propertyId: own.id }] } };
  const { token } = await api('/auth/bootstrap', 201, { method: 'POST', body: { password, migrateBundle: bundle } });
  assert.equal((await api('/auth/status', 200)).localCoordinatorReady, true);
  const adminHeaders = { ...standardHeaders, Authorization: 'Bearer ' + token };
  const coordinator = await api('/users',201,{method:'POST',headers:adminHeaders,body:{name:'Fiktiv samordnare',username:'fiktiv',email:'fiktiv@example.invalid',role:'coordinator',password:standardPassword,mustChangePassword:false}});
  const login = await api('/auth/login',200,{method:'POST',body:{username:'fiktiv@example.invalid',password:standardPassword}});
  const coordinatorHeaders={...standardHeaders,Authorization:'Bearer '+login.token};
  await api('/properties',200,{headers:coordinatorHeaders});
  await api('/sync/status',403,{headers:coordinatorHeaders});
  await api('/sync/revision',200,{headers:coordinatorHeaders});
  await api('/sync/config',200,{method:'POST',headers:adminHeaders,body:{enabled:true,syncDir:join(suite,'shared'),userName:'Fiktiv'}});
  await api('/project' , 401);
  await api('/properties', 401);
  await api('/portal/context', 401);
  await api('/backup', 401);
  await api(local + '/properties', 403, { headers: {} });
  await api(local + '/properties', 403, { headers: { ...standardHeaders, Origin: 'https://other.invalid' } });
  await api(local + '/properties', 403, { headers: { ...standardHeaders, 'Sec-Fetch-Site': 'same-site' } });
  await api(local + '/properties', 403, { headers: { ...standardHeaders, 'X-Forwarded-For': '127.0.0.1' } });
  await api(local + '/properties/' + own.id, 403, { method: 'DELETE' });
  await api(local + '/projects', 403);
  const list = await api(local + '/properties', 200);
  assert.equal(list.length, 1);
  assert.equal(list[0].objectNo, 'QA7');
  assert.equal(list[0].contractNumber, undefined);
  assert.equal(list[0].projectName, undefined);
  const [occ] = await api(local + '/occupancies', 200);
  assert.equal(occ.propertyId, own.id);
  const before = list[0].rowVersion;
  await api(local + '/properties/' + own.id, 422,
    { method: 'PUT', body: { expectedVersion: before, propertyDesignation: 'Fiktiv blå verksamhet' } });
  await api(local + '/properties/' + own.id, 400,
    { method: 'PUT', body: { expectedVersion: before, contractNumber: 'försök' } });
  const updated = await api(local + '/properties/' + own.id, 200,
    { method: 'PUT', body: { expectedVersion: before, propertyDesignation: 'Fiktivteg 1:9' } });
  const stale = await api(local + '/properties/' + own.id, 409,
    { method: 'PUT', body: { expectedVersion: before, propertyDesignation: 'Fiktivteg 1:10' } });
  assert.equal(stale.latest.rowVersion, updated.rowVersion);
  assert.equal(stale.latest.propertyDesignation, 'Fiktivteg 1:9');
  await api(local + '/occupancies/' + occ.id, 200,
    { method: 'PATCH', body: { expectedVersion: occ.rowVersion, name: 'Fiktiv grön verksamhet' } });
  await api(local + '/occupancies/' + occ.id, 409,
    { method: 'PATCH', body: { expectedVersion: occ.rowVersion, name: 'Fiktiv blå verksamhet' } });
  const created = await api(local + '/properties', 201, { method: 'POST',
    body: { name: 'Fiktiva huset två', address: 'Fiktivgatan 2', totalAreaM2: 110, propertyCode: 'QA8', objectNo: 'QA8' } });
  await api(local + '/occupancies', 201, { method: 'POST', body: { propertyId: created.id, name: 'Fiktiv andra verksamhet' } });
  const adminList = await api('/properties', 200, { headers: adminHeaders });
  assert.equal(adminList.find(row => row.id === own.id).contractNumber, 'test-avtal');
  await api('/projects', 200, { headers: adminHeaders });
  await api('/properties/'+created.id,200,{method:'PUT',headers:coordinatorHeaders,body:{archived:true,archivedAt:new Date().toISOString()}});
  await api('/occupancies/'+occ.id,200,{method:'PATCH',headers:coordinatorHeaders,body:{archived:true,archivedAt:new Date().toISOString()}});
  await api('/properties/'+created.id,403,{method:'DELETE',headers:coordinatorHeaders,body:{mode:'delete'}});
  const events=await Promise.all((await readdir(join(suite,'shared','events'))).filter(f=>f.endsWith('.json')).map(async f=>JSON.parse(await readFile(join(suite,'shared','events',f),'utf8'))));
  assert(events.some(e=>e.table==='properties'&&e.recordId===created.id&&e.payload.archived===true));
  assert(events.some(e=>e.table==='occupancies'&&e.recordId===occ.id&&e.payload.archived===true));
  const repair=await api('/sync/republish-archives',200,{method:'POST',headers:adminHeaders});
  assert.equal(repair.sent,2);
  await api('/admin/archive',403,{headers:coordinatorHeaders});
  await api('/admin/archive',200,{headers:adminHeaders});
  await api('/admin/archive/action',403,{method:'POST',headers:coordinatorHeaders,body:{action:'restore',occupancyIds:[occ.id],confirmation:'ÅTERSTÄLL'}});
  await api('/admin/archive/action',409,{method:'POST',headers:adminHeaders,body:{action:'purge',propertyIds:[created.id],confirmation:'RENSA'}});
  await api('/admin/archive/action',200,{method:'POST',headers:adminHeaders,body:{action:'restore',occupancyIds:[occ.id],confirmation:'ÅTERSTÄLL'}});

  await api('/auth/logout', 200, { method: 'POST', headers: adminHeaders });
  await api('/properties', 401, { headers: adminHeaders });
  assert.equal((await api(local + '/properties', 200)).length, 1);
  if (process.env.FASTIGHET_REQUIRE_SQLITE_ROLES === '1') {
    assert.equal((await readFile(join(suite, 'fastighet.db'))).subarray(0, 16).toString(), 'SQLite format 3\0');
  }
  await stop();
  await start();
  assert.equal((await api(local + '/properties', 200)).find(row => row.id === own.id).propertyDesignation, 'Fiktivteg 1:9');
  assert.equal((await api(local + '/occupancies', 200)).find(row => row.id === occ.id).name, 'Fiktiv grön verksamhet');
  console.log('Lokalt Admin-byte, dataminimering, nekad övrig/PWA-åtkomst, uppdatering, konflikt och omstart verifierade.');
} catch (error) {
  console.error(log);
  throw error;
} finally {
  await stop();
  await rm(suite, { recursive: true, force: true });
}
