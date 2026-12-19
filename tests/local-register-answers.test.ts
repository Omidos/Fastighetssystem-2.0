import { describe, expect, it, vi } from 'vitest';
import type { AppUser, Property } from '../src/types/index.ts';
import { answerRegisterCount, parseRegisterCountQuestion, type RegisterLoaders } from '../src/utils/localRegisterAnswers.ts';
import { buildConciseKnowledgeAnswer, linkedDocumentSearchHits } from '../src/utils/localKnowledgeBase.ts';
import { windowsFolderPickerArgs } from '../server/sqlite/nativeFolderPicker.ts';

const user = {id:'test',name:'Fiktiv Admin',role:'admin',active:true} as AppUser;
const property = (id:string,archived=false)=>({id,name:'Fiktiv lokal '+id,archived}) as Property;
const loaders = (): RegisterLoaders => ({
  getProperties:vi.fn(async()=>[property('a'),property('b'),property('a'),property('arkiv',true)]),
  getOccupancies:vi.fn(async()=>[]),getProjects:vi.fn(async()=>[]),
  getWorkOrders:vi.fn(async()=>[]),getSuppliers:vi.fn(async()=>[]),
});
describe('lokal AI räknar behöriga registerposter, inte sökträffar',()=>{
  it('besvarar exakt användarens korta antalfråga från lokalregistret',async()=>{
    const api=loaders();
    const result=await answerRegisterCount(parseRegisterCountQuestion('Hur många lokaler har vi? Svara kort')!,user,api);
    expect(result.answer).toBe('Det finns 2 aktiva lokaler.');
    expect(result.evidence?.ids).toEqual(['a','b']);
    expect(api.getProperties).toHaveBeenCalledOnce();
    expect(api.getProjects).not.toHaveBeenCalled();
  });
  it('räknar arkiverade enbart när de uttryckligen efterfrågas',async()=>{
    expect((await answerRegisterCount(parseRegisterCountQuestion('Hur många arkiverade lokaler finns det?')!,user,loaders())).answer).toBe('Det finns 1 arkiverad lokal.');
    expect((await answerRegisterCount(parseRegisterCountQuestion('Antal lokaler inklusive arkiverade')!,user,loaders())).evidence?.ids).toHaveLength(3);
  });
  it('gissar inte vid geografiska filter eller ett register som inte svarar',async()=>{
    expect(parseRegisterCountQuestion('Hur många lokaler i Exempelstaden?')).toBe('unsupported');
    const api=loaders();api.getProperties=vi.fn(async()=>{throw Error('offline')});
    expect((await answerRegisterCount(parseRegisterCountQuestion('Hur många lokaler har vi?')!,user,api)).answer).toContain('inte ge ett säkert antal');
    const denied=loaders(); const result=await answerRegisterCount(parseRegisterCountQuestion('Hur många projekt har vi?')!,{...user,role:'janitor'},denied);
    expect(result.answer).toContain('inte behörighet');expect(denied.getProjects).not.toHaveBeenCalled();
  });
  it('visar inte dokumenthash eller råa utdrag som svar på en fråga',()=>{
    const hits=linkedDocumentSearchHits([{fileId:'fiction',hash:'abc123',name:'Fiktivt dokument',propertyId:'p',category:'övrigt',excerpt:'Orelaterad dokumenttext'}]);
    const answer=buildConciseKnowledgeAnswer('Vad är svaret?',hits);
    expect(answer).not.toContain('abc123');expect(answer).not.toContain('Orelaterad dokumenttext');
    expect(answer).toContain('inget säkert svar');
  });
  it('Windows får en kodad dialog med topmost-ägare, inte en dold oägd dialog',()=>{
    const args=windowsFolderPickerArgs(); const script=Buffer.from(args.at(-1)!,'base64').toString('utf16le');
    expect(args).toContain('-STA'); expect(script).toContain('$owner.TopMost = $true');expect(script).toContain('$d.ShowDialog($owner)');
  });
});
