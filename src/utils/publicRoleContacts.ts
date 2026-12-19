import type { PropertyOwner, PublicRoleContact } from '../types/index.ts';

const commonRoles = new Set([
  'kundservice', 'kundtjanst', 'kundtjänst', 'kontakt', 'kontaktaoss',
  'support', 'information', 'info', 'order', 'bestallning', 'beställning',
  'felanmalan', 'felanmälan', 'serviceanmalan', 'serviceanmälan', 'reception',
  'vaxel', 'växel', 'faktura', 'ekonomi', 'uthyrning', 'bostad', 'fastigheter',
  'serviceforvaltningen', 'serviceförvaltningen', 'leverantorsreskontra', 'leverantörsreskontra',
]);
const privateMail = new Set([
  'gmail.com','googlemail.com','hotmail.com','hotmail.se','outlook.com','outlook.se','live.com','live.se',
  'icloud.com','me.com','mac.com','yahoo.com','yahoo.se','aol.com','proton.me','protonmail.com','gmx.com','telia.com',
]);
const locationSuffixes = new Set(['exempel', 'exempelsydvast', 'lund', 'skane', 'syd', 'sverige', 'region', 'sef']);
const exactEmail = /^[a-z0-9._-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/;
export function isRoleAddress(raw: string): boolean {
  const email = raw.trim().toLowerCase();
  if (!exactEmail.test(email) || email.length > 180) return false;
  const [local, domain] = email.split('@');
  const parts = local.split(/[._-]/);
  return !privateMail.has(domain) && parts.some((part) => commonRoles.has(part)) &&
    parts.every((part) => commonRoles.has(part) || locationSuffixes.has(part));
}
function sourceUrl(raw: string): URL | undefined {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.port || raw.length > 400) return;
    return url;
  } catch { return undefined; }
}
function sameOwnerWebsite(source: string, website?: string) {
  const actual = sourceUrl(source), site = website && sourceUrl(website);
  if (!actual || !site) return false;
  const canonical = (host: string) => host.toLowerCase().replace(/^www\./, '');
  const a = canonical(actual.hostname), b = canonical(site.hostname);
  return a === b || a.endsWith('.' + b);
}
const ownerKey = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('sv-SE');

export function uniqueRoleContacts(raw: unknown): PublicRoleContact[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const entries: PublicRoleContact[] = [];
  for (const item of raw.slice(0, 100)) {
    if (!item || typeof item !== 'object') continue;
    const { ownerId, email, source } = item;
    if (typeof ownerId !== 'string' || !ownerId.trim() || ownerId.length > 100 || typeof email !== 'string' ||
      !isRoleAddress(email) || typeof source !== 'string' || !sourceUrl(source)) continue;
    const exact = email.trim().toLowerCase();
    const key = ownerId + '\x00' + exact;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push({ ownerId, email: exact, source });
  }
  return entries;
}
export function prepareRoleContactImport(data: unknown, owners: PropertyOwner[]) {
  if (!data || typeof data !== 'object' || !('entries' in data) || !Array.isArray(data.entries) ||
      !('version' in data) || data.version !== 1 || data.entries.length > 100) {
    throw new Error('Filen är inte en giltig lista över funktionsadresser.');
  }
  const accepted: PublicRoleContact[] = [];
  let rejected = 0;
  for (const item of data.entries) {
    if (!item || typeof item.ownerName !== 'string' || typeof item.source !== 'string' || typeof item.email !== 'string') {
      rejected++;
      continue;
    }
    const matches = owners.filter((owner) => ownerKey(owner.name) === ownerKey(item.ownerName));
    if (matches.length !== 1 || !sameOwnerWebsite(item.source, matches[0].website) || !isRoleAddress(item.email)) {
      rejected++;
      continue;
    }
    accepted.push({ ownerId: matches[0].id, email: item.email, source: item.source });
  }
  return { contacts: uniqueRoleContacts(accepted), rejected };
}
export function approvedEmailsForOwner(contacts: PublicRoleContact[], owner?: PropertyOwner): string[] {
  if (!owner) return [];
  return uniqueRoleContacts(contacts)
    .filter((entry) => entry.ownerId === owner.id && sameOwnerWebsite(entry.source, owner.website))
    .map((entry) => entry.email);
}
