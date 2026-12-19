import type { WorkOrder, WorkOrderStatus } from '../types/index.ts';

/**
 * Statusflöde för felanmälan/arbetsorder — inspirerat av marknadens system,
 * men medvetet enkelt. Ingen strikt SLA-styrning: tider är riktvärden.
 * Prioritet sätts alltid internt av personal, aldrig av kunden.
 */
export const WORK_ORDER_STATUS_FLOW: WorkOrderStatus[] = [
  'Ny',
  'Tilldelad',
  'Pågår',
  'Hos leverantör',
  'Väntar',
  'Klart',
  'Stängd',
];

export const WORK_ORDER_STATUS_LABELS: Record<WorkOrderStatus, string> = {
  Ny: 'Mottagen – väntar på intern bedömning',
  Tilldelad: 'Tilldelad handläggare',
  Pågår: 'Arbete pågår',
  'Hos leverantör': 'Hos leverantör',
  Väntar: 'Väntar (t.ex. på material eller återkoppling)',
  Klart: 'Klart',
  Stängd: 'Stängd',
};

/** Förenklad status som kunden ser — utan interna detaljer som prioritet. */
export function customerStatusLabel(status: WorkOrderStatus): string {
  switch (status) {
    case 'Ny':
      return 'Mottagen';
    case 'Tilldelad':
      return 'Under handläggning';
    case 'Pågår':
    case 'Hos leverantör':
      return 'Åtgärd pågår';
    case 'Väntar':
      return 'Väntar på komplettering';
    case 'Klart':
      return 'Klart';
    case 'Stängd':
      return 'Stängd';
    default:
      return status;
  }
}

/**
 * Ärende som ännu inte fått intern prioritet (triage-kö).
 * Äldre ärenden utan flagga räknas som prioriterade för bakåtkompatibilitet.
 */
export function isAwaitingInternalPriority(
  wo: Pick<WorkOrder, 'internallyPrioritized' | 'status' | 'archived'>
): boolean {
  return (
    wo.internallyPrioritized === false &&
    wo.status !== 'Klart' &&
    wo.status !== 'Stängd' &&
    !wo.archived
  );
}

/** Mjuka riktvärden (timmar) per intern prioritet — vägledning, inte SLA-krav. */
export const TARGET_HOURS_BY_PRIORITY: Record<1 | 2 | 3, number> = {
  1: 4,
  2: 48,
  3: 120,
};
