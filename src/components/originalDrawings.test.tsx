import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DrawingsView } from './DrawingsView.tsx';
import { DocumentArchive } from './DocumentArchive.tsx';
import { originalDocumentUrl, projectLocalFileId, readOriginalDocument } from '../utils/originalDocument.ts';
import type { Property, PropertyDoc, ProjectDocument } from '../types/index.ts';

import { detectDocMimeType, previewKind } from '../utils/docFiles.ts';
import { detectDocumentFormat } from '../utils/localDocumentEngine.ts';

describe('original drawing files', () => {
  it('returns the exact local fallback when the canonical disk attachment is unavailable, never its unrelated link', async () => {
    const blob = new Blob(['%PDF synthetic PDF'], { type: 'application/pdf' });
    const read = vi.fn(async () => blob);
    const fetch = vi.fn();
    expect(await readOriginalDocument({ fileId: 'fil-demo1', link: '/different.pdf' }, read, fetch)).toBe(blob);
    expect(read).toHaveBeenCalledWith('fil-demo1');
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/attachments/files/fil-demo1');
  });

  it('rejects a missing local original or a disguised SPA index instead of substituting content', async () => {
    const fetch = vi.fn(async () => new Response('<html>Start</html>', { headers: { 'Content-Type': 'text/html' } }));
    const absent = async () => undefined;
    await expect(readOriginalDocument({ fileId: 'fil-demo1', link: '/different.pdf' }, absent, fetch)).rejects.toThrow('Originalfilen');
    expect(fetch).toHaveBeenCalledExactlyOnceWith('/api/attachments/files/fil-demo1');
    await expect(readOriginalDocument({ link: '/missing.pdf' }, absent, fetch)).rejects.toThrow('Originalfilen');
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(1, '/api/attachments/files/fil-demo1');
    expect(fetch).toHaveBeenNthCalledWith(2, '/missing.pdf');
  });

  it('keeps secure direct links unchanged, not application placeholders or arbitrary schemes', () => {
    expect(originalDocumentUrl('https://example.invalid/a.pdf?token=abc#page=2')).toBe('https://example.invalid/a.pdf?token=abc#page=2');
    expect(originalDocumentUrl('#')).toBeUndefined();
    expect(originalDocumentUrl('javascript:alert(1)')).toBeUndefined();
    expect(projectLocalFileId('indexeddb:fil-demo1')).toBe('fil-demo1');
  });

  it('shows original actions for attached property drawings and clear missing status otherwise', () => {
    const property = { id: 'p', name: 'Exempelhus' } as Property;
    const drawing = { id: 'd', title: 'Provritning', propertyId: 'p', kind: 'Ritning', fileName: 'prov.pdf', to3d: true } as PropertyDoc;
    const page = renderToStaticMarkup(<DrawingsView properties={[property]} propDocs={[drawing, { ...drawing, id: 'file', title: 'Bifogad', fileId: 'fil-demo1' }]} />);
    expect(page).toContain('Originalfil saknas');
    expect(page).toContain('Visa original: Bifogad');
    expect(page).not.toContain('CAD');
    expect(page).not.toContain('3D');
  });

  it('preserves local CAD originals without treating embedded text as a preview', () => {
    const property = { id: 'p', name: 'Exempelhus' } as Property;
    const drawing = { id: 'cad', title: 'Prov-DXF', propertyId: 'p', kind: 'Ritning', fileName: 'plan.dxf', fileId: 'fil-demo1' } as PropertyDoc;
    const page = renderToStaticMarkup(<DrawingsView properties={[property]} propDocs={[drawing]} />);
    expect(page).toContain('Ladda ner original: Prov-DXF');
    expect(page).not.toContain('Visa original: Prov-DXF');
    for (const ext of ['DWG', 'dxf', 'ifc']) {
      const file = new File(['test original'], `plan.${ext}`, { type: 'text/plain' });
      expect(detectDocMimeType(file)).toBe('');
      expect(detectDocMimeType(file, true)).toBe('application/octet-stream');
      expect(previewKind(file.type, file.name)).toBe('');
      expect(detectDocumentFormat(file.type, file.name)).toBe('unknown');
    }
  });

  it('provides project original actions without the synthetic CAD workspace', () => {
    const mk = (id: string, fileUrl: string) => ({
      id, title: 'Provritning', projectId: 'proj', documentType: 'Ritning (A/K/VVS/EL)', fileFormat: 'PDF',
      version: '1', fileUrl, uploadedBy: 'Test', uploadedAt: '2026-01-01',
    } as ProjectDocument);
    const page = renderToStaticMarkup(<DocumentArchive documents={[mk('1', '#'), mk('2', 'indexeddb:fil-demo1')]} projectId="proj" projectName="Prov" canEdit={false} onCreateDocument={async () => {}} onUpdateDocument={async () => {}} onDeleteDocument={async () => {}} />);
    expect(page).toContain('Originalfil saknas');
    expect(page).toContain('Visa original');
    expect(page).not.toContain('LayerEngine');
    expect(page).not.toContain('CAD / LEB');
    expect(page).not.toContain('Koppla originalfil');
  });
});

it('scopes the property-card view and management to the selected property', () => {
  const local = { id: 'one', name: 'Lokalen' } as Property;
  const other = { id: 'other', name: 'Annan byggnad' } as Property;
  const drawing = { id: 'd', title: 'Ritning här', propertyId: 'one', kind: 'Ritning', fileName: 'one.pdf', fileId: 'fil-demo1' } as PropertyDoc;
  const page = renderToStaticMarkup(<DrawingsView properties={[local, other]} fixedPropertyId="one" propDocs={[
    drawing,
    { ...drawing, id: 'd2', title: 'Ritning för annan fastighet', propertyId: 'other' },
    { ...drawing, id: 'd3', title: 'Arkiverad provritning', archived: true },
  ]} onCreateDrawing={async () => {}} renderManagement={(doc) => <span>Hantera {doc.id}</span>} />);
  expect(page).toContain('Ritning här');
  expect(page).toContain('Hantera d');
  expect(page).toContain('Lägg till ritning');
  expect(page).toContain('Ritningslager: Ritning här');
  expect(page).toContain('Visa arkiverade');
  expect(page).not.toContain('Ritning för annan fastighet');
  expect(page).not.toContain('Arkiverad provritning');
  expect(page).not.toContain('Filtrera på objekt');
});
