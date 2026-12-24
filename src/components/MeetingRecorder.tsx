import { IconActionButton } from './IconActionButton';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Mic, Square, X } from 'lucide-react';

const maxSeconds = 60 * 60;
const maxBytes = 64 * 1024 * 1024;
type Phase='idle'|'starting'|'recording'|'stopping'|'mp3';
const formatDuration = (t:number) => [Math.floor(t/60),t%60].map(n=>String(n).padStart(2,'0')).join(':');

function downloadLocal(blob:Blob,name:string) {
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a'); a.href=url; a.download=name; a.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),30_000);
}

export function MeetingRecorder({meetingTitle,onClose}:{meetingTitle:string;onClose:()=>void}){
  const [phase,setPhase]=useState<Phase>('idle');
  const [seconds,setSeconds]=useState(0);
  const [recording,setRecording]=useState<Blob>();
  const [playUrl,setPlayUrl]=useState('');
  const [transcript,setTranscript]=useState('');
  const [feedback,setFeedback]=useState('');
  const [readyToRecord,setReadyToRecord]=useState(false);
  const [audioSaved,setAudioSaved]=useState(false);
  const [confirmClose,setConfirmClose]=useState(false);
  const [progress,setProgress]=useState('');
  const capture=useRef<MediaRecorder | undefined>(undefined);
  const activeStream=useRef<MediaStream | undefined>(undefined);
  const alive=useRef(true);
  const worker=useRef<Worker | undefined>(undefined);
  const mp3Worker=useRef<Worker | undefined>(undefined);
  const job=useRef(0);
  const startAt=useRef(0);
  const focus=useRef<HTMLHeadingElement>(null);

  useEffect(()=>{
    alive.current=true;
    focus.current?.focus();
    return ()=>{
      alive.current=false;
      job.current++;
      activeStream.current?.getTracks().forEach(t=>t.stop());
      worker.current?.terminate();
      mp3Worker.current?.terminate();
    };
  },[]);
  useEffect(()=>{
    if(!recording){setPlayUrl('');return;}
    const url=URL.createObjectURL(recording);
    setPlayUrl(url);
    return ()=>URL.revokeObjectURL(url);
  },[recording]);
  const blocked=phase!=='idle';
  useEffect(()=>{
    if(!blocked && !recording && !transcript.trim()) return;
    const prevent=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',prevent);
    return ()=>window.removeEventListener('beforeunload',prevent);
  },[blocked,recording,transcript]);
  useEffect(()=>{
    if(phase!=='recording') return;
    const timer=window.setInterval(()=>{
      const now=Math.floor((Date.now()-startAt.current)/1000);
      setSeconds(Math.min(now,maxSeconds));
      if(now>=maxSeconds&&capture.current?.state==='recording') {
        setPhase('stopping');capture.current.stop();
      }
    },250);
    return ()=>window.clearInterval(timer);
  },[phase]);

  async function prepareMp3(original:Blob){
    setPhase('mp3');
    const fallback=()=>{
      if(!alive.current) return;
      setRecording(original);setAudioSaved(false);setPhase('idle');
      setFeedback('MP3 kunde inte skapas. Du kan spara inspelningen i originalformat.');
    };
    try{
      const context=new OfflineAudioContext(1,1,24000);
      const decoded=await context.decodeAudioData(await original.arrayBuffer());
      if(!alive.current) return;
      if(decoded.duration>maxSeconds+2) throw new Error('Recording too long');
      const channels=Array.from({length:decoded.numberOfChannels},(_,index)=>decoded.getChannelData(index).slice());
      const encoder=new Worker(new URL('../utils/meetingMp3.worker.ts',import.meta.url),{type:'module'});
      mp3Worker.current=encoder;
      const finish=()=>{encoder.terminate();mp3Worker.current=undefined;};
      encoder.onmessage=({data})=>{
        finish();
        if(!alive.current) return;
        if(!data.audio?.size){fallback();return;}
        setRecording(data.audio);setAudioSaved(false);setPhase('idle');
      };
      encoder.onerror=()=>{finish();fallback();};
      encoder.onmessageerror=()=>{finish();fallback();};
      try{encoder.postMessage({channels,rate:decoded.sampleRate},channels.map(channel=>channel.buffer));}
      catch{finish();fallback();}
    }catch{fallback();}
  }

  async function begin(){
    if(blocked||!readyToRecord||recording) return;
    if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder==='undefined') {
      setFeedback('Mikrofonen kräver localhost eller HTTPS och en webbläsare med stöd för inspelning. Du kan läsa in en ljudfil i stället.');return;
    }
    setPhase('starting');setFeedback('');setSeconds(0);
    try {
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:{ideal:1}},video:false});
      if(!alive.current){stream.getTracks().forEach(t=>t.stop());return;}
      activeStream.current=stream;
      const mime=['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus'].find(name=>MediaRecorder.isTypeSupported(name));
      const recorder=new MediaRecorder(stream,{...(mime?{mimeType:mime}:{}),audioBitsPerSecond:64000});
      const parts:Blob[]=[];
      let bytes=0;
      const stop=()=>stream.getTracks().forEach(t=>t.stop());
      recorder.ondataavailable=e=>{
        if(e.data.size){parts.push(e.data);bytes+=e.data.size;}
        if(bytes>=maxBytes && recorder.state==='recording'){setPhase('stopping');recorder.stop();}
      };
      recorder.onerror=()=>{stop(); if(alive.current) setFeedback('Inspelningen avbröts av webbläsaren. Kontrollera det ljud som hann spelas in.');};
      recorder.onstop=()=>{
        stop();
        if(!alive.current) return;
        capture.current=undefined;
        setSeconds(Math.min(maxSeconds,Math.floor((Date.now()-startAt.current)/1000)));
        const result=new Blob(parts,{type:recorder.mimeType||parts[0]?.type||'audio/webm'});
        if(result.size) void prepareMp3(result);
        else {setFeedback('Inget ljud sparades. Kontrollera mikrofonen och försök igen.');setPhase('idle');}
      };
      capture.current=recorder;
      startAt.current=Date.now();
      recorder.start(1000);
      setPhase('recording');
    }catch(error){
      activeStream.current?.getTracks().forEach(t=>t.stop());
      if(!alive.current)return;
      setPhase('idle');
      setFeedback(error instanceof DOMException && error.name==='NotAllowedError'?'Mikrofonåtkomst nekades. Tillåt mikrofonen i webbläsaren och försök igen.':'Mikrofonen kunde inte starta.');
    }
  }

  async function copy(){
    try{await navigator.clipboard.writeText(transcript);setFeedback('Texten är kopierad. Inget har skickats till Copilot.');}
    catch{setFeedback('Urklipp är inte tillgängligt. Använd Spara text eller markera och kopiera själv.');}
  }
  function close(){
    if(blocked)return;
    if(recording||transcript.trim()){setConfirmClose(true);return;}onClose();
  }

  return createPortal(<div className="ds-modal-backdrop z-[80]">
    <section className="ds-modal-panel max-w-2xl p-4 sm:p-5 space-y-3 overflow-y-auto" role="dialog" aria-modal="true" aria-labelledby="meeting-record-title">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 ref={focus} tabIndex={-1} id="meeting-record-title" className="font-bold">Spela in och anteckna</h3>
          <p className="text-xs" style={{color:'var(--ds-muted)'}}>{meetingTitle}</p>
        </div>
        <IconActionButton action="close" type="button" className="ds-icon-btn ds-btn-secondary" title="Stäng inspelning" aria-label="Stäng inspelning" disabled={blocked} onClick={close}><X size={16}/></IconActionButton>
      </div>
      {confirmClose && <div role="alert" className="ds-card p-3 space-y-2 text-sm">
        <p>Stäng och släng ljud och text som finns kvar här? Filer som du redan sparat på enheten påverkas inte.</p>
        <div className="flex gap-2"><button type="button" className="ds-btn-secondary px-2 py-1" onClick={()=>setConfirmClose(false)}>Fortsätt här</button>
          <IconActionButton action="close" type="button" className="ds-btn-danger px-2 py-1" onClick={onClose}>Stäng och släng</IconActionButton></div>
      </div>}
      <p className="text-xs" style={{color:'var(--ds-muted)'}}>Ljud och text skickas inte från den här enheten. De sparas inte i Fastighetssystem. Håll fliken öppen och spara ljudfilen om du vill fortsätta på kontoret.</p>
      {!recording && <label className="flex gap-2 items-start text-sm">
        <input type="checkbox" checked={readyToRecord} disabled={blocked} onChange={e=>setReadyToRecord(e.target.checked)} />
        Jag har informerat deltagarna om inspelningen.
      </label>}
      <div className="flex flex-wrap gap-2 items-center">
        {!recording&&phase!=='recording'&&phase!=='stopping'&&phase!=='mp3'&&<button type="button" className="ds-btn-primary px-3 py-1.5 inline-flex gap-1 items-center text-sm"
          disabled={blocked||!readyToRecord} onClick={()=>void begin()}><Mic size={16}/>Starta inspelning</button>}
        {phase==='recording'&&<>
          <span role="status" className="text-sm font-bold" style={{color:'var(--ds-danger)'}}>Spelar in · {formatDuration(seconds)}</span>
          <button className="ds-btn-secondary px-3 py-1.5 inline-flex gap-1 items-center text-sm" type="button" onClick={()=>{
            if(capture.current?.state==='recording'){setPhase('stopping');capture.current.stop();}
          }}><Square size={15}/>Stoppa inspelning</button>
        </>}
        {phase==='stopping'&&<span role="status" className="text-sm">Avslutar inspelningen…</span>}
        {phase==='mp3'&&<span role="status" className="text-sm">Gör ljudfilen mindre (MP3)…</span>}
        {!recording&&<label className="grid gap-1 text-xs">Öppna sparad ljudfil
          <input type="file" accept="audio/*,.m4a,.mp4,.webm,.ogg,.wav,.mp3" disabled={blocked} onChange={e=>{
            const file=e.target.files?.[0]; e.target.value='';
            if(!file)return;
            if(file.size>maxBytes||!file.size){setFeedback('Välj en ljudfil på högst 64 MB.');return;}
            setRecording(file);setAudioSaved(true);setFeedback('');
          }}/>
        </label>}
      </div>
      {recording&&<div className="space-y-2">
        {playUrl&&<audio aria-label="Lyssna på inspelningen" controls src={playUrl} className="w-full"/>}
        <div className="flex flex-wrap gap-2">
          <IconActionButton action="export" type="button" className="ds-btn-secondary text-sm px-3 py-1.5" onClick={()=>{
            if(recording instanceof File){downloadLocal(recording,recording.name);setAudioSaved(true);return;}
            const ext=recording.type.includes('mp4')?'m4a':recording.type.includes('ogg')?'ogg':recording.type.includes('wav')?'wav':
              recording.type.includes('mpeg')?'mp3':'webm';
            downloadLocal(recording,`fastighet-mote.${ext}`);setAudioSaved(true);
          }}>{recording.type==='audio/mpeg'?(audioSaved?'Spara MP3 igen':'Spara MP3'):(audioSaved?'Spara ljudfil igen':'Spara ljudfil')}</IconActionButton>
        </div>
        <p className="text-xs" style={{color:'var(--ds-muted)'}}>MP3 i mono: cirka 22 MB per timme. Upp till 60 minuter. Ljudet behandlas lokalt. Längre möten kan ta tid.</p>
      </div>}
      {progress&&<p role="status" className="text-sm">{progress}</p>}
      {<div className="grid gap-2">
        <label className="grid gap-1 text-sm font-medium">Skriv mötesanteckningar
          <textarea className="ds-input min-h-32" rows={6} value={transcript} onChange={e=>setTranscript(e.target.value)}/>
        </label>
        <div className="flex gap-2 flex-wrap">
          <IconActionButton action="copy" type="button" className="ds-btn-primary text-sm px-3 py-1.5" disabled={!transcript.trim()} onClick={()=>void copy()}>Kopiera text</IconActionButton>
          <IconActionButton action="export" type="button" className="ds-btn-secondary text-sm px-3 py-1.5" disabled={!transcript.trim()}
            onClick={()=>downloadLocal(new Blob([transcript],{type:'text/plain;charset=utf-8'}),'fastighet-motestext.txt')}>Spara text</IconActionButton>
        </div>
      </div>}
      {feedback&&<p role="status" className="text-sm">{feedback}</p>}
    </section>
  </div>,document.body);
}
