import React from 'react';
import { Bell } from 'lucide-react';
import { formatReminderShortLabel } from '../utils/taskReminders.ts';
import { IconActionButton } from './IconActionButton';
export function LinkedReminderButton({onClick,when}:{onClick:()=>void;when?:string|null;iconOnly?:boolean}){
  const scheduled=when?formatReminderShortLabel(when):'';
  const label=scheduled?`Ändra påminnelse: ${scheduled}`:'Påminn mig';
  return <IconActionButton type="button" onClick={onClick} action="reminder" label={label} className="ds-btn-secondary cursor-pointer">
    <Bell size={15} aria-hidden="true" style={scheduled?{color:'var(--ds-accent)'}:undefined}/>
  </IconActionButton>;
}
