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
html = html
  .replace('<title>Fastighetssystem</title>', '<title>Fastighetssystem — Demo (påhittade data)</title>')
  .replace(
    '<script type="module"',
    '<script>window.__OMNI_STANDALONE__=true;window.__FASTIGHET_DEMO__=true;</script>\n    <script type="module"',
  );

mkdirSync(docsDir, { recursive: true });
rmSync(path.join(docsDir, 'demo-assets'), { recursive: true, force: true });
cpSync(path.join(outDir, 'demo-assets'), path.join(docsDir, 'demo-assets'), { recursive: true });
cpSync(path.join(outDir, 'icon.svg'), path.join(docsDir, 'icon.svg'));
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
