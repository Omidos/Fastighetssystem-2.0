import {describe,expect,it} from 'vitest';
import {normalizeReminderSchedule, parseLinkedReminder, planReminderTodoSync, readTodoReminderRef, type ReminderTodoSource} from './reminderTodoSync.ts';
import type {TodoItem} from '../types/index.ts';
const source:ReminderTodoSource={sourceType:'project',sourceId:'p-a',title:'Provprojekt',remindAt:'2027-01-21T11:30:00.000Z'};
function todo(ownerUserId:string,id:string,ref?:string):TodoItem {
  return {id,ownerUserId,text:'Prov',done:false,category:'projekt',createdAt:'2026-01-01',...(ref?{reminderSourceKey:ref}:{notes:'[ref:project:p-a]'})};
}
describe('Personal linked reminders',()=>{
  it('creates a personal job without inventing a deadline',()=>{
    const r=planReminderTodoSync({source,ownerUserId:'own',existingTodos:[todo('other','other','project:p-a')]});
    expect(r.action).toBe('create');
    expect(r.payload).toMatchObject({reminderSourceKey:'project:p-a',reminderAt:source.remindAt,ownerUserId:'own'});
    expect(r.payload?.dueDate).toBeUndefined();
  });
  it('reuses the same owned entry, including legacy pointers, and clears without deleting',()=>{
    const prev=todo('own','mine');
    const r=planReminderTodoSync({source,ownerUserId:'own',existingTodos:[prev]});
    expect(r).toMatchObject({action:'update',existingTodoId:'mine'});
    expect(planReminderTodoSync({source:{...source,remindAt:''},ownerUserId:'own',existingTodos:[prev]})).toMatchObject({action:'clear',payload:{done:true,reminderAt:null}});
  });
  it('rejects invalid keys and dates',()=>{
    expect(normalizeReminderSchedule('2027-02-31')).toBeNull();
    expect(parseLinkedReminder('https://obehörig')).toBeNull();
    expect(readTodoReminderRef({notes:'Prov\n[ref:workorder:wo-123]'})).toEqual({sourceType:'workorder',sourceId:'wo-123'});
  });
});

import { compareOverviewTasks } from './taskReminders.ts';

it('orders starred jobs before closer ones, nearest dates next, and undated tasks last',()=>{
  const now=Date.parse('2027-01-21T11:00:00Z');
  const items=[
    {...todo('own','none'),createdAt:'2027-01-10'},
    {...todo('own','far'),reminderAt:'2027-01-25T10:00:00Z'},
    {...todo('own','close'),reminderAt:'2027-01-21T11:30:00Z'},
    {...todo('own','star'),important:true,reminderAt:'2027-01-22T11:30:00Z'},
  ];
  items.sort((a,b)=>compareOverviewTasks(a,b,now));
  expect(items.map(x=>x.id)).toEqual(['star','close','far','none']);
});
