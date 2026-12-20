// Tillfällig import i RAM — ENDAST för demon (gate:as i bygget, se
// __FASTIGHET_DEMO_BUILD__). Parsar SQLite/Excel/CSV/JSON helt lokalt i
// webbläsarens minne. Ingenting laddas upp, ingenting skrivs till
// localStorage/IndexedDB. Ladda om/logga ut/stäng fliken = allt borta.
import type { BackupBundle } from '../types/index.ts';

export interface RamTable {
  name: string;
  columns: string[];
  rows: Record<string, unknown>[];
}

export type RamCollection =
  | 'properties' | 'workorders' | 'components' | 'projects' | 'occupancies'
  | 'suppliers' | 'keys' | 'equipment' | 'purchases' | 'plannedActions'
  | 'propertyOwners' | 'installations' | 'todos' | 'news' | 'ignore';

export const RAM_COLLECTION_LABELS: Record<RamCollection, string> = {
  properties: 'Fastigheter',
  workorders: 'Ärenden',
  components: 'Komponenter',
  projects: 'Projekt',
  occupancies: 'Verksamheter/lokaler',
  suppliers: 'Leverantörer',
  keys: 'Nycklar',
  equipment: 'Utrustning',
  purchases: 'Beställningar/ekonomi',
  plannedActions: 'Planerade åtgärder',
  propertyOwners: 'Fastighetsägare',
  installations: 'Installationer/passage',
  todos: 'Att göra',
  news: 'Nyheter',
  ignore: 'Ignorera',
};

const TABLE_SYNONYMS: Record<string, RamCollection> = {
  properties: 'properties', property: 'properties', fastigheter: 'properties', fastighet: 'properties',
  workorders: 'workorders', work_orders: 'workorders', arenden: 'workorders', ärenden: 'workorders',
  felanmalningar: 'workorders', felanmälningar: 'workorders', cases: 'workorders', tickets: 'workorders',
  components: 'components', komponenter: 'components', property_components: 'components',
  projects: 'projects', projekt: 'projects',
  occupancies: 'occupancies', verksamheter: 'occupancies', lokaler: 'occupancies', tenants: 'occupancies',
  suppliers: 'suppliers', leverantorer: 'suppliers', leverantörer: 'suppliers', vendors: 'suppliers',
  keys: 'keys', nycklar: 'keys',
  equipment: 'equipment', utrustning: 'equipment', inventarier: 'equipment',
  purchases: 'purchases', bestallningar: 'purchases', beställningar: 'purchases', orders: 'purchases',
  planned_actions: 'plannedActions', plannedactions: 'plannedActions', atgarder: 'plannedActions', åtgärder: 'plannedActions',
  property_owners: 'propertyOwners', fastighetsagare: 'propertyOwners', fastighetsägare: 'propertyOwners', owners: 'propertyOwners',
  installations: 'installations', installationer: 'installations', passage: 'installations',
  todos: 'todos', news: 'news', nyheter: 'news',
};

const norm = (s: string) =>
  s.toLowerCase().trim().replace(/[\s-]+/g, '_').replace(/[åä]/g, 'a').replace(/ö/g, 'o');

export function guessCollection(tableName: string): RamCollection {
  const n = norm(tableName);
  if (TABLE_SYNONYMS[n]) return TABLE_SYNONYMS[n];
  for (const [key, col] of Object.entries(TABLE_SYNONYMS)) {
    if (n.includes(key) || key.includes(n)) return col;
  }
  return 'ignore';
}

// Kolumnsynonymer (sv/en) -> fältnamn i systemet.
const COLUMN_SYNONYMS: Record<string, string> = {
  id: 'id', namn: 'name', name: 'name', titel: 'title', title: 'title', rubrik: 'title',
  adress: 'address', address: 'address', gatuadress: 'address',
  kommun: 'municipality', municipality: 'municipality', stad: 'municipality',
  objektnr: 'objectNo', objektnummer: 'objectNo', objectno: 'objectNo', object_no: 'objectNo',
  fastighetsbeteckning: 'propertyDesignation', beteckning: 'propertyDesignation',
  fastighetskod: 'propertyCode', propertycode: 'propertyCode', kod: 'propertyCode',
  area: 'totalAreaM2', yta: 'totalAreaM2', totalaream2: 'totalAreaM2', area_m2: 'totalAreaM2', kvm: 'totalAreaM2',
  beskrivning: 'description', description: 'description', text: 'description',
  status: 'status', prioritet: 'priority', priority: 'priority', prio: 'priority',
  kategori: 'faultCategory', category: 'faultCategory', felkategori: 'faultCategory', typ: 'kind', type: 'kind',
  fastighet: 'propertyName', fastighetsnamn: 'propertyName', property: 'propertyName', propertyname: 'propertyName',
  propertyid: 'propertyId', property_id: 'propertyId', fastighetsid: 'propertyId',
  arendenr: 'caseNo', ärendenr: 'caseNo', caseno: 'caseNo', case_no: 'caseNo', nummer: 'caseNo',
  ansvarig: 'assignedTo', assignedto: 'assignedTo', assigned_to: 'assignedTo', handlaggare: 'assignedTo',
  anmalare: 'reporterName', anmälare: 'reporterName', reporter: 'reporterName',
  skapad: 'createdAt', createdat: 'createdAt', created_at: 'createdAt', datum: 'createdAt', date: 'createdAt',
  forfaller: 'dueDate', förfaller: 'dueDate', duedate: 'dueDate', due_date: 'dueDate', slutdatum: 'dueDate',
  kostnad: 'costSek', cost: 'costSek', costsek: 'costSek', pris: 'costSek', belopp: 'costSek', amount: 'costSek',
  placering: 'location', location: 'location', rum: 'room', room: 'room', vaning: 'floor', våning: 'floor',
  installationsar: 'installationYear', installationsår: 'installationYear', installationyear: 'installationYear', ar: 'installationYear', år: 'installationYear', year: 'installationYear',
  livslangd: 'lifespanYears', livslängd: 'lifespanYears', lifespanyears: 'lifespanYears',
  skick: 'condition', condition: 'condition',
  anteckning: 'note', anteckningar: 'note', notes: 'notes', notering: 'note',
  telefon: 'phone', phone: 'phone', epost: 'email', 'e-post': 'email', email: 'email', mejl: 'email',
  kontakt: 'contactPerson', kontaktperson: 'contactPerson',
  leverantor: 'supplierName', leverantör: 'supplierName', supplier: 'supplierName',
  agare: 'landlord', ägare: 'landlord', landlord: 'landlord',
  kstl: 'kstl', kostnadsstalle: 'kstl', kostnadsställe: 'kstl',
};

export function mapColumns(columns: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const col of columns) {
    const key = norm(col).replace(/_/g, '');
    const direct = COLUMN_SYNONYMS[norm(col)] || COLUMN_SYNONYMS[key];
    out[col] = direct || col;
  }
  return out;
}

const str = (v: unknown): string => (v == null ? '' : String(v).trim());
const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(str(v).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : fallback;
};
let seq = 0;
const genId = (prefix: string) => `ram-${prefix}-${Date.now().toString(36)}-${seq++}`;

function mapRow(row: Record<string, unknown>, colMap: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [col, value] of Object.entries(row)) {
    const field = colMap[col] || col;
    if (value !== undefined && value !== null && value !== '') out[field] = value;
  }
  return out;
}

/**
 * Bygger en BackupBundle av generiska tabeller enligt användarens mappning.
 * Bas-bundlen (demo) behålls för användare/moduler; importerade samlingar
 * ersätter demons påhittade motsvarigheter.
 */
export function tablesToBundle(
  tables: RamTable[],
  mapping: Record<string, RamCollection>,
  base: BackupBundle,
): { bundle: BackupBundle; counts: Record<string, number> } {
  const bundle: BackupBundle = JSON.parse(JSON.stringify(base)) as BackupBundle;
  const data = bundle.data as Record<string, unknown>;
  const counts: Record<string, number> = {};
  const now = new Date().toISOString();

  // Först fastigheter, så ärenden/komponenter kan kopplas på namn/id.
  const ordered = [...tables].sort((a, b) =>
    (mapping[a.name] === 'properties' ? 0 : 1) - (mapping[b.name] === 'properties' ? 0 : 1));
  const propertyIdByName = new Map<string, string>();

  for (const table of ordered) {
    const collection = mapping[table.name] || 'ignore';
    if (collection === 'ignore' || table.rows.length === 0) continue;
    const colMap = mapColumns(table.columns);
    const rows = table.rows.map((r) => mapRow(r, colMap));

    if (collection === 'properties') {
      const items = rows.map((r) => ({
        id: str(r.id) || genId('prop'),
        name: str(r.name || r.title) || 'Namnlös fastighet',
        propertyCode: str(r.propertyCode || r.objectNo),
        objectNo: str(r.objectNo) || undefined,
        address: str(r.address),
        municipality: str(r.municipality),
        totalAreaM2: num(r.totalAreaM2),
        propertyDesignation: str(r.propertyDesignation) || undefined,
        landlord: str(r.landlord) || undefined,
        contactPerson: str(r.contactPerson) || undefined,
        note: str(r.note || r.notes) || undefined,
        createdAt: str(r.createdAt) || now,
        updatedAt: now,
      }));
      for (const p of items) propertyIdByName.set(p.name.toLowerCase(), p.id);
      data.properties = items;
      counts.properties = items.length;
    } else if (collection === 'workorders') {
      const items = rows.map((r, i) => ({
        id: str(r.id) || genId('wo'),
        caseNo: str(r.caseNo) || `RAM-${i + 1}`,
        propertyId: str(r.propertyId) || propertyIdByName.get(str(r.propertyName).toLowerCase()) || '',
        title: str(r.title || r.name) || 'Ärende utan titel',
        description: str(r.description),
        faultCategory: str(r.faultCategory || r.kind) || 'Övrigt',
        room: str(r.room) || undefined,
        floor: str(r.floor) || undefined,
        priority: ([1, 2, 3].includes(num(r.priority)) ? num(r.priority) : 2) as 1 | 2 | 3,
        type: 'felanmalan',
        status: str(r.status) || 'Ny',
        costResponsibility: 'fastighetsagare',
        kstl: str(r.kstl),
        occupancyName: str(r.occupancyName) || undefined,
        address: str(r.address) || undefined,
        assignedTo: str(r.assignedTo),
        reporterName: str(r.reporterName) || undefined,
        supplierName: str(r.supplierName) || undefined,
        dueDate: str(r.dueDate),
        costSek: num(r.costSek),
        checklist: [],
        logs: [],
        orders: [],
        source: 'RAM-import (demo)',
        createdAt: str(r.createdAt) || now,
        updatedAt: now,
      }));
      data.workorders = items;
      counts.workorders = items.length;
    } else if (collection === 'components') {
      const items = rows.map((r) => ({
        id: str(r.id) || genId('comp'),
        propertyId: str(r.propertyId) || propertyIdByName.get(str(r.propertyName).toLowerCase()) || '',
        name: str(r.name || r.title) || 'Komponent',
        kind: str(r.kind) || 'Övrigt',
        location: str(r.location) || undefined,
        installationYear: num(r.installationYear, new Date().getFullYear()),
        lifespanYears: num(r.lifespanYears, 25),
        replacementCostSek: num(r.costSek),
        condition: (Math.min(5, Math.max(1, num(r.condition, 3))) || 3) as 1 | 2 | 3 | 4 | 5,
        notes: str(r.notes || r.note) || undefined,
        history: [],
        createdAt: str(r.createdAt) || now,
        updatedAt: now,
      }));
      const registers = (data.registers && typeof data.registers === 'object'
        ? data.registers : {}) as Record<string, unknown>;
      registers.components = items;
      data.registers = registers;
      counts.components = items.length;
    } else {
      // Övriga samlingar: behåll fälten som de är, säkra id/datum.
      const items = rows.map((r) => ({
        ...r,
        id: str(r.id) || genId(collection),
        name: str(r.name || r.title) || undefined,
        title: str(r.title || r.name) || undefined,
        createdAt: str(r.createdAt) || now,
        updatedAt: now,
      }));
      data[collection] = items;
      counts[collection] = items.length;
    }
  }
  bundle.exportedAt = now;
  bundle.counts = counts;
  return { bundle, counts };
}

/**
 * Känner igen Fastighetssystems egen SQLite-databas (fastighet_meta +
 * raw_json-tabeller) och rekonstruerar bundlen exakt, som servern gör.
 * Returnerar null för främmande databaser (då används generisk mappning).
 */
export function bundleFromOwnDbTables(tables: RamTable[]): BackupBundle | null {
  const meta = tables.find((t) => t.name === 'fastighet_meta');
  if (!meta || meta.rows.length === 0) return null;
  const row = meta.rows[0];
  try {
    const header = JSON.parse(str(row.export_json)) as Record<string, unknown>;
    const misc = JSON.parse(str(row.misc_json) || '{}') as Record<string, unknown>;
    const arrays = JSON.parse(str(row.arrays_json) || '{"keys":[],"nestedArrays":[]}') as {
      keys: string[]; nestedArrays: string[][];
    };
    const COLLECTIONS: Record<string, string> = {
      property_owners: 'propertyOwners', properties: 'properties', occupancies: 'occupancies',
      property_managers: 'propertyManagers', workorders: 'workorders', projects: 'projects',
      project_tasks: 'tasks', project_documents: 'documents', project_meetings: 'meetings',
      project_templates: 'templates', checklist_templates: 'checklistTemplates',
      installations: 'installations', passage_inventory: 'passageInventory', equipment: 'equipment',
      keys: 'keys', boundaries: 'boundaries', property_docs: 'propDocs', property_logs: 'propertyLogs',
      suppliers: 'suppliers', purchases: 'purchases', budgets: 'budgets', planned_actions: 'plannedActions',
      attachments: 'attachments', users: 'users', todos: 'todos', news: 'news', absences: 'absences',
      notifications: 'notifications', import_files: 'importFiles',
    };
    const data: Record<string, unknown> = { ...misc };
    const byName = new Map(tables.map((t) => [t.name, t]));
    for (const [table, key] of Object.entries(COLLECTIONS)) {
      if (!arrays.keys.includes(key)) continue;
      const t = byName.get(table);
      if (!t) continue;
      const sorted = [...t.rows].sort((a, b) => num(a.position) - num(b.position));
      data[key] = sorted.map((r, i) => {
        const restored = JSON.parse(str(r.raw_json)) as Record<string, unknown>;
        if (key === 'projects') {
          for (const [childTable, childKey] of [['project_contacts', 'contacts'], ['project_relocations', 'relocations']] as const) {
            if (arrays.nestedArrays[i]?.includes(childKey)) {
              const ct = byName.get(childTable);
              restored[childKey] = (ct?.rows || [])
                .filter((c) => str(c.project_id) === str(r.record_id))
                .sort((a, b) => num(a.position) - num(b.position))
                .map((c) => JSON.parse(str(c.raw_json)));
            }
          }
        }
        return restored;
      });
    }
    return { ...header, data } as BackupBundle;
  } catch {
    return null;
  }
}

/** JSON: BackupBundle, {data:{...}}, lista av objekt eller {tabell:[rader]}. */
export function tablesFromJson(parsed: unknown): { tables: RamTable[]; bundle: BackupBundle | null } {
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (obj.data && typeof obj.data === 'object') {
      return { tables: [], bundle: parsed as BackupBundle };
    }
    const tables: RamTable[] = [];
    for (const [name, value] of Object.entries(obj)) {
      if (Array.isArray(value) && value.every((v) => v && typeof v === 'object')) {
        const columns = [...new Set(value.flatMap((v) => Object.keys(v as object)))];
        tables.push({ name, columns, rows: value as Record<string, unknown>[] });
      }
    }
    if (tables.length) return { tables, bundle: null };
  }
  if (Array.isArray(parsed) && parsed.every((v) => v && typeof v === 'object')) {
    const columns = [...new Set(parsed.flatMap((v) => Object.keys(v as object)))];
    return { tables: [{ name: 'import', columns, rows: parsed as Record<string, unknown>[] }], bundle: null };
  }
  throw new Error('JSON-filen känns inte igen som export eller tabelldata.');
}
