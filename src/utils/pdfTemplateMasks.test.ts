import { describe, expect, it } from 'vitest';
import { readPdfTemplateMasks, storePdfTemplateMasks } from './pdfTemplateMasks.ts';

function fakeStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}
const pages = [{ width: 595, height: 842 }];
const masks = { 0: [{ x: 0.1, y: 0.2, width: 0.3, height: 0.1 }] };

describe('local PDF template correction storage', () => {
  it('only reapplies exact property, user, slot and page spec', () => {
    const storage = fakeStorage();
    expect(storePdfTemplateMasks(storage, 'user', 'property', 1, pages, masks)).toBe(true);
    expect(readPdfTemplateMasks(storage, 'user', 'property', 1, pages)).toEqual(masks);
    expect(readPdfTemplateMasks(storage, 'other', 'property', 1, pages)).toBeUndefined();
    expect(readPdfTemplateMasks(storage, 'user', 'other', 1, pages)).toBeUndefined();
    expect(readPdfTemplateMasks(storage, 'user', 'property', 2, pages)).toBeUndefined();
    expect(readPdfTemplateMasks(storage, 'user', 'property', 1, [{ width: 842, height: 595 }])).toBeUndefined();
    expect(readPdfTemplateMasks(storage, 'user', 'property', 1, [...pages, ...pages])).toBeUndefined();
  });

  it('projects only geometry even if inputs carry source text or names', () => {
    const storage = fakeStorage();
    const annotatedPages = [{ ...pages[0], text: 'synthetic-personal-number', filename: 'confidential.pdf' }];
    const annotatedMasks = { 0: [{ ...masks[0][0], text: 'synthetic-personal-number' }] };
    expect(storePdfTemplateMasks(storage, 'user', 'property', 1, annotatedPages, annotatedMasks)).toBe(true);
    expect([...storage.values.values()]).toEqual([JSON.stringify({ pages, masks })]);
  });

  it('rejects invalid geometry and gracefully forgets an approved empty rule', () => {
    const storage = fakeStorage();
    expect(storePdfTemplateMasks(storage, 'user', 'property', 1, pages, { 0: [{ ...masks[0][0], x: 1 }] })).toBe(false);
    expect(storePdfTemplateMasks(storage, 'user', 'property', 1, pages, { 1: masks[0] })).toBe(false);
    expect(storePdfTemplateMasks(storage, 'user', 'property', 1, pages, masks)).toBe(true);
    expect(storePdfTemplateMasks(storage, 'user', 'property', 1, pages, {})).toBe(true);
    expect(readPdfTemplateMasks(storage, 'user', 'property', 1, pages)).toBeUndefined();
  });
});
