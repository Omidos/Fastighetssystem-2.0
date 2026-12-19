'use strict';
// Engångsövergång från äldre Windows-installation (1432) till lokal mapp.
// Körs via Starta-Fastighetssystem.bat --lokal-overgang med den gamla
// startmappen som arbetsmapp. Ingen teamsynk aktiveras.
(async () => {
  const fs = require('node:fs'), p = require('node:path');
  const { spawnSync } = require('node:child_process');
  const { createHash } = require('node:crypto');
  const { DatabaseSync } = require('node:sqlite');
  const { createInterface } = require('node:readline/promises');
  const check = (ok, message) => { if (!ok) throw Error(message); };
  const env = process.env;
  check(Number(process.versions.node.split('.')[0]) >= 24, 'Node 24 krävs.');
  check(env.LOCALAPPDATA && p.isAbsolute(env.LOCALAPPDATA), 'Lokal profilmapp saknas.');
  const source = fs.realpathSync(process.cwd());
  const parent = fs.realpathSync(env.LOCALAPPDATA);
  const target = p.join(parent, 'Fastighetssystem');
  const from = (...args) => p.join(source, ...args);
  const inside = (a,b) => {
    const rel = p.relative(a,b);
    return !p.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + p.sep);
  };
  check(!parent.startsWith('\\\\') && !parent.split(p.sep).some(x => /^onedrive($| - )/i.test(x)) &&
    ![source,env.OneDrive,env.OneDriveCommercial,env.OneDriveConsumer,env.FASTIGHET_ONEDRIVE_ROOT,env.FASTIGHET_SYNC_DIR]
      .some(d => d && inside(fs.existsSync(d) ? fs.realpathSync(d) : d,target)) &&
    !env.FASTIGHET_SYNC_DIR && !env.FASTIGHET_LOCAL_WORK_DIR, 'Kontrollera lokal arbetsmapp och synkinställningar.');
  const missing = f => !fs.lstatSync(f,{throwIfNoEntry:false});
  const regular = f => check(fs.lstatSync(f).isFile(), 'Oväntad filtyp. Avbryter.');
  const directory = f => check(fs.lstatSync(f).isDirectory(), 'Mapp saknas eller är länkad.');
  const db = from('fastighet.db');
  const read = f => JSON.parse(fs.readFileSync(f,'utf8'));
  function preflight() {
    check(missing(target), 'Det finns redan en lokal FASTIGHETSSYSTEM-mapp. Inget skrivs över.');
    regular(db);
    directory(from('data'));
    directory(from('app'));
    check(fs.readFileSync(from('app','.fastighet-sqlite-release'),'utf8').trim()==='v2026.12.18-1432',
      'Detta verktyg gäller enbart 1432.');
    check(missing(from('data','launcher.lock')), 'En start eller uppdatering pågår.');
    for (const dir of [from('sync'),from('data','onedrive-team-sync')]) {
      if (!missing(dir)) check(!fs.readdirSync(dir).length,'Befintlig teamsynk behöver kontrolleras.');
    }
    for (const config of [from('sync_config.json'),from('data','sync_config.json')]) {
      if (!missing(config)) {
        const c = read(config);
        check(c.enabled === false && !c.syncDir, 'Befintlig synk behöver kontrolleras.');
      }
    }
    const queue = from('data','sync_outbox.json');
    if (!missing(queue)) {
      const entries = read(queue);
      check(Array.isArray(entries) && !entries.length, 'Det finns osynkade ändringar.');
    }
  }
  function quiet() {
    for (const name of [db,from('data','fastighet-local.db')]) {
      for (const suffix of ['-wal','-shm','-journal']) {
        const f = name + suffix;
        check(missing(f) || (suffix === '-journal' && fs.lstatSync(f).size === 0),
          'SQLite har en aktiv eller ouppklarad journal. Radera inga filer.');
      }
    }
    check(missing(from('data','local-run.json')), 'Den tidigare appen är fortfarande igång.');
  }
  async function hash(f) {
    const h = createHash('sha256');
    for await (const part of fs.createReadStream(f)) h.update(part);
    return h.digest('hex');
  }
  async function copy(a,b) {
    const st = fs.lstatSync(a);
    if (st.isDirectory()) {
      fs.mkdirSync(b,{mode:0o700});
      for (const name of fs.readdirSync(a)) await copy(p.join(a,name),p.join(b,name));
    } else {
      regular(a);
      fs.copyFileSync(a,b,fs.constants.COPYFILE_EXCL);
      check(await hash(a) === await hash(b),'Kopian kunde inte verifieras.');
    }
  }
  function run(root,args) {
    const script = p.join(root,'fastighet-start.cjs');
    regular(script);
    const node = p.join(root,'data','runtime','node.exe');
    const r = spawnSync(missing(node) ? process.execPath : node,[script,...args],{cwd:root,stdio:'inherit'});
    check(r.status === 0,'Startprogrammet avbröt. Kontrollera meddelandet ovan.');
  }
  preflight();
  const rl = createInterface({input:process.stdin,output:process.stdout});
  try {
    console.log('Spara allt. Stäng Fastighetssystem på alla datorer. Vänta tills OneDrive är klar.');
    console.log('En lokal kopia skapas för kontroll. Ingen teamsynk aktiveras.');
    const answer = await rl.question('Är detta enda aktuella databasen och alla användare klara? Skriv JA: ');
    check(answer.trim()==='JA','Avbrutet.');
  } finally { rl.close(); }
  preflight();
  run(source,['--stop']);
  preflight();
  quiet();
  const stage = fs.mkdtempSync(p.join(parent,'.fastighet-kontroll-'));
  try {
    const backup = p.join(stage,'backup');
    const data = p.join(stage,'data');
    fs.mkdirSync(backup); fs.mkdirSync(data);
    const initial = await hash(db);
    const saved = p.join(backup,'fore-overgang-1432.db');
    await copy(db,saved);
    const local = p.join(stage,'fastighet.db');
    await copy(saved,local);
    const sql = new DatabaseSync(local,{readOnly:true});
    try {
      check(sql.prepare('PRAGMA application_id').get().application_id === 0x46415354 &&
        sql.prepare('PRAGMA integrity_check').get().integrity_check === 'ok' &&
        sql.prepare('SELECT generation FROM fastighet_meta WHERE singleton=1').get() &&
        sql.prepare('SELECT count(*) AS n FROM properties').get().n > 0,
        'Databasen är tom eller kunde inte verifieras.');
    } finally { sql.close(); }
    for (const name of ['Starta-Fastighetssystem.bat','fastighet-start.cjs']) await copy(from(name),p.join(stage,name));
    for (const name of ['runtime','attachments','fastighet-local.db']) {
      const src = from('data',name);
      if (!missing(src)) await copy(src,p.join(data,name));
    }
    preflight();
    quiet();
    check(await hash(db) === initial && await hash(local) === initial,'Källan ändrades under kopieringen.');
    fs.renameSync(stage,target);
  } catch (e) {
    fs.rmSync(stage,{recursive:true,force:true});
    throw e;
  }
  console.log('Kopia och backup verifierade. Starta framöver med %LOCALAPPDATA%\\Fastighetssystem\\Starta-Fastighetssystem.bat.');
  console.log('Kontrollera version, senaste ändringar och bilagor före fortsatt arbete.');
  run(target,[]);
})().catch(err => { console.error('Fastighetssystem:',err.message); process.exitCode = 1; });
