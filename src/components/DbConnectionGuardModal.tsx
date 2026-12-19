import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  CloudOff,
  Database,
  Download,
  FolderOpen,
  GitMerge,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import { LocalFileDbSnapshot, localFileDb } from '../utils/localFileDb.ts';

interface DbConnectionGuardModalProps {
  isOpen: boolean;
  mode: 'offline' | 'conflict';
  localSnap: LocalFileDbSnapshot;
  serverFilePath?: string | null;
  checking: boolean;
  onRetryConnect: () => Promise<void>;
  onLinkFile: () => Promise<void>;
  onReconnectSavedFile: () => Promise<void>;
  onMergeConflict: () => Promise<void>;
  onReloadFromDisk: () => Promise<void>;
  onDownloadBackup: () => Promise<void>;
}

export const DbConnectionGuardModal: React.FC<DbConnectionGuardModalProps> = ({
  isOpen,
  mode,
  localSnap,
  serverFilePath,
  checking,
  onRetryConnect,
  onLinkFile,
  onReconnectSavedFile,
  onMergeConflict,
  onReloadFromDisk,
  onDownloadBackup,
}) => {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [pathDraft, setPathDraft] = useState(localSnap.pathNote || '');
  const [editingPathNote, setEditingPathNote] = useState(false);

  if (!isOpen || typeof document === 'undefined') return null;

  const run = async (key: string, fn: () => Promise<void>) => {
    setBusyAction(key);
    try {
      await fn();
    } finally {
      setBusyAction(null);
    }
  };

  const isConflict = mode === 'conflict';
  const linkedLocalFileDisplay = localSnap.pathNote
    ? localSnap.pathNote
    : localSnap.fileName || null;

  return createPortal(
    <div
      className="ds-modal-backdrop z-[80]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="db-guard-title"
    >
      <div
        className={isConflict ? "ds-modal-panel max-w-lg" : "ds-modal-panel max-w-sm"}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 border-b flex items-center gap-3 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          <span
            className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
            style={{
              backgroundColor: isConflict
                ? 'color-mix(in srgb, var(--ds-warn) 15%, transparent)'
                : 'color-mix(in srgb, var(--ds-danger) 14%, transparent)',
              color: isConflict ? 'var(--ds-warn)' : 'var(--ds-danger)',
            }}
          >
            {isConflict ? <AlertTriangle className="w-5 h-5" /> : <CloudOff className="w-5 h-5" />}
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              {isConflict ? 'Konfliktkontroll · Skydd mot överskrivning' : 'Databaskoppling'}
            </div>
            <h2 id="db-guard-title" className="text-base font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
              {isConflict
                ? 'Filen har ändrats samtidigt av någon annan'
                : 'Offline'}
            </h2>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-3 overflow-y-auto flex-1 text-xs">
          {isConflict ? (
            <p style={{ color: 'var(--ds-ink)' }}>
              <strong>{localSnap.fileName || 'fastighet-databas.json'}</strong> har ändrats samtidigt av
              någon annan. Välj hur ändringarna ska slås ihop.
            </p>
          ) : (
            <>
              <p style={{ color: 'var(--ds-ink)' }}>
                Ändringar sparas lokalt och synkas när du ansluter.
              </p>

              {localSnap.pendingSync && (
                <div
                  className="p-2.5 rounded-lg border"
                  style={{
                    backgroundColor: 'color-mix(in srgb, var(--ds-warn) 12%, transparent)',
                    borderColor: 'var(--ds-border)',
                    color: 'var(--ds-ink)',
                  }}
                >
                  <strong>Osparade offline-ändringar lokalt</strong>
                   — synkas automatiskt
                  vid återanslutning.
                </div>
              )}
            </>
          )}

          <details open={isConflict}>
            <summary className="cursor-pointer font-semibold mb-2" style={{ color: 'var(--ds-muted)' }}>Anslutningsdetaljer</summary>
          <div
            className="p-3 rounded-lg border space-y-2"
            style={{
              backgroundColor: 'var(--ds-surface-2)',
              borderColor: 'var(--ds-border)',
            }}
          >
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
              <HardDrive className="w-3.5 h-3.5 shrink-0" />
              <span>Aktuell kopplad databasfil &amp; sökväg</span>
            </div>

            {serverFilePath && (
              <div className="space-y-0.5">
                <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                  Serverdatabas (sökväg):
                </div>
                <div
                  className="font-mono text-[11px] px-2 py-1.5 rounded border break-all select-all"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    borderColor: 'var(--ds-border-soft)',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  {serverFilePath}
                </div>
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                  Kopplad hårddiskfil i webbläsaren:
                </span>
                {localSnap.fileName && !editingPathNote && (
                  <button
                    type="button"
                    onClick={() => {
                      setPathDraft(localSnap.pathNote || localSnap.fileName || '');
                      setEditingPathNote(true);
                    }}
                    className="text-[11px] font-medium hover:underline cursor-pointer"
                    style={{ color: 'var(--ds-accent)' }}
                  >
                    {localSnap.pathNote ? 'Ändra sökvägsnotering' : 'Ange mapp/sökväg'}
                  </button>
                )}
              </div>

              {linkedLocalFileDisplay ? (
                <div
                  className="font-mono text-[11px] px-2 py-1.5 rounded border break-all select-all"
                  style={{
                    backgroundColor: 'var(--ds-surface)',
                    borderColor: 'var(--ds-border-soft)',
                    color: 'var(--ds-ink-strong)',
                  }}
                >
                  {linkedLocalFileDisplay}
                  {localSnap.pathNote && localSnap.fileName && !localSnap.pathNote.includes(localSnap.fileName)
                    ? ` (${localSnap.fileName})`
                    : ''}
                </div>
              ) : (
                <div className="text-[11px] italic" style={{ color: 'var(--ds-muted)' }}>
                  Ingen lokal hårddiskfil kopplad för tillfället.
                </div>
              )}

              {editingPathNote && (
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    value={pathDraft}
                    onChange={(e) => setPathDraft(e.target.value)}
                    placeholder="T.ex. C:\Users\namn\OneDrive\fastighet-databas.json"
                    className="flex-1 px-2 py-1 text-[11px] font-mono rounded border bg-white text-slate-900"
                    style={{ borderColor: 'var(--ds-border)' }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      localFileDb.setPathNote(pathDraft);
                      setEditingPathNote(false);
                    }}
                    className="ds-btn-primary px-2.5 py-1 text-[11px] cursor-pointer"
                  >
                    Spara
                  </button>
                </div>
              )}

              {localSnap.fileName && !localSnap.pathNote && (
                <p className="text-[10px]" style={{ color: 'var(--ds-muted)' }}>
                  Webbläsare döljer av säkerhetsskäl fullständig OS-sökväg – endast filnamnet visas automatiskt.
                </p>
              )}
            </div>

            {localSnap.inIframe && (
              <p className="text-[11px] pt-1 border-t" style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}>
                Appen visas i en inbäddad förhandsvisning (t.ex. AI Studio). Direkt hårddiskkoppling kräver att appen öppnas i en egen webbläsarflik.
              </p>
            )}
          </div>
          </details>
        </div>

        <div
          className="px-4 sm:px-5 py-3.5 border-t flex flex-col gap-2 shrink-0"
          style={{ borderColor: 'var(--ds-border-soft)' }}
        >
          {isConflict ? (
            <>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void run('merge', onMergeConflict)}
                className="ds-btn-primary w-full inline-flex items-center justify-center gap-2 cursor-pointer whitespace-normal text-center !h-auto min-h-[var(--ds-ctl-h)] py-2"
              >
                <GitMerge className="w-4 h-4 shrink-0" />
                <span>{busyAction === 'merge' ? 'Slår ihop säkert...' : 'Slå ihop säkert (rekommenderat)'}</span>
              </button>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void run('backup', onDownloadBackup)}
                  className="ds-btn-secondary inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>Ladda ner backup</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void run('reload', onReloadFromDisk)}
                  className="ds-btn-secondary inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  <span>Läs in filens version</span>
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={checking || Boolean(busyAction)}
                  onClick={() => void run('retry', onRetryConnect)}
                  className="ds-btn-primary inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${checking || busyAction === 'retry' ? 'animate-spin' : ''}`} />
                  <span>Försök igen</span>
                </button>

                {localSnap.status === 'needs-permission' && localSnap.fileName ? (
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void run('reconnect', onReconnectSavedFile)}
                    className="ds-btn-primary inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Återkoppla {localSnap.fileName}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!localSnap.supported || localSnap.inIframe || Boolean(busyAction)}
                    title={
                      localSnap.inIframe
                        ? 'Öppna appen i en egen webbläsarflik för att koppla lokal fil'
                        : undefined
                    }
                    onClick={() => void run('link', onLinkFile)}
                    className="ds-btn-secondary inline-flex items-center justify-center gap-1.5 text-xs cursor-pointer disabled:opacity-50"
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                    <span>Koppla fastighet-databas.json</span>
                  </button>
                )}
              </div>

            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
