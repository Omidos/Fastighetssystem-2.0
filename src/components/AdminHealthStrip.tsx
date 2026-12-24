import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
  Cpu,
  Database,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import {
  api,
  type SyncRevisionSummary,
} from '../services/api.ts';
import type { AuthMode } from '../types/index.ts';
import { SystemUpdatePanel } from './SystemUpdatePanel.tsx';

declare const __FASTIGHET_BUILD__: { version?: string } | undefined;

export interface AdminUpdateSummary {
  checked: boolean;
  updateAvailable: boolean;
  currentVersion: string;
  latestTag: string | null;
}

export interface AdminHealthStripProps {
  authMode?: AuthMode;
  activeDbConnected?: boolean;
  expandUpdateInitially?: boolean;
  onOpenDbSyncTab?: () => void;
  onDataReloaded?: () => Promise<void>;
  onUpdateSummaryChange?: (summary: AdminUpdateSummary) => void;
}

function formatShortTime(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
}

export const AdminHealthStrip: React.FC<AdminHealthStripProps> = ({
  authMode = 'express',
  expandUpdateInitially = false,
  onOpenDbSyncTab,
  onDataReloaded,
  onUpdateSummaryChange,
}) => {
  const fallbackVersion =
    (typeof __FASTIGHET_BUILD__ !== 'undefined' && __FASTIGHET_BUILD__?.version) || 'okänd';

  const [dbConnected, setDbConnected] = useState<boolean | null>(
    authMode === 'express' ? null : true
  );
  const [dbEngine, setDbEngine] = useState<'sqlite' | 'json'>('sqlite');
  const [syncSummary, setSyncSummary] = useState<SyncRevisionSummary | null>(null);
  const [syncingNow, setSyncingNow] = useState(false);

  const [updateInfo, setUpdateInfo] = useState<AdminUpdateSummary>({
    checked: false,
    updateAvailable: false,
    currentVersion: fallbackVersion,
    latestTag: null,
  });
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [updateDrawerOpen, setUpdateDrawerOpen] = useState(expandUpdateInitially);

  const onUpdateSummaryChangeRef = useRef(onUpdateSummaryChange);
  onUpdateSummaryChangeRef.current = onUpdateSummaryChange;

  const updatePanel = useRef<HTMLDivElement>(null);
  const showUpdate = useCallback(() => {
    setUpdateDrawerOpen(true);
    requestAnimationFrame(() => updatePanel.current?.scrollIntoView({ block: 'nearest' }));
  }, []);
  useEffect(() => {
    if (expandUpdateInitially) showUpdate();
    window.addEventListener('fastighet:open-update', showUpdate);
    return () => window.removeEventListener('fastighet:open-update', showUpdate);
  }, [expandUpdateInitially, showUpdate]);

  const refreshHealth = useCallback(async () => {
    if (authMode !== 'express') {
      setDbConnected(true);
      return;
    }
    const [dbRes, syncRes] = await Promise.all([
      api.getDbStatus().catch(() => null),
      api.getSyncSummary().catch(() => null),
    ]);
    if (dbRes) {
      setDbConnected(Boolean(dbRes.dbConnected));
    }
    if (syncRes) {
      setSyncSummary(syncRes);
      if (syncRes.syncMode === 'json') {
        setDbEngine('json');
      } else if (syncRes.syncMode === 'event-sync' || syncRes.syncMode === 'direct-sqlite') {
        setDbEngine('sqlite');
      }
    }
  }, [authMode]);

  const checkUpdates = useCallback(async () => {
    if (authMode !== 'express') return;
    setCheckingUpdate(true);
    try {
      const res = await api.checkSelfUpdate();
      const summary: AdminUpdateSummary = {
        checked: Boolean(res.latestTag) && !res.error,
        updateAvailable: Boolean(res.updateAvailable),
        currentVersion: res.currentVersion || fallbackVersion,
        latestTag: res.latestTag || null,
      };
      setUpdateInfo((prev) =>
        prev.checked === summary.checked &&
        prev.updateAvailable === summary.updateAvailable &&
        prev.currentVersion === summary.currentVersion &&
        prev.latestTag === summary.latestTag
          ? prev
          : summary
      );
      onUpdateSummaryChangeRef.current?.(summary);
    } catch {
      // Non-fatal in offline/dev environments
    } finally {
      setCheckingUpdate(false);
    }
  }, [authMode, fallbackVersion]);

  useEffect(() => {
    void refreshHealth();
    void checkUpdates();
  }, [refreshHealth, checkUpdates]);

  const handleSyncNow = async () => {
    if (syncingNow) return;
    if (authMode !== 'express' || !syncSummary?.syncActive) {
      onOpenDbSyncTab?.();
      return;
    }
    setSyncingNow(true);
    try {
      await api.triggerSyncNow();
      await refreshHealth();
      if (onDataReloaded) await onDataReloaded();
    } catch {
      onOpenDbSyncTab?.();
    } finally {
      setSyncingNow(false);
    }
  };

  // Compute compact Database & Sync signal
  const conflictCount = syncSummary?.conflictCount ?? 0;
  const pendingCount = (syncSummary?.pendingCount ?? 0) + (syncSummary?.outboxCount ?? 0);
  const behindPeerCount = syncSummary?.behindPeerCount ?? 0;
  const lastSyncTime = formatShortTime(syncSummary?.lastSyncAt || syncSummary?.lastSavedAt);
  const dbDotColor =
    dbConnected === false
      ? 'var(--ds-danger)'
      : conflictCount > 0 || pendingCount > 0 || behindPeerCount > 0
      ? 'var(--ds-warn)'
      : 'var(--ds-ok)';
  const dbText =
    dbConnected === false
      ? 'Frånkopplad'
      : conflictCount > 0
      ? `${conflictCount} synkkonflikt${conflictCount === 1 ? '' : 'er'}`
      : behindPeerCount > 0
      ? `Online · ${behindPeerCount} kollega ligger efter`
      : syncSummary?.syncActive
      ? lastSyncTime
        ? `Online · synkad ${lastSyncTime}`
        : 'Online · synk aktiv'
      : `Online · ${dbEngine === 'sqlite' ? 'SQLite' : 'Lokal'}`;

  // Compute compact Update signal
  const updateDotColor = updateInfo.updateAvailable
    ? 'var(--ds-warn)'
    : updateInfo.checked
    ? 'var(--ds-ok)'
    : 'var(--ds-muted)';

  return (
    <div className="space-y-2.5">
      <div
        role="region"
        aria-label="Systemstatus"
        className="ds-card px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 text-xs"
        style={
          updateInfo.updateAvailable
            ? {
                borderColor: 'color-mix(in srgb, var(--ds-warn) 55%, var(--ds-border))',
              }
            : undefined
        }
      >
        {/* 1. Database & Sync */}
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: dbDotColor }}
          />
          <Database className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-muted)' }} />
          <span className="font-semibold shrink-0" style={{ color: 'var(--ds-ink-strong)' }}>
            Databas
          </span>
          <span className="truncate" style={{ color: 'var(--ds-muted)' }}>
            {dbText}
          </span>
          <IconActionButton action="refresh"
            type="button"
            disabled={syncingNow}
            onClick={() => void handleSyncNow()}
            className="ds-btn-secondary !px-2 !py-0.5 text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-3 h-3 ${syncingNow ? 'animate-spin' : ''}`} />
            <span>{syncSummary?.syncActive ? 'Synka' : 'Öppna'}</span>
          </IconActionButton>
        </div>

        {/* 2. System Version / Update */}
        <div className="flex items-center gap-2 min-w-0">
          <span
            aria-hidden="true"
            className="w-2 h-2 rounded-full shrink-0"
            style={{ backgroundColor: updateDotColor }}
          />
          <ArrowUpCircle
            className="w-3.5 h-3.5 shrink-0"
            style={{ color: updateInfo.updateAvailable ? 'var(--ds-warn)' : 'var(--ds-muted)' }}
          />
          {updateInfo.updateAvailable && updateInfo.latestTag ? (
            <>
              <span className="font-bold" style={{ color: 'var(--ds-ink-strong)' }}>
                Ny version {updateInfo.latestTag}
              </span>
              <button
                type="button"
                onClick={showUpdate}
                className="ds-btn-primary !px-2.5 !py-0.5 text-[11px] shrink-0 cursor-pointer"
              >
                Visa uppdatering
              </button>
            </>
          ) : (
            <>
              <span className="font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
                {updateInfo.currentVersion}
              </span>
              <span className="truncate" style={{ color: 'var(--ds-muted)' }}>
                {checkingUpdate
                  ? 'Söker…'
                  : updateInfo.checked
                  ? 'Senaste'
                  : 'Version'}
              </span>
              <button
                type="button"
                disabled={checkingUpdate}
                onClick={() => void checkUpdates()}
                className="ds-btn-secondary !px-2 !py-0.5 text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
              >
                {checkingUpdate ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <RefreshCw className="w-3 h-3" />
                )}
                <span>Sök</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setUpdateDrawerOpen((v) => !v)}
            aria-expanded={updateDrawerOpen}
            className="ds-btn-secondary !px-1.5 !py-0.5 text-[11px] inline-flex items-center gap-0.5 shrink-0 cursor-pointer"
            title="Visa eller dölj uppdateringsdetaljer"
          >
            <span>Detaljer</span>
            {updateDrawerOpen ? (
              <ChevronUp className="w-3 h-3" />
            ) : (
              <ChevronDown className="w-3 h-3" />
            )}
          </button>
        </div>

      </div>

      {/* Expandable Update Details / Progress Drawer (only shown on demand or when clicked from Admin menu) */}
      {updateDrawerOpen && (
        <div className="space-y-2" ref={updatePanel}>
          <SystemUpdatePanel />
        </div>
      )}
    </div>
  );
};
