import {describe,expect,it} from 'vitest';
import {blankStaffCard,buildStaffMagicardCsv,normalizeStaffPerson,parseStaffCsv,pngAt300Dpi,staffId,staffPhotoCrop} from './staffCards.ts';

describe('Fastighetssystem personal-ID data',()=>{
  it('only accepts internal identifiers and valid dates',()=>{
    expect(staffId(' fastighet012 ')).toBe('FASTIGHET012');
    for(const id of ['19900101-1234','9001011234','199001011234','../fil','+12'])expect(()=>staffId(id)).toThrow();
    expect(()=>normalizeStaffPerson({...blankStaffCard(),name:'Test',id:'A1',validUntil:'2026-02-31'})).toThrow();
  });
  it('parses quoted CSV, rejects duplicate IDs, and writes BOM with configured photo paths',()=>{
    const [person]=parseStaffCsv('\ufeffPersonal-ID;Namn;Enhet;Befattning;Giltighet\r\nFASTIGHET123;"Prov; Person";Enhet A;Roll;2027-01-01');
    expect(person).toMatchObject({name:'Prov; Person',unit:'Enhet A',validUntil:'2027-01-01'});
    expect(()=>parseStaffCsv('Personal-ID,Namn\nAB,One\nab,Two')).toThrow('flera gånger');
    const csv=buildStaffMagicardCsv([{...person,name:'=T()',photo:'data:image/jpeg;base64,aa'}],'C:\\kort\\foto');
    expect(csv.startsWith('\ufeff')).toBe(true);
    expect(csv).toContain('"\'=T()"');
    expect(csv).toContain('C:\\kort\\foto\\FASTIGHET123.jpg');
  });
  it('crops centered 3:4 without stretching at any allowed zoom',()=>{
    expect(staffPhotoCrop(1600,900,2)).toEqual({x:631.25,y:225,width:337.5,height:450});
    expect(staffPhotoCrop(600,800,1)).toEqual({x:0,y:0,width:600,height:800});
  });
  it('writes a 300 dpi physical dimensions block and does not duplicate it',()=>{
    const bytes=Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9l/uAAAAAASUVORK5CYII=','base64'));
    const output=pngAt300Dpi(bytes);
    const data=new DataView(output.buffer);
    expect(data.getUint32(37)).toBe(0x70485973);
    expect(data.getUint32(41)).toBe(11811);
    expect(data.getUint32(45)).toBe(11811);
    expect(pngAt300Dpi(output)).toEqual(output);
  });
});
