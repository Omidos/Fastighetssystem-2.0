export const drawingLayers = {
  door: { name: 'Dörrar', type: 'Dörr', prefix: 'D' },
  access: { name: 'Passage', type: 'Passage', prefix: 'P' },
  intercom: { name: 'Porttelefon', type: 'Porttelefon', prefix: 'T' },
  camera: { name: 'Kameror', type: 'Kamera', prefix: 'K' },
  alarm: { name: 'Larm', type: 'Larm', prefix: 'L' },
  other: { name: 'Övrigt', type: 'Övrigt', prefix: 'Ö' },
} as const;
export type DrawingLayer = keyof typeof drawingLayers;
export const drawingLayerIds = Object.keys(drawingLayers) as DrawingLayer[];
export const maxDrawingMarks = 300;
export const maxDrawingPages = 100;
export const maxDrawingBytes = 50 * 1024 * 1024;
export type DrawingMark = { id: number; layer: DrawingLayer; page: number; x: number; y: number; label: string };
export const drawingMarkCode = (m: DrawingMark) => drawingLayers[m.layer].prefix + m.id;
export const clampDrawingPosition = (n: number) => Math.min(0.975, Math.max(0.025, n));
export const drawingMarkerRadius = (w: number, h: number) => Math.max(7, Math.min(17, Math.min(w, h) * 0.016));
export const drawingSafeText = (s: string) => s.normalize('NFC').replace(/[^\x20-\x7e\xa0-\xff]/g, ' ').replace(/\s+/g,' ').trim();
export const drawingProjectFileName = (s: string) =>
  (drawingSafeText(s).replace(/[<>:"/\\|?*]+/g,'-').replace(/\.pdf$/i,'').replace(/^[. ]+|[. ]+$/g,'').slice(0,100) || 'Ritning') + ' - projektkopia.pdf';

export function cleanDrawingMarks(input: unknown, pageCount: number): DrawingMark[] {
  if (!Array.isArray(input)) return [];
  const ids = new Set<number>();
  const out: DrawingMark[] = [];
  for (const raw of input.slice(0, maxDrawingMarks)) {
    if (!raw || typeof raw !== 'object') continue;
    const m = raw as DrawingMark;
    if (!Number.isSafeInteger(m.id) || m.id < 1 || m.id > 99999 || ids.has(m.id) ||
      !drawingLayerIds.includes(m.layer) || !Number.isInteger(m.page) || m.page < 1 || m.page > pageCount ||
      !Number.isFinite(m.x) || m.x < 0 || m.x > 1 || !Number.isFinite(m.y) || m.y < 0 || m.y > 1 ||
      typeof m.label !== 'string') continue;
    ids.add(m.id);
    out.push({id:m.id, layer:m.layer, page:m.page, x:m.x, y:m.y, label:drawingSafeText(m.label).slice(0,70)});
  }
  return out;
}
