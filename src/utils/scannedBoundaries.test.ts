import { describe, expect, it } from 'vitest';
import { checkedScannedBoundaries, proposeScannedBoundaries, sourceForScannedBoundary } from './scannedBoundaries.ts';
import type { PdfRun } from './pdfMaskGeometry.ts';
import type { BoundaryRule, PropertyDoc } from '../types/index.ts';
const run=(text:string,x:number,y:number,width=.2):PdfRun=>({text,box:{x,y,width,height:.016}});
const p=(number:number,...lines:PdfRun[][])=>({number,lines});
describe('gränsdragningar från en skannad PDF',()=>{
  it('only emits area, suggested party and page, never the OCR source text',()=>{
    const page=p(2,[run('Ventilation: Fastighetsägaren',.1,.2)],[run('Passage: Verksamheten',.1,.3)],[run('Kontakt: Testnamn, 199001011234',.1,.4)],[run('Brand är viktigt',.1,.5)]);
    expect(proposeScannedBoundaries([page])).toEqual([{area:'Ventilation (OVK)',responsible:'Fastighetsägaren',page:2},{area:'Passage',responsible:'Verksamheten',page:2}]);
  });
  it('reads one X under known headings and leaves an unclear double X unassigned',()=>{
    const page=p(4,
      [run('Åtgärd',.1,.2,.08),run('Fastighetsägaren',.54,.2,.12),run('Verksamheten',.77,.2,.12)],
      [run('Hiss',.1,.24,.05),run('X',.594,.24,.012)],
      [run('VVS',.1,.28,.05),run('X',.594,.28,.012),run('X',.824,.28,.012)],
      [run('Brandlarm',.1,.32,.08),run('X',.824,.32,.012)]);
    expect(proposeScannedBoundaries([page])).toEqual([{area:'Hiss',responsible:'Fastighetsägaren',page:4},{area:'VVS',responsible:'',page:4},{area:'Brand',responsible:'Verksamheten',page:4}]);
  });
  it('does not silently choose conflicting or multiple parties',()=>{
    expect(proposeScannedBoundaries([p(1,[run('Hiss: Fastighetsägaren',.1,.2)],[run('Hiss: Hyresgästen',.1,.3)],[run('VVS: Hyresvärden och hyresgästen',.1,.4)])]))
      .toEqual([{area:'Hiss',responsible:'',page:1},{area:'VVS',responsible:'',page:1}]);
  });
  it('rejects unknown parties, duplicate areas and overwrites at the selected property',()=>{
    const existing=[{propertyId:'p1',area:'Hiss'} as BoundaryRule];
    const row={area:'Hiss',responsible:'Hyresgästen',page:2,ignored:'Private original'};
    expect(checkedScannedBoundaries([row],'p2',existing)).toEqual([{area:'Hiss',responsible:'Hyresgästen',page:2}]);
    expect(()=>checkedScannedBoundaries([row],'p1',existing)).toThrow('redan');
    expect(()=>checkedScannedBoundaries([row,row],'p2',existing)).toThrow();
    expect(()=>checkedScannedBoundaries([{...row,responsible:'unknown'}],'p2',existing)).toThrow();
    expect(sourceForScannedBoundary({id:'doc-1'} as PropertyDoc,2)).toEqual({sourceDocumentId:'doc-1',sourcePage:2,note:'Granskad från skannat avtal, sida 2.'});
  });
});
