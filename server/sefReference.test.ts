import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { importSefReference, readSefReference, withSefReference } from './sefReference.ts';
import type { BoundaryRule } from '../src/types/index.ts';

let root: string;
const original = Buffer.from('%PDF-1.4\n% synthetic test fixture\n%%EOF\n');
const makePackage = () => ({
  format: 'fastighet-sef-reference-v1', title: 'Prov.pdf', pdf: original.toString('base64'),
  rows: [{ area: 'Provkomponent', section: 'Provavsnitt', responsible: 'Verksamheten', sourcePage: 1, note: 'Tills bekräftat.' }],
});
const legacy: BoundaryRule[] = [
  { id: 'legacy', propertyId: 'global-sef', area: 'Gammal regel', responsible: 'Oklart', updatedAt: '' },
  { id: 'property', propertyId: 'p-123', area: 'Eget avtal', responsible: 'Verksamheten', updatedAt: '' },
];
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'fastighet-sef-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('SEF reference package', () => {
  it('only replaces the displayed standard, preserves property rules, and keeps exact original bytes', () => {
    expect(withSefReference(root, legacy)).toEqual(legacy);
    expect(importSefReference(root, makePackage())).toEqual({count: 1, alreadyImported: false});
    expect(importSefReference(root, makePackage())).toEqual({count: 1, alreadyImported: true});
    expect(Buffer.from(readSefReference(root)!.pdf, 'base64')).toEqual(original);
    expect(withSefReference(root, legacy)).toMatchObject([
      legacy[1], {propertyId: 'global-sef', area: 'Provkomponent', sourceDocumentId: 'sef-reference-pdf', sourcePage: 1},
    ]);
  });
  it('rejects invalid PDFs, forged scope and duplicate rows, and never overwrites a different reference', () => {
    const input = makePackage();
    expect(() => importSefReference(root, {...input, pdf: Buffer.from('not pdf').toString('base64')})).toThrow();
    expect(() => importSefReference(root, {...input, rows: [input.rows[0], input.rows[0]]})).toThrow();
    expect(readSefReference(root)).toBeUndefined();
    importSefReference(root, {...input, rows: [{...input.rows[0], propertyId: 'p-123'}]});
    expect(withSefReference(root, [])[0].propertyId).toBe('global-sef');
    expect(() => importSefReference(root, {...input, title: 'Annan.pdf'})).toThrow('inte skrivits över');
    expect(readSefReference(root)?.title).toBe('Prov.pdf');
  });
});
