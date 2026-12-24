import { IconActionButton } from './IconActionButton';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, Layers, X } from 'lucide-react';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { downloadOriginalDocument } from '../utils/originalDocument.ts';
import {
  cleanDrawingMarks, clampDrawingPosition, drawingLayerIds, drawingLayers, drawingMarkCode,
  drawingMarkerRadius, drawingProjectFileName, maxDrawingBytes, maxDrawingMarks, maxDrawingPages,
  type DrawingLayer, type DrawingMark,
} from '../utils/drawingMarks.ts';

GlobalWorkerOptions.workerSrc=workerUrl;
type Point={x:number;y:number};
type Props={blob:Blob; title:string; draftId:string; onClose:()=>void};
const center:Point={x:0.5,y:0.5};
const tagline='Placera markeringar på ritningen. Exporten innehåller alla markeringar och en teckenförklaring.';

export function DrawingLayerEditor({blob,title,draftId,onClose}:Props) {
  const [documentPdf,setDocumentPdf]=useState<PDFDocumentProxy>();
  const [page,setPage]=useState(1);
  const [zoom,setZoom]=useState(100);
  const [extent,setExtent]=useState<{width:number;height:number}>();
  const [layer,setLayer]=useState<DrawingLayer>('door');
  const [hidden,setHidden]=useState<DrawingLayer[]>([]);
  const [marks,setMarks]=useState<DrawingMark[]>([]);
  const [selected,setSelected]=useState<number>();
  const [moving,setMoving]=useState(false);
  const [cursor,setCursor]=useState(center);
  const [keyboardPosition,setKeyboardPosition]=useState(false);
  const [project,setProject]=useState('');
  const [status,setStatus]=useState('');
  const [openError,setOpenError]=useState('');
  const [saving,setSaving]=useState(false);
  const [savedDraft,setSavedDraft]=useState(false);
  const [draftKey,setDraftKey]=useState('');
  const [confirmClose,setConfirmClose]=useState(false);
  const [reloadable,setReloadable]=useState(false);
  const canvas=useRef<HTMLCanvasElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);

  useEffect(()=>{
    let cancelled=false;
    let loading: ReturnType<typeof getDocument> | undefined;
    closeButton.current?.focus();
    void (async()=>{
      try{
        if(!blob.size || blob.size>maxDrawingBytes) throw new Error('Välj en PDF på högst 50 MB.');
        const bytes=await blob.arrayBuffer();
        if(!new TextDecoder().decode(bytes.slice(0,1024)).includes('%PDF-')) throw new Error('Markeringar stöds på PDF-ritningar.');
        let key='';
        try{
          const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
          key='fastighet:drawing-layers:v1:'+draftId+':'+Array.from(digest,b=>b.toString(16).padStart(2,'0')).join('');
        }catch{/* Can still use and export the in-memory draft. */}
        if(cancelled)return;
        loading=getDocument({data:bytes,enableXfa:false,useWasm:false,useSystemFonts:true,useWorkerFetch:false,stopAtErrors:true});
        const pdf=await loading.promise;
        if(cancelled)return;
        if(!pdf.numPages || pdf.numPages>maxDrawingPages) throw new Error('Ritningslagret stöder PDF-filer med högst 100 sidor.');
        if(key){
          try{
            const raw=JSON.parse(localStorage.getItem(key) || '{}');
            setMarks(cleanDrawingMarks(raw?.marks,pdf.numPages));
            setProject(typeof raw?.project==='string'?raw.project.slice(0,100):'');
            setReloadable(Boolean(raw?.exported));
          }catch{/* A corrupt local draft never blocks the original. */}
        }
        setDraftKey(key);
        setDocumentPdf(pdf);
      }catch(error){
        if(!cancelled)setOpenError(error instanceof Error && (error.message.startsWith('Välj') || error.message.startsWith('Markeringar') || error.message.startsWith('Ritningslagret'))?error.message:
          'PDF-ritningen kunde inte öppnas. Kontrollera filen och att den inte är lösenordsskyddad.');
      }
    })();
    return ()=>{cancelled=true;void loading?.destroy().catch(()=>undefined);};
  },[blob,draftId]);

  useEffect(()=>{
    if(!draftKey || !documentPdf)return;
    try{
      localStorage.setItem(draftKey,JSON.stringify({marks,project,exported:reloadable}));
      setSavedDraft(true);
    }catch{setSavedDraft(false);}
  },[draftKey,documentPdf,marks,project,reloadable]);

  useEffect(()=>{
    if(!documentPdf)return;
    let cancelled=false;
    let pending: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
    setExtent(undefined);
    void (async()=>{
      try{
        const pdfPage=await documentPdf.getPage(page);
        if(cancelled || !canvas.current)return;
        const units=pdfPage.getViewport({scale:1});
        if(!(units.width>0 && units.height>0))throw new Error('Ogiltiga sidmått');
        const wanted=(Math.min(1900,1000*zoom/100))/units.width;
        const scale=Math.min(wanted,Math.sqrt(5_000_000/(units.width*units.height)),4000/units.height);
        const viewport=pdfPage.getViewport({scale});
        const element=canvas.current;
        element.width=Math.max(1,Math.floor(viewport.width));element.height=Math.max(1,Math.floor(viewport.height));
        pending=pdfPage.render({canvas:element,viewport});
        await pending.promise;
        if(!cancelled){setExtent({width:units.width,height:units.height});setOpenError('');}
      }catch{if(!cancelled)setOpenError('PDF-sidan kunde inte visas. Prova att öppna originalet separat.');}
    })();
    return ()=>{cancelled=true;pending?.cancel();};
  },[documentPdf,page,zoom]);

  function selectLayer(next:DrawingLayer) {
    setLayer(next);setMoving(false);setSelected(undefined);
    setHidden(prev=>prev.filter(item=>item!==next));
  }
  const changed=()=>{setReloadable(false);setStatus('');};
  function place(point:Point) {
    if(!extent || saving || confirmClose)return;
    if(hidden.includes(layer) && !moving){setStatus('Visa lagret innan du placerar en markering.');return;}
    const coords={x:clampDrawingPosition(point.x),y:clampDrawingPosition(point.y)};
    if(moving && selected!==undefined){
      setMarks(prev=>prev.map(m=>m.id===selected?{...m,...coords}:m));
      setMoving(false);changed();return;
    }
    if(marks.length>=maxDrawingMarks){setStatus('Högst 300 markeringar per ritning.');return;}
    const id=Math.max(0,...marks.map(m=>m.id))+1;
    setMarks(prev=>[...prev,{id,layer,page,...coords,label:''}]);
    setSelected(id);changed();
  }
  const active=marks.find(m=>m.id===selected && m.page===page);
  function close() {
    if(saving)return;
    if(marks.length && !savedDraft && !reloadable){setConfirmClose(true);return;}
    onClose();
  }
  async function exportCopy(){
    if(!documentPdf||!marks.length||saving)return;
    setSaving(true);setStatus('Skapar projektkopia…');
    try{
      const {makeDrawingProjectPdf}=await import('../utils/drawingProjectPdf.ts');
      const file=await makeDrawingProjectPdf(blob,documentPdf,marks,project.trim()||title);
      downloadOriginalDocument(file,drawingProjectFileName(project.trim() ? project+' - '+title : title));
      setReloadable(true);
      setStatus('Projektkopian är nedladdad. Originalet är oförändrat.');
    }catch{
      setStatus('Projektkopian kunde inte skapas. Utkastet är kvar. Kontrollera att originalet är en oskyddad PDF.');
    }finally{setSaving(false);}
  }
  const pageMarks=marks.filter(m=>m.page===page);
  const markerSize=extent?drawingMarkerRadius(extent.width,extent.height):0;

  return createPortal(<div className="ds-modal-backdrop z-[80]">
    <section className="ds-modal-panel flex !max-w-[96vw] !w-[96vw] !max-h-[93dvh] flex-col overflow-hidden"
      role="dialog" aria-modal="true" aria-labelledby="drawing-layer-title"
      onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();close();}}}>
      <header className="flex items-start justify-between border-b border-[var(--ds-border)] p-3 sm:p-4">
        <div className="min-w-0">
          <h2 id="drawing-layer-title" className="font-bold flex items-center gap-2"><Layers size={17}/>Ritningslager</h2>
          <p className="text-xs truncate opacity-75">{title}</p>
        </div>
        <IconActionButton action="close" ref={closeButton} type="button" className="ds-icon-btn ds-btn-secondary" title="Stäng ritningslager" aria-label="Stäng ritningslager" disabled={saving} onClick={close}><X size={16}/></IconActionButton>
      </header>
      {openError && <p role="alert" className="p-3 text-sm">{openError}</p>}
      {!documentPdf&&!openError&&<p role="status" className="p-3 text-sm">Öppnar PDF-ritningen…</p>}
      {confirmClose && <div role="alert" className="p-3 text-sm space-y-2">
        <p>Utkastet kunde inte sparas i den här webbläsaren. Vill du stänga och förlora markeringarna?</p>
        <div className="flex gap-2"><button type="button" className="ds-btn-secondary text-sm" onClick={()=>setConfirmClose(false)}>Fortsätt redigera</button>
          <button type="button" className="ds-btn-danger text-sm" onClick={onClose}>Stäng utan att spara</button></div>
      </div>}
      {documentPdf && <div className="min-h-0 overflow-auto">
        <div className="border-b border-[var(--ds-border)] p-3 space-y-2">
          <div className="flex flex-wrap gap-2 items-end">
            <label className="grid gap-1 text-xs">Lägg till
              <select className="ds-input" value={layer} disabled={saving} onChange={e=>selectLayer(e.target.value as DrawingLayer)}>
                {drawingLayerIds.map(k=><option key={k} value={k}>{drawingLayers[k].type}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs">Blad
              <select className="ds-input" value={page} disabled={saving} onChange={e=>{setPage(Number(e.target.value));setMoving(false);setSelected(undefined);setCursor(center);}}>
                {Array.from({length:documentPdf.numPages},(_,i)=><option value={i+1} key={i}>{i+1} av {documentPdf.numPages}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs">Zoom
              <select className="ds-input" value={zoom} disabled={saving} onChange={e=>setZoom(Number(e.target.value))}>
                {[100,125,150,200].map(z=><option value={z} key={z}>{z} %</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs flex-1 min-w-36">Projektnamn (valfritt)
              <input className="ds-input" value={project} maxLength={100} disabled={saving} onChange={e=>{setProject(e.target.value);changed();}}/>
            </label>
            <IconActionButton action="export" type="button" className="ds-btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1"
              disabled={saving||!marks.length||confirmClose} onClick={()=>void exportCopy()}><Download size={15}/>Ladda ner projektkopia</IconActionButton>
          </div>
          <p className="text-xs opacity-75">{moving?'Klicka på den nya platsen.':tagline}</p>
          {status&&<p role="status" className="text-xs">{status}</p>}
        </div>
        <div className="flex flex-col lg:flex-row">
          <div className="min-w-0 flex-1 overflow-auto p-2 sm:p-3 bg-[var(--ds-surface-2)]">
            <div className="relative mx-auto bg-white shadow-sm" style={{width:zoom+'%',maxWidth:1000*zoom/100,aspectRatio:extent?extent.width/extent.height:undefined}}>
              <canvas ref={canvas} className="block w-full" style={{visibility:extent?'visible':'hidden'}} aria-hidden="true"/>
              {extent&&<button type="button" className="absolute inset-0 w-full cursor-crosshair touch-pan-x touch-pan-y"
                aria-label="Placera på ritningen" title="Klicka för att placera. Med tangentbord: piltangenter och Enter."
                disabled={saving||confirmClose} onFocus={()=>setKeyboardPosition(true)} onBlur={()=>setKeyboardPosition(false)}
                onClick={e=>{
                  if(!e.detail){place(cursor);return;}
                  const r=e.currentTarget.getBoundingClientRect();
                  place({x:(e.clientX-r.left)/r.width,y:(e.clientY-r.top)/r.height});
                }} onKeyDown={e=>{
                  const steps:Record<string,Point>={ArrowLeft:{x:-.015,y:0},ArrowRight:{x:.015,y:0},ArrowUp:{x:0,y:-.015},ArrowDown:{x:0,y:.015}};
                  const d=steps[e.key];
                  if(d){e.preventDefault();setCursor(p=>({x:clampDrawingPosition(p.x+d.x),y:clampDrawingPosition(p.y+d.y)}));}
                }}>
                <svg className="pointer-events-none absolute inset-0 w-full h-full" viewBox={`0 0 ${extent.width} ${extent.height}`} aria-hidden="true">
                  {pageMarks.filter(m=>!hidden.includes(m.layer)).map(m=><g key={m.id} transform={`translate(${m.x*extent.width},${m.y*extent.height})`}>
                    <circle r={markerSize} fill="white" stroke={m.id===selected?'#2d6c58':'#21473b'} strokeWidth={markerSize*(m.id === selected ? 0.22 : 0.15)}/>
                    <text textAnchor="middle" dominantBaseline="central" fill="#21473b" fontWeight="bold" fontFamily="Arial"
                      fontSize={markerSize*(drawingMarkCode(m).length <= 3 ? 0.9 : 0.68)}>{drawingMarkCode(m)}</text>
                  </g>)}
                  {keyboardPosition&&<g transform={`translate(${cursor.x*extent.width},${cursor.y*extent.height})`} stroke="#21473b" strokeWidth="1.5">
                    <path d="M -6 0 H 6 M 0 -6 V 6" fill="none"/>
                  </g>}
                </svg>
              </button>}
            </div>
          </div>
          <aside className="p-3 space-y-3 lg:w-64 xl:w-72 flex-shrink-0 border-l border-[var(--ds-border)]">
            <details open>
              <summary className="cursor-pointer text-xs font-bold">Visa lager</summary>
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-xs">
                {drawingLayerIds.map(k=><label key={k} className="flex gap-1.5 items-center">
                  <input type="checkbox" checked={!hidden.includes(k)} onChange={e=>setHidden(prev=>e.target.checked?prev.filter(x=>x!==k):[...prev,k])}/>
                  {drawingLayers[k].name} ({marks.filter(m=>m.layer===k).length})
                </label>)}
              </div>
            </details>
            <div className="space-y-2">
              <label className="grid gap-1 text-xs font-medium">Markering på aktuellt blad
                <select className="ds-input" value={active?.id??''} onChange={e=>{setSelected(e.target.value?Number(e.target.value):undefined);setMoving(false);}} disabled={saving}>
                  <option value="">Välj markering</option>
                  {pageMarks.map(m=><option key={m.id} value={m.id}>{drawingMarkCode(m)} · {m.label||drawingLayers[m.layer].type}</option>)}
                </select>
              </label>
              {active&&<>
                <label className="grid gap-1 text-xs">Beteckning eller notering
                  <input className="ds-input" value={active.label} maxLength={70} disabled={saving}
                    onChange={e=>{const label=e.target.value;setMarks(prev=>prev.map(m=>m.id===active.id?{...m,label}:m));changed();}}/>
                </label>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" className="ds-btn-secondary text-xs px-2" disabled={saving} onClick={()=>{setMoving(v=>!v);setHidden(prev=>prev.filter(x=>x!==active.layer));}}>
                    {moving?'Avbryt flytt':'Flytta'}
                  </button>
                  <IconActionButton action="delete" type="button" className="ds-btn-secondary text-xs px-2" disabled={saving} onClick={()=>{setMarks(prev=>prev.filter(m=>m.id!==active.id));setSelected(undefined);setMoving(false);changed();}}>
                    Ta bort markering
                  </IconActionButton>
                </div>
              </>}
            </div>
            <p className="text-xs opacity-75">{marks.length} markeringar totalt. {savedDraft?'Utkastet sparas i den här webbläsaren.':'Utkastet sparas inte automatiskt här.'}</p>
          </aside>
        </div>
      </div>}
    </section>
  </div>,document.body);
}
