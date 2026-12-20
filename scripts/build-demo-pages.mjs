#!/usr/bin/env node
// Bygger den publika demon för GitHub Pages (branch main, mapp /docs).
//
//   npm run build:demo:pages
//
// Resultatet läggs i docs/index.html + docs/demo-assets/ som flera
// små filer (var och en under ~1 MB) i stället för en enda stor fil,
// så det går att pusha och laddar snabbt. OCR-motorn är utbytt mot en
// lätt stubb (se vite.demo-pages.config.ts); demon startar direkt med
// påhittade exempeldata och sparar ingenting.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist-demo-pages');
const docsDir = path.join(root, 'docs');

const viteBin = path.join(root, 'node_modules', 'vite', 'bin', 'vite.js');
execFileSync(process.execPath, [viteBin, 'build', '--config', 'vite.demo-pages.config.ts'], {
  cwd: root,
  stdio: 'inherit',
});

let html = readFileSync(path.join(outDir, 'index.html'), 'utf8');
// Demopresentationen (stegkort, integritet, tack till Jesper) renderas av
// React-komponenten DemoIntro endast på översiktssidan, så texten inte
// upprepas på varje sida. Här läggs bara en noscript-notis in statiskt.
const presentation = `
    <noscript><p style="text-align:center;font-family:system-ui,sans-serif">Demon kräver JavaScript. Källkoden finns på GitHub: Omidos/Fastighetssystem-2.0.</p></noscript>`;
html = html
  .replace('<meta charset="UTF-8" />', '<meta charset="UTF-8" />\n    <meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate" />\n    <meta http-equiv="Pragma" content="no-cache" />\n    <meta http-equiv="Expires" content="0" />')
  .replace('<title>Fastighetssystem</title>', '<title>Fastighetssystem — Demo (påhittade data)</title>')
  .replace(/\s*<meta property="og:[^"]*" content="[^"]*" \/>/g, '')
  .replace(/\s*<meta name="twitter:[^"]*" content="[^"]*" \/>/g, '')
  .replace(
    /<meta name="description" content="[^"]*" \/>/,
    '<meta name="description" content="Testa Fastighetssystem live: local-first fastighetsförvaltning med Fastighetshjälpen, en lokal AI-kärna som tolkar felanmälningar, sorterar avtal och ritningar och lär sig av rättelser. Demo med påhittade data, inga cookies, ingenting sparas." />\n    <meta property="og:title" content="Fastighetssystem — Demo" />\n    <meta property="og:description" content="Local-first fastighetssystem med lokal AI-kärna. Testa demon med påhittade data — inga cookies, ingen spårning, ingenting sparas på server." />\n    <meta property="og:type" content="website" />\n    <meta property="og:url" content="https://omidos.github.io/Fastighetssystem-2.0/" />',
  )
  .replace(
    '<script type="module"',
    '<script>window.__OMNI_STANDALONE__=true;window.__FASTIGHET_DEMO__=true;</script>\n    <script type="module"',
  )
  .replace('<div id="root"></div>', `<div id="root"></div>${presentation}`);

mkdirSync(docsDir, { recursive: true });
rmSync(path.join(docsDir, 'demo-assets'), { recursive: true, force: true });
cpSync(path.join(outDir, 'demo-assets'), path.join(docsDir, 'demo-assets'), { recursive: true });
cpSync(path.join(outDir, 'icon.svg'), path.join(docsDir, 'icon.svg'));
rmSync(path.join(docsDir, 'screenshots'), { recursive: true, force: true });
cpSync(path.join(root, 'public', 'screenshots'), path.join(docsDir, 'screenshots'), { recursive: true });
rmSync(path.join(docsDir, 'licenses'), { recursive: true, force: true });
cpSync(path.join(outDir, 'licenses'), path.join(docsDir, 'licenses'), { recursive: true });
writeFileSync(path.join(docsDir, 'index.html'), html);

let total = statSync(path.join(docsDir, 'index.html')).size;
let largest = 0;
for (const name of readdirSync(path.join(docsDir, 'demo-assets'))) {
  const size = statSync(path.join(docsDir, 'demo-assets', name)).size;
  total += size;
  largest = Math.max(largest, size);
}
console.log(
  `Demo för GitHub Pages byggd i docs/ (${(total / 1024 / 1024).toFixed(1)} MB totalt, ` +
    `största fil ${(largest / 1024).toFixed(0)} kB)`,
);
