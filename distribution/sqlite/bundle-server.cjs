'use strict';

const path = require('node:path');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '../..');

async function main() {
  const shared = {
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    sourcemap: false,
    minify: false,
    external: ['vite', 'node:sqlite'],
    logLevel: 'info',
  };

  await esbuild.build({...shared, entryPoints:[path.join(root,'server','sqlite','teamSeed.ts')],outfile:path.join(root,'teamSeed.bundle.cjs')});
  await esbuild.build({
    ...shared,
    entryPoints: [path.join(root, 'server.ts')],
    outfile: path.join(root, 'server.bundle.cjs'),
  });

  await esbuild.build({
    ...shared,
    entryPoints: [path.join(root, 'server', 'sqlite', 'preUpdateBackup.ts')],
    outfile: path.join(root, 'preUpdateBackup.bundle.cjs'),
  });
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
