import React from 'react';
import { BellRing, Check, Clock, X } from 'lucide-react';
import type { TodoItem } from '../types/index.ts';
import { formatReminderShortLabel } from '../utils/taskReminders.ts';

interface TaskReminderToastProps {
  reminders: TodoItem[];
  onSnooze: (todo: TodoItem, minutes: number) => void;
  onComplete: (todo: TodoItem) => void;
  onDismiss: (todo: TodoItem) => void;
  onEdit: (todo: TodoItem) => void;
}

export const TaskReminderToast: React.FC<TaskReminderToastProps> = ({
  reminders,
  onSnooze,
  onComplete,
  onDismiss,
  onEdit,
}) => {
  if (reminders.length === 0) return null;

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed top-16 right-3 left-3 sm:left-auto sm:w-96 z-[65] space-y-2 pointer-events-none"
    >
      {reminders.slice(0, 3).map((todo) => (
        <div
          key={todo.id}
          className="pointer-events-auto ds-card p-3.5 border-2 shadow-2xl space-y-2.5"
          style={{
            backgroundColor: 'var(--ds-surface-solid)',
            borderColor: 'var(--ds-warn)',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <button
              type="button"
              onClick={() => onEdit(todo)}
              className="flex items-start gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
            >
              <span
                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: 'color-mix(in srgb, var(--ds-warn) 18%, transparent)',
                  color: 'var(--ds-warn)',
                }}
              >
                <BellRing className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <p
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--ds-warn)' }}
                >
                  Påminnelse · {formatReminderShortLabel(todo.reminderAt)}
                </p>
                <p className="text-sm font-bold text-[var(--ds-ink-strong)] leading-snug">
                  {todo.title || todo.text}
                </p>
                {todo.objectNo && (
                  <p className="text-[11px] text-[var(--ds-muted)] truncate">
                    Objekt {todo.objectNo}
                  </p>
                )}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onDismiss(todo)}
              data-tooltip="Stäng"
              data-tooltip-align="right"
              aria-label="Stäng påminnelse"
              className="ds-no-touch-min p-1 rounded hover:bg-[var(--ds-hover)] cursor-pointer shrink-0"
              style={{ color: 'var(--ds-muted)' }}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onSnooze(todo, 15)}
              className="ds-btn-secondary flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>Skjut upp 15 min</span>
            </button>
            <button
              type="button"
              onClick={() => onComplete(todo)}
              className="ds-btn-primary flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-semibold cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Klarmarkera</span>
            </button>
          </div>
        </div>
      ))}
    </div>
  );
};
