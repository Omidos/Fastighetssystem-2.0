import { IconActionButton } from './IconActionButton';
import { PurgeOnly } from './PurgeAccess.tsx';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { 
  ProjectDocument, 
  DocumentType, 
  FileFormat 
} from '../types/index.ts';
import { formatDate } from '../utils/formatters.ts';
import { saveDocFile } from '../utils/docFiles.ts';
import {
  downloadOriginalDocument, originalDocumentUrl, projectLocalFileId, readOriginalDocument, ORIGINAL_DOCUMENT_MISSING,
} from '../utils/originalDocument.ts';
import { UniversalDocumentPreviewModal, type PreviewableDocument } from './UniversalDocumentPreviewModal.tsx';
import { 
  FileText, 
  Upload, 
  FileCheck, 
  Search, 
  Download, 
  ExternalLink, 
  Trash2, 
  Compass, 
  FileSpreadsheet, 
  Edit3,
  X
} from 'lucide-react';

interface DocumentArchiveProps {
  documents: ProjectDocument[];
  projectId: string;
  projectName: string;
  canEdit?: boolean;
  onCreateDocument: (doc: Partial<ProjectDocument>) => Promise<void>;
  onUpdateDocument: (docId: string, updates: Partial<ProjectDocument>) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
}

export const DocumentArchive: React.FC<DocumentArchiveProps> = ({
  documents,
  projectId,
  projectName,
  canEdit = true,
  onCreateDocument,
  onUpdateDocument,
  onDeleteDocument
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [searchDocQuery, setSearchDocQuery] = useState<string>('');
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [docNotice, setDocNotice] = useState<string | null>(null);
  const [previewDoc, setPreviewDoc] = useState<PreviewableDocument | null>(null);
  const [repairDoc, setRepairDoc] = useState<ProjectDocument | null>(null);
  const [original, setOriginal] = useState<File | null>(null);
  const [originalLink, setOriginalLink] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);

  // Form states
  const [title, setTitle] = useState('');
  const [docType, setDocType] = useState<DocumentType>('Ritning (A/K/VVS/EL)');
  const [format, setFormat] = useState<FileFormat>('PDF');
  const [version, setVersion] = useState('Rev A');
  const [uploadedBy, setUploadedBy] = useState('Lokalsamordnare');
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!isUploading) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsUploading(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isUploading]);

  const categories: DocumentType[] = [
    'Ritning (A/K/VVS/EL)',
    'Avtal & Kontrakt',
    'Besiktningsprotokoll',
    'OVK & SBA-dokumentation',
    'Förfrågningsunderlag',
    'Teknisk specifikation',
    'Relationshandling'
  ];

  const filteredDocuments = documents.filter(doc => {
    if (selectedCategory !== 'all' && doc.documentType !== selectedCategory) return false;
    if (searchDocQuery.trim()) {
      const q = searchDocQuery.toLowerCase();
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.version.toLowerCase().includes(q) ||
        (doc.notes && doc.notes.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const openForm = (doc?: ProjectDocument) => {
    setRepairDoc(doc || null);
    setTitle(doc?.title || '');
    setDocType(doc?.documentType || 'Ritning (A/K/VVS/EL)');
    setFormat(doc?.fileFormat || 'PDF');
    setVersion(doc?.version || 'Rev A');
    setUploadedBy(doc?.uploadedBy || 'Lokalsamordnare');
    setNotes(doc?.notes || '');
    setOriginal(null);
    setOriginalLink('');
    setUploadError('');
    setIsUploading(true);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || saving || !canEdit) return;
    if ((!original && !originalDocumentUrl(originalLink)) || (original && originalLink.trim())) {
      setUploadError('Välj en originalfil eller ange en direktlänk till den. Använd inte båda.');
      return;
    }
    if (original && (!original.size || original.size > 50 * 1024 * 1024)) {
      setUploadError('Välj en originalfil som inte är tom och som är högst 50 MB.');
      return;
    }
    const originalFormat = original?.name.match(/\.([^.]+)$/)?.[1]?.toUpperCase();
    if (original && originalFormat !== format) {
      setUploadError('Filformatet måste stämma med den valda originalfilen.');
      return;
    }
    setSaving(true);
    setUploadError('');
    try {
      const fileUrl = original ? `indexeddb:${await saveDocFile(original)}` : originalLink.trim();
      const data = {
        projectId, title: title.trim(), documentType: docType, fileFormat: format,
        version: version.trim() || '1.0', fileUrl,
        fileSize: original ? `${(original.size / (1024 * 1024)).toFixed(2)} MB` : '–',
        uploadedBy: uploadedBy.trim() || 'Lokalsamordnare', notes: notes.trim(),
      };
      if (repairDoc) {
        await onUpdateDocument(repairDoc.id, data);
      } else {
        await onCreateDocument(data);
      }
      setIsUploading(false);
      setDocNotice('Originalfilen är kopplad till dokumentet.');
    } catch (error) {
      setUploadError(error instanceof Error ? error.message : 'Originalfilen kunde inte kopplas.');
    } finally {
      setSaving(false);
    }
  };

  const showOriginal = async (doc: ProjectDocument, download = false) => {
    setDocNotice(null);
    const fileId = projectLocalFileId(doc.fileUrl);
    try {
      const blob = await readOriginalDocument({ fileId, link: fileId ? undefined : doc.fileUrl });
      const fileName = (blob instanceof File && blob.name) || `${doc.title}.${doc.fileFormat.toLowerCase()}`;
      if (download) downloadOriginalDocument(blob, fileName);
      else setPreviewDoc({ title: doc.title, fileName, mimeType: blob.type, blob });
    } catch {
      setDocNotice(ORIGINAL_DOCUMENT_MISSING);
    }
  };

  const getFormatIcon = (fmt: FileFormat) => {
    switch (fmt) {
      case 'DWG':
      case 'IFC':
        return <Compass className="w-5 h-5 text-indigo-600" />;
      case 'PDF':
        return <FileText className="w-5 h-5 text-rose-600" />;
      case 'XLSX':
        return <FileSpreadsheet className="w-5 h-5 text-emerald-600" />;
      default:
        return <FileCheck className="w-5 h-5 text-slate-600" />;
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Upload CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-4 rounded-xl border border-slate-200">
        <div>
          <h3 className="text-base font-bold text-slate-900">Ritnings- & Dokumentarkiv</h3>
          <p className="text-xs text-slate-500">
            Öppna originalfiler för bygghandlingar, avtal och myndighetsbesiktningar (OVK/SBA).
          </p>
        </div>

        {canEdit && (
          <IconActionButton action="add"
            onClick={() => openForm()}
            className="flex items-center gap-2 bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-2 rounded-lg text-xs font-semibold shadow-xs transition-colors self-start sm:self-auto cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Registrera dokument / ritning</span>
          </IconActionButton>
        )}
      </div>

      {docNotice && (
        <div role="status" className="px-3.5 py-2.5 rounded-xl bg-teal-50 border border-teal-200 text-xs text-teal-900 flex items-center justify-between gap-2">
          <span>{docNotice}</span>
          <IconActionButton action="close"
            type="button"
            onClick={() => setDocNotice(null)}
            className="text-teal-700 hover:text-teal-950 font-semibold cursor-pointer"
          >
            Stäng
          </IconActionButton>
        </div>
      )}

      {/* Upload Modal */}
      {canEdit && isUploading && typeof document !== 'undefined' && createPortal(
        <div
          className="ds-modal-backdrop"
          onClick={() => setIsUploading(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleUploadSubmit}
            className="ds-card w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white shadow-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
              <h4 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Upload className="w-4 h-4 text-teal-600" />
                <span>{repairDoc ? 'Koppla originalfil' : 'Ny handling'} · {projectName}</span>
              </h4>
              <IconActionButton action="close"
                type="button"
                onClick={() => setIsUploading(false)}
                aria-label="Stäng formulär"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </IconActionButton>
            </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">Handlingens rubrik / Ritningsnummer *</label>
              <input
                type="text"
                required
                placeholder="T.ex. A-40.1-003 Plan 2 Våtgrupper & Rumsbeskrivning"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Dokumenttyp</label>
              <select
                value={docType}
                onChange={(e) => setDocType(e.target.value as DocumentType)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
              >
                {categories.map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Filformat</label>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as FileFormat)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
              >
                <option value="PDF">PDF (Dokument/Relationshandling)</option>
                <option value="DWG">DWG (AutoCAD Ritning)</option>
                <option value="IFC">IFC (BIM / 3D-modell)</option>
                <option value="DOCX">DOCX (Avtal / Word)</option>
                <option value="XLSX">XLSX (Mängdförteckning)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Version / Revision</label>
              <input
                type="text"
                value={version}
                onChange={(e) => setVersion(e.target.value)}
                placeholder="T.ex. Rev C, Version 2.0"
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Upprättad av</label>
              <input
                type="text"
                value={uploadedBy}
                onChange={(e) => setUploadedBy(e.target.value)}
                placeholder="Konsultbolag / Handläggare"
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Kommentar / Revisionsändring</label>
              <input
                type="text"
                placeholder="Beskriv vad som ändrats, t.ex. 'Uppdaterad enligt verksamhetsmöte gällande taklyft'"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="w-full text-xs px-3 py-2 border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-medium text-slate-700" htmlFor="project-original-file">Originalfil</label>
              <input id="project-original-file" type="file" accept=".pdf,.dwg,.ifc,.docx,.xlsx,.zip"
                onChange={(e) => setOriginal(e.currentTarget.files?.[0] || null)} className="ds-input w-full text-xs" />
              <p className="text-[11px] text-slate-500">Bifogade filer sparas lokalt i denna webbläsare.</p>
              <label className="block text-xs font-medium text-slate-700" htmlFor="project-original-link">Eller direktlänk till originalfilen</label>
              <input id="project-original-link" value={originalLink} onChange={(e) => setOriginalLink(e.currentTarget.value)}
                placeholder="https://…" className="ds-input w-full text-xs" />
            </div>
          </div>

            {uploadError && <p role="alert" className="text-xs text-red-700">{uploadError}</p>}
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="submit" disabled={saving}
                className="ds-btn-primary cursor-pointer"
              >
                {saving ? 'Sparar…' : repairDoc ? 'Koppla original' : 'Spara'}
              </button>
            </div>
          </form>
        </div>
        , document.body
      )}

      {/* Filter Bar */}
      <div className="bg-white p-3 rounded-xl border border-slate-200 flex flex-col md:flex-row gap-2 justify-between">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Sök bland ritningar och handlingar..."
            value={searchDocQuery}
            onChange={(e) => setSearchDocQuery(e.target.value)}
            className="w-full pl-9 pr-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-teal-500"
          />
        </div>

        <select
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
          className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
        >
          <option value="all">Alla handlingstyper ({documents.length})</option>
          {categories.map(c => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>

      {/* Documents Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase font-semibold">
              <tr>
                <th className="px-4 py-3">Typ & Beteckning</th>
                <th className="px-4 py-3">Handlingstyp</th>
                <th className="px-4 py-3">Version</th>
                <th className="px-4 py-3">Upprättad av</th>
                <th className="px-4 py-3">Datum</th>
                <th className="px-4 py-3">M365 Status</th>
                <th className="px-4 py-3 text-right">Åtgärd</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredDocuments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Inga dokument eller ritningar matchar vald kategori.
                  </td>
                </tr>
              ) : (
                filteredDocuments.map(doc => {
                  return (
                    <tr key={doc.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* Title & Format */}
                      <td className="px-4 py-3 font-medium text-slate-900">
                        <div className="flex items-start gap-2.5">
                          <div className="p-1.5 rounded-lg bg-slate-100 border border-slate-200 mt-0.5">
                            {getFormatIcon(doc.fileFormat)}
                          </div>
                          <div>
                            <p className="font-semibold text-slate-900 leading-snug">{doc.title}</p>
                            <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500">
                              <span className="font-mono font-medium bg-slate-100 px-1 rounded text-slate-600">{doc.fileFormat}</span>
                              <span>•</span>
                              <span>{doc.fileSize}</span>
                            </div>
                            {doc.notes && (
                              <p className="text-[11px] text-slate-600 mt-1 italic font-normal bg-slate-50 px-2 py-0.5 rounded border border-slate-100">
                                {doc.notes}
                              </p>
                            )}

                          </div>
                        </div>
                      </td>

                      {/* Document Type Badge */}
                      <td className="px-4 py-3">
                        <span className="text-[11px] font-medium bg-teal-50 text-teal-800 border border-teal-200 px-2 py-0.5 rounded-full inline-block">
                          {doc.documentType}
                        </span>
                      </td>

                      {/* Version */}
                      <td className="px-4 py-3">
                        <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded bg-slate-100 text-slate-800 border border-slate-200">
                          {doc.version}
                        </span>
                      </td>

                      {/* Author */}
                      <td className="px-4 py-3 text-slate-700">
                        {doc.uploadedBy}
                      </td>

                      {/* Date */}
                      <td className="px-4 py-3 text-slate-500 font-medium">
                        {formatDate(doc.uploadedAt)}
                      </td>

                      {/* SharePoint link */}
                      <td className="px-4 py-3">
                        {projectLocalFileId(doc.fileUrl) ? (
                          <span className="text-[11px] text-slate-500">Lokal fil</span>
                        ) : originalDocumentUrl(doc.fileUrl) ? (
                          <span className="text-[11px] text-slate-500">Länkad fil</span>
                        ) : <span className="text-[11px] text-slate-500">Originalfil saknas</span>}
                      </td>

                      {/* Download & Delete Action */}
                      <td className="px-4 py-3 text-right">
                        <div className="flex items-center justify-end gap-1">
                          {(() => {
                            const url = originalDocumentUrl(doc.fileUrl);
                            const linkedExternally = url && /^https?:\/\//i.test(url);
                            if (linkedExternally) {
                              return <a href={url} target="_blank" rel="noopener noreferrer"
                                className="text-slate-500 hover:text-teal-700 p-1.5 rounded hover:bg-slate-100"
                                title="Öppna originalfil" aria-label="Öppna originalfil"><ExternalLink className="w-3.5 h-3.5" /></a>;
                            }
                            if (!url && !projectLocalFileId(doc.fileUrl)) return null;
                            return <>
                              <IconActionButton action="preview" type="button" onClick={() => void showOriginal(doc)} className="ds-btn-secondary text-xs cursor-pointer">Visa original</IconActionButton>
                              <IconActionButton action="export" type="button" onClick={() => void showOriginal(doc, true)} aria-label="Ladda ner originalfil"
                                className="text-slate-500 hover:text-teal-700 p-1.5 rounded hover:bg-slate-100 cursor-pointer" title="Ladda ner originalfil">
                                <Download className="w-3.5 h-3.5" />
                              </IconActionButton>
                            </>;
                          })()}
                          {canEdit && <IconActionButton action="link" type="button" onClick={() => openForm(doc)} aria-label="Koppla originalfil" title="Koppla originalfil"
                            className="text-slate-500 hover:text-teal-700 p-1.5 rounded hover:bg-slate-100 cursor-pointer">
                            <Edit3 className="w-3.5 h-3.5" />
                          </IconActionButton>}
                          {canEdit && (
                            <PurgeOnly><IconActionButton action="delete"
                              onClick={() => onDeleteDocument(doc.id)}
                              className="text-slate-400 hover:text-red-600 p-1.5 rounded hover:bg-slate-100 cursor-pointer"
                              title="Ta bort från arkiv"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </IconActionButton></PurgeOnly>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <UniversalDocumentPreviewModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
};
