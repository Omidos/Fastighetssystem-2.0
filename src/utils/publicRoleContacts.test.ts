import { describe, expect, it } from 'vitest';
import { approvedEmailsForOwner, isRoleAddress, prepareRoleContactImport, uniqueRoleContacts } from './publicRoleContacts.ts';
import { scrubTextInRam } from './privacyScrubber.ts';
import { applyUserProfileUpdate } from './userProfileMerge.ts';

const first = { id: 'one', name: 'Exempelfastigheter', website: 'https://www.example.org/' };
const second = { id: 'two', name: 'Annan ägare', website: 'https://www.example.org/' };
const saved = { ownerId: first.id, email: 'info@example.org', source: 'https://example.org/kontakt' };
const options = { maskPersonalIds: true, maskPhones: true, maskEmails: true, maskNames: true, maskBankAccounts: true, allowlistWords: [] };
describe('godkända funktionsadresser', () => {
  it('only exempts exact approved work addresses for the selected owner', () => {
    const input = 'info@example.org support@example.org firstname.lastname@example.org support@gmail.com';
    const result = scrubTextInRam(input, { ...options, approvedPublicEmails: approvedEmailsForOwner([saved], first) });
    expect(result.scrubbedText).toBe('info@example.org [E-POST] [E-POST] [E-POST]');
    expect(approvedEmailsForOwner([saved], second)).toEqual([]);
    expect(approvedEmailsForOwner([saved], undefined)).toEqual([]);
  });
  it('blocks personal names and private provider lookalikes', () => {
    expect(isRoleAddress('firstname.lastname@example.org')).toBe(false);
    expect(isRoleAddress('support@gmail.com')).toBe(false);
    expect(isRoleAddress('info.region@example.org')).toBe(true);
    expect(isRoleAddress('region.fastigheter@example.org')).toBe(true);
  });
  it('does not trust fake source hosts or a different owner', () => {
    const entry = { ownerName: first.name, email: saved.email, source: saved.source };
    const accepted = prepareRoleContactImport({ version: 1, entries: [
      entry,
      { ...entry, source: 'https://example.org.attacker.invalid/kontakt' },
      { ...entry, ownerName: 'Okänd' },
      { ...entry, email: 'support@hotmail.com' },
    ] }, [first, second]);
    expect(accepted).toEqual({ contacts: [saved], rejected: 3 });
  });
  it('can preserve a confirmed contact on a separate mail domain', () => {
    const entry = { ownerName: first.name, email: 'kundservice@example.net', source: saved.source };
    expect(prepareRoleContactImport({ version: 1, entries: [entry] }, [first]).contacts[0]?.email).toBe(entry.email);
  });
  it('deduplicates and permits removal of a previously approved exception', () => {
    expect(uniqueRoleContacts([saved, saved])).toEqual([saved]);
    const profile = applyUserProfileUpdate({}, { publicRoleContacts: [saved] });
    expect(profile.publicRoleContacts).toEqual([saved]);
    expect(applyUserProfileUpdate(profile, { publicRoleContacts: [] }).publicRoleContacts).toEqual([]);
  });
});
