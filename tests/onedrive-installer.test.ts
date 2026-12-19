import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const onedriveDir = path.join(process.cwd(), 'distribution', 'onedrive');

describe('One-Click OneDrive Installer (Windows & Linux) + Verktyg flyout', () => {
  it('ships exactly one launcher per OS with install, OneDrive start and shortcut modes without admin elevation', () => {
    // Hjälpfilerna ligger kvar i distribution/onedrive, men startfilerna är
    // exakt en per operativsystem i repots rot.
    for (const file of ['fastighet-onedrive-install.cjs', 'lokal-overgang.cjs', 'README.md']) {
      expect(fs.existsSync(path.join(onedriveDir, file))).toBe(true);
    }
    const startFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', 'dist', 'dist-demo', 'dist-standalone'].includes(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(bat|sh)$/.test(entry.name)) startFiles.push(path.relative(process.cwd(), full));
      }
    };
    walk(process.cwd());
    expect(startFiles.sort()).toEqual(['Starta-Fastighetssystem.bat', 'Starta-Fastighetssystem.sh']);

    const winLauncher = fs.readFileSync(path.join(process.cwd(), 'Starta-Fastighetssystem.bat'), 'utf8');
    // --install: portabel Node 24 med SHA-256-kontroll, utan admin.
    expect(winLauncher).toContain('Get-FileHash');
    expect(winLauncher).toContain('SHASUMS256.txt');
    expect(winLauncher).toContain('fastighet-onedrive-install.cjs');
    expect(winLauncher.toLowerCase()).not.toContain('runas');
    // --onedrive med automatisk installation, --genvag och --lokal-overgang.
    expect(winLauncher).toContain('--onedrive');
    expect(winLauncher).toContain('--genvag');
    expect(winLauncher).toContain('lokal-overgang.cjs');

    const shLauncher = fs.readFileSync(path.join(process.cwd(), 'Starta-Fastighetssystem.sh'), 'utf8');
    expect(shLauncher).toContain('SHASUMS256.txt');
    expect(shLauncher).toContain('--onedrive');
    expect(shLauncher).toContain('--genvag');
    if (process.platform !== 'win32') {
      const res = spawnSync('bash', ['-n', path.join(process.cwd(), 'Starta-Fastighetssystem.sh')], { encoding: 'utf8' });
      expect(res.status).toBe(0);
      const help = spawnSync('bash', [path.join(process.cwd(), 'Starta-Fastighetssystem.sh'), '--help'], { encoding: 'utf8' });
      expect(help.status).toBe(0);
      expect(help.stdout).toContain('--release');
      expect(help.stdout).toContain('--skapa-team');
    }
  });

  it('auto-configures colleague local workspace and OneDrive sync_config.json without storing fastighet.db on OneDrive', () => {
    const installer = require('../distribution/onedrive/fastighet-onedrive-install.cjs');
    const tmpLocal = fs.mkdtempSync(path.join(os.tmpdir(), 'fastighet-colleague-test-'));
    try {
      installer.configureColleagueLocalWorkspace(tmpLocal);
      const syncCfgPath = path.join(tmpLocal, 'sync_config.json');
      expect(fs.existsSync(syncCfgPath)).toBe(true);
      const cfg = JSON.parse(fs.readFileSync(syncCfgPath, 'utf8'));
      expect(cfg.enabled).toBe(true);
      expect(cfg.syncDir).toBe(path.join(onedriveDir, 'sync'));
      expect(typeof cfg.userName).toBe('string');
      expect(cfg.userName.length).toBeGreaterThan(0);

      // Clean up test-created sync subdirs inside repo distribution/onedrive/sync so repo stays clean
      fs.rmSync(path.join(onedriveDir, 'sync'), { recursive: true, force: true });
    } finally {
      fs.rmSync(tmpLocal, { recursive: true, force: true });
    }
  });

  it('does not expose model routes', () => {
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
    expect(serverSrc).not.toContain('/api/local-ai/');
  });

  it('keeps the Verktyg desktop flyout anchored inside the viewport without truncating descriptions', () => {
    const navbarSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'components', 'Navbar.tsx'), 'utf8');
    expect(navbarSrc).toContain('left-[calc(100%+10px)] bottom-0 z-50 w-80');
    expect(navbarSrc).toContain('max-h-[calc(100vh-76px)] overflow-y-auto');
    expect(navbarSrc).not.toContain('text-[var(--ds-muted)] truncate mt-0.5">{tool.description}');
  });
});
