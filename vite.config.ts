import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

function readGit(...args: string[]) {
  try {
    return execFileSync('git', args, {
      cwd: import.meta.dirname, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000,
    }).trim();
  } catch {
    return '';
  }
}

function buildInfo() {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  const gitRoot = readGit('rev-parse', '--show-toplevel');
  const usingGit = Boolean(gitRoot) && path.relative(path.resolve(gitRoot), path.resolve(import.meta.dirname)) === '';
  const revision = process.env.FASTIGHET_BUILD_SHA || (usingGit ? readGit('rev-parse', 'HEAD') : '');
  const rawDate = process.env.FASTIGHET_BUILD_CHANGED_AT || (usingGit ? readGit('log', '-1', '--format=%cI') : '');
  const stamp = Date.parse(rawDate);
  const channel = process.env.FASTIGHET_BUILD_CHANNEL ||
    (usingGit ? readGit('describe', '--tags', '--exact-match') || readGit('branch', '--show-current') : '');
  return {
    version: typeof pkg.version === 'string' ? pkg.version : 'okänd',
    revision: /^[\da-f]{7,64}$/i.test(revision) ? revision.slice(0, 7) : '',
    channel: /^[a-z\d][a-z\d./_-]{0,80}$/i.test(channel) ? channel : '',
    changedAt: Number.isFinite(stamp) ? new Date(stamp).toISOString() : '',
  };
}

export default defineConfig(() => {
  return {
    define: { __FASTIGHET_DEMO_BUILD__: false, __FASTIGHET_BUILD__: JSON.stringify(buildInfo()) },
    worker: { format: 'es' },
    plugins: [
      react(),
      tailwindcss(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    build: {
      rollupOptions: {
        output: {
          assetFileNames(asset) {
            // Tesseract asks for the exact language filename inside a hashed directory.
            if (asset.names.includes('swe.traineddata.gz')) return 'assets/fastighet-ocr/[hash]/swe.traineddata.gz';
            return 'assets/[name]-[hash][extname]';
          },
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined;
            if (/\/node_modules\/(?:pdf-lib\/|@pdf-lib\/)/.test(id)) return 'vendor-drawing-pdf';
            if (id.includes('/jsbarcode/') || id.includes('/jszip/')) return 'vendor-staff-cards';
            if (id.includes('jspdf') || id.includes('html2canvas') || id.includes('fflate')) return 'vendor-pdf';
            if (id.includes('/xlsx/')) return 'vendor-xlsx';
            if (id.includes('/ol/')) return 'vendor-maps';
            if (id.includes('lucide-react')) return 'vendor-icons';
            if (id.includes('motion') || id.includes('framer-motion')) return 'vendor-motion';
            if (id.includes('qrcode')) return 'vendor-qr';
            if (id.includes('react-dom') || id.includes('/react/')) return 'vendor-react';
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR === 'true' ? false : undefined,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
