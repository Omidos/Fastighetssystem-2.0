import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function extractEffectCalls(source: string): Array<{ line: number; block: string }> {
  const results: Array<{ line: number; block: string }> = [];
  const lines = source.split('\n');
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const match = /\b(useEffect|useLayoutEffect)\s*\(/.exec(lines[i]);
    if (match) {
      const open = source.indexOf('(', offset + match.index);
      let depth = 0;
      let j = open;
      let inStr: string | null = null;
      let inComment: 'line' | 'block' | null = null;
      for (; j < source.length; j++) {
        const c = source[j];
        const n = source[j + 1];
        if (inComment === 'line') {
          if (c === '\n') inComment = null;
          continue;
        }
        if (inComment === 'block') {
          if (c === '*' && n === '/') {
            inComment = null;
            j++;
          }
          continue;
        }
        if (inStr) {
          if (c === '\\') {
            j++;
            continue;
          }
          if (c === inStr) inStr = null;
          continue;
        }
        if (c === '/' && n === '/') {
          inComment = 'line';
          j++;
          continue;
        }
        if (c === '/' && n === '*') {
          inComment = 'block';
          j++;
          continue;
        }
        if (c === '"' || c === "'" || c === '`') {
          inStr = c;
          continue;
        }
        if (c === '(') depth++;
        else if (c === ')') {
          depth--;
          if (depth === 0) break;
        }
      }
      results.push({ line: i + 1, block: source.slice(open, j + 1) });
    }
    offset += lines[i].length + 1;
  }

  return results;
}

describe('React effect stability and render-loop guards', () => {
  it('ensures every useEffect and useLayoutEffect in src/ declares a dependency array', () => {
    const root = path.resolve(process.cwd(), 'src');
    const missing: string[] = [];

    for (const file of listSourceFiles(root)) {
      const source = fs.readFileSync(file, 'utf8');
      for (const call of extractEffectCalls(source)) {
        if (!/,\s*\[[\s\S]*\]\s*\)$/.test(call.block)) {
          missing.push(`${path.relative(process.cwd(), file)}:${call.line}`);
        }
      }
    }

    expect(missing).toEqual([]);
  });

  it('guards FaultReportForm against default-array identity loops when initialPropertyId is set', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/FaultReportForm.tsx'),
      'utf8'
    );
    expect(src).toContain('properties = EMPTY_PROPERTIES');
    expect(src).toContain('occupancies = EMPTY_OCCUPANCIES');
    expect(src).toContain('if (prev.adress === addr && prev.verksamhet === nextVerksamhet) return prev;');
  });

  it('keys UniversalDocumentPreviewModal loader on primitive/identity fields instead of the doc object wrapper', () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/UniversalDocumentPreviewModal.tsx'),
      'utf8'
    );
    expect(src).toContain('[hasDoc, docUrl, docDataUrl, docBlob, docFileName, docMimeType, docTitle]');
    expect(src).not.toContain('}, [doc]);');
  });

  it('keeps GlobalSearchModal, PropertyMapView, and DatabaseTableToolView free of unstable callback/state reload deps', () => {
    const searchSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/GlobalSearchModal.tsx'),
      'utf8'
    );
    expect(searchSrc).toContain('const onCloseRef = useRef(onClose);');
    expect(searchSrc).not.toContain('}, [isOpen, onClose]);');

    const mapSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/PropertyMapView.tsx'),
      'utf8'
    );
    expect(mapSrc).toContain('const onUpdatePropertyCoordsRef = useRef(onUpdatePropertyCoords);');
    expect(mapSrc).not.toContain('[onUpdatePropertyCoords]');

    const dbToolSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/DatabaseTableToolView.tsx'),
      'utf8'
    );
    expect(dbToolSrc).toContain('setSelectedTable((prev) =>');
    expect(dbToolSrc).not.toContain('}, [selectedTable]);');
  });

  it('guards position state updates in StandardExportButton and PersonPicker with shallow equality checks', () => {
    const exportSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/StandardExportButton.tsx'),
      'utf8'
    );
    expect(exportSrc).toContain('prev.top === top &&');

    const pickerSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/PersonPicker.tsx'),
      'utf8'
    );
    expect(pickerSrc).toContain('prev.top === rect.top &&');
  });

  it('keeps AdminHealthStrip free of unstable callback dependencies in checkUpdates effect', () => {
    const stripSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/AdminHealthStrip.tsx'),
      'utf8'
    );
    expect(stripSrc).toContain('const onUpdateSummaryChangeRef = useRef(onUpdateSummaryChange);');
    expect(stripSrc).not.toContain('[authMode, fallbackVersion, onUpdateSummaryChange]');
  });

  it('guards ImportExportHub, OneDriveSyncControl, and DatabaseTableToolView against unstable identity loops', () => {
    const importExportSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/ImportExportHub.tsx'),
      'utf8'
    );
    expect(importExportSrc).toContain('occupancies = EMPTY_OCCUPANCIES');
    expect(importExportSrc).not.toContain('occupancies = [],');

    const oneDriveSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/OneDriveSyncControl.tsx'),
      'utf8'
    );
    expect(oneDriveSrc).toContain('const onOpenChangeRef = useRef(onOpenChange);');
    expect(oneDriveSrc).not.toContain('[isControlled, onOpenChange]');


    const dbToolSrc = fs.readFileSync(
      path.resolve(process.cwd(), 'src/components/DatabaseTableToolView.tsx'),
      'utf8'
    );
    expect(dbToolSrc).toContain('[visibleTabsKey]');
  });

  it('forbids inline [] or {} default component parameters from appearing in useEffect, useLayoutEffect, or useCallback dependency arrays', () => {
    const root = path.resolve(process.cwd(), 'src');
    const offenders: string[] = [];

    for (const file of listSourceFiles(root)) {
      const source = fs.readFileSync(file, 'utf8');
      const lines = source.split('\n');
      const inlineDefaults: Array<{ name: string; line: number }> = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (/^\s*(const|let|var|export|return)\b/.test(line) || /useState/.test(line)) continue;
        const m = /\b([A-Za-z_]\w*)\s*=\s*(\[\]|\{\})(?=\s*[,})])/.exec(line);
        if (m) inlineDefaults.push({ name: m[1], line: i + 1 });
      }
      if (inlineDefaults.length === 0) continue;

      const hookDepMatches = [
        ...source.matchAll(/\b(?:useEffect|useLayoutEffect|useCallback)\s*\([\s\S]*?,\s*\[([\s\S]*?)\]\s*\)/g),
      ];
      for (const def of inlineDefaults) {
        const re = new RegExp(`\\b${def.name}\\b`);
        if (hookDepMatches.some((hm) => re.test(hm[1]))) {
          offenders.push(`${path.relative(process.cwd(), file)}:${def.line} (${def.name})`);
        }
      }
    }

    expect(offenders).toEqual([]);
  });
});
