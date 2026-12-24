import { IconActionButton } from './IconActionButton';
import React,{useState} from 'react';
import {createPortal} from 'react-dom';
import {Bell} from 'lucide-react';
import type {ReminderTodoSource} from '../utils/reminderTodoSync.ts';
import {fromLocalDateTimeInput,toLocalDateTimeInput,computeReminderPreset} from '../utils/taskReminders.ts';

export function LinkedReminderModal({source,current,initialValue,onCancel,onSave}:{
  source:ReminderTodoSource;current?:string|null;initialValue?:string;onCancel:()=>void;
  onSave:(when:string|null)=>Promise<void>;
}){
  const [time,setTime]=useState(()=>toLocalDateTimeInput(current||initialValue||''));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function submit(when:string|null){
    setBusy(true);setError('');
    try{await onSave(when);}
    catch(e){setError(e instanceof Error?e.message:'Påminnelsen kunde inte sparas.');}
    finally{setBusy(false);}
  }
  const timestamp=fromLocalDateTimeInput(time);
  return createPortal(<div className="ds-modal-backdrop z-[95]" role="dialog" aria-modal="true" aria-labelledby="linked-reminder-title"
    onMouseDown={e=>{if(!busy&&e.currentTarget===e.target)onCancel();}}
    onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();if(!busy)onCancel();}}}>
    <form className="ds-modal-panel !max-w-sm p-4 space-y-3" onSubmit={e=>{e.preventDefault();if(!busy&&timestamp)void submit(timestamp);}}>
      <h2 id="linked-reminder-title" className="font-bold text-sm inline-flex items-center gap-2"><Bell size={16}/>Påminn mig</h2>
      <p className="text-sm break-words">{source.title.replace(/^Påminnelse: /,'')}</p>
      <label className="grid gap-1 text-xs">Datum och tid för påminnelse
        <input type="datetime-local" value={time} onChange={e=>setTime(e.target.value)} className="ds-input w-full" required autoFocus disabled={busy}/>
      </label>
      <label className="grid gap-1 text-xs">Snabbval
        <select className="ds-input" value="" disabled={busy} onChange={e=>{
          const key=e.target.value;
          if(key==='1h'||key==='tomorrow_08'||key==='next_week')setTime(toLocalDateTimeInput(computeReminderPreset(key)));
        }}>
          <option value="">Välj snabbpåminnelse…</option><option value="1h">Om 1 timme</option>
          <option value="tomorrow_08">Imorgon kl. 08:00</option><option value="next_week">Nästa vecka kl. 08:00</option>
        </select>
      </label>
      <p className="text-xs opacity-75">Sparas i Mina uppgifter på Översikten, med länk tillbaka hit.</p>
      {error&&<p role="alert" className="text-xs" style={{color:'var(--ds-danger)'}}>{error}</p>}
      <div className="flex flex-wrap gap-2 justify-end">
        {current&&<IconActionButton action="delete" type="button" className="ds-btn-secondary text-xs px-2.5 py-1.5 mr-auto" disabled={busy} onClick={()=>void submit(null)}>Ta bort påminnelse</IconActionButton>}
        <button type="button" className="ds-btn-secondary text-xs px-2.5 py-1.5" disabled={busy} onClick={onCancel}>Avbryt</button>
        <button type="submit" className="ds-btn-primary text-xs px-2.5 py-1.5" disabled={busy||!timestamp}>Spara påminnelse</button>
      </div>
    </form>
  </div>,document.body);
}
