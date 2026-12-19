import React from 'react';
import {Bell} from 'lucide-react';
import {formatReminderShortLabel} from '../utils/taskReminders.ts';

export function LinkedReminderButton({onClick,when,iconOnly=false}:{onClick:()=>void;when?:string|null;iconOnly?:boolean}){
  const scheduled=when?formatReminderShortLabel(when):'';
  const label=scheduled?'Ändra påminnelse':'Påminn mig';
  return <button type="button" onClick={onClick} aria-label={label}
    title={scheduled?`${label}: ${scheduled}`:label}
    className={iconOnly?'ds-btn-secondary ds-icon-btn cursor-pointer':'ds-btn-secondary inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs cursor-pointer'}>
    <Bell size={15} aria-hidden="true" style={scheduled?{color:'var(--ds-accent)'}:undefined}/>
    {!iconOnly&&<span>{scheduled||label}</span>}
  </button>;
}
