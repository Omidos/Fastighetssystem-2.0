import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { Router, type Request } from 'express';
import { storage } from './storage.ts';
import { fastighetStorage } from './fastighetStorage.ts';
import { getLocalDbPath, isLocalDbDetached, saveLocalDb } from './localDb.ts';
import { validatePropertyDesignation, readPropertyDesignation } from '../src/utils/propertyDesignation.ts';
import type { Occupancy, Property } from '../src/types/index.ts';

export const sqliteLocalMode = Boolean(process.env.FASTIGHET_SQLITE_ROOT?.trim());
const ACTOR = 'Lokalsamordnare (lokal session)';
const PROPERTY_FIELDS = [
  'name', 'objectNo', 'propertyCode', 'propertyDesignation', 'address', 'postalAddress',
  'municipality', 'totalAreaM2', 'areaSqm', 'apartmentsCount', 'landlord', 'landlordType',
  'faultReportEmail', 'propertyManager', 'propertyManagerPhone', 'propertyManagerEmail',
  'propertyManagers', 'contactPerson', 'contactPhone', 'contactEmail', 'websiteUrl', 'note',
] as const;
const OCCUPANCY_FIELDS = [
  'name', 'typeText', 'facilityType', 'businessBranch', 'unit', 'kstl', 'costCenters',
  'websiteUrl', 'apartmentsCount', 'startDate', 'endDate', 'note',
] as const;
const READ_PROPERTY_FIELDS = [...PROPERTY_FIELDS, 'id', 'archived', 'createdAt', 'updatedAt', 'updatedBy'] as const;
const READ_OCCUPANCY_FIELDS = [...OCCUPANCY_FIELDS, 'id', 'propertyId', 'archived', 'updatedAt', 'updatedBy'] as const;

export function localCoordinatorReady() {
  return !isLocalDbDetached() && existsSync(getLocalDbPath()) && fastighetStorage.getAuthStatus().expressInitialized;
}

function allowedLocalBrowser(req: Request) {
  const localAddress = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress || '');
  const host = req.get('Host') || '';
  const origin = req.get('Origin');
  return localAddress && /^(127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host)
    && !['Forwarded', 'X-Forwarded-For', 'X-Forwarded-Host', 'X-Forwarded-Proto', 'X-Real-IP'].some(h => req.get(h))
    && !['cross-site', 'same-site'].includes(req.get('Sec-Fetch-Site') || '')
    && (!origin || origin === `http://${host}` || origin === `https://${host}`)
    && req.get('X-Requested-With') === 'OmniFASTIGHET';
}

function select<T extends object, K extends keyof T>(source: T, keys: readonly K[]) {
  return Object.fromEntries(keys.filter(key => Object.prototype.hasOwnProperty.call(source, key)).map(key => [key, source[key]])) as Pick<T, K>;
}
function version(row: Property | Occupancy) {
  return createHash('sha256').update(JSON.stringify(row)).digest('hex');
}
function viewProperty(row: Property) {
  return { ...select(row, READ_PROPERTY_FIELDS), rowVersion: version(row) };
}
function viewOccupancy(row: Occupancy) {
  return { ...select(row, READ_OCCUPANCY_FIELDS), rowVersion: version(row) };
}

const numeric = new Set(['totalAreaM2', 'areaSqm', 'apartmentsCount']);
function validPayload(body: unknown, keys: readonly string[], extra: readonly string[]) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return false;
  return Object.entries(body).every(([key, value]) => {
    if (!keys.includes(key) && !extra.includes(key)) return false;
    if (numeric.has(key)) return typeof value === 'number' && Number.isFinite(value) && value >= 0;
    if (key === 'propertyManagers' || key === 'costCenters') {
      const rowKeys = key === 'propertyManagers' ? ['name', 'role', 'phone', 'email'] : ['code', 'name'];
      return Array.isArray(value) && value.length <= 100 && value.every(row =>
        row && typeof row === 'object' && !Array.isArray(row)
        && Object.entries(row).every(([k, v]) => rowKeys.includes(k) && typeof v === 'string' && v.length <= 500));
    }
    if (key === 'endDate' && value === null) return true;
    return typeof value === 'string' && value.length <= (key === 'note' ? 10000 : 2000);
  });
}

function designationError(property: Pick<Property, 'address' | 'objectNo'>, id: string | null, value: string) {
  const outcome = validatePropertyDesignation(value, {
    address: property.address, objectNo: property.objectNo,
    occupancyNames: id ? fastighetStorage.getOccupancies(id).map(row => row.name) : [],
  });
  return outcome.issue
    ? { error: 'Fastighetsbeteckningen ska innehålla en beteckning, inte adress, objektnummer eller verksamhet.' }
    : { designation: outcome.designation };
}

let persistHook: (() => void) | undefined;
export function setLocalCoordinatorPersistHook(hook: () => void) { persistHook = hook; }
function persist<T>(write: () => T): T {
  const before = structuredClone(fastighetStorage.exportBackup());
  try {
    const result = write();
    if (!saveLocalDb(fastighetStorage.exportBackup(), false, true)) throw new SaveConflict();
    try {persistHook?.();} catch (error) {console.error('[sync] Lokal ändring sparad men synk misslyckades:',error);}
    return result;
  } catch (error) {
    fastighetStorage.restoreBackup(before, ['all'], false);
    throw error;
  }
}
class SaveConflict extends Error {
  constructor() { super('Databasen ändrades eller är inte skrivbar. Ingen ändring sparades.'); }
}
function nextStamp(previous?: string) {
  const prior = Date.parse(previous || '');
  return new Date(Math.max(Date.now(), Number.isFinite(prior) ? prior + 1 : 0)).toISOString();
}

export const localCoordinatorRouter = Router();
localCoordinatorRouter.use((req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!allowedLocalBrowser(req)) return res.status(403).json({ error: 'Lokalsamordning är endast tillgänglig i den här lokala appen.' });
  if (!localCoordinatorReady()) return res.status(503).json({ error: 'Koppla arbetsdatabasen och aktivera Admin innan du börjar.' });
  if (['POST', 'PUT', 'PATCH'].includes(req.method) && !req.is('application/json')) {
    return res.status(415).json({ error: 'JSON krävs.' });
  }
  next();
});

localCoordinatorRouter.get('/properties', (_req, res) => {
  res.json(storage.getAllProperties().filter(row => !row.archived).map(viewProperty));
});
localCoordinatorRouter.get('/occupancies', (_req, res) => {
  const ids = new Set(storage.getAllProperties().filter(row => !row.archived).map(row => row.id));
  res.json(fastighetStorage.getOccupancies().filter(row => !row.archived && ids.has(row.propertyId)).map(viewOccupancy));
});
localCoordinatorRouter.post('/properties', (req, res) => {
  if (!validPayload(req.body, PROPERTY_FIELDS, []) || !req.body.name?.trim()) {
    return res.status(400).json({ error: 'Namn och giltiga lokaluppgifter krävs.' });
  }
  const check = designationError(req.body, null, req.body.propertyDesignation || '');
  if ('error' in check) return res.status(422).json(check);
  const row = persist(() => {
    const result = storage.createProperty({
      ...select(req.body, PROPERTY_FIELDS), propertyDesignation: check.designation, updatedBy: ACTOR,
    });
    fastighetStorage.appendPropertyLog(result.id, ACTOR, 'Lokal tillagd.');
    return result;
  });
  return res.status(201).json(viewProperty(row));
});
localCoordinatorRouter.put('/properties/:id', (req, res) => {
  if (!validPayload(req.body, PROPERTY_FIELDS, ['expectedVersion']) || !req.body.expectedVersion) {
    return res.status(400).json({ error: 'Giltiga lokaluppgifter och aktuell version krävs.' });
  }
  const row = storage.getPropertyById(req.params.id);
  if (!row || row.archived) return res.status(404).json({ error: 'Fastigheten hittades inte.' });
  if (req.body.expectedVersion !== version(row)) {
    return res.status(409).json({ error: 'Fastigheten har ändrats sedan den öppnades.', latest: viewProperty(row) });
  }
  if ('name' in req.body && !req.body.name.trim()) return res.status(400).json({ error: 'Namn krävs.' });
  const updates = select(req.body, PROPERTY_FIELDS);
  const check = designationError({ ...row, ...updates }, row.id, req.body.propertyDesignation ?? readPropertyDesignation(row));
  if ('error' in check) return res.status(422).json(check);
  const updated = persist(() => {
    const result = storage.updateProperty(row.id, { ...updates, propertyDesignation: check.designation, updatedBy: ACTOR })!;
    fastighetStorage.appendPropertyLog(result.id, ACTOR, 'Lokal uppdaterad.');
    return result;
  });
  return res.json(viewProperty(updated));
});
localCoordinatorRouter.post('/occupancies', (req, res) => {
  if (!validPayload(req.body, OCCUPANCY_FIELDS, ['propertyId']) || !req.body.name?.trim()) {
    return res.status(400).json({ error: 'Namn och giltiga verksamhetsuppgifter krävs.' });
  }
  const property = storage.getPropertyById(req.body.propertyId);
  if (!property || property.archived) return res.status(400).json({ error: 'Välj en aktiv fastighet.' });
  const created = persist(() => fastighetStorage.createOccupancy({
    ...select(req.body, OCCUPANCY_FIELDS), propertyId: property.id, updatedAt: nextStamp(), updatedBy: ACTOR,
  }, ACTOR));
  return res.status(201).json(viewOccupancy(created));
});
localCoordinatorRouter.patch('/occupancies/:id', (req, res) => {
  if (!validPayload(req.body, OCCUPANCY_FIELDS, ['expectedVersion']) || !req.body.expectedVersion) {
    return res.status(400).json({ error: 'Giltiga verksamhetsuppgifter och aktuell version krävs.' });
  }
  const row = fastighetStorage.getOccupancies().find(current => current.id === req.params.id);
  const property = row ? storage.getPropertyById(row.propertyId) : undefined;
  if (!row || row.archived || !property || property.archived) return res.status(404).json({ error: 'Verksamheten hittades inte.' });
  if (req.body.expectedVersion !== version(row)) {
    return res.status(409).json({ error: 'Verksamheten har ändrats sedan den öppnades.', latest: viewOccupancy(row) });
  }
  const updated = persist(() => fastighetStorage.updateOccupancy(row.id, {
    ...select(req.body, OCCUPANCY_FIELDS), updatedAt: nextStamp(row.updatedAt), updatedBy: ACTOR,
  }, ACTOR)!);
  return res.json(viewOccupancy(updated));
});
localCoordinatorRouter.use((_req, res) => res.status(403).json({ error: 'Funktionen är endast tillgänglig för Admin.' }));
localCoordinatorRouter.use((err: unknown, _req: Request, res: import('express').Response, _next: import('express').NextFunction) => {
  return res.status(err instanceof SaveConflict ? 409 : 400).json({
    error: err instanceof Error ? err.message : 'Ändringen kunde inte sparas.',
  });
});
