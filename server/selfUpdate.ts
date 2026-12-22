import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

export const SELF_UPDATE_REPO = 'Omidos/Fastighetssystem-2.0';
export const RELEASE_TAG_PATTERN = /^v(\d{4})\.(\d{2})\.(\d{2})(?:\.(\d+))?(?:-(\d{4}))?$/;

export type SelfUpdateState =
  | 'idle'
  | 'checking'
  | 'downloading'
  | 'verifying'
  | 'backing_up'
  | 'stopping'
  | 'replacing'
  | 'restarting'
  | 'completed'
  | 'error';

export interface SelfUpdateStatusRecord {
  state: SelfUpdateState;
  step: number;
  totalSteps: number;
  message: string;
  currentVersion: string | null;
  targetVersion: string | null;
  error: string | null;
  updatedAt: string | null;
}

export interface SelfUpdateCheckResult {
  currentVersion: string;
  currentTag: string;
  latestVersion: string | null;
  latestTag: string | null;
  updateAvailable: boolean;
  releaseName: string | null;
  releaseNotes: string | null;
  publishedAt: string | null;
  releaseUrl: string | null;
  assetName: string;
  hasMatchingAsset: boolean;
  ghAvailable: boolean;
  ghAuthenticated: boolean;
  launcherFound: boolean;
  canAutoUpdate: boolean;
  platform: string;
  arch: string;
  status: SelfUpdateStatusRecord;
  error?: string;
}

export interface GhWebAuthResult {
  ok: boolean;
  started: boolean;
  verificationUrl?: string;
  userCode?: string;
  message: string;
}

export function normalizeVersionTag(version: string): string {
  const trimmed = String(version || '').trim();
  if (!trimmed) return '';
  return trimmed.startsWith('v') ? trimmed : `v${trimmed}`;
}

export function stripVersionPrefix(tag: string): string {
  return String(tag || '').trim().replace(/^v/i, '');
}

export function compareReleaseTags(a: string, b: string): number {
  const na = normalizeVersionTag(a);
  const nb = normalizeVersionTag(b);
  return na < nb ? -1 : na > nb ? 1 : 0;
}

export function getExpectedAssetName(platform: NodeJS.Platform = process.platform, arch: string = process.arch): string {
  const osName = platform === 'win32' ? 'windows' : 'linux';
  const ext = platform === 'win32' ? '.zip' : '.tar.gz';
  return `fastighet-sqlite-${osName}-${arch}${ext}`;
}

/**
 * Resolves the portable root folder (`fastighetfastighet`) using strictly relative paths
 * (never hardcoding C:\Users\... or /home/...).
 */
export function resolvePortableRoot(cwd: string = process.cwd(), env: NodeJS.ProcessEnv = process.env): string {
  if (env.FASTIGHET_SQLITE_ROOT && env.FASTIGHET_SQLITE_ROOT.trim()) {
    return path.resolve(env.FASTIGHET_SQLITE_ROOT.trim());
  }
  const parent = path.resolve(cwd, '..');
  if (fs.existsSync(path.join(parent, 'fastighet-start.cjs'))) {
    return parent;
  }
  return path.resolve(cwd);
}

export function readInstalledVersion(rootDir: string, appDir: string = process.cwd()): { version: string; tag: string } {
  const markerCandidates = [
    path.join(appDir, '.fastighet-sqlite-release'),
    path.join(rootDir, 'app', '.fastighet-sqlite-release'),
  ];
  for (const marker of markerCandidates) {
    try {
      if (fs.existsSync(marker)) {
        const raw = fs.readFileSync(marker, 'utf8').trim();
        if (RELEASE_TAG_PATTERN.test(raw)) {
          return { version: stripVersionPrefix(raw), tag: raw };
        }
      }
    } catch {
      // Fall through to package.json
    }
  }

  const pkgCandidates = [
    path.join(appDir, 'package.json'),
    path.join(rootDir, 'app', 'package.json'),
    path.join(rootDir, 'package.json'),
  ];
  for (const pkgPath of pkgCandidates) {
    try {
      if (fs.existsSync(pkgPath)) {
        const parsed = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
        if (typeof parsed?.version === 'string' && parsed.version.trim()) {
          const clean = stripVersionPrefix(parsed.version.trim());
          return { version: clean, tag: normalizeVersionTag(clean) };
        }
      }
    } catch {
      // Continue
    }
  }
  return { version: 'okänd', tag: '' };
}

export function resolveGhBinary(rootDir: string, platform: NodeJS.Platform = process.platform): string {
  const bundled = path.join(rootDir, 'data', 'runtime', platform === 'win32' ? 'gh.exe' : 'gh');
  if (fs.existsSync(bundled)) return bundled;
  return 'gh';
}

export function resolveNodeBinary(rootDir: string, platform: NodeJS.Platform = process.platform): string {
  const bundled = path.join(rootDir, 'data', 'runtime', platform === 'win32' ? 'node.exe' : 'node');
  if (fs.existsSync(bundled)) return bundled;
  return process.execPath;
}

export function getUpdateStatusPath(rootDir: string): string {
  return path.join(rootDir, 'data', 'update-status.json');
}

export function readUpdateStatus(rootDir: string, fallbackVersion: string): SelfUpdateStatusRecord {
  const statusFile = getUpdateStatusPath(rootDir);
  const idle: SelfUpdateStatusRecord = {
    state: 'idle',
    step: 0,
    totalSteps: 6,
    message: '',
    currentVersion: normalizeVersionTag(fallbackVersion) || null,
    targetVersion: null,
    error: null,
    updatedAt: null,
  };
  try {
    if (!fs.existsSync(statusFile)) return idle;
    const raw = JSON.parse(fs.readFileSync(statusFile, 'utf8'));
    if (!raw || typeof raw !== 'object') return idle;
    return {
      state: (raw.state as SelfUpdateState) || 'idle',
      step: Number.isFinite(raw.step) ? Number(raw.step) : 0,
      totalSteps: Number.isFinite(raw.totalSteps) ? Number(raw.totalSteps) : 6,
      message: typeof raw.message === 'string' ? raw.message : '',
      currentVersion: typeof raw.currentVersion === 'string' ? raw.currentVersion : idle.currentVersion,
      targetVersion: typeof raw.targetVersion === 'string' ? raw.targetVersion : null,
      error: typeof raw.error === 'string' ? raw.error : null,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    };
  } catch {
    return idle;
  }
}

export function writeUpdateStatusFile(rootDir: string, status: SelfUpdateStatusRecord): void {
  const dataDir = path.join(rootDir, 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  }
  const statusFile = getUpdateStatusPath(rootDir);
  const tmp = `${statusFile}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(status, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, statusFile);
}

function runGhCommand(gh: string, args: string[], cwd: string, timeoutMs = 15000) {
  const res = spawnSync(gh, args, {
    cwd,
    encoding: 'utf8',
    stdio: 'pipe',
    timeout: timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    shell: false,
    windowsHide: true,
  });
  return {
    ok: !res.error && res.status === 0,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
    error: res.error,
    status: res.status,
  };
}

export function describeReleaseFailure(result: {stderr?: string; error?: Error}, authenticated: boolean): string {
  const err = result.error as NodeJS.ErrnoException | undefined;
  const detail = result.stderr || '';
  if (err?.code === 'ENOENT') return 'GitHub CLI (gh) hittades inte i data/runtime/ eller PATH.';
  if (err?.code === 'ETIMEDOUT' || /timed? out|timeout|deadline exceeded/i.test(detail)) return 'GitHub svarade inte i tid. Kontrollera nätverk och eventuell företagsproxy.';
  if (/HTTP 404|not found|could not resolve to a repository/i.test(detail)) return 'GitHub hittar ingen publicerad release ännu. Releasen är publik — inget konto behövs; kontrollera nätet.';
  if (/HTTP 403|rate limit|forbidden|resource not accessible/i.test(detail)) return 'GitHub nekade åtkomst till releaser. Kontrollera repobehörighet, organisationspolicy eller anropsgräns.';
  if (/HTTP 401|bad credentials|not logged|authentication|auth login/i.test(detail) || !authenticated) return 'Kunde inte läsa den publika releasen. Inget GitHub-konto behövs — kontrollera nätverk/proxy.';
  return 'Kunde inte läsa GitHub Releases. Kontrollera GitHub CLI, nätverket och eventuell företagsproxy.';
}

export function checkForSelfUpdate(options?: {
  rootDir?: string;
  appDir?: string;
  repo?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  runCommand?: typeof runGhCommand;
}): SelfUpdateCheckResult {
  const rootDir = options?.rootDir || resolvePortableRoot();
  const appDir = options?.appDir || process.cwd();
  const repo = options?.repo || SELF_UPDATE_REPO;
  const platform = options?.platform || process.platform;
  const arch = options?.arch || process.arch;

  const command = options?.runCommand || runGhCommand;
  const installed = readInstalledVersion(rootDir, appDir);
  const assetName = getExpectedAssetName(platform, arch);
  const launcherPath = path.join(process.env.FASTIGHET_LAUNCHER_DIR || rootDir, 'fastighet-start.cjs');
  const launcherFound = fs.existsSync(launcherPath);
  const status = readUpdateStatus(rootDir, installed.version);
  const gh = resolveGhBinary(rootDir, platform);

  const authCheck = command(gh, ['auth', 'status', '--hostname', 'github.com'], rootDir, 10000);
  const ghAvailable = !(authCheck.error && (authCheck.error as NodeJS.ErrnoException).code === 'ENOENT');
  const ghAuthenticated = authCheck.ok;

  const baseResult: SelfUpdateCheckResult = {
    currentVersion: installed.version,
    currentTag: installed.tag,
    latestVersion: null,
    latestTag: null,
    updateAvailable: false,
    releaseName: null,
    releaseNotes: null,
    publishedAt: null,
    releaseUrl: null,
    assetName,
    hasMatchingAsset: false,
    ghAvailable,
    ghAuthenticated,
    launcherFound,
    canAutoUpdate: false,
    platform,
    arch,
    status,
  };

  if (!ghAvailable) {
    return {
      ...baseResult,
      error: 'GitHub CLI (gh) hittades inte i data/runtime/ eller PATH.',
    };
  }

  let listRes = command(
    gh,
    ['release', 'list', '--repo', repo, '--limit', '60', '--json', 'tagName,name,isDraft,isPrerelease,publishedAt'],
    rootDir,
    15000,
  );
  let rest = false;
  if (!listRes.ok) {
    // Older versions of gh may not support release list JSON fields. REST uses
    // the same local CLI authentication; neither query contains application data.
    listRes = command(gh, ['api', '--hostname', 'github.com', `repos/${repo}/releases?per_page=100`], rootDir, 15000);
    rest = true;
  }
  if (!listRes.ok) {
    return { ...baseResult, error: describeReleaseFailure(listRes, ghAuthenticated) };
  }

  let releases: Array<{tagName?: string; name?: string; isDraft?: boolean; isPrerelease?: boolean; publishedAt?: string}> = [];
  try {
    const parsed = JSON.parse(listRes.stdout);
    if (!Array.isArray(parsed)) throw Error('Invalid release list');
    releases = rest ? parsed.map(r => ({tagName:r.tag_name, name:r.name, isDraft:r.draft, isPrerelease:r.prerelease, publishedAt:r.published_at})) : parsed;
  } catch {
    return { ...baseResult, error: 'Oväntat svar från GitHub CLI vid läsning av utgåvor.' };
  }

  const matching = releases
    .filter((r) => r && r.isDraft === false && r.isPrerelease === false && typeof r.tagName === 'string' && RELEASE_TAG_PATTERN.test(r.tagName))
    .sort((a, b) => compareReleaseTags(b.tagName!, a.tagName!));

  const latest = matching[0];
  if (!latest || !latest.tagName) {
    return {
      ...baseResult,
      error: 'Ingen publicerad datumversion (vYYYY.MM.DD-HHMM) hittades ännu på GitHub.',
    };
  }

  let releaseNotes: string | null = null;
  let releaseName: string | null = latest.name || latest.tagName;
  let publishedAt: string | null = latest.publishedAt || null;
  let releaseUrl: string | null = `https://github.com/${repo}/releases/tag/${latest.tagName}`;
  let hasMatchingAsset = false;

  const viewRes = command(
    gh,
    ['release', 'view', latest.tagName, '--repo', repo, '--json', 'tagName,name,body,publishedAt,url,assets'],
    rootDir,
    15000,
  );
  if (viewRes.ok) {
    try {
      const detail = JSON.parse(viewRes.stdout);
      releaseNotes = typeof detail.body === 'string' ? detail.body : null;
      releaseName = typeof detail.name === 'string' && detail.name.trim() ? detail.name : releaseName;
      publishedAt = typeof detail.publishedAt === 'string' ? detail.publishedAt : publishedAt;
      releaseUrl = typeof detail.url === 'string' ? detail.url : releaseUrl;
      if (Array.isArray(detail.assets)) {
        const names = new Set(detail.assets.map((a: { name?: string }) => String(a?.name || '')));
        hasMatchingAsset = names.has(assetName) && names.has(`${assetName}.sha256`);
      }
    } catch {
      // Keep list metadata
    }
  }

  const updateAvailable = installed.tag
    ? compareReleaseTags(latest.tagName, installed.tag) > 0
    : true;

  return {
    ...baseResult,
    latestVersion: stripVersionPrefix(latest.tagName),
    latestTag: latest.tagName,
    updateAvailable,
    releaseName,
    releaseNotes,
    publishedAt,
    releaseUrl,
    hasMatchingAsset,
    ghAuthenticated: true,
    canAutoUpdate: launcherFound && updateAvailable && hasMatchingAsset,
  };
}

export async function startGhWebLogin(rootDir: string = resolvePortableRoot()): Promise<GhWebAuthResult> {
  const gh = resolveGhBinary(rootDir);
  return new Promise((resolve) => {
    let output = '';
    let settled = false;
    const finish = (result: GhWebAuthResult) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    const child = spawn(
      gh,
      ['auth', 'login', '--hostname', 'github.com', '--web', '--git-protocol', 'https'],
      {
        cwd: rootDir,
        stdio: ['pipe', 'pipe', 'pipe'],
        detached: true,
        windowsHide: true,
        shell: false,
      },
    );

    const inspectChunk = (chunk: Buffer | string) => {
      output += chunk.toString();
      const codeMatch = output.match(/one-time code:\s*([A-Z0-9]{4}-[A-Z0-9]{4})/i);
      const urlMatch = output.match(/(https:\/\/github\.com\/login\/device\S*)/i);
      if (codeMatch) {
        try {
          child.stdin?.write('\n');
        } catch {
          // ignore
        }
        child.unref();
        finish({
          ok: true,
          started: true,
          userCode: codeMatch[1],
          verificationUrl: urlMatch ? urlMatch[1] : 'https://github.com/login/device',
          message: `Öppna ${urlMatch ? urlMatch[1] : 'https://github.com/login/device'} och ange engångskoden ${codeMatch[1]}. Klicka sedan "Sök efter uppdatering".`,
        });
      }
    };

    child.stdout?.on('data', inspectChunk);
    child.stderr?.on('data', inspectChunk);
    child.on('error', (err) => {
      finish({
        ok: false,
        started: false,
        message: `Kunde inte starta GitHub CLI-inloggning: ${err.message}`,
      });
    });

    setTimeout(() => {
      child.unref();
      finish({
        ok: true,
        started: true,
        verificationUrl: 'https://github.com/login/device',
        message: 'GitHub webbinloggning startad. Slutför inloggningen i webbläsaren och klicka sedan "Sök efter uppdatering".',
      });
    }, 3500);
  });
}

export function launchDetachedSelfUpdate(options?: {
  rootDir?: string;
  appDir?: string;
  targetTag?: string | null;
}): { ok: boolean; status?: SelfUpdateStatusRecord; error?: string } {
  const rootDir = options?.rootDir || resolvePortableRoot();
  const appDir = options?.appDir || process.cwd();
  const launcherPath = path.join(process.env.FASTIGHET_LAUNCHER_DIR || rootDir, 'fastighet-start.cjs');

  if (!fs.existsSync(launcherPath)) {
    return {
      ok: false,
      error: 'Startfilen fastighet-start.cjs hittades inte i rotmappen fastighetfastighet/. Självuppdatering kräver det portabla SQLite-paketet.',
    };
  }

  const lockDir = path.join(rootDir, 'data', 'launcher.lock');
  if (fs.existsSync(lockDir)) {
    return {
      ok: false,
      error: 'En uppdatering eller start pågår redan (data/launcher.lock finns). Vänta en stund och försök igen.',
    };
  }

  const installed = readInstalledVersion(rootDir, appDir);
  const initialStatus: SelfUpdateStatusRecord = {
    state: 'checking',
    step: 1,
    totalSteps: 6,
    message: 'Startar fristående uppdateringsprocess…',
    currentVersion: installed.tag || null,
    targetVersion: options?.targetTag || null,
    error: null,
    updatedAt: new Date().toISOString(),
  };
  writeUpdateStatusFile(rootDir, initialStatus);

  const nodeBin = resolveNodeBinary(rootDir);
  const dataDir = path.join(rootDir, 'data');
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  try {
    // Detached helper runs outside this server process so Windows can safely stop
    // the server and swap files in app/ without hitting locked-file errors.
    const child = spawn(nodeBin, [launcherPath, '--update', '--no-browser'], {
      cwd: rootDir,
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      shell: false,
      env: { ...process.env, FASTIGHET_UPDATE_TARGET: options?.targetTag || '' },
    });
    child.once('error', () => {
      const message = 'Uppdateringshjälpen kunde inte starta. Kontrollera data/runtime och starta via den lokala startfilen.';
      try { writeUpdateStatusFile(rootDir, { ...initialStatus, state: 'error', message, error: message, updatedAt: new Date().toISOString() }); }
      catch { /* The folder may be write protected. */ }
    });
    child.unref();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Kunde inte starta uppdateringshjälparen.';
    writeUpdateStatusFile(rootDir, {
      ...initialStatus,
      state: 'error',
      message: msg,
      error: msg,
      updatedAt: new Date().toISOString(),
    });
    return { ok: false, error: msg };
  }

  return { ok: true, status: initialStatus };
}

/** Publikt repo: versionskoll helt utan användarnamn/lösenord/token. */
export interface PublicRelease { tagName: string; name: string | null; body: string | null; publishedAt: string | null; url: string | null; assetNames: string[]; verifiedNames: string[]; }

export function parsePublicReleases(payload: unknown): PublicRelease[] {
  if (!Array.isArray(payload)) return [];
  return payload
    .filter((r: any) => r && r.draft === false && r.prerelease === false && typeof r.tag_name === 'string' && RELEASE_TAG_PATTERN.test(r.tag_name))
    .map((r: any) => ({
      tagName: r.tag_name,
      name: typeof r.name === 'string' ? r.name : null,
      body: typeof r.body === 'string' ? r.body : null,
      publishedAt: typeof r.published_at === 'string' ? r.published_at : null,
      url: typeof r.html_url === 'string' ? r.html_url : null,
      verifiedNames: Array.isArray(r.assets) ? r.assets.filter((a: any) => /^sha256:[a-f0-9]{64}$/i.test(a?.digest) && a.size > 0 && a.size <= 256 * 1024 ** 2).map((a: any) => a.name) : [],
      assetNames: Array.isArray(r.assets) ? r.assets.map((a: any) => String(a?.name || '')) : [],
    }))
    .sort((a, b) => compareReleaseTags(b.tagName, a.tagName));
}

export async function checkForSelfUpdatePublic(options?: {
  rootDir?: string; appDir?: string; repo?: string;
  platform?: NodeJS.Platform; arch?: string;
  fetchFn?: typeof fetch;
}): Promise<SelfUpdateCheckResult | null> {
  const rootDir = options?.rootDir || resolvePortableRoot();
  const appDir = options?.appDir || process.cwd();
  const repo = options?.repo || SELF_UPDATE_REPO;
  const platform = options?.platform || process.platform;
  const arch = options?.arch || process.arch;
  const installed = readInstalledVersion(rootDir, appDir);
  const dir = process.env.FASTIGHET_LAUNCHER_DIR || rootDir;
  const portable = fs.existsSync(path.join(dir, 'runtime', 'node.exe')) && fs.existsSync(path.join(dir, 'runtime', 'node'));
  const launcherFound = fs.existsSync(path.join(process.env.FASTIGHET_LAUNCHER_DIR || rootDir, 'fastighet-start.cjs'));
  try {
    const fetchFn = options?.fetchFn || fetch;
    const res = await fetchFn(`https://api.github.com/repos/${repo}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Fastighetssystem-update-check' },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const latest = parsePublicReleases(await res.json())[0];
    if (!latest) return null;
    const updateAvailable = installed.tag ? compareReleaseTags(latest.tagName, installed.tag) > 0 : true;
    const assetName = portable ? `Fastighetssystem-${latest.tagName}-${arch}.zip` : getExpectedAssetName(platform, arch);
    const hasMatchingAsset = portable
      ? arch === 'x64' && fs.existsSync(path.join(dir, 'runtime', 'portable-update.cjs')) && latest.verifiedNames.includes(assetName)
      : latest.assetNames.includes(assetName) && latest.assetNames.includes(`${assetName}.sha256`);
    return {
      currentVersion: installed.version, currentTag: installed.tag,
      latestVersion: stripVersionPrefix(latest.tagName), latestTag: latest.tagName,
      updateAvailable, releaseName: latest.name || latest.tagName,
      releaseNotes: latest.body, publishedAt: latest.publishedAt,
      releaseUrl: latest.url || `https://github.com/${repo}/releases/tag/${latest.tagName}`,
      assetName, hasMatchingAsset, ghAvailable: false, ghAuthenticated: false,
      launcherFound, canAutoUpdate: launcherFound && updateAvailable && hasMatchingAsset,
      platform, arch, status: readUpdateStatus(rootDir, installed.version),
    };
  } catch { return null; }
}
