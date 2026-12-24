import { IconActionButton } from './IconActionButton';
import React, { useMemo, useState } from 'react';
import type { Project, ProjectChangeEntry, ProjectNeedsAnalysis, Property, WorkOrder } from '../types/index.ts';
import { formatSEK } from '../utils/formatters.ts';
import {
  blockedItems,
  buildChecklistForProjectType,
  changeLogSummary,
  checklistProgress,
  costOfDoingNothing,
  isRelocationType,
  needsAnalysisApproved,
  needsAnalysisComplete,
  needsChangeRequiresLog,
  rankProjectProperties,
  suggestEtapp,
  supplierFollowUpSummary,
  warrantyStatus,
  DEFAULT_ACUTE_SCHABLON,
} from '../utils/projectModule.ts';
import { isFeatureVisible } from '../utils/projectTypes.ts';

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
  const [needsDraft, setNeedsDraft] = useState<ProjectNeedsAnalysis>(project.needsAnalysisDetail || {});
  const [changeDraft, setChangeDraft] = useState({ description: '', decidedBy: '', costSek: '', delayDays: '', affectedPhases: '', status: 'godkänd' as ProjectChangeEntry['status'] });
  const [panelMessage, setPanelMessage] = useState('');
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
  const relocation = isFeatureVisible(project, 'relocation') ? isRelocationType(project.projectType) : null;
  const allItems = (project.checklists || []).flatMap((c) => c.items || []);
  const blocked = blockedItems(allItems);
  const changes = changeLogSummary(project);
  const needsApproved = needsAnalysisApproved(project.needsAnalysisDetail);

  const addChecklist = async () => {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      await onUpdateProject({ checklists: [...(project.checklists || []), buildChecklistForProjectType(project.projectType)] });
    } finally { setBusy(false); }
  };

  const saveNeeds = async (approve: boolean) => {
    if (!canEdit || busy) return;
    const next: ProjectNeedsAnalysis = approve
      ? { ...needsDraft, approvedAt: new Date().toISOString().slice(0, 10) }
      : needsDraft;
    if (approve && (!next.approvedByName?.trim() || !needsAnalysisComplete(next))) {
      setPanelMessage('Behovsanalysen måste vara komplett och godkännare (namn) ifylld innan verksamheten kan godkänna.');
      return;
    }
    const requiresLog = needsChangeRequiresLog(project.needsAnalysisDetail, next);
    setBusy(true);
    try {
      await onUpdateProject(
        requiresLog
          ? {
              needsAnalysisDetail: next,
              changeLog: [
                ...(project.changeLog || []),
                {
                  id: `chg-${Date.now()}`,
                  description: 'Behovsanalysen ändrad efter verksamhetsgodkännande — se nya svar i behovsanalysen.',
                  decidedBy: next.approvedByName || 'Verksamhet',
                  date: new Date().toISOString().slice(0, 10),
                  affectedPhases: ['Behovsanalys'],
                  status: 'godkänd' as const,
                  afterNeedsApproval: true,
                },
              ],
            }
          : { needsAnalysisDetail: next }
      );
      setPanelMessage(
        requiresLog
          ? 'Sparat. Ändringen efter godkänd behovsanalys har lagts i ändringsloggen.'
          : approve
            ? 'Behovsanalysen är godkänd av verksamheten. Senare ändringar kräver ändringslogg.'
            : 'Behovsanalysen sparad.'
      );
    } finally { setBusy(false); }
  };

  const addChange = async () => {
    if (!canEdit || busy || !changeDraft.description.trim() || !changeDraft.decidedBy.trim()) return;
    const entry: ProjectChangeEntry = {
      id: `chg-${Date.now()}`,
      description: changeDraft.description.trim(),
      decidedBy: changeDraft.decidedBy.trim(),
      date: new Date().toISOString().slice(0, 10),
      costSek: Number(changeDraft.costSek) || undefined,
      delayDays: Number(changeDraft.delayDays) || undefined,
      affectedPhases: changeDraft.affectedPhases.split(',').map((s) => s.trim()).filter(Boolean),
      status: changeDraft.status,
      afterNeedsApproval: needsApproved,
    };
    setBusy(true);
    try {
      await onUpdateProject({ changeLog: [...(project.changeLog || []), entry] });
      setChangeDraft({ description: '', decidedBy: '', costSek: '', delayDays: '', affectedPhases: '', status: 'godkänd' });
      setPanelMessage('Ändringen är registrerad i ändringsloggen.');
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
{isFeatureVisible(project, 'warranty') && (<div>
          <div className="text-xs uppercase tracking-wide opacity-70">Garanti</div>
          <div className="font-semibold">{warranty.label}</div>
          {project.serviceAgreementRef && <div>Serviceavtal: {project.serviceAgreementRef}</div>}
        </div>)}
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
                <IconActionButton action="open" type="button" className="ds-btn-secondary ml-2 text-xs" onClick={() => onSwitchTab('checklists')}>
                  Öppna checklistan
                </IconActionButton>
              )}
            </p>
          )}
        </div>
      ) : (
        <div className="text-sm flex flex-wrap items-center gap-2">
          <span>Ingen projektchecklista ännu — den färdiga listan guidar från behov till uppföljning.</span>
          {canEdit && (
            <IconActionButton action="add" type="button" className="ds-btn-primary text-xs" disabled={busy} onClick={addChecklist}>
              {busy ? 'Skapar…' : 'Skapa projektchecklista'}
            </IconActionButton>
          )}
        </div>
      )}

      {(relocation || changes.total > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
          <div>
            <div className="text-xs uppercase tracking-wide opacity-70">Fas</div>
            <div className="font-semibold">{progress.currentPhase || 'Alla steg klara'}</div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide opacity-70">Blockerade steg</div>
            <div className="font-semibold">
              {blocked.length === 0
                ? 'Inga — rätt ordning hålls'
                : `${blocked.length} väntar (${[...new Set(blocked.map((b) => b.waitingFor))].join(', ')})`}
            </div>
          </div>
          <div>
            <div className="text-xs uppercase tracking-wide opacity-70">Ändringar totalt</div>
            <div className="font-semibold">
              {changes.approved} godkända · {formatSEK(changes.totalCostSek)} · {changes.totalDelayDays} dagars försening
            </div>
            {changes.afterNeedsApproval > 0 && (
              <div>{changes.afterNeedsApproval} efter godkänd behovsanalys</div>
            )}
          </div>
        </div>
      )}

      <button
        type="button"
        className="ds-btn-secondary text-xs"
        aria-expanded={showDetails}
        onClick={() => setShowDetails((v) => !v)}
      >
        {showDetails ? 'Dölj detaljer' : 'Mer information: behovsanalys, ändringslogg, anbud och uppföljning'}
      </button>
      {panelMessage && <p className="text-sm" role="status">{panelMessage}</p>}

      {showDetails && (
        <div className="space-y-4 text-sm">
          {isFeatureVisible(project, 'needsAnalysis') && (
            <fieldset className="space-y-2">
              <legend className="font-bold">Guidad behovsanalys</legend>
              <p className="opacity-80">
                Besluten tas tidigt och godkänns av verksamheten — ändringar efter godkännande
                hamnar automatiskt i ändringsloggen.
                {needsApproved
                  ? ` Godkänd av ${project.needsAnalysisDetail?.approvedByName} (${project.needsAnalysisDetail?.approvedByRole || 'verksamhet'}) ${project.needsAnalysisDetail?.approvedAt}.`
                  : ' Ännu inte godkänd av verksamheten.'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block">Antal dörrar med passage
                  <input type="number" min={0} disabled={!canEdit} value={needsDraft.passageDoors ?? ''} onChange={(e) => setNeedsDraft({ ...needsDraft, passageDoors: Number(e.target.value) || undefined })} className="ds-input mt-1" />
                </label>
                <label className="block">Ingång: tagg, porttelefon eller båda?
                  <select disabled={!canEdit} value={needsDraft.entranceSolution || ''} onChange={(e) => setNeedsDraft({ ...needsDraft, entranceSolution: e.target.value as ProjectNeedsAnalysis['entranceSolution'] })} className="ds-input mt-1">
                    <option value="">Välj</option>
                    <option value="tagg">Bara tagg</option>
                    <option value="porttelefon">Porttelefon</option>
                    <option value="båda">Båda</option>
                  </select>
                </label>
                <label className="block">Larm: sektioner och detektorer
                  <input disabled={!canEdit} value={needsDraft.alarmZones || ''} onChange={(e) => setNeedsDraft({ ...needsDraft, alarmZones: e.target.value })} placeholder="T.ex. 2 sektioner, detektorer i korridor" className="ds-input mt-1" />
                </label>
                <label className="block">Behörigheter: vem ska komma in var?
                  <input disabled={!canEdit} value={needsDraft.accessRights || ''} onChange={(e) => setNeedsDraft({ ...needsDraft, accessRights: e.target.value })} className="ds-input mt-1" />
                </label>
                <label className="block">Verksamhetstider
                  <input disabled={!canEdit} value={needsDraft.operatingHours || ''} onChange={(e) => setNeedsDraft({ ...needsDraft, operatingHours: e.target.value })} placeholder="T.ex. dygnet runt" className="ds-input mt-1" />
                </label>
                <label className="block">Säkerhetskrav
                  <input disabled={!canEdit} value={needsDraft.securityRequirements || ''} onChange={(e) => setNeedsDraft({ ...needsDraft, securityRequirements: e.target.value })} className="ds-input mt-1" />
                </label>
                <label className="block">IT-behov
                  <input disabled={!canEdit} value={needsDraft.itNeeds || ''} onChange={(e) => setNeedsDraft({ ...needsDraft, itNeeds: e.target.value })} placeholder="T.ex. Wi-Fi, 10 nätverksuttag" className="ds-input mt-1" />
                </label>
                <label className="block">Godkänns av (namn, verksamhet)
                  <input disabled={!canEdit} value={needsDraft.approvedByName || ''} onChange={(e) => setNeedsDraft({ ...needsDraft, approvedByName: e.target.value })} className="ds-input mt-1" />
                </label>
                <label className="block">Godkännarens roll
                  <input disabled={!canEdit} value={needsDraft.approvedByRole || ''} onChange={(e) => setNeedsDraft({ ...needsDraft, approvedByRole: e.target.value })} placeholder="T.ex. enhetschef" className="ds-input mt-1" />
                </label>
              </div>
              {canEdit && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={busy} onClick={() => saveNeeds(false)} className="ds-btn-secondary text-xs">Spara behovsanalys</button>
                  <button type="button" disabled={busy} onClick={() => saveNeeds(true)} className="ds-btn-primary text-xs">Verksamheten godkänner</button>
                </div>
              )}
            </fieldset>
          )}

{isFeatureVisible(project, 'changeLog') && (<div className="space-y-2">
            <strong>Ändringslogg</strong>
            <p className="opacity-80">
              Sena ändringar blir synliga och beslutade: totalt {formatSEK(changes.totalCostSek)} och{' '}
              {changes.totalDelayDays} dagars försening från godkända ändringar
              {changes.afterNeedsApproval > 0 ? `, varav ${changes.afterNeedsApproval} efter godkänd behovsanalys` : ''}.
            </p>
            {(project.changeLog || []).length > 0 ? (
              <ul className="space-y-1">
                {(project.changeLog || []).map((c) => (
                  <li key={c.id} className="border-l-2 border-amber-400 pl-2">
                    <strong>{c.date}</strong> · {c.description}
                    <span className="opacity-80">
                      {' '}— beslutad av {c.decidedBy}, {c.status}
                      {c.costSek ? `, ${formatSEK(c.costSek)}` : ''}
                      {c.delayDays ? `, +${c.delayDays} dagar` : ''}
                      {c.affectedPhases?.length ? `, påverkar: ${c.affectedPhases.join(', ')}` : ''}
                      {c.afterNeedsApproval ? ', efter godkänd behovsanalys' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Inga ändringar registrerade ännu.</p>
            )}
            {canEdit && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label className="block sm:col-span-2">Ny ändring
                  <input value={changeDraft.description} onChange={(e) => setChangeDraft({ ...changeDraft, description: e.target.value })} placeholder="T.ex. Passage utökas från 3 till 5 dörrar" className="ds-input mt-1" />
                </label>
                <label className="block">Beslutad av
                  <input value={changeDraft.decidedBy} onChange={(e) => setChangeDraft({ ...changeDraft, decidedBy: e.target.value })} className="ds-input mt-1" />
                </label>
                <label className="block">Status
                  <select value={changeDraft.status} onChange={(e) => setChangeDraft({ ...changeDraft, status: e.target.value as ProjectChangeEntry['status'] })} className="ds-input mt-1">
                    <option value="förslag">Förslag</option>
                    <option value="godkänd">Godkänd</option>
                    <option value="avslagen">Avslagen</option>
                  </select>
                </label>
                <label className="block">Kostnadskonsekvens (kr)
                  <input type="number" min={0} value={changeDraft.costSek} onChange={(e) => setChangeDraft({ ...changeDraft, costSek: e.target.value })} className="ds-input mt-1" />
                </label>
                <label className="block">Tidskonsekvens (dagar)
                  <input type="number" min={0} value={changeDraft.delayDays} onChange={(e) => setChangeDraft({ ...changeDraft, delayDays: e.target.value })} className="ds-input mt-1" />
                </label>
                <label className="block sm:col-span-2">Påverkade steg/faser (kommaseparerat)
                  <input value={changeDraft.affectedPhases} onChange={(e) => setChangeDraft({ ...changeDraft, affectedPhases: e.target.value })} placeholder="T.ex. Passage, Larm" className="ds-input mt-1" />
                </label>
                <IconActionButton action="add" type="button" disabled={busy || !changeDraft.description.trim() || !changeDraft.decidedBy.trim()} onClick={addChange} className="ds-btn-primary text-xs justify-self-start">
                  Registrera ändring
                </IconActionButton>
              </div>
            )}
          </div>)}
          {isFeatureVisible(project, 'needsAnalysis') && project.needsAnalysis && <p><strong>Behovsanalys (text):</strong> {project.needsAnalysis}</p>}
          {project.verksamhetspaverkan && <p><strong>Verksamhetspåverkan:</strong> {project.verksamhetspaverkan}</p>}
          <p><strong>Fastigheter:</strong> {propertyIds.map(nameOf).join(', ')}</p>

{isFeatureVisible(project, 'supplierBids') && (
            <div>
              <strong>Anbud och leverantörer</strong>
              {(project.supplierBids || []).length === 0 && <p className="opacity-80">Inga anbud registrerade ännu.</p>}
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
