import { ProjectStatus, TaskPriority, WorkOrderStatus } from '../types/index.ts';

const STOCKHOLM_DATE = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function fastighetBusinessDate(now = new Date()): string {
  return STOCKHOLM_DATE.format(now);
}

export const SYSTEM_TODAY = fastighetBusinessDate();

const SEK_FORMATTER = new Intl.NumberFormat('sv-SE', {
  style: 'currency',
  currency: 'SEK',
  maximumFractionDigits: 0,
});

const SV_DATE_FORMATTER = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

export function formatSEK(amount: number): string {
  const n = Number(amount);
  return SEK_FORMATTER.format(Number.isFinite(n) ? n : 0);
}

export function formatMkr(amount: number): string {
  const n = Number(amount);
  const safe = Number.isFinite(n) ? n : 0;
  if (Math.abs(safe) >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(2).replace('.', ',')} Mkr`;
  }
  return formatSEK(safe);
}

export function formatSignedSEK(amount: number): string {
  const n = Number(amount);
  const safe = Number.isFinite(n) ? n : 0;
  const prefix = safe > 0 ? '+' : '';
  return `${prefix}${formatSEK(safe)}`;
}

export function formatDate(dateString?: string | null): string {
  if (!dateString) return '–';
  try {
    const d = new Date(dateString);
    if (isNaN(d.getTime())) return dateString;
    return SV_DATE_FORMATTER.format(d);
  } catch {
    return dateString;
  }
}

export function dayDiff(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  const a = new Date(fromIso.slice(0, 10) + 'T00:00:00').getTime();
  const b = new Date(toIso.slice(0, 10) + 'T00:00:00').getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86400000);
}

export function getStatusBadgeClasses(status: ProjectStatus): { bg: string; text: string; border: string } {
  switch (status) {
    case 'Planering':
      return {
        bg: 'bg-amber-50 dark:bg-amber-500/15',
        text: 'text-amber-800 dark:text-amber-300',
        border: 'border-amber-200 dark:border-amber-500/30',
      };
    case 'Projektering':
      return {
        bg: 'bg-sky-50 dark:bg-sky-500/15',
        text: 'text-sky-800 dark:text-sky-300',
        border: 'border-sky-200 dark:border-sky-500/30',
      };
    case 'Upphandling':
      return {
        bg: 'bg-indigo-50 dark:bg-indigo-500/15',
        text: 'text-indigo-800 dark:text-indigo-300',
        border: 'border-indigo-200 dark:border-indigo-500/30',
      };
    case 'Genomförande':
      return {
        bg: 'bg-emerald-50 dark:bg-emerald-500/15',
        text: 'text-emerald-800 dark:text-emerald-300',
        border: 'border-emerald-200 dark:border-emerald-500/30',
      };
    case 'Slutbesiktning':
      return {
        bg: 'bg-orange-50 dark:bg-orange-500/15',
        text: 'text-orange-800 dark:text-orange-300',
        border: 'border-orange-200 dark:border-orange-500/30',
      };
    case 'Avslutat':
      return {
        bg: 'bg-slate-100 dark:bg-slate-500/15',
        text: 'text-slate-700 dark:text-slate-300',
        border: 'border-slate-200 dark:border-slate-500/30',
      };
    default:
      return {
        bg: 'bg-slate-100 dark:bg-slate-500/15',
        text: 'text-slate-800 dark:text-slate-200',
        border: 'border-slate-200 dark:border-slate-500/30',
      };
  }
}

export function getWorkOrderStatusStyle(status: WorkOrderStatus): string {
  switch (status) {
    case 'Ny':
      return 'text-sky-700 bg-sky-50 border-sky-200 dark:text-sky-300 dark:bg-sky-500/15 dark:border-sky-500/30';
    case 'Tilldelad':
      return 'text-indigo-700 bg-indigo-50 border-indigo-200 dark:text-indigo-300 dark:bg-indigo-500/15 dark:border-indigo-500/30';
    case 'Pågår':
      return 'text-amber-800 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-500/15 dark:border-amber-500/30';
    case 'Hos leverantör':
      return 'text-violet-700 bg-violet-50 border-violet-200 dark:text-violet-300 dark:bg-violet-500/15 dark:border-violet-500/30';
    case 'Väntar':
      return 'text-slate-700 bg-slate-100 border-slate-200 dark:text-slate-300 dark:bg-slate-500/15 dark:border-slate-500/30';
    case 'Klart':
      return 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-500/15 dark:border-emerald-500/30';
    case 'Stängd':
      return 'text-slate-600 bg-slate-50 border-slate-200 dark:text-slate-400 dark:bg-slate-500/10 dark:border-slate-500/25';
  }
}

export function getTaskPriorityBadge(priority: TaskPriority) {
  switch (priority) {
    case 'Kritisk':
      return {
        bg: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30',
        label: 'Kritisk',
      };
    case 'Hög':
      return {
        bg: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/30',
        label: 'Hög',
      };
    case 'Medium':
      return {
        bg: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30',
        label: 'Medium',
      };
    case 'Låg':
      return {
        bg: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-500/15 dark:text-slate-300 dark:border-slate-500/30',
        label: 'Låg',
      };
  }
}
