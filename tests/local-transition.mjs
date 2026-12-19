import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'fastighet-test-'));
const source = path.join(tmp,'OneDrive - Test','Sök här');
const profile = path.join(tmp,'profil');
const target = path.join(profile,'Fastighetssystem');
const at = name => path.join(source,name);
const name = 'Starta-Fastighetssystem.bat';
const helper = 'lokal-overgang.cjs';
try {
  for (const dir of [profile,at('data/attachments'),at('app')]) fs.mkdirSync(dir,{recursive:true});
  fs.copyFileSync(path.resolve(name),at(name));
  fs.copyFileSync(path.resolve('distribution/onedrive',helper),at(helper));
  fs.writeFileSync(at('app/.fastighet-sqlite-release'),'v2026.12.18-1432');
  fs.writeFileSync(at('data/attachments/test.txt'),'fiktiv bilaga');
  fs.writeFileSync(at('fastighet-start.cjs'),`
    const fs = require('node:fs');
    if(process.argv[2]==='--stop') fs.rmSync('data/local-run.json',{force:true});
    else fs.writeFileSync('test-start','ok');
  `);
  const db = new DatabaseSync(at('fastighet.db'));
  db.exec(`PRAGMA application_id=0x46415354; CREATE TABLE fastighet_meta(singleton,generation); INSERT INTO fastighet_meta VALUES(1,2); CREATE TABLE properties(name); INSERT INTO properties VALUES('test')`);
  db.close();
  const original = fs.readFileSync(at('fastighet.db'));
  function run(success,answer='JA',extra={}) {
    const win = process.platform==='win32';
    const result = spawnSync(win?'cmd.exe':process.execPath,win?['/d','/c',name+' --lokal-overgang']:[at(helper)],{
      cwd:source,env:{...process.env,LOCALAPPDATA:profile,OneDrive:path.dirname(source),...extra},
      input:answer+'\r\n\r\n',timeout:20000,encoding:'utf8'
    });
    assert.ifError(result.error);
    assert.equal(result.status,success?0:1,result.stdout+result.stderr);
    assert.deepEqual(fs.readFileSync(at('fastighet.db')),original);
  }
  run(false,'NEJ');
  run(false,'JA',{LOCALAPPDATA:source});
  for (const [file,value] of [['data/sync_config.json','{"enabled":true}'],['data/sync_outbox.json','[{}]'],['fastighet.db-wal','x'],['fastighet.db-journal','x'],['data/launcher.lock','x']]) {
    fs.writeFileSync(at(file),value);
    run(false);
    fs.unlinkSync(at(file));
    assert(!fs.existsSync(target));
  }
  fs.writeFileSync(at('data/local-run.json'),'{}');
  run(true);
  for (const file of ['fastighet.db','backup/fore-overgang-1432.db']) assert.deepEqual(fs.readFileSync(path.join(target,file)),original);
  assert.equal(fs.readFileSync(path.join(target,'data/attachments/test.txt'),'utf8'),'fiktiv bilaga');
  assert.ok(fs.existsSync(path.join(target,name)),'startfilen kopierades till den lokala mappen');
  assert(fs.existsSync(path.join(target,'test-start')));
  run(false);
  assert.deepEqual(fs.readFileSync(path.join(target,'fastighet.db')),original);
  console.log('Övergång med fiktiva data och simulerad start godkänd.');
} finally { fs.rmSync(tmp,{recursive:true,force:true}); }
