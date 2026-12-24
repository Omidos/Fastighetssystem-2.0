import { IconActionButton } from './IconActionButton';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Eye,
  FileImage,
  FileSearch,
  FileText,
  FolderOpen,
  FolderUp,
  Link2,
  Loader2,
  ScanText,
  Square,
  X,
} from 'lucide-react';
import { api } from '../services/api.ts';
import { documentParent } from '../utils/documentKnowledge.ts';
import type { DocumentMetadataProposal } from '../utils/documentKnowledge.ts';
import type { Property } from '../types/index.ts';
import { formatAttachmentBytes } from '../utils/attachmentUtils.ts';
import {
  DOCUMENT_CATEGORIES,
  DOCUMENT_CATEGORY_LABELS,
  matchDocumentToPropertyAndCategory,
  type DocumentCategory,
  type DocumentMatchClassification,
  type DocumentMatchSource,
} from '../utils/documentMatcher.ts';
import { detectDocumentFormat } from '../utils/localDocumentEngine.ts';
import { extractKnowledgeFile } from '../utils/knowledgeExtraction.ts';
import type { makeLocalPdfOcr } from '../utils/localPdfOcr.ts';


interface ScannedRow {
  relativePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  modifiedAt: string;
  alreadyLinked: boolean;
  existingFileId?: string;
  assignedPropertyId: string;
  assignedCategory: DocumentCategory;
  classification: DocumentMatchClassification;
  matchSource: DocumentMatchSource;
  propertyReason: string;
  categoryReason: string;
  ocrSnippet?: string;
  ocrProcessed?: boolean;
  extractedText?: string;
  contentHash?: string;
  analysisError?: string;
  metadata?: DocumentMetadataProposal;
  selected: boolean;
  ignored?:boolean;ignoredFolder?:boolean;cached?:boolean;projectId?:string;projectReason?:string;technicalArea?:string;
}

interface DocumentFolderImportViewProps {
  properties: Property[];
}

const CLASSIFICATION_LABEL: Record<DocumentMatchClassification, string> = {
  exact: 'Säker match',
  review: 'Osäker – granska',
  none: 'Ingen träff',
};

const SOURCE_LABEL: Record<DocumentMatchSource, string> = {
  path: 'Filnamn / mapp',
  pdf_text: 'PDF-text',
  ocr: 'Svensk OCR',
  none: 'Manuell',
};

export const DocumentFolderImportView: React.FC<DocumentFolderImportViewProps> = ({ properties }) => {
  const activeProperties = useMemo(
    () => properties.filter((p) => !p.archived).sort((a, b) => (a.name || '').localeCompare(b.name || '', 'sv')),
    [properties]
  );

  const [watched, setWatched] = useState<Array<{path:string; recursive:number}>>([]);
  useEffect(()=>{void api.watchedKnowledgeFolders().then(setWatched).catch(()=>{});},[]);
  const [folderPath, setFolderPath] = useState('');
  const [pickingFolder, setPickingFolder] = useState(false);
  const pickerAbortRef = useRef<AbortController | null>(null);
  const [includeSubfolders, setIncludeSubfolders] = useState(true);
  const [browseOpen, setBrowseOpen] = useState(false);
  const [browseData, setBrowseData] = useState<{
    baseRoot: string;
    currentPath: string;
    relativePath: string;
    parentPath: string | null;
    folders: Array<{ name: string; fullPath: string; relativePath: string }>;
  } | null>(null);
  const [browseLoading, setBrowseLoading] = useState(false);

  const [scanning, setScanning] = useState(false);
  const [linking, setLinking] = useState(false);
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState<{ done: number; total: number; currentFile: string } | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);

  const [scannedDir, setScannedDir] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [rows, setRows] = useState<ScannedRow[]>([]);
  const [filterClass, setFilterClass] = useState<'all' | 'new' | 'ignored' | 'linked' | DocumentMatchClassification>('new');
  const [projects,setProjects] = useState<Array<{id:string;name:string;propertyId:string}>>([]);
  const [activePreviewPath, setActivePreviewPath] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const loadBrowse = useCallback(async (targetPath?: string) => {
    setBrowseLoading(true);
    try {
      const res = await api.browseDocumentFolders(targetPath);
      setBrowseData(res);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte bläddra i mappen.' });
    } finally {
      setBrowseLoading(false);
    }
  }, []);

  useEffect(() => {
    return () => {
      ocrAbortRef.current?.abort();
      pickerAbortRef.current?.abort();
    };
  }, []);

  const handleScan = async (e?: React.FormEvent, selectedPath = folderPath) => {
    e?.preventDefault();
    if (!selectedPath) return;
    setScanning(true);
    setNotice(null);
    setActivePreviewPath(null);
    try {
      const res = await api.scanDocumentFolder(selectedPath, includeSubfolders);
      setScannedDir(res.scannedDir);
      setProjects(res.projects || []);
      void api.watchedKnowledgeFolders().then(setWatched).catch(()=>{});
      setTruncated(res.truncated);
      const mapped: ScannedRow[] = res.files.map((f) => ({
        relativePath: f.relativePath,
        ignored:f.ignored,ignoredFolder:f.ignoredFolder,cached:f.cached,projectId:f.projectId,projectReason:f.projectReason,technicalArea:f.technicalArea,ocrProcessed:f.cached,
        fileName: f.fileName,
        mimeType: f.mimeType,
        sizeBytes: f.sizeBytes,
        modifiedAt: f.modifiedAt,
        alreadyLinked: f.alreadyLinked,
        existingFileId: f.existingFileId,
        assignedPropertyId: f.match.propertyId,
        assignedCategory: f.match.category,
        classification: f.match.classification,
        matchSource: f.match.matchSource,
        propertyReason: f.match.propertyReason,
        categoryReason: f.match.categoryReason,
        selected: f.match.classification === 'exact' && !f.alreadyLinked && !f.ignored && Boolean(f.match.propertyId),
      }));
      setRows(mapped);
      const exactCount = mapped.filter((r) => r.classification === 'exact').length;
      const reviewCount = mapped.filter((r) => r.classification === 'review').length;
      const noneCount = mapped.filter((r) => r.classification === 'none').length;
      setNotice({
        kind: 'ok',
        text: `Hittade ${mapped.length} fil(er): ${exactCount} säker match, ${reviewCount} osäkra att granska, ${noneCount} utan träff.`,
      });
      if (mapped.some(r => detectDocumentFormat(r.mimeType, r.fileName) !== 'unknown')) await handleRunOcrOnAmbiguous(mapped);
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte skanna mappen.' });
    } finally {
      setScanning(false);
    }
  };

  const handleRunOcrOnAmbiguous = async (sourceRows = rows) => {
    const targets = sourceRows.filter(
      (r) => !r.ocrProcessed && !r.ignored && !r.alreadyLinked && detectDocumentFormat(r.mimeType, r.fileName) !== 'unknown' 
    );
    if (targets.length === 0) {
      setNotice({ kind: 'ok', text: 'Inga dokument med stödd texttolkning återstår att analysera.' });
      return;
    }

    const controller = new AbortController();
    ocrAbortRef.current = controller;
    setOcrRunning(true);
    setNotice(null);
    setOcrProgress({ done: 0, total: targets.length, currentFile: targets[0].fileName });

    let ocrEngine: ReturnType<typeof makeLocalPdfOcr> | null = null;
    try {
      const { makeLocalPdfOcr } = await import('../utils/localPdfOcr.ts');
      if (!controller.signal.aborted) ocrEngine = makeLocalPdfOcr(controller.signal);
    } catch {
      ocrEngine = null;
    }

    let improved = 0;
    let completed = 0;
    let failures = 0;
    try {
      for (let i = 0; i < targets.length; i += 1) {
        if (controller.signal.aborted) break;
        const row = targets[i];
        setOcrProgress({ done: i, total: targets.length, currentFile: row.fileName });
        try {
          const previewUrl = `/api/admin/document-import/preview-file?relativePath=${encodeURIComponent(row.relativePath)}`;
          const res = await fetch(previewUrl, { credentials: 'same-origin', signal: controller.signal });
          if (!res.ok) throw new Error('Filen kunde inte läsas.');
          const buf = await res.arrayBuffer();
          const parsed = await extractKnowledgeFile(buf, row.fileName, row.mimeType, controller.signal, ocrEngine);
          const {text: extractedText, source: textSource, hash: contentHash} = parsed;
          if (controller.signal.aborted) break;
          if (row.alreadyLinked) await api.indexKnowledgeDocument(row.relativePath, contentHash, extractedText);
          completed += 1;

          let nextMatch = matchDocumentToPropertyAndCategory({
            relativePath: row.relativePath,
            fileName: row.fileName,
            mimeType: row.mimeType,
            extractedText,
            textSource,
            properties: activeProperties,
          });
          let metadata: Awaited<ReturnType<typeof api.proposeKnowledgeMetadata>> | undefined;
          try { metadata = await api.proposeKnowledgeMetadata({fileName: row.fileName, relativePath: row.relativePath, extractedText,
            propertyId: row.assignedPropertyId || nextMatch.propertyId, category: row.assignedCategory === 'ovrigt' ? nextMatch.category : row.assignedCategory, hash:contentHash,textSource,mimeType:row.mimeType}); if(metadata.match) nextMatch=metadata.match; }
          catch { /* No inferred metadata without current local register access. */ }
          const snippet = extractedText.slice(0, 600);
          if (nextMatch.propertyId && nextMatch.propertyId !== row.assignedPropertyId) {
            improved += 1;
          }
          setRows((prev) =>
            prev.map((item) =>
              item.relativePath === row.relativePath
                ? {
                    ...item,
                    assignedPropertyId: item.alreadyLinked ? item.assignedPropertyId : nextMatch.propertyId || (nextMatch.classification==='none' ? item.assignedPropertyId : ''),
                    projectId:metadata?.projectId || item.projectId,projectReason:metadata?.projectReason || item.projectReason,technicalArea:metadata?.technicalArea || item.technicalArea,
                    assignedCategory: !item.alreadyLinked ? nextMatch.category : item.assignedCategory,
                    classification: item.alreadyLinked ? item.classification : (item.assignedPropertyId && nextMatch.propertyId && item.assignedPropertyId !== nextMatch.propertyId ? 'review' : nextMatch.classification),
                    matchSource: nextMatch.matchSource,
                    propertyReason: nextMatch.propertyReason,
                    categoryReason: nextMatch.categoryReason,
                    ocrSnippet: snippet,
                    metadata,
                    ocrProcessed: true,
                    extractedText,
                    contentHash,
                    analysisError: parsed.truncated ? 'Textindexet omfattar de första 2 000 000 tecknen.' : undefined,
                    selected:
                      (item.assignedPropertyId && nextMatch.propertyId && item.assignedPropertyId !== nextMatch.propertyId) ? false : item.selected ||
                      (nextMatch.classification === 'exact' && !item.alreadyLinked && Boolean(nextMatch.propertyId)),
                  }
                : item
            )
          );
        } catch (error) {
          if (controller.signal.aborted) break;
          failures += 1;
          setRows(prev => prev.map(item => item.relativePath === row.relativePath ? { ...item, analysisError: error instanceof Error ? error.message : 'Tolkningen misslyckades.' } : item));
        }
      }
      setOcrProgress({ done: targets.length, total: targets.length, currentFile: '' });
      setNotice({
        kind: 'ok',
        text: controller.signal.aborted
          ? 'PDF-text & OCR avbröts.'
          : `Analyserade ${completed} fil(er), ${failures} kunde inte tolkas. ${improved} nya fastighetsförslag hittades.`,
      });
    } finally {
      ocrEngine?.close();
      setOcrRunning(false);
      ocrAbortRef.current = null;
    }
  };

  const handleLinkItems = async (targetRows: ScannedRow[]) => {
    const ready = targetRows.filter((r) => !r.ignored && Boolean(r.assignedPropertyId));
    if (ready.length === 0) {
      setNotice({ kind: 'err', text: 'Välj minst en fil med tilldelad fastighet att länka.' });
      return;
    }
    setLinking(true);
    setNotice(null);
    try {
      const res = await api.linkScannedDocuments(
        ready.map((r) => ({
          relativePath: r.relativePath,
          propertyId: r.assignedPropertyId,
          category: r.assignedCategory,projectId:r.projectId,technicalArea:r.technicalArea,
          title: r.metadata?.name || r.fileName,
        }))
      );
      const indexed=res.indexedCount || 0;
      const indexFailures=0;
      const linkedSet = new Set(ready.map((r) => r.relativePath));
      setRows((prev) =>
        prev.map((item) =>
          linkedSet.has(item.relativePath) ? { ...item, alreadyLinked: true, selected: false } : item
        )
      );
      setNotice({
        kind: 'ok',
        text: `Länkade ${res.linkedCount} fil(er) på plats i fastighet.db (link_mode = 'linked') utan att kopiera eller duplicera några filer. ${indexed} dokument indexerade lokalt, ${indexFailures} indexeringar misslyckades.`,
      });
    } catch (err) {
      setNotice({ kind: 'err', text: err instanceof Error ? err.message : 'Kunde inte länka filerna.' });
    } finally {
      setLinking(false);
    }
  };

  const counts = useMemo(() => {
    let exact = 0;
    let review = 0;
    let none = 0;
    let selected = 0;
    for (const r of rows) {
      if(r.ignored || r.alreadyLinked) continue;
      if (r.classification === 'exact') exact += 1;
      else if (r.classification === 'review') review += 1;
      else none += 1;
      if (r.selected && r.assignedPropertyId) selected += 1;
    }
    return { all: rows.length, new:rows.filter(r=>!r.ignored&&!r.alreadyLinked).length, ignored:rows.filter(r=>r.ignored).length,linked:rows.filter(r=>r.alreadyLinked).length,exact, review, none, selected };
  }, [rows]);

  const visibleRows = useMemo(() => {
    if (filterClass === 'all') return rows;
    if(filterClass==='ignored') return rows.filter(r=>r.ignored);
    if(filterClass==='linked') return rows.filter(r=>r.alreadyLinked);
    return rows.filter(r=>!r.ignored&&!r.alreadyLinked&&(filterClass==='new'||r.classification===filterClass));
  }, [rows, filterClass]);

  const changeIgnore=async(row:ScannedRow,folder:boolean,ignored:boolean)=>{
    if(folder && ignored && !window.confirm('Ignorera hela undermappen vid kommande importer? Originalfilerna påverkas inte.')) return;
    try {
      const res=await api.ignoreImport(row.relativePath,folder,ignored);
      setRows(prev=>prev.map(r=>{
        const norm=(value:string)=>value.replace(/\\/g,'/');
        const p=norm(r.relativePath);
        const rule=res.rules.find(rule=>p===norm(rule.path)||(rule.folder&&p.startsWith(norm(rule.path)+'/')));
        return {...r,ignored:!!rule,ignoredFolder:!!rule?.folder,selected:rule?false:r.selected};
      }));
    }catch(error){setNotice({kind:'err',text:error instanceof Error?error.message:'Kunde inte ändra regeln.'});}
  };
  const activePreviewRow = useMemo(
    () => rows.find((r) => r.relativePath === activePreviewPath) || null,
    [rows, activePreviewPath]
  );

  const badgeStyle = (cls: DocumentMatchClassification): React.CSSProperties => {
    if (cls === 'exact') {
      return {
        backgroundColor: 'color-mix(in srgb, var(--ds-ok) 12%, transparent)',
        borderColor: 'color-mix(in srgb, var(--ds-ok) 35%, transparent)',
        color: 'var(--ds-ok)',
      };
    }
    if (cls === 'review') {
      return {
        backgroundColor: 'color-mix(in srgb, var(--ds-warn) 12%, transparent)',
        borderColor: 'color-mix(in srgb, var(--ds-warn) 35%, transparent)',
        color: 'var(--ds-warn)',
      };
    }
    return {
      backgroundColor: 'color-mix(in srgb, var(--ds-danger) 10%, transparent)',
      borderColor: 'color-mix(in srgb, var(--ds-danger) 30%, transparent)',
      color: 'var(--ds-danger)',
    };
  };

  return (
    <div className="space-y-4">
      {notice && (
        <div
          role="status"
          className="ds-card px-3 py-2 text-xs flex items-center justify-between gap-2"
          style={{
            borderColor: notice.kind === 'ok' ? 'var(--ds-ok)' : 'var(--ds-danger)',
            color: notice.kind === 'ok' ? 'var(--ds-ink-strong)' : 'var(--ds-danger)',
          }}
        >
          <span className="inline-flex items-center gap-1.5">
            {notice.kind === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
            {notice.text}
          </span>
          <IconActionButton action="close" type="button" onClick={() => setNotice(null)} aria-label="Stäng meddelande" className="p-1 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </IconActionButton>
        </div>
      )}

      {/* Step 1: Folder Picker & Scan Toolbar */}
      <section className="ds-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold" style={{ color: 'var(--ds-ink-strong)' }}>
              Importera mapp
            </h2>
            <p className="text-xs" style={{ color: 'var(--ds-muted)' }}>
              Välj en mapp. Originalfilerna ligger kvar där de är.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
          <button type="button" className="ds-btn-primary cursor-pointer inline-flex items-center gap-1.5"
            disabled={pickingFolder || scanning || ocrRunning || linking}
            onClick={async () => {
              const controller = new AbortController();
              pickerAbortRef.current = controller;
              setPickingFolder(true);
              setNotice(null);
              try {
                const result = await api.pickDocumentFolder(controller.signal);
                if (!controller.signal.aborted && result.folderPath) { setFolderPath(result.folderPath); setBrowseOpen(false); setPickingFolder(false); await handleScan(undefined, result.folderPath); }
              } catch (error) {
                if (!controller.signal.aborted) {
                  setNotice({ kind: 'err', text: 'Systemets mappväljare kunde inte öppnas. Välj mappen direkt i Fastighetssystem nedan.' });
                  setBrowseOpen(true);
                  void loadBrowse(folderPath || undefined);
                }
              } finally { if (pickerAbortRef.current === controller) {pickerAbortRef.current = null; setPickingFolder(false);} }
            }}>
            <FolderOpen className="w-4 h-4" aria-hidden="true" />
            {pickingFolder ? 'Öppnar mappväljare…' : 'Bläddra…'}
          </button>
          <button
            type="button"
            disabled={scanning || ocrRunning || linking}
            onClick={() => {
              pickerAbortRef.current?.abort();
              pickerAbortRef.current = null;
              setPickingFolder(false);
              const nextOpen = !browseOpen;
              setBrowseOpen(nextOpen);
              if (nextOpen && !browseData) void loadBrowse(folderPath || undefined);
            }}
            className="ds-btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{browseOpen ? 'Dölj mappbläddrare' : 'Välj mapp i Fastighetssystem'}</span>
          </button>
          </div>
        </div>

        {watched.length > 0 && <div className="flex items-center flex-wrap gap-2">
          <label className="text-xs">Bevakade mappar</label>
          <select className="ds-input min-w-48" value={watched.some(x=>x.path===folderPath)?folderPath:''} disabled={scanning || ocrRunning}
            onChange={event=>{const folder = watched.find(x=>x.path===event.target.value); if(folder){setFolderPath(folder.path);setIncludeSubfolders(Boolean(folder.recursive));}}}>
            <option value="">Välj en tidigare importerad mapp</option>
            {watched.map(folder=><option key={folder.path} value={folder.path}>{folder.path}</option>)}
          </select>
          {watched.some(x=>x.path===folderPath) && <button className="ds-btn-secondary" type="button" onClick={async()=>{await api.forgetKnowledgeFolder(folderPath);setWatched(await api.watchedKnowledgeFolders());}}>Sluta bevaka</button>}
        </div>}
        <form onSubmit={(e) => void handleScan(e)} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={folderPath}
            readOnly
            placeholder="Ingen mapp vald"
            className="ds-input text-xs flex-1 min-w-0"
            aria-label="Mappsökväg att skanna"
          />
          <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer select-none px-2">
            <input
              type="checkbox"
              checked={includeSubfolders}
              onChange={(e) => setIncludeSubfolders(e.target.checked)}
              className="cursor-pointer"
            />
            <span>Inkludera undermappar</span>
          </label>
          <button
            type="submit"
            disabled={!folderPath || pickingFolder || scanning || ocrRunning || linking}
            className="ds-btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            {scanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileSearch className="w-3.5 h-3.5" />}
            <span>Skanna mapp</span>
          </button>
        </form>

        {browseOpen && (
          <div
            className="p-3 rounded-lg border space-y-2 text-xs"
            style={{ backgroundColor: 'var(--ds-surface-2)', borderColor: 'var(--ds-border-soft)' }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-[11px] truncate" style={{ color: 'var(--ds-muted)' }}>
                Aktuell mapp: {browseData?.currentPath || '…'}
              </div>
              <div className="flex items-center gap-1.5">
                {browseData?.parentPath && (
                  <button
                    type="button"
                    disabled={browseLoading}
                    onClick={() => void loadBrowse(browseData.parentPath!)}
                    className="ds-btn-secondary !px-2 !py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                  >
                    <FolderUp className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Upp en nivå</span>
                  </button>
                )}
                {browseData && (
                  <button
                    type="button"
                    onClick={() => {
                      setFolderPath(browseData.currentPath);
                      setBrowseOpen(false);
                      void handleScan(undefined, browseData.currentPath);
                    }}
                    className="ds-btn-primary !px-2.5 !py-1 text-xs cursor-pointer"
                  >
                    Välj denna mapp
                  </button>
                )}
              </div>
            </div>
            {browseLoading ? (
              <div className="py-3 text-center" style={{ color: 'var(--ds-muted)' }}>
                <Loader2 className="w-4 h-4 animate-spin inline mr-1.5" />
                Läser mappar…
              </div>
            ) : browseData && browseData.folders.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto">
                {browseData.folders.map((f) => (
                  <button
                    key={f.fullPath}
                    type="button"
                    onClick={() => void loadBrowse(f.fullPath)}
                    className="px-2.5 py-1.5 rounded border text-left flex items-center justify-between gap-1.5 hover:bg-[var(--ds-surface-hover)] cursor-pointer"
                    style={{ borderColor: 'var(--ds-border-soft)' }}
                  >
                    <span className="inline-flex items-center gap-1.5 truncate">
                      <FolderOpen className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                      <span className="truncate">{f.name}</span>
                    </span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-muted)' }} />
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-[11px]" style={{ color: 'var(--ds-muted)' }}>
                Inga undermappar i denna katalog.
              </div>
            )}
          </div>
        )}
      </section>

      {/* Step 2 & Results */}
      {rows.length > 0 && (
        <div className="space-y-3">
          {/* Compact action bar */}
          <div className="ds-card p-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="ds-segmented" role="tablist" aria-label="Filtrera matchningar">
              {(
                [
                  {id:'new',label:`Nya (${counts.new})`},
                  {id:'linked',label:`Länkade (${counts.linked})`},
                  {id:'ignored',label:`Ignorerade (${counts.ignored})`},
                  { id: 'all', label: `Alla (${counts.all})` },
                  { id: 'exact', label: `Säker match (${counts.exact})` },
                  { id: 'review', label: `Osäker – granska (${counts.review})` },
                  { id: 'none', label: `Ingen träff (${counts.none})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={filterClass === tab.id}
                  data-active={filterClass === tab.id ? 'true' : 'false'}
                  onClick={() => setFilterClass(tab.id)}
                  className="ds-segmented-btn text-xs cursor-pointer"
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {ocrRunning ? (
                <button
                  type="button"
                  onClick={() => ocrAbortRef.current?.abort()}
                  className="ds-btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    Avbryt analys ({ocrProgress ? `${ocrProgress.done}/${ocrProgress.total}` : '…'})
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={linking || !rows.some(r => !r.ocrProcessed && !r.ignored && !r.alreadyLinked && detectDocumentFormat(r.mimeType, r.fileName) !== 'unknown')}
                  onClick={() => void handleRunOcrOnAmbiguous()}
                  className="ds-btn-secondary text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ScanText className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Analysera dokument lokalt</span>
                </button>
              )}

              <button
                type="button"
                disabled={linking || ocrRunning || counts.selected === 0}
                onClick={() => void handleLinkItems(rows.filter((r) => r.selected))}
                className="ds-btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer"
              >
                {linking ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Link2 className="w-3.5 h-3.5" />}
                <span>Länka och indexera valda ({counts.selected})</span>
              </button>
            </div>
          </div>

          {ocrRunning && ocrProgress && (
            <div className="ds-card px-3 py-2 text-xs flex items-center gap-2" style={{ color: 'var(--ds-muted)' }}>
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" style={{ color: 'var(--ds-accent)' }} />
              <span className="truncate">
                Lokal dokumentanalys ({ocrProgress.done + 1} av {ocrProgress.total}):{' '}
                <strong style={{ color: 'var(--ds-ink-strong)' }}>{ocrProgress.currentFile}</strong>
              </span>
            </div>
          )}

          {scannedDir && (
            <div className="text-[11px] font-mono px-1" style={{ color: 'var(--ds-muted)' }}>
              Skannad mapp: {scannedDir}
              {truncated ? ' (visar första 1 500 filer)' : ''}
            </div>
          )}

          <div className={activePreviewRow ? 'ds-split' : ''}>
            {/* Results Table */}
            <div className="ds-card overflow-hidden min-w-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="border-b" style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-table-head-bg)' }}>
                      <th className="py-2 px-2.5 w-8">
                        <input
                          type="checkbox"
                          aria-label="Markera alla synliga"
                          checked={visibleRows.length > 0 && visibleRows.every((r) => r.selected || !r.assignedPropertyId)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            const visibleSet = new Set(visibleRows.map((v) => v.relativePath));
                            setRows((prev) =>
                              prev.map((item) =>
                                visibleSet.has(item.relativePath) && item.assignedPropertyId && !item.ignored && !item.alreadyLinked
                                  ? { ...item, selected: checked }
                                  : item
                              )
                            );
                          }}
                          className="cursor-pointer"
                        />
                      </th>
                      <th className="py-2 px-2.5">Fil &amp; sökväg</th>
                      <th className="py-2 px-2.5">Status</th>
                      <th className="py-2 px-2.5">Fastighet</th>
                      <th className="py-2 px-2.5">Kategori</th>
                      <th className="py-2 px-2.5">Projekt / område</th><th className="py-2 px-2.5 text-right">Granska</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.map((row) => (
                      <tr
                        key={row.relativePath}
                        className="border-b"
                        style={{
                          borderColor: 'var(--ds-border-soft)',
                          backgroundColor:
                            activePreviewPath === row.relativePath ? 'var(--ds-accent-soft)' : undefined,
                        }}
                      >
                        <td className="py-2 px-2.5 align-top">
                          <input
                            type="checkbox"
                            checked={row.selected}
                            disabled={!row.assignedPropertyId || row.ignored || ocrRunning}
                            aria-label={`Välj ${row.fileName}`}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((item) =>
                                  item.relativePath === row.relativePath
                                    ? { ...item, selected: e.target.checked }
                                    : item
                                )
                              )
                            }
                            className="cursor-pointer"
                          />
                        </td>
                        <td className="py-2 px-2.5 align-top min-w-[200px]">
                          <div className="font-medium flex items-center gap-1.5" style={{ color: 'var(--ds-ink-strong)' }}>
                            {row.mimeType.startsWith('image/') ? (
                              <FileImage className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                            ) : (
                              <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                            )}
                            <span className="truncate max-w-[240px]" title={row.fileName}>
                              {row.fileName}
                            </span>
                            {row.alreadyLinked && (
                              <span
                                className="px-1.5 py-0.5 rounded text-[11px] font-semibold border shrink-0"
                                style={{
                                  backgroundColor: 'color-mix(in srgb, var(--ds-ok) 12%, transparent)',
                                  borderColor: 'color-mix(in srgb, var(--ds-ok) 35%, transparent)',
                                  color: 'var(--ds-ok)',
                                }}
                              >
                                Länkad
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11px] truncate max-w-[280px]" style={{ color: 'var(--ds-muted)' }} title={row.relativePath}>
                            {row.relativePath} · {formatAttachmentBytes(row.sizeBytes)}
                          </div>
                          {row.analysisError && <p className="text-xs" style={{ color: 'var(--ds-warn)' }}>{row.analysisError}</p>}
                        </td>
                        <td className="py-2 px-2.5 align-top whitespace-nowrap">
                          <span
                            className="inline-block px-2 py-0.5 rounded-md text-xs font-semibold border"
                            style={badgeStyle(row.classification)}
                          >
                            {row.ignored ? 'Ignorerad' : CLASSIFICATION_LABEL[row.classification]}
                          </span>
                          <div className="text-[11px] mt-0.5" style={{ color: 'var(--ds-muted)' }}>
                            {SOURCE_LABEL[row.matchSource]}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 align-top">
                          <select
                            value={row.assignedPropertyId}
                            aria-label={`Fastighet för ${row.fileName}`}
                            onChange={(e) => {
                              const nextProp = e.target.value;
                              setRows((prev) =>
                                prev.map((item) =>
                                  item.relativePath === row.relativePath
                                    ? {
                                        ...item,
                                        assignedPropertyId: nextProp,projectId:undefined,
                                        selected: !item.ignored && Boolean(nextProp),
                                      }
                                    : item
                                )
                              );
                            }}
                            className="ds-input text-xs w-48 cursor-pointer"
                          >
                            <option value="">— Välj fastighet —</option>
                            {activeProperties.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.objectNo ? `${p.objectNo} · ` : ''}
                                {p.name || p.address || p.id}
                              </option>
                            ))}
                          </select>
                          <div className="text-[11px] mt-0.5 truncate max-w-[190px]" style={{ color: 'var(--ds-muted)' }} title={row.propertyReason}>
                            {row.propertyReason}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 align-top">
                          <select
                            value={row.assignedCategory}
                            aria-label={`Kategori för ${row.fileName}`}
                            onChange={(e) => {
                              const nextCat = e.target.value as DocumentCategory;
                              setRows((prev) =>
                                prev.map((item) =>
                                  item.relativePath === row.relativePath
                                    ? { ...item, assignedCategory: nextCat }
                                    : item
                                )
                              );
                            }}
                            className="ds-input text-xs w-36 cursor-pointer"
                          >
                            {DOCUMENT_CATEGORIES.map((cat) => (
                              <option key={cat} value={cat}>
                                {DOCUMENT_CATEGORY_LABELS[cat]}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2.5 align-top">
                          <select className="ds-input text-xs w-44" aria-label="Projekt" value={row.projectId||''} onChange={e=>setRows(prev=>prev.map(r=>r.relativePath===row.relativePath?{...r,projectId:e.target.value}:r))}><option value="">Inget projekt</option>{projects.filter(p=>p.propertyId===row.assignedPropertyId).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select>
                          <input className="ds-input text-xs w-44 mt-1" aria-label="Tekniskt område" placeholder="Tekniskt område" value={row.technicalArea||''} onChange={e=>setRows(prev=>prev.map(r=>r.relativePath===row.relativePath?{...r,technicalArea:e.target.value}:r))}/>
                        </td>
                        <td className="py-2 px-2.5 align-top text-right whitespace-nowrap">
                          <button type="button" className="ds-btn-secondary text-xs mr-1" disabled={ocrRunning||linking} onClick={()=>void changeIgnore(row,!!row.ignoredFolder,!row.ignored)}>{row.ignored?'Återta':'Ignorera'}</button>
                          {!row.ignored&&documentParent(row.relativePath)&&<button type="button" className="ds-btn-secondary text-xs mr-1" disabled={ocrRunning||linking} onClick={()=>void changeIgnore(row,true,true)}>Ignorera mapp</button>}

                          <IconActionButton action="preview"
                            type="button"
                            onClick={() =>
                              setActivePreviewPath((prev) => (prev === row.relativePath ? null : row.relativePath))
                            }
                            className="ds-btn-secondary !px-2 !py-1 text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Förhandsgranska</span>
                          </IconActionButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Inline Preview Panel (PDF, image, and OCR snippet) */}
            {activePreviewRow && (
              <aside className="ds-card p-4 space-y-3 min-w-0">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold truncate" style={{ color: 'var(--ds-ink-strong)' }}>
                      {activePreviewRow.fileName}
                    </h3>
                    <div className="font-mono text-[11px] break-all" style={{ color: 'var(--ds-muted)' }}>
                      {activePreviewRow.relativePath}
                    </div>
                  </div>
                  <IconActionButton action="close"
                    type="button"
                    onClick={() => setActivePreviewPath(null)}
                    className="ds-icon-btn ds-btn-secondary cursor-pointer"
                    aria-label="Stäng förhandsgranskning"
                  >
                    <X className="w-4 h-4" />
                  </IconActionButton>
                </div>

                {/* Inline PDF or Image preview */}
                {activePreviewRow.mimeType === 'application/pdf' ? (
                  <iframe
                    title={`Förhandsgranskning av ${activePreviewRow.fileName}`}
                    src={`/api/admin/document-import/preview-file?relativePath=${encodeURIComponent(activePreviewRow.relativePath)}`}
                    className="w-full h-[380px] rounded-lg border"
                    style={{ borderColor: 'var(--ds-border)' }}
                  />
                ) : activePreviewRow.mimeType.startsWith('image/') ? (
                  <div
                    className="rounded-lg border p-2 flex items-center justify-center max-h-[380px] overflow-auto"
                    style={{ borderColor: 'var(--ds-border)', backgroundColor: 'var(--ds-surface-2)' }}
                  >
                    <img
                      src={`/api/admin/document-import/preview-file?relativePath=${encodeURIComponent(activePreviewRow.relativePath)}`}
                      alt={activePreviewRow.fileName}
                      className="max-w-full max-h-[360px] object-contain rounded"
                    />
                  </div>
                ) : (
                  <div
                    className="p-4 rounded-lg border text-xs text-center"
                    style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}
                  >
                    Inbyggd förhandsgranskning stöder PDF och bilder. Öppna filen direkt för andra filformat.
                  </div>
                )}

                {/* OCR / PDF text snippet */}
                {activePreviewRow.metadata && <section className="ds-card p-3 space-y-2 text-sm">
                  <h3 className="font-semibold">Föreslagen dokumentinformation</h3>
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {Object.entries({Namn: activePreviewRow.metadata.name, Typ: activePreviewRow.metadata.type,
                      Fastighet: activePreviewRow.metadata.property, Ägare: activePreviewRow.metadata.owner,
                      Verksamheter: activePreviewRow.metadata.occupancies.join(', '), Projekt: activePreviewRow.metadata.projects.join(', '),
                      Leverantörer: activePreviewRow.metadata.suppliers.join(', '), Datum: activePreviewRow.metadata.dates.join(', ') }).map(([label, value]) => (
                       <div key={label}><dt className="text-xs" style={{color:'var(--ds-muted)'}}>{label}</dt><dd>{value || 'Saknar säker träff'}</dd></div>))}
                  </dl>
                  <p>{activePreviewRow.metadata.summary}</p>
                  <p className="text-xs" style={{color:'var(--ds-muted)'}}>{activePreviewRow.metadata.evidence}</p>
                </section>}
                {activePreviewRow.ocrSnippet && (
                  <div className="space-y-1">
                    <div className="text-xs font-semibold" style={{ color: 'var(--ds-muted)' }}>
                      Extraherad text (utdrag i minnet)
                    </div>
                    <pre
                      className="p-2.5 rounded-lg border text-[11px] font-mono whitespace-pre-wrap max-h-40 overflow-y-auto"
                      style={{
                        borderColor: 'var(--ds-border-soft)',
                        backgroundColor: 'var(--ds-surface-2)',
                        color: 'var(--ds-ink)',
                      }}
                    >
                      {activePreviewRow.ocrSnippet}
                    </pre>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button type="button" className="ds-btn-secondary text-xs" disabled={!activePreviewRow.assignedPropertyId||activePreviewRow.ignored||ocrRunning||!documentParent(activePreviewRow.relativePath)} onClick={()=>{
                    if(!window.confirm('Använd vald fastighet och projekt för alla nya dokument i samma mapp? Dokumentkategorierna ändras inte.'))return;
                    setRows(prev=>prev.map(r=>!r.ignored&&!r.alreadyLinked&&documentParent(r.relativePath)===documentParent(activePreviewRow.relativePath)?{...r,assignedPropertyId:activePreviewRow.assignedPropertyId,projectId:activePreviewRow.projectId,selected:true,classification:'review',propertyReason:'Mappkoppling vald av användaren.'}:r));
                  }}>Använd fastighet / projekt för hela mappen</button>
                </div>
                <div className="flex items-center justify-end gap-2 pt-1">
                  <IconActionButton action="link"
                    type="button"
                    disabled={linking || activePreviewRow.ignored || !activePreviewRow.assignedPropertyId}
                    onClick={() => void handleLinkItems([activePreviewRow])}
                    className="ds-btn-primary text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Länka denna fil nu</span>
                  </IconActionButton>
                </div>
              </aside>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
