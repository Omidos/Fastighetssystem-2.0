import React, { useMemo, useState } from 'react';
import type { Project, Property, WorkOrder } from '../types/index.ts';
import { formatSEK } from '../utils/formatters.ts';
import {
  buildProjectChecklist,
  checklistProgress,
  costOfDoingNothing,
  rankProjectProperties,
  suggestEtapp,
  supplierFollowUpSummary,
  warrantyStatus,
  DEFAULT_ACUTE_SCHABLON,
} from '../utils/projectModule.ts';

/**
 * Projektmodul: viktigaste först — status, nästa checklista-punkt,
 * budget mot kostnaden för att inte åtgärda. Detaljer hopfällda.
 */
export const ProjectModulePanel: React.FC<{
  project: Project;
  properties?: Property[];
  workorders?: WorkOrder[];
  canEdit?: boolean;
  onUpdateProject: (updates: Partial<Project>) => Promise<void>;
  onSwitchTab?: (tab: 'checklists') => void;
}> = ({ project, properties = [], workorders = [], canEdit = true, onUpdateProject, onSwitchTab }) => {
  const [showDetails, setShowDetails] = useState(false);
  const [busy, setBusy] = useState(false);
  const propertyIds = useMemo(
    () => [...new Set([project.propertyId, ...(project.propertyIds || [])].filter(Boolean))],
    [project.propertyId, project.propertyIds]
  );
  const schablon = {
    visitSek: project.acuteVisitSek ?? DEFAULT_ACUTE_SCHABLON.visitSek,
    hourSek: project.acuteHourSek ?? DEFAULT_ACUTE_SCHABLON.hourSek,
    hoursPerCase: 1,
  };
  const ranked = useMemo(
    () => rankProjectProperties(propertyIds, workorders, schablon),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [propertyIds.join(','), workorders, schablon.visitSek, schablon.hourSek]
  );
  const cost = costOfDoingNothing(ranked, project.budgetTotalSek || 0);
  const costPerProperty = propertyIds.length && project.budgetTotalSek
    ? Math.round(project.budgetTotalSek / propertyIds.length)
    : 0;
  const etapp = suggestEtapp(ranked, project.budgetTotalSek || 0, costPerProperty);
  const progress = checklistProgress(project);
  const warranty = warrantyStatus(project.warrantyEndDate);
  const suppliers = supplierFollowUpSummary(project);
  const nameOf = (id: string) => properties.find((p) => p.id === id)?.name || id;
  const hasChecklist = progress.total > 0;

  const addChecklist = async () => {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      await onUpdateProject({ checklists: [...(project.checklists || []), buildProjectChecklist()] });
    } finally { setBusy(false); }
  };

  return (
    <section aria-label="Projektmodul" className="ds-card p-4 space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-bold">Projektet i korthet</h3>
        <span className="text-sm">{project.status} · {propertyIds.length} fastighet{propertyIds.length === 1 ? '' : 'er'}</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
        <div>
          <div className="text-xs uppercase tracking-wide opacity-70">Budget / utfall</div>
          <div className="font-semibold">{formatSEK(project.spentTotalSek || 0)} av {formatSEK(project.budgetTotalSek || 0)}</div>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide opacity-70">Kostnad om vi inte åtgärdar</div>
          <div className="font-semibold">
            {cost.perYearSek > 0
              ? `ca ${formatSEK(cost.perYearSek)}/år i akuta utryckningar`
              : 'Ingen ärendehistorik ännu'}
          </div>
          {cost.paybackYears !== null && cost.perYearSek > 0 && (
            <div>Återbetalningstid ca {cost.paybackYears} år</div>
          )}
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide opacity-70">Garanti</div>
          <div className="font-semibold">{warranty.label}</div>
          {project.serviceAgreementRef && <div>Serviceavtal: {project.serviceAgreementRef}</div>}
        </div>
      </div>

      {hasChecklist ? (
        <div className="text-sm">
          <div className="flex justify-between gap-2">
            <span>Projektchecklista: {progress.done}/{progress.total} klara</span>
            <span>{progress.percent} %</span>
          </div>
          <div className="h-2 rounded bg-black/10 mt-1" role="progressbar" aria-valuenow={progress.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Checklistans framsteg">
            <div className="h-2 rounded bg-emerald-600" style={{ width: `${progress.percent}%` }} />
          </div>
          {progress.nextItem && (
            <p className="mt-2">
              <strong>Nästa steg{progress.currentPhase ? ` (${progress.currentPhase})` : ''}:</strong> {progress.nextItem.title}
              {onSwitchTab && (
                <button type="button" className="ds-btn-secondary ml-2 text-xs" onClick={() => onSwitchTab('checklists')}>
                  Öppna checklistan
                </button>
              )}
            </p>
          )}
        </div>
      ) : (
        <div className="text-sm flex flex-wrap items-center gap-2">
          <span>Ingen projektchecklista ännu — den färdiga listan guidar från behov till uppföljning.</span>
          {canEdit && (
            <button type="button" className="ds-btn-primary text-xs" disabled={busy} onClick={addChecklist}>
              {busy ? 'Skapar…' : 'Skapa projektchecklista'}
            </button>
          )}
        </div>
      )}

      <button
        type="button"
        className="ds-btn-secondary text-xs"
        aria-expanded={showDetails}
        onClick={() => setShowDetails((v) => !v)}
      >
        {showDetails ? 'Dölj detaljer' : 'Mer information: behov, anbud, etapper och uppföljning'}
      </button>

      {showDetails && (
        <div className="space-y-3 text-sm">
          {project.needsAnalysis && <p><strong>Behovsanalys:</strong> {project.needsAnalysis}</p>}
          {project.verksamhetspaverkan && <p><strong>Verksamhetspåverkan:</strong> {project.verksamhetspaverkan}</p>}
          <p><strong>Fastigheter:</strong> {propertyIds.map(nameOf).join(', ')}</p>

          {(project.supplierBids || []).length > 0 && (
            <div>
              <strong>Anbud och leverantörer</strong>
              <ul className="list-disc pl-5">
                {(project.supplierBids || []).map((bid) => (
                  <li key={bid.id}>
                    {bid.supplierName}
                    {bid.amountSek ? ` — ${formatSEK(bid.amountSek)}` : ''}
                    {bid.priceListRef ? ` · prislista ${bid.priceListRef}` : ''}
                    {bid.agreementRef ? ` · avtal ${bid.agreementRef}` : ''}
                    {bid.chosen ? ' · vald' : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {ranked.length > 1 && (
            <div>
              <strong>Rangordning efter besparing och säkerhetsrisk</strong>
              <ol className="list-decimal pl-5">
                {ranked.map((r) => (
                  <li key={r.propertyId}>
                    {nameOf(r.propertyId)} — {r.reasons.join(', ')}
                    {etapp.later.includes(r.propertyId) ? ' · föreslås till senare etapp' : etapp.etapp1.includes(r.propertyId) ? ' · etapp 1' : ''}
                  </li>
                ))}
              </ol>
              <p className="opacity-80">
                Schablon akut utryckning: {formatSEK(schablon.visitSek)} inställelse + {formatSEK(schablon.hourSek)}/timme.
                Säkerhet går alltid före kostnad — en dörr som inte låser åtgärdas direkt.
              </p>
            </div>
          )}

          {suppliers.length > 0 && (
            <div>
              <strong>Uppföljning per leverantör</strong>
              <ul className="list-disc pl-5">
                {suppliers.map((s) => (
                  <li key={s.supplierName}>
                    {s.supplierName}: {s.problems} problem, {s.warrantyCases} garantiärenden
                    {s.agreementFollowed === true ? ', avtal följt' : s.agreementFollowed === false ? ', avtal EJ följt — leverantören får fixa det' : ''}
                    {s.note ? ` — ${s.note}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {project.followUp?.realityNote && <p><strong>Verkligheten efteråt:</strong> {project.followUp.realityNote}</p>}
        </div>
      )}
    </section>
  );
};
