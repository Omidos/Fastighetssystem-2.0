// One-time, explicit import. Never put the source database, local credentials or raw logs in the team folder.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { createBundleDb, loadBundleDb } from './bundleStore';
import { listAttachmentRecords, writeTeamRecords } from './attachmentRegistry';
import { localPath } from './localRuntime';
import type { BackupBundle } from '../../src/types/index';

function hash(file: string) {
  const fd = fs.openSync(file, 'r');
  const buf = Buffer.alloc(256 * 1024);
  const h = createHash('sha256');
  try {
    let n;
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) h.update(buf.subarray(0, n));
    return h.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

function copyFolder(src: string, dest: string) {
  const st = fs.lstatSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const name of fs.readdirSync(src)) copyFolder(path.join(src, name), path.join(dest, name));
  } else {
    if (!st.isFile() || st.nlink !== 1) throw Error('En bilaga är en länk eller okänd filtyp.');
    fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
    if (hash(src) !== hash(dest)) throw Error('Kunde inte verifiera kopierad bilaga.');
  }
}

function checkSource(file: string) {
  const parent = path.dirname(file);
  const dir = !path.relative(parent, path.join(process.cwd(),'data')) ? process.cwd() : parent;
  // The source is never opened by SQLite. Only the verified private copy is opened.
  if (path.relative(process.cwd(), dir) && path.relative(path.join(process.cwd(),'data'), dir)) localPath(dir);
  if (path.relative(dir, fs.realpathSync(dir))) throw Error('Välj en mapp utan länkar.');

  if (!fs.lstatSync(file).isFile()) throw Error('Välj en lokal hvof.db eller fastighet.db.');
  for (const name of ['data/local-run.json', 'data/launcher.lock', path.relative(dir,file) + '-wal', path.relative(dir,file) + '-shm']) {
    if (fs.existsSync(path.join(dir, name)))
      throw Error('Stäng den gamla appen med Starta-Fastighetssystem.bat --stop (Linux: Starta-Fastighetssystem.sh --stop). Radera inga filer.');
  }
  if (fs.statSync(file + '-journal', { throwIfNoEntry: false })?.size)
    throw Error('Databasen har en aktiv journal.');
  for (const name of ['data/sync_config.json', 'sync_config.json', 'data/sync_outbox.json']) {
    const f = path.join(dir, name);
    if (!fs.existsSync(f)) continue;
    const c = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (name.includes('outbox') ? !Array.isArray(c) || c.length : c.enabled || c.syncDir)
      throw Error(
        'Befintlig synk eller kö upptäckt. Kontrollera teamets aktuella data. Skapa inte en andra bas.',
      );
  }
}

async function setup() {
  const dest = path.join(process.cwd(), 'data');
  if (fs.existsSync(path.join(process.cwd(), 'Teamdata')) ||
      ['team.json', 'sync', 'register', 'Drift'].some(name => fs.existsSync(path.join(dest, name))))
    throw Error('Befintliga teamdata hittades. Ingenting ersattes.');
  if (fs.existsSync(dest) && (!fs.lstatSync(dest).isDirectory() || path.relative(dest,fs.realpathSync(dest))))
    throw Error('Ogiltig datamapp.');
  const candidates = [process.cwd(), dest].flatMap(dir => fs.existsSync(dir)
    ? fs.readdirSync(dir).filter(name => /^(hvof|fastighet)\.db$/i.test(name)).map(name => path.join(dir,name)) : []);
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const lines = input[Symbol.asyncIterator]();
  async function ask(prompt: string) {
    process.stdout.write(prompt);
    return String((await lines.next()).value || '');
  }
  let src = '';
  let source = '';
  try {
    console.log('EN GÅNG PER TEAM. Spara, stoppa appen och kontrollera att ingen annan skapar ett team.');
    console.log('Ange hvof.db, fastighet.db eller mappen med en av dem. Skriv NY för ett tomt team.');
    if (candidates.length === 1) console.log('Tryck Enter för ' + path.relative(process.cwd(), candidates[0]));
    const answer = (await ask('Källa: ')).trim().replace(/^"|"$/g, '') || (candidates.length === 1 ? candidates[0] : '');
    if (answer === 'NY' && candidates.length) throw Error('Befintlig databas hittades. Välj rätt källa.');
    if (answer !== 'NY') {
      if (!path.isAbsolute(answer)) throw Error('Ange hela sökvägen. Avbrutet.');
      const names = /^(hvof|fastighet)\.db$/i;
      if (fs.lstatSync(answer).isDirectory()) {
        const choices = fs.readdirSync(answer).filter(name => names.test(name));
        if (choices.length !== 1) throw Error('Ange exakt sökväg till hvof.db eller fastighet.db.');
        source = path.join(answer, choices[0]);
      } else {
        if (!names.test(path.basename(answer))) throw Error('Välj hvof.db eller fastighet.db.');
        source = answer;
      }
      src = path.dirname(source);
      if (candidates.length && !candidates.some(file => !path.relative(file, source)))
        throw Error('Ange en av databaserna i startmappen eller data.');
      if (!path.relative(src, dest)) src = process.cwd();
      checkSource(source);
    }
    const msg = src
      ? 'Register och hela data/attachments delas i denna OneDrive-mapp.'
      : 'Ett nytt tomt team skapas.';
    if ((await ask(msg + ' Skriv JA för att fortsätta: ')).trim() !== 'JA') throw Error('Avbrutet.');
  } finally {
    input.close();
  }
  const temp = fs.mkdtempSync(path.join(localPath(os.tmpdir()), 'fastighet-seed-'));
  const id = randomUUID();
  const staging = path.join(process.cwd(), '.team-' + id);
  try {
    const copy = path.join(temp, 'fastighet.db');
    const before = src ? hash(source) : '';
    if (src) {
      fs.copyFileSync(source, copy, fs.constants.COPYFILE_EXCL);
      if (hash(copy) !== before) throw Error('Kontrollen av arbetskopian misslyckades.');
      const db = new DatabaseSync(copy, { allowExtension: false });
      try {
        db.exec('PRAGMA trusted_schema=OFF');
        if (db.prepare('PRAGMA application_id').get()?.application_id === 0x48564f46 &&
            db.prepare('PRAGMA user_version').get()?.user_version === 1) {
          db.exec('BEGIN IMMEDIATE; ALTER TABLE hvof_meta RENAME TO fastighet_meta; PRAGMA application_id=0x46415354; COMMIT;');
        }
      } finally { db.close(); }
    }
    const bundle = src
      ? loadBundleDb(copy, true).bundle
      : ({
          app: 'Fastighetssystem',
          version: 3,
          exportedAt: new Date().toISOString(),
          counts: {},
          data: { properties: [] },
        } as unknown as BackupBundle);
    bundle.data.users = [];
    bundle.data.importFiles = [];
    bundle.counts = { ...bundle.counts, users: 0, importFiles: 0 };
    const db = path.join(temp, 'fastighet-base.db');
    createBundleDb(db, bundle, false);
    loadBundleDb(db, true);
    const base = path.join(staging, 'data', 'sync', 'base');
    fs.mkdirSync(base, { recursive: true });
    const target = path.join(base, 'fastighet-base.db');
    fs.copyFileSync(db, target, fs.constants.COPYFILE_EXCL);
    if (hash(db) !== hash(target)) throw Error('Kontrollen av teamets grunddata misslyckades.');
    if (src) {
      const dataDir = path.join(src, 'data');
      if (fs.existsSync(dataDir) && !fs.lstatSync(dataDir).isDirectory()) throw Error('Ogiltig datamapp.');
      const attachments = path.join(src, 'data', 'attachments');
      if (fs.existsSync(attachments) && path.relative(src, process.cwd())) copyFolder(attachments, path.join(staging, 'data', 'attachments'));

      const records = listAttachmentRecords(temp);
      writeTeamRecords(
        staging,
        [],
        records.filter((r) => r.linkMode !== 'linked'),
        path.join(staging,'data','register'),
      );
      if (records.some((r) => r.linkMode === 'linked'))
        console.warn('Externa fillänkar måste kopplas på nytt.');
      checkSource(source);
      if (hash(source) !== before)
        throw Error('Källan ändrades under kopieringen. Försök igen när appen stängts.');
    }
    fs.writeFileSync(
      path.join(base, 'snapshot-meta.json'),
      JSON.stringify({
        snapshotId: id,
        clientId: 'initial',
        exportedAt: new Date().toISOString(),
        sha256: hash(target),
        includedEventIds: [],
        tombstones: {},
      }),
      { flag: 'wx' },
    );
    const ready = path.join(staging, 'data');
    fs.writeFileSync(path.join(ready, 'team.json'), JSON.stringify({ id }), { flag: 'wx' });
    if (!fs.existsSync(dest)) fs.renameSync(ready, dest);
    else {
      // Preserve existing data, publish the marker last. Never replace existing content.
      const names = fs.readdirSync(ready).filter(name => name !== 'team.json');
      if ([...names,'team.json'].some(name => fs.existsSync(path.join(dest,name))))
        throw Error('Målmappen innehåller redan teamfiler. Ingenting ersattes.');
      for (const name of names) fs.renameSync(path.join(ready,name),path.join(dest,name));
      fs.copyFileSync(path.join(ready,'team.json'),path.join(dest,'team.json'),fs.constants.COPYFILE_EXCL);
    }
    console.log('Teamet är förberett. Vänta tills OneDrive är klar. Öppna sedan Starta-Fastighetssystem.bat eller Starta-Fastighetssystem.sh.');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
    fs.rmSync(staging, { recursive: true, force: true });
  }
}
setup().catch((e) => {
  console.error('Fastighetssystem:', e.message);
  process.exitCode = 1;
});
