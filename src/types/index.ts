import type { FirstLineChecklistRecord } from '../utils/firstLineChecklists.ts';
export type { FirstLineChecklistRecord };

export type ProjectStatus =
  | 'Planering' 
  | 'Projektering' 
  | 'Upphandling' 
  | 'Genomförande' 
  | 'Slutbesiktning' 
  | 'Avslutat';

export type ProjectType =
  // Fasta projekttyper (väljs vid skapande, kan ändras efteråt)
  | 'Underhåll'
  | 'Renovering'
  | 'Ombyggnad'
  | 'Nybyggnation'
  | 'Lokalanpassning'
  | 'Passage och larm'
  | 'Tekniska installationer'
  | 'Verksamhetsflytt'
  | 'Avveckling'
  | 'Övrigt'
  // Äldre värden på befintliga projekt — bevaras tills användaren byter typ
  | 'Underhåll & OVK'
  | 'SBA & Brandskydd'
  | 'Energieffektivisering'
  | 'Tillgänglighet & Vårdmiljö'
  | 'Passage & Larm'
  | 'Dörrautomatik'
  | 'Komponentbyte'
  | 'Flytt av verksamhet'
  | 'Ny verksamhet/fastighet (start)';

export type TaskStatus = 'Att göra' | 'Pågående' | 'Granskning' | 'Klart';
export type TaskPriority = 'Låg' | 'Medium' | 'Hög' | 'Kritisk';

export type DocumentType = 
  | 'Ritning (A/K/VVS/EL)' 
  | 'Avtal & Kontrakt' 
  | 'Besiktningsprotokoll' 
  | 'OVK & SBA-dokumentation' 
  | 'Förfrågningsunderlag' 
  | 'Teknisk specifikation' 
  | 'Relationshandling';

export type FileFormat = 'PDF' | 'DWG' | 'IFC' | 'DOCX' | 'XLSX' | 'ZIP';

export type MeetingStatus = 'Planerat' | 'Kallat' | 'Genomfört' | 'Justerat';
export type ActionItemType = 'Beslut' | 'Åtgärd' | 'Information';

export type UserRole = 'Lokalsamordnare' | 'Fastighetschef' | 'Passageansvarig' | 'Brandansvarig';

export type FacilityType =
  | 'Kontor & Administration'
  | 'Skola & Förskola'
  | 'Kultur & Mötesplats'
  | 'Lager & Drift'
  | 'Handel & Service'
  | 'Bostäder'
  | 'Vård & Omsorg'
  | 'Annan lokal'
  | 'Särskilt boende (SÄBO)'
  | 'Vårdcentral'
  | 'LSS-boende'
  | 'Hospice'
  | 'Psykiatri & Mottagning'
  | 'Hemtjänst'
  | 'Mötesplats'
  | 'Hemvårdshubb'
  | 'Dagverksamhet'
  | 'Rehabilitering & Korttidsboende'
  | 'Administrativ enhet'
  | (string & {});

export interface CostCenterEntry {
  code: string;
  name: string;
}

export interface PropertyManagerContact {
  name: string;
  role?: string;
  phone?: string;
  email?: string;
}

export interface Property {
  id: string;
  name: string;
  propertyCode: string; // t.ex. "SÖDER-EKEN-1:14"
  objectNo?: string; // t.ex. "4001" eller "U001"
  objectNoAuto?: boolean;
  address: string;
  municipality: string;
  facilityType?: FacilityType;
  totalAreaM2: number;
  areaSqm?: number | null;
  propertyDesignation?: string;
  activeOccupancies?: number;
  activeInstallations?: number;
  operationsManager?: string;
  operationsEmail?: string;
  note?: string;
  geoApprox?: boolean;
  /** Koppling till PropertyOwner (fastighetsagare) i fastighetsägarregistret. */
  ownerId?: string;
  landlord?: string;
  landlordPhone?: string;
  faultReportEmail?: string;
  postalAddress?: string;
  propertyManager?: string;
  previousPropertyManager?: string;
  propertyManagerPhone?: string;
  propertyManagerEmail?: string;
  /** Flera förvaltare kopplade till fastigheten (visas på separata rader). */
  propertyManagers?: PropertyManagerContact[];
  governingProgram?: string;
  websiteUrl?: string;
  sharepointUrl?: string;
  boundaryResponsibility?: string;
  contractTerm?: string;
  noticePeriod?: string;
  noticeDeadline?: string;
  /** Automatisk tilldelning: nya ärenden utan ansvarig går till denna person (namn). */
  autoAssignTo?: string;
  sbaResponsible?: string;
  sbaContact?: string;
  sbaLastCheck?: string;
  sbaNextCheck?: string;
  ovkNextCheck?: string;
  elevatorNextCheck?: string;
  sbaNote?: string;
  boundaryList?: string;
  baseRentYearSek?: number;
  heatMediaSupplementSek?: number;
  propertyTaxSupplementSek?: number;
  remodelingSupplementSek?: number;
  vatPercent?: number;
  indexClausePercent?: number;
  contactPerson?: string;
  contactEmail?: string;
  contactPhone?: string;
  /** Ytterligare fält från lokalförteckning / Excel-import */
  allocationPrinciple?: string;
  landlordOrgNo?: string;
  landlordType?: string;
  facilityCategoryLeb?: string;
  areaNote?: string;
  apartmentsCount?: number;
  contractNumber?: string;
  noticeDeadlineNote?: string;
  /** Hyresavtal förlängs automatiskt som standard utan automatisk utgångspåminnelse. */
  leaseAutoRenew?: boolean;
  /** Opt-in påminnelse för fastighetens hyresavtal. */
  leaseReminderEnabled?: boolean;
  /** Valfritt påminnelsedatum för fastighetens hyresavtal (YYYY-MM-DD). */
  leaseReminderDate?: string;
  contractFrom?: string;
  contractTo?: string;
  contractEndYear?: string;
  contractLink?: string;
  inventoryCompleted?: string;
  uhpLink?: string;
  fireInventoryPriority?: string;
  kitchenType?: string;
  projectName?: string;
  projectType?: string;
  projectDecision?: string;
  projectStage?: string;
  projectComment?: string;
  responsibleDol?: string;
  procurementCaseNo?: string;
  lat?: number;
  lng?: number;
  fieldTs?: Record<string, string>;
  history?: Array<{ date: string; text: string }>;
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
  lockedBy?: string | null;
  lockedAt?: string | null;
  archived?: boolean;
  archivedAt?: string;
}

export interface Occupancy {
  id: string;
  propertyId: string;
  name: string;
  archived?: boolean;
  archivedAt?: string;
  typeText?: string;
  facilityType?: string;
  businessBranch?: string;
  unit?: string;
  kstl?: string;
  costCenters?: CostCenterEntry[];
  websiteUrl?: string;
  teamsUrl?: string;
  contactName?: string;
  sectionManager?: string;
  orderer?: string;
  contactPhone?: string;
  contactEmail?: string;
  startDate?: string;
  endDate?: string | null;
  note?: string;
  allocationPrinciple?: string;
  areaText?: string;
  apartmentsCount?: number;
  contractNumber?: string;
  kitchenType?: string;
  projectName?: string;
  projectType?: string;
  projectDecision?: string;
  projectStage?: string;
  projectComment?: string;
  responsibleDol?: string;
  procurementCaseNo?: string;
  fieldTs?: Record<string, string>;
  history?: Array<{ date: string; text: string }>;
  updatedAt?: string;
  updatedBy?: string;
  lockedBy?: string | null;
  lockedAt?: string | null;
}

export type InstallationKind =
  | 'IT & Datorer'
  | 'Nätverk & Fiber'
  | 'Kablage & Infrastruktur'
  | 'Kameror & CCTV'
  | 'AV & Telefoni'
  | 'Vitvaror & Kök'
  | 'Möbler & Inredning'
  | 'Passagesystem'
  | 'Porttelefon'
  | 'Kodlås'
  | 'Mekaniskt (nycklar)'
  | 'Larmcentral'
  | 'Larm'
  | 'Brandskydd'
  | 'El & belysning'
  | 'Ventilation (OVK)'
  | 'VVS'
  | 'Hiss'
  | 'Dörrar & dörrautomatik'
  | 'Medicinskåp'
  | 'Övrigt';
export type InstallationStatus =
  | 'Planerad'
  | 'Pågående installation'
  | 'Aktiv'
  | 'Ur drift'
  | 'Utbytt'
  | 'Avvecklad';

/**
 * Statustyp enligt standard för inventarieregister (jfr Snipe-IT:s status labels):
 * Driftsatt = används, Väntande = planerad/under installation,
 * Ur drift = trasig eller ej användbar, Arkiverad = utbytt/avvecklad (sparas för historik).
 */
export type InstallationStatusType = 'Driftsatt' | 'Väntande' | 'Ur drift' | 'Arkiverad';

/** Vem som står för kostnaden för en inventarie. */
export type AssetCostResponsibility = 'landlord' | 'fastighet';

export interface InstallationHistoryItem {
  date: string;
  text: string;
}

export interface Installation {
  id: string;
  propertyId: string;
  /** Direkt relation till verksamhet (Verksamheter) och dess kostnadsställe. */
  occupancyId?: string;
  occupancyName?: string;
  kstl?: string;
  objectNo?: string;
  system: string; // t.ex. "Dell OptiPlex", "Cisco Switch", "Axis Kamera", "Passagesystem"
  kind: InstallationKind;
  importKind?: string;
  status: InstallationStatus;
  statusText?: string;
  supplierId?: string;
  supplier?: string;
  plannedStart?: string;
  plannedEnd?: string;
  intercomNo?: string;
  ip?: string;
  mac?: string;
  serviceSupplierId?: string;
  serviceSupplier?: string;
  serviceNo?: string;
  serviceStart?: string;
  serviceEnd?: string;
  serviceCostYear?: number;
  serviceNote?: string;
  warrantyEnd?: string;
  warrantyNote?: string;
  replacesId?: string;
  replacedById?: string;
  startDate?: string;
  endDate?: string | null;
  note?: string;
  // --- Inventarieregister (identitet, inköp, livslängd, kontroll) ---
  /** Inventarienummer. Skapas automatiskt om det saknas. */
  assetTag?: string;
  manufacturer?: string;
  model?: string;
  modelNumber?: string;
  serial?: string;
  /** Placering i lokalen. */
  floor?: string;
  room?: string;
  position?: string;
  orderNumber?: string;
  purchaseDate?: string;
  purchaseCost?: number;
  costResponsibility?: AssetCostResponsibility;
  /** Garantitid i månader från inköpsdatum. Slutdatum räknas fram om warrantyEnd saknas. */
  warrantyMonths?: number;
  /** Planerat slut på livslängd (End of Life). */
  eolDate?: string;
  /** Avskrivningsklass (Ekonomi → Investeringar & avskrivning). */
  depreciationClassId?: string;
  lastAuditDate?: string;
  nextAuditDate?: string;
  auditIntervalMonths?: number;
  /** Överordnad inventarie, t.ex. kortläsare som hör till en passagecentral. */
  parentInstallationId?: string;
  /** Egna fält per kategori (t.ex. porttelefonnummer). */
  customFields?: Record<string, string>;
  /** Id från tidigare utrustningslista (EquipmentItem) vid migrering. */
  legacyEquipmentId?: string;
  /** Utlåning / Check-out (jfr Snipe-IT): vem som har utrustningen just nu. */
  checkedOutTo?: string;
  checkedOutAt?: string;
  expectedCheckinDate?: string;
  fieldTs?: Record<string, string>;
  history?: InstallationHistoryItem[];
}

export type PassageInventoryStatus =
  | 'OK'
  | 'Installation pågår'
  | 'Planering pågår'
  | 'Åtgärd behövs'
  | 'Måste bytas'
  | 'Uppföljning'
  | 'Flyttar snart'
  | string;

export interface PassageAlarmInventoryItem {
  id: string;
  /** Koppling till Fastighet/Lokal i lokalregistret. */
  propertyId?: string;
  /** Koppling till Verksamhet i verksamhetsregistret. */
  occupancyId?: string;
  objectNo: string;
  propertyName: string;
  occupancyName: string;
  address: string;
  landlord: string;
  passageSystem: string;
  status: PassageInventoryStatus;
  tagType: string;
  intercom: string;
  centralSwitch: string;
  macAddress: string;
  centralIp: string;
  centralUnit: string;
  switchPort: string;
  visitedDate: string;
  priority: string;
  installDate: string;
  contractNo: string;
  tenderCostSek?: number | null;
  supplier: string;
  drawings: string;
  medicineCabinets?: number | null;
  offlineDoors?: number | null;
  hotelLocks: string;
  staffCount: string;
  serviceContract: string;
  supplierContact: string;
  supplierContactInfo: string;
  tagReader: string;
  ups: string;
  notes: string;
  alarmHwId: string;
  alarmActivity: string;
  alarmActive: string;
  alarmModel: string;
  alarmTechnology: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type EquipmentType =
  | 'Dator / Arbetsstation'
  | 'Nätverksswitch / Fiber'
  | 'Kamera / CCTV'
  | 'AV / Skärm'
  | 'Vitvara'
  | 'Möbel / Inredning'
  | 'Dörr'
  | 'Dörrautomatik'
  | 'Passagecentral'
  | 'Kortläsare'
  | 'Porttelefon'
  | 'Larmcentral'
  | 'Kodlås'
  | 'Övrigt';

export type EquipmentStatus = 'I drift' | 'Ur drift' | 'Utbytt';

export interface EquipmentItem {
  id: string;
  propertyId: string;
  type: EquipmentType;
  name: string;
  location?: string;
  brand?: string;
  serial?: string;
  aNumber?: string;
  installed?: string;
  status: EquipmentStatus;
  note?: string;
  history: InstallationHistoryItem[];
}

export type BoundaryParty = 'Fastighetsägaren' | 'Verksamheten' | 'Hyresgästen' | 'KT sköter' | 'Gemensamt' | 'Oklart';

export interface BoundaryRule {
  id: string;
  propertyId: string;
  area: string;
  responsible: BoundaryParty;
  section?: string;
  takeoverSchedule?: string;
  sourceDocumentId?: string;
  sourcePage?: number;
  note?: string;
  updatedAt: string;
}

export type KeyKind = 'Tagg' | 'Passerkort' | 'Nyckel' | 'Kod' | 'Fjärrkontroll';
export type KeyStatus = 'Utlämnad' | 'Återlämnad' | 'Spärrad' | 'Förlorad';
export type KeyLifecycleStatus = 'active' | 'overdue' | 'returned' | 'blocked';

export interface KeyRecord {
  id: string;
  propertyId: string;
  keyNumber: string;
  kind: KeyKind;
  holderName: string;
  holderRole?: string;
  holderEmail?: string;
  accessGroup?: string;
  status: KeyStatus;
  /** Kanonisk livscykelstatus: active | overdue | returned | blocked. */
  lifecycleStatus?: KeyLifecycleStatus;
  issuedDate: string;
  /** ISO-tidpunkt för utlämning. */
  issuedAt?: string;
  /** Mottagare (speglar holderName). */
  issuedTo?: string;
  /** Planerat återlämnings-/spärrdatum (YYYY-MM-DD). */
  returnDueAt?: string;
  returnedDate?: string;
  offboarded?: boolean;
  offboardedAt?: string;
  archived?: boolean;
  note?: string;
  updatedAt?: string;
  updatedBy?: string;
  receipt?: {
    token: string;
    method?: string;
    signedAt?: string | null;
    signedName?: string;
    signatureDataUrl?: string;
    /** Fotokvittens: länk (standard för lätta poster) eller lokal IndexedDB-blob. */
    photoReceiptType?: 'link' | 'embedded';
    photoReceiptUrl?: string;
    photoReceiptBlobId?: string;
    photoReceiptName?: string;
  };
}

export type WorkOrderStatus = 'Ny' | 'Tilldelad' | 'Pågår' | 'Hos leverantör' | 'Väntar' | 'Klart' | 'Stängd';
export type WorkOrderType = 'Felanmälan' | 'Säkerhet' | 'Planerat underhåll' | 'Anpassning';
export type CostResponsibility = 'landlord' | 'fastighet' | 'verksamhet';

export type WorkOrderLogKind =
  | 'comment'
  | 'status'
  | 'assign'
  | 'order'
  | 'system'
  | 'customer_message'
  | 'customer_reply';

export type WorkOrderLogVisibility = 'internal' | 'customer';

export interface WorkOrderLogEntry {
  id: string;
  at: string;
  by: string;
  text: string;
  kind?: WorkOrderLogKind;
  visibility?: WorkOrderLogVisibility;
  fromValue?: string;
  toValue?: string;
}

export interface CustomerTrackPortalData {
  token: string;
  caseNo: string;
  title: string;
  description: string;
  faultCategory: string;
  status: WorkOrderStatus;
  /** Förenklad status för kunden. Intern prioritet visas aldrig för kunden. */
  customerStatus: string;
  room: string;
  floor: string;
  propertyName: string;
  propertyAddress: string;
  reporterName: string;
  assignedTo: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  canReopen: boolean;
  publicMessages: Array<{
    id: string;
    at: string;
    by: string;
    text: string;
    kind: WorkOrderLogKind;
  }>;
}

export interface WorkOrderChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export type WorkOrderIntakeMode = 'felanmalan' | 'bestallning' | 'fraga';

export interface WorkOrderSubscriber {
  name?: string;
  contact: string;
  notifiedAt?: string;
}

export interface WorkOrderSentOrder {
  id: string;
  sentAt: string;
  supplierId: string;
  supplierName: string;
  supplierEmail: string;
  subject: string;
  body: string;
  estimatedCostSek?: number;
  kstl?: string;
  budgetDeviationComment?: string;
  supToken?: string;
  supplierDone?: boolean;
  supplierNote?: string;
  supplierReportedAt?: string;
  supplierAction?: 'Påbörjat' | 'Klart';
}

export interface WorkOrderTimeLog {
  id: string;
  by: string;
  at: string;
  minutes: number;
  note?: string;
  hourlyRateSek?: number;
}

export interface WorkOrderActiveTimer {
  startedAt: string;
  by: string;
}

export interface WorkOrderPartUsage {
  id: string;
  partId: string;
  partName: string;
  sku?: string;
  quantity: number;
  unitCostSek: number;
  by: string;
  at: string;
}

export interface WorkOrder {
  id: string;
  caseNo: string; // e.g. "ÄR-2026-101"
  propertyId: string;
  /** Direkt koppling till specifik inventarie/utrustning (jfr MaintainX/UpKeep/Facilia). */
  installationId?: string | null;
  projectId?: string | null;
  title: string;
  description: string;
  faultCategory: string;
  room?: string;
  floor?: string;
  /** Intern prioritet 1–3. Sätts alltid av personal, aldrig av kunden. */
  priority: 1 | 2 | 3;
  /** false = kundärende som väntar på intern prioritering (triage). Saknas = prioriterat (äldre data). */
  internallyPrioritized?: boolean;
  type: WorkOrderType;
  intakeMode?: WorkOrderIntakeMode;
  triageAnswers?: Record<string, string>;
  /** Första-linjen-checklista från felanmälan (svar ja/nej/ej-aktuellt). */
  firstLineChecklist?: FirstLineChecklistRecord;
  orderSpec?: Record<string, unknown>;
  status: WorkOrderStatus;
  costResponsibility: CostResponsibility;
  kstl: string;
  customKstlReason?: string;
  /** Verksamheten ärendet hör till. Kostnadsstället följer med verksamheten. */
  occupancyId?: string;
  /** Verksamhetsnamn från import (fallback när verksamhet ej finns i registret). */
  occupancyName?: string;
  /** Byggnadsnr / objektnr från felanmälan-import. */
  buildingNo?: string;
  /** Gatuadress från felanmälan-import (fallback när fastighet ej finns i registret). */
  address?: string;
  /** Om en fil/bilaga är länkad i källsystemet. */
  hasLinkedFile?: boolean;
  /** Interna noteringar från ärendesystemet. */
  internalNotes?: string;
  /** Senast ändrad av. */
  updatedBy?: string;
  assignedTo: string;
  involved?: string[];
  orderedBy?: string;
  reporterName?: string;
  reporterContact?: string;
  customerTrackToken?: string;
  createdByUserId?: string;
  subscribers?: WorkOrderSubscriber[];
  supplierId?: string | null;
  supplierName?: string;
  dueDate: string;
  plannedDate?: string;
  /** Planerad starttid (HH:mm), t.ex. "08:30", för timschema i Planering. */
  plannedStartTime?: string;
  /** Markerar att bokningen ligger i Heldag-raden i timschemat. */
  plannedAllDay?: boolean;
  eventDate?: string;
  remindAt?: string;
  reminded?: string;
  waitingFor?: string;
  /** Markerar att ärendet väntar på leverantör för automatisk uppföljningspåminnelse. */
  waitingForVendor?: boolean;
  /** Uppföljningsdatum för leverantör (YYYY-MM-DD). */
  vendorFollowUpDate?: string;
  estHours?: number;
  /** Tidsloggning & aktivt stoppur (jfr MaintainX/Jira SM). */
  timeLogs?: WorkOrderTimeLog[];
  activeTimer?: WorkOrderActiveTimer | null;
  /** Förbrukade reservdelar från reservdelslagret (jfr MaintainX/UpKeep). */
  partsUsed?: WorkOrderPartUsage[];
  locked?: boolean;
  rating?: number;
  mergedInto?: string;
  /** Ärendet tilldelades automatiskt via lokalens regel. */
  autoAssigned?: boolean;
  closedAt?: string | null;
  costSek: number;
  budgetDeviationComment?: string;
  managerApprovalRequired?: boolean;
  managerApprovedBy?: string;
  checklist: WorkOrderChecklistItem[];
  logs: WorkOrderLogEntry[];
  orders: WorkOrderSentOrder[];
  source?: string;
  fieldTs?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  /** Fältläge / delegering till kollega eller ramavtalsleverantör. */
  delegatedTo?: string;
  delegatedType?: 'colleague' | 'supplier';
  delegatedSupplierId?: string | null;
  delegatedAt?: string | null;
  delegatedBy?: string | null;
  lockedBy?: string | null;
  lockedAt?: string | null;
  archived?: boolean;
  archivedAt?: string;
}

export interface SupplierHourlyRate {
  role: string;
  rateSek: number;
  unit?: string;
  note?: string;
}

export interface SupplierPriceItem {
  position?: string;
  productGroup: string;
  articleNo?: string;
  description: string;
  orderType?: string;
  originalPriceSek?: number;
  adjustmentFactor?: number;
  priceSek: number;
  validFrom?: string;
}

export interface Supplier {
  id: string;
  company: string;
  /** Kategori för fristående ramavtalsleverantör (ej bunden till enskild fastighet). */
  category?: string;
  /** Ramavtalsnamn / avtalsnummer och avropsinformation. */
  frameworkAgreement?: string;
  contractNumber?: string;
  diaryNumber?: string;
  contractType?: string;
  validFrom?: string;
  validTo?: string;
  originalEndDate?: string;
  extensionTerms?: string;
  contractValueSek?: number;
  contractOwner?: string;
  contractManager?: string;
  procurementOfficer?: string;
  orderEmail?: string;
  hourlyRates?: SupplierHourlyRate[];
  priceList?: SupplierPriceItem[];
  orgNo?: string;
  scope: string;
  department?: string;
  address?: string;
  website?: string;
  contactName: string;
  email: string;
  phone: string;
  supportPhone?: string;
  supportEmail?: string;
  customerServicePhone?: string;
  customerServiceEmail?: string;
  framework: boolean;
  notes?: string;
  archived?: boolean;
  fieldTs?: Record<string, string>;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PropertyOwner {
  id: string;
  name: string;
  ownerType?: 'Intern' | 'Extern' | string;
  orgNo?: string;
  website?: string;
  address?: string;
  postalAddress?: string;
  phone?: string;
  /** Växelnummer. */
  switchboardPhone?: string;
  /** Kundtjänst / kundservice. */
  customerServicePhone?: string;
  /** Journummer (akuta fel efter kontorstid / helger). */
  emergencyPhone?: string;
  email?: string;
  faultReportEmail?: string;
  notes?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface PropertyManager {
  id: string;
  ownerId: string;
  name: string;
  role?: string;
  phone?: string;
  email?: string;
  /** Kopplade fastigheter (Property.id — stöder 1 till många). */
  propertyIds: string[];
  notes?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type PurchaseStatus = 'Planerat' | 'Beställt' | 'Levererat' | 'Fakturerat' | 'Klart';
export type PurchaseCategory = 'drift' | 'invest';

export interface PurchaseItem {
  id: string;
  date: string;
  year: number;
  what: string;
  orderedBy: string;
  verksamhet: string;
  propertyId?: string;
  occupancyId?: string;
  projectId?: string;
  kstl?: string;
  supplier: string;
  amountSek: number;
  isNew: boolean;
  singleInvoice: boolean;
  category: PurchaseCategory;
  categoryManual?: boolean;
  status: PurchaseStatus;
  projectStatus?: ProjectStatus;
  source: 'manual' | 'project' | 'workorder';
  refId?: string;
  caseNo?: string;
  diaryNo?: string;
  deliveryDate?: string;
  comment?: string;
  budgetDeviationComment?: string;
  managerApprovalRequired?: boolean;
  managerApprovedBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  lockedBy?: string | null;
  lockedAt?: string | null;
  archived?: boolean;
  archivedAt?: string;
}

export interface AnnualBudget {
  year: number;
  driftBudgetSek: number;
  investBudgetSek: number;
}

export type PlannedActionStatus = 'Planerad' | 'Pågår' | 'Klar';
export type AnnualWheelLinkType = 'tillsyn' | 'project' | 'recurring_wo' | 'contract';
export type AnnualRecurrenceInterval = 'annual' | 'semiannual' | 'quarterly' | 'monthly';

export interface PlannedAction {
  id: string;
  year: number;
  month: number; // 1-12
  months?: number[];
  title: string;
  category: string;
  propertyId?: string;
  occupancyName?: string;
  businessBranch?: string;
  address?: string;
  cluster?: string;
  priority?: string;
  costType?: string;
  landlordName?: string;
  estimatedDriftTkr?: number;
  estimatedInvestTkr?: number;
  budgetTkr?: number;
  rent5YearTkr?: number;
  paidByLandlord?: boolean;
  finalInvoiceSek?: number;
  extraComment?: string;
  projectId?: string | null;
  linkType?: AnnualWheelLinkType;
  recurrenceInterval?: AnnualRecurrenceInterval;
  responsible: string;
  status: PlannedActionStatus;
  note?: string;
  autoWo: boolean;
  recurring: boolean;
  woId?: string | null;
}

export interface ProjectMilestone {
  id: string;
  projectId: string;
  title: string;
  targetDate: string;
  completed: boolean;
  isCriticalPath?: boolean;
}

export interface ProjectChecklistTemplateStep {
  id: string;
  title: string;
  defaultSupplierId?: string | null;
}

export interface ProjectChecklistTemplate {
  id: string;
  name: string;
  category?: string;
  steps: ProjectChecklistTemplateStep[];
  isDefault?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface ProjectChecklistItem {
  id: string;
  title: string;
  done: boolean;
  doneAt?: string | null;
  doneBy?: string | null;
  supplierId?: string | null;
  supplierName?: string | null;
  note?: string;
  /** Projektfas punkten tillhör (Behov, Genomförande, Garanti …). */
  phase?: string;
  responsible?: string;
  dueDate?: string;
  /** Status utöver done: ej påbörjad, pågår eller klar. */
  status?: 'ej påbörjad' | 'pågår' | 'klar';
  /** Fas som måste vara klar innan punkten får påbörjas/markeras klar. */
  dependsOnPhase?: string;
  /** Loggad anledning om beroendet kördes över (finns även i ändringsloggen). */
  overrideReason?: string;
}

export interface ProjectChecklist {
  id: string;
  templateId?: string | null;
  name: string;
  items: ProjectChecklistItem[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectContact {
  id: string;
  name: string;
  role?: string;
  organization?: string;
  phone?: string;
  email?: string;
}

export interface ProjectRelocation {
  id: string;
  fromAddress: string;
  toAddress: string;
  responsibility?: string;
  dismantle?: boolean;
  assignedTo?: string;
  notes?: string;
}

export interface ProjectSupplierBid {
  id: string;
  supplierName: string;
  amountSek?: number;
  priceListRef?: string;
  agreementRef?: string;
  chosen?: boolean;
  note?: string;
}

export interface ProjectSupplierNote {
  supplierName: string;
  problems?: number;
  warrantyCases?: number;
  agreementFollowed?: boolean | null;
  note?: string;
}

/** Guidad behovsanalys inför flytt/start — godkänns av verksamheten. */
export interface ProjectNeedsAnalysis {
  passageDoors?: number;
  entranceSolution?: 'tagg' | 'porttelefon' | 'båda' | '';
  alarmZones?: string;
  accessRights?: string;
  operatingHours?: string;
  securityRequirements?: string;
  itNeeds?: string;
  approvedByName?: string;
  approvedByRole?: string;
  approvedAt?: string;
}

/** Ändringslogg: sena ändringar blir synliga, beslutade och kostnadssatta. */
export interface ProjectChangeEntry {
  id: string;
  description: string;
  decidedBy: string;
  date: string;
  costSek?: number;
  delayDays?: number;
  affectedPhases?: string[];
  status: 'förslag' | 'godkänd' | 'avslagen';
  /** True om ändringen kom efter godkänd behovsanalys. */
  afterNeedsApproval?: boolean;
  /** True om posten skapades av ett beroende-override. */
  dependencyOverride?: boolean;
}

export interface Project {
  id: string;
  propertyId: string;
  /** Alla fastigheter i projektet (propertyId = första/huvudfastighet). */
  propertyIds?: string[];
  needsAnalysis?: string;
  verksamhetspaverkan?: string;
  supplierBids?: ProjectSupplierBid[];
  /** Schablon för akut utryckning: inställelse + timpris. */
  acuteVisitSek?: number;
  acuteHourSek?: number;
  warrantyEndDate?: string;
  serviceAgreementRef?: string;
  followUp?: { supplierNotes?: ProjectSupplierNote[]; realityNote?: string };
  needsAnalysisDetail?: ProjectNeedsAnalysis;
  changeLog?: ProjectChangeEntry[];
  projectNumber: string; // t.ex. "PRJ-2026-04"
  diaryNumber?: string; // t.ex. "HVO-2026-7895"
  name: string;
  description: string;
  projectLeader: string;
  projectLeaderEmail: string;
  /** Projektansvarig: id på befintligt användarkonto. */
  responsibleUserId?: string;
  /** Medverkande lokalsamordnare: id på befintliga användarkonton.
   *  Ger inga administrativa behörigheter. */
  memberUserIds?: string[];
  /** Manuellt aktiverade funktioner utöver typens standard. */
  enabledFeatures?: string[];
  /** Manuellt dolda funktioner. Dold = data bevaras, visas bara inte. */
  disabledFeatures?: string[];
  projectType: ProjectType;
  status: ProjectStatus;
  budgetTotalSek: number;
  spentTotalSek: number;
  budgetDeviationComment?: string;
  managerApprovalRequired?: boolean;
  managerApprovedBy?: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  progressPercent: number; // 0-100
  teamsChannelId?: string | null;
  teamsChannelName?: string | null;
  contacts?: ProjectContact[];
  relocations?: ProjectRelocation[];
  milestones: ProjectMilestone[];
  checklists?: ProjectChecklist[];
  logs?: WorkOrderLogEntry[];
  createdAt: string;
  updatedAt: string;
  updatedBy?: string;
  lockedBy?: string | null;
  lockedAt?: string | null;
  archived?: boolean;
  archivedAt?: string;
}

export interface ProjectTask {
  id: string;
  projectId: string;
  title: string;
  description: string;
  assignedTo: string;
  assignedToEmail: string;
  priority: TaskPriority;
  status: TaskStatus;
  startDate?: string;
  dueDate: string;
  workorderId?: string | null;
  sourceMeetingId?: string | null;
  sourceMeetingItemId?: string | null;
  orderIndex: number;
  createdAt: string;
  updatedAt: string;
}

export type DrawingLayerType = 
  | 'passersystem' 
  | 'it_natverk' 
  | 'tele_port' 
  | 'el_kraft' 
  | 'brand_sba'
  | 'vvs_medgas'
  | 'rumszoner'
  | 'kablar_strak'
  | 'anteckningar' 
  | 'skisser';

export type InstallationSymbolType =
  // Passersystem & Säkerhet
  | 'taggläsare'
  | 'dorrcentral'
  | 'motorlas'
  | 'magnetkontakt'
  | 'cctv_kamera'
  // Tele & Porttelefoni
  | 'porttelefon'
  | 'trygghetslarm'
  | 'rwc_larm'
  | 'patientkallelse'
  // IT & Nätverk
  | 'it_switch'
  | 'serverrack'
  | 'wifi_ap'
  | 'rj45_uttag'
  // El & Kraft
  | 'elcentral'
  | 'nodbelysning'
  | 'narvarodetektor'
  | 'ups_batteri'
  // Brandskydd & SBA
  | 'rokdetektor'
  | 'branddorr_magnet'
  | 'brandslackare'
  | 'brandpost'
  // VVS & Medicinska gaser
  | 'syrgas_o2'
  | 'spolrum';

export interface RoomSpace {
  id: string;
  roomNumber: string;
  name: string;
  category: 'Vård & Boende' | 'Personal & Adm' | 'Teknik & Förråd' | 'Gemensamt & Kök' | 'Hygien & Skölj';
  areaM2: number;
  ceilingHeightM: number;
  floorMaterial: string;
  wallColor: string;
  lightingType: string;
  ventilationFlowLs: number;
  accessibilityApproved: boolean;
  notes?: string;
  assignedUnit?: string;
  polygonCoords: Array<{ x: number; y: number }>;
}

export interface CableRoute {
  id: string;
  label: string;
  cableType: 'Svagström / Passer' | 'Nätverk Cat6A' | 'Kraft / 230V' | 'Brandlarm';
  fromSymbolId?: string;
  toSymbolId?: string;
  points: Array<{ x: number; y: number }>;
  lengthMeters: number;
  color: string;
}

export type StampType = 
  | 'GODKÄND' 
  | 'FÖR KORREKTUR' 
  | 'REVIDERAD' 
  | 'SBA-GRANSKAD' 
  | 'VÅRDHYGIEN GODKÄND';

export interface DrawingStamp {
  id: string;
  type: StampType;
  sign: string;
  date: string;
  x: number;
  y: number;
}

export interface MeasurementLine {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  lengthMeters: number;
  label: string;
}

export interface DrawingAnnotation {
  id: string;
  documentId: string;
  layer: DrawingLayerType;
  type: 'symbol' | 'marker' | 'line' | 'text' | 'freehand' | 'cloud' | 'arrow' | 'stamp' | 'dimension';
  x: number; // 0-100 percentage coordinate
  y: number; // 0-100 percentage coordinate
  x2?: number; // End X coordinate (0-100) for lines
  y2?: number; // End Y coordinate (0-100) for lines
  symbolType?: InstallationSymbolType;
  label?: string;
  notes?: string;
  color?: string;
  points?: Array<{ x: number; y: number }>;
  // Asset Management / LEB Drift & Underhåll
  modelNumber?: string;
  manufacturer?: string;
  portLocation?: string;
  installedDate?: string;
  warrantyUntil?: string;
  nextInspectionDate?: string;
  ipAddress?: string;
  vlanId?: string;
  linkedTaskId?: string;
  // Approval / Stamp details
  stampType?: StampType;
  stampSign?: string;
  // Dimension measurement
  lengthMeters?: number;
  createdAt: string;
  createdBy: string;
}

export interface DrawingLayerConfig {
  id: DrawingLayerType;
  name: string;
  description: string;
  color: string;
  visible: boolean;
  locked: boolean;
  opacity?: number; // 0-100
  itemCount: number;
}

export interface ProjectDocument {
  id: string;
  projectId: string;
  title: string;
  documentType: DocumentType;
  fileFormat: FileFormat;
  version: string;
  fileSize: string;
  fileUrl: string;
  blueprintImageUrl?: string;
  uploadedBy: string;
  uploadedAt: string;
  sharePointUrl?: string | null;
  notes?: string;
  annotations?: DrawingAnnotation[];
}

export interface MeetingAttendee {
  name: string;
  email: string;
  role: string;
  present: boolean;
}

export interface MeetingActionItem {
  id: string;
  meetingId: string;
  projectId: string;
  itemType: ActionItemType;
  description: string;
  assignedTo?: string | null;
  dueDate?: string | null;
  convertedToTaskId?: string | null;
}

export interface ProjectMeeting {
  id: string;
  projectId: string;
  title: string;
  meetingDate: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  location: string;
  organizer: string;
  attendees: MeetingAttendee[];
  agenda: string;
  protocolSummary: string;
  status: MeetingStatus;
  outlookEventId?: string | null;
  actionItems: MeetingActionItem[];
  createdAt: string;
  updatedAt: string;
}

export interface M365LogEntry {
  id: string;
  timestamp: string;
  type: 'OUTLOOK_CALENDAR' | 'TEAMS_CHANNEL' | 'SHAREPOINT_FILE' | 'AUTH';
  action: string;
  target: string;
  status: 'SUCCESS' | 'PENDING' | 'SIMULATED';
  details: string;
}

export interface TemplatePhaseItem {
  id: string;
  title: string;
  dayOffset: number;
  isCriticalPath?: boolean;
}

export interface TemplateTaskItem {
  id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  assignedRole: string;
  dueDayOffset: number;
}

export interface TemplateDocumentItem {
  id: string;
  title: string;
  documentType: DocumentType;
  fileFormat: FileFormat;
  version: string;
  notes: string;
}

export interface TemplateChecklistItem {
  id: string;
  name: string;
  items: string[];
}

export interface DuplicateProjectOptions {
  name: string;
  propertyId?: string;
  copyChecklists?: boolean;
  copyMilestones?: boolean;
  copyTasks?: boolean;
  copyContacts?: boolean;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  projectType: ProjectType;
  estimatedDurationDays: number;
  recommendedBudgetSek: number;
  phases: TemplatePhaseItem[];
  tasks: TemplateTaskItem[];
  standardDocuments: TemplateDocumentItem[];
  checklists?: TemplateChecklistItem[];
  isSystemTemplate?: boolean;
  createdBy: string;
  createdAt: string;
}

export type AppTheme =
  | 'fastighet'
  | 'intranet'
  | 'glas'
  | 'excel'
  | 'excel-blue'
  | 'skiffer'
  | 'indigo'
  | 'terrakotta'
  | 'plommon'
  | 'ios'
  | 'android'
  | 'klassisk'
  | 'modern'
  | 'krystal'
  | 'cutefish'
  | 'pro-datadense'
  | 'pro-swiss'
  | 'pro-bento'
  | 'pro-softui'
  | 'impeccable-nordic'
  | 'impeccable-blueprint'
  | 'impeccable-terracotta';
export type AppColorMode = 'light' | 'dark' | 'amoled' | 'auto';
export type AppDensity = 'kompakt' | 'standard' | 'luftig' | 'falt' | 'auto';
export type DashboardWidgetSize = 'small' | 'medium' | 'wide' | 'tall';

export type CustomThemeRadius = 'sharp' | 'rounded' | 'soft';

export interface CustomThemeConfig {
  accent?: string;
  topbarBg?: string;
  sidebarBg?: string;
  pageBg?: string;
  cardBg?: string;
  radius?: CustomThemeRadius;
  glassStrength?: number;
}

export interface AppearanceConfig {
  theme: AppTheme;
  mode: AppColorMode;
  density: AppDensity;
  colorBlind: boolean;
  dyslexic: boolean;
  glassEffect?: boolean;
  customTheme?: CustomThemeConfig;
  hiddenThemes?: AppTheme[];
}

export type OptionalModuleKey =
  | 'workorders'
  | 'components'
  | 'projects'
  | 'map'
  | 'passage'
  | 'fireSafety'
  | 'inspection'
  | 'economy'
  | 'annual'
  | 'lbp'
  | 'm365'
  | 'importExport'
  | 'reuse'
  | 'compare'
  | 'privacyScrub'
  | 'guidedFault'
  | 'jsonGraph'
  | 'drawings'
  | 'guides'
  | 'presentation';

export interface GuideTableRow {
  label: string;
  value: string;
  detail?: string;
}

export interface GuideAttachmentLink {
  title: string;
  fileName: string;
  url: string;
  mimeType?: string;
}

export interface GuideItem {
  id: string;
  title: string;
  category: string;
  summary: string;
  content?: string;
  pinned?: boolean;
  rows?: GuideTableRow[];
  attachments?: GuideAttachmentLink[];
  updatedAt: string;
  updatedBy?: string;
}

export type ModuleKey = 'dashboard' | 'properties' | 'settings' | OptionalModuleKey;

export interface CustomListsConfig {
  facilityTypes?: string[];
  units?: string[];
  kitchenTypes?: string[];
  allocationPrinciples?: string[];
}

export function sanitizePresentationConfig(raw: unknown): NonNullable<ModuleConfig['presentation']> {
  if (!raw || typeof raw !== 'object') return {};
  const src = raw as NonNullable<ModuleConfig['presentation']>;
  const keys = new Set(['start','lokaler','arenden','projekt','falt','sakerhet','drift','export','vidare']);
  const audiences: Record<string, string[]> = {};
  for (const key of ['chef','teknik','trygghet','kollegor','alla']) {
    const list = src.audiences?.[key];
    if (!Array.isArray(list)) continue;
    const ids = [...new Set(list.filter((item) => typeof item === 'string' && keys.has(item)))];
    if (ids.length) audiences[key] = ids;
  }
  const photo = typeof src.coverImage === 'string' && src.coverImage.length < 850000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(src.coverImage) ? src.coverImage : '';
  const cover = src.cover === 'photo' && photo ? 'photo' : src.cover === 'house' ? 'house' : 'skyline';
  return { audiences, cover, coverImage: photo, coverCredit: typeof src.coverCredit === 'string' ? src.coverCredit.trim().slice(0, 140) : '' };
}

/** Första-gången-inställningar (lagras i databasen, följer synk/export/migrering). */
export interface SetupConfig {
  completedAt?: string;
  contactName?: string;
  contactEmail?: string;
  /** Lokalsamordnare får logga in utan lösenord (endast betrott lokalt nätverk). */
  coordinatorPasswordless?: boolean;
  /** Moduler synliga för lokalsamordnare. Saknas = äldre installation, allt synligt. */
  coordinatorVisibleModules?: ModuleKey[];
  /** Helt avstängda moduler (admin ser och kan öppna dem alltid). */
  disabledModules?: ModuleKey[];
  /** Organisationens standardspråk ('sv' | 'en' | framtida koder). */
  language?: string;
}

export interface ModuleConfig {
  /** Presentation settings contain only chosen slide IDs and approved presentation media. */
  presentation?: { audiences?: Record<string, string[]>; cover?: 'skyline' | 'house' | 'photo'; coverImage?: string; coverCredit?: string };
  modules: Partial<Record<OptionalModuleKey, boolean>>;
  labels: Partial<Record<ModuleKey, string>>;
  orgName?: string;
  orgShortName?: string;
  orgCity?: string;
  orgWebsite?: string;
  orgDefaultKstl?: string;
  customLists?: CustomListsConfig;
  guides?: GuideItem[];
  guidesSeedVersion?: string;
  /** Fastighetshjälpens inlärda vikter (liten JSON, inga personuppgifter). */
  aiState?: import('../utils/aiMotor.ts').AiLearnedState;
  setup?: SetupConfig;
  bugReports?: import('../utils/bugReport.ts').BugReport[];
  bugReportSettings?: import('../utils/bugReport.ts').BugReportSettings;
  /** Underhållsläge: admin slår på/schemalägger, icke-admin ser underhållssida. */
  maintenance?: import('../utils/maintenance.ts').MaintenanceConfig;
  updatedAt?: string;
}

export type PropertyDocKind =
  | 'Hyresavtal'
  | 'Hyresunderlag'
  | 'Gränsdragningslista'
  | 'Ritning'
  | 'Driftinstruktion'
  | 'Besiktningsprotokoll'
  | 'Funktionsprogram'
  | 'Serviceavtal'
  | 'Garanti'
  | 'Övrigt';

export type PropertyDocLevel = 'Förvaltning' | 'Lokal' | 'Rum' | 'Dörr';

export interface PropertyDocHistoryItem {
  date: string;
  text: string;
}

export interface PropertyDoc {
  id: string;
  propertyId: string;
  /** Optional business on the same property. */
  occupancyId?: string;
  title: string;
  kind: PropertyDocKind;
  level: PropertyDocLevel;
  version: string;
  link?: string;
  fileId?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: number;
  /** SHA-256 för dubblettkontroll av batchimport. Originalfilen lagras inte. */
  batchSourceDigest?: string;
  validFrom?: string;
  validTo?: string;
  note?: string;
  extractedText?: string;
  current: boolean;
  archived: boolean;
  to3d?: boolean;
  createdAt: string;
  createdBy: string;
  attachmentType?: 'link' | 'embedded';
  blobId?: string;
  fieldTs?: Record<string, string>;
  history: PropertyDocHistoryItem[];
}

export type PermissionLevel = 'none' | 'read' | 'edit';

export type PermissionModuleKey =
  | 'dashboard'
  | 'news'
  | 'workorders'
  | 'orders'
  | 'properties'
  | 'passage'
  | 'map'
  | 'projects'
  | 'annual'
  | 'economy'
  | 'm365'
  | 'importExport'
  | 'users';

export type RoleKey =
  | 'admin'
  | 'coordinator'
  | 'pm'
  | 'finance'
  | 'field'
  | 'janitor'
  | 'care_staff'
  | 'manager'
  | 'dispatcher'
  | 'viewer';

export type DashboardProfile = 'field' | 'coordinator' | 'manager' | 'dispatcher';

export interface UserDashPrefs {
  v?: number;
  order: string[];
  hidden: string[];
  sizes?: Record<string, DashboardWidgetSize>;
  columns?: Partial<Record<string, 'left' | 'right'>>;
  quickTiles?: string[];
}

export interface UserSavedChart {
  id: string;
  name: string;
  metric: string;
  groupBy: string;
  kind: string;
}

/** Approved public organisation contact, scoped to a property owner. */
export interface PublicRoleContact {
  ownerId: string;
  email: string;
  source: string;
}

export interface UserProfile {
  focus?: string;
  duties?: string;
  photo?: string;
  tourDone?: string;
  tried?: boolean;
  acted?: boolean;
  welcomeOff?: boolean;
  appearance?: AppearanceConfig;
  viewModes?: Record<string, string>;
  tableColOrders?: Record<string, string[]>;
  agreementListHiddenColumns?: string[];
  propertyListHiddenColumns?: string[];
  preferredStartView?: UserStartView | '';
  woVisibleCols?: Partial<Record<'caseNo' | 'assigned' | 'dueDate' | 'cost' | 'room', boolean>>;
  dashPrefs?: UserDashPrefs;
  publicRoleContacts?: PublicRoleContact[];
  savedCharts?: UserSavedChart[];
  /** Egna sparade vyer i ärendelistan. */
  woSavedViews?: WoSavedView[];
}

export interface WoSavedView {
  id: string;
  name: string;
  subTab: 'list' | 'assignments';
  scope: 'all' | 'open' | 'prio1' | 'late' | 'landlord' | 'fastighet';
  assignee: string;
  propertyId: string;
  search: string;
  /** Färdig vy som den egna vyn bygger på (t.ex. builtin:new). */
  builtin?: string;
}

export type UserProfileUpdate = Omit<Partial<UserProfile>, 'viewModes' | 'tableColOrders'> & {
  tour?: boolean;
  title?: string;
  phone?: string;
  viewModes?: Record<string, string | null>;
  tableColOrders?: Record<string, string[] | null>;
};

export const USER_START_VIEWS = ['dashboard', 'properties', 'workorders', 'projects', 'economy', 'passageInventory', 'lbp', 'reuse', 'guides'] as const;
export type UserStartView = (typeof USER_START_VIEWS)[number];

export function isUserStartView(value: unknown): value is UserStartView {
  return typeof value === 'string' && (USER_START_VIEWS as readonly string[]).includes(value);
}

export interface AppUser {
  id: string;
  name: string;
  username?: string;
  initials: string;
  title: string;
  email: string;
  phone?: string;
  role: RoleKey;
  dashboard?: DashboardProfile | '';
  startView?: UserStartView | '';
  perms?: Partial<Record<PermissionModuleKey, PermissionLevel>>;
  profile?: UserProfile;
  active: boolean;
  mustChangePassword?: boolean;
  hasCredential?: boolean;
  passwordSalt?: string;
  passwordHash?: string;
  createdAt: string;
}

export interface TodoSubtask {
  id: string;
  text: string;
  done: boolean;
}

export type TodoRepeatRule = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface TodoImageAttachment {
  id: string;
  name: string;
  dataUrl: string;
  addedAt?: string;
}

export interface TodoItem {
  id: string;
  text: string;
  title?: string;
  notes?: string;
  done: boolean;
  doneAt?: string | null;
  dueDate?: string;
  dueTime?: string;
  objectNo?: string;
  category?: 'github' | 'drift' | 'behörighet' | 'allmänt' | string;
  important?: boolean;
  myDayDate?: string | null;
  repeat?: TodoRepeatRule;
  subtasks?: TodoSubtask[];
  images?: TodoImageAttachment[];
  reminderAt?: string | null;
  reminderDismissedAt?: string | null;
  reminderSourceKey?: string;
  createdAt: string;
  createdBy?: string;
  updatedAt?: string;
  updatedBy?: string;
  ownerUserId?: string;
}

export interface NewsItem {
  id: string;
  title: string;
  text: string;
  pinned: boolean;
  until?: string;
  audience: RoleKey[];
  date: string;
  author: string;
  edited?: string;
  linkTarget?: string;
  linkLabel?: string;
}

/** Endast planerad frånvaro i planeringssyfte — aldrig sjukdom/VAB (GDPR Art. 9). Raderas efter återkomst. */
export type AbsenceType = 'Semester' | 'Tjänstledig' | 'Längre frånvaro';

export interface AbsenceRecord {
  id: string;
  user: string;
  type: AbsenceType;
  from: string;
  to: string;
  note?: string;
  partDay?: boolean;
  createdBy: string;
  createdAt: string;
  history: Array<{ date: string; text: string }>;
}

export interface AppNotification {
  id: string;
  to: string;
  text: string;
  kind?: string;
  by?: string;
  date: string;
  read: boolean;
  ref?: { type: string; id: string };
  /** Stabil nyckel för att undvika dubbletter utan att förstöra navigerings-ref. */
  dedupeKey?: string;
}

export interface PropertyLogEntry {
  id: string;
  propertyId: string;
  date: string;
  time: string;
  by: string;
  text: string;
}

export type OutcomeKind = 'invest' | 'drift' | 'capital';

export interface OutcomePeriod {
  period: string;
  month: number;
  kind: OutcomeKind;
  sek: number;
}

export interface OutcomeRow {
  id?: string;
  kind: 'drift' | 'invest';
  konto: string;
  kstl: string;
  vht: string;
  obj: string;
  proj: string;
  verNr: string;
  date: string;
  sek: number;
  supplier: string;
  text: string;
  radtext: string;
  link?: string;
}

export interface OutcomeData {
  year: number;
  source?: 'excel' | 'manual';
  period: string;
  month: number;
  importedAt: string;
  importedBy: string;
  fileName: string;
  detail: { drift: string; invest: string };
  budget: {
    investSek?: number;
    capitalSek?: number;
    driftSek?: number;
    driftExtraSek?: number;
    driftTotalSek?: number;
  };
  periods: OutcomePeriod[];
  previous: Array<{ year: number; periods: OutcomePeriod[] }>;
  names: {
    konto: Record<string, string>;
    vht: Record<string, string>;
    obj: Record<string, string>;
  };
  rows: OutcomeRow[];
}

export interface RelationalImportReport {
  dryRun?: boolean;
  rows: number;
  created: {
    lokaler: number;
    passagesystem: number;
    larm_och_sakerhet: number;
    dokument: number;
    arenden: number;
    leverantorer: number;
  };
  updated: {
    lokaler: number;
    passagesystem: number;
    larm_och_sakerhet: number;
    dokument: number;
    arenden: number;
    leverantorer: number;
  };
  emptyKept: number;
  older: string[];
  dropped: string[];
  tempIds: string[];
  warnings: string[];
  skipped: string[];
  actions: string[];
}

export interface MasterExcelImportReport {
  dryRun: boolean;
  rowsProcessed: number;
  propertiesCreated: number;
  propertiesUpdated: number;
  occupanciesCreated: number;
  occupanciesUpdated: number;
  installationsCreated: number;
  installationsUpdated: number;
  boundariesCreated: number;
  suppliersCreated: number;
  autoAssignedObjectNos: string[];
  conflictsResolved: string[];
  warnings: string[];
}

export type AuthMode = 'vault' | 'express' | 'demo' | 'standalone';

export type GateStep =
  | 'checking'
  | 'choose-db'
  | 'needs-permission'
  | 'login'
  | 'express-bootstrap';

export interface VaultKeySlot {
  id: string; // SHA-256 hex of `${fileSalt}:${usernameLower}`
  salt: string; // Base64 salt for PBKDF2-SHA256
  iv: string; // Base64 AES-GCM IV wrapping data key
  nyckel: string; // Base64 AES-GCM wrapped 256-bit data key
}

export interface VaultSnapshotEntry {
  id: string;
  at: string;
  reason: string;
  bundle: BackupBundle;
}

export interface OmniVaultFile {
  format: 'omni-databas';
  version: number; // 2 = okrypterad läsbar JSON, 1 = äldre krypterad fil (bakåtkompatibel inläsning)
  krypterad?: boolean;
  sparad: string;
  data: BackupBundle | string;
  backups?: VaultSnapshotEntry[];
  // Äldre v1-fält (endast vid inläsning av tidigare krypterad fil)
  salt?: string;
  kdf?: {
    alg: 'PBKDF2-SHA256';
    iter: number;
  };
  nycklar?: VaultKeySlot[];
  iv?: string;
}

export type WorkspaceAttachmentScope = 'workorder' | 'project' | 'property';
export type AttachmentStorageType = 'link' | 'embedded';

export interface WorkspaceAttachmentVersion {
  version: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  uploadedAt: string;
  uploadedBy: string;
  type?: AttachmentStorageType;
  url?: string;
  blobId?: string;
  dataUrl?: string;
  notes?: string;
}

export interface WorkspaceAttachment {
  id: string;
  scope: WorkspaceAttachmentScope;
  parentId: string;
  /** Optional secondary project relation for documents linked to a property. */
  projectId?: string;
  technicalArea?: string;
  folderPath: string;
  isFolder: boolean;
  title: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  version: string;
  versions: WorkspaceAttachmentVersion[];
  /** Standard: "link" för tunga filer/länkar, "embedded" för små offline-filer i IndexedDB. */
  type?: AttachmentStorageType;
  /** 'linked' = länkad på plats i befintlig OneDrive-mapp utan kopiering; 'managed' = lagrad under data/attachments/. */
  linkMode?: 'managed' | 'linked';
  registryFileId?: string;
  categoryFolder?: string;
  relativePath?: string;
  url?: string;
  blobId?: string;
  dataUrl?: string;
  templateType?: string;
  uploadedBy: string;
  uploadedAt: string;
  notes?: string;
}

// --- Register: kontroller/underhåll, avtal & garantier, avskrivningsklasser ---

export type MaintenanceType =
  | 'Kontroll / besiktning'
  | 'Service'
  | 'Reparation'
  | 'Uppgradering'
  | 'Utbyte'
  | 'Konfigurationsändring'
  | 'SBA-rond'
  | 'Brandlarmstest'
  | 'Nödbelysningstest'
  | 'OVK'
  | 'Elrevision'
  | 'Hissbesiktning';

export type MaintenanceResult = 'Godkänd' | 'Anmärkning' | 'Underkänd';

/** Utförd eller planerad kontroll, service eller reparation på en inventarie eller lokal. */
export interface MaintenanceRecord {
  id: string;
  propertyId: string;
  installationId?: string;
  type: MaintenanceType;
  name: string;
  startDate: string;
  expectedCompletionDate?: string;
  completedAt?: string;
  completedBy?: string;
  responsible?: string;
  supplierId?: string;
  supplier?: string;
  cost?: number;
  /** Arbetet täcks av garanti. */
  isWarranty?: boolean;
  result?: MaintenanceResult;
  notes?: string;
  workOrderId?: string;
  createdAt: string;
  createdBy?: string;
  updatedAt?: string;
}

export type ContractType =
  | 'Hyresavtal'
  | 'Serviceavtal'
  | 'Underhållsavtal'
  | 'Garanti'
  | 'Leveransavtal'
  | 'Övrigt';

/** Avtal eller garanti kopplat till lokaler, inventarier och leverantör. */
export interface ContractRecord {
  id: string;
  type: ContractType;
  title: string;
  contractNumber?: string;
  supplierId?: string;
  counterparty?: string;
  propertyIds: string[];
  installationIds?: string[];
  startDate?: string;
  /** Avtalets slutdatum. */
  endDate?: string;
  /** Datum då avtalet sagts upp (om det sagts upp). */
  terminationDate?: string;
  noticePeriodMonths?: number;
  autoRenew?: boolean;
  /** Opt-in påminnelse i appen (avstängd som standard på automatiskt förlängda hyresavtal). */
  reminderEnabled?: boolean;
  /** Valfritt påminnelsedatum (YYYY-MM-DD) när reminderEnabled är true. */
  reminderDate?: string;
  annualCost?: number;
  purchaseOrder?: string;
  responsible?: string;
  notes?: string;
  /** Källa vid migrering, t.ex. "installation:ins-1:service". */
  migratedFrom?: string;
  createdAt: string;
  updatedAt?: string;
  updatedBy?: string;
}

export type DepreciationMethod = 'linear' | 'half_1' | 'half_2' | 'diminish';

/** Avskrivningsklass (ekonomisk livslängd och restvärde), kopplad till kategorier. */
export interface DepreciationClass {
  id: string;
  name: string;
  months: number;
  /** Restvärde: belopp i kr, eller procent av inköpspriset om minimumIsPercent. */
  minimumValue?: number;
  minimumIsPercent?: boolean;
  categories: InstallationKind[];
  createdAt: string;
}

export type SparePartCategory =
  | 'El & Belysning'
  | 'Ventilation & Filter'
  | 'Passage & Lås'
  | 'IT & Nätverk'
  | 'VVS & Sanitet'
  | 'Brandskydd'
  | 'Övrigt';

/** Reservdel eller förbrukningsmaterial i lager (jfr MaintainX/UpKeep Parts Inventory). */
export interface SparePart {
  id: string;
  name: string;
  sku?: string;
  category: SparePartCategory;
  unit: string; // t.ex. "st", "paket", "meter", "rulle"
  quantity: number;
  minQuantity: number;
  unitCostSek: number;
  location?: string; // t.ex. "Förråd Källare Hylla B2"
  propertyId?: string;
  supplierId?: string;
  supplierName?: string;
  notes?: string;
  createdAt: string;
  updatedAt?: string;
}

/** Byggdel/installation i komponentregistret (underhållsplanering). */
export type PropertyComponentKind =
  | 'Tak'
  | 'Fasad'
  | 'Fönster'
  | 'Hiss'
  | 'Ventilation'
  | 'Värmesystem'
  | 'Stammar (VVS)'
  | 'Elinstallation'
  | 'Brandlarm'
  | 'Övrigt';

/** Skick 1–5: 1 = mycket dåligt/akut, 5 = mycket gott. */
export type ComponentCondition = 1 | 2 | 3 | 4 | 5;

export interface PropertyComponentHistoryItem {
  date: string;
  text: string;
  by?: string;
  /** Installationsår före utbyte/renovering, för spårbarhet. */
  previousInstallationYear?: number;
}

/**
 * Komponent i komponentregistret. Åtgärdsår i underhållsplanen räknas fram
 * som installationYear + lifespanYears; replacementCostSek är en
 * schablonkostnad (SEK) som användaren själv matar in.
 */
export interface PropertyComponent {
  id: string;
  propertyId: string;
  /** Valfri koppling till verksamhet/lokaldel i fastigheten. */
  occupancyId?: string;
  name: string;
  kind: PropertyComponentKind;
  /** Placering, t.ex. "Hus A, trapphus 2" eller "Tak, norra flygeln". */
  location?: string;
  installationYear: number;
  /** Förväntad teknisk livslängd i år. */
  lifespanYears: number;
  /** Schablonkostnad för utbyte/renovering (SEK). */
  replacementCostSek: number;
  condition: ComponentCondition;
  notes?: string;
  history?: PropertyComponentHistoryItem[];
  createdAt: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface RegisterCollections {
  maintenances: MaintenanceRecord[];
  contracts: ContractRecord[];
  depreciationClasses: DepreciationClass[];
  spareParts: SparePart[];
  components: PropertyComponent[];
}

export type RegisterKind = keyof RegisterCollections;

export interface SavedImportFile {
  id: string;
  fileName: string;
  format: 'csv' | 'xlsx' | 'json';
  fileSizeBytes: number;
  createdAt: string;
  createdBy: string;
  headers: string[];
  rows: string[][];
  rowCount: number;
  jsonKind?: 'table' | 'relational' | 'backup';
  jsonPayload?: unknown;
  lastImportedAt?: string | null;
  lastImportType?: string | null;
}

export interface BackupBundle {
  version: number;
  exportedAt: string;
  app: string;
  counts: Record<string, number>;
  data: {
    properties?: Property[];
    projects?: Project[];
    tasks?: ProjectTask[];
    documents?: ProjectDocument[];
    meetings?: ProjectMeeting[];
    templates?: ProjectTemplate[];
    workorders?: WorkOrder[];
    installations?: Installation[];
    passageInventory?: PassageAlarmInventoryItem[];
    equipment?: EquipmentItem[];
    boundaries?: BoundaryRule[];
    keys?: KeyRecord[];
    occupancies?: Occupancy[];
    suppliers?: Supplier[];
    propertyOwners?: PropertyOwner[];
    propertyManagers?: PropertyManager[];
    checklistTemplates?: ProjectChecklistTemplate[];
    purchases?: PurchaseItem[];
    budgets?: AnnualBudget[];
    plannedActions?: PlannedAction[];
    propDocs?: PropertyDoc[];
    attachments?: WorkspaceAttachment[];
    users?: AppUser[];
    todos?: TodoItem[];
    news?: NewsItem[];
    absences?: AbsenceRecord[];
    notifications?: AppNotification[];
    propertyLogs?: PropertyLogEntry[];
    outcome?: Record<number, OutcomeData>;
    moduleConfig?: ModuleConfig;
    registers?: Partial<RegisterCollections>;
    depreciationMethod?: DepreciationMethod;
    importFiles?: SavedImportFile[];
  };
}



