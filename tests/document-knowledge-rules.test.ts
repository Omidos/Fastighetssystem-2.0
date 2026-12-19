import { describe, expect, it } from 'vitest';
import { inferApprovedFolderRule, proposeDocumentMetadata } from '../src/utils/documentKnowledge.ts';
import { LocalKnowledge, hashContent } from '../server/sqlite/localKnowledge.ts';
import { linkedDocumentSearchHits, buildInstantRagAnswer } from '../src/utils/localKnowledgeBase.ts';

describe('lokala kunskapsregler, endast fiktiva källor',()=>{
  it('återanvänder endast samstämmiga tidigare godkända mappkopplingar',()=>{
    const files = ['a.txt','b.txt'].map(fileName=>({fileName,relativePath:'fiktivt/'+fileName,folder:'avtal',entityId:'p'}));
    expect(inferApprovedFolderRule('fiktivt/c.txt',files)?.category).toBe('avtal');
    expect(inferApprovedFolderRule('fiktivt/c.txt',[...files,{...files[0],fileName:'x.txt',relativePath:'fiktivt/x.txt',entityId:'other'}])).toBeNull();
    expect(inferApprovedFolderRule('fiktivt/c.txt',files.slice(0,1))).toMatchObject({propertyId:'p',category:undefined});
  });
  it('visar metadata enbart när källor matchar',()=>{
    const proposal = proposeDocumentMetadata({fileName:'serviceavtal.txt',category:'avtal',extractedText:'Fiktiv Leverantör 2027-01-03',suppliers:['Fiktiv Leverantör','Annan'],projects:['Okänt projekt']});
    expect(proposal.type).toBe('Serviceavtal');
    expect(proposal.dates).toEqual(['2027-01-03']);
    expect(proposal.suppliers).toEqual(['Fiktiv Leverantör']);
    expect(proposal.projects).toEqual([]);
  });
  it('bevarar källans exakta version och tar bort försvunna länkar',()=>{
    const idx = new LocalKnowledge(':memory:');
    try {
      const row = {fileId:'fiction',hash:hashContent('v1'),name:'Fiktivt avtal',propertyId:'p',category:'avtal',text:'Fiktiv ventilation',versionKey:'1'};
      idx.put(row);
      expect(idx.versions().get('fiction')?.versionKey).toBe('1');
      expect(buildInstantRagAnswer('ventilation',linkedDocumentSearchHits(idx.search('ventilation')))).toContain(row.hash);
      idx.prune(new Set());
      expect(idx.search('ventilation')).toEqual([]);
      expect(idx.versions().size).toBe(0);
    } finally {idx.close();}
  });
});
