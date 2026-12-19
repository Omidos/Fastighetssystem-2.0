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
const presentation = `
    <footer lang="sv" style="max-width:56rem;margin:0 auto;padding:2rem 1.25rem 3rem;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;color:#0f172a;line-height:1.6">
      <h1 style="font-size:1.5rem;margin:0 0 .5rem">Fastighetssystem — demo</h1>
      <p>Fastighetssystem är ett local-first verksamhetsstöd för
      fastighetsförvaltning: register, felanmälan med intern prioritering,
      komponentregister och underhållsplan, dokument- och mappimport samt
      Hustomten, en lokal AI-kärna som tolkar svensk text, föreslår
      kategori och åtgärd och lär sig av personalens rättelser — helt utan
      molntjänst. Systemet passar förvaltare och lokalsamordnare som vill
      äga sin data och kunna migrera den fritt.</p>
      <p>Det här är en demo med <strong>påhittade exempeldata</strong> som
      du kan testa direkt i webbläsaren ovan. Källkoden finns på
      <a href="https://github.com/Omidos/Fastighetssystem-2.0">GitHub</a>.</p>
      <ol style="list-style:none;padding:0;margin:1.5rem 0;display:grid;gap:.75rem">
        <li style="background:#0b1f3a;color:#fff;border-radius:.75rem;padding:1rem 1.25rem">
          <strong>1 · LÄS</strong> — Läs kort om systemet och Hustomten här
          nedan, så vet du vad du testar.</li>
        <li style="background:#0b1f3a;color:#fff;border-radius:.75rem;padding:1rem 1.25rem">
          <strong>2 · TESTA</strong> — Skriv en felanmälan med egna ord,
          prioritera internt i triage-kön, granska komponenternas
          underhållsplan och sortera påhittade avtal och ritningar.</li>
        <li style="background:#0b1f3a;color:#fff;border-radius:.75rem;padding:1rem 1.25rem">
          <strong>3 · BYGG VIDARE</strong> — Hämta koden på GitHub, kör den
          lokalt med en startfil för Windows eller Linux och hjälp till
          att förbättra systemet.</li>
      </ol>
      <h2 style="font-size:1.1rem;margin:1.5rem 0 .5rem">Integritet i demon</h2>
      <p>Demon sätter <strong>inga cookies</strong>, använder ingen
      spårning eller analys och laddar inga externa skript eller typsnitt.
      Ingenting du skriver skickas till eller sparas på någon server —
      allt lever bara i din webbläsares minne och försvinner när du
      stänger fliken. Öppnar du kartvyn hämtas kartbilder från
      OpenStreetMap/ArcGIS först då. Lägg aldrig in riktiga
      personuppgifter i demon. Läs mer i
      <a href="https://github.com/Omidos/Fastighetssystem-2.0/blob/main/docs/GDPR.md">GDPR-dokumentationen</a>.</p>
      <p>Tack till Jesper för inspiration till projektkartan:
      <a href="https://youtu.be/jlyuf_F2pZk" rel="noopener noreferrer">youtu.be/jlyuf_F2pZk</a></p>
    </footer>
    <noscript><p style="text-align:center;font-family:system-ui,sans-serif">Demon kräver JavaScript. Källkoden finns på GitHub: Omidos/Fastighetssystem-2.0.</p></noscript>`;
html = html
  .replace('<title>Fastighetssystem</title>', '<title>Fastighetssystem — Demo (påhittade data)</title>')
  .replace(/\s*<meta property="og:[^"]*" content="[^"]*" \/>/g, '')
  .replace(/\s*<meta name="twitter:[^"]*" content="[^"]*" \/>/g, '')
  .replace(
    /<meta name="description" content="[^"]*" \/>/,
    '<meta name="description" content="Testa Fastighetssystem live: local-first fastighetsförvaltning med Hustomten, en lokal AI-kärna som tolkar felanmälningar, sorterar avtal och ritningar och lär sig av rättelser. Demo med påhittade data, inga cookies, ingenting sparas." />\n    <meta property="og:title" content="Fastighetssystem — Demo" />\n    <meta property="og:description" content="Local-first fastighetssystem med lokal AI-kärna. Testa demon med påhittade data — inga cookies, ingen spårning, ingenting sparas på server." />\n    <meta property="og:type" content="website" />\n    <meta property="og:url" content="https://omidos.github.io/Fastighetssystem-2.0/" />',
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
