export type PdfMask = { x: number; y: number; width: number; height: number };
export type PdfRun = { text: string; box: PdfMask };

// A suggestion, not an assurance of anonymity. Include spaced digits, long form and
// coordination numbers. Do not mask an organisation number just because it has ten digits.
const separator = '[ \\u00a0\\u2009]*';
const personPattern = new RegExp(
  `(?<!\\d)(?:[12]${separator}[09]${separator})?((?:\\d${separator}){6})(?:[-+−–]${separator})?((?:\\d${separator}){3}\\d)(?!\\d)`, 'g'
);
export function suggestPdfMasks(lines: PdfRun[][]): { masks: PdfMask[]; matches: number } {
  const masks = new Set<PdfMask>();
  let matches = 0;
  for (const runs of lines) {
    let text = '';
    const spans = runs.map(({ text: value, box }, index) => {
      if (index) text += ' ';
      const start = text.length;
      text += value;
      return { start, end: text.length, box };
    });
    for (const hit of text.matchAll(personPattern)) {
      const date = hit[1].replace(/\D/g, '');
      const month = Number(date.slice(2, 4));
      const day = Number(date.slice(4, 6));
      if (month < 1 || month > 12 || !((day >= 1 && day <= 31) || (day >= 61 && day <= 91))) continue;
      const start = hit.index!;
      const end = start + hit[0].length;
      const covering = spans.filter((span) => span.start < end && span.end > start);
      if (covering.length) {
        matches++;
        // Cover whole matching text runs, not a fragile approximate substring of a PDF glyph run.
        covering.forEach((span) => masks.add(span.box));
      }
    }
  }
  return { masks: [...masks], matches };
}

export function clipMask(x1: number, y1: number, x2: number, y2: number): PdfMask {
  const clamp = (n: number) => Math.min(1, Math.max(0, n));
  const x = clamp(Math.min(x1, x2)), y = clamp(Math.min(y1, y2));
  return { x, y, width: clamp(Math.max(x1, x2)) - x, height: clamp(Math.max(y1, y2)) - y };
}

export type PdfOcrBox = { x0: number; y0: number; x1: number; y1: number };
export type PdfOcrBlock = { paragraphs: { lines: { words: { text: string; bbox: PdfOcrBox }[] }[] }[] };
export function runsFromOcr(blocks: PdfOcrBlock[], width: number, height: number) {
  return blocks.flatMap((block) => block.paragraphs.flatMap((para) =>
    para.lines.map((line) => line.words.map(({ text, bbox }) => {
      const px = Math.max(3, (bbox.y1 - bbox.y0) * 0.16);
      return { text, box: clipMask((bbox.x0 - px) / width, (bbox.y0 - px) / height, (bbox.x1 + px) / width, (bbox.y1 + px) / height) };
    }))
  ));
}

export function masksFromOcr(blocks: PdfOcrBlock[], width: number, height: number) {
  return suggestPdfMasks(runsFromOcr(blocks,width,height));
}
