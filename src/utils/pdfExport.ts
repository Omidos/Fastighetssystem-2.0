import { jsPDF } from 'jspdf';
import {
  AnnualBudget,
  Installation,
  MaintenanceRecord,
  OutcomeData,
  PlannedAction,
  Project,
  ProjectDocument,
  ProjectMeeting,
  ProjectTask,
  Property,
  PurchaseItem,
  WorkOrder,
} from '../types/index.ts';
import { formatDate, formatSEK, SYSTEM_TODAY } from './formatters.ts';
import { ORG_CONFIG } from './fastighetDomain.ts';

function safeTxt(input: string | undefined | null): string {
  if (!input) return '';
  return String(input)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, ' | ')
    .replace(/\u2192/g, '->');
}

function drawHeader(doc: jsPDF, title: string, subtitle: string, rightLabel: string) {
  // Subtle Fastighetssystem teal banner line at top
  doc.setFillColor(15, 118, 110); // #0f766e
  doc.rect(0, 0, 210, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 118, 110);
  doc.text(safeTxt(`${ORG_CONFIG.name} (${ORG_CONFIG.shortName})`), 14, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text(safeTxt(rightLabel), 196, 14, { align: 'right' });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(safeTxt(title), 182);
  doc.text(titleLines, 14, 23);

  const afterTitleY = 23 + titleLines.length * 6.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(71, 85, 105);
  const subLines = doc.splitTextToSize(safeTxt(subtitle), 182);
  doc.text(subLines, 14, afterTitleY);

  const lineY = afterTitleY + subLines.length * 5 + 2;
  doc.setDrawColor(226, 232, 240);
  doc.line(14, lineY, 196, lineY);
  return lineY + 6;
}

function addFooters(doc: jsPDF) {
  const total = doc.getNumberOfPages();
  for (let i = 1; i <= total; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.line(14, 282, 196, 282);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(`${ORG_CONFIG.shortName} Lokalsamordning · KSTL ${ORG_CONFIG.kstl}`), 14, 287);
    doc.text(`Sida ${i} av ${total}`, 196, 287, { align: 'right' });
  }
}

function ensureSpace(doc: jsPDF, y: number, needed: number): number {
  if (y + needed > 274) {
    doc.addPage();
    doc.setFillColor(15, 118, 110);
    doc.rect(0, 0, 210, 3, 'F');
    return 16;
  }
  return y;
}

export function exportProjectReportPdf(params: {
  project: Project;
  property?: Property;
  tasks: ProjectTask[];
  documents: ProjectDocument[];
  meetings: ProjectMeeting[];
}) {
  const { project, property, tasks, documents, meetings } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawHeader(
    doc,
    project.name,
    `Projektrapport · ${project.projectNumber} · ${property?.name || 'Okänd lokal'}`,
    `Utskriven ${formatDate(SYSTEM_TODAY)}`
  );

  // KPI cards row (4 clean boxes matching app theme)
  const kpis = [
    { label: 'Status', val: project.status },
    { label: 'Framsteg', val: `${project.progressPercent}%` },
    { label: 'Budget', val: formatSEK(project.budgetTotalSek) },
    { label: 'Upparbetat', val: formatSEK(project.spentTotalSek) },
  ];
  const boxW = 43.5;
  kpis.forEach((k, idx) => {
    const x = 14 + idx * (boxW + 2.5);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, boxW, 17, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(k.label), x + 3, y + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(k.val), x + 3, y + 12.5);
  });
  y += 23;

  // Progress bar
  doc.setFillColor(226, 232, 240);
  doc.roundedRect(14, y, 182, 2.5, 1, 1, 'F');
  const pctWidth = Math.max(0, Math.min(182, (182 * project.progressPercent) / 100));
  doc.setFillColor(15, 118, 110);
  doc.roundedRect(14, y, pctWidth, 2.5, 1, 1, 'F');
  y += 8;

  // Metadata grid
  const metaRows: Array<[string, string, string, string]> = [
    ['Lokal / Boende', property?.name || '-', 'Objektnr', property?.objectNo || '-'],
    ['Adress', property?.address || '-', 'Verksamhetstyp', property?.facilityType || '-'],
    ['Projekttyp', project.projectType, 'Projektledare', project.projectLeader],
    ['Startdatum', formatDate(project.startDate), 'Slutdatum', formatDate(project.endDate)],
    [
      'Budgetavvikelse',
      formatSEK((project.budgetTotalSek || 0) - (project.spentTotalSek || 0)),
      'Dokument / Möten',
      `${documents.length} dok · ${meetings.length} möten`,
    ],
  ];

  doc.setFontSize(8.5);
  metaRows.forEach(([l1, v1, l2, v2]) => {
    y = ensureSpace(doc, y, 7);
    doc.setDrawColor(241, 245, 249);
    doc.line(14, y + 4.5, 196, y + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(l1), 14, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(v1).slice(0, 38), 46, y + 3);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(l2), 108, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(v2).slice(0, 38), 140, y + 3);
    y += 6.5;
  });

  if (project.description) {
    y = ensureSpace(doc, y + 3, 18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 118, 110);
    doc.text('Beskrivning & omfattning', 14, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(safeTxt(project.description), 182);
    doc.text(lines, 14, y);
    y += lines.length * 4.5 + 4;
  }

  // Tasks Summary + List
  y = ensureSpace(doc, y + 3, 24);
  const doneCount = tasks.filter((t) => t.status === 'Klart').length;
  const doingCount = tasks.filter((t) => t.status === 'Pågående').length;
  const todoCount = tasks.filter((t) => t.status === 'Att göra').length;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 118, 110);
  doc.text(`Uppgifter (${tasks.length} st: ${doneCount} klara, ${doingCount} pågår, ${todoCount} att göra)`, 14, y);
  y += 5;

  if (tasks.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Inga uppgifter registrerade i detta projekt.', 14, y + 2);
    y += 8;
  } else {
    // Table Header
    doc.setFillColor(241, 245, 249);
    doc.rect(14, y, 182, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text('Uppgift', 16, y + 4.3);
    doc.text('Ansvarig', 112, y + 4.3);
    doc.text('Status', 148, y + 4.3);
    doc.text('Senast', 175, y + 4.3);
    y += 7;

    tasks.forEach((t) => {
      y = ensureSpace(doc, y, 7);
      doc.setDrawColor(241, 245, 249);
      doc.line(14, y + 5, 196, y + 5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(t.title).slice(0, 52), 16, y + 3.5);
      doc.setTextColor(71, 85, 105);
      doc.text(safeTxt(t.assignedTo || '-').slice(0, 20), 112, y + 3.5);
      doc.text(safeTxt(t.status), 148, y + 3.5);
      doc.text(safeTxt(t.dueDate ? formatDate(t.dueDate) : '-'), 175, y + 3.5);
      y += 6;
    });
  }

  // Meetings
  if (meetings.length > 0) {
    y = ensureSpace(doc, y + 5, 20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 118, 110);
    doc.text(`Mötesprotokoll (${meetings.length} st)`, 14, y);
    y += 6;

    meetings.slice(0, 8).forEach((m) => {
      y = ensureSpace(doc, y, 12);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(`${formatDate(m.meetingDate)} · ${m.title}`), 14, y);
      y += 4;
      if (m.protocolSummary) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        const sLines = doc.splitTextToSize(safeTxt(m.protocolSummary), 182).slice(0, 3);
        doc.text(sLines, 14, y);
        y += sLines.length * 4 + 3;
      } else {
        y += 2;
      }
    });
  }

  addFooters(doc);
  const safeNo = (project.projectNumber || project.id).replace(/[^a-zA-Z0-9_-]/g, '-');
  doc.save(`Projektrapport-${safeNo}.pdf`);
}

export function exportWorkOrderPdf(params: { workOrder: WorkOrder; property?: Property }) {
  const { workOrder: wo, property: prop } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawHeader(
    doc,
    wo.title,
    `Arbetsorder ${wo.caseNo} · ${prop?.name || 'Okänd lokal'}`,
    `Utskriven ${formatDate(SYSTEM_TODAY)}`
  );

  const info: Array<[string, string, string, string]> = [
    ['Lokal / Boende', prop?.name || '-', 'Objektnr', prop?.objectNo || '-'],
    ['Adress', prop?.address || '-', 'Rum / Plats', wo.room || '-'],
    ['Status', wo.status, 'Prioritet', `Prio ${wo.priority}`],
    ['Kategori', wo.faultCategory || wo.type, 'Tilldelad', wo.assignedTo || '-'],
    ['Anmält', formatDate(wo.createdAt), 'Klart senast', formatDate(wo.dueDate)],
    [
      'Kostnadsansvar',
      wo.costResponsibility === 'landlord' ? 'Fastighetsägaren' : 'Hyresgästen',
      'KSTL',
      wo.kstl || ORG_CONFIG.kstl,
    ],
  ];

  doc.setFontSize(8.5);
  info.forEach(([l1, v1, l2, v2]) => {
    y = ensureSpace(doc, y, 7);
    doc.setDrawColor(241, 245, 249);
    doc.line(14, y + 4.5, 196, y + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(l1), 14, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(v1).slice(0, 38), 46, y + 3);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(l2), 108, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(v2).slice(0, 38), 140, y + 3);
    y += 6.5;
  });

  if (wo.description) {
    y = ensureSpace(doc, y + 4, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 118, 110);
    doc.text('Beskrivning av fel', 14, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    const lines = doc.splitTextToSize(safeTxt(wo.description), 182);
    doc.text(lines, 14, y);
    y += lines.length * 4.5 + 4;
  }

  if (wo.checklist.length > 0) {
    y = ensureSpace(doc, y + 3, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 118, 110);
    doc.text('Checklista', 14, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    wo.checklist.forEach((c) => {
      y = ensureSpace(doc, y, 6);
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(`[${c.done ? 'X' : ' '}] ${c.text}`), 16, y);
      y += 5;
    });
    y += 3;
  }

  if (wo.logs.length > 0) {
    y = ensureSpace(doc, y + 3, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 118, 110);
    doc.text('Åtgärdslogg & vad som är gjort', 14, y);
    y += 5;
    wo.logs.slice(0, 10).forEach((l) => {
      y = ensureSpace(doc, y, 8);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(51, 65, 85);
      doc.text(safeTxt(`${l.at} · ${l.by}`), 14, y);
      y += 4;
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      const lLines = doc.splitTextToSize(safeTxt(l.text), 180);
      doc.text(lLines, 16, y);
      y += lLines.length * 4 + 2;
    });
  }

  // Signature strip for field execution
  y = ensureSpace(doc, y + 8, 22);
  doc.setDrawColor(203, 213, 225);
  doc.line(14, y + 12, 68, y + 12);
  doc.line(78, y + 12, 132, y + 12);
  doc.line(142, y + 12, 196, y + 12);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Datum utfört', 14, y + 16);
  doc.text('Utfört av', 78, y + 16);
  doc.text('Signatur', 142, y + 16);

  addFooters(doc);
  doc.save(`Arbetsorder-${wo.caseNo || wo.id}.pdf`);
}

export function exportAnalyticsReportPdf(params: {
  periodLabel: string;
  createdCount: number;
  closedCount: number;
  avgLeadDays: number;
  inTimePct: number;
  avgRating: number;
  ratedCount: number;
  byCat: Array<[string, number]>;
  byProp: Array<[string, number]>;
  recurring: Array<[string, string, number]>;
  costRows: Array<[string, number, number]>;
  topCosts?: Array<[string, string, number]>;
}) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = drawHeader(
    doc,
    'Verksamhets- & Ärenderapport',
    `Period: ${params.periodLabel}`,
    `Utskriven ${formatDate(SYSTEM_TODAY)}`
  );

  const kpis = [
    { label: 'Nya ärenden', val: `${params.createdCount} (${params.closedCount} stängda)` },
    { label: 'Snittledtid', val: params.avgLeadDays ? `${params.avgLeadDays.toFixed(1)} d` : '-' },
    { label: 'Klara i tid', val: `${params.inTimePct}%` },
    {
      label: 'Kundbetyg',
      val: params.ratedCount ? `${params.avgRating.toFixed(1)} / 5` : 'Inga betyg',
    },
  ];
  const boxW = 43.5;
  kpis.forEach((k, idx) => {
    const x = 14 + idx * (boxW + 2.5);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, boxW, 17, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(k.label), x + 3, y + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(k.val), x + 3, y + 12.5);
  });
  y += 24;

  const drawSectionTable = (heading: string, rows: Array<[string, string]>) => {
    y = ensureSpace(doc, y, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 118, 110);
    doc.text(safeTxt(heading), 14, y);
    y += 5;
    if (rows.length === 0) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text('Ingen data för vald period.', 14, y);
      y += 7;
      return;
    }
    rows.forEach(([label, val]) => {
      y = ensureSpace(doc, y, 6);
      doc.setDrawColor(241, 245, 249);
      doc.line(14, y + 4.5, 196, y + 4.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(label).slice(0, 70), 14, y + 3);
      doc.setFont('helvetica', 'bold');
      doc.text(safeTxt(val), 196, y + 3, { align: 'right' });
      y += 5.5;
    });
    y += 4;
  };

  drawSectionTable(
    'Ärenden per felkategori',
    params.byCat.map(([c, n]) => [c, `${n} st`])
  );
  drawSectionTable(
    'Flest ärenden per lokal (topp 10)',
    params.byProp.map(([p, n]) => [p, `${n} st`])
  );
  drawSectionTable(
    'Återkommande fel (minst 3 gånger på 12 månader)',
    params.recurring.map(([p, c, n]) => [`${p} · ${c}`, `${n} ggr`])
  );
  drawSectionTable(
    'Kostnad per verksamhet (Beställningslistan)',
    params.costRows.map(([p, d, i]) => [
      p,
      `Drift ${formatSEK(d)} | Inv ${formatSEK(i)}`,
    ])
  );
  if (params.topCosts && params.topCosts.length > 0) {
    drawSectionTable(
      'Största kostnader (topp 10)',
      params.topCosts.map(([what, propName, sek]) => [
        `${what} (${propName})`,
        formatSEK(sek),
      ])
    );
  }

  addFooters(doc);
  doc.save(`Verksamhetsrapport-${SYSTEM_TODAY}.pdf`);
}

/** Protokoll för en kontroll, service eller reparation (t.ex. SBA-rond eller besiktning). */
export function exportMaintenancePdf(params: {
  record: MaintenanceRecord;
  property?: Property;
  installation?: Installation;
}) {
  const { record: r, property: prop, installation: inst } = params;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawHeader(
    doc,
    r.name,
    `${r.type} · ${prop?.name || 'Okänd lokal'}`,
    `Utskriven ${formatDate(SYSTEM_TODAY)}`
  );

  const info: Array<[string, string, string, string]> = [
    ['Lokal', prop?.name || '-', 'Objektnr', prop?.objectNo || '-'],
    ['Adress', prop?.address || '-', 'Inventarie', inst ? `${inst.assetTag || ''} ${inst.system}`.trim() : '-'],
    ['Typ', r.type, 'Resultat', r.result || '-'],
    ['Startdatum', formatDate(r.startDate), 'Utfört', r.completedAt ? formatDate(r.completedAt) : '-'],
    ['Ansvarig', r.responsible || '-', 'Utfört av', r.completedBy || '-'],
    ['Leverantör', r.supplier || '-', 'Kostnad', r.cost != null ? formatSEK(r.cost) : '-'],
    ['Garanti', r.isWarranty ? 'Ja' : 'Nej', 'Ärende', r.workOrderId || '-'],
  ];

  doc.setFontSize(8.5);
  info.forEach(([l1, v1, l2, v2]) => {
    y = ensureSpace(doc, y, 7);
    doc.setDrawColor(241, 245, 249);
    doc.line(14, y + 4.5, 196, y + 4.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(l1), 14, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(v1).slice(0, 38), 46, y + 3);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(l2), 108, y + 3);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(v2).slice(0, 38), 140, y + 3);
    y += 6.5;
  });

  if (r.notes) {
    y = ensureSpace(doc, y + 4, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 118, 110);
    doc.text('Anteckningar och avvikelser', 14, y);
    y += 5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    const lines = doc.splitTextToSize(safeTxt(r.notes), 182);
    doc.text(lines, 14, y);
    y += lines.length * 4.5 + 4;
  }

  y = ensureSpace(doc, y + 8, 22);
  doc.setDrawColor(203, 213, 225);
  doc.line(14, y + 12, 68, y + 12);
  doc.line(78, y + 12, 132, y + 12);
  doc.line(142, y + 12, 196, y + 12);
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('Datum', 14, y + 16);
  doc.text('Utfört av', 78, y + 16);
  doc.text('Signatur', 142, y + 16);

  addFooters(doc);
  doc.save(`Protokoll-${(prop?.objectNo || prop?.name || 'lokal').replace(/\s+/g, '_')}-${r.completedAt || r.startDate}.pdf`);
}

export interface AnnualReportPdfParams {
  year: number;
  projects: Project[];
  properties: Property[];
  plannedActions: PlannedAction[];
  purchases: PurchaseItem[];
  budget: AnnualBudget;
  outcome?: OutcomeData | null;
  save?: boolean;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dec'];

function parseIsoYear(value?: string | null): number | null {
  if (!value) return null;
  const m = String(value).match(/^(\d{4})/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function projectOverlapsYear(project: Project, year: number): boolean {
  if (project.archived) return false;
  const startY = parseIsoYear(project.startDate);
  const endY = parseIsoYear(project.endDate);
  if (startY === null && endY === null) return true;
  if (startY !== null && endY !== null) {
    return startY <= year && endY >= year;
  }
  return startY === year || endY === year;
}

const PROJECT_STATUS_ORDER: Record<string, number> = {
  Genomförande: 0,
  Slutbesiktning: 1,
  Upphandling: 2,
  Projektering: 3,
  Planering: 4,
  Avslutat: 5,
};

export function buildAnnualReportSummary(params: AnnualReportPdfParams) {
  const { year, projects, properties, plannedActions, purchases, budget, outcome } = params;
  const propMap = new Map(properties.map((p) => [p.id, p]));
  const projMap = new Map(projects.map((p) => [p.id, p]));

  // 1. Ekonomi (beställningar & budget för året)
  const yearPurchases = purchases.filter((p) => {
    if (p.archived) return false;
    if (typeof p.year === 'number' && p.year > 0) return p.year === year;
    return parseIsoYear(p.date) === year;
  });

  const driftSpent = yearPurchases
    .filter((p) => p.category === 'drift')
    .reduce((sum, p) => sum + (Number(p.amountSek) || 0), 0);
  const investSpent = yearPurchases
    .filter((p) => p.category === 'invest')
    .reduce((sum, p) => sum + (Number(p.amountSek) || 0), 0);
  const totalSpent = driftSpent + investSpent;

  const driftBudget = Number(budget?.driftBudgetSek) || 0;
  const investBudget = Number(budget?.investBudgetSek) || 0;
  const totalBudget = driftBudget + investBudget;

  const byPropertyMap = new Map<string, { name: string; drift: number; invest: number; total: number }>();
  yearPurchases.forEach((p) => {
    const key = p.propertyId || p.verksamhet || 'general';
    const name =
      (p.propertyId ? propMap.get(p.propertyId)?.name : undefined) ||
      p.verksamhet ||
      'Förvaltningsgemensamt';
    const entry = byPropertyMap.get(key) || { name, drift: 0, invest: 0, total: 0 };
    const amt = Number(p.amountSek) || 0;
    if (p.category === 'drift') entry.drift += amt;
    else entry.invest += amt;
    entry.total += amt;
    byPropertyMap.set(key, entry);
  });
  const costByProperty = Array.from(byPropertyMap.values()).sort((a, b) => b.total - a.total);
  const topPurchases = [...yearPurchases]
    .sort((a, b) => (Number(b.amountSek) || 0) - (Number(a.amountSek) || 0))
    .slice(0, 12);

  let outcomeSummary: {
    period: string;
    driftSek: number;
    investSek: number;
    capitalSek: number;
  } | null = null;
  if (outcome && outcome.year === year && Array.isArray(outcome.periods) && outcome.periods.length > 0) {
    let oDrift = 0;
    let oInvest = 0;
    let oCapital = 0;
    outcome.periods.forEach((p) => {
      const val = Number(p.sek) || 0;
      if (p.kind === 'drift') oDrift += val;
      else if (p.kind === 'invest') oInvest += val;
      else if (p.kind === 'capital') oCapital += val;
    });
    outcomeSummary = {
      period: outcome.period || `${year}`,
      driftSek: oDrift,
      investSek: oInvest,
      capitalSek: oCapital,
    };
  }

  // 2. Projekt (aktiva & avslutade som berör året)
  const yearProjects = projects
    .filter((p) => projectOverlapsYear(p, year))
    .sort((a, b) => {
      const oa = PROJECT_STATUS_ORDER[a.status] ?? 9;
      const ob = PROJECT_STATUS_ORDER[b.status] ?? 9;
      if (oa !== ob) return oa - ob;
      return String(a.projectNumber || a.name).localeCompare(String(b.projectNumber || b.name), 'sv');
    });

  const projectBudgetTotal = yearProjects.reduce((s, p) => s + (Number(p.budgetTotalSek) || 0), 0);
  const projectSpentTotal = yearProjects.reduce((s, p) => s + (Number(p.spentTotalSek) || 0), 0);
  const completedProjects = yearProjects.filter((p) => p.status === 'Avslutat').length;
  const activeProjects = yearProjects.length - completedProjects;
  const avgProgress =
    yearProjects.length > 0
      ? Math.round(
          yearProjects.reduce((s, p) => s + (Number(p.progressPercent) || 0), 0) / yearProjects.length
        )
      : 0;

  // 3. Årshjul (planerade åtgärder för året)
  const yearActions = plannedActions
    .filter((a) => !a.year || a.year === year)
    .sort((a, b) => {
      if (a.month !== b.month) return a.month - b.month;
      return String(a.title || '').localeCompare(String(b.title || ''), 'sv');
    });

  const doneActions = yearActions.filter((a) => a.status === 'Klar').length;
  const inProgressActions = yearActions.filter((a) => a.status === 'Pågår').length;
  const plannedOnlyActions = yearActions.length - doneActions - inProgressActions;
  const quarters = [1, 2, 3, 4].map((q) => {
    const items = yearActions.filter((a) => Math.ceil((a.month || 1) / 3) === q);
    return {
      q,
      label: `Q${q}`,
      total: items.length,
      done: items.filter((a) => a.status === 'Klar').length,
    };
  });

  return {
    year,
    propMap,
    projMap,
    economy: {
      purchaseCount: yearPurchases.length,
      driftBudget,
      investBudget,
      totalBudget,
      driftSpent,
      investSpent,
      totalSpent,
      driftRemaining: driftBudget - driftSpent,
      investRemaining: investBudget - investSpent,
      totalRemaining: totalBudget - totalSpent,
      driftPct: driftBudget > 0 ? Math.round((driftSpent / driftBudget) * 100) : 0,
      investPct: investBudget > 0 ? Math.round((investSpent / investBudget) * 100) : 0,
      totalPct: totalBudget > 0 ? Math.round((totalSpent / totalBudget) * 100) : 0,
      costByProperty,
      topPurchases,
      outcomeSummary,
    },
    projects: {
      items: yearProjects,
      total: yearProjects.length,
      active: activeProjects,
      completed: completedProjects,
      avgProgress,
      budgetTotal: projectBudgetTotal,
      spentTotal: projectSpentTotal,
      spentPct: projectBudgetTotal > 0 ? Math.round((projectSpentTotal / projectBudgetTotal) * 100) : 0,
    },
    wheel: {
      items: yearActions,
      total: yearActions.length,
      done: doneActions,
      inProgress: inProgressActions,
      planned: plannedOnlyActions,
      completionPct: yearActions.length > 0 ? Math.round((doneActions / yearActions.length) * 100) : 0,
      quarters,
    },
  };
}

/** Sammanställd årsrapport i PDF som kombinerar Ekonomi, Projekt och Årshjul för valt år. */
export function exportAnnualReportPdf(params: AnnualReportPdfParams): jsPDF {
  const summary = buildAnnualReportSummary(params);
  const { year, economy, projects: projSummary, wheel, propMap, projMap } = summary;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });

  let y = drawHeader(
    doc,
    `Sammanställd Årsrapport ${year}`,
    'Projektportfölj · Årshjul · Ekonomi & Beställningar',
    `Utskriven ${formatDate(SYSTEM_TODAY)}`
  );

  // KPI cards row (4 boxes)
  const kpis = [
    {
      label: `Projekt (${year})`,
      val: `${projSummary.total} st`,
      sub: `Snitt ${projSummary.avgProgress}% · ${projSummary.completed} klara`,
    },
    {
      label: `Årshjul (${year})`,
      val: `${wheel.done} / ${wheel.total} klara`,
      sub: `${wheel.completionPct}% genomfört`,
    },
    {
      label: 'Driftutfall',
      val: formatSEK(economy.driftSpent),
      sub: `Budget ${formatSEK(economy.driftBudget)} (${economy.driftPct}%)`,
    },
    {
      label: 'Investering',
      val: formatSEK(economy.investSpent),
      sub: `Budget ${formatSEK(economy.investBudget)} (${economy.investPct}%)`,
    },
  ];
  const boxW = 43.5;
  kpis.forEach((k, idx) => {
    const x = 14 + idx * (boxW + 2.5);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, boxW, 21, 2, 2, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(k.label), x + 3, y + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(k.val).slice(0, 22), x + 3, y + 12.2);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(safeTxt(k.sub).slice(0, 28), x + 3, y + 17.5);
  });
  y += 27;

  const drawSectionTitle = (title: string, subtitle?: string) => {
    y = ensureSpace(doc, y + 2, 18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11.5);
    doc.setTextColor(15, 118, 110);
    doc.text(safeTxt(title), 14, y);
    if (subtitle) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(safeTxt(subtitle), 196, y, { align: 'right' });
    }
    y += 2.5;
    doc.setDrawColor(203, 213, 225);
    doc.line(14, y, 196, y);
    y += 4.5;
  };

  // =========================================================================
  // SEKTION 1: EKONOMI
  // =========================================================================
  drawSectionTitle(
    `1. Ekonomi & Budget (${year})`,
    `${economy.purchaseCount} bokförda beställningar`
  );

  // Budget vs. Utfall table
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y, 182, 6.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Post', 16, y + 4.4);
  doc.text('Årsbudget', 92, y + 4.4, { align: 'right' });
  doc.text('Beställt / Utfall', 136, y + 4.4, { align: 'right' });
  doc.text('Kvar', 172, y + 4.4, { align: 'right' });
  doc.text('Utnyttjat', 194, y + 4.4, { align: 'right' });
  y += 6.5;

  const budgetRows = [
    {
      label: 'Drift',
      budget: economy.driftBudget,
      spent: economy.driftSpent,
      rem: economy.driftRemaining,
      pct: economy.driftPct,
      bold: false,
    },
    {
      label: 'Investering',
      budget: economy.investBudget,
      spent: economy.investSpent,
      rem: economy.investRemaining,
      pct: economy.investPct,
      bold: false,
    },
    {
      label: 'Totalt',
      budget: economy.totalBudget,
      spent: economy.totalSpent,
      rem: economy.totalRemaining,
      pct: economy.totalPct,
      bold: true,
    },
  ];

  budgetRows.forEach((row) => {
    y = ensureSpace(doc, y, 7);
    if (row.bold) {
      doc.setFillColor(248, 250, 252);
      doc.rect(14, y, 182, 6.8, 'F');
    }
    doc.setFont('helvetica', row.bold ? 'bold' : 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(safeTxt(row.label), 16, y + 4.6);
    doc.text(safeTxt(formatSEK(row.budget)), 92, y + 4.6, { align: 'right' });
    doc.text(safeTxt(formatSEK(row.spent)), 136, y + 4.6, { align: 'right' });
    doc.setTextColor(row.rem < 0 ? 185 : 15, row.rem < 0 ? 28 : 23, row.rem < 0 ? 28 : 42);
    doc.text(safeTxt(formatSEK(row.rem)), 172, y + 4.6, { align: 'right' });
    doc.setTextColor(15, 23, 42);
    doc.text(`${row.pct}%`, 194, y + 4.6, { align: 'right' });
    doc.setDrawColor(226, 232, 240);
    doc.line(14, y + 6.8, 196, y + 6.8);
    y += 6.8;
  });
  y += 3;

  // Optional imported Excel Outcome summary
  if (economy.outcomeSummary) {
    y = ensureSpace(doc, y, 11);
    doc.setFillColor(240, 253, 250);
    doc.setDrawColor(153, 246, 228);
    doc.roundedRect(14, y, 182, 9.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 118, 110);
    doc.text(safeTxt(`Utfall Excel (${economy.outcomeSummary.period}):`), 17, y + 6);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    const outText = `Drift ${formatSEK(economy.outcomeSummary.driftSek)}  |  Investering ${formatSEK(
      economy.outcomeSummary.investSek
    )}  |  Kapital ${formatSEK(economy.outcomeSummary.capitalSek)}`;
    doc.text(safeTxt(outText), 193, y + 6, { align: 'right' });
    y += 12.5;
  }

  // Cost per property (top 10)
  if (economy.costByProperty.length > 0) {
    y = ensureSpace(doc, y, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text('Kostnad per lokal / verksamhet (topp 10)', 14, y + 2);
    y += 4.5;

    doc.setFillColor(241, 245, 249);
    doc.rect(14, y, 182, 6, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Lokal / Verksamhet', 16, y + 4.1);
    doc.text('Drift', 132, y + 4.1, { align: 'right' });
    doc.text('Investering', 164, y + 4.1, { align: 'right' });
    doc.text('Totalt', 194, y + 4.1, { align: 'right' });
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    economy.costByProperty.slice(0, 10).forEach((entry) => {
      y = ensureSpace(doc, y, 6.2);
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(entry.name).slice(0, 52), 16, y + 4.2);
      doc.setTextColor(71, 85, 105);
      doc.text(safeTxt(formatSEK(entry.drift)), 132, y + 4.2, { align: 'right' });
      doc.text(safeTxt(formatSEK(entry.invest)), 164, y + 4.2, { align: 'right' });
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(formatSEK(entry.total)), 194, y + 4.2, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setDrawColor(241, 245, 249);
      doc.line(14, y + 6, 196, y + 6);
      y += 6;
    });
    y += 3;
  }

  // Top purchases
  if (economy.topPurchases.length > 0) {
    y = ensureSpace(doc, y, 16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(51, 65, 85);
    doc.text(`Största beställningar & inköp (${economy.topPurchases.length} av ${economy.purchaseCount})`, 14, y + 2);
    y += 4.5;

    doc.setFillColor(241, 245, 249);
    doc.rect(14, y, 182, 6, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Datum', 16, y + 4.1);
    doc.text('Beskrivning & Lokal', 37, y + 4.1);
    doc.text('Typ', 142, y + 4.1);
    doc.text('Status', 158, y + 4.1);
    doc.text('Belopp', 194, y + 4.1, { align: 'right' });
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    economy.topPurchases.forEach((p) => {
      y = ensureSpace(doc, y, 6.2);
      const loc = (p.propertyId ? propMap.get(p.propertyId)?.name : undefined) || p.verksamhet || '';
      const label = loc ? `${p.what} (${loc})` : p.what;
      doc.setTextColor(71, 85, 105);
      doc.text(safeTxt(p.date || '-').slice(0, 10), 16, y + 4.2);
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(label).slice(0, 56), 37, y + 4.2);
      doc.setTextColor(71, 85, 105);
      doc.text(p.category === 'invest' ? 'Inv.' : 'Drift', 142, y + 4.2);
      doc.text(safeTxt(p.status || '-').slice(0, 11), 158, y + 4.2);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(formatSEK(p.amountSek)), 194, y + 4.2, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setDrawColor(241, 245, 249);
      doc.line(14, y + 6, 196, y + 6);
      y += 6;
    });
    y += 4;
  } else {
    y = ensureSpace(doc, y, 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(`Inga bokförda beställningar registrerade för ${year}.`), 14, y + 3);
    y += 8;
  }

  // =========================================================================
  // SEKTION 2: PROJEKT
  // =========================================================================
  drawSectionTitle(
    `2. Projektportfölj (${year})`,
    `${projSummary.active} aktiva · ${projSummary.completed} avslutade · Snitt ${projSummary.avgProgress}%`
  );

  // Project budget ribbon
  y = ensureSpace(doc, y, 10);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, y, 182, 8.5, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  doc.text(
    safeTxt(
      `Total projektbudget: ${formatSEK(projSummary.budgetTotal)}   |   Upparbetat: ${formatSEK(
        projSummary.spentTotal
      )} (${projSummary.spentPct}%)`
    ),
    17,
    y + 5.5
  );
  y += 11.5;

  if (projSummary.items.length === 0) {
    y = ensureSpace(doc, y, 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(`Inga projekt kopplade till ${year}.`), 14, y + 3);
    y += 8;
  } else {
    const drawProjectTableHeader = () => {
      doc.setFillColor(241, 245, 249);
      doc.rect(14, y, 182, 6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Projektnr & Namn', 16, y + 4.1);
      doc.text('Lokal', 84, y + 4.1);
      doc.text('Status', 124, y + 4.1);
      doc.text('Framsteg', 143, y + 4.1);
      doc.text('Upparbetat / Budget', 178, y + 4.1, { align: 'right' });
      doc.text('Slut', 194, y + 4.1, { align: 'right' });
      y += 6;
    };

    y = ensureSpace(doc, y, 14);
    drawProjectTableHeader();

    projSummary.items.forEach((p) => {
      if (y + 6.8 > 274) {
        y = ensureSpace(doc, y, 14);
        drawProjectTableHeader();
      }
      const propName = propMap.get(p.propertyId)?.name || '-';
      const projLabel = p.projectNumber ? `${p.projectNumber} ${p.name}` : p.name;
      const budgetStr = `${formatSEK(p.spentTotalSek)} / ${formatSEK(p.budgetTotalSek)}`;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(projLabel).slice(0, 38), 16, y + 4.4);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(safeTxt(propName).slice(0, 22), 84, y + 4.4);
      doc.text(safeTxt(p.status).slice(0, 11), 124, y + 4.4);
      doc.text(`${p.progressPercent ?? 0}%`, 144, y + 4.4);
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(budgetStr).slice(0, 26), 178, y + 4.4, { align: 'right' });
      doc.setTextColor(71, 85, 105);
      doc.text(safeTxt(p.endDate ? p.endDate.slice(0, 10) : '-'), 194, y + 4.4, { align: 'right' });
      doc.setDrawColor(241, 245, 249);
      doc.line(14, y + 6.4, 196, y + 6.4);
      y += 6.4;
    });
    y += 4;
  }

  // =========================================================================
  // SEKTION 3: ÅRSHJUL
  // =========================================================================
  drawSectionTitle(
    `3. Årshjul (${year})`,
    `${wheel.done} klara · ${wheel.inProgress} pågår · ${wheel.planned} planerade`
  );

  // Quarter summary strip
  y = ensureSpace(doc, y, 10);
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(14, y, 182, 8.5, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  const qLine = wheel.quarters
    .map((q) => `${q.label}: ${q.done}/${q.total} klara`)
    .join('   |   ');
  doc.text(safeTxt(qLine), 17, y + 5.5);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 118, 110);
  doc.text(safeTxt(`Totalt ${wheel.completionPct}%`), 193, y + 5.5, { align: 'right' });
  y += 11.5;

  if (wheel.items.length === 0) {
    y = ensureSpace(doc, y, 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(100, 116, 139);
    doc.text(safeTxt(`Inga planerade åtgärder i årshjulet för ${year}.`), 14, y + 3);
    y += 8;
  } else {
    const drawWheelTableHeader = () => {
      doc.setFillColor(241, 245, 249);
      doc.rect(14, y, 182, 6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(71, 85, 105);
      doc.text('Mån', 16, y + 4.1);
      doc.text('Åtgärd', 28, y + 4.1);
      doc.text('Kategori', 94, y + 4.1);
      doc.text('Lokal / Projekt', 128, y + 4.1);
      doc.text('Ansvarig', 163, y + 4.1);
      doc.text('Status', 194, y + 4.1, { align: 'right' });
      y += 6;
    };

    y = ensureSpace(doc, y, 14);
    drawWheelTableHeader();

    wheel.items.forEach((a) => {
      if (y + 6.4 > 274) {
        y = ensureSpace(doc, y, 14);
        drawWheelTableHeader();
      }
      const mLabel = SHORT_MONTHS[(a.month || 1) - 1] || '-';
      const linkedProj = a.projectId ? projMap.get(a.projectId) : undefined;
      const linkedProp = a.propertyId ? propMap.get(a.propertyId) : undefined;
      const targetLabel = linkedProj
        ? `${linkedProj.projectNumber || ''} ${linkedProj.name}`.trim()
        : linkedProp?.name || a.occupancyName || 'Förvaltningsgemensamt';

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(15, 118, 110);
      doc.text(mLabel, 16, y + 4.3);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(15, 23, 42);
      doc.text(safeTxt(a.title).slice(0, 38), 28, y + 4.3);
      doc.setTextColor(71, 85, 105);
      doc.text(safeTxt(a.category || '-').slice(0, 20), 94, y + 4.3);
      doc.text(safeTxt(targetLabel).slice(0, 21), 128, y + 4.3);
      doc.text(safeTxt(a.responsible || '-').slice(0, 15), 163, y + 4.3);
      if (a.status === 'Klar') {
        doc.setTextColor(21, 128, 61);
      } else if (a.status === 'Pågår') {
        doc.setTextColor(180, 83, 9);
      } else {
        doc.setTextColor(71, 85, 105);
      }
      doc.text(safeTxt(a.status || 'Planerad'), 194, y + 4.3, { align: 'right' });
      doc.setDrawColor(241, 245, 249);
      doc.line(14, y + 6.2, 196, y + 6.2);
      y += 6.2;
    });
  }

  addFooters(doc);
  if (params.save !== false) {
    doc.save(`Arsrapport-${year}.pdf`);
  }
  return doc;
}

