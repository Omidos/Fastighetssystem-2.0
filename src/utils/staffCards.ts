export type StaffCardPerson = {
  id: string;
  name: string;
  unit: string;
  role: string;
  validUntil: string;
  photo?: string;
};
export type StaffCardTemplate = {
  heading: string; subtitle: string; style: 'light'|'banner'|'custom'; accent: string;
  code: 'none'|'qr'|'code128'; logo?: string;
};
export const staffCardMm = { width:85.6,height:54 };
export const staffCardPixels = { width:1012,height:638 };
export const staffPhotoPixels = { width:600,height:800 };
export const staffCardLimit=80;
export const blankStaffCard=(unit=''):StaffCardPerson=>({id:'',name:'',unit,role:'',validUntil:''});
export const defaultStaffTemplate: StaffCardTemplate={
  heading:'Hälsa-, vård- och omsorgsförvaltningen',subtitle:'Personal-ID',style:'light',accent:'#006837',code:'none',
};

export function staffId(value: string) {
  const clean=value.trim().toUpperCase();
  // Only an internal personnel identifier; do not encode personal identity numbers.
  if (!/^[A-Z0-9][A-Z0-9_-]{1,23}$/.test(clean) || /^(?:[0-9]{6}|[0-9]{8})[-_+]?[0-9]{4}$/.test(clean)) {
    throw new Error('Ange ett internt personal-ID (2–24 tecken), inte personnummer.');
  }
  return clean;
}
function safeLine(s: string,n: number) {
  return s.replace(/[\x00-\x1f\x7f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
}
export function normalizeStaffPerson(person: StaffCardPerson): StaffCardPerson {
  const name=safeLine(person.name,90);
  if (!name) throw new Error('Skriv personens namn.');
  const validUntil=person.validUntil.trim();
  if (validUntil) {
    const d=new Date(validUntil+'T00:00:00Z');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)||!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==validUntil) {
      throw new Error('Ange giltighetsdatum som ÅÅÅÅ-MM-DD.');
    }
  }
  return {...person,id:staffId(person.id),name,unit:safeLine(person.unit,75),role:safeLine(person.role,75),validUntil};
}
export function staffPhotoCrop(width:number,height:number,zoom:number) {
  if(!(width>0&&height>0))throw new Error('Bilden kunde inte läsas.');
  const aspect=staffPhotoPixels.width/staffPhotoPixels.height;
  const scale=Math.max(1,Math.min(3,Number.isFinite(zoom)?zoom:1));
  const w=Math.min(width,height*aspect)/scale;
  const h=w/aspect;
  return {x:(width-w)/2,y:(height-h)/2,width:w,height:h};
}

export function parseStaffCsv(input:string): StaffCardPerson[] {
  const src=input.replace(/^\ufeff/,'');
  const first=src.split(/\r?\n/,1)[0];
  const delimiter=first.includes(';')?';':',';
  const lines:string[][]=[];
  let row:string[]=[], cell='', quoted=false;
  for(let i=0;i<src.length;i++){
    const c=src[i];
    if(c==='"'&&(quoted||!cell)){
      if(quoted && src[i+1]==='"'){cell+='"';i++;} else quoted=!quoted;
    }else if(!quoted&&c===delimiter){row.push(cell);cell='';}
    else if(!quoted&&(c==='\n'||c==='\r')) {
      if(c==='\r'&&src[i+1]==='\n')i++;
      row.push(cell);if(row.some(x=>x.trim()))lines.push(row);
      cell='';row=[];
    }else cell+=c;
  }
  if(quoted)throw new Error('CSV-filen har ett ofullständigt citat.');
  row.push(cell);if(row.some(x=>x.trim()))lines.push(row);
  const headers=(lines.shift()||[]).map(h=>h.trim().toLowerCase().replace(/[-_ ]/g,''));
  const column=(...labels:string[])=>headers.findIndex(h=>labels.includes(h));
  const id=column('personalid','anställningsid','anstallningsid','id'), name=column('namn','name');
  if(id<0||name<0||!lines.length)throw new Error('CSV-filen behöver rubrikerna Personal-ID och Namn samt minst en rad.');
  if(lines.length>staffCardLimit)throw new Error(`Importera högst ${staffCardLimit} personer åt gången.`);
  const unit=column('enhet','verksamhet'),role=column('befattning','roll'),date=column('giltigtt.om.','giltigttill','giltighet');
  const ids=new Set<string>();
  return lines.map((r,i)=>{
    try{
      const normalized=normalizeStaffPerson({id:r[id]||'',name:r[name]||'',unit:r[unit]||'',role:r[role]||'',validUntil:r[date]||''});
      if(ids.has(normalized.id))throw new Error('Personal-ID finns flera gånger.');
      ids.add(normalized.id);return normalized;
    }catch(error){throw new Error(`CSV-rad ${i+2}: ${error instanceof Error?error.message:'Ogiltig rad.'}`);}
  });
}

export function safePhotoPrefix(s:string) {
  const value=s.trim()||'foto\\';
  if(value.length>150||/[\x00-\x1f\x7f"=+@]/.test(value)||/^[\s=-]|[<>|*?]/.test(value))throw new Error('Ange exempelvis foto\\ eller C:\\Kort\\foto\\.');
  return /[\\/]$/.test(value)?value:value+(value.includes('/')&&!value.includes('\\')?'/':'\\');
}
const csvCell=(s:string)=>'"'+(/^[\s]*[=+@-]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"';
export function buildStaffMagicardCsv(people:StaffCardPerson[],prefix:string) {
  const path=safePhotoPrefix(prefix);
  return '\ufeff'+[
    ['Personal-ID','Namn','Befattning','Enhet','Giltigt till','Foto'],
    ...people.map(p=>[p.id,p.name,p.role,p.unit,p.validUntil,p.photo?path+p.id+'.jpg':'']),
  ].map(row=>row.map(csvCell).join(';')).join('\r\n')+'\r\n';
}

/** Replaces browser-default DPI with 300 dpi in the generated PNG pHYs chunk. */
export function pngAt300Dpi(png:Uint8Array):Uint8Array {
  const read=new DataView(png.buffer,png.byteOffset,png.byteLength);
  if(png.length<33||read.getUint32(0)!==0x89504e47||read.getUint32(12)!==0x49484452)throw new Error('Ogiltig PNG.');
  const p=new Uint8Array(21), v=new DataView(p.buffer);
  v.setUint32(0,9);v.setUint32(4,0x70485973);v.setUint32(8,11811);v.setUint32(12,11811);p[16]=1;
  let crc=-1;
  for(const x of p.subarray(4,17)){
    crc^=x;
    for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);
  }
  v.setUint32(17,(crc^-1)>>>0);
  const out=new Uint8Array(png.length+p.length);
  out.set(png.subarray(0,33));out.set(p,33);let pos=54;
  for(let i=33;i<png.length;){
    if(i+12>png.length)throw new Error('Ogiltigt PNG-block.');
    const end=i+12+read.getUint32(i);
    if(end>png.length)throw new Error('Ogiltigt PNG-block.');
    if(read.getUint32(i+4)!==0x70485973){out.set(png.subarray(i,end),pos);pos+=end-i;}
    i=end;
  }
  return out.slice(0,pos);
}
