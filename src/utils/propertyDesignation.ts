import type { Property } from '../types/index.ts';

/** Use the dedicated field. Older rows may only have a designation in the legacy code. */
export function readPropertyDesignation(
  property: Pick<Property, 'propertyDesignation' | 'propertyCode' | 'objectNo'>,
): string {
  if (typeof property.propertyDesignation === 'string') return property.propertyDesignation.trim();
  const legacyCode = property.propertyCode?.trim() || '';
  if (legacyCode.toUpperCase() === property.objectNo?.trim().toUpperCase()) return '';
  // Numeric object numbers and internal codes are not official designations.
  // Keep old, unambiguously formatted designations visible without changing stored data.
  return /\p{L}.*\d+\s*:\s*\d+$/u.test(legacyCode) ? legacyCode : '';
}

export type DesignationIssue = 'address' | 'activity' | 'object-number' | 'unrecognized';

export interface DesignationContext {
  address?: string;
  objectNo?: string;
  occupancyNames?: readonly string[];
}

const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/gu, ' ');
const fold = (s: string) => normalize(s).toLocaleLowerCase('sv-SE');
const activity = /(?<![\p{L}\p{N}])(?:fastighet|hsl|säbo|ordbo|lss|hemtjänst(?:en)?|vårdbo(?:ende(?:t)?)?|korttid(?:sboende)?|växelvård|mötesplats(?:en)?|gruppboende(?:t)?|rehab(?:ilitering)?)(?![\p{L}\p{N}])/iu;
const addressForm = /(?:gata(?:n)?|väg(?:en)?|gränd(?:en)?|torg(?:et)?|allé(?:n)?|stig(?:en)?|plats(?:en)?|strand(?:en)?|backe(?:n)?|leden|kaj(?:en)?)\s+\d+\s*[a-z]?(?:\s*[-–,].*)?$/iu;
const subdivision = /^[\p{L}][\p{L}\p{N} .’'\-]*?\s+\d+\s*:\s*\d+$/u;
const block = /^[\p{L}][\p{L}\p{N} .’'\-]*?\s+\d+$/u;

export function validatePropertyDesignation(value: string, context: DesignationContext = {}): {
  designation: string; issue?: DesignationIssue;
} {
  const clean = normalize(value);
  if (!clean) return { designation: '' };
  const lower = fold(clean);
  if (context.address && lower === fold(context.address) || addressForm.test(clean)) {
    return { designation: '', issue: 'address' };
  }
  if (context.objectNo && lower === fold(context.objectNo)) {
    return { designation: '', issue: 'object-number' };
  }
  if (activity.test(clean) || context.occupancyNames?.some((name) => {
    const linked = fold(name);
    if (!linked) return false;
    if (lower === linked) return true;
    // A block name and verksamhet can legitimately share a name.
    return linked.includes(' ') && (lower.endsWith(' ' + linked) || lower.startsWith(linked + ' '));
  })) return { designation: '', issue: 'activity' };
  const compatible = clean.replace(/-(\d+\s*:\s*\d+)$/u, ' $1');
  if (!subdivision.test(compatible) && !block.test(compatible)) {
    return { designation: '', issue: 'unrecognized' };
  }
  return { designation: compatible.replace(/\s*:\s*/gu, ':') };
}
