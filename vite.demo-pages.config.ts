import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const root = import.meta.dirname;
const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));

function demoStubs(): Plugin {
  const OCR_STUB = '\0demo-ocr-stub';
  const URL_STUB = '\0demo-url-stub';
  return {
    name: 'fastighet-demo-stubs',
    enforce: 'pre',
    resolveId(source) {
      if (source.includes('localPdfOcr')) return OCR_STUB;
      if (source.includes('pdf.worker') || source.includes('lamejs') || source.includes('tesseract')) return URL_STUB;
      return null;
    },
    load(id) {
      if (id === OCR_STUB) return `export function makeLocalPdfOcr(){return{async scan(){throw new Error('OCR av skannade dokument är avstängt i den publika demon. I den riktiga installationen körs OCR helt lokalt.');},close(){}};}`;
      if (id === URL_STUB) return `export default '';`;
      return null;
    },
  };
}

export default defineConfig({
  root,
  base: './',
  plugins: [demoStubs(), react(), tailwindcss()],
  resolve: { alias: { '@': root } },
  define: {
    __FASTIGHET_DEMO_BUILD__: true,
    __FASTIGHET_BUILD__: JSON.stringify({ version: pkg.version, revision: '', channel: 'demo', changedAt: '' }),
  },
  build: {
    outDir: 'dist-demo-pages',
    assetsDir: 'demo-assets',
    emptyOutDir: true,
    sourcemap: false,
    target: 'es2020',
    assetsInlineLimit: 4096,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            const m = id.match(/node_modules\/((?:@[^/]+\/)?[^/]+)/);
            const name = (m ? m[1] : 'vendor').replace('@', '').replace('/', '-');
            return `vendor-${name}`;
          }
          if (id.includes('/src/components/')) {
            const base = path.basename(id).replace(/\.[^.]+$/, '');
            return `comp-${base.slice(0,2).toLowerCase()}`;
          }
          if (id.includes('/src/utils/')) return `utils-${path.basename(id).charAt(0).toLowerCase()}`;
          if (id.includes('/src/services/')) return `services-${path.basename(id).charAt(0).toLowerCase()}`;
          return undefined;
        },
      },
    },
  },
});
