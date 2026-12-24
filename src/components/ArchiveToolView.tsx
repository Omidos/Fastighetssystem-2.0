import { IconActionButton } from './IconActionButton';
import React,{useEffect,useState} from 'react';
import {Archive, RotateCcw, Trash2} from 'lucide-react';
import {api} from '../services/api.ts';
import {ArchiveConfirmModal} from './ArchiveConfirmModal.tsx';

export function ArchiveToolView({onDataChanged}:{onDataChanged?:()=>void}) {
  const [data,setData]=useState<Awaited<ReturnType<typeof api.getAdminArchive>>|null>(null);
  const [selected,setSelected]=useState<string[]>([]);
  const [action,setAction]=useState<'restore'|'purge'|null>(null);
  const [notice,setNotice]=useState('');
  const [query,setQuery]=useState('');
  const refresh=async()=>{try{setData(await api.getAdminArchive());}catch(e){setNotice(e instanceof Error?e.message:'Kunde inte läsa arkivet.');}};
  useEffect(()=>{void refresh();},[]);
  const rows=[...(data?.properties||[]).map(r=>({...r,kind:'Fastighet',key:'p:'+r.id})),...(data?.occupancies||[]).map(r=>({...r,kind:'Verksamhet',key:'o:'+r.id,objectNo:undefined}))];
  const visible=rows.filter(r=>[r.name,r.address,r.objectNo,r.kind].join(' ').toLocaleLowerCase('sv').includes(query.toLocaleLowerCase('sv')));
  const checkbox=(key:string,checked:boolean)=>setSelected(prev=>checked?[...new Set([...prev,key])]:prev.filter(x=>x!==key));
  const purgeBlocked = Boolean(data?.syncEnabled && data?.syncReady === false);
  return <section className="ds-card p-4 space-y-3">
    <div className="flex items-center justify-between flex-wrap gap-2">
      <h2 className="font-semibold flex items-center gap-2"><Archive className="w-4 h-4"/>Arkiv ({rows.length})</h2>
      <input className="ds-input text-xs" placeholder="Sök i arkivet" value={query} onChange={e=>setQuery(e.target.value)}/>
    </div>
    <div className="flex flex-wrap gap-2">
      <button className="ds-btn-secondary text-xs" onClick={()=>setSelected(rows.map(r=>r.key))}>Markera hela arkivet</button>
      <button className="ds-btn-secondary text-xs" onClick={()=>setSelected([])}>Avmarkera alla</button>
      <IconActionButton action="reset" className="ds-btn-secondary text-xs inline-flex items-center gap-1" disabled={!selected.length} onClick={()=>setAction('restore')}><RotateCcw className="w-4 h-4"/>Återställ valda ({selected.length})</IconActionButton>
      <IconActionButton action="delete" className="ds-btn-secondary text-xs inline-flex items-center gap-1" disabled={!selected.length||purgeBlocked} onClick={()=>setAction('purge')}><Trash2 className="w-4 h-4"/>Rensa valda</IconActionButton>
    </div>
    {data?.syncEnabled && (
      <p className="text-xs text-[var(--ds-muted)]">
        {purgeBlocked
          ? (data.syncBlockReason || 'Permanent rensning väntar tills Team-Synk är ansluten utan konflikter.')
          : 'Team-Synk är aktiv: permanent rensning synkar först in kollegors ändringar, tar lokal säkerhetskopia och publicerar ett nytt nuläge så att kollegor får samma rensning automatiskt.'}
      </p>
    )}
    {notice&&<p role="status" className="text-xs font-medium">{notice}</p>}
    <div className="overflow-auto"><table className="w-full text-xs text-left"><thead><tr className="border-b border-[var(--ds-border)]"><th className="p-2"><input type="checkbox" aria-label="Markera synliga" checked={visible.length>0&&visible.every(r=>selected.includes(r.key))} onChange={e=>{const keys=visible.map(r=>r.key);setSelected(prev=>e.target.checked?[...new Set([...prev,...keys])]:prev.filter(x=>!keys.includes(x)));}}/></th><th>Typ</th><th>Obj.nr</th><th>Benämning</th><th>Adress</th><th>Arkiverad</th></tr></thead><tbody>
    {visible.map(r=><tr key={r.key} className="border-b border-[var(--ds-border-soft)]"><td className="p-2"><input type="checkbox" aria-label={'Markera '+r.name} checked={selected.includes(r.key)} onChange={e=>checkbox(r.key,e.target.checked)}/></td><td>{r.kind}</td><td>{r.objectNo||'–'}</td><td>{r.name}</td><td>{r.address}</td><td>{r.archivedAt?.slice(0,10)||'–'}</td></tr>)}
    </tbody></table>{data&&visible.length===0&&<p className="text-xs p-3">Inga arkiverade poster.</p>}</div>
    <ArchiveConfirmModal isOpen={!!action} title={action==='purge'?'Rensa arkiv permanent':'Återställ från arkiv'} description={<>{selected.length} valda poster. {action==='purge'?(data?.syncEnabled?'Tillhörande registerposter rensas permanent. Externa originalfiler lämnas kvar. Lokal säkerhetskopia tas före ändringen och rensningen sprids automatiskt till kollegor via Team-Synk.':'Tillhörande registerposter rensas också. Externa originalfiler lämnas kvar. Säkerhetskopia tas före ändringen.'):'Valda poster blir aktiva igen.'}</>} confirmLabel={action==='purge'?'Rensa permanent':'Återställ'} requireKeyword keyword={action==='purge'?'RENSA':'ÅTERSTÄLL'} onClose={()=>setAction(null)} onConfirm={async()=>{if(!action)return;try{const result=await api.adminArchiveAction(action,selected.filter(k=>k.startsWith('p:')).map(k=>k.slice(2)),selected.filter(k=>k.startsWith('o:')).map(k=>k.slice(2)));if(result.warning){setNotice(result.warning);}else if(action==='purge'&&result.syncedToTeam){setNotice(`${result.count} poster rensade permanent och publicerade till Team-Synk.`);}else{setNotice(`${result.count} poster ${action==='purge'?'rensade':'återställda'}.`);}setSelected([]);await refresh();onDataChanged?.();}catch(e){setNotice(e instanceof Error?e.message:'Arkivåtgärden misslyckades.');}}}/>
  </section>;
}
