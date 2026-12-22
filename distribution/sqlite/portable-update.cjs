'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const JSZip = require('jszip');
const repo = 'Omidos/Fastighetssystem-2.0';

async function latest(expected) {
  const response = await fetch('https://api.github.com/repos/' + repo + '/releases?per_page=20', {
    signal: AbortSignal.timeout(20000), headers: { 'User-Agent': 'Fastighetssystem' },
  });
  if (!response.ok) throw Error('GitHub svarade med HTTP ' + response.status + '. Försök igen senare.');
  const release = (await response.json()).filter(r => r.draft === false && r.prerelease === false &&
    /^v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?(?:-\d{4})?$/.test(r.tag_name))
    .sort((a,b) => b.tag_name.localeCompare(a.tag_name))[0];
  const tag = release?.tag_name;
  if (!tag || (expected && tag !== expected)) throw Error('Versionslistan har ändrats. Sök efter uppdateringar igen.');
  const name = 'Fastighetssystem-' + tag + '-x64.zip';
  const asset = release.assets.find(a => a.name === name);
  if (!/^sha256:[a-f0-9]{64}$/i.test(asset?.digest) || !(asset.size > 0 && asset.size <= 256 * 1024 ** 2))
    throw Error('GitHub saknar ett komplett ZIP-paket med SHA-256 för ' + tag + '.');
  return { reachable: true, tag, name, size: asset.size, digest: asset.digest.toLowerCase() };
}

async function stage(dir, release, report) {
  const {tag, name, size, digest} = release;
  const response = await fetch('https://github.com/' + repo + '/releases/download/' + tag + '/' + name,
    {signal: AbortSignal.timeout(480000)});
  if (!response.ok) throw Error('Nedladdningen misslyckades, HTTP ' + response.status);
  const bytes = Buffer.alloc(size);
  let length = 0;
  for await (const chunk of response.body) {
    if (length + chunk.length > size) throw Error('Fel paketstorlek.');
    bytes.set(chunk, length);
    length += chunk.length;
  }
  report('verifying', 3, 'Verifierar ZIP-paket och SHA-256…');
  if (length !== size || 'sha256:' + crypto.createHash('sha256').update(bytes).digest('hex') !== digest)
    throw Error('Paketets SHA-256 eller storlek stämmer inte. Ingen uppdatering gjordes.');
  const zip = await JSZip.loadAsync(bytes);
  const out = path.join(dir,'app');
  fs.mkdirSync(out);
  const seen = new Set();
  for (const file of Object.values(zip.files)) {
    if (file.dir) continue;
    if (file.unsafeOriginalName !== file.name) throw Error('Osäker sökväg i paketet.');
    if (!file.name.startsWith('Fastighetssystem/app/')) continue;
    const rel = file.name.slice('Fastighetssystem/app/'.length);
    if (rel.split('/').some(s => !s || /[\x00-\x1f\\:]|[. ]$|^(con|nul|prn|aux|com[1-9]|lpt[1-9])(\.|$)/i.test(s)) ||
        seen.has(rel.toLowerCase()) || (file.unixPermissions && (file.unixPermissions & 0o170000) !== 0o100000))
      throw Error('Ogiltig fil i appmappen.');
    seen.add(rel.toLowerCase());
    const dest = path.join(out,rel);
    fs.mkdirSync(path.dirname(dest), {recursive:true});
    fs.writeFileSync(dest,await file.async('nodebuffer'),{flag:'wx'});
  }
  for (const f of ['server.bundle.cjs','preUpdateBackup.bundle.cjs','package.json','dist/index.html','fastighet-local.cjs'])
    if (!fs.statSync(path.join(out,f)).isFile()) throw Error('Ofullständig app.');
  if (fs.readFileSync(path.join(out,'.fastighet-sqlite-release'),'utf8').trim() !== tag ||
      'v'+JSON.parse(fs.readFileSync(path.join(out,'package.json'),'utf8')).version !== tag)
    throw Error('Paketets version stämmer inte.');
  return out;
}
module.exports = {latest, stage};
