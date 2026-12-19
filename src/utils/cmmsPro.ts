/**
 * Pure CMMS / ITAM / Service Management utilities reverse-engineered from
 * Vitec, Momentum, MaintainX, UpKeep, Snipe-IT, and Jira Service Management:
 * - Live SLA countdown with automatic pause on "Väntar"
 * - Canned quick-response templates for customer & internal communication
 * - Asset TCO & Repair-vs-Replace indicator
 * - Time tracking aggregation & duration formatting
 * - Asset Check-out overdue & Audit date helpers
 */
import type {
  Installation,
  MaintenanceRecord,
  SparePart,
  SparePartCategory,
  WorkOrder,
} from '../types/index.ts';

export type SlaState = 'ok' | 'warning' | 'breached' | 'paused' | 'met';

export interface WorkOrderSlaInfo {
  state: SlaState;
  label: string;
  detail: string;
  targetMs: number;
  remainingMs: number;
  targetHours: number;
}

/** Mjuka riktvärden i timmar per intern prioritet — vägledning, inte strikt SLA. */
export const TARGET_HOURS_BY_PRIORITY: Record<1 | 2 | 3, number> = {
  1: 4,
  2: 48,
  3: 120,
};

function parseDateTimeMs(value?: string | null, endOfDayIfDateOnly = false): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const suffix = endOfDayIfDateOnly ? 'T23:59:59' : 'T08:00:00';
    const ms = new Date(`${trimmed}${suffix}`).getTime();
    return Number.isNaN(ms) ? null : ms;
  }
  const ms = new Date(trimmed).getTime();
  return Number.isNaN(ms) ? null : ms;
}

export function formatSlaDuration(ms: number): string {
  const absMins = Math.max(1, Math.round(Math.abs(ms) / 60000));
  if (absMins < 60) return `${absMins}m`;
  const totalHours = Math.floor(absMins / 60);
  const remMins = absMins % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `${totalHours}t ${remMins}m` : `${totalHours}t`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}t` : `${days}d`;
}

/**
 * Beräknar realtids-SLA för ett ärende.
 * - Prio 1 har 4h, Prio 2 har 48h, Prio 3 har 120h (eller förfallodatum om satt).
 * - Status "Väntar" pausar SLA-klockan (branschstandard i Jira SM / ServiceNow).
 */
export function computeWorkOrderSla(
  wo: WorkOrder,
  nowMs: number = Date.now(),
  options?: { targetHoursByPriority?: Record<1 | 2 | 3, number> }
): WorkOrderSlaInfo {
  const targetHours = (options?.targetHoursByPriority ?? TARGET_HOURS_BY_PRIORITY)[wo.priority] ?? 48;
  const createdMs = parseDateTimeMs(wo.createdAt, false) ?? nowMs;
  const dueMs = parseDateTimeMs(wo.dueDate, true);
  const prioDeadlineMs = createdMs + targetHours * 3600 * 1000;

  // För Prio 1 styr det kortaste av 4h och förfallodatum; för Prio 2/3 styr satt dueDate om det finns
  const targetMs =
    wo.priority === 1
      ? dueMs !== null
        ? Math.min(prioDeadlineMs, dueMs)
        : prioDeadlineMs
      : dueMs ?? prioDeadlineMs;

  if (wo.status === 'Klart' || wo.status === 'Stängd') {
    const closedMs = parseDateTimeMs(wo.closedAt || wo.updatedAt, true) ?? nowMs;
    const met = closedMs <= targetMs;
    return {
      state: met ? 'met' : 'breached',
      label: met ? 'Inom riktvärde' : 'Klart efter riktvärde',
      detail: met
        ? `Åtgärdat inom riktvärdet ${targetHours}t`
        : `Över riktvärdet med ${formatSlaDuration(closedMs - targetMs)} (vägledning)`,
      targetMs,
      remainingMs: targetMs - closedMs,
      targetHours,
    };
  }

  if (wo.status === 'Väntar') {
    const remainingMs = targetMs - nowMs;
    return {
      state: 'paused',
      label: 'Riktvärde pausat',
      detail: wo.waitingFor ? `Väntar på: ${wo.waitingFor}` : 'Riktvärdet pausas i läge Väntar',
      targetMs,
      remainingMs,
      targetHours,
    };
  }

  const remainingMs = targetMs - nowMs;
  if (remainingMs < 0) {
    const over = formatSlaDuration(remainingMs);
    return {
      state: 'breached',
      label: `Över riktvärde ${over}`,
      detail: `${over} över riktvärdet för Prio ${wo.priority} (${targetHours}t) — vägledning, inte SLA-krav`,
      targetMs,
      remainingMs,
      targetHours,
    };
  }

  const totalSpan = Math.max(targetHours * 3600 * 1000, targetMs - createdMs);
  const warnThreshold = Math.min(4 * 3600 * 1000, totalSpan * 0.25);
  const left = formatSlaDuration(remainingMs);
  if (remainingMs <= warnThreshold) {
    return {
      state: 'warning',
      label: `Riktvärde ${left}`,
      detail: `${left} kvar till riktvärdet (Prio ${wo.priority})`,
      targetMs,
      remainingMs,
      targetHours,
    };
  }

  return {
    state: 'ok',
    label: `Riktvärde ${left}`,
    detail: `${left} kvar till riktvärdet (Prio ${wo.priority})`,
    targetMs,
    remainingMs,
    targetHours,
  };
}

export interface CannedResponseTemplate {
  id: string;
  label: string;
  visibility: 'customer' | 'internal';
  setWaiting?: boolean;
  text: string;
}

/** Färdiga snabbsvar (jfr Zendesk / Jira SM) för snabb, enhetlig återkoppling. */
export const CANNED_RESPONSES: CannedResponseTemplate[] = [
  {
    id: 'received',
    label: 'Mottaget – under handläggning',
    visibility: 'customer',
    text: 'Hej! Vi har tagit emot din anmälan och tilldelat en handläggare. Vi återkommer så snart arbetet är planerat.',
  },
  {
    id: 'ordered_supplier',
    label: 'Beställt hos leverantör',
    visibility: 'customer',
    setWaiting: true,
    text: 'Hej! Vi har lagt en beställning hos entreprenör för åtgärd. Vi meddelar dig så snart tid för besök är bekräftad.',
  },
  {
    id: 'need_info',
    label: 'Behöver mer info / bild',
    visibility: 'customer',
    setWaiting: true,
    text: 'Hej! För att kunna hjälpa dig snabbare behöver vi lite mer information (t.ex. exakt rumsnummer eller en bild på felet).',
  },
  {
    id: 'waiting_part',
    label: 'Väntar på reservdel',
    visibility: 'customer',
    setWaiting: true,
    text: 'Hej! Felsökning är gjord och reservdel är beställd. Vi slutför åtgärden så fort leveransen har kommit in.',
  },
  {
    id: 'scheduled',
    label: 'Besök inplanerat',
    visibility: 'customer',
    text: 'Hej! Tekniker är inplanerad för besök i lokalen. Hör gärna av dig om det finns särskilda tider vi behöver ta hänsyn till.',
  },
  {
    id: 'resolved_verify',
    label: 'Åtgärdat – vänligen kontrollera',
    visibility: 'customer',
    text: 'Hej! Åtgärden är nu slutförd. Kontrollera gärna att allt fungerar som det ska och svara här om något kvarstår.',
  },
];

export interface AssetTcoSummary {
  purchaseCost: number;
  maintenanceCost: number;
  workOrderCost: number;
  serviceCostYear: number;
  totalRepairCost: number;
  totalCostOfOwnership: number;
  linkedWorkOrderCount: number;
  openWorkOrderCount: number;
  repairRatioPct: number | null;
  replaceRecommended: boolean;
}

/**
 * Total Cost of Ownership (TCO) & Repair-vs-Replace-analys per inventarie
 * (jfr UpKeep / Vitec / Facilia). Flaggar för utbyte när ackumulerade
 * reparations- och underhållskostnader når minst 50 % av inköpspriset.
 */
export function computeAssetTco(
  inst: Installation,
  maintenances: MaintenanceRecord[],
  workorders: WorkOrder[]
): AssetTcoSummary {
  const purchaseCost = Number(inst.purchaseCost) || 0;
  const serviceCostYear = Number(inst.serviceCostYear) || 0;

  const maintenanceCost = maintenances
    .filter((m) => m.installationId === inst.id && !m.isWarranty)
    .reduce((sum, m) => sum + (Number(m.cost) || 0), 0);

  const linkedWos = workorders.filter((w) => w.installationId === inst.id);
  const workOrderCost = linkedWos.reduce((sum, w) => sum + (Number(w.costSek) || 0), 0);
  const openWorkOrderCount = linkedWos.filter(
    (w) => w.status !== 'Klart' && w.status !== 'Stängd'
  ).length;

  const totalRepairCost = maintenanceCost + workOrderCost;
  const totalCostOfOwnership = purchaseCost + totalRepairCost;
  const repairRatioPct =
    purchaseCost > 0 ? Math.round((totalRepairCost / purchaseCost) * 100) : null;
  const replaceRecommended = purchaseCost > 0 && totalRepairCost >= purchaseCost * 0.5;

  return {
    purchaseCost,
    maintenanceCost,
    workOrderCost,
    serviceCostYear,
    totalRepairCost,
    totalCostOfOwnership,
    linkedWorkOrderCount: linkedWos.length,
    openWorkOrderCount,
    repairRatioPct,
    replaceRecommended,
  };
}

export function totalLoggedMinutes(wo: Pick<WorkOrder, 'timeLogs'>): number {
  return (wo.timeLogs || []).reduce((sum, entry) => sum + Math.max(0, Number(entry.minutes) || 0), 0);
}

export function formatDurationMinutes(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h} t ${rem} min` : `${h} t`;
}

export function totalPartsCost(wo: Pick<WorkOrder, 'partsUsed'>): number {
  return (wo.partsUsed || []).reduce(
    (sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.unitCostSek) || 0),
    0
  );
}

export function isCheckoutOverdue(inst: Pick<Installation, 'checkedOutTo' | 'expectedCheckinDate'>, todayIso?: string): boolean {
  if (!inst.checkedOutTo || !inst.expectedCheckinDate) return false;
  const ref = todayIso || new Date().toISOString().slice(0, 10);
  return inst.expectedCheckinDate < ref;
}

export function nextAuditDateFrom(fromIsoDate: string, intervalMonths = 12): string {
  const base = /^\d{4}-\d{2}-\d{2}$/.test(fromIsoDate)
    ? new Date(`${fromIsoDate}T12:00:00Z`)
    : new Date();
  const months = Math.max(1, Math.round(intervalMonths || 12));
  base.setUTCMonth(base.getUTCMonth() + months);
  return base.toISOString().slice(0, 10);
}

export const SPARE_PART_CATEGORIES: SparePartCategory[] = [
  'El & Belysning',
  'Ventilation & Filter',
  'Passage & Lås',
  'IT & Nätverk',
  'VVS & Sanitet',
  'Brandskydd',
  'Övrigt',
];

export function isSparePartLowStock(part: Pick<SparePart, 'quantity' | 'minQuantity'>): boolean {
  return Number(part.quantity) <= Number(part.minQuantity);
}

export function defaultSeedSpareParts(nowIso = new Date().toISOString()): SparePart[] {
  return [
    {
      id: 'del-seed-1',
      name: 'Passertagg MIFARE DESFire EV3',
      sku: 'PASS-TAG-01',
      category: 'Passage & Lås',
      unit: 'st',
      quantity: 14,
      minQuantity: 20,
      unitCostSek: 65,
      location: 'Centralförråd · Skåp A1',
      supplierName: 'Securitas / Certego',
      notes: 'Standardtagg för passersystem. Beställ nya vid < 20 st.',
      createdAt: nowIso,
    },
    {
      id: 'del-seed-2',
      name: 'LED-lysrör T8 120 cm 4000K',
      sku: 'EL-LED-T8-120',
      category: 'El & Belysning',
      unit: 'st',
      quantity: 32,
      minQuantity: 10,
      unitCostSek: 115,
      location: 'Centralförråd · Hylla B2',
      supplierName: 'Ahlsell',
      createdAt: nowIso,
    },
    {
      id: 'del-seed-3',
      name: 'Tilluftsfilter F7 (592×592×360)',
      sku: 'VENT-F7-592',
      category: 'Ventilation & Filter',
      unit: 'st',
      quantity: 3,
      minQuantity: 6,
      unitCostSek: 490,
      location: 'Fläktrum / Förråd C',
      supplierName: 'Camfil / Bravida',
      notes: 'Filterbyte 2 ggr/år inför OVK.',
      createdAt: nowIso,
    },
    {
      id: 'del-seed-4',
      name: 'Nätverkskabel Cat6A S/FTP 3 m',
      sku: 'IT-CAT6A-3M',
      category: 'IT & Nätverk',
      unit: 'st',
      quantity: 25,
      minQuantity: 10,
      unitCostSek: 55,
      location: 'IT-förråd · Back 4',
      supplierName: 'Dustin',
      createdAt: nowIso,
    },
    {
      id: 'del-seed-5',
      name: 'Batteri 9V Litium (Brandvarnare / Lås)',
      sku: 'BR-BAT-9V-LI',
      category: 'Brandskydd',
      unit: 'st',
      quantity: 18,
      minQuantity: 12,
      unitCostSek: 48,
      location: 'Centralförråd · Låda A3',
      supplierName: 'Ahlsell',
      createdAt: nowIso,
    },
  ];
}

/** Bakåtkompatibelt alias. */
export const SLA_HOURS_BY_PRIORITY = TARGET_HOURS_BY_PRIORITY;
