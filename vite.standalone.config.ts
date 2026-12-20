import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/**
 * Dedicated Vite configuration for building Omni Fastighetssystem (Fastighetssystem)
 * as a single-file IIFE bundle (no ES modules, no Service Worker, CSS inlined)
 * so the assembled .html runs directly via file:// in Chrome and Edge.
 */
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, '.'),
    },
  },
  define: {
    __FASTIGHET_DEMO_BUILD__: false,
    __FASTIGHET_BUILD__: JSON.stringify({
      version: typeof pkg.version === 'string' ? pkg.version : 'okänd',
      revision: '',
      channel: '',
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
