/**
 * Inventarieregister: gemensamma regler för klient, demoläge och server.
 *
 * Alla inventarier (passage, larm, brandskydd, el, IT, vitvaror, dörrar m.m.) ligger i
 * ett register (`Installation`). Typen av utrustning är en kategori (`kind`), inte en
 * egen modul. Upplägget följer standard för inventarieregister (jfr Snipe-IT).
 */
import type {
  EquipmentItem,
  EquipmentStatus,
  EquipmentType,
  Installation,
  InstallationKind,
  InstallationStatus,
  InstallationStatusType,
} from '../types/index.ts';

/** Alla kategorier i den ordning de visas. */
export const ASSET_CATEGORIES: InstallationKind[] = [
  'Passagesystem',
  'Porttelefon',
  'Kodlås',
  'Mekaniskt (nycklar)',
  'Larmcentral',
  'Larm',
  'Brandskydd',
  'El & belysning',
  'Ventilation (OVK)',
  'VVS',
  'Hiss',
  'Dörrar & dörrautomatik',
  'IT & Datorer',
  'Nätverk & Fiber',
  'Kablage & Infrastruktur',
  'Kameror & CCTV',
  'AV & Telefoni',
  'Vitvaror & Kök',
  'Möbler & Inredning',
  'Medicinskåp',
  'Övrigt',
];

/** Kategorigrupper för filter i registret. */
export const ASSET_CATEGORY_GROUPS: Array<{ key: string; label: string; kinds: InstallationKind[] }> = [
  { key: 'passage', label: 'Passage & lås', kinds: ['Passagesystem', 'Porttelefon', 'Kodlås', 'Mekaniskt (nycklar)'] },
  { key: 'larm', label: 'Larm', kinds: ['Larmcentral', 'Larm'] },
  { key: 'brand', label: 'Brandskydd', kinds: ['Brandskydd'] },
  { key: 'byggnad', label: 'El, VVS & byggnad', kinds: ['El & belysning', 'Ventilation (OVK)', 'VVS', 'Hiss', 'Dörrar & dörrautomatik'] },
  { key: 'it', label: 'IT & nätverk', kinds: ['IT & Datorer', 'Nätverk & Fiber', 'Kablage & Infrastruktur', 'Kameror & CCTV', 'AV & Telefoni'] },
  { key: 'inredning', label: 'Inredning & övrigt', kinds: ['Vitvaror & Kök', 'Möbler & Inredning', 'Medicinskåp', 'Övrigt'] },
];

export const ASSET_STATUSES: InstallationStatus[] = [
  'Aktiv',
  'Planerad',
  'Pågående installation',
  'Ur drift',
  'Utbytt',
  'Avvecklad',
];

export function statusTypeOf(status: InstallationStatus): InstallationStatusType {
  switch (status) {
    case 'Aktiv':
      return 'Driftsatt';
    case 'Planerad':
    case 'Pågående installation':
      return 'Väntande';
    case 'Ur drift':
      return 'Ur drift';
    default:
      return 'Arkiverad';
  }
}

export function isArchivedStatus(status: InstallationStatus): boolean {
  return statusTypeOf(status) === 'Arkiverad';
}

const addMonths = (iso: string, months: number): string => {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, lastDay));
  return d.toISOString().slice(0, 10);
};

export { addMonths as addMonthsIso };

/** Garantins slutdatum: angivet datum, annars inköpsdatum + garantimånader. */
export function warrantyEndOf(inst: Pick<Installation, 'warrantyEnd' | 'purchaseDate' | 'warrantyMonths'>): string {
  if (inst.warrantyEnd) return inst.warrantyEnd;
  if (inst.purchaseDate && inst.warrantyMonths && inst.warrantyMonths > 0) {
    return addMonths(inst.purchaseDate, inst.warrantyMonths);
  }
  return '';
}

/** Nästa inventarienummer i serien INV-00001, INV-00002 … */
export function nextAssetTag(existing: Array<Pick<Installation, 'assetTag'>>): string {
  let max = 0;
  for (const i of existing) {
    const m = /^INV-(\d+)$/.exec(i.assetTag || '');
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `INV-${String(max + 1).padStart(5, '0')}`;
}

/** Ger varje inventarie som saknar inventarienummer ett nummer. Ändrar inte befintliga nummer. */
export function ensureAssetTags(list: Installation[]): Installation[] {
  if (list.every((i) => i.assetTag)) return list;
  const result: Installation[] = [];
  const taken = list.filter((i) => i.assetTag);
  // Äldst först så att numren följer registreringsordningen.
  const order = [...list].reverse();
  const tagged = new Map<string, string>();
  for (const i of order) {
    if (i.assetTag) continue;
    const tag = nextAssetTag([...taken, ...Array.from(tagged.values()).map((t) => ({ assetTag: t }))]);
    tagged.set(i.id, tag);
  }
  for (const i of list) result.push(i.assetTag ? i : { ...i, assetTag: tagged.get(i.id) });
  return result;
}

const EQUIPMENT_KIND: Record<EquipmentType, InstallationKind> = {
  'Dator / Arbetsstation': 'IT & Datorer',
  'Nätverksswitch / Fiber': 'Nätverk & Fiber',
  'Kamera / CCTV': 'Kameror & CCTV',
  'AV / Skärm': 'AV & Telefoni',
  Vitvara: 'Vitvaror & Kök',
  'Möbel / Inredning': 'Möbler & Inredning',
  Dörr: 'Dörrar & dörrautomatik',
  Dörrautomatik: 'Dörrar & dörrautomatik',
  Passagecentral: 'Passagesystem',
  Kortläsare: 'Passagesystem',
  Porttelefon: 'Porttelefon',
  Larmcentral: 'Larmcentral',
  Kodlås: 'Kodlås',
  Övrigt: 'Övrigt',
};

const EQUIPMENT_STATUS: Record<EquipmentStatus, InstallationStatus> = {
  'I drift': 'Aktiv',
  'Ur drift': 'Ur drift',
  Utbytt: 'Utbytt',
};

/** Gör om en post från den tidigare utrustningslistan till en inventarie. Ingen uppgift tappas. */
export function equipmentToInstallation(eq: EquipmentItem): Installation {
  const noteParts = [eq.note, eq.aNumber ? `A-nummer: ${eq.aNumber}` : '', `Typ: ${eq.type}`].filter(Boolean);
  return {
    id: eq.id,
    propertyId: eq.propertyId,
    system: eq.name,
    kind: EQUIPMENT_KIND[eq.type] || 'Övrigt',
    status: EQUIPMENT_STATUS[eq.status] || 'Aktiv',
    manufacturer: eq.brand || undefined,
    serial: eq.serial || undefined,
    position: eq.location || undefined,
    startDate: eq.installed || undefined,
    note: noteParts.join(' · ') || undefined,
    customFields: eq.aNumber ? { 'A-nummer': eq.aNumber } : undefined,
    legacyEquipmentId: eq.id,
    history: [
      ...(eq.history || []),
      { date: new Date().toISOString().slice(0, 10), text: 'Flyttad från utrustningslistan till inventarieregistret' },
    ],
  };
}

/**
 * Migrering: flyttar utrustningslistan in i inventarieregistret och ger alla inventarier
 * ett inventarienummer. Idempotent – en post som redan flyttats flyttas inte igen.
 */
export function migrateLegacyInventory(
  installations: Installation[],
  equipment: EquipmentItem[]
): { installations: Installation[]; equipment: EquipmentItem[]; moved: number } {
  const known = new Set(installations.flatMap((i) => [i.id, i.legacyEquipmentId].filter(Boolean) as string[]));
  const moved = equipment.filter((e) => !known.has(e.id)).map(equipmentToInstallation);
  const merged = moved.length ? [...installations, ...moved] : installations;
  return { installations: ensureAssetTags(merged), equipment: [], moved: moved.length };
}

/** Dagar kvar till ett datum (negativt = passerat). Tom sträng → null. */
export function daysUntil(iso: string | undefined, today = new Date().toISOString().slice(0, 10)): number | null {
  if (!iso) return null;
  const a = Date.parse(`${today.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000);
}
