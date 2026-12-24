import { IconActionButton } from './IconActionButton';
import React, { useMemo, useState } from 'react';
import { Bug, X } from 'lucide-react';
import type { ModuleConfig } from '../types/index.ts';
import {
  approveBugReport,
  buildBugReport,
  bugReportMarkdown,
  canSyncBugReport,
  DEFAULT_BUG_REPORT_SETTINGS,
  githubIssueUrl,
  type BugReport,
} from '../utils/bugReport.ts';

/**
 * Diskret "Anmäl bugg" i sidfoten. Rapporten tvättas, förhandsvisas exakt,
 * sparas i lokal kö — ingenting skickas automatiskt. Admin godkänner varje
 * rapport innan GitHub-synk (förifylld issue-länk, ingen token).
 */
export const BugReportButton: React.FC<{
  moduleConfig: ModuleConfig;
  currentModule: string;
  appVersion: string;
  language: string;
  isAdmin: boolean;
  onSaveConfig: (updates: Partial<ModuleConfig>) => Promise<void> | void;
}> = ({ moduleConfig, currentModule, appVersion, language, isAdmin, onSaveConfig }) => {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', description: '', steps: '', expected: '', actual: '' });
  const [saved, setSaved] = useState(false);
  const settings = moduleConfig.bugReportSettings || DEFAULT_BUG_REPORT_SETTINGS;
  const queue = moduleConfig.bugReports || [];
  const forbidden = [moduleConfig.orgName || '', moduleConfig.orgCity || '', moduleConfig.setup?.contactName || '', moduleConfig.setup?.contactEmail || ''];
  const preview = useMemo(
    () => buildBugReport({ ...form, module: currentModule, appVersion, language }, forbidden),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [form, currentModule, appVersion, language, moduleConfig.orgName, moduleConfig.orgCity],
  );

  const saveQueue = (reports: BugReport[]) => onSaveConfig({ bugReports: reports });
  const submit = async () => {
    await saveQueue([preview, ...queue]);
    setSaved(true);
    setForm({ title: '', description: '', steps: '', expected: '', actual: '' });
  };

  return (
    <>
      <IconActionButton
        type="button"
        className="inline-flex items-center gap-1 cursor-pointer hover:underline"
        title="Anmäl bugg (anonymiserad, sparas lokalt först)"
        aria-label="Anmäl bugg"
        onClick={() => { setOpen(true); setSaved(false); }}
      >
        <Bug size={14} aria-hidden="true" />
        <span className="hidden sm:inline">Anmäl bugg</span>
      </IconActionButton>
      {open && (
        <div className="ds-modal-backdrop" role="dialog" aria-modal="true" aria-label="Anmäl bugg" onClick={() => setOpen(false)}>
          <div className="ds-modal-panel max-w-lg" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-3.5 border-b flex items-center justify-between" style={{ borderColor: 'var(--ds-border-soft)' }}>
              <h3 className="text-base font-bold" style={{ color: 'var(--ds-ink-strong)' }}>Anmäl bugg</h3>
              <IconActionButton action="close" type="button" className="ds-icon-btn ds-btn-secondary cursor-pointer" title="Stäng" aria-label="Stäng" onClick={() => setOpen(false)}>
                <X className="w-4 h-4" aria-hidden="true" />
              </IconActionButton>
            </div>
            <div className="p-5 space-y-3 text-sm overflow-y-auto">
              <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                Rapporten tvättas automatiskt: inga personuppgifter, ingen IP,
                ingen verksamhet/förvaltning/ort följer med. Den sparas bara i
                lokal kö här — ingenting skickas automatiskt. Admin granskar
                och godkänner innan eventuell GitHub-synk.
              </p>
              {(['title', 'description', 'steps', 'expected', 'actual'] as const).map((field) => (
                <label key={field} className="block text-xs font-semibold">
                  {{ title: 'Titel', description: 'Beskrivning', steps: 'Steg för att återskapa', expected: 'Förväntat', actual: 'Faktiskt' }[field]}
                  {field === 'title' ? (
                    <input className="ds-input mt-1 w-full" value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} />
                  ) : (
                    <textarea className="ds-input mt-1 w-full" rows={2} value={form[field]} onChange={(e) => setForm({ ...form, [field]: e.target.value })} />
                  )}
                </label>
              ))}
              <div>
                <p className="text-xs font-semibold">Exakt förhandsvisning (detta sparas/skickas):</p>
                <pre className="mt-1 whitespace-pre-wrap rounded-lg border p-2 text-[11px]" style={{ borderColor: 'var(--ds-border-soft)', backgroundColor: 'var(--ds-surface-2)' }}>
                  {bugReportMarkdown(preview)}
                </pre>
              </div>
              <button type="button" className="ds-btn-primary px-3 py-1.5 text-xs cursor-pointer" disabled={!form.title.trim()} onClick={() => void submit()}>
                Spara i lokal kö
              </button>
              {saved && <p role="status" className="text-xs">Sparad lokalt. Tack!</p>}

              {isAdmin && (
                <div className="border-t pt-3 space-y-2" style={{ borderColor: 'var(--ds-border-soft)' }}>
                  <p className="text-xs font-bold">Admin: buggkö ({queue.length})</p>
                  <label className="flex items-center gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={settings.githubSyncEnabled}
                      onChange={(e) => void onSaveConfig({ bugReportSettings: { ...settings, githubSyncEnabled: e.target.checked } })}
                    />
                    Tillåt GitHub-synk av godkända rapporter (standard: av)
                  </label>
                  <label className="block text-xs">
                    GitHub-repo
                    <input
                      className="ds-input mt-1 w-full"
                      value={settings.repo}
                      onChange={(e) => void onSaveConfig({ bugReportSettings: { ...settings, repo: e.target.value } })}
                    />
                  </label>
                  {queue.map((report) => (
                    <div key={report.id} className="rounded-lg border p-2 text-xs space-y-1" style={{ borderColor: 'var(--ds-border-soft)' }}>
                      <p><strong>{report.title}</strong> · {report.module} · {report.status}</p>
                      <div className="flex flex-wrap gap-2">
                        {report.status === 'queued' && (
                          <button type="button" className="ds-btn-secondary px-2 py-1 cursor-pointer" onClick={() => void saveQueue(queue.map((r) => r.id === report.id ? approveBugReport(r, true) : r))}>
                            Godkänn
                          </button>
                        )}
                        {canSyncBugReport(report, settings, true) && (
                          <a className="ds-btn-primary px-2 py-1" href={githubIssueUrl(report, settings)} target="_blank" rel="noopener noreferrer"
                            onClick={() => void saveQueue(queue.map((r) => r.id === report.id ? { ...r, status: 'synced' as const, syncedAt: new Date().toISOString() } : r))}>
                            Skapa GitHub-issue
                          </a>
                        )}
                        <IconActionButton action="copy" type="button" className="ds-btn-secondary px-2 py-1 cursor-pointer"
                          onClick={() => void navigator.clipboard?.writeText(bugReportMarkdown(report))}>
                          Kopiera anonymiserad rapport
                        </IconActionButton>
                        <IconActionButton action="delete" type="button" className="ds-btn-secondary px-2 py-1 cursor-pointer"
                          onClick={() => void saveQueue(queue.filter((r) => r.id !== report.id))}>
                          Ta bort
                        </IconActionButton>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
};
