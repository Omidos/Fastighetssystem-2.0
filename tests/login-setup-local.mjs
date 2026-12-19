import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir=await mkdtemp(join(tmpdir(),'fastighet-login-only-fictive-'));
const port=Number(process.env.FASTIGHET_SETUP_TEST_PORT||3213);
const root='http://127.0.0.1:'+port;
const pass='Fiktiv-'+randomBytes(12).toString('hex');
const salt=randomBytes(16);
const admin={id:'usr-admin',username:'admin',name:'Fiktiv Admin',role:'admin',active:true,passwordSalt:salt.toString('base64'),passwordHash:pbkdf2Sync(pass,salt,310000,32,'sha256').toString('base64')};
const bundle=(users=[])=>({version:3,exportedAt:new Date().toISOString(),app:'Lokalsamordning Vård & Omsorg',counts:{},data:{properties:[{id:'p-fiktiv',objectNo:'TEST1',name:'Fiktiva huset',address:'Provvägen 1'}],users}});
let child;
let log='';
async function stop() {
 if(!child || child.exitCode!==null || child.signalCode!==null) return;
 const done=once(child,'exit'); child.kill(); await done;
}
async function start({filename,adminPassword='',pilot=true,host='127.0.0.1'}) {
 log='';child=spawn(process.execPath,['--import','tsx','server.ts','--port',String(port)],{
  env:{...process.env,PORT:String(port),HOST:host,NODE_ENV:'production',ADMIN_PASSWORD:adminPassword,STANDARD_PASSWORD:'',FASTIGHET_FASTIGHETER_PILOT:pilot?'1':'0',FASTIGHET_DATA_DIR:dir,FASTIGHET_DB_FILE:filename},stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',c=>{log+=c});child.stderr.on('data',c=>{log+=c});
 for(let i=0;i<60;i++){
  if(child.exitCode!==null) throw Error(log||'Testserver stannade');
  if(await fetch(root+'/api/health').then(r=>r.ok).catch(()=>false))return;
  await new Promise(r=>setTimeout(r,150));
 }
 throw Error(log||'Testserver svarade inte');
}
async function call(path,code,body,headers={}) {
 const res=await fetch(root+'/api'+path,body===undefined?{headers}:{method:'POST',headers:{'Content-Type':'application/json','X-Requested-With':'OmniFASTIGHET',...headers},body:JSON.stringify(body)});
 const text=await res.text();
 assert.equal(res.status,code,path+': '+text.slice(0,250));
 return JSON.parse(text);
}
try {
 const file=join(dir,'new.json');
 await start({filename:'new.json'});
 assert.equal((await call('/auth/status',200)).localSetupAllowed,true);
 await call('/auth/connect-db',403,{bundle:bundle([admin])},{'Sec-Fetch-Site':'cross-site'});
 await call('/auth/connect-db',400,{bundle:{data:{users:[admin]}}});
 await call('/auth/connect-db',400,{bundle:bundle()});
 await assert.rejects(readFile(file),{code:'ENOENT'});
 await call('/auth/connect-db',200,{bundle:bundle([admin])});
 const saved=await readFile(file,'utf8');
 assert.equal(JSON.parse(saved).data.properties[0].objectNo,'TEST1');
 await call('/auth/connect-db',403,{bundle:bundle([admin])});
 assert.equal(await readFile(file,'utf8'),saved);
 await stop();
 await start({filename:'new.json'});
 assert((await call('/auth/login',200,{username:'admin',password:pass})).token);
 assert.equal((await call('/pilot/fastigheter',200))[0].objectNo,'TEST1');
 await stop();
 const plain=join(dir,'existing.json');
 const bytes=JSON.stringify(bundle());await writeFile(plain,bytes);
 await start({filename:'existing.json'});
 assert.equal((await call('/auth/status',200)).serverFileExists,true);
 await call('/auth/bootstrap',409,{password:pass,migrateBundle:bundle()});
 assert.equal(await readFile(plain,'utf8'),bytes);
 await call('/auth/bootstrap',201,{password:pass});
 assert.equal(JSON.parse(await readFile(plain,'utf8')).data.properties[0].objectNo,'TEST1');
 await stop();
 await start({filename:'create.json'});
 await call('/auth/bootstrap',201,{password:pass,migrateBundle:bundle()});
 await stop();
 await start({filename:'create.json'});
 assert((await call('/auth/login',200,{username:'admin',password:pass})).token);
 await stop();
 await start({filename:'hosted.json',pilot:false,host:'0.0.0.0'});
 assert.equal((await call('/auth/status',200)).localSetupAllowed,undefined);
 await call('/auth/connect-db',403,{bundle:bundle([admin])});
 await call('/auth/bootstrap',403,{password:pass});
 await assert.rejects(readFile(join(dir,'hosted.json')),{code:'ENOENT'});
 console.log('Lokalt filval, befintligt/nytt Admin-lösenord, omstart, filskydd och stängd nätverksinstallation verifierade.');
} catch(err){console.error(log);throw err;}
finally { await stop();await rm(dir,{recursive:true,force:true});}
