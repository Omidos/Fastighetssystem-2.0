import { describe, expect, it } from 'vitest';
import {
  buildJsonGraph,
  collectCollapsibleIdsAtDepth,
  exportGraphToSvg,
  formatJsonString,
  minifyJsonString,
  parseJsonWithLocation,
  searchGraphNodes,
} from '../src/utils/jsonGraphEngine.ts';

describe('JSON-graf motor (JSON Crack-modul)', () => {
  it('parsar giltig JSON och rapporterar radnummer vid syntaxfel', () => {
    const ok = parseJsonWithLocation('{"a": 1, "b": "Exempelstaden"}');
    expect(ok.ok).toBe(true);
    if (ok.ok) expect((ok.value as Record<string, unknown>).b).toBe('Exempelstaden');

    const bad = parseJsonWithLocation('{\n  "a": 1,\n  "b": \n}');
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.message.length).toBeGreaterThan(0);
    }
  });

  it('formaterar och minifierar JSON utan att tappa data', () => {
    const raw = '{"lokal":"Kvarteret 1","yta":420}';
    const formatted = formatJsonString(raw, 2);
    expect(formatted).toContain('\n  "lokal": "Kvarteret 1"');
    const minified = minifyJsonString(formatted || '');
    expect(minified).toBe(raw);
    expect(formatJsonString('{trasig')).toBeNull();
  });

  it('bygger noder, kanter och koordinater för både horisontell och vertikal layout', () => {
    const sample = {
      meta: { version: '2.13.0', count: 2 },
      properties: [
        { id: 'p1', name: 'Boende Norr', active: true },
        { id: 'p2', name: 'Boende Söder', active: false },
      ],
    };

    const right = buildJsonGraph(sample, { direction: 'RIGHT' });
    expect(right.nodes.length).toBe(5); // root, meta, properties[], p1, p2
    expect(right.edges.length).toBe(4);
    expect(right.width).toBeGreaterThan(300);
    expect(right.height).toBeGreaterThan(150);

    const down = buildJsonGraph(sample, { direction: 'DOWN' });
    expect(down.nodes.length).toBe(5);
    expect(down.edges.length).toBe(4);
  });

  it('stöder hopfällning av grenar och sökning på nycklar, värden och JSONPath', () => {
    const sample = {
      properties: [
        { id: 'p1', name: 'Solbacken', kstl: '45120' },
        { id: 'p2', name: 'Lindängen', kstl: '45999' },
      ],
    };

    const expanded = buildJsonGraph(sample);
    const matches = searchGraphNodes(expanded.nodes, '45999');
    expect(matches).toEqual(['$.properties[1]']);

    const toCollapse = collectCollapsibleIdsAtDepth(expanded.nodes, 1);
    expect(toCollapse.has('$.properties')).toBe(true);

    const collapsed = buildJsonGraph(sample, { collapsedIds: toCollapse });
    expect(collapsed.nodes.length).toBe(2); // root + collapsed properties node
    expect(collapsed.edges.length).toBe(1);
  });

  it('exporterar giltig och XML-säker SVG från grafen', () => {
    const layout = buildJsonGraph({ titel: 'Ärende <1> & "test"', antal: 3 });
    const svg = exportGraphToSvg(layout, 'RIGHT', {
      bg: '#ffffff',
      surface: '#ffffff',
      headerBg: '#f3f5f7',
      border: '#cbd5e1',
      ink: '#0f172a',
      muted: '#475569',
      accent: '#15803d',
      edge: '#94a3b8',
    });
    expect(svg).toContain('<svg xmlns="http://www.w3.org/2000/svg"');
    expect(svg).toContain('&lt;1&gt; &amp; &quot;test&quot;');
  });
});
