import { it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

it('starts the portable check offline and rejects a missing server bundle', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Fastighet test å '));
  try {
    const launcher = path.join(dir, 'fastighet-start.cjs');
    fs.copyFileSync('distribution/sqlite/fastighet-start.cjs', launcher);
    for (const file of ['runtime/node', 'runtime/node.exe', 'app/dist/index.html', 'app/package.json',
      'app/server.bundle.cjs', 'app/preUpdateBackup.bundle.cjs', 'app/fastighet-local.cjs']) {
      const target = path.join(dir, file);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.writeFileSync(target, '');
    }
    fs.writeFileSync(path.join(dir, 'app/.fastighet-sqlite-release'), 'v2026.12.22-1146');
    const check = () => spawnSync(process.execPath, [launcher, '--check'], {
      env: { ...process.env, PATH: '' }, encoding: 'utf8', timeout: 5000,
    });
    const result = check();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('v2026.12.22-1146 lokalt');
    expect(fs.existsSync(path.join(dir, 'fastighet.db'))).toBe(false);
    fs.unlinkSync(path.join(dir, 'app/server.bundle.cjs'));
    expect(check().status).toBe(1);
  } finally {
    fs.rmSync(dir, {recursive: true, force: true});
  }
});

it('uses only the bundled runtimes without a second extraction', () => {
  for (const file of ['windows.bat.in', 'linux.sh.in']) {
    const script = fs.readFileSync('distribution/sqlite/' + file, 'utf8');
    expect(script).toContain('fastighet-start.cjs');
    expect(script).toMatch(/runtime[\\/]node/);
    expect(script).not.toMatch(/Expand-Archive|powershell|curl|https?:|tar -|unzip/i);
  }
});

it('keeps portable OneDrive sessions local and refuses to hide existing data', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-test-'));
  const src = path.join(temp, 'Sync', 'Fastighetssystem');
  const local = path.join(temp, 'local');
  try {
    for (const file of ['runtime/node', 'runtime/node.exe', 'app/dist/index.html', 'app/package.json',
      'app/server.bundle.cjs', 'app/preUpdateBackup.bundle.cjs', 'app/fastighet-local.cjs']) {
      const target = path.join(src, file);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.writeFileSync(target, '');
    }
    fs.writeFileSync(path.join(src, 'app/.fastighet-sqlite-release'), 'v2026.12.22-1327');
    const script = path.join(src, 'fastighet-start.cjs');
    fs.copyFileSync('distribution/sqlite/fastighet-start.cjs', script);
    const check = (base = local) => spawnSync(process.execPath, [script, '--check'], {
      env: { ...process.env, OneDriveCommercial: path.dirname(src), XDG_DATA_HOME: base, LOCALAPPDATA: base },
      encoding: 'utf8', timeout: 5000,
    });
    expect(check(path.join(src, 'nested')).status).toBe(1);
    expect(fs.existsSync(path.join(src, 'nested'))).toBe(false);
    expect(check().status).toBe(0);
    expect(check().stdout).toContain(local);
    expect(fs.existsSync(path.join(src, 'data'))).toBe(false);
    fs.writeFileSync(path.join(src, 'fastighet.db'), 'test');
    expect(check().stderr).toContain('Befintliga data');
    expect(fs.readFileSync(path.join(src, 'fastighet.db'), 'utf8')).toBe('test');
    fs.writeFileSync(path.join(src, 'annan.db'), 'test');
    expect(check().stderr).toContain('Flera databaser');
    fs.writeFileSync(path.join(src, 'hvof.db'), 'test');
    expect(check().stderr).toContain('Befintliga data');
    expect(fs.readdirSync(local, {recursive:true}).some(name => String(name).endsWith('.db'))).toBe(false);
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
});

it('checks HVOF version 1 on a private copy and rejects unsupported versions', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portable-format-'));
  try {
    const launcher = path.join(dir, 'fastighet-start.cjs');
    fs.copyFileSync('distribution/sqlite/fastighet-start.cjs', launcher);
    for (const file of ['runtime/node', 'runtime/node.exe', 'app/dist/index.html', 'app/package.json',
      'app/server.bundle.cjs', 'app/preUpdateBackup.bundle.cjs', 'app/fastighet-local.cjs']) {
      const target = path.join(dir, file);
      fs.mkdirSync(path.dirname(target), {recursive: true});
      fs.writeFileSync(target, 'FASTIGHET_SQLITE_NAME');
    }
    fs.writeFileSync(path.join(dir, 'app/.fastighet-sqlite-release'), 'v2026.12.22-1335');
    const file = path.join(dir, 'hvof.db');
    const db = new DatabaseSync(file);
    db.exec(`PRAGMA application_id=0x48564f46; PRAGMA user_version=1;
      CREATE TABLE hvof_meta(singleton INTEGER, generation INTEGER, arrays_json TEXT);
      INSERT INTO hvof_meta VALUES(1,2,'{"keys":["users"]}');
      CREATE TABLE users(position INTEGER,raw_json TEXT);
      INSERT INTO users VALUES(0,'{"role":"admin","passwordHash":"test","passwordSalt":"test"}');`);
    db.close();
    const before = fs.readFileSync(file);
    const check = () => spawnSync(process.execPath, [launcher, '--check'], {encoding:'utf8',timeout:5000});
    expect(check().status).toBe(0);
    expect(fs.readFileSync(file)).toEqual(before);
    const newer = new DatabaseSync(file);
    newer.exec('PRAGMA user_version=2');
    newer.close();
    expect(check().stderr).toContain('version 2');
    expect(fs.existsSync(path.join(dir, 'fastighet.db'))).toBe(false);
  } finally { fs.rmSync(dir, {recursive:true, force:true}); }
});

it('keeps the normal Windows release start silent and preserves command-line output', () => {
  const script = fs.readFileSync('distribution/sqlite/windows.bat.in', 'utf8');
  expect(script).toContain('if not "%~1"=="" goto cli');
  expect(script).toContain('runtime\\windows-start.cjs');
  expect(script).toContain('if not errorlevel 1 exit /b 0');
  expect(script.split('\n:incomplete')[0]).not.toMatch(/^echo /m);
  const { runHidden } = createRequire(import.meta.url)('../distribution/sqlite/windows-start.cjs');
  const calls: unknown[] = [];
  runHidden('/test', (...args: unknown[]) => {
    calls.push(args);
    return { status: 0, stderr: 'irrelevant warning' };
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ 2: { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] } });
});

it('shows only the failure and never inserts filenames into the Windows command', () => {
  const { runHidden } = createRequire(import.meta.url)('../distribution/sqlite/windows-start.cjs');
  const detail = 'Databasen A & B (test).db kunde inte öppnas.';
  const calls: unknown[][] = [];
  vi.stubEnv('SystemRoot', 'C:\\Windows');
  try {
    runHidden('/test', (...args: unknown[]) => {
      calls.push(args);
      return { status: 1, stderr: 'Warning\r\nFastighetssystem: ' + detail + '\r\nFelinformation sparad lokalt.' };
    });
    expect(calls).toHaveLength(2);
    expect(calls[1][2]).toMatchObject({ env: { FASTIGHET_ERROR: detail } });
    expect(JSON.stringify(calls[1][1])).not.toContain(detail);
    expect(JSON.stringify(calls[1][1])).toContain('pause >nul');
  } finally { vi.unstubAllEnvs(); }
});
