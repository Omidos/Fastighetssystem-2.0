import type { TodoItem } from '../types/index.ts';

export type ReminderPresetKey = '1h' | 'tomorrow_08' | 'next_week';

const SV_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'maj',
  'jun',
  'jul',
  'aug',
  'sep',
  'okt',
  'nov',
  'dec',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function localIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function computeReminderPreset(
  preset: ReminderPresetKey,
  now: Date = new Date()
): string {
  if (preset === '1h') {
    const next = new Date(now.getTime() + 60 * 60 * 1000);
    next.setSeconds(0, 0);
    return next.toISOString();
  }
  if (preset === 'tomorrow_08') {
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 8, 0, 0, 0);
    return next.toISOString();
  }
  // 'next_week': nästa måndag kl 08:00
  const dow = now.getDay();
  const delta = dow === 0 ? 1 : 8 - dow;
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta, 8, 0, 0, 0);
  return next.toISOString();
}

export function computeSnoozeIso(minutes = 15, now: Date = new Date()): string {
  const next = new Date(now.getTime() + minutes * 60 * 1000);
  next.setSeconds(0, 0);
  return next.toISOString();
}

export function toLocalDateTimeInput(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}`;
}

export function fromLocalDateTimeInput(val: string): string | null {
  const clean = (val || '').trim();
  if (!clean) return null;
  const d = new Date(clean);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export function isTodoReminderActive(todo: Pick<TodoItem, 'done' | 'reminderAt'>): boolean {
  if (todo.done || !todo.reminderAt) return false;
  return Number.isFinite(Date.parse(todo.reminderAt));
}

export function isTodoReminderDue(
  todo: Pick<TodoItem, 'done' | 'reminderAt'>,
  now: Date = new Date()
): boolean {
  if (!isTodoReminderActive(todo) || !todo.reminderAt) return false;
  return Date.parse(todo.reminderAt) <= now.getTime();
}

export function isTodoReminderDismissed(
  todo: Pick<TodoItem, 'reminderAt' | 'reminderDismissedAt'>
): boolean {
  if (!todo.reminderAt || !todo.reminderDismissedAt) return false;
  const remTs = Date.parse(todo.reminderAt);
  const disTs = Date.parse(todo.reminderDismissedAt);
  return Number.isFinite(remTs) && Number.isFinite(disTs) && disTs >= remTs;
}

export function formatReminderShortLabel(iso?: string | null, now: Date = new Date()): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const timeStr = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  const todayIso = localIsoDate(now);
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const targetIso = localIsoDate(d);

  if (targetIso === todayIso) return `Idag ${timeStr}`;
  if (targetIso === localIsoDate(tomorrow)) return `Imorgon ${timeStr}`;
  if (targetIso === localIsoDate(yesterday)) return `Igår ${timeStr}`;
  return `${d.getDate()} ${SV_MONTHS[d.getMonth()]} ${timeStr}`;
}

export async function requestBrowserNotificationPermission(): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  try {
    if (Notification.permission === 'default') {
      await Notification.requestPermission();
    }
  } catch {
    // Ignorera om webbläsaren blockerar notisfrågan
  }
}

export function fireBrowserTaskReminder(todo: Pick<TodoItem, 'id' | 'title' | 'text' | 'notes' | 'objectNo'>): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    const label = (todo.title || todo.text || 'Uppgift').trim();
    const extra = [todo.objectNo ? `Objekt ${todo.objectNo}` : '', todo.notes || '']
      .filter(Boolean)
      .join(' · ');
    new Notification(`Påminnelse: ${label}`, {
      body: extra || 'Dags att ta hand om din uppgift i Omni.',
      tag: `omni-todo-reminder-${todo.id}`,
    });
  } catch {
    // Ignorera webbläsarfel (t.ex. Safari/iOS PWA utan SW)
  }
}

/** Starred tasks first; within a priority, the nearest explicit date or reminder wins. */
export function compareOverviewTasks(
  a: Pick<TodoItem,'important'|'dueDate'|'dueTime'|'reminderAt'|'createdAt'>,
  b: Pick<TodoItem,'important'|'dueDate'|'dueTime'|'reminderAt'|'createdAt'>,
  now: number,
  remindersOnly = false,
): number {
  const priority=Number(Boolean(b.important))-Number(Boolean(a.important));
  if(priority)return priority;
  function distance(item: typeof a) {
    const dates=[Date.parse(item.reminderAt || '')];
    if(!remindersOnly && item.dueDate) dates.push(Date.parse(item.dueDate+'T'+(item.dueTime || '12:00')));
    return Math.min(Infinity,...dates.filter(Number.isFinite).map(d=>Math.abs(d-now)));
  }
  const ad=distance(a),bd=distance(b);
  return ad===bd ? (b.createdAt||'').localeCompare(a.createdAt||'') : ad-bd;
}
