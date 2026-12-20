import { describe, expect, it } from 'vitest';
import {
  approveBugReport, buildBugReport, bugReportMarkdown, canSyncBugReport,
  DEFAULT_BUG_REPORT_SETTINGS, githubIssueUrl, scrubBugText,
} from '../src/utils/bugReport.ts';

describe('Anmäl bugg: tvätt, kö, admin-grind', () => {
  it('scrubs email, phone, personnummer, IP and organisation terms', () => {
    const out = scrubBugText(
      'Kontakta anna.lindqvist@example.invalid 070-123 45 67, pnr 19900101-1234, ip 192.168.1.10, Exempelförvaltningen i Exempelstad',
      ['Exempelförvaltningen', 'Exempelstad'],
    );
    expect(out).not.toContain('anna.lindqvist');
    expect(out).not.toContain('070-123');
    expect(out).not.toContain('19900101');
    expect(out).not.toContain('192.168');
    expect(out).not.toContain('Exempelförvaltningen');
    expect(out).not.toContain('Exempelstad');
  });

  it('report is queued locally; sync requires admin + enabled + approved', () => {
    const report = buildBugReport(
      { title: 'Knappen fungerar inte', description: 'Se anna@example.invalid', module: 'properties', appVersion: '2026.12.20', language: 'sv' },
      [],
    );
    expect(report.status).toBe('queued');
    expect(report.description).not.toContain('anna@example');
    const settings = { ...DEFAULT_BUG_REPORT_SETTINGS };
    expect(settings.githubSyncEnabled).toBe(false);
    expect(canSyncBugReport(report, settings, true)).toBe(false);
    const approved = approveBugReport(report, true);
    expect(approved.status).toBe('approved');
    expect(canSyncBugReport(approved, settings, true)).toBe(false);
    expect(canSyncBugReport(approved, { ...settings, githubSyncEnabled: true }, false)).toBe(false);
    expect(canSyncBugReport(approved, { ...settings, githubSyncEnabled: true }, true)).toBe(true);
    expect(approveBugReport(report, false).status).toBe('queued');
  });

  it('github issue url is prefilled, token-free and anonymised', () => {
    const report = buildBugReport(
      { title: 'Fel', description: 'ip 10.0.0.5', module: 'dashboard', appVersion: '2026.12.20', language: 'en' }, [],
    );
    const url = githubIssueUrl(report, DEFAULT_BUG_REPORT_SETTINGS);
    expect(url.startsWith('https://github.com/Omidos/Fastighetssystem-2.0/issues/new?')).toBe(true);
    expect(decodeURIComponent(url)).not.toContain('10.0.0.5');
    expect(bugReportMarkdown(report)).toContain('Inga personuppgifter, ingen IP, ingen verksamhet');
  });
});
