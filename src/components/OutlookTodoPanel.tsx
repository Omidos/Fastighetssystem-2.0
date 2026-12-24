import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Image as ImageIcon,
  ExternalLink,
  ListTodo,
  Plus,
  Repeat,
  Star,
  Sun,
  Trash2,
} from 'lucide-react';
import type { Property, TodoItem, TodoRepeatRule } from '../types/index.ts';
import { formatDate } from '../utils/formatters.ts';
import { linkedReminderLabels, readTodoReminderRef, type LinkedReminderRef } from '../utils/reminderTodoSync.ts';
import { compareOverviewTasks, isTodoReminderActive, isTodoReminderDismissed, formatReminderShortLabel } from '../utils/taskReminders.ts';
import { TaskEditModal, type TaskEditSavePayload } from './TaskEditModal.tsx';

type SmartListKey = 'myday' | 'reminders';

interface OutlookTodoPanelProps {
  todos: TodoItem[];
  properties: Property[];
  activeUserId: string;
  onCreateTodo: (data: Partial<TodoItem> & { text: string; ownerUserId?: string }) => Promise<void>;
  onUpdateTodo: (id: string, updates: Partial<TodoItem>) => Promise<void>;
  onDeleteTodo: (id: string) => Promise<void>;
  onOpenReminderSource?: (ref: LinkedReminderRef) => void;
}

const REPEAT_LABELS: Record<TodoRepeatRule, string> = {
  none: '',
  daily: 'Dagligen',
  weekdays: 'Vardagar',
  weekly: 'Veckovis',
  monthly: 'Månadsvis',
};

function getLocalIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function nextRepeatDate(baseDate: string | undefined, rule: TodoRepeatRule): string {
  const start = baseDate && /^\d{4}-\d{2}-\d{2}$/.test(baseDate)
    ? new Date(`${baseDate}T09:00:00`)
    : new Date();
  const d = new Date(start.getTime());
  if (rule === 'daily') {
    d.setDate(d.getDate() + 1);
  } else if (rule === 'weekdays') {
    d.setDate(d.getDate() + 1);
    while (d.getDay() === 0 || d.getDay() === 6) {
      d.setDate(d.getDate() + 1);
    }
  } else if (rule === 'weekly') {
    d.setDate(d.getDate() + 7);
  } else if (rule === 'monthly') {
    d.setMonth(d.getMonth() + 1);
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const OutlookTodoPanel: React.FC<OutlookTodoPanelProps> = ({
  todos,
  properties,
  activeUserId,
  onCreateTodo,
  onUpdateTodo,
  onDeleteTodo,
  onOpenReminderSource,
}) => {
  const todayIso = getLocalIsoDate(0);
  const tomorrowIso = getLocalIsoDate(1);

  const [smartList, setSmartList] = useState<SmartListKey>('myday');
  const [showCompleted, setShowCompleted] = useState(false);
  const [showMore, setShowMore] = useState(false);

  const [editingTask, setEditingTask] = useState<TodoItem | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const personalTodos = useMemo(
    () => todos.filter((t) => !t.ownerUserId || t.ownerUserId === activeUserId),
    [todos, activeUserId]
  );

  const dayEnd = new Date();
  dayEnd.setHours(23,59,59,999);
  const isInMyDay = (t: TodoItem) => t.myDayDate === todayIso || t.dueDate === todayIso ||
    (isTodoReminderActive(t) && !isTodoReminderDismissed(t) && Date.parse(t.reminderAt || '') <= dayEnd.getTime());

  const counts = useMemo(() => {
    const active = personalTodos.filter((t) => !t.done);
    return {
      myday: active.filter(isInMyDay).length,
      reminders: active.filter(isTodoReminderActive).length,
    };
  }, [personalTodos, todayIso]);

  const { activeItems, completedItems } = useMemo(() => {
    const filterFn = (t: TodoItem): boolean => {
      return smartList === 'myday' ? isInMyDay(t) : isTodoReminderActive(t);
    };

    const matched = personalTodos.filter(filterFn);
    const now=Date.now();
    const active = matched.filter(t=>!t.done).sort((a,b)=>compareOverviewTasks(a,b,now,smartList==='reminders'));

    const completed = matched
      .filter((t) => t.done)
      .sort((a, b) => (b.doneAt || b.updatedAt || '').localeCompare(a.doneAt || a.updatedAt || ''));

    return { activeItems: active, completedItems: completed };
  }, [personalTodos, smartList, todayIso]);

  const shownActiveItems=showMore?activeItems:activeItems.slice(0,7);
  const remaining=Math.max(0,activeItems.length-7);

  const handleToggleDone = async (item: TodoItem) => {
    const nextDone = !item.done;
    await onUpdateTodo(item.id, { done: nextDone });
    // Outlook To Do recurrence: when completing a repeating task, spawn the next occurrence
    if (nextDone && item.repeat && item.repeat !== 'none') {
      const nextDue = nextRepeatDate(item.dueDate || todayIso, item.repeat);
      await onCreateTodo({
        text: item.title || item.text,
        title: item.title || item.text,
        notes: item.notes,
        category: item.category || 'allmänt',
        objectNo: item.objectNo,
        important: item.important,
        dueDate: nextDue,
        dueTime: item.dueTime,
        repeat: item.repeat,
        subtasks: Array.isArray(item.subtasks)
          ? item.subtasks.map((s) => ({ ...s, done: false }))
          : undefined,
        ownerUserId: item.ownerUserId || activeUserId,
      });
    }
  };

  const handleSaveModal = async (data: TaskEditSavePayload) => {
    if (editingTask) {
      await onUpdateTodo(editingTask.id, {
        text: data.title,
        title: data.title,
        notes: data.notes,
        dueDate: data.dueDate,
        dueTime: data.dueTime,
        objectNo: data.objectNo,
        category: data.category,
        important: data.important,
        myDayDate: data.myDayDate,
        repeat: data.repeat,
        subtasks: data.subtasks,
        images: data.images,
        reminderAt: data.reminderAt,
      });
    } else {
      await onCreateTodo({
        text: data.title,
        title: data.title,
        notes: data.notes,
        dueDate: data.dueDate || undefined,
        dueTime: data.dueTime || undefined,
        objectNo: data.objectNo || undefined,
        category: data.category,
        important: data.important,
        myDayDate: data.myDayDate,
        repeat: data.repeat,
        subtasks: data.subtasks,
        images: data.images,
        reminderAt: data.reminderAt,
        ownerUserId: activeUserId,
      });
    }
  };

  const renderDueLabel = (item: TodoItem): { text: string; overdue: boolean } | null => {
    if (!item.dueDate) return null;
    const overdue = !item.done && item.dueDate < todayIso;
    const base =
      item.dueDate === todayIso
        ? 'Idag'
        : item.dueDate === tomorrowIso
        ? 'Imorgon'
        : formatDate(item.dueDate);
    return {
      text: item.dueTime ? `${base} ${item.dueTime}` : base,
      overdue,
    };
  };

  const renderTaskRow = (item: TodoItem) => {
    const subs = Array.isArray(item.subtasks) ? item.subtasks : [];
    const doneSubs = subs.filter((s) => s.done).length;
    const dueInfo = renderDueLabel(item);
    const inDay = isInMyDay(item);

    const metaParts: React.ReactNode[] = [];
    if (inDay && smartList !== 'myday') {
      metaParts.push(
        <span key="day" className="inline-flex items-center gap-1">
          <Sun className="w-3 h-3" />
          Min dag
        </span>
      );
    }
    if (dueInfo) {
      metaParts.push(
        <span
          key="due"
          className="inline-flex items-center gap-1 tabular-nums"
          style={dueInfo.overdue ? { color: 'var(--ds-danger)', fontWeight: 600 } : undefined}
        >
          <Calendar className="w-3 h-3" />
          {dueInfo.text}
        </span>
      );
    }
    if (subs.length > 0) {
      metaParts.push(
        <span key="sub" className="tabular-nums">
          {doneSubs} av {subs.length} steg
        </span>
      );
    }
    if (item.reminderAt && !item.done) {
      metaParts.push(
        <span key="rem" className="inline-flex items-center gap-1 tabular-nums">
          <Bell className="w-3 h-3" style={{ color: 'var(--ds-warn)' }} />
          {formatReminderShortLabel(item.reminderAt)}
        </span>
      );
    }
    if (item.repeat && item.repeat !== 'none') {
      metaParts.push(
        <span key="rep" className="inline-flex items-center gap-1">
          <Repeat className="w-3 h-3" />
          {REPEAT_LABELS[item.repeat]}
        </span>
      );
    }
    if (item.objectNo) {
      metaParts.push(<span key="obj">Obj {item.objectNo}</span>);
    }
    if (Array.isArray(item.images) && item.images.length > 0) {
      metaParts.push(
        <span key="imgs" className="inline-flex items-center gap-0.5">
          <ImageIcon className="w-3 h-3" />
          <span>{item.images.length}</span>
        </span>
      );
    }

    const linkedRef=readTodoReminderRef(item);
    return (
      <div key={item.id} className="ds-workspace-row group items-center">
        <IconActionButton
          type="button"
          onClick={() => void handleToggleDone(item)}
          className="ds-todo-check cursor-pointer"
          data-checked={item.done ? 'true' : 'false'}
          aria-label={item.done ? 'Återställ uppgift' : 'Slutför uppgift'}
        >
          <Check className="w-3 h-3" />
        </IconActionButton>

        <button
          type="button"
          onClick={() => {
            setEditingTask(item);
            setModalOpen(true);
          }}
          className="flex-1 min-w-0 text-left cursor-pointer"
        >
          <p
            className={`text-[13px] font-medium leading-snug break-words ${
              item.done ? 'line-through opacity-55' : ''
            }`}
            style={{ color: 'var(--ds-ink-strong)' }}
          >
            {item.title || item.text}
          </p>
          {metaParts.length > 0 && (
            <div
              className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[11px]"
              style={{ color: 'var(--ds-muted)' }}
            >
              {metaParts.map((part, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  {part}
                </React.Fragment>
              ))}
            </div>
          )}
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {linkedRef && onOpenReminderSource && (
            <IconActionButton action="open" type="button" className="ds-no-touch-min p-1.5 rounded-md cursor-pointer"
              aria-label={linkedReminderLabels[linkedRef.sourceType]} title={linkedReminderLabels[linkedRef.sourceType]}
              onClick={()=>onOpenReminderSource(linkedRef)}><ExternalLink className="w-3.5 h-3.5"/></IconActionButton>
          )}

          {!item.done && (
            <IconActionButton
              type="button"
              onClick={() =>
                void onUpdateTodo(item.id, { myDayDate: inDay ? null : todayIso })
              }
              className="ds-no-touch-min p-1.5 rounded-md opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
              style={{ color: inDay ? 'var(--ds-accent)' : 'var(--ds-muted)' }}
              aria-label={inDay ? 'Ta bort från Min dag' : 'Lägg till i Min dag'}
              data-tooltip={inDay ? 'Ta bort från Min dag' : 'Lägg till i Min dag'}
            >
              <Sun className="w-3.5 h-3.5" />
            </IconActionButton>
          )}
          <IconActionButton
            type="button"
            onClick={() => void onUpdateTodo(item.id, { important: !item.important })}
            className="ds-no-touch-min p-1.5 rounded-md transition-colors cursor-pointer"
            style={{ color: item.important ? 'var(--ds-warn)' : 'var(--ds-muted)' }}
            aria-label={item.important ? 'Ta bort viktig-markering' : 'Markera som viktig'}
            data-tooltip={item.important ? 'Ta bort stjärna' : 'Markera som viktig'}
          >
            <Star className={`w-4 h-4 ${item.important ? 'fill-current' : ''}`} />
          </IconActionButton>
          {item.done && (
            <PurgeOnly><IconActionButton action="delete"
              type="button"
              onClick={() => void onDeleteTodo(item.id)}
              className="ds-no-touch-min p-1.5 rounded-md opacity-60 hover:opacity-100 cursor-pointer"
              style={{ color: 'var(--ds-danger)' }}
              aria-label="Ta bort uppgift"
              data-tooltip="Ta bort"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </IconActionButton></PurgeOnly>
          )}
        </div>
      </div>
    );
  };

  const smartTabs: Array<{
    key: SmartListKey;
    label: string;
    count: number;
  }> = [
    { key: 'myday', label: 'Min dag', count: counts.myday },
    { key: 'reminders', label: 'Påminnelser', count: counts.reminders },
  ];

  return (
    <section className="ds-workspace-panel" aria-label="Mina uppgifter">
      {/* Header + Smart Lists */}
      <div className="ds-workspace-header flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-7 h-7 rounded-[9px] inline-flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--ds-accent-soft)', color: 'var(--ds-accent)' }}
          >
            <ListTodo className="w-4 h-4" />
          </span>
          <h2 className="text-sm font-bold tracking-tight">Att göra</h2>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="Visa att göra"
            className="ds-input text-xs py-1.5 w-auto"
            value={smartList}
            onChange={(e) => { setSmartList(e.target.value as SmartListKey);setShowMore(false);setShowCompleted(false); }}
          >
            {smartTabs.map(tab => (
              <option key={tab.key} value={tab.key}>{tab.label}{tab.count > 0 ? ` (${tab.count})` : ''}</option>
            ))}
          </select>
          <IconActionButton action="add"
            type="button"
            className="ds-btn-secondary ds-icon-btn shrink-0 cursor-pointer"
            title="Ny uppgift" aria-label="Ny uppgift"
            aria-haspopup="dialog"
            onClick={() => {
              setEditingTask(null);
              setModalOpen(true);
            }}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </IconActionButton>
        </div>
      </div>

      {/* Task List */}
      <div className="ds-overview-card-body">
        {activeItems.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
            {smartList === 'myday'
              ? 'Inga uppgifter planerade för Min dag.'
              : 'Inga aktiva påminnelser.'}
          </div>
        ) : (
          <div>
            <div className="ds-workspace-list" id="overview-active-todos">{shownActiveItems.map(renderTaskRow)}</div>
            {remaining>0&&<div className="px-4 py-2 border-t border-[var(--ds-border)]">
              <button type="button" className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 py-1 text-xs"
                aria-expanded={showMore} aria-controls="overview-active-todos" onClick={()=>setShowMore(v=>!v)}>
                <ChevronDown className={`w-3.5 h-3.5 ${showMore?'rotate-180':''}`} aria-hidden="true"/>
                {showMore?'Visa färre':`Mer (${remaining})`}
              </button>
            </div>}
          </div>
        )}

        {/* Collapsible Completed Section */}
        {completedItems.length > 0 && (
          <div className="border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
            <button
              type="button"
              onClick={() => setShowCompleted((v) => !v)}
              className="w-full px-4 py-2.5 flex items-center gap-2 text-xs font-semibold cursor-pointer hover:bg-[var(--ds-surface-hover)] transition-colors"
              style={{ color: 'var(--ds-muted)' }}
            >
              {showCompleted ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
              <span>Slutförda</span>
              <span className="tabular-nums">{completedItems.length}</span>
            </button>
            {showCompleted && <div className="ds-workspace-list">{completedItems.map(renderTaskRow)}</div>}
          </div>
        )}
      </div>

      {/* Outlook Task Detail Modal */}
      <TaskEditModal
        task={editingTask}
        isOpen={modalOpen}
        properties={properties}
        newTaskDefaults={{
          dueDate: '',
          important: false,
          inMyDay: true,
        }}
        onClose={() => {
          setModalOpen(false);
          setEditingTask(null);
        }}
        onSave={handleSaveModal}
        onDelete={onDeleteTodo}
      />
    </section>
  );
};
