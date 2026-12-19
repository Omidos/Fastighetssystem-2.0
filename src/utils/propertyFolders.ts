import type { Property } from '../types/index.ts';

export const PROPERTY_SUBFOLDERS = [
  { key: 'avtal', label: 'Avtal' },
  { key: 'ritningar', label: 'Ritningar' },
  { key: 'bilder', label: 'Bilder' },
  { key: 'projekt', label: 'Projekt' },
] as const;

export type PropertySubfolderKey = (typeof PROPERTY_SUBFOLDERS)[number]['key'];

export interface PropertySubfolderInfo {
  key: PropertySubfolderKey;
  label: string;
  path: string;
  url: string | null;
}

export interface PropertyFolderStructure {
  objectNumber: string;
  slug: string;
  rootPath: string;
  rootUrl: string | null;
  subfolders: PropertySubfolderInfo[];
}

export function slugifyPropertyName(name?: string | null): string {
  const raw = String(name || '')
    .trim()
    .toLowerCase()
    .replace(/å/g, 'a')
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/é|è|ê/g, 'e')
    .replace(/ü/g, 'u')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return raw || 'lokal';
}

export function sanitizeHttpUrl(raw?: string | null): string | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function joinBaseUrlAndPath(baseUrl: string | null, relPath: string): string | null {
  if (!baseUrl) return null;
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const cleanRel = relPath.replace(/^\/+/, '');
  return `${cleanBase}/${cleanRel}`;
}

export function buildPropertyFolderPaths(
  property: Pick<Property, 'id' | 'name' | 'objectNo' | 'propertyCode'>,
  baseUrl?: string | null
): PropertyFolderStructure {
  const rawObj = String(property.objectNo || property.propertyCode || property.id || '').trim();
  const objectNumber =
    rawObj
      .replace(/\s+/g, '-')
      .replace(/[^a-zA-Z0-9_-]+/g, '')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '') || 'okand';

  const slug = slugifyPropertyName(property.name);
  const rootPath = `fastigheter/${objectNumber}-${slug}/`;
  const safeBase = sanitizeHttpUrl(baseUrl);

  const subfolders: PropertySubfolderInfo[] = PROPERTY_SUBFOLDERS.map((sub) => {
    const path = `${rootPath}${sub.key}/`;
    return {
      key: sub.key,
      label: sub.label,
      path,
      url: joinBaseUrlAndPath(safeBase, path),
    };
  });

  return {
    objectNumber,
    slug,
    rootPath,
    rootUrl: joinBaseUrlAndPath(safeBase, rootPath),
    subfolders,
  };
}

/**
 * Kopierar text via Clipboard API med säker fallback om behörighet saknas (t.ex. i iframe).
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  const value = String(text ?? '');
  if (!value) return false;

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fallback nedan
    }
  }

  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = value;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export function inferMimeTypeFromNameOrUrl(nameOrUrl: string): string {
  const lower = String(nameOrUrl || '').split(/[?#]/)[0].toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  if (lower.endsWith('.dwg')) return 'application/acad';
  if (lower.endsWith('.ifc')) return 'application/x-step';
  if (lower.endsWith('.docx')) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (lower.endsWith('.doc')) return 'application/msword';
  if (lower.endsWith('.xlsx')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (lower.endsWith('.xls')) return 'application/vnd.ms-excel';
  if (lower.endsWith('.csv')) return 'text/csv';
  if (lower.endsWith('.txt') || lower.endsWith('.md')) return 'text/plain';
  if (lower.endsWith('.json')) return 'application/json';
  if (lower.endsWith('.zip')) return 'application/zip';
  return 'text/uri-list';
}

export function inferFileNameFromUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split('/').filter(Boolean);
    const last = segments[segments.length - 1];
    if (last) {
      const decoded = decodeURIComponent(last).trim();
      if (decoded && decoded.length <= 120) return decoded;
    }
    return parsed.hostname;
  } catch {
    return 'Länkad fil';
  }
}

export interface CaseNavigationTarget {
  mapsUrl: string | null;
  addressText: string;
  copyValue: string;
}

/**
 * Bygger extern navigeringslänk (Google Maps) utifrån ärendets fastighetskoordinater
 * eller gatuadress, samt en ren kopieringstext som fallback om adress/koordinater saknas.
 */
export function buildCaseNavigationTarget(
  workOrder: { address?: string; occupancyName?: string },
  property?: Pick<Property, 'name' | 'address' | 'postalAddress' | 'lat' | 'lng'> | null
): CaseNavigationTarget {
  const street = (property?.address || workOrder.address || '').trim();
  const postal = (property?.postalAddress || '').trim();
  const fullAddress = [street, postal].filter(Boolean).join(', ');
  const hasCoords =
    property?.lat != null &&
    property?.lng != null &&
    Number.isFinite(property.lat) &&
    Number.isFinite(property.lng);

  if (hasCoords) {
    const coordStr = `${property!.lat},${property!.lng}`;
    return {
      mapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(coordStr)}`,
      addressText: fullAddress || coordStr,
      copyValue: fullAddress || coordStr,
    };
  }

  if (fullAddress) {
    const query =
      /exempelstaden/i.test(fullAddress) || /\d{3}\s?\d{2}/.test(fullAddress)
        ? fullAddress
        : `${fullAddress}, Exempelstaden`;
    return {
      mapsUrl: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(query)}`,
      addressText: fullAddress,
      copyValue: fullAddress,
    };
  }

  const fallbackLabel = (property?.name || workOrder.occupancyName || '').trim();
  return {
    mapsUrl: null,
    addressText: fallbackLabel,
    copyValue: fallbackLabel,
  };
}

