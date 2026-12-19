import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Cloud,
  CloudOff,
  Database,
  Download,
  FolderOpen,
  FolderSync,
  Link2Off,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { api, type OneDriveSyncStatus, type SyncRevisionSummary } from '../services/api.ts';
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
  onDisconnectDatabase,
}) => {
  const [dbStatus, setDbStatus] = useState<'connected' | 'offline' | 'checking'>('checking');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [serverFilePath, setServerFilePath] = useState<string | null>(null);
  const [fileState, setFileState] = useState<LocalFileDbSnapshot>(() => localFileDb.getSnapshot());
  const [dbNotice, setDbNotice] = useState<string | null>(null);
  const [dbBusy, setDbBusy] = useState(false);
  const [offlineDrafts, setOfflineDrafts] = useState<LegacyOfflineDraft[]>([]);
  const [syncStatus, setSyncStatus] = useState<OneDriveSyncStatus | null>(null);
  const [syncSummary, setSyncSummary] = useState<SyncRevisionSummary | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);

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
      const [res, summary] = await Promise.all([
        api.getDbStatus(),
        api.getSyncSummary().catch(() => null),
      ]);
      setServerFilePath(res.filePath || null);
      setLastSavedAt(res.lastSavedAt || null);
      setDbStatus(res.dbConnected ? 'connected' : 'offline');
      if (summary) setSyncSummary(summary);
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

  const syncActive = authMode === 'express' && Boolean(syncStatus?.active ?? syncSummary?.syncActive);
  const syncConflictCount = authMode === 'express' ? (syncStatus?.conflictCount ?? syncSummary?.conflictCount ?? 0) : 0;
  const effectiveLastSyncAt = syncStatus?.lastSyncAt ?? syncSummary?.lastSyncAt ?? null;
  const lastSyncFormatted = (() => {
    if (!effectiveLastSyncAt) return 'Aldrig';
    const d = new Date(effectiveLastSyncAt);
    if (Number.isNaN(d.getTime())) return '–';
    return new Intl.DateTimeFormat('sv-SE', {
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(d);
  })();
  const activePropertiesCount = syncSummary?.activeProperties ?? syncStatus?.activePropertiesCount;
  const syncModeLabel =
    syncActive
      ? 'OneDrive Team-Synk (händelsefiler)'
      : syncSummary?.syncMode === 'direct-sqlite'
      ? 'Direkt SQLite-fil (fastighet.db)'
      : 'Lokal fil';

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
                  <button
                    type="button"
                    className="ds-btn-secondary mt-2 px-2 py-1 text-xs cursor-pointer"
                    onClick={() => {
                      if (window.confirm('Ta bort det lokala utkastet?')) {
                        void legacyOfflineDrafts.remove(item.id).catch(() => setDbNotice('Utkastet kunde inte tas bort.'));
                      }
                    }}
                  >
                    Ta bort utkast
                  </button>
                </details>
              ))}
            </div>
          </section>
        )}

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
            <button
              type="button"
              onClick={async () => {
                const ok = await omniVault.downloadEncryptedCopy();
                if (ok) setDbNotice('Krypterad kopia sparad.');
              }}
              className="ds-btn-primary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Spara krypterad kopia (.json)</span>
            </button>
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
                        if (authMode === 'express') {
                          setDbNotice(
                            onDisconnectDatabase
                              ? await onDisconnectDatabase('test')
                              : 'Stäng startfönstret. Starta sedan med --choose-json för att välja fil.'
                          );
                          return;
                        }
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
                    disabled={dbBusy || (authMode === 'express' ? !dbPath : !fileState.fileName)}
                    onClick={() =>
                      void runDbAction(async () => {
                        if (authMode === 'express') {
                          setDbNotice(
                            onDisconnectDatabase
                              ? await onDisconnectDatabase('empty')
                              : 'Tryck Ctrl+C i startfönstret. Filen blir kvar.'
                          );
                          return;
                        }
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
              <button
                type="button"
                className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                disabled={dbBusy}
                onClick={() =>
                  void runDbAction(async () => {
                    if (authMode === 'express') {
                      if (!(await checkDbConnection())) {
                        setDbNotice('Ingen anslutning till databasfilen.');
                        return;
                      }
                    } else {
                      if (!(await localFileDb.verifyLinkedFile())) {
                        await checkDbConnection();
                        setDbNotice('Ingen anslutning till databasfilen.');
                        return;
                      }
                      await localFileDb.checkExternalChanges();
                    }
                    await onDataReloaded?.();
                    setDbNotice('Databas verifierad.');
                  })
                }
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Uppdatera
              </button>
            </div>
          </>
        )}

        {dbNotice && (
          <p className="text-xs font-medium" role="status" style={{ color: 'var(--ds-accent)' }}>
            {dbNotice}
          </p>
        )}
      </div>

      {/* OneDrive Team-Synk Card (Express/SQLite mode) */}
      {authMode === 'express' && (
        <div className="ds-card p-5 space-y-4">
          <OneDriveSyncControl
            authMode={authMode}
            activeUserName={activeUser.name}
            onDataReloaded={onDataReloaded}
            hideTrigger
            open={syncModalOpen}
            onOpenChange={setSyncModalOpen}
            onStatusChange={setSyncStatus}
          />
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3" style={{ borderColor: 'var(--ds-border-soft)' }}>
            <div className="flex items-center gap-2.5">
              {syncActive ? (
                <Cloud
                  className="w-4 h-4 shrink-0"
                  style={{ color: syncConflictCount > 0 ? 'var(--ds-warn)' : 'var(--ds-ok)' }}
                  aria-hidden="true"
                />
              ) : (
                <CloudOff className="w-4 h-4 shrink-0" style={{ color: 'var(--ds-muted)' }} aria-hidden="true" />
              )}
              <div>
                <h2 className="text-sm font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                  OneDrive Team-Synk
                </h2>
                <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
                  Lokal händelsesynkronisering mellan kollegor via delad OneDrive-mapp.
                </p>
              </div>
            </div>
            <span
              className="text-xs font-semibold px-2.5 py-1 rounded-md border"
              style={{
                borderColor:
                  syncConflictCount > 0
                    ? 'var(--ds-warn)'
                    : syncActive
                    ? 'color-mix(in srgb, var(--ds-ok) 35%, transparent)'
                    : 'var(--ds-border)',
                color:
                  syncConflictCount > 0
                    ? 'var(--ds-warn)'
                    : syncActive
                    ? 'var(--ds-ok)'
                    : 'var(--ds-muted)',
              }}
            >
              {syncConflictCount > 0
                ? `${syncConflictCount} konflikt${syncConflictCount === 1 ? '' : 'er'}`
                : syncActive
                ? 'Aktiv (SSE)'
                : 'Inaktiv'}
            </span>
          </div>

          <dl className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <dt style={{ color: 'var(--ds-muted)' }}>Synkläge</dt>
              <dd className="font-semibold mt-0.5 truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                {syncModeLabel}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--ds-muted)' }}>Senast synkad / kontrollerad</dt>
              <dd className="font-semibold tabular-nums mt-0.5" style={{ color: 'var(--ds-ink-strong)' }}>
                {lastSyncFormatted}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--ds-muted)' }}>Aktiva lokaler &amp; version</dt>
              <dd className="font-semibold tabular-nums mt-0.5" style={{ color: 'var(--ds-ink-strong)' }}>
                {typeof activePropertiesCount === 'number' ? `${activePropertiesCount} lokaler` : '–'}
                {typeof (syncStatus?.generation ?? syncSummary?.generation) === 'number'
                  ? ` · Gen ${syncStatus?.generation ?? syncSummary?.generation}`
                  : ''}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--ds-muted)' }}>Synkmapp</dt>
              <dd className="font-mono text-[11px] mt-0.5 truncate" title={syncStatus?.config.syncDir || undefined}>
                {syncStatus?.config.syncDir || 'Ej konfigurerad'}
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--ds-muted)' }}>Väntande / Inlästa</dt>
              <dd className="font-semibold tabular-nums mt-0.5">
                {syncStatus?.pendingCount ?? syncSummary?.pendingCount ?? 0} väntar · {syncStatus?.appliedCount ?? 0} inlästa
              </dd>
            </div>
            <div>
              <dt style={{ color: 'var(--ds-muted)' }}>Offline-utkorg &amp; konflikter</dt>
              <dd className="font-semibold tabular-nums mt-0.5" style={{ color: syncConflictCount > 0 ? 'var(--ds-warn)' : 'var(--ds-ink-strong)' }}>
                {syncStatus?.outboxCount ?? syncSummary?.outboxCount ?? 0} i utkö · {syncConflictCount} konflikter
              </dd>
            </div>
          </dl>

          {(syncStatus?.lastError || syncSummary?.lastError) && (
            <p className="text-xs font-medium" role="alert" style={{ color: 'var(--ds-warn)' }}>
              Senaste synkfel: {syncStatus?.lastError || syncSummary?.lastError}
            </p>
          )}

          {syncStatus?.peers && syncStatus.peers.length > 0 && (
            <div className="pt-3 border-t space-y-2" style={{ borderColor: 'var(--ds-border-soft)' }}>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                  Synkade datorer ({syncStatus.peers.length})
                </span>
                {(syncStatus.behindPeerCount ?? 0) > 0 ? (
                  <span className="font-medium" style={{ color: 'var(--ds-warn)' }}>
                    {syncStatus.behindPeerCount} dator{syncStatus.behindPeerCount === 1 ? '' : 'er'} ligger efter — uppdateras automatiskt vid nästa start
                  </span>
                ) : (
                  <span style={{ color: 'var(--ds-ok)' }}>Alla datorer visar samma lokalnivå</span>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}>
                      <th className="py-1.5 pr-3 font-medium">Användare / dator</th>
                      <th className="py-1.5 pr-3 font-medium">Lokaler</th>
                      <th className="py-1.5 pr-3 font-medium">Senast sedd</th>
                      <th className="py-1.5 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {syncStatus.peers.map((peer) => {
                      const peerInSync =
                        peer.inSyncWithLatestSnapshot !== false &&
                        peer.matchesActiveCount !== false &&
                        peer.outboxCount === 0;
                      const seenDate = peer.lastSeenAt ? new Date(peer.lastSeenAt) : null;
                      const seenLabel =
                        seenDate && !Number.isNaN(seenDate.getTime())
                          ? new Intl.DateTimeFormat('sv-SE', {
                              month: '2-digit',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            }).format(seenDate)
                          : '–';
                      return (
                        <tr
                          key={peer.clientId}
                          className="border-b last:border-b-0"
                          style={{ borderColor: 'var(--ds-border-soft)' }}
                        >
                          <td className="py-1.5 pr-3 font-medium" style={{ color: 'var(--ds-ink-strong)' }}>
                            {peer.userName}
                            {peer.isSelf && (
                              <span className="ml-1.5 text-[11px] font-normal" style={{ color: 'var(--ds-muted)' }}>
                                (denna dator)
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums">
                            {peer.activeProperties} aktiva
                            {peer.archivedProperties > 0 ? ` · ${peer.archivedProperties} arkiv` : ''}
                          </td>
                          <td className="py-1.5 pr-3 tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                            {seenLabel}
                          </td>
                          <td className="py-1.5">
                            <span
                              className="inline-flex items-center gap-1.5 font-medium"
                              style={{ color: peerInSync ? 'var(--ds-ok)' : 'var(--ds-warn)' }}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full shrink-0"
                                style={{ backgroundColor: peerInSync ? 'var(--ds-ok)' : 'var(--ds-warn)' }}
                                aria-hidden="true"
                              />
                              {peerInSync
                                ? 'I synk'
                                : peer.outboxCount > 0
                                ? `${peer.outboxCount} väntar i utkö`
                                : 'Ligger efter'}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {syncStatus.latestBaseSnapshotAt && (
                <p className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                  Senaste delade nuläge: {syncStatus.latestBaseSnapshotSummary || 'Publicerat nuläge'} av{' '}
                  {syncStatus.latestBaseSnapshotBy || 'Admin'} (
                  {syncStatus.latestBaseSnapshotAt.slice(0, 16).replace('T', ' ')}).
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2 border-t" style={{ borderColor: 'var(--ds-border-soft)' }}>
            <button
              type="button"
              className="ds-btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer"
              onClick={() => setSyncModalOpen(true)}
            >
              <FolderSync className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Öppna Team-Synk-inställningar…</span>
            </button>
            <button
              type="button"
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
              disabled={dbBusy || !syncActive}
              onClick={() =>
                void runDbAction(async () => {
                  const res = await api.triggerSyncNow();
                  setSyncStatus(res.status);
                  await checkDbConnection();
                  if (res.scan.appliedCount > 0) {
                    await onDataReloaded?.();
                  }
                  setDbNotice(
                    res.scan.appliedCount > 0
                      ? `Synk klar: ${res.scan.appliedCount} nya händelser lästes in.`
                      : 'Synk klar: allt är redan uppdaterat.'
                  );
                })
              }
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Synka nu</span>
            </button>
            {activeUser.role === 'admin' && (
              <button
                type="button"
                className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
                disabled={dbBusy || !syncStatus?.config.syncDir}
                title="Skriver en ny komplett nulägesdatabas (base/fastighet-base.db) så att kollegor automatiskt får med alla rensningar och borttagna poster."
                onClick={() => {
                  if (
                    !window.confirm(
                      'Publicera ditt kompletta nuläge (inkl. rensningar och borttagna lokaler) till den delade OneDrive-mappen? Kollegor läser automatiskt in den nya nivån utan att deras egna inloggningar påverkas.'
                    )
                  ) {
                    return;
                  }
                  void runDbAction(async () => {
                    const res = await api.compactSyncSnapshot();
                    setSyncStatus(res.status);
                    await checkDbConnection();
                    setDbNotice(
                      `Komplett nuläge publicerat till OneDrive (${res.compact.archivedCount} tidigare händelser arkiverade). Kollegor uppdateras automatiskt vid nästa synk.`
                    );
                  });
                }}
              >
                <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Publicera nuläge till kollegor</span>
              </button>
            )}
            <button type="button" className="ds-btn-secondary text-xs cursor-pointer" disabled={dbBusy || !syncActive} onClick={() => {
              if (!window.confirm('Skicka alla lokalt arkiverade fastigheter och verksamheter på nytt till kollegorna?')) return;
              void runDbAction(async () => {const result=await api.republishArchivedRecords(); setDbNotice(`${result.sent} arkiveringar skickade, ${result.queued} i utkö.`);setSyncStatus(await api.getSyncStatus());});
            }}>Skicka arkiveringar igen</button>
          </div>
        </div>
      )}
    </div>
  );
};
