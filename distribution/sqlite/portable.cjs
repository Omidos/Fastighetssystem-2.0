'use strict';

const fs = require('node:fs');
const path = require('node:path');
const JSZip = require('jszip');
const { pipeline } = require('node:stream/promises');

// The caller has already checked and staged the shared app, excluding user data.
module.exports = async function portable(app, dir, tag) {
  const zip = new JSZip();
  const helper = await require('esbuild').build({ entryPoints: [path.join(__dirname,'portable-update.cjs')], bundle: true, platform: 'node', target: 'node24', write: false });
  const base = zip.folder('Fastighetssystem');
  const executable = { unixPermissions: 0o100755 };
  for (const [key, file, magic] of [
    ['FASTIGHET_PACK_WINDOWS_NODE', 'node.exe', '4d5a'],
    ['FASTIGHET_PACK_LINUX_NODE', 'node', '7f454c46'],
  ]) {
    if (!process.env[key]) throw Error('Ange ' + key + ' för Node 24 x64.');
    const data = fs.readFileSync(process.env[key]);
    if (data.subarray(0, magic.length / 2).toString('hex') !== magic ||
        (file === 'node' ? data.readUInt16LE(18) !== 62 : data.readUInt16LE(data.readUInt32LE(60) + 4) !== 0x8664)) {
      throw Error('Fel plattform eller arkitektur för ' + file);
    }
    base.file('runtime/' + file, data, executable);
  }
  if (!process.env.FASTIGHET_PACK_NODE_LICENSE) throw Error('Ange FASTIGHET_PACK_NODE_LICENSE.');
  base.file('runtime/NODE-LICENSE', fs.readFileSync(process.env.FASTIGHET_PACK_NODE_LICENSE));
  const read = name => fs.readFileSync(path.join(__dirname, name), 'utf8').replace(/\r\n/g, '\n');
  base.file('runtime/windows-start.cjs', read('windows-start.cjs'));
  base.file('runtime/portable-update.cjs', helper.outputFiles[0].contents);
  base.file('Starta-Fastighetssystem.bat', read('windows.bat.in').replace(/\n/g, '\r\n'));
  base.file('Starta-Fastighetssystem.sh', read('linux.sh.in'), executable);
  base.file('fastighet-start.cjs', read('fastighet-start.cjs'));
  base.file('team.cjs', read('../team/team.cjs'));
  base.file('app/teamSeed.bundle.cjs', fs.readFileSync(path.join(__dirname, '../../teamSeed.bundle.cjs')));
  base.file('LAS-MIG.txt', read('portable.txt').replace(/\n/g, '\r\n'));
  for (const entry of fs.readdirSync(app, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    base.file('app/' + path.relative(app, file).split(path.sep).join('/'), fs.readFileSync(file));
  }
  const output = path.join(dir, 'Fastighetssystem-' + tag + '-x64.zip');
  const temp = path.join(path.dirname(app), 'portable.zip');
  await pipeline(zip.generateNodeStream({ platform: 'UNIX', compression: 'DEFLATE', compressionOptions: { level: 5 } }),
    fs.createWriteStream(temp, { flags: 'wx' }));
  fs.copyFileSync(temp, output, fs.constants.COPYFILE_EXCL);
  console.log(output);
};
