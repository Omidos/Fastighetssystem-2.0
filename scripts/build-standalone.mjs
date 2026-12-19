#!/usr/bin/env node
// Bygger Fastighetssystem som en enda HTML-fil (standalone) eller som
// publik demo-sida (--demo) för GitHub Pages.
//
//   node scripts/build-standalone.mjs              -> dist-standalone/index.html
//   node scripts/build-standalone.mjs --demo       -> dist-demo/index.html
//   node scripts/build-standalone.mjs --out MAPP   -> MAPP/index.html
//
// Demoläget startar direkt med påhittade exempeldata, utan inloggning eller
// server, och sparar ingenting. Standalone-läget är den vanliga
// enfilversionen som körs via file:// med lokal databas.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const demo = args.includes('--demo');
const outIdx = args.indexOf('--out');
const outDir = path.resolve(root, outIdx >= 0 ? args[outIdx + 1] : demo ? 'dist-demo' : 'dist-standalone');
const tmpDir = path.join(root, 'dist-standalone-tmp');

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
// Demo-bygget använder en slimmad konfiguration utan OCR-motorn
// (Tesseract + träningsdata) så sidan blir lätt nog för GitHub Pages.
execFileSync(process.execPath, [viteBin, 'build', '--config', demo ? 'vite.demo.config.ts' : 'vite.standalone.config.ts'], {
  cwd: root,
  stdio: 'inherit',
});

const js = readFileSync(path.join(tmpDir, 'bundle.js'), 'utf8');
let css = '';
try {
  css = readFileSync(path.join(tmpDir, 'bundle.css'), 'utf8');
} catch {
  // CSS kan vara inbäddad i JS-bundlen beroende på Vite-version.
}
rmSync(tmpDir, { recursive: true, force: true });

// </script> i bundlen skulle bryta den inbäddade script-taggen.
const safeJs = js.replaceAll('</script', '<\\/script');
const title = demo ? 'Fastighetssystem — Demo (påhittade data)' : 'Fastighetssystem';
const flags = demo
  ? 'window.__OMNI_STANDALONE__=true;window.__FASTIGHET_DEMO__=true;'
  : 'window.__OMNI_STANDALONE__=true;';

const html = `<!doctype html>
<html lang="sv">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
    <title>${title}</title>
    <meta name="description" content="Fastighetssystem – local-first verksamhetsstöd för fastighets- och lokalsamordning.${demo ? ' Demo med påhittade data; ändringar sparas inte.' : ''}" />
    <meta name="theme-color" content="#0f766e" />
    <style>${css}</style>
  </head>
  <body class="bg-slate-50 text-slate-900 antialiased">
    <div id="root"></div>
    <script>${flags}</script>
    <script>${safeJs}</script>
  </body>
</html>
`;

mkdirSync(outDir, { recursive: true });
writeFileSync(path.join(outDir, 'index.html'), html);
console.log(
  `${demo ? 'Demo' : 'Standalone'} byggd: ${path.relative(root, path.join(outDir, 'index.html'))} ` +
    `(${(html.length / 1024 / 1024).toFixed(1)} MB, en enda fil)`
);
