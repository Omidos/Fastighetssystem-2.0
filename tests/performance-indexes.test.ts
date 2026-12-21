import { expect, it } from 'vitest';
import { indexPropertyStats } from '../src/utils/propertyStats.ts';
import { documentParent, indexNewFileRules, inferApprovedFolderRule } from '../src/utils/documentKnowledge.ts';

it('keeps installation order, skips retired items and counts only unarchived projects', () => {
  const items = [
    { propertyId: 'a', status: 'Ur drift' },
    { propertyId: 'a', status: 'Utbytt' },
    { propertyId: 'a', status: 'Avvecklad' },
    { propertyId: 'a', status: 'Aktiv' },
    { propertyId: 'missing', status: 'Aktiv' },
  ] as const;
  const stats = indexPropertyStats([{ id: 'a' }, { id: 'b' }], [
    { propertyId: 'a' }, { propertyId: 'a', archived: true }, { propertyId: 'missing' },
  ], items);
  expect([...stats]).toEqual([
    ['a', { projectCount: 1, inst: [items[0], items[3]] }],
    ['b', { projectCount: 0, inst: [] }],
  ]);
});

it('matches individual suggestions for new paths and keeps mixed properties ambiguous', () => {
  const link = (relativePath: string, entityId = 'a', folder = 'Avtal') =>
    ({ relativePath, entityId, folder, fileName: relativePath.split('/').pop()! });
  const links = [
    ...Array.from({ length: 7 }, (_, i) => link('folder/' + i)),
    link('mixed/a'), link('mixed/b', 'b'), link('root'),
    link('categories/a'), link('categories/b', 'a', 'Övrigt'), link('one/a'),
  ];
  const rules = indexNewFileRules(links.values());
  for (const path of ['folder\\new', 'mixed/new', 'new', 'categories/new', 'one/new', 'empty/new']) {
    expect(rules.get(documentParent(path)) ?? null).toEqual(inferApprovedFolderRule(path, links));
  }
  expect(rules.get('folder')?.evidence).toEqual(['0', '1', '2', '3', '4']);
  expect(rules.has('mixed')).toBe(false);
  expect(rules.get('categories')?.category).toBeUndefined();
  expect(inferApprovedFolderRule('one/a', links)).toBeNull();
});
