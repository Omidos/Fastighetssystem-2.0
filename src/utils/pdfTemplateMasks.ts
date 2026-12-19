import type { PdfMask } from './pdfMaskGeometry.ts';

type PageSpec = { width: number; height: number };
type TemplateRule = { pages: PageSpec[]; masks: Record<number, PdfMask[]> };
const slots = 8;
const maxMasksPerPage = 50;
const maxRuleLength = 100_000;

function key(userId: string, propertyId: string, slot: number) {
  return `fastighet:pdf-template-masks:v1:${JSON.stringify([userId, propertyId, slot])}`;
}
function validSlot(slot: number) { return Number.isInteger(slot) && slot >= 1 && slot <= slots; }
function validPage(page: PageSpec) {
  return page && Number.isFinite(page.width) && Number.isFinite(page.height) && page.width > 0 && page.height > 0;
}
function cleanMasks(masks: unknown, pageCount: number) {
  if (!masks || typeof masks !== 'object' || Array.isArray(masks)) return undefined;
  const clean: Record<number, PdfMask[]> = {};
  for (const [k, list] of Object.entries(masks)) {
    const index = Number(k);
    if (!Number.isInteger(index) || String(index) !== k || index < 0 || index >= pageCount ||
        !Array.isArray(list) || list.length > maxMasksPerPage) return undefined;
    if (!list.length) continue;
    const boxes: PdfMask[] = [];
    for (const box of list) {
      if (!box || typeof box !== 'object') return undefined;
      const { x, y, width, height } = box as PdfMask;
      if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 ||
          height <= 0 || x + width > 1 + Number.EPSILON || y + height > 1 + Number.EPSILON) return undefined;
      boxes.push({ x, y, width, height });
    }
    clean[index] = boxes;
  }
  return clean;
}

export const pdfTemplateSlots = Array.from({ length: slots }, (_, index) => index + 1);

export function readPdfTemplateMasks(
  storage: Pick<Storage, 'getItem'>, userId: string, propertyId: string, slot: number, pages: PageSpec[],
): Record<number, PdfMask[]> | undefined {
  if (!userId || !propertyId || !validSlot(slot)) return;
  try {
    const raw = storage.getItem(key(userId, propertyId, slot));
    if (!raw || raw.length > maxRuleLength) return;
    const parsed: TemplateRule = JSON.parse(raw);
    if (!Array.isArray(parsed?.pages) || parsed.pages.length !== pages.length ||
        !parsed.pages.every((page, i) => validPage(page) && page.width === pages[i].width && page.height === pages[i].height)) return;
    return cleanMasks(parsed.masks, pages.length);
  } catch { return undefined; }
}

export function storePdfTemplateMasks(
  storage: Pick<Storage, 'setItem' | 'removeItem'>, userId: string, propertyId: string, slot: number,
  pages: PageSpec[], masks: Record<number, PdfMask[]>,
) {
  if (!userId || !propertyId || !validSlot(slot) || !pages.length || pages.length > 40 || !pages.every(validPage)) return false;
  const clean = cleanMasks(masks, pages.length);
  if (!clean) return false;
  try {
    const storageKey = key(userId, propertyId, slot);
    if (!Object.keys(clean).length) storage.removeItem(storageKey);
    else {
      const value = JSON.stringify({ pages: pages.map(({ width, height }) => ({ width, height })), masks: clean });
      if (value.length > maxRuleLength) return false;
      storage.setItem(storageKey, value);
    }
    return true;
  } catch { return false; }
}
