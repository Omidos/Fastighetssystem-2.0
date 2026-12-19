import { describe,expect,it } from 'vitest';
import { PDFArray,PDFDict,PDFDocument,PDFHexString,PDFName,degrees } from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { cleanDrawingMarks, drawingProjectFileName, type DrawingMark } from './drawingMarks.ts';
import { makeDrawingProjectPdf } from './drawingProjectPdf.ts';

const sample: DrawingMark = { id:1, page:1, layer:'door', x:.4, y:.5, label:'Entrédörr' };
describe('Ritningslager',()=>{
  it('only reloads valid finite page coordinates and unique marks',()=>{
    expect(cleanDrawingMarks([sample,sample,{...sample,id:2,x:Infinity},{...sample,id:3,page:2},{...sample,id:4,layer:'unsupported'}],1)).toEqual([sample]);
    expect(drawingProjectFileName('../Förskola?.pdf')).toBe('-Förskola- - projektkopia.pdf');
  });

  it('appends a legend and separate visible layer without replacing the input or its existing groups',async()=>{
    const source=await PDFDocument.create();
    const page=source.addPage([600,450]);page.setRotation(degrees(90));page.setCropBox(65,40,450,360);
    const originalGroup=source.context.register(source.context.obj({Type:'OCG',Name:PDFHexString.fromText('Arkitekt')}));
    source.catalog.set(PDFName.of('OCProperties'),source.context.obj({OCGs:[originalGroup],D:{OFF:[originalGroup]}}));
    const input=await source.save();
    const blob=new Blob([Uint8Array.from(input).buffer],{type:'application/pdf'});
    const preview={numPages:1,getPage:async()=>({getViewport:()=>({width:360,height:450,convertToPdfPoint:(x:number,y:number)=>[65+y,40+x]})})} as unknown as PDFDocumentProxy;
    const out=await makeDrawingProjectPdf(blob,preview,[sample],'Test');
    const pdf=await PDFDocument.load(await out.arrayBuffer());
    const props=pdf.catalog.lookup(PDFName.of('OCProperties'),PDFDict);
    const groups=props.lookup(PDFName.of('OCGs'),PDFArray);
    const order=props.lookup(PDFName.of('D'),PDFDict).lookup(PDFName.of('Order'),PDFArray);
    expect(groups.size()).toBe(2);
    expect(order.size()).toBe(2);
    expect(props.lookup(PDFName.of('D'),PDFDict).lookup(PDFName.of('OFF'),PDFArray).size()).toBe(1);
    expect(groups.lookup(1,PDFDict).lookup(PDFName.of('Name'),PDFHexString).decodeText()).toBe('Fastighetssystem: Dörrar');
    expect(pdf.getPage(0).getCropBox()).toEqual({x:65,y:40,width:450,height:360});
    expect(pdf.getPage(0).getRotation().angle).toBe(90);
    expect(pdf.getPageCount()).toBe(2);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(Uint8Array.from(input));
  });
});
