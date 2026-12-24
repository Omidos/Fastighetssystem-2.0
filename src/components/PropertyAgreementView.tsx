import { IconActionButton } from './IconActionButton';
import { useId, useState, type ReactNode } from 'react';
import { ExternalLink, Eye, Pencil } from 'lucide-react';
import type { Property, PropertyDoc } from '../types/index.ts';
import { formatDate, formatSEK } from '../utils/formatters.ts';
import { sanitizeExternalUrl } from '../utils/lokalModel.ts';
import { readPropertyDesignation } from '../utils/propertyDesignation.ts';

const tabs = [
  { id: 'amounts', label: 'Avtalsbelopp' },
  { id: 'terms', label: 'Övriga avtalsvillkor' },
  { id: 'documents', label: 'Dokument' },
] as const;
type Tab = (typeof tabs)[number]['id'];
type Field = [label: string, value: ReactNode];

function AgreementFields({ fields }: { fields: Field[] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
      {fields.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-[var(--ds-muted)]">{label}</dt>
          <dd className="mt-0.5 break-words font-medium text-[var(--ds-ink-strong)]">
            {value === '' || value == null ? '–' : value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function DocumentRows({ title, documents, occupancyNames, onOpenFile }: {
  title: string;
  documents: PropertyDoc[];
  occupancyNames: ReadonlyMap<string, string>;
  onOpenFile: (doc: PropertyDoc) => void;
}) {
  if (!documents.length) return null;
  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold text-[var(--ds-ink-strong)]">{title} ({documents.length})</h4>
      <div className="overflow-x-auto rounded-lg border border-[var(--ds-border)]">
        <table className="w-full border-collapse text-left text-xs" aria-label={title}>
          <thead>
            <tr className="border-b border-[var(--ds-border)] text-[var(--ds-muted)] bg-[var(--ds-surface-2)]">
              {['Dokumentnamn', 'Dokumenttyp', 'Giltig till', 'Detaljer'].map(label =>
                <th scope="col" key={label} className="whitespace-nowrap px-2.5 py-2 font-medium sm:px-4">{label}</th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--ds-border-soft)]">
            {documents.map(doc => {
              const docLink = sanitizeExternalUrl(doc.link);
              const scope = doc.occupancyId ? occupancyNames.get(doc.occupancyId) : '';
              return (
                <tr key={doc.id} className="hover:bg-[var(--ds-surface-2)]">
                  <th scope="row" className="px-2.5 py-2 font-medium sm:px-4">
                    <span className="break-words">{doc.title}</span>
                    {scope && <span className="block text-[var(--ds-muted)]">{scope}</span>}
                  </th>
                  <td className="px-2.5 py-2 sm:px-4">{doc.kind}</td>
                  <td className="whitespace-nowrap px-2.5 py-2 sm:px-4">{formatDate(doc.validTo)}</td>
                  <td className="px-2.5 py-2 sm:px-4">
                    <details>
                      <summary className="cursor-pointer text-[var(--ds-accent)] hover:underline" aria-label={`Detaljer för ${doc.title}`}>Detaljer</summary>
                      <div className="flex flex-col items-start gap-1 pt-1.5">
                        {doc.version && <span className="text-[var(--ds-muted)]">Version {doc.version}</span>}
                        {doc.fileId && <button type="button" className="inline-flex items-center gap-1 text-[var(--ds-accent)] hover:underline" onClick={() => onOpenFile(doc)} aria-label={`Öppna fil: ${doc.title}`}>
                          <Eye className="h-4 w-4 shrink-0" aria-hidden="true" /> {doc.fileName || 'Öppna fil'}
                        </button>}
                        {docLink && <a className="inline-flex items-center gap-1 text-[var(--ds-accent)] hover:underline" href={docLink} target="_blank" rel="noopener noreferrer" aria-label={`Öppna länk: ${doc.title}`}>
                          <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" /> Öppna länk
                        </a>}
                        {!doc.fileId && !docLink && <span className="text-[var(--ds-muted)]">Ingen fil eller webblänk.</span>}
                      </div>
                    </details>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PropertyAgreementView({ property, documents, occupancyNames, onEdit, onOpenFile, onManageDocuments, onManageDrawings }: {
  property: Property;
  documents: PropertyDoc[];
  occupancyNames: ReadonlyMap<string, string>;
  onEdit?: () => void;
  onOpenFile: (doc: PropertyDoc) => void;
  onManageDocuments: () => void;
  onManageDrawings: () => void;
}) {
  const id = useId();
  const [tab, setTab] = useState<Tab>('amounts');
  const currentDocuments = documents
    .filter(doc => doc.propertyId === property.id && !doc.archived)
    .sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt.localeCompare(a.createdAt));
  const leaseDocuments = currentDocuments.filter(doc => doc.kind === 'Hyresavtal');
  const drawings = currentDocuments.filter(doc => doc.kind === 'Ritning');
  const rentDocuments = currentDocuments.filter(doc => doc.kind === 'Hyresunderlag');
  const link = sanitizeExternalUrl(property.contractLink);
  const externalLinkDuplicated = Boolean(link && leaseDocuments.some(doc => sanitizeExternalUrl(doc.link) === link));
  const amounts: Array<[string, number | undefined]> = [
    ['Grundhyra per år', property.baseRentYearSek],
    ['Värme och media', property.heatMediaSupplementSek],
    ['Fastighetsskatt', property.propertyTaxSupplementSek],
    ['Ombyggnadstillägg', property.remodelingSupplementSek],
  ];
  const amountFields: Field[] = amounts.flatMap(([label, amount]) =>
    typeof amount === 'number' && Number.isFinite(amount) ? [[label, formatSEK(amount)]] : []);
  if (typeof property.vatPercent === 'number' && Number.isFinite(property.vatPercent)) {
    amountFields.push(['Moms', `${property.vatPercent} %`]);
  }
  const terms: Field[] = [
    ['Avtalstid', property.contractTerm],
    ['Uppsägningstid', property.noticePeriod],
    ['Automatisk förlängning', typeof property.leaseAutoRenew === 'boolean' ? (property.leaseAutoRenew ? 'Ja' : 'Nej') : null],
    ['Indexklausul', typeof property.indexClausePercent === 'number' && Number.isFinite(property.indexClausePercent) ? `${property.indexClausePercent} %` : null],
    ['Notering om uppsägning', property.noticeDeadlineNote],
  ];
  return (
    <section aria-labelledby={`${id}-heading`} className="ds-card p-5 space-y-4">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--ds-border-soft)] pb-2">
        <h3 id={`${id}-heading`} className="text-sm font-semibold text-[var(--ds-ink-strong)]">Hyresavtal</h3>
        {onEdit && (
          <IconActionButton action="edit" type="button" className="ds-icon-btn ds-btn-secondary" aria-label="Redigera avtalsuppgifter" title="Redigera avtalsuppgifter" onClick={onEdit}>
            <Pencil className="h-4 w-4" aria-hidden="true" />
          </IconActionButton>
        )}
      </div>
      <AgreementFields fields={[
        ['Avtalsnummer', property.contractNumber],
        ['Gäller från', formatDate(property.contractFrom)],
        [property.contractTo || !property.contractEndYear ? 'Gäller till' : 'Avtalets slutår', property.contractTo ? formatDate(property.contractTo) : property.contractEndYear],
        ['Säg upp senast', formatDate(property.noticeDeadline)],
        ['Objektnr', property.objectNo],
        ['Fastighetsbeteckning', readPropertyDesignation(property)],
      ]} />

      <div className="space-y-3 border-t border-[var(--ds-border-soft)] pt-3">
        <div className="ds-detail-tabs" role="tablist" aria-label="Avtalets innehåll" onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
          const current = tabs.findIndex(t => t.id === tab);
          const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1
            : (current + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
          e.preventDefault();
          e.stopPropagation();
          setTab(tabs[next].id);
          e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
        }}>
          {tabs.map(({ id: key, label }) => (
            <button type="button" key={key} id={`${id}-tab-${key}`} role="tab"
              aria-selected={tab === key} aria-controls={tab === key ? `${id}-panel` : undefined}
              tabIndex={tab === key ? 0 : -1} onClick={() => setTab(key)} className="ds-detail-tab">
              {label}
            </button>
          ))}
        </div>
        <div id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${tab}`} tabIndex={0} className="min-h-12">
          {tab === 'amounts' && (amountFields.length > 0
            ? <AgreementFields fields={amountFields} />
            : <p className="text-xs text-[var(--ds-muted)]">Inga avtalsbelopp registrerade.</p>)}
          {tab === 'terms' && <AgreementFields fields={terms} />}
          {tab === 'documents' && (
            <div className="space-y-3">
              <DocumentRows title="Hyresavtal" documents={leaseDocuments} occupancyNames={occupancyNames} onOpenFile={onOpenFile} />
              {link && !externalLinkDuplicated && (
                <details className="text-xs">
                  <summary className="cursor-pointer text-[var(--ds-accent)] hover:underline">Detaljer för avtalets länk</summary>
                  <a className="mt-1.5 inline-flex items-center gap-1 text-[var(--ds-accent)] hover:underline" href={link} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="h-4 w-4" aria-hidden="true" /> Öppna avtalets länk
                  </a>
                </details>
              )}
              {leaseDocuments.length === 0 && !link && <p className="text-xs text-[var(--ds-muted)]">Inga hyresavtal kopplade till lokalen.</p>}
              <DocumentRows title="Hyresunderlag" documents={rentDocuments} occupancyNames={occupancyNames} onOpenFile={onOpenFile} />
              <DocumentRows title="Lokalens ritningar" documents={drawings} occupancyNames={occupancyNames} onOpenFile={onOpenFile} />
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={onManageDocuments} className="ds-btn-secondary">Till lokalens dokument</button>
                {drawings.length > 0 && <button type="button" onClick={onManageDrawings} className="ds-btn-secondary">Till Ritningar</button>}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
