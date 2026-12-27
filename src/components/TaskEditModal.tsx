import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellOff,
  Calendar,
  Check,
  ImagePlus,
  Plus,
  Repeat,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { Property, TodoImageAttachment, TodoItem, TodoRepeatRule, TodoSubtask } from '../types/index.ts';
import {
  computeReminderPreset,
  formatReminderShortLabel,
  fromLocalDateTimeInput,
  type ReminderPresetKey,
  requestBrowserNotificationPermission,
  toLocalDateTimeInput,
} from '../utils/taskReminders.ts';

export interface TaskEditSavePayload {
  title: string;
  notes: string;
  dueDate: string;
  dueTime: string;
  objectNo: string;
  category: string;
  important: boolean;
  myDayDate: string | null;
  repeat: TodoRepeatRule;
  subtasks: TodoSubtask[];
  images: TodoImageAttachment[];
  reminderAt: string | null;
}

async function compressTodoImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Kunde inte läsa bildfilen.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Ogiltig bildfil.'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas saknas'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

interface TaskEditModalProps {
  task: TodoItem | null;
  isOpen: boolean;
  properties: Property[];
  newTaskDefaults?: { dueDate: string; important: boolean; inMyDay: boolean };
  onClose: () => void;
  onSave: (data: TaskEditSavePayload) => Promise<void> | void;
  onDelete?: (id: string) => Promise<void> | void;
}

const CATEGORY_OPTIONS = [
  { value: 'allmänt', label: 'Allmänt' },
  { value: 'drift', label: 'Drift' },
  { value: 'projekt', label: 'Projekt' },
  { value: 'tillsyn', label: 'Tillsyn' },
  { value: 'behörighet', label: 'Behörighet' },
];

const REPEAT_OPTIONS: Array<{ value: TodoRepeatRule; label: string }> = [
  { value: 'none', label: 'Upprepas ej' },
  { value: 'daily', label: 'Dagligen' },
  { value: 'weekdays', label: 'Vardagar (mån–fre)' },
  { value: 'weekly', label: 'Veckovis' },
  { value: 'monthly', label: 'Månadsvis' },
];

function localIsoDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const TaskEditModal: React.FC<TaskEditModalProps> = ({
  task,
  isOpen,
  properties,
  newTaskDefaults,
  onClose,
  onSave,
  onDelete,
}) => {
  const todayIso = localIsoDate(0);
  const defaultDueDate = newTaskDefaults?.dueDate || '';
  const defaultImportant = Boolean(newTaskDefaults?.important);
  const defaultInMyDay = Boolean(newTaskDefaults?.inMyDay);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [objectNo, setObjectNo] = useState('');
  const [category, setCategory] = useState('allmänt');
  const [important, setImportant] = useState(false);
  const [inMyDay, setInMyDay] = useState(false);
  const [repeat, setRepeat] = useState<TodoRepeatRule>('none');
  const [subtasks, setSubtasks] = useState<TodoSubtask[]>([]);
  const [newSubtask, setNewSubtask] = useState('');
  const [images, setImages] = useState<TodoImageAttachment[]>([]);
  const [previewImg, setPreviewImg] = useState<TodoImageAttachment | null>(null);
  const [reminderAt, setReminderAt] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSaveError('');
    setTitle(task ? task.title || task.text || '' : '');
    setNotes(task?.notes || '');
    setDueDate(task ? task.dueDate || '' : defaultDueDate);
    setDueTime(task?.dueTime || '');
    setObjectNo(task?.objectNo || '');
    setCategory(task?.category || 'allmänt');
    setImportant(task ? Boolean(task.important) : defaultImportant);
    setInMyDay(task ? task.myDayDate === todayIso : defaultInMyDay);
    setRepeat(task?.repeat || 'none');
    setSubtasks(Array.isArray(task?.subtasks) ? task.subtasks.map((s) => ({ ...s })) : []);
    setImages(Array.isArray(task?.images) ? task.images.map((im) => ({ ...im })) : []);
    setPreviewImg(null);
    setNewSubtask('');
    setReminderAt(task?.reminderAt || null);
  }, [isOpen, task, todayIso, defaultDueDate, defaultImportant, defaultInMyDay]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault();
        if (previewImg) {
          setPreviewImg(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, previewImg, saving]);

  if (!isOpen) return null;

  const handleImageFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const remaining = Math.max(0, 6 - images.length);
    const picked = Array.from(fileList).slice(0, remaining);
    const added: TodoImageAttachment[] = [];
    for (const file of picked) {
      if (!file.type.startsWith('image/')) continue;
      try {
        const dataUrl = await compressTodoImage(file);
        added.push({
          id: `timg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: file.name || 'bild.jpg',
          dataUrl,
          addedAt: new Date().toISOString(),
        });
      } catch {
        // skip unreadable image
      }
    }
    if (added.length > 0) {
      setImages((prev) => [...prev, ...added].slice(0, 6));
    }
  };

  const handleAddSubtask = () => {
    const clean = newSubtask.trim();
    if (!clean) return;
    setSubtasks((prev) => [
      ...prev,
      {
        id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: clean,
        done: false,
      },
    ]);
    setNewSubtask('');
  };

  const handleSelectPreset = (key: string) => {
    if (!key) return;
    if (key === 'clear') {
      setReminderAt(null);
      return;
    }
    setReminderAt(computeReminderPreset(key as ReminderPresetKey));
    void requestBrowserNotificationPermission();
  };

  const handleCustomReminderChange = (val: string) => {
    const iso = fromLocalDateTimeInput(val);
    setReminderAt(iso);
    if (iso) void requestBrowserNotificationPermission();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle || saving) return;
    setSaving(true);
    setSaveError('');
    try {
      const pendingSubtask = newSubtask.trim();
      const finalSubtasks = pendingSubtask
        ? [
            ...subtasks,
            {
              id: `sub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              text: pendingSubtask,
              done: false,
            },
          ]
        : subtasks;
      await onSave({
        title: cleanTitle,
        notes: notes.trim(),
        dueDate: dueDate.trim(),
        dueTime: dueTime.trim(),
        objectNo: objectNo.trim(),
        category: category.trim() || 'allmänt',
        important,
        myDayDate: inMyDay ? todayIso : null,
        repeat,
        subtasks: finalSubtasks,
        images,
        reminderAt,
      });
      onClose();
    } catch {
      setSaveError('Uppgiften kunde inte sparas. Försök igen.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteClick = async () => {
    if (!task || !onDelete || saving) return;
    setSaving(true);
    try {
      await onDelete(task.id);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const doneSubs = subtasks.filter((s) => s.done).length;

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="ds-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
      onMouseDown={(e) => {
        if (!saving && e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSubmit}
        className={`ds-modal-panel ds-form-dialog ${task ? 'max-w-xl' : '!max-w-lg'}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <h2 id="task-modal-title" className="text-base font-bold truncate">
            {task ? 'Redigera uppgift' : 'Ny uppgift'}
          </h2>
          <IconActionButton action="close"
            type="button"
            onClick={onClose}
            disabled={saving}
            className="ds-icon-btn"
            title="Stäng" aria-label="Stäng"
            data-tooltip="Stäng"
            data-tooltip-align="right"
          >
            <X className="w-4 h-4" />
          </IconActionButton>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto flex-1">
          {/* Title + Outlook Quick Flags (Min dag & Viktigt) */}
          <div className="space-y-2.5">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              aria-label="Titel"
              placeholder="Uppgiftens titel"
              required
              autoFocus
              className="ds-input text-sm font-semibold"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setInMyDay((v) => !v)}
                aria-pressed={inMyDay}
                data-tooltip={inMyDay ? 'Ta bort från Min dag' : 'Lägg till i Min dag'}
                className="ds-btn-secondary text-xs cursor-pointer"
                style={
                  inMyDay
                    ? {
                        borderColor: 'var(--ds-accent)',
                        backgroundColor: 'var(--ds-accent-soft)',
                        color: 'var(--ds-accent)',
                      }
                    : undefined
                }
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Min dag</span>
              </button>

              <button
                type="button"
                onClick={() => setImportant((v) => !v)}
                aria-pressed={important}
                data-tooltip={important ? 'Ta bort viktig-markering' : 'Markera som viktig'}
                className="ds-btn-secondary text-xs cursor-pointer"
                style={
                  important
                    ? {
                        borderColor: 'var(--ds-warn)',
                        backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, transparent)',
                        color: 'var(--ds-warn)',
                      }
                    : undefined
                }
              >
                <Star className={`w-3.5 h-3.5 ${important ? 'fill-current' : ''}`} />
                <span>Viktigt</span>
              </button>
            </div>
          </div>

          {/* Steg (Subtasks) */}
          <div
            className="pt-4 border-t space-y-2.5"
            style={{ borderColor: 'var(--ds-border-soft)' }}
          >
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>Steg</span>
              {subtasks.length > 0 && (
                <span className="tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                  {doneSubs} av {subtasks.length}
                </span>
              )}
            </div>

            {subtasks.length > 0 && (
              <div className="space-y-1">
                {subtasks.map((sub) => (
                  <div
                    key={sub.id}
                    className="flex items-center gap-2.5 py-1.5 px-2 rounded-lg hover:bg-[var(--ds-surface-2)]"
                  >
                    <IconActionButton
                      type="button"
                      onClick={() =>
                        setSubtasks((prev) =>
                          prev.map((s) => (s.id === sub.id ? { ...s, done: !s.done } : s))
                        )
                      }
                      className="ds-todo-check cursor-pointer"
                      data-checked={sub.done ? 'true' : 'false'}
                      aria-label={sub.done ? 'Avmarkera steg' : 'Slutför steg'}
                    >
                      <Check className="w-3 h-3" />
                    </IconActionButton>
                    <span
                      className={`text-xs flex-1 min-w-0 break-words ${
                        sub.done ? 'line-through opacity-60' : ''
                      }`}
                    >
                      {sub.text}
                    </span>
                    <IconActionButton action="delete"
                      type="button"
                      onClick={() => setSubtasks((prev) => prev.filter((s) => s.id !== sub.id))}
                      className="ds-no-touch-min p-1 rounded opacity-60 hover:opacity-100 cursor-pointer"
                      aria-label="Ta bort steg"
                    >
                      <X className="w-3.5 h-3.5" />
                    </IconActionButton>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newSubtask}
                onChange={(e) => setNewSubtask(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddSubtask();
                  }
                }}
                placeholder="Lägg till nästa steg..."
                className="ds-input text-xs flex-1"
              />
              <IconActionButton action="add"
                type="button"
                onClick={handleAddSubtask}
                className="ds-icon-btn shrink-0"
                title="Lägg till steg" aria-label="Lägg till steg"
                data-tooltip="Lägg till steg"
              >
                <Plus className="w-4 h-4" />
              </IconActionButton>
            </div>
          </div>

          {/* Förfallodatum & Tid */}
          <div
            className="pt-4 border-t space-y-2.5"
            style={{ borderColor: 'var(--ds-border-soft)' }}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                <span>Förfallodatum</span>
              </span>
              <div className="ds-segmented overflow-x-auto max-w-full">
                <button
                  type="button"
                  onClick={() => setDueDate(localIsoDate(0))}
                  className="ds-segmented-btn cursor-pointer"
                  data-active={dueDate === localIsoDate(0) ? 'true' : 'false'}
                >
                  Idag
                </button>
                <button
                  type="button"
                  onClick={() => setDueDate(localIsoDate(1))}
                  className="ds-segmented-btn cursor-pointer"
                  data-active={dueDate === localIsoDate(1) ? 'true' : 'false'}
                >
                  Imorgon
                </button>
                <button
                  type="button"
                  onClick={() => setDueDate(localIsoDate(7))}
                  className="ds-segmented-btn cursor-pointer"
                  data-active={dueDate === localIsoDate(7) ? 'true' : 'false'}
                >
                  Nästa vecka
                </button>
                {dueDate && (
                  <IconActionButton action="clear"
                    type="button"
                    onClick={() => {
                      setDueDate('');
                      setDueTime('');
                    }}
                    className="ds-segmented-btn cursor-pointer"
                  >
                    Rensa
                  </IconActionButton>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="date"
                aria-label="Förfallodatum"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="ds-input text-xs tabular-nums"
              />
              <input
                type="time"
                aria-label="Förfallotid"
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="ds-input text-xs tabular-nums"
              />
            </div>
          </div>

          {/* Påminnelse & Upprepning */}
          <div
            className="pt-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-4"
            style={{ borderColor: 'var(--ds-border-soft)' }}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                  {reminderAt ? (
                    <Bell className="w-3.5 h-3.5" style={{ color: 'var(--ds-warn)' }} />
                  ) : (
                    <BellOff className="w-3.5 h-3.5" style={{ color: 'var(--ds-muted)' }} />
                  )}
                  <span>Påminn mig</span>
                </span>
                {reminderAt && (
                  <IconActionButton action="delete"
                    type="button"
                    onClick={() => setReminderAt(null)}
                    className="text-[11px] font-medium hover:underline cursor-pointer"
                    style={{ color: 'var(--ds-muted)' }}
                  >
                    Ta bort
                  </IconActionButton>
                )}
              </div>
              <select
                value=""
                onChange={(e) => handleSelectPreset(e.target.value)}
                className="ds-input text-xs cursor-pointer"
              >
                <option value="">
                  {reminderAt ? formatReminderShortLabel(reminderAt) : 'Välj snabbpåminnelse...'}
                </option>
                <option value="1h">Om 1 timme</option>
                <option value="tomorrow_08">Imorgon kl. 08:00</option>
                <option value="next_week">Nästa vecka kl. 08:00</option>
                {reminderAt && <option value="clear">Rensa påminnelse</option>}
              </select>
              <input
                type="datetime-local"
                aria-label="Datum och tid för påminnelse"
                value={toLocalDateTimeInput(reminderAt)}
                onChange={(e) => handleCustomReminderChange(e.target.value)}
                className="ds-input text-xs tabular-nums"
              />
            </div>

            <div className="space-y-2">
              <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                <Repeat className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                <span>Upprepa</span>
              </span>
              <select
                value={repeat}
                onChange={(e) => setRepeat(e.target.value as TodoRepeatRule)}
                className="ds-input text-xs cursor-pointer"
              >
                {REPEAT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Kategori & Lokal */}
          <div
            className="pt-4 border-t grid grid-cols-1 sm:grid-cols-2 gap-4"
            style={{ borderColor: 'var(--ds-border-soft)' }}
          >
            <div className="space-y-1.5">
              <label className="text-xs font-semibold block">Kategori</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="ds-input text-xs cursor-pointer"
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold block">Fastighet / Lokal</label>
              <select
                value={objectNo}
                onChange={(e) => setObjectNo(e.target.value)}
                className="ds-input text-xs cursor-pointer"
              >
                <option value="">Ingen lokal vald</option>
                {properties.map((p) => {
                  const val = p.objectNo || p.propertyCode || p.name;
                  return (
                    <option key={p.id} value={val}>
                      {p.name} {p.objectNo ? `(${p.objectNo})` : ''}
                    </option>
                  );
                })}
              </select>
            </div>
          </div>

          {/* Anteckningar */}
          <div
            className="pt-4 border-t space-y-1.5"
            style={{ borderColor: 'var(--ds-border-soft)' }}
          >
            <label className="text-xs font-semibold block">Anteckningar</label>
            <textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Lägg till anteckning..."
              className="ds-input text-xs resize-y"
            />
          </div>

          {/* Bilder */}
          <div
            className="pt-4 border-t space-y-2.5"
            style={{ borderColor: 'var(--ds-border-soft)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold inline-flex items-center gap-1.5">
                <ImagePlus className="w-3.5 h-3.5" style={{ color: 'var(--ds-accent)' }} />
                <span>Bilder ({images.length}/6)</span>
              </span>
              {images.length < 6 && (
                <label className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <ImagePlus className="w-3.5 h-3.5" />
                  <span>Lägg till bild</span>
                  <input
                    type="file"
                    aria-label="Bifoga bild"
                    accept="image/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      void handleImageFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>
            {images.length > 0 && (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {images.map((im) => (
                  <div
                    key={im.id}
                    className="relative group rounded-lg overflow-hidden border aspect-square"
                    style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface-2)' }}
                  >
                    <button
                      type="button"
                      onClick={() => setPreviewImg(im)}
                      className="w-full h-full block cursor-pointer"
                      aria-label={`Förhandsgranska ${im.name}`}
                    >
                      <img src={im.dataUrl} alt={im.name} loading="lazy" decoding="async" className="w-full h-full object-cover" />
                    </button>
                    <IconActionButton action="close"
                      type="button"
                      onClick={() => setImages((prev) => prev.filter((x) => x.id !== im.id))}
                      aria-label={`Ta bort ${im.name}`}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </IconActionButton>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {previewImg && (
          <div
            className="fixed inset-0 z-[90] bg-black/80 flex items-center justify-center p-4"
            onClick={() => setPreviewImg(null)}
          >
            <div className="relative max-w-4xl max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
              <IconActionButton action="close"
                type="button"
                onClick={() => setPreviewImg(null)}
                aria-label="Stäng bildförhandsvisning"
                className="absolute -top-3 -right-3 w-8 h-8 rounded-full bg-white text-slate-900 shadow-lg flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
              <img
                src={previewImg.dataUrl}
                alt={previewImg.name}
                className="max-w-full max-h-[85vh] rounded-lg object-contain"
              />
            </div>
          </div>
        )}

        {saveError && <p role="alert" className="px-5 py-2 text-xs" style={{color:'var(--ds-danger)'}}>{saveError}</p>}
        {/* Footer */}
        <div
          className="px-5 py-3.5 border-t flex items-center justify-between gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <div>
            {task && onDelete && (
              <PurgeOnly><IconActionButton action="delete"
                type="button"
                onClick={handleDeleteClick}
                disabled={saving}
                className="ds-btn-secondary text-xs cursor-pointer"
                style={{ color: 'var(--ds-danger)', borderColor: 'var(--ds-border)' }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Ta bort</span>
              </IconActionButton></PurgeOnly>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!task && <button type="button" className="ds-btn-secondary text-xs cursor-pointer" disabled={saving} onClick={onClose}>Avbryt</button>}
          <button
            type="submit"
            disabled={saving || !title.trim()}
            className="ds-btn-primary text-xs cursor-pointer disabled:opacity-50"
          >
            {saving ? 'Sparar...' : 'Spara'}
          </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
};


