import type { PlannedAction, Project, Property } from '../types/index.ts';

export const WHEEL_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Mars',
  'April',
  'Maj',
  'Juni',
  'Juli',
  'Augusti',
  'September',
  'Oktober',
  'November',
  'December',
] as const;

export const WHEEL_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Maj',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Okt',
  'Nov',
  'Dec',
] as const;

export type WheelKluster = 'Passage' | 'Brand' | 'LS1' | 'LS2' | 'Ospecificerat';

export interface WheelPortfolioItem {
  id: string;
  rad: number;
  verksamhet: string;
  namn: string;
  adress: string;
  vad: string;
  kommentar: string;
  sanela: string;
  typ: 'Investering' | 'Drift';
  prio: 1 | 2 | 3 | null;
  kluster: WheelKluster;
  ansvarig: string;
  drift_tkr: number;
  invest_tkr: number;
  budget_tkr: number;
  months: string[];
  klart: boolean;
  source: 'imported' | 'live-project';
  liveProjectId?: string;
  year?: number;
}

export const QUARTER_MONTHS: Record<1 | 2 | 3 | 4, readonly string[]> = {
  1: ['Januari', 'Februari', 'Mars'],
  2: ['April', 'Maj', 'Juni'],
  3: ['Juli', 'Augusti', 'September'],
  4: ['Oktober', 'November', 'December'],
};

// The previous import format stored no year and was built around the 2026 workbook.
export const LEGACY_WHEEL_PORTFOLIO_YEAR = 2026;
export const importedWheelYear = (item: Pick<WheelPortfolioItem, 'year'>) =>
  Number.isInteger(item.year) && item.year! >= 1900 && item.year! <= 9999 ? item.year! : LEGACY_WHEEL_PORTFOLIO_YEAR;

export const WHEEL_PORTFOLIO_STORAGE_KEY = 'fastighet_arshjul_portfolio_v1';

export function parseWheelNumeric(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? Math.round(val) : 0;
  const s = String(val)
    .replace(/\s+/g, '')
    .replace(',', '.')
    .replace(/[^\d.-]/g, '');
  const parsed = parseFloat(s);
  return Number.isNaN(parsed) ? 0 : Math.round(parsed);
}

export function normalizeWheelKluster(raw: unknown): WheelKluster {
  const s = String(raw ?? '').trim();
  if (!s) return 'Ospecificerat';
  const low = s.toLowerCase();
  if (low.includes('brand') || low.includes('utrym') || low.includes('sba')) {
    return 'Brand';
  }
  if (low.includes('pass') || low.includes('larm') || low.includes('lås') || low.includes('porttelefon')) {
    return 'Passage';
  }
  if (s.toUpperCase().includes('LS1')) return 'LS1';
  if (s.toUpperCase().includes('LS2')) return 'LS2';
  return 'Ospecificerat';
}

function findRowValue(row: Record<string, unknown>, possibleKeys: string[]): string {
  const entries = Object.entries(row);
  for (const k of possibleKeys) {
    const target = k.trim().toLowerCase();
    for (const [rowKey, val] of entries) {
      if (rowKey.trim().toLowerCase() === target && val !== undefined && val !== null) {
        return String(val).trim();
      }
    }
  }
  return '';
}

function findRowValueFuzzy(row: Record<string, unknown>, fragments: string[]): string {
  const entries = Object.entries(row);
  for (const frag of fragments) {
    const target = frag.toLowerCase();
    for (const [rowKey, val] of entries) {
      if (rowKey.trim().toLowerCase().includes(target) && val !== undefined && val !== null && String(val).trim() !== '') {
        return String(val).trim();
      }
    }
  }
  return '';
}

export function transformExcelRowsToWheelItems(
  rows: Record<string, unknown>[], year = LEGACY_WHEEL_PORTFOLIO_YEAR
): WheelPortfolioItem[] {
  const results: WheelPortfolioItem[] = [];
  let radCounter = 1;

  rows.forEach((row) => {
    const vad = findRowValue(row, [
      'Vad ska göras',
      'vad',
      'åtgärd',
      'beskrivning',
      'aktivitet',
    ]);
    const namn = findRowValue(row, [
      'Namn på verksamheten',
      'fastighet',
      'fastighet/verksamhet',
      'namn',
      'objekt',
    ]);

    if (!vad && !namn) return;
    if (namn && namn.toLowerCase() === 'namn på verksamheten') return;

    const verksamhet = findRowValue(row, ['Verksamhet', 'avdelning']);
    const adress = findRowValue(row, ['Adress', 'gatuadress']);
    const kommentar = findRowValue(row, ['Kommentar', 'notering']);
    const sanela = findRowValue(row, ['Handläggarens kommentarer', 'sanela']);
    const typRaw = findRowValue(row, ['Drift eller investering', 'typ']);
    const prioRaw = findRowValue(row, ['Prio ', 'Prio', 'prioritet']);
    const klusterRaw = findRowValue(row, ['Kluster', 'kategori']);
    const ansvarigRaw = findRowValue(row, ['Ansvarig', 'handläggare']);

    const driftRaw =
      findRowValue(row, [
        'Uppskattat pris drift exkl moms, tkr',
        'Kalkyl Drift (tkr)',
        'drift_tkr',
        'drift',
      ]) || findRowValueFuzzy(row, ['pris drift']);

    const investRaw =
      findRowValue(row, [
        'Uppskattat pris investering exkl moms, tkr',
        'Kalkyl Investering (tkr)',
        'invest_tkr',
        'kalkyl',
      ]) || findRowValueFuzzy(row, ['pris investering']);

    const budgetRaw =
      findRowValue(row, [
        `Budget ${year} investeringar, tkr`,
        `Budget ${year} (tkr)`,
        'budget_tkr',
        'budget',
      ]) || findRowValueFuzzy(Object.fromEntries(
        Object.entries(row).filter(([key]) => !/\b(?:19|20)\d{2}\b/.test(key))
      ), ['budget']);

    const klartRaw = findRowValue(row, ['Klart', 'status', 'genomförd']);

    const cleanDrift = parseWheelNumeric(driftRaw);
    const cleanInvest = parseWheelNumeric(investRaw);
    const cleanBudget = parseWheelNumeric(budgetRaw);

    const rowEntries = Object.entries(row);
    const projectMonths: string[] = [];

    // Support either individual month columns ("Januari".."December" / "Jan".."Dec")
    // OR a single comma-separated "Schemalagda Månader" column (from CSV re-import)
    const combinedMonthsRaw = findRowValue(row, ['Schemalagda Månader', 'Månader']);
    if (combinedMonthsRaw) {
      const lowerCombined = combinedMonthsRaw.toLowerCase();
      WHEEL_MONTH_NAMES.forEach((m, idx) => {
        const short = WHEEL_MONTH_SHORT[idx].toLowerCase();
        if (lowerCombined.includes(m.toLowerCase()) || new RegExp(`\\b${short}\\b`, 'i').test(lowerCombined)) {
          projectMonths.push(m);
        }
      });
    } else {
      WHEEL_MONTH_NAMES.forEach((m, idx) => {
        const mLow = m.toLowerCase();
        const shortLow = WHEEL_MONTH_SHORT[idx].toLowerCase();
        const matchEntry = rowEntries.find(([k]) => {
          const kl = k.trim().toLowerCase();
          return kl === mLow || kl === shortLow;
        });
        const val = matchEntry ? matchEntry[1] : undefined;
        if (val !== undefined && val !== null) {
          const strVal = String(val).trim();
          if (strVal.length > 0 && strVal.toLowerCase() !== '0' && strVal !== '-' && strVal.toLowerCase() !== 'false') {
            projectMonths.push(m);
          }
        }
      });
    }

    const kluster = normalizeWheelKluster(klusterRaw);

    let prio: 1 | 2 | 3 | null = null;
    const pNum = parseInt(prioRaw, 10);
    if (pNum === 1 || pNum === 2 || pNum === 3) prio = pNum;

    let typ: 'Investering' | 'Drift' = 'Drift';
    if (String(typRaw).toLowerCase().includes('invest') || cleanInvest > 0 || cleanBudget > 0) {
      typ = 'Investering';
    }

    const klartLower = String(klartRaw ?? '').trim().toLowerCase();
    const klart = klartLower === 'x' || klartLower === 'klar' || klartLower === 'ja' || klartLower === 'true';

    results.push({
      id: `P-${radCounter + 1}`,
      rad: radCounter + 1,
      verksamhet: verksamhet || 'Fastighet',
      namn: namn || 'Ospecificerad fastighet',
      adress: adress || '',
      vad: vad || 'Ingen åtgärd angiven',
      kommentar: kommentar || '',
      sanela: sanela || '',
      typ,
      prio,
      kluster,
      ansvarig: ansvarigRaw ? String(ansvarigRaw).trim() : 'Ej tilldelad',
      drift_tkr: cleanDrift,
      invest_tkr: cleanInvest,
      budget_tkr: cleanBudget,
      months: projectMonths,
      klart,
      source: 'imported',
      year,
    });

    radCounter++;
  });

  return results;
}

export function mapLiveProjectsToWheelItems(
  projects: Project[],
  properties: Property[],
  year: number
): WheelPortfolioItem[] {
  const propMap = new Map(properties.map((p) => [p.id, p]));
  const items: WheelPortfolioItem[] = [];

  projects.forEach((pr, idx) => {
    if (pr.archived) return;
    const prop = pr.propertyId ? propMap.get(pr.propertyId) : undefined;
    const monthSet = new Set<number>();

    // Collect months from milestones in `year`
    (pr.milestones || []).forEach((ms) => {
      if (ms.targetDate && ms.targetDate.startsWith(`${year}-`)) {
        const m = Number(ms.targetDate.slice(5, 7));
        if (m >= 1 && m <= 12) monthSet.add(m);
      }
    });

    // Collect months from startDate / endDate overlapping `year`
    const startYear = pr.startDate ? Number(pr.startDate.slice(0, 4)) : null;
    const endYear = pr.endDate ? Number(pr.endDate.slice(0, 4)) : null;
    if (startYear && endYear && startYear <= year && endYear >= year) {
      const mStart = startYear < year ? 1 : Number(pr.startDate.slice(5, 7)) || 1;
      const mEnd = endYear > year ? 12 : Number(pr.endDate.slice(5, 7)) || mStart;
      for (let m = Math.max(1, mStart); m <= Math.min(12, Math.max(mStart, mEnd)); m++) {
        monthSet.add(m);
      }
    } else if (startYear === year) {
      const m = Number(pr.startDate.slice(5, 7));
      if (m >= 1 && m <= 12) monthSet.add(m);
    } else if (endYear === year) {
      const m = Number(pr.endDate.slice(5, 7));
      if (m >= 1 && m <= 12) monthSet.add(m);
    }

    const hasDatedMilestone = (pr.milestones || []).some(ms => /^\d{4}-(0[1-9]|1[0-2])-/.test(ms.targetDate || ''));
    // Keep unscheduled projects available in their creation year, but never borrow dates from another year.
    if (!monthSet.size && (startYear || endYear || hasDatedMilestone ||
        (pr.createdAt && Number(pr.createdAt.slice(0, 4)) !== year))) return;

    const months = Array.from(monthSet)
      .sort((a, b) => a - b)
      .map((m) => WHEEL_MONTH_NAMES[m - 1]);

    const combinedText = `${pr.projectType || ''} ${pr.name || ''} ${pr.description || ''}`;
    let kluster = normalizeWheelKluster(combinedText);
    if (kluster === 'Ospecificerat') {
      kluster = 'LS1';
    }

    const prio: 1 | 2 | 3 =
      pr.managerApprovalRequired || pr.status === 'Genomförande' ? 1 : 2;

    const budgetTkr = Math.round((pr.budgetTotalSek || 0) / 1000);
    const calcTkr = Math.round((pr.spentTotalSek || 0) / 1000);
    const isInvest =
      budgetTkr > 0 ||
      calcTkr >= 50 ||
      pr.projectType === 'Nybyggnation' ||
      pr.projectType === 'Lokalanpassning' ||
      pr.projectType === 'SBA & Brandskydd';

    items.push({
      id: pr.projectNumber || `PRJ-${idx + 1}`,
      rad: idx + 1,
      verksamhet: prop?.facilityType || pr.projectType || 'Fastighet',
      namn: prop?.name || pr.name,
      adress: prop?.address || '',
      vad: pr.name + (pr.description ? ` – ${pr.description}` : ''),
      kommentar: pr.budgetDeviationComment || '',
      sanela: '',
      typ: isInvest ? 'Investering' : 'Drift',
      prio,
      kluster,
      ansvarig: pr.projectLeader || 'Ej tilldelad',
      drift_tkr: isInvest ? 0 : calcTkr,
      invest_tkr: isInvest ? calcTkr : 0,
      budget_tkr: budgetTkr,
      months,
      klart: pr.status === 'Avslutat',
      source: 'live-project',
      liveProjectId: pr.id,
    });
  });

  return items;
}

export function wheelActionMonths(action: Pick<PlannedAction, 'month' | 'months'>): number[] {
  const valid = (month: number) => Number.isInteger(month) && month >= 1 && month <= 12;
  const months = (action.months ?? []).filter(valid);
  return months.length ? [...new Set(months)].sort((a, b) => a - b) :
    valid(action.month) ? [action.month] : [];
}

export function summarizeWheelSchedule(
  items: WheelPortfolioItem[],
  actions: PlannedAction[],
  year: number,
) {
  const validActions = actions.filter(a => a.year === year && wheelActionMonths(a).length);
  const scheduled = items.filter(p => p.months.some(m => (WHEEL_MONTH_NAMES as readonly string[]).includes(m)));
  const months = WHEEL_MONTH_NAMES.map((name, i) => {
    const controls = validActions.filter(a => wheelActionMonths(a).includes(i + 1));
    return {
      projects: scheduled.filter(p => p.months.includes(name)).length,
      actions: controls.length,
      done: controls.filter(a => a.status === 'Klar').length,
    };
  });
  const quarters = ([1, 2, 3, 4] as const).map(q =>
    scheduled.filter(p => p.months.some(m => QUARTER_MONTHS[q].includes(m))).length +
    validActions.filter(a => wheelActionMonths(a).some(month => Math.ceil(month / 3) === q)).length
  );
  return { months, quarters, total: scheduled.length + validActions.length };
}

export const SAMPLE_WHEEL_2026_ITEMS: WheelPortfolioItem[] = [
  { id: 'DEMO-1', rad: 1, verksamhet: 'Exempelverksamhet', namn: 'Exempellokalen', adress: 'Exempelgatan 1',
    vad: 'Översyn av belysning', kommentar: '', sanela: '', typ: 'Investering', prio: 2, kluster: 'Ospecificerat',
    ansvarig: 'Testsamordnare', drift_tkr: 0, invest_tkr: 42, budget_tkr: 50, months: ['April'], klart: false, source: 'imported' },
];

export function buildWheelCsvExport(items: WheelPortfolioItem[], year: number): string {
  const headers = [
    'Projekt-ID',
    'Fastighet/Verksamhet',
    'Adress',
    'Vad ska göras',
    'Kluster',
    'Ansvarig',
    'Prio',
    'Typ',
    `Budget ${year} (tkr)`,
    'Kalkyl Investering (tkr)',
    'Kalkyl Drift (tkr)',
    'Schemalagda Månader',
    'Status',
  ];

  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

  const lines = [headers.join(';')];
  items.forEach((p) => {
    lines.push(
      [
        esc(p.id),
        esc(p.namn),
        esc(p.adress),
        esc(p.vad),
        esc(p.kluster),
        esc(p.ansvarig),
        esc(p.prio ?? ''),
        esc(p.typ),
        esc(p.budget_tkr || 0),
        esc(p.invest_tkr || 0),
        esc(p.drift_tkr || 0),
        esc(p.months.join(', ')),
        esc(p.klart ? 'Klar' : 'Planerad'),
      ].join(';')
    );
  });

  return '\uFEFF' + lines.join('\r\n');
}

export const EXCEL_VBA_MACRO_CODE = `Option Explicit

' 1. Uppdatera alla tabeller och beräkningar
Sub UppdateraDashboard()
    ThisWorkbook.RefreshAll
    MsgBox "Dashboarden och tabellerna är uppdaterade!", vbInformation, "Klart"
End Sub

' 2. Snabbformulär för att lägga till projekt i Tabell1
Sub LaggTillProjekt()
    Dim ws As Worksheet
    Dim tbl As ListObject
    Dim nyRad As ListRow
    Dim pNamn As String, pAtgard As String, pKluster As String, pAnsvarig As String
    
    Set ws = ThisWorkbook.Sheets("2026")
    Set tbl = ws.ListObjects("Tabell1")
    
    pNamn = InputBox("Fastighetens namn (t.ex. Exempellokalen):", "Nytt projekt")
    If Trim(pNamn) = "" Then Exit Sub
    
    pAtgard = InputBox("Vad ska göras? (t.ex. Nytt passagesystem):", "Åtgärd")
    If Trim(pAtgard) = "" Then Exit Sub
    
    pKluster = InputBox("Kluster (Passage / Brand / LS1 / LS2):", "Kluster", "Passage")
    pAnsvarig = InputBox("Ansvarig:", "Handläggare", "")
    
    Set nyRad = tbl.ListRows.Add(AlwaysInsert:=True)
    With nyRad.Range
        .Cells(1, tbl.ListColumns("Namn på verksamheten").Index).Value = pNamn
        .Cells(1, tbl.ListColumns("Vad ska göras").Index).Value = pAtgard
        .Cells(1, tbl.ListColumns("Kluster").Index).Value = pKluster
        .Cells(1, tbl.ListColumns("Ansvarig").Index).Value = pAnsvarig
        .Cells(1, tbl.ListColumns("Prio ").Index).Value = 1
    End With
    
    MsgBox "Projektet har lagts till i Tabell1!", vbInformation, "Registrerat"
End Sub`;
