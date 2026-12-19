import { ProjectMeeting, ProjectDocument, M365LogEntry } from '../src/types/index.ts';

export interface SsoGraphStatus {
  connected: boolean;
  ssoConfigured: boolean;
  tenantName: string;
  tenantId: string;
  clientIdConfigured: boolean;
  redirectUri: string;
  simulated: boolean;
  authenticatedUser: string;
  scopes: string[];
}

export interface IMicrosoftGraphService {
  syncMeetingToOutlook(meeting: ProjectMeeting, projectName: string): Promise<{ eventId: string; webLink: string }>;
  notifyTeamsChannel(projectName: string, channelName: string, message: { title: string; body: string; urgent?: boolean }): Promise<{ messageId: string; timestamp: string }>;
  syncDocumentMetadata(doc: ProjectDocument, projectName: string): Promise<{ sharePointItemUrl: string; driveId: string }>;
  getConnectionStatus(): Promise<SsoGraphStatus>;
  getAuditLogs(): Promise<M365LogEntry[]>;
}

/**
 * Microsoft Entra ID (SSO / OIDC) + Microsoft Graph-adapter.
 * Ingen simulerad eller påhittad data — kräver skarpa miljövariabler
 * (ENTRA_TENANT_ID, ENTRA_CLIENT_ID, ENTRA_CLIENT_SECRET / OIDC-redirect) från kommunens IT.
 */
export class MockGraphService implements IMicrosoftGraphService {
  private logs: M365LogEntry[] = [];

  private getSsoEnv() {
    const tenantId = (process.env.ENTRA_TENANT_ID || process.env.AZURE_TENANT_ID || '').trim();
    const clientId = (process.env.ENTRA_CLIENT_ID || process.env.AZURE_CLIENT_ID || '').trim();
    const tenantName = (process.env.ENTRA_TENANT_NAME || 'Ej ansluten (väntar på kommunal Entra ID / SSO)').trim();
    const redirectUri = (process.env.ENTRA_REDIRECT_URI || '/api/auth/sso/callback').trim();
    const configured = Boolean(tenantId && clientId);
    return { tenantId, clientId, tenantName, redirectUri, configured };
  }

  async getConnectionStatus(): Promise<SsoGraphStatus> {
    const env = this.getSsoEnv();
    return {
      connected: env.configured,
      ssoConfigured: env.configured,
      tenantName: env.tenantName,
      tenantId: env.tenantId ? `${env.tenantId.slice(0, 8)}…` : 'Ej angiven',
      clientIdConfigured: Boolean(env.clientId),
      redirectUri: env.redirectUri,
      simulated: false,
      authenticatedUser: env.configured ? 'Entra ID SSO aktiv' : 'Ej kopplad (lokal inloggning)',
      scopes: ['openid', 'profile', 'email', 'User.Read', 'Calendars.ReadWrite', 'Mail.Send'],
    };
  }

  async syncMeetingToOutlook(_meeting: ProjectMeeting, _projectName: string): Promise<{ eventId: string; webLink: string }> {
    const env = this.getSsoEnv();
    if (!env.configured) {
      throw new Error(
        'Microsoft 365 / Outlook-synk kräver konfigurerad SSO (ENTRA_TENANT_ID & ENTRA_CLIENT_ID). Ingen simulering utfördes.'
      );
    }
    throw new Error('Skarp Microsoft Graph OAuth2-token krävs via inloggad SSO-session.');
  }

  async notifyTeamsChannel(
    _projectName: string,
    _channelName: string,
    _message: { title: string; body: string; urgent?: boolean }
  ): Promise<{ messageId: string; timestamp: string }> {
    const env = this.getSsoEnv();
    if (!env.configured) {
      throw new Error(
        'Teams-avisering är inte kopplad — konfigurera kommunal Microsoft Entra ID (SSO) först.'
      );
    }
    throw new Error('Skarp Microsoft Graph OAuth2-token krävs via inloggad SSO-session.');
  }

  async syncDocumentMetadata(_doc: ProjectDocument, _projectName: string): Promise<{ sharePointItemUrl: string; driveId: string }> {
    return { sharePointItemUrl: '', driveId: '' };
  }

  async getAuditLogs(): Promise<M365LogEntry[]> {
    return this.logs;
  }
}
