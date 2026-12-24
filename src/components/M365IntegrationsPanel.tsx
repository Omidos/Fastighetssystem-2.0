import { IconActionButton } from './IconActionButton';
import React, { useEffect, useState } from 'react';
import { M365LogEntry, Project } from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  RefreshCw,
} from 'lucide-react';

interface M365IntegrationsPanelProps {
  projects: Project[];
}

interface GraphStatusView {
  connected: boolean;
  ssoConfigured?: boolean;
  tenantName: string;
  tenantId?: string;
  clientIdConfigured?: boolean;
  redirectUri?: string;
  simulated: boolean;
  authenticatedUser: string;
  scopes?: string[];
}

export const M365IntegrationsPanel: React.FC<M365IntegrationsPanelProps> = () => {
  const [status, setStatus] = useState<GraphStatusView | null>(null);
  const [logs, setLogs] = useState<M365LogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const fetchStatusAndLogs = async () => {
    setIsLoading(true);
    try {
      const [statusRes, logsRes] = await Promise.all([
        api.getGraphStatus(),
        api.getGraphLogs(),
      ]);
      setStatus(statusRes as GraphStatusView);
      setLogs(logsRes);
    } catch (err) {
      console.error('Kunde inte hämta Microsoft 365 / SSO-status', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    void fetchStatusAndLogs();
  }, []);

  // Serverns nuvarande Graph-adapter är simulerad; en teststatus är inte en anslutning.
  const ssoReady = false;
  const scopes = status?.scopes || [
    'openid',
    'profile',
    'email',
    'User.Read',
    'Calendars.ReadWrite',
    'Mail.Send',
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight" style={{ color: 'var(--ds-ink)' }}>
            Microsoft 365 &amp; SSO (Entra ID)
          </h1>
          <p className="text-xs mt-0.5" style={{ color: 'var(--ds-muted)' }}>
            Testläge. Fastighetssystem kan förbereda Outlook-utkast, kalenderfiler och Teams-meddelanden utan Graph, men skickar eller synkar inget automatiskt här.
          </p>
        </div>

        <IconActionButton action="refresh"
          type="button"
          onClick={() => void fetchStatusAndLogs()}
          disabled={isLoading}
          className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
          <span>Kontrollera SSO-status</span>
        </IconActionButton>
      </div>

      {/* Statuskort för framtida Entra ID / Graph SSO */}
      <div className="ds-card p-4 sm:p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-2">
            <div
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border"
              style={{
                backgroundColor: ssoReady
                  ? 'color-mix(in srgb, var(--ds-ok) 14%, transparent)'
                  : 'color-mix(in srgb, var(--ds-warn) 14%, transparent)',
                borderColor: 'var(--ds-border)',
                color: ssoReady ? 'var(--ds-ok)' : 'var(--ds-warn)',
              }}
            >
              {ssoReady ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span>
                {ssoReady
                  ? 'Microsoft Entra ID (SSO) ansluten'
                  : 'SSO ej aktiverad (lokal inloggning aktiv)'}
              </span>
            </div>
            <h2 className="text-base font-bold" style={{ color: 'var(--ds-ink)' }}>
              Single Sign-On (SSO) &amp; Microsoft Graph API
            </h2>
          </div>

          <div
            className="rounded-xl border p-4 text-xs space-y-2 shrink-0 md:w-80"
            style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--ds-muted)' }}>Tenant:</span>
              <span className="font-mono text-[11px] truncate" style={{ color: 'var(--ds-ink)' }}>
                {status?.tenantName || 'Ej ansluten'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--ds-muted)' }}>Tenant ID:</span>
              <span className="font-mono text-[11px]" style={{ color: 'var(--ds-ink)' }}>
                {status?.tenantId || 'Ej angiven'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--ds-muted)' }}>Inloggningsläge:</span>
              <span className="font-mono text-[11px]" style={{ color: 'var(--ds-ink)' }}>
                {status?.authenticatedUser || 'Lokal inloggning'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--ds-muted)' }}>Redirect URI:</span>
              <span className="font-mono text-[11px]" style={{ color: 'var(--ds-ink)' }}>
                {status?.redirectUri || '/api/auth/sso/callback'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold" style={{ color: 'var(--ds-muted)' }}>Graph-logg:</span>
              <span className="font-mono text-[11px] tabular-nums" style={{ color: 'var(--ds-ink)' }}>
                {logs.length} anrop
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Miljövariabler & scopes för IT-avdelningen */}
      <div className="ds-card p-4 sm:p-5 space-y-3 text-xs">
        <h3 className="text-sm font-bold flex items-center gap-2" style={{ color: 'var(--ds-ink)' }}>
          <KeyRound className="w-4 h-4 text-teal-700" />
          <span>Konfiguration för kommunal SSO (Microsoft Entra ID)</span>
        </h3>
        <p style={{ color: 'var(--ds-muted)' }}>
          Ange följande miljövariabler på produktionsservern när IT-avdelningen aktiverar App Registration i Entra ID:
        </p>
        <pre
          className="p-3 rounded-lg border font-mono text-[11px] overflow-x-auto"
          style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)', color: 'var(--ds-ink)' }}
        >
{`ENTRA_TENANT_ID=<kommunens-tenant-guid>
ENTRA_CLIENT_ID=<app-registration-client-id>
ENTRA_CLIENT_SECRET=<hemlighet-i-key-vault>
ENTRA_TENANT_NAME="Exempelkommunen (Fastighetssystem)"
ENTRA_REDIRECT_URI=https://<server>/api/auth/sso/callback`}
        </pre>
        <div className="flex flex-wrap gap-1.5 pt-1">
          {scopes.map((sc) => (
            <span
              key={sc}
              className="px-2 py-0.5 rounded border font-mono text-[11px]"
              style={{ backgroundColor: 'var(--ds-surface-3)', borderColor: 'var(--ds-border)', color: 'var(--ds-ink)' }}
            >
              {sc}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
};


