// Disposable fixtures, no real database, release access or network outside loopback.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fastighet-stop-'));
const root = path.join(temp, 'portable folder');
const app = path.join(root, 'app');
fs.mkdirSync(app, { recursive: true });
const source = path.resolve('distribution/sqlite');
fs.copyFileSync(path.join(source, 'fastighet-start.cjs'), path.join(root, 'fastighet-start.cjs'));
// Den enda startfilen bredvid fastighet-start.cjs väljer automatiskt SQLite-läget.
for (const name of ['Starta-Fastighetssystem.sh', 'Starta-Fastighetssystem.bat']) {
  fs.copyFileSync(path.resolve(name), path.join(root, name));
}
fs.chmodSync(path.join(root, 'Starta-Fastighetssystem.sh'), 0o755);
const program = "require('node:http').createServer((q,r)=>r.end(JSON.stringify({ok:true,properties:0}))).listen(3086,'127.0.0.1',()=>console.log('ready'));";
const children = [];
async function serve(filename, cwd, relative = false, source = program) {
  fs.writeFileSync(filename, source);
  const child = spawn(process.execPath, [relative ? path.basename(filename) : filename], { cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(child);
  await Promise.race([once(child.stdout, 'data'), once(child, 'exit').then(() => { throw Error('Fixture could not start'); })]);
  return child;
}
function launch(arg = '--stop') {
  const cmd = process.platform === 'win32' ? 'cmd.exe' : 'bash';
  const args = process.platform === 'win32'
    ? ['/d', '/c', 'Starta-Fastighetssystem.bat ' + arg]
    : ['Starta-Fastighetssystem.sh', arg];
  return execFileSync(cmd, args, { cwd: root, encoding: 'utf8', timeout: 80000 });
}
const stop = () => launch('--stop');
const stateFile = path.join(root, 'data', 'local-run.json');
try {
  const own = await serve(path.join(app, 'server.bundle.cjs'), app, process.platform === 'linux');
  const unrelatedInRoot = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { cwd: app, stdio: 'ignore' });
  children.push(unrelatedInRoot);
  // Simulate stale synced state pointing at an unrelated, live PID.
  const staleId = '1'.repeat(32);
  fs.mkdirSync(path.join(root, 'data', 'run-' + staleId), { recursive: true });
  fs.writeFileSync(stateFile, JSON.stringify({ id: staleId, tag: 'v2026.12.17-0000', pid: unrelatedInRoot.pid }));
  assert.match(stop(), /Fastighetssystem är stängt|Fastighetssystem.*st.ngt/);
  assert.equal(fs.existsSync(stateFile), false);
  await Promise.race([once(own, 'exit'), sleep(3000).then(() => { if (own.exitCode === null && own.signalCode === null) throw Error('Fastighetssystem did not stop'); })]);
  assert.equal(unrelatedInRoot.exitCode, null);
  const foreign = await serve(path.join(temp, 'server.bundle.cjs'), temp);
  const output = stop();
  assert.match(output, /3086/);
  assert.equal(foreign.exitCode, null);
  // Use the real bundled application, with a disposable root and offline GitHub.
  // Never delete the unrelated process's working directory on Windows.
  const tag = 'v' + JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
  fs.writeFileSync(path.join(app, '.fastighet-sqlite-release'), tag);
  for (const file of ['fastighet-local.cjs', 'server.bundle.cjs', 'preUpdateBackup.bundle.cjs', 'package.json']) {
    fs.copyFileSync(path.resolve(file), path.join(app, file));
  }
  fs.cpSync(path.resolve('dist'), path.join(app, 'dist'), { recursive: true });
  const runtime = path.join(root, 'data', 'runtime');
  fs.mkdirSync(runtime, { recursive: true });
  // A bundled Node executable invoked with GH arguments fails without network.
  if (process.platform === 'win32') fs.copyFileSync(process.execPath, path.join(runtime, 'gh.exe'));
  else fs.writeFileSync(path.join(runtime, 'gh'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  // Only the expired launcher log may be removed, never its unrelated sibling.
  const oldRun = path.join(root, 'data', 'run-' + 'e'.repeat(32));
  fs.mkdirSync(oldRun, { recursive: true });
  const oldLog = path.join(oldRun, 'start.log');
  const sibling = path.join(oldRun, 'keep.txt');
  fs.writeFileSync(oldLog, 'synthetic');
  fs.writeFileSync(sibling, 'keep');
  const expired = new Date(Date.now() - 8 * 86400000);
  fs.utimesSync(oldLog, expired, expired);
  const outputStart = launch('--no-browser');
  assert.equal(fs.existsSync(oldLog), false);
  assert.equal(fs.readFileSync(sibling, 'utf8'), 'keep');
  assert.match(outputStart, /reservport 3087/);
  assert.match(outputStart, /127\.0\.0\.1:3087/);
  assert.equal(JSON.parse(fs.readFileSync(stateFile, 'utf8')).port, '3087');
  assert.equal((await fetch('http://127.0.0.1:3087/api/health').then(r => r.json())).version, tag.slice(1));
  assert.equal(foreign.exitCode, null);
  const old = JSON.parse(fs.readFileSync(stateFile, 'utf8')).pid;
  assert.match(launch('--no-browser'), /127\.0\.0\.1:3087/);
  assert.notEqual(JSON.parse(fs.readFileSync(stateFile, 'utf8')).pid, old);
  assert.match(stop(), /3086/);
  assert.equal(foreign.exitCode, null);
  assert.equal((await fetch('http://127.0.0.1:3086/api/health')).status, 200);
  assert.equal(fs.existsSync(stateFile), false);
  // An unrelated FASTIGHETSSYSTEM-shaped health response is never permission to kill or
  // blindly open a second instance when database identity is unknown.
  const exitedForeign = once(foreign, 'exit');
  foreign.kill();
  await exitedForeign;
  const otherFastighet = await serve(path.join(temp, 'other-fastighet.cjs'), temp, false,
    program.replace('properties:0', 'properties:0,version:"2026.12.17-0000",dbConnected:true'));
  assert.throws(() => execFileSync(process.execPath, [path.join(root, 'fastighet-start.cjs'), '--no-browser'], { cwd: root, encoding: 'utf8', timeout: 35000, stdio: 'pipe' }),
    error => /FASTIGHETSSYSTEM-instans.*3086/.test(error.stderr));
  assert.equal(otherFastighet.exitCode, null);
  assert.equal(fs.existsSync(stateFile), false);
  assert.match(fs.readFileSync(path.join(root, 'data', 'launcher-last-error.txt'), 'utf8'), /3086/);
  console.log('Verified stale PID, orphan stop, real packaged fallback to 3087, restart/stop and unrelated process safety.');
} finally {
  try { stop(); } catch { /* preserve original test failure */ }
  await Promise.all(children.map(async child => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }));
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
