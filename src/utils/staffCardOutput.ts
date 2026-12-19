import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import {
  buildStaffMagicardCsv, normalizeStaffPerson, pngAt300Dpi, staffCardMm, staffCardPixels,
  staffPhotoCrop, staffPhotoPixels, type StaffCardPerson, type StaffCardTemplate,
} from './staffCards.ts';

function canvasOf(width:number,height:number){
  const element=document.createElement('canvas');
  element.width=width;element.height=height;
  const ctx=element.getContext('2d');
  if(!ctx)throw new Error('Webbläsaren kan inte skapa bilder.');
  return {element,ctx};
}
function loadImage(url:string):Promise<HTMLImageElement>{
  return new Promise((ok,fail)=>{
    const image=new Image();
    image.onload=()=>ok(image);image.onerror=()=>fail(new Error('Bilden kunde inte öppnas.'));
    image.src=url;
  });
}
export async function readStaffImage(file:File,logo=false){
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||!file.size||file.size>12*1024*1024)
    throw new Error('Välj en JPG-, PNG- eller WebP-bild på högst 12 MB.');
  const url=URL.createObjectURL(file);
  try{
    const img=await loadImage(url);
    if(img.naturalWidth*img.naturalHeight>42_000_000)throw new Error('Bilden är för stor i pixlar.');
    if(!logo)return captureStaffPhoto(img,img.naturalWidth,img.naturalHeight,1,false);
    const scale=Math.min(1,270/Math.max(img.naturalWidth,img.naturalHeight));
    const {element,ctx}=canvasOf(Math.max(1,Math.round(img.naturalWidth*scale)),Math.max(1,Math.round(img.naturalHeight*scale)));
    ctx.drawImage(img,0,0,element.width,element.height);
    return element.toDataURL('image/png');
  }finally{URL.revokeObjectURL(url);}
}
export function captureStaffPhoto(source:CanvasImageSource,width:number,height:number,zoom:number,mirror:boolean){
  const {element,ctx}=canvasOf(staffPhotoPixels.width,staffPhotoPixels.height);
  const c=staffPhotoCrop(width,height,zoom);
  ctx.fillStyle='white';ctx.fillRect(0,0,element.width,element.height);
  if(mirror){ctx.translate(element.width,0);ctx.scale(-1,1);}
  ctx.drawImage(source,c.x,c.y,c.width,c.height,0,0,element.width,element.height);
  return element.toDataURL('image/jpeg',0.92);
}
const F='Arial, sans-serif';
function write(ctx:CanvasRenderingContext2D,value:string,x:number,y:number,max:number,size:number,color:string,bold=false,min=18){
  const font=(s:number)=>`${bold?'bold ':''}${s}px ${F}`;
  ctx.font=font(size);
  while(size>min&&ctx.measureText(value).width>max)ctx.font=font(--size);
  let text=value;
  while(text&&ctx.measureText(text+(text===value?'':'…')).width>max)text=text.slice(0,-1);
  ctx.fillStyle=color;ctx.fillText(text+(text===value?'':'…'),x,y);
}
function contained(ctx:CanvasRenderingContext2D,img:HTMLImageElement,x:number,y:number,w:number,h:number){
  const scale=Math.min(w/img.naturalWidth,h/img.naturalHeight);
  const a=img.naturalWidth*scale,b=img.naturalHeight*scale;
  ctx.drawImage(img,x+(w-a)/2,y+(h-b)/2,a,b);
}
export function staffCardDefaultLogo(){
  return new URL('fastighet-exempel-stad.png',document.baseURI).href;
}

/** Based on Skolfoto's canvas/CR80 flow, with no school data or credentials carried over. */
export async function renderStaffCard(person:StaffCardPerson,template:StaffCardTemplate) {
  const {element,ctx}=canvasOf(staffCardPixels.width,staffCardPixels.height);
  const w=element.width,h=element.height;
  const banner=template.style==='banner';
  const accent=template.style==='custom'&&/^#[a-f\d]{6}$/i.test(template.accent)?template.accent:'#006837';
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,w,h);
  if(banner){ctx.fillStyle='#10392f';ctx.fillRect(0,0,w,166);}
  ctx.fillStyle=accent;ctx.fillRect(0,161,620,12);
  ctx.fillStyle='#8BB8E8';ctx.fillRect(620,161,w-620,12);
  ctx.save();
  ctx.beginPath();ctx.rect(322,176,w-322,h-176);ctx.clip();
  ctx.strokeStyle='#c8e3ef';ctx.lineWidth=1.5;
  for(let i=0;i<22;i++){
    ctx.beginPath();ctx.moveTo(331,574+i*9);
    ctx.bezierCurveTo(560,560+i*9,797,350+i*9,1030,355+i*9);ctx.stroke();
  }
  ctx.restore();
  try{
    const logo=await loadImage(template.logo||staffCardDefaultLogo());
    if(banner){ctx.fillStyle='white';ctx.fillRect(40,20,124,122);}
    contained(ctx,logo,43,23,118,116);
  }catch{write(ctx,'Exempelkommunen',35,95,134,25,banner?'#fff':accent,true);}
  write(ctx,template.heading||'Fastighetssystem',190,78,770,50,banner?'#fff':accent,true,24);
  write(ctx,template.subtitle,190,126,770,29,banner?'#e7f2eb':'#475569');
  const photoBox={x:51,y:206,w:246,h:328};
  ctx.fillStyle='#e9efed';ctx.fillRect(photoBox.x,photoBox.y,photoBox.w,photoBox.h);
  if(person.photo){
    const pic=await loadImage(person.photo);
    ctx.drawImage(pic,photoBox.x,photoBox.y,photoBox.w,photoBox.h);
  }else write(ctx,'Inget foto',98,375,155,27,'#53645b');
  write(ctx,'PERSONAL',342,227,600,26,'#40534a',true);
  write(ctx,person.name||'Förnamn Efternamn',342,290,620,58,'#172a21',true,25);
  write(ctx,person.role||(!person.name?'Befattning':''),342,340,620,34,'#294739');
  write(ctx,person.unit,342,385,620,32,'#354837');
  if(person.id){
    write(ctx,'Personal-ID',342,441,320,22,'#42544d',true);
    write(ctx,person.id,342,475,345,31,'#172a21',true);
  }
  if(person.validUntil)write(ctx,'Giltigt t.o.m. '+person.validUntil,51,584,475,23,'#334155');
  if(person.id&&template.code!=='none'){
    let safe:string|undefined;try{safe=normalizeStaffPerson({...person,name:person.name||'Utkast'}).id;}catch{/* No invalid code in preview. */}
    if(safe){
      const code=canvasOf(1,1).element;
      if(template.code==='qr'){
        await QRCode.toCanvas(code,safe,{width:145,errorCorrectionLevel:'M',margin:4});
        ctx.drawImage(code,820,441,145,145);
      }else{
        JsBarcode(code,safe,{format:'CODE128',width:3,height:72,margin:31,displayValue:false,background:'#fff'});
        ctx.imageSmoothingEnabled=false;
        ctx.drawImage(code,582,482,393,115);
        ctx.imageSmoothingEnabled=true;
      }
    }
  }
  return element;
}

function download(blob:Blob,name:string){
  const href=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=href;a.download=name;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(href),15_000);
}
function requirePrintable(people:StaffCardPerson[]){
  if(!people.length)throw new Error('Välj minst ett kort med foto.');
  return people.map(raw=>{
    const p=normalizeStaffPerson(raw);
    if(!p.photo)throw new Error('Alla valda kort behöver ett foto.');
    return p;
  });
}
const fileBytes=async(el:HTMLCanvasElement)=>new Uint8Array(await (await new Promise<Blob>((ok,no)=>
  el.toBlob(blob=>blob?ok(blob):no(new Error('Kunde inte skapa PNG.')),'image/png'))).arrayBuffer());
const data64=(url:string)=>url.slice(url.indexOf(',')+1);
export async function exportStaffCardsPdf(raw:StaffCardPerson[],template:StaffCardTemplate,mode:'cr80'|'a4'){
  const people=requirePrintable(raw);
  const {jsPDF}=await import('jspdf');
  const {width:w,height:h}=staffCardMm;
  const dim:[number,number]=[w,h];
  const pdf=new jsPDF(mode==='cr80'?{unit:'mm',format:dim,orientation:'landscape',compress:true}:{unit:'mm',format:'a4',orientation:'portrait',compress:true});
  for(let i=0;i<people.length;i++){
    if(i>0&&(mode==='cr80'||i%8===0))mode==='cr80'?pdf.addPage(dim,'landscape'):pdf.addPage('a4','portrait');
    const onPage=i%8;
    const x=mode==='a4'?15.4+onPage%2*(w+8):0;
    const y=mode==='a4'?28.5+Math.floor(onPage/2)*(h+8):0;
    const card=await renderStaffCard(people[i],template);
    pdf.addImage(card.toDataURL('image/png'),'PNG',x,y,w,h,undefined,'FAST');
    if(mode==='a4'){
      pdf.setLineWidth(.18);pdf.setDrawColor(85);
      for(const [a,b,dx,dy] of [[x,y,-1,-1],[x+w,y,1,-1],[x,y+h,-1,1],[x+w,y+h,1,1]]){
        pdf.line(a+dx,b,a+dx*3.1,b);
        pdf.line(a,b+dy,a,b+dy*3.1);
      }
    }
  }
  download(pdf.output('blob'),mode==='cr80'?'FASTIGHETSSYSTEM-personalkort-CR80.pdf':'FASTIGHETSSYSTEM-personalkort-A4.pdf');
}
export async function exportStaffMagicard(raw:StaffCardPerson[],template:StaffCardTemplate,prefix:string){
  const people=requirePrintable(raw);
  const csv=buildStaffMagicardCsv(people,prefix);
  const {default:JSZip}=await import('jszip');
  const zip=new JSZip();
  zip.file('magicard_export.csv',csv);
  zip.file('LAS-MIG.txt','Fastighetssystem PERSONAL-ID – Magicard Prima 4\r\n\r\nCSV med UTF-8 BOM och semikolon. Mappa Foto till sökvägen i ditt kortprogram om du använder ett sådant.\r\nFoto: 600 × 800 px. Kort: 1012 × 638 px, 300 dpi.\r\nVälj CR80, verklig storlek (100 %) och rätt drivrutin. Provskriv ett kort innan massutskrift.\r\nSpara och dela bara i en godkänd arbetsmiljö. Kortet ger ingen åtkomst och programmerar ingen tagg.\r\n');
  for(const person of people){
    zip.file('foto/'+person.id+'.jpg',data64(person.photo!),{base64:true});
    zip.file('kort_300dpi/'+person.id+'.png',pngAt300Dpi(await fileBytes(await renderStaffCard(person,template))));
  }
  download(await zip.generateAsync({type:'blob',compression:'STORE'}),'FASTIGHETSSYSTEM-Magicard.zip');
}
export async function printStaffCards(raw:StaffCardPerson[],template:StaffCardTemplate){
  const people=requirePrintable(raw);
  const printWindow=window.open('','_blank','popup,width=760,height=540');
  if(!printWindow)throw new Error('Tillåt popupfönster eller använd CR80 PDF.');
  printWindow.opener=null;
  try{
    const doc=printWindow.document;
    doc.title='Fastighetssystem Personal-ID – CR80';
    doc.body.textContent='Förbereder kort…';
    const style=doc.createElement('style');
    style.textContent='@page{size:85.6mm 54mm;margin:0}html,body{margin:0;padding:0}img{display:block;width:85.6mm;height:54mm;break-inside:avoid;-webkit-print-color-adjust:exact;print-color-adjust:exact}img:not(:last-child){break-after:page}';
    doc.head.appendChild(style);
    const imgs:HTMLImageElement[]=[];
    for(const person of people){
      const card=await renderStaffCard(person,template);
      const img=doc.createElement('img');img.alt='Personalkort';img.src=card.toDataURL('image/png');
      imgs.push(img);
    }
    doc.body.replaceChildren(...imgs);
    await Promise.all(imgs.map(img=>img.decode()));
    printWindow.focus();printWindow.print();
  }catch(error){printWindow.close();throw error;}
}
