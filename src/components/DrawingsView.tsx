import { IconActionButton } from './IconActionButton';
import React, { lazy, Suspense, useMemo, useState } from 'react';
import {
  downloadOriginalDocument, originalDocumentUrl, readOriginalDocument, ORIGINAL_DOCUMENT_MISSING,
} from '../utils/originalDocument.ts';
import { canStoreFiles, detectDocMimeType, originalDrawingFormat, saveDocFile } from '../utils/docFiles.ts';
import { detectDocumentFormat } from '../utils/localDocumentEngine.ts';
import { Property, PropertyDoc } from '../types/index.ts';
import {
  Building2,
  Download,
  Eye,
  FileImage,
  FileText,
  Layers,
  Search,
} from 'lucide-react';
import {
  PreviewableDocument,
  UniversalDocumentPreviewModal,
} from './UniversalDocumentPreviewModal.tsx';

const DrawingLayerEditor = lazy(() => import('./DrawingLayerEditor.tsx').then(m => ({default:m.DrawingLayerEditor})));

interface DrawingsViewProps {
  properties: Property[];
  draftScope?: string;
  fixedPropertyId?: string;
  renderManagement?: (drawing: PropertyDoc) => React.ReactNode;
  propDocs: PropertyDoc[];
  onSelectProperty?: (propertyId: string) => void;
  onCreateDrawing?: (propertyId: string, data: Partial<PropertyDoc>) => Promise<void>;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '–';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export const DrawingsView: React.FC<DrawingsViewProps> = ({
  properties,
  propDocs,
  draftScope = 'local',
  fixedPropertyId,
  renderManagement,
  onSelectProperty,
  onCreateDrawing,
}) => {
  const [search, setSearch] = useState('');
  const [propertyFilter, setPropertyFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [formatFilter, setFormatFilter] = useState<'all' | 'pdf' | 'image'>('all');
  const [notice, setNotice] = useState('');
  const [adding,setAdding] = useState(false);
  const [saving,setSaving] = useState(false);
  const [drawingError,setDrawingError] = useState('');
  const [drawingProperty,setDrawingProperty] = useState('');
  const [drawingTitle,setDrawingTitle] = useState('');
  const [drawingMode,setDrawingMode] = useState<'file'|'link'>('file');
  const [drawingFile,setDrawingFile] = useState<File>();
  const [drawingLink,setDrawingLink] = useState('');
  const assignable = properties.filter(p=>!p.archived && (!fixedPropertyId || p.id===fixedPropertyId)).sort((a,b)=>a.name.localeCompare(b.name,'sv'));

  const addDrawing = async (e:React.FormEvent) => {
    e.preventDefault();
    if (!onCreateDrawing || saving) return;
    const targetProperty = fixedPropertyId || drawingProperty;
    if (!assignable.some(p=>p.id===targetProperty) || !drawingTitle.trim()) {
      setDrawingError('Välj en aktiv fastighet och skriv en titel.'); return;
    }
    const data: Partial<PropertyDoc> = {title:drawingTitle.trim(),kind:'Ritning',level:'Lokal',version:'1.0',current:true};
    setDrawingError('');
    setSaving(true);
    try {
      if (drawingMode==='file') {
        if (!drawingFile || !drawingFile.size || drawingFile.size>50*1024*1024 || !/\.(?:pdf|png|jpe?g|dwg|dxf|ifc)$/i.test(drawingFile.name)) {
          throw new Error('Välj PDF, PNG, JPG, DWG, DXF eller IFC, högst 50 MB.');
        }
        if (!canStoreFiles()) throw new Error('Webbläsaren kan inte spara lokala dokumentfiler.');
        data.fileId=await saveDocFile(drawingFile);
        data.fileName=drawingFile.name; data.fileType=detectDocMimeType(drawingFile,true); data.fileSize=drawingFile.size;
      } else {
        const url=originalDocumentUrl(drawingLink);
        if (!url || !/^https?:\/\//i.test(url)) throw new Error('Ange en giltig webblänk till originalritningen.');
        data.link=url;
      }
      await onCreateDrawing(targetProperty,data);
      setSearch(''); setPropertyFilter(targetProperty); setFormatFilter('all');
      setAdding(false);
      setNotice(drawingMode==='file'?'Originalritningen bifogades i den här webbläsaren.':'Originalritningen länkades till fastigheten.');
    } catch (error) {
      setDrawingError(error instanceof Error?error.message:'Ritningen kunde inte sparas.');
    } finally {setSaving(false);}
  };
  const [previewDoc, setPreviewDoc] = useState<PreviewableDocument | null>(null);
  const [layerDrawing,setLayerDrawing] = useState<{id:string;title:string;blob:Blob}>();
  const [loadingLayer,setLoadingLayer] = useState(false);
  const [replaceInput,setReplaceInput] = useState<PropertyDoc>();
  const editLayers = async (doc:PropertyDoc) => {
    if(loadingLayer)return;
    setLoadingLayer(true);setNotice('');setReplaceInput(undefined);
    try {
      const blob=await readOriginalDocument({fileId:doc.fileId,link:doc.link});
      setLayerDrawing({id:doc.id,title:doc.title,blob});
    } catch {
      setNotice('Ritningen kunde inte läsas direkt. Välj originalets PDF från datorn för att lägga markeringar.');
      setReplaceInput(doc);
    } finally {setLoadingLayer(false);}
  };

  const propById = useMemo(
    () => new Map(properties.map((p) => [p.id, p])),
    [properties]
  );

  const allDrawings = useMemo(() => {
    return propDocs
      .filter((d) => d.kind === 'Ritning' && (!fixedPropertyId || d.propertyId === fixedPropertyId) && (!d.archived || (renderManagement && showArchived)))
      .sort((a, b) => {
        const pa = propById.get(a.propertyId)?.name || '';
        const pb = propById.get(b.propertyId)?.name || '';
        const cmp = pa.localeCompare(pb, 'sv');
        return cmp !== 0 ? cmp : (a.title || '').localeCompare(b.title || '', 'sv');
      });
  }, [propDocs, propById, fixedPropertyId, showArchived, renderManagement]);

  const propertiesWithDrawings = useMemo(() => {
    const ids = new Set(allDrawings.map((d) => d.propertyId));
    return properties
      .filter((p) => ids.has(p.id))
      .sort((a, b) => a.name.localeCompare(b.name, 'sv'));
  }, [allDrawings, properties]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allDrawings.filter((d) => {
      if (!fixedPropertyId && propertyFilter !== 'all' && d.propertyId !== propertyFilter) return false;
      const format = detectDocumentFormat(d.fileType, d.fileName || d.link?.split(/[?#]/)[0] || d.title);
      if (formatFilter !== 'all' && formatFilter !== format) return false;
      if (!q) return true;
      const prop = propById.get(d.propertyId);
      const hay = `${d.title} ${d.fileName || ''} ${d.note || ''} ${prop?.name || ''} ${prop?.address || ''} ${prop?.objectNo || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [allDrawings, propertyFilter, formatFilter, search, propById, fixedPropertyId]);

  const openPreview = async (doc: PropertyDoc, download = false) => {
    setNotice('');
    const prop = propById.get(doc.propertyId);
    const fileName = doc.fileName || doc.link?.split(/[?#]/)[0].split('/').pop() || doc.title;
    try {
      const blob = await readOriginalDocument({ fileId: doc.fileId, link: doc.link });
      if (download) {
        downloadOriginalDocument(blob, fileName);
        return;
      }
      setPreviewDoc({
        title: doc.title,
        fileName,
        mimeType: blob.type && blob.type !== 'application/octet-stream' ? blob.type : doc.fileType,
        subtitle: prop ? `${prop.name}${prop.objectNo ? ` (${prop.objectNo})` : ''}` : undefined,
        blob,
      });
    } catch {
      setNotice(ORIGINAL_DOCUMENT_MISSING);
    }
  };

  return (
    <div className="space-y-4">
      {/* Kompakt KPI-rad med horisontell scroll-snap på mobil */}
      {!fixedPropertyId && <div className="ds-snap-row">
        <div className="ds-card ds-snap-item p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
            Ritningar totalt
          </div>
          <div className="text-2xl font-bold tabular-nums mt-0.5" style={{ color: 'var(--ds-ink-strong)' }}>
            {allDrawings.length}
          </div>
        </div>
        <div className="ds-card ds-snap-item p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
            Objekt med ritningar
          </div>
          <div className="text-2xl font-bold tabular-nums mt-0.5" style={{ color: 'var(--ds-ink-strong)' }}>
            {propertiesWithDrawings.length}
          </div>
        </div>
        <div className="ds-card ds-snap-item p-3.5">
          <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--ds-muted)' }}>
            Visade efter filter
          </div>
          <div className="text-2xl font-bold tabular-nums mt-0.5" style={{ color: 'var(--ds-accent)' }}>
            {filtered.length}
          </div>
        </div>
      </div>}

      {/* En kompakt verktygsrad med sök + dropdowns */}
      <div className="ds-card p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search
            className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            style={{ color: 'var(--ds-muted)' }}
          />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={fixedPropertyId ? "Sök ritning..." : "Sök ritning, objekt, adress eller objektsnr..."}
            className="ds-input pl-9 w-full text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onCreateDrawing && assignable.length>0 && <IconActionButton action="add" type="button" className="ds-btn-primary px-3 py-1.5 text-xs"
            onClick={()=>{
              setDrawingProperty(fixedPropertyId || (propertyFilter==='all'?(assignable.length===1?assignable[0].id:''):propertyFilter));
              setDrawingTitle('');setDrawingMode('file');setDrawingFile(undefined);setDrawingLink('');setDrawingError('');setAdding(true);
            }} disabled={adding}>Lägg till ritning</IconActionButton>}
          {!fixedPropertyId && <select
            value={propertyFilter}
            onChange={(e) => setPropertyFilter(e.target.value)}
            className="ds-input text-xs cursor-pointer"
            aria-label="Filtrera på objekt"
          >
            <option value="all">Alla objekt ({propertiesWithDrawings.length})</option>
            {propertiesWithDrawings.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} {p.objectNo ? `(${p.objectNo})` : ''}
              </option>
            ))}
          </select>}
          {renderManagement && <label className="inline-flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
            Visa arkiverade
          </label>}

          <select
            value={formatFilter}
            onChange={(e) => setFormatFilter(e.target.value as 'all' | 'pdf' | 'image')}
            className="ds-input text-xs cursor-pointer"
            aria-label="Filtrera på filformat"
          >
            <option value="all">Alla format</option>
            <option value="pdf">PDF-ritningar</option>
            <option value="image">Bildritningar (PNG/JPG)</option>
          </select>
        </div>
      </div>

      {onCreateDrawing && adding && <form aria-label="Registrera originalritning" className="ds-card p-4 space-y-3" onSubmit={addDrawing}>
        <h3 className="text-sm font-bold">Lägg till originalritning</h3>
        <div className="grid gap-3 md:grid-cols-3 text-xs">
          {!fixedPropertyId && <label className="grid gap-1">Fastighet
            <select className="ds-input" value={drawingProperty} required disabled={saving} onChange={e=>setDrawingProperty(e.target.value)}>
              <option value="">Välj fastighet</option>
              {assignable.map(p=><option key={p.id} value={p.id}>{p.name}{p.objectNo?` (${p.objectNo})`:''}</option>)}
            </select>
          </label>}
          <label className="grid gap-1">Ritningens titel
            <input className="ds-input" value={drawingTitle} required maxLength={120} disabled={saving} onChange={e=>setDrawingTitle(e.target.value)} />
          </label>
          <label className="grid gap-1">Original
            <select className="ds-input" value={drawingMode} disabled={saving} onChange={e=>{setDrawingMode(e.target.value as 'file'|'link');setDrawingError('');}}>
              <option value="file">Bifoga fil</option><option value="link">Länka till fil</option>
            </select>
          </label>
        </div>
        {drawingMode==='file' ? <label className="grid gap-1 text-xs">Välj originalfil
          <input type="file" accept=".pdf,.png,.jpg,.jpeg,.dwg,.dxf,.ifc" required disabled={saving}
            onChange={e=>setDrawingFile(e.target.files?.[0])} />
          <span style={{color:'var(--ds-muted)'}}>Bilagan lagras i den här webbläsaren. Använd en delad länk om kollegor ska nå samma fil.</span>
        </label> : <label className="grid gap-1 text-xs">Länk till originalritning
          <input className="ds-input" type="url" required disabled={saving} placeholder="https://…" value={drawingLink} onChange={e=>setDrawingLink(e.target.value)} />
        </label>}
        {drawingError && <p role="alert" className="text-xs" style={{color:'var(--ds-danger)'}}>{drawingError}</p>}
        <div className="flex items-center gap-2">
          <button type="button" className="ds-btn-secondary text-xs px-3 py-1.5" disabled={saving} onClick={()=>setAdding(false)}>Avbryt</button>
          <button type="submit" className="ds-btn-primary text-xs px-3 py-1.5" disabled={saving}>{saving?'Sparar…':'Spara ritning'}</button>
        </div>
      </form>}
      {notice && <p role="status" className="ds-card p-3 text-xs" style={{ color: 'var(--ds-muted)' }}>{notice}</p>}
      {replaceInput && <label className="ds-card p-3 grid gap-1 text-xs">
        Välj originalets PDF för {replaceInput.title}
        <input type="file" accept=".pdf,application/pdf" onChange={e=>{
          const blob=e.target.files?.[0];
          if(blob){setLayerDrawing({id:replaceInput.id,title:replaceInput.title,blob});setNotice('');setReplaceInput(undefined);}
        }}/>
      </label>}
      {/* Tabellram */}
      <div className="ds-card overflow-hidden">
        {filtered.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs" style={{ color: 'var(--ds-muted)' }}>
            <Layers className="w-6 h-6 mx-auto mb-2 opacity-50" />
            Inga ritningar matchar nuvarande filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr
                  className="border-b text-[11px] uppercase tracking-wide"
                  style={{ borderColor: 'var(--ds-border-soft)', color: 'var(--ds-muted)' }}
                >
                  {!fixedPropertyId && <th className="py-2.5 px-3 font-semibold">Objekt</th>}
                  <th className="py-2.5 px-3 font-semibold">Ritning</th>
                  <th className="py-2.5 px-3 font-semibold hidden md:table-cell">Format</th>
                  <th className="py-2.5 px-3 font-semibold text-right hidden sm:table-cell">Storlek</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Åtgärd</th>
                </tr>
              </thead>
              <tbody className="divide-y" style={{ borderColor: 'var(--ds-border-soft)' }}>
                {filtered.map((doc) => {
                  const prop = propById.get(doc.propertyId);
                  const originalName = doc.fileName || doc.link?.split(/[?#]/)[0] || doc.title;
                  const cad = originalDrawingFormat(originalName);
                  const format = detectDocumentFormat(doc.fileType, originalName);
                  const isPdf = format === 'pdf';
                  const originalUrl = !doc.fileId ? originalDocumentUrl(doc.link) : undefined;
                  const hasOriginal = Boolean(doc.fileId || originalUrl);
                  const external = originalUrl && /^https?:\/\//i.test(originalUrl);
                  return (
                    <tr
                      key={doc.id}
                      className="transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                    >
                      {!fixedPropertyId && <td className="py-2 px-3 align-middle">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <Building2 className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-muted)' }} />
                          {onSelectProperty && prop ? (
                            <button
                              type="button"
                              onClick={() => onSelectProperty(prop.id)}
                              className="text-xs font-semibold hover:underline truncate cursor-pointer text-left"
                              style={{ color: 'var(--ds-accent)' }}
                            >
                              {prop.name}
                            </button>
                          ) : (
                            <span className="text-xs font-semibold truncate" style={{ color: 'var(--ds-ink)' }}>
                              {prop?.name || doc.propertyId}
                            </span>
                          )}
                        </div>
                        {prop?.objectNo && (
                          <div className="text-[11px] font-mono tabular-nums" style={{ color: 'var(--ds-muted)' }}>
                            {prop.objectNo}
                          </div>
                        )}
                      </td>}

                      <td className="py-2 px-3 align-middle">
                        <button
                          type="button"
                          disabled={!hasOriginal}
                          onClick={() => { if (external) window.open(originalUrl, '_blank', 'noopener,noreferrer'); else void openPreview(doc, Boolean(cad)); }}
                          className="text-xs font-semibold hover:underline text-left flex items-center gap-1.5 cursor-pointer"
                          style={{ color: 'var(--ds-ink-strong)' }}
                        >
                          {isPdf ? (
                            <FileText className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-accent)' }} />
                          ) : (
                            <FileImage className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--ds-ok)' }} />
                          )}
                          <span className="truncate max-w-[340px]">{doc.title}</span>
                        </button>
                        {doc.archived && <span className="text-[11px] text-[var(--ds-muted)]">Arkiverad</span>}
                        {doc.fileName && doc.fileName !== doc.title && (
                          <div className="text-[11px] truncate max-w-[340px]" style={{ color: 'var(--ds-muted)' }}>
                            {doc.fileName}
                          </div>
                        )}
                      </td>

                      <td className="py-2 px-3 align-middle hidden md:table-cell">
                        <span
                          className="inline-block px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold border"
                          style={{
                            borderColor: 'var(--ds-border)',
                            color: 'var(--ds-muted)',
                            backgroundColor: 'var(--ds-surface-2)',
                          }}
                        >
                          {isPdf ? 'PDF' : format === 'image' ? 'BILD' : cad || '–'}
                        </span>
                      </td>

                      <td
                        className="py-2 px-3 align-middle text-right font-mono tabular-nums text-xs whitespace-nowrap hidden sm:table-cell"
                        style={{ color: 'var(--ds-muted)' }}
                      >
                        {formatFileSize(doc.fileSize)}
                      </td>

                      <td className="py-2 px-3 align-middle text-right whitespace-nowrap">
                        {hasOriginal ? (
                          <div className="ds-btn-group inline-flex items-center justify-end">
                            {onCreateDrawing && !doc.archived && !cad && (isPdf || format === 'unknown') && <IconActionButton type="button" onClick={()=>void editLayers(doc)}
                              disabled={loadingLayer} className="ds-btn-secondary inline-flex items-center gap-1 px-2 text-xs"
                              aria-label={`Ritningslager: ${doc.title}`}>
                              <Layers className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Lager</span>
                            </IconActionButton>}
                            {external ? (
                              <a href={originalUrl} target="_blank" rel="noopener noreferrer"
                                className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 text-xs">
                                <Eye className="w-3.5 h-3.5" /> Öppna original
                              </a>
                            ) : (
                              <>
                                {!cad && <IconActionButton action="preview" type="button" onClick={() => void openPreview(doc)}
                                  className="ds-btn-secondary inline-flex items-center gap-1 px-2.5 text-xs cursor-pointer"
                                  aria-label={`Visa original: ${doc.title}`}>
                                  <Eye className="w-3.5 h-3.5" /> <span className="hidden sm:inline">Visa</span>
                                </IconActionButton>}
                                <IconActionButton action="export" type="button" onClick={() => void openPreview(doc, true)}
                                  className="ds-icon-btn ds-btn-secondary cursor-pointer"
                                  aria-label={`Ladda ner original: ${doc.title}`} title={cad ? 'Ladda ner originalet och öppna det i ett CAD-program' : 'Ladda ner original'}>
                                  <Download className="w-3.5 h-3.5" />
                                </IconActionButton>
                              </>
                            )}
                          </div>
                        ) : (
                          <span className="text-xs" title={ORIGINAL_DOCUMENT_MISSING}>Originalfil saknas</span>
                        )}
                        {renderManagement?.(doc)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {layerDrawing && <Suspense fallback={<p role="status" className="text-xs">Öppnar ritningslager…</p>}>
        <DrawingLayerEditor blob={layerDrawing.blob} title={layerDrawing.title} draftId={draftScope+':'+layerDrawing.id}
          onClose={()=>setLayerDrawing(undefined)}/>
      </Suspense>}
      <UniversalDocumentPreviewModal
        document={previewDoc}
        onClose={() => setPreviewDoc(null)}
      />
    </div>
  );
};
