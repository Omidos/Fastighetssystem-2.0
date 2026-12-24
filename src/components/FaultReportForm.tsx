import { IconActionButton } from './IconActionButton';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  Building2,
  Calendar,
  FileText,
  UserCheck,
  Save,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  Info,
  Paperclip,
  ArrowLeft,
  X,
  Download,
  Image as ImageIcon,
  FileCode,
  Loader2,
  Camera,
  Copy,
  ExternalLink,
  Link2,
} from 'lucide-react';
import type { Occupancy, Property, WorkOrder } from '../types/index.ts';
import { occupancyCostCenters, propertyCostCenters } from '../utils/lokalModel.ts';
import { compressImageForUpload } from '../utils/imageCompress.ts';
import { SYSTEM_TODAY } from '../utils/formatters.ts';
import {
  buildChecklistRecord,
  checklistSummaryLines,
  isChecklistComplete,
  resolveChecklistTemplate,
  templatesForCategory,
  type FirstLineAnswer,
  type FirstLineChecklistRecord,
} from '../utils/firstLineChecklists.ts';

/**
 * Exempelkommunens officiella logotyp i högupplöst SVG
 * - Mörkgrönt 'M' (#00703C)
 * - Heraldiskt stadsvapen med rött griphuvud (#D3222A), guldkrona (#F5C211) och silver/vit sköld & hjälm
 * - Mörkgrå text 'Exempelkommunen' (#2D3748) undertill
 */
export const ExempelStadLogo: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`inline-flex flex-col items-center select-none ${className}`} aria-label="Exempelkommunen">
    <svg
      viewBox="0 0 180 148"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="h-16 sm:h-[72px] w-auto"
      aria-hidden="true"
    >
      {/* Vänster stapel i det gröna M:et */}
      <path d="M8 32L56 60V136H8V32Z" fill="#00703C" />
      {/* Höger stapel i det gröna M:et */}
      <path d="M172 32L124 60V136H172V32Z" fill="#00703C" />

      {/* Hjälmprydnad: Plymer i vitt/silver och rött (#D3222A) */}
      <g stroke="#334155" strokeWidth="1.5" strokeLinejoin="round">
        <path d="M84 22C78 14 70 15 69 21C68 26 74 28 78 25" fill="#D3222A" />
        <path d="M98 22C105 14 113 16 113 22C113 27 107 28 103 25" fill="#DCE1E5" />
        <path d="M86 21C81 11 72 9 71 16C70 21 76 23 81 22" fill="#DCE1E5" />
        <path d="M90 20C87 9 79 4 79 10C79 14 83 18 87 20" fill="#D3222A" />
        <path d="M93 20C95 9 103 5 103 11C103 15 99 18 95 20" fill="#DCE1E5" />
        <path d="M96 21C102 12 111 11 111 17C111 22 105 23 100 22" fill="#D3222A" />
        <path d="M79 22L99 27L97 33L77 28L79 22Z" fill="#DCE1E5" />
        <path d="M84 23.3L82.5 29.3M90 24.8L88.5 30.8M95 26L93.5 32" stroke="#334155" strokeWidth="1.3" />
      </g>

      {/* Hjälmtäcke i rött (#D3222A) och silver/vitt (#DCE1E5) */}
      <g stroke="#334155" strokeWidth="1.5" strokeLinejoin="round">
        <path
          d="M106 54C116 44 132 45 137 52C140 56 135 59 130 57C134 61 139 62 141 66C142 70 136 72 131 68C128 65 126 60 120 58C114 56 108 60 105 64"
          fill="#DCE1E5"
        />
        <path
          d="M126 64C122 69 124 76 130 76C134 76 136 72 133 70C131 72 128 71 129 67"
          fill="#D3222A"
        />
        <path
          d="M95 62C102 58 108 51 110 55C112 59 109 63 113 64C117 65 117 70 112 72C108 73 104 71 102 74C106 78 113 82 119 82C122 82 120 87 115 88C118 90 122 92 121 95C120 98 113 96 109 92C109 96 107 99 104 97C101 94 101 87 98 81"
          fill="#D3222A"
        />
        <path
          d="M118 89C127 84 140 85 147 93C152 99 151 107 146 109C144 104 143 99 138 97C141 101 140 106 136 106C133 106 133 101 131 98C128 95 123 95 120 96"
          fill="#DCE1E5"
        />
        <path
          d="M148 104C151 110 147 118 140 119C135 120 132 116 135 113C137 112 139 114 141 113C143 111 143 107 145 105"
          fill="#D3222A"
        />
      </g>

      {/* Tornérhjälm i silver/ljusgrått */}
      <g stroke="#334155" strokeWidth="1.5" strokeLinejoin="round">
        <path
          d="M74 52C68 57 62 63 60 69C60 72 66 72 74 69L84 65L94 74C86 78 78 81 74 85C72 88 76 90 82 87C88 84 95 81 101 79C101 73 96 63 89 56L74 52Z"
          fill="#DCE1E5"
        />
        <path d="M61 68C67 68 74 65 80 62" stroke="#334155" strokeWidth="1.7" />
      </g>

      {/* Övre krönt griphuvud (hjälmprydnad) */}
      <g stroke="#334155" strokeWidth="1.5" strokeLinejoin="round">
        <path
          d="M71 36C68 38 68 41 68 42C61 42 57 45 58 50C59 52 61 52 62 50C64 49 67 49 71 50C67 51 66 53 69 54C73 55 77 54 81 55C78 58 79 62 82 62C84 62 85 59 86 58C86 62 88 66 91 66C93 66 94 62 94 60C96 64 99 66 101 65C103 63 101 59 99 57C103 58 106 57 106 55C106 53 102 51 99 50C103 49 105 47 104 45C103 44 100 44 97 44C101 42 104 40 105 38C101 38 97 39 94 40L71 36Z"
          fill="#D3222A"
        />
        <ellipse cx="73" cy="43.5" rx="2.3" ry="1.4" fill="#FFFFFF" stroke="none" />
        <circle cx="72.5" cy="43.5" r="1" fill="#334155" stroke="none" />
        <path
          d="M69 36L64 27L71 30L75 23L80 29L86 22L91 29L97 24L100 31L107 28L102 38L69 36Z"
          fill="#F5C211"
        />
        <path d="M68.5 36.5L101.5 39.5L100.5 42.5L67.5 39.5L68.5 36.5Z" fill="#F5C211" />
      </g>

      {/* Nedre vapensköld */}
      <g>
        <path
          d="M89 80L121 114C127 121 124 132 114 136C106 139 98 143 90 144C82 144 75 139 69 131L46 103L89 80Z"
          fill="#DCE1E5"
          stroke="#334155"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <g stroke="#334155" strokeWidth="1.35" strokeLinejoin="round">
          <path
            d="M73 104C70 106 70 108 70 109C64 109 61 112 62 117C63 119 65 118 66 117C68 116 70 116 73 117C70 118 69 120 72 121C74 121 76 121 78 121C74 123 72 126 73 129C74 131 76 130 77 128C77 132 79 135 82 135C84 135 85 131 85 129C87 133 90 136 92 135C94 134 93 130 92 128C95 131 98 133 100 131C101 130 99 127 98 125C102 126 105 126 106 124C106 122 103 120 100 119C105 119 109 118 110 116C109 115 105 114 102 114C105 112 108 110 108 108C104 108 100 109 97 110L73 104Z"
            fill="#D3222A"
          />
          <ellipse cx="75.5" cy="111" rx="2" ry="1.2" fill="#FFFFFF" stroke="none" />
          <circle cx="75" cy="111" r="0.9" fill="#334155" stroke="none" />
          <path
            d="M72 104L68 96L74 99L78 93L82 98L88 92L92 98L97 94L99 100L105 98L100 107L72 104Z"
            fill="#F5C211"
          />
          <path d="M71.5 104.5L99.5 108L98.5 110.5L70.5 107L71.5 104.5Z" fill="#F5C211" />
        </g>
      </g>
    </svg>
    <span className="text-[19px] sm:text-[21px] font-bold tracking-tight text-[#2D3748] leading-none mt-1">
      Exempelkommunen
    </span>
  </div>
);

/**
 * Rådata från Exempelkommunens verksamhets- och fastighetsregister:
 * Objeknummer;Benämning;Verksamhet;Adress;Fastighetsägare
 */
const RAW_OBJECT_DATA = ``;

interface ObjectRecord {
  objNr: string;
  benamning: string;
  verksamhet: string;
  adress: string;
  fastighetsagare: string;
  propertyId?: string;
  occupancyId?: string;
}

const STATIC_OBJECT_RECORDS: ObjectRecord[] = RAW_OBJECT_DATA.trim()
  .split('\n')
  .map((line): ObjectRecord | null => {
    const parts = line.split(';').map((p) => p.trim());
    if (parts.length < 4) return null;
    const objNr = parts[0];
    const benamning = parts[1];
    const fastighetsagare = parts.length > 4 ? parts[parts.length - 1] : '';
    const adress = parts.length > 4 ? parts[parts.length - 2] : parts[3];
    const verksamhet =
      parts.length > 5 ? parts.slice(2, parts.length - 2).join('; ') : parts[2];
    if (!adress) return null;
    return { objNr, benamning, verksamhet, adress, fastighetsagare };
  })
  .filter((r): r is ObjectRecord => r !== null);

const VANINGSPLAN_OPTIONS = [
  { value: 'Källare', label: 'Källare' },
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
  { value: '5', label: '5' },
];

const DEFAULT_KOSTNADSSTALLE_OPTIONS = [
  { value: '10420 - Fastighetsdrift', label: '10420 - Fastighetsdrift' },
  { value: '21500 - Skolområde Centrum', label: '21500 - Skolområde Centrum' },
  { value: '30810 - Omsorg Väster', label: '30810 - Omsorg Väster' },
  { value: '41200 - Förvaltning gemensamt', label: '41200 - Förvaltning gemensamt' },
];

export const FELKATEGORI_OPTIONS = [
  { value: '1. Ej vald', label: '1. Ej vald' },
  { value: '2. Passage / Larm', label: '2. Passage / Larm' },
  { value: '3. Vitvaror', label: '3. Vitvaror' },
  { value: '4. Bygg / Fastighet', label: '4. Bygg / Fastighet' },
  { value: '5. VVS / Ventilation / El', label: '5. VVS / Ventilation / El' },
];

export interface ExempelFaultAttachment {
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  dataUrl: string;
}

export interface ExempelFaultFormValues {
  adress: string;
  verksamhet: string;
  vaningsplan: string;
  portkod: string;
  handelsedatum: string;
  kostnadsstalle: string;
  customKostnadsstalle: string;
  lokalRumsnr: string;
  beskrivning: string;
  felkategori: string;
  aNummer: string;
  namn: string;
  epost: string;
  telefonnr: string;
  altKontaktperson: string;
  altEpost: string;
  altTelefonnr: string;
}

export interface ExempelFaultSubmissionPayload {
  values: ExempelFaultFormValues;
  resolvedKostnadsstalle: string;
  propertyId?: string;
  occupancyId?: string;
  faultCategoryLabel: string;
  title: string;
  description: string;
  reporterContact: string;
  attachments: ExempelFaultAttachment[];
  firstLineChecklist?: FirstLineChecklistRecord;
}

export interface FaultReportFormProps {
  properties?: Property[];
  occupancies?: Occupancy[];
  initialPropertyId?: string;
  embedded?: boolean;
  onExit?: () => void;
  onOpenTrackPortal?: (token: string) => void;
  onOpenWorkOrder?: (woId: string) => void;
  onSubmitReport: (payload: ExempelFaultSubmissionPayload) => Promise<WorkOrder | null>;
  onAppendFiles?: (
    workOrderId: string,
    attachments: ExempelFaultAttachment[],
    reporterName: string,
    reporterContact: string
  ) => Promise<void>;
}

interface AttachedFileItem {
  id: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  dataUrl: string;
}

function normalizeStr(s?: string | null): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function mapFelkategoriToDomain(felkategori: string): string {
  const cleaned = felkategori.replace(/^\d+\.\s*/, '').trim();
  if (cleaned === 'Passage / Larm') return 'Lås & Passage';
  if (cleaned === 'Vitvaror') return 'Kök & Vitvaror';
  if (cleaned === 'Bygg / Fastighet') return 'Bygg & Inredning';
  if (cleaned === 'VVS / Ventilation / El') return 'VVS & El';
  return cleaned || 'Övrigt';
}

function safePdfText(input?: string | null): string {
  if (!input) return '';
  return String(input)
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, ' | ');
}

async function fileToAttachment(file: File): Promise<AttachedFileItem> {
  if (file.type.startsWith('image/')) {
    const compressed = await compressImageForUpload(file);
    return {
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      fileName: compressed.fileName,
      mimeType: compressed.mimeType,
      fileSizeBytes: compressed.fileSizeBytes,
      dataUrl: compressed.dataUrl,
    };
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error(`Kunde inte läsa filen ${file.name}`));
    reader.readAsDataURL(file);
  });
  return {
    id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    fileSizeBytes: file.size,
    dataUrl,
  };
}

export function validateExempelFaultForm(formData: ExempelFaultFormValues): Record<string, string> {
  const newErrors: Record<string, string> = {};

  if (!formData.adress.trim()) {
    newErrors.adress = 'Obligatoriskt fält';
  }
  if (!formData.verksamhet || formData.verksamhet === '-') {
    newErrors.verksamhet = 'Obligatoriskt fält';
  }
  if (!formData.vaningsplan.trim()) {
    newErrors.vaningsplan = 'Obligatoriskt fält';
  }
  if (!formData.portkod.trim()) {
    newErrors.portkod = 'Obligatoriskt fält (skriv 0000 om portkod ej finns)';
  }
  if (!formData.handelsedatum.trim()) {
    newErrors.handelsedatum = 'Obligatoriskt fält';
  }
  if (!formData.kostnadsstalle || formData.kostnadsstalle === '-') {
    newErrors.kostnadsstalle = 'Obligatoriskt fält';
  } else if (
    formData.kostnadsstalle === '__CUSTOM__' &&
    !formData.customKostnadsstalle.trim()
  ) {
    newErrors.customKostnadsstalle = 'Ange eget kostnadsställe';
  }
  if (!formData.lokalRumsnr.trim()) {
    newErrors.lokalRumsnr = 'Obligatoriskt fält';
  }
  if (!formData.beskrivning.trim()) {
    newErrors.beskrivning = 'Obligatoriskt fält';
  }
  if (!formData.felkategori || formData.felkategori === '1. Ej vald') {
    newErrors.felkategori = 'Obligatoriskt fält';
  }
  if (
    formData.felkategori === '3. Vitvaror' &&
    formData.aNummer.trim() &&
    !/^\d{6}$/.test(formData.aNummer.trim())
  ) {
    newErrors.aNummer = 'A-nummer ska bestå av 6 siffror';
  }
  if (!formData.namn.trim()) {
    newErrors.namn = 'Obligatoriskt fält';
  }
  if (!formData.epost.trim()) {
    newErrors.epost = 'Obligatoriskt fält';
  } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.epost)) {
    newErrors.epost = 'Ange en giltig e-postadress';
  }
  if (!formData.telefonnr.trim()) {
    newErrors.telefonnr = 'Obligatoriskt fält';
  }

  return newErrors;
}

const EMPTY_PROPERTIES: Property[] = [];
const EMPTY_OCCUPANCIES: Occupancy[] = [];

export const FaultReportForm: React.FC<FaultReportFormProps> = ({
  properties = EMPTY_PROPERTIES,
  occupancies = EMPTY_OCCUPANCIES,
  initialPropertyId = '',
  embedded = false,
  onExit,
  onOpenTrackPortal,
  onOpenWorkOrder,
  onSubmitReport,
  onAppendFiles,
}) => {
  const exportContainerRef = useRef<HTMLDivElement | null>(null);
  const [exportingType, setExportingType] = useState<'png' | 'pdf' | 'html' | null>(null);
  const [exportNotice, setExportNotice] = useState('');
  const [copiedTrackLink, setCopiedTrackLink] = useState(false);

  const defaultDate = SYSTEM_TODAY || new Date().toISOString().slice(0, 10);

  const createEmptyForm = (): ExempelFaultFormValues => ({
    adress: '',
    verksamhet: '-',
    vaningsplan: '1',
    portkod: '',
    handelsedatum: defaultDate,
    kostnadsstalle: '-',
    customKostnadsstalle: '',
    lokalRumsnr: '',
    beskrivning: '',
    felkategori: '1. Ej vald',
    aNummer: '',
    namn: '',
    epost: '',
    telefonnr: '',
    altKontaktperson: '',
    altEpost: '',
    altTelefonnr: '',
  });

  const [formData, setFormData] = useState<ExempelFaultFormValues>(createEmptyForm);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isProcessingFiles, setIsProcessingFiles] = useState(false);
  const [submittedData, setSubmittedData] = useState<
    (ExempelFaultFormValues & { files: AttachedFileItem[] }) | null
  >(null);
  const [createdWorkOrder, setCreatedWorkOrder] = useState<WorkOrder | null>(null);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [attachedFiles, setAttachedFiles] = useState<AttachedFileItem[]>([]);
  const [checklistAnswers, setChecklistAnswers] = useState<
    Record<string, FirstLineAnswer | undefined>
  >({});
  const [checklistTemplateId, setChecklistTemplateId] = useState<string>('');
  const [acuteDanger, setAcuteDanger] = useState(false);
  const [isAdressFocused, setIsAdressFocused] = useState(false);

  const activeOccupancies = useMemo(
    () => occupancies.filter((o) => !o.endDate),
    [occupancies]
  );

  // Kombinera systemets egna fastigheter/verksamheter med Exempelkommunens registerdata
  const combinedRecords = useMemo<ObjectRecord[]>(() => {
    const dynamicRecords: ObjectRecord[] = [];
    const seenKeys = new Set<string>();

    properties.forEach((prop) => {
      const addr = (prop.address || prop.name || '').trim();
      if (!addr) return;
      const propOccs = activeOccupancies.filter((o) => o.propertyId === prop.id);
      if (propOccs.length > 0) {
        propOccs.forEach((occ) => {
          const rec: ObjectRecord = {
            objNr: prop.objectNo || '',
            benamning: occ.name || prop.name,
            verksamhet: prop.facilityType || occ.name || '',
            adress: addr,
            fastighetsagare: prop.landlord || '',
            propertyId: prop.id,
            occupancyId: occ.id,
          };
          seenKeys.add(`${normalizeStr(addr)}::${normalizeStr(rec.benamning)}`);
          dynamicRecords.push(rec);
        });
      } else {
        const rec: ObjectRecord = {
          objNr: prop.objectNo || '',
          benamning: prop.name,
          verksamhet: prop.facilityType || '',
          adress: addr,
          fastighetsagare: prop.landlord || '',
          propertyId: prop.id,
        };
        seenKeys.add(`${normalizeStr(addr)}::${normalizeStr(rec.benamning)}`);
        dynamicRecords.push(rec);
      }
    });

    return dynamicRecords;
  }, [properties, activeOccupancies]);

  // Förifyll adress & verksamhet om initialPropertyId skickas in (t.ex. från QR-kod eller lokalregistret)
  useEffect(() => {
    if (!initialPropertyId || properties.length === 0) return;
    const prop = properties.find((p) => p.id === initialPropertyId);
    if (!prop) return;
    const addr = (prop.address || prop.name || '').trim();
    if (!addr) return;
    const matching = combinedRecords.filter((r) => normalizeStr(r.adress) === normalizeStr(addr));
    const names = Array.from(
      new Set(matching.map((r) => r.benamning || r.verksamhet).filter(Boolean))
    );
    setFormData((prev) => {
      const nextVerksamhet = names.length === 1 ? names[0] : prev.verksamhet;
      if (prev.adress === addr && prev.verksamhet === nextVerksamhet) return prev;
      return {
        ...prev,
        adress: addr,
        verksamhet: nextVerksamhet,
      };
    });
  }, [initialPropertyId, properties, combinedRecords]);

  // Sorterad lista med unika adresser
  const adressOptions = useMemo(() => {
    const map = new Map<string, { adress: string; benamningar: Set<string> }>();
    combinedRecords.forEach((rec) => {
      if (!map.has(rec.adress)) {
        map.set(rec.adress, { adress: rec.adress, benamningar: new Set() });
      }
      if (rec.benamning) map.get(rec.adress)!.benamningar.add(rec.benamning);
    });
    return [
      { value: '', dropdownLabel: '', selectedLabel: '' },
      ...Array.from(map.values())
        .sort((a, b) => a.adress.localeCompare(b.adress, 'sv'))
        .map((entry) => {
          const names = Array.from(entry.benamningar).join(' / ');
          return {
            value: entry.adress,
            dropdownLabel: names ? `${entry.adress} (${names})` : entry.adress,
            selectedLabel: entry.adress,
          };
        }),
    ];
  }, [combinedRecords]);

  const allVerksamhetOptions = useMemo(() => {
    const values = Array.from(
      new Set(combinedRecords.map((r) => r.benamning || r.verksamhet).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b, 'sv'));
    return [{ value: '-', label: '-' }, ...values.map((v) => ({ value: v, label: v }))];
  }, [combinedRecords]);

  const verksamhetOptionsForAddress = useMemo(() => {
    if (!formData.adress) return allVerksamhetOptions;
    const matching = combinedRecords.filter((r) => r.adress === formData.adress);
    const set = new Set(matching.map((r) => r.benamning || r.verksamhet).filter(Boolean));
    if (set.size === 0) return allVerksamhetOptions;
    const matched = Array.from(set)
      .sort((a, b) => a.localeCompare(b, 'sv'))
      .map((v) => ({ value: v, label: v }));
    return [{ value: '-', label: '-' }, ...matched];
  }, [formData.adress, combinedRecords, allVerksamhetOptions]);

  // Matcha vald adress & verksamhet mot systemets fastighet och verksamhet
  const matchedSelection = useMemo(() => {
    if (!formData.adress) return { property: undefined, occupancy: undefined };
    const matchingRecs = combinedRecords.filter((r) => r.adress === formData.adress);
    const exactRec =
      matchingRecs.find(
        (r) =>
          formData.verksamhet &&
          formData.verksamhet !== '-' &&
          normalizeStr(r.benamning || r.verksamhet) === normalizeStr(formData.verksamhet)
      ) || matchingRecs[0];

    const property =
      (exactRec?.propertyId
        ? properties.find((p) => p.id === exactRec.propertyId)
        : undefined) ||
      properties.find(
        (p) =>
          normalizeStr(p.address) === normalizeStr(formData.adress) ||
          normalizeStr(p.name) === normalizeStr(formData.adress)
      );

    const occupancy =
      (exactRec?.occupancyId
        ? activeOccupancies.find((o) => o.id === exactRec.occupancyId)
        : undefined) ||
      (property
        ? activeOccupancies.find(
            (o) =>
              o.propertyId === property.id &&
              formData.verksamhet !== '-' &&
              normalizeStr(o.name) === normalizeStr(formData.verksamhet)
          )
        : undefined);

    return { property, occupancy };
  }, [formData.adress, formData.verksamhet, combinedRecords, properties, activeOccupancies]);

  // Första-linjen-checklista utifrån felkategori + beskrivning
  const checklistCandidates = useMemo(
    () => templatesForCategory(formData.felkategori),
    [formData.felkategori]
  );
  const checklistTemplate = useMemo(() => {
    const override = checklistCandidates.find((t) => t.id === checklistTemplateId);
    return override ?? resolveChecklistTemplate(formData.felkategori, formData.beskrivning);
  }, [checklistCandidates, checklistTemplateId, formData.felkategori, formData.beskrivning]);
  const checklistComplete = checklistTemplate
    ? isChecklistComplete(checklistTemplate, checklistAnswers)
    : true;

  // Bygg kostnadsställelista: riktiga KSTL från vald lokal/verksamhet + Exempelkommunens standardalternativ + eget
  const kostnadsstalleOptions = useMemo(() => {
    const out: Array<{ value: string; label: string }> = [{ value: '-', label: '-' }];
    const seen = new Set<string>();

    const addOption = (value: string, label: string) => {
      const k = normalizeStr(value);
      if (!k || seen.has(k)) return;
      seen.add(k);
      out.push({ value, label });
    };

    if (matchedSelection.occupancy) {
      for (const cc of occupancyCostCenters(matchedSelection.occupancy)) {
        const lbl = cc.name ? `${cc.code} - ${cc.name}` : cc.code;
        addOption(lbl, lbl);
      }
    } else if (matchedSelection.property) {
      for (const cc of propertyCostCenters(occupancies, matchedSelection.property.id)) {
        const lbl = cc.name ? `${cc.code} - ${cc.name}` : cc.code;
        addOption(lbl, lbl);
      }
    }

    out.push({ value: '__CUSTOM__', label: 'Annat (skriv eget kostnadsställe)...' });
    return out;
  }, [matchedSelection.occupancy, matchedSelection.property, occupancies]);

  const showExportFeedback = (message: string) => {
    setExportNotice(message);
    window.setTimeout(() => {
      setExportNotice('');
    }, 3500);
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;

    if (name === 'adress') {
      const matchingRecords = combinedRecords.filter((r) => r.adress === value);
      const matchingVerksamheter = Array.from(
        new Set(matchingRecords.map((rec) => rec.benamning || rec.verksamhet).filter(Boolean))
      );

      setFormData((prev) => ({
        ...prev,
        adress: value,
        verksamhet:
          matchingVerksamheter.length === 1
            ? matchingVerksamheter[0]
            : matchingVerksamheter.includes(prev.verksamhet)
              ? prev.verksamhet
              : '-',
      }));

      setErrors((prev) => {
        const next = { ...prev };
        delete next.adress;
        if (matchingVerksamheter.length === 1) {
          delete next.verksamhet;
        }
        return next;
      });
      return;
    }

    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));

    if (errors[name]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    appendToSubmitted = false
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setIsProcessingFiles(true);
    try {
      const converted: AttachedFileItem[] = [];
      for (const file of files) {
        converted.push(await fileToAttachment(file));
      }
      setAttachedFiles((prev) => [...prev, ...converted]);

      if (appendToSubmitted && submittedData) {
        setSubmittedData((prev) =>
          prev ? { ...prev, files: [...prev.files, ...converted] } : prev
        );
        if (createdWorkOrder && onAppendFiles) {
          const contact = [submittedData.epost.trim(), submittedData.telefonnr.trim()]
            .filter(Boolean)
            .join(' · ');
          await onAppendFiles(
            createdWorkOrder.id,
            converted.map((f) => ({
              fileName: f.fileName,
              mimeType: f.mimeType,
              fileSizeBytes: f.fileSizeBytes,
              dataUrl: f.dataUrl,
            })),
            submittedData.namn.trim(),
            contact
          );
          showExportFeedback(
            converted.length === 1
              ? `Bilagan "${converted[0].fileName}" lades till i ärendet.`
              : `${converted.length} bilagor lades till i ärendet.`
          );
        }
      }
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Kunde inte bifoga filen.');
    } finally {
      setIsProcessingFiles(false);
    }
  };

  const handleRemoveFile = (indexToRemove: number) => {
    setAttachedFiles((prev) => prev.filter((_, idx) => idx !== indexToRemove));
    if (submittedData) {
      setSubmittedData((prev) =>
        prev ? { ...prev, files: prev.files.filter((_, idx) => idx !== indexToRemove) } : prev
      );
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const validationErrors = validateExempelFaultForm(formData);
    if (checklistTemplate && !acuteDanger && !checklistComplete) {
      validationErrors.checklist =
        'Besvara checklistan för första linjen — eller välj ”Akut fara — skicka direkt” om det är fara för person eller egendom.';
    }
    setErrors(validationErrors);

    if (Object.keys(validationErrors).length > 0) {
      const firstErrorField = Object.keys(validationErrors)[0];
      const el = document.getElementById(firstErrorField);
      if (el) {
        el.focus();
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      return;
    }

    const resolvedKostnadsstalle =
      formData.kostnadsstalle === '__CUSTOM__'
        ? formData.customKostnadsstalle.trim()
        : formData.kostnadsstalle;

    const categoryClean = formData.felkategori.replace(/^\d+\.\s*/, '').trim();
    const firstSentence = formData.beskrivning.trim().split(/\r?\n/)[0].slice(0, 72);
    const title = firstSentence ? `${categoryClean}: ${firstSentence}` : `${categoryClean} – ${formData.verksamhet}`;

    const metaLines = [
      `Adress: ${formData.adress}`,
      `Verksamhet: ${formData.verksamhet}`,
      `Våningsplan: ${formData.vaningsplan}`,
      `Lokal/Rumsnr: ${formData.lokalRumsnr}`,
      `Portkod: ${formData.portkod}`,
      `Händelsedatum: ${formData.handelsedatum}`,
      `Kostnadsställe: ${resolvedKostnadsstalle}`,
      `Felkategori: ${formData.felkategori}`,
      formData.aNummer.trim() ? `A-nummer (vitvara): ${formData.aNummer.trim()}` : '',
      formData.altKontaktperson.trim()
        ? `Alt. kontaktperson: ${[
            formData.altKontaktperson.trim(),
            formData.altEpost.trim(),
            formData.altTelefonnr.trim(),
          ]
            .filter(Boolean)
            .join(' · ')}`
        : '',
    ].filter(Boolean);

    const firstLineChecklist = checklistTemplate
      ? buildChecklistRecord(
          checklistTemplate,
          Object.fromEntries(
            Object.entries(checklistAnswers).filter(([, v]) => Boolean(v))
          ) as Record<string, FirstLineAnswer>,
          acuteDanger
        )
      : undefined;
    const checklistLines = firstLineChecklist ? checklistSummaryLines(firstLineChecklist) : [];
    const fullDescription = `${formData.beskrivning.trim()}\n\n---\n${[...metaLines, ...checklistLines].join('\n')}`;
    const reporterContact = [formData.epost.trim(), formData.telefonnr.trim()]
      .filter(Boolean)
      .join(' · ');

    setIsSubmitting(true);
    try {
      const created = await onSubmitReport({
        values: formData,
        resolvedKostnadsstalle,
        propertyId: matchedSelection.property?.id,
        occupancyId: matchedSelection.occupancy?.id,
        faultCategoryLabel: mapFelkategoriToDomain(formData.felkategori),
        title,
        description: fullDescription,
        reporterContact,
        firstLineChecklist,
        attachments: attachedFiles.map((f) => ({
          fileName: f.fileName,
          mimeType: f.mimeType,
          fileSizeBytes: f.fileSizeBytes,
          dataUrl: f.dataUrl,
        })),
      });

      const ref =
        created?.caseNo ||
        `MS-${new Date().getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
      setCreatedWorkOrder(created);
      setReferenceNumber(ref);
      setSubmittedData({
        ...formData,
        kostnadsstalle: resolvedKostnadsstalle,
        files: attachedFiles,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Kunde inte skicka anmälan.');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Hjälpdata för lokal PNG- och PDF-export
  const getExportSnapshot = () => {
    const src = submittedData || formData;
    const kstl =
      src.kostnadsstalle === '__CUSTOM__' ? src.customKostnadsstalle.trim() : src.kostnadsstalle;
    const files = submittedData ? submittedData.files : attachedFiles;
    return { src, kstl, files };
  };

  // Lokal PDF-export via jsPDF (helt utan extern CDN)
  const handleExportPdf = () => {
    if (exportingType) return;
    setExportingType('pdf');
    try {
      const { src, kstl, files } = getExportSnapshot();
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

      // Exempelkommunen grön topprand & rubrikbanner
      doc.setFillColor(0, 112, 60);
      doc.rect(0, 0, 210, 5, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(0, 112, 60);
      doc.text('Exempelkommunen', 14, 15);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        safePdfText(referenceNumber ? `Ärendenummer: ${referenceNumber}` : `Datum: ${src.handelsedatum || defaultDate}`),
        196,
        15,
        { align: 'right' }
      );

      doc.setFillColor(0, 112, 60);
      doc.roundedRect(14, 20, 182, 16, 2, 2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(16);
      doc.setTextColor(255, 255, 255);
      doc.text('Beställa, felanmäla', 20, 30.5);

      let y = 44;

      const drawSection = (heading: string, rows: Array<[string, string]>) => {
        if (y > 250) {
          doc.addPage();
          y = 18;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(11);
        doc.setTextColor(0, 112, 60);
        doc.text(safePdfText(heading), 14, y);
        y += 2.5;
        doc.setDrawColor(203, 229, 214);
        doc.line(14, y, 196, y);
        y += 5.5;

        rows.forEach(([label, val]) => {
          const lines = doc.splitTextToSize(safePdfText(val || '-'), 128);
          const needed = Math.max(6.5, lines.length * 4.5 + 2.5);
          if (y + needed > 276) {
            doc.addPage();
            y = 18;
          }
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(8.5);
          doc.setTextColor(71, 85, 105);
          doc.text(safePdfText(label), 14, y);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(9);
          doc.setTextColor(30, 41, 59);
          doc.text(lines, 66, y);
          y += needed;
        });
        y += 4;
      };

      drawSection('Verksamhet', [
        ['Adress', src.adress || '-'],
        ['Verksamhet', src.verksamhet || '-'],
        ['Våningsplan', src.vaningsplan || '-'],
        ['Portkod', src.portkod || '-'],
        ['Händelsedatum', src.handelsedatum || '-'],
        ['Kostnadsställe', kstl || '-'],
        ['Lokal/Rumsnr', src.lokalRumsnr || '-'],
      ]);

      drawSection('Önskemål', [
        ['Felkategori', src.felkategori || '-'],
        ...(src.aNummer ? [['A-nummer', src.aNummer] as [string, string]] : []),
        ['Beskrivning', src.beskrivning || '-'],
        [
          'Bifogade filer',
          files.length > 0 ? files.map((f) => f.fileName).join(', ') : 'Inga bifogade filer',
        ],
      ]);

      drawSection('Rapportör', [
        ['Namn', src.namn || '-'],
        ['E-post', src.epost || '-'],
        ['Telefonnr', src.telefonnr || '-'],
        ...(src.altKontaktperson ? [['Alt. kontaktperson', src.altKontaktperson] as [string, string]] : []),
        ...(src.altEpost ? [['Alt. e-post', src.altEpost] as [string, string]] : []),
        ...(src.altTelefonnr ? [['Alt. telefonnr', src.altTelefonnr] as [string, string]] : []),
      ]);

      // Sidfot
      const total = doc.getNumberOfPages();
      for (let i = 1; i <= total; i++) {
        doc.setPage(i);
        doc.setDrawColor(226, 232, 240);
        doc.line(14, 282, 196, 282);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(100, 116, 139);
        doc.text('Exempelkommunen | Kontaktcenter: 040-34 10 00 | exempel.se', 14, 287);
        doc.text(`Sida ${i} av ${total}`, 196, 287, { align: 'right' });
      }

      doc.save(`exempel-stad-felanmalan-${src.handelsedatum || 'export'}.pdf`);
      showExportFeedback('PDF-dokumentet har laddats ner.');
    } catch (err) {
      console.error('Export till PDF misslyckades:', err);
      showExportFeedback('Kunde inte skapa PDF. Försök igen.');
    } finally {
      setExportingType(null);
    }
  };

  // Lokal högupplöst PNG-export via HTML5 Canvas (utan extern CDN)
  const handleExportImage = () => {
    if (exportingType) return;
    setExportingType('png');
    try {
      const { src, kstl, files } = getExportSnapshot();
      const width = 1200;
      const scale = 2;

      const sections: Array<{ title: string; rows: Array<[string, string]> }> = [
        {
          title: 'Verksamhet',
          rows: [
            ['Adress', src.adress || '-'],
            ['Verksamhet', src.verksamhet || '-'],
            ['Våningsplan', src.vaningsplan || '-'],
            ['Portkod', src.portkod || '-'],
            ['Händelsedatum', src.handelsedatum || '-'],
            ['Kostnadsställe', kstl || '-'],
            ['Lokal/Rumsnr', src.lokalRumsnr || '-'],
          ],
        },
        {
          title: 'Önskemål',
          rows: [
            ['Felkategori', src.felkategori || '-'],
            ...(src.aNummer ? [['A-nummer', src.aNummer] as [string, string]] : []),
            ['Beskrivning', src.beskrivning || '-'],
            ['Bilagor', files.length > 0 ? files.map((f) => f.fileName).join(', ') : 'Inga'],
          ],
        },
        {
          title: 'Rapportör',
          rows: [
            ['Namn', src.namn || '-'],
            ['E-post', src.epost || '-'],
            ['Telefonnr', src.telefonnr || '-'],
            ...(src.altKontaktperson
              ? [['Alt. kontaktperson', `${src.altKontaktperson} ${src.altTelefonnr || ''}`.trim()] as [string, string]]
              : []),
          ],
        },
      ];

      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas ej tillgänglig');

      const wrapText = (text: string, maxW: number): string[] => {
        const words = String(text || '-').split(/\s+/);
        const lines: string[] = [];
        let line = '';
        for (const w of words) {
          const test = line ? `${line} ${w}` : w;
          if (ctx.measureText(test).width > maxW && line) {
            lines.push(line);
            line = w;
          } else {
            line = test;
          }
        }
        if (line) lines.push(line);
        return lines.length > 0 ? lines : ['-'];
      };

      ctx.font = '400 18px system-ui, -apple-system, sans-serif';
      let totalHeight = 230;
      const measured = sections.map((sec) => {
        let h = 64;
        const rows = sec.rows.map(([lbl, val]) => {
          const lines = wrapText(val, 760);
          const rowH = Math.max(34, lines.length * 24 + 12);
          h += rowH;
          return { lbl, lines, rowH };
        });
        totalHeight += h + 28;
        return { title: sec.title, h, rows };
      });
      totalHeight += 64;

      canvas.width = width * scale;
      canvas.height = totalHeight * scale;
      ctx.scale(scale, scale);

      // Bakgrund
      ctx.fillStyle = '#F5F7F6';
      ctx.fillRect(0, 0, width, totalHeight);

      // Grön topprand
      ctx.fillStyle = '#00703C';
      ctx.fillRect(0, 0, width, 10);

      // Vit header
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 10, width, 74);
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 84);
      ctx.lineTo(width, 84);
      ctx.stroke();

      ctx.fillStyle = '#00703C';
      ctx.font = '700 26px system-ui, -apple-system, sans-serif';
      ctx.fillText('Exempelkommunen', 56, 56);

      ctx.fillStyle = '#64748B';
      ctx.font = '500 16px system-ui, -apple-system, sans-serif';
      const rightHdr = referenceNumber
        ? `Ärendenummer: ${referenceNumber}`
        : `Händelsedatum: ${src.handelsedatum || defaultDate}`;
      const rw = ctx.measureText(rightHdr).width;
      ctx.fillText(rightHdr, width - 56 - rw, 54);

      // Grön huvudbanner
      ctx.fillStyle = '#00703C';
      ctx.beginPath();
      ctx.roundRect(56, 112, width - 112, 82, 14);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 30px system-ui, -apple-system, sans-serif';
      ctx.fillText('Beställa, felanmäla', 84, 163);

      let y = 218;
      measured.forEach((sec) => {
        ctx.fillStyle = '#FFFFFF';
        ctx.strokeStyle = '#E2E8F0';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.roundRect(56, y, width - 112, sec.h, 14);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#00703C';
        ctx.font = '700 22px system-ui, -apple-system, sans-serif';
        ctx.fillText(sec.title, 84, y + 38);

        ctx.strokeStyle = '#E2E8F0';
        ctx.beginPath();
        ctx.moveTo(56, y + 54);
        ctx.lineTo(width - 56, y + 54);
        ctx.stroke();

        let ry = y + 84;
        sec.rows.forEach((row) => {
          ctx.fillStyle = '#64748B';
          ctx.font = '600 17px system-ui, -apple-system, sans-serif';
          ctx.fillText(row.lbl, 84, ry);

          ctx.fillStyle = '#334155';
          ctx.font = '400 18px system-ui, -apple-system, sans-serif';
          row.lines.forEach((ln, idx) => {
            ctx.fillText(ln, 340, ry + idx * 24);
          });
          ry += row.rowH;
        });

        y += sec.h + 24;
      });

      // Sidfot
      ctx.fillStyle = '#64748B';
      ctx.font = '500 15px system-ui, -apple-system, sans-serif';
      ctx.fillText('Exempelkommunen • Kontaktcenter: 040-34 10 00 • exempel.se', 56, totalHeight - 24);

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.download = `exempel-stad-felanmalan-${src.handelsedatum || 'export'}.png`;
      link.href = dataUrl;
      link.click();
      showExportFeedback('Bild (PNG) har laddats ner.');
    } catch (err) {
      console.error('Export till bild misslyckades:', err);
      showExportFeedback('Kunde inte skapa bildfil. Försök igen.');
    } finally {
      setExportingType(null);
    }
  };

  // Exportera som fristående HTML-fil med aktuella värden ifyllda
  const handleExportHtml = () => {
    if (!exportContainerRef.current || exportingType) return;
    setExportingType('html');
    try {
      const clone = exportContainerRef.current.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('[data-export-ignore]').forEach((el) => el.remove());

      const originalInputs = exportContainerRef.current.querySelectorAll('input, textarea, select');
      const clonedInputs = clone.querySelectorAll('input, textarea, select');

      originalInputs.forEach((origEl, index) => {
        const clonedEl = clonedInputs[index];
        if (!clonedEl) return;

        if (origEl instanceof HTMLSelectElement && clonedEl instanceof HTMLSelectElement) {
          Array.from(clonedEl.options).forEach((opt) => {
            if (opt.value === origEl.value) {
              opt.setAttribute('selected', 'selected');
            } else {
              opt.removeAttribute('selected');
            }
          });
        } else if (origEl instanceof HTMLTextAreaElement && clonedEl instanceof HTMLTextAreaElement) {
          clonedEl.textContent = origEl.value;
        } else if (origEl instanceof HTMLInputElement && clonedEl instanceof HTMLInputElement) {
          clonedEl.setAttribute('value', origEl.value);
        }
      });

      const htmlContent = `<!DOCTYPE html>
<html lang="sv">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Beställa, felanmäla - Exempelkommunen</title>
  <script src="https://cdn.tailwindcss.com"></script>
</head>
<body class="bg-[#F5F7F6] text-[#334155] font-sans antialiased">
  ${clone.innerHTML}
</body>
</html>`;

      const blob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.download = `exempel-stad-felanmalan-${formData.handelsedatum || 'export'}.html`;
      link.href = url;
      link.click();
      URL.revokeObjectURL(url);
      showExportFeedback('HTML-filen har laddats ner.');
    } catch (err) {
      console.error('Export till HTML misslyckades:', err);
      showExportFeedback('Kunde inte skapa HTML-fil.');
    } finally {
      setExportingType(null);
    }
  };

  const handleReset = () => {
    setFormData(createEmptyForm());
    setErrors({});
    setSubmitError(null);
    setSubmittedData(null);
    setCreatedWorkOrder(null);
    setReferenceNumber('');
    setAttachedFiles([]);
  };

  const getFieldClasses = (hasError: boolean) =>
    `w-full rounded-lg border bg-white px-3.5 py-2.5 text-[15px] text-[#334155] transition-all duration-150 placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 ${
      hasError
        ? 'border-[#D3222A] bg-red-50/30 focus:border-[#D3222A] focus:ring-[#D3222A]/20'
        : 'border-[#CBD5E1] hover:border-[#94A3B8] focus:border-[#00703C] focus:ring-[#00703C]/15'
    }`;

  const errorCount = Object.keys(errors).length;

  return (
    <div
      ref={exportContainerRef}
      className={`${
        embedded ? 'rounded-2xl border border-[#E2E8F0] overflow-hidden' : 'min-h-screen'
      } bg-[#F5F7F6] text-[#334155] font-sans antialiased flex flex-col`}
    >
      {/* Topprand i Exempelkommunens gröna profilfärg */}
      <div className="h-1.5 w-full bg-[#00703C]" />

      {/* Ren vit header med Exempelkommunens officiella logotyp samt exportknappar */}
      <header
        className={`bg-white border-b border-[#E2E8F0] shadow-[0_1px_3px_rgba(51,65,85,0.04)] ${
          embedded ? '' : 'sticky top-0 z-20'
        }`}
      >
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-wrap items-center justify-between gap-3">
          <a
            href="#exempel-felanmalan-top"
            onClick={(e) => {
              e.preventDefault();
              if (submittedData) handleReset();
            }}
            className="focus:outline-none focus-visible:ring-2 focus-visible:ring-[#00703C] rounded-md p-1 -ml-1"
          >
            <ExempelStadLogo />
          </a>

          {/* Exportverktyg + ev. Tillbaka-knapp */}
          <div data-export-ignore="true" className="flex flex-wrap items-center gap-2">
            <span className="hidden lg:inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] mr-1">
              <Download className="w-3.5 h-3.5 text-[#00703C]" />
              Exportera:
            </span>

            <IconActionButton action="export"
              type="button"
              onClick={handleExportImage}
              disabled={exportingType !== null}
              title="Ladda ner som PNG-bild"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#334155] bg-[#F5F7F6] hover:bg-[#EAF5EF] hover:text-[#00703C] border border-[#CBD5E1] hover:border-[#00703C]/40 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {exportingType === 'png' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00703C]" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5 text-[#00703C]" />
              )}
              <span>Bild</span>
            </IconActionButton>

            <IconActionButton action="export"
              type="button"
              onClick={handleExportPdf}
              disabled={exportingType !== null}
              title="Ladda ner som PDF"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#334155] bg-[#F5F7F6] hover:bg-[#EAF5EF] hover:text-[#00703C] border border-[#CBD5E1] hover:border-[#00703C]/40 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {exportingType === 'pdf' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00703C]" />
              ) : (
                <FileText className="w-3.5 h-3.5 text-[#D3222A]" />
              )}
              <span>PDF</span>
            </IconActionButton>

            <IconActionButton action="export"
              type="button"
              onClick={handleExportHtml}
              disabled={exportingType !== null}
              title="Ladda ner som fristående HTML-fil"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#334155] bg-[#F5F7F6] hover:bg-[#EAF5EF] hover:text-[#00703C] border border-[#CBD5E1] hover:border-[#00703C]/40 transition-colors disabled:opacity-50 cursor-pointer"
            >
              {exportingType === 'html' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#00703C]" />
              ) : (
                <FileCode className="w-3.5 h-3.5 text-[#334155]" />
              )}
              <span>HTML</span>
            </IconActionButton>

            {onExit && (
              <button
                type="button"
                onClick={onExit}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#334155] bg-white hover:bg-[#F5F7F6] border border-[#CBD5E1] transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Tillbaka</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Diskret bekräftelse-toast vid nedladdning/bilaga */}
      {exportNotice && (
        <div
          data-export-ignore="true"
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-[#334155] text-white text-sm font-medium px-4 py-3 rounded-xl shadow-lg border border-white/10 flex items-center gap-2.5"
        >
          <CheckCircle2 className="w-4 h-4 text-[#4ADE80] shrink-0" />
          <span>{exportNotice}</span>
        </div>
      )}

      {/* Huvudinnehåll */}
      <main
        id="exempel-felanmalan-top"
        className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-7 sm:py-10"
      >
        {/* Huvudrubrik */}
        <div className="mb-7">
          <div className="bg-[#00703C] text-white rounded-xl px-6 py-5 sm:px-8 sm:py-6 shadow-[0_2px_8px_rgba(0,112,60,0.14)] flex items-center justify-between border border-[#005E32]">
            <div>
              <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight">
                Beställa, felanmäla
              </h1>
            </div>
            <div className="hidden sm:flex h-11 w-11 rounded-full bg-white/15 items-center justify-center">
              <FileText className="w-5 h-5 text-white" />
            </div>
          </div>
        </div>

        {/* Bekräftelsevy efter inskickning med möjlighet att bilägga filer */}
        {submittedData ? (
          <div className="bg-white rounded-xl border border-[#E2E8F0] shadow-[0_2px_10px_rgba(51,65,85,0.05)] overflow-hidden">
            <div className="bg-[#EAF5EF] border-b border-[#CBE5D6] px-6 py-6 sm:px-8 flex flex-col sm:flex-row sm:items-center gap-4">
              <div className="w-12 h-12 rounded-full bg-[#00703C] text-white flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <div>
                <span className="inline-block text-xs font-semibold uppercase tracking-wider text-[#00703C] bg-white px-2.5 py-0.5 rounded-md border border-[#CBE5D6] mb-1.5">
                  Ärendenummer: {referenceNumber}
                </span>
                <h2 className="text-xl sm:text-2xl font-bold text-[#334155]">
                  Tack! Din anmälan har tagits emot
                </h2>
                <p className="text-sm text-[#475569] mt-1">
                  En bekräftelse har skickats till{' '}
                  <strong className="font-semibold text-[#334155]">{submittedData.epost}</strong>.
                </p>
              </div>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              {/* Uppladdning av bilagor efter inskick */}
              <div className="rounded-xl bg-[#F5F7F6] border border-[#E2E8F0] p-5 flex items-start gap-3.5">
                <div className="p-2.5 rounded-lg bg-[#00703C]/10 text-[#00703C] shrink-0 mt-0.5">
                  <Paperclip className="w-5 h-5" />
                </div>
                <div className="flex-1 text-sm text-[#334155]">
                  <p className="font-bold text-base mb-1">Bilägga filer till ärendet</p>
                  <p className="text-[#475569] mb-3.5">
                    Här kan du ladda upp bilder eller dokument kopplade till ärende{' '}
                    <span className="font-mono font-semibold text-[#00703C]">{referenceNumber}</span>.
                  </p>

                  <label className="inline-flex items-center gap-2 cursor-pointer bg-[#00703C] hover:bg-[#005E32] text-white font-semibold px-4 py-2.5 rounded-lg shadow-2xs transition-colors">
                    {isProcessingFiles ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Paperclip className="w-4 h-4" />
                    )}
                    <span>Välj filer att bilägga</span>
                    <input
                      type="file"
                      multiple
                      accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                      onChange={(e) => void handleFileUpload(e, true)}
                      className="sr-only"
                    />
                  </label>

                  {submittedData.files.length > 0 && (
                    <ul className="mt-4 space-y-2">
                      {submittedData.files.map((file, idx) => (
                        <li
                          key={`${file.id}-${idx}`}
                          className="flex items-center justify-between bg-white px-3.5 py-2 rounded-lg border border-[#E2E8F0] text-xs sm:text-sm"
                        >
                          <div className="flex items-center gap-2 truncate pr-3">
                            <Paperclip className="w-3.5 h-3.5 text-[#00703C] shrink-0" />
                            <span className="font-medium text-[#334155] truncate">{file.fileName}</span>
                            <span className="text-[#64748B] shrink-0">
                              ({Math.max(1, Math.round(file.fileSizeBytes / 1024))} KB)
                            </span>
                          </div>
                          <IconActionButton action="close"
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            className="text-[#64748B] hover:text-[#D3222A] p-1 rounded cursor-pointer"
                            aria-label={`Ta bort ${file.fileName}`}
                          >
                            <X className="w-4 h-4" />
                          </IconActionButton>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>

              {/* Spårningslänk om ärendet har en kundspårningstoken */}
              {createdWorkOrder?.customerTrackToken && (
                <div
                  data-export-ignore="true"
                  className="rounded-xl bg-[#EAF5EF] border border-[#CBE5D6] p-4 space-y-2"
                >
                  <p className="text-xs font-bold text-[#1E4631] flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#00703C]" />
                    <span>Spårningslänk för ärendet</span>
                  </p>
                  <p className="text-xs font-mono break-all bg-white border border-[#CBE5D6] rounded-lg px-3 py-1.5 text-[#334155]">
                    {typeof window !== 'undefined'
                      ? `${window.location.origin}${window.location.pathname}?track=${createdWorkOrder.customerTrackToken}`
                      : `?track=${createdWorkOrder.customerTrackToken}`}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <IconActionButton action="copy"
                      type="button"
                      onClick={() => {
                        if (typeof window === 'undefined') return;
                        const url = `${window.location.origin}${window.location.pathname}?track=${encodeURIComponent(
                          createdWorkOrder.customerTrackToken || ''
                        )}`;
                        navigator.clipboard?.writeText(url).catch(() => {});
                        setCopiedTrackLink(true);
                        window.setTimeout(() => setCopiedTrackLink(false), 2000);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#334155] bg-white hover:bg-[#F5F7F6] border border-[#CBD5E1] cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedTrackLink ? 'Länk kopierad!' : 'Kopiera länk'}</span>
                    </IconActionButton>
                    {onOpenTrackPortal && (
                      <IconActionButton action="open"
                        type="button"
                        onClick={() => onOpenTrackPortal(createdWorkOrder.customerTrackToken!)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#00703C] hover:bg-[#005E32] cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Följ ärendet nu</span>
                      </IconActionButton>
                    )}
                  </div>
                </div>
              )}

              {/* Sammanfattning av inskickade uppgifter */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
                <div className="space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#00703C] border-b border-[#E2E8F0] pb-2">
                    Verksamhet
                  </h3>
                  <dl className="grid grid-cols-3 gap-2 text-sm">
                    <dt className="text-[#64748B]">Adress:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">{submittedData.adress}</dd>

                    <dt className="text-[#64748B]">Verksamhet:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">{submittedData.verksamhet}</dd>

                    <dt className="text-[#64748B]">Våningsplan:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">{submittedData.vaningsplan}</dd>

                    <dt className="text-[#64748B]">Portkod:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">{submittedData.portkod}</dd>

                    <dt className="text-[#64748B]">Händelsedatum:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">{submittedData.handelsedatum}</dd>

                    <dt className="text-[#64748B]">Kostnadsställe:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">{submittedData.kostnadsstalle}</dd>

                    <dt className="text-[#64748B]">Lokal/Rumsnr:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">{submittedData.lokalRumsnr}</dd>
                  </dl>
                </div>

                <div className="space-y-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-[#00703C] border-b border-[#E2E8F0] pb-2">
                    Önskemål &amp; Rapportör
                  </h3>
                  <dl className="grid grid-cols-3 gap-2 text-sm">
                    <dt className="text-[#64748B]">Felkategori:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">{submittedData.felkategori}</dd>

                    {submittedData.aNummer && (
                      <>
                        <dt className="text-[#64748B]">A-nummer:</dt>
                        <dd className="col-span-2 font-medium text-[#334155]">{submittedData.aNummer}</dd>
                      </>
                    )}

                    <dt className="text-[#64748B]">Beskrivning:</dt>
                    <dd className="col-span-2 font-medium text-[#334155] whitespace-pre-wrap">
                      {submittedData.beskrivning}
                    </dd>

                    <dt className="text-[#64748B]">Inrapporterat av:</dt>
                    <dd className="col-span-2 font-medium text-[#334155]">
                      {submittedData.namn} ({submittedData.telefonnr})
                    </dd>

                    {submittedData.files.length > 0 && (
                      <>
                        <dt className="text-[#64748B]">Bifogade filer:</dt>
                        <dd className="col-span-2 font-medium text-[#334155]">
                          {submittedData.files.map((f) => f.fileName).join(', ')}
                        </dd>
                      </>
                    )}

                    {submittedData.altKontaktperson && (
                      <>
                        <dt className="text-[#64748B]">Alt. kontakt:</dt>
                        <dd className="col-span-2 font-medium text-[#334155]">
                          {submittedData.altKontaktperson}
                          {submittedData.altTelefonnr ? ` (${submittedData.altTelefonnr})` : ''}
                        </dd>
                      </>
                    )}
                  </dl>
                </div>
              </div>

              <div
                data-export-ignore="true"
                className="pt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <IconActionButton
                    type="button"
                    onClick={handleExportImage}
                    disabled={exportingType !== null}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#334155] bg-[#F5F7F6] hover:bg-[#EAF5EF] hover:text-[#00703C] border border-[#CBD5E1] transition-colors cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5 text-[#00703C]" />
                    <span>Spara som Bild</span>
                  </IconActionButton>
                  <IconActionButton
                    type="button"
                    onClick={handleExportPdf}
                    disabled={exportingType !== null}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#334155] bg-[#F5F7F6] hover:bg-[#EAF5EF] hover:text-[#00703C] border border-[#CBD5E1] transition-colors cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#D3222A]" />
                    <span>Spara som PDF</span>
                  </IconActionButton>
                  <IconActionButton
                    type="button"
                    onClick={handleExportHtml}
                    disabled={exportingType !== null}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-[#334155] bg-[#F5F7F6] hover:bg-[#EAF5EF] hover:text-[#00703C] border border-[#CBD5E1] transition-colors cursor-pointer"
                  >
                    <FileCode className="w-3.5 h-3.5 text-[#334155]" />
                    <span>Spara som HTML</span>
                  </IconActionButton>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {createdWorkOrder && onOpenWorkOrder && (
                    <IconActionButton action="open"
                      type="button"
                      onClick={() => onOpenWorkOrder(createdWorkOrder.id)}
                      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#00703C] hover:bg-[#005E32] text-white font-semibold text-sm transition-colors cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" />
                      <span>Öppna ärende</span>
                    </IconActionButton>
                  )}
                  <IconActionButton action="add"
                    type="button"
                    onClick={handleReset}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#334155] hover:bg-[#1E293B] text-white font-semibold text-sm transition-colors cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Skapa en ny beställning eller felanmälan</span>
                  </IconActionButton>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Formulärvy */
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-6">
            {/* Validerings- eller serverfel */}
            {(errorCount > 0 || submitError) && (
              <div
                role="alert"
                className="rounded-xl bg-red-50/90 border-l-4 border-[#D3222A] p-4 sm:p-5 shadow-[0_2px_8px_rgba(211,34,42,0.06)] flex items-start gap-3.5"
              >
                <AlertCircle className="w-5 h-5 text-[#D3222A] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-bold text-[#9B161C]">
                    {submitError
                      ? submitError
                      : `Formuläret kunde inte skickas (${errorCount} obligatoriska fält saknas eller behöver kontrolleras)`}
                  </h2>
                  {errorCount > 0 && (
                    <p className="text-sm text-[#7F1D1D] mt-1">
                      Kontrollera de rödmarkerade fälten nedan och försök igen.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* SEKTION 1: Verksamhet */}
            <section
              aria-labelledby="section-verksamhet"
              className="bg-white rounded-xl border border-[#E2E8F0]/80 shadow-[0_1px_4px_rgba(51,65,85,0.03)] overflow-hidden"
            >
              <div className="px-6 sm:px-8 pt-6 pb-4 border-b border-[#E2E8F0]/80 flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#EAF5EF] text-[#00703C] flex items-center justify-center shrink-0">
                  <Building2 className="w-4 h-4" />
                </div>
                <h2
                  id="section-verksamhet"
                  className="text-lg sm:text-xl font-bold text-[#334155] tracking-tight"
                >
                  Verksamhet
                </h2>
              </div>

              <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-5 items-start">
                {/* Adress * */}
                <div>
                  <label htmlFor="adress" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    Adress <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="adress"
                      name="adress"
                      value={formData.adress}
                      onFocus={() => setIsAdressFocused(true)}
                      onBlur={() => setIsAdressFocused(false)}
                      onChange={(e) => {
                        handleChange(e);
                        setIsAdressFocused(false);
                        e.target.blur();
                      }}
                      aria-required="true"
                      aria-invalid={!!errors.adress}
                      className={`${getFieldClasses(!!errors.adress)} appearance-none pr-10`}
                    >
                      {adressOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.value === ''
                            ? ''
                            : isAdressFocused || formData.adress !== opt.value
                              ? opt.dropdownLabel
                              : opt.selectedLabel}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#64748B] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                  {errors.adress && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.adress}</p>
                  )}
                </div>

                {/* Verksamhet * */}
                <div>
                  <label htmlFor="verksamhet" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    Verksamhet <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="verksamhet"
                      name="verksamhet"
                      value={formData.verksamhet}
                      onChange={handleChange}
                      aria-required="true"
                      aria-invalid={!!errors.verksamhet}
                      className={`${getFieldClasses(!!errors.verksamhet)} appearance-none pr-10`}
                    >
                      {verksamhetOptionsForAddress.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#64748B] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                  {errors.verksamhet && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.verksamhet}</p>
                  )}
                </div>

                {/* Våningsplan * */}
                <div>
                  <label htmlFor="vaningsplan" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    Våningsplan <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="vaningsplan"
                      name="vaningsplan"
                      value={formData.vaningsplan}
                      onChange={handleChange}
                      aria-required="true"
                      aria-invalid={!!errors.vaningsplan}
                      className={`${getFieldClasses(!!errors.vaningsplan)} appearance-none pr-10`}
                    >
                      {VANINGSPLAN_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#64748B] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                  {errors.vaningsplan && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.vaningsplan}</p>
                  )}
                </div>

                {/* Portkod (skriv 0000 om portkod ej finns) * */}
                <div>
                  <label
                    htmlFor="portkod"
                    className="block text-[13px] lg:text-sm font-semibold text-[#475569] mb-1.5 whitespace-nowrap"
                  >
                    Portkod (skriv 0000 om portkod ej finns){' '}
                    <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <input
                    id="portkod"
                    name="portkod"
                    type="text"
                    value={formData.portkod}
                    onChange={handleChange}
                    aria-required="true"
                    aria-invalid={!!errors.portkod}
                    className={getFieldClasses(!!errors.portkod)}
                  />
                  {errors.portkod && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.portkod}</p>
                  )}
                </div>

                {/* Händelsedatum * */}
                <div>
                  <label
                    htmlFor="handelsedatum"
                    className="block text-sm font-semibold text-[#475569] mb-1.5"
                  >
                    Händelsedatum <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <div className="relative">
                    <input
                      id="handelsedatum"
                      name="handelsedatum"
                      type="date"
                      value={formData.handelsedatum}
                      onChange={handleChange}
                      aria-required="true"
                      aria-invalid={!!errors.handelsedatum}
                      className={`${getFieldClasses(!!errors.handelsedatum)} pr-10`}
                    />
                    <Calendar className="w-4 h-4 text-[#64748B] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                  {errors.handelsedatum && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.handelsedatum}</p>
                  )}
                </div>

                {/* Kostnadsställe * */}
                <div>
                  <label
                    htmlFor="kostnadsstalle"
                    className="block text-sm font-semibold text-[#475569] mb-1.5"
                  >
                    Kostnadsställe <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <div className="relative">
                    <select
                      id="kostnadsstalle"
                      name="kostnadsstalle"
                      value={formData.kostnadsstalle}
                      onChange={handleChange}
                      aria-required="true"
                      aria-invalid={!!errors.kostnadsstalle}
                      className={`${getFieldClasses(!!errors.kostnadsstalle)} appearance-none pr-10`}
                    >
                      {kostnadsstalleOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-4 h-4 text-[#64748B] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                  </div>
                  {errors.kostnadsstalle && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.kostnadsstalle}</p>
                  )}

                  {formData.kostnadsstalle === '__CUSTOM__' && (
                    <div className="mt-2.5">
                      <label htmlFor="customKostnadsstalle" className="sr-only">
                        Ange eget kostnadsställe
                      </label>
                      <input
                        id="customKostnadsstalle"
                        name="customKostnadsstalle"
                        type="text"
                        placeholder="Ange eget kostnadsställe"
                        value={formData.customKostnadsstalle}
                        onChange={handleChange}
                        aria-required="true"
                        aria-invalid={!!errors.customKostnadsstalle}
                        className={getFieldClasses(!!errors.customKostnadsstalle)}
                      />
                      {errors.customKostnadsstalle && (
                        <p className="mt-1.5 text-xs font-medium text-[#D3222A]">
                          {errors.customKostnadsstalle}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                {/* Lokal/Rumsnr * */}
                <div>
                  <label htmlFor="lokalRumsnr" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    Lokal/Rumsnr <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <input
                    id="lokalRumsnr"
                    name="lokalRumsnr"
                    type="text"
                    value={formData.lokalRumsnr}
                    onChange={handleChange}
                    aria-required="true"
                    aria-invalid={!!errors.lokalRumsnr}
                    className={getFieldClasses(!!errors.lokalRumsnr)}
                  />
                  {errors.lokalRumsnr && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.lokalRumsnr}</p>
                  )}
                </div>
              </div>
            </section>

            {/* SEKTION 2: Önskemål */}
            <section
              aria-labelledby="section-beskrivning"
              className="bg-white rounded-xl border border-[#E2E8F0]/80 shadow-[0_1px_4px_rgba(51,65,85,0.03)] overflow-hidden"
            >
              <div className="px-6 sm:px-8 pt-6 pb-4 border-b border-[#E2E8F0]/80 flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#EAF5EF] text-[#00703C] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <h2
                  id="section-beskrivning"
                  className="text-lg sm:text-xl font-bold text-[#334155] tracking-tight"
                >
                  Önskemål
                </h2>
              </div>

              <div className="p-6 sm:p-8 space-y-6">
                {/* Beskrivning * */}
                <div>
                  <label htmlFor="beskrivning" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    Beskrivning (Ange noggrant om vad som önskas beställas eller felanmälas, dock inga personuppgifter){' '}
                    <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <textarea
                    id="beskrivning"
                    name="beskrivning"
                    rows={4}
                    value={formData.beskrivning}
                    onChange={handleChange}
                    aria-required="true"
                    aria-invalid={!!errors.beskrivning}
                    className={`${getFieldClasses(!!errors.beskrivning)} resize-y min-h-[110px]`}
                  />
                  {errors.beskrivning && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.beskrivning}</p>
                  )}
                </div>

                {/* Felkategori * & A-nummer */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-5">
                  <div>
                    <label
                      htmlFor="felkategori"
                      className="block text-sm font-semibold text-[#475569] mb-1.5"
                    >
                      Felkategori <span className="text-[#D3222A] font-bold">*</span>
                    </label>
                    <div className="relative">
                      <select
                        id="felkategori"
                        name="felkategori"
                        value={formData.felkategori}
                        onChange={handleChange}
                        aria-required="true"
                        aria-invalid={!!errors.felkategori}
                        className={`${getFieldClasses(!!errors.felkategori)} appearance-none pr-10`}
                      >
                        {FELKATEGORI_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="w-4 h-4 text-[#64748B] pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2" />
                    </div>
                    {errors.felkategori && (
                      <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.felkategori}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="aNummer" className="block text-sm font-semibold text-[#475569] mb-1.5">
                      A-nummer 6 siffror (fylls endast i vid felkategori vitvaror)
                    </label>
                    <input
                      id="aNummer"
                      name="aNummer"
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={formData.aNummer}
                      onChange={handleChange}
                      aria-invalid={!!errors.aNummer}
                      className={getFieldClasses(!!errors.aNummer)}
                    />
                    {errors.aNummer && (
                      <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.aNummer}</p>
                    )}
                  </div>
                </div>


                {/* Första-linjen-checklista */}
                {checklistTemplate && (
                  <div
                    id="checklist"
                    className="rounded-xl border border-[#CBE5D6] bg-[#F5FAF7] p-4 sm:p-5 space-y-4"
                  >
                    <div>
                      <h3 className="text-sm font-bold text-[#1E4631]">
                        Första linjen — {checklistTemplate.title}
                      </h3>
                      <p className="mt-1 text-xs text-[#475569]">
                        Svara på de säkra grundkontrollerna innan du skickar. Det hjälper
                        personalen att tilldela rätt direkt och undvika onödiga
                        leverantörsbesök. Prioritet sätts alltid internt av personal.
                      </p>
                      <p className="mt-1 text-xs font-medium text-[#92400E]">
                        {checklistTemplate.safetyNote}
                      </p>
                    </div>

                    {checklistCandidates.length > 1 && (
                      <div className="flex flex-wrap gap-2" role="group" aria-label="Välj checklista">
                        {checklistCandidates.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            aria-pressed={checklistTemplate.id === t.id}
                            onClick={() => setChecklistTemplateId(t.id)}
                            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                              checklistTemplate.id === t.id
                                ? 'bg-[#00703C] text-white border-[#00703C]'
                                : 'bg-white text-[#334155] border-[#CBD5E1] hover:border-[#00703C]/50'
                            }`}
                          >
                            {t.title}
                          </button>
                        ))}
                      </div>
                    )}

                    <ol className="space-y-3">
                      {checklistTemplate.questions.map((q, idx) => (
                        <li key={q.id} className="bg-white rounded-lg border border-[#E2E8F0] p-3">
                          <p className="text-sm font-medium text-[#334155]">
                            {idx + 1}. {q.text}{' '}
                            <span className="text-[#D3222A] font-bold" aria-hidden="true">*</span>
                          </p>
                          {q.hint && <p className="mt-0.5 text-xs text-[#64748B]">{q.hint}</p>}
                          <div
                            className="mt-2 flex flex-wrap gap-2"
                            role="radiogroup"
                            aria-label={q.text}
                          >
                            {(
                              [
                                ['ja', 'Ja'],
                                ['nej', 'Nej'],
                                ['ej-aktuellt', 'Ej aktuellt'],
                              ] as Array<[FirstLineAnswer, string]>
                            ).map(([value, label]) => (
                              <button
                                key={value}
                                type="button"
                                role="radio"
                                aria-checked={checklistAnswers[q.id] === value}
                                onClick={() =>
                                  setChecklistAnswers((prev) => ({ ...prev, [q.id]: value }))
                                }
                                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer ${
                                  checklistAnswers[q.id] === value
                                    ? 'bg-[#00703C] text-white border-[#00703C]'
                                    : 'bg-[#F5F7F6] text-[#334155] border-[#CBD5E1] hover:border-[#00703C]/50'
                                }`}
                              >
                                {label}
                              </button>
                            ))}
                          </div>
                        </li>
                      ))}
                    </ol>

                    <label className="flex items-start gap-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={acuteDanger}
                        onChange={(e) => setAcuteDanger(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#D3222A]"
                      />
                      <span className="text-sm font-semibold text-[#991B1B]">
                        Akut fara — skicka direkt
                        <span className="block text-xs font-normal text-[#7F1D1D]">
                          Vid fara för person eller egendom: hoppa över checklistan.
                          Ärendet flaggas som akut för intern prioritering. Ring 112 vid
                          omedelbar fara.
                        </span>
                      </span>
                    </label>

                    {errors.checklist && (
                      <p className="text-xs font-medium text-[#D3222A]" role="alert">
                        {errors.checklist}
                      </p>
                    )}
                    {!acuteDanger && checklistComplete && (
                      <p className="text-xs font-medium text-[#00703C]">
                        Checklistan är genomförd — ärendet kan tilldelas direkt.
                      </p>
                    )}
                  </div>
                )}

                {/* Ta bild eller bifoga dokument */}
                <div className="pt-2 border-t border-[#E2E8F0]">
                  <span className="block text-sm font-semibold text-[#475569] mb-2">
                    Ta bild eller bifoga dokument
                  </span>

                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 cursor-pointer bg-[#00703C] hover:bg-[#005E32] text-white text-sm font-semibold px-4 py-2.5 rounded-lg shadow-2xs transition-colors">
                      {isProcessingFiles ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4" />
                      )}
                      <span>Ta bild</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={(e) => void handleFileUpload(e, false)}
                        className="sr-only"
                      />
                    </label>

                    <label className="inline-flex items-center gap-2 cursor-pointer bg-[#F5F7F6] hover:bg-[#EAF5EF] text-[#334155] hover:text-[#00703C] border border-[#CBD5E1] hover:border-[#00703C]/40 text-sm font-semibold px-4 py-2.5 rounded-lg transition-colors">
                      <Paperclip className="w-4 h-4 text-[#00703C]" />
                      <span>Bifoga dokument</span>
                      <input
                        type="file"
                        multiple
                        accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.txt"
                        onChange={(e) => void handleFileUpload(e, false)}
                        className="sr-only"
                      />
                    </label>
                  </div>

                  {attachedFiles.length > 0 && (
                    <ul className="mt-3.5 space-y-2">
                      {attachedFiles.map((file, idx) => (
                        <li
                          key={`${file.id}-${idx}`}
                          className="flex items-center justify-between bg-[#F5F7F6] px-3.5 py-2 rounded-lg border border-[#E2E8F0] text-xs sm:text-sm"
                        >
                          <div className="flex items-center gap-2 truncate pr-3">
                            {file.mimeType.startsWith('image/') ? (
                              <ImageIcon className="w-4 h-4 text-[#00703C] shrink-0" />
                            ) : (
                              <Paperclip className="w-4 h-4 text-[#00703C] shrink-0" />
                            )}
                            <span className="font-medium text-[#334155] truncate">{file.fileName}</span>
                            <span className="text-[#64748B] shrink-0">
                              ({Math.max(1, Math.round(file.fileSizeBytes / 1024))} KB)
                            </span>
                          </div>
                          <IconActionButton action="close"
                            type="button"
                            onClick={() => handleRemoveFile(idx)}
                            className="text-[#64748B] hover:text-[#D3222A] p-1 rounded cursor-pointer"
                            aria-label={`Ta bort ${file.fileName}`}
                          >
                            <X className="w-4 h-4" />
                          </IconActionButton>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>

            {/* SEKTION 3: Rapportör */}
            <section
              aria-labelledby="section-rapportor"
              className="bg-white rounded-xl border border-[#E2E8F0]/80 shadow-[0_1px_4px_rgba(51,65,85,0.03)] overflow-hidden"
            >
              <div className="px-6 sm:px-8 pt-6 pb-4 border-b border-[#E2E8F0]/80 flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-[#EAF5EF] text-[#00703C] flex items-center justify-center shrink-0">
                  <UserCheck className="w-4 h-4" />
                </div>
                <h2
                  id="section-rapportor"
                  className="text-lg sm:text-xl font-bold text-[#334155] tracking-tight"
                >
                  Rapportör
                </h2>
              </div>

              <div className="p-6 sm:p-8 grid grid-cols-1 md:grid-cols-3 gap-x-6 gap-y-5">
                {/* Namn * */}
                <div>
                  <label htmlFor="namn" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    Namn <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <input
                    id="namn"
                    name="namn"
                    type="text"
                    autoComplete="name"
                    value={formData.namn}
                    onChange={handleChange}
                    aria-required="true"
                    aria-invalid={!!errors.namn}
                    className={getFieldClasses(!!errors.namn)}
                  />
                  {errors.namn && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.namn}</p>
                  )}
                </div>

                {/* E-post (var noggrann) * */}
                <div>
                  <label htmlFor="epost" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    E-post (var noggrann) <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <input
                    id="epost"
                    name="epost"
                    type="email"
                    autoComplete="email"
                    value={formData.epost}
                    onChange={handleChange}
                    aria-required="true"
                    aria-invalid={!!errors.epost}
                    className={getFieldClasses(!!errors.epost)}
                  />
                  {errors.epost && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.epost}</p>
                  )}
                </div>

                {/* Telefonnr * */}
                <div>
                  <label htmlFor="telefonnr" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    Telefonnr <span className="text-[#D3222A] font-bold">*</span>
                  </label>
                  <input
                    id="telefonnr"
                    name="telefonnr"
                    type="tel"
                    autoComplete="tel"
                    value={formData.telefonnr}
                    onChange={handleChange}
                    aria-required="true"
                    aria-invalid={!!errors.telefonnr}
                    className={getFieldClasses(!!errors.telefonnr)}
                  />
                  {errors.telefonnr && (
                    <p className="mt-1.5 text-xs font-medium text-[#D3222A]">{errors.telefonnr}</p>
                  )}
                </div>

                {/* Alt. Kontaktperson */}
                <div>
                  <label
                    htmlFor="altKontaktperson"
                    className="block text-sm font-semibold text-[#475569] mb-1.5"
                  >
                    Alt. Kontaktperson
                  </label>
                  <input
                    id="altKontaktperson"
                    name="altKontaktperson"
                    type="text"
                    value={formData.altKontaktperson}
                    onChange={handleChange}
                    className={getFieldClasses(false)}
                  />
                </div>

                {/* E-post (alternativ) */}
                <div>
                  <label htmlFor="altEpost" className="block text-sm font-semibold text-[#475569] mb-1.5">
                    E-post
                  </label>
                  <input
                    id="altEpost"
                    name="altEpost"
                    type="email"
                    value={formData.altEpost}
                    onChange={handleChange}
                    className={getFieldClasses(false)}
                  />
                </div>

                {/* Telefonnr (alternativ) */}
                <div>
                  <label
                    htmlFor="altTelefonnr"
                    className="block text-sm font-semibold text-[#475569] mb-1.5"
                  >
                    Telefonnr
                  </label>
                  <input
                    id="altTelefonnr"
                    name="altTelefonnr"
                    type="tel"
                    value={formData.altTelefonnr}
                    onChange={handleChange}
                    className={getFieldClasses(false)}
                  />
                </div>
              </div>

              {/* Informationsruta nederst */}
              <div className="bg-[#EAF5EF] border-t border-[#CBE5D6] px-6 py-4 sm:px-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <Info className="w-5 h-5 text-[#00703C] shrink-0 mt-0.5" />
                  <div className="space-y-1 text-sm text-[#1E4631] font-medium">
                    <p>
                      <span className="text-[#D3222A] font-bold">*</span> Fält är obligatoriska.
                    </p>
                    <p>
                      <span className="text-[#D3222A] font-bold">*</span> För att bilägga filer, klicka på
                      skicka och följ instruktionerna.
                    </p>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-full sm:w-auto min-w-[140px] inline-flex items-center justify-center gap-2 bg-[#00703C] hover:bg-[#005E32] active:bg-[#004D29] text-white font-semibold text-base px-6 py-2.5 rounded-lg shadow-[0_2px_6px_rgba(0,112,60,0.18)] hover:shadow-[0_4px_12px_rgba(0,112,60,0.22)] transition-all duration-150 focus:outline-none focus-visible:ring-4 focus-visible:ring-[#00703C]/30 disabled:opacity-60 cursor-pointer shrink-0"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Save className="w-4 h-4" />
                  )}
                  <span>{isSubmitting ? 'Skickar...' : 'Skicka'}</span>
                </button>
              </div>
            </section>
          </form>
        )}
      </main>

      {/* Sidfot */}
      <footer className="bg-white border-t border-[#E2E8F0] py-5 mt-auto">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#64748B]">
          <span className="font-semibold text-[#334155]">Exempelkommunen</span>
          <span>Kontaktcenter: 040-34 10 00 • exempel.se</span>
        </div>
      </footer>
    </div>
  );
};
