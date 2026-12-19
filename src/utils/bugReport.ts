import { scrubTextInRam } from './privacyScrubber.ts';

/**
 * Anmäl bugg — diskret, lokal först, ingenting lämnar systemet automatiskt.
 * Rapporten tvättas (e-post, telefon, personnummer, IP, konton + förvaltningens
 * egna namn/ort/verksamhet), sparas i lokal kö i databasen och kan först efter
 * admin-godkännande synkas till GitHub via förifylld issue-länk (ingen token
 * i klienten). Ingen IP, ingen verksamhet, inga personuppgifter följer med.
 */
export interface BugReport {
  id: string;
  title: string;
  description: string;
  steps: string;
  expected: string;
  actual: string;
  /** Generisk modul/sida, t.ex. "properties" — aldrig fastighetsnamn/adress. */
  module: string;
  appVersion: string;
  language: string;
  status: 'queued' | 'approved' | 'synced' | 'rejected';
  createdAt: string;
  approvedAt?: string;
  syncedAt?: string;
}

export interface BugReportSettings {
  githubSyncEnabled: boolean;
  repo: string;
}

export const DEFAULT_BUG_REPORT_SETTINGS: BugReportSettings = {
  githubSyncEnabled: false,
  repo: 'Omidos/Fastighetssystem-2.0',
};

const IP_RE = /\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g;
const IPV6_RE = /\b(?:[0-9a-fA-F]{1,4}:){2,7}[0-9a-fA-F]{1,4}\b/g;

export function scrubBugText(input: string, forbiddenTerms: string[] = []): string {
  let text = scrubTextInRam(input || '', {
    maskPersonalIds: true,
    maskPhones: true,
    maskEmails: true,
    maskNames: true,
    maskBankAccounts: true,
    allowlistWords: [],
  }).scrubbedText;
  text = text.replace(IP_RE, '[IP]').replace(IPV6_RE, '[IP]');
  for (const term of forbiddenTerms.map((t) => t.trim()).filter((t) => t.length >= 3)) {
    text = text.replace(new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '[ORGANISATION]');
  }
  return text;
}

export interface BugReportInput {
  title: string;
  description: string;
  steps?: string;
  expected?: string;
  actual?: string;
  module: string;
  appVersion: string;
  language: string;
}

export function buildBugReport(
  input: BugReportInput,
  forbiddenTerms: string[],
  now = new Date().toISOString(),
  id = `bug-${Date.now().toString(36)}`,
): BugReport {
  const scrub = (v?: string) => scrubBugText(v || '', forbiddenTerms).trim();
  return {
    id,
    title: scrub(input.title).slice(0, 160) || 'Buggrapport',
    description: scrub(input.description),
    steps: scrub(input.steps),
    expected: scrub(input.expected),
    actual: scrub(input.actual),
    module: scrub(input.module).slice(0, 60),
    appVersion: scrub(input.appVersion).slice(0, 40),
    language: input.language === 'en' ? 'en' : 'sv',
    status: 'queued',
    createdAt: now,
  };
}

/** Exakt det som skulle skickas — användaren/admin ser förhandsvisningen. */
export function bugReportMarkdown(report: BugReport): string {
  return [
    `## Bugg: ${report.title}`,
    '',
    `- Modul/sida: ${report.module}`,
    `- Version: ${report.appVersion}`,
    `- Språk: ${report.language}`,
    '',
    '### Beskrivning', report.description || '—',
    '',
    '### Steg för att återskapa', report.steps || '—',
    '',
    '### Förväntat', report.expected || '—',
    '',
    '### Faktiskt', report.actual || '—',
    '',
    '_Anonymiserad rapport från Fastighetssystem. Inga personuppgifter, ingen IP, ingen verksamhet._',
  ].join('\n');
}

/** Admin-grind: synk bara om admin slagit på synk OCH godkänt just rapporten. */
export function canSyncBugReport(
  report: BugReport,
  settings: BugReportSettings | undefined,
  isAdmin: boolean,
): boolean {
  return Boolean(isAdmin && settings?.githubSyncEnabled && report.status === 'approved');
}

export function approveBugReport(report: BugReport, isAdmin: boolean, now = new Date().toISOString()): BugReport {
  if (!isAdmin || report.status !== 'queued') return report;
  return { ...report, status: 'approved', approvedAt: now };
}

/** Förifylld GitHub issue-länk — ingen token lagras eller behövs i klienten. */
export function githubIssueUrl(report: BugReport, settings: BugReportSettings | undefined): string {
  const repo = (settings?.repo || DEFAULT_BUG_REPORT_SETTINGS.repo).replace(/^\/+|\/+$/g, '');
  const params = new URLSearchParams({
    title: `[Bugg] ${report.title}`,
    body: bugReportMarkdown(report),
    labels: 'bug',
  });
  return `https://github.com/${repo}/issues/new?${params.toString()}`;
}
