/**
 * LÅST CENTRAL MODULKONFIGURATION (SYSTEM_MODULES)
 *
 * All import, export, fältmappning, relaterad tabellmappning och tom databasmall
 * styrs uteslutande härifrån.
 *
 * För att lägga till en ny modul i framtiden (t.ex. "budget"):
 * 1. Lägg till en ny nyckel och moduldefinition i SYSTEM_MODULES nedan.
 * 2. Modulen dyker automatiskt upp i Import-dropdown, relaterad fältmappning,
 *    Export-dropdown, IndexedDB-lagring och tom databas-export.
 * Skapa aldrig separata modulknappar eller sidflöden.
 */

export type ModuleFieldType = 'string' | 'number' | 'boolean' | 'date';

export interface SystemModuleField {
  key: string;
  label: string;
  type: ModuleFieldType;
  required?: boolean;
  defaultValue?: string | number | boolean;
  /** Regex mot kolumnrubrik (rad 1) för automatiskt mappningsförslag. */
  hints?: RegExp;
}

export interface SystemModuleDefinition {
  key: string;
  label: string;
  importLabel: string;
  exportLabel: string;
  idField: string;
  /** Nycklar som används för att matcha befintlig post vid sammanslagning eller koppling. */
  matchKeys: string[];
  /** Relaterade tabeller som prioriteras överst vid kors-tabellsmappning. */
  relatedModules: string[];
  /** Valfri kopplingsnyckel när poster skapas som relaterad tabell (t.ex. propertyId). */
  foreignKeyFrom?: Record<string, { targetField: string; sourceField: string }>;
  fields: SystemModuleField[];
}

export const SYSTEM_MODULES = {
  workorders: {
    key: 'workorders',
    label: 'Ärenden',
    importLabel: 'Importera ärenden',
    exportLabel: 'Ärenden',
    idField: 'id',
    matchKeys: ['caseNo', 'id'],
    relatedModules: ['properties', 'occupancies', 'projects'],
    foreignKeyFrom: {
      properties: { targetField: 'propertyId', sourceField: 'id' },
      projects: { targetField: 'projectId', sourceField: 'id' },
    },
    fields: [
      { key: 'caseNo', label: 'Ärendenummer', type: 'string', hints: /^(ärendenr|ärendenummer|case|nr|beteckning)/i },
      { key: 'title', label: 'Rubrik / Titel', type: 'string', hints: /^(rubrik|titel|title|sammanfattning)/i },
      { key: 'description', label: 'Beskrivning', type: 'string', hints: /^(beskrivning|detalj|text|felbeskrivning)/i },
      { key: 'internalNotes', label: 'Interna noteringar', type: 'string', hints: /^(interna?\s*notering|intern\s*anteckning|noteringar)/i },
      { key: 'buildingNo', label: 'Byggnadsnr / Objektnr', type: 'string', hints: /^(byggnadsnr|objektnr|fastighetsnr)/i },
      { key: 'propertyId', label: 'Fastighets-ID / Lokal', type: 'string', hints: /^(fastighet|property)/i },
      { key: 'occupancyName', label: 'Verksamhet', type: 'string', hints: /^(verksamhet|enhet|avdelning)/i },
      { key: 'address', label: 'Adress', type: 'string', hints: /^(adress|gatuadress|gata)/i },
      { key: 'room', label: 'Lokal / Rumsnr', type: 'string', hints: /^(lokal\/rum|rum|rumsnr|plats)/i },
      { key: 'floor', label: 'Våningsplan', type: 'string', hints: /^(plan|våning|våningsplan)/i },
      { key: 'faultCategory', label: 'Felkategori', type: 'string', defaultValue: 'Övrigt', hints: /^(felkategori|kategori|incidenttyp)/i },
      { key: 'type', label: 'Ärendetyp', type: 'string', defaultValue: 'Felanmälan', hints: /^(typ|ärendetyp|type)/i },
      { key: 'status', label: 'Status', type: 'string', defaultValue: 'Ny', hints: /^status$/i },
      { key: 'priority', label: 'Prioritet (1–3)', type: 'number', defaultValue: 2, hints: /^(prio|prioritet|priority)/i },
      { key: 'assignedTo', label: 'Utförare / Ansvarig', type: 'string', hints: /^(utförare|ansvarig|handläggare|assigned)/i },
      { key: 'reporterName', label: 'Rapportör / Anmälare', type: 'string', hints: /^(rapportör|anmälare|beställare|reporter)/i },
      { key: 'reporterContact', label: 'Kontakt anmälare', type: 'string', hints: /^(kontakt|telefon|e-?post|mail)/i },
      { key: 'supplierName', label: 'Underentreprenör / Leverantör', type: 'string', hints: /^(underentreprenör|leverantör|entreprenör)/i },
      { key: 'hasLinkedFile', label: 'Fil länkad', type: 'boolean', defaultValue: false, hints: /^(fil\s*länkad|bilaga|attachment)/i },
      { key: 'eventDate', label: 'Händelsedatum', type: 'date', hints: /^(händelsedatum|rapportdatum|anmälningsdatum)/i },
      { key: 'closedAt', label: 'Avslutad / Arkiverades', type: 'date', hints: /^(arkiverades|avslutad|stängd|klardatum|closed)/i },
      { key: 'dueDate', label: 'Förfallodatum', type: 'date', hints: /^(förfallo|klar senast|due|deadline)/i },
      { key: 'plannedDate', label: 'Planerat datum', type: 'date', hints: /^(planerat|datum)/i },
      { key: 'updatedBy', label: 'Ändrad av', type: 'string', hints: /^(ändrad\s*av|uppdaterad\s*av)/i },
      { key: 'kstl', label: 'Kostnadsställe (KSTL)', type: 'string', hints: /^(kstl|kostnadsställe|ansvar)/i },
      { key: 'costSek', label: 'Kostnad (SEK)', type: 'number', defaultValue: 0, hints: /^(kostnad|belopp|pris|sek)/i },
      { key: 'projectId', label: 'Kopplat projekt-ID', type: 'string', hints: /^(projekt|project)/i },
    ],
  },

  properties: {
    key: 'properties',
    label: 'Fastigheter',
    importLabel: 'Importera fastigheter',
    exportLabel: 'Fastigheter',
    idField: 'id',
    matchKeys: ['objectNo', 'propertyCode', 'address', 'name'],
    relatedModules: ['occupancies', 'projects', 'workorders', 'purchases'],
    fields: [
      { key: 'objectNo', label: 'Objektnummer', type: 'string', hints: /^(objekt|objektnr|obj|byggnadsnr|fastighetsnr)/i },
      { key: 'name', label: 'Fastighetsnamn / Benämning', type: 'string', required: true, hints: /^(namn|benämning|fastighet|boende|lokal)/i },
      { key: 'propertyCode', label: 'Fastighetsbeteckning / Kod', type: 'string', hints: /^(fastighetsbeteckning|beteckning|kod)/i },
      { key: 'address', label: 'Gatuadress', type: 'string', hints: /^(adress|gatuadress|gata)/i },
      { key: 'postalAddress', label: 'Postadress', type: 'string', hints: /^(postadress|postnr)/i },
      { key: 'municipality', label: 'Kommun / Område', type: 'string', defaultValue: 'Exempelstaden', hints: /^(kommun|stadsdel|område|ort)/i },
      { key: 'landlord', label: 'Fastighetsägare / Hyresvärd', type: 'string', hints: /^(fastighetsägare|hyresvärd|ägare|värd)/i },
      { key: 'landlordType', label: 'Intern / Extern', type: 'string', hints: /^(intern|extern|ägarkategori)/i },
      { key: 'propertyManager', label: 'Fastighetsförvaltare', type: 'string', hints: /^(förvaltare|fastighetsförvaltare|kontaktperson|kontakt)/i },
      { key: 'propertyManagerPhone', label: 'Telefon förvaltare', type: 'string', hints: /^(telefon.*förvaltare|telefon|tel|mobil)/i },
      { key: 'propertyManagerEmail', label: 'E-post förvaltare', type: 'string', hints: /^(e-?post.*förvaltare|e-?post|mail|email)/i },
      { key: 'totalAreaM2', label: 'Area (m²)', type: 'number', defaultValue: 0, hints: /^(area|yta|loa|bra|kvm|m2)/i },
      { key: 'apartmentsCount', label: 'Antal lägenheter / platser', type: 'number', hints: /^(lägenheter|platser|antal)/i },
      { key: 'baseRentYearSek', label: 'Årshyra (SEK)', type: 'number', hints: /^(årshyra|hyra|bashyra)/i },
      { key: 'contractNumber', label: 'Avtalsnummer', type: 'string', hints: /^(avtalsnr|avtalsnummer|kontrakt)/i },
      { key: 'contractFrom', label: 'Avtal från', type: 'date', hints: /^(avtal från|startdatum)/i },
      { key: 'contractTo', label: 'Avtal till', type: 'date', hints: /^(avtal till|slutdatum)/i },
      { key: 'noticePeriod', label: 'Uppsägningstid', type: 'string', hints: /^(uppsägningstid)/i },
      { key: 'noticeDeadline', label: 'Senaste uppsägningsdatum', type: 'date', hints: /^(uppsägning|uppsägningsdatum)/i },
      { key: 'faultReportEmail', label: 'Felanmälan e-post', type: 'string', hints: /^(felanmälan|driftmejl)/i },
      { key: 'sbaResponsible', label: 'SBA-ansvarig', type: 'string', hints: /^(sba|brandskydd)/i },
      { key: 'sbaNextCheck', label: 'Nästa SBA-tillsyn', type: 'date', hints: /^(sba.*datum|nästa sba)/i },
      { key: 'ovkNextCheck', label: 'Nästa OVK', type: 'date', hints: /^(ovk)/i },
      { key: 'websiteUrl', label: 'Hemsida (exempel.se)', type: 'string', hints: /^(hemsida|webb|exempel\.se|url|länk)/i },
      { key: 'note', label: 'Anteckning', type: 'string', hints: /^(anteckning|kommentar|notering|note)/i },
    ],
  },

  occupancies: {
    key: 'occupancies',
    label: 'Verksamheter',
    importLabel: 'Importera verksamheter',
    exportLabel: 'Verksamheter',
    idField: 'id',
    matchKeys: ['kstl', 'name'],
    relatedModules: ['properties', 'workorders'],
    foreignKeyFrom: {
      properties: { targetField: 'propertyId', sourceField: 'id' },
    },
    fields: [
      { key: 'name', label: 'Verksamhetsnamn', type: 'string', required: true, hints: /^(verksamhet|verksamhetsnamn|enhet|namn)/i },
      { key: 'propertyId', label: 'Fastighets-ID / Kopplad lokal', type: 'string', hints: /^(fastighet|lokal|property|objektnr)/i },
      { key: 'businessBranch', label: 'Avdelning / Gren', type: 'string', hints: /^(avdelning|gren|sektion|område)/i },
      { key: 'unit', label: 'Enhet / Kod', type: 'string', hints: /^(enhet|unit|kod)/i },
      { key: 'kstl', label: 'Kostnadsställe (KSTL)', type: 'string', hints: /^(kstl|kostnadsställe|ansvar)/i },
      { key: 'websiteUrl', label: 'Hemsida (exempel.se)', type: 'string', hints: /^(hemsida|webb|exempel\.se|url|länk)/i },
      { key: 'teamsUrl', label: 'Teams-länk', type: 'string', hints: /^(teams|sharepoint)/i },
      { key: 'startDate', label: 'Startdatum', type: 'date', hints: /^(start|från|inflytt)/i },
      { key: 'endDate', label: 'Slutdatum', type: 'date', hints: /^(slut|till|utflytt)/i },
      { key: 'apartmentsCount', label: 'Antal platser / lägenheter', type: 'number', hints: /^(platser|lägenheter|antal)/i },
      { key: 'note', label: 'Anteckning', type: 'string', hints: /^(anteckning|kommentar|notering)/i },
    ],
  },

  projects: {
    key: 'projects',
    label: 'Projekt',
    importLabel: 'Importera projekt',
    exportLabel: 'Projekt',
    idField: 'id',
    matchKeys: ['projectNumber', 'name'],
    relatedModules: ['properties', 'workorders', 'purchases'],
    foreignKeyFrom: {
      properties: { targetField: 'propertyId', sourceField: 'id' },
    },
    fields: [
      { key: 'projectNumber', label: 'Projektnummer / Diarienr', type: 'string', hints: /^(projektnr|projektnummer|diarienr|nr)/i },
      { key: 'name', label: 'Projektnamn', type: 'string', required: true, hints: /^(projektnamn|namn|titel|projekt)/i },
      { key: 'propertyId', label: 'Fastighets-ID / Lokal', type: 'string', hints: /^(fastighet|lokal|property|objektnr)/i },
      { key: 'projectType', label: 'Projekttyp', type: 'string', defaultValue: 'Lokalanpassning', hints: /^(projekttyp|typ|kategori)/i },
      { key: 'status', label: 'Status', type: 'string', defaultValue: 'Planering', hints: /^(status|skede|fas)/i },
      { key: 'projectLeader', label: 'Projektledare', type: 'string', hints: /^(projektledare|ansvarig|handläggare|dol)/i },
      { key: 'projectLeaderEmail', label: 'E-post projektledare', type: 'string', hints: /^(e-?post|mail)/i },
      { key: 'budgetTotalSek', label: 'Budget (SEK)', type: 'number', defaultValue: 0, hints: /^(budget|ram)/i },
      { key: 'spentTotalSek', label: 'Utfall (SEK)', type: 'number', defaultValue: 0, hints: /^(utfall|upparbetat|kostnad)/i },
      { key: 'startDate', label: 'Startdatum', type: 'date', hints: /^(start|startdatum)/i },
      { key: 'endDate', label: 'Slutdatum', type: 'date', hints: /^(slut|slutdatum|klart)/i },
      { key: 'progressPercent', label: 'Framsteg (%)', type: 'number', defaultValue: 0, hints: /^(framsteg|procent|%)/i },
      { key: 'description', label: 'Beskrivning', type: 'string', hints: /^(beskrivning|kommentar|notering)/i },
    ],
  },

  purchases: {
    key: 'purchases',
    label: 'Beställningslista',
    importLabel: 'Importera beställningslista',
    exportLabel: 'Beställningslista',
    idField: 'id',
    matchKeys: ['id', 'caseNo', 'what'],
    relatedModules: ['properties', 'projects', 'workorders'],
    foreignKeyFrom: {
      properties: { targetField: 'propertyId', sourceField: 'id' },
      projects: { targetField: 'projectId', sourceField: 'id' },
    },
    fields: [
      { key: 'date', label: 'Beställningsdatum', type: 'date', hints: /^(beställningsdatum|datum|date)$/i },
      { key: 'year', label: 'År', type: 'number', defaultValue: new Date().getFullYear(), hints: /^(år|budgetår|year)$/i },
      { key: 'what', label: 'Produktnamn / Beskrivning', type: 'string', required: true, hints: /^(produktnamn|vad|beskrivning|artikel|beställning)/i },
      { key: 'orderedBy', label: 'Beställt av', type: 'string', hints: /^(beställt\s*av|beställdes\s*av|beställare|handläggare)/i },
      { key: 'verksamhet', label: 'Verksamhet', type: 'string', hints: /^(verksamhet|enhet)/i },
      { key: 'propertyId', label: 'Fastighets-ID / Lokal', type: 'string', hints: /^(fastighet|lokal|property|objektnr)/i },
      { key: 'projectId', label: 'Projekt-ID', type: 'string', hints: /^(projekt|project)/i },
      { key: 'kstl', label: 'Kostnadsställe (KSTL)', type: 'string', hints: /^(kstl|kostnadsställe)/i },
      { key: 'supplier', label: 'Leverantör', type: 'string', hints: /^(leverantör|supplier|företag)/i },
      { key: 'driftAmountSek', label: 'Drift & underhåll (SEK)', type: 'string', hints: /^(drift(\s*&\s*underhåll)?|underhåll)/i },
      { key: 'investAmountSek', label: 'Investering (SEK)', type: 'string', hints: /^(investering|invest)/i },
      { key: 'amountSek', label: 'Belopp (SEK)', type: 'string', hints: /^(belopp|kostnad|pris|summa|sek)$/i },
      { key: 'category', label: 'Kategori (drift / invest)', type: 'string', defaultValue: 'drift', hints: /^(kategori|typ|drift\/invest)/i },
      { key: 'status', label: 'Status', type: 'string', defaultValue: 'Beställt', hints: /^status$/i },
      { key: 'caseNo', label: 'Ärendenummer', type: 'string', hints: /^(ärendenr|ärendenummer|ref)/i },
      { key: 'diaryNo', label: 'Diarienr', type: 'string', hints: /^(diarienr|diarienummer|dnr)/i },
      { key: 'deliveryDate', label: 'Leveransdatum', type: 'string', hints: /^(leverans)/i },
      { key: 'comment', label: 'Kommentarer', type: 'string', hints: /^(kommentar(er)?|anteckning|notering)/i },
    ],
  },

  passageInventory: {
    key: 'passageInventory',
    label: 'Inventering passage & Larm',
    importLabel: 'Importera inventering passage & Larm',
    exportLabel: 'Inventering passage & Larm',
    idField: 'id',
    matchKeys: ['objectNo', 'propertyName', 'occupancyName', 'centralIp', 'alarmHwId'],
    relatedModules: ['properties', 'occupancies'],
    foreignKeyFrom: {
      properties: { targetField: 'propertyId', sourceField: 'id' },
      occupancies: { targetField: 'occupancyId', sourceField: 'id' },
    },
    fields: [
      { key: 'objectNo', label: 'Objektnummer', type: 'string', hints: /^(objek(t)?nummer|objektnr|objekt)$/i },
      { key: 'propertyName', label: 'Benämning / Lokal', type: 'string', required: true, hints: /^(benämning|lokal|fastighet|namn)$/i },
      { key: 'occupancyName', label: 'Verksamhet', type: 'string', hints: /^verksamhet$/i },
      { key: 'address', label: 'Adress', type: 'string', hints: /^(adress|gatuadress)$/i },
      { key: 'landlord', label: 'Fastighetsägare', type: 'string', hints: /^(fastighetsägare|hyresvärd)$/i },
      { key: 'passageSystem', label: 'Passagesystem', type: 'string', hints: /^(passage|passagesystem)$/i },
      { key: 'status', label: 'Status', type: 'string', hints: /^status$/i },
      { key: 'tagType', label: 'Taggtyp', type: 'string', hints: /^(taggtyp|tagg)$/i },
      { key: 'intercom', label: 'Porttelefon', type: 'string', hints: /^porttelefon$/i },
      { key: 'centralSwitch', label: 'Central Switch', type: 'string', hints: /^(central\s*switch|switch)$/i },
      { key: 'macAddress', label: 'MAC-adress', type: 'string', hints: /^(mac-?adress|mac)$/i },
      { key: 'centralIp', label: 'Central IP', type: 'string', hints: /^(central\s*ip|ip-?adress|ip)$/i },
      { key: 'centralUnit', label: 'Centralenhet', type: 'string', hints: /^centralenhet$/i },
      { key: 'switchPort', label: 'Port', type: 'string', hints: /^(port|switchport)$/i },
      { key: 'visitedDate', label: 'Besökt (datum)', type: 'date', hints: /^besökt$/i },
      { key: 'priority', label: 'Prio', type: 'string', hints: /^(prio|prioritet)$/i },
      { key: 'installDate', label: 'Datum install', type: 'date', hints: /^(datum\s*install|installationsdatum)$/i },
      { key: 'contractNo', label: 'Avtal', type: 'string', hints: /^avtal$/i },
      { key: 'tenderCostSek', label: 'Anbud (kr)', type: 'number', hints: /^anbud$/i },
      { key: 'supplier', label: 'Leverantör', type: 'string', hints: /^leverantör$/i },
      { key: 'drawings', label: 'Ritningar', type: 'string', hints: /^ritningar$/i },
      { key: 'medicineCabinets', label: 'Medicinskåp (antal)', type: 'number', hints: /^medicinskåp$/i },
      { key: 'offlineDoors', label: 'Offline-dörrar (antal)', type: 'number', hints: /^offline-?dörrar$/i },
      { key: 'hotelLocks', label: 'Hotellås', type: 'string', hints: /^hotellås$/i },
      { key: 'staffCount', label: 'Personal', type: 'string', hints: /^personal$/i },
      { key: 'serviceContract', label: 'Serviceavtal', type: 'string', hints: /^serviceavtal$/i },
      { key: 'supplierContact', label: 'Kontakt leverantör', type: 'string', hints: /^kontakt\s*leverantör$/i },
      { key: 'supplierContactInfo', label: 'Leverantör Tel & e-post', type: 'string', hints: /^leverantör\s*tel/i },
      { key: 'tagReader', label: 'Taggläsare', type: 'string', hints: /^taggläsare$/i },
      { key: 'ups', label: 'UPS', type: 'string', hints: /^ups$/i },
      { key: 'notes', label: 'Anteckningar', type: 'string', hints: /^(anteckningar|notering|kommentar)$/i },
      { key: 'alarmHwId', label: 'Larm HW ID', type: 'string', hints: /^larm\s*hw\s*id$/i },
      { key: 'alarmActivity', label: 'Larm verksamhet', type: 'string', hints: /^larm\s*verksamhet$/i },
      { key: 'alarmActive', label: 'Larm aktiv', type: 'string', hints: /^larm\s*aktiv$/i },
      { key: 'alarmModel', label: 'Larm modell', type: 'string', hints: /^larm\s*modell$/i },
      { key: 'alarmTechnology', label: 'Larm teknologi', type: 'string', hints: /^larm\s*teknologi$/i },
    ],
  },
} as const satisfies Record<string, SystemModuleDefinition>;

export type SystemModuleKey = keyof typeof SYSTEM_MODULES;

export const SYSTEM_MODULE_LIST: SystemModuleDefinition[] = Object.values(SYSTEM_MODULES);

export const FULL_SYSTEM_TARGET = '__all__' as const;
export type ImportExportTarget = typeof FULL_SYSTEM_TARGET | SystemModuleKey;
