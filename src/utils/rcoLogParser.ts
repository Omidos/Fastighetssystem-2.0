export interface RcoLogEntry {
  date: string;
  time: string;
  unit: string;
  firstName: string;
  lastName: string;
  group: string;
  eventType: string;
}

export interface RcoTrainingUser {
  name: string;
  group: string;
  pinError: number;
  timeoutError: number;
  totalErrors: number;
  lastDoor: string;
}

export interface RcoMissingTag {
  id: string;
  count: number;
  door: string;
  lastTime: string;
  event: string;
  suggestedAction: string;
  severity: 'rose' | 'amber' | 'success';
}

export interface RcoDoorAlarmStat {
  unit: string;
  forced: number;
  passageVolume: number;
  ratio: number;
  riskLabel: 'Hög Risk' | 'Medel Risk' | 'Låg';
  recommendedAction: string;
}

export interface RcoCriticalEvent {
  date: string;
  time: string;
  unit: string;
  event: string;
  humanSummary: string;
  person: string;
}

export interface RcoAutoArmingEntry {
  area: string;
  time: string;
  date: string;
}

export interface RcoAnalysisResult {
  passagesCount: number;
  uniquePeopleCount: number;
  pinErrors: number;
  m5Missing: number;
  doorAlarms: number;
  doorCounts: Array<{ name: string; count: number }>;
  trainingUsers: RcoTrainingUser[];
  missingTags: RcoMissingTag[];
  doorAlarmStats: RcoDoorAlarmStat[];
  hourlyActivity: number[];
  criticalEvents: RcoCriticalEvent[];
  autoArmingSchemes: Array<{ area: string; time: string }>;
  dailyPassages: Array<{ date: string; count: number }>;
  availableDates: string[];
  dateSpan: { from: string; to: string } | null;
}

export const EXAMPLE_RCO_LOGS: RcoLogEntry[] = [
  { date: '2030-01-02', time: '10:00:00', unit: 'KL 999:1 Exempelentré', firstName: 'Demo', lastName: 'Testperson', group: 'Exempelgrupp', eventType: 'Godkänd passage' },
  { date: '2030-01-02', time: '10:02:00', unit: 'KL 999:1 Exempelentré', firstName: 'Demo', lastName: 'Testperson', group: 'Exempelgrupp', eventType: 'Pinkodfel' },
  { date: '2030-01-02', time: '10:03:00', unit: 'KL 999:2 Exempeldörr', firstName: '', lastName: '', group: '', eventType: 'Dörrlarm' },
];

export function decodeRcoLogBuffer(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

export function parseRcoLogText(text: string): RcoLogEntry[] {
  const lines = text.split(/\r?\n/);
  const parsed: RcoLogEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const columns = line.split('\t');
    if (columns.length < 2) continue;
    if (columns[0].includes('Datum') || columns[1].includes('Tid')) continue;

    parsed.push({
      date: (columns[0] || '').trim(),
      time: (columns[1] || '').trim(),
      unit: (columns[2] || '').trim(),
      firstName: (columns[3] || '').trim(),
      lastName: (columns[4] || '').trim(),
      group: (columns[5] || '').trim(),
      eventType: (columns[6] || '').trim(),
    });
  }

  return parsed;
}

export function detectRcoBuildingNode(logs: RcoLogEntry[]): {
  nodeId: string;
  suggestedObjectName: string;
} {
  if (logs.length === 0) {
    return { nodeId: '', suggestedObjectName: 'Fastighet X' };
  }

  const nodeCounter: Record<string, number> = {};
  for (const log of logs) {
    const match = (log.unit || '').match(/(KL|MAP|UC|IO)\s*([0-9]+):/i);
    if (match) {
      const nid = match[2];
      nodeCounter[nid] = (nodeCounter[nid] || 0) + 1;
    }
  }

  let topNode = '';
  let maxCount = 0;
  for (const [node, count] of Object.entries(nodeCounter)) {
    if (count > maxCount) {
      maxCount = count;
      topNode = node;
    }
  }

  if (!topNode) {
    return { nodeId: 'Okänd nod', suggestedObjectName: 'Fastighet X' };
  }

  return {
    nodeId: `Node ${topNode}`,
    suggestedObjectName: `Fastighet Larmnod ${topNode}`,
  };
}

export function analyzeRcoLogs(
  logs: RcoLogEntry[],
  dateFilter = 'ALL'
): RcoAnalysisResult {
  let passagesCount = 0;
  let pinErrors = 0;
  let m5Missing = 0;
  let doorAlarms = 0;

  const uniquePeople = new Set<string>();
  const doorCountsMap: Record<string, number> = {};
  const trainingMap: Record<string, RcoTrainingUser> = {};
  const missingTagsMap: Record<string, RcoMissingTag> = {};
  const doorAlarmMap: Record<string, { unit: string; forced: number; passageVolume: number }> = {};
  const hourlyActivity = Array<number>(24).fill(0);
  const criticalEvents: RcoCriticalEvent[] = [];
  const autoArmingMap: Record<string, string> = {};
  const dailyPassagesMap: Record<string, number> = {};
  const datesSet = new Set<string>();

  for (const log of logs) {
    const event = log.eventType || '';
    const date = log.date || '';

    if (date) datesSet.add(date);
    if (event === 'Passage in' && date) {
      dailyPassagesMap[date] = (dailyPassagesMap[date] || 0) + 1;
    }

    if (dateFilter !== 'ALL' && date !== dateFilter) continue;

    const personKey = `${log.firstName} ${log.lastName}`.trim();
    const unit = log.unit || 'Okänd dörr';

    if (event === 'Passage in') {
      passagesCount++;
      if (personKey) uniquePeople.add(personKey);
      doorCountsMap[unit] = (doorCountsMap[unit] || 0) + 1;
    }

    if (event.includes('Obehörig, fel pinkod') || event.includes('Pinkod inte klar')) {
      pinErrors++;
      let name = 'Okänd medarbetare';
      let cardInfo = log.group || '-';
      const nameMatch = event.match(/fel pinkod\s*\(([^)]+)\)\s*([^(]+)/i);
      if (nameMatch) {
        name = nameMatch[2].split('/')[0].trim();
        cardInfo = (nameMatch[2].split('/')[1] || log.group || '-').trim();
      } else if (personKey) {
        name = personKey;
      }

      if (!trainingMap[name]) {
        trainingMap[name] = {
          name,
          group: cardInfo,
          pinError: 0,
          timeoutError: 0,
          totalErrors: 0,
          lastDoor: unit,
        };
      }
      if (event.includes('Felaktig pinkod')) {
        trainingMap[name].pinError++;
      } else {
        trainingMap[name].timeoutError++;
      }
      trainingMap[name].totalErrors = trainingMap[name].pinError + trainingMap[name].timeoutError;
      trainingMap[name].lastDoor = unit;
    }

    if (event.includes('Obehörig, ID-kod') && event.includes('saknas')) {
      m5Missing++;
      const tagMatch = event.match(/ID-kod\s*([0-9/]+)/i);
      const tagId = tagMatch ? tagMatch[1] : 'Okänt taggnr';

      let suggestedAction = 'Spärra i M5';
      let severity: RcoMissingTag['severity'] = 'rose';
      if (tagId.startsWith('5942') || tagId.startsWith('5065')) {
        suggestedAction = 'Utred (Hemtjänst)';
        severity = 'amber';
      }
      if (event.includes('Faeza')) {
        suggestedAction = 'Faeza Ibrahimi - Lägg till';
        severity = 'success';
      }

      if (!missingTagsMap[tagId]) {
        missingTagsMap[tagId] = {
          id: tagId,
          count: 0,
          door: unit,
          lastTime: `${log.date} ${log.time}`.trim(),
          event,
          suggestedAction,
          severity,
        };
      }
      missingTagsMap[tagId].count++;
      missingTagsMap[tagId].lastTime = `${log.date} ${log.time}`.trim();
    }

    if (event === 'Dörr uppbruten') {
      doorAlarms++;
      if (!doorAlarmMap[unit]) {
        doorAlarmMap[unit] = { unit, forced: 0, passageVolume: 0 };
      }
      doorAlarmMap[unit].forced++;
    }

    const isCritical =
      event.includes('Dörr uppbruten') ||
      event.includes('Inbrott (A-larm)') ||
      event.includes('Inslagsbegränsning aktiverad') ||
      event.includes('Larmstyrning frånkoppling') ||
      event.includes('Larmstyrning tillkoppling') ||
      event.includes('Obehörig, spärrad');

    if (isCritical) {
      let humanSummary = event;
      if (event.includes('Inslagsbegränsning aktiverad')) {
        humanSummary = 'Säkerhetsspärr utlöst på terminalen pga. upprepade fel pinkodsförsök.';
      } else if (event.includes('Dörr uppbruten')) {
        humanSummary = 'Dörrlarm utlöst vid dörren.';
      } else if (event.includes('Inbrott (A-larm)')) {
        humanSummary = 'Skarpt inbrottslarm (A-larm) utlöst i byggnaden.';
      } else if (event.includes('Larmstyrning frånkoppling')) {
        humanSummary = 'Systemet frånkopplades manuellt av medarbetare.';
      }

      criticalEvents.push({
        date: log.date,
        time: log.time,
        unit,
        event,
        humanSummary,
        person: personKey || (event.includes('Avarn') ? 'Väktare' : ''),
      });
    }

    if (event.includes('tillkopplat') && event.includes('(auto)')) {
      const area = event.replace('Larmområde tillkopplat ', '').replace(' (auto)', '').trim();
      autoArmingMap[area] = (log.time || '').slice(0, 5);
    }

    if (log.time) {
      const hour = parseInt(log.time.split(':')[0], 10);
      if (!Number.isNaN(hour) && hour >= 0 && hour < 24) {
        if (
          event === 'Passage in' ||
          event.includes('IR Passage') ||
          event.includes('Larmingång aktiverad')
        ) {
          hourlyActivity[hour]++;
        }
      }
    }
  }

  for (const [unit, vol] of Object.entries(doorCountsMap)) {
    if (!doorAlarmMap[unit]) {
      doorAlarmMap[unit] = { unit, forced: 0, passageVolume: 0 };
    }
    doorAlarmMap[unit].passageVolume = vol;
  }

  const doorAlarmStats: RcoDoorAlarmStat[] = Object.values(doorAlarmMap)
    .map((d) => {
      const ratio = d.passageVolume > 0 ? (d.forced / d.passageVolume) * 100 : 0;
      let riskLabel: RcoDoorAlarmStat['riskLabel'] = 'Låg';
      let recommendedAction = 'Normalt underhåll';
      if (d.forced > 3 || ratio > 5) {
        riskLabel = 'Hög Risk';
        recommendedAction = 'Beställ justering av dörrstängare';
      } else if (d.forced > 0) {
        riskLabel = 'Medel Risk';
        recommendedAction = 'Kontrollera magnetkontakt / slutbleck';
      }
      return {
        ...d,
        ratio,
        riskLabel,
        recommendedAction,
      };
    })
    .sort((a, b) => b.forced - a.forced || b.passageVolume - a.passageVolume);

  const availableDates = Array.from(datesSet).sort();
  const dailyPassages = Object.entries(dailyPassagesMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, count]) => ({ date, count }));

  criticalEvents.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));

  return {
    passagesCount,
    uniquePeopleCount: uniquePeople.size,
    pinErrors,
    m5Missing,
    doorAlarms,
    doorCounts: Object.entries(doorCountsMap)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
    trainingUsers: Object.values(trainingMap).sort((a, b) => b.totalErrors - a.totalErrors),
    missingTags: Object.values(missingTagsMap).sort((a, b) => b.count - a.count),
    doorAlarmStats,
    hourlyActivity,
    criticalEvents,
    autoArmingSchemes: Object.entries(autoArmingMap).map(([area, time]) => ({ area, time })),
    dailyPassages,
    availableDates,
    dateSpan:
      availableDates.length > 0
        ? { from: availableDates[0], to: availableDates[availableDates.length - 1] }
        : null,
  };
}

export function buildRcoServiceReport(
  logs: RcoLogEntry[],
  objectName: string,
  detectedNodeId: string
): string {
  const badDoors: string[] = [];
  for (const log of logs) {
    if (log.eventType === 'Dörr uppbruten' && log.unit && !badDoors.includes(log.unit)) {
      badDoors.push(log.unit);
    }
  }

  let dynamicSection = '';
  if (badDoors.length === 0) {
    dynamicSection =
      'INGA FEL DETEKTERADE I LOGGEN.\nAlla dörrar rapporteras fungera normalt.';
  } else {
    badDoors.forEach((door, index) => {
      dynamicSection += `${index + 1}. DÖRR: "${door}"\n`;
      dynamicSection +=
        '   - Symptom: Dörren har genererat "Dörr uppbruten"-larm som återställs automatiskt.\n';
      dynamicSection +=
        '   - Diagnos: Slapp dörrstängare eller feljusterad dörr-/magnetkontakt som glappar vid stängning.\n';
      dynamicSection +=
        '   - Åtgärd: Justering av dörrstängare, dörrbroms samt byte/kontroll av magnetkontakt.\n\n';
    });
  }

  const today = new Date().toISOString().slice(0, 10);
  return `========================================
FELANMÄLAN - LÅS & PASSAGEUNDERLAG
Skapad: ${today}
Objekt: ${objectName || 'Fastighet X'} (Exempelkommunen)
Detekterad Nod: ${detectedNodeId || 'Okänd'}
========================================

Hej,

Härmed beställs förebyggande och felavhjälpande dörrjusteringar baserat på systematisk logganalys av dörrbeteenden under den inlästa loggperioden:

${dynamicSection}
Vänligen återkoppla med bekräftelse samt planerad tidpunkt för åtgärd.

Med vänlig hälsning,
Lokalsamordnare, Fastighetssystem Exempelkommunen`;
}

export function buildRcoCsvExport(logs: RcoLogEntry[]): string {
  const esc = (s: string) => `"${(s || '').replace(/"/g, '""')}"`;
  const lines = ['Datum;Tid;Enhet;Förnamn;Efternamn;Kortnamn;Händelse'];
  for (const l of logs) {
    lines.push(
      `${l.date};${l.time};${esc(l.unit)};${esc(l.firstName)};${esc(l.lastName)};${esc(l.group)};${esc(l.eventType)}`
    );
  }
  return '\uFEFF' + lines.join('\r\n');
}
