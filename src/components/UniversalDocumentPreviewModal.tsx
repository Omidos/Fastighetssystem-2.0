import { IconActionButton } from './IconActionButton';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  dataUrlToArrayBuffer,
  decodeUtf8Buffer,
  detectDocumentFormat,
  DocumentPreviewFormat,
  ExcelPreviewSheet,
  extractExcelPreviewFromBuffer,
  extractWordBlocksFromBuffer,
  renderPdfPagesToImages,
  WordBlockNode,
} from '../utils/localDocumentEngine.ts';
import {
  buildMissingAttachmentMessage,
  fetchAttachmentWithFallback,
  getPrimaryAttachmentUrl,
  resolveAttachmentUrlCandidates,
} from '../utils/attachmentUtils.ts';

export interface PreviewableDocument {
  title: string;
  fileName: string;
  mimeType?: string;
  subtitle?: string;
  blob?: Blob;
  dataUrl?: string;
  url?: string;
}

interface UniversalDocumentPreviewModalProps {
  document: PreviewableDocument | null;
  onClose: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  positionLabel?: string;
}

function triggerLocalDownload(doc: PreviewableDocument): void {
  if (doc.blob) {
    const url = URL.createObjectURL(doc.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = doc.fileName || doc.title || 'dokument';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return;
  }
  const resolvedUrl = doc.url ? getPrimaryAttachmentUrl(doc.url) : '';
  const href = doc.dataUrl || resolvedUrl;
  if (href) {
    const a = document.createElement('a');
    a.href = resolvedUrl
      ? `${resolvedUrl}${resolvedUrl.includes('?') ? '&' : '?'}download=1`
      : href;
    a.download = doc.fileName || doc.title || 'dokument';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
}

/**
 * Gemensam 100 % lokal förhandsgranskningsmodal för bilder, PDF, Excel (.xlsx/.xls/.csv),
 * Word (.docx) och textfiler. Används i Avtal/Lokaldokument, Ärenden, Projekt och Dokumentarkiv.
 */
export const UniversalDocumentPreviewModal: React.FC<UniversalDocumentPreviewModalProps> = ({
  document: doc,
  onClose,
  onPrev,
  onNext,
  positionLabel,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [format, setFormat] = useState<DocumentPreviewFormat>('unknown');

  const [imageUrl, setImageUrl] = useState('');
  const [imageCandidates, setImageCandidates] = useState<string[]>([]);
  const [imageCandidateIdx, setImageCandidateIdx] = useState(0);
  const [pdfPages, setPdfPages] = useState<string[]>([]);
  const [pdfTotalPages, setPdfTotalPages] = useState(0);
  const [pdfFallbackUrl, setPdfFallbackUrl] = useState('');
  const [zoom, setZoom] = useState(1);

  const [excelSheets, setExcelSheets] = useState<ExcelPreviewSheet[]>([]);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);

  const [wordBlocks, setWordBlocks] = useState<WordBlockNode[]>([]);
  const [plainText, setPlainText] = useState('');

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onPrevRef = useRef(onPrev);
  onPrevRef.current = onPrev;
  const onNextRef = useRef(onNext);
  onNextRef.current = onNext;

  const hasDoc = Boolean(doc);
  const docUrl = doc?.url;
  const docDataUrl = doc?.dataUrl;
  const docBlob = doc?.blob;
  const docFileName = doc?.fileName;
  const docMimeType = doc?.mimeType;
  const docTitle = doc?.title;

  useEffect(() => {
    if (!hasDoc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
      else if (e.key === 'ArrowLeft' && onPrevRef.current) {
        e.preventDefault();
        onPrevRef.current();
      } else if (e.key === 'ArrowRight' && onNextRef.current) {
        e.preventDefault();
        onNextRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [hasDoc]);

  useEffect(() => {
    if (!hasDoc) return;
    let cancelled = false;
    let createdObjectUrl = '';

    const loadPreview = async () => {
      const detected = detectDocumentFormat(docMimeType, docFileName || docTitle);
      setFormat(detected);
      setLoading(true);
      setError('');
      setImageUrl('');
      setImageCandidates([]);
      setImageCandidateIdx(0);
      setPdfPages([]);
      setPdfTotalPages(0);
      setPdfFallbackUrl('');
      setExcelSheets([]);
      setActiveSheetIndex(0);
      setWordBlocks([]);
      setPlainText('');
      setZoom(1);

      try {
        if (detected === 'image') {
          if (docBlob) {
            createdObjectUrl = URL.createObjectURL(docBlob);
            if (!cancelled) setImageUrl(createdObjectUrl);
          } else if (docDataUrl) {
            if (!cancelled) setImageUrl(docDataUrl);
          } else if (docUrl) {
            const candidates = resolveAttachmentUrlCandidates(docUrl);
            if (!cancelled) {
              setImageCandidates(candidates);
              setImageCandidateIdx(0);
              if (candidates.length > 0) {
                setImageUrl(candidates[0]);
              } else {
                setError(buildMissingAttachmentMessage(docFileName || docTitle));
              }
            }
          }
          return;
        }

        let buffer: ArrayBuffer | null = docBlob
          ? await docBlob.arrayBuffer()
          : docDataUrl
          ? dataUrlToArrayBuffer(docDataUrl)
          : null;

        if (!buffer && docUrl) {
          const fetched = await fetchAttachmentWithFallback(docUrl);
          if (!fetched) {
            throw new Error(buildMissingAttachmentMessage(docFileName || docTitle));
          }
          buffer = await fetched.response.arrayBuffer();
        }

        if (!buffer) {
          throw new Error(buildMissingAttachmentMessage(docFileName || docTitle));
        }

        if (detected === 'pdf') {
          try {
            const rendered = await renderPdfPagesToImages(buffer, 20, 1.5);
            if (!cancelled) {
              setPdfPages(rendered.pages);
              setPdfTotalPages(rendered.totalPages);
            }
          } catch {
            // Fallback till webbläsarens inbyggda PDF-vy
            const fallbackBlob =
              docBlob || new Blob([buffer], { type: 'application/pdf' });
            createdObjectUrl = URL.createObjectURL(fallbackBlob);
            if (!cancelled) setPdfFallbackUrl(createdObjectUrl);
          }
          return;
        }

        if (detected === 'excel') {
          const sheets = extractExcelPreviewFromBuffer(buffer, 400);
          if (!cancelled) {
            if (sheets.length === 0) {
              setError('Excel-filen saknar läsbara blad.');
            } else {
              setExcelSheets(sheets);
            }
          }
          return;
        }

        if (detected === 'word') {
          const blocks = await extractWordBlocksFromBuffer(buffer);
          if (!cancelled) {
            if (blocks.length === 0) {
              setError('Word-dokumentet saknar läsbart textinnehåll.');
            } else {
              setWordBlocks(blocks);
            }
          }
          return;
        }

        if (detected === 'text') {
          if (!cancelled) setPlainText(decodeUtf8Buffer(buffer));
          return;
        }

        if (!cancelled) {
          setError('Filformatet kan inte förhandsgranskas direkt — använd Ladda ner.');
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : 'Kunde inte öppna förhandsgranskning för denna fil.'
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadPreview();

    return () => {
      cancelled = true;
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [hasDoc, docUrl, docDataUrl, docBlob, docFileName, docMimeType, docTitle]);

  if (!doc) return null;

  const currentSheet = excelSheets[activeSheetIndex] || null;
  const formatLabel =
    format === 'pdf'
      ? 'PDF'
      : format === 'excel'
      ? 'Excel'
      : format === 'word'
      ? 'Word'
      : format === 'image'
      ? 'Bild'
      : format === 'text'
      ? 'Text'
      : 'Fil';

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[70] bg-slate-900/65 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl h-[90vh] rounded-xl overflow-hidden flex flex-col shadow-2xl"
        style={{
          backgroundColor: 'var(--ds-surface)',
          border: '1px solid var(--ds-border)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="px-4 py-3 flex items-center justify-between gap-3 shrink-0"
          style={{ borderBottom: '1px solid var(--ds-border)' }}
        >
          <div className="min-w-0">
            <h3
              className="text-sm font-semibold truncate"
              style={{ color: 'var(--ds-ink-strong)' }}
            >
              {doc.title || doc.fileName}
            </h3>
            <p
              className="text-[11px] truncate tabular-nums"
              style={{ color: 'var(--ds-muted)' }}
            >
              {formatLabel}
              {positionLabel ? ` · ${positionLabel}` : ''}
              {doc.fileName && doc.fileName !== doc.title ? ` · ${doc.fileName}` : ''}
              {doc.subtitle ? ` · ${doc.subtitle}` : ''}
              {format === 'pdf' && pdfTotalPages > 0
                ? ` · ${pdfTotalPages} ${pdfTotalPages === 1 ? 'sida' : 'sidor'}`
                : ''}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {(format === 'pdf' || format === 'image') && !loading && !error && (
              <>
                <IconActionButton
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))}
                  data-tooltip="Zooma ut"
                  aria-label="Zooma ut"
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                >
                  <ZoomOut className="w-3.5 h-3.5" />
                </IconActionButton>
                <IconActionButton
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.2).toFixed(1)))}
                  data-tooltip="Zooma in"
                  aria-label="Zooma in"
                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                </IconActionButton>
              </>
            )}

            <IconActionButton action="export"
              type="button"
              onClick={() => triggerLocalDownload(doc)}
              className="ds-btn-secondary inline-flex items-center gap-1.5 text-xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Ladda ner</span>
            </IconActionButton>

            <IconActionButton action="close"
              type="button"
              onClick={onClose}
              title="Stäng" aria-label="Stäng"
              className="ds-icon-btn ds-btn-secondary cursor-pointer"
            >
              <X className="w-4 h-4" />
            </IconActionButton>
          </div>
        </div>

        {/* Excel sheet tabs */}
        {format === 'excel' && excelSheets.length > 1 && !loading && (
          <div
            className="px-4 py-2 flex items-center gap-1.5 overflow-x-auto shrink-0"
            style={{
              backgroundColor: 'var(--ds-surface-2)',
              borderBottom: '1px solid var(--ds-border)',
            }}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700 shrink-0 mr-1" />
            {excelSheets.map((sheet, idx) => (
              <button
                key={sheet.name}
                type="button"
                onClick={() => setActiveSheetIndex(idx)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  idx === activeSheetIndex
                    ? 'bg-teal-700 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                {sheet.name} ({sheet.totalRows})
              </button>
            ))}
          </div>
        )}

        {/* Body */}
        <div
          className="flex-1 overflow-auto p-3 sm:p-5"
          style={{ backgroundColor: 'var(--ds-surface-2)' }}
        >
          {loading ? (
            <div className="h-full flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-teal-700" />
              <span>Läser dokument lokalt...</span>
            </div>
          ) : error ? (
            <div className="max-w-md mx-auto mt-12 p-5 rounded-xl bg-white border border-slate-200 text-center space-y-3">
              <AlertTriangle className="w-7 h-7 text-amber-600 mx-auto" />
              <p className="text-xs text-slate-700">{error}</p>
              <IconActionButton action="export"
                type="button"
                onClick={() => triggerLocalDownload(doc)}
                className="ds-btn-primary inline-flex items-center gap-1.5 text-xs cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Ladda ner fil</span>
              </IconActionButton>
            </div>
          ) : format === 'image' && imageUrl ? (
            <div className="relative flex items-center justify-center min-h-full">
              {onPrev && (
                <IconActionButton
                  type="button"
                  onClick={onPrev}
                  title="Föregående bild" aria-label="Föregående bild"
                  className="fixed sm:absolute left-3 sm:left-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-slate-900/70 hover:bg-slate-900/90 text-white flex items-center justify-center shadow-lg cursor-pointer transition-colors"
                >
                  <ChevronLeft className="w-5 h-5" />
                </IconActionButton>
              )}
              <img
                src={imageUrl}
                alt={doc.fileName || doc.title}
                referrerPolicy="no-referrer"
                onError={() => {
                  const nextIdx = imageCandidateIdx + 1;
                  if (nextIdx < imageCandidates.length) {
                    setImageCandidateIdx(nextIdx);
                    setImageUrl(imageCandidates[nextIdx]);
                  } else {
                    setImageUrl('');
                    setError(buildMissingAttachmentMessage(doc.fileName || doc.title));
                  }
                }}
                style={{ transform: `scale(${zoom})`, transformOrigin: 'top center' }}
                className="max-w-full max-h-[76vh] rounded-lg shadow-sm transition-transform"
              />
              {onNext && (
                <IconActionButton
                  type="button"
                  onClick={onNext}
                  title="Nästa bild" aria-label="Nästa bild"
                  className="fixed sm:absolute right-3 sm:right-2 top-1/2 -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-slate-900/70 hover:bg-slate-900/90 text-white flex items-center justify-center shadow-lg cursor-pointer transition-colors"
                >
                  <ChevronRight className="w-5 h-5" />
                </IconActionButton>
              )}
            </div>
          ) : format === 'pdf' && pdfPages.length > 0 ? (
            <div className="space-y-4 max-w-4xl mx-auto">
              {pdfPages.map((src, idx) => (
                <div
                  key={idx}
                  className="bg-white rounded-lg border border-slate-200 shadow-xs overflow-hidden"
                >
                  <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 text-[11px] font-mono tabular-nums text-slate-500">
                    Sida {idx + 1} av {pdfTotalPages}
                  </div>
                  <div className="p-2 overflow-auto flex justify-center">
                    <img
                      src={src}
                      alt={`${doc.fileName} sida ${idx + 1}`}
                      style={{ width: `${Math.round(zoom * 100)}%` }}
                      className="max-w-none rounded"
                    />
                  </div>
                </div>
              ))}
              {pdfTotalPages > pdfPages.length && (
                <p className="text-center text-xs text-slate-500 py-2">
                  Visar första {pdfPages.length} av {pdfTotalPages} sidor · Ladda ner för hela dokumentet.
                </p>
              )}
            </div>
          ) : format === 'pdf' && pdfFallbackUrl ? (
            <iframe
              src={pdfFallbackUrl}
              title={doc.title || doc.fileName}
              className="w-full h-full min-h-[70vh] rounded-lg border border-slate-200 bg-white"
            />
          ) : format === 'excel' && currentSheet ? (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
              <div className="overflow-auto max-h-[72vh]">
                <table className="w-full text-left border-collapse text-xs tabular-nums">
                  {currentSheet.rows.length > 0 && (
                    <thead className="sticky top-0 bg-slate-50 border-b border-slate-200 z-10">
                      <tr>
                        <th className="px-2.5 py-2 text-[11px] font-mono text-slate-400 border-r border-slate-100 w-10">
                          #
                        </th>
                        {currentSheet.rows[0].map((cell, ci) => (
                          <th
                            key={ci}
                            className="px-3 py-2 font-semibold text-slate-800 border-r border-slate-100 last:border-r-0 whitespace-nowrap"
                          >
                            {cell || `Kolumn ${ci + 1}`}
                          </th>
                        ))}
                      </tr>
                    </thead>
                  )}
                  <tbody className="divide-y divide-slate-100">
                    {currentSheet.rows.slice(1).map((row, ri) => (
                      <tr key={ri} className="hover:bg-slate-50/70">
                        <td className="px-2.5 py-1.5 text-[11px] font-mono text-slate-400 border-r border-slate-100">
                          {ri + 2}
                        </td>
                        {currentSheet.rows[0].map((_, ci) => (
                          <td
                            key={ci}
                            className="px-3 py-1.5 text-slate-700 border-r border-slate-100 last:border-r-0 whitespace-pre-wrap max-w-xs"
                          >
                            {row[ci] ?? ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {currentSheet.totalRows > currentSheet.rows.length && (
                <div className="px-4 py-2 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                  Visar {currentSheet.rows.length} av {currentSheet.totalRows} rader · Ladda ner för komplett arbetsbok.
                </div>
              )}
            </div>
          ) : format === 'word' && wordBlocks.length > 0 ? (
            <article className="max-w-3xl mx-auto bg-white rounded-xl border border-slate-200 p-5 sm:p-8 shadow-xs space-y-3 text-slate-800">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500 pb-2 border-b border-slate-100">
                <FileText className="w-3.5 h-3.5 text-blue-700" />
                <span>Word-förhandsgranskning</span>
              </div>
              {wordBlocks.map((block, idx) => {
                if (block.tag === 'h1') {
                  return (
                    <h1 key={idx} className="text-lg font-bold text-slate-900 pt-2">
                      {block.text}
                    </h1>
                  );
                }
                if (block.tag === 'h2') {
                  return (
                    <h2 key={idx} className="text-base font-bold text-slate-900 pt-1.5">
                      {block.text}
                    </h2>
                  );
                }
                if (block.tag === 'h3') {
                  return (
                    <h3 key={idx} className="text-sm font-semibold text-slate-900 pt-1">
                      {block.text}
                    </h3>
                  );
                }
                if (block.tag === 'blockquote') {
                  return (
                    <blockquote
                      key={idx}
                      className="pl-3 py-1 text-xs text-slate-600 italic bg-slate-50 rounded"
                    >
                      {block.text}
                    </blockquote>
                  );
                }
                if (block.tag === 'ul' && block.items) {
                  return (
                    <ul key={idx} className="list-disc pl-5 space-y-1 text-xs leading-relaxed">
                      {block.items.map((item, ii) => (
                        <li key={ii}>{item}</li>
                      ))}
                    </ul>
                  );
                }
                if (block.tag === 'ol' && block.items) {
                  return (
                    <ol key={idx} className="list-decimal pl-5 space-y-1 text-xs leading-relaxed">
                      {block.items.map((item, ii) => (
                        <li key={ii}>{item}</li>
                      ))}
                    </ol>
                  );
                }
                if (block.tag === 'table' && block.rows) {
                  return (
                    <div key={idx} className="overflow-x-auto border border-slate-200 rounded-lg my-2">
                      <table className="w-full text-left border-collapse text-xs tabular-nums">
                        <tbody className="divide-y divide-slate-100">
                          {block.rows.map((row, ri) => (
                            <tr key={ri} className={ri === 0 ? 'bg-slate-50 font-semibold' : ''}>
                              {row.map((cell, ci) => (
                                <td
                                  key={ci}
                                  className="px-2.5 py-1.5 border-r border-slate-100 last:border-r-0"
                                >
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  );
                }
                return (
                  <p key={idx} className="text-xs sm:text-sm leading-relaxed whitespace-pre-wrap">
                    {block.text}
                  </p>
                );
              })}
            </article>
          ) : (
            <pre
              className="text-xs font-mono whitespace-pre-wrap break-words p-4 rounded-xl bg-white border border-slate-200 text-slate-800 max-w-4xl mx-auto"
            >
              {plainText || 'Tomt dokument.'}
            </pre>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
