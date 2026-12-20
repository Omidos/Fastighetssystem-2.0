import React, { useCallback, useEffect, useState } from 'react';
import { Activity, CalendarClock, RefreshCw, Wrench } from 'lucide-react';
import type { ModuleConfig } from '../types/index.ts';
import { evaluateMaintenance, type MaintenanceConfig } from '../utils/maintenance.ts';

interface SystemHealth {
  version: string;
  startedAt: string;
  uptimeSec: number;
  port: number;
  watchdogManaged: boolean;
  watchdog: { state?: string; restarts?: number; lastRestartAt?: string } | null;
  logTail: string;
}

const toLocalInput = (iso?: string) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocalInput = (value: string) => (value ? new Date(value).toISOString() : undefined);
const fmt = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleString('sv-SE', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
const fmtUptime = (sec: number) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h > 0 ? `${h} tim ${m} min` : `${m} min`;
};

/**
 * Admin: underhållsläge, kommande underhåll och systemhälsa.
 * Kollegor ser bara en vänlig underhållssida/notis — ingen teknik.
 */
export const MaintenancePanel: React.FC<{
  moduleConfig: ModuleConfig;
  onSaveModuleConfig: (next: ModuleConfig) => Promise<void>;
  authMode?: string;
}> = ({ moduleConfig, onSaveModuleConfig, authMode }) => {
  const current = moduleConfig.maintenance || {};
  const status = evaluateMaintenance(current);
  const [message, setMessage] = useState(current.message || '');
  const [expectedBackAt, setExpectedBackAt] = useState(toLocalInput(current.expectedBackAt));
  const [scheduledStartAt, setScheduledStartAt] = useState(toLocalInput(current.scheduledStartAt));
  const [scheduledEndAt, setScheduledEndAt] = useState(toLocalInput(current.scheduledEndAt));
  const [scheduledMessage, setScheduledMessage] = useState(current.scheduledMessage || '');
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [notice, setNotice] = useState('');

  const loadHealth = useCallback(async () => {
    if (authMode === 'demo') return;
    try {
      const res = await fetch('/api/admin/system-health', { credentials: 'same-origin' });
      if (res.ok) setHealth(await res.json());
    } catch { /* demo/offline */ }
  }, [authMode]);

  useEffect(() => { void loadHealth(); }, [loadHealth]);

  const save = async (maintenance: MaintenanceConfig, text: string) => {
    await onSaveModuleConfig({
      ...moduleConfig,
      maintenance: { ...maintenance, updatedAt: new Date().toISOString(), updatedBy: 'admin' },
    });
    setNotice(text);
  };

  const toggleActive = () =>
    save(
      { ...current, active: !current.active, message: message || undefined, expectedBackAt: fromLocalInput(expectedBackAt) },
      current.active ? 'Underhållsläget är avstängt. Alla kan arbeta igen.' : 'Underhåll pågår nu för kollegorna. Du som admin kan arbeta vidare.'
    );

  const saveSchedule = () =>
    save(
      {
        ...current,
        scheduledStartAt: fromLocalInput(scheduledStartAt),
        scheduledEndAt: fromLocalInput(scheduledEndAt),
        scheduledMessage: scheduledMessage || undefined,
      },
      scheduledStartAt ? 'Kommande underhåll är schemalagt. Kollegorna ser en notis i förväg.' : 'Schemalagt underhåll är borttaget.'
    );

  const restart = async () => {
    try {
      const res = await fetch('/api/admin/restart', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'OmniFASTIGHET' },
        body: '{}',
      });
      const body = await res.json().catch(() => ({}));
      setNotice(body.message || body.error || 'Omstart begärd.');
    } catch {
      setNotice('Systemet startar om. Vänta en stund och ladda om sidan.');
    }
  };

  return (
    <div className="ds-card p-5 space-y-4">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-sm font-bold inline-flex items-center gap-2">
            <Wrench className="w-4 h-4" /> Underhåll &amp; självläkning
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Slå på underhåll vid uppdatering eller fel. Kollegor möts av en vänlig sida,
            du som admin kan alltid logga in och arbeta. Systemet startar om sig självt
            vid krasch eller hängning när det startats via startfilen (watchdog).
          </p>
        </div>
        <span className={`text-xs font-semibold px-2 py-1 rounded-full ${status.active ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>
          {status.active ? 'Underhåll pågår' : status.scheduled ? 'Underhåll schemalagt' : 'Normal drift'}
        </span>
      </div>

      {notice && <p role="status" className="text-xs bg-slate-100 rounded-lg px-3 py-2">{notice}</p>}

      <div className="grid gap-3 md:grid-cols-2">
        <label className="text-xs space-y-1">
          <span className="font-medium">Meddelande till kollegorna</span>
          <input
            className="ds-input w-full"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Underhåll pågår. Systemet är snart tillbaka."
          />
        </label>
        <label className="text-xs space-y-1">
          <span className="font-medium">Beräknas tillbaka</span>
          <input type="datetime-local" className="ds-input w-full" value={expectedBackAt} onChange={(e) => setExpectedBackAt(e.target.value)} />
        </label>
      </div>
      <button type="button" onClick={() => void toggleActive()} className="ds-btn-primary px-3 py-1.5 text-xs font-medium rounded-lg cursor-pointer">
        {current.active ? 'Stäng av underhållsläget' : 'Starta underhåll nu'}
      </button>

      <div className="border-t pt-3 space-y-3">
        <h3 className="text-xs font-bold inline-flex items-center gap-2">
          <CalendarClock className="w-4 h-4" /> Kommande underhåll (notis i förväg)
        </h3>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-xs space-y-1">
            <span className="font-medium">Start</span>
            <input type="datetime-local" className="ds-input w-full" value={scheduledStartAt} onChange={(e) => setScheduledStartAt(e.target.value)} />
          </label>
          <label className="text-xs space-y-1">
            <span className="font-medium">Slut</span>
            <input type="datetime-local" className="ds-input w-full" value={scheduledEndAt} onChange={(e) => setScheduledEndAt(e.target.value)} />
          </label>
          <label className="text-xs space-y-1">
            <span className="font-medium">Meddelande</span>
            <input className="ds-input w-full" value={scheduledMessage} onChange={(e) => setScheduledMessage(e.target.value)} placeholder="Planerat underhåll, spara ditt arbete innan dess." />
          </label>
        </div>
        <button type="button" onClick={() => void saveSchedule()} className="ds-btn-control px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer">
          Spara schemalagt underhåll
        </button>
        {status.scheduled && (
          <p className="text-xs text-slate-500">Nästa underhåll: {fmt(status.scheduledStartAt)} – {fmt(status.scheduledEndAt)}. Det aktiveras automatiskt.</p>
        )}
      </div>

      <div className="border-t pt-3 space-y-2">
        <h3 className="text-xs font-bold inline-flex items-center gap-2">
          <Activity className="w-4 h-4" /> Systemhälsa
        </h3>
        {health ? (
          <ul className="text-xs text-slate-600 space-y-1">
            <li>Version {health.version} · port {health.port} · igång sedan {fmt(health.startedAt)} ({fmtUptime(health.uptimeSec)})</li>
            <li>
              Självläkning (watchdog): {health.watchdogManaged ? 'aktiv — systemet startar om sig självt vid fel' : 'inte aktiv — starta via startfilen för automatisk omstart'}
              {health.watchdog?.restarts ? ` · omstarter: ${health.watchdog.restarts}` : ''}
              {health.watchdog?.lastRestartAt ? ` · senaste omstart ${fmt(health.watchdog.lastRestartAt)}` : ''}
            </li>
          </ul>
        ) : (
          <p className="text-xs text-slate-500">{authMode === 'demo' ? 'Demo: systemhälsa visas i riktig installation.' : 'Hämtar systemhälsa…'}</p>
        )}
        <div className="flex gap-2 flex-wrap">
          <button type="button" onClick={() => void loadHealth()} className="ds-btn-control inline-flex items-center gap-1 px-3 py-1.5 text-xs rounded-lg border cursor-pointer" title="Uppdatera systemhälsa" aria-label="Uppdatera systemhälsa">
            <RefreshCw className="w-4 h-4" />
          </button>
          <button type="button" onClick={() => void restart()} className="ds-btn-control px-3 py-1.5 text-xs rounded-lg border cursor-pointer" title="Starta om systemet (watchdog startar det igen)" aria-label="Starta om systemet">
            Starta om systemet
          </button>
        </div>
        {health?.logTail && (
          <details className="text-xs">
            <summary className="cursor-pointer font-medium">Senaste felinformation (rensad)</summary>
            <pre className="mt-2 whitespace-pre-wrap bg-slate-100 rounded-lg p-3 max-h-40 overflow-auto">{health.logTail}</pre>
          </details>
        )}
      </div>
    </div>
  );
};
