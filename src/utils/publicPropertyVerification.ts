export const EXEMPEL_STADSATLAS = 'https://stadsatlas.exempel.se/objektkarta/';
export const EXEMPEL_PUBLIC_CARE_LIST =
  'https://exempel.se/Vard--och-omsorgsboenden-i-Exempel/Alla-vard--och-omsorgsboenden.html';

export function normalizePublicStreetAddress(value: string): string | null {
  // Single conventional street number; don't pass apartment IDs, multiple
  // addresses, notes, post addresses or multiline data to the external map.
  if (/[^\p{L}\p{M}\p{N}\p{Zs}.’'\-]/u.test(value)) return null;
  const address = value.normalize('NFC').trim().replace(/\p{Zs}+/gu, ' ');
  if (
    address.length > 100 ||
    !/^[\p{L}][\p{L}\p{M}\p{N} .’'\-]* \d{1,4}(?: ?\p{L})?$/u.test(address)
  ) return null;
  return address;
}

export function buildPublicPropertyMapUrl(address: string, confirmedPublic: boolean): string | null {
  if (!confirmedPublic) return null;
  const query = normalizePublicStreetAddress(address);
  if (!query) return null;
  const map = new URL(EXEMPEL_STADSATLAS);
  map.searchParams.set('q', query);
  return map.toString();
}
