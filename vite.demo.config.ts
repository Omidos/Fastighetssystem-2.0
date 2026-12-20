import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig, type Plugin } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * Slim demo build for GitHub Pages.
 *
 * The full standalone build embeds the OCR engine (Tesseract WASM +
 * Swedish traineddata, ~11 MB base64) and worker scripts. The public
 * demo does not need OCR of scanned documents, so those parts are
 * replaced with light stubs that explain the limitation in Swedish.
 * Everything else (Fastighetshjälpen, registers, maintenance plan, folder
 * import of text documents, demo data) works as usual.
 */
function demoStubs(): Plugin {
  const OCR_STUB = '\0demo-ocr-stub';
  const URL_STUB = '\0demo-url-stub';
  return {
    name: 'fastighet-demo-stubs',
    enforce: 'pre',
    resolveId(source) {
      if (source.includes('localPdfOcr')) {
        return OCR_STUB;
      }
      if (
        source.includes('pdf.worker') ||
        source.includes('lamejs') ||
        source.includes('tesseract')
      ) {
        return URL_STUB;
      }
      return null;
    },
    load(id) {
      if (id === OCR_STUB) {
        return `export function makeLocalPdfOcr() {
          return {
            async scan() {
              throw new Error('OCR av skannade dokument är avstängt i den publika demon. I den riktiga installationen körs OCR helt lokalt.');
            },
            close() {},
          };
        }`;
      }
      if (id === URL_STUB) {
        return `export default '';`;
      }
      return null;
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [demoStubs(), react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  define: {
    __FASTIGHET_DEMO_BUILD__: true,
    __FASTIGHET_BUILD__: JSON.stringify({
      version: typeof pkg.version === 'string' ? pkg.version : 'okänd',
      revision: '',
      channel: 'demo',
      changedAt: '',
    }),
    'process.env.NODE_ENV': JSON.stringify('production'),
    'import.meta.env': JSON.stringify({
      MODE: 'production',
      PROD: true,
      DEV: false,
      SSR: false,
    }),
    'import.meta.url': JSON.stringify(''),
  },
  build: {
    outDir: 'dist-standalone-tmp',
    emptyOutDir: true,
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    sourcemap: false,
    target: 'es2020',
    rollupOptions: {
      input: path.resolve(import.meta.dirname, 'src/main.tsx'),
      output: {
        format: 'iife',
        name: 'OmniFastighetssystem',
        inlineDynamicImports: true,
        entryFileNames: 'bundle.js',
        assetFileNames: (assetInfo) => {
          const names = assetInfo.names || (assetInfo.name ? [assetInfo.name] : []);
          if (names.some((n) => n.endsWith('.css'))) {
            return 'bundle.css';
          }
          return 'asset-[name][extname]';
        },
      },
    },
  },
});
