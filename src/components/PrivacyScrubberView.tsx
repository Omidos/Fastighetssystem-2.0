import { IconActionButton } from './IconActionButton';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  FileUp,
  Files,
  Loader2,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type { BoundaryRule, Occupancy, Property, PropertyOwner, PublicRoleContact } from '../types/index.ts';
import { scrubTextInRam, type PrivacyScrubOptions } from '../utils/privacyScrubber.ts';
import { extractTextFromLocalFile } from '../utils/localDocumentEngine.ts';
import { StandardExportButton } from './StandardExportButton.tsx';
import { RcoLogAnalyzerView } from './RcoLogAnalyzerView.tsx';
import { PdfRedactionPanel } from './PdfRedactionPanel.tsx';
import { PublicRoleContactsPanel } from './PublicRoleContactsPanel.tsx';
import { approvedEmailsForOwner } from '../utils/publicRoleContacts.ts';
import { PdfBatchPanel } from './PdfBatchPanel.tsx';
import type { PdfBatch } from '../utils/usePdfBatch.ts';

export type PrivacySystemId = 'scrubber' | 'rco';

interface PrivacyScrubberViewProps {
  properties?: Property[];
  propertyOwners?: PropertyOwner[];
  occupancies?: Occupancy[];
  boundaries?: BoundaryRule[];
  userId?: string;
  pdfBatch?: PdfBatch;
  publicRoleContacts?: PublicRoleContact[];
  onSavePublicRoleContacts?: (contacts: PublicRoleContact[]) => Promise<void>;
  /** Vilket system som öppnas som standard i den gemensamma Tvätta GDPR-modulen. */
  initialSystem?: PrivacySystemId;
  /** Kompakt inbäddat läge när modulen används inuti en annan modul (t.ex. Passage & Larm). */
  embedded?: boolean;
}

const CONTRACT_DOC_TYPES = [
  'Hyresavtal',
  'Ramavtal',
  'Serviceavtal',
  'Tilläggsavtal',
  'Övrigt dokument',
];

const TEXTTVATT_FILE_ACCEPT =
  '.pdf,.xlsx,.xls,.docx,.txt,.csv,.log,.md,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/csv';

/**
 * Texttvätt / GDPR-anonymisering + RCO-logganalys (100 % RAM-only).
 * Källtext och loggar lagras aldrig i IndexedDB, localStorage, sessionStorage eller nätverk.
 * Stöder PDF, Excel (.xlsx/.xls), Word (.docx) och textfiler helt lokalt i webbläsaren.
 */
const EMPTY_PROPERTIES: Property[] = [];
const EMPTY_PROPERTY_OWNERS: PropertyOwner[] = [];
const EMPTY_OCCUPANCIES: Occupancy[] = [];
const EMPTY_BOUNDARIES: BoundaryRule[] = [];
const EMPTY_PUBLIC_ROLE_CONTACTS: PublicRoleContact[] = [];

export const PrivacyScrubberView: React.FC<PrivacyScrubberViewProps> = ({
  properties = EMPTY_PROPERTIES,
  propertyOwners = EMPTY_PROPERTY_OWNERS,
  occupancies = EMPTY_OCCUPANCIES,
  boundaries = EMPTY_BOUNDARIES,
  userId = '',
  pdfBatch,
  publicRoleContacts = EMPTY_PUBLIC_ROLE_CONTACTS,
  onSavePublicRoleContacts,
  initialSystem = 'scrubber',
  embedded = false,
}) => {
  const [showBatch, setShowBatch] = useState(Boolean(pdfBatch?.entries.length));
  const [activeTab, setActiveTab] = useState<PrivacySystemId>(initialSystem);
  const [pdf, setPdf] = useState<{ file: File; id: number }>();
  const pdfSequence = useRef(0);
  const [sourceText, setSourceText] = useState('');
  const [fileName, setFileName] = useState('');
  const [fileUnitLabel, setFileUnitLabel] = useState('');
  const [loadingFile, setLoadingFile] = useState(false);
  const [fileError, setFileError] = useState('');
  const [maskPersonalIds, setMaskPersonalIds] = useState(true);
  const [maskPhones, setMaskPhones] = useState(true);
  const [maskEmails, setMaskEmails] = useState(true);
  const [maskNames, setMaskNames] = useState(true);
  const [maskBankAccounts, setMaskBankAccounts] = useState(true);
  const [allowlistRaw, setAllowlistRaw] = useState('');
  const [copied, setCopied] = useState(false);

  // Delad kärninställning för system som körs genom Tvätta GDPR (t.ex. RCO-logganalys)
  const [rcoGdprEnabled, setRcoGdprEnabled] = useState(true);
  const [rcoMaskTagIds, setRcoMaskTagIds] = useState(false);

  // Valfri metadata i RAM för avtalsexport (endast avidentifierad text exporteras)
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState('');
  const [propertyId, setPropertyId] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setActiveTab(initialSystem);
  }, [initialSystem]);

  const sortedProperties = useMemo(
    () => [...properties].sort((a, b) => a.name.localeCompare(b.name, 'sv')),
    [properties]
  );

  const selectedProperty = useMemo(
    () => properties.find((p) => p.id === propertyId) || null,
    [properties, propertyId]
  );

  const allowlistWords = useMemo(
    () =>
      allowlistRaw
        .split(/[,;\n]+/)
        .map((w) => w.trim())
        .filter(Boolean),
    [allowlistRaw]
  );

  const selectedOwner = propertyOwners.find((owner) => owner.id === selectedProperty?.ownerId);
  const approvedPublicEmails = useMemo(
    () => activeTab === 'scrubber' ? approvedEmailsForOwner(publicRoleContacts, selectedOwner) : [],
    [publicRoleContacts, selectedOwner, activeTab]
  );

  const sharedGdprOptions = useMemo<PrivacyScrubOptions>(
    () => ({
      maskPersonalIds,
      maskPhones,
      maskEmails,
      maskNames,
      maskBankAccounts,
      allowlistWords,
      approvedPublicEmails,
    }),
    [
      maskPersonalIds,
      maskPhones,
      maskEmails,
      maskNames,
      maskBankAccounts,
      allowlistWords,
      approvedPublicEmails,
    ]
  );

  const result = useMemo(
    () => scrubTextInRam(sourceText, sharedGdprOptions),
    [sourceText, sharedGdprOptions]
  );

  const handleSendFromSystemToScrubber = (text: string, title?: string) => {
    setPdf(undefined);
    setSourceText(text);
    if (title) setDocTitle(title);
    setFileName('');
    setFileUnitLabel('');
    setFileError('');
    setActiveTab('scrubber');
  };

  const handleLoadFile = async (file?: File) => {
    if (!file) return;
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      setFileError('');
      setPdf({ file, id: ++pdfSequence.current });
      return;
    }
    setPdf(undefined);
    setLoadingFile(true);
    setFileError('');
    try {
      const extracted = await extractTextFromLocalFile(file);
      setSourceText(extracted.text);
      setFileName(file.name);
      setFileUnitLabel(extracted.unitLabel || '');
      if (!docTitle) {
        setDocTitle(file.name.replace(/\.[^.]+$/, ''));
      }
    } catch (err) {
      setFileError(
        err instanceof Error ? err.message : `Kunde inte läsa filen "${file.name}".`
      );
    } finally {
      setLoadingFile(false);
    }
  };

  const handleCopy = async () => {
    if (!result.scrubbedText) return;
    try {
      await navigator.clipboard.writeText(result.scrubbedText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard kan vara blockerad i vissa miljöer
    }
  };

  const handleClearRam = () => {
    setPdf(undefined);
    setSourceText('');
    setFileName('');
    setFileUnitLabel('');
    setFileError('');
    setDocTitle('');
    setDocType('');
    setPropertyId('');
    setCopied(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // Exporterar ENDAST det avidentifierade resultatet + icke-personliga avtalsnycklar för grunddata
  const exportFileBaseName = useMemo(() => {
    const safeSlug = (docTitle.trim() || 'avtal-gdpr')
      .toLowerCase()
      .replace(/[^a-z0-9åäö-]+/gi, '-')
      .replace(/^-+|-+$/g, '');
    return `${safeSlug || 'texttvatt-gdpr'}-avidentifierad`;
  }, [docTitle]);

  const getExportSheets = () => [
    {
      name: 'Avidentifierad text',
      headers: [
        'Dokument',
        'Dokumenttyp',
        'Fastighet',
        'Objektnr',
        'Org.nr',
        'Datum',
        'Belopp',
        'Uppsägningstid',
        'Maskerade fält',
        'Avidentifierad text',
      ],
      rows: result.scrubbedText
        ? [
            [
              docTitle.trim() || fileName || 'Avidentifierat dokument',
              docType || 'Dokument',
              selectedProperty?.name || '',
              selectedProperty?.objectNo || '',
              result.contractHighlights.orgNumbers.join(', '),
              result.contractHighlights.dates.join(', '),
              result.contractHighlights.amounts.join(', '),
              result.contractHighlights.noticeTerms.join(', '),
              result.totalMasked,
              result.scrubbedText,
            ],
          ]
        : [],
    },
  ];

  const getExportJson = () => ({
    gdprScrubbed: true,
    readyForAiSearch: true,
    exportedAt: new Date().toISOString(),
    title: docTitle.trim() || fileName || 'Avidentifierat dokument',
    docType: docType || 'Dokument',
    property: selectedProperty
      ? {
          id: selectedProperty.id,
          name: selectedProperty.name,
          objectNo: selectedProperty.objectNo || '',
          address: selectedProperty.address || '',
        }
      : null,
    maskedCounts: result.counts,
    contractHighlights: result.contractHighlights,
    scrubbedText: result.scrubbedText,
  });

  const hasHighlights =
    result.contractHighlights.orgNumbers.length > 0 ||
    result.contractHighlights.dates.length > 0 ||
    result.contractHighlights.amounts.length > 0 ||
    result.contractHighlights.noticeTerms.length > 0;

  if (showBatch && pdfBatch && !embedded) return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-700" aria-hidden="true" /> Tvätta GDPR
        </h1>
        <button type="button" className="ds-btn-secondary" onClick={()=>setShowBatch(false)}>Till enskild fil</button>
      </div>
      <PdfBatchPanel batch={pdfBatch} properties={properties} occupancies={occupancies} boundaries={boundaries} userId={userId} />
    </div>
  );

  return (
    <div className="space-y-4">
      {activeTab === 'scrubber' && (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0" />
            {embedded ? (
              <h2 className="text-lg font-bold tracking-tight" style={{ color: 'var(--ds-ink-strong)' }}>
                Tvätta GDPR
              </h2>
            ) : (
              <h1 className="text-2xl font-bold tracking-tight">Tvätta GDPR</h1>
            )}
          </div>
          {embedded && initialSystem === 'rco' && (
            <button type="button" className="ds-btn-secondary text-xs cursor-pointer" onClick={() => setActiveTab('rco')}>
              Tillbaka till analysen
            </button>
          )}
        </div>

        {activeTab === 'scrubber' && (
          <div className="flex flex-wrap items-center gap-2">
            {pdfBatch && !embedded && <IconActionButton action="export" type="button" className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs" onClick={()=>setShowBatch(true)}>
              <Files className="h-4 w-4" aria-hidden="true" /> PDF-batch{pdfBatch.running ? ' (läser)' : ''}
            </IconActionButton>}
            <input
              ref={fileInputRef}
              type="file"
              accept={TEXTTVATT_FILE_ACCEPT}
              className="hidden"
              onChange={(e) => {
                void handleLoadFile(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <IconActionButton action="import"
              type="button"
              disabled={loadingFile}
              onClick={() => fileInputRef.current?.click()}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
            >
              {loadingFile ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FileUp className="w-3.5 h-3.5" />
              )}
              <span>{loadingFile ? 'Läser fil...' : 'Öppna PDF / Excel / Word'}</span>
            </IconActionButton>
            {!pdf && <IconActionButton action="copy"
              type="button"
              disabled={!result.scrubbedText}
              onClick={() => void handleCopy()}
              className="ds-btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Kopierad' : 'Kopiera resultat'}</span>
            </IconActionButton>}
            {!pdf && result.scrubbedText && (
              <StandardExportButton
                fileBaseName={exportFileBaseName}
                getSheets={getExportSheets}
                jsonPayload={getExportJson}
              />
            )}
            {(pdf || sourceText) && (
              <IconActionButton action="clear"
                type="button"
                onClick={handleClearRam}
                data-tooltip="Rensa RAM"
                data-tooltip-align="right"
                title="Rensa text ur RAM" aria-label="Rensa text ur RAM"
                className="ds-icon-btn ds-btn-secondary cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </IconActionButton>
            )}
          </div>
        )}
      </div>
      )}

      {activeTab === 'rco' ? (
        <RcoLogAnalyzerView
          properties={properties}
          gdprEnabled={rcoGdprEnabled}
          onToggleGdpr={setRcoGdprEnabled}
          maskTagIds={rcoMaskTagIds}
          onToggleMaskTagIds={setRcoMaskTagIds}
          gdprOptions={sharedGdprOptions}
          onSendToScrubber={handleSendFromSystemToScrubber}
        />
      ) : pdf ? (
        <PdfRedactionPanel key={pdf.id} file={pdf.file} />
      ) : (
        <>
          <div
            className="flex flex-wrap items-center gap-2 text-xs px-1"
            style={{ color: 'var(--ds-muted)' }}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
            <span>Källfil och originaltext endast i RAM</span>
            <span aria-hidden="true">·</span>
            <span>Stöder PDF, Excel, Word och textfiler</span>
          </div>

          {fileError && (
            <div className="ds-card p-3 border-rose-200 bg-rose-50/80 text-rose-800 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{fileError}</span>
            </div>
          )}

          {/* Mode & Rules */}
          <div className="ds-card p-3.5 space-y-3 text-xs">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={maskPersonalIds}
                    onChange={(e) => setMaskPersonalIds(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className="font-medium">Personnummer</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={maskPhones}
                    onChange={(e) => setMaskPhones(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className="font-medium">Telefon</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={maskEmails}
                    onChange={(e) => setMaskEmails(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className="font-medium">E-post</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={maskNames}
                    onChange={(e) => setMaskNames(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className="font-medium">Personnamn</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={maskBankAccounts}
                    onChange={(e) => setMaskBankAccounts(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  <span className="font-medium">Bank / Konto</span>
                </label>
              </div>

              <div className="flex items-center gap-2 min-w-0 lg:w-72">
                <label htmlFor="privacy-allowlist" className="text-slate-500 whitespace-nowrap">
                  Bevara ord:
                </label>
                <input
                  id="privacy-allowlist"
                  type="text"
                  value={allowlistRaw}
                  onChange={(e) => setAllowlistRaw(e.target.value)}
                  placeholder="T.ex. Storgatan, Exempelbolaget"
                  className="w-full px-2.5 py-1 text-xs border border-slate-200 rounded-md bg-white"
                />
              </div>
            </div>

            {/* Contract metadata row for grunddata */}
            <details className="pt-2.5 border-t border-slate-100">
              <summary className="cursor-pointer font-medium">Dokumentuppgifter (valfritt)</summary>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2.5">
                <div>
                  <label
                    htmlFor="privacy-doc-title"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Avtals-ID / Titel
                  </label>
                  <input
                    id="privacy-doc-title"
                    type="text"
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="T.ex. Hyresavtal 2026-04"
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  />
                </div>
                <div>
                  <label
                    htmlFor="privacy-doc-type"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Dokumenttyp
                  </label>
                  <select
                    id="privacy-doc-type"
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="">Välj dokumenttyp</option>
                    {CONTRACT_DOC_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="privacy-doc-prop"
                    className="block text-[11px] font-medium text-slate-600 mb-1"
                  >
                    Fastighet
                  </label>
                  <select
                    id="privacy-doc-prop"
                    value={propertyId}
                    onChange={(e) => setPropertyId(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                  >
                    <option value="">Välj fastighet</option>
                    {sortedProperties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                        {p.objectNo ? ` (${p.objectNo})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </details>
            {onSavePublicRoleContacts && (
              <PublicRoleContactsPanel owners={propertyOwners} saved={publicRoleContacts} onSave={onSavePublicRoleContacts} />
            )}
            {approvedPublicEmails.length > 0 && <p className="text-xs">Godkända funktionsadresser hos {selectedOwner?.name} behålls.</p>}

          </div>

          {/* Live Masking Counters (unboxed metadata) */}
          <div
            className="flex flex-wrap items-center gap-2 text-xs tabular-nums px-1"
            style={{ color: 'var(--ds-muted)' }}
          >
            <span className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
              {result.totalMasked} maskerade
            </span>
            <span aria-hidden="true">·</span>
            <span>Personnummer: {result.counts.personalIds}</span>
            <span aria-hidden="true">·</span>
            <span>Telefon: {result.counts.phones}</span>
            <span aria-hidden="true">·</span>
            <span>E-post: {result.counts.emails}</span>
            <span aria-hidden="true">·</span>
            <span>Namn: {result.counts.names}</span>
            {maskBankAccounts && (
              <>
                <span aria-hidden="true">·</span>
                <span>Konto: {result.counts.bankAccounts}</span>
              </>
            )}
            {fileName && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{fileName}</span>
                {fileUnitLabel && <span>({fileUnitLabel})</span>}
              </>
            )}
          </div>

          {/* Preserved searchable contract facts (only when detected) */}
          {hasHighlights && (
            <div
              className="flex flex-wrap items-center gap-2 text-xs px-1"
              style={{ color: 'var(--ds-muted)' }}
            >
              <span className="font-semibold text-emerald-700">Bevarad avtalsdata:</span>
              {result.contractHighlights.orgNumbers.length > 0 && (
                <span>Org.nr: {result.contractHighlights.orgNumbers.join(', ')}</span>
              )}
              {result.contractHighlights.dates.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Datum: {result.contractHighlights.dates.join(', ')}</span>
                </>
              )}
              {result.contractHighlights.amounts.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Belopp: {result.contractHighlights.amounts.join(', ')}</span>
                </>
              )}
              {result.contractHighlights.noticeTerms.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Uppsägning: {result.contractHighlights.noticeTerms.join(', ')}</span>
                </>
              )}
            </div>
          )}

          {/* Two-column Editor */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="ds-card p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="privacy-source" className="font-semibold text-slate-900">
                  Originaltext
                </label>
                <span className="tabular-nums text-slate-500">{sourceText.length} tecken</span>
              </div>
              <textarea
                id="privacy-source"
                rows={14}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                placeholder="Klistra in text eller öppna en fil..." 
                className="w-full flex-1 px-3 py-2.5 text-xs font-mono border border-slate-200 rounded-lg bg-slate-50/40 focus:outline-none focus:ring-2 focus:ring-teal-600 resize-y"
              />
            </div>

            <div className="ds-card p-4 flex flex-col gap-2">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="privacy-output" className="font-semibold text-slate-900">
                  Avidentifierad text
                </label>
                <span className="tabular-nums text-slate-500">
                  {result.scrubbedText.length} tecken
                </span>
              </div>
              <textarea
                id="privacy-output"
                rows={14}
                readOnly
                value={result.scrubbedText}
                placeholder="Avidentifierad text visas här direkt..."
                className="w-full flex-1 px-3 py-2.5 text-xs font-mono border border-slate-200 rounded-lg bg-white text-slate-900 resize-y"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
};
