/**
 * Verifierade OpenStreetMap-koordinater för Exempelstaden/FASTIGHETSSYSTEM-fastigheter.
 * Används vid import av Fastighetssystem v2 JSON och som fallback i kartvyn om koordinater saknas.
 */

export const EXEMPEL_COORDS_BY_OBJECT_NO: Record<string, readonly [number, number]> = {};

export const EXEMPEL_COORDS_BY_ADDRESS: Record<string, readonly [number, number]> = {};

function parseAddressKey(raw: string): { full: string; street: string } {
  const first = String(raw || '')
    .split(';')[0]
    .trim()
    .replace(/\bS\s+Förstadsgatan/i, 'Södra Förstadsgatan')
    .replace(/\bN\s+Bulltofta/i, 'Norra Bulltofta')
    .replace(/\bV\s+Skrävlinge/i, 'Västra Skrävlinge')
    .replace(/\bÖ\s+Förstadsgatan/i, 'Östra Förstadsgatan')
    .replace(/,\s*Oxie$/i, '')
    .replace(/\s*-\s*[A-Za-zÅÄÖåäö]+\s*\d+.*/i, '')
    .trim();
  const m = first.match(/^(.+?)\s+(\d+)/);
  if (m) {
    const street = m[1].trim().toLowerCase();
    return { full: `${street}|${m[2]}`, street };
  }
  const street = first.toLowerCase();
  return { full: street, street };
}

export function isValidSwedenCoord(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= 55.2 &&
    lat <= 69.2 &&
    lng >= 10.5 &&
    lng <= 24.5
  );
}

export function resolvePropertyCoords(prop: {
  objectNo?: string;
  propertyCode?: string;
  address?: string;
  municipality?: string;
  lat?: number;
  lng?: number;
}): { lat: number; lng: number } | null {
  const isExempel = !prop.municipality || /malm[oö]/i.test(prop.municipality);
  const inSkane =
    typeof prop.lat === 'number' &&
    typeof prop.lng === 'number' &&
    Number.isFinite(prop.lat) &&
    Number.isFinite(prop.lng) &&
    prop.lat >= 55.3 &&
    prop.lat <= 56.5 &&
    prop.lng >= 12.4 &&
    prop.lng <= 14.5;

  // Om befintliga koordinater redan är rimliga (för Exempelstaden: inom Skåne; annars inom Sverige), behåll dem
  if (isExempel ? inSkane : isValidSwedenCoord(prop.lat, prop.lng)) {
    return { lat: prop.lat!, lng: prop.lng! };
  }

  const objKey = String(prop.objectNo || prop.propertyCode || '').trim().toUpperCase();
  if (objKey && EXEMPEL_COORDS_BY_OBJECT_NO[objKey]) {
    const [lat, lng] = EXEMPEL_COORDS_BY_OBJECT_NO[objKey];
    return { lat, lng };
  }

  if (prop.address) {
    const { full, street } = parseAddressKey(prop.address);
    if (full && EXEMPEL_COORDS_BY_ADDRESS[full]) {
      const [lat, lng] = EXEMPEL_COORDS_BY_ADDRESS[full];
      return { lat, lng };
    }
    if (street && EXEMPEL_COORDS_BY_ADDRESS[street]) {
      const [lat, lng] = EXEMPEL_COORDS_BY_ADDRESS[street];
      return { lat, lng };
    }
  }

  return null;
}
