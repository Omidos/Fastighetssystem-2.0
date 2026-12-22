import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  compareReleaseTags,
  getExpectedAssetName,
  launchDetachedSelfUpdate,
  readInstalledVersion,
  readUpdateStatus,
  RELEASE_TAG_PATTERN,
  resolvePortableRoot,
  writeUpdateStatusFile,
} from '../server/selfUpdate.ts';

describe('Admin Self-Update engine (portable relative paths)', () => {
  it('validates and sorts vYYYY.MM.DD-HHMM release tags cleanly', () => {
    expect(RELEASE_TAG_PATTERN.test('v2026.12.14-2126')).toBe(true);
    expect(RELEASE_TAG_PATTERN.test('v0.1.2')).toBe(false);
    expect(RELEASE_TAG_PATTERN.test('fastighet-sqlite-v0.1.0')).toBe(false);

    expect(compareReleaseTags('v2026.12.14-2126', 'v2026.12.14-1928')).toBe(1);
    expect(compareReleaseTags('v2026.12.14-1928', 'v2026.12.14-1928')).toBe(0);
    expect(compareReleaseTags('v2026.12.13-2359', 'v2026.12.14-0001')).toBe(-1);
  });

  it('selects matching OS/arch archive names for Windows and Linux x64', () => {
    expect(getExpectedAssetName('win32', 'x64')).toBe('fastighet-sqlite-windows-x64.zip');
    expect(getExpectedAssetName('linux', 'x64')).toBe('fastighet-sqlite-linux-x64.tar.gz');
  });

  it('resolves portable root and reads installed version from app/.fastighet-sqlite-release or package.json', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fastighet-self-update-'));
    try {
      const appDir = path.join(tmp, 'app');
      fs.mkdirSync(appDir, { recursive: true });
      fs.writeFileSync(path.join(tmp, 'fastighet-start.cjs'), '// stub\n');
      fs.writeFileSync(path.join(appDir, '.fastighet-sqlite-release'), 'v2026.12.14-1928\n');

      expect(resolvePortableRoot(appDir, {})).toBe(tmp);
      expect(readInstalledVersion(tmp, appDir)).toEqual({
        version: '2026.12.14-1928',
        tag: 'v2026.12.14-1928',
      });

      fs.unlinkSync(path.join(appDir, '.fastighet-sqlite-release'));
      fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ version: '2026.12.14-2126' }));
      expect(readInstalledVersion(tmp, appDir)).toEqual({
        version: '2026.12.14-2126',
        tag: 'v2026.12.14-2126',
      });
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('persists and reads atomic update-status.json and blocks concurrent or missing-launcher updates', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fastighet-self-update-status-'));
    try {
      const idle = readUpdateStatus(tmp, '2026.12.14-1928');
      expect(idle.state).toBe('idle');
      expect(idle.currentVersion).toBe('v2026.12.14-1928');

      writeUpdateStatusFile(tmp, {
        state: 'downloading',
        step: 2,
        totalSteps: 6,
        message: 'Laddar ner paket…',
        currentVersion: 'v2026.12.14-1928',
        targetVersion: 'v2026.12.14-2126',
        error: null,
        updatedAt: '2026-12-14T21:26:00.000Z',
      });
      const loaded = readUpdateStatus(tmp, '2026.12.14-1928');
      expect(loaded.state).toBe('downloading');
      expect(loaded.step).toBe(2);
      expect(loaded.targetVersion).toBe('v2026.12.14-2126');

      // Missing fastighet-start.cjs must refuse cleanly
      const missingLauncher = launchDetachedSelfUpdate({ rootDir: tmp, appDir: tmp });
      expect(missingLauncher.ok).toBe(false);
      expect(missingLauncher.error).toContain('fastighet-start.cjs');

      // Active launcher.lock must refuse cleanly
      fs.writeFileSync(path.join(tmp, 'fastighet-start.cjs'), '// stub\n');
      fs.mkdirSync(path.join(tmp, 'data', 'launcher.lock'), { recursive: true });
      const locked = launchDetachedSelfUpdate({ rootDir: tmp, appDir: tmp });
      expect(locked.ok).toBe(false);
      expect(locked.error).toContain('launcher.lock');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('GitHub release compatibility', () => {
  const mockResponse = (stdout: string, stderr = '', ok = true) => ({stdout, stderr, ok, error: undefined, status: ok ? 0 : 1});
  it('uses only supported gh list fields and ignores drafts / prereleases', async () => {
    const {checkForSelfUpdate} = await import('../server/selfUpdate.ts');
    const result = checkForSelfUpdate({rootDir: '.', appDir: '.', platform: 'win32', arch:'x64', runCommand: (_gh, args) => {
      if(args[0]==='auth') return mockResponse('');
      if(args[1]==='list') {
        expect(args[args.indexOf('--json')+1].split(',')).not.toContain('url');
        return mockResponse(JSON.stringify([
          {tagName:'v2099.12.31-2359',isDraft:true,isPrerelease:false},
          {tagName:'v2099.12.30-2359',isDraft:false,isPrerelease:true},
          {tagName:'v2099.12.29-2359',isDraft:false,isPrerelease:false},
        ]));
      }
      return mockResponse(JSON.stringify({assets:[{name:'fastighet-sqlite-windows-x64.zip'},{name:'fastighet-sqlite-windows-x64.zip.sha256'}]}));
    }});
    expect(result.latestTag).toBe('v2099.12.29-2359');
    expect(result.hasMatchingAsset).toBe(true);
    expect(result.releaseUrl).toContain('/releases/tag/v2099.12.29-2359');
  });
  it('falls back to REST for incompatible gh list and identifies permissions failures', async () => {
    const {checkForSelfUpdate} = await import('../server/selfUpdate.ts');
    const result = checkForSelfUpdate({rootDir: '.', appDir: '.', runCommand: (_gh,args) => {
      if(args[0]==='auth') return mockResponse('');
      if(args[1]==='list') return mockResponse('', 'unknown flag: --json',false);
      if(args[0]==='api') return mockResponse(JSON.stringify([{tag_name:'v2099.12.29-2359',draft:false,prerelease:false}]));
      return mockResponse('{}');
    }});
    expect(result.latestTag).toBe('v2099.12.29-2359');
    const denied = checkForSelfUpdate({rootDir: '.', appDir: '.', runCommand: (_gh,args) =>
      args[0]==='auth' ? mockResponse('') : mockResponse('', 'HTTP 404: Not Found',false)});
    expect(denied.error).toContain('publik');
    expect(denied.canAutoUpdate).toBe(false);
  });
});

describe('publik uppgradering utan konto', () => {
  it('accepts v2026.12.20 tag and parses public releases', async () => {
    const { RELEASE_TAG_PATTERN, parsePublicReleases } = await import('../server/selfUpdate.ts');
    expect(RELEASE_TAG_PATTERN.test('v2026.12.20')).toBe(true);
    const parsed = parsePublicReleases([
      { tag_name: 'v2026.12.20', name: 'Fastighetssystem v2026.12.20', body: 'Nyheter', draft: false, prerelease: false, published_at: '2026-12-20T00:00:00Z', html_url: 'https://github.com/Omidos/Fastighetssystem-2.0/releases/tag/v2026.12.20', assets: [{ name: 'fastighet-sqlite-linux-x64.tar.gz' }, { name: 'fastighet-sqlite-linux-x64.tar.gz.sha256' }] },
      { tag_name: 'v2026.12.21', draft: true, prerelease: false, assets: [] },
    ]);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].tagName).toBe('v2026.12.20');
    expect(parsed[0].assetNames).toContain('fastighet-sqlite-linux-x64.tar.gz.sha256');
  });

  it('public check needs no credentials', async () => {
    const { checkForSelfUpdatePublic } = await import('../server/selfUpdate.ts');
    let seenHeaders: Record<string, string> = {};
    const result = await checkForSelfUpdatePublic({
      rootDir: '.', appDir: '.', platform: 'linux', arch: 'x64',
      fetchFn: (async (_url: string, init: any) => {
        seenHeaders = init.headers;
        return { ok: true, json: async () => [{ tag_name: 'v2026.12.20', name: 'R', body: 'B', draft: false, prerelease: false, published_at: null, html_url: null, assets: [] }] };
      }) as any,
    });
    expect(result?.latestTag).toBe('v2026.12.20');
    expect(result?.ghAuthenticated).toBe(false);
    expect(JSON.stringify(seenHeaders).toLowerCase()).not.toContain('authorization');
  });
});

it.each(['win32','linux'] as const)('checks the shared ZIP and its GitHub digest on %s', async platform => {
  const {checkForSelfUpdatePublic} = await import('../server/selfUpdate.ts');
  const rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shared-zip-'));
  try {
    fs.mkdirSync(path.join(rootDir,'runtime'));
    for (const file of ['fastighet-start.cjs','runtime/node','runtime/node.exe','runtime/portable-update.cjs'])
      fs.writeFileSync(path.join(rootDir,file),'');
    fs.writeFileSync(path.join(rootDir,'.fastighet-sqlite-release'),'v2026.12.22-1353');
    const name = 'Fastighetssystem-v2026.12.22-2027-x64.zip';
    const check = (digest: string) => checkForSelfUpdatePublic({
      rootDir, appDir: rootDir, platform, arch: 'x64',
      fetchFn: async () => Response.json([{tag_name:'v2026.12.22-2027',draft:false,prerelease:false,assets:[{name,size:100,digest}]}]),
    });
    expect(await check('sha256:'+'1'.repeat(64))).toMatchObject({assetName:name,canAutoUpdate:true});
    expect((await check(''))?.canAutoUpdate).toBe(false);
  } finally { fs.rmSync(rootDir,{recursive:true,force:true}); }
});
