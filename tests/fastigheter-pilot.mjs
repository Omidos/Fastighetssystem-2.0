import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';

const work = await mkdtemp(join(tmpdir(), 'fastighet-pilot-fixture-'));
const pass = 'FiktivQA-' + randomBytes(12).toString('hex');
const port = Number(process.env.FASTIGHET_PILOT_TEST_PORT || 3203);
const base = 'http://127.0.0.1:' + port;
const env = { ...process.env, HOST: '127.0.0.1', NODE_ENV: 'production',
 FASTIGHET_DATA_DIR: work, FASTIGHET_DB_FILE: 'fiktiv.json', ADMIN_PASSWORD: pass };
let child;
async function stop() {
 if (!child || child.exitCode !== null || child.signalCode !== null) return;
 const stopped = once(child, 'exit');
 child.kill();
 await stopped;
}
async function start(pilot) {
 child = spawn(process.execPath,['--import','tsx','server.ts','--port',String(port)],
  { env: {...env,FASTIGHET_FASTIGHETER_PILOT:pilot?'1':'0'}, stdio:'ignore' });
 for(let i=0;i<60;i++){
  if(child.exitCode!==null) throw Error('Testservern avslutades.');
  if(await fetch(base+'/api/health').then(r=>r.ok).catch(()=>false)) return;
  await new Promise(r=>setTimeout(r,150));
 }
 throw Error('Testservern svarade inte.');
}
async function call(method,path,status,{body,token,headers={}}={}) {
 const res=await fetch(base+'/api'+path,{ method, headers:{
  ...headers,...(body===undefined?{}:{'content-type':'application/json'}),...(token?{authorization:'Bearer '+token}:{}) },
  body:body===undefined?undefined:JSON.stringify(body) });
 const data=await res.json().catch(()=>({}));
 assert.equal(res.status,status,method+' '+path+' '+JSON.stringify(data).slice(0,150));
 return {data,res};
}
const login=(u,status=200)=>call('POST','/auth/login',status,{body:{username:u,password:pass}});
try {
 await start(false);
 const admin = (await login('admin')).data.token;
 await call('GET','/pilot/fastigheter',401);
 await call('GET','/pilot/fastigheter',404,{token:admin});
 const property = (await call('POST','/properties',201,{token:admin,body:{
   name:'Fiktiva testhuset',objectNo:'QA100',address:'Provvägen 4',municipality:'Exempelstad',
   areaSqm:115,landlord:'Ej delad intern ägare',propertyManagerEmail:'fiktiv@example.invalid',
   note:'Endast admin ser denna anteckning.',boundaryResponsibility:'Ej delad säkerhetsuppgift',
 }})).data;
 const archived = (await call('POST','/properties',201,{token:admin,body:{name:'Arkiverad provlokal',objectNo:'QA101'}})).data;
 await call('PUT','/properties/'+archived.id,200,{token:admin,body:{archived:true}});
 await call('POST','/users',201,{token:admin,body:{name:'Fiktiv samordnare',username:'samordnare',password:pass,role:'coordinator',mustChangePassword:false}});
 assert((await login('samordnare')).data.token);
 await stop();
 const invalid=spawn(process.execPath,['--import','tsx','server.ts','--port',String(port)],{
   env:{...env,HOST:'0.0.0.0',FASTIGHET_FASTIGHETER_PILOT:'1'},stdio:'ignore' });
 assert.equal((await once(invalid,'exit'))[0],1,'Pilot får inte starta nätverksöppet');
 await start(true);
 assert.deepEqual((await call('GET','/auth/status',200)).data,{
   fastigheterPilot:true, dbEngine:'json', dbConnected:true, dbDetached:false,
   dbFileName:'fiktiv.json', dbFileExists:true, propertyCount:2,
 });
 const anonymous = await call('GET','/pilot/fastigheter',200);
 assert.equal(anonymous.res.headers.get('cache-control'),'no-store');
 assert.deepEqual(anonymous.data,[{objectNo:'QA100',name:'Fiktiva testhuset',address:'Provvägen 4',municipality:'Exempelstad',areaSqm:115}]);
 await call('GET','/pilot/fastigheter',403,{headers:{'X-Forwarded-For':'192.0.2.1'}});
 await call('GET','/pilot/fastigheter',403,{headers:{'Sec-Fetch-Site':'cross-site'}});
 for (const resource of ['/properties','/properties/'+property.id,'/workorders','/projects','/occupancies','/propdocs','/users','/backup','/portal/properties','/db-status']) {
  await call('GET',resource,401);
 }
 await call('POST','/pilot/fastigheter',401,{body:{}});
 await call('PUT','/properties/'+property.id,401,{body:{name:'Får inte ändras'}});
 const denied=await login('samordnare',403);
 assert(!denied.res.headers.get('set-cookie'));
 assert(!denied.data.token);
 const enter=await login('admin');
 const token=enter.data.token;
 const cookie=enter.res.headers.get('set-cookie').split(';')[0];
 assert.equal((await call('GET','/auth/me',200,{headers:{cookie}})).data.user.role,'admin');
 assert.equal((await call('GET','/properties',200,{token})).data.find(p=>p.id===property.id).note,'Endast admin ser denna anteckning.');
 await call('PUT','/properties/'+property.id,200,{token,body:{name:'Provhus ändrat av admin'}});
 assert.equal((await call('GET','/pilot/fastigheter',200)).data[0].name,'Provhus ändrat av admin');
 await call('POST','/auth/logout',200,{token});
 assert.equal((await call('GET','/auth/me',200,{headers:{cookie}})).data.authenticated,false);
 await call('GET','/properties',401,{token});
 assert.equal((await call('GET','/pilot/fastigheter',200)).data.length,1);
 if(process.env.FASTIGHET_PILOT_HOLD==='1') {
  console.log(JSON.stringify({base,pass}));
  await new Promise(resolve=>process.once('SIGTERM',resolve));
 }
 console.log('Fastighetspilot: läsfält, arkiv, admin, utloggning och lokal nätgräns godkända.');
} finally {
 await stop();
 await rm(work,{recursive:true,force:true});
}
