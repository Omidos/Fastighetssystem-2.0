import { IconActionButton } from './IconActionButton';
import React,{useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Camera,CreditCard,Printer,X} from 'lucide-react';
import type {KeyRecord,Property} from '../types/index.ts';
import {
  blankStaffCard,defaultStaffTemplate,normalizeStaffPerson,parseStaffCsv,staffCardLimit,
  type StaffCardPerson,type StaffCardTemplate,
} from '../utils/staffCards.ts';
import {
  captureStaffPhoto,exportStaffCardsPdf,exportStaffMagicard,printStaffCards,readStaffImage,renderStaffCard,
} from '../utils/staffCardOutput.ts';

interface IdCardPrintModalProps {
  isOpen:boolean;onClose:()=>void;keyRecord?:KeyRecord|null;property?:Property|null;orgName?:string;
}
type Tab='photo'|'template'|'queue';
const fieldClass='grid gap-1 text-xs';
const btn='ds-btn-secondary text-xs px-2.5 py-1.5';
const strong='ds-btn-primary text-xs px-2.5 py-1.5';
const initial=(property?:Property|null,key?:KeyRecord|null):StaffCardPerson=>
  ({...blankStaffCard(property?.name||''),name:key?.holderName||'',role:key?.holderRole||''});

export function IdCardPrintModal({isOpen,onClose,keyRecord,property,orgName}:IdCardPrintModalProps){
  const [people,setPeople]=useState<StaffCardPerson[]>([]);
  const [draft,setDraft]=useState<StaffCardPerson>(()=>initial(property,keyRecord));
  const [editing,setEditing]=useState<string>();
  const [template,setTemplate]=useState<StaffCardTemplate>(()=>({...defaultStaffTemplate,heading:orgName||defaultStaffTemplate.heading}));
  const [tab,setTab]=useState<Tab>('photo');
  const [prefix,setPrefix]=useState('foto\\');
  const [selected,setSelected]=useState<string[]>([]);
  const [unitFilter,setUnitFilter]=useState('');
  const [withoutPhoto,setWithoutPhoto]=useState(false);
  const [view,setView]=useState('');
  const [message,setMessage]=useState('');
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [confirmClose,setConfirmClose]=useState(false);
  const [mirrored,setMirrored]=useState(false);
  const [zoom,setZoom]=useState(1);
  const [devices,setDevices]=useState<MediaDeviceInfo[]>([]);
  const [device,setDevice]=useState('');
  const [camera,setCamera]=useState(false);
  const [captureReady,setCaptureReady]=useState(false);
  const [starting,setStarting]=useState(false);
  const stream=useRef<MediaStream | undefined>(undefined);
  const video=useRef<HTMLVideoElement>(null);
  const alive=useRef(true);
  const cameraEpoch=useRef(0);
  const photoEpoch=useRef(0);
  const dismiss=useRef<HTMLButtonElement>(null);
  const stopCamera=()=>{
    cameraEpoch.current++;
    stream.current?.getTracks().forEach(t=>t.stop());stream.current=undefined;
    if(video.current)video.current.srcObject=null;
    setStarting(false);setCamera(false);setCaptureReady(false);
  };
  useEffect(()=>{
    alive.current=true;
    dismiss.current?.focus();
    return ()=>{alive.current=false;cameraEpoch.current++;photoEpoch.current++;stream.current?.getTracks().forEach(t=>t.stop());};
  },[]);
  useEffect(()=>{
    if(!isOpen){stopCamera();return;}
    setDraft(initial(property,keyRecord));setEditing(undefined);
  },[isOpen,property?.id,keyRecord?.id]);
  useEffect(()=>{
    if(!isOpen)return;
    let active=true;
    const run=window.setTimeout(()=>{
      void renderStaffCard(draft,template).then(canvas=>{if(active)setView(canvas.toDataURL('image/png'));}).catch(()=>{if(active)setView('');});
    },100);
    return ()=>{active=false;window.clearTimeout(run);};
  },[isOpen,draft,template]);
  useEffect(()=>{
    const element=video.current;
    if(camera&&stream.current&&element){element.srcObject=stream.current;void element.play().catch(()=>undefined);}
  },[camera]);

  const units=useMemo(()=>[...new Set(people.map(p=>p.unit).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'sv')),[people]);
  const filtered=people.filter(p=>(!unitFilter||p.unit===unitFilter)&&(!withoutPhoto||!p.photo));
  const printable=people.filter(p=>selected.includes(p.id)&&Boolean(p.photo));

  async function startCamera(chosen=device){
    stopCamera();setError('');
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia){
      setError('Webbkameran kräver HTTPS eller localhost. Du kan välja en bildfil i stället.');return;
    }
    const rev=++cameraEpoch.current;
    setStarting(true);
    try{
      const latest=await navigator.mediaDevices.getUserMedia({video:{
        ...(chosen?{deviceId:{exact:chosen}}:{facingMode:{ideal:'user'}}),
        width:{ideal:1280},height:{ideal:960},
      },audio:false});
      if(!alive.current||rev!==cameraEpoch.current){latest.getTracks().forEach(t=>t.stop());return;}
      stream.current=latest;setCamera(true);
      latest.getVideoTracks()[0]?.addEventListener('ended',()=>{if(alive.current&&rev===cameraEpoch.current)stopCamera();},{once:true});
      const all=await navigator.mediaDevices.enumerateDevices().catch(()=>[]);
      if(!alive.current||rev!==cameraEpoch.current)return;
      setDevices(all.filter(d=>d.kind==='videoinput'));
      setDevice(latest.getVideoTracks()[0]?.getSettings().deviceId||chosen);
    }catch{
      if(alive.current&&rev===cameraEpoch.current)setError('Kunde inte öppna kameran. Kontrollera åtkomsten eller välj en bildfil.');
    }finally{if(alive.current&&rev===cameraEpoch.current)setStarting(false);}
  }
  function capture(){
    const el=video.current;
    if(!el||!el.videoWidth||!el.videoHeight)throw new Error('Vänta tills kamerabilden syns.');
    return captureStaffPhoto(el,el.videoWidth,el.videoHeight,zoom,mirrored);
  }
  async function addPhoto(file:File){
    const rev=++photoEpoch.current;setError('');
    try{
      const photo=await readStaffImage(file);
      if(alive.current&&rev===photoEpoch.current)setDraft(p=>({...p,photo}));
    }catch(e){if(alive.current&&rev===photoEpoch.current)setError(String((e as Error).message||e));}
  }
  function selectPerson(person?:StaffCardPerson){
    photoEpoch.current++;
    setDraft(person?{...person}:blankStaffCard(unitFilter||property?.name||''));
    setEditing(person?.id);setError('');setTab('photo');
  }
  function savePerson(next:boolean){
    setError('');setMessage('');
    try{
      const photo=draft.photo||(next&&camera?capture():undefined);
      if(!photo)throw new Error('Ta ett foto eller välj en bildfil först.');
      const person=normalizeStaffPerson({...draft,photo});
      const old=people.find(p=>p.id===person.id);
      if(old&&old.id!==editing)throw new Error('Personal-ID finns redan. Välj personen i kön om du vill ändra kortet.');
      if(people.length>=staffCardLimit&&!editing)throw new Error(`Högst ${staffCardLimit} personer per omgång.`);
      const updated=editing?people.map(p=>p.id===editing?person:p):[...people,person];
      setPeople(updated);setSelected([...new Set([...selected.filter(id=>id!==editing),person.id])]);
      if(next){
        const eligible=(p:StaffCardPerson)=>p.id!==person.id&&(!unitFilter||p.unit===unitFilter)&&(!withoutPhoto||!p.photo);
        const position=updated.findIndex(p=>p.id===person.id);
        const following=[...updated.slice(position+1),...updated.slice(0,position)].find(eligible);
        selectPerson(following);
        setMessage(following?`${person.name} sparad. Nästa: ${following.name}.`:`${person.name} sparad. Inga fler i filtret.`);
      }else{
        setDraft(person);setEditing(person.id);setMessage('Kortet ligger i utskriftskön.');
      }
    }catch(e){setError((e as Error).message);}
  }
  async function importPeople(file:File){
    setError('');setMessage('');
    try{
      if(file.size>256*1024)throw new Error('Välj en CSV-lista på högst 256 kB.');
      const imported=parseStaffCsv(await file.text());
      if(people.length+imported.length>staffCardLimit)throw new Error(`Högst ${staffCardLimit} personer per omgång.`);
      if(imported.some(p=>people.some(old=>old.id===p.id)))throw new Error('Ett personal-ID finns redan i kön. Ingen rad importerades.');
      if(!alive.current)return;
      setPeople([...people,...imported]);setUnitFilter('');setWithoutPhoto(true);selectPerson(imported[0]);
      setMessage(`${imported.length} personer lades till utan bilder.`);
    }catch(e){if(alive.current)setError((e as Error).message);}
  }
  async function runOutput(kind:'print'|'cr80'|'a4'|'zip'){
    setError('');setMessage('');setBusy(true);
    try{
      if(kind==='print')await printStaffCards(printable,template);
      else if(kind==='zip')await exportStaffMagicard(printable,template,prefix);
      else await exportStaffCardsPdf(printable,template,kind);
      setMessage(kind==='print'?'Utskriftsdialogen öppnades. Välj CR80 och 100 % storlek.':'Exporten är klar.');
    }catch(e){setError((e as Error).message||'Utskriften eller exporten misslyckades.');}
    finally{setBusy(false);}
  }
  function close(){
    if(busy)return;
    stopCamera();
    if(people.length||draft.photo){setConfirmClose(true);return;}
    onClose();
  }
  function changeTab(next:Tab){
    if(next!=='photo')stopCamera();
    setTab(next);setError('');setMessage('');
  }
  if(!isOpen)return null;
  return createPortal(<div className="ds-modal-backdrop z-[95]">
    <section className="ds-modal-panel flex !w-[95vw] !max-w-6xl !max-h-[93dvh] flex-col overflow-hidden"
      role="dialog" aria-modal="true" aria-labelledby="staff-cards-title" onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close();}}}>
      <header className="flex items-start justify-between gap-3 p-4 border-b border-[var(--ds-border)]">
        <div><h2 id="staff-cards-title" className="font-bold flex items-center gap-2"><CreditCard size={18}/>Personal-ID</h2>
          <p className="text-xs opacity-75">{property?.name||'Fastighetssystem'} · Nycklar &amp; taggar med kvittens</p></div>
        <IconActionButton action="close" ref={dismiss} type="button" className="ds-icon-btn ds-btn-secondary" title="Stäng personal-ID" aria-label="Stäng personal-ID" disabled={busy} onClick={close}><X size={16}/></IconActionButton>
      </header>
      {confirmClose&&<div role="alert" className="p-3 text-xs space-y-2 border-b border-[var(--ds-border)]">
        <p>Stäng och töm foton och utskriftskö? Filer som du redan exporterat påverkas inte.</p>
        <div className="flex gap-2"><button type="button" className={btn} onClick={()=>setConfirmClose(false)}>Fortsätt</button><IconActionButton action="close" type="button" className="ds-btn-danger text-xs px-2.5 py-1.5" onClick={onClose}>Stäng och töm</IconActionButton></div>
      </div>}
      <div className="overflow-auto min-h-0 p-4 space-y-3">
        <div role="tablist" aria-label="Personal-ID" className="flex flex-wrap gap-1.5">
          {([['photo','Fotostudio'],['template','Mallredigerare'],['queue',`Utskriftskö (${people.length})`]] as const).map(([id,label])=>
            <button type="button" role="tab" id={`staff-tab-${id}`} aria-controls="staff-card-workspace" aria-selected={tab===id} key={id}
              className={tab===id?strong:btn} disabled={busy} onClick={()=>changeTab(id)}>{label}</button>)}
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]" id="staff-card-workspace" role="tabpanel" aria-labelledby={`staff-tab-${tab}`}>
          <div className="space-y-2">
            {view&&<img src={view} alt="Förhandsvisning av personal-ID" loading="lazy" decoding="async" className="w-full rounded-xl border border-[var(--ds-border)] bg-white"/>}
            <p className="text-xs opacity-75">CR80 · 85,6 × 54 mm. Kortet är för identifiering och programmerar ingen tagg.</p>
            <p className="text-xs opacity-75">Foton och kö stannar i fliken tills du exporterar. Inget skickas till Fastighetssystem eller kopplas automatiskt till en kvittens.</p>
            {message&&<p role="status" className="ds-card p-2 text-xs">{message}</p>}
            {error&&<p role="alert" className="ds-card p-2 text-xs" style={{color:'var(--ds-danger)'}}>{error}</p>}
          </div>
          <div className="min-w-0 space-y-3">
          {tab==='photo'&&<>
            <div className="grid gap-2 sm:grid-cols-2">
              <label className={fieldClass}>Namn<input className="ds-input" value={draft.name} maxLength={90} onChange={e=>setDraft({...draft,name:e.target.value})}/></label>
              <label className={fieldClass}>Internt personal-ID<input className="ds-input" value={draft.id} maxLength={24} placeholder="T.ex. FASTIGHET123" onChange={e=>setDraft({...draft,id:e.target.value})}/></label>
              <label className={fieldClass}>Befattning<input className="ds-input" value={draft.role} maxLength={75} onChange={e=>setDraft({...draft,role:e.target.value})}/></label>
              <label className={fieldClass}>Enhet<input className="ds-input" value={draft.unit} maxLength={75} onChange={e=>setDraft({...draft,unit:e.target.value})}/></label>
              <label className={fieldClass}>Giltigt t.o.m.<input type="date" className="ds-input" value={draft.validUntil} onChange={e=>setDraft({...draft,validUntil:e.target.value})}/></label>
              <label className={fieldClass}>Bildfil (reserv)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void addPhoto(f);}}/></label>
            </div>
            <div className="ds-card p-3 space-y-2">
              <div className="flex flex-wrap items-end gap-2">
                {!camera?<button type="button" className={btn} disabled={starting} onClick={()=>void startCamera()}><Camera size={14} className="inline mr-1"/>{starting?'Öppnar…':'Starta kamera'}</button>:
                <>
                  <label className={fieldClass}>Kamera<select className="ds-input" value={device} onChange={e=>void startCamera(e.target.value)}>
                    {devices.length===0&&<option value={device}>Standardkamera</option>}
                    {devices.map((d,i)=><option key={d.deviceId} value={d.deviceId}>{d.label||`Kamera ${i+1}`}</option>)}
                  </select></label>
                  <IconActionButton action="close" type="button" className={btn} onClick={stopCamera}>Stäng kamera</IconActionButton>
                </>}
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={mirrored} onChange={e=>setMirrored(e.target.checked)}/>Spegelvänd</label>
                <label className="text-xs grid gap-1">Zoom {zoom.toFixed(1)}×<input type="range" min="1" max="3" step=".1" value={zoom} onChange={e=>setZoom(Number(e.target.value))}/></label>
              </div>
              {camera&&<div className="flex gap-3 items-end">
                <div className="relative w-40 aspect-[3/4] overflow-hidden rounded-lg bg-black" aria-label="Kamerabild med 3:4-guide">
                  <video ref={video} muted autoPlay playsInline onLoadedData={()=>setCaptureReady(true)} className="h-full w-full object-cover"
                    style={{transform:`scale(${mirrored?-zoom:zoom},${zoom})`}}/>
                  <svg viewBox="0 0 120 160" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
                    <ellipse cx="60" cy="68" rx="33" ry="43" fill="none" stroke="white" strokeWidth="1.5" strokeDasharray="4 3"/>
                    <path d="M22 133 Q60 98 98 133 M28 65H92" fill="none" stroke="white" strokeDasharray="4 3"/>
                  </svg>
                </div>
                <button type="button" className={btn} disabled={!captureReady} onClick={()=>{
                  photoEpoch.current++;
                  try{setDraft({...draft,photo:capture()});setError('');}catch(e){setError((e as Error).message);}
                }}>Ta foto</button>
              </div>}
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={strong} onClick={()=>savePerson(false)}>Spara kort</button>
              <button type="button" className={btn} onClick={()=>savePerson(true)}>Spara &amp; nästa person</button>
              <IconActionButton action="add" type="button" className={btn} onClick={()=>selectPerson()}>Ny person</IconActionButton>
            </div>
          </>}
          {tab==='template'&&<div className="grid gap-2">
            <label className={fieldClass}>Rubrik<input className="ds-input" value={template.heading} maxLength={74} onChange={e=>setTemplate({...template,heading:e.target.value})}/></label>
            <label className={fieldClass}>Underrubrik<input className="ds-input" value={template.subtitle} maxLength={63} onChange={e=>setTemplate({...template,subtitle:e.target.value})}/></label>
            <label className={fieldClass}>Kortstil<select className="ds-input" value={template.style} onChange={e=>setTemplate({...template,style:e.target.value as StaffCardTemplate['style']})}>
              <option value="light">Fastighetssystem ljus</option><option value="banner">Klassisk mörk toppbanner</option><option value="custom">Egen accentfärg</option>
            </select></label>
            {template.style==='custom'&&<label className={fieldClass}>Accentfärg<input type="color" value={template.accent} onChange={e=>setTemplate({...template,accent:e.target.value})}/></label>}
            <label className={fieldClass}>Kodtyp<select className="ds-input" value={template.code} onChange={e=>setTemplate({...template,code:e.target.value as StaffCardTemplate['code']})}>
              <option value="none">Ingen kod</option><option value="qr">QR-kod (personal-ID)</option><option value="code128">Code 128 (personal-ID)</option>
            </select></label>
            <label className={fieldClass}>Byt logotyp (valfritt)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{
              const file=e.target.files?.[0];e.target.value='';
              if(file)void readStaffImage(file,true).then(logo=>{if(alive.current)setTemplate(p=>({...p,logo}));}).catch(x=>setError(x.message));
            }}/></label>
            {template.logo&&<button type="button" className={btn} onClick={()=>setTemplate({...template,logo:undefined})}>Använd Exempelkommunens logotyp</button>}
          </div>}
          {tab==='queue'&&<>
            <div className="ds-card p-3 space-y-2">
              <label className={fieldClass}>Importera personallista (CSV)<input type="file" accept=".csv,text/csv" disabled={busy} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importPeople(f);}}/></label>
              <p className="text-xs opacity-75">Rubriker: Personal-ID, Namn, Enhet, Befattning, Giltighet. Lägg inte in personnummer.</p>
              <div className="flex gap-3 flex-wrap items-center text-xs">
                <select className="ds-input" aria-label="Filtrera enhet" value={unitFilter} onChange={e=>setUnitFilter(e.target.value)}>
                  <option value="">Alla enheter</option>{units.map(x=><option key={x}>{x}</option>)}
                </select>
                <label className="flex items-center gap-1"><input type="checkbox" checked={withoutPhoto} onChange={e=>setWithoutPhoto(e.target.checked)}/>Endast utan foto</label>
                <IconActionButton action="open" type="button" className={btn} disabled={!filtered.length||busy} onClick={()=>selectPerson(filtered[0])}>Öppna första i filtret</IconActionButton>
              </div>
              <div className="max-h-44 overflow-auto divide-y divide-[var(--ds-border)] text-xs">
                {!filtered.length&&<p className="py-2 opacity-70">Inga personer i filtret.</p>}
                {filtered.map(p=><div key={p.id} className="flex items-center justify-between gap-2 py-1.5">
                  <label className="flex items-center gap-1"><input type="checkbox" aria-label={`Välj ${p.name} för utskrift`} disabled={!p.photo||busy}
                    checked={selected.includes(p.id)} onChange={e=>setSelected(prev=>e.target.checked?[...prev,p.id]:prev.filter(id=>id!==p.id))}/>
                    <span>{p.name} · {p.id}{!p.photo?' · utan foto':''}</span></label>
                  <IconActionButton action="open" type="button" className={btn} disabled={busy} title={`Öppna ${p.name}`} aria-label={`Öppna ${p.name}`} onClick={()=>selectPerson(p)}>Öppna</IconActionButton>
                </div>)}
              </div>
            </div>
            <label className={fieldClass}>Bildsökväg i Magicard CSV<input className="ds-input" value={prefix} onChange={e=>setPrefix(e.target.value)} maxLength={150}/></label>
            <p className="text-xs opacity-75">{printable.length} kort valda med foto. För Prima 4: välj CR80, 100 % och inga marginaler i utskriftsdialogen.</p>
            <div className="flex flex-wrap gap-2">
              <IconActionButton action="print" type="button" className={strong} disabled={!printable.length||busy} onClick={()=>void runOutput('print')}><Printer size={14} className="inline mr-1"/>Skriv ut CR80</IconActionButton>
              <button type="button" className={btn} disabled={!printable.length||busy} onClick={()=>void runOutput('cr80')}>CR80 PDF</button>
              <button type="button" className={btn} disabled={!printable.length||busy} onClick={()=>void runOutput('a4')}>A4 PDF</button>
              <button type="button" className={btn} disabled={!printable.length||busy} onClick={()=>void runOutput('zip')}>Magicard ZIP</button>
            </div>
            {busy&&<p role="status" className="text-xs">Förbereder valda kort…</p>}
          </>}
          </div>
        </div>
      </div>
    </section>
  </div>,document.body);
}
