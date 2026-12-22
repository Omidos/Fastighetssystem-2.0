'use strict';

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');

const excluded = /^(?:\.git|\.env(?:\..*)?|node_modules(?:\.tmp)?|\.bin|\.vite.*|\.cache|\.fastighet-start-build|backup|shared-data|FASTIGHETSSYSTEM-start\.json|fastighet(?:-databas.*|-test)\.json)$/i;
const unsafeFile = /\.(?:db|sqlite(?:3)?)(?:-wal|-shm|-journal)?$|\.(?:pdf|xlsx?|csv|docx?|log|sql|jsonl|zip|tar\.gz|json\.gz)$/i;
const privateDir = /^(?:data|dokument|attachments|backups?|arkiv|Import|Inventering|shared-data)$/i;
const privateFile = /^(?:fastighet(?:[-_.].*)?\.json|sync_config\.json|fastighet\.lock|\.env(?:\..*)?)$/i;
function assertNoPrivateName(name) {
  if (name === 'fastighet-start.example.json') return;
  if (privateDir.test(name) || privateFile.test(name) || unsafeFile.test(name)) {
    throw new Error('Lokalt dataobjekt i paketkällan, avbryter paketering: ' + name);
  }
}
const sourceItems = ['dist', 'server.bundle.cjs', 'preUpdateBackup.bundle.cjs', 'fastighet-local.cjs', 'package.json'];

function resolveTarBin() {
  if (process.platform !== 'win32') return 'tar';
  const base = process.env.SystemRoot || 'C:\\Windows';
  for (const dir of ['Sysnative', 'System32']) {
    const candidate = path.join(base, dir, 'tar.exe');
    if (fs.existsSync(candidate)) return candidate;
  }
  return 'tar.exe';
}

function archive(src, member, output, zip) {
  if (zip && process.platform !== 'win32') {
    const r = spawnSync('zip', ['-q', '-r', output, member], { cwd: src, stdio: 'inherit' });
    if (r.error || r.status !== 0) throw new Error('ZIP-arkivet kunde inte skapas.');
    return;
  }
  const cmd = zip ? ['-a', '-cf', output, '-C', src, member] : ['-czf', output, '-C', src, member];
  const r = spawnSync(resolveTarBin(), cmd, { stdio: 'inherit' });
  if (r.error || r.status !== 0) throw new Error('Arkivet kunde inte skapas.');
}

async function hashFile(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  fs.writeFileSync(file + '.sha256', hash.digest('hex') + '  ' + path.basename(file) + '\n', { flag: 'wx' });
}

function copy(source, destination) {
  const stat = fs.lstatSync(source);
  if (stat.isSymbolicLink()) throw new Error('Oväntad länk i paketkällan: ' + path.basename(source));
  if (stat.isDirectory()) {
    fs.mkdirSync(destination, { recursive: true });
    for (const name of fs.readdirSync(source)) {
      assertNoPrivateName(name);
      if (excluded.test(name)) continue;
      copy(path.join(source, name), path.join(destination, name));
    }
  } else if (stat.isFile()) {
    fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
  } else throw new Error('Oväntad filtyp i paketkällan: ' + path.basename(source));
}

async function main() {
  const [tag, output, consent] = process.argv.slice(2);
  if (!/^v\d{4}\.\d{2}\.\d{2}-\d{4}$/.test(tag || '') || !output || consent !== '--granskad') {
    throw new Error('Kör node distribution/sqlite/package.cjs vYYYY.MM.DD-HHMM UTMAPP --granskad efter bygg och kontroll.');
  }
  const project = path.resolve(__dirname, '../..');
  for (const name of fs.readdirSync(project)) {
    assertNoPrivateName(name);
  }
  if (['sw.js', 'manifest.json', 'manifest.webmanifest', 'registerSW.js'].some(f => fs.existsSync(path.join(project, 'dist', f)))) {
    throw new Error('Rensa det gamla bygget och bygg igen innan SQLite paketeras.');
  }
  if (!fs.existsSync(path.join(project, 'server.bundle.cjs')) || !fs.existsSync(path.join(project, 'preUpdateBackup.bundle.cjs'))) {
    throw new Error('Kör npm run build:server innan SQLite paketeras (servern buntas utan node_modules).');
  }
  const targetPlatform = (process.env.FASTIGHET_PACK_TARGET || (process.platform === 'win32' ? 'windows' : 'linux')).toLowerCase();
  const win = targetPlatform === 'windows';
  const platform = win ? 'windows' : 'linux';
  const ext = win ? '.zip' : '.tar.gz';
  const dir = path.resolve(output);
  fs.mkdirSync(dir, { recursive: true });
  const stage = fs.mkdtempSync(path.join(os.tmpdir(), 'fastighet-sql-pack-'));
  try {
    const starter = path.join(stage, 'fastighetfastighet');
    const app = path.join(stage, 'app');
    fs.mkdirSync(app, { recursive: true });
    for (const item of sourceItems) copy(path.join(project, item), path.join(app, item));
    if (fs.existsSync(path.join(project,'public'))) copy(path.join(project,'public'),path.join(app,'public'));
    fs.writeFileSync(path.join(app, '.fastighet-sqlite-release'), tag + '\n', { flag: 'wx' });
    fs.writeFileSync(path.join(app, 'dist', '.fastighet-start-build'), tag + '\n', { flag: 'wx' });
    if (targetPlatform === 'portable') {
      await require('./portable.cjs')(app, dir, tag);
      return;
    }
    const asset = path.join(stage, 'fastighet-sqlite-' + platform + '-x64' + ext);
    archive(stage, 'app', asset, win);
    const final = path.join(dir, path.basename(asset));
    fs.copyFileSync(asset, final, fs.constants.COPYFILE_EXCL);
    await hashFile(final);

    const runtime = path.join(starter, 'data', 'runtime');
    fs.mkdirSync(runtime, { recursive: true });
    // Den enda startfilen kopieras från repots rot under sitt riktiga namn;
    // bredvid fastighet-start.cjs väljer den automatiskt SQLite-läget.
    const launcherName = win ? 'Starta-Fastighetssystem.bat' : 'Starta-Fastighetssystem.sh';
    for (const [source, file] of [[path.join(project, launcherName), launcherName],
      [path.join(__dirname, 'fastighet-start.cjs'), 'fastighet-start.cjs'],
      [path.join(__dirname, 'README.md'), 'README.md']]) {
      const out = path.join(starter, file);
      fs.copyFileSync(source, out);
      if (file === 'Starta-Fastighetssystem.sh') fs.chmodSync(out, 0o755);
    }
    const nodeBin = win
      ? (process.env.FASTIGHET_PACK_WINDOWS_NODE || (process.platform === 'win32' ? process.execPath : null))
      : (process.env.FASTIGHET_PACK_LINUX_NODE || (process.platform === 'linux' ? process.execPath : null));
    if (nodeBin && fs.existsSync(nodeBin)) {
      const nodeOut = path.join(runtime, win ? 'node.exe' : 'node');
      fs.copyFileSync(path.resolve(nodeBin), nodeOut);
      if (!win) fs.chmodSync(nodeOut, 0o755);
    }
    function resolveWinPath(rawPath) {
      if (!rawPath) return null;
      let p = String(rawPath).trim();
      if (process.platform === 'win32' && /^\/[a-zA-Z]\//.test(p)) {
        p = p[1].toUpperCase() + ':' + p.slice(2).replace(/\//g, '\\');
      }
      if (fs.existsSync(p)) return p;
      if (process.platform === 'win32' && !/\.exe$/i.test(p) && fs.existsSync(p + '.exe')) return p + '.exe';
      return null;
    }
    let gh = resolveWinPath(process.env.FASTIGHET_PACK_GH_BIN);
    if (!gh && win && process.platform === 'win32') {
      const found = spawnSync('where.exe', ['gh'], { encoding: 'utf8', windowsHide: true });
      if (!found.error && found.status === 0) {
        for (const line of (found.stdout || '').split(/\r?\n/)) {
          const candidate = resolveWinPath(line);
          if (candidate) { gh = candidate; break; }
        }
      }
    }
    const nodeLicense = resolveWinPath(process.env.FASTIGHET_PACK_NODE_LICENSE);
    const ghLicense = resolveWinPath(process.env.FASTIGHET_PACK_GH_LICENSE);
    if (nodeLicense) {
      fs.copyFileSync(nodeLicense, path.join(runtime, 'NODE-LICENSE'));
    }
    if (gh) {
      const ghOut = path.join(runtime, win ? 'gh.exe' : 'gh');
      fs.copyFileSync(gh, ghOut);
      if (!win) fs.chmodSync(ghOut, 0o755);
      if (ghLicense) fs.copyFileSync(ghLicense, path.join(runtime, 'GH-LICENSE'));
    }
    if (fs.existsSync(path.join(runtime, win ? 'node.exe' : 'node'))) {
      const setup = path.join(stage, 'fastighet-sqlite-start-' + platform + '-x64' + ext);
      archive(stage, 'fastighetfastighet', setup, win);
      const setupFinal = path.join(dir, path.basename(setup));
      fs.copyFileSync(setup, setupFinal, fs.constants.COPYFILE_EXCL);
      await hashFile(setupFinal);
      const team = path.join(stage,'FASTIGHETSSYSTEM-Team');
      fs.mkdirSync(path.join(team,'runtime'),{recursive:true});
      fs.cpSync(app,path.join(team,'app'),{recursive:true});
      fs.copyFileSync(path.join(project,'teamSeed.bundle.cjs'),path.join(team,'app','teamSeed.bundle.cjs'));
      fs.copyFileSync(path.join(__dirname,'fastighet-start.cjs'),path.join(team,'fastighet-start.cjs'));
      // Teampaketet får samma enda startfil: den väljer automatiskt teamläget
      // bredvid team.cjs och runtime, och --skapa-team skapar teamet.
      for(const [source,file] of [[path.join(__dirname,'..','team','team.cjs'),'team.cjs'],
        [path.join(__dirname,'..','team','README.md'),'README.md'],
        [path.join(project,launcherName),launcherName]]){
        fs.copyFileSync(source,path.join(team,file));
        if(file.endsWith('.sh')) fs.chmodSync(path.join(team,file),0o755);
      }
      for(const file of [win?'node.exe':'node','NODE-LICENSE']) {
        if(fs.existsSync(path.join(runtime,file))) fs.copyFileSync(path.join(runtime,file),path.join(team,'runtime',file));
      }
      const teamFile=path.join(dir,'fastighet-onedrive-'+platform+'-x64'+ext);
      archive(stage,'FASTIGHETSSYSTEM-Team',teamFile,win);
      await hashFile(teamFile);
    }
  } finally { fs.rmSync(stage, { recursive: true, force: true }); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
