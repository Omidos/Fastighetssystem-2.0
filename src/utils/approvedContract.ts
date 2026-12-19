import type { Occupancy, PropertyDoc } from '../types/index.ts';
import type { ReviewedBoundary } from './scannedBoundaries.ts';

export function approvedContractOccupancy(
  propertyId: string, value: unknown, occupancies: Pick<Occupancy, 'id' | 'propertyId' | 'archived'>[],
): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string' || !occupancies.some((o) => o.id === value && o.propertyId === propertyId && !o.archived)) {
    throw new Error('Verksamheten måste vara aktiv och höra till den valda fastigheten.');
  }
  return value;
}

export async function registerApprovedContract(
  propertyId: string, title: string, occupancyId: string | undefined, pdf: File,
  deps: {
    saveFile: (file: File) => Promise<string>;
    createDoc: (propertyId: string, data: Partial<PropertyDoc>, boundaries?: ReviewedBoundary[]) => Promise<void>;
    boundaries?: ReviewedBoundary[];
  },
) {
  const cleanTitle = title.trim();
  if (!propertyId || !cleanTitle || cleanTitle.length > 120) throw new Error('Ange vilken fastighet avtalet gäller och ge det en kort titel.');
  if (pdf.type !== 'application/pdf' || pdf.size < 5 ||
      await pdf.slice(0, 5).text() !== '%PDF-') throw new Error('Den godkända filen är inte en giltig PDF.');
  if (pdf.size > 50 * 1024 * 1024) throw new Error('Den maskerade PDF-kopian är för stor (max 50 MB).');
  // Persist only the already flattened copy, never the OCR text or the uploaded original.
  const safeName = 'maskerat-avtal.pdf';
  const file = new File([pdf], safeName, { type: 'application/pdf' });
  const fileId = await deps.saveFile(file);
  const document: Partial<PropertyDoc> = {
    title: cleanTitle, occupancyId, kind: 'Hyresavtal', level: 'Lokal',
    version: '1.0', fileId, fileName: safeName, fileType: file.type, fileSize: file.size, current: true,
  };
  if (deps.boundaries) await deps.createDoc(propertyId, document, deps.boundaries);
  else await deps.createDoc(propertyId, document);
}
