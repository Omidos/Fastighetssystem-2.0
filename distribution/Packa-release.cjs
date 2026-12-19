'use strict';
// Maintainer: package an already built and reviewed app. Never uploads anything.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
const crypto=require('node:crypto');
async function main(){
  const [app,node,out,consent]=process.argv.slice(2);
  if(!app || !node || !out || consent!=='--granskad'){
    throw Error('node Packa-release.cjs APPMAPP NODE-BINÄR UTMAPP --granskad (först efter att kod och byggfiler kontrollerats fria från skarpa uppgifter)');
  }
  const win=process.platform==='win32';
  if(!win && process.platform!=='linux') throw Error('Paketet skapas på Windows eller Linux, för samma plattform.');
  if(!['x64','arm64'].includes(process.arch)) throw Error('Endast x64 och arm64 stöds.');
  const project=path.resolve(app);
  const target=path.resolve(out);
  const stamp=path.join(project,'dist','.fastighet-start-build');
  if(!fs.existsSync(stamp)) throw Error('Kör Fastighetssystem --prepare i den granskade källkopian först.');
  const version=spawnSync(path.resolve(node),['-p','JSON.stringify([process.platform,process.arch,process.versions.node])'],{encoding:'utf8',timeout:10000});
  if(version.error||version.status!==0) throw Error('Den portabla Node-binären går inte att köra.');
  const [platform,arch]=JSON.parse(version.stdout);
  if(platform!==process.platform||arch!==process.arch) throw Error('Node-binärens plattform eller arkitektur stämmer inte.');
  if(/runOneTimeCleanSlatePurge/.test(fs.readFileSync(path.join(project,'src/main.tsx'),'utf8'))) throw Error('Kandidaten innehåller automatisk rensning vid start.');
  const stop=['.env','FASTIGHETSSYSTEM-start.json','data/fastighet-databas.json'];
  if(stop.some(f=>fs.existsSync(path.join(project,f)))) throw Error('Privat konfiguration eller databas hittades i appmappen. Använd en ren arbetskopia.');
  const needed=['src','server','server.ts','package.json','package-lock.json','index.html','tsconfig.json','vite.config.ts','dist','node_modules','fastighet-local.cjs'];
  const stage=fs.mkdtempSync(path.join(os.tmpdir(),'fastighet-pack-'));
  const root=path.join(stage,'release');
  const appOut=path.join(root,'app');
  fs.mkdirSync(appOut,{recursive:true});
  fs.mkdirSync(target,{recursive:true});
  const name='fastighet-'+(win?'windows':'linux')+'-'+process.arch+(win?'.zip':'.tar.gz');
  const binary=path.join(root,win?'runtime/node/node.exe':'runtime/node/bin/node');
  const final=path.join(target,name);
  const temp=path.join(stage,name);
  if(fs.existsSync(final)||fs.existsSync(final+'.sha256')) throw Error('Paketet finns redan. Använd en ny utmapp.');
  try{
    for(const f of [...needed,'JsonTableWorkspace.tsx']){
      const src=path.join(project,f);
      if(f==='JsonTableWorkspace.tsx'&&!fs.existsSync(src)) continue;
      fs.cpSync(src,path.join(appOut,f),{recursive:true,preserveTimestamps:true,verbatimSymlinks:true,
        filter:(source)=>!/(?:^|[/\\])(?:\.git|\.env(?:\.[^/\\]+)?|FASTIGHETSSYSTEM-start\.json|fastighet-databas[^/\\]*\.json|Backup)(?:[/\\]|$)/i.test(source.slice(project.length))});
    }
    fs.mkdirSync(path.dirname(binary),{recursive:true});
    fs.copyFileSync(path.resolve(node),binary);
    if(!win)fs.chmodSync(binary,0o755);
    const nodeRoot=win?path.dirname(path.resolve(node)):path.dirname(path.dirname(path.resolve(node)));
    for(const f of ['LICENSE','LICENSE.txt','NOTICE']) {
      const src=path.join(nodeRoot,f); if(fs.existsSync(src)) fs.copyFileSync(src,path.join(root,'runtime/node',f));
    }
    fs.writeFileSync(path.join(appOut,'dist','.fastighet-start-build'),new Date().toISOString()+'\n');
    const cmd=win?['-a','-cf',temp,'-C',root,'app','runtime']:['-czf',temp,'-C',root,'app','runtime'];
    const r=spawnSync('tar',cmd,{stdio:'inherit'});
    if(r.error||r.status!==0)throw Error('Kunde inte packa releasen med tar.');
    const sha=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(temp))sha.update(chunk);
    fs.copyFileSync(temp,final,fs.constants.COPYFILE_EXCL);
    fs.writeFileSync(final+'.sha256',sha.digest('hex')+'  '+name+'\n',{flag:'wx'});
    console.log(final);
    console.log('Granska paketet innan app och kontrollsumma publiceras i privat GitHub Release.');
  }finally{fs.rmSync(stage,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
