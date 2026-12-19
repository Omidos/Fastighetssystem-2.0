import { describe, expect, it } from 'vitest';
import { analyzeBatchPdf, routeBatchPdf } from './pdfBatchAnalysis.ts';
import type { Property } from '../types/index.ts';
import type { PageMasks } from './pdfRedaction.ts';

const props = [
  { id: 'p1', objectNo: '1081', name: 'Syntetisk lokal', address: 'Testvägen 123', propertyCode: '1081' },
  { id: 'p2', objectNo: '1082', name: 'Andra lokalen', address: 'Provvägen 20', propertyCode: '1082' },
] as Property[];
const sample = 'Detta är en syntetisk fil med vanlig text utan namn eller personliga kontaktuppgifter.';
function page(number: number, lines: string[], confidence = 98): PageMasks {
  return {
    number, width: 580, height: 780, hasText: true, masks: [], matches: 0, ocrConfidence: confidence,
    lines: lines.map((text,i) => [{ text, box: { x: 0.1, y: 0.07 + 0.05 * i, width: 0.5, height: 0.025 } }]),
  };
}

describe('PDF batch routing and privacy checks', () => {
  it('only treats an explicitly labelled object and a known heading as clear', () => {
    const x = analyzeBatchPdf([page(1,['Hyresunderlag', 'Objektnummer: 1081', sample])], props);
    expect(x).toMatchObject({ propertyId:'p1', kind:'Hyresunderlag', routeIssue:'' });
    expect(x.pages[0].issues).toEqual([]);
    const y = routeBatchPdf([page(1, ['Hyresunderlag','Testvägen 123',sample])], props);
    expect(y.propertyId).toBe('p1');
    expect(y.routeIssue).toMatch(/Kontrollera/);
  });
  it('does not silently choose conflicting known object numbers or mixed headers', () => {
    const x = routeBatchPdf([
      page(1,['Ritning','Objektnummer: 1081','Hyresavtal',sample]),
      page(2,['Objektnummer: 1082',sample]),
    ], props);
    expect(x).toMatchObject({propertyId:'', kind:''});
    expect(x.routeIssue).toMatch(/Olika fastighetsuppgifter/);
  });
  it('sends a combined file to review and marks both relevant pages, even with strong OCR', () => {
    const x = analyzeBatchPdf([
      page(1, ['Hyresunderlag', 'Objektnummer: 1081', sample]),
      page(2, [sample]),
      page(3, ['Ritning', 'Objektnummer: 1082', sample]),
    ], props);
    expect(x).toMatchObject({propertyId:'', kind:''});
    expect(x.routeIssue).toMatch(/Olika dokumenttyper/);
    expect(x.pages.filter(p => p.issues.length).map(p => p.number)).toEqual([1, 3]);
    expect(x.pages[2].issues).toContain('Sidan innehåller fastighetsuppgifter som behöver jämföras.');
  });
  it('does not auto-route different document types even when the object agrees', () => {
    const x = analyzeBatchPdf([
      page(1, ['Hyresunderlag', 'Objektnummer: 1081', sample]),
      page(2, ['Serviceavtal', 'Objektnummer: 1081', sample]),
    ], props);
    expect(x).toMatchObject({propertyId:'p1', kind:''});
    expect(x.routeIssue).toMatch(/Olika dokumenttyper/);
  });
  it('flags sensitive spans, bad OCR and last agreement page without flagging unrelated clear pages', () => {
    const x = analyzeBatchPdf([
      page(1,['Hyresavtal','Obj.nr: 1081',sample]),
      page(2,[sample, 'E-post: privat@example.invalid']),
      page(3,['svagt'],52),
      page(4,[sample]),
    ], props);
    expect(x.pages.map(p=>p.issues.length)).toEqual([0,1,1,1]);
    expect(x.pages[1].masks).toHaveLength(1);
    expect(x.pages[2].issues[0]).toMatch(/för svag/);
    expect(x.pages[3].issues[0]).toMatch(/sista sida/);
  });
  it('flags boundary proposals and does not infer a property from a number in prose', () => {
    const x = analyzeBatchPdf([
      page(1,['Gränsdragningslista','Objektnr: 1081','Ventilation: Fastighetsägaren',sample]),
    ], props);
    expect(x.boundaryRows).toMatchObject([{ area:'Ventilation (OVK)', responsible:'Fastighetsägaren', page:1 }]);
    expect(x.pages[0].issues).toContain('Ansvarspunkter behöver bekräftas.');
    expect(routeBatchPdf([page(1,['Ritning','Detalj 1081',sample])], props).propertyId).toBe('');
  });
});
