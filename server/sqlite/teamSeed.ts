// One-time, explicit import. Never put the source database, local credentials or raw logs in the team folder.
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

function checkSource(dir: string) {
  localPath(dir);
  const file = path.join(dir, 'fastighet.db');
  if (!fs.lstatSync(file).isFile()) throw Error('Välj en lokal FASTIGHETSSYSTEM-mapp med fastighet.db.');
  for (const name of ['data/local-run.json', 'data/launcher.lock', 'fastighet.db-wal', 'fastighet.db-shm']) {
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
  const dest = path.join(process.cwd(), 'Teamdata');
  if (fs.existsSync(dest))
    throw Error('Teamdata finns redan. Starta med Starta-Fastighetssystem.bat eller Starta-Fastighetssystem.sh. Ingenting ersattes.');
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const lines = input[Symbol.asyncIterator]();
  async function ask(prompt: string) {
    process.stdout.write(prompt);
    return String((await lines.next()).value || '');
  }
  let src = '';
  try {
    console.log('EN GÅNG PER TEAM. Spara, stoppa appen och kontrollera att ingen annan skapar ett team.');
    console.log('Skriv sökvägen till den lokala mappen med fastighet.db. Skriv NY för ett tomt team.');
    const answer = (await ask('Källa: ')).trim().replace(/^"|"$/g, '');
    if (answer !== 'NY') {
      if (!path.isAbsolute(answer)) throw Error('Ange hela sökvägen. Avbrutet.');
      src = fs.realpathSync(answer);
      checkSource(src);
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
    const source = path.join(src, 'fastighet.db');
    const before = src ? hash(source) : '';
    const bundle = src
      ? loadBundleDb(source, true).bundle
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
    const base = path.join(staging, 'sync', 'base');
    fs.mkdirSync(base, { recursive: true });
    const target = path.join(base, 'fastighet-base.db');
    fs.copyFileSync(db, target, fs.constants.COPYFILE_EXCL);
    if (hash(db) !== hash(target)) throw Error('Kontrollen av teamets grunddata misslyckades.');
    if (src) {
      const dataDir = path.join(src, 'data');
      if (fs.existsSync(dataDir) && !fs.lstatSync(dataDir).isDirectory()) throw Error('Ogiltig datamapp.');
      const attachments = path.join(src, 'data', 'attachments');
      if (fs.existsSync(attachments)) copyFolder(attachments, path.join(staging, 'data', 'attachments'));
      const copy = path.join(temp, 'fastighet.db');
      fs.copyFileSync(source, copy, fs.constants.COPYFILE_EXCL);
      const records = listAttachmentRecords(temp);
      writeTeamRecords(
        staging,
        [],
        records.filter((r) => r.linkMode !== 'linked'),
      );
      if (records.some((r) => r.linkMode === 'linked'))
        console.warn('Externa fillänkar måste kopplas på nytt.');
      checkSource(src);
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
    fs.writeFileSync(path.join(staging, 'team.json'), JSON.stringify({ id }), { flag: 'wx' });
    if (fs.existsSync(dest)) throw Error('Teamet skapades redan. Avbryter.');
    fs.renameSync(staging, dest);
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
