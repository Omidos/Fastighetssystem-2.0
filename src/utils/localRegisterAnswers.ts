import type { AppUser, Occupancy, Project, Property, Supplier, WorkOrder } from '../types/index.ts';
import { canAccess, isOwnWorkOrder } from './permissions.ts';

type Register = 'properties' | 'occupancies' | 'projects' | 'workorders' | 'suppliers';
export type StructuredRegister =
  | Register
  | 'propertyOwners'
  | 'purchases'
  | 'plannedActions'
  | 'installations'
  | 'boundaries'
  | 'passageInventory';
type Scope = 'registered' | 'active' | 'archived' | 'all' | 'open' | 'closed';
type CountIntent = { register: Register; scope: Scope };
export type RegisterEvidence = {
  label: string;
  filter: string;
  checkedAt: string;
  ids: string[];
  register: StructuredRegister;
};
export type RegisterAnswer = { answer: string; evidence?: RegisterEvidence };
export interface RegisterLoaders {
  getProperties(): Promise<Property[]>;
  getOccupancies(): Promise<Occupancy[]>;
  getProjects(): Promise<Project[]>;
  getWorkOrders(): Promise<WorkOrder[]>;
  getSuppliers(): Promise<Supplier[]>;
}

const nounMap: Record<string, Register> = { lokaler: 'properties', fastigheter: 'properties', verksamheter: 'occupancies', projekt: 'projects', ärenden: 'workorders', leverantörer: 'suppliers' };
const labels: Record<Register, string> = { properties: 'Lokalregistret', occupancies: 'Verksamhetsregistret', projects: 'Projektregistret', workorders: 'Ärenderegistret', suppliers: 'Leverantörsregistret' };
const plural: Record<Register, string> = { properties: 'lokaler', occupancies: 'verksamheter', projects: 'projekt', workorders: 'ärenden', suppliers: 'leverantörer' };
const singular: Record<Register, string> = { properties: 'lokal', occupancies: 'verksamhet', projects: 'projekt', workorders: 'ärende', suppliers: 'leverantör' };

// Strictly recognize unqualified register counts. A filter we cannot interpret
// must never silently become a count of the entire register.
export function parseRegisterCountQuestion(question: string): CountIntent | 'unsupported' | null {
  const q = question.toLocaleLowerCase('sv-SE')
    .replace(/[?!.,:;]+/g, ' ')
    .replace(/\b(?:svara (?:kort|bara med (?:antalet|en siffra))|tack|snälla)\b/g, ' ')
    .replace(/\s+/g, ' ').trim();
  const match = q.match(/^(?:hur många|antal(?:et)?|vad är antalet)\s+(?:(aktiva|arkiverade|öppna|pågående|avslutade|stängda|registrerade)\s+)?(lokaler|fastigheter|verksamheter|projekt|ärenden|leverantörer)(?:\s+(?:har vi|finns det|finns|är registrerade|har fastighet))?(?:\s+(?:i systemet|i registret|i fastighet|totalt|hos oss|just nu))*(?:\s+(inklusive arkiverade|även arkiverade))?$/);
  if (!match) return /^(?:hur många|antal(?:et)?|vad är antalet)\b/.test(q) ? 'unsupported' : null;
  const register = nounMap[match[2]];
  const qualifier = match[1];
  if (match[3] && qualifier && qualifier !== 'registrerade') return 'unsupported';
  if (match[3]) return { register, scope: 'all' };
  if (qualifier === 'arkiverade') return { register, scope: 'archived' };
  if (qualifier === 'öppna' || qualifier === 'pågående' || qualifier === 'avslutade' || qualifier === 'stängda') {
    if (register !== 'projects' && register !== 'workorders') return 'unsupported';
    if (qualifier === 'stängda' || qualifier === 'pågående') return 'unsupported'; // Stängd is a distinct status from Klart.
    return { register, scope: qualifier === 'avslutade' ? 'closed' : 'open' };
  }
  return { register, scope: qualifier === 'aktiva' && (register === 'workorders' || register === 'projects') ? 'open' : 'registered' };
}

export async function answerRegisterCount(intent: CountIntent | 'unsupported', user: AppUser, loaders: RegisterLoaders): Promise<RegisterAnswer> {
  if (intent === 'unsupported') return { answer: 'Jag kan inte räkna säkert med den avgränsningen ännu. Fråga efter antalet registrerade lokaler, verksamheter, projekt, ärenden eller leverantörer.' };
  const {register, scope} = intent;
  const permission = register === 'occupancies' ? 'properties' : register === 'suppliers' ? 'economy' : register;
  if (!canAccess(user, permission, 'read')) return { answer: 'Du har inte behörighet att läsa det registret.' };
  try {
    let rows: Array<{id: string; archived?: boolean; status?: string}>;
    switch (register) {
      case 'properties': rows = await loaders.getProperties(); break;
      case 'occupancies': rows = await loaders.getOccupancies(); break;
      case 'projects': rows = await loaders.getProjects(); break;
      case 'workorders': rows = (await loaders.getWorkOrders()).filter(w => user.role !== 'care_staff' || isOwnWorkOrder(user,w)); break;
      case 'suppliers': rows = await loaders.getSuppliers(); break;
    }
    if (!Array.isArray(rows) || rows.some(row => !row || typeof row.id !== 'string' || !row.id)) throw new Error('Ogiltigt register');
    const unique = new Map(rows.map(row => [row.id, row]));
    const matching = [...unique.values()].filter(row => {
      if (scope === 'archived') return row.archived === true;
      if (scope === 'all') return true;
      if (row.archived) return false;
      if (scope === 'open' || scope === 'closed') {
        const closed = register === 'projects' ? row.status === 'Avslutat' : row.status === 'Klart' || row.status === 'Stängd';
        return scope === 'closed' ? closed : !closed;
      }
      return true;
    });
    const n = matching.length;
    const number = n.toLocaleString('sv-SE');
    const adjective = scope === 'archived' ? 'arkiverade' : scope === 'closed' ? 'avslutade' : scope === 'open' ? 'öppna' : scope === 'all' ? 'registrerade' : (register === 'properties' || register === 'occupancies' || register === 'suppliers') ? 'aktiva' : 'registrerade';
    const oneAdjective = adjective === 'aktiva' ? 'aktiv' : adjective === 'arkiverade' ? 'arkiverad' : adjective === 'avslutade' ? 'avslutad' : adjective === 'öppna' ? 'öppen' : 'registrerad';
    const word = n === 1 ? singular[register] : plural[register];
    const neuter = register === 'projects' || register === 'workorders';
    const attr = n !== 1 ? adjective : neuter ? (oneAdjective === 'öppen' ? 'öppet' : oneAdjective.replace(/d$/, 't') + (oneAdjective === 'aktiv' ? 't' : '')) : oneAdjective;
    const suffix = scope === 'all' ? ' inklusive arkiverade' : '';
    return {
      answer: `Det finns ${number} ${attr} ${word}${suffix}.`,
      evidence: {label: labels[register], filter: scope === 'all' ? 'Alla, inklusive arkiverade' : scope === 'archived' ? 'Endast arkiverade' : scope === 'closed' ? 'Avslutade, ej arkiverade' : scope === 'open' ? 'Öppna, ej arkiverade' : 'Ej arkiverade', checkedAt: new Date().toISOString(), ids: matching.map(row=>row.id), register},
    };
  } catch {
    return { answer: 'Jag kunde inte läsa registret just nu och kan därför inte ge ett säkert antal. Försök igen.' };
  }
}
