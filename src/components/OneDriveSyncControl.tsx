import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  Check,
  CheckCircle2,
  Cloud,
  CloudOff,
  Download,
  FolderSync,
  RefreshCw,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  api,
  type OneDriveSyncStatus,
} from '../services/api.ts';
import type { AuthMode } from '../types/index.ts';

interface OneDriveSyncControlProps {
  authMode?: AuthMode;
  activeUserName: string;
  onDataReloaded?: () => Promise<void>;
  hideTrigger?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onStatusChange?: (status: OneDriveSyncStatus | null) => void;
}

interface SyncToastState {
  id: number;
  message: string;
  isConflict?: boolean;
}

const OP_LABELS: Record<string, string> = {
  create: 'Skapad',
  patch: 'Ändrad',
  delete: 'Raderad',
};

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return 'Aldrig';
  try {
    return new Date(iso).toLocaleString('sv-SE', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso.slice(0, 19).replace('T', ' ');
  }
}

export const OneDriveSyncControl: React.FC<OneDriveSyncControlProps> = ({
  authMode,
  activeUserName,
  onDataReloaded,
  hideTrigger = false,
  open,
  onOpenChange,
  onStatusChange,
}) => {
  const [internalModalOpen, setInternalModalOpen] = useState(false);
  const isControlled = open !== undefined;
  const modalOpen = isControlled ? open : internalModalOpen;
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  const setModalOpen = useCallback(
    (next: boolean) => {
      if (!isControlled) setInternalModalOpen(next);
      onOpenChangeRef.current?.(next);
    },
    [isControlled]
  );

  const [status, setStatus] = useState<OneDriveSyncStatus | null>(null);
  const [syncDirInput, setSyncDirInput] = useState('');
  const [userNameInput, setUserNameInput] = useState(activeUserName || '');
  const [enabledInput, setEnabledInput] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [toast, setToast] = useState<SyncToastState | null>(null);

  const onDataReloadedRef = useRef(onDataReloaded);
  onDataReloadedRef.current = onDataReloaded;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const formDirtyRef = useRef(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, isConflict = false) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ id: Date.now(), message, isConflict });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 6000);
  }, []);

  const applyStatusSnapshot = useCallback(
    (next: OneDriveSyncStatus) => {
      setStatus(next);
      onStatusChangeRef.current?.(next);
      if (!formDirtyRef.current) {
        setSyncDirInput(next.config.syncDir || '');
        setUserNameInput(next.config.userName || activeUserName || '');
        setEnabledInput(Boolean(next.config.enabled));
      }
    },
    [activeUserName]
  );

  const refreshStatus = useCallback(async () => {
    if (authMode && authMode !== 'express') return;
    try {
      const data = await api.getSyncStatus();
      applyStatusSnapshot(data);
    } catch {
      // Ignore transient offline errors
    }
  }, [authMode, applyStatusSnapshot]);

  // Initial fetch + live EventSource('/api/sync/stream') subscription
  useEffect(() => {
    if (authMode && authMode !== 'express') return;
    let active = true;
    void refreshStatus();

    if (typeof EventSource === 'undefined') return;
    const es = new EventSource('/api/sync/stream', { withCredentials: true });

    const handleSyncEvent = (ev: MessageEvent) => {
      if (!active) return;
      try {
        const data = JSON.parse(ev.data) as {
          count?: number;
          authors?: string[];
          conflictCount?: number;
        };
        const count = Number(data.count || 0);
        const authors = Array.isArray(data.authors) && data.authors.length > 0
          ? data.authors.join(', ')
          : 'kollega';
        if (count > 0) {
          const noun = count === 1 ? 'ny ändring' : 'nya ändringar';
          const suffix =
            data.conflictCount && data.conflictCount > 0
              ? ` (${data.conflictCount} konflikt att granska)`
              : '';
          showToast(
            `OneDrive-synk: ${count} ${noun} från ${authors}${suffix}`,
            Boolean(data.conflictCount && data.conflictCount > 0)
          );
          void onDataReloadedRef.current?.();
          void refreshStatus();
        }
      } catch {
        // Ignore malformed SSE payload
      }
    };

    const handleStatusEvent = (ev: MessageEvent) => {
      if (!active) return;
      try {
        const next = JSON.parse(ev.data) as OneDriveSyncStatus;
        if (next && next.config) {
          applyStatusSnapshot(next);
        }
      } catch {
        // Ignore malformed status event
      }
    };

    es.addEventListener('sync', handleSyncEvent as EventListener);
    es.addEventListener('status', handleStatusEvent as EventListener);

    return () => {
      active = false;
      es.removeEventListener('sync', handleSyncEvent as EventListener);
      es.removeEventListener('status', handleStatusEvent as EventListener);
      es.close();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [authMode, applyStatusSnapshot, refreshStatus, showToast]);

  // Refresh status & reset form dirty state when modal opens
  useEffect(() => {
    if (!modalOpen) return;
    formDirtyRef.current = false;
    setFeedback(null);
    void refreshStatus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setModalOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modalOpen, refreshStatus, setModalOpen]);

  if (authMode && authMode !== 'express') return null;

  const isActive = Boolean(status?.active);
  const conflictCount = status?.conflictCount ?? 0;
  const outboxCount = status?.outboxCount ?? 0;
  const pendingCount = status?.pendingCount ?? 0;

  const tooltipText =
    conflictCount > 0
      ? `OneDrive Team-Synk (${conflictCount} konflikt${conflictCount === 1 ? '' : 'er'})`
      : isActive
      ? 'OneDrive Team-Synk: Aktiv'
      : 'OneDrive Team-Synk: Inaktiv';

  const handleSaveConfig = async (overrideEnabled?: boolean) => {
    setBusyAction('config');
    setFeedback(null);
    try {
      const nextEnabled = overrideEnabled !== undefined ? overrideEnabled : enabledInput;
      const res = await api.updateSyncConfig({
        syncDir: syncDirInput.trim(),
        userName: userNameInput.trim() || activeUserName || 'Användare',
        enabled: nextEnabled,
      });
      formDirtyRef.current = false;
      applyStatusSnapshot(res.status);
      setFeedback({
        kind: 'ok',
        text: nextEnabled
          ? 'OneDrive Team-Synk aktiverad och mappstruktur (base/events/archive) verifierad.'
          : 'OneDrive Team-Synk pausad. Lokala ändringar fortsätter sparas i din lokala fastighet.db.',
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Kunde inte spara synkinställningarna.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncNow = async () => {
    setBusyAction('sync');
    setFeedback(null);
    try {
      const res = await api.triggerSyncNow();
      applyStatusSnapshot(res.status);
      if (res.scan.appliedCount > 0) {
        void onDataReloadedRef.current?.();
      }
      setFeedback({
        kind: 'ok',
        text:
          res.scan.appliedCount > 0
            ? `Synk klar: ${res.scan.appliedCount} nya händelser lästes in.`
            : 'Synk klar: allt är redan uppdaterat.',
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Synkroniseringen misslyckades.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRepublish = async () => {
    if (!window.confirm('Skicka alla lokalt arkiverade fastigheter och verksamheter på nytt? Detta ändrar inga originalposter, men arkiveringen överförs till kollegorna.')) return;
    setBusyAction('repair');
    try {
      const result = await api.republishArchivedRecords();
      setFeedback({kind:'ok',text:`${result.sent} arkiveringar skickade, ${result.queued} i lokal utkö.`});
      applyStatusSnapshot(await api.getSyncStatus());
    } catch (error) {setFeedback({kind:'err',text:error instanceof Error ? error.message : 'Kunde inte skicka arkiveringar.'});}
    finally {setBusyAction(null);}
  };

  const handleCompact = async () => {
    setBusyAction('compact');
    setFeedback(null);
    try {
      const res = await api.compactSyncSnapshot();
      applyStatusSnapshot(res.status);
      setFeedback({
        kind: 'ok',
        text: `Nytt nuläge (base/fastighet-base.db) publicerat till kollegor och ${res.compact.archivedCount} händelsefiler arkiverade.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Kunde inte komprimera snapshot.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSimulate = async () => {
    setBusyAction('simulate');
    setFeedback(null);
    try {
      const res = await api.simulateColleagueSync({ colleagueName: 'Kollega' });
      applyStatusSnapshot(res.status);
      setFeedback({
        kind: 'ok',
        text: `Skrev kollega-fil (${res.simulated.fileName}) i events/. Bakgrundsbevakaren plockar upp den inom 3 sek.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Kunde inte simulera kollega.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleClearConflicts = async (conflictId?: string) => {
    setBusyAction('conflicts');
    setFeedback(null);
    try {
      const res = await api.clearSyncConflicts(conflictId);
      applyStatusSnapshot(res.status);
      setFeedback({
        kind: 'ok',
        text: conflictId ? 'Konflikten kvitterades.' : 'Alla synkkonflikter kvitterades.',
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Kunde inte kvittera konflikter.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportDb = async () => {
    setBusyAction('export');
    setFeedback(null);
    try {
      const blob = await api.exportSqliteDbFile();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fastighet-${new Date().toISOString().slice(0, 10)}.db`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setFeedback({ kind: 'ok', text: 'Atomisk kopia av fastighet.db laddades ner.' });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Kunde inte exportera fastighet.db.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <>
      {/* Compact topbar status indicator (hidden when merged into Navbar's unified DB & Sync button) */}
      {!hideTrigger && (
        <IconActionButton
          type="button"
          onClick={() => {
            formDirtyRef.current = false;
            setFeedback(null);
            setModalOpen(true);
            void refreshStatus();
          }}
          data-tooltip={tooltipText}
          aria-label={tooltipText}
          className="ds-topbar-btn relative inline-flex items-center justify-center gap-1.5 px-2 h-9 cursor-pointer shrink-0"
          style={
            conflictCount > 0
              ? {
                  backgroundColor: 'color-mix(in srgb, var(--ds-warn) 14%, var(--ds-surface))',
                  borderColor: 'color-mix(in srgb, var(--ds-warn) 40%, transparent)',
                  color: 'var(--ds-warn)',
                }
              : isActive
              ? {
                  borderColor: 'color-mix(in srgb, var(--ds-ok) 38%, transparent)',
                }
              : undefined
          }
        >
          {isActive ? (
            <Cloud className="w-4 h-4 shrink-0" style={{ color: conflictCount > 0 ? 'var(--ds-warn)' : 'var(--ds-ok)' }} aria-hidden="true" />
          ) : (
            <CloudOff className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-muted)' }} aria-hidden="true" />
          )}
          <span className="hidden xl:inline text-xs font-semibold whitespace-nowrap">
            Team-Synk
          </span>
          {conflictCount > 0 && (
            <span
              className="text-[10px] font-bold tabular-nums px-1 py-0.2 rounded"
              style={{ backgroundColor: 'var(--ds-warn)', color: '#fff' }}
            >
              {conflictCount}
            </span>
          )}
          {conflictCount === 0 && (outboxCount > 0 || pendingCount > 0) && (
            <span
              aria-hidden="true"
              className="absolute right-1 top-1 h-2 w-2 rounded-full"
              style={{ backgroundColor: 'var(--ds-accent)' }}
            />
          )}
        </IconActionButton>
      )}

      {/* Live SSE toast notification */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 right-4 z-[80] max-w-sm rounded-xl border px-3.5 py-2.5 shadow-lg flex items-center gap-2.5 text-xs"
          style={{
            backgroundColor: 'var(--ds-surface)',
            borderColor: toast.isConflict ? 'var(--ds-warn)' : 'var(--ds-ok)',
            color: 'var(--ds-ink-strong)',
          }}
        >
          {toast.isConflict ? (
            <AlertTriangle className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-warn)' }} />
          ) : (
            <FolderSync className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-ok)' }} />
          )}
          <span className="font-semibold leading-snug">{toast.message}</span>
          <IconActionButton action="close"
            type="button"
            onClick={() => setToast(null)}
            aria-label="Stäng synknotis"
            className="p-1 rounded hover:bg-[var(--ds-surface-hover)] cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </IconActionButton>
        </div>
      )}

      {/* OneDrive Team-Synk Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 bg-black/50 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="onedrive-sync-title"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl border shadow-2xl overflow-hidden"
            style={{
              backgroundColor: 'var(--ds-surface)',
              borderColor: 'var(--ds-border)',
              color: 'var(--ds-ink)',
            }}
          >
            {/* Header (sibling to scrollable body, never sticky over content) */}
            <div
              className="flex items-center justify-between gap-3 px-4 py-3.5 border-b shrink-0"
              style={{ borderColor: 'var(--ds-border)' }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: isActive
                      ? 'color-mix(in srgb, var(--ds-ok) 12%, var(--ds-surface))'
                      : 'var(--ds-surface-alt)',
                    borderColor: isActive
                      ? 'color-mix(in srgb, var(--ds-ok) 35%, transparent)'
                      : 'var(--ds-border)',
                  }}
                >
                  <FolderSync
                    className="w-4 h-4"
                    style={{ color: isActive ? 'var(--ds-ok)' : 'var(--ds-accent)' }}
                  />
                </span>
                <div className="min-w-0">
                  <h2
                    id="onedrive-sync-title"
                    className="text-sm font-bold truncate"
                    style={{ color: 'var(--ds-ink-strong)' }}
                  >
                    OneDrive Team-Synk (Append-Only Event-Sync)
                  </h2>
                  <p className="text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                    Lokal SQLite (WAL) + oföränderliga händelsefiler i delad OneDrive-mapp
                  </p>
                </div>
              </div>
              <IconActionButton action="close"
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Stäng dialog"
                className="ds-topbar-btn w-8 h-8 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              {/* KPI summary row */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div
                  className="rounded-xl border p-2.5"
                  style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface-alt)' }}
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                    Status
                  </div>
                  <div className="mt-1 font-bold flex items-center gap-1.5" style={{ color: isActive ? 'var(--ds-ok)' : 'var(--ds-ink-strong)' }}>
                    {isActive ? <CheckCircle2 className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
                    <span>{isActive ? 'Aktiv (SSE)' : 'Pausad'}</span>
                  </div>
                </div>
                <div
                  className="rounded-xl border p-2.5"
                  style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface-alt)' }}
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                    Väntande / Inlästa
                  </div>
                  <div className="mt-1 font-bold tabular-nums" style={{ color: 'var(--ds-ink-strong)' }}>
                    {pendingCount} väntar · {status?.appliedCount ?? 0} inlästa
                  </div>
                </div>
                <div
                  className="rounded-xl border p-2.5"
                  style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface-alt)' }}
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                    Offline-utkorg
                  </div>
                  <div className="mt-1 font-bold tabular-nums" style={{ color: outboxCount > 0 ? 'var(--ds-warn)' : 'var(--ds-ink-strong)' }}>
                    {outboxCount} st · Gen {status?.generation ?? 0}
                  </div>
                </div>
                <div
                  className="rounded-xl border p-2.5"
                  style={{
                    borderColor: conflictCount > 0 ? 'var(--ds-warn)' : 'var(--ds-border)',
                    backgroundColor: conflictCount > 0
                      ? 'color-mix(in srgb, var(--ds-warn) 10%, var(--ds-surface))'
                      : 'var(--ds-surface-alt)',
                  }}
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
                    Konflikter
                  </div>
                  <div className="mt-1 font-bold tabular-nums" style={{ color: conflictCount > 0 ? 'var(--ds-warn)' : 'var(--ds-ok)' }}>
                    {conflictCount} olösta
                  </div>
                </div>
              </div>

              {/* Feedback banner */}
              {feedback && (
                <div
                  role="status"
                  className="rounded-xl border px-3 py-2 text-xs font-medium"
                  style={{
                    borderColor: feedback.kind === 'err' ? 'var(--ds-danger)' : 'var(--ds-ok)',
                    backgroundColor:
                      feedback.kind === 'err'
                        ? 'color-mix(in srgb, var(--ds-danger) 10%, var(--ds-surface))'
                        : 'color-mix(in srgb, var(--ds-ok) 10%, var(--ds-surface))',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  {feedback.text}
                </div>
              )}

              {status?.lastError && (
                <div
                  role="alert"
                  className="rounded-xl border px-3 py-2 text-xs"
                  style={{
                    borderColor: 'var(--ds-warn)',
                    backgroundColor: 'color-mix(in srgb, var(--ds-warn) 10%, var(--ds-surface))',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  <strong>Senaste synkfel:</strong> {status.lastError}
                </div>
              )}

              {/* Configuration Form */}
              <div
                className="rounded-xl border p-3.5 space-y-3"
                style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface-alt)' }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs" style={{ color: 'var(--ds-ink-strong)' }}>
                    Inställningar för lokal synk
                  </span>
                  <span className="text-[11px] tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                    Klient-ID: {status?.config.clientId || '–'} · Senast synkad: {formatShortTime(status?.lastSyncAt)}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                      Ditt namn (visas i händelseloggen)
                    </span>
                    <input
                      type="text"
                      value={userNameInput}
                      onChange={(e) => {
                        formDirtyRef.current = true;
                        setUserNameInput(e.target.value);
                      }}
                      placeholder="T.ex. Exempel Användare"
                      className="ds-input w-full text-xs"
                    />
                  </label>

                  <div className="flex items-end">
                    <label className="inline-flex items-center gap-2 cursor-pointer py-2">
                      <input
                        type="checkbox"
                        checked={enabledInput}
                        onChange={(e) => {
                          formDirtyRef.current = true;
                          setEnabledInput(e.target.checked);
                        }}
                        className="w-4 h-4 accent-[var(--ds-accent)]"
                      />
                      <span className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                        Aktivera OneDrive Team-Synk
                      </span>
                    </label>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="onedrive-sync-dir" className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                      Delad OneDrive-synkmapp (innehåller base/, events/, archive/)
                    </label>
                    {status?.defaultTestSyncDir && (
                      <button
                        type="button"
                        onClick={() => {
                          formDirtyRef.current = true;
                          setSyncDirInput(status.defaultTestSyncDir);
                          setEnabledInput(true);
                        }}
                        className="text-[11px] font-semibold underline cursor-pointer"
                        style={{ color: 'var(--ds-accent)' }}
                      >
                        Använd lokal testmapp
                      </button>
                    )}
                  </div>
                  <input
                    id="onedrive-sync-dir"
                    type="text"
                    value={syncDirInput}
                    onChange={(e) => {
                      formDirtyRef.current = true;
                      setSyncDirInput(e.target.value);
                    }}
                    placeholder="C:\Users\Namn\OneDrive - Organisation\FASTIGHETSSYSTEM-Sync"
                    className="ds-input w-full text-xs font-mono"
                  />
                  <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                    Din lokala arbetsdatabas (<code>fastighet.db</code>) ligger alltid kvar lokalt — bara små oföränderliga JSON-händelser (~300 B) skrivs till OneDrive.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleSaveConfig()}
                    className="ds-btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{busyAction === 'config' ? 'Sparar…' : 'Spara inställningar'}</span>
                  </button>

                  <IconActionButton action="refresh"
                    type="button"
                    disabled={busyAction !== null || !isActive}
                    onClick={() => void handleSyncNow()}
                    className="ds-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'sync' ? 'animate-spin' : ''}`} />
                    <span>Synka nu</span>
                  </IconActionButton>

                  <button type="button" className="ds-btn-secondary text-xs" disabled={busyAction !== null || !isActive} onClick={() => void handleRepublish()}>Skicka arkiveringar igen</button>
                  <button
                    type="button"
                    disabled={busyAction !== null || !status?.config.syncDir}
                    onClick={() => void handleCompact()}
                    className="ds-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Archive className="w-3.5 h-3.5" />
                    <span>{busyAction === 'compact' ? 'Publicerar…' : 'Publicera nuläge (snapshot)'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busyAction !== null || !isActive}
                    onClick={() => void handleSimulate()}
                    className="ds-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Users className="w-3.5 h-3.5" />
                    <span>Simulera kollega</span>
                  </button>

                  <IconActionButton action="export"
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => void handleExportDb()}
                    className="ds-btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Exportera fastighet.db</span>
                  </IconActionButton>
                </div>
              </div>

              {/* Conflicts Section */}
              {status && status.conflicts.length > 0 && (
                <div
                  className="rounded-xl border p-3.5 space-y-2.5"
                  style={{
                    borderColor: 'var(--ds-warn)',
                    backgroundColor: 'color-mix(in srgb, var(--ds-warn) 8%, var(--ds-surface))',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                      <AlertTriangle className="w-4 h-4" style={{ color: 'var(--ds-warn)' }} />
                      <span>Synkkonflikter att granska ({status.conflicts.length})</span>
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => void handleClearConflicts()}
                      className="ds-btn-secondary px-2.5 py-1 text-[11px] cursor-pointer"
                    >
                      Kvittera alla
                    </button>
                  </div>
                  <div className="space-y-2 max-h-44 overflow-y-auto">
                    {status.conflicts.map((conflict) => (
                      <div
                        key={conflict.id}
                        className="rounded-lg border p-2.5 flex items-start justify-between gap-2"
                        style={{
                          borderColor: 'var(--ds-border)',
                          backgroundColor: 'var(--ds-surface)',
                        }}
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                            {conflict.table} / {conflict.recordId}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--ds-ink)' }}>
                            Fält: <strong>{conflict.fields.join(', ') || '–'}</strong> · Lokal: <strong>{conflict.localBy}</strong> (v{conflict.localVersion}) vs Inkommande: <strong>{conflict.incomingBy}</strong> (bas v{conflict.baseVersion})
                          </div>
                          {conflict.fields.map((field) => (
                            <div key={field} className="text-[11px]" style={{ color: 'var(--ds-ink)' }}>
                              <strong>{field}</strong>: lokalt{' '}
                              <em>{String(conflict.localValues?.[field] ?? '–')}</em> · inkommande{' '}
                              <em>{String(conflict.incomingValues?.[field] ?? '–')}</em>
                            </div>
                          ))}
                          <div className="text-[10px]" style={{ color: 'var(--ds-muted)' }}>
                            {formatShortTime(conflict.detectedAt)} · Båda värdena bevarade — kontrollera posten och kvittera när rätt värde står kvar.
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleClearConflicts(conflict.id)}
                          className="ds-btn-secondary px-2 py-1 text-[11px] shrink-0 cursor-pointer"
                        >
                          Kvittera
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Recent Events Log */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-xs" style={{ color: 'var(--ds-ink-strong)' }}>
                    Senaste synkhändelser ({status?.recentEvents.length ?? 0})
                  </span>
                  <span className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                    {status?.baseDbExists ? 'base/fastighet-base.db finns' : 'Ingen bas-snapshot ännu'}
                  </span>
                </div>

                {!status || status.recentEvents.length === 0 ? (
                  <div
                    className="rounded-xl border p-4 text-center text-xs"
                    style={{ borderColor: 'var(--ds-border)', color: 'var(--ds-muted)' }}
                  >
                    Inga synkhändelser registrerade ännu. Aktivera en synkmapp och klicka <strong>Simulera kollega</strong> för att testa live-synk via SSE.
                  </div>
                ) : (
                  <div
                    className="rounded-xl border divide-y max-h-56 overflow-y-auto"
                    style={{ borderColor: 'var(--ds-border)' }}
                  >
                    {status.recentEvents.map((ev) => (
                      <div
                        key={ev.eventId}
                        className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        style={{ borderColor: 'var(--ds-border-soft)' }}
                      >
                        <div className="min-w-0 flex items-center gap-2">
                          <span
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 border"
                            style={
                              ev.isSelf
                                ? {
                                    backgroundColor: 'var(--ds-accent-soft)',
                                    borderColor: 'var(--ds-accent)',
                                    color: 'var(--ds-ink-strong)',
                                  }
                                : {
                                    backgroundColor: 'color-mix(in srgb, var(--ds-ok) 12%, var(--ds-surface))',
                                    borderColor: 'color-mix(in srgb, var(--ds-ok) 35%, transparent)',
                                    color: 'var(--ds-ink-strong)',
                                  }
                            }
                          >
                            {ev.isSelf ? <UserCheck className="w-3 h-3" /> : <Users className="w-3 h-3" />}
                            <span>{ev.isSelf ? 'Du' : 'Kollega'}</span>
                          </span>
                          <div className="min-w-0 truncate">
                            <span className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                              {ev.by}
                            </span>{' '}
                            <span style={{ color: 'var(--ds-muted)' }}>
                              · {OP_LABELS[ev.op] || ev.op} i <code>{ev.table}</code> ({ev.recordId})
                              {ev.fields.length > 0 ? ` [${ev.fields.slice(0, 3).join(', ')}]` : ''}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] tabular-nums shrink-0" style={{ color: 'var(--ds-muted)' }}>
                          {formatShortTime(ev.ts)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
