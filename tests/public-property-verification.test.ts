import { describe, expect, it } from 'vitest';
import { buildPublicPropertyMapUrl, normalizePublicStreetAddress } from '../src/utils/publicPropertyVerification.ts';

describe('Frivillig adresskontroll i Exempelkommunensatlas', () => {
  it('producerar ingen adresslänk utan ett uttryckligt val', () => {
    expect(buildPublicPropertyMapUrl('Fiktiva Provvägen 42', false)).toBeNull();
  });

  it('bygger en enda tillåten HTTPS-adress, med bara den angivna gatuadressen', () => {
    const url = new URL(buildPublicPropertyMapUrl(' Fiktiva  Provvägen 42 A ', true)!);
    expect(url.origin).toBe('https://stadsatlas.exempel.se');
    expect(url.pathname).toBe('/objektkarta/');
    expect(url.searchParams.get('q')).toBe('Fiktiva Provvägen 42 A');
    expect([...url.searchParams.keys()]).toEqual(['q']);
  });

  it.each([
    '', '12', 'Fiktiva Provvägen', 'Fiktiva Provvägen 2, lgh 1900',
    'Fiktiva Provvägen 2-4', 'Fiktiva Provvägen 2\nannan uppgift',
    'Fiktiva Provvägen 42&q=hemlig', 'https://example.invalid/', 'Fiktiva Provvägen 0101011234',
    'Fiktiva Provvägen 2 000 00 Exempelstad', 'Fiktiva Provvägen 2 / Fiktiva Testgatan 3',
  ])('skickar inte underlag som inte är en enda enkel gatuadress: %j', (address) => {
    expect(buildPublicPropertyMapUrl(address, true)).toBeNull();
  });

  it('behåller åäö och tar bort inledande blanksteg', () => {
    expect(normalizePublicStreetAddress(' ÅÄÖvägen 2b')).toBe('ÅÄÖvägen 2b');
  });
});
