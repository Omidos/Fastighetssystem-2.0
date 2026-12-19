import { describe, expect, it } from 'vitest';
import type { BackupBundle } from '../src/types/index.ts';
import { mergeBackups, mergeBundles, mergeById } from '../src/utils/vaultMerge.ts';

const bundle = (data: Record<string, unknown>): BackupBundle =>
  ({ version: 3, exportedAt: '', app: 'x', counts: { properties: 0 }, data }) as unknown as BackupBundle;

const p = (id: string, area: number) => ({ id, name: id, area });

describe('mergeById', () => {
  const base = [p('a', 1), p('b', 1), p('c', 1)];

  it('behåller båda när två ändrar olika poster', () => {
    const mine = [p('a', 2), p('b', 1), p('c', 1)];
    const theirs = [p('a', 1), p('b', 3), p('c', 1)];
    expect(mergeById(base, mine, theirs)).toEqual([p('a', 2), p('b', 3), p('c', 1)]);
  });

  it('egen ändring vinner när båda ändrat samma post', () => {
    const mine = [p('a', 2), p('b', 1), p('c', 1)];
    const theirs = [p('a', 9), p('b', 1), p('c', 1)];
    expect(mergeById(base, mine, theirs)[0]).toEqual(p('a', 2));
  });

  it('tar med nya poster från båda', () => {
    const mine = [...base, p('m', 1)];
    const theirs = [...base, p('t', 1)];
    expect(mergeById(base, mine, theirs).map((x) => x.id)).toEqual(['a', 'b', 'c', 't', 'm']);
  });

  it('respekterar borttagning från båda håll', () => {
    const mine = [p('a', 1), p('c', 1)]; // jag tog bort b
    const theirs = [p('a', 1), p('b', 1)]; // de tog bort c
    expect(mergeById(base, mine, theirs).map((x) => x.id)).toEqual(['a']);
  });

  it('återskapar inte en post som jag ändrade men de tog bort, tvärtom behålls min ändring', () => {
    const mine = [p('a', 5), p('b', 1), p('c', 1)];
    const theirs = [p('b', 1), p('c', 1)];
    expect(mergeById(base, mine, theirs).find((x) => x.id === 'a')).toEqual(p('a', 5));
  });
});

describe('mergeBundles', () => {
  it('slår ihop listor per post och övriga fält efter vem som ändrat', () => {
    const base = bundle({ properties: [p('a', 1), p('b', 1)], moduleConfig: { modules: { map: false } } });
    const mine = bundle({ properties: [p('a', 2), p('b', 1)], moduleConfig: { modules: { map: false } } });
    const theirs = bundle({ properties: [p('a', 1), p('b', 3)], moduleConfig: { modules: { map: true } } });
    const out = mergeBundles(base, mine, theirs);
    expect(out.data.properties).toEqual([p('a', 2), p('b', 3)]);
    expect((out.data as Record<string, unknown>).moduleConfig).toEqual({ modules: { map: true } });
    expect(out.counts.properties).toBe(2);
  });

  it('tar med listor som bara finns hos den andra', () => {
    const base = bundle({ properties: [] });
    const mine = bundle({ properties: [] });
    const theirs = bundle({ properties: [], occupancies: [{ id: 'o1' }] });
    expect((mergeBundles(base, mine, theirs).data as Record<string, unknown>).occupancies).toEqual([{ id: 'o1' }]);
  });
});

describe('mergeBackups', () => {
  it('unionen, nyast först, högst max', () => {
    const e = (id: string, at: string) => ({ id, at, reason: '', bundle: bundle({}) });
    const out = mergeBackups([e('1', '2026-01-01'), e('3', '2026-01-03')], [e('2', '2026-01-02'), e('1', '2026-01-01')], 2);
    expect(out.map((x) => x.id)).toEqual(['3', '2']);
  });
});
