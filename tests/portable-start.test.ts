import { it, expect } from 'vitest';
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
