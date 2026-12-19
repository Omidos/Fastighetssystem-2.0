import type { PlannedAction, Project, Property, TodoItem, WorkOrder } from '../types/index.ts';

export interface ReminderTodoSource {
  sourceType: 'workorder' | 'project' | 'property' | 'action' | 'other';
  sourceId: string;
  title: string;
  remindAt: string;
  notes?: string;
  objectNo?: string;
  category?: TodoItem['category'];
}

export function buildReminderSourceKey(sourceType: ReminderTodoSource['sourceType'], sourceId: string): string {
  return `${sourceType}:${sourceId}`;
}

export type LinkedReminderRef = {sourceType: 'workorder'|'project'|'property'|'action'; sourceId:string};

export function parseLinkedReminder(ref: unknown): LinkedReminderRef | null {
  if(typeof ref!=='string')return null;
  const m=/^(workorder|project|property|action):([\p{L}\p{N}_.:-]{1,140})$/u.exec(ref);
  return m?{sourceType:m[1] as LinkedReminderRef['sourceType'],sourceId:m[2]}:null;
}
export function readTodoReminderRef(todo:Pick<TodoItem,'reminderSourceKey'|'notes'>):LinkedReminderRef|null {
  return parseLinkedReminder(todo.reminderSourceKey) ??
    parseLinkedReminder(/\[ref:((?:workorder|project|property|action):[^\]\s]+)\]\s*$/.exec(todo.notes||'')?.[1]);
}
export const linkedReminderLabels: Record<LinkedReminderRef['sourceType'],string> = {
  workorder:'Öppna ärendet', project:'Öppna projektet', property:'Öppna fastigheten', action:'Öppna åtgärden i Årshjulet',
};

export function buildProjectReminderSource(p:Project,properties:Property[]): ReminderTodoSource {
  const prop=properties.find(x=>x.id===p.propertyId);
  return {sourceType:'project',sourceId:p.id,title:`Påminnelse: ${[p.projectNumber,p.name].filter(Boolean).join(' – ')}`,remindAt:'',objectNo:prop?.objectNo,category:'projekt'};
}
export function buildPropertyReminderSource(p:Property): ReminderTodoSource {
  return {sourceType:'property',sourceId:p.id,title:`Påminnelse: ${p.name}`,remindAt:'',objectNo:p.objectNo,category:'allmänt'};
}
export function buildActionReminderSource(a:PlannedAction,properties:Property[]): ReminderTodoSource {
  const prop=properties.find(x=>x.id===a.propertyId);
  return {sourceType:'action',sourceId:a.id,title:`Påminnelse: ${a.title}`,remindAt:'',objectNo:prop?.objectNo,category:'allmänt'};
}

/**
 * Converts a YYYY-MM-DD date string (or ISO datetime string) into a reminderAt ISO string
 * defaulting to 09:00 local time for date-only inputs, plus YYYY-MM-DD dueDate.
 */
export function normalizeReminderSchedule(remindAtRaw: string): {
  dueDate: string;
  reminderAt: string;
} | null {
  const trimmed = (remindAtRaw || '').trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split('-').map(Number);
    const localDt = new Date(y, m - 1, d, 9, 0, 0, 0);
    if (localDt.getFullYear() !== y || localDt.getMonth() + 1 !== m || localDt.getDate() !== d) return null;
    return { dueDate: trimmed, reminderAt: localDt.toISOString() };
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return null;
  const dueDate = trimmed.slice(0, 10);
  return {
    dueDate,
    reminderAt: parsed.toISOString(),
  };
}

export function buildWorkOrderReminderSource(
  wo: WorkOrder,
  properties: Property[]
): ReminderTodoSource {
  const prop = properties.find((p) => p.id === wo.propertyId);
  const label = wo.caseNo ? `${wo.caseNo} – ${wo.title}` : wo.title;
  const noteParts = [
    prop ? `Lokal: ${prop.name}${prop.objectNo ? ` (${prop.objectNo})` : ''}` : null,
    wo.status ? `Status: ${wo.status}` : null,
    wo.assignedTo ? `Ansvarig: ${wo.assignedTo}` : null,
    wo.description ? wo.description.slice(0, 200) : null,
  ].filter(Boolean);

  return {
    sourceType: 'workorder',
    sourceId: wo.id,
    title: `Påminnelse: ${label}`,
    remindAt: wo.remindAt || '',
    notes: noteParts.join(' · '),
    objectNo: prop?.objectNo || prop?.propertyCode || undefined,
    category: 'drift',
  };
}

export interface ReminderTodoPlan {
  action: 'create' | 'update' | 'clear' | 'noop';
  existingTodoId?: string;
  payload?: Partial<TodoItem> & { text?: string };
}

/**
 * Pure planner that determines whether a reminder change should create, update, or clear
 * a linked personal To Do item for the active user without ever creating duplicates.
 */
export function planReminderTodoSync(params: {
  source: ReminderTodoSource;
  ownerUserId: string;
  existingTodos: TodoItem[];
}): ReminderTodoPlan {
  const { source, ownerUserId, existingTodos } = params;
  const sourceKey = buildReminderSourceKey(source.sourceType, source.sourceId);
  const marker = `[ref:${sourceKey}]`;

  const existing = existingTodos.find(
    (t) =>
      t.ownerUserId === ownerUserId &&
      (t.reminderSourceKey === sourceKey || (!t.reminderSourceKey && (t.notes || '').trim().endsWith(marker)))
  );

  const schedule = normalizeReminderSchedule(source.remindAt);

  if (!schedule) {
    if (!existing) return { action: 'noop' };
    return {
      action: 'clear',
      existingTodoId: existing.id,
      payload: {
        reminderAt: null,
        reminderDismissedAt: null,
        done: true,
      },
    };
  }

  const noteBody = source.notes?.trim() || '';

  if (existing) {
    return {
      action: 'update',
      existingTodoId: existing.id,
      payload: {
        text: source.title,
        title: source.title,
        ...(source.notes !== undefined && !existing.notes ? { notes: noteBody } : {}),
        reminderAt: schedule.reminderAt,
        reminderDismissedAt: null,
        objectNo: source.objectNo,
        category: source.category || existing.category || 'drift',
        done: false,
        reminderSourceKey: sourceKey,
      },
    };
  }

  return {
    action: 'create',
    payload: {
      text: source.title,
      title: source.title,
      notes: noteBody,
      done: false,
      reminderAt: schedule.reminderAt,
      reminderDismissedAt: null,
      objectNo: source.objectNo,
      category: source.category || 'drift',
      important: false,
      ownerUserId,
      reminderSourceKey: sourceKey,
    },
  };
}
