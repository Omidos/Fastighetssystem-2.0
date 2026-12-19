import {
  degrees, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName,
  PDFOperator, PDFOperatorNames, rgb, StandardFonts,
} from 'pdf-lib';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  drawingLayerIds, drawingLayers, drawingMarkCode, drawingMarkerRadius, drawingSafeText,
  type DrawingLayer, type DrawingMark,
} from './drawingMarks.ts';

const color = rgb(0.13, 0.28, 0.23);
const paper = rgb(1,1,1);
const N = PDFName.of;

function ensureDict(parent: PDFDict, key: string): PDFDict {
  const name = N(key);
  const known = parent.lookupMaybe(name, PDFDict);
  if (known) return known;
  const dict = parent.context.obj({});
  parent.set(name, dict);
  return dict;
}

function ensureArray(parent: PDFDict, key: string): PDFArray {
  const name = N(key);
  const known = parent.lookupMaybe(name, PDFArray);
  if (known) return known;
  const array = parent.context.obj([]);
  parent.set(name, array);
  return array;
}

export async function makeDrawingProjectPdf(
  original: Blob, preview: PDFDocumentProxy, marks: DrawingMark[], projectTitle: string,
): Promise<Blob> {
  const pdf = await PDFDocument.load(await original.arrayBuffer(), { updateMetadata: false });
  if (pdf.getPageCount() !== preview.numPages) throw new Error('Sidantalet i originalet stämmer inte. Ingen kopia sparades.');
  if (!marks.length) throw new Error('Lägg till minst en markering.');
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const normal = await pdf.embedFont(StandardFonts.Helvetica);
  const options = ensureDict(pdf.catalog, 'OCProperties');
  const ocgs = ensureArray(options, 'OCGs');
  const config = ensureDict(options, 'D');
  const hadOrder = config.has(N('Order'));
  const order = ensureArray(config, 'Order');
  // If the original has groups without an explicit order, keep those visible in the layer list.
  if (!hadOrder) for (let i=0;i<ocgs.size();i++) order.push(ocgs.get(i));
  const on = ensureArray(config, 'ON');
  const groupRefs = new Map(drawingLayerIds.filter(layer => marks.some(m => m.layer===layer)).map(layer => {
    const group = pdf.context.obj({Type:'OCG', Name:PDFHexString.fromText('Fastighetssystem: '+drawingLayers[layer].name)});
    const ref = pdf.context.register(group);
    ocgs.push(ref);order.push(ref);on.push(ref);
    return [layer, ref] as const;
  }));
  const pages = [...new Set(marks.map(m=>m.page))];
  for (const n of pages) {
    const source = await preview.getPage(n);
    const viewport = source.getViewport({ scale: 1 });
    const target = pdf.getPage(n - 1);
    const props = ensureDict(target.node.normalizedEntries().Resources, 'Properties');
    const pageMarks = marks.filter(m=>m.page===n);
    const right0 = viewport.convertToPdfPoint(0,0), right1 = viewport.convertToPdfPoint(1,0), down1 = viewport.convertToPdfPoint(0,1);
    const rx = right1[0]-right0[0], ry = right1[1]-right0[1];
    const dx = down1[0]-right0[0], dy = down1[1]-right0[1];
    const units = Math.hypot(rx,ry);
    const textRotation = degrees(Math.atan2(ry,rx)*180/Math.PI);
    const radius = drawingMarkerRadius(viewport.width,viewport.height);
    for (const [layer, ref] of groupRefs) {
      const current = pageMarks.filter(m=>m.layer===layer);
      if (!current.length) continue;
      const key = props.uniqueKey('Fastighetssystem');
      props.set(key,ref);
      target.pushOperators(PDFOperator.of(PDFOperatorNames.BeginMarkedContentSequence,[N('OC'),key]));
      for (const m of current) {
        const [x,y] = viewport.convertToPdfPoint(m.x*viewport.width,m.y*viewport.height);
        const text = drawingMarkCode(m);
        const size = radius*(text.length<=3 ? 0.9 : 0.68);
        const halfWidth = bold.widthOfTextAtSize(text,size)/2;
        target.drawCircle({ x,y,size:radius*units,color:paper,borderColor:color,borderWidth:Math.max(1,radius*0.15)*units });
        target.drawText(text,{
          x:x-rx*halfWidth+dx*size*0.32,y:y-ry*halfWidth+dy*size*0.32,
          size:size*units,rotate:textRotation,font:bold,color,
        });
      }
      target.pushOperators(PDFOperator.of(PDFOperatorNames.EndMarkedContent));
    }
  }

  let legend = pdf.addPage([595.28,841.89]);
  let y=0;
  const title = drawingSafeText(projectTitle).slice(0,78) || 'Ritning';
  const fit = (s: string, width: number, size: number) => {
    let v=s;
    while (v.length && normal.widthOfTextAtSize(v,size)>width) v=v.slice(0,-1);
    return v.length<s.length ? v.slice(0,-1)+'…' : v;
  };
  const header = () => {
    legend.drawText('Projektkopia – teckenförklaring',{x:40,y:796,font:bold,size:18,color});
    legend.drawText(fit(title,510,11),{x:40,y:771,font:normal,size:11,color});
    legend.drawText('Planeringsmarkeringar. Placeringarna är inte en måttsatt bygghandling.',{x:40,y:751,font:normal,size:9,color});
    [['Kod',40],['Blad',92],['Lager',140],['Beteckning',247]].forEach(([text,x]) => legend.drawText(String(text),{x:Number(x),y:721,font:bold,size:10,color}));
    y=700;
  };
  header();
  for (const m of [...marks].sort((a,b)=>a.page-b.page || a.id-b.id)) {
    if (y<45) {legend=pdf.addPage([595.28,841.89]);header();}
    [[drawingMarkCode(m),40],[String(m.page),92],[drawingLayers[m.layer as DrawingLayer].type,140],[fit(m.label || '–',300,10),247]]
      .forEach(([text,x])=>legend.drawText(String(text),{x:Number(x),y,font:normal,size:10,color}));
    y-=17;
  }
  const bytes = await pdf.save();
  return new Blob([Uint8Array.from(bytes).buffer], { type:'application/pdf' });
}
