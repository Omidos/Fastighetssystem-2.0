'use strict';
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os');
const { randomUUID, createHash } = require('node:crypto');
const { join } = path;
const rootDir = fs.realpathSync(__dirname);
const legacy = join(rootDir, 'Teamdata');
const data = join(rootDir, 'data');
const shared = fs.existsSync(join(legacy, 'team.json')) ? legacy : data,
  sync = join(shared, 'sync');
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, ''));
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function directory(dir) {
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.lstatSync(dir).isDirectory() || path.relative(dir, fs.realpathSync(dir)))
    throw Error('Ogiltig mapp eller länk. Kontrollera sökvägen.');
}
function hash(file) {
  const fd = fs.openSync(file, 'r'),
    h = createHash('sha256'),
    buf = Buffer.alloc(262144);
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null))) h.update(buf.subarray(0, n));
    return h.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}
function log(message) {
  const dir = process.env.FASTIGHET_TEAM_ARCHIVE;
  if (!dir) return;
  try {
    const file = join(dir, 'drift.log');
    const old =
      fs.existsSync(file) && fs.lstatSync(file).isFile() && fs.statSync(file).size <= 65536
        ? fs.readFileSync(file, 'utf8')
        : '';
    const tmp = file + '.' + randomUUID() + '.tmp';
    fs.writeFileSync(
      tmp,
      old
        .split('\n')
        .filter(Boolean)
        .slice(-199)
        .concat(new Date().toISOString() + ' ' + message)
        .join('\n') + '\n',
      { flag: 'wx' },
    );
    try {
      fs.renameSync(tmp, file);
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  } catch {
    console.warn('Kunde inte spara driftloggen. Kontrollera OneDrive och ledigt utrymme.');
  }
}
function prepare(root) {
  const config = join(root, 'data', 'sync_config.json'),
    db = join(root, 'fastighet.db');
  const base = join(sync, 'base', 'fastighet-base.db'),
    meta = join(sync, 'base', 'snapshot-meta.json');
  if (!fs.existsSync(base) || !fs.existsSync(meta) || hash(base) !== json(meta).sha256)
    throw Error(
      'Teamets grunddata är ofullständiga. Vänta på OneDrive, kontrollera synkfel och försök igen. Skapa inget nytt team.',
    );
  const existing = fs.existsSync(config);
  const c = existing ? json(config) : { clientId: randomUUID(), userName: os.userInfo().username };
  if (!uuid.test(c.clientId) || (!existing && fs.existsSync(db)))
    throw Error('Kontrollera den lokala teamprofilen. Synkinställningar saknas eller är skadade.');
  const archive = join(shared, 'Drift', c.clientId);
  directory(archive);
  process.env.FASTIGHET_TEAM_ARCHIVE = archive;
  if (!fs.existsSync(db)) {
    if (existing || fs.existsSync(join(root, 'data', 'fastighet-local.db')))
      throw Error(
        'Arbetsdatabasen saknas i befintlig profil. Kontrollera osynkade ändringar och backup innan återställning.',
      );
    const temp = db + '.' + randomUUID();
    try {
      fs.copyFileSync(base, temp, fs.constants.COPYFILE_EXCL);
      if (hash(temp) !== json(meta).sha256)
        throw Error('Teamets bas ändrades under hämtningen. Försök igen.');
      const copy = new (require('node:sqlite').DatabaseSync)(temp, { readOnly: true });
      try {
        if (
          copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok' ||
          copy.prepare('PRAGMA application_id').get().application_id !== 0x46415354
        )
          throw Error('Fel på teamets grunddata.');
      } finally {
        copy.close();
      }
      fs.renameSync(temp, db);
    } finally {
      fs.rmSync(temp, { force: true });
    }
  }
  if (!existing || c.syncDir !== sync || typeof c.enabled !== 'boolean') {
    const tmp = config + '.' + randomUUID();
    fs.writeFileSync(tmp, JSON.stringify({ ...c, syncDir: sync, enabled: c.enabled !== false }), { flag: 'wx' });
    fs.renameSync(tmp, config);
  }
}
module.exports = { prepare, log };
if (require.main === module)
  try {
    if (process.argv.slice(2).some((a) => !['--stop', '--no-browser', '--check'].includes(a)))
      throw Error('Använd startfilen, --stop eller --check. Uppdatera programpaketet gemensamt.');
    if (shared === legacy && fs.existsSync(join(data, 'team.json')))
      throw Error('Två team hittades i samma startmapp. Kontrollera data och Teamdata innan start.');
    if (!fs.existsSync(join(shared, 'team.json')))
      throw Error(
        'Teamets data saknas. Kontrollera att den delade mappen är tillgänglig. Endast teamägaren får skapa teamet en gång med Starta-Fastighetssystem.bat --skapa-team (Linux: Starta-Fastighetssystem.sh --skapa-team).',
      );
    const { id } = json(join(shared, 'team.json'));
    if (!uuid.test(id) || path.relative(shared, fs.realpathSync(shared)))
      throw Error('Kontrollera teamets mapp och team.json.');
    const local =
      process.platform === 'win32'
        ? process.env.LOCALAPPDATA
        : process.env.XDG_DATA_HOME || join(os.homedir(), '.local', 'share');
    if (!local || !path.isAbsolute(local)) throw Error('Lokal profilmapp saknas.');
    const root = join(local, 'FASTIGHETSSYSTEM-Teams', id);
    directory(root);
    Object.assign(process.env, {
      FASTIGHET_TEAM_WORK: root,
      FASTIGHET_TEAM_DATA: shared === legacy ? legacy : rootDir,
      FASTIGHET_TEAM_REGISTER: join(shared, 'register'),
      FASTIGHET_SYNC_DIR: sync,
      FASTIGHET_ONEDRIVE_ROOT: __dirname,
    });
    require('./fastighet-start.cjs');
  } catch (e) {
    console.error('Fastighetssystem:', e.message);
    process.exitCode = 1;
  }
