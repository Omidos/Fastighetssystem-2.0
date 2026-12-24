import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  CloudOff,
  Database,
  Download,
  FolderOpen,
  Link2Off,
  ShieldCheck,
} from 'lucide-react';
import { api, type OneDriveSyncStatus } from '../services/api.ts';
import { OneDriveSyncControl } from './OneDriveSyncControl.tsx';
import { localFileDb, type LocalFileDbSnapshot } from '../utils/localFileDb.ts';
import { legacyOfflineDrafts, type LegacyOfflineDraft } from '../utils/legacyOfflineDrafts.ts';
import { omniVault, type VaultSnapshotState } from '../utils/vault.ts';
import type { AppUser, AuthMode } from '../types/index.ts';

interface DatabaseSyncPanelProps {
  activeUser: AppUser;
  authMode?: AuthMode;
  vaultState?: VaultSnapshotState;
  onDataReloaded?: () => Promise<void>;
  onDisconnectDatabase?: (mode: 'empty' | 'test') => Promise<string | null>;
}

export const DatabaseSyncPanel: React.FC<DatabaseSyncPanelProps> = ({
  activeUser,
  authMode = 'express',
  vaultState,
  onDataReloaded,
}) => {
  const [dbStatus, setDbStatus] = useState<'connected' | 'offline' | 'checking'>('checking');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [serverFilePath, setServerFilePath] = useState<string | null>(null);
  const [fileState, setFileState] = useState<LocalFileDbSnapshot>(() => localFileDb.getSnapshot());
  const [dbNotice, setDbNotice] = useState<string | null>(null);
  const [dbBusy, setDbBusy] = useState(false);
  const [offlineDrafts, setOfflineDrafts] = useState<LegacyOfflineDraft[]>([]);
  const [syncStatus, setSyncStatus] = useState<OneDriveSyncStatus | null>(null);

  const ownOfflineDrafts =
    authMode === 'express' ? offlineDrafts.filter((item) => item.userId === activeUser.id) : [];

  const checkDbConnection = useCallback(async () => {
    if (authMode === 'demo') {
      setDbStatus('connected');
      setLastSavedAt(null);
      setServerFilePath(null);
      return true;
    }
    if (authMode === 'vault') {
      const snap = vaultState || omniVault.getSnapshot();
      setDbStatus(snap.connected ? 'connected' : 'offline');
      setLastSavedAt(snap.lastSavedAt || null);
      setServerFilePath(snap.fileName || null);
      return snap.connected;
    }
    if (authMode === 'standalone') {
      const snap = localFileDb.getSnapshot();
      const linked = snap.status === 'connected' || snap.status === 'syncing';
      setDbStatus(linked ? 'connected' : 'offline');
      setLastSavedAt(snap.lastSyncedAt || null);
      setServerFilePath(snap.fileName || null);
      return linked;
    }
    try {
      const res = await api.getDbStatus();
      setServerFilePath(res.filePath || null);
      setLastSavedAt(res.lastSavedAt || null);
      setDbStatus(res.dbConnected ? 'connected' : 'offline');
      return Boolean(res.dbConnected);
    } catch {
      setDbStatus('offline');
      return false;
    }
  }, [authMode, vaultState]);

  useEffect(() => {
    void checkDbConnection();
    const unsubFile = localFileDb.subscribe(setFileState);
    const unsubDrafts = legacyOfflineDrafts.subscribe(setOfflineDrafts);
    return () => {
      unsubFile();
      unsubDrafts();
    };
  }, [authMode, checkDbConnection]);

  const runDbAction = async (fn: () => Promise<void>) => {
    if (dbBusy) return;
    setDbBusy(true);
    setDbNotice(null);
    try {
      await fn();
    } catch (err) {
      setDbNotice(err instanceof Error ? err.message : 'Åtgärden misslyckades.');
    } finally {
      setDbBusy(false);
    }
  };

  const dbPath = authMode === 'express' ? serverFilePath : fileState.fileName;
  const dbName = dbPath?.split(/[\\/]/).filter(Boolean).pop() || '–';
  const dbSaved = lastSavedAt ? new Date(lastSavedAt) : null;
  const dbSavedLabel =
    dbSaved && !Number.isNaN(dbSaved.getTime())
      ? new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short' }).format(dbSaved)
      : '–';

  if (authMode === 'express') {
    const enabled = syncStatus?.config.enabled;
    const pending = syncStatus?.outboxCount ?? 0;
    const change = (enabled: boolean) => runDbAction(async () => {
      const result = await api.updateSyncConfig({ enabled });
      setSyncStatus(result.status);
      if (enabled && result.status.active) await onDataReloaded?.();
    });
    return (
      <div className="ds-card p-5 space-y-4">
        <OneDriveSyncControl authMode={authMode} activeUserName={activeUser.name}
          onDataReloaded={onDataReloaded} hideTrigger onStatusChange={setSyncStatus} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-bold inline-flex items-center gap-2">
            {syncStatus?.active ? <Cloud size={17} /> : <CloudOff size={17} />} Synk
          </h2>
          <span className="text-xs font-medium" role="status">
            {!syncStatus ? 'Kontrollerar…' : !enabled ? 'Frånkopplad' :
              syncStatus.lastError || !syncStatus.active ? 'Väntar på anslutning' : 'Ansluten'}
          </span>
        </div>
        {activeUser.role === 'admin' && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="ds-btn-primary text-xs disabled:opacity-50"
              disabled={dbBusy || !syncStatus || (enabled && syncStatus.active && !syncStatus.lastError)}
              onClick={() => void change(true)}>Koppla</button>
            <button type="button" className="ds-btn-secondary text-xs disabled:opacity-50"
              disabled={dbBusy || !enabled} onClick={() => void change(false)}>Koppla från</button>
          </div>
        )}
        {pending > 0 && <p className="text-xs">{pending} ändringar väntar på att skickas.</p>}
        {(dbNotice || syncStatus?.lastError) && <p role="alert" className="text-xs">{dbNotice || syncStatus?.lastError}</p>}
        {syncStatus?.conflicts.map(c => (
          <details key={c.id} className="text-xs space-y-2 break-words">
            <summary className="cursor-pointer">Granska samtidig ändring i {c.table} ({c.recordId})</summary>
            {c.fields.map(field => <p key={field}>{field} · {c.localBy} {JSON.stringify(c.localValues?.[field])} / {c.incomingBy} {JSON.stringify(c.incomingValues?.[field])}</p>)}
            <button type="button" className="ds-btn-secondary" disabled={dbBusy}
              onClick={() => void runDbAction(async () => setSyncStatus((await api.clearSyncConflicts(c.id)).status))}>Kvittera</button>
          </details>
        ))}
        {ownOfflineDrafts.length > 0 && (
          <section
            className="rounded-lg border p-3 space-y-2 text-xs"
            style={{ borderColor: 'var(--ds-warn)', backgroundColor: 'color-mix(in srgb, var(--ds-warn) 8%, var(--ds-surface))' }}
            aria-label="Tidigare utkast som inte sparades"
          >
            <p role="status" className="font-semibold">Tidigare utkast behöver granskas ({ownOfflineDrafts.length})</p>
            <p style={{ color: 'var(--ds-muted)' }}>
              Utkasten kommer från en tidigare version och skickas inte automatiskt. Kopiera utkastet och öppna posten för att jämföra och spara rätt ändring.
            </p>
            <div className="max-h-60 space-y-2 overflow-auto">
              {ownOfflineDrafts.map((item) => (
                <details key={item.id} className="rounded border border-[var(--ds-border)] bg-[var(--ds-surface)] p-2">
                  <summary className="cursor-pointer font-medium">
                    {item.rejectedStatus === 409 ? 'Ändrat av någon annan' : 'Kunde inte sparas'} · {item.createdAt.slice(0, 16).replace('T', ' ')}
                  </summary>
                  <label className="mt-2 block">
                    {item.summary}
                    <textarea readOnly value={item.body || ''} rows={4} className="ds-input mt-1 w-full text-xs" />
                  </label>
                  <IconActionButton action="delete"
                    type="button"
                    className="ds-btn-secondary mt-2 px-2 py-1 text-xs cursor-pointer"
                    onClick={() => {
                      if (window.confirm('Ta bort det lokala utkastet?')) {
                        void legacyOfflineDrafts.remove(item.id).catch(() => setDbNotice('Utkastet kunde inte tas bort.'));
                      }
                    }}
                  >
                    Ta bort utkast
                  </IconActionButton>
                </details>
              ))}
            </div>
          </section>
        )}

      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Database Connection Card */}
      <div className="ds-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--ds-border-soft)' }}>
          <div className="flex items-center gap-2.5">
            <Database className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-accent)' }} aria-hidden="true" />
            <div>
              <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                Databas &amp; lagring
              </h2>
              <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                Anslutningsstatus, lokal SQLite-fil och verifiering för administratör.
              </p>
            </div>
          </div>
          <span
            role="status"
            className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-md border"
            style={{
              borderColor:
                dbStatus === 'connected'
                  ? 'color-mix(in srgb, var(--ds-ok) 35%, transparent)'
                  : 'color-mix(in srgb, var(--ds-warn) 40%, transparent)',
              backgroundColor:
                dbStatus === 'connected'
                  ? 'color-mix(in srgb, var(--ds-ok) 12%, var(--ds-surface))'
                  : 'color-mix(in srgb, var(--ds-warn) 12%, var(--ds-surface))',
              color: 'var(--ds-ink-strong)',
            }}
          >
            {dbStatus === 'connected' ? (
              <Check className="w-3.5 h-3.5" style={{ color: 'var(--ds-ok)' }} aria-hidden="true" />
            ) : (
              <Link2Off className="w-3.5 h-3.5" style={{ color: 'var(--ds-warn)' }} aria-hidden="true" />
            )}
            <span>
              {authMode === 'demo'
                ? 'Demoläge (RAM)'
                : authMode === 'vault'
                ? 'Krypterad fil'
                : dbStatus === 'connected'
                ? 'Ansluten'
                : dbStatus === 'checking'
                ? 'Kontrollerar…'
                : 'Frånkopplad'}
            </span>
          </span>
        </div>

        {authMode === 'demo' ? (
          <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
            Alla ändringar ligger bara i RAM-minnet. Ingenting sparas till dator, fil eller server och allt återställs när du laddar om sidan.
          </p>
        ) : authMode === 'vault' ? (
          <div className="space-y-3 text-xs">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <dt style={{ color: 'var(--ds-muted)' }}>Krypterad databasfil (AES-256)</dt>
                <dd className="font-mono font-semibold mt-0.5 flex items-center gap-1.5" style={{ color: 'var(--ds-ink-strong)' }}>
                  <ShieldCheck className="w-3.5 h-3.5" style={{ color: 'var(--ds-ok)' }} />
                  {vaultState?.fileName || 'omni-databas.json'}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--ds-muted)' }}>Senast sparad</dt>
                <dd className="font-mono tabular-nums mt-0.5">
                  {vaultState?.lastSavedAt ? vaultState.lastSavedAt.slice(0, 19).replace('T', ' ') : '–'}
                </dd>
              </div>
            </dl>
            <IconActionButton action="export"
              type="button"
              onClick={async () => {
                const ok = await omniVault.downloadEncryptedCopy();
                if (ok) setDbNotice('Krypterad kopia sparad.');
              }}
              className="ds-btn-primary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Spara krypterad kopia (.json)</span>
            </IconActionButton>
          </div>
        ) : (
          <>
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <dt style={{ color: 'var(--ds-muted)' }}>Databasfil</dt>
                <dd className="font-semibold mt-0.5 truncate" title={dbPath || undefined} style={{ color: 'var(--ds-ink-strong)' }}>
                  {dbName}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--ds-muted)' }}>Sökväg</dt>
                <dd className="font-mono text-[11px] mt-0.5 truncate" title={dbPath || undefined} style={{ color: 'var(--ds-ink)' }}>
                  {dbPath || '–'}
                </dd>
              </div>
              <div>
                <dt style={{ color: 'var(--ds-muted)' }}>Senast sparat</dt>
                <dd className="tabular-nums mt-0.5 font-medium" style={{ color: 'var(--ds-ink-strong)' }}>
                  {dbSavedLabel}
                </dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2 pt-2 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
              {activeUser.role === 'admin' && (
                <>
                  <button
                    type="button"
                    className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                    disabled={dbBusy || (authMode === 'standalone' && (!fileState.supported || fileState.inIframe))}
                    onClick={() =>
                      void runDbAction(async () => {
                        if (localFileDb.getSnapshot().pendingSync) {
                          setDbNotice('Spara väntande ändringar innan du byter fil.');
                          return;
                        }
                        if (await localFileDb.linkExistingFile()) {
                          await onDataReloaded?.();
                          await checkDbConnection();
                        } else if (localFileDb.getSnapshot().errorMessage) {
                          setDbNotice('Filen kunde inte kopplas.');
                        }
                      })
                    }
                  >
                    <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" /> Koppla
                  </button>
                  <button
                    type="button"
                    className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                    disabled={dbBusy || !fileState.fileName}
                    onClick={() =>
                      void runDbAction(async () => {
                        if (localFileDb.getSnapshot().pendingSync) {
                          setDbNotice('Spara väntande ändringar innan du kopplar från.');
                          return;
                        }
                        await localFileDb.unlinkFile();
                        await checkDbConnection();
                      })
                    }
                  >
                    <Link2Off className="w-3.5 h-3.5" aria-hidden="true" /> Koppla från
                  </button>
                </>
              )}
            </div>
          </>
        )}

        {dbNotice && (
          <p className="text-xs font-medium" role="status" style={{ color: 'var(--ds-accent)' }}>
            {dbNotice}
          </p>
        )}
      </div>

    </div>
  );
};
