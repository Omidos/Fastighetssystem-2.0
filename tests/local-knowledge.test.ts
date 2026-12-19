import { describe, expect, it } from 'vitest';
import { LocalKnowledge, hashContent } from '../server/sqlite/localKnowledge.ts';

describe('lokal kunskapsbank med fiktiva dokument', () => {
  it('söker källtext, ersätter en ändrad version och tolererar FTS-syntax i frågor', () => {
    const index = new LocalKnowledge(':memory:');
    try {
      const row = { fileId: 'fiction', hash: hashContent('v1'), name: 'Fiktivt avtal', propertyId: 'property-fiction', category: 'avtal', text: 'Ventilation och översyn.' };
      index.put(row);
      expect(index.search('ventilation')[0]).toMatchObject({ fileId: row.fileId, hash: row.hash });
      expect(index.search('översyn')).toHaveLength(1);
      expect(index.search('" OR *')).toEqual([]);
      index.put({ ...row, hash: hashContent('v2'), text: 'Ny text om hiss.' });
      expect(index.search('ventilation')).toEqual([]);
      expect(index.search('hiss')[0].hash).toBe(hashContent('v2'));
    } finally { index.close(); }
  });
  it('håller användarens index separat', () => {
    const a = new LocalKnowledge(':memory:');
    const b = new LocalKnowledge(':memory:');
    try {
      a.put({ fileId: 'fake', hash: hashContent('x'), name: 'Fiktiv', propertyId: 'p', category: 'avtal', text: 'Fiktiv sökterm.' });
      expect(b.search('sökterm')).toEqual([]);
    } finally { a.close(); b.close(); }
  });
});

import { linkedDocumentSearchHits, verifiedModelExcerpts } from '../src/utils/localKnowledgeBase.ts';
describe('verifiering av lokalt modellsvar', () => {
  it('godtar endast ordagranna utdrag från rätt källa', () => {
    const hits = linkedDocumentSearchHits([{fileId:'fake',hash:'a'.repeat(64),name:'Fiktivt brandskydd',propertyId:'p',category:'avtal',excerpt:'Kontroll av brandlarm'}]);
    expect(verifiedModelExcerpts('Kontroll av brandlarm [Källa 1]',hits)).not.toBeNull();
    expect(verifiedModelExcerpts('Brandlarmet är godkänt [Källa 1]',hits)).toBeNull();
    expect(verifiedModelExcerpts('Kontroll av brandlarm [Källa 2]',hits)).toBeNull();
  });
});
