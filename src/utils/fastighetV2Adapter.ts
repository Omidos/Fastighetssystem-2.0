/**
 * Adapter för Fastighetssystem relationell JSON-databas v2:
 *   { metadata, fastigheter: { [objektnummer]: ... }, verksamheter: { [kostnadsstalle]: ... }, passage: { [passage_nyckel]: ... } }
 *
 * Konverterar 100 % lokalt till appens BackupBundle (properties, occupancies, installations)
 * och kör migrateLokalModel så officiella exempel.se-länkar och städregler tillämpas direkt.
 */
import type {
  BackupBundle,
  Installation,
  InstallationKind,
  InstallationStatus,
  Occupancy,
  Property,
} from '../types/index.ts';
import { migrateLokalModel } from './lokalModel.ts';
import { resolvePropertyCoords } from './propertyCoords.ts';

interface FastighetV2Fastighet {
  objektnummer?: string;
  fastighetsnamn?: string | null;
  adresser?: string[] | null;
  fastighetsagare?: string | null;
  fastighetsbeteckning?: string | null;
  avtalsnummer?: string | null;
  forvaltare?: string | null;
  forvaltare_tel?: string | null;
  forvaltare_epost?: string | null;
}

interface FastighetV2Larm {
  hw_id?: string | null;
  larm_verksamhet?: string | null;
  aktiv?: string | null;
  modell?: string | null;
  teknologi?: string | null;
}

interface FastighetV2Verksamhet {
  kostnadsstalle?: string;
  fv175_namn?: string | null;
  fv175_enhet?: string | null;
  fv175_avdelning?: string | null;
  alla_kandidat_kostnadsstallen?: string[] | null;
  objektnummer?: string | null;
  benamning?: string | null;
  verksamhetstyp?: string | null;
  adress?: string | null;
  passage_nyckel?: string | null;
  passage_anteckning?: string | null;
  medicinskap?: number | string | null;
  offline_dorrar?: number | string | null;
  hotellas?: number | string | null;
  porttelefon?: string | null;
  personal?: string | null;
  prio?: string | null;
  ritningar?: string | null;
  webblank?: string | null;
  teams_lank?: string | null;
  larm?: FastighetV2Larm[] | null;
}

interface FastighetV2Passage {
  passage_nyckel?: string;
  central_ip?: string | null;
  mac_adress?: string | null;
  objektnummer?: string | null;
  kostnadsstallen?: string[] | null;
  system?: string | null;
  status?: string | null;
  taggtyp?: string | null;
  central_switch?: string | null;
  centralenhet?: string | null;
  port?: string | null;
  tagglasare?: string | null;
  ups?: string | null;
  leverantor?: string | null;
  serviceavtal?: string | null;
  kontakt_leverantor?: string | null;
  leverantor_tel_email?: string | null;
  datum_install?: string | null;
  avtal?: string | null;
  anbud?: number | string | null;
  besokt?: string | null;
  anteckningar?: string | null;
}

export interface FastighetV2Database {
  metadata?: Record<string, unknown>;
  fastigheter: Record<string, FastighetV2Fastighet>;
  verksamheter?: Record<string, FastighetV2Verksamhet>;
  passage?: Record<string, FastighetV2Passage>;
}

const isPlainRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v && typeof v === 'object' && !Array.isArray(v));

const cleanStr = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  return String(v).trim();
};

const slugify = (s: string): string =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'x';

export function isFastighetV2DatabaseJson(obj: unknown): obj is FastighetV2Database {
  if (!isPlainRecord(obj)) return false;
  if (!isPlainRecord(obj.fastigheter)) return false;
  const hasVerk = isPlainRecord(obj.verksamheter);
  const hasPass = isPlainRecord(obj.passage);
  if (!hasVerk && !hasPass) return false;
  const sampleProp = Object.values(obj.fastigheter)[0];
  if (!sampleProp) return hasVerk || hasPass;
  return (
    isPlainRecord(sampleProp) &&
    ('objektnummer' in sampleProp || 'fastighetsnamn' in sampleProp || 'adresser' in sampleProp)
  );
}

function mapPassageStatus(rawStatus: string): { status: InstallationStatus; statusText?: string } {
  const s = rawStatus.trim();
  const low = s.toLowerCase();
  if (!s || low === 'ok' || low === 'aktiv' || low === 'i drift') return { status: 'Aktiv' };
  if (low.includes('installation pågår')) return { status: 'Pågående installation', statusText: s };
  if (low.includes('planering')) return { status: 'Planerad', statusText: s };
  if (low.includes('avveckl')) return { status: 'Avvecklad', statusText: s };
  return { status: 'Aktiv', statusText: s };
}

function inferPassageKind(text: string): InstallationKind {
  const low = text.toLowerCase();
  if (low.includes('porttelefon') || low.includes('portelefon')) return 'Porttelefon';
  if (low.includes('kodlås') || low.includes('kodläsare')) return 'Kodlås';
  if (low.includes('nyckel') && !low.includes('rco') && !low.includes('arx') && !low.includes('salto') && !low.includes('bewator') && !low.includes('stanley')) {
    return 'Mekaniskt (nycklar)';
  }
  return 'Passagesystem';
}

function isPlaceholderImportNote(note: string): boolean {
  const low = note.toLowerCase().trim();
  return (
    !low ||
    /^tillagd från (inhyrningsavtal|uthyrningsavtal|sammanställt)/i.test(low)
  );
}

function splitSemi(raw: string): string[] {
  return raw
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);
}

export function convertFastighetV2ToBundle(raw: FastighetV2Database): BackupBundle {
  const nowIso = new Date().toISOString();
  const propIdByObjNo = new Map<string, string>();
  const rawProperties: Property[] = [];

  for (const [objKey, f] of Object.entries(raw.fastigheter || {})) {
    const objectNo = cleanStr(f.objektnummer) || objKey;
    const id = `prop-${slugify(objectNo)}`;
    propIdByObjNo.set(objectNo, id);
    propIdByObjNo.set(objectNo.toUpperCase(), id);

    const address = Array.isArray(f.adresser)
      ? f.adresser.map(cleanStr).filter(Boolean).join('; ')
      : '';
    const landlord = cleanStr(f.fastighetsagare) || undefined;
    const landlordType = landlord
      ? /stadsfastigheter/i.test(landlord)
        ? 'Intern'
        : 'Extern'
      : undefined;

    const resolvedCoords = resolvePropertyCoords({
      objectNo,
      propertyCode: cleanStr(f.fastighetsbeteckning) || objectNo,
      address,
      municipality: 'Exempelstaden',
    });

    rawProperties.push({
      id,
      name: cleanStr(f.fastighetsnamn) || objectNo,
      objectNo,
      propertyCode: cleanStr(f.fastighetsbeteckning) || objectNo,
      address,
      municipality: 'Exempelstaden',
      lat: resolvedCoords?.lat,
      lng: resolvedCoords?.lng,
      landlord,
      landlordType,
      propertyManager: cleanStr(f.forvaltare) || undefined,
      propertyManagerPhone: cleanStr(f.forvaltare_tel) || undefined,
      propertyManagerEmail: cleanStr(f.forvaltare_epost) || undefined,
      contractNumber: cleanStr(f.avtalsnummer) || undefined,
      totalAreaM2: 0,
      areaSqm: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  const rawOccupancies: Occupancy[] = [];
  const occByKstlKey = new Map<string, Occupancy>();
  const installations: Installation[] = [];
  const seenAlarmKeys = new Set<string>();

  for (const [kstlKey, v] of Object.entries(raw.verksamheter || {})) {
    const objectNo = cleanStr(v.objektnummer);
    const propertyId =
      propIdByObjNo.get(objectNo) || propIdByObjNo.get(objectNo.toUpperCase()) || '';
    if (!propertyId) continue;

    const rawKstl = cleanStr(v.kostnadsstalle) || kstlKey;
    const isPlaceholderKstl = /^SAKNAS_/i.test(rawKstl);
    const realKstl = isPlaceholderKstl ? undefined : rawKstl;

    const occName = cleanStr(v.fv175_namn) || cleanStr(v.benamning) || objectNo;
    const occId = `occ-${slugify(rawKstl)}`;

    const metaNotes: string[] = [];
    if (cleanStr(v.personal)) metaNotes.push(`Personal: ${cleanStr(v.personal)}`);
    if (cleanStr(v.ritningar)) metaNotes.push(`Ritningar: ${cleanStr(v.ritningar)}`);
    if (cleanStr(v.medicinskap) && cleanStr(v.medicinskap) !== '0') {
      metaNotes.push(`Medicinskåp: ${cleanStr(v.medicinskap)}`);
    }
    if (cleanStr(v.offline_dorrar) && cleanStr(v.offline_dorrar) !== '0') {
      metaNotes.push(`Offline-dörrar: ${cleanStr(v.offline_dorrar)}`);
    }
    if (cleanStr(v.hotellas)) metaNotes.push(`Hotellås: ${cleanStr(v.hotellas)}`);

    const occ: Occupancy = {
      id: occId,
      propertyId,
      name: occName,
      typeText: cleanStr(v.verksamhetstyp) || undefined,
      businessBranch: cleanStr(v.fv175_avdelning) || undefined,
      unit: cleanStr(v.fv175_enhet) || undefined,
      kstl: realKstl,
      costCenters: realKstl ? [{ code: realKstl, name: occName }] : [],
      websiteUrl: cleanStr(v.webblank) || undefined,
      teamsUrl: cleanStr(v.teams_lank) || undefined,
      endDate: null,
      note: metaNotes.length > 0 ? metaNotes.join(' · ') : undefined,
    };

    rawOccupancies.push(occ);
    occByKstlKey.set(rawKstl, occ);

    // 1. Icke-nätverksansluten passage (kodlås/ARX/Bewator/Salto/Porttelefon) i passage_anteckning
    const passKey = cleanStr(v.passage_nyckel);
    const passNote = cleanStr(v.passage_anteckning);
    if (!passKey && passNote && !isPlaceholderImportNote(passNote)) {
      const lockMatch = passNote.match(/Lås\/lösning:\s*([^|]+)/i);
      const statusMatch = passNote.match(/Status:\s*([^|]+)/i);
      const systemLabel = cleanStr(lockMatch?.[1]) || (passNote.match(/\b(RCO|ARX|Bewator|Salto|Stanley|Axema|Tidomat|DinBox|Porttelefon|Kodlås|Kodläsare)\b/i)?.[1] ?? 'Passagesystem');
      const { status, statusText } = mapPassageStatus(cleanStr(statusMatch?.[1]));
      const extraNote = passNote
        .split('|')
        .map((s) => s.trim())
        .filter((s) => s && !/^Lås\/lösning:/i.test(s) && !/^Status:/i.test(s))
        .join(' · ');

      installations.push({
        id: `inst-pass-note-${slugify(rawKstl)}`,
        propertyId,
        occupancyId: occ.id,
        occupancyName: occ.name,
        kstl: realKstl,
        objectNo,
        kind: inferPassageKind(`${systemLabel} ${passNote}`),
        system: systemLabel,
        status,
        statusText,
        intercomNo: cleanStr(v.porttelefon) || undefined,
        note: extraNote || passNote,
        endDate: null,
      });
    }

    // 2. Larm (deduplicerade per fastighet + hw_id, splittade på ";")
    if (Array.isArray(v.larm)) {
      for (const larm of v.larm) {
        const hwIds = splitSemi(cleanStr(larm.hw_id));
        const names = splitSemi(cleanStr(larm.larm_verksamhet));
        const statuses = splitSemi(cleanStr(larm.aktiv));
        const models = splitSemi(cleanStr(larm.modell));
        const techs = splitSemi(cleanStr(larm.teknologi));
        const count = Math.max(hwIds.length, names.length, 1);

        for (let i = 0; i < count; i++) {
          const hwId = hwIds[i] || hwIds[0] || '';
          const larmName = names[i] || names[0] || occName;
          const activeTxt = statuses[i] || statuses[0] || 'Aktiv';
          const model = models[i] || models[0] || '';
          const tech = techs[i] || techs[0] || '';
          if (!hwId && !larmName) continue;

          const dedupKey = `${propertyId}::${(hwId || larmName).toLowerCase()}`;
          if (seenAlarmKeys.has(dedupKey)) continue;
          seenAlarmKeys.add(dedupKey);

          const customFields: Record<string, string> = {};
          if (larmName) customFields.alarmTransmitter = larmName;
          if (model && model.toLowerCase() !== 'okänd') customFields.alarmModel = model;
          if (hwId) customFields.hwId = hwId;
          if (tech && tech.toLowerCase() !== 'okänd') customFields.technology = tech;

          installations.push({
            id: `inst-larm-${slugify(objectNo)}-${slugify(hwId || `${larmName}-${i}`)}`,
            propertyId,
            occupancyId: occ.id,
            occupancyName: occ.name,
            kstl: realKstl,
            objectNo,
            kind: 'Larm',
            system: larmName || 'Larmsändare',
            model: model && model.toLowerCase() !== 'okänd' ? model : undefined,
            serial: hwId || undefined,
            status: /^(inaktiv|nej|avstängd|ur drift)/i.test(activeTxt.trim())
              ? 'Ur drift'
              : 'Aktiv',
            statusText: activeTxt,
            note: tech && tech.toLowerCase() !== 'okänd' ? `Teknik: ${tech}` : undefined,
            customFields,
            endDate: null,
          });
        }
      }
    }
  }

  // 3. Nätverksanslutna passagecentraler (raw.passage)
  for (const [passKey, p] of Object.entries(raw.passage || {})) {
    const objectNo = cleanStr(p.objektnummer);
    const propertyId =
      propIdByObjNo.get(objectNo) || propIdByObjNo.get(objectNo.toUpperCase()) || '';
    if (!propertyId) continue;

    const firstKstl = Array.isArray(p.kostnadsstallen) ? cleanStr(p.kostnadsstallen[0]) : '';
    const linkedOcc = firstKstl ? occByKstlKey.get(firstKstl) : undefined;
    const { status, statusText } = mapPassageStatus(cleanStr(p.status));

    const customFields: Record<string, string> = {};
    if (cleanStr(p.taggtyp)) customFields.tagType = cleanStr(p.taggtyp);
    if (cleanStr(p.centralenhet)) customFields.centralUnit = cleanStr(p.centralenhet);
    if (cleanStr(p.tagglasare)) customFields.tagReaders = cleanStr(p.tagglasare);
    if (cleanStr(p.ups)) customFields.ups = cleanStr(p.ups);
    if (cleanStr(p.serviceavtal)) customFields.serviceAgreement = cleanStr(p.serviceavtal);
    const swPort = [
      cleanStr(p.central_switch),
      cleanStr(p.port) ? `Port ${cleanStr(p.port)}` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (swPort) customFields.switchPort = swPort;
    const supplierContact = [cleanStr(p.kontakt_leverantor), cleanStr(p.leverantor_tel_email)]
      .filter(Boolean)
      .join(' · ');
    if (supplierContact) customFields.supplierContact = supplierContact;

    const numericCost =
      typeof p.anbud === 'number'
        ? p.anbud
        : cleanStr(p.anbud) && Number.isFinite(Number(p.anbud))
        ? Number(p.anbud)
        : undefined;

    const systemName = cleanStr(p.system) || 'Passagesystem';
    const linkedVerk = firstKstl ? raw.verksamheter?.[firstKstl] : undefined;

    installations.push({
      id: `inst-pass-${slugify(objectNo)}-${slugify(passKey)}`,
      propertyId,
      occupancyId: linkedOcc?.id,
      occupancyName: linkedOcc?.name,
      kstl: linkedOcc?.kstl,
      objectNo,
      kind: inferPassageKind(systemName),
      system: systemName,
      status,
      statusText,
      ip: cleanStr(p.central_ip) || undefined,
      mac: cleanStr(p.mac_adress) || undefined,
      intercomNo: cleanStr(linkedVerk?.porttelefon) || undefined,
      supplier: cleanStr(p.leverantor) || undefined,
      serviceNo: cleanStr(p.avtal) || undefined,
      serviceNote: cleanStr(p.serviceavtal) || undefined,
      purchaseCost: numericCost,
      startDate: cleanStr(p.datum_install) || undefined,
      lastAuditDate: cleanStr(p.besokt) || undefined,
      note: cleanStr(p.anteckningar) || undefined,
      customFields: Object.keys(customFields).length > 0 ? customFields : undefined,
      endDate: null,
    });
  }

  // Kör standardmigreringen (deduplicering + officiella exempel.se-länkar)
  const migrated = migrateLokalModel(rawProperties, rawOccupancies);

  const data: BackupBundle['data'] = {
    properties: migrated.properties,
    occupancies: migrated.occupancies,
    installations,
    projects: [],
    workorders: [],
    equipment: [],
    suppliers: [],
    purchases: [],
    plannedActions: [],
    keys: [],
    propDocs: [],
    attachments: [],
    users: [],
    todos: [],
    news: [],
    absences: [],
  };

  return {
    version: 2,
    exportedAt: nowIso,
    app: 'lokalsamordning-fastighet',
    counts: {
      properties: migrated.properties.length,
      occupancies: migrated.occupancies.length,
      installations: installations.length,
    },
    data,
  };
}
